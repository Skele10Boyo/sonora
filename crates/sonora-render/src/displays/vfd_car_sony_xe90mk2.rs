use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
    ISO_GRAPHIC_10_FREQS_HZ, NOW_PLAYING_CAP,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "vfd_car_sony_xe90mk2_dsp.rs"]
mod dsp;

pub use self::dsp::{
    xe90mk2_butterworth2_lpf_mag, VfdCarSonyXe90Mk2Geometry, VfdCarSonyXe90Mk2Uniform,
    Xe90Mk2AudioState, XE90MK2_BANDS_9_HZ, XE90MK2_BAND_LABELS, XE90MK2_COL_LABELS,
    XE90MK2_CONTOUR_CURVES_9, XE90MK2_CONTOUR_LABELS, XE90MK2_CONTOUR_SHORT, XE90MK2_NUM_BANDS,
    XE90MK2_NUM_SEGS, XE90MK2_SUB_XOVER_HZ, XE90MK2_SUB_XOVER_LABELS, XE90MK2_SUB_XOVER_SHORT,
};
use self::dsp::{create_r8_tex, fnv1a_stream, InkCacheKey};

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdCarSonyXe90Mk2`.
pub struct VfdCarSonyXe90Mk2Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdCarSonyXe90Mk2Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_car_sony_xe90mk2_bgl"),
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
            include_str!("../shaders/vfd_car_sony_xe90mk2.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_car_sony_xe90mk2_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL vfd_car_sony_xe90mk2] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for vfd_car_sony_xe90mk2: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_car_sony_xe90mk2_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdCarSonyXe90Mk2Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VfdCarSonyXe90Mk2
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VfdCarSonyXe90Mk2Controller::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel 3-plane 9-band + SUB RTA VFD controller for `car-sony-xe90mk2`.
pub struct VfdCarSonyXe90Mk2Controller {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    uniform_buf: wgpu::Buffer,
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
    ink_key: Option<InkCacheKey>,
    bg: wgpu::BindGroup,
    geom: VfdCarSonyXe90Mk2Geometry,
    pub audio: Xe90Mk2AudioState,
    eq_enabled: bool,
    sub_xover: u8,
    amber_dimmer: f32,
    contour_code: u8,
    peak_hold_on: bool,
    eq_9_db: [f32; XE90MK2_NUM_BANDS],
    sub_level: f32,
    input_gain_norm: f32,
    panel_synced: bool,
    is_bare: bool,
    stream_sr_hz: u32,
    stream_bits: u8,
    stream_is_float: bool,
    now_playing_utf8: [u8; NOW_PLAYING_CAP],
    now_playing_len: u8,
}

impl VfdCarSonyXe90Mk2Controller {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_car_sony_xe90mk2_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(out_v) },
                wgpu::BindGroupEntry { binding: 1, resource: ubo.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(ink_v) },
            ],
        })
    }

    fn new(
        device: &wgpu::Device,
        bgl: wgpu::BindGroupLayout,
        pipeline: wgpu::ComputePipeline,
    ) -> Self {
        let (init_w, init_h) = (996, 200);
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_vfd_car_sony_xe90mk2_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_car_sony_xe90mk2_uniform"),
            size: std::mem::size_of::<VfdCarSonyXe90Mk2Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = VfdCarSonyXe90Mk2Geometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) =
            create_r8_tex(device, "sonora_vfd_car_sony_xe90mk2_ink_r8", geom.total_w, geom.total_h);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &ink_view);
        Self {
            bgl,
            pipeline,
            uniform_buf,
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
            audio: Xe90Mk2AudioState::default(),
            eq_enabled: true,
            sub_xover: 1,
            amber_dimmer: 0.92,
            contour_code: 1,
            peak_hold_on: true,
            eq_9_db: XE90MK2_CONTOUR_CURVES_9[1],
            sub_level: 0.75,
            input_gain_norm: 0.50,
            panel_synced: false,
            is_bare: false,
            stream_sr_hz: 48_000,
            stream_bits: 24,
            stream_is_float: false,
            now_playing_utf8: [0; NOW_PLAYING_CAP],
            now_playing_len: 0,
        }
    }

    fn current_ink_key(&self) -> InkCacheKey {
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        InkCacheKey {
            out_w: self.out_w,
            out_h: self.out_h,
            is_bare: self.is_bare,
            eq_enabled: self.eq_enabled,
            sub_xover: self.sub_xover,
            contour_code: self.contour_code,
            peak_hold_on: self.peak_hold_on,
            sub_pct: (self.sub_level * 100.0).round().clamp(0.0, 100.0) as u8,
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

        let top_h = g.top_strip_h as f32;
        let bot_h = g.bot_strip_h as f32;
        let top_cy = (g.dock_clear_y as f32 + top_h * 0.50).round();
        let bot_cy = (g.bot_rule_y + bot_h * 0.52).round();
        // Upper clamps in 38..46 px keep 5K pure-spectrum legends razor sharp.
        let fs_top = (top_h * 0.56).clamp(4.5, 44.0);
        let fs_bot = (bot_h * 0.56).clamp(4.5, 40.0);

        let mut c = DeckSilkscreenCanvas::new(
            &mut self.ink_cpu,
            iw as usize,
            ih as usize,
            shared_sans_bold(),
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
        let hdr_l = if let Some(s) = np_opt {
            s.chars().take(26).collect::<String>()
        } else {
            format!("XE-90MKII \u{00b7} {:.1}K/{bits}B \u{00b7} 9-BAND RTA", sr as f64 / 1000.0)
        };
        let hdr_r = format!(
            "{} \u{00b7} {} \u{00b7} {}",
            if self.eq_enabled { "EQ ON" } else { "EQ OFF" },
            XE90MK2_SUB_XOVER_SHORT[self.sub_xover.min(2) as usize],
            if self.peak_hold_on { "PEAK HOLD" } else { "LIVE RTA" }
        );
        let wing_max = (g.total_w as f32 * if g.is_bare { 0.30 } else { 0.44 }).max(40.0);
        c.draw_text(
            &hdr_l,
            g.l_ladder_rect[0],
            top_cy,
            fs_top * 0.86,
            0.04,
            SilkAlign::Left,
            Some(wing_max),
        );
        c.draw_text(
            &hdr_r,
            g.r_ladder_rect[0] + g.r_ladder_rect[2],
            top_cy,
            fs_top * 0.84,
            0.04,
            SilkAlign::Right,
            Some(wing_max),
        );

        // Optional dB scale ticks in the gap between SUB and 9-band matrix when wide enough.
        let sub_band_gap = g.bands_rect[0] - (g.sub_rect[0] + g.sub_rect[2]);
        if sub_band_gap >= 24.0 && g.bands_rect[3] >= 36.0 {
            let fs_db = (g.bands_rect[3] * 0.14).clamp(5.5, 38.0);
            let db_x = g.bands_rect[0] - 4.0;
            c.draw_text("+12", db_x, g.bands_rect[1] + fs_db * 0.55, fs_db, 0.02, SilkAlign::Right, Some(sub_band_gap - 5.0));
            c.draw_text("0dB", db_x, g.bands_rect[1] + g.bands_rect[3] * 0.5, fs_db, 0.02, SilkAlign::Right, Some(sub_band_gap - 5.0));
            c.draw_text("-12", db_x, g.bands_rect[1] + g.bands_rect[3] - fs_db * 0.55, fs_db, 0.02, SilkAlign::Right, Some(sub_band_gap - 5.0));
        }

        // Right-bay 3 stencil pills: EQ ON/DEFEAT, SUB XOVER, Contour / Peak status.
        let c_lbl = XE90MK2_CONTOUR_SHORT[self.contour_code.min(5) as usize];
        let badges = [
            if self.eq_enabled { "EQ ON" } else { "EQ DEFEAT" },
            XE90MK2_SUB_XOVER_SHORT[self.sub_xover.min(2) as usize],
            c_lbl,
        ];
        for (i, sb) in g.stencil_boxes.iter().enumerate() {
            let (sw, sh) = ((sb[2] - sb[0]).max(8.0), (sb[3] - sb[1]).max(4.0));
            if sh >= 7.0 {
                let fs_st = (sh * 0.52).clamp(4.5, 38.0);
                c.draw_text(
                    badges[i],
                    (sb[0] + sb[2]) * 0.5,
                    (sb[1] + sb[3]) * 0.5 + 0.5,
                    fs_st,
                    0.03,
                    SilkAlign::Center,
                    Some((sw - 4.0).max(8.0)),
                );
            }
        }

        // Bottom ribbon: L, SUB, 60..16k, and R.
        let fs_col = fs_bot * 0.84;
        c.draw_text("L", g.l_ladder_rect[0] + g.l_ladder_rect[2] * 0.5, bot_cy, fs_col, 0.02, SilkAlign::Center, Some(g.l_ladder_rect[2].max(8.0)));
        c.draw_text(
            XE90MK2_COL_LABELS[0],
            g.sub_rect[0] + g.sub_rect[2] * 0.5,
            bot_cy,
            fs_col,
            0.03,
            SilkAlign::Center,
            Some((g.sub_rect[2] + 4.0).max(12.0)),
        );
        let bw = g.bands_rect[2] / XE90MK2_NUM_BANDS as f32;
        for i in 0..XE90MK2_NUM_BANDS {
            c.draw_text(
                XE90MK2_COL_LABELS[i + 1],
                g.bands_rect[0] + (i as f32 + 0.5) * bw,
                bot_cy,
                fs_col,
                0.02,
                SilkAlign::Center,
                Some((bw - 1.5).max(8.0)),
            );
        }
        c.draw_text("R", g.r_ladder_rect[0] + g.r_ladder_rect[2] * 0.5, bot_cy, fs_col, 0.02, SilkAlign::Center, Some(g.r_ladder_rect[2].max(8.0)));

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (iw, ih) = (g.total_w.max(1), g.total_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.ink_w != iw || self.ink_h != ih {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_car_sony_xe90mk2_ink_r8", iw, ih);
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

impl DisplayController for VfdCarSonyXe90Mk2Controller {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdCarSonyXe90Mk2Uniform>() as u64
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        if !self.panel_synced {
            self.input_gain_norm = fin0(norm).clamp(0.0, 1.0);
        }
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("xe90_eq_contour", PresetParamValue::Choice(i)) => {
                    let ci = i.min(4);
                    self.contour_code = ci as u8;
                    self.eq_9_db = XE90MK2_CONTOUR_CURVES_9[ci];
                }
                ("xe90_sub_xover", PresetParamValue::Choice(i)) => {
                    self.sub_xover = (i as u8).min(2);
                }
                ("xe90_amber_dimmer", PresetParamValue::Float(v)) => {
                    self.amber_dimmer = fin0(v).clamp(0.25, 1.0);
                }
                _ => {}
            }
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("xe90_eq_contour".into(), self.contour_code as f32),
            ("xe90_sub_xover".into(), self.sub_xover as f32),
            ("xe90_amber_dimmer".into(), self.amber_dimmer),
        ]
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        if self.panel_synced {
            return;
        }
        if state.dbfb_enabled {
            self.sub_level = (0.55 + fin0(state.dbfb_gain_db) / 24.0).clamp(0.35, 1.0);
        }
        for (i, &fc) in XE90MK2_BANDS_9_HZ.iter().enumerate() {
            let log_f = fc.log2();
            let mut db = 0.0_f32;
            for (gi, &g) in state.graphic_eq_db.iter().enumerate() {
                if g.abs() > 1.0e-3 {
                    let d = (log_f - ISO_GRAPHIC_10_FREQS_HZ[gi].log2()).abs();
                    db += g * (-d * d * 2.3).exp();
                }
            }
            if db.abs() > 1.0e-3 {
                self.eq_9_db[i] = fin0(db).clamp(-12.0, 12.0);
            }
        }
    }

    fn sync_sony_xe90mk2_panel(
        &mut self,
        eq_enabled: bool,
        sub_xover: u8,
        amber_dimmer: f32,
        contour_code: u8,
        peak_hold_on: bool,
        eq_9_db: [f32; XE90MK2_NUM_BANDS],
        sub_level: f32,
        input_gain_norm: f32,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.eq_enabled = eq_enabled;
        self.sub_xover = sub_xover.min(2);
        self.amber_dimmer = fin0(amber_dimmer).clamp(0.25, 1.0);
        self.contour_code = contour_code.min(5);
        self.peak_hold_on = peak_hold_on;
        self.eq_9_db = eq_9_db;
        self.sub_level = fin0(sub_level).clamp(0.0, 1.0);
        self.input_gain_norm = fin0(input_gain_norm).clamp(0.0, 1.0);
        if self.is_bare != is_bare_viewport {
            self.is_bare = is_bare_viewport;
            self.ink_key = None;
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.50],
            color_power: [
                0.141,
                0.941,
                0.741,
                (0.04 + 0.56 * self.audio.bounce_energy.clamp(0.0, 1.0)) * self.amber_dimmer,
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
                controller::create_display_target(device, "sonora_vfd_car_sony_xe90mk2_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = VfdCarSonyXe90Mk2Geometry::compute(self.out_w, self.out_h, self.is_bare);
        let need_ink = self.geom != next_g || self.ink_key != Some(self.current_ink_key());
        self.geom = next_g;
        if need_ink {
            delta += self.rebuild_ink(device);
            self.bg = Self::make_bg(device, &self.bgl, &self.view, &self.uniform_buf, &self.ink_view);
        } else if delta != 0 {
            self.bg = Self::make_bg(device, &self.bgl, &self.view, &self.uniform_buf, &self.ink_view);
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

        self.audio
            .step_audio(snap, dt_sec, self.sub_xover, self.sub_level, self.peak_hold_on);
        let g = self.geom;
        let mut eq_norm = [0.0_f32; XE90MK2_NUM_BANDS];
        if self.eq_enabled {
            for (i, slot) in eq_norm.iter_mut().enumerate() {
                *slot = (fin0(self.eq_9_db[i]) / 12.0).clamp(-1.0, 1.0);
            }
        }
        let u = VfdCarSonyXe90Mk2Uniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.top_rule_y, g.bot_rule_y],
            l_ladder_rect: g.l_ladder_rect,
            sub_rect: g.sub_rect,
            bands_rect: g.bands_rect,
            badge_rect: g.badge_rect,
            r_ladder_rect: g.r_ladder_rect,
            optics: [
                self.amber_dimmer,
                self.audio.silent_gate,
                self.audio.punch,
                self.sub_xover as f32,
            ],
            panel_a: [
                f32::from(self.eq_enabled),
                f32::from(self.peak_hold_on),
                self.contour_code as f32,
                self.sub_level.clamp(0.0, 1.0),
            ],
            meters: [
                self.audio.sub_lvl,
                self.audio.sub_pk,
                self.audio.l_meter,
                self.audio.r_meter,
            ],
            ladder_peaks: [
                self.audio.l_peak,
                self.audio.r_peak,
                g.dock_clear_y as f32,
                self.input_gain_norm.clamp(0.0, 1.0),
            ],
            stencil_boxes: g.stencil_boxes,
            levels_9: Xe90Mk2AudioState::pack_9(&self.audio.levels),
            peaks_9: Xe90Mk2AudioState::pack_9(&self.audio.peaks),
            eq_9: Xe90Mk2AudioState::pack_9(&eq_norm),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_car_sony_xe90mk2_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}
