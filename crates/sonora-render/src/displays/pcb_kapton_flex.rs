use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, GhostReferenceMode, GhostTonalComparison,
    HardwareDisplayKind, PresetParamValue, NOW_PLAYING_CAP,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "pcb_kapton_flex_dsp.rs"]
mod dsp;

pub use self::dsp::{
    PcbKaptonAudioState, PcbKaptonFlexGeometry, PcbKaptonFlexUniform, KAPTON_COLS,
    KAPTON_DATA_VEC4, KAPTON_ROWS,
};
use self::dsp::{create_r8_tex, fnv1a_stream, PcbKaptonInkKey};

/// Modular `DisplayProvider` for bespoke unit #23 `HardwareDisplayKind::PcbKaptonFlexAsic`.
pub struct PcbKaptonFlexProvider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl PcbKaptonFlexProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_pcb_kapton_flex_bgl"),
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
            include_str!("../shaders/pcb_kapton_flex_asic.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("pcb_kapton_flex_asic_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL pcb_kapton_flex_asic] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for pcb_kapton_flex_asic: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_pcb_kapton_flex_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for PcbKaptonFlexProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::PcbKaptonFlexAsic
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(PcbKaptonFlexController::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` native-DPI translucent DuPont Kapton-HN polyimide flex & `24 x 18` COF LED controller.
pub struct PcbKaptonFlexController {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    uniform_buf: wgpu::Buffer,
    data_buf: wgpu::Buffer,
    gpu_buf: Box<[[f32; 4]; KAPTON_DATA_VEC4]>,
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
    ink_key: Option<PcbKaptonInkKey>,
    bg: wgpu::BindGroup,
    geom: PcbKaptonFlexGeometry,
    pub audio: PcbKaptonAudioState,
    ghost_ref: GhostTonalComparison,
    zif_bias_on: bool,
    sss_backlight_on: bool,
    peak_hold_on: bool,
    ghost_ref_on: bool,
    bypass_on: bool,
    clear_peaks_epoch: u32,
    kapton_scatter: f32,
    copper_contrast: f32,
    ice_gold_split: f32,
    is_bare: bool,
    stream_sr_hz: u32,
    stream_bits: u8,
    stream_is_float: bool,
    now_playing_utf8: [u8; NOW_PLAYING_CAP],
    now_playing_len: u8,
}

impl PcbKaptonFlexController {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        data_buf: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_pcb_kapton_flex_bg"),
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
        let (init_w, init_h) = (640, 280);
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_pcb_kapton_flex_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_pcb_kapton_flex_uniform"),
            size: std::mem::size_of::<PcbKaptonFlexUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let data_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_pcb_kapton_flex_data"),
            size: (KAPTON_DATA_VEC4 * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = PcbKaptonFlexGeometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) =
            create_r8_tex(device, "sonora_pcb_kapton_ink_r8", geom.total_w, geom.total_h);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &data_buf, &ink_view);
        Self {
            bgl,
            pipeline,
            uniform_buf,
            data_buf,
            gpu_buf: Box::new([[0.0; 4]; KAPTON_DATA_VEC4]),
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
            audio: PcbKaptonAudioState::default(),
            ghost_ref: GhostTonalComparison {
                mode: GhostReferenceMode::Off,
                ..GhostTonalComparison::default()
            },
            zif_bias_on: true,
            sss_backlight_on: true,
            peak_hold_on: true,
            ghost_ref_on: false,
            bypass_on: false,
            clear_peaks_epoch: 0,
            kapton_scatter: 1.05,
            copper_contrast: 1.05,
            ice_gold_split: 0.62,
            is_bare: false,
            stream_sr_hz: 48_000,
            stream_bits: 24,
            stream_is_float: false,
            now_playing_utf8: [0; NOW_PLAYING_CAP],
            now_playing_len: 0,
        }
    }

    fn current_ink_key(&self) -> PcbKaptonInkKey {
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        let flag_mask = u8::from(self.sss_backlight_on)
            | (u8::from(self.peak_hold_on) << 1)
            | (u8::from(self.ghost_ref_on) << 2)
            | (u8::from(self.bypass_on) << 3);
        PcbKaptonInkKey {
            out_w: self.out_w,
            out_h: self.out_h,
            is_bare: self.is_bare,
            zif_bias_on: self.zif_bias_on,
            flag_mask,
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

        // Generous 38..46 px upper font clamps keep 5K BareSpectrum flex legends razor crisp.
        let fs_hdr = (g.hdr_rect[3] * 0.48).clamp(6.8, 46.0);
        let col_w = (g.matrix_rect[2] / KAPTON_COLS as f32).max(4.0);
        let fs_desig = (col_w * 0.34).min(g.desig_rect[3] * 0.56).clamp(5.6, 38.0);
        let fs_db = (g.db_rail_rect[3] * 0.048).clamp(5.8, 38.0);
        let fs_ftr = (g.ftr_rect[3] * 0.44).clamp(5.8, 42.0);

        let mut c = DeckSilkscreenCanvas::new(
            &mut self.ink_cpu,
            iw as usize,
            ih as usize,
            shared_sans_bold(),
        );

        let hdr_cy = (g.hdr_rect[1] + g.hdr_rect[3] * 0.50).round();
        let mut hdr_left = String::from("KAPTON-HN 2-MIL \u{00b7} ROLLED CU BUS");
        if self.sss_backlight_on {
            hdr_left.push_str("  [SSS]");
        }
        if self.peak_hold_on {
            hdr_left.push_str("  [HOLD]");
        }
        if self.ghost_ref_on {
            hdr_left.push_str("  [REF]");
        }
        if self.bypass_on {
            hdr_left.push_str("  [BYP]");
        }
        c.draw_text(
            &hdr_left,
            g.hdr_rect[0],
            hdr_cy,
            fs_hdr,
            0.04,
            SilkAlign::Left,
            Some((g.hdr_rect[2] * 0.56).max(40.0)),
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
        let hdr_right = if !self.zif_bias_on {
            "ZIF BIAS STANDBY".to_string()
        } else if let Some(s) = np_opt {
            s.chars().take(26).collect::<String>()
        } else {
            format!("WASAPI {:.1}kHz/{bits}-BIT \u{00b7} SL-KAP24X", sr as f64 / 1000.0)
        };
        c.draw_text(
            &hdr_right,
            g.hdr_rect[0] + g.hdr_rect[2],
            hdr_cy,
            fs_hdr * 0.88,
            0.03,
            SilkAlign::Right,
            Some((g.hdr_rect[2] * 0.42).max(40.0)),
        );

        // C01..C24 COF designators centered above each column.
        let step = if col_w >= 17.5 { 1 } else if col_w >= 10.0 { 2 } else { 4 };
        let desig_cy = (g.desig_rect[1] + g.desig_rect[3] * 0.52).round();
        for ci in (0..KAPTON_COLS).step_by(step) {
            let cx = g.matrix_rect[0] + (ci as f32 + 0.5) * col_w;
            let lbl = format!("C{:02}", ci + 1);
            c.draw_text(
                &lbl,
                cx,
                desig_cy,
                fs_desig,
                0.02,
                SilkAlign::Center,
                Some((col_w * step as f32 * 0.94).max(12.0)),
            );
        }

        // Calibrated 0 .. -48 dBFS axis ticks left of matrix_rect.
        let db_x = g.db_rail_rect[0] + g.db_rail_rect[2] - (g.db_rail_rect[2] * 0.14).max(4.0);
        for (gi, lbl) in ["0dB", "-12", "-24", "-36", "-48"].iter().enumerate() {
            let frac = 1.0 - gi as f32 * 0.25;
            let gy = g.matrix_rect[1] + g.matrix_rect[3] * (1.0 - frac);
            c.draw_text(
                lbl,
                db_x,
                gy.clamp(
                    g.matrix_rect[1] + fs_db * 0.4,
                    g.matrix_rect[1] + g.matrix_rect[3] - fs_db * 0.4,
                ),
                fs_db,
                0.02,
                SilkAlign::Right,
                Some((g.db_rail_rect[2] - 4.0).max(16.0)),
            );
        }

        // Bottom 31.5 Hz .. 16 kHz bus lane legends below matrix_rect.
        let ftr_cy = (g.ftr_rect[1] + g.ftr_rect[3] * 0.50).round();
        const FREQ_TICKS: [(usize, &str); 9] = [
            (0, "31.5Hz"),
            (3, "63"),
            (6, "125"),
            (9, "250"),
            (12, "500"),
            (15, "1k"),
            (18, "2.5k"),
            (21, "6.3k"),
            (23, "16kHz"),
        ];
        for (ci, lbl) in FREQ_TICKS {
            let cx = g.matrix_rect[0] + (ci as f32 + 0.5) * col_w;
            let align = if ci == 0 {
                SilkAlign::Left
            } else if ci == KAPTON_COLS - 1 {
                SilkAlign::Right
            } else {
                SilkAlign::Center
            };
            let px_x = if ci == 0 {
                g.matrix_rect[0]
            } else if ci == KAPTON_COLS - 1 {
                g.matrix_rect[0] + g.matrix_rect[2]
            } else {
                cx
            };
            c.draw_text(
                lbl,
                px_x,
                ftr_cy,
                fs_ftr,
                0.02,
                align,
                Some((col_w * 3.0).max(24.0)),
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
            let (t, v, b) = create_r8_tex(device, "sonora_pcb_kapton_ink_r8", iw, ih);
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

impl DisplayController for PcbKaptonFlexController {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes
            + self.ink_bytes
            + std::mem::size_of::<PcbKaptonFlexUniform>() as u64
            + (KAPTON_DATA_VEC4 * 16) as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                let fv = fin0(v);
                match id {
                    "kapton_scatter" => self.kapton_scatter = fv.clamp(0.25, 1.85),
                    "copper_contrast" => self.copper_contrast = fv.clamp(0.25, 1.85),
                    "ice_gold_split" => self.ice_gold_split = fv.clamp(0.25, 0.90),
                    _ => {}
                }
            }
        }
    }

    fn sync_dsp_state(&mut self, _state: &DspChainState) {}

    fn sync_ghost_reference(&mut self, ghost: &GhostTonalComparison) {
        self.ghost_ref = *ghost;
    }

    fn sync_pcb_kapton_panel(
        &mut self,
        zif_bias_on: bool,
        sss_backlight_on: bool,
        peak_hold_on: bool,
        ghost_ref_on: bool,
        bypass_on: bool,
        clear_peaks_epoch: u32,
        kapton_scatter: f32,
        copper_contrast: f32,
        ice_gold_split: f32,
        is_bare_viewport: bool,
    ) {
        self.zif_bias_on = zif_bias_on;
        self.sss_backlight_on = sss_backlight_on;
        self.peak_hold_on = peak_hold_on;
        self.ghost_ref_on = ghost_ref_on;
        self.bypass_on = bypass_on;
        self.clear_peaks_epoch = clear_peaks_epoch;
        self.kapton_scatter = fin0(kapton_scatter).clamp(0.25, 1.85);
        self.copper_contrast = fin0(copper_contrast).clamp(0.25, 1.85);
        self.ice_gold_split = fin0(ice_gold_split).clamp(0.25, 0.90);
        if self.is_bare != is_bare_viewport {
            self.is_bare = is_bare_viewport;
            self.ink_key = None;
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let gate = if self.zif_bias_on { self.audio.silent_gate } else { 0.0 };
        DiegeticBounceLight {
            pos_radius: [-0.03, 0.02, 0.14, 0.58],
            color_power: [
                0.98,
                0.62,
                0.22,
                (0.05 + 0.64 * self.audio.bounce_energy.clamp(0.0, 1.0)) * gate,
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
                controller::create_display_target(device, "sonora_pcb_kapton_flex_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = PcbKaptonFlexGeometry::compute(self.out_w, self.out_h, self.is_bare);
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
            &self.ghost_ref,
            dt_sec,
            self.zif_bias_on,
            self.peak_hold_on,
            self.ghost_ref_on,
            self.clear_peaks_epoch,
        );
        self.audio.pack_gpu_buf(&mut self.gpu_buf);

        let g = self.geom;
        let ghost_on = self.ghost_ref.mode.is_active() || self.ghost_ref_on;
        let u = PcbKaptonFlexUniform {
            canvas: [
                g.total_w as f32,
                g.total_h as f32,
                f32::from(self.is_bare),
                f32::from(self.zif_bias_on),
            ],
            film_rect: g.film_rect,
            hdr_rect: g.hdr_rect,
            matrix_rect: g.matrix_rect,
            bond_bus_rect: g.bond_bus_rect,
            params_a: [
                self.kapton_scatter,
                self.copper_contrast,
                self.ice_gold_split,
                f32::from(ghost_on),
            ],
            state_a: [
                self.audio.time_sec,
                fin0(snap.fast_transient).clamp(0.0, 1.0) * self.audio.silent_gate,
                self.audio.silent_gate,
                self.audio.avg_energy,
            ],
            flags_a: [
                f32::from(self.sss_backlight_on),
                f32::from(self.peak_hold_on),
                f32::from(self.bypass_on),
                0.0,
            ],
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(&self.data_buf, 0, bytemuck::cast_slice(&self.gpu_buf[..]));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_pcb_kapton_flex_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("kapton_scatter".into(), self.kapton_scatter),
            ("copper_contrast".into(), self.copper_contrast),
            ("ice_gold_split".into(), self.ice_gold_split),
            ("ghost_on".into(), f32::from(self.ghost_ref.mode.is_active() || self.ghost_ref_on)),
        ]
    }
}
