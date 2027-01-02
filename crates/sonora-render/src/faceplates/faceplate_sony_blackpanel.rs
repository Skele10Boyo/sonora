use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_car_sony_blackpanel::{
    M600_ABP_PATTERN_LABELS, M600_DBASS_HUD_TAGS, M600_DSO_HUD_TAGS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer, FaceplateDrawCtx,
    FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome, FaceplatePrepareCtx,
    OpticalMaterialPack, SilkAlign, SilkArrowDir,
};

#[path = "faceplate_sony_blackpanel_layout.rs"]
mod layout;

pub use self::layout::{
    SonyBlackPanelLayout, SonyBlackPanelState, SonyBlackPanelUniform, M600_BRIGHTNESS_CYCLE,
    M600_DECK_REF_H, M600_DECK_REF_W, M600_SILK_AR, M600_SONY_BADGE_AR,
};

/// Bespoke 2000 Sony Xplod CDX-M600 Active Black Panel stealth obsidian glass 1-DIN faceplate.
pub struct SonyBlackPanelFaceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: SonyBlackPanelState,
    hovered_btn: i32,
}

impl SonyBlackPanelFaceplate {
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
            label: Some("sonora_sony_blackpanel_fp_bgl"),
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
            label: Some("faceplate_sony_blackpanel_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_sony_blackpanel.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_sony_blackpanel] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_sony_blackpanel: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_sony_blackpanel_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_sony_blackpanel_fp_pipeline"),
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
            label: Some("sonora_sony_blackpanel_fp_uniform"),
            size: std::mem::size_of::<SonyBlackPanelUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_sony_blackpanel_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_cdx_m600_blackpanel_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_sony,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_sony_blackpanel_silk_r8"),
            state: SonyBlackPanelState::default(),
            hovered_btn: -1,
        }
    }

    pub fn ensure_deck_silkscreen(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        l: &SonyBlackPanelLayout,
    ) -> i64 {
        let extra = pack_silk_key(
            (l.abp_rect[0] - l.deck_rect[0]).round() as i32,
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
                               i: usize, txt: &str, px: f32| {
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

                // Signature top-right crimson OPEN key, top-left OFF micro-key, and smoked IR window tag.
                btn_lbl(c, 0, "OPEN", 8.8);
                btn_lbl(c, 1, "OFF", 7.8);
                if !compact {
                    let ir = l.ir_window_rect;
                    c.draw_centered(
                        "IR",
                        (ir[0] + ir[2] * 0.5) - dx,
                        (ir[1] + ir[3] * 0.5) - dy,
                        (6.2 * s).max(5.0),
                        0.08 * s,
                        Some((ir[2] - 4.0 * s).max(10.0)),
                    );
                }

                // Left-flank flush under-glass white optical cross-navigation arrows + MENU ring.
                let arr_half = (7.2 * s).max(2.6);
                for (bi, dir) in [
                    (2, SilkArrowDir::Up),
                    (3, SilkArrowDir::Down),
                    (4, SilkArrowDir::Left),
                    (5, SilkArrowDir::Right),
                ] {
                    let b = l.buttons[bi];
                    c.draw_arrow_triangle(
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 - dy,
                        arr_half,
                        dir,
                    );
                }
                btn_lbl(c, 6, if compact { "M" } else { "MENU" }, 6.8);
                btn_lbl(c, 7, "D-BASS", 7.2);
                btn_lbl(c, 8, "DSO", 7.6);

                // Upper obsidian glass brow legends flanking the chrome SONY wordmark.
                let brow_cy = (l.glass_rect[1] + (l.abp_rect[1] - l.glass_rect[1]) * 0.48) - dy;
                let left_brow_w = (l.sony_badge_rect[0] - l.abp_rect[0] - 18.0 * s).max(36.0);
                c.draw_text(
                    if compact { "CD TEXT" } else { "SSIR-EXA  \u{00b7}  CD TEXT" },
                    l.abp_rect[0] - dx,
                    brow_cy,
                    (7.2 * s).max(5.0),
                    0.18 * s,
                    SilkAlign::Left,
                    Some(left_brow_w),
                );
                let right_brow_w = (l.buttons[0][0] - (l.sony_badge_rect[0] + l.sony_badge_rect[2]) - 22.0 * s).max(28.0);
                c.draw_text(
                    "50Wx4",
                    (l.buttons[0][0] - 14.0 * s) - dx,
                    brow_cy,
                    (7.8 * s).max(5.0),
                    0.16 * s,
                    SilkAlign::Right,
                    Some(right_brow_w),
                );

                // Lower obsidian glass skirt micro-etched legends flanking ACTIVE BLACK PANEL CDX-M600.
                let skirt_cy = (l.model_silk_rect[1] + l.model_silk_rect[3] * 0.50) - dy;
                let left_skirt_w = (l.model_silk_rect[0] - l.abp_rect[0] - 14.0 * s).max(36.0);
                c.draw_text(
                    if compact { "D-BASS" } else { "D-BASS  \u{00b7}  AUTO LEVEL" },
                    l.abp_rect[0] - dx,
                    skirt_cy,
                    (6.6 * s).max(5.0),
                    0.14 * s,
                    SilkAlign::Left,
                    Some(left_skirt_w),
                );
                let right_skirt_w = ((l.abp_rect[0] + l.abp_rect[2]) - (l.model_silk_rect[0] + l.model_silk_rect[2]) - 14.0 * s).max(36.0);
                c.draw_text(
                    if compact { "DSO" } else { "DSO  \u{00b7}  DYNAMIC SOUNDSTAGE" },
                    (l.abp_rect[0] + l.abp_rect[2]) - dx,
                    skirt_cy,
                    (6.6 * s).max(5.0),
                    0.14 * s,
                    SilkAlign::Right,
                    Some(right_skirt_w),
                );
            },
        )
    }

    pub fn build_uniform(
        &self,
        l: &SonyBlackPanelLayout,
        rad: CavityRadiance4,
    ) -> SonyBlackPanelUniform {
        let crimson = [1.000, 0.141, 0.220];   // #FF2438 Sony Crimson OPEN key
        let white_ice = [0.941, 0.969, 1.000]; // #F0F7FF Under-glass white optical cross
        let ice = [0.078, 0.863, 1.000];       // #14DCFF Electric Ice-Blue
        let st = &self.state;
        let on_gate = f32::from(!st.pwr_off);

        let mut bs = [[0.0_f32; 4]; 9];
        bs[0] = [0.96 + 0.35 * st.flap_open_pulse, crimson[0], crimson[1], crimson[2]];
        bs[1] = [on_gate * 0.42 + 0.32 * f32::from(st.pwr_off), white_ice[0], white_ice[1], white_ice[2]];
        for slot in &mut bs[2..7] {
            *slot = [on_gate * 0.86, white_ice[0], white_ice[1], white_ice[2]];
        }
        bs[7] = [
            on_gate * if st.dbass_level > 0 { 0.92 } else { 0.28 },
            if st.dbass_level > 0 { ice[0] } else { white_ice[0] },
            if st.dbass_level > 0 { ice[1] } else { white_ice[1] },
            if st.dbass_level > 0 { ice[2] } else { white_ice[2] },
        ];
        bs[8] = [
            on_gate * if st.dso_stage > 0 { 0.92 } else { 0.28 },
            if st.dso_stage > 0 { ice[0] } else { white_ice[0] },
            if st.dso_stage > 0 { ice[1] } else { white_ice[1] },
            if st.dso_stage > 0 { ice[2] } else { white_ice[2] },
        ];

        let avg_rad = (rad[0][3] + rad[1][3] + rad[2][3] + rad[3][3]) * 0.25;
        SonyBlackPanelUniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            bezel_rect: l.bezel_rect,
            glass_rect: l.glass_rect,
            hinge_seam_rect: l.hinge_seam_rect,
            abp_rect: l.abp_rect,
            ir_window_rect: l.ir_window_rect,
            cross_center: l.cross_center,
            sony_badge_rect: l.sony_badge_rect,
            model_silk_rect: l.model_silk_rect,
            optics: [l.unit_s, st.fl_brightness, f32::from(st.pwr_off), avg_rad],
            interact: [
                self.hovered_btn as f32,
                st.flap_open_pulse,
                st.dbass_level as f32,
                st.dso_stage as f32,
            ],
            buttons: l.buttons,
            btn_states: bs,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for SonyBlackPanelFaceplate {
    fn preset_id(&self) -> &'static str { "car-sony-blackpanel" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonyBlackPanelLayout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonyBlackPanelLayout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).abp_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        SonyBlackPanelLayout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        let g = if self.state.pwr_off { 0.0 } else { self.state.fl_brightness.clamp(0.0, 1.25) };
        (g, Some([0.078, 0.863, 1.000]))
    }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        self.state.apply_tune_params(params);
    }
    fn clear_hover(&mut self) { self.hovered_btn = -1; }
    fn is_dragging(&self) -> bool { false }
    fn on_pointer_up(&mut self) {}

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let dt = fin0(ctx.dt_sec).clamp(0.0, 0.25);
        self.state.flap_open_pulse = (self.state.flap_open_pulse - dt * 2.2).max(0.0);
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        let vol = self.state.effective_volume_norm(ctx.input_gain_norm);
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_sony_blackpanel_panel(
                self.state.abp_pattern,
                self.state.dbass_level,
                self.state.dso_stage,
                self.state.fl_brightness,
                self.state.rep_on,
                self.state.shuf_on,
                self.state.att_on,
                self.state.pwr_off,
                vol,
                is_bare,
            );
        }
        let l = SonyBlackPanelLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "m600_abp_pattern" | "abp_pattern" => self.state.abp_pattern = fin0(value).round().clamp(0.0, 2.0) as u8,
            "m600_dbass_level" | "dbass_level" => self.state.dbass_level = fin0(value).round().clamp(0.0, 3.0) as u8,
            "m600_dso_stage" | "dso_stage" => self.state.dso_stage = fin0(value).round().clamp(0.0, 3.0) as u8,
            "fl_brightness" => self.state.fl_brightness = fin0(value).clamp(0.55, 1.35),
            "rep_on" => self.state.rep_on = value >= 0.5,
            "shuf_on" => self.state.shuf_on = value >= 0.5,
            "att_on" => self.state.att_on = value >= 0.5,
            "pwr_off" => self.state.pwr_off = value >= 0.5,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = SonyBlackPanelLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let btn = l.hit_test_button(x_px, y_px);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        btn.is_some() || l.hit_test_abp(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonyBlackPanelLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if l.hit_test_abp(x_px, y_px) {
            let p = self.state.cycle_abp_pattern(1);
            return FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam { param_id: "m600_abp_pattern", choice_idx: p as usize },
                    FaceplateHostEffect::StatusFlash { message: format!("ABP \u{00b7} {}", M600_ABP_PATTERN_LABELS[p as usize]), duration_sec: 1.3 },
                ],
            };
        }
        let Some(bi) = l.hit_test_button(x_px, y_px) else {
            return FaceplateInputOutcome::default();
        };
        let mut effects = Vec::new();
        let msg = match bi {
            0 => { self.state.flap_open_pulse = 1.0; "ACTIVE BLACK PANEL \u{00b7} OPEN".to_string() }
            1 => {
                self.state.pwr_off = !self.state.pwr_off;
                if self.state.pwr_off { "BLACK PANEL \u{00b7} STEALTH OFF".into() } else { "BLACK PANEL \u{00b7} ON".into() }
            }
            2 => {
                let d = self.state.step_dbass(1);
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "m600_dbass_level", choice_idx: d as usize });
                M600_DBASS_HUD_TAGS[d as usize].to_string()
            }
            3 => {
                let d = self.state.step_dso(1);
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "m600_dso_stage", choice_idx: d as usize });
                M600_DSO_HUD_TAGS[d as usize].to_string()
            }
            4 => {
                let p = self.state.cycle_abp_pattern(-1);
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "m600_abp_pattern", choice_idx: p as usize });
                format!("ABP \u{00b7} {}", M600_ABP_PATTERN_LABELS[p as usize])
            }
            5 | 6 => {
                let p = self.state.cycle_abp_pattern(1);
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "m600_abp_pattern", choice_idx: p as usize });
                format!("ABP \u{00b7} {}", M600_ABP_PATTERN_LABELS[p as usize])
            }
            7 => {
                let d = self.state.cycle_dbass();
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "m600_dbass_level", choice_idx: d as usize });
                M600_DBASS_HUD_TAGS[d as usize].to_string()
            }
            8 => {
                let d = self.state.cycle_dso();
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "m600_dso_stage", choice_idx: d as usize });
                M600_DSO_HUD_TAGS[d as usize].to_string()
            }
            _ => return FaceplateInputOutcome::default(),
        };
        effects.push(FaceplateHostEffect::StatusFlash { message: msg, duration_sec: 1.3 });
        FaceplateInputOutcome { consumed: true, effects }
    }

    fn on_pointer_drag(&mut self, _x_px: f32, _y_px: f32, _dx: f32, _dy: f32, _ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        FaceplateInputOutcome::default()
    }

    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        ctx: &FaceplateDrawCtx<'_>,
    ) {
        let l = SonyBlackPanelLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_sony_blackpanel_fp_bg"),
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
            label: Some("sonora_sony_blackpanel_fp_pass"),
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
