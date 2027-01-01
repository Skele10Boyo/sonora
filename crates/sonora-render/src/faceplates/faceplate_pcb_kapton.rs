use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_pcb_kapton_layout.rs"]
mod layout;

pub use self::layout::{
    PcbKaptonLayout, PcbKaptonState, PcbKaptonUniform, KAPTON_DECK_REF_H, KAPTON_DECK_REF_W,
    KAPTON_DEFAULT_COPPER_CONTRAST, KAPTON_DEFAULT_ICE_GOLD_SPLIT, KAPTON_DEFAULT_SCATTER,
    PCB_KAPTON_SILK_AR,
};

/// Bespoke 2.5D Satin Gunmetal-Titanium Probe Carrier & Open-Cavity Kyocera Ceramic ASIC Rig.
pub struct PcbKaptonFaceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_asic: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: PcbKaptonState,
    hovered_btn: i32,
    hovered_knob: i32,
    drag_knob: Option<(usize, f32)>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl PcbKaptonFaceplate {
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
            label: Some("sonora_pcb_kapton_fp_bgl"),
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
                tex_e(8),
            ],
        });
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_pcb_kapton_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_pcb_kapton.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_pcb_kapton] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_pcb_kapton: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_pcb_kapton_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_pcb_kapton_fp_pipeline"),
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
            label: Some("sonora_pcb_kapton_fp_uniform"),
            size: std::mem::size_of::<PcbKaptonUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_pcb_kapton_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_asic = decal_cache.get_or_load(device, queue, "pcb_kapton_asic_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_asic,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_pcb_kapton_silk_r8"),
            state: PcbKaptonState::default(),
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
        l: &PcbKaptonLayout,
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
                    "DUPONT 2-MIL HN \u{00b7} KYOCERA PGA-84 \u{00b7} REV H4",
                    hr[0] + hr[2] - 14.0 * s - dx,
                    hr[1] + hr[3] * 0.52 - dy,
                    7.2 * s,
                    0.07 * s,
                    SilkAlign::Right,
                    Some((hr[2] * 0.40).max(24.0)),
                );

                // Left ZIF cam-lock & status LED legends.
                let zc = l.zif_cam_rect;
                c.draw_centered(
                    "ZIF LATCH / BIAS",
                    (zc[0] + zc[2]) * 0.5 - dx,
                    zc[1] - 7.5 * s - dy,
                    5.2 * s,
                    0.07 * s,
                    Some(102.0 * s),
                );
                c.draw_centered(
                    "COF BIAS",
                    l.cof_led[0] - dx,
                    l.cof_led[1] + l.cof_led[2] + 10.0 * s - dy,
                    4.9 * s,
                    0.06 * s,
                    Some(48.0 * s),
                );
                c.draw_centered(
                    "SUBSTRATE",
                    l.sub_led[0] - dx,
                    l.sub_led[1] + l.sub_led[2] + 10.0 * s - dy,
                    4.9 * s,
                    0.06 * s,
                    Some(50.0 * s),
                );
                let zs = l.zif_socket_rect;
                c.draw_centered(
                    "24-CH",
                    zs[0] - 24.0 * s - dx,
                    zs[1] + zs[3] * 0.44 - dy,
                    5.2 * s,
                    0.06 * s,
                    Some(42.0 * s),
                );
                c.draw_centered(
                    "ZIF",
                    zs[0] - 24.0 * s - dx,
                    zs[1] + zs[3] * 0.54 - dy,
                    5.6 * s,
                    0.08 * s,
                    Some(42.0 * s),
                );

                // Right Kyocera open-cavity ceramic ASIC nameplate plaque.
                let pq = l.asic_plaque_rect;
                let pcx = pq[0] + pq[2] * 0.5 - dx;
                let pcy = pq[1] + pq[3] * 0.5 - dy;
                let pw = (pq[2] - 10.0 * s).max(20.0);
                c.draw_centered("KYOCERA Al2O3 \u{00b7} PGA-84", pcx, pcy - 15.0 * s, 5.4 * s, 0.08 * s, Some(pw));
                c.draw_centered("DIE: SL-KAP24X (OPEN CAVITY)", pcx, pcy + 0.5 * s, 5.0 * s, 0.06 * s, Some(pw));
                c.draw_centered("36\u{00d7} 24K AU ULTRASONIC WIRE", pcx, pcy + 15.0 * s, 4.8 * s, 0.06 * s, Some(pw));

                // 5 tactile gold-dome probe key legends.
                for (ti, lbl) in ["SSS BLIGHT", "PEAK HOLD", "GHOST REF", "PEAK CLR", "BYPASS"].iter().enumerate() {
                    let tr = l.tact_rects[ti];
                    c.draw_centered(
                        lbl,
                        (tr[0] + tr[2]) * 0.5 - dx,
                        tr[1] - 9.0 * s - dy,
                        5.1 * s,
                        0.07 * s,
                        Some((tr[2] - tr[0]) + 2.0 * s),
                    );
                }

                // 4 micrometer vernier dial legends (2-line right-aligned left of each dial).
                let specs: [(&str, String, f32); 4] = [
                    ("KAPTON SCAT", format!("{:.2}x", st.kapton_scatter), 84.0 * s),
                    ("COPPER CONT", format!("{:.2}x", st.copper_contrast), 96.0 * s),
                    ("ICE / GOLD", format!("{:.2}", st.ice_gold_split), 96.0 * s),
                    ("INPUT GAIN", format!("{gain_db:+.1}dB"), 96.0 * s),
                ];
                for (ki, (name, val_s, max_w)) in specs.iter().enumerate() {
                    let k = l.knobs[ki];
                    let lx = k[0] - k[2] - 10.0 * s - dx;
                    let cy = k[1] - dy;
                    c.draw_text(name, lx, cy - 6.5 * s, 5.6 * s, 0.07 * s, SilkAlign::Right, Some(*max_w));
                    c.draw_text(val_s, lx, cy + 7.0 * s, 6.0 * s, 0.05 * s, SilkAlign::Right, Some(*max_w));
                }
            },
        )
    }

    pub fn build_uniform(
        &self,
        l: &PcbKaptonLayout,
        input_gain_norm: f32,
        rad: CavityRadiance4,
    ) -> PcbKaptonUniform {
        let st = &self.state;
        let mut knobs = l.knobs;
        for (i, slot) in knobs.iter_mut().enumerate() {
            slot[3] = st.knob_norm(i, input_gain_norm);
        }
        let mut cof_led = l.cof_led;
        cof_led[3] = if st.zif_bias_on { 0.96 } else { 0.0 };
        let mut sub_led = l.sub_led;
        sub_led[3] = if st.zif_bias_on {
            if st.sss_backlight_on { 0.94 } else { 0.42 }
        } else {
            0.0
        };
        PcbKaptonUniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            header_rect: l.header_rect,
            asic_silk_rect: l.asic_silk_rect,
            zif_bay_rect: l.zif_bay_rect,
            zif_cam_rect: l.zif_cam_rect,
            zif_socket_rect: l.zif_socket_rect,
            cof_led,
            sub_led,
            stiffener_top_rect: l.stiffener_top_rect,
            stiffener_bot_rect: l.stiffener_bot_rect,
            disp_bezel_rect: l.disp_bezel_rect,
            disp_rect: l.disp_rect,
            asic_bay_rect: l.asic_bay_rect,
            asic_pkg_rect: l.asic_pkg_rect,
            asic_plaque_rect: l.asic_plaque_rect,
            control_bay_rect: l.control_bay_rect,
            scale_and_hover: [
                l.unit_s,
                self.hovered_btn as f32,
                self.hovered_knob as f32,
                f32::from(st.zif_bias_on),
            ],
            tact_states: [
                f32::from(st.sss_backlight_on),
                f32::from(st.peak_hold_on),
                f32::from(st.ghost_ref_on),
                f32::from(st.bypass_on),
            ],
            params_a: [st.kapton_scatter, st.copper_contrast, st.ice_gold_split, 0.0],
            dowels: l.dowels,
            tact_rects: l.tact_rects,
            knobs,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for PcbKaptonFaceplate {
    fn preset_id(&self) -> &'static str {
        "pcb-kapton-flex-asic"
    }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        PcbKaptonLayout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        PcbKaptonLayout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).disp_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        PcbKaptonLayout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) {
        self.silkscreen.dimensions()
    }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 {
        self.silkscreen.release(device)
    }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        (if self.state.zif_bias_on { 0.88 } else { 0.0 }, Some([0.96, 0.60, 0.18]))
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
            ctrl.sync_pcb_kapton_panel(
                self.state.zif_bias_on,
                self.state.sss_backlight_on,
                self.state.peak_hold_on,
                self.state.ghost_ref_on,
                self.state.bypass_on,
                self.state.clear_peaks_epoch,
                self.state.kapton_scatter,
                self.state.copper_contrast,
                self.state.ice_gold_split,
                is_bare,
            );
        }
        let l = PcbKaptonLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l, ctx.input_gain_norm)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "zif_bias_on" => self.state.zif_bias_on = value >= 0.5,
            "sss_backlight_on" => self.state.sss_backlight_on = value >= 0.5,
            "peak_hold_on" => self.state.peak_hold_on = value >= 0.5,
            "ghost_ref_on" => self.state.ghost_ref_on = value >= 0.5,
            "bypass_on" => self.state.bypass_on = value >= 0.5,
            "kapton_scatter" => self.state.kapton_scatter = fin0(value).clamp(0.25, 1.85),
            "copper_contrast" => self.state.copper_contrast = fin0(value).clamp(0.25, 1.85),
            "ice_gold_split" => self.state.ice_gold_split = fin0(value).clamp(0.25, 0.90),
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = PcbKaptonLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.hovered_knob = l.hit_test_knob(x_px, y_px).map(|i| i as i32).unwrap_or(-1);
        self.hovered_btn = if l.hit_test_zif_cam(x_px, y_px) {
            0
        } else if let Some(ti) = l.hit_test_tact(x_px, y_px) {
            1 + ti as i32
        } else {
            -1
        };
        self.hovered_btn >= 0 || self.hovered_knob >= 0
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = PcbKaptonLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 2524 + ki) {
                return match ki {
                    0 => {
                        self.state.kapton_scatter = KAPTON_DEFAULT_SCATTER;
                        FaceplateInputOutcome {
                            consumed: true,
                            effects: vec![
                                FaceplateHostEffect::ResetCustomParam(0),
                                FaceplateHostEffect::StatusFlash {
                                    message: "KAPTON SCATTER \u{00b7} 1.05x (DEFAULT)".into(),
                                    duration_sec: 1.2,
                                },
                            ],
                        }
                    }
                    1 => {
                        self.state.copper_contrast = KAPTON_DEFAULT_COPPER_CONTRAST;
                        FaceplateInputOutcome {
                            consumed: true,
                            effects: vec![
                                FaceplateHostEffect::ResetCustomParam(1),
                                FaceplateHostEffect::StatusFlash {
                                    message: "COPPER CONTRAST \u{00b7} 1.05x (DEFAULT)".into(),
                                    duration_sec: 1.2,
                                },
                            ],
                        }
                    }
                    2 => {
                        self.state.ice_gold_split = KAPTON_DEFAULT_ICE_GOLD_SPLIT;
                        FaceplateInputOutcome {
                            consumed: true,
                            effects: vec![
                                FaceplateHostEffect::ResetCustomParam(2),
                                FaceplateHostEffect::StatusFlash {
                                    message: "ICE / GOLD SPLIT \u{00b7} 0.62 (DEFAULT)".into(),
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
                                message: "INPUT GAIN \u{00b7} 0.0 dB (UNITY)".into(),
                                duration_sec: 1.2,
                            },
                        ],
                    },
                };
            }
            self.drag_knob = Some((ki, self.state.knob_norm(ki, ctx.input_gain_norm)));
            return FaceplateInputOutcome::consumed();
        }
        if l.hit_test_zif_cam(x_px, y_px) {
            self.state.zif_bias_on = !self.state.zif_bias_on;
            let msg = if self.state.zif_bias_on {
                "ZIF LATCH LOCKED \u{00b7} COF BIAS ACTIVE"
            } else {
                "ZIF LATCH RELEASED \u{00b7} BIAS STANDBY"
            };
            return FaceplateInputOutcome::with_flash(msg, 1.3);
        }
        if let Some(ti) = l.hit_test_tact(x_px, y_px) {
            return match ti {
                0 => {
                    self.state.sss_backlight_on = !self.state.sss_backlight_on;
                    let on = if self.state.sss_backlight_on { "ON" } else { "OFF" };
                    FaceplateInputOutcome::with_flash(format!("SSS BACKLIGHT \u{00b7} {on}"), 1.2)
                }
                1 => {
                    self.state.peak_hold_on = !self.state.peak_hold_on;
                    let on = if self.state.peak_hold_on { "ON" } else { "OFF" };
                    FaceplateInputOutcome::with_flash(format!("COF PEAK HOLD \u{00b7} {on}"), 1.2)
                }
                2 => {
                    self.state.ghost_ref_on = !self.state.ghost_ref_on;
                    let on = if self.state.ghost_ref_on { "ON" } else { "OFF" };
                    FaceplateInputOutcome::with_flash(format!("GHOST REFERENCE \u{00b7} {on}"), 1.2)
                }
                3 => {
                    self.state.clear_peaks_epoch = self.state.clear_peaks_epoch.wrapping_add(1);
                    FaceplateInputOutcome::with_flash("COF PEAK REGISTERS CLEARED", 1.1)
                }
                _ => {
                    self.state.bypass_on = !self.state.bypass_on;
                    let msg = if self.state.bypass_on {
                        "PROBE BYPASS ENGAGED"
                    } else {
                        "PROBE BUS ACTIVE"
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
                self.state.set_kapton_scatter_from_norm(next);
                FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![FaceplateHostEffect::SetCustomParam { index: 0, norm: self.state.kapton_scatter_norm() }],
                }
            }
            1 => {
                self.state.set_copper_contrast_from_norm(next);
                FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![FaceplateHostEffect::SetCustomParam { index: 1, norm: self.state.copper_contrast_norm() }],
                }
            }
            2 => {
                self.state.set_ice_gold_split_from_norm(next);
                FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![FaceplateHostEffect::SetCustomParam { index: 2, norm: self.state.ice_gold_split_norm() }],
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
        let l = PcbKaptonLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, ctx.input_gain_norm, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_pcb_kapton_fp_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(display_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(self.silkscreen.view()) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&self.decal_sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.decal_asic.view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::Sampler(&self.materials.sampler) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view) },
                wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&self.materials.satin_champagne_gold_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_pcb_kapton_fp_pass"),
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
