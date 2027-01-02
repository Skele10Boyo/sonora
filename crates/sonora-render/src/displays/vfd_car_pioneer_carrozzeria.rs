use sonora_core::{fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "vfd_car_pioneer_carrozzeria_dsp.rs"]
mod dsp;

pub use self::dsp::{
    CarrozzeriaAudioState, CarrozzeriaDisplayGeom, CarrozzeriaFhp999VfdUniform,
    VfdCarPioneerCarrozzeriaGeometry, BANDS_15_CARROZZERIA_HZ, CARROZZERIA_HZ_LABELS,
    CARROZZERIA_LADDER_SEGS, CARROZZERIA_NUM_BANDS, CARROZZERIA_SFC_CURVES_15_DB,
    CARROZZERIA_SFC_LABELS, CARROZZERIA_THEATER_LABELS,
};
use self::dsp::{create_r8_tex, pack_15, InkCacheKey};

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdCarPioneerCarrozzeria`.
pub struct VfdCarPioneerCarrozzeriaProvider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdCarPioneerCarrozzeriaProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_car_pioneer_carrozzeria_bgl"),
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
            include_str!("../shaders/vfd_car_pioneer_carrozzeria.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_car_pioneer_carrozzeria_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL vfd_car_pioneer_carrozzeria] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for vfd_car_pioneer_carrozzeria: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_car_pioneer_carrozzeria_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdCarPioneerCarrozzeriaProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VfdCarPioneerCarrozzeria
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(CarrozzeriaFhp999Controller::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel panoramic 15-band 3D Theater OEL/VFD controller for `car-pioneer-carrozzeria`.
pub struct CarrozzeriaFhp999Controller {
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
    geom: CarrozzeriaDisplayGeom,
    pub audio: CarrozzeriaAudioState,
    theater_mode: u8,
    sfc_mode: u8,
    oel_dimmer: f32,
    auto_eq_on: bool,
    eq_enabled: bool,
    mdlp_rec: bool,
    preset_idx: u8,
    user_eq_offset_db: [f32; CARROZZERIA_NUM_BANDS],
    att_on: bool,
    pwr_off: bool,
    volume_norm: f32,
    panel_synced: bool,
    is_bare: bool,
}

pub type VfdCarPioneerCarrozzeriaController = CarrozzeriaFhp999Controller;

impl CarrozzeriaFhp999Controller {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_car_pioneer_carrozzeria_bg"),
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
        let (init_w, init_h) = (534, 230);
        let (tex, view, out_bytes) = controller::create_display_target(
            device,
            "sonora_vfd_car_pioneer_carrozzeria_out",
            init_w,
            init_h,
        );
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_car_pioneer_carrozzeria_uniform"),
            size: std::mem::size_of::<CarrozzeriaFhp999VfdUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = CarrozzeriaDisplayGeom::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) = create_r8_tex(
            device,
            "sonora_vfd_car_pioneer_carrozzeria_ink_r8",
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
            audio: CarrozzeriaAudioState::default(),
            theater_mode: 0,
            sfc_mode: 0,
            oel_dimmer: 1.0,
            auto_eq_on: true,
            eq_enabled: true,
            mdlp_rec: false,
            preset_idx: 0,
            user_eq_offset_db: [0.0; CARROZZERIA_NUM_BANDS],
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
            theater_mode: self.theater_mode,
            sfc_mode: self.sfc_mode,
            auto_eq_on: self.auto_eq_on,
            mdlp_rec: self.mdlp_rec,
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
        let fs_top = (top_h * 0.42).clamp(6.5, 42.0);
        let fs_bot = (bot_h * 0.40).clamp(5.5, 36.0);
        let sfc_name = CARROZZERIA_SFC_LABELS[self.sfc_mode.min(4) as usize];

        let mut c = DeckSilkscreenCanvas::new(
            &mut self.ink_cpu,
            iw as usize,
            ih as usize,
            shared_sans_bold(),
        );

        let pad_x = g.l_ladder_rect[0];
        let right_x = g.r_ladder_rect[0] + g.r_ladder_rect[2];
        let inner_w = (right_x - pad_x).max(200.0);

        // Top telemetry bar with compact fallback for narrow viewports (e.g. 320px/390px).
        let hdr_l = if g.total_w < 500 {
            "CARROZZERIA \u{00b7} DSP"
        } else {
            "CARROZZERIA \u{00b7} DSP STUDIO"
        };
        c.draw_text(
            hdr_l,
            pad_x,
            top_cy,
            fs_top * 0.80,
            0.04,
            SilkAlign::Left,
            Some((inner_w * 0.38).max(80.0)),
        );

        let md_tag = if self.mdlp_rec { "[MD REC]" } else { "[MDLP]" };
        let eq_tag = if self.auto_eq_on { " [AUTO-EQ]" } else { "" };
        let hdr_r = if self.pwr_off {
            "STANDBY".to_string()
        } else if self.att_on {
            format!("{md_tag} [SFC: {sfc_name}] ATT -20dB")
        } else if g.total_w < 540 {
            format!("{md_tag} SFC:{sfc_name} 50Wx4")
        } else {
            format!("{md_tag} [SFC: {sfc_name}]{eq_tag} MOSFET 50Wx4")
        };
        c.draw_text(
            &hdr_r,
            right_x,
            top_cy,
            fs_top * 0.72,
            0.03,
            SilkAlign::Right,
            Some((inner_w * 0.58).max(110.0)),
        );

        // Left/Right stereo ladder labels and dB scale ticks along upper theater stage.
        let fs_tick = (g.l_ladder_rect[3] * 0.088).clamp(5.2, 30.0);
        let l_cx = g.l_ladder_rect[0] + g.l_ladder_rect[2] * 0.5;
        let r_cx = g.r_ladder_rect[0] + g.r_ladder_rect[2] * 0.5;
        c.draw_text("L", l_cx, g.ladder_hdr_y, fs_tick * 1.10, 0.02, SilkAlign::Center, Some(g.l_ladder_rect[2] + 6.0));
        c.draw_text("R", r_cx, g.ladder_hdr_y, fs_tick * 1.10, 0.02, SilkAlign::Center, Some(g.r_ladder_rect[2] + 6.0));

        let st_y = g.stage_rect[1];
        let st_h = (g.horizon_y - st_y).max(24.0);
        for (lbl, frac) in [("0", 0.04_f32), ("-6", 0.34), ("-12", 0.64), ("-24", 0.94)] {
            c.draw_text(
                lbl,
                g.db_tick_x,
                (st_y + st_h * frac).round(),
                fs_tick * 0.88,
                0.02,
                SilkAlign::Right,
                Some(g.db_tick_w),
            );
        }

        // Bottom 15 centered Hz labels aligned 1:1 with stage pillars.
        let bw = g.stage_rect[2] / CARROZZERIA_NUM_BANDS as f32;
        let fs_hz = fs_bot.min(bw * 0.31).max(5.0);
        for (i, &lbl) in CARROZZERIA_HZ_LABELS.iter().enumerate() {
            c.draw_text(
                lbl,
                g.stage_rect[0] + (i as f32 + 0.5) * bw,
                bot_cy,
                fs_hz,
                0.01,
                SilkAlign::Center,
                Some((bw * 0.84).max(8.0)),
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
            let (t, v, b) = create_r8_tex(
                device,
                "sonora_vfd_car_pioneer_carrozzeria_ink_r8",
                iw,
                ih,
            );
            self.ink_tex = t;
            self.ink_view = v;
            self.ink_w = iw;
            self.ink_h = ih;
            self.ink_bytes = b;
        }
        self.rasterize_ink_cpu();
        self.ink_bytes as i64 - old_b
    }

    fn effective_sfc_norm(&self) -> [f32; CARROZZERIA_NUM_BANDS] {
        let mut out = [0.0_f32; CARROZZERIA_NUM_BANDS];
        if !self.eq_enabled {
            return out;
        }
        let base = CARROZZERIA_SFC_CURVES_15_DB[self.sfc_mode.min(4) as usize];
        for (i, slot) in out.iter_mut().enumerate() {
            *slot = ((base[i] + fin0(self.user_eq_offset_db[i])) / 10.0).clamp(-1.0, 1.0);
        }
        out
    }
}

impl DisplayController for CarrozzeriaFhp999Controller {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes
            + self.ink_bytes
            + std::mem::size_of::<CarrozzeriaFhp999VfdUniform>() as u64
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        if !self.panel_synced {
            self.volume_norm = fin0(norm).clamp(0.0, 1.0);
        }
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("fhp999_disp_theater", PresetParamValue::Choice(i)) => {
                    self.theater_mode = (i as u8).min(2);
                }
                ("fhp999_disp_theater", PresetParamValue::Float(v)) => {
                    self.theater_mode = fin0(v).round().clamp(0.0, 2.0) as u8;
                }
                ("fhp999_sfc_mode", PresetParamValue::Choice(i)) => {
                    self.sfc_mode = (i as u8).min(4);
                }
                ("fhp999_sfc_mode", PresetParamValue::Float(v)) => {
                    self.sfc_mode = fin0(v).round().clamp(0.0, 4.0) as u8;
                }
                ("fhp999_oel_dimmer", PresetParamValue::Float(v)) => {
                    self.oel_dimmer = fin0(v).clamp(0.55, 1.35);
                }
                _ => {}
            }
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("fhp999_disp_theater".into(), self.theater_mode as f32),
            ("fhp999_sfc_mode".into(), self.sfc_mode as f32),
            ("fhp999_oel_dimmer".into(), self.oel_dimmer),
        ]
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        if !self.panel_synced {
            self.eq_enabled = !state.dsp_bypass;
        }
    }

    fn sync_pioneer_carrozzeria_panel(
        &mut self,
        theater_mode: u8,
        sfc_mode: u8,
        oel_dimmer: f32,
        auto_eq_on: bool,
        eq_enabled: bool,
        mdlp_rec: bool,
        preset_idx: u8,
        user_eq_offset_db: [f32; CARROZZERIA_NUM_BANDS],
        att_on: bool,
        pwr_off: bool,
        volume_norm: f32,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.theater_mode = theater_mode.min(2);
        self.sfc_mode = sfc_mode.min(4);
        self.oel_dimmer = fin0(oel_dimmer).clamp(0.55, 1.35);
        self.auto_eq_on = auto_eq_on;
        self.eq_enabled = eq_enabled;
        self.mdlp_rec = mdlp_rec;
        self.preset_idx = preset_idx.min(5);
        self.user_eq_offset_db = user_eq_offset_db;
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
            pos_radius: [0.0, 0.04, 0.14, 0.50],
            color_power: [
                0.22,
                0.84,
                1.00,
                (0.04 + 0.60 * self.audio.bounce_energy.clamp(0.0, 1.0))
                    * self.oel_dimmer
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
            let (tex, view, new_out) = controller::create_display_target(
                device,
                "sonora_vfd_car_pioneer_carrozzeria_out",
                w,
                h,
            );
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = CarrozzeriaDisplayGeom::compute(self.out_w, self.out_h, self.is_bare);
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
        let sfc_norm = self.effective_sfc_norm();
        let u = CarrozzeriaFhp999VfdUniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.top_rule_y, g.bot_rule_y],
            stage_rect: g.stage_rect,
            l_ladder_rect: g.l_ladder_rect,
            r_ladder_rect: g.r_ladder_rect,
            horiz_and_optics: [
                g.horizon_y,
                self.oel_dimmer,
                self.audio.signal_gate,
                g.dock_clear_y as f32,
            ],
            panel_state: [
                self.theater_mode as f32,
                self.sfc_mode as f32,
                self.audio.vu_l,
                self.audio.vu_r,
            ],
            dynamics: [
                self.audio.punch,
                self.audio.phase_t,
                f32::from(self.auto_eq_on),
                f32::from(self.att_on),
            ],
            levels_mid_16: pack_15(&self.audio.levels_mid),
            levels_l_16: pack_15(&self.audio.levels_l),
            levels_r_16: pack_15(&self.audio.levels_r),
            peaks_16: pack_15(&self.audio.peaks),
            sfc_16: pack_15(&sfc_norm),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_car_pioneer_carrozzeria_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}
