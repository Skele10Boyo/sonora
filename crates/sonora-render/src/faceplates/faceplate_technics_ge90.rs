use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_technics_ge90::{
    GE90_BAND_LABELS, GE90_DSP_PILLS, GE90_EQ_PILLS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_technics_ge90_layout.rs"]
mod layout;

pub use self::layout::{
    TechnicsGe90Layout, TechnicsGe90State, TechnicsGe90Uniform, GE90_DECK_REF_H, GE90_DECK_REF_W,
    TECHNICS_GE90_SILK_AR, TECHNICS_WORDMARK_AR,
};
use self::layout::{BAND_NAMES, SPEC_NAMES};

/// Bespoke 2.5D curved-top charcoal-umber fascia for `technics-vfd` (`1992 Technics SH-GE90`).
pub struct TechnicsGe90Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_tech: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: TechnicsGe90State,
    hovered_btn: i32,
    hovered_knob: i32,
    drag_knob: Option<(usize, f32)>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl TechnicsGe90Faceplate {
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
            label: Some("sonora_ge90_fp_bgl"),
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
            label: Some("faceplate_technics_ge90_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_technics_ge90.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!("[WGSL faceplate_technics_ge90] {:?} at {:?}: {}", m.message_type, m.location, m.message);
            }
            panic!("WGSL validation failed for faceplate_technics_ge90: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_ge90_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_ge90_fp_pipeline"),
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
            label: Some("sonora_ge90_fp_uniform"),
            size: std::mem::size_of::<TechnicsGe90Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_ge90_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_tech = decal_cache.get_or_load(device, queue, "technics_wordmark_metal.png");
        let decal_model = decal_cache.get_or_load(device, queue, "technics_sh_ge90_model_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_tech,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_ge90_silk_r8"),
            state: TechnicsGe90State::default(),
            hovered_btn: -1,
            hovered_knob: -1,
            drag_knob: None,
            last_click: None,
        }
    }

    pub fn ensure_deck_silkscreen(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        l: &TechnicsGe90Layout,
    ) -> i64 {
        let extra = pack_silk_key(
            (l.vfd_rect[0] - l.deck_rect[0]).round() as i32,
            (l.knobs[2][0] - l.deck_rect[0]).round() as i32,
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
                let btn_lbl = |cv: &mut crate::faceplates::DeckSilkscreenCanvas<'_>, i: usize, txt: &str, px: f32, y_off: f32| {
                    let b = l.buttons[i];
                    let mw = ((b[2] - b[0]) - 4.0 * s.max(1.0)).max(8.0);
                    cv.draw_centered(txt, (b[0] + b[2]) * 0.5 - dx, (b[1] + b[3]) * 0.5 + y_off * s - dy, px * s, 0.12 * s, Some(mw));
                };
                btn_lbl(c, 0, "POWER", 5.8, 0.0);
                c.draw_centered("24-BAND PARAMETRIC EQUALIZER  \u{00b7}  SOUND FIELD DSP", l.deck_rect[2] * 0.46, 26.0 * s, 5.4 * s, 0.36 * s, Some(420.0 * s));

                btn_lbl(c, 1, "EQ ON / FLAT", 4.9, 2.5);
                btn_lbl(c, 2, "DSP ON / OFF", 4.9, 2.5);
                btn_lbl(c, 3, "VOICE MUTE", 4.9, 2.5);
                btn_lbl(c, 4, "KEY CTRL", 5.1, 2.5);
                c.draw_centered("KARAOKE / MIC DSP", 109.0 * s, 166.0 * s, 4.8 * s, 0.34 * s, Some(170.0 * s));
                c.draw_centered("MIC 1", l.mic_jacks[0][0] - dx, 246.0 * s, 5.0 * s, 0.16 * s, None);
                c.draw_centered("MIC 2", l.mic_jacks[1][0] - dx, 246.0 * s, 5.0 * s, 0.16 * s, None);
                c.draw_centered("MIC VOL", l.knobs[0][0] - dx, 246.0 * s, 4.8 * s, 0.12 * s, None);
                c.draw_centered("ECHO", l.knobs[1][0] - dx, 246.0 * s, 5.0 * s, 0.14 * s, None);

                c.draw_centered("FIXED EQ", 372.0 * s, 210.0 * s, 4.6 * s, 0.36 * s, None);
                c.draw_centered("MEMORY", 592.0 * s, 210.0 * s, 4.6 * s, 0.36 * s, None);
                c.draw_centered("PARAMETRIC EQ / DISPLAY", 786.0 * s, 210.0 * s, 4.6 * s, 0.34 * s, None);
                c.draw_centered("SOUND FIELD", 462.0 * s, 249.0 * s, 4.6 * s, 0.36 * s, None);
                c.draw_centered("JOG CONTROL", 822.0 * s, 249.0 * s, 4.6 * s, 0.36 * s, None);

                for (i, lbl) in GE90_EQ_PILLS.iter().enumerate() {
                    btn_lbl(c, 5 + i, lbl, 4.7, 2.4);
                }
                btn_lbl(c, 11, "USER 1", 4.6, 2.4);
                btn_lbl(c, 12, "USER 2", 4.6, 2.4);
                for (i, lbl) in ["HALL", "LIVE", "DISCO", "CHURCH", "STADIUM", "THEATER"].iter().enumerate() {
                    btn_lbl(c, 13 + i, lbl, 4.9, 2.4);
                }
                btn_lbl(c, 19, "BAND", 4.9, 2.4);
                btn_lbl(c, 20, "SLOPE", 4.9, 2.4);
                btn_lbl(c, 21, "DISPLAY", 4.8, 2.4);
                btn_lbl(c, 22, "DIMMER", 4.8, 2.4);
                btn_lbl(c, 23, "JOG MODE", 4.8, 2.4);
                btn_lbl(c, 24, "PEQ FLAT", 4.8, 2.4);

                c.draw_centered("JOG SHUTTLE", l.knobs[2][0] - dx, 256.0 * s, 5.8 * s, 0.38 * s, None);
                c.draw_text("LEVEL / FREQ  \u{00b7}  \u{00b1}12 dB", l.knobs[2][0] - dx, 271.0 * s, 4.5 * s, 0.16 * s, SilkAlign::Center, Some(168.0 * s));
            },
        )
    }

    pub fn build_uniform(&self, l: &TechnicsGe90Layout, rad: CavityRadiance4) -> TechnicsGe90Uniform {
        let (cyan, amber, em) = ([0.267, 0.949, 0.847], [1.000, 0.471, 0.220], [0.220, 0.961, 0.620]);
        let st = &self.state;
        let mut bs = [[0.0_f32; 4]; 25];
        bs[0] = [1.0, em[0], em[1], em[2]];
        bs[1] = [f32::from(st.eq_on), cyan[0], cyan[1], cyan[2]];
        bs[2] = [f32::from(st.dsp_mode > 0), amber[0], amber[1], amber[2]];
        bs[3] = [f32::from(st.voice_mute), amber[0], amber[1], amber[2]];
        bs[4] = [if st.key_shift != 0 { 0.9 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        for i in 0..6 {
            let on = st.eq_on && st.user_slot.is_none() && st.eq_preset == i as u8;
            bs[5 + i] = [f32::from(on), cyan[0], cyan[1], cyan[2]];
        }
        bs[11] = [f32::from(st.eq_on && st.user_slot == Some(0)), amber[0], amber[1], amber[2]];
        bs[12] = [f32::from(st.eq_on && st.user_slot == Some(1)), amber[0], amber[1], amber[2]];
        for i in 0..6 {
            bs[13 + i] = [f32::from(st.dsp_mode == (i + 1) as u8), amber[0], amber[1], amber[2]];
        }
        bs[19] = [0.85, amber[0], amber[1], amber[2]]; // BAND
        bs[20] = [f32::from(st.q_narrow), amber[0], amber[1], amber[2]]; // SLOPE
        bs[21] = [if st.spectrum_mode != 0 { 0.9 } else { 0.4 }, cyan[0], cyan[1], cyan[2]];
        bs[22] = [st.dimmer_gain(), cyan[0], cyan[1], cyan[2]];
        bs[23] = [f32::from(st.jog_freq_mode), amber[0], amber[1], amber[2]];
        bs[24] = [if st.peq_gains_db.iter().all(|v| v.abs() < 0.05) { 0.85 } else { 0.0 }, em[0], em[1], em[2]];

        let mut knobs = l.knobs;
        knobs[0][3] = st.mic_vol_norm;
        knobs[1][3] = st.echo_level_norm;
        knobs[2][3] = st.jog_norm();

        TechnicsGe90Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            vfd_bezel_rect: l.vfd_bezel_rect,
            vfd_rect: l.vfd_rect,
            seams_and_scale: [l.header_rule_y, l.unit_s, st.dimmer_gain(), f32::from(st.eq_on)],
            tech_emblem_rect: l.tech_emblem_rect,
            model_decal_rect: l.model_decal_rect,
            hover_and_flags: [self.hovered_knob as f32, self.hovered_btn as f32, f32::from(st.jog_freq_mode), f32::from(st.q_narrow)],
            mic_jacks: l.mic_jacks,
            knobs,
            buttons: l.buttons,
            btn_states: bs,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for TechnicsGe90Faceplate {
    fn preset_id(&self) -> &'static str { "technics-vfd" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        TechnicsGe90Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        TechnicsGe90Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        TechnicsGe90Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) { (self.state.dimmer_gain(), None) }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) { self.state.apply_tune_params(params); }
    fn clear_hover(&mut self) { self.hovered_btn = -1; self.hovered_knob = -1; }
    fn is_dragging(&self) -> bool { self.drag_knob.is_some() }
    fn on_pointer_up(&mut self) { self.drag_knob = None; }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_ge90_panel(
                self.state.dsp_mode,
                self.state.eq_preset,
                self.state.user_slot.map(|v| v as i8).unwrap_or(-1),
                self.state.eq_on,
                self.state.spectrum_mode,
                self.state.selected_band,
                self.state.peq_band_idx,
                self.state.peq_gains_db,
                self.state.q_narrow,
                self.state.jog_freq_mode,
                self.state.dimmer_gain(),
                is_bare,
            );
        }
        let l = TechnicsGe90Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "dsp_mode" => self.state.set_dsp_mode(value.round().clamp(0.0, 6.0) as u8),
            "eq_preset" => self.state.select_fixed_eq(value.round().clamp(0.0, 5.0) as u8),
            "eq_on" => self.state.eq_on = value >= 0.5,
            "spectrum_mode" => self.state.spectrum_mode = value.round().clamp(0.0, 2.0) as u8,
            "selected_band" => self.state.selected_band = value.round().clamp(0.0, 2.0) as u8,
            "peq_low_db" => self.state.peq_gains_db[0] = fin0(value).clamp(-12.0, 12.0),
            "peq_mid_db" => self.state.peq_gains_db[1] = fin0(value).clamp(-12.0, 12.0),
            "peq_high_db" => self.state.peq_gains_db[2] = fin0(value).clamp(-12.0, 12.0),
            "q_narrow" => self.state.q_narrow = value >= 0.5,
            "jog_freq_mode" => self.state.jog_freq_mode = value >= 0.5,
            "dimmer_idx" => self.state.dimmer_idx = value.round().clamp(0.0, 2.0) as u8,
            "voice_mute" => self.state.voice_mute = value >= 0.5,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = TechnicsGe90Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let (kn, bt) = (l.hit_test_knob(x_px, y_px), l.hit_test_button(x_px, y_px));
        self.hovered_knob = kn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_btn = bt.map(|i| i as i32).unwrap_or(-1);
        kn.is_some() || bt.is_some() || l.hit_test_vfd(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = TechnicsGe90Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 100 + ki) {
                return if ki == 2 {
                    self.state.reset_selected_band_zero();
                    FaceplateInputOutcome::with_flash(
                        format!("PEQ {} \u{00b7} 0.0 dB", BAND_NAMES[self.state.selected_band as usize]),
                        1.2,
                    )
                } else if ki == 0 {
                    self.state.mic_vol_norm = 0.50;
                    FaceplateInputOutcome::with_flash("MIC VOL \u{00b7} 50%", 1.1)
                } else {
                    self.state.echo_level_norm = 0.35;
                    FaceplateInputOutcome::with_flash("ECHO LEVEL \u{00b7} 35%", 1.1)
                };
            }
            let start = match ki { 0 => self.state.mic_vol_norm, 1 => self.state.echo_level_norm, _ => self.state.jog_norm() };
            self.drag_knob = Some((ki, start));
            return FaceplateInputOutcome::consumed();
        }
        if l.hit_test_vfd(x_px, y_px) {
            self.state.spectrum_mode = (self.state.spectrum_mode + 1) % 3;
            return FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam { param_id: "ge90_spectrum_mode", choice_idx: self.state.spectrum_mode as usize },
                    FaceplateHostEffect::StatusFlash { message: format!("VFD \u{00b7} {}", SPEC_NAMES[self.state.spectrum_mode as usize]), duration_sec: 1.3 },
                ],
            };
        }
        let Some(bi) = l.hit_test_button(x_px, y_px) else { return FaceplateInputOutcome::default(); };
        let mut effects = Vec::new();
        let msg = match bi {
            0 => "TECHNICS SH-GE90 \u{00b7} POWER ON".to_string(),
            1 => {
                self.state.eq_on = !self.state.eq_on;
                format!("EQ \u{00b7} {}", if self.state.eq_on { "ON" } else { "FLAT BYPASS" })
            }
            2 => {
                let next = if self.state.dsp_mode > 0 { 0 } else { self.state.last_nonzero_dsp.max(1) };
                self.state.set_dsp_mode(next);
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "ge90_dsp_mode", choice_idx: next as usize });
                format!("SOUND FIELD \u{00b7} {}", GE90_DSP_PILLS[next as usize])
            }
            3 => {
                self.state.voice_mute = !self.state.voice_mute;
                format!("VOICE MUTE \u{00b7} {}", if self.state.voice_mute { "ON" } else { "OFF" })
            }
            4 => {
                self.state.key_shift = if self.state.key_shift >= 4 { -4 } else { self.state.key_shift + 1 };
                format!("KEY CONTROL \u{00b7} {:+} ST", self.state.key_shift)
            }
            5..=10 => {
                let eq_i = (bi - 5) as u8;
                self.state.select_fixed_eq(eq_i);
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "ge90_eq_preset", choice_idx: eq_i as usize });
                format!("FIXED EQ \u{00b7} {}", GE90_EQ_PILLS[eq_i as usize])
            }
            11..=12 => {
                let slot = (bi - 11) as u8;
                self.state.select_user_slot(slot);
                format!("USER {} RECALLED", slot + 1)
            }
            13..=18 => {
                let m = (bi - 12) as u8;
                self.state.set_dsp_mode(m);
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "ge90_dsp_mode", choice_idx: m as usize });
                format!("SOUND FIELD \u{00b7} {}", GE90_DSP_PILLS[m as usize])
            }
            19 => {
                self.state.selected_band = (self.state.selected_band + 1) % 3;
                let bi_sel = self.state.selected_band as usize;
                let hz = GE90_BAND_LABELS[self.state.peq_band_idx[bi_sel].min(23) as usize];
                format!("PEQ BAND \u{00b7} {} ({hz} Hz)", BAND_NAMES[bi_sel])
            }
            20 => {
                self.state.q_narrow = !self.state.q_narrow;
                format!("SLOPE Q \u{00b7} {}", if self.state.q_narrow { "NARROW" } else { "WIDE" })
            }
            21 => {
                self.state.spectrum_mode = (self.state.spectrum_mode + 1) % 3;
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "ge90_spectrum_mode", choice_idx: self.state.spectrum_mode as usize });
                format!("VFD \u{00b7} {}", SPEC_NAMES[self.state.spectrum_mode as usize])
            }
            22 => {
                self.state.dimmer_idx = (self.state.dimmer_idx + 1) % 3;
                format!("DIMMER \u{00b7} {}%", [100, 72, 48][self.state.dimmer_idx as usize])
            }
            23 => {
                self.state.jog_freq_mode = !self.state.jog_freq_mode;
                format!("JOG MODE \u{00b7} {}", if self.state.jog_freq_mode { "FREQ" } else { "LEVEL" })
            }
            24 => {
                self.state.reset_all_flat();
                "PEQ FLAT \u{00b7} ALL BANDS 0.0 dB".to_string()
            }
            _ => return FaceplateInputOutcome::default(),
        };
        effects.push(FaceplateHostEffect::StatusFlash { message: msg, duration_sec: 1.3 });
        FaceplateInputOutcome { consumed: true, effects }
    }

    fn on_pointer_drag(&mut self, _x_px: f32, _y_px: f32, dx: f32, dy: f32, _ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let Some((ki, cur)) = self.drag_knob else { return FaceplateInputOutcome::default(); };
        let next = (cur + (dx - dy) * 0.0045).clamp(0.0, 1.0);
        self.drag_knob = Some((ki, next));
        match ki {
            0 => self.state.mic_vol_norm = next,
            1 => self.state.echo_level_norm = next,
            _ => self.state.set_jog_from_norm(next),
        }
        FaceplateInputOutcome::consumed()
    }

    fn draw(&self, encoder: &mut wgpu::CommandEncoder, target_view: &wgpu::TextureView, display_view: &wgpu::TextureView, ctx: &FaceplateDrawCtx<'_>) {
        let l = TechnicsGe90Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&self.build_uniform(&l, ctx.cavity_radiance)));
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_ge90_fp_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(display_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(self.silkscreen.view()) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&self.decal_sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.decal_tech.view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&self.decal_model.view) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::Sampler(&self.materials.sampler) },
                wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_ge90_fp_pass"),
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::displays::vfd_technics_ge90::GE90_FIXED_EQ_PEQ_DB;

    fn overlaps(a: [f32; 4], b: [f32; 4]) -> bool { a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1] }
    fn rect_aabb(r: [f32; 4]) -> [f32; 4] { [r[0], r[1], r[0] + r[2], r[1] + r[3]] }

    #[test]
    fn ge90_layout_zero_overlap_and_exact_decal_ar() {
        for (vw, vh) in [(390, 844), (1920, 1080), (2557, 2160), (5120, 1440), (5120, 2160), (5120, 420)] {
            let l = TechnicsGe90Layout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            let (vfd_b, deck_b) = (rect_aabb(l.vfd_bezel_rect), rect_aabb(l.deck_rect));
            for i in 0..25 {
                let b = l.buttons[i];
                assert!(b[0] >= deck_b[0] && b[2] <= deck_b[2] && b[1] >= deck_b[1] && b[3] <= deck_b[3], "{vw}x{vh} btn {i} out");
                assert!(!overlaps(b, vfd_b), "{vw}x{vh} btn {i} hits VFD");
                for j in (i + 1)..25 {
                    assert!(!overlaps(b, l.buttons[j]), "{vw}x{vh} btn {i} hits {j}");
                }
            }
            let jog = l.knobs[2];
            let jog_box = [jog[0] - jog[2], jog[1] - jog[2], jog[0] + jog[2], jog[1] + jog[2]];
            assert!(!overlaps(jog_box, vfd_b), "{vw}x{vh} JOG hits VFD");
            assert!(!overlaps(rect_aabb(l.tech_emblem_rect), rect_aabb(l.model_decal_rect)), "{vw}x{vh} decals collide");
            assert!(((l.tech_emblem_rect[2] / l.tech_emblem_rect[3]) - TECHNICS_WORDMARK_AR).abs() < 0.03);
            assert!(((l.model_decal_rect[2] / l.model_decal_rect[3]) - TECHNICS_GE90_SILK_AR).abs() < 0.03);
        }
        assert_eq!(std::mem::size_of::<TechnicsGe90Uniform>() % 16, 0);
    }

    #[test]
    fn ge90_jog_shuttle_peq_presets_and_double_click_zero_snap() {
        let mut st = TechnicsGe90State::default();
        assert_eq!((st.dsp_mode, st.eq_preset, st.eq_on), (1, 1, true));
        st.select_fixed_eq(0);
        assert_eq!(st.peq_gains_db, GE90_FIXED_EQ_PEQ_DB[0]);
        st.selected_band = 2;
        st.jog_freq_mode = false;
        st.set_jog_from_norm(0.875);
        assert!((st.peq_gains_db[2] - 9.0).abs() < 0.01);
        st.reset_selected_band_zero();
        assert_eq!(st.peq_gains_db[2], 0.0);
        st.jog_freq_mode = true;
        st.set_jog_from_norm(1.0);
        assert_eq!(st.peq_band_idx[2], 23);
        st.set_dsp_mode(5);
        assert_eq!(st.dsp_mode, 5);
        st.q_narrow = true;
        assert!(st.q_narrow);
    }
}
