use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_car_pioneer_carrozzeria::{
    CARROZZERIA_HZ_LABELS, CARROZZERIA_SFC_LABELS, CARROZZERIA_THEATER_LABELS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_pioneer_carrozzeria_layout.rs"]
mod layout;

pub use self::layout::{
    CarrozzeriaFhp999Layout, CarrozzeriaFhp999State, CarrozzeriaFhp999Uniform,
    CARROZZERIA_DECK_REF_H, CARROZZERIA_DECK_REF_W, CARROZZERIA_DIMMER_CYCLE,
    CARROZZERIA_SILK_AR, PIONEER_BADGE_AR,
};

const PRESET_DIGITS: [&str; 6] = ["1", "2", "3", "4", "5", "6"];

/// Bespoke 2001 Pioneer Carrozzeria FH-P999MDR 2-DIN champagne-silver JDM MDLP/CD/DSP faceplate.
pub struct CarrozzeriaFhp999Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_pioneer: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: CarrozzeriaFhp999State,
    hovered_btn: i32,
    hovered_knob: bool,
    drag_vol: Option<f32>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl CarrozzeriaFhp999Faceplate {
    pub fn new_with_cache(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        decal_cache: &mut BrandDecalCache,
        materials: &Arc<OpticalMaterialPack>,
    ) -> Self {
        let vis = wgpu::ShaderStages::FRAGMENT;
        let tex_e = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: vis,
            count: None,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
        };
        let smp_e = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: vis,
            count: None,
            ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_carrozzeria_fhp999_fp_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: vis,
                    count: None,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                },
                tex_e(1),
                smp_e(2),
                tex_e(3),
                smp_e(4),
                tex_e(5),
                tex_e(6),
                smp_e(7),
                tex_e(8),
            ],
        });
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_pioneer_carrozzeria_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_pioneer_carrozzeria.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_pioneer_carrozzeria] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_pioneer_carrozzeria: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_carrozzeria_fhp999_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_carrozzeria_fhp999_fp_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Rgba16Float,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_carrozzeria_fhp999_fp_uniform"),
            size: std::mem::size_of::<CarrozzeriaFhp999Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_carrozzeria_fhp999_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_pioneer = decal_cache.get_or_load(device, queue, "pioneer_tuningfork_metal.png");
        let decal_model = decal_cache.get_or_load(device, queue, "carrozzeria_fhp999mdr_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_pioneer,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_carrozzeria_fhp999_silk_r8"),
            state: CarrozzeriaFhp999State::default(),
            hovered_btn: -1,
            hovered_knob: false,
            drag_vol: None,
            last_click: None,
        }
    }

    pub fn ensure_deck_silkscreen(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        l: &CarrozzeriaFhp999Layout,
    ) -> i64 {
        let extra = pack_silk_key(
            (l.vfd_rect[0] - l.deck_rect[0]).round() as i32,
            l.deck_rect[2].round() as i32,
        );
        self.silkscreen.ensure_size(
            device,
            queue,
            l.is_faceplate_2d,
            l.deck_rect[2],
            l.deck_rect[3],
            extra,
            |c| {
                let (dx, dy, s) = (l.deck_rect[0], l.deck_rect[1], l.unit_s);
                let compact = s < 0.55;
                let btn_lbl = |cv: &mut crate::faceplates::DeckSilkscreenCanvas<'_>,
                               i: usize,
                               txt: &str,
                               px: f32| {
                    let b = l.buttons[i];
                    let mw = ((b[2] - b[0]) - 6.0 * s).max(8.0);
                    cv.draw_centered(
                        txt,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 - dy,
                        (px * s).max(5.0),
                        0.08 * s,
                        Some(mw),
                    );
                };

                // Upper CD slot legends + left/right deck silkscreen.
                btn_lbl(c, 0, if compact { "EJ" } else { "CD EJ" }, 8.6);
                if !compact {
                    c.draw_centered(
                        "COMPACT DISC  \u{00b7}  ANTI-SHOCK",
                        (l.cd_slot_rect[0] + l.cd_slot_rect[2] * 0.5) - dx,
                        (l.cd_slot_rect[1] + l.cd_slot_rect[3] * 0.5) - dy,
                        7.0 * s,
                        0.26 * s,
                        Some(260.0 * s),
                    );
                    c.draw_text(
                        "DISC IN",
                        l.cd_slot_rect[0] - 12.0 * s - dx,
                        (l.cd_slot_rect[1] + l.cd_slot_rect[3] * 0.5) - dy,
                        6.8 * s,
                        0.12 * s,
                        SilkAlign::Right,
                        Some(58.0 * s),
                    );
                }

                // Obsidian bezel brow & lower skirt legends (never duplicating carrozzeria FH-P999MDR decal).
                let vb = l.vfd_bezel_rect;
                let brow_cy = (vb[1] + (l.vfd_rect[1] - vb[1]) * 0.50) - dy;
                let skirt_cy = (l.vfd_rect[1] + l.vfd_rect[3] + (vb[1] + vb[3] - l.vfd_rect[1] - l.vfd_rect[3]) * 0.52) - dy;
                c.draw_text(
                    if compact { "MOSFET 50Wx4" } else { "MOSFET 50Wx4 \u{00b7} AUTO-EQ / DSP" },
                    (vb[0] + vb[2] - 16.0 * s) - dx,
                    brow_cy,
                    (7.8 * s).max(5.0),
                    0.18 * s,
                    SilkAlign::Right,
                    Some((280.0 * s).max(60.0)),
                );
                if !compact {
                    c.draw_text(
                        "MDLP REC \u{00b7} 15-BAND THEATER",
                        (vb[0] + vb[2] - 16.0 * s) - dx,
                        skirt_cy,
                        7.2 * s,
                        0.18 * s,
                        SilkAlign::Right,
                        Some(240.0 * s),
                    );
                }

                // Left rotary cylinder & keys.
                let kv = l.knob_vol;
                if !compact {
                    c.draw_centered("VOLUME / SRC", kv[0] - dx, kv[1] - kv[2] - 14.0 * s - dy, 7.2 * s, 0.16 * s, Some(108.0 * s));
                }
                btn_lbl(c, 1, if compact { "BAND" } else { "BAND / ESC" }, 8.6);
                btn_lbl(c, 2, "ENT", 9.6);
                btn_lbl(c, 3, if compact { "DISP" } else { "DISP / SCRL" }, 8.4);
                btn_lbl(c, 19, if compact { "ATT" } else { "ATT / OFF" }, 8.6);

                // Right 4-way cross-pad rocker & DSP keys.
                let rh = l.rocker_housing_rect;
                if !compact {
                    c.draw_centered("AUDIO / TRACK", rh[0] + rh[2] * 0.5 - dx, rh[1] - 14.0 * s - dy, 7.0 * s, 0.16 * s, Some(124.0 * s));
                }
                btn_lbl(c, 4, "+", 11.0);
                btn_lbl(c, 5, "-", 11.5);
                btn_lbl(c, 6, "<", 10.5);
                btn_lbl(c, 7, ">", 10.5);
                btn_lbl(c, 8, if compact { "EQ" } else { "MENU" }, 7.0);
                btn_lbl(c, 9, "SFC", 9.6);
                btn_lbl(c, 10, "EQ", 9.6);
                btn_lbl(c, 11, if compact { "REC" } else { "MD REC / COMP" }, 7.8);

                // Lower MDLP shutter slot + MD EJECT + 6 smoked-chrome preset keys.
                if !compact {
                    c.draw_centered(
                        "MDLP  DIGITAL AUDIO / REC",
                        (l.md_slot_rect[0] + l.md_slot_rect[2] * 0.5) - dx,
                        (l.md_slot_rect[1] + l.md_slot_rect[3] * 0.5) - dy,
                        6.8 * s,
                        0.26 * s,
                        Some(260.0 * s),
                    );
                }
                btn_lbl(c, 12, if compact { "EJ" } else { "MD EJ" }, 8.6);
                for (i, &dig) in PRESET_DIGITS.iter().enumerate() {
                    btn_lbl(c, 13 + i, dig, 12.0);
                }
            },
        )
    }

    pub fn build_uniform(
        &self,
        l: &CarrozzeriaFhp999Layout,
        input_gain_norm: f32,
        rad: CavityRadiance4,
    ) -> CarrozzeriaFhp999Uniform {
        let cyan = [0.220, 0.839, 1.000];  // #38D6FF Ice-Cyan
        let amber = [1.000, 0.659, 0.161]; // #FFA829 Warm Amber
        let st = &self.state;
        let on_gate = f32::from(!st.pwr_off);

        let mut bs = [[0.0_f32; 4]; 20];
        bs[0] = [on_gate * 0.55, cyan[0], cyan[1], cyan[2]];
        bs[1] = [on_gate * 0.65, cyan[0], cyan[1], cyan[2]];
        bs[2] = [on_gate * (0.72 + 0.28 * f32::from(st.theater_mode > 0)), cyan[0], cyan[1], cyan[2]];
        bs[3] = [on_gate * 0.68, cyan[0], cyan[1], cyan[2]];
        for slot in &mut bs[4..8] {
            *slot = [on_gate * 0.72, cyan[0], cyan[1], cyan[2]];
        }
        bs[8] = [on_gate * f32::from(st.auto_eq_on), cyan[0], cyan[1], cyan[2]];
        bs[9] = [on_gate * (0.65 + 0.35 * f32::from(st.sfc_mode < 4)), amber[0], amber[1], amber[2]];
        bs[10] = [on_gate * f32::from(st.eq_enabled), amber[0], amber[1], amber[2]];
        bs[11] = [on_gate * f32::from(st.mdlp_rec), amber[0], amber[1], amber[2]];
        bs[12] = [on_gate * 0.55, cyan[0], cyan[1], cyan[2]];
        for i in 0..6 {
            let cur = st.preset_idx == i as u8 && st.eq_enabled;
            let tint = if cur { amber } else { cyan };
            bs[13 + i] = [on_gate * if cur { 1.0 } else { 0.42 }, tint[0], tint[1], tint[2]];
        }
        bs[19] = if st.att_on || st.pwr_off {
            [0.95, amber[0], amber[1], amber[2]]
        } else {
            [0.52, cyan[0], cyan[1], cyan[2]]
        };

        let avg_rad = (rad[0][3] + rad[1][3] + rad[2][3] + rad[3][3]) * 0.25;
        CarrozzeriaFhp999Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            fascia_rect: l.fascia_rect,
            cd_slot_rect: l.cd_slot_rect,
            md_slot_rect: l.md_slot_rect,
            preset_well_rect: l.preset_well_rect,
            pioneer_badge_rect: l.pioneer_badge_rect,
            model_silk_rect: l.model_silk_rect,
            vfd_bezel_rect: l.vfd_bezel_rect,
            vfd_rect: l.vfd_rect,
            rocker_housing_rect: l.rocker_housing_rect,
            optics: [l.unit_s, st.oel_dimmer, f32::from(st.pwr_off), avg_rad],
            interact: [
                self.hovered_btn as f32,
                f32::from(self.hovered_knob),
                st.cd_eject_pulse,
                st.md_eject_pulse,
            ],
            knob_vol: [
                l.knob_vol[0],
                l.knob_vol[1],
                l.knob_vol[2],
                st.effective_volume_norm(input_gain_norm),
            ],
            buttons: l.buttons,
            btn_states: bs,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for CarrozzeriaFhp999Faceplate {
    fn preset_id(&self) -> &'static str { "car-pioneer-carrozzeria" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        CarrozzeriaFhp999Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        CarrozzeriaFhp999Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        CarrozzeriaFhp999Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        let g = if self.state.pwr_off { 0.0 } else { self.state.oel_dimmer.clamp(0.0, 1.25) };
        (g, Some([0.220, 0.839, 1.000]))
    }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        self.state.apply_tune_params(params);
    }
    fn clear_hover(&mut self) { self.hovered_btn = -1; self.hovered_knob = false; }
    fn is_dragging(&self) -> bool { self.drag_vol.is_some() }
    fn on_pointer_up(&mut self) { self.drag_vol = None; }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let dt = fin0(ctx.dt_sec).clamp(0.0, 0.25);
        self.state.cd_eject_pulse = (self.state.cd_eject_pulse - dt * 2.4).max(0.0);
        self.state.md_eject_pulse = (self.state.md_eject_pulse - dt * 2.4).max(0.0);
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        let vol = self.state.effective_volume_norm(ctx.input_gain_norm);
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_pioneer_carrozzeria_panel(
                self.state.theater_mode,
                self.state.sfc_mode,
                self.state.oel_dimmer,
                self.state.auto_eq_on,
                self.state.eq_enabled,
                self.state.mdlp_rec,
                self.state.preset_idx,
                self.state.user_eq_offset_db,
                self.state.att_on,
                self.state.pwr_off,
                vol,
                is_bare,
            );
        }
        let l = CarrozzeriaFhp999Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "fhp999_disp_theater" | "theater_mode" => {
                self.state.theater_mode = fin0(value).round().clamp(0.0, 2.0) as u8;
            }
            "fhp999_sfc_mode" | "sfc_mode" => {
                self.state.sfc_mode = fin0(value).round().clamp(0.0, 4.0) as u8;
            }
            "fhp999_oel_dimmer" | "oel_dimmer" => {
                self.state.oel_dimmer = fin0(value).clamp(0.55, 1.35);
            }
            "auto_eq_on" => self.state.auto_eq_on = value >= 0.5,
            "eq_enabled" => self.state.eq_enabled = value >= 0.5,
            "mdlp_rec" => self.state.mdlp_rec = value >= 0.5,
            "preset_idx" => { let _ = self.state.select_preset(fin0(value).round().clamp(0.0, 5.0) as u8); }
            "att_on" => self.state.att_on = value >= 0.5,
            "pwr_off" => self.state.pwr_off = value >= 0.5,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = CarrozzeriaFhp999Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let btn = l.hit_test_button(x_px, y_px);
        let knb = l.hit_test_knob(x_px, y_px);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_knob = knb;
        btn.is_some() || knb || l.hit_test_vfd(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = CarrozzeriaFhp999Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 999) {
                self.state.vol_override = None;
                self.drag_vol = None;
                return FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![
                        FaceplateHostEffect::ResetInputGain,
                        FaceplateHostEffect::StatusFlash { message: "VOLUME \u{00b7} 0.0 dB REFERENCE".into(), duration_sec: 1.2 },
                    ],
                };
            }
            self.drag_vol = Some(self.state.effective_volume_norm(ctx.input_gain_norm));
            return FaceplateInputOutcome::consumed();
        }
        if l.hit_test_vfd(x_px, y_px) {
            let m = self.state.cycle_theater_mode();
            return FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam { param_id: "fhp999_disp_theater", choice_idx: m as usize },
                    FaceplateHostEffect::StatusFlash { message: format!("ENT \u{00b7} {}", CARROZZERIA_THEATER_LABELS[m as usize]), duration_sec: 1.3 },
                ],
            };
        }
        let Some(bi) = l.hit_test_button(x_px, y_px) else {
            return FaceplateInputOutcome::default();
        };
        let mut effects = Vec::new();
        let msg = match bi {
            0 => { self.state.cd_eject_pulse = 1.0; "CD SLOT \u{00b7} EJECT".to_string() }
            1 => {
                self.state.source_idx = (self.state.source_idx + 1) % 4;
                ["CD", "MDLP", "AUX-IN", "TUNER"][self.state.source_idx as usize].to_string()
            }
            2 => {
                let m = self.state.cycle_theater_mode();
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "fhp999_disp_theater", choice_idx: m as usize });
                format!("ENT \u{00b7} {}", CARROZZERIA_THEATER_LABELS[m as usize])
            }
            3 => {
                let d = self.state.cycle_dimmer();
                effects.push(FaceplateHostEffect::SetCustomParam { index: 2, norm: self.state.dimmer_norm() });
                format!("OEL LUMINANCE \u{00b7} {:.2}x", d)
            }
            4 => format!("{} \u{00b7} {:+.1} dB", CARROZZERIA_HZ_LABELS[self.state.selected_band as usize], self.state.nudge_selected_db(1.0)),
            5 => format!("{} \u{00b7} {:+.1} dB", CARROZZERIA_HZ_LABELS[self.state.selected_band as usize], self.state.nudge_selected_db(-1.0)),
            6 => format!("BAND \u{00b7} {} Hz", CARROZZERIA_HZ_LABELS[self.state.step_band(-1) as usize]),
            7 => format!("BAND \u{00b7} {} Hz", CARROZZERIA_HZ_LABELS[self.state.step_band(1) as usize]),
            8 => { self.state.auto_eq_on = !self.state.auto_eq_on; if self.state.auto_eq_on { "AUTO-EQ \u{00b7} ENGAGED".into() } else { "AUTO-EQ \u{00b7} BYPASS".into() } }
            9 => {
                let sfc = self.state.cycle_sfc_mode();
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "fhp999_sfc_mode", choice_idx: sfc as usize });
                format!("SFC \u{00b7} {}", CARROZZERIA_SFC_LABELS[sfc as usize])
            }
            10 => { self.state.eq_enabled = !self.state.eq_enabled; if self.state.eq_enabled { "13-BAND EQ \u{00b7} ON".into() } else { "13-BAND EQ \u{00b7} FLAT".into() } }
            11 => { self.state.mdlp_rec = !self.state.mdlp_rec; if self.state.mdlp_rec { "MDLP REC \u{00b7} ARMED".into() } else { "MDLP REC \u{00b7} STANDBY".into() } }
            12 => { self.state.md_eject_pulse = 1.0; "MDLP SLOT \u{00b7} EJECT".to_string() }
            13..=18 => format!("DSP PRESET {}", self.state.select_preset((bi - 13) as u8) + 1),
            19 => { self.state.att_on = !self.state.att_on; if self.state.att_on { "ATT \u{00b7} -20 dB".into() } else { "ATT \u{00b7} OFF".into() } }
            _ => return FaceplateInputOutcome::default(),
        };
        effects.push(FaceplateHostEffect::StatusFlash { message: msg, duration_sec: 1.3 });
        FaceplateInputOutcome { consumed: true, effects }
    }

    fn on_pointer_drag(&mut self, _x_px: f32, _y_px: f32, _dx: f32, dy: f32, _ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let Some(cur) = self.drag_vol.as_mut() else {
            return FaceplateInputOutcome::default();
        };
        *cur = (*cur - dy / 170.0).clamp(0.0, 1.0);
        let next = *cur;
        self.state.vol_override = Some(next);
        FaceplateInputOutcome {
            consumed: true,
            effects: vec![FaceplateHostEffect::SetInputGainNorm(next)],
        }
    }

    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        ctx: &FaceplateDrawCtx<'_>,
    ) {
        let l = CarrozzeriaFhp999Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, ctx.input_gain_norm, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_carrozzeria_fhp999_fp_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(display_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(self.silkscreen.view()) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&self.decal_sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.decal_pioneer.view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&self.decal_model.view) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::Sampler(&self.materials.sampler) },
                wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&self.materials.satin_champagne_gold_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_carrozzeria_fhp999_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.002, g: 0.002, b: 0.003, a: 1.0 }),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &bg, &[]);
        pass.draw(0..3, 0..1);
    }
}
