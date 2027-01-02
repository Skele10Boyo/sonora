use sonora_core::{fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "vfd_car_sony_blackpanel_dsp.rs"]
mod dsp;

pub use self::dsp::{
    compute_dbass_curve_13, BlackPanelAudioState, BlackPanelDisplayGeom,
    VfdCarSonyBlackPanelUniform, BANDS_13_M600_HZ, M600_13_HZ_LABELS, M600_ABP_PATTERN_LABELS,
    M600_BANDS, M600_DBASS_HUD_TAGS, M600_DSO_HUD_TAGS,
};
use self::dsp::{create_r8_tex, pack_13, InkCacheKey};

pub type VfdCarSonyBlackPanelGeometry = BlackPanelDisplayGeom;
pub type SonyBlackPanelAudioState = BlackPanelAudioState;

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdCarSonyBlackPanel`.
pub struct VfdCarSonyBlackPanelProvider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdCarSonyBlackPanelProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_sony_blackpanel_bgl"),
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
            include_str!("../shaders/vfd_car_sony_blackpanel.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_car_sony_blackpanel_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL vfd_car_sony_blackpanel] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for vfd_car_sony_blackpanel: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_sony_blackpanel_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdCarSonyBlackPanelProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VfdCarSonyBlackPanel
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VfdCarSonyBlackPanelController::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel multi-color FL controller for `car-sony-blackpanel`.
pub struct VfdCarSonyBlackPanelController {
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
    geom: BlackPanelDisplayGeom,
    pub audio: BlackPanelAudioState,
    abp_pattern: u8,
    dbass_level: u8,
    dso_stage: u8,
    fl_brightness: f32,
    rep_on: bool,
    shuf_on: bool,
    att_on: bool,
    pwr_off: bool,
    volume_norm: f32,
    panel_synced: bool,
    is_bare: bool,
}

impl VfdCarSonyBlackPanelController {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_sony_blackpanel_bg"),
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
        let (init_w, init_h) = (720, 200);
        let (tex, view, out_bytes) = controller::create_display_target(
            device,
            "sonora_vfd_sony_blackpanel_out",
            init_w,
            init_h,
        );
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_sony_blackpanel_uniform"),
            size: std::mem::size_of::<VfdCarSonyBlackPanelUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = BlackPanelDisplayGeom::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) = create_r8_tex(
            device,
            "sonora_vfd_sony_blackpanel_ink_r8",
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
            audio: BlackPanelAudioState::default(),
            abp_pattern: 0,
            dbass_level: 2,
            dso_stage: 2,
            fl_brightness: 1.0,
            rep_on: true,
            shuf_on: true,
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
            abp_pattern: self.abp_pattern,
            dbass_level: self.dbass_level,
            dso_stage: self.dso_stage,
            rep_on: self.rep_on,
            shuf_on: self.shuf_on,
            att_on: self.att_on,
            pwr_off: self.pwr_off,
        }
    }

    fn active_rta_rect(&self) -> [f32; 4] {
        match self.abp_pattern {
            0 => self.geom.rta_mode0_rect,
            1 => self.geom.rta_mode1_rect,
            _ => self.geom.rta_mode2_rect,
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
        let fs_top = (top_h * 0.42).clamp(6.0, 36.0);
        let fs_bot = (bot_h * 0.39).clamp(5.6, 30.0);
        let db_tag = M600_DBASS_HUD_TAGS[self.dbass_level.min(3) as usize];
        let dso_tag = M600_DSO_HUD_TAGS[self.dso_stage.min(3) as usize];
        let rta = self.active_rta_rect();
        let abp_pattern = self.abp_pattern;
        let rep_on = self.rep_on;
        let shuf_on = self.shuf_on;
        let att_on = self.att_on;
        let pwr_off = self.pwr_off;

        let mut c = DeckSilkscreenCanvas::new(
            &mut self.ink_cpu,
            iw as usize,
            ih as usize,
            shared_sans_bold(),
        );

        let left_x = g.motion_l_rect[0];
        let right_x = g.motion_r_rect[0] + g.motion_r_rect[2];
        let max_l_w = (g.dbass_meter_rect[0] - left_x - 8.0).max(60.0);
        let hdr_l = if g.total_w < 520 {
            "ABP \u{00b7} CDX-M600"
        } else if abp_pattern == 2 && g.total_w >= 760 {
            "ACTIVE BLACK PANEL \u{00b7} CDX-M600 \u{00b7} CD TEXT"
        } else {
            "ACTIVE BLACK PANEL \u{00b7} CDX-M600"
        };
        c.draw_text(hdr_l, left_x, top_cy, fs_top * 0.78, 0.03, SilkAlign::Left, Some(max_l_w));

        let db_right = g.dbass_meter_rect[0] + g.dbass_meter_rect[2];
        let max_r_w = (right_x - db_right - 10.0).max(80.0);
        let rep_s = if rep_on { "[REP] " } else { "" };
        let shuf_s = if shuf_on { "[SHUF] " } else { "" };
        let hdr_r = if pwr_off {
            "BLACK PANEL OFF".to_string()
        } else if att_on {
            format!("[{db_tag}] [{dso_tag}] ATT -20dB")
        } else if g.total_w < 580 {
            format!("[{db_tag}] [{dso_tag}]")
        } else {
            format!("[{db_tag}] [{dso_tag}] {rep_s}{shuf_s}50Wx4")
        };
        c.draw_text(&hdr_r, right_x, top_cy, fs_top * 0.70, 0.025, SilkAlign::Right, Some(max_r_w));

        let bw = rta[2] / M600_BANDS as f32;
        let fs_hz = fs_bot.min(bw * 0.34).max(5.5);
        let indices: &[usize] = if bw >= 26.0 {
            &[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
        } else {
            &[0, 2, 4, 6, 8, 10, 12]
        };
        for &i in indices {
            c.draw_text(
                M600_13_HZ_LABELS[i],
                rta[0] + (i as f32 + 0.5) * bw,
                bot_cy,
                fs_hz,
                0.01,
                SilkAlign::Center,
                Some((bw * if bw >= 26.0 { 0.88 } else { 1.72 }).max(12.0)),
            );
        }

        if self.abp_pattern == 0 {
            c.draw_text(
                if g.dso_rect[2] < 110.0 { "DSO" } else { "DSO STAGE" },
                g.dso_cx,
                bot_cy,
                fs_bot * 0.76,
                0.04,
                SilkAlign::Center,
                Some((g.dso_rect[2] * 0.90).max(32.0)),
            );
        } else if self.abp_pattern == 1 {
            c.draw_text("L", g.ladder_l_rect[0] + g.ladder_l_rect[2] * 0.5, bot_cy, fs_bot * 0.82, 0.01, SilkAlign::Center, Some(g.ladder_l_rect[2]));
            c.draw_text("R", g.ladder_r_rect[0] + g.ladder_r_rect[2] * 0.5, bot_cy, fs_bot * 0.82, 0.01, SilkAlign::Center, Some(g.ladder_r_rect[2]));
        }

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (iw, ih) = (g.total_w.max(1), g.total_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.ink_w != iw || self.ink_h != ih {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_sony_blackpanel_ink_r8", iw, ih);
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

impl DisplayController for VfdCarSonyBlackPanelController {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes
            + self.ink_bytes
            + std::mem::size_of::<VfdCarSonyBlackPanelUniform>() as u64
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        if !self.panel_synced {
            self.volume_norm = fin0(norm).clamp(0.0, 1.0);
        }
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("m600_abp_pattern", PresetParamValue::Choice(i)) => self.abp_pattern = (i as u8).min(2),
                ("m600_abp_pattern", PresetParamValue::Float(v)) => self.abp_pattern = fin0(v).round().clamp(0.0, 2.0) as u8,
                ("m600_dbass_level", PresetParamValue::Choice(i)) => self.dbass_level = (i as u8).min(3),
                ("m600_dbass_level", PresetParamValue::Float(v)) => self.dbass_level = fin0(v).round().clamp(0.0, 3.0) as u8,
                ("m600_dso_stage", PresetParamValue::Choice(i)) => self.dso_stage = (i as u8).min(3),
                ("m600_dso_stage", PresetParamValue::Float(v)) => self.dso_stage = fin0(v).round().clamp(0.0, 3.0) as u8,
                _ => {}
            }
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("m600_abp_pattern".into(), self.abp_pattern as f32),
            ("m600_dbass_level".into(), self.dbass_level as f32),
            ("m600_dso_stage".into(), self.dso_stage as f32),
        ]
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        if !self.panel_synced {
            if state.dbfb_enabled {
                self.dbass_level = self.dbass_level.max(2);
            }
        }
    }

    fn sync_sony_blackpanel_panel(
        &mut self, abp_pattern: u8, dbass_level: u8, dso_stage: u8, fl_brightness: f32,
        rep_on: bool, shuf_on: bool, att_on: bool, pwr_off: bool, volume_norm: f32,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.abp_pattern = abp_pattern.min(2);
        self.dbass_level = dbass_level.min(3);
        self.dso_stage = dso_stage.min(3);
        self.fl_brightness = fin0(fl_brightness).clamp(0.55, 1.35);
        self.rep_on = rep_on;
        self.shuf_on = shuf_on;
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
                0.08,
                0.86,
                1.00,
                (0.04 + 0.64 * self.audio.bounce_energy.clamp(0.0, 1.0))
                    * self.fl_brightness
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
                controller::create_display_target(device, "sonora_vfd_sony_blackpanel_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = BlackPanelDisplayGeom::compute(self.out_w, self.out_h, self.is_bare);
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

        self.audio.step_audio(snap, dt_sec, self.dbass_level, self.pwr_off);
        let g = self.geom;
        let db_curve = compute_dbass_curve_13(self.dbass_level, self.audio.master_rms);
        let u = VfdCarSonyBlackPanelUniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.top_rule_y, g.bot_rule_y],
            dbass_meter_rect: g.dbass_meter_rect,
            motion_l_rect: g.motion_l_rect,
            motion_r_rect: g.motion_r_rect,
            rta_rect: self.active_rta_rect(),
            dso_rect: g.dso_rect,
            ladder_l_rect: g.ladder_l_rect,
            ladder_r_rect: g.ladder_r_rect,
            dso_and_optics: [g.dso_cx, g.dso_cy, self.fl_brightness, self.audio.signal_gate],
            panel_state: [
                self.abp_pattern as f32,
                self.dbass_level as f32,
                self.dso_stage as f32,
                g.dock_clear_y as f32,
            ],
            stereo_state: [
                self.audio.meter_l,
                self.audio.meter_r,
                self.audio.stereo_width,
                self.audio.motion_phase,
            ],
            dynamics: [
                self.audio.punch,
                self.audio.master_rms,
                f32::from(self.rep_on),
                f32::from(self.shuf_on),
            ],
            levels_13: pack_13(&self.audio.levels_13),
            peaks_13: pack_13(&self.audio.peaks_13),
            dbass_curve_13: pack_13(&db_curve),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_sony_blackpanel_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}
