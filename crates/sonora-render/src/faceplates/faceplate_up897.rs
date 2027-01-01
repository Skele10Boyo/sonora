use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_up897_layout.rs"]
mod layout;

pub use self::layout::{
    SonyUp897Layout, SonyUp897State, SonyUp897Uniform, SONY_CHROME_AR, SONY_UP897MD_SILK_AR,
    UP897_DECK_REF_H, UP897_DECK_REF_W, UP897_DEFAULT_BRIGHT, UP897_DEFAULT_CONTRAST,
    UP897_DEFAULT_SCROLL,
};

/// Bespoke 2.5D Clinical Pearl-ABS + Dark-Slate Medical Printer Faceplate for `sony-up897-thermal`.
pub struct SonyUp897Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: SonyUp897State,
    hovered_btn: i32,
    hovered_knob: i32,
    drag_knob: Option<(usize, f32)>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl SonyUp897Faceplate {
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
            label: Some("sonora_up897_fp_bgl"),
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
            label: Some("faceplate_up897_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_up897.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_up897] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_up897: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_up897_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_up897_fp_pipeline"),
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
            label: Some("sonora_up897_fp_uniform"),
            size: std::mem::size_of::<SonyUp897Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_up897_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_up897md_model_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_sony,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_up897_silk_r8"),
            state: SonyUp897State::default(),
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
        l: &SonyUp897Layout,
    ) -> i64 {
        let extra = pack_silk_key(
            (l.control_bay_rect[0] - l.deck_rect[0]).round() as i32,
            self.state.lcd_hash(),
        );
        let (lcd1, lcd2) = self.state.lcd_lines();
        self.silkscreen.ensure_size(
            device,
            queue,
            l.is_faceplate_2d,
            l.deck_rect[2],
            l.deck_rect[3],
            extra,
            |c| {
                let (dx, dy, s) = (l.deck_rect[0], l.deck_rect[1], l.unit_s);
                let btn_lbl = |cv: &mut crate::faceplates::DeckSilkscreenCanvas<'_>,
                               i: usize,
                               txt: &str,
                               px: f32| {
                    let b = l.buttons[i];
                    cv.draw_centered(
                        txt,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 + 0.5 * s - dy,
                        px * s,
                        0.06 * s,
                        Some(((b[2] - b[0]) - 6.0 * s).max(8.0)),
                    );
                };

                btn_lbl(c, 0, "I / O  PWR", 7.8);
                btn_lbl(c, 1, "OPEN", 9.0);
                btn_lbl(c, 2, "FEED", 9.0);
                btn_lbl(c, 3, "COPY", 9.0);
                btn_lbl(c, 4, "PRINT", 9.2);
                btn_lbl(c, 5, "MODE", 7.2);

                // LED labels.
                c.draw_centered(
                    "READY",
                    l.ready_led[0] - dx,
                    l.ready_led[1] + l.ready_led[2] + 10.5 * s - dy,
                    5.8 * s,
                    0.12 * s,
                    Some(46.0 * s),
                );
                c.draw_centered(
                    "ALARM",
                    l.alarm_led[0] - dx,
                    l.alarm_led[1] + l.alarm_led[2] + 10.5 * s - dy,
                    5.8 * s,
                    0.12 * s,
                    Some(46.0 * s),
                );

                // Backlit ice-green LCD telemetry (2 crisp lines).
                let lr = l.lcd_rect;
                c.draw_text(
                    &lcd1,
                    lr[0] + 10.0 * s - dx,
                    lr[1] + lr[3] * 0.34 - dy,
                    10.2 * s,
                    0.06 * s,
                    SilkAlign::Left,
                    Some((lr[2] - 20.0 * s).max(20.0)),
                );
                c.draw_text(
                    &lcd2,
                    lr[0] + 10.0 * s - dx,
                    lr[1] + lr[3] * 0.72 - dy,
                    9.4 * s,
                    0.05 * s,
                    SilkAlign::Left,
                    Some((lr[2] - 20.0 * s).max(20.0)),
                );

                // Dial legends.
                c.draw_centered(
                    "JOG / MENU",
                    l.knobs[2][0] - dx,
                    l.knobs[2][1] - l.knobs[2][2] - 10.5 * s - dy,
                    6.4 * s,
                    0.18 * s,
                    Some(96.0 * s),
                );
                c.draw_centered(
                    "CONTR",
                    l.knobs[0][0] - dx,
                    l.knobs[0][1] + l.knobs[0][2] + 11.5 * s - dy,
                    6.4 * s,
                    0.16 * s,
                    Some(56.0 * s),
                );
                c.draw_centered(
                    "BRIGHT",
                    l.knobs[1][0] - dx,
                    l.knobs[1][1] + l.knobs[1][2] + 11.5 * s - dy,
                    6.4 * s,
                    0.16 * s,
                    Some(56.0 * s),
                );
                c.draw_centered(
                    "JOG MODE",
                    (l.buttons[5][0] + l.buttons[5][2]) * 0.5 - dx,
                    l.buttons[5][3] + 11.0 * s - dy,
                    5.6 * s,
                    0.14 * s,
                    Some(68.0 * s),
                );
                if s >= 0.42 {
                    c.draw_centered(
                        "UPP-110HG PAPER EXIT  \u{00b7}  SERRATED CUTTER",
                        (l.tear_bar_rect[0] + l.tear_bar_rect[2] * 0.5) - dx,
                        (l.tear_bar_rect[1] + l.tear_bar_rect[3] * 0.5) - dy,
                        6.0 * s,
                        0.20 * s,
                        Some((l.tear_bar_rect[2] - 24.0 * s).max(40.0)),
                    );
                }
            },
        )
    }

    pub fn build_uniform(&self, l: &SonyUp897Layout, rad: CavityRadiance4) -> SonyUp897Uniform {
        let st = &self.state;
        let mut knobs = l.knobs;
        for (i, slot) in knobs.iter_mut().enumerate() {
            slot[3] = st.knob_norm(i);
        }
        let mut ready_led = l.ready_led;
        ready_led[3] = if st.power_on {
            if st.print_pulse_sec > 0.02 { 1.0 } else { 0.88 }
        } else {
            0.0
        };
        let mut alarm_led = l.alarm_led;
        alarm_led[3] = if st.power_on && st.alarm_flash_sec > 0.02 {
            (st.alarm_flash_sec / 0.85).clamp(0.0, 1.0)
        } else {
            0.0
        };
        SonyUp897Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            header_rect: l.header_rect,
            sony_badge_rect: l.sony_badge_rect,
            model_silk_rect: l.model_silk_rect,
            disp_bezel_rect: l.disp_bezel_rect,
            disp_rect: l.disp_rect,
            tear_bar_rect: l.tear_bar_rect,
            control_bay_rect: l.control_bay_rect,
            lcd_rect: l.lcd_rect,
            ready_led,
            alarm_led,
            scale_and_hover: [
                l.unit_s,
                self.hovered_btn as f32,
                self.hovered_knob as f32,
                f32::from(st.power_on),
            ],
            flags: [
                f32::from(st.polarity >= 1),
                f32::from(st.freeze_copy),
                st.print_pulse_01(),
                st.jog_mode as f32,
            ],
            knobs,
            buttons: l.buttons,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for SonyUp897Faceplate {
    fn preset_id(&self) -> &'static str {
        "sony-up897-thermal"
    }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonyUp897Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonyUp897Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).disp_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        SonyUp897Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) {
        self.silkscreen.dimensions()
    }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 {
        self.silkscreen.release(device)
    }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        let tint = if self.state.polarity >= 1 {
            Some([0.24, 0.86, 1.00])
        } else {
            Some([0.96, 0.72, 0.34])
        };
        (if self.state.power_on { 0.85 } else { 0.0 }, tint)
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
        self.state.step_timers(ctx.dt_sec);
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_up897_panel(
                self.state.power_on,
                self.state.polarity >= 1,
                self.state.char_contrast,
                self.state.scroll_rate,
                self.state.bright_trim,
                self.state.freeze_copy,
                self.state.print_pulse_01(),
                is_bare,
            );
        }
        let l = SonyUp897Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "polarity" => self.state.polarity = u8::from(value >= 0.5),
            "char_contrast" => self.state.char_contrast = fin0(value).clamp(0.55, 2.10),
            "scroll_rate" => self.state.scroll_rate = fin0(value).clamp(0.35, 2.20),
            "bright_trim" => self.state.bright_trim = fin0(value).clamp(0.65, 1.35),
            "freeze_copy" => self.state.freeze_copy = value >= 0.5,
            "print_pulse" => self.state.print_pulse_sec = fin0(value).clamp(0.0, 2.0),
            "jog_mode" => self.state.jog_mode = u8::from(value >= 0.5),
            "power_on" => self.state.power_on = value >= 0.5,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = SonyUp897Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let btn = l.hit_test_button(x_px, y_px);
        let knb = l.hit_test_knob(x_px, y_px);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_knob = knb.map(|i| i as i32).unwrap_or(-1);
        btn.is_some() || knb.is_some() || l.hit_test_lcd(x_px, y_px) || l.hit_test_display(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonyUp897Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let flash_param = |index: usize, norm: f32, msg: &str| FaceplateInputOutcome {
            consumed: true,
            effects: vec![
                FaceplateHostEffect::SetCustomParam { index, norm },
                FaceplateHostEffect::StatusFlash { message: msg.into(), duration_sec: 1.2 },
            ],
        };
        let toggle_media = |st: &mut SonyUp897State| {
            st.polarity = 1 - st.polarity;
            let message = if st.polarity >= 1 {
                "MEDIA \u{00b7} BLUE-BASE RADIOLOGY FILM".into()
            } else {
                "MEDIA \u{00b7} UPP-110HG GLOSSY PAPER".into()
            };
            FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam { param_id: "up897_polarity", choice_idx: st.polarity as usize },
                    FaceplateHostEffect::StatusFlash { message, duration_sec: 1.3 },
                ],
            }
        };
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 897 + ki) {
                return match ki {
                    0 => {
                        self.state.char_contrast = UP897_DEFAULT_CONTRAST;
                        flash_param(0, self.state.contrast_norm(), "CONTRAST \u{00b7} 1.25x (DEFAULT)")
                    }
                    1 => {
                        self.state.bright_trim = UP897_DEFAULT_BRIGHT;
                        FaceplateInputOutcome::with_flash("BRIGHT \u{00b7} 1.00x (DEFAULT)", 1.2)
                    }
                    _ if self.state.jog_mode == 0 => {
                        self.state.char_contrast = UP897_DEFAULT_CONTRAST;
                        flash_param(0, self.state.contrast_norm(), "JOG CONTRAST \u{00b7} 1.25x")
                    }
                    _ => {
                        self.state.scroll_rate = UP897_DEFAULT_SCROLL;
                        flash_param(1, self.state.scroll_norm(), "JOG SCROLL \u{00b7} 1.00x")
                    }
                };
            }
            self.drag_knob = Some((ki, self.state.knob_norm(ki)));
            return FaceplateInputOutcome::consumed();
        }
        if l.hit_test_lcd(x_px, y_px) {
            self.state.jog_mode = 1 - self.state.jog_mode;
            let msg = if self.state.jog_mode == 0 { "JOG MODE \u{00b7} CONTRAST" } else { "JOG MODE \u{00b7} SCROLL SPEED" };
            return FaceplateInputOutcome::with_flash(msg, 1.2);
        }
        if l.hit_test_display(x_px, y_px) {
            return toggle_media(&mut self.state);
        }
        let Some(bi) = l.hit_test_button(x_px, y_px) else {
            return FaceplateInputOutcome::default();
        };
        if bi == 1 {
            return toggle_media(&mut self.state);
        }
        let mut effects = Vec::new();
        let msg = match bi {
            0 => {
                self.state.power_on = !self.state.power_on;
                if self.state.power_on { "UP-897MD \u{00b7} POWER ON (READY)" } else { "UP-897MD \u{00b7} STANDBY" }.to_string()
            }
            2 => {
                let spd = self.state.cycle_feed_speed();
                effects.push(FaceplateHostEffect::SetCustomParam { index: 1, norm: self.state.scroll_norm() });
                format!("PAPER FEED \u{00b7} SCROLL {:.2}x", spd)
            }
            3 => {
                self.state.freeze_copy = !self.state.freeze_copy;
                if self.state.freeze_copy { "COPY \u{00b7} FREEZE FRAME HOLD" } else { "COPY \u{00b7} LIVE STREAM RESUMED" }.to_string()
            }
            4 => {
                self.state.print_pulse_sec = 2.0;
                "PRINT \u{00b7} 325-DPI THERMAL CAPTURE (2.0s)".to_string()
            }
            5 => {
                self.state.jog_mode = 1 - self.state.jog_mode;
                if self.state.jog_mode == 0 { "JOG MODE \u{00b7} CONTRAST" } else { "JOG MODE \u{00b7} SCROLL SPEED" }.to_string()
            }
            _ => return FaceplateInputOutcome::default(),
        };
        effects.push(FaceplateHostEffect::StatusFlash { message: msg, duration_sec: 1.3 });
        FaceplateInputOutcome { consumed: true, effects }
    }

    fn on_pointer_drag(&mut self, _x_px: f32, _y_px: f32, _dx: f32, dy: f32, _ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let Some((ki, cur)) = self.drag_knob.as_mut() else {
            return FaceplateInputOutcome::default();
        };
        *cur = (*cur - dy / 170.0).clamp(0.0, 1.0);
        let next = *cur;
        match *ki {
            0 => {
                self.state.set_contrast_from_norm(next);
                FaceplateInputOutcome { consumed: true, effects: vec![FaceplateHostEffect::SetCustomParam { index: 0, norm: self.state.contrast_norm() }] }
            }
            1 => {
                self.state.set_bright_from_norm(next);
                FaceplateInputOutcome::consumed()
            }
            _ if self.state.jog_mode == 0 => {
                self.state.set_contrast_from_norm(next);
                FaceplateInputOutcome { consumed: true, effects: vec![FaceplateHostEffect::SetCustomParam { index: 0, norm: self.state.contrast_norm() }] }
            }
            _ => {
                self.state.set_scroll_from_norm(next);
                FaceplateInputOutcome { consumed: true, effects: vec![FaceplateHostEffect::SetCustomParam { index: 1, norm: self.state.scroll_norm() }] }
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
        let l = SonyUp897Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_up897_fp_bg"),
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
            label: Some("sonora_up897_fp_pass"),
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
