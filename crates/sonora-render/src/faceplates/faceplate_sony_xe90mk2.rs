use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_car_sony_xe90mk2::{
    XE90MK2_BAND_LABELS, XE90MK2_CONTOUR_CURVES_9, XE90MK2_CONTOUR_LABELS, XE90MK2_NUM_BANDS,
    XE90MK2_SUB_XOVER_LABELS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_sony_xe90mk2_layout.rs"]
mod layout;

pub use self::layout::{
    SonyXe90Mk2Layout, SonyXe90Mk2State, SonyXe90Mk2Uniform, SONY_WORDMARK_AR,
    SONY_XE90MK2_MODEL_SILK_AR, XE90MK2_DECK_REF_H, XE90MK2_DECK_REF_W,
};

const COMPACT_FREQ_LABELS: [&str; XE90MK2_NUM_BANDS] = [
    "60", "125", "250", "500", "1k", "2k", "4k", "8k", "16k",
];

/// Bespoke Sony XE-90MkII 1-DIN Dual-Tier 9-Fader Illuminated Car Equalizer & RTA Pod.
pub struct SonyXe90Mk2Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: SonyXe90Mk2State,
    hovered_btn: i32,
    hovered_knob: i32,
    hovered_fader: i32,
    drag_knob: Option<(usize, f32)>,
    drag_fader: Option<usize>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl SonyXe90Mk2Faceplate {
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
            label: Some("sonora_sony_xe90mk2_fp_bgl"),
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
            label: Some("faceplate_sony_xe90mk2_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_sony_xe90mk2.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_sony_xe90mk2] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_sony_xe90mk2: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_sony_xe90mk2_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_sony_xe90mk2_fp_pipeline"),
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
            label: Some("sonora_sony_xe90mk2_fp_uniform"),
            size: std::mem::size_of::<SonyXe90Mk2Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_sony_xe90mk2_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_xe90mk2_model_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_sony,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_sony_xe90mk2_silk_r8"),
            state: SonyXe90Mk2State::default(),
            hovered_btn: -1,
            hovered_knob: -1,
            hovered_fader: -1,
            drag_knob: None,
            drag_fader: None,
            last_click: None,
        }
    }

    pub fn ensure_deck_silkscreen(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        l: &SonyXe90Mk2Layout,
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
                               top: &str,
                               sub: &str| {
                    let b = l.buttons[i];
                    let cx = (b[0] + b[2]) * 0.5 - dx;
                    let cy = (b[1] + b[3]) * 0.5 - dy;
                    let mw = ((b[2] - b[0]) - 6.0 * s).max(8.0);
                    if compact {
                        cv.draw_centered(top, cx, cy, (9.0 * s).max(5.0), 0.08 * s, Some(mw));
                    } else {
                        cv.draw_centered(top, cx, cy - 6.0 * s, 9.2 * s, 0.14 * s, Some(mw));
                        cv.draw_centered(sub, cx, cy + 9.0 * s, 6.2 * s, 0.08 * s, Some(mw));
                    }
                };

                btn_lbl(c, 0, "EQ", "ON / DEFEAT");
                btn_lbl(c, 1, if compact { "SUB" } else { "SUB FREQ" }, "80 / 120 Hz");
                btn_lbl(c, 2, if compact { "FLAT" } else { "CURVE" }, "CYCLE / FLAT");
                btn_lbl(c, 3, if compact { "PEAK" } else { "RTA" }, "PEAK HOLD");

                // Fader bay dB scale ticks (+12, 0, -12) and 9 exact Sony XE-90MkII frequency labels.
                let y_zero = 0.5 * (l.fader_y_top + l.fader_y_bot);
                if !compact {
                    for (txt, py) in [
                        ("+12", l.fader_y_top),
                        ("0dB", y_zero),
                        ("-12", l.fader_y_bot),
                    ] {
                        c.draw_text(
                            txt,
                            264.0 * s,
                            py - dy,
                            6.8 * s,
                            0.12 * s,
                            SilkAlign::Right,
                            Some(30.0 * s),
                        );
                    }
                }
                let f_labels = if compact { &COMPACT_FREQ_LABELS } else { &XE90MK2_BAND_LABELS };
                for (fi, &lbl) in f_labels.iter().enumerate() {
                    c.draw_text(
                        lbl,
                        l.fader_x[fi] - dx,
                        301.0 * s,
                        (7.4 * s).max(4.8),
                        0.08 * s,
                        SilkAlign::Center,
                        Some(52.0 * s),
                    );
                }

                // Dual right pop-out knurled rotary pot legends.
                for (ki, full, short, sub_l, sub_r) in [
                    (0usize, "SUB LEVEL", "SUB", "-\u{221e}", "+8"),
                    (1usize, "FADER / GAIN", "GAIN", "R", "F"),
                ] {
                    let k = l.knobs[ki];
                    let kx = k[0] - dx;
                    c.draw_text(
                        if compact { short } else { full },
                        kx,
                        k[1] + k[2] + 22.0 * s - dy,
                        (7.4 * s).max(5.0),
                        0.16 * s,
                        SilkAlign::Center,
                        Some(92.0 * s),
                    );
                    if !compact {
                        c.draw_text(
                            "PUSH POP",
                            kx,
                            k[1] - k[2] - 18.0 * s - dy,
                            5.8 * s,
                            0.22 * s,
                            SilkAlign::Center,
                            Some(78.0 * s),
                        );
                        c.draw_text(sub_l, kx - k[2] - 4.0 * s, k[1] + k[2] * 0.72 - dy, 6.2 * s, 0.08 * s, SilkAlign::Right, Some(22.0 * s));
                        c.draw_text(sub_r, kx + k[2] + 4.0 * s, k[1] + k[2] * 0.72 - dy, 6.2 * s, 0.08 * s, SilkAlign::Left, Some(22.0 * s));
                    }
                }
            },
        )
    }

    fn pack_9(v: &[f32; XE90MK2_NUM_BANDS]) -> [[f32; 4]; 3] {
        [
            [v[0], v[1], v[2], v[3]],
            [v[4], v[5], v[6], v[7]],
            [v[8], 0.0, 0.0, 0.0],
        ]
    }

    pub fn build_uniform(
        &self,
        l: &SonyXe90Mk2Layout,
        input_gain_norm: f32,
        rad: CavityRadiance4,
    ) -> SonyXe90Mk2Uniform {
        let amber = [1.000, 0.533, 0.094]; // Signature warm amber-orange #FF8818 GaAsP
        let emerald = [0.141, 0.941, 0.741]; // Cyan-emerald #24F0BD
        let coral = [1.000, 0.231, 0.102];
        let st = &self.state;

        let bs = [
            if st.eq_enabled {
                [1.0, emerald[0], emerald[1], emerald[2]]
            } else {
                [0.22, coral[0], coral[1], coral[2]]
            },
            if st.sub_xover > 0 {
                [1.0, amber[0], amber[1], amber[2]]
            } else {
                [0.18, amber[0], amber[1], amber[2]]
            },
            [
                f32::from(st.contour_idx != 0 || st.custom_curve),
                amber[0],
                amber[1],
                amber[2],
            ],
            [
                if st.peak_hold_on { 1.0 } else { 0.22 },
                if st.peak_hold_on { coral[0] } else { emerald[0] },
                if st.peak_hold_on { coral[1] } else { emerald[1] },
                if st.peak_hold_on { coral[2] } else { emerald[2] },
            ],
        ];
        let knobs = [
            [l.knobs[0][0], l.knobs[0][1], l.knobs[0][2], st.sub_level.clamp(0.0, 1.0)],
            [
                l.knobs[1][0],
                l.knobs[1][1],
                l.knobs[1][2],
                st.effective_input_norm(input_gain_norm),
            ],
        ];
        SonyXe90Mk2Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            inner_bezel_rect: l.inner_bezel_rect,
            sony_badge_rect: l.sony_badge_rect,
            model_silk_rect: l.model_silk_rect,
            vfd_bezel_rect: l.vfd_bezel_rect,
            vfd_rect: l.vfd_rect,
            fader_bay_rect: l.fader_bay_rect,
            optics: [l.unit_s, st.amber_dimmer, st.eq_led_anim, l.tier_seam_y],
            interact: [
                self.hovered_btn as f32,
                self.hovered_knob as f32,
                self.hovered_fader as f32,
                self.drag_fader.map(|i| i as f32).unwrap_or(-1.0),
            ],
            fader_geom: [l.fader_y_top, l.fader_y_bot, l.fader_cap_w, l.fader_cap_h],
            fader_x: Self::pack_9(&l.fader_x),
            fader_db: Self::pack_9(&st.eq_9_db),
            knobs,
            buttons: l.buttons,
            btn_states: bs,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for SonyXe90Mk2Faceplate {
    fn preset_id(&self) -> &'static str { "car-sony-xe90mk2" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonyXe90Mk2Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonyXe90Mk2Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        SonyXe90Mk2Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        (self.state.amber_dimmer, Some([1.000, 0.533, 0.094]))
    }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        self.state.apply_tune_params(params);
    }
    fn clear_hover(&mut self) {
        self.hovered_btn = -1;
        self.hovered_knob = -1;
        self.hovered_fader = -1;
    }
    fn is_dragging(&self) -> bool { self.drag_knob.is_some() || self.drag_fader.is_some() }
    fn on_pointer_up(&mut self) {
        self.drag_knob = None;
        self.drag_fader = None;
    }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        self.state.step_anim(ctx.dt_sec);
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        let input_norm = self.state.effective_input_norm(ctx.input_gain_norm);
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_sony_xe90mk2_panel(
                self.state.eq_enabled,
                self.state.sub_xover,
                self.state.amber_dimmer,
                self.state.contour_code(),
                self.state.peak_hold_on,
                self.state.eq_9_db,
                self.state.sub_level,
                input_norm,
                is_bare,
            );
        }
        let l = SonyXe90Mk2Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "eq_contour" => {
                let ci = value.round().clamp(0.0, 4.0) as u8;
                self.state.contour_idx = ci;
                self.state.custom_curve = false;
                self.state.eq_9_db = XE90MK2_CONTOUR_CURVES_9[ci as usize];
            }
            "sub_xover" => self.state.sub_xover = value.round().clamp(0.0, 2.0) as u8,
            "amber_dimmer" => self.state.amber_dimmer = fin0(value).clamp(0.25, 1.0),
            "eq_enabled" => {
                let en = value >= 0.5;
                self.state.eq_enabled = en;
                self.state.eq_led_anim = if en { 1.0 } else { 0.0 };
            }
            "peak_hold_on" => self.state.peak_hold_on = value >= 0.5,
            "sub_level" => self.state.sub_level = fin0(value).clamp(0.0, 1.0),
            k if k.starts_with('f') && k.len() == 2 => {
                if let Ok(fi) = k[1..].parse::<usize>() {
                    self.state.set_fader_db(fi, value);
                }
            }
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = SonyXe90Mk2Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let btn = l.hit_test_button(x_px, y_px);
        let knb = l.hit_test_knob(x_px, y_px);
        let fad = l.hit_test_fader(x_px, y_px, None).map(|(i, _)| i);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_knob = knb.map(|i| i as i32).unwrap_or(-1);
        self.hovered_fader = fad.map(|i| i as i32).unwrap_or(-1);
        btn.is_some() || knb.is_some() || fad.is_some() || l.hit_test_vfd(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonyXe90Mk2Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 900 + ki) {
                return if ki == 0 {
                    self.state.sub_level = 0.75;
                    FaceplateInputOutcome::with_flash("SUB LEVEL \u{00b7} 0 dB (75%)", 1.2)
                } else {
                    self.state.input_override = None;
                    self.drag_knob = None;
                    FaceplateInputOutcome {
                        consumed: true,
                        effects: vec![
                            FaceplateHostEffect::ResetInputGain,
                            FaceplateHostEffect::StatusFlash {
                                message: "FADER / GAIN \u{00b7} 0.0 dB".into(),
                                duration_sec: 1.2,
                            },
                        ],
                    }
                };
            }
            let cur = if ki == 0 {
                self.state.sub_level
            } else {
                self.state.effective_input_norm(ctx.input_gain_norm)
            };
            self.drag_knob = Some((ki, cur));
            return FaceplateInputOutcome::consumed();
        }
        if let Some((fi, db)) = l.hit_test_fader(x_px, y_px, None) {
            if track_knob_click(&mut self.last_click, fi) {
                self.state.reset_fader_db(fi);
                return FaceplateInputOutcome::with_flash(
                    format!("EQ {} \u{00b7} 0.0 dB DETENT", XE90MK2_BAND_LABELS[fi]),
                    1.0,
                );
            }
            self.state.set_fader_db(fi, db);
            self.drag_fader = Some(fi);
            return FaceplateInputOutcome::with_flash(
                format!("EQ {} \u{00b7} {db:+.1} dB", XE90MK2_BAND_LABELS[fi]),
                0.7,
            );
        }
        if l.hit_test_vfd(x_px, y_px) {
            let pk = self.state.toggle_peak_hold();
            return FaceplateInputOutcome::with_flash(
                if pk { "RTA \u{00b7} PEAK HOLD ON" } else { "RTA \u{00b7} LIVE BAR MODE" },
                1.2,
            );
        }
        let Some(bi) = l.hit_test_button(x_px, y_px) else {
            return FaceplateInputOutcome::default();
        };
        let mut effects = Vec::new();
        let msg = match bi {
            0 => {
                if self.state.toggle_eq() {
                    "XE-90MKII \u{00b7} EQ ON".to_string()
                } else {
                    "XE-90MKII \u{00b7} EQ DEFEAT".to_string()
                }
            }
            1 => {
                let x = self.state.cycle_sub_xover();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "xe90_sub_xover",
                    choice_idx: x as usize,
                });
                format!("SUB FREQ \u{00b7} {}", XE90MK2_SUB_XOVER_LABELS[x as usize])
            }
            2 => {
                let (flat, ci) = self.state.press_curve_or_flat();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "xe90_eq_contour",
                    choice_idx: ci as usize,
                });
                if flat {
                    "EQ \u{00b7} FLAT 0 dB".to_string()
                } else {
                    format!("CONTOUR \u{00b7} {}", XE90MK2_CONTOUR_LABELS[ci as usize])
                }
            }
            3 => {
                if self.state.toggle_peak_hold() {
                    "RTA \u{00b7} PEAK HOLD ON".to_string()
                } else {
                    "RTA \u{00b7} LIVE BAR MODE".to_string()
                }
            }
            _ => return FaceplateInputOutcome::default(),
        };
        effects.push(FaceplateHostEffect::StatusFlash {
            message: msg,
            duration_sec: 1.25,
        });
        FaceplateInputOutcome { consumed: true, effects }
    }

    fn on_pointer_drag(
        &mut self,
        x_px: f32,
        y_px: f32,
        _dx: f32,
        dy: f32,
        ctx: &FaceplateHitCtx,
    ) -> FaceplateInputOutcome {
        if let Some(fi) = self.drag_fader {
            let l = SonyXe90Mk2Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
            if let Some((idx, db)) = l.hit_test_fader(x_px, y_px, Some(fi)) {
                self.state.set_fader_db(idx, db);
                return FaceplateInputOutcome::consumed();
            }
        }
        let Some((ki, cur)) = self.drag_knob.as_mut() else {
            return FaceplateInputOutcome::default();
        };
        *cur = (*cur - dy / 170.0).clamp(0.0, 1.0);
        let next = *cur;
        if *ki == 0 {
            self.state.sub_level = next;
            FaceplateInputOutcome::consumed()
        } else {
            self.state.input_override = Some(next);
            FaceplateInputOutcome {
                consumed: true,
                effects: vec![FaceplateHostEffect::SetInputGainNorm(next)],
            }
        }
    }

    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        ctx: &FaceplateDrawCtx<'_>,
    ) {
        let l = SonyXe90Mk2Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, ctx.input_gain_norm, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_sony_xe90mk2_fp_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(display_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(self.silkscreen.view()) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&self.decal_sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.decal_sony.view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&self.decal_model.view) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::Sampler(&self.materials.sampler) },
                wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_sony_xe90mk2_fp_pass"),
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
