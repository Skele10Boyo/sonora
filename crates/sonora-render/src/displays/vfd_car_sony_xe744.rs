use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
    NOW_PLAYING_CAP,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "vfd_car_sony_xe744_dsp.rs"]
mod dsp;

pub use self::dsp::{
    xe744_butterworth3_lpf_mag, VfdCarSonyXe744Geometry, VfdCarSonyXe744Uniform, Xe744AudioState,
    XE744_BANDS_9_HZ, XE744_BAND_LABELS, XE744_COL_LABELS, XE744_DISP_PATTERN_LABELS,
    XE744_DISP_PATTERN_SHORT, XE744_EQ_ROUTING_LABELS, XE744_FACTORY_CURVES_9, XE744_NUM_BANDS,
    XE744_NUM_SEGS, XE744_PRESET_LABELS, XE744_SUB_LPF_CUTOFF_HZ, XE744_SUB_LPF_LABELS,
    XE744_SUB_LPF_SHORT,
};
use self::dsp::{create_r8_tex, fnv1a_stream, InkCacheKey};

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdCarSonyXe744`.
pub struct VfdCarSonyXe744Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdCarSonyXe744Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_car_sony_xe744_bgl"),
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
            include_str!("../shaders/vfd_car_sony_xe744.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_car_sony_xe744_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL vfd_car_sony_xe744] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for vfd_car_sony_xe744: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_car_sony_xe744_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdCarSonyXe744Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VfdCarSonyXe744
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VfdCarSonyXe744Controller::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel 3-plane 9-band + SUB VFD controller for `car-sony-xe744`.
pub struct VfdCarSonyXe744Controller {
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
    geom: VfdCarSonyXe744Geometry,
    pub audio: Xe744AudioState,
    disp_pattern: u8,
    sub_lpf: u8,
    illum_dimmer: f32,
    eq_routing: u8,
    preset_idx: u8,
    selected_band: u8,
    eq_9_db: [f32; XE744_NUM_BANDS],
    sub_level: f32,
    input_fader_norm: f32,
    pwr_att_mode: u8,
    memory_armed: bool,
    panel_synced: bool,
    is_bare: bool,
    stream_sr_hz: u32,
    stream_bits: u8,
    stream_is_float: bool,
    now_playing_utf8: [u8; NOW_PLAYING_CAP],
    now_playing_len: u8,
}

impl VfdCarSonyXe744Controller {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_car_sony_xe744_bg"),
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
        let (init_w, init_h) = (640, 220);
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_vfd_car_sony_xe744_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_car_sony_xe744_uniform"),
            size: std::mem::size_of::<VfdCarSonyXe744Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = VfdCarSonyXe744Geometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) =
            create_r8_tex(device, "sonora_vfd_car_sony_xe744_ink_r8", geom.total_w, geom.total_h);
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
            audio: Xe744AudioState::default(),
            disp_pattern: 0,
            sub_lpf: 1,
            illum_dimmer: 0.92,
            eq_routing: 0,
            preset_idx: 0,
            selected_band: 4,
            eq_9_db: XE744_FACTORY_CURVES_9[0],
            sub_level: 0.72,
            input_fader_norm: 0.50,
            pwr_att_mode: 0,
            memory_armed: false,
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
        let sel = self.selected_band.min((XE744_NUM_BANDS - 1) as u8) as usize;
        InkCacheKey {
            out_w: self.out_w,
            out_h: self.out_h,
            is_bare: self.is_bare,
            disp_pattern: self.disp_pattern,
            sub_lpf: self.sub_lpf,
            eq_routing: self.eq_routing,
            preset_idx: self.preset_idx,
            selected_band: sel as u8,
            sel_gain_q: (self.eq_9_db[sel] * 2.0).round() as i16,
            sub_pct: (self.sub_level * 100.0).round().clamp(0.0, 100.0) as u8,
            pwr_att_mode: self.pwr_att_mode,
            memory_armed: self.memory_armed,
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

        let (top_h, bot_h, th) = (g.top_strip_h as f32, g.bot_strip_h as f32, g.total_h as f32);
        let top_cy = ((top_h - 1.0) * 0.5).round();
        let bot_cy = (th - bot_h * 0.48).round();
        // Upper clamps in 38..46 px so 5K pure-spectrum legends stay razor sharp.
        let fs_top = (top_h * 0.36).clamp(6.5, 44.0);
        let fs_bot = (bot_h * 0.38).clamp(6.0, 40.0);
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
            s.chars().take(24).collect::<String>()
        } else {
            format!(
                "XE-744 \u{00b7} {:.1}K/{bits}B \u{00b7} {}",
                sr as f64 / 1000.0,
                XE744_DISP_PATTERN_SHORT[self.disp_pattern.min(3) as usize]
            )
        };
        let left_max = (g.total_w as f32 * 0.52).max(60.0);
        c.draw_text(
            &hdr_l,
            g.sub_rect[0],
            top_cy,
            fs_top * 0.80,
            0.05,
            SilkAlign::Left,
            Some(left_max),
        );

        let sel = self.selected_band.min((XE744_NUM_BANDS - 1) as u8) as usize;
        let hdr_r = match self.pwr_att_mode {
            2 => "POWER OFF".to_string(),
            1 => format!("ATT -20dB \u{00b7} {}", XE744_BAND_LABELS[sel]),
            _ => format!(
                "{} {:+.0}dB \u{00b7} SUB {:02}%",
                XE744_BAND_LABELS[sel],
                self.eq_9_db[sel],
                (self.sub_level * 100.0).round() as u32
            ),
        };
        let right_x = g.side_rect[0] + g.side_rect[2];
        let right_max = (g.total_w as f32 * 0.39).max(50.0);
        c.draw_text(
            &hdr_r,
            right_x,
            top_cy,
            fs_top * 0.78,
            0.04,
            SilkAlign::Right,
            Some(right_max),
        );

        // Left dB scale ticks (+12, 0, -12) when margin permits clean spacing.
        if g.sub_rect[0] >= 28.0 {
            let fs_db = (g.bands_rect[3] * 0.068).clamp(5.5, 38.0);
            let db_x = g.sub_rect[0] - 4.0;
            c.draw_text("+12", db_x, g.bands_rect[1] + fs_db * 0.55, fs_db, 0.02, SilkAlign::Right, Some(g.sub_rect[0] - 6.0));
            c.draw_text("0dB", db_x, g.bands_rect[1] + g.bands_rect[3] * 0.5, fs_db, 0.02, SilkAlign::Right, Some(g.sub_rect[0] - 6.0));
            c.draw_text("-12", db_x, g.bands_rect[1] + g.bands_rect[3] - fs_db * 0.55, fs_db, 0.02, SilkAlign::Right, Some(g.sub_rect[0] - 6.0));
        }

        // Right-bay 3 stencil pills: EQ routing, LPF cutoff, Preset / Memory.
        let p_label = if self.memory_armed {
            "MEM ARM"
        } else {
            XE744_PRESET_LABELS[self.preset_idx.min(6) as usize]
        };
        let badges = [
            XE744_EQ_ROUTING_LABELS[self.eq_routing.min(3) as usize],
            XE744_SUB_LPF_SHORT[self.sub_lpf.min(3) as usize],
            p_label,
        ];
        for (i, sb) in g.stencil_boxes.iter().enumerate() {
            let (sw, sh) = ((sb[2] - sb[0]).max(10.0), (sb[3] - sb[1]).max(8.0));
            let fs_st = (sh * 0.48).clamp(5.5, 38.0);
            c.draw_text(
                badges[i],
                (sb[0] + sb[2]) * 0.5,
                (sb[1] + sb[3]) * 0.5 + 0.5,
                fs_st,
                0.04,
                SilkAlign::Center,
                Some((sw - 4.0).max(8.0)),
            );
        }

        // F / R balance ladder markers flanking fader_rect.
        let fr = g.fader_rect;
        let fs_fr = (fr[3] * 0.24).clamp(5.5, 38.0);
        c.draw_text("F", fr[0] - 4.0, fr[1] + fr[3] * 0.22, fs_fr, 0.02, SilkAlign::Right, Some(18.0));
        c.draw_text("R", fr[0] - 4.0, fr[1] + fr[3] * 0.78, fs_fr, 0.02, SilkAlign::Right, Some(18.0));

        // Bottom ribbon: SUB, 9 ISO car frequencies, and BAL F/R.
        c.draw_text(
            XE744_COL_LABELS[0],
            g.sub_rect[0] + g.sub_rect[2] * 0.5,
            bot_cy,
            fs_bot * 0.80,
            0.03,
            SilkAlign::Center,
            Some((g.sub_rect[2] + 4.0).max(16.0)),
        );
        let bw = g.bands_rect[2] / XE744_NUM_BANDS as f32;
        for i in 0..XE744_NUM_BANDS {
            c.draw_text(
                XE744_COL_LABELS[i + 1],
                g.bands_rect[0] + (i as f32 + 0.5) * bw,
                bot_cy,
                fs_bot * 0.78,
                0.02,
                SilkAlign::Center,
                Some((bw - 1.5).max(10.0)),
            );
        }
        c.draw_text(
            "BAL F/R",
            g.side_rect[0] + g.side_rect[2] * 0.5,
            bot_cy,
            fs_bot * 0.78,
            0.03,
            SilkAlign::Center,
            Some((g.side_rect[2] - 4.0).max(18.0)),
        );

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (iw, ih) = (g.total_w.max(1), g.total_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.ink_w != iw || self.ink_h != ih {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_car_sony_xe744_ink_r8", iw, ih);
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

impl DisplayController for VfdCarSonyXe744Controller {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdCarSonyXe744Uniform>() as u64
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        if !self.panel_synced {
            self.input_fader_norm = fin0(norm).clamp(0.0, 1.0);
        }
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("xe744_disp_pattern", PresetParamValue::Choice(i)) => {
                    self.disp_pattern = (i as u8).min(3);
                }
                ("xe744_sub_lpf", PresetParamValue::Choice(i)) => {
                    self.sub_lpf = (i as u8).min(3);
                }
                ("xe744_illum_dimmer", PresetParamValue::Float(v)) => {
                    self.illum_dimmer = fin0(v).clamp(0.25, 1.0);
                }
                _ => {}
            }
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("xe744_disp_pattern".into(), self.disp_pattern as f32),
            ("xe744_sub_lpf".into(), self.sub_lpf as f32),
            ("xe744_illum_dimmer".into(), self.illum_dimmer),
        ]
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        if !self.panel_synced && state.dbfb_enabled {
            self.sub_level = (0.55 + (fin0(state.dbfb_gain_db) / 24.0)).clamp(0.35, 1.0);
        }
    }

    fn sync_sony_xe744_panel(
        &mut self,
        disp_pattern: u8,
        sub_lpf: u8,
        illum_dimmer: f32,
        eq_routing: u8,
        preset_idx: u8,
        selected_band: u8,
        eq_9_db: [f32; XE744_NUM_BANDS],
        sub_level: f32,
        input_fader_norm: f32,
        pwr_att_mode: u8,
        memory_armed: bool,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.disp_pattern = disp_pattern.min(3);
        self.sub_lpf = sub_lpf.min(3);
        self.illum_dimmer = fin0(illum_dimmer).clamp(0.25, 1.0);
        self.eq_routing = eq_routing.min(3);
        self.preset_idx = preset_idx.min(6);
        self.selected_band = selected_band.min((XE744_NUM_BANDS - 1) as u8);
        self.eq_9_db = eq_9_db;
        self.sub_level = fin0(sub_level).clamp(0.0, 1.0);
        self.input_fader_norm = fin0(input_fader_norm).clamp(0.0, 1.0);
        self.pwr_att_mode = pwr_att_mode.min(2);
        self.memory_armed = memory_armed;
        if self.is_bare != is_bare_viewport {
            self.is_bare = is_bare_viewport;
            self.ink_key = None;
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.50],
            color_power: [
                0.160,
                0.960,
                0.780,
                (0.04 + 0.56 * self.audio.bounce_energy.clamp(0.0, 1.0)) * self.illum_dimmer,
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
                controller::create_display_target(device, "sonora_vfd_car_sony_xe744_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = VfdCarSonyXe744Geometry::compute(self.out_w, self.out_h, self.is_bare);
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
            .step_audio(snap, dt_sec, self.sub_lpf, self.sub_level, self.pwr_att_mode);
        let g = self.geom;
        let mut eq_norm = [0.0_f32; XE744_NUM_BANDS];
        if self.eq_routing != 3 {
            for (i, slot) in eq_norm.iter_mut().enumerate() {
                *slot = (fin0(self.eq_9_db[i]) / 12.0).clamp(-1.0, 1.0);
            }
        }
        let u = VfdCarSonyXe744Uniform {
            canvas: [
                g.total_w as f32,
                g.total_h as f32,
                g.top_strip_h as f32,
                g.bot_strip_h as f32,
            ],
            sub_rect: g.sub_rect,
            bands_rect: g.bands_rect,
            side_rect: g.side_rect,
            fader_rect: g.fader_rect,
            optics: [
                self.illum_dimmer,
                self.audio.silent_gate,
                self.audio.punch,
                self.sub_lpf as f32,
            ],
            panel_a: [
                self.disp_pattern as f32,
                self.eq_routing as f32,
                self.preset_idx as f32,
                self.selected_band as f32,
            ],
            panel_b: [
                f32::from(self.eq_routing != 3),
                self.sub_level.clamp(0.0, 1.0),
                self.input_fader_norm.clamp(0.0, 1.0),
                self.pwr_att_mode as f32,
            ],
            sub_vals: [
                self.audio.sub_lvl,
                self.audio.sub_pk,
                self.audio.l_meter,
                self.audio.r_meter,
            ],
            stencil_boxes: g.stencil_boxes,
            levels_9: Xe744AudioState::pack_9(&self.audio.levels),
            peaks_9: Xe744AudioState::pack_9(&self.audio.peaks),
            eq_9: Xe744AudioState::pack_9(&eq_norm),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_car_sony_xe744_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}
