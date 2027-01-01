use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_str_av850::{
    av850_gain_norm_to_db, av850_gain_norm_to_step22, STR_AV850_INPUT_LABELS,
    STR_AV850_SURR_LABELS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_str_av850_layout.rs"]
mod layout;

pub use self::layout::{
    SonyStrAv850Layout, SonyStrAv850State, SonyStrAv850Uniform, SONY_STR_AV850_SILK_AR,
    SONY_WORDMARK_AR, STR_AV850_DECK_REF_H, STR_AV850_DECK_REF_W,
};

const AV_TILE_LINES: [&str; 8] = [
    "VIDEO 1", "VIDEO 2", "TV", "CD", "TAPE 1", "TAPE 2", "PHONO", "TUNER",
];

/// Bespoke 2.5D rectilinear architectural-grid fascia for `hw-str-av850` (`1987 Sony STR-AV850`).
pub struct SonyStrAv850Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: SonyStrAv850State,
    hovered_btn: i32,
    drag_vol: Option<f32>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl SonyStrAv850Faceplate {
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
            label: Some("sonora_str_av850_fp_bgl"),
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
            label: Some("faceplate_str_av850_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_str_av850.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_str_av850] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_str_av850: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_str_av850_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_str_av850_fp_pipeline"),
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
            label: Some("sonora_str_av850_fp_uniform"),
            size: std::mem::size_of::<SonyStrAv850Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_str_av850_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_str_av850_model_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_sony,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_str_av850_silk_r8"),
            state: SonyStrAv850State::default(),
            hovered_btn: -1,
            drag_vol: None,
            last_click: None,
        }
    }

    pub fn ensure_deck_silkscreen(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        l: &SonyStrAv850Layout,
    ) -> i64 {
        let extra = pack_silk_key(
            (l.vfd_rect[0] - l.deck_rect[0]).round() as i32,
            (l.right_col_x0 - l.deck_rect[0]).round() as i32,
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
                let btn_lbl = |cv: &mut crate::faceplates::DeckSilkscreenCanvas<'_>,
                               i: usize,
                               txt: &str,
                               px: f32,
                               y_off: f32| {
                    let b = l.buttons[i];
                    let mw = ((b[2] - b[0]) - 3.0 * s.max(1.0)).max(6.0);
                    cv.draw_centered(
                        txt,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 + y_off * s - dy,
                        px * s,
                        0.08 * s,
                        Some(mw),
                    );
                };

                // Section headings along architectural grid blocks.
                c.draw_centered("SYSTEM POWER", 90.0 * s, 54.0 * s, 4.4 * s, 0.28 * s, Some(140.0 * s));
                c.draw_centered("SPEAKERS", 90.0 * s, 114.0 * s, 4.8 * s, 0.34 * s, Some(140.0 * s));
                c.draw_centered("TONE / BALANCE", 90.0 * s, 175.0 * s, 4.6 * s, 0.28 * s, Some(140.0 * s));
                c.draw_text("PHONES", 72.0 * s, 344.0 * s, 5.2 * s, 0.16 * s, SilkAlign::Left, Some(88.0 * s));

                btn_lbl(c, 0, "POWER", 7.2, 0.0);
                btn_lbl(c, 1, "A", 7.0, 2.0);
                btn_lbl(c, 2, "B", 7.0, 2.0);
                btn_lbl(c, 3, "BASS -", 5.2, 0.0);
                btn_lbl(c, 4, "BASS +", 5.2, 0.0);
                btn_lbl(c, 5, "TREB -", 5.2, 0.0);
                btn_lbl(c, 6, "TREB +", 5.2, 0.0);
                btn_lbl(c, 7, "BAL L", 5.2, 0.0);
                btn_lbl(c, 8, "BAL R", 5.2, 0.0);

                // Center top row: Direct Access Quartz Synthesizer presets.
                c.draw_text(
                    "DIRECT ACCESS QUARTZ SYNTHESIZER  \u{00b7}  10-STATION PRESET",
                    190.0 * s,
                    220.0 * s,
                    4.4 * s,
                    0.22 * s,
                    SilkAlign::Left,
                    Some(520.0 * s),
                );
                for i in 0..10 {
                    let lbl = if i == 9 { "0".to_string() } else { format!("{}", i + 1) };
                    btn_lbl(c, 9 + i, &lbl, 7.6, 1.5);
                }
                btn_lbl(c, 19, "MEMORY", 5.2, 1.5);
                btn_lbl(c, 20, "FM/AM", 5.6, 1.5);
                btn_lbl(c, 21, "TUNE -", 5.2, 1.5);
                btn_lbl(c, 22, "TUNE +", 5.2, 1.5);

                // Center bottom row: AV selector tiles & processing tiles.
                c.draw_text(
                    "FUNCTION  /  AV INPUT SELECTOR",
                    190.0 * s,
                    282.0 * s,
                    4.6 * s,
                    0.26 * s,
                    SilkAlign::Left,
                    Some(460.0 * s),
                );
                c.draw_text(
                    "ACOUSTIC PROCESSOR",
                    694.0 * s,
                    282.0 * s,
                    4.6 * s,
                    0.26 * s,
                    SilkAlign::Left,
                    Some(230.0 * s),
                );
                for (i, lbl) in AV_TILE_LINES.iter().enumerate() {
                    btn_lbl(c, 23 + i, lbl, 5.2, 3.0);
                }
                btn_lbl(c, 31, "SURR", 5.2, 3.0);
                btn_lbl(c, 32, "DBFB", 5.4, 3.0);
                btn_lbl(c, 33, "MUTING", 5.0, 3.0);
                btn_lbl(c, 34, "DIMMER", 4.9, 3.0);

                // Right column: Electronic VOLUME rocker plates.
                c.draw_centered("VOLUME", 1035.0 * s, 60.0 * s, 6.4 * s, 0.36 * s, Some(165.0 * s));
                c.draw_centered("ELECTRONIC ROCKER", 1035.0 * s, 70.0 * s, 3.8 * s, 0.24 * s, Some(165.0 * s));
                btn_lbl(c, 35, "VOLUME UP", 7.0, 14.0);
                btn_lbl(c, 36, "VOLUME DOWN", 6.6, -14.0);
                c.draw_centered("LEGATO LINEAR", 1035.0 * s, 366.0 * s, 4.4 * s, 0.28 * s, Some(165.0 * s));
            },
        )
    }

    pub fn build_uniform(
        &self,
        l: &SonyStrAv850Layout,
        vol_norm: f32,
        rad: CavityRadiance4,
    ) -> SonyStrAv850Uniform {
        let cyan = [0.188, 0.941, 0.816];
        let verm = [1.000, 0.240, 0.122];
        let em = [0.220, 0.961, 0.620];
        let st = &self.state;
        let mut bs = [[0.0_f32; 4]; 37];
        bs[0] = [1.0, em[0], em[1], em[2]];
        bs[1] = [f32::from(st.speakers_a), em[0], em[1], em[2]];
        bs[2] = [f32::from(st.speakers_b), verm[0], verm[1], verm[2]];
        bs[3] = [if st.bass_db < 0 { 0.8 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        bs[4] = [if st.bass_db > 0 { 0.8 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        bs[5] = [if st.treble_db < 0 { 0.8 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        bs[6] = [if st.treble_db > 0 { 0.8 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        bs[7] = [if st.balance_step < 0 { 0.8 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        bs[8] = [if st.balance_step > 0 { 0.8 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];

        for i in 0..10 {
            let is_cur = st.input_idx == 7 && st.tuner_preset_idx == i as u8;
            bs[9 + i] = [f32::from(is_cur), cyan[0], cyan[1], cyan[2]];
        }
        bs[19] = [f32::from(st.memory_armed), verm[0], verm[1], verm[2]];
        bs[20] = [f32::from(st.input_idx == 7 && st.tuner_is_am), verm[0], verm[1], verm[2]];
        bs[21] = [if st.input_idx == 7 { 0.35 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];
        bs[22] = [if st.input_idx == 7 { 0.35 } else { 0.0 }, cyan[0], cyan[1], cyan[2]];

        for i in 0..8 {
            let pip_c = if i == 3 || i == 7 { em } else { verm };
            bs[23 + i] = [f32::from(st.input_idx == i as u8), pip_c[0], pip_c[1], pip_c[2]];
        }
        bs[31] = [f32::from(st.surr_mode != 0), em[0], em[1], em[2]];
        bs[32] = [f32::from(st.dbfb_on), verm[0], verm[1], verm[2]];
        bs[33] = [f32::from(st.muted), verm[0], verm[1], verm[2]];
        bs[34] = [st.dimmer_norm(), cyan[0], cyan[1], cyan[2]];
        bs[35] = [if st.muted { 0.18 } else { 0.72 }, verm[0], verm[1], verm[2]];
        bs[36] = [if st.muted { 0.18 } else { 0.45 }, verm[0], verm[1], verm[2]];

        SonyStrAv850Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            vfd_bezel_rect: l.vfd_bezel_rect,
            vfd_rect: l.vfd_rect,
            grid_seams_a: [l.header_rule_y, l.left_col_x1, l.right_col_x0, l.unit_s],
            grid_seams_b: [l.vfd_split_y, l.keypad_split_y, l.lower_proc_split_x, vol_norm],
            left_seams: [l.left_seams[0], l.left_seams[1], l.left_seams[2], st.vfd_dimmer],
            sony_emblem_rect: l.sony_emblem_rect,
            model_decal_rect: l.model_decal_rect,
            phones_jack: l.phones_jack,
            vol_led_bar_rect: l.vol_led_bar_rect,
            hover_and_flags: [
                self.hovered_btn as f32,
                f32::from(st.muted),
                f32::from(st.dbfb_on),
                f32::from(st.surr_mode != 0),
            ],
            buttons: l.buttons,
            btn_states: bs,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for SonyStrAv850Faceplate {
    fn preset_id(&self) -> &'static str { "hw-str-av850" }

    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonyStrAv850Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonyStrAv850Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        SonyStrAv850Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) { (self.state.vfd_dimmer, None) }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) { self.state.apply_tune_params(params); }
    fn clear_hover(&mut self) { self.hovered_btn = -1; }
    fn is_dragging(&self) -> bool { self.drag_vol.is_some() }
    fn on_pointer_up(&mut self) { self.drag_vol = None; }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        let vol_norm = self.state.effective_volume_norm(ctx.input_gain_norm);
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_str_av850_panel(
                self.state.input_idx,
                self.state.surr_mode,
                self.state.dbfb_on,
                self.state.dbfb_boost,
                self.state.vfd_dimmer,
                self.state.muted,
                vol_norm,
                self.state.speakers_a,
                self.state.speakers_b,
                self.state.bass_db,
                self.state.treble_db,
                self.state.tuner_is_am,
                self.state.tuner_preset_idx,
                self.state.tuner_freq_khz,
                self.state.memory_armed,
                is_bare,
            );
        }
        let l = SonyStrAv850Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "input_idx" => self.state.input_idx = value.round().clamp(0.0, 7.0) as u8,
            "surr_mode" => self.state.surr_mode = value.round().clamp(0.0, 3.0) as u8,
            "dbfb_on" => self.state.dbfb_on = value >= 0.5,
            "dbfb_boost" => self.state.dbfb_boost = fin0(value).clamp(0.0, 1.0),
            "vfd_dimmer" => self.state.vfd_dimmer = fin0(value).clamp(0.25, 1.0),
            "muted" => self.state.muted = value >= 0.5,
            "speakers_a" => self.state.speakers_a = value >= 0.5,
            "speakers_b" => self.state.speakers_b = value >= 0.5,
            "tuner_is_am" => {
                self.state.tuner_is_am = value >= 0.5;
                self.state.recall_or_store_preset(self.state.tuner_preset_idx);
            }
            "tuner_preset_idx" => {
                self.state.recall_or_store_preset(value.round().clamp(0.0, 9.0) as u8);
            }
            "volume_norm" => self.state.volume_override = Some(fin0(value).clamp(0.0, 1.0)),
            "bass_db" => self.state.bass_db = value.round().clamp(-10.0, 10.0) as i8,
            "treble_db" => self.state.treble_db = value.round().clamp(-10.0, 10.0) as i8,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = SonyStrAv850Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let btn = l.hit_test_button(x_px, y_px);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        btn.is_some() || l.hit_test_vfd(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonyStrAv850Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if l.hit_test_vfd(x_px, y_px) {
            self.state.input_idx = if self.state.input_idx == 7 { 3 } else { 7 };
            return FaceplateInputOutcome::with_flash(
                format!("INPUT \u{00b7} {}", STR_AV850_INPUT_LABELS[self.state.input_idx as usize]),
                1.2,
            );
        }
        let Some(bi) = l.hit_test_button(x_px, y_px) else {
            return FaceplateInputOutcome::default();
        };
        let mut effects = Vec::new();
        let msg = match bi {
            0 => "SONY STR-AV850 \u{00b7} POWER ON".to_string(),
            1 => {
                self.state.speakers_a = !self.state.speakers_a;
                format!("SPEAKERS A \u{00b7} {}", if self.state.speakers_a { "ON" } else { "OFF" })
            }
            2 => {
                self.state.speakers_b = !self.state.speakers_b;
                format!("SPEAKERS B \u{00b7} {}", if self.state.speakers_b { "ON" } else { "OFF" })
            }
            3 | 4 => {
                if track_knob_click(&mut self.last_click, 10) {
                    self.state.bass_db = 0;
                } else {
                    self.state.bass_db = (self.state.bass_db + if bi == 4 { 2 } else { -2 }).clamp(-10, 10);
                }
                format!("BASS \u{00b7} {:+} dB", self.state.bass_db)
            }
            5 | 6 => {
                if track_knob_click(&mut self.last_click, 11) {
                    self.state.treble_db = 0;
                } else {
                    self.state.treble_db = (self.state.treble_db + if bi == 6 { 2 } else { -2 }).clamp(-10, 10);
                }
                format!("TREBLE \u{00b7} {:+} dB", self.state.treble_db)
            }
            7 | 8 => {
                if track_knob_click(&mut self.last_click, 12) {
                    self.state.balance_step = 0;
                } else {
                    self.state.balance_step = (self.state.balance_step + if bi == 8 { 1 } else { -1 }).clamp(-5, 5);
                }
                format!("BALANCE \u{00b7} {:+}", self.state.balance_step)
            }
            9..=18 => {
                let k = (bi - 9) as u8;
                let stored = self.state.recall_or_store_preset(k);
                let verb = if stored { "STORED" } else { "CH" };
                if self.state.tuner_is_am {
                    format!("{verb} {:02} \u{00b7} AM {} kHz", k + 1, self.state.tuner_freq_khz)
                } else {
                    format!("{verb} {:02} \u{00b7} FM {:.1} MHz", k + 1, self.state.tuner_freq_khz as f64 / 1000.0)
                }
            }
            19 => {
                self.state.memory_armed = !self.state.memory_armed;
                format!("MEMORY \u{00b7} {}", if self.state.memory_armed { "ARMED" } else { "OFF" })
            }
            20 => {
                self.state.toggle_tuner_band();
                if self.state.tuner_is_am {
                    format!("TUNER \u{00b7} AM {} kHz", self.state.tuner_freq_khz)
                } else {
                    format!("TUNER \u{00b7} FM {:.1} MHz", self.state.tuner_freq_khz as f64 / 1000.0)
                }
            }
            21 | 22 => {
                self.state.step_tuner_freq(bi == 22);
                if self.state.tuner_is_am {
                    format!("TUNING \u{00b7} AM {} kHz", self.state.tuner_freq_khz)
                } else {
                    format!("TUNING \u{00b7} FM {:.1} MHz", self.state.tuner_freq_khz as f64 / 1000.0)
                }
            }
            23..=30 => {
                let idx = (bi - 23) as u8;
                self.state.input_idx = idx;
                format!("INPUT \u{00b7} {}", STR_AV850_INPUT_LABELS[idx as usize])
            }
            31 => {
                self.state.surr_mode = (self.state.surr_mode + 1) % 4;
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "av850_surround_mode",
                    choice_idx: self.state.surr_mode as usize,
                });
                format!("SURROUND \u{00b7} {}", STR_AV850_SURR_LABELS[self.state.surr_mode as usize])
            }
            32 => {
                self.state.dbfb_on = !self.state.dbfb_on;
                format!("DBFB \u{00b7} {}", if self.state.dbfb_on { "ON" } else { "OFF" })
            }
            33 => {
                self.state.muted = !self.state.muted;
                if self.state.muted {
                    "MUTING \u{00b7} -20 dB".to_string()
                } else {
                    let vn = self.state.effective_volume_norm(ctx.input_gain_norm);
                    format!("VOLUME \u{00b7} {:.0} dB", av850_gain_norm_to_db(vn, false))
                }
            }
            34 => {
                let next_d = self.state.cycle_dimmer();
                effects.push(FaceplateHostEffect::SetCustomParam {
                    index: 2,
                    norm: self.state.dimmer_norm(),
                });
                format!("VFD DIMMER \u{00b7} {:.0}%", next_d * 100.0)
            }
            35 | 36 => {
                if track_knob_click(&mut self.last_click, 350) {
                    self.state.volume_override = None;
                    self.state.muted = false;
                    self.drag_vol = None;
                    effects.push(FaceplateHostEffect::ResetInputGain);
                    "VOLUME \u{00b7} UNITY (0.0 dB)".to_string()
                } else {
                    let cur = self.state.effective_volume_norm(ctx.input_gain_norm);
                    let delta = if bi == 35 { 1.0 / 22.0 } else { -1.0 / 22.0 };
                    let next = (cur + delta).clamp(0.0, 1.0);
                    self.state.volume_override = Some(next);
                    self.state.muted = false;
                    self.drag_vol = Some(next);
                    effects.push(FaceplateHostEffect::SetInputGainNorm(next));
                    let step = av850_gain_norm_to_step22(next, false);
                    format!("VOLUME \u{00b7} STEP {step}/22 ({:.0} dB)", av850_gain_norm_to_db(next, false))
                }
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
        dx: f32,
        dy: f32,
        _ctx: &FaceplateHitCtx,
    ) -> FaceplateInputOutcome {
        let Some(cur) = self.drag_vol else {
            return FaceplateInputOutcome::default();
        };
        let next = (cur + (dx - dy) / 180.0).clamp(0.0, 1.0);
        self.drag_vol = Some(next);
        self.state.volume_override = Some(next);
        self.state.muted = false;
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
        let l = SonyStrAv850Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let vol_norm = self.state.effective_volume_norm(ctx.input_gain_norm);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, vol_norm, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_str_av850_fp_bg"),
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
            label: Some("sonora_str_av850_fp_pass"),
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

    fn overlaps(a: [f32; 4], b: [f32; 4]) -> bool {
        a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
    }
    fn rect_aabb(r: [f32; 4]) -> [f32; 4] {
        [r[0], r[1], r[0] + r[2], r[1] + r[3]]
    }

    #[test]
    fn av850_layout_zero_overlap_and_exact_decal_ar() {
        for (vw, vh) in [
            (320, 200),
            (390, 844),
            (1120, 320),
            (1280, 720),
            (1920, 1080),
            (2557, 2160),
            (5120, 420),
            (5120, 1440),
            (5120, 2160),
        ] {
            let l = SonyStrAv850Layout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            let (vfd_b, deck_b) = (rect_aabb(l.vfd_bezel_rect), rect_aabb(l.deck_rect));
            assert!(vfd_b[0] >= deck_b[0] && vfd_b[2] <= deck_b[2], "{vw}x{vh} VFD x OOB");
            assert!(vfd_b[1] >= deck_b[1] && vfd_b[3] <= deck_b[3], "{vw}x{vh} VFD y OOB");
            for i in 0..37 {
                let b = l.buttons[i];
                assert!(
                    b[0] >= deck_b[0] && b[2] <= deck_b[2] && b[1] >= deck_b[1] && b[3] <= deck_b[3],
                    "{vw}x{vh} btn {i} OOB: {b:?} vs {deck_b:?}"
                );
                assert!(!overlaps(b, vfd_b), "{vw}x{vh} btn {i} overlaps VFD");
                for j in (i + 1)..37 {
                    assert!(!overlaps(b, l.buttons[j]), "{vw}x{vh} btn {i} overlaps {j}");
                }
            }
            assert!(!overlaps(rect_aabb(l.sony_emblem_rect), rect_aabb(l.model_decal_rect)));
            assert!(((l.sony_emblem_rect[2] / l.sony_emblem_rect[3]) - SONY_WORDMARK_AR).abs() < 0.03);
            assert!(((l.model_decal_rect[2] / l.model_decal_rect[3]) - SONY_STR_AV850_SILK_AR).abs() < 0.03);
        }
        assert_eq!(std::mem::size_of::<SonyStrAv850Uniform>() % 16, 0);
    }

    #[test]
    fn av850_state_volume_tuner_and_surround_controls() {
        let mut st = SonyStrAv850State::default();
        assert_eq!((st.input_idx, st.surr_mode, st.tuner_freq_khz), (7, 0, 98_700));
        assert!(st.dbfb_on);
        assert_eq!(st.effective_volume_norm(0.5), 0.5);
        st.volume_override = Some(0.8);
        assert_eq!(st.effective_volume_norm(0.5), 0.8);
        st.step_tuner_freq(true);
        assert_eq!(st.tuner_freq_khz, 98_900);
        st.memory_armed = true;
        assert!(st.recall_or_store_preset(4));
        assert_eq!(st.fm_presets_khz[4], 98_900);
        st.toggle_tuner_band();
        assert!(st.tuner_is_am);
        st.apply_tune_params(&[
            ("av850_surround_mode", PresetParamValue::Choice(2)),
            ("av850_dbfb_boost", PresetParamValue::Float(0.85)),
            ("av850_vfd_dimmer", PresetParamValue::Float(0.50)),
        ]);
        assert_eq!(st.surr_mode, 2);
        assert!((st.dbfb_boost - 0.85).abs() < 1e-4);
        assert!((st.vfd_dimmer - 0.50).abs() < 1e-4);
    }
}
