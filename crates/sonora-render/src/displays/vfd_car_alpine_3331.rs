use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
    NOW_PLAYING_CAP,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "vfd_car_alpine_3331_dsp.rs"]
mod dsp;

pub use self::dsp::{
    alpine_3331_sub_lpf_mag, Alpine3331AudioState, VfdCarAlpine3331Geometry,
    VfdCarAlpine3331Uniform, ALPINE_3331_BANDS_11_HZ, ALPINE_3331_BAND_LABELS,
    ALPINE_3331_COL_LABELS, ALPINE_3331_DISP_MODE_LABELS, ALPINE_3331_DISP_MODE_SHORT,
    ALPINE_3331_FACTORY_CURVES_11, ALPINE_3331_NUM_BANDS, ALPINE_3331_NUM_SEGS,
    ALPINE_3331_PRESET_LABELS, ALPINE_3331_SUB_LPF_CUTOFF_HZ, ALPINE_3331_SUB_PHASE_LPF_LABELS,
    ALPINE_3331_SUB_PHASE_LPF_SHORT,
};
use self::dsp::{create_r8_tex, fnv1a_stream, InkCacheKey};

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdCarAlpine3331`.
pub struct VfdCarAlpine3331Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdCarAlpine3331Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_car_alpine_3331_bgl"),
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
            include_str!("../shaders/vfd_car_alpine_3331.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_car_alpine_3331_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL vfd_car_alpine_3331] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for vfd_car_alpine_3331: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_car_alpine_3331_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdCarAlpine3331Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VfdCarAlpine3331
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VfdCarAlpine3331Controller::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel 3-plane 11-band + SUB Emerald/Amber-Red VFD controller for `car-alpine-3331`.
pub struct VfdCarAlpine3331Controller {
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
    geom: VfdCarAlpine3331Geometry,
    pub audio: Alpine3331AudioState,
    disp_mode: u8,
    sub_phase_lpf: u8,
    emerald_dimmer: f32,
    eq_defeat: bool,
    preset_idx: u8,
    selected_band: u8,
    eq_11_db: [f32; ALPINE_3331_NUM_BANDS],
    sub_level: f32,
    input_fader_norm: f32,
    pwr_off: bool,
    memory_armed: bool,
    panel_synced: bool,
    is_bare: bool,
    stream_sr_hz: u32,
    stream_bits: u8,
    stream_is_float: bool,
    now_playing_utf8: [u8; NOW_PLAYING_CAP],
    now_playing_len: u8,
}

impl VfdCarAlpine3331Controller {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_car_alpine_3331_bg"),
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
            controller::create_display_target(device, "sonora_vfd_car_alpine_3331_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_car_alpine_3331_uniform"),
            size: std::mem::size_of::<VfdCarAlpine3331Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = VfdCarAlpine3331Geometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) =
            create_r8_tex(device, "sonora_vfd_car_alpine_3331_ink_r8", geom.total_w, geom.total_h);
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
            audio: Alpine3331AudioState::default(),
            disp_mode: 0,
            sub_phase_lpf: 1,
            emerald_dimmer: 0.92,
            eq_defeat: false,
            preset_idx: 0,
            selected_band: 5,
            eq_11_db: ALPINE_3331_FACTORY_CURVES_11[0],
            sub_level: 0.74,
            input_fader_norm: 0.50,
            pwr_off: false,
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
        let sel = self.selected_band.min((ALPINE_3331_NUM_BANDS - 1) as u8) as usize;
        InkCacheKey {
            out_w: self.out_w,
            out_h: self.out_h,
            is_bare: self.is_bare,
            disp_mode: self.disp_mode,
            sub_phase_lpf: self.sub_phase_lpf,
            eq_defeat: self.eq_defeat,
            preset_idx: self.preset_idx,
            selected_band: sel as u8,
            sel_gain_q: (self.eq_11_db[sel] * 2.0).round() as i16,
            sub_pct: (self.sub_level * 100.0).round().clamp(0.0, 100.0) as u8,
            pwr_off: self.pwr_off,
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
        let top_cy = (g.dock_clear_y as f32 + top_h * 0.50).round();
        let bot_cy = (th - bot_h * 0.48).round();
        // Upper clamps in 38..46 px so 5K pure-spectrum legends stay razor sharp.
        let fs_top = (top_h * 0.42).clamp(6.5, 44.0);
        let fs_bot = (bot_h * 0.42).clamp(6.0, 40.0);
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
            format!(
                "ALPINE 3331 \u{00b7} {:.1}K/{bits}B \u{00b7} {}",
                sr as f64 / 1000.0,
                ALPINE_3331_DISP_MODE_SHORT[self.disp_mode.min(2) as usize]
            )
        };
        let left_max = (g.total_w as f32 * 0.54).max(60.0);
        c.draw_text(
            &hdr_l,
            g.sub_rect[0],
            top_cy,
            fs_top * 0.80,
            0.04,
            SilkAlign::Left,
            Some(left_max),
        );

        let sel = self.selected_band.min((ALPINE_3331_NUM_BANDS - 1) as u8) as usize;
        let hdr_r = if self.pwr_off {
            "STANDBY".to_string()
        } else if self.eq_defeat {
            format!("DEFEAT FLAT \u{00b7} SUB {:02}%", (self.sub_level * 100.0).round() as u32)
        } else {
            format!(
                "{} {:+.0}dB \u{00b7} SUB {:02}%",
                ALPINE_3331_BAND_LABELS[sel],
                self.eq_11_db[sel],
                (self.sub_level * 100.0).round() as u32
            )
        };
        let right_x = g.side_rect[0] + g.side_rect[2];
        let right_max = (g.total_w as f32 * 0.38).max(50.0);
        c.draw_text(
            &hdr_r,
            right_x,
            top_cy,
            fs_top * 0.78,
            0.04,
            SilkAlign::Right,
            Some(right_max),
        );

        // Left dB scale ticks (+12, 0dB, -12) when margin permits clean spacing.
        if g.sub_rect[0] >= 24.0 {
            let fs_db = (g.bands_rect[3] * 0.082).clamp(5.5, 38.0);
            let db_x = g.sub_rect[0] - 4.0;
            let db_max = (g.sub_rect[0] - 6.0).max(12.0);
            c.draw_text("+12", db_x, g.bands_rect[1] + fs_db * 0.55, fs_db, 0.02, SilkAlign::Right, Some(db_max));
            c.draw_text("0dB", db_x, g.bands_rect[1] + g.bands_rect[3] * 0.5, fs_db, 0.02, SilkAlign::Right, Some(db_max));
            c.draw_text("-12", db_x, g.bands_rect[1] + g.bands_rect[3] - fs_db * 0.55, fs_db, 0.02, SilkAlign::Right, Some(db_max));
        }

        // Right-bay 4 stencil pills: OVER, EQ/DEFEAT, SUB PHASE/LPF, PRESET / MEM ARM.
        let eq_lbl = if self.eq_defeat { "DEFEAT" } else { "EQ ON" };
        let sub_lbl = ALPINE_3331_SUB_PHASE_LPF_SHORT[self.sub_phase_lpf.min(3) as usize];
        let p_lbl = if self.memory_armed {
            "MEM ARM"
        } else {
            ALPINE_3331_PRESET_LABELS[self.preset_idx.min(5) as usize]
        };
        let badges = ["OVER", eq_lbl, sub_lbl, p_lbl];
        for (i, sb) in g.stencil_boxes.iter().enumerate() {
            let (sw, sh) = ((sb[2] - sb[0]).max(10.0), (sb[3] - sb[1]).max(8.0));
            let fs_st = (sh * 0.54).clamp(5.5, 38.0);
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

        // Bottom ribbon: SUB, 11 Alpine ISO frequencies, and phase/mode summary.
        c.draw_text(
            ALPINE_3331_COL_LABELS[0],
            g.sub_rect[0] + g.sub_rect[2] * 0.5,
            bot_cy,
            fs_bot * 0.80,
            0.03,
            SilkAlign::Center,
            Some((g.sub_rect[2] + 4.0).max(14.0)),
        );
        let bw = g.bands_rect[2] / ALPINE_3331_NUM_BANDS as f32;
        for i in 0..ALPINE_3331_NUM_BANDS {
            c.draw_text(
                ALPINE_3331_COL_LABELS[i + 1],
                g.bands_rect[0] + (i as f32 + 0.5) * bw,
                bot_cy,
                fs_bot * 0.76,
                0.02,
                SilkAlign::Center,
                Some((bw - 1.5).max(10.0)),
            );
        }
        let phase_tag = match self.sub_phase_lpf {
            0 => "LPF OFF",
            2 => "180\u{00b0} REV",
            _ => "0\u{00b0} NORM",
        };
        c.draw_text(
            phase_tag,
            g.side_rect[0] + g.side_rect[2] * 0.5,
            bot_cy,
            fs_bot * 0.76,
            0.03,
            SilkAlign::Center,
            Some((g.side_rect[2] - 4.0).max(16.0)),
        );

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (iw, ih) = (g.total_w.max(1), g.total_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.ink_w != iw || self.ink_h != ih {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_car_alpine_3331_ink_r8", iw, ih);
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

impl DisplayController for VfdCarAlpine3331Controller {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdCarAlpine3331Uniform>() as u64
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        if !self.panel_synced {
            self.input_fader_norm = fin0(norm).clamp(0.0, 1.0);
        }
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("a3331_disp_mode", PresetParamValue::Choice(i)) => {
                    self.disp_mode = (i as u8).min(2);
                }
                ("a3331_sub_phase_lpf", PresetParamValue::Choice(i)) => {
                    self.sub_phase_lpf = (i as u8).min(3);
                }
                ("a3331_emerald_dimmer", PresetParamValue::Float(v)) => {
                    self.emerald_dimmer = fin0(v).clamp(0.25, 1.0);
                }
                _ => {}
            }
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("a3331_disp_mode".into(), self.disp_mode as f32),
            ("a3331_sub_phase_lpf".into(), self.sub_phase_lpf as f32),
            ("a3331_emerald_dimmer".into(), self.emerald_dimmer),
        ]
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        if !self.panel_synced && state.dbfb_enabled {
            self.sub_level = (0.55 + (fin0(state.dbfb_gain_db) / 24.0)).clamp(0.35, 1.0);
        }
    }

    fn sync_alpine_3331_panel(
        &mut self,
        disp_mode: u8,
        sub_phase_lpf: u8,
        emerald_dimmer: f32,
        eq_defeat: bool,
        preset_idx: u8,
        selected_band: u8,
        eq_11_db: [f32; ALPINE_3331_NUM_BANDS],
        sub_level: f32,
        input_fader_norm: f32,
        pwr_off: bool,
        memory_armed: bool,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.disp_mode = disp_mode.min(2);
        self.sub_phase_lpf = sub_phase_lpf.min(3);
        self.emerald_dimmer = fin0(emerald_dimmer).clamp(0.25, 1.0);
        self.eq_defeat = eq_defeat;
        self.preset_idx = preset_idx.min(5);
        self.selected_band = selected_band.min((ALPINE_3331_NUM_BANDS - 1) as u8);
        self.eq_11_db = eq_11_db;
        self.sub_level = fin0(sub_level).clamp(0.0, 1.0);
        self.input_fader_norm = fin0(input_fader_norm).clamp(0.0, 1.0);
        self.pwr_off = pwr_off;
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
                0.118,
                0.910,
                0.471,
                (0.04 + 0.58 * self.audio.bounce_energy.clamp(0.0, 1.0)) * self.emerald_dimmer,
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
                controller::create_display_target(device, "sonora_vfd_car_alpine_3331_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = VfdCarAlpine3331Geometry::compute(self.out_w, self.out_h, self.is_bare);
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
            .step_audio(snap, dt_sec, self.sub_phase_lpf, self.sub_level, self.pwr_off);
        let g = self.geom;
        let mut eq_norm = [0.0_f32; ALPINE_3331_NUM_BANDS];
        if !self.eq_defeat {
            for (i, slot) in eq_norm.iter_mut().enumerate() {
                *slot = (fin0(self.eq_11_db[i]) / 12.0).clamp(-1.0, 1.0);
            }
        }
        let u = VfdCarAlpine3331Uniform {
            canvas: [
                g.total_w as f32,
                g.total_h as f32,
                g.top_rule_y,
                g.bot_rule_y,
            ],
            sub_rect: g.sub_rect,
            bands_rect: g.bands_rect,
            side_rect: g.side_rect,
            optics: [
                self.emerald_dimmer,
                self.audio.silent_gate,
                self.audio.punch,
                self.sub_phase_lpf as f32,
            ],
            panel_a: [
                self.disp_mode as f32,
                f32::from(self.eq_defeat),
                self.preset_idx as f32,
                self.selected_band as f32,
            ],
            panel_b: [
                f32::from(self.pwr_off),
                self.sub_level.clamp(0.0, 1.0),
                self.audio.over_clip.clamp(0.0, 1.0),
                g.dock_clear_y as f32,
            ],
            sub_vals: [
                self.audio.sub_lvl,
                self.audio.sub_pk,
                self.audio.sub_pk2,
                self.input_fader_norm.clamp(0.0, 1.0),
            ],
            stencil_boxes: g.stencil_boxes,
            levels_11: Alpine3331AudioState::pack_11(&self.audio.levels),
            peaks_11: Alpine3331AudioState::pack_11(&self.audio.peaks),
            peaks2_11: Alpine3331AudioState::pack_11(&self.audio.peaks2),
            eq_11: Alpine3331AudioState::pack_11(&eq_norm),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_car_alpine_3331_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}
