use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_pcb_enig_layout.rs"]
mod layout;

pub use self::layout::{
    PcbEnigLayout, PcbEnigState, PcbEnigUniform, ENIG_DECK_REF_H, ENIG_DECK_REF_W,
    ENIG_DEFAULT_SPECULAR, ENIG_DEFAULT_TRACE_PULSE, ENIG_DEFAULT_VIA_HALO, PCB_ENIG32_SILK_AR,
};

/// Bespoke 2.5D CNC ESD Metrology Bench Jig & Matte-Black FR-4 Carrier for `pcb-enig-bus-rta`.
pub struct PcbEnigFaceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_fab: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: PcbEnigState,
    hovered_btn: i32,
    hovered_knob: i32,
    drag_knob: Option<(usize, f32)>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl PcbEnigFaceplate {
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
            label: Some("sonora_pcb_enig_fp_bgl"),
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
                smp_e(6),
                tex_e(7),
            ],
        });
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_pcb_enig_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_pcb_enig.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_pcb_enig] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_pcb_enig: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_pcb_enig_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_pcb_enig_fp_pipeline"),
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
            label: Some("sonora_pcb_enig_fp_uniform"),
            size: std::mem::size_of::<PcbEnigUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_pcb_enig_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_fab = decal_cache.get_or_load(device, queue, "pcb_enig32_fab_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_fab,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_pcb_enig_silk_r8"),
            state: PcbEnigState::default(),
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
        l: &PcbEnigLayout,
        input_gain_norm: f32,
    ) -> i64 {
        let extra = pack_silk_key(
            (l.disp_rect[0] - l.deck_rect[0]).round() as i32,
            self.state.silk_state_hash(input_gain_norm),
        );
        let st = self.state;
        let gain_db = (fin0(input_gain_norm).clamp(0.0, 1.0) - 0.5) * 24.0;
        self.silkscreen.ensure_size(
            device,
            queue,
            l.is_faceplate_2d,
            l.deck_rect[2],
            l.deck_rect[3],
            extra,
            |c| {
                let (dx, dy, s) = (l.deck_rect[0], l.deck_rect[1], l.unit_s);
                let hr = l.header_rect;
                c.draw_text(
                    "6L FR-4 Tg180 \u{00b7} Z0=50\u{03a9} \u{00b7} REV H3",
                    hr[0] + hr[2] - 14.0 * s - dx,
                    hr[1] + hr[3] * 0.52 - dy,
                    7.6 * s,
                    0.08 * s,
                    SilkAlign::Right,
                    Some((hr[2] * 0.34).max(24.0)),
                );

                // SMA bulkhead labels.
                for (si, lbl) in ["L-IN", "R-IN", "OCXO"].iter().enumerate() {
                    let j = l.sma_jacks[si];
                    c.draw_centered(
                        lbl,
                        j[0] - dx,
                        j[1] + j[2] + 9.5 * s - dy,
                        5.2 * s,
                        0.08 * s,
                        Some(38.0 * s),
                    );
                }

                // +5V/HV rail toggle & SMD LED legends.
                let rt = l.rail_toggle_rect;
                c.draw_centered(
                    "+5V / HV",
                    (rt[0] + rt[2]) * 0.5 - dx,
                    rt[3] + 8.5 * s - dy,
                    5.4 * s,
                    0.08 * s,
                    Some(64.0 * s),
                );
                c.draw_centered(
                    "PLL LOCK",
                    l.pll_led[0] - dx,
                    l.pll_led[1] + l.pll_led[2] + 10.5 * s - dy,
                    5.2 * s,
                    0.08 * s,
                    Some(56.0 * s),
                );
                c.draw_centered(
                    "10M OCXO",
                    l.ocxo_led[0] - dx,
                    l.ocxo_led[1] + l.ocxo_led[2] + 10.5 * s - dy,
                    5.2 * s,
                    0.08 * s,
                    Some(58.0 * s),
                );

                // Ceramic QFP-64 DSP ASIC laser etching.
                let ar = l.asic_rect;
                let acx = ar[0] + ar[2] * 0.5 - dx;
                let acy = ar[1] + ar[3] * 0.5 - dy;
                c.draw_centered("SONORA", acx, acy - 12.0 * s, 6.2 * s, 0.14 * s, Some(ar[2] * 0.58));
                c.draw_centered("SL-3200BRT", acx, acy + 1.0 * s, 7.6 * s, 0.08 * s, Some(ar[2] * 0.62));
                c.draw_centered("QFP-64 DSP", acx, acy + 14.0 * s, 5.2 * s, 0.10 * s, Some(ar[2] * 0.56));
                c.draw_text("U1", ar[0] + ar[2] + 14.0 * s - dx, ar[1] - 5.0 * s - dy, 5.4 * s, 0.06 * s, SilkAlign::Left, Some(26.0 * s));

                // SW1 DIP-switch bank header & rocker legends.
                let db = l.dip_bank_rect;
                c.draw_centered(
                    "SW1 \u{00b7} GOLD PIANO DIP",
                    db[0] + db[2] * 0.5 - dx,
                    db[1] - 8.5 * s - dy,
                    5.4 * s,
                    0.12 * s,
                    Some(db[2] - 8.0 * s),
                );
                for (di, lbl) in ["PK", "PLS", "REF", "PAD"].iter().enumerate() {
                    let dr = l.dip_rects[di];
                    c.draw_centered(
                        lbl,
                        (dr[0] + dr[2]) * 0.5 - dx,
                        dr[3] + 10.0 * s - dy,
                        5.4 * s,
                        0.08 * s,
                        Some((dr[2] - dr[0]) + 4.0 * s),
                    );
                }

                // Tactile gold-dome PCB micro-switches.
                for (ti, lbl) in ["CAL/FLAT", "PEAK CLR", "BYPASS"].iter().enumerate() {
                    let tr = l.tact_rects[ti];
                    c.draw_centered(
                        lbl,
                        (tr[0] + tr[2]) * 0.5 - dx,
                        tr[1] - 9.0 * s - dy,
                        5.2 * s,
                        0.08 * s,
                        Some((tr[2] - tr[0]) + 6.0 * s),
                    );
                }

                // Two-line metrology legends left of each rotary trimpot/encoder.
                let trim_specs: [(&str, String); 4] = [
                    ("TRACE PULSE", format!("{:.2}x", st.trace_pulse)),
                    ("ENIG SPEC", format!("{:.2}x", st.enig_specular)),
                    ("VIA HALO", format!("{:.2}x", st.via_halo)),
                    ("INPUT LEVEL", format!("{gain_db:+.1}dB")),
                ];
                for (ki, (name, val_s)) in trim_specs.iter().enumerate() {
                    let k = l.knobs[ki];
                    let lx = k[0] - k[2] - 11.0 * s - dx;
                    let cy = k[1] - dy;
                    c.draw_text(name, lx, cy - 6.5 * s, 5.8 * s, 0.08 * s, SilkAlign::Right, Some(98.0 * s));
                    c.draw_text(val_s, lx, cy + 7.0 * s, 6.2 * s, 0.06 * s, SilkAlign::Right, Some(98.0 * s));
                }
            },
        )
    }

    pub fn build_uniform(
        &self,
        l: &PcbEnigLayout,
        input_gain_norm: f32,
        rad: CavityRadiance4,
    ) -> PcbEnigUniform {
        let st = &self.state;
        let mut knobs = l.knobs;
        for (i, slot) in knobs.iter_mut().enumerate() {
            slot[3] = st.knob_norm(i, input_gain_norm);
        }
        let mut pll_led = l.pll_led;
        pll_led[3] = if st.power_on { 0.94 } else { 0.0 };
        let mut ocxo_led = l.ocxo_led;
        ocxo_led[3] = if st.power_on {
            if st.dip_switches[3] { 0.95 } else { 0.72 }
        } else {
            0.0
        };
        PcbEnigUniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            bulkhead_rect: l.bulkhead_rect,
            pcb_rect: l.pcb_rect,
            header_rect: l.header_rect,
            fab_silk_rect: l.fab_silk_rect,
            frontend_rect: l.frontend_rect,
            asic_rect: l.asic_rect,
            dip_bank_rect: l.dip_bank_rect,
            disp_bezel_rect: l.disp_bezel_rect,
            disp_rect: l.disp_rect,
            trim_bay_rect: l.trim_bay_rect,
            rail_toggle_rect: l.rail_toggle_rect,
            pll_led,
            ocxo_led,
            scale_and_hover: [
                l.unit_s,
                self.hovered_btn as f32,
                self.hovered_knob as f32,
                f32::from(st.power_on),
            ],
            dip_states: [
                f32::from(st.dip_switches[0]),
                f32::from(st.dip_switches[1]),
                f32::from(st.dip_switches[2]),
                f32::from(st.dip_switches[3]),
            ],
            flags: [f32::from(st.bypass_on), st.enig_specular, st.via_halo, 0.0],
            standoffs: l.standoffs,
            sma_jacks: l.sma_jacks,
            fiducials: l.fiducials,
            dip_rects: l.dip_rects,
            tact_rects: l.tact_rects,
            knobs,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for PcbEnigFaceplate {
    fn preset_id(&self) -> &'static str {
        "pcb-enig-bus-rta"
    }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        PcbEnigLayout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        PcbEnigLayout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).disp_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        PcbEnigLayout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) {
        self.silkscreen.dimensions()
    }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 {
        self.silkscreen.release(device)
    }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        (if self.state.power_on { 0.85 } else { 0.0 }, Some([0.28, 0.94, 0.50]))
    }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        self.state.apply_tune_params(params);
    }
    fn clear_hover(&mut self) {
        self.hovered_btn = -1;
        self.hovered_knob = -1;
    }
    fn is_dragging(&self) -> bool {
        self.drag_knob.is_some()
    }
    fn on_pointer_up(&mut self) {
        self.drag_knob = None;
    }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_pcb_enig_panel(
                self.state.power_on,
                self.state.dip_switches[0],
                self.state.dip_switches[1],
                self.state.dip_switches[2],
                self.state.dip_switches[3],
                self.state.bypass_on,
                self.state.clear_peaks_epoch,
                self.state.trace_pulse,
                self.state.enig_specular,
                self.state.via_halo,
                is_bare,
            );
        }
        let l = PcbEnigLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l, ctx.input_gain_norm)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "power_on" => self.state.power_on = value >= 0.5,
            "dip_peak_hold" => self.state.dip_switches[0] = value >= 0.5,
            "dip_trace_pulse" => self.state.dip_switches[1] = value >= 0.5,
            "dip_ghost_ref" => self.state.dip_switches[2] = value >= 0.5,
            "dip_pad_10db" => self.state.dip_switches[3] = value >= 0.5,
            "bypass_on" => self.state.bypass_on = value >= 0.5,
            "trace_pulse" => self.state.trace_pulse = fin0(value).clamp(0.15, 1.85),
            "enig_specular" => self.state.enig_specular = fin0(value).clamp(0.25, 1.80),
            "via_halo" => self.state.via_halo = fin0(value).clamp(0.10, 1.60),
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = PcbEnigLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.hovered_knob = l.hit_test_knob(x_px, y_px).map(|i| i as i32).unwrap_or(-1);
        self.hovered_btn = if l.hit_test_rail_toggle(x_px, y_px) {
            0
        } else if let Some(di) = l.hit_test_dip(x_px, y_px) {
            1 + di as i32
        } else if let Some(ti) = l.hit_test_tact(x_px, y_px) {
            5 + ti as i32
        } else {
            -1
        };
        self.hovered_btn >= 0 || self.hovered_knob >= 0
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = PcbEnigLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 2432 + ki) {
                return match ki {
                    0 => {
                        self.state.trace_pulse = ENIG_DEFAULT_TRACE_PULSE;
                        FaceplateInputOutcome {
                            consumed: true,
                            effects: vec![
                                FaceplateHostEffect::ResetCustomParam(0),
                                FaceplateHostEffect::StatusFlash {
                                    message: "TRACE PULSE \u{00b7} 1.10x (DEFAULT)".into(),
                                    duration_sec: 1.2,
                                },
                            ],
                        }
                    }
                    1 => {
                        self.state.enig_specular = ENIG_DEFAULT_SPECULAR;
                        FaceplateInputOutcome {
                            consumed: true,
                            effects: vec![
                                FaceplateHostEffect::ResetCustomParam(1),
                                FaceplateHostEffect::StatusFlash {
                                    message: "ENIG SPEC \u{00b7} 1.05x (DEFAULT)".into(),
                                    duration_sec: 1.2,
                                },
                            ],
                        }
                    }
                    2 => {
                        self.state.via_halo = ENIG_DEFAULT_VIA_HALO;
                        FaceplateInputOutcome {
                            consumed: true,
                            effects: vec![
                                FaceplateHostEffect::ResetCustomParam(2),
                                FaceplateHostEffect::StatusFlash {
                                    message: "VIA HALO \u{00b7} 0.85x (DEFAULT)".into(),
                                    duration_sec: 1.2,
                                },
                            ],
                        }
                    }
                    _ => FaceplateInputOutcome {
                        consumed: true,
                        effects: vec![
                            FaceplateHostEffect::ResetInputGain,
                            FaceplateHostEffect::StatusFlash {
                                message: "INPUT LEVEL \u{00b7} 0.0 dB (UNITY)".into(),
                                duration_sec: 1.2,
                            },
                        ],
                    },
                };
            }
            self.drag_knob = Some((ki, self.state.knob_norm(ki, ctx.input_gain_norm)));
            return FaceplateInputOutcome::consumed();
        }
        if l.hit_test_rail_toggle(x_px, y_px) {
            self.state.power_on = !self.state.power_on;
            let msg = if self.state.power_on {
                "ENIG-32 \u{00b7} +5V / HV RAIL ENGAGED"
            } else {
                "ENIG-32 \u{00b7} RAIL STANDBY"
            };
            return FaceplateInputOutcome::with_flash(msg, 1.3);
        }
        if let Some(di) = l.hit_test_dip(x_px, y_px) {
            self.state.dip_switches[di] = !self.state.dip_switches[di];
            let on = if self.state.dip_switches[di] { "ON" } else { "OFF" };
            let name = ["PEAK HOLD", "TRACE PULSE", "GHOST REF", "-10dB PAD"][di];
            return FaceplateInputOutcome::with_flash(format!("SW1.{di} {name} \u{00b7} {on}"), 1.2);
        }
        if let Some(ti) = l.hit_test_tact(x_px, y_px) {
            return match ti {
                0 => {
                    self.state.bypass_on = false;
                    FaceplateInputOutcome {
                        consumed: true,
                        effects: vec![
                            FaceplateHostEffect::FlatSourceDirect,
                            FaceplateHostEffect::StatusFlash {
                                message: "CAL / FLAT \u{00b7} SOURCE DIRECT".into(),
                                duration_sec: 1.2,
                            },
                        ],
                    }
                }
                1 => {
                    self.state.clear_peaks_epoch = self.state.clear_peaks_epoch.wrapping_add(1);
                    FaceplateInputOutcome::with_flash("PEAK HOLD REGISTERS CLEARED", 1.1)
                }
                _ => {
                    self.state.bypass_on = !self.state.bypass_on;
                    let msg = if self.state.bypass_on {
                        "METROLOGY BYPASS ENGAGED"
                    } else {
                        "METROLOGY BUS ACTIVE"
                    };
                    FaceplateInputOutcome {
                        consumed: true,
                        effects: vec![
                            FaceplateHostEffect::ToggleBypass,
                            FaceplateHostEffect::StatusFlash {
                                message: msg.into(),
                                duration_sec: 1.2,
                            },
                        ],
                    }
                }
            };
        }
        FaceplateInputOutcome::default()
    }

    fn on_pointer_drag(&mut self, _x_px: f32, _y_px: f32, _dx: f32, dy: f32, _ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let Some((ki, cur)) = self.drag_knob.as_mut() else {
            return FaceplateInputOutcome::default();
        };
        *cur = (*cur - dy / 170.0).clamp(0.0, 1.0);
        let next = *cur;
        match *ki {
            0 => {
                self.state.set_trace_pulse_from_norm(next);
                FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![FaceplateHostEffect::SetCustomParam { index: 0, norm: self.state.trace_pulse_norm() }],
                }
            }
            1 => {
                self.state.set_enig_specular_from_norm(next);
                FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![FaceplateHostEffect::SetCustomParam { index: 1, norm: self.state.enig_specular_norm() }],
                }
            }
            2 => {
                self.state.set_via_halo_from_norm(next);
                FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![FaceplateHostEffect::SetCustomParam { index: 2, norm: self.state.via_halo_norm() }],
                }
            }
            _ => FaceplateInputOutcome {
                consumed: true,
                effects: vec![FaceplateHostEffect::SetInputGainNorm(next)],
            },
        }
    }

    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        ctx: &FaceplateDrawCtx<'_>,
    ) {
        let l = PcbEnigLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, ctx.input_gain_norm, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_pcb_enig_fp_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(display_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(self.silkscreen.view()) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&self.decal_sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.decal_fab.view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::Sampler(&self.materials.sampler) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_pcb_enig_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.002, g: 0.0025, b: 0.0035, a: 1.0 }),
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
