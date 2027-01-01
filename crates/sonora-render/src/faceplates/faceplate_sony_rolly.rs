use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::controller::is_snapshot_silent;
use crate::displays::oel_sony_rolly::compute_rolly_ms_metrics;
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_sony_rolly_layout.rs"]
mod layout;

pub use self::layout::{
    SonyRollyLayout, SonyRollyState, SonyRollyUniform, ROLLY_DECK_REF_H, ROLLY_DECK_REF_W,
    ROLLY_DEFAULT_RING_FOCUS, ROLLY_DEFAULT_WING_GAIN, SONY_CHROME_AR, SONY_ROLLY_SILK_AR,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum RollyDragTarget {
    LeftWheel,
    RightWheel,
    RingKnob,
}

/// Bespoke 2.5D `2007 Sony Rolly SEP-10BT` Kinetic Pearl Ovoid & Obsidian-Titanium Cradle faceplate.
pub struct SonyRollyFaceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: SonyRollyState,
    hover_code: i32,
    drag_state: Option<(RollyDragTarget, f32)>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl SonyRollyFaceplate {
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
            label: Some("sonora_sony_rolly_fp_bgl"),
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
                tex_e(9),
            ],
        });
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_sony_rolly_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_sony_rolly.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_sony_rolly] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_sony_rolly: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_sony_rolly_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_sony_rolly_fp_pipeline"),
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
            label: Some("sonora_sony_rolly_fp_uniform"),
            size: std::mem::size_of::<SonyRollyUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_sony_rolly_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_rolly_sep10bt_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_sony,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_sony_rolly_silk_r8"),
            state: SonyRollyState::default(),
            hover_code: -1,
            drag_state: None,
            last_click: None,
        }
    }

    pub fn ensure_deck_silkscreen(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        l: &SonyRollyLayout,
    ) -> i64 {
        let extra = pack_silk_key(
            (l.disp_rect[0] - l.deck_rect[0]).round() as i32,
            self.state.silk_state_hash(),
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
                let bt_lbl = if self.state.bt_stream_usb { "USB / DAC" } else { "BT / STREAM" };
                let servo_lbl = if self.state.wing_hold { "SERVO: HOLD" } else { "MOTION SERVO" };
                let pal_lbl = match self.state.oel_palette {
                    0 => "OEL: WHITE",
                    1 => "OEL: CYN-VLT",
                    _ => "OEL: GOLD",
                };
                let dim_lbl = match self.state.dimmer_idx {
                    0 => "DIMMER 100%",
                    1 => "DIMMER 72%",
                    _ => "DIMMER 45%",
                };
                for (i, txt) in [bt_lbl, servo_lbl, pal_lbl, dim_lbl].iter().enumerate() {
                    let b = l.dock_btns[i];
                    c.draw_centered(
                        txt,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 + 0.5 * s - dy,
                        8.4 * s,
                        0.06 * s,
                        Some(((b[2] - b[0]) - 10.0 * s).max(10.0)),
                    );
                }

                // Ring Focus label strictly left of the rotary trim knob.
                c.draw_text(
                    "RING FOCUS",
                    l.ring_focus_lbl_anchor[0] - dx,
                    l.ring_focus_lbl_anchor[1] + 0.5 * s - dy,
                    7.4 * s,
                    0.10 * s,
                    SilkAlign::Right,
                    Some(88.0 * s),
                );

                // Ovoid translucent PLAY/MOTION & POWER/BT button legends.
                let pb = l.ovoid_btns[0];
                c.draw_centered(
                    if self.state.wing_hold { "HOLD" } else { "PLAY" },
                    (pb[0] + pb[2]) * 0.5 - dx,
                    (pb[1] + pb[3]) * 0.5 + 0.5 * s - dy,
                    6.8 * s,
                    0.06 * s,
                    Some(((pb[2] - pb[0]) - 4.0 * s).max(8.0)),
                );
                let pw = l.ovoid_btns[1];
                c.draw_centered(
                    "PWR/BT",
                    (pw[0] + pw[2]) * 0.5 - dx,
                    (pw[1] + pw[3]) * 0.5 + 0.5 * s - dy,
                    5.6 * s,
                    0.04 * s,
                    Some(((pw[2] - pw[0]) - 4.0 * s).max(8.0)),
                );

                if s >= 0.44 {
                    c.draw_centered(
                        "WING GAIN",
                        (l.wheels[0][0] + l.wheels[0][2]) * 0.5 - dx,
                        l.wheels[0][1] - 6.0 * s - dy,
                        5.2 * s,
                        0.12 * s,
                        Some(66.0 * s),
                    );
                    c.draw_centered(
                        "VOLUME",
                        (l.wheels[1][0] + l.wheels[1][2]) * 0.5 - dx,
                        l.wheels[1][1] - 6.0 * s - dy,
                        5.2 * s,
                        0.12 * s,
                        Some(60.0 * s),
                    );
                }
            },
        )
    }

    pub fn build_uniform(
        &self,
        l: &SonyRollyLayout,
        vol_norm: f32,
        rad: CavityRadiance4,
    ) -> SonyRollyUniform {
        let st = &self.state;
        let mut ring_focus_knob = l.ring_focus_knob;
        ring_focus_knob[3] = st.ring_focus_norm();
        SonyRollyUniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            cradle_rect: l.cradle_rect,
            saddle_rect: l.saddle_rect,
            ovoid_center_radii: l.ovoid_center_radii,
            led_rings_x: l.led_rings_x,
            sony_badge_rect: l.sony_badge_rect,
            model_silk_rect: l.model_silk_rect,
            disp_bezel_rect: l.disp_bezel_rect,
            disp_rect: l.disp_rect,
            ring_focus_knob,
            wing_and_phase: [
                st.servo.angle_l,
                st.servo.angle_r,
                st.wheel_phase_l,
                st.wheel_phase_r,
            ],
            led_and_pal: [
                if st.power_on { st.led_energy_l } else { 0.0 },
                if st.power_on { st.led_energy_r } else { 0.0 },
                st.oel_palette as f32,
                f32::from(st.power_on),
            ],
            scale_and_hover: [
                l.unit_s,
                self.hover_code as f32,
                st.dimmer_gain(),
                f32::from(st.wing_hold),
            ],
            flags: [
                f32::from(st.bt_stream_usb),
                vol_norm.clamp(0.0, 1.0),
                st.wing_gain_norm(),
                st.ring_focus_norm(),
            ],
            wheels: l.wheels,
            ovoid_btns: l.ovoid_btns,
            dock_btns: l.dock_btns,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for SonyRollyFaceplate {
    fn preset_id(&self) -> &'static str {
        "sony-rolly-kinetic"
    }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonyRollyLayout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonyRollyLayout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).disp_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        SonyRollyLayout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) {
        self.silkscreen.dimensions()
    }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 {
        self.silkscreen.release(device)
    }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        let g = if self.state.power_on { self.state.dimmer_gain() * 0.90 } else { 0.0 };
        (g, Some(self.state.palette_accent_rgb()))
    }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        self.state.apply_tune_params(params);
    }
    fn clear_hover(&mut self) {
        self.hover_code = -1;
    }
    fn is_dragging(&self) -> bool {
        self.drag_state.is_some()
    }
    fn on_pointer_up(&mut self) {
        self.drag_state = None;
    }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        let dt = fin0(ctx.dt_sec).clamp(0.0, 0.05);
        let (mid_rms, side_rms, beat_p, pk_pcm) = compute_rolly_ms_metrics(ctx.snap);
        let silent = !self.state.power_on || (is_snapshot_silent(ctx.snap) && pk_pcm <= 5.0e-4);
        if silent {
            self.state.servo.step(0.0, 0.0, dt, self.state.wing_hold, true);
            let damp = (-dt * 38.0).exp();
            self.state.led_energy_l *= damp;
            self.state.led_energy_r *= damp;
            if self.state.led_energy_l < 1.0e-4 { self.state.led_energy_l = 0.0; }
            if self.state.led_energy_r < 1.0e-4 { self.state.led_energy_r = 0.0; }
        } else {
            let gl = ((side_rms * 2.1 + mid_rms * 0.72) * self.state.wing_gain).clamp(0.0, 1.0);
            let gr = ((side_rms * 2.1 + mid_rms * 0.72 + beat_p * 0.18) * self.state.wing_gain).clamp(0.0, 1.0);
            self.state.servo.step(gl, gr, dt, self.state.wing_hold, false);
            let tgt_l = (mid_rms * 1.15 + side_rms * 1.45 + beat_p * 0.55).clamp(0.0, 1.0);
            let tgt_r = (mid_rms * 1.15 + side_rms * 1.65 + beat_p * 0.65).clamp(0.0, 1.0);
            let alpha = 1.0 - (-dt * 18.0).exp();
            self.state.led_energy_l += (tgt_l - self.state.led_energy_l) * alpha;
            self.state.led_energy_r += (tgt_r - self.state.led_energy_r) * alpha;
        }
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_rolly_panel(
                self.state.power_on,
                self.state.oel_palette,
                self.state.wing_gain,
                self.state.ring_focus,
                self.state.wing_hold,
                self.state.bt_stream_usb,
                self.state.dimmer_gain(),
                self.state.servo.angle_l,
                self.state.servo.angle_r,
                is_bare,
            );
        }
        let l = SonyRollyLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "power_on" => self.state.power_on = value >= 0.5,
            "oel_palette" => self.state.oel_palette = (fin0(value).round() as i32).clamp(0, 2) as u8,
            "wing_gain" => self.state.wing_gain = fin0(value).clamp(0.40, 2.00),
            "ring_focus" => self.state.ring_focus = fin0(value).clamp(0.0, 1.0),
            "wing_hold" => self.state.wing_hold = value >= 0.5,
            "bt_stream_usb" => self.state.bt_stream_usb = value >= 0.5,
            "dimmer_idx" => self.state.dimmer_idx = (fin0(value).round() as i32).clamp(0, 2) as u8,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = SonyRollyLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.hover_code = if let Some(bi) = l.hit_test_dock_btn(x_px, y_px) {
            bi as i32 // 0..3
        } else if let Some(wi) = l.hit_test_wheel(x_px, y_px) {
            10 + wi as i32 // 10=Left, 11=Right
        } else if let Some(oi) = l.hit_test_ovoid_btn(x_px, y_px) {
            20 + oi as i32 // 20=PLAY, 21=PWR
        } else if l.hit_test_ring_knob(x_px, y_px) {
            30
        } else {
            -1
        };
        self.hover_code >= 0 || l.hit_test_display(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonyRollyLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(wi) = l.hit_test_wheel(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 100 + wi) {
                return if wi == 0 {
                    self.state.wing_gain = ROLLY_DEFAULT_WING_GAIN;
                    FaceplateInputOutcome {
                        consumed: true,
                        effects: vec![
                            FaceplateHostEffect::ResetCustomParam(0),
                            FaceplateHostEffect::StatusFlash { message: "WING GAIN \u{00b7} 1.15x (DEFAULT)".into(), duration_sec: 1.2 },
                        ],
                    }
                } else {
                    FaceplateInputOutcome {
                        consumed: true,
                        effects: vec![
                            FaceplateHostEffect::ResetInputGain,
                            FaceplateHostEffect::StatusFlash { message: "VOLUME \u{00b7} 0.0 dB (UNITY)".into(), duration_sec: 1.2 },
                        ],
                    }
                };
            }
            if wi == 0 {
                self.drag_state = Some((RollyDragTarget::LeftWheel, self.state.wing_gain_norm()));
            } else {
                self.drag_state = Some((RollyDragTarget::RightWheel, ctx.input_gain_norm.clamp(0.0, 1.0)));
            }
            return FaceplateInputOutcome::consumed();
        }
        if l.hit_test_ring_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 130) {
                self.state.ring_focus = ROLLY_DEFAULT_RING_FOCUS;
                return FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![
                        FaceplateHostEffect::ResetCustomParam(2),
                        FaceplateHostEffect::StatusFlash { message: "RING FOCUS \u{00b7} 45% (DEFAULT)".into(), duration_sec: 1.2 },
                    ],
                };
            }
            self.drag_state = Some((RollyDragTarget::RingKnob, self.state.ring_focus_norm()));
            return FaceplateInputOutcome::consumed();
        }
        let cycle_palette = |st: &mut SonyRollyState| {
            st.oel_palette = (st.oel_palette + 1) % 3;
            FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam { param_id: "rolly_oel_palette", choice_idx: st.oel_palette as usize },
                    FaceplateHostEffect::StatusFlash { message: format!("OEL PALETTE \u{00b7} {}", st.palette_label()), duration_sec: 1.2 },
                ],
            }
        };
        if let Some(oi) = l.hit_test_ovoid_btn(x_px, y_px) {
            return if oi == 0 {
                self.state.wing_hold = !self.state.wing_hold;
                FaceplateInputOutcome::with_flash(
                    if self.state.wing_hold { "MOTION SERVO \u{00b7} WING HOLD" } else { "MOTION SERVO \u{00b7} AUTO" },
                    1.2,
                )
            } else {
                self.state.power_on = !self.state.power_on;
                FaceplateInputOutcome::with_flash(
                    if self.state.power_on { "SEP-10BT \u{00b7} POWER ON" } else { "SEP-10BT \u{00b7} STANDBY" },
                    1.2,
                )
            };
        }
        if l.hit_test_display(x_px, y_px) {
            return cycle_palette(&mut self.state);
        }
        let Some(bi) = l.hit_test_dock_btn(x_px, y_px) else {
            return FaceplateInputOutcome::default();
        };
        match bi {
            0 => {
                self.state.bt_stream_usb = !self.state.bt_stream_usb;
                FaceplateInputOutcome::with_flash(
                    if self.state.bt_stream_usb { "STREAM \u{00b7} USB-DAC DIRECT" } else { "STREAM \u{00b7} BT A2DP" },
                    1.2,
                )
            }
            1 => {
                self.state.wing_hold = !self.state.wing_hold;
                FaceplateInputOutcome::with_flash(
                    if self.state.wing_hold { "MOTION SERVO \u{00b7} WING HOLD" } else { "MOTION SERVO \u{00b7} AUTO" },
                    1.2,
                )
            }
            2 => cycle_palette(&mut self.state),
            _ => {
                self.state.dimmer_idx = (self.state.dimmer_idx + 1) % 3;
                FaceplateInputOutcome::with_flash(
                    format!("OEL DIMMER \u{00b7} {:.0}%", self.state.dimmer_gain() * 100.0),
                    1.1,
                )
            }
        }
    }

    fn on_pointer_drag(&mut self, _x_px: f32, _y_px: f32, _dx: f32, dy: f32, _ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let Some((tgt, cur)) = self.drag_state.as_mut() else {
            return FaceplateInputOutcome::default();
        };
        *cur = (*cur - dy / 170.0).clamp(0.0, 1.0);
        let next = *cur;
        match *tgt {
            RollyDragTarget::LeftWheel => {
                self.state.set_wing_gain_from_norm(next);
                self.state.wheel_phase_l = (self.state.wheel_phase_l - dy * 0.04).rem_euclid(std::f32::consts::TAU);
                FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![FaceplateHostEffect::SetCustomParam { index: 0, norm: self.state.wing_gain_norm() }],
                }
            }
            RollyDragTarget::RightWheel => {
                self.state.wheel_phase_r = (self.state.wheel_phase_r - dy * 0.04).rem_euclid(std::f32::consts::TAU);
                FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![FaceplateHostEffect::SetInputGainNorm(next)],
                }
            }
            RollyDragTarget::RingKnob => {
                self.state.set_ring_focus_from_norm(next);
                FaceplateInputOutcome {
                    consumed: true,
                    effects: vec![FaceplateHostEffect::SetCustomParam { index: 2, norm: next }],
                }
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
        let l = SonyRollyLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, ctx.input_gain_norm, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_sony_rolly_fp_bg"),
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
                wgpu::BindGroupEntry { binding: 9, resource: wgpu::BindingResource::TextureView(&self.materials.clear_silver_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_sony_rolly_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.002, g: 0.003, b: 0.004, a: 1.0 }),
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

    #[test]
    fn rolly_wheel_knob_and_palette_interactions_emit_expected_effects() {
        let inst = wgpu::Instance::default();
        let Some(ad) = pollster::block_on(inst.request_adapter(&wgpu::RequestAdapterOptions::default())).ok() else {
            return;
        };
        let Ok((dev, q)) = pollster::block_on(ad.request_device(&wgpu::DeviceDescriptor::default())) else {
            return;
        };
        let mut cache = BrandDecalCache::new(&dev);
        let mats = Arc::new(OpticalMaterialPack::load(&dev, &q));
        let mut fp = SonyRollyFaceplate::new_with_cache(&dev, &q, &mut cache, &mats);
        let ctx = FaceplateHitCtx {
            vp_w: 1920,
            vp_h: 1080,
            top_inset_px: 48.0,
            mode: PresentationMode::FrontFaceplate2D,
            custom_param_norms: [0.5, 0.0, 0.45],
            input_gain_norm: 0.33,
            dn60_live_levels: None,
        };
        let l = SonyRollyLayout::compute(1920, 1080, 48.0, PresentationMode::FrontFaceplate2D);

        // Right wheel drag -> master volume SetInputGainNorm
        let rw = l.wheels[1];
        let _ = fp.on_pointer_down((rw[0] + rw[2]) * 0.5, (rw[1] + rw[3]) * 0.5, &ctx);
        let out_r = fp.on_pointer_drag(0.0, 0.0, 0.0, -40.0, &ctx);
        assert!(matches!(out_r.effects.first(), Some(FaceplateHostEffect::SetInputGainNorm(_))));
        fp.on_pointer_up();
        // Immediate second click (< 300ms) -> ResetInputGain
        let rst_r = fp.on_pointer_down((rw[0] + rw[2]) * 0.5, (rw[1] + rw[3]) * 0.5, &ctx);
        assert!(matches!(rst_r.effects.first(), Some(FaceplateHostEffect::ResetInputGain)));

        // Left wheel drag -> wing gain SetCustomParam { index: 0 }
        let lw = l.wheels[0];
        let _ = fp.on_pointer_down((lw[0] + lw[2]) * 0.5, (lw[1] + lw[3]) * 0.5, &ctx);
        let out_l = fp.on_pointer_drag(0.0, 0.0, 0.0, -30.0, &ctx);
        assert!(matches!(out_l.effects.first(), Some(FaceplateHostEffect::SetCustomParam { index: 0, .. })));
        fp.on_pointer_up();

        // Dock OEL PALETTE button -> SyncChoiceParam { param_id: "rolly_oel_palette", choice_idx: 1 }
        let pb = l.dock_btns[2];
        let out_p = fp.on_pointer_down((pb[0] + pb[2]) * 0.5, (pb[1] + pb[3]) * 0.5, &ctx);
        assert!(matches!(
            out_p.effects.first(),
            Some(FaceplateHostEffect::SyncChoiceParam { param_id: "rolly_oel_palette", choice_idx: 1 })
        ));

        // RING FOCUS knob drag -> SetCustomParam { index: 2 }
        let rk = l.ring_focus_knob;
        let _ = fp.on_pointer_down(rk[0], rk[1], &ctx);
        let out_k = fp.on_pointer_drag(0.0, 0.0, 0.0, -25.0, &ctx);
        assert!(matches!(out_k.effects.first(), Some(FaceplateHostEffect::SetCustomParam { index: 2, .. })));
        fp.on_pointer_up();
    }
}
