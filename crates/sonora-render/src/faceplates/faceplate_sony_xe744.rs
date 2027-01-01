use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_car_sony_xe744::{
    XE744_BAND_LABELS, XE744_DISP_PATTERN_LABELS, XE744_EQ_ROUTING_LABELS, XE744_PRESET_LABELS,
    XE744_SUB_LPF_LABELS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_sony_xe744_layout.rs"]
mod layout;

pub use self::layout::{
    SonyXe744Layout, SonyXe744State, SonyXe744Uniform, SONY_WORDMARK_AR, SONY_XE744_MODEL_SILK_AR,
    XE744_DECK_REF_H, XE744_DECK_REF_W, XE744_DIMMER_CYCLE,
};

const BANK_FULL_LABELS: [&str; 7] = [
    "1 POPS", "2 ROCK", "3 JAZZ", "4 VOCAL", "USER 1", "USER 2", "MEM / FLAT",
];
const BANK_COMPACT_LABELS: [&str; 7] = [
    "POPS", "ROCK", "JAZZ", "VOC", "U1", "U2", "FLAT",
];

/// Bespoke 1993 Sony XE-744 1-DIN Synthesized Graphic Equalizer pod faceplate.
pub struct SonyXe744Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: SonyXe744State,
    hovered_btn: i32,
    hovered_knob: i32,
    drag_knob: Option<(usize, f32)>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl SonyXe744Faceplate {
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
            label: Some("sonora_sony_xe744_fp_bgl"),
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
            label: Some("faceplate_sony_xe744_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_sony_xe744.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_sony_xe744] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_sony_xe744: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_sony_xe744_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_sony_xe744_fp_pipeline"),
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
            label: Some("sonora_sony_xe744_fp_uniform"),
            size: std::mem::size_of::<SonyXe744Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_sony_xe744_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_xe744_model_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_sony,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_sony_xe744_silk_r8"),
            state: SonyXe744State::default(),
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
        l: &SonyXe744Layout,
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

                // Left function column.
                btn_lbl(c, 0, if compact { "PWR" } else { "PWR / ATT" }, 8.6);
                btn_lbl(c, 1, if compact { "EQ" } else { "EQ F+R / F / R" }, 7.8);
                btn_lbl(c, 2, if compact { "LPF" } else { "SUB LPF" }, 8.4);
                btn_lbl(c, 3, if compact { "DISP" } else { "DISP / SENS" }, 8.0);
                btn_lbl(c, 4, if compact { "DIM" } else { "ILLUM DIM" }, 8.0);

                // Lower 7-key genre & memory bank.
                let bank = if compact { &BANK_COMPACT_LABELS } else { &BANK_FULL_LABELS };
                for (i, &lbl) in bank.iter().enumerate() {
                    btn_lbl(c, 5 + i, lbl, if i == 6 { 6.6 } else { 7.6 });
                }

                // Right sculpted 4-way synthesized tuning pad.
                let rh = l.rocker_housing_rect;
                let rcx = rh[0] + rh[2] * 0.5 - dx;
                if !compact {
                    c.draw_centered(
                        "SYNTHESIZED TUNE",
                        rcx,
                        rh[1] - 11.0 * s - dy,
                        6.8 * s,
                        0.26 * s,
                        Some(138.0 * s),
                    );
                    c.draw_centered(
                        "BAND < / >  \u{00b7}  LVL -/+",
                        rcx,
                        rh[1] + rh[3] + 15.0 * s - dy,
                        6.2 * s,
                        0.16 * s,
                        Some(156.0 * s),
                    );
                }
                btn_lbl(c, 12, "+", 10.5);
                btn_lbl(c, 13, "-", 11.0);
                btn_lbl(c, 14, "<", 10.0);
                btn_lbl(c, 15, ">", 10.0);

                // Dual flanking automotive rotary knob labels.
                for (ki, full, short) in [(0usize, "SUB LEVEL", "SUB"), (1usize, "INPUT / FADER", "FADER")] {
                    let k = l.knobs[ki];
                    c.draw_text(
                        if compact { short } else { full },
                        k[0] - dx,
                        k[1] + k[2] + 18.0 * s - dy,
                        (7.0 * s).max(5.0),
                        0.18 * s,
                        SilkAlign::Center,
                        Some(76.0 * s),
                    );
                }
                if !compact {
                    c.draw_text(
                        "1-DIN UNDER-DASH EQ",
                        (l.vfd_bezel_rect[0] + l.vfd_bezel_rect[2] * 0.5) - dx,
                        31.0 * s,
                        6.8 * s,
                        0.32 * s,
                        SilkAlign::Center,
                        Some(260.0 * s),
                    );
                }
            },
        )
    }

    pub fn build_uniform(
        &self,
        l: &SonyXe744Layout,
        input_gain_norm: f32,
        rad: CavityRadiance4,
    ) -> SonyXe744Uniform {
        let amber = [1.000, 0.549, 0.102];  // Signature Sony Mobile #FF8C1A
        let emerald = [0.160, 0.960, 0.640];
        let coral = [1.000, 0.240, 0.100];
        let st = &self.state;
        let on_gate = if st.pwr_att_mode == 2 { 0.0 } else { 1.0 };

        let mut bs = [[0.0_f32; 4]; 16];
        bs[0] = match st.pwr_att_mode {
            0 => [1.0, emerald[0], emerald[1], emerald[2]],
            1 => [1.0, amber[0], amber[1], amber[2]],
            _ => [0.25, coral[0], coral[1], coral[2]],
        };
        bs[1] = if st.eq_routing == 3 {
            [0.2, coral[0], coral[1], coral[2]]
        } else {
            [on_gate, emerald[0], emerald[1], emerald[2]]
        };
        bs[2] = if st.sub_lpf > 0 {
            [on_gate, coral[0], coral[1], coral[2]]
        } else {
            [0.2, amber[0], amber[1], amber[2]]
        };
        bs[3] = [on_gate, amber[0], amber[1], amber[2]];
        bs[4] = [f32::from(st.illum_dimmer < 0.76) * on_gate, amber[0], amber[1], amber[2]];
        for i in 0..6 {
            let active_p = st.preset_idx == i as u8;
            let tint = if i >= 4 && st.memory_armed { coral } else { amber };
            bs[5 + i] = [f32::from(active_p || (i >= 4 && st.memory_armed)) * on_gate, tint[0], tint[1], tint[2]];
        }
        bs[11] = [
            f32::from(st.preset_idx == 6 || st.memory_armed) * on_gate,
            if st.memory_armed { coral[0] } else { emerald[0] },
            if st.memory_armed { coral[1] } else { emerald[1] },
            if st.memory_armed { coral[2] } else { emerald[2] },
        ];
        for slot in &mut bs[12..16] {
            *slot = [on_gate * 0.75, amber[0], amber[1], amber[2]];
        }

        let knobs = [
            [l.knobs[0][0], l.knobs[0][1], l.knobs[0][2], st.sub_level.clamp(0.0, 1.0)],
            [
                l.knobs[1][0],
                l.knobs[1][1],
                l.knobs[1][2],
                st.effective_input_norm(input_gain_norm),
            ],
        ];
        let avg_rad = (rad[0][3] + rad[1][3] + rad[2][3] + rad[3][3]) * 0.25;
        SonyXe744Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            inner_bezel_rect: l.inner_bezel_rect,
            latch_rect: l.latch_rect,
            sony_badge_rect: l.sony_badge_rect,
            model_silk_rect: l.model_silk_rect,
            vfd_bezel_rect: l.vfd_bezel_rect,
            vfd_rect: l.vfd_rect,
            rocker_housing_rect: l.rocker_housing_rect,
            optics: [l.unit_s, st.illum_dimmer, st.pwr_att_mode as f32, avg_rad],
            interact: [
                self.hovered_btn as f32,
                self.hovered_knob as f32,
                f32::from(st.memory_armed),
                st.sub_lpf as f32,
            ],
            knobs,
            buttons: l.buttons,
            btn_states: bs,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for SonyXe744Faceplate {
    fn preset_id(&self) -> &'static str { "car-sony-xe744" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonyXe744Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonyXe744Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        SonyXe744Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        let power_g = if self.state.pwr_att_mode == 2 { 0.0 } else { self.state.illum_dimmer };
        (power_g, Some([1.000, 0.549, 0.102]))
    }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        self.state.apply_tune_params(params);
    }
    fn clear_hover(&mut self) { self.hovered_btn = -1; self.hovered_knob = -1; }
    fn is_dragging(&self) -> bool { self.drag_knob.is_some() }
    fn on_pointer_up(&mut self) { self.drag_knob = None; }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        let input_fader = self.state.effective_input_norm(ctx.input_gain_norm);
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_sony_xe744_panel(
                self.state.disp_pattern,
                self.state.sub_lpf,
                self.state.illum_dimmer,
                self.state.eq_routing,
                self.state.preset_idx,
                self.state.selected_band,
                self.state.eq_9_db,
                self.state.sub_level,
                input_fader,
                self.state.pwr_att_mode,
                self.state.memory_armed,
                is_bare,
            );
        }
        let l = SonyXe744Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "disp_pattern" => self.state.disp_pattern = value.round().clamp(0.0, 3.0) as u8,
            "sub_lpf" => self.state.sub_lpf = value.round().clamp(0.0, 3.0) as u8,
            "illum_dimmer" => self.state.illum_dimmer = fin0(value).clamp(0.25, 1.0),
            "eq_routing" => self.state.eq_routing = value.round().clamp(0.0, 3.0) as u8,
            "preset_idx" => {
                let p = value.round().clamp(0.0, 6.0) as u8;
                if p == 6 {
                    self.state.preset_idx = 6;
                    self.state.eq_9_db = [0.0; 9];
                } else {
                    self.state.press_preset_or_user(p);
                }
            }
            "selected_band" => self.state.selected_band = value.round().clamp(0.0, 8.0) as u8,
            "sub_level" => self.state.sub_level = fin0(value).clamp(0.0, 1.0),
            "pwr_att_mode" => self.state.pwr_att_mode = value.round().clamp(0.0, 2.0) as u8,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = SonyXe744Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let btn = l.hit_test_button(x_px, y_px);
        let knb = l.hit_test_knob(x_px, y_px);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_knob = knb.map(|i| i as i32).unwrap_or(-1);
        btn.is_some() || knb.is_some() || l.hit_test_vfd(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonyXe744Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 744 + ki) {
                return if ki == 0 {
                    self.state.sub_level = 0.72;
                    FaceplateInputOutcome::with_flash("SUB LEVEL \u{00b7} 72%", 1.2)
                } else {
                    self.state.input_override = None;
                    self.drag_knob = None;
                    FaceplateInputOutcome {
                        consumed: true,
                        effects: vec![
                            FaceplateHostEffect::ResetInputGain,
                            FaceplateHostEffect::StatusFlash {
                                message: "INPUT / FADER \u{00b7} CENTER (0.0 dB)".into(),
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
        if l.hit_test_vfd(x_px, y_px) {
            let p = self.state.cycle_disp_pattern();
            return FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam {
                        param_id: "xe744_disp_pattern",
                        choice_idx: p as usize,
                    },
                    FaceplateHostEffect::StatusFlash {
                        message: format!("VFD \u{00b7} {}", XE744_DISP_PATTERN_LABELS[p as usize]),
                        duration_sec: 1.3,
                    },
                ],
            };
        }
        let Some(bi) = l.hit_test_button(x_px, y_px) else {
            return FaceplateInputOutcome::default();
        };
        let mut effects = Vec::new();
        let msg = match bi {
            0 => match self.state.cycle_pwr_att() {
                0 => "SONY XE-744 \u{00b7} POWER ON".to_string(),
                1 => "ATT \u{00b7} -20 dB".to_string(),
                _ => "SONY XE-744 \u{00b7} STANDBY".to_string(),
            },
            1 => XE744_EQ_ROUTING_LABELS[self.state.cycle_eq_routing() as usize].to_string(),
            2 => {
                let lpf = self.state.cycle_sub_lpf();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "xe744_sub_lpf",
                    choice_idx: lpf as usize,
                });
                format!("SUB \u{00b7} {}", XE744_SUB_LPF_LABELS[lpf as usize])
            }
            3 => {
                let p = self.state.cycle_disp_pattern();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "xe744_disp_pattern",
                    choice_idx: p as usize,
                });
                format!("DISP \u{00b7} {}", XE744_DISP_PATTERN_LABELS[p as usize])
            }
            4 => {
                let d = self.state.cycle_dimmer();
                effects.push(FaceplateHostEffect::SetCustomParam {
                    index: 2,
                    norm: self.state.dimmer_norm(),
                });
                format!("AMBER / VFD DIMMER \u{00b7} {:.0}%", d * 100.0)
            }
            5..=10 => {
                let (stored, p) = self.state.press_preset_or_user((bi - 5) as u8);
                if stored {
                    format!("STORED \u{00b7} {}", XE744_PRESET_LABELS[p as usize])
                } else {
                    format!("EQ \u{00b7} {}", XE744_PRESET_LABELS[p as usize])
                }
            }
            11 => {
                if self.state.press_memory_or_flat() {
                    "MEMORY ARMED \u{00b7} PRESS USER 1/2".to_string()
                } else {
                    "EQ \u{00b7} FLAT (0.0 dB)".to_string()
                }
            }
            12 => {
                let g = self.state.nudge_selected_db(1.0);
                format!("{} \u{00b7} {g:+.0} dB", XE744_BAND_LABELS[self.state.selected_band as usize])
            }
            13 => {
                let g = self.state.nudge_selected_db(-1.0);
                format!("{} \u{00b7} {g:+.0} dB", XE744_BAND_LABELS[self.state.selected_band as usize])
            }
            14 => {
                let b = self.state.step_band(-1) as usize;
                format!("BAND \u{00b7} {} ({:+.0} dB)", XE744_BAND_LABELS[b], self.state.eq_9_db[b])
            }
            15 => {
                let b = self.state.step_band(1) as usize;
                format!("BAND \u{00b7} {} ({:+.0} dB)", XE744_BAND_LABELS[b], self.state.eq_9_db[b])
            }
            _ => return FaceplateInputOutcome::default(),
        };
        effects.push(FaceplateHostEffect::StatusFlash { message: msg, duration_sec: 1.3 });
        FaceplateInputOutcome { consumed: true, effects }
    }

    fn on_pointer_drag(
        &mut self,
        _x_px: f32,
        _y_px: f32,
        _dx: f32,
        dy: f32,
        _ctx: &FaceplateHitCtx,
    ) -> FaceplateInputOutcome {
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
        let l = SonyXe744Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, ctx.input_gain_norm, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_sony_xe744_fp_bg"),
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
            label: Some("sonora_sony_xe744_fp_pass"),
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
