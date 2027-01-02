use sonora_core::{fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "vfd_alpine_7909_stack_dsp.rs"]
mod dsp;

pub use self::dsp::{
    compute_sfc_curve_11, Alpine7909AudioState, Alpine7909DisplayGeom, VfdAlpine7909Uniform,
    A7909_DISP_MODE_LABELS, A7909_SFC_CONTOURS_DB, A7909_SFC_HUD_TAGS, ALPINE_3347_BANDS,
    ALPINE_3347_HZ_LABELS, ALPINE_3347_MEM_LABELS, ALPINE_3347_MEM_PRESETS_DB, ALPINE_3347_SEGS,
    BANDS_11_ALPINE_3347_HZ, LOWER_VFD_V_START, UPPER_VFD_V_END, UPPER_VFD_WIDTH_RATIO,
};
use self::dsp::{create_r8_tex, pack_11, InkCacheKey};

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdCarAlpine7909Stack`.
pub struct VfdCarAlpine7909Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdCarAlpine7909Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_alpine_7909_bgl"),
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
            include_str!("../shaders/vfd_alpine_7909_stack.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_alpine_7909_stack_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!("[WGSL vfd_alpine_7909_stack] {:?} at {:?}: {}", m.message_type, m.location, m.message);
            }
            panic!("WGSL validation failed for vfd_alpine_7909_stack: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_alpine_7909_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdCarAlpine7909Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VfdCarAlpine7909Stack
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VfdCarAlpine7909Controller::new(device, self.bgl.clone(), self.pipeline.clone()))
    }
}

/// Bespoke Dual-Window Emerald VFD controller for `car-alpine-7909` (`Juba 7909J + 3347 Stack`).
pub struct VfdCarAlpine7909Controller {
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
    geom: Alpine7909DisplayGeom,
    pub audio: Alpine7909AudioState,
    sfc_venue: u8,
    disp_mode: u8,
    vfd_luminance: f32,
    bbe_on: bool,
    subw_mode: u8,
    dap_on: bool,
    mem_idx: u8,
    selected_band: u8,
    user_eq_db: [f32; ALPINE_3347_BANDS],
    pwr_off: bool,
    panel_synced: bool,
    is_bare: bool,
}

impl VfdCarAlpine7909Controller {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_alpine_7909_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(out_v) },
                wgpu::BindGroupEntry { binding: 1, resource: ubo.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(ink_v) },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (640, 260);
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_vfd_alpine_7909_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_alpine_7909_uniform"),
            size: std::mem::size_of::<VfdAlpine7909Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = Alpine7909DisplayGeom::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) =
            create_r8_tex(device, "sonora_vfd_alpine_7909_ink_r8", geom.total_w, geom.total_h);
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
            audio: Alpine7909AudioState::default(),
            sfc_venue: 1,
            disp_mode: 0,
            vfd_luminance: 1.0,
            bbe_on: true,
            subw_mode: 1,
            dap_on: true,
            mem_idx: 0,
            selected_band: 5,
            user_eq_db: ALPINE_3347_MEM_PRESETS_DB[0],
            pwr_off: false,
            panel_synced: false,
            is_bare: false,
        }
    }

    fn current_ink_key(&self) -> InkCacheKey {
        let sel = self.selected_band.min((ALPINE_3347_BANDS - 1) as u8) as usize;
        InkCacheKey {
            out_w: self.out_w,
            out_h: self.out_h,
            is_bare: self.is_bare,
            sfc_venue: self.sfc_venue,
            disp_mode: self.disp_mode,
            bbe_on: self.bbe_on,
            subw_mode: self.subw_mode,
            mem_idx: self.mem_idx,
            dap_on: self.dap_on,
            selected_band: sel as u8,
            sel_gain_q: (self.user_eq_db[sel] * 2.0).round() as i16,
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

        let sfc_tag = A7909_SFC_HUD_TAGS[self.sfc_venue.min(4) as usize];
        let mem_tag = ALPINE_3347_MEM_LABELS[self.mem_idx.min(3) as usize];
        let sel = self.selected_band.min((ALPINE_3347_BANDS - 1) as u8) as usize;
        let sel_lbl = ALPINE_3347_HZ_LABELS[sel];
        let sel_db = self.user_eq_db[sel];
        let pwr_off = self.pwr_off;
        let is_bare = self.is_bare;

        let mut c = DeckSilkscreenCanvas::new(
            &mut self.ink_cpu,
            iw as usize,
            ih as usize,
            shared_sans_bold(),
        );

        // --- Upper 7909J Readout Ink ---
        let up_wf = g.up_w as f32;
        let up_pad_x = g.up_pills[0][0];
        let up_top_cy = (g.up_y0 + g.up_h * 0.29).round();
        let fs_up_hdr = (g.up_h * 0.26).clamp(6.0, 28.0);
        let up_hdr_max = (g.up_seg7_rect[0] - up_pad_x - 8.0).max(40.0);
        let up_hdr = if up_wf < 420.0 {
            "JUBA 7909J \u{00b7} 18-BIT"
        } else {
            "JUBA 7909J \u{00b7} DUAL 18-BIT 8X OS"
        };
        c.draw_text(up_hdr, up_pad_x, up_top_cy, fs_up_hdr, 0.03, SilkAlign::Left, Some(up_hdr_max));

        for (i, txt) in ["CDS", "D.A.P."].iter().enumerate() {
            let p = g.up_pills[i];
            let fs_p = (p[3] * 0.56).clamp(5.5, 22.0);
            c.draw_text(txt, p[0] + p[2] * 0.5, p[1] + p[3] * 0.52, fs_p, 0.03, SilkAlign::Center, Some((p[2] - 4.0).max(12.0)));
        }
        let db_x = g.up_seg7_rect[0] + g.up_seg7_rect[2] + 4.0;
        let db_max = (g.up_lr_bar_rect[0] - db_x - 14.0).max(14.0);
        c.draw_text(
            "dB",
            db_x,
            g.up_seg7_rect[1] + g.up_seg7_rect[3] * 0.72,
            (g.up_seg7_rect[3] * 0.34).clamp(5.5, 24.0),
            0.02,
            SilkAlign::Left,
            Some(db_max),
        );
        let lr_lbl_x = g.up_lr_bar_rect[0] - 4.0;
        let fs_lr = (g.up_lr_bar_rect[3] * 0.32).clamp(5.5, 22.0);
        c.draw_text("L", lr_lbl_x, g.up_lr_bar_rect[1] + g.up_lr_bar_rect[3] * 0.25, fs_lr, 0.0, SilkAlign::Right, Some(14.0));
        c.draw_text("R", lr_lbl_x, g.up_lr_bar_rect[1] + g.up_lr_bar_rect[3] * 0.75, fs_lr, 0.0, SilkAlign::Right, Some(14.0));

        // --- Lower 3347 Panoramic Analyzer Ink ---
        let lo_hdr_cy = (g.lo_y0 + g.top_strip_h * 0.50).round();
        let fs_lo_hdr = (g.top_strip_h * 0.44).clamp(6.0, 32.0);
        let lo_hdr_x = g.bands_rect[0];
        let lo_hdr_max = (g.lo_pills[0][0] - lo_hdr_x - 10.0).max(60.0);
        let lo_hdr = if pwr_off {
            "ALPINE 3347 \u{00b7} STANDBY".to_string()
        } else if is_bare && g.total_w >= 900 {
            format!("ALPINE 3347 \u{00b7} {sfc_tag} \u{00b7} {sel_lbl} {sel_db:+.0}dB")
        } else if g.total_w < 500 {
            format!("3347 \u{00b7} {sfc_tag}")
        } else {
            format!("ALPINE 3347 \u{00b7} {sfc_tag}")
        };
        c.draw_text(&lo_hdr, lo_hdr_x, lo_hdr_cy, fs_lo_hdr * 0.80, 0.03, SilkAlign::Left, Some(lo_hdr_max));

        let pills = ["BBE", "S.F.C.", mem_tag, "SUBW"];
        for (i, &lbl) in pills.iter().enumerate() {
            let p = g.lo_pills[i];
            let fs_p = (p[3] * 0.54).clamp(5.5, 24.0);
            c.draw_text(lbl, p[0] + p[2] * 0.5, p[1] + p[3] * 0.52, fs_p, 0.025, SilkAlign::Center, Some((p[2] - 4.0).max(12.0)));
        }

        if g.bands_rect[0] >= 24.0 {
            let fs_db = (g.bands_rect[3] * 0.082).clamp(5.5, 28.0);
            let tx = g.bands_rect[0] - 5.0;
            let mw = (g.bands_rect[0] - 7.0).max(14.0);
            c.draw_text("+12", tx, g.bands_rect[1] + fs_db * 0.55, fs_db, 0.01, SilkAlign::Right, Some(mw));
            c.draw_text("0dB", tx, g.bands_rect[1] + g.bands_rect[3] * 0.50, fs_db, 0.01, SilkAlign::Right, Some(mw));
            c.draw_text("-12", tx, g.bands_rect[1] + g.bands_rect[3] - fs_db * 0.55, fs_db, 0.01, SilkAlign::Right, Some(mw));
        }

        let bot_cy = (g.total_h as f32 - g.bot_strip_h * 0.48).round();
        let bw = g.bands_rect[2] / ALPINE_3347_BANDS as f32;
        let fs_hz = (g.bot_strip_h * 0.46).clamp(5.5, 28.0).min(bw * 0.36).max(5.5);
        for (i, &hz) in ALPINE_3347_HZ_LABELS.iter().enumerate() {
            c.draw_text(
                hz,
                g.bands_rect[0] + (i as f32 + 0.5) * bw,
                bot_cy,
                fs_hz,
                0.01,
                SilkAlign::Center,
                Some((bw - 2.0).max(12.0)),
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
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_alpine_7909_ink_r8", iw, ih);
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

impl DisplayController for VfdCarAlpine7909Controller {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdAlpine7909Uniform>() as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("a7909_sfc_venue", PresetParamValue::Choice(i)) => self.sfc_venue = (i as u8).min(4),
                ("a7909_sfc_venue", PresetParamValue::Float(v)) => self.sfc_venue = fin0(v).round().clamp(0.0, 4.0) as u8,
                ("a7909_disp_mode", PresetParamValue::Choice(i)) => self.disp_mode = (i as u8).min(2),
                ("a7909_disp_mode", PresetParamValue::Float(v)) => self.disp_mode = fin0(v).round().clamp(0.0, 2.0) as u8,
                ("a7909_blackout_dim", PresetParamValue::Float(v)) => self.vfd_luminance = fin0(v).clamp(0.55, 1.35),
                _ => {}
            }
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("a7909_sfc_venue".into(), self.sfc_venue as f32),
            ("a7909_disp_mode".into(), self.disp_mode as f32),
            ("a7909_blackout_dim".into(), self.vfd_luminance),
        ]
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        if !self.panel_synced && state.dbfb_enabled {
            self.bbe_on = true;
        }
    }

    fn sync_alpine_7909_panel(
        &mut self,
        sfc_venue: u8,
        disp_mode: u8,
        vfd_luminance: f32,
        bbe_on: bool,
        subw_mode: u8,
        dap_on: bool,
        mem_idx: u8,
        selected_band: u8,
        user_eq_db: [f32; ALPINE_3347_BANDS],
        pwr_off: bool,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.sfc_venue = sfc_venue.min(4);
        self.disp_mode = disp_mode.min(2);
        self.vfd_luminance = fin0(vfd_luminance).clamp(0.55, 1.35);
        self.bbe_on = bbe_on;
        self.subw_mode = subw_mode.min(2);
        self.dap_on = dap_on;
        self.mem_idx = mem_idx.min(3);
        self.selected_band = selected_band.min((ALPINE_3347_BANDS - 1) as u8);
        self.user_eq_db = user_eq_db;
        self.pwr_off = pwr_off;
        if self.is_bare != is_bare_viewport {
            self.is_bare = is_bare_viewport;
            self.ink_key = None;
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.56],
            color_power: [
                0.063,
                0.941,
                0.314,
                (0.04 + 0.62 * self.audio.bounce_energy.clamp(0.0, 1.0))
                    * self.vfd_luminance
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
                controller::create_display_target(device, "sonora_vfd_alpine_7909_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = Alpine7909DisplayGeom::compute(self.out_w, self.out_h, self.is_bare);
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
                wgpu::Extent3d { width: self.ink_w, height: self.ink_h, depth_or_array_layers: 1 },
            );
            self.ink_dirty = false;
        }

        self.audio.step_audio(snap, dt_sec, self.sfc_venue, &self.user_eq_db, self.bbe_on, self.pwr_off);
        let g = self.geom;
        let sfc_curve = compute_sfc_curve_11(self.sfc_venue, &self.user_eq_db);
        let u = VfdAlpine7909Uniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.dock_clear_y as f32, g.up_w as f32],
            upper_bounds: [g.up_y0, g.up_h, g.lo_y0, g.lo_h],
            lo_rules: [g.lo_top_rule_y, g.lo_bot_rule_y, self.selected_band as f32, f32::from(self.pwr_off)],
            up_seg7_rect: g.up_seg7_rect,
            up_lr_bar_rect: g.up_lr_bar_rect,
            bands_rect: g.bands_rect,
            optics: [self.vfd_luminance, self.audio.signal_gate, self.audio.punch, self.audio.peak_db_tenths as f32],
            panel_a: [self.sfc_venue as f32, self.disp_mode as f32, f32::from(self.bbe_on), self.subw_mode as f32],
            panel_b: [self.mem_idx as f32, f32::from(self.dap_on), self.audio.meter_l, self.audio.meter_r],
            up_pills: g.up_pills,
            lo_pills: g.lo_pills,
            levels_mid_11: pack_11(&self.audio.levels_mid_11),
            peaks_mid_11: pack_11(&self.audio.peaks_mid_11),
            levels_l_11: pack_11(&self.audio.levels_l_11),
            levels_r_11: pack_11(&self.audio.levels_r_11),
            peaks_l_11: pack_11(&self.audio.peaks_l_11),
            peaks_r_11: pack_11(&self.audio.peaks_r_11),
            sfc_curve_11: pack_11(&sfc_curve),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_alpine_7909_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}
