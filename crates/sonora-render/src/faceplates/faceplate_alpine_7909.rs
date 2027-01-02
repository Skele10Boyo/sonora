use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_alpine_7909_stack::{
    A7909_DISP_MODE_LABELS, A7909_SFC_HUD_TAGS, ALPINE_3347_HZ_LABELS,
    ALPINE_3347_MEM_LABELS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_alpine_7909_layout.rs"]
mod layout;

pub use self::layout::{
    Alpine7909Layout, Alpine7909State, Alpine7909Uniform, A7909_LUMINANCE_CYCLE,
    ALPINE_7909_DECK_REF_H, ALPINE_7909_DECK_REF_W, ALPINE_7909_SILK_AR, ALPINE_BADGE_AR,
    LOWER_VFD_REF_H, LOWER_VFD_REF_W, UPPER_VFD_REF_H, UPPER_VFD_REF_W,
};

const CHICLET_DIGITS: [&str; 6] = ["1", "2", "3", "4", "5", "6"];
const SUBW_TAGS: [&str; 3] = ["SUBW: OFF", "SUBW: 0\u{00b0} NORM", "SUBW: 180\u{00b0} REV"];

/// Bespoke 1990 Alpine Juba 7909J + 3347 Copper-Chassis Twin-DIN Pull-Out Reference Stack.
pub struct Alpine7909Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_alpine: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: Alpine7909State,
    hovered_btn: i32,
    hovered_knob: i32,
    drag_knob: Option<f32>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl Alpine7909Faceplate {
    pub fn new_with_cache(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        decal_cache: &mut BrandDecalCache,
        materials: &Arc<OpticalMaterialPack>,
    ) -> Self {
        let vis = wgpu::ShaderStages::FRAGMENT;
        let tex_e = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: vis, count: None,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
            },
        };
        let smp_e = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: vis, count: None,
            ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_alpine_7909_fp_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0, visibility: vis, count: None,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None,
                    },
                },
                tex_e(1), smp_e(2), tex_e(3), smp_e(4), tex_e(5), tex_e(6), smp_e(7), tex_e(8),
            ],
        });
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_alpine_7909_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/faceplate_alpine_7909.wgsl").into()),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!("[WGSL faceplate_alpine_7909] {:?} at {:?}: {}", m.message_type, m.location, m.message);
            }
            panic!("WGSL validation failed for faceplate_alpine_7909: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_alpine_7909_fp_pl"), bind_group_layouts: &[Some(&bgl)], immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_alpine_7909_fp_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_main"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState {
                module: &shader, entry_point: Some("fs_main"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format: wgpu::TextureFormat::Rgba16Float, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None, multisample: wgpu::MultisampleState::default(), multiview_mask: None, cache: None,
        });
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_alpine_7909_fp_uniform"),
            size: std::mem::size_of::<Alpine7909Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_alpine_7909_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge, address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_alpine = decal_cache.get_or_load(device, queue, "alpine_five_stripe_metal.png");
        let decal_model = decal_cache.get_or_load(device, queue, "alpine_7909j_3347_silk.png");
        Self {
            bgl, pipeline, uniform_buf, sampler, decal_sampler, decal_alpine, decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_alpine_7909_silk_r8"),
            state: Alpine7909State::default(),
            hovered_btn: -1, hovered_knob: -1, drag_knob: None, last_click: None,
        }
    }

    pub fn ensure_deck_silkscreen(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        l: &Alpine7909Layout,
    ) -> i64 {
        let extra = pack_silk_key(
            (l.lower_vfd_rect[0] - l.deck_rect[0]).round() as i32,
            l.deck_rect[2].round() as i32,
        );
        self.silkscreen.ensure_size(
            device, queue, l.is_faceplate_2d, l.deck_rect[2], l.deck_rect[3], extra,
            |c| {
                let (dx, dy, s) = (l.deck_rect[0], l.deck_rect[1], l.unit_s);
                let compact = s < 0.55;
                let btn_lbl = |cv: &mut crate::faceplates::DeckSilkscreenCanvas<'_>, i: usize, txt: &str, px: f32| {
                    let b = l.buttons[i];
                    let mw = ((b[2] - b[0]) - 5.0 * s).max(8.0);
                    cv.draw_centered(txt, (b[0] + b[2]) * 0.5 - dx, (b[1] + b[3]) * 0.5 - dy, (px * s).max(5.0), 0.05 * s, Some(mw));
                };

                // Upper 7909J legends.
                if !compact {
                    c.draw_centered("PULL-OUT RELEASE", 480.0 * s, 23.0 * s, 6.2 * s, 0.34 * s, Some(220.0 * s));
                    c.draw_centered("COMPACT DISC  \u{00b7}  DUAL 18-BIT D/A  \u{00b7}  8fS 352.8kHz", 516.0 * s, 77.5 * s, 6.6 * s, 0.24 * s, Some(480.0 * s));
                    c.draw_centered("PWR / VOL \u{00b7} BAL / FAD", l.knob_vol[0] - dx, 224.0 * s, 6.8 * s, 0.16 * s, Some(152.0 * s));
                } else {
                    c.draw_centered("VOL", l.knob_vol[0] - dx, 224.0 * s, 6.0 * s, 0.10 * s, Some(60.0 * s));
                }
                btn_lbl(c, 0, if compact { "EJ" } else { "EJECT" }, 8.8);
                btn_lbl(c, 1, if compact { "CDS" } else { "CDS/B.O" }, 8.0);
                btn_lbl(c, 2, "D.A.P.", 8.4);
                btn_lbl(c, 3, if compact { "<" } else { "M.S. <" }, 8.2);
                btn_lbl(c, 4, if compact { ">" } else { "M.S. >" }, 8.2);
                for (i, &dig) in CHICLET_DIGITS.iter().enumerate() {
                    btn_lbl(c, 5 + i, dig, 20.5);
                }
                btn_lbl(c, 11, "DX", 10.0);
                btn_lbl(c, 12, "A.ME", 9.6);

                // Lower 3347 obsidian brow & tactile key clusters.
                let brow_cy = (l.brow_plate_rect[1] + l.brow_plate_rect[3] * 0.50) - dy;
                c.draw_text(
                    if compact { "11-BAND S.F.C. EQ" } else { "11-BAND S.F.C. GRAPHIC EQUALIZER  \u{00b7}  BBE  \u{00b7}  SUBW PHASE" },
                    36.0 * s,
                    brow_cy,
                    (7.8 * s).max(5.0),
                    0.26 * s,
                    SilkAlign::Left,
                    Some((l.model_silk_rect[0] - l.brow_plate_rect[0] - 28.0 * s).max(80.0)),
                );
                btn_lbl(c, 13, "S.F.C.", 11.2);
                btn_lbl(c, 14, "BBE", 11.6);
                btn_lbl(c, 15, "SUBW", 10.8);
                btn_lbl(c, 16, if compact { "<" } else { "BAND <" }, 8.4);
                btn_lbl(c, 17, if compact { ">" } else { "BAND >" }, 8.4);
                btn_lbl(c, 18, if compact { "-" } else { "LVL -" }, 8.8);
                btn_lbl(c, 19, if compact { "+" } else { "LVL +" }, 8.8);
                btn_lbl(c, 20, if compact { "DISP" } else { "ANALYZER DISP" }, 8.4);
                for (k, &ml) in ALPINE_3347_MEM_LABELS.iter().enumerate() {
                    btn_lbl(c, 21 + k, ml, 7.6);
                }
            },
        )
    }

    pub fn build_uniform(&self, l: &Alpine7909Layout, rad: CavityRadiance4) -> Alpine7909Uniform {
        let em = [0.063, 0.918, 0.306];
        let mint = [0.431, 1.000, 0.659];
        let amb = [1.000, 0.604, 0.094];
        let st = &self.state;
        let on = f32::from(!st.pwr_off);
        let mut bs = [[0.0_f32; 4]; 25];
        bs[0] = [on * 0.45, em[0], em[1], em[2]];
        bs[1] = if st.sfc_venue == 0 { [on, amb[0], amb[1], amb[2]] } else { [on * 0.32, em[0], em[1], em[2]] };
        bs[2] = [if st.dap_on { on } else { 0.25 * on }, mint[0], mint[1], mint[2]];
        bs[3] = [on * 0.50, em[0], em[1], em[2]];
        bs[4] = [on * 0.50, em[0], em[1], em[2]];
        for i in 0..6 {
            let cur = f32::from(st.chiclet_idx == i as u8) * on;
            bs[5 + i] = [0.68 * on + 0.32 * cur, 0.063, 0.847, 0.345];
        }
        bs[11] = [if st.dx_on { on } else { 0.25 * on }, amb[0], amb[1], amb[2]];
        bs[12] = [0.35 * on, em[0], em[1], em[2]];
        bs[13] = [if st.sfc_venue > 0 { on } else { 0.28 * on }, mint[0], mint[1], mint[2]];
        bs[14] = [if st.bbe_on { on } else { 0.28 * on }, em[0], em[1], em[2]];
        bs[15] = match st.subw_mode {
            0 => [0.22 * on, em[0], em[1], em[2]],
            2 => [on, amb[0], amb[1], amb[2]],
            _ => [on, em[0], em[1], em[2]],
        };
        for slot in &mut bs[16..21] {
            *slot = [0.65 * on, em[0], em[1], em[2]];
        }
        for k in 0..4 {
            let cur = st.mem_idx == k as u8;
            bs[21 + k] = [if cur { on } else { 0.28 * on }, if cur { mint[0] } else { em[0] }, if cur { mint[1] } else { em[1] }, if cur { mint[2] } else { em[2] }];
        }
        let avg_rad = (rad[0][3] + rad[1][3] + rad[2][3] + rad[3][3]) * 0.25;
        Alpine7909Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            upper_fascia: l.upper_fascia,
            lower_fascia: l.lower_fascia,
            bensi_handle_rect: l.bensi_handle_rect,
            cd_slot_rect: l.cd_slot_rect,
            brow_plate_rect: l.brow_plate_rect,
            alpine_badge_rect: l.alpine_badge_rect,
            model_silk_rect: l.model_silk_rect,
            upper_vfd_bezel_rect: l.upper_vfd_bezel_rect,
            upper_vfd_rect: l.upper_vfd_rect,
            chiclet_well_rect: l.chiclet_well_rect,
            lower_vfd_bezel_rect: l.lower_vfd_bezel_rect,
            lower_vfd_rect: l.lower_vfd_rect,
            knob_vol: [l.knob_vol[0], l.knob_vol[1], l.knob_vol[2], st.volume_norm],
            optics: [l.unit_s, st.vfd_luminance, f32::from(st.pwr_off), avg_rad],
            interact: [self.hovered_btn as f32, self.hovered_knob as f32, f32::from(st.disc_in && !st.pwr_off), l.split_y],
            buttons: l.buttons,
            btn_states: bs,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for Alpine7909Faceplate {
    fn preset_id(&self) -> &'static str { "car-alpine-7909" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        Alpine7909Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        Alpine7909Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).lower_vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        Alpine7909Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        (if self.state.pwr_off { 0.0 } else { self.state.vfd_luminance.min(1.25) }, Some([0.063, 0.918, 0.306]))
    }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) { self.state.apply_tune_params(params); }
    fn clear_hover(&mut self) { self.hovered_btn = -1; self.hovered_knob = -1; }
    fn is_dragging(&self) -> bool { self.drag_knob.is_some() }
    fn on_pointer_up(&mut self) { self.drag_knob = None; }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_alpine_7909_panel(
                self.state.sfc_venue, self.state.disp_mode, self.state.vfd_luminance,
                self.state.bbe_on, self.state.subw_mode, self.state.dap_on, self.state.mem_idx,
                self.state.selected_band, self.state.user_eq_db, self.state.pwr_off, is_bare,
            );
        }
        let l = Alpine7909Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "sfc_venue" | "a7909_sfc_venue" => self.state.sfc_venue = value.round().clamp(0.0, 4.0) as u8,
            "disp_mode" | "a7909_disp_mode" => self.state.disp_mode = value.round().clamp(0.0, 2.0) as u8,
            "blackout_dim" | "a7909_blackout_dim" => self.state.vfd_luminance = fin0(value).clamp(0.55, 1.35),
            "bbe_on" => self.state.bbe_on = value >= 0.5,
            "subw_mode" => self.state.subw_mode = value.round().clamp(0.0, 2.0) as u8,
            "chiclet_idx" => self.state.chiclet_idx = value.round().clamp(0.0, 5.0) as u8,
            "mem_idx" => { self.state.select_memory(value.round().clamp(0.0, 3.0) as u8); }
            "pwr_off" => self.state.pwr_off = value >= 0.5,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = Alpine7909Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let (btn, knb) = (l.hit_test_button(x_px, y_px), l.hit_test_knob(x_px, y_px));
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_knob = if knb { 0 } else { -1 };
        btn.is_some() || knb || l.hit_test_upper_vfd(x_px, y_px) || l.hit_test_lower_vfd(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = Alpine7909Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 7909) {
                self.state.volume_norm = 0.76;
                return FaceplateInputOutcome::with_flash("7909J VOL \u{00b7} 76% (RESET)", 1.0);
            }
            self.drag_knob = Some(self.state.volume_norm);
            return FaceplateInputOutcome::consumed();
        }
        if l.hit_test_upper_vfd(x_px, y_px) {
            let v = self.state.cycle_sfc_venue();
            return FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam { param_id: "a7909_sfc_venue", choice_idx: v as usize },
                    FaceplateHostEffect::StatusFlash { message: format!("3347 \u{00b7} {}", A7909_SFC_HUD_TAGS[v as usize]), duration_sec: 1.2 },
                ],
            };
        }
        if l.hit_test_lower_vfd(x_px, y_px) {
            let m = self.state.cycle_disp_mode();
            return FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam { param_id: "a7909_disp_mode", choice_idx: m as usize },
                    FaceplateHostEffect::StatusFlash { message: format!("3347 \u{00b7} {}", A7909_DISP_MODE_LABELS[m as usize]), duration_sec: 1.2 },
                ],
            };
        }
        let Some(bi) = l.hit_test_button(x_px, y_px) else { return FaceplateInputOutcome::default(); };
        let mut effects = Vec::new();
        let msg = match bi {
            0 => { self.state.disc_in = !self.state.disc_in; if self.state.disc_in { "DISC LOADED" } else { "DISC EJECTED" }.to_string() }
            1 => {
                let v = self.state.toggle_cds_bypass();
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "a7909_sfc_venue", choice_idx: v as usize });
                if v == 0 { "CD STRAIGHT \u{00b7} S.F.C. BYPASS".to_string() } else { format!("S.F.C. \u{00b7} {}", A7909_SFC_HUD_TAGS[v as usize]) }
            }
            2 => { self.state.dap_on = !self.state.dap_on; if self.state.dap_on { "D.A.P. ON" } else { "D.A.P. OFF" }.to_string() }
            3 | 4 => format!("TRACK {}", if bi == 3 { "PREV" } else { "NEXT" }),
            5..=10 => {
                let idx = (bi - 5) as u8;
                self.state.chiclet_idx = idx;
                let lum = self.state.cycle_luminance();
                if bi == 5 {
                    effects.push(FaceplateHostEffect::SetCustomParam { index: 2, norm: self.state.lum_norm() });
                    format!("PRESET {} \u{00b7} VFD {:.2}x", idx + 1, lum)
                } else {
                    format!("7909J PRESET {}", idx + 1)
                }
            }
            11 => { self.state.dx_on = !self.state.dx_on; if self.state.dx_on { "TUNER DX" } else { "TUNER LOCAL" }.to_string() }
            12 => { let m = self.state.select_memory((self.state.mem_idx + 1) % 4); format!("A.ME \u{00b7} {}", ALPINE_3347_MEM_LABELS[m as usize]) }
            13 => {
                let v = self.state.cycle_sfc_venue();
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "a7909_sfc_venue", choice_idx: v as usize });
                format!("3347 \u{00b7} {}", A7909_SFC_HUD_TAGS[v as usize])
            }
            14 => { self.state.bbe_on = !self.state.bbe_on; if self.state.bbe_on { "BBE SONIC MAX ON" } else { "BBE OFF" }.to_string() }
            15 => SUBW_TAGS[self.state.cycle_subw() as usize].to_string(),
            16 => { let b = self.state.step_band(-1) as usize; format!("BAND {} ({:+.0} dB)", ALPINE_3347_HZ_LABELS[b], self.state.user_eq_db[b]) }
            17 => { let b = self.state.step_band(1) as usize; format!("BAND {} ({:+.0} dB)", ALPINE_3347_HZ_LABELS[b], self.state.user_eq_db[b]) }
            18 => { let g = self.state.nudge_selected_db(-1.0); format!("{} {g:+.0} dB", ALPINE_3347_HZ_LABELS[self.state.selected_band as usize]) }
            19 => { let g = self.state.nudge_selected_db(1.0); format!("{} {g:+.0} dB", ALPINE_3347_HZ_LABELS[self.state.selected_band as usize]) }
            20 => {
                let m = self.state.cycle_disp_mode();
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "a7909_disp_mode", choice_idx: m as usize });
                format!("DISP \u{00b7} {}", A7909_DISP_MODE_LABELS[m as usize])
            }
            21..=24 => { let m = self.state.select_memory((bi - 21) as u8); format!("3347 MEM \u{00b7} {}", ALPINE_3347_MEM_LABELS[m as usize]) }
            _ => return FaceplateInputOutcome::default(),
        };
        effects.push(FaceplateHostEffect::StatusFlash { message: msg, duration_sec: 1.2 });
        FaceplateInputOutcome { consumed: true, effects }
    }

    fn on_pointer_drag(&mut self, _x_px: f32, _y_px: f32, _dx: f32, dy: f32, _ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let Some(cur) = self.drag_knob.as_mut() else { return FaceplateInputOutcome::default(); };
        *cur = (*cur - dy / 180.0).clamp(0.0, 1.0);
        self.state.volume_norm = *cur;
        FaceplateInputOutcome::consumed()
    }

    fn draw(&self, encoder: &mut wgpu::CommandEncoder, target_view: &wgpu::TextureView, display_view: &wgpu::TextureView, ctx: &FaceplateDrawCtx<'_>) {
        let l = Alpine7909Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&self.build_uniform(&l, ctx.cavity_radiance)));
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_alpine_7909_fp_bg"), layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(display_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(self.silkscreen.view()) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&self.decal_sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.decal_alpine.view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&self.decal_model.view) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::Sampler(&self.materials.sampler) },
                wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_alpine_7909_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target_view, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.002, g: 0.002, b: 0.003, a: 1.0 }), store: wgpu::StoreOp::Store },
            })],
            depth_stencil_attachment: None, timestamp_writes: None, occlusion_query_set: None, multiview_mask: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &bg, &[]);
        pass.draw(0..3, 0..1);
    }
}
