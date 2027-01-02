use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::oel_pioneer_p8600::{
    P8600_13_HZ_LABELS, P8600_EASY_EQ_LABELS, P8600_OEL_MODE_LABELS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_pioneer_p8600_layout.rs"]
mod layout;

pub use self::layout::{
    PioneerP8600Layout, PioneerP8600State, PioneerP8600Uniform, P8600_BRIGHTNESS_CYCLE,
    P8600_DECK_REF_H, P8600_DECK_REF_W, P8600_PIONEER_BADGE_AR, P8600_SILK_AR,
};

const PRESET_DIGITS: [&str; 6] = ["1", "2", "3", "4", "5", "6"];

/// Bespoke 2004 Pioneer Premier DEH-P8600MP 1-DIN motorized gunmetal multicolor-OEL faceplate.
pub struct PioneerP8600Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_pioneer: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: PioneerP8600State,
    hovered_btn: i32,
    hovered_knob: bool,
    drag_vol: Option<f32>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl PioneerP8600Faceplate {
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
            label: Some("sonora_pioneer_p8600_fp_bgl"),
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
                tex_e(1), smp_e(2), tex_e(3), smp_e(4), tex_e(5), tex_e(6), smp_e(7), tex_e(8),
            ],
        });
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_pioneer_p8600_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_pioneer_p8600.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_pioneer_p8600] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_pioneer_p8600: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_pioneer_p8600_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_pioneer_p8600_fp_pipeline"),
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
            label: Some("sonora_pioneer_p8600_fp_uniform"),
            size: std::mem::size_of::<PioneerP8600Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_pioneer_p8600_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_pioneer = decal_cache.get_or_load(device, queue, "pioneer_tuningfork_metal.png");
        let decal_model = decal_cache.get_or_load(device, queue, "pioneer_deh_p8600mp_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_pioneer,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_pioneer_p8600_silk_r8"),
            state: PioneerP8600State::default(),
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
        l: &PioneerP8600Layout,
    ) -> i64 {
        let extra = pack_silk_key(
            (l.oel_rect[0] - l.deck_rect[0]).round() as i32,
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

                // Dark obsidian OEL bezel brow & lower glass skirt legends.
                let vb = l.oel_bezel_rect;
                let brow_cy = (vb[1] + (l.oel_rect[1] - vb[1]) * 0.50) - dy;
                let skirt_cy = (l.oel_rect[1]
                    + l.oel_rect[3]
                    + (vb[1] + vb[3] - l.oel_rect[1] - l.oel_rect[3]) * 0.50)
                    - dy;
                c.draw_text(
                    if compact { "ORGANIC EL \u{00b7} 50Wx4" } else { "ORGANIC EL  \u{00b7}  MOSFET 50Wx4" },
                    (vb[0] + vb[2] - 16.0 * s) - dx,
                    brow_cy,
                    (7.8 * s).max(5.0),
                    0.18 * s,
                    SilkAlign::Right,
                    Some((290.0 * s).max(60.0)),
                );
                c.draw_text(
                    if compact {
                        "24-BIT \u{00b7} AUTO-EQ / BBE"
                    } else {
                        "BURR-BROWN 24-BIT \u{00b7} AUTO-EQ / BBE \u{00b7} WMA / MP3 / WAV"
                    },
                    (vb[0] + vb[2] - 16.0 * s) - dx,
                    skirt_cy,
                    (6.9 * s).max(5.0),
                    0.14 * s,
                    SilkAlign::Right,
                    Some((365.0 * s).max(68.0)),
                );

                // Left rotary commander & sculpted cobalt-backlit keys.
                let kv = l.knob_vol;
                if !compact {
                    c.draw_centered(
                        "VOLUME \u{00b7} SRC / OFF",
                        kv[0] - dx,
                        kv[1] - kv[2] - 16.0 * s - dy,
                        7.0 * s,
                        0.16 * s,
                        Some(134.0 * s),
                    );
                }
                btn_lbl(c, 0, if compact { "BAND" } else { "BAND / ESC" }, 8.6);
                btn_lbl(c, 1, "ENT", 9.6);
                btn_lbl(c, 2, if compact { "DISP" } else { "DISP / SCRL" }, 8.4);

                // Right OPEN key (dark ink on silver cap), 4-way navigation cross-ring, EQ, BBE.
                if !compact {
                    c.draw_text(
                        "AUDIO",
                        (l.buttons[3][0] - 10.0 * s) - dx,
                        (l.buttons[3][1] + l.buttons[3][3]) * 0.5 - dy,
                        6.8 * s,
                        0.16 * s,
                        SilkAlign::Right,
                        Some(66.0 * s),
                    );
                }
                btn_lbl(c, 3, "OPEN", 8.0);
                btn_lbl(c, 4, "+", 11.0);
                btn_lbl(c, 5, "-", 11.5);
                btn_lbl(c, 6, "<", 10.5);
                btn_lbl(c, 7, ">", 10.5);
                btn_lbl(c, 8, "FUNC", 6.8);
                btn_lbl(c, 9, if compact { "EQ" } else { "EASY-EQ" }, 8.8);
                btn_lbl(c, 10, if compact { "BBE" } else { "BBE / BMX" }, 8.4);

                // Lower slim chrome-trimmed 1..6 preset rocker bar.
                for (i, &dig) in PRESET_DIGITS.iter().enumerate() {
                    btn_lbl(c, 11 + i, dig, 10.6);
                }
            },
        )
    }

    pub fn build_uniform(
        &self,
        l: &PioneerP8600Layout,
        input_gain_norm: f32,
        rad: CavityRadiance4,
    ) -> PioneerP8600Uniform {
        let cobalt = [0.118, 0.533, 1.000]; // #1E88FF Electric Cobalt-Blue
        let cyan = [0.102, 0.902, 1.000];   // #1AE6FF Pioneer Cyan
        let amber = [1.000, 0.604, 0.102];  // #FF9A1A Solar Amber
        let st = &self.state;
        let on_gate = f32::from(!st.pwr_off);

        let mut bs = [[0.0_f32; 4]; 17];
        bs[0] = [on_gate * 0.72, cobalt[0], cobalt[1], cobalt[2]];
        bs[1] = [on_gate * (0.76 + 0.24 * f32::from(st.oel_mode > 0)), cobalt[0], cobalt[1], cobalt[2]];
        bs[2] = [on_gate * 0.72, cobalt[0], cobalt[1], cobalt[2]];
        bs[3] = [on_gate * (0.45 + 0.55 * st.flap_open_pulse), cobalt[0], cobalt[1], cobalt[2]];
        for slot in &mut bs[4..8] {
            *slot = [on_gate * 0.78, cobalt[0], cobalt[1], cobalt[2]];
        }
        bs[8] = [on_gate * 0.58, cyan[0], cyan[1], cyan[2]];
        bs[9] = [on_gate * if st.auto_eq_on { 0.92 } else { 0.42 }, cobalt[0], cobalt[1], cobalt[2]];
        bs[10] = [on_gate * if st.bbe_on { 0.96 } else { 0.36 }, if st.bbe_on { amber[0] } else { cobalt[0] }, if st.bbe_on { amber[1] } else { cobalt[1] }, if st.bbe_on { amber[2] } else { cobalt[2] }];
        for i in 0..6 {
            let cur = st.preset_idx == i as u8 && st.auto_eq_on;
            let tint = if cur { cyan } else { cobalt };
            bs[11 + i] = [on_gate * if cur { 1.0 } else { 0.48 }, tint[0], tint[1], tint[2]];
        }

        let avg_rad = (rad[0][3] + rad[1][3] + rad[2][3] + rad[3][3]) * 0.25;
        PioneerP8600Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            fascia_rect: l.fascia_rect,
            trim_rail_rect: l.trim_rail_rect,
            oel_bezel_rect: l.oel_bezel_rect,
            oel_rect: l.oel_rect,
            pioneer_badge_rect: l.pioneer_badge_rect,
            model_silk_rect: l.model_silk_rect,
            preset_well_rect: l.preset_well_rect,
            rocker_housing_rect: l.rocker_housing_rect,
            optics: [l.unit_s, st.oel_brightness, f32::from(st.pwr_off), avg_rad],
            interact: [
                self.hovered_btn as f32,
                f32::from(self.hovered_knob),
                st.flap_open_pulse,
                f32::from(st.bbe_on),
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

impl BespokeFaceplate for PioneerP8600Faceplate {
    fn preset_id(&self) -> &'static str { "car-pioneer-oel" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        PioneerP8600Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        PioneerP8600Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).oel_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        PioneerP8600Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        let g = if self.state.pwr_off { 0.0 } else { self.state.oel_brightness.clamp(0.0, 1.25) };
        (g, Some([0.102, 0.902, 1.000]))
    }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        self.state.apply_tune_params(params);
    }
    fn clear_hover(&mut self) { self.hovered_btn = -1; self.hovered_knob = false; }
    fn is_dragging(&self) -> bool { self.drag_vol.is_some() }
    fn on_pointer_up(&mut self) { self.drag_vol = None; }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let dt = fin0(ctx.dt_sec).clamp(0.0, 0.25);
        self.state.flap_open_pulse = (self.state.flap_open_pulse - dt * 2.2).max(0.0);
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        let vol = self.state.effective_volume_norm(ctx.input_gain_norm);
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_pioneer_p8600_panel(
                self.state.oel_mode,
                self.state.easy_eq,
                self.state.oel_brightness,
                self.state.bbe_on,
                self.state.auto_eq_on,
                self.state.user_eq_13_db,
                self.state.att_on,
                self.state.pwr_off,
                vol,
                is_bare,
            );
        }
        let l = PioneerP8600Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "p8600_oel_mode" | "oel_mode" => self.state.oel_mode = fin0(value).round().clamp(0.0, 2.0) as u8,
            "p8600_easy_eq" | "easy_eq" => self.state.easy_eq = fin0(value).round().clamp(0.0, 4.0) as u8,
            "p8600_oel_brightness" | "oel_brightness" => self.state.oel_brightness = fin0(value).clamp(0.55, 1.35),
            "bbe_on" => self.state.bbe_on = value >= 0.5,
            "auto_eq_on" => self.state.auto_eq_on = value >= 0.5,
            "preset_idx" => { let _ = self.state.select_preset(fin0(value).round().clamp(0.0, 5.0) as u8); }
            "att_on" => self.state.att_on = value >= 0.5,
            "pwr_off" => self.state.pwr_off = value >= 0.5,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = PioneerP8600Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let btn = l.hit_test_button(x_px, y_px);
        let knb = l.hit_test_knob(x_px, y_px);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_knob = knb;
        btn.is_some() || knb || l.hit_test_oel(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = PioneerP8600Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 8600) {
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
        if l.hit_test_oel(x_px, y_px) {
            let m = self.state.cycle_oel_mode();
            return FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam { param_id: "p8600_oel_mode", choice_idx: m as usize },
                    FaceplateHostEffect::StatusFlash { message: format!("ENT \u{00b7} {}", P8600_OEL_MODE_LABELS[m as usize]), duration_sec: 1.3 },
                ],
            };
        }
        let Some(bi) = l.hit_test_button(x_px, y_px) else {
            return FaceplateInputOutcome::default();
        };
        let mut effects = Vec::new();
        let msg = match bi {
            0 => {
                self.state.source_idx = (self.state.source_idx + 1) % 4;
                ["CD", "AUX-IN", "XM / SIRIUS", "TUNER"][self.state.source_idx as usize].to_string()
            }
            1 => {
                let m = self.state.cycle_oel_mode();
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "p8600_oel_mode", choice_idx: m as usize });
                format!("ENT \u{00b7} {}", P8600_OEL_MODE_LABELS[m as usize])
            }
            2 => {
                let d = self.state.cycle_brightness();
                effects.push(FaceplateHostEffect::SetCustomParam { index: 2, norm: self.state.brightness_norm() });
                format!("OEL BRIGHTNESS \u{00b7} {:.2}x", d)
            }
            3 => { self.state.flap_open_pulse = 1.0; "MOTORIZED FLAP \u{00b7} OPEN".to_string() }
            4 => format!("{} \u{00b7} {:+.1} dB", P8600_13_HZ_LABELS[self.state.selected_band as usize], self.state.nudge_selected_db(1.0)),
            5 => format!("{} \u{00b7} {:+.1} dB", P8600_13_HZ_LABELS[self.state.selected_band as usize], self.state.nudge_selected_db(-1.0)),
            6 => format!("BAND \u{00b7} {} Hz", P8600_13_HZ_LABELS[self.state.step_band(-1) as usize]),
            7 => format!("BAND \u{00b7} {} Hz", P8600_13_HZ_LABELS[self.state.step_band(1) as usize]),
            8 => { self.state.auto_eq_on = !self.state.auto_eq_on; if self.state.auto_eq_on { "AUTO-EQ \u{00b7} ENGAGED".into() } else { "AUTO-EQ \u{00b7} BYPASS".into() } }
            9 => {
                let eq = self.state.cycle_easy_eq();
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "p8600_easy_eq", choice_idx: eq as usize });
                format!("EASY-EQ \u{00b7} {}", P8600_EASY_EQ_LABELS[eq as usize])
            }
            10 => { self.state.bbe_on = !self.state.bbe_on; if self.state.bbe_on { "BBE / BMX \u{00b7} ON".into() } else { "BBE / BMX \u{00b7} OFF".into() } }
            11..=16 => format!("PRESET {}", self.state.select_preset((bi - 11) as u8) + 1),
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
        let l = PioneerP8600Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, ctx.input_gain_norm, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_pioneer_p8600_fp_bg"),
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
                wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_pioneer_p8600_fp_pass"),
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
