use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_car_alpine_3331::{
    ALPINE_3331_BAND_LABELS, ALPINE_3331_DISP_MODE_LABELS, ALPINE_3331_NUM_BANDS,
    ALPINE_3331_PRESET_LABELS, ALPINE_3331_SUB_PHASE_LPF_LABELS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_alpine_3331_layout.rs"]
mod layout;

pub use self::layout::{
    Alpine3331Layout, Alpine3331State, Alpine3331Uniform, ALPINE_3331_DECK_REF_H,
    ALPINE_3331_DECK_REF_W, ALPINE_3331_DIMMER_CYCLE, ALPINE_3331_MODEL_SILK_AR, ALPINE_BADGE_AR,
};

const CHICLET_DIGITS: [&str; 6] = ["1", "2", "3", "4", "5", "6"];

/// Bespoke 1991 Alpine 3331 1-DIN 11-Band Computer Graphic Equalizer faceplate.
pub struct Alpine3331Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_alpine: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: Alpine3331State,
    hovered_btn: i32,
    hovered_knob: i32,
    drag_knob: Option<(usize, f32)>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl Alpine3331Faceplate {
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
            label: Some("sonora_alpine_3331_fp_bgl"),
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
            label: Some("faceplate_alpine_3331_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_alpine_3331.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_alpine_3331] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_alpine_3331: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_alpine_3331_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_alpine_3331_fp_pipeline"),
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
            label: Some("sonora_alpine_3331_fp_uniform"),
            size: std::mem::size_of::<Alpine3331Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_alpine_3331_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_alpine = decal_cache.get_or_load(device, queue, "alpine_five_stripe_metal.png");
        let decal_model = decal_cache.get_or_load(device, queue, "alpine_3331_model_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_alpine,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_alpine_3331_silk_r8"),
            state: Alpine3331State::default(),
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
        l: &Alpine3331Layout,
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

                // Left Function Cluster.
                btn_lbl(c, 0, if compact { "PWR" } else { "POWER" }, 8.8);
                btn_lbl(c, 1, if compact { "DEF" } else { "DEFEAT" }, 8.6);
                btn_lbl(c, 2, if compact { "DISP" } else { "DISP MODE" }, 8.2);
                btn_lbl(c, 3, if compact { "SUB" } else { "SUB PHASE" }, 8.0);
                btn_lbl(c, 4, if compact { "DIM" } else { "ILLUM DIM" }, 8.2);

                // Signature 6 Translucent Emerald Square Chiclets (1..6) + M.E.M.O.
                for (i, &dig) in CHICLET_DIGITS.iter().enumerate() {
                    btn_lbl(c, 5 + i, dig, 15.0);
                }
                btn_lbl(c, 11, if compact { "MEMO" } else { "M.E.M.O." }, 8.6);

                // Right 4-Way Computer Rocker (`BAND < / >` & `LEVEL + / -`).
                let rh = l.rocker_housing_rect;
                let rcx = rh[0] + rh[2] * 0.5 - dx;
                if !compact {
                    c.draw_centered(
                        "COMPUTER EQ",
                        rcx,
                        rh[1] - 12.0 * s - dy,
                        7.0 * s,
                        0.26 * s,
                        Some(132.0 * s),
                    );
                    c.draw_centered(
                        "BAND < / >  \u{00b7}  LVL -/+",
                        rcx,
                        rh[1] + rh[3] + 18.0 * s - dy,
                        6.4 * s,
                        0.16 * s,
                        Some(152.0 * s),
                    );
                }
                btn_lbl(c, 12, "+", 11.0);
                btn_lbl(c, 13, "-", 11.5);
                btn_lbl(c, 14, "<", 10.5);
                btn_lbl(c, 15, ">", 10.5);

                // Dual Knurled Alpine Rotary Trims (`SUBWOOFER LEVEL` & `INPUT / FADER`).
                for (ki, full, short) in [(0usize, "SUB LEVEL", "SUB"), (1usize, "INPUT / FADER", "FADER")] {
                    let k = l.knobs[ki];
                    c.draw_text(
                        if compact { short } else { full },
                        k[0] - dx,
                        k[1] + k[2] + 20.0 * s - dy,
                        (7.0 * s).max(5.0),
                        0.16 * s,
                        SilkAlign::Center,
                        Some(76.0 * s),
                    );
                }
                if !compact {
                    c.draw_text(
                        "11-BAND SPECTRUM ANALYZER",
                        (l.vfd_bezel_rect[0] + l.vfd_bezel_rect[2] * 0.5) - dx,
                        28.5 * s,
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
        l: &Alpine3331Layout,
        input_gain_norm: f32,
        rad: CavityRadiance4,
    ) -> Alpine3331Uniform {
        let emerald = [0.118, 0.910, 0.471];   // #1EE878 Alpine Emerald
        let amber_red = [1.000, 0.290, 0.110]; // #FF4A1C Amber-Red
        let lime = [0.851, 1.000, 0.451];      // #D9FF73 Lime-Gold
        let st = &self.state;
        let on_gate = f32::from(!st.pwr_off);

        let mut bs = [[0.0_f32; 4]; 16];
        bs[0] = if st.pwr_off {
            [0.25, amber_red[0], amber_red[1], amber_red[2]]
        } else {
            [1.0, emerald[0], emerald[1], emerald[2]]
        };
        bs[1] = if st.eq_defeat {
            [on_gate, amber_red[0], amber_red[1], amber_red[2]]
        } else {
            [on_gate * 0.85, emerald[0], emerald[1], emerald[2]]
        };
        bs[2] = [on_gate, emerald[0], emerald[1], emerald[2]];
        bs[3] = match st.sub_phase_lpf {
            0 => [0.22 * on_gate, emerald[0], emerald[1], emerald[2]],
            2 => [on_gate, amber_red[0], amber_red[1], amber_red[2]],
            _ => [on_gate, emerald[0], emerald[1], emerald[2]],
        };
        bs[4] = [f32::from(st.emerald_dimmer < 0.76) * on_gate, emerald[0], emerald[1], emerald[2]];

        // 6 Translucent Emerald Square Chiclets (`1..6`): active preset glows brightest emerald jewel.
        for i in 0..6 {
            let is_cur = st.preset_idx == i as u8 && !st.eq_defeat;
            let tint = if st.memory_armed { lime } else { emerald };
            bs[5 + i] = [f32::from(is_cur || st.memory_armed) * on_gate, tint[0], tint[1], tint[2]];
        }
        bs[11] = [
            f32::from(st.memory_armed) * on_gate,
            if st.memory_armed { amber_red[0] } else { emerald[0] },
            if st.memory_armed { amber_red[1] } else { emerald[1] },
            if st.memory_armed { amber_red[2] } else { emerald[2] },
        ];
        for slot in &mut bs[12..16] {
            *slot = [on_gate * 0.80, emerald[0], emerald[1], emerald[2]];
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
        Alpine3331Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            inner_bezel_rect: l.inner_bezel_rect,
            chiclet_well_rect: l.chiclet_well_rect,
            alpine_badge_rect: l.alpine_badge_rect,
            model_silk_rect: l.model_silk_rect,
            vfd_bezel_rect: l.vfd_bezel_rect,
            vfd_rect: l.vfd_rect,
            rocker_housing_rect: l.rocker_housing_rect,
            optics: [l.unit_s, st.emerald_dimmer, f32::from(st.pwr_off), avg_rad],
            interact: [
                self.hovered_btn as f32,
                self.hovered_knob as f32,
                f32::from(st.memory_armed),
                st.sub_phase_lpf as f32,
            ],
            knobs,
            buttons: l.buttons,
            btn_states: bs,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for Alpine3331Faceplate {
    fn preset_id(&self) -> &'static str { "car-alpine-3331" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        Alpine3331Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        Alpine3331Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        Alpine3331Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        let power_g = if self.state.pwr_off { 0.0 } else { self.state.emerald_dimmer };
        (power_g, Some([0.118, 0.910, 0.471]))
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
            ctrl.sync_alpine_3331_panel(
                self.state.disp_mode,
                self.state.sub_phase_lpf,
                self.state.emerald_dimmer,
                self.state.eq_defeat,
                self.state.preset_idx,
                self.state.selected_band,
                self.state.eq_11_db,
                self.state.sub_level,
                input_fader,
                self.state.pwr_off,
                self.state.memory_armed,
                is_bare,
            );
        }
        let l = Alpine3331Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "disp_mode" => self.state.disp_mode = value.round().clamp(0.0, 2.0) as u8,
            "sub_phase_lpf" => self.state.sub_phase_lpf = value.round().clamp(0.0, 3.0) as u8,
            "emerald_dimmer" => self.state.emerald_dimmer = fin0(value).clamp(0.25, 1.0),
            "eq_defeat" => self.state.eq_defeat = value >= 0.5,
            "preset_idx" => {
                let p = value.round().clamp(0.0, 5.0) as u8;
                self.state.press_chiclet(p);
            }
            "selected_band" => {
                self.state.selected_band = value.round().clamp(0.0, (ALPINE_3331_NUM_BANDS - 1) as f32) as u8;
            }
            "sub_level" => self.state.sub_level = fin0(value).clamp(0.0, 1.0),
            "pwr_off" => self.state.pwr_off = value >= 0.5,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = Alpine3331Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let btn = l.hit_test_button(x_px, y_px);
        let knb = l.hit_test_knob(x_px, y_px);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_knob = knb.map(|i| i as i32).unwrap_or(-1);
        btn.is_some() || knb.is_some() || l.hit_test_vfd(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = Alpine3331Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 3331 + ki) {
                return if ki == 0 {
                    self.state.sub_level = 0.74;
                    FaceplateInputOutcome::with_flash("SUBWOOFER LEVEL \u{00b7} 74%", 1.2)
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
            let m = self.state.cycle_disp_mode();
            return FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam {
                        param_id: "a3331_disp_mode",
                        choice_idx: m as usize,
                    },
                    FaceplateHostEffect::StatusFlash {
                        message: format!("VFD \u{00b7} {}", ALPINE_3331_DISP_MODE_LABELS[m as usize]),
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
            0 => {
                if self.state.toggle_power() {
                    "ALPINE 3331 \u{00b7} STANDBY".to_string()
                } else {
                    "ALPINE 3331 \u{00b7} POWER ON".to_string()
                }
            }
            1 => {
                if self.state.toggle_defeat() {
                    "EQ DEFEAT \u{00b7} FLAT BYPASS".to_string()
                } else {
                    format!("EQ ACTIVE \u{00b7} {}", ALPINE_3331_PRESET_LABELS[self.state.preset_idx as usize])
                }
            }
            2 => {
                let m = self.state.cycle_disp_mode();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "a3331_disp_mode",
                    choice_idx: m as usize,
                });
                format!("DISP \u{00b7} {}", ALPINE_3331_DISP_MODE_LABELS[m as usize])
            }
            3 => {
                let sp = self.state.cycle_sub_phase_lpf();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "a3331_sub_phase_lpf",
                    choice_idx: sp as usize,
                });
                format!("SUB \u{00b7} {}", ALPINE_3331_SUB_PHASE_LPF_LABELS[sp as usize])
            }
            4 => {
                let d = self.state.cycle_dimmer();
                effects.push(FaceplateHostEffect::SetCustomParam {
                    index: 2,
                    norm: self.state.dimmer_norm(),
                });
                format!("EMERALD / VFD DIMMER \u{00b7} {:.0}%", d * 100.0)
            }
            5..=10 => {
                let (stored, p) = self.state.press_chiclet((bi - 5) as u8);
                if stored {
                    format!("M.E.M.O. STORED \u{00b7} {}", ALPINE_3331_PRESET_LABELS[p as usize])
                } else {
                    format!("CHICLET \u{00b7} {}", ALPINE_3331_PRESET_LABELS[p as usize])
                }
            }
            11 => {
                if self.state.toggle_memory_arm() {
                    "M.E.M.O. ARMED \u{00b7} PRESS CHICLET 1..6".to_string()
                } else {
                    "M.E.M.O. \u{00b7} CANCELLED".to_string()
                }
            }
            12 => {
                let g = self.state.nudge_selected_db(1.0);
                format!("{} \u{00b7} {g:+.0} dB", ALPINE_3331_BAND_LABELS[self.state.selected_band as usize])
            }
            13 => {
                let g = self.state.nudge_selected_db(-1.0);
                format!("{} \u{00b7} {g:+.0} dB", ALPINE_3331_BAND_LABELS[self.state.selected_band as usize])
            }
            14 => {
                let b = self.state.step_band(-1) as usize;
                format!("BAND \u{00b7} {} ({:+.0} dB)", ALPINE_3331_BAND_LABELS[b], self.state.eq_11_db[b])
            }
            15 => {
                let b = self.state.step_band(1) as usize;
                format!("BAND \u{00b7} {} ({:+.0} dB)", ALPINE_3331_BAND_LABELS[b], self.state.eq_11_db[b])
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
        let l = Alpine3331Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, ctx.input_gain_norm, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_alpine_3331_fp_bg"),
            layout: &self.bgl,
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
            label: Some("sonora_alpine_3331_fp_pass"),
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
