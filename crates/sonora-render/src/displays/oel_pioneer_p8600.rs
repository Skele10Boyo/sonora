use sonora_core::{fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "oel_pioneer_p8600_dsp.rs"]
mod dsp;

pub use self::dsp::{
    OelPioneerP8600Uniform, P8600AudioState, P8600DisplayGeom, BANDS_13_P8600_EQ_HZ,
    BANDS_16_P8600_RTA_HZ, P8600_13_HZ_LABELS, P8600_16_HZ_LABELS, P8600_EASY_EQ_CURVES_13_DB,
    P8600_EASY_EQ_HUD_TAGS, P8600_EASY_EQ_LABELS, P8600_EQ_BANDS, P8600_OEL_MODE_LABELS,
    P8600_RTA_BANDS,
};
use self::dsp::{create_r8_tex, pack_13, pack_16, InkCacheKey};

pub type P8600OelGeometry = P8600DisplayGeom;

/// Modular `DisplayProvider` for `HardwareDisplayKind::OelCarPioneerDehP8600`.
pub struct OelPioneerP8600Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl OelPioneerP8600Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_oel_pioneer_p8600_bgl"),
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
            include_str!("../shaders/oel_pioneer_p8600.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("oel_pioneer_p8600_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL oel_pioneer_p8600] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for oel_pioneer_p8600: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_oel_pioneer_p8600_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for OelPioneerP8600Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::OelCarPioneerDehP8600
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(OelPioneerP8600Controller::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel multicolor Color-OEL controller for `car-pioneer-oel`.
pub struct OelPioneerP8600Controller {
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
    geom: P8600DisplayGeom,
    pub audio: P8600AudioState,
    oel_mode: u8,
    easy_eq: u8,
    oel_brightness: f32,
    bbe_on: bool,
    auto_eq_on: bool,
    user_eq_13_db: [f32; P8600_EQ_BANDS],
    att_on: bool,
    pwr_off: bool,
    volume_norm: f32,
    panel_synced: bool,
    is_bare: bool,
}

impl OelPioneerP8600Controller {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_oel_pioneer_p8600_bg"),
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
        let (init_w, init_h) = (520, 200);
        let (tex, view, out_bytes) = controller::create_display_target(
            device,
            "sonora_oel_pioneer_p8600_out",
            init_w,
            init_h,
        );
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_oel_pioneer_p8600_uniform"),
            size: std::mem::size_of::<OelPioneerP8600Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = P8600DisplayGeom::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) = create_r8_tex(
            device,
            "sonora_oel_pioneer_p8600_ink_r8",
            geom.total_w,
            geom.total_h,
        );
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
            audio: P8600AudioState::default(),
            oel_mode: 0,
            easy_eq: 0,
            oel_brightness: 1.0,
            bbe_on: true,
            auto_eq_on: true,
            user_eq_13_db: [0.0; P8600_EQ_BANDS],
            att_on: false,
            pwr_off: false,
            volume_norm: 0.72,
            panel_synced: false,
            is_bare: false,
        }
    }

    fn current_ink_key(&self) -> InkCacheKey {
        InkCacheKey {
            out_w: self.out_w,
            out_h: self.out_h,
            is_bare: self.is_bare,
            oel_mode: self.oel_mode,
            easy_eq: self.easy_eq,
            bbe_on: self.bbe_on,
            auto_eq_on: self.auto_eq_on,
            att_on: self.att_on,
            pwr_off: self.pwr_off,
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

        let th = g.total_h as f32;
        let (top_h, bot_h) = (g.top_strip_h as f32, g.bot_strip_h as f32);
        let top_cy = (g.dock_clear_y as f32 + top_h * 0.50).round();
        let bot_cy = (th - bot_h * 0.48).round();
        let fs_top = (top_h * 0.44).clamp(6.0, 38.0);
        let fs_bot = (bot_h * 0.40).clamp(5.8, 32.0);
        let eq_tag = P8600_EASY_EQ_HUD_TAGS[self.easy_eq.min(4) as usize];

        let mut c = DeckSilkscreenCanvas::new(
            &mut self.ink_cpu,
            iw as usize,
            ih as usize,
            shared_sans_bold(),
        );

        let pad_x = g.plot_rect[0];
        let right_x = g.plot_rect[0] + g.plot_rect[2];
        let inner_w = g.plot_rect[2].max(200.0);

        let hdr_l = if g.total_w < 480 {
            "PREMIER \u{00b7} OEL"
        } else {
            "PREMIER \u{00b7} ORGANIC EL"
        };
        c.draw_text(
            hdr_l,
            pad_x,
            top_cy,
            fs_top * 0.80,
            0.04,
            SilkAlign::Left,
            Some((inner_w * 0.34).max(80.0)),
        );

        let bbe_s = if self.bbe_on { "[BBE]" } else { "BBE" };
        let hdr_r = if self.pwr_off {
            "STANDBY".to_string()
        } else if self.att_on {
            format!("{bbe_s} [EQ: {eq_tag}] ATT -20dB")
        } else if g.total_w < 580 {
            format!("{bbe_s} [EQ:{eq_tag}] 24B")
        } else {
            format!("{bbe_s} [BMX] [ASL] [EQ: {eq_tag}] 24-BIT")
        };
        c.draw_text(
            &hdr_r,
            right_x,
            top_cy,
            fs_top * 0.72,
            0.03,
            SilkAlign::Right,
            Some((inner_w * 0.62).max(110.0)),
        );

        match self.oel_mode {
            0 => {
                let bw = g.plot_rect[2] / P8600_RTA_BANDS as f32;
                let fs_hz = fs_bot.min(bw * 0.34).max(5.5);
                let indices: &[usize] = if bw >= 29.0 {
                    &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15]
                } else {
                    &[0, 2, 4, 6, 8, 10, 12, 15]
                };
                for &i in indices {
                    c.draw_text(
                        P8600_16_HZ_LABELS[i],
                        g.plot_rect[0] + (i as f32 + 0.5) * bw,
                        bot_cy,
                        fs_hz,
                        0.01,
                        SilkAlign::Center,
                        Some((bw * if bw >= 29.0 { 0.86 } else { 1.70 }).max(12.0)),
                    );
                }
            }
            1 => {
                let bw = g.plot_rect[2] / P8600_EQ_BANDS as f32;
                let fs_hz = fs_bot.min(bw * 0.33).max(5.5);
                let indices: &[usize] = if bw >= 30.0 {
                    &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
                } else {
                    &[0, 2, 4, 6, 8, 10, 12]
                };
                for &i in indices {
                    c.draw_text(
                        P8600_13_HZ_LABELS[i],
                        g.plot_rect[0] + (i as f32 + 0.5) * bw,
                        bot_cy,
                        fs_hz,
                        0.01,
                        SilkAlign::Center,
                        Some((bw * if bw >= 30.0 { 0.86 } else { 1.70 }).max(12.0)),
                    );
                }
            }
            _ => {
                let l_cx = g.vu_l_rect[0] + g.vu_l_rect[2] * 0.5;
                let r_cx = g.vu_r_rect[0] + g.vu_r_rect[2] * 0.5;
                let vu_txt_w = (g.vu_l_rect[2] * 0.90).max(40.0);
                c.draw_text("VU L  -20  -6  0  +3", l_cx, bot_cy, fs_bot * 0.78, 0.02, SilkAlign::Center, Some(vu_txt_w));
                c.draw_text("VU R  -20  -6  0  +3", r_cx, bot_cy, fs_bot * 0.78, 0.02, SilkAlign::Center, Some(vu_txt_w));
                let br_bw = g.bridge_rect[2] / P8600_EQ_BANDS as f32;
                let fs_hz = fs_bot.min(br_bw * 0.36).max(5.5);
                let indices: &[usize] = if br_bw >= 30.0 {
                    &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
                } else {
                    &[0, 3, 6, 9, 12]
                };
                for &i in indices {
                    c.draw_text(
                        P8600_13_HZ_LABELS[i],
                        g.bridge_rect[0] + (i as f32 + 0.5) * br_bw,
                        bot_cy,
                        fs_hz,
                        0.01,
                        SilkAlign::Center,
                        Some((br_bw * if br_bw >= 30.0 { 0.86 } else { 2.20 }).max(14.0)),
                    );
                }
            }
        }

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (iw, ih) = (g.total_w.max(1), g.total_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.ink_w != iw || self.ink_h != ih {
            let (t, v, b) = create_r8_tex(device, "sonora_oel_pioneer_p8600_ink_r8", iw, ih);
            self.ink_tex = t;
            self.ink_view = v;
            self.ink_w = iw;
            self.ink_h = ih;
            self.ink_bytes = b;
        }
        self.rasterize_ink_cpu();
        self.ink_bytes as i64 - old_b
    }

    fn effective_eq_curve_norm(&self) -> [f32; P8600_EQ_BANDS] {
        let base = P8600_EASY_EQ_CURVES_13_DB[self.easy_eq.min(4) as usize];
        let mut out = [0.0_f32; P8600_EQ_BANDS];
        for (i, slot) in out.iter_mut().enumerate() {
            *slot = ((base[i] + fin0(self.user_eq_13_db[i])) / 10.0).clamp(-1.0, 1.0);
        }
        out
    }
}

impl DisplayController for OelPioneerP8600Controller {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes
            + self.ink_bytes
            + std::mem::size_of::<OelPioneerP8600Uniform>() as u64
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        if !self.panel_synced {
            self.volume_norm = fin0(norm).clamp(0.0, 1.0);
        }
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("p8600_oel_mode", PresetParamValue::Choice(i)) => self.oel_mode = (i as u8).min(2),
                ("p8600_oel_mode", PresetParamValue::Float(v)) => self.oel_mode = fin0(v).round().clamp(0.0, 2.0) as u8,
                ("p8600_easy_eq", PresetParamValue::Choice(i)) => self.easy_eq = (i as u8).min(4),
                ("p8600_easy_eq", PresetParamValue::Float(v)) => self.easy_eq = fin0(v).round().clamp(0.0, 4.0) as u8,
                ("p8600_oel_brightness", PresetParamValue::Float(v)) => self.oel_brightness = fin0(v).clamp(0.55, 1.35),
                _ => {}
            }
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("p8600_oel_mode".into(), self.oel_mode as f32),
            ("p8600_easy_eq".into(), self.easy_eq as f32),
            ("p8600_oel_brightness".into(), self.oel_brightness),
        ]
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        if !self.panel_synced {
            self.bbe_on = state.dbfb_enabled || !state.dsp_bypass;
        }
    }

    fn sync_pioneer_p8600_panel(
        &mut self,
        oel_mode: u8,
        easy_eq: u8,
        oel_brightness: f32,
        bbe_on: bool,
        auto_eq_on: bool,
        user_eq_13_db: [f32; P8600_EQ_BANDS],
        att_on: bool,
        pwr_off: bool,
        volume_norm: f32,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.oel_mode = oel_mode.min(2);
        self.easy_eq = easy_eq.min(4);
        self.oel_brightness = fin0(oel_brightness).clamp(0.55, 1.35);
        self.bbe_on = bbe_on;
        self.auto_eq_on = auto_eq_on;
        self.user_eq_13_db = user_eq_13_db;
        self.att_on = att_on;
        self.pwr_off = pwr_off;
        self.volume_norm = fin0(volume_norm).clamp(0.0, 1.0);
        if self.is_bare != is_bare_viewport {
            self.is_bare = is_bare_viewport;
            self.ink_key = None;
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.52],
            color_power: [
                0.10,
                0.90,
                1.00,
                (0.04 + 0.62 * self.audio.bounce_energy.clamp(0.0, 1.0))
                    * self.oel_brightness
                    * self.audio.signal_gate,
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
                controller::create_display_target(device, "sonora_oel_pioneer_p8600_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = P8600DisplayGeom::compute(self.out_w, self.out_h, self.is_bare);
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

        self.audio.step_audio(snap, dt_sec, self.pwr_off);
        let g = self.geom;
        let eq_norm = self.effective_eq_curve_norm();
        let u = OelPioneerP8600Uniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.top_rule_y, g.bot_rule_y],
            plot_rect: g.plot_rect,
            center_bar_rect: g.center_bar_rect,
            vu_l_rect: g.vu_l_rect,
            vu_r_rect: g.vu_r_rect,
            bridge_rect: g.bridge_rect,
            horiz_and_optics: [
                g.horizon_y,
                self.oel_brightness,
                self.audio.signal_gate,
                g.dock_clear_y as f32,
            ],
            panel_state: [
                self.oel_mode as f32,
                self.easy_eq as f32,
                self.audio.vu_l,
                self.audio.vu_r,
            ],
            stereo_ribbons: [
                self.audio.bar_l,
                self.audio.bar_r,
                self.audio.ribbon_cqt,
                self.audio.ribbon_wave,
            ],
            dynamics: [
                self.audio.punch,
                self.audio.phase_t,
                f32::from(self.bbe_on),
                f32::from(self.auto_eq_on),
            ],
            levels_16: pack_16(&self.audio.levels_16),
            peaks_16: pack_16(&self.audio.peaks_16),
            levels_13: pack_13(&self.audio.levels_13),
            peaks_13: pack_13(&self.audio.peaks_13),
            eq_curve_13: pack_13(&eq_norm),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_oel_pioneer_p8600_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}
