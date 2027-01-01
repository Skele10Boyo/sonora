use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
    NOW_PLAYING_CAP,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "up897_thermal_dsp.rs"]
mod dsp;

pub use self::dsp::{
    Up897AudioState, Up897ThermalGeometry, Up897ThermalUniform, UP897_BANDS, UP897_DATA_VEC4,
    UP897_RTA_BASE, UP897_SONO_ROWS, UP897_SONO_ROW_VEC4,
};
use self::dsp::{create_r8_tex, fnv1a_stream, Up897InkKey};

/// Modular `DisplayProvider` for `HardwareDisplayKind::SonyUp897Thermal`.
pub struct Up897ThermalProvider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl Up897ThermalProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_up897_thermal_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: vis,
                    count: None,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: vis,
                    count: None,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: vis,
                    count: None,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: vis,
                    count: None,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                },
            ],
        });
        let full_src = format!(
            "{GROUP0_WGSL_HEADER}\n{}",
            include_str!("../shaders/sony_up897_thermal.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sony_up897_thermal_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL sony_up897_thermal] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for sony_up897_thermal: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_up897_thermal_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for Up897ThermalProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::SonyUp897Thermal
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(Up897ThermalController::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` native-DPI 325-DPI thermal sonogram + 64-band clinical RTA controller for `sony-up897-thermal`.
pub struct Up897ThermalController {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    uniform_buf: wgpu::Buffer,
    data_buf: wgpu::Buffer,
    gpu_buf: Box<[[f32; 4]; UP897_DATA_VEC4]>,
    _tex: wgpu::Texture,
    view: wgpu::TextureView,
    out_w: u32,
    out_h: u32,
    out_bytes: u64,
    ink_tex: wgpu::Texture,
    ink_view: wgpu::TextureView,
    ink_w: u32,
    ink_h: u32,
    ink_cpu: Vec<u8>,
    ink_bytes: u64,
    ink_dirty: bool,
    ink_key: Option<Up897InkKey>,
    bg: wgpu::BindGroup,
    geom: Up897ThermalGeometry,
    pub audio: Up897AudioState,
    power_on: bool,
    polarity_film: bool,
    char_contrast: f32,
    scroll_rate: f32,
    bright_trim: f32,
    freeze_copy: bool,
    print_pulse_01: f32,
    panel_synced: bool,
    is_bare: bool,
    stream_sr_hz: u32,
    stream_bits: u8,
    stream_is_float: bool,
    now_playing_utf8: [u8; NOW_PLAYING_CAP],
    now_playing_len: u8,
}

impl Up897ThermalController {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        data_buf: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_up897_thermal_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(out_v),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: ubo.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: data_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(ink_v),
                },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (640, 260);
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_up897_thermal_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_up897_thermal_uniform"),
            size: std::mem::size_of::<Up897ThermalUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let data_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_up897_thermal_data"),
            size: (UP897_DATA_VEC4 * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = Up897ThermalGeometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) =
            create_r8_tex(device, "sonora_up897_thermal_ink_r8", geom.total_w, geom.total_h);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &data_buf, &ink_view);
        Self {
            bgl,
            pipeline,
            uniform_buf,
            data_buf,
            gpu_buf: Box::new([[0.0; 4]; UP897_DATA_VEC4]),
            _tex: tex,
            view,
            out_w: init_w,
            out_h: init_h,
            out_bytes,
            ink_tex,
            ink_view,
            ink_w: geom.total_w,
            ink_h: geom.total_h,
            ink_cpu: Vec::new(),
            ink_bytes,
            ink_dirty: false,
            ink_key: None,
            bg,
            geom,
            audio: Up897AudioState::default(),
            power_on: true,
            polarity_film: false,
            char_contrast: 1.25,
            scroll_rate: 1.00,
            bright_trim: 1.00,
            freeze_copy: false,
            print_pulse_01: 0.0,
            panel_synced: false,
            is_bare: false,
            stream_sr_hz: 48_000,
            stream_bits: 24,
            stream_is_float: false,
            now_playing_utf8: [0; NOW_PLAYING_CAP],
            now_playing_len: 0,
        }
    }

    fn current_ink_key(&self) -> Up897InkKey {
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        Up897InkKey {
            out_w: self.out_w,
            out_h: self.out_h,
            is_bare: self.is_bare,
            power_on: self.power_on,
            polarity_film: self.polarity_film,
            freeze_copy: self.freeze_copy,
            is_printing: self.print_pulse_01 > 0.02,
            contrast_q: (self.char_contrast * 100.0).round() as i16,
            scroll_q: (self.scroll_rate * 100.0).round() as i16,
            stream_hash: fnv1a_stream(
                self.stream_sr_hz,
                self.stream_bits,
                self.stream_is_float,
                &self.now_playing_utf8[..n],
            ),
        }
    }

    fn rasterize_ink_cpu(&mut self) {
        let g = self.geom;
        let (iw, ih) = (self.ink_w, self.ink_h);
        if iw != g.total_w.max(1) || ih != g.total_h.max(1) {
            return;
        }
        self.ink_cpu.resize((iw * ih) as usize, 0);
        self.ink_cpu.fill(0);

        // Generous 38..46 px upper font clamps keep 5K BareSpectrum razor crisp.
        let fs_hdr = (g.hdr_h * 0.44).clamp(6.8, 46.0);
        let fs_ftr = (g.ftr_h * 0.42).clamp(6.0, 40.0);
        let badge_h = (g.badges[0][3] - g.badges[0][1]).max(10.0);
        let fs_badge = (badge_h * 0.34).clamp(6.0, 42.0);
        let fs_db = (g.rta_plot_rect[3] * 0.048).clamp(5.8, 38.0);

        let mut c = DeckSilkscreenCanvas::new(
            &mut self.ink_cpu,
            iw as usize,
            ih as usize,
            shared_sans_bold(),
        );

        let sh = g.sono_sheet_rect;
        let sp = g.sono_plot_rect;
        let hdr_cy = (sh[1] + g.hdr_h * 0.50).round();
        let ftr_cy = (sh[1] + sh[3] - g.ftr_h * 0.46).round();

        let hdr_left = if self.polarity_film {
            "UP-897MD \u{00b7} BLUE-BASE FILM"
        } else {
            "UP-897MD \u{00b7} UPP-110HG 325DPI"
        };
        c.draw_text(
            hdr_left,
            sp[0],
            hdr_cy,
            fs_hdr,
            0.04,
            SilkAlign::Left,
            Some((sp[2] * 0.54).max(40.0)),
        );

        let n_t = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        let np_opt = std::str::from_utf8(&self.now_playing_utf8[..n_t])
            .ok()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let sr = if self.stream_sr_hz >= 8_000 { self.stream_sr_hz } else { 48_000 };
        let bits = if self.stream_bits > 0 && !self.stream_is_float && self.stream_bits <= 24 {
            self.stream_bits
        } else {
            24
        };
        let hdr_right = if let Some(s) = np_opt {
            s.chars().take(24).collect::<String>()
        } else {
            format!(
                "WASAPI {:.1}kHz/{bits}-BIT",
                sr as f64 / 1000.0
            )
        };
        c.draw_text(
            &hdr_right,
            sp[0] + sp[2],
            hdr_cy,
            fs_hdr * 0.88,
            0.03,
            SilkAlign::Right,
            Some((sp[2] * 0.44).max(40.0)),
        );

        // Left sonogram Hz legend strictly below sono_plot_rect.
        for &(frac, lbl) in &[
            (0.03, "32Hz"),
            (0.22, "125"),
            (0.43, "500"),
            (0.64, "2k"),
            (0.84, "8k"),
            (0.95, "16k"),
        ] {
            c.draw_text(
                lbl,
                sp[0] + sp[2] * frac,
                ftr_cy,
                fs_ftr,
                0.02,
                SilkAlign::Center,
                Some((sp[2] * 0.16).max(20.0)),
            );
        }

        // Right 2x2 clinical status badges.
        let badge_texts = [
            if self.polarity_film {
                "FILM \u{00b7} REV POL".to_string()
            } else {
                "PAPER \u{00b7} 325DPI".to_string()
            },
            format!(
                "SPD {:.2}X {}",
                self.scroll_rate,
                if self.freeze_copy { "HOLD" } else { "RUN" }
            ),
            format!(
                "CTR {:.2}X {}",
                self.char_contrast,
                if self.power_on { "RDY" } else { "STBY" }
            ),
            if self.print_pulse_01 > 0.02 {
                "PRINTING...".to_string()
            } else if self.freeze_copy {
                "COPY FREEZE".to_string()
            } else {
                "RTA \u{00b7} 64-BAND".to_string()
            },
        ];
        for (i, b) in g.badges.iter().enumerate() {
            let bw = (b[2] - b[0]).max(10.0);
            c.draw_text(
                &badge_texts[i],
                (b[0] + b[2]) * 0.5,
                (b[1] + b[3]) * 0.5 + 0.5,
                fs_badge,
                0.03,
                SilkAlign::Center,
                Some((bw - 6.0).max(8.0)),
            );
        }

        // Calibrated 0 .. -48 dB axis ticks strictly left of rta_plot_rect.
        let rp = g.rta_plot_rect;
        let db_labels = ["0", "-12", "-24", "-36", "-48"];
        for (gi, lbl) in db_labels.iter().enumerate() {
            let gy = rp[1] + rp[3] - rp[3] * ((4 - gi) as f32 * 0.25 * 0.86);
            c.draw_text(
                lbl,
                rp[0] - (g.rta_panel_rect[2] * 0.016).max(4.0),
                gy,
                fs_db,
                0.02,
                SilkAlign::Right,
                Some((rp[0] - g.rta_panel_rect[0] - 4.0).max(12.0)),
            );
        }

        // Right RTA Hz legend strictly below rta_plot_rect.
        for &(frac, lbl) in &[(0.06, "32"), (0.35, "500"), (0.64, "2k"), (0.91, "16k")] {
            c.draw_text(
                lbl,
                rp[0] + rp[2] * frac,
                ftr_cy,
                fs_ftr * 0.94,
                0.02,
                SilkAlign::Center,
                Some((rp[2] * 0.24).max(18.0)),
            );
        }

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (iw, ih) = (g.total_w.max(1), g.total_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.ink_w != iw || self.ink_h != ih {
            let (t, v, b) = create_r8_tex(device, "sonora_up897_thermal_ink_r8", iw, ih);
            self.ink_tex = t;
            self.ink_view = v;
            self.ink_w = iw;
            self.ink_h = ih;
            self.ink_bytes = b;
        }
        self.rasterize_ink_cpu();
        self.ink_bytes as i64 - old_b
    }
}

impl DisplayController for Up897ThermalController {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes
            + self.ink_bytes
            + std::mem::size_of::<Up897ThermalUniform>() as u64
            + (UP897_DATA_VEC4 * 16) as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("up897_char_contrast", PresetParamValue::Float(v)) => {
                    self.char_contrast = fin0(v).clamp(0.55, 2.10);
                }
                ("up897_scroll_rate", PresetParamValue::Float(v)) => {
                    self.scroll_rate = fin0(v).clamp(0.35, 2.20);
                }
                ("up897_polarity", PresetParamValue::Choice(i)) => {
                    self.polarity_film = i >= 1;
                }
                ("up897_polarity", PresetParamValue::Float(v)) => {
                    self.polarity_film = v >= 0.5;
                }
                _ => {}
            }
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("up897_char_contrast".into(), self.char_contrast),
            ("up897_scroll_rate".into(), self.scroll_rate),
            ("up897_polarity".into(), f32::from(self.polarity_film)),
        ]
    }

    fn sync_dsp_state(&mut self, _state: &DspChainState) {}

    fn sync_up897_panel(
        &mut self,
        power_on: bool,
        polarity_film: bool,
        char_contrast: f32,
        scroll_rate: f32,
        bright_trim: f32,
        freeze_copy: bool,
        print_pulse_01: f32,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.power_on = power_on;
        self.polarity_film = polarity_film;
        self.char_contrast = fin0(char_contrast).clamp(0.55, 2.10);
        self.scroll_rate = fin0(scroll_rate).clamp(0.35, 2.20);
        self.bright_trim = fin0(bright_trim).clamp(0.65, 1.35);
        self.freeze_copy = freeze_copy;
        self.print_pulse_01 = fin0(print_pulse_01).clamp(0.0, 1.0);
        if self.is_bare != is_bare_viewport {
            self.is_bare = is_bare_viewport;
            self.ink_key = None;
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let gate = if self.power_on { self.audio.silent_gate } else { 0.0 };
        let tint = if self.polarity_film {
            [0.24, 0.86, 1.00]
        } else {
            [0.98, 0.68, 0.28]
        };
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.16, 0.54],
            color_power: [
                tint[0],
                tint[1],
                tint[2],
                (0.04 + 0.56 * self.audio.bounce_energy.clamp(0.0, 1.0)) * gate,
            ],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = width.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let h = height.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let mut delta = 0i64;
        if self.out_w != w || self.out_h != h {
            let old_out = self.out_bytes as i64;
            let (tex, view, new_out) =
                controller::create_display_target(device, "sonora_up897_thermal_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = Up897ThermalGeometry::compute(self.out_w, self.out_h, self.is_bare);
        let need_ink = self.geom != next_g || self.ink_key != Some(self.current_ink_key());
        self.geom = next_g;
        if need_ink {
            delta += self.rebuild_ink(device);
            self.bg = Self::make_bg(
                device,
                &self.bgl,
                &self.view,
                &self.uniform_buf,
                &self.data_buf,
                &self.ink_view,
            );
        } else if delta != 0 {
            self.bg = Self::make_bg(
                device,
                &self.bgl,
                &self.view,
                &self.uniform_buf,
                &self.data_buf,
                &self.ink_view,
            );
        }
        delta
    }

    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        self.stream_sr_hz = snap.stream_sample_rate_hz;
        self.stream_bits = snap.stream_bits_per_sample;
        self.stream_is_float = snap.stream_is_float;
        let n = (snap.now_playing_len as usize).min(NOW_PLAYING_CAP);
        self.now_playing_utf8[..n].copy_from_slice(&snap.now_playing_utf8[..n]);
        self.now_playing_len = n as u8;

        if self.ink_key != Some(self.current_ink_key()) {
            self.rasterize_ink_cpu();
        }
        if self.ink_dirty && !self.ink_cpu.is_empty() {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.ink_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &self.ink_cpu,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(self.ink_w),
                    rows_per_image: Some(self.ink_h),
                },
                wgpu::Extent3d {
                    width: self.ink_w,
                    height: self.ink_h,
                    depth_or_array_layers: 1,
                },
            );
            self.ink_dirty = false;
        }

        self.audio.step_audio(
            snap,
            dt_sec,
            self.scroll_rate,
            self.freeze_copy,
            self.print_pulse_01,
            self.power_on,
        );
        self.audio.pack_gpu_buf(&mut self.gpu_buf);
        let g = self.geom;
        let u = Up897ThermalUniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.hdr_h, g.ftr_h],
            sono_sheet_rect: g.sono_sheet_rect,
            sono_plot_rect: g.sono_plot_rect,
            rta_panel_rect: g.rta_panel_rect,
            rta_plot_rect: g.rta_plot_rect,
            badges: g.badges,
            params_a: [
                self.char_contrast,
                self.scroll_rate,
                f32::from(self.polarity_film),
                self.bright_trim,
            ],
            state_a: [
                self.audio.scroll_acc,
                self.audio.burn_heat,
                self.audio.silent_gate,
                f32::from(self.power_on),
            ],
            state_b: [
                f32::from(self.freeze_copy),
                self.print_pulse_01,
                self.audio.time_sec,
                self.audio.avg_energy,
            ],
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(&self.data_buf, 0, bytemuck::cast_slice(&self.gpu_buf[..]));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_up897_thermal_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}
