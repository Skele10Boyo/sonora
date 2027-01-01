use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
    NOW_PLAYING_CAP,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "oel_sony_rolly_dsp.rs"]
mod dsp;

pub use self::dsp::{
    compute_rolly_ms_metrics, rolly_palette_rgb, OelSonyRollyGeometry, OelSonyRollyUniform,
    RollyAudioState, RollyWingServo, ROLLY_DATA_VEC4, ROLLY_ORRERY_SECTORS, ROLLY_SPEC_BANDS,
};
use self::dsp::{create_r8_tex, fnv1a_stream, RollyInkKey};

/// Modular `DisplayProvider` for `HardwareDisplayKind::SonyRollyKinetic`.
pub struct OelSonyRollyProvider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl OelSonyRollyProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_oel_sony_rolly_bgl"),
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
            include_str!("../shaders/sony_rolly_kinetic.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sony_rolly_kinetic_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL sony_rolly_kinetic] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for sony_rolly_kinetic: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_oel_sony_rolly_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for OelSonyRollyProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::SonyRollyKinetic
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(OelSonyRollyController::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` native-DPI bilateral micro-OEL spectrum + 360-degree polar orrery controller
/// for `sony-rolly-kinetic`.
pub struct OelSonyRollyController {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    uniform_buf: wgpu::Buffer,
    data_buf: wgpu::Buffer,
    gpu_buf: Box<[[f32; 4]; ROLLY_DATA_VEC4]>,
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
    ink_key: Option<RollyInkKey>,
    bg: wgpu::BindGroup,
    geom: OelSonyRollyGeometry,
    pub audio: RollyAudioState,
    power_on: bool,
    oel_palette: u8,
    wing_gain: f32,
    ring_focus: f32,
    wing_hold: bool,
    bt_stream_usb: bool,
    dimmer_gain: f32,
    synced_wing_l: f32,
    synced_wing_r: f32,
    panel_synced: bool,
    is_bare: bool,
    stream_sr_hz: u32,
    stream_bits: u8,
    stream_is_float: bool,
    now_playing_utf8: [u8; NOW_PLAYING_CAP],
    now_playing_len: u8,
}

impl OelSonyRollyController {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        data_buf: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_oel_sony_rolly_bg"),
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
        let (init_w, init_h) = (640, 220);
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_oel_sony_rolly_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_oel_sony_rolly_uniform"),
            size: std::mem::size_of::<OelSonyRollyUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let data_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_oel_sony_rolly_data"),
            size: (ROLLY_DATA_VEC4 * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = OelSonyRollyGeometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) =
            create_r8_tex(device, "sonora_oel_sony_rolly_ink_r8", geom.total_w, geom.total_h);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &data_buf, &ink_view);
        Self {
            bgl,
            pipeline,
            uniform_buf,
            data_buf,
            gpu_buf: Box::new([[0.0; 4]; ROLLY_DATA_VEC4]),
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
            audio: RollyAudioState::default(),
            power_on: true,
            oel_palette: 0,
            wing_gain: 1.15,
            ring_focus: 0.45,
            wing_hold: false,
            bt_stream_usb: false,
            dimmer_gain: 1.0,
            synced_wing_l: 0.0,
            synced_wing_r: 0.0,
            panel_synced: false,
            is_bare: false,
            stream_sr_hz: 48_000,
            stream_bits: 24,
            stream_is_float: false,
            now_playing_utf8: [0; NOW_PLAYING_CAP],
            now_playing_len: 0,
        }
    }

    fn current_ink_key(&self) -> RollyInkKey {
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        RollyInkKey {
            out_w: self.out_w,
            out_h: self.out_h,
            is_bare: self.is_bare,
            power_on: self.power_on,
            oel_palette: self.oel_palette,
            wing_hold: self.wing_hold,
            bt_stream_usb: self.bt_stream_usb,
            wing_gain_q: (self.wing_gain * 100.0).round() as i16,
            ring_focus_q: (self.ring_focus * 100.0).round() as i16,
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

        // Generous 38..46 px upper font clamps keep 5K/8K BareSpectrum razor crisp.
        let fs_badge = (g.hdr_h * 0.42).clamp(6.4, 42.0);
        let fs_hdr = (g.hdr_h * 0.44).clamp(6.6, 46.0);
        let fs_ftr = (g.ftr_h * 0.46).clamp(6.0, 40.0);
        let fs_db = (g.left_spec_rect[3] * 0.056).clamp(5.8, 38.0);

        let mut c = DeckSilkscreenCanvas::new(
            &mut self.ink_cpu,
            iw as usize,
            ih as usize,
            shared_sans_bold(),
        );

        let pal_lbl = match self.oel_palette {
            0 => "OEL \u{00b7} COLD WHITE",
            1 => "OEL \u{00b7} CYAN-VIOLET",
            _ => "OEL \u{00b7} WARM GOLD",
        };
        let servo_lbl = if self.wing_hold {
            "SERVO \u{00b7} WING HOLD".to_string()
        } else {
            format!("SERVO AUTO {:.2}X", self.wing_gain)
        };
        let ring_lbl = format!("RING FOCUS {:3.0}%", self.ring_focus * 100.0);
        let stream_lbl = if self.bt_stream_usb {
            "USB-DAC DIRECT"
        } else {
            "BT A2DP STREAM"
        };
        let badge_texts = [pal_lbl, &servo_lbl, &ring_lbl, stream_lbl];
        for (i, b) in g.badges.iter().enumerate() {
            let bw = (b[2] - b[0]).max(10.0);
            c.draw_text(
                badge_texts[i],
                (b[0] + b[2]) * 0.5,
                (b[1] + b[3]) * 0.5 + 0.5,
                fs_badge,
                0.03,
                SilkAlign::Center,
                Some((bw - 8.0).max(10.0)),
            );
        }

        // Center top track / WASAPI stream header.
        let cp = g.center_panel_rect;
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
        let center_hdr = if let Some(s) = np_opt {
            s.chars().take(24).collect::<String>()
        } else {
            format!("SEP-10BT \u{00b7} {:.1}kHz/{bits}B", sr as f64 / 1000.0)
        };
        c.draw_text(
            &center_hdr,
            cp[0] + cp[2] * 0.5,
            cp[1] + g.hdr_h * 0.50,
            fs_hdr * 0.90,
            0.03,
            SilkAlign::Center,
            Some((cp[2] * 0.92).max(32.0)),
        );

        // Sub-120 Hz correlation ticks strictly outside corr_bar_rect interior.
        let cb = g.corr_bar_rect;
        let corr_cy = cb[1] + cb[3] * 0.5;
        let gap_c = (cp[2] * 0.026).max(6.0);
        c.draw_text("-1", cb[0] - gap_c, corr_cy, fs_ftr, 0.02, SilkAlign::Right, Some(36.0));
        c.draw_text("+1", cb[0] + cb[2] + gap_c, corr_cy, fs_ftr, 0.02, SilkAlign::Left, Some(36.0));
        c.draw_text(
            "SUB PHASE",
            cb[0] + cb[2] * 0.5,
            (cb[1] + cb[3] + g.ftr_h * 0.30).min(ih as f32 - fs_ftr * 0.45),
            fs_ftr * 0.72,
            0.04,
            SilkAlign::Center,
            Some((cb[2] * 0.85).max(32.0)),
        );

        // Mirrored bilateral Hz legends strictly below spectrum bays.
        let ls = g.left_spec_rect;
        let rs = g.right_spec_rect;
        let ftr_cy = (ls[1] + ls[3] + g.ftr_h * 0.52).min(ih as f32 - fs_ftr * 0.45);
        for &(frac, lbl) in &[
            (0.06, "16k"),
            (0.24, "4k"),
            (0.42, "1k"),
            (0.60, "250"),
            (0.78, "63"),
            (0.93, "32Hz"),
        ] {
            c.draw_text(
                lbl,
                ls[0] + ls[2] * frac,
                ftr_cy,
                fs_ftr,
                0.02,
                SilkAlign::Center,
                Some((ls[2] * 0.22).max(16.0)),
            );
        }
        for &(frac, lbl) in &[
            (0.07, "32Hz"),
            (0.22, "63"),
            (0.40, "250"),
            (0.58, "1k"),
            (0.76, "4k"),
            (0.94, "16k"),
        ] {
            c.draw_text(
                lbl,
                rs[0] + rs[2] * frac,
                ftr_cy,
                fs_ftr,
                0.02,
                SilkAlign::Center,
                Some((rs[2] * 0.22).max(16.0)),
            );
        }

        // Outer dB axis ticks flanking both spectrum wings.
        let db_gap = (iw as f32 * 0.005).max(4.0);
        for (gi, lbl) in ["0", "-12", "-24", "-36"].iter().enumerate() {
            let gy = ls[1] + ls[3] - ls[3] * ((3 - gi) as f32 * 0.25 * 0.90 + 0.08);
            c.draw_text(lbl, ls[0] - db_gap, gy, fs_db, 0.02, SilkAlign::Right, Some(44.0));
            c.draw_text(lbl, rs[0] + rs[2] + db_gap, gy, fs_db, 0.02, SilkAlign::Left, Some(44.0));
        }

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (iw, ih) = (g.total_w.max(1), g.total_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.ink_w != iw || self.ink_h != ih {
            let (t, v, b) = create_r8_tex(device, "sonora_oel_sony_rolly_ink_r8", iw, ih);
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

impl DisplayController for OelSonyRollyController {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes
            + self.ink_bytes
            + std::mem::size_of::<OelSonyRollyUniform>() as u64
            + (ROLLY_DATA_VEC4 * 16) as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("rolly_wing_gain", PresetParamValue::Float(v)) => {
                    self.wing_gain = fin0(v).clamp(0.40, 2.00);
                }
                ("rolly_oel_palette", PresetParamValue::Choice(i)) => {
                    self.oel_palette = i.min(2) as u8;
                }
                ("rolly_oel_palette", PresetParamValue::Float(v)) => {
                    self.oel_palette = (fin0(v).round() as i32).clamp(0, 2) as u8;
                }
                ("rolly_ring_focus", PresetParamValue::Float(v)) => {
                    self.ring_focus = fin0(v).clamp(0.0, 1.0);
                }
                _ => {}
            }
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("rolly_wing_gain".into(), self.wing_gain),
            ("rolly_oel_palette".into(), self.oel_palette as f32),
            ("rolly_ring_focus".into(), self.ring_focus),
        ]
    }

    fn sync_dsp_state(&mut self, _state: &DspChainState) {}

    fn sync_rolly_panel(
        &mut self,
        power_on: bool,
        oel_palette: u8,
        wing_gain: f32,
        ring_focus: f32,
        wing_hold: bool,
        bt_stream_usb: bool,
        dimmer_gain: f32,
        wing_angle_l: f32,
        wing_angle_r: f32,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.power_on = power_on;
        self.oel_palette = oel_palette.min(2);
        self.wing_gain = fin0(wing_gain).clamp(0.40, 2.00);
        self.ring_focus = fin0(ring_focus).clamp(0.0, 1.0);
        self.wing_hold = wing_hold;
        self.bt_stream_usb = bt_stream_usb;
        self.dimmer_gain = fin0(dimmer_gain).clamp(0.35, 1.25);
        self.synced_wing_l = fin0(wing_angle_l).clamp(0.0, 1.0);
        self.synced_wing_r = fin0(wing_angle_r).clamp(0.0, 1.0);
        if self.is_bare != is_bare_viewport {
            self.is_bare = is_bare_viewport;
            self.ink_key = None;
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let gate = if self.power_on { self.audio.sig_gate } else { 0.0 };
        let rgb = rolly_palette_rgb(self.oel_palette);
        DiegeticBounceLight {
            pos_radius: [0.0, -0.012, 0.088, 0.28],
            color_power: [
                rgb[0],
                rgb[1],
                rgb[2],
                (0.06 + 0.58 * self.audio.bounce_energy.clamp(0.0, 1.0)) * gate * self.dimmer_gain,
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
                controller::create_display_target(device, "sonora_oel_sony_rolly_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = OelSonyRollyGeometry::compute(self.out_w, self.out_h, self.is_bare);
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
            self.wing_gain,
            self.wing_hold,
            self.power_on,
        );
        self.audio.pack_gpu_buf(&mut self.gpu_buf);
        let (wing_l, wing_r) = if self.panel_synced && !self.is_bare {
            (self.synced_wing_l, self.synced_wing_r)
        } else {
            (self.audio.servo.angle_l, self.audio.servo.angle_r)
        };
        let g = self.geom;
        let u = OelSonyRollyUniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.hdr_h, g.ftr_h],
            left_spec_rect: g.left_spec_rect,
            right_spec_rect: g.right_spec_rect,
            center_panel_rect: g.center_panel_rect,
            orrery_circle: g.orrery_circle,
            corr_bar_rect: g.corr_bar_rect,
            badges: g.badges,
            params_a: [
                self.wing_gain,
                self.oel_palette as f32,
                self.ring_focus,
                self.dimmer_gain,
            ],
            state_a: [wing_l, wing_r, self.audio.sub_corr, self.audio.sig_gate],
            state_b: [
                self.audio.beat_pulse,
                self.audio.avg_energy,
                f32::from(self.power_on),
                f32::from(self.wing_hold),
            ],
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(&self.data_buf, 0, bytemuck::cast_slice(&self.gpu_buf[..]));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_oel_sony_rolly_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}
