use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_str_d1011s::{
    d1011s_gain_norm_to_db, STR_D1011S_INPUT_LABELS, STR_D1011S_PRO_LOGIC_LABELS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_str_d1011s_layout.rs"]
mod layout;

pub use self::layout::{
    SonyStrD1011SLayout, SonyStrD1011SState, SonyStrD1011SUniform, SONY_STR_D1011S_SILK_AR,
    SONY_WORDMARK_AR, STR_D1011S_DECK_REF_H, STR_D1011S_DECK_REF_W,
};

const SOURCE_TILE_LINES: [&str; 8] = [
    "VIDEO 1", "VIDEO 2", "LD / TV", "CD", "TAPE / MD", "DAT", "TUNER", "PHONO",
];

/// Bespoke 2.5D rounded-charcoal Dolby Pro-Logic fascia for `hw-sony-str-d1011s`.
pub struct SonyStrD1011SFaceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: SonyStrD1011SState,
    hovered_btn: i32,
    hovered_knob: i32,
    drag_knob: Option<(usize, f32)>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl SonyStrD1011SFaceplate {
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
            label: Some("sonora_str_d1011s_fp_bgl"),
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
            label: Some("faceplate_str_d1011s_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_str_d1011s.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_str_d1011s] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_str_d1011s: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_str_d1011s_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_str_d1011s_fp_pipeline"),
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
            label: Some("sonora_str_d1011s_fp_uniform"),
            size: std::mem::size_of::<SonyStrD1011SUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_str_d1011s_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_str_d1011s_model_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_sony,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_str_d1011s_silk_r8"),
            state: SonyStrD1011SState::default(),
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
        l: &SonyStrD1011SLayout,
    ) -> i64 {
        let extra = pack_silk_key(
            (l.vfd_rect[0] - l.deck_rect[0]).round() as i32,
            (l.ledge_y - l.deck_rect[1]).round() as i32,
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

                // Skip decorative micro-captions on compact mobile viewports (390x844) for crisp clearance.
                if s >= 0.45 {
                    c.draw_centered("DOLBY PRO LOGIC  \u{00b7}  DIGITAL SIGNAL PROCESSING", 578.0 * s, 26.0 * s, 5.2 * s, 0.30 * s, Some(480.0 * s));
                    c.draw_centered("SPEAKERS", 115.0 * s, 109.0 * s, 4.8 * s, 0.30 * s, Some(180.0 * s));
                    c.draw_text("SURROUND SETUP", 230.0 * s, 203.0 * s, 4.2 * s, 0.22 * s, SilkAlign::Left, Some(260.0 * s));
                    c.draw_text("QUARTZ SYNTHESIZER  \u{00b7}  DISPLAY", 542.0 * s, 203.0 * s, 4.2 * s, 0.20 * s, SilkAlign::Left, Some(370.0 * s));
                    c.draw_text("FUNCTION  /  SOURCE SELECTOR", 230.0 * s, 294.0 * s, 4.6 * s, 0.24 * s, SilkAlign::Left, Some(420.0 * s));
                    c.draw_centered("MOTORIZED SERVO", 1035.0 * s, 121.0 * s, 3.8 * s, 0.24 * s, Some(170.0 * s));
                }

                btn_lbl(c, 0, "POWER", 7.0, 0.0);
                btn_lbl(c, 1, "A", 6.6, 2.0);
                btn_lbl(c, 2, "B", 6.6, 2.0);
                btn_lbl(c, 3, "OFF", 5.8, 2.0);

                for (ki, (lbl, sub)) in [("BASS", "100Hz"), ("TREBLE", "10kHz"), ("BALANCE", "L / R")].iter().enumerate() {
                    let k = l.knobs[ki];
                    c.draw_centered(lbl, k[0] - dx, k[1] + k[2] + 15.0 * s - dy, 5.6 * s, 0.26 * s, Some(58.0 * s));
                    if s >= 0.45 {
                        c.draw_centered(sub, k[0] - dx, k[1] + k[2] + 26.0 * s - dy, 4.4 * s, 0.16 * s, Some(58.0 * s));
                    }
                }
                c.draw_text("PHONES", 72.0 * s, 338.0 * s, 5.4 * s, 0.18 * s, SilkAlign::Left, Some(90.0 * s));

                btn_lbl(c, 4, "DELAY", 5.0, 0.0);
                btn_lbl(c, 5, "CENTER", 4.9, 0.0);
                btn_lbl(c, 6, "REAR LVL", 4.7, 0.0);
                btn_lbl(c, 7, "TEST", 5.2, 1.8);
                btn_lbl(c, 8, "FM/AM", 5.2, 0.0);
                btn_lbl(c, 9, "TUNING -", 4.8, 0.0);
                btn_lbl(c, 10, "TUNING +", 4.8, 0.0);
                btn_lbl(c, 11, "MEMORY", 4.8, 1.8);
                btn_lbl(c, 12, "DIMMER", 4.8, 0.0);

                for i in 0..10 {
                    let lbl = if i == 9 { "0".to_string() } else { format!("{}", i + 1) };
                    btn_lbl(c, 13 + i, &lbl, 6.8, 0.5);
                }
                btn_lbl(c, 23, "SURROUND", 5.2, 2.0);
                btn_lbl(c, 24, "DBFB", 5.8, 2.0);

                for (i, lbl) in SOURCE_TILE_LINES.iter().enumerate() {
                    btn_lbl(c, 25 + i, lbl, 5.4, 0.0);
                }

                c.draw_centered("MASTER VOLUME", 1035.0 * s, 108.0 * s, 6.2 * s, 0.36 * s, Some(180.0 * s));
                btn_lbl(c, 33, "MUTING", 6.2, 2.0);
            },
        )
    }

    pub fn build_uniform(&self, l: &SonyStrD1011SLayout, rad: CavityRadiance4) -> SonyStrD1011SUniform {
        let aqua = [0.200, 0.957, 0.824];
        let coral = [1.000, 0.275, 0.145];
        let em = [0.220, 0.961, 0.620];
        let ag = [0.480, 0.980, 0.340]; // Authentic 1993 amber-green source LED pips
        let st = &self.state;
        let mut bs = [[0.0_f32; 4]; 34];

        bs[0] = [1.0, em[0], em[1], em[2]];
        bs[1] = [f32::from(st.speakers_a), ag[0], ag[1], ag[2]];
        bs[2] = [f32::from(st.speakers_b), coral[0], coral[1], coral[2]];
        bs[3] = [f32::from(!st.speakers_a && !st.speakers_b), coral[0], coral[1], coral[2]];
        bs[7] = [f32::from(st.test_tone), coral[0], coral[1], coral[2]];
        bs[8] = [f32::from(st.input_idx == 6 && st.tuner_is_am), coral[0], coral[1], coral[2]];
        bs[11] = [f32::from(st.memory_armed), coral[0], coral[1], coral[2]];

        for i in 0..10 {
            let is_cur = st.input_idx == 6 && st.tuner_preset_idx == i as u8;
            bs[13 + i] = [f32::from(is_cur), aqua[0], aqua[1], aqua[2]];
        }
        bs[23] = [f32::from(st.pro_logic_mode != 0), aqua[0], aqua[1], aqua[2]];
        bs[24] = [
            match st.dbfb_mode { 0 => 0.0, 1 => 0.72, _ => 1.0 },
            coral[0],
            coral[1],
            coral[2],
        ];
        for i in 0..8 {
            bs[25 + i] = [f32::from(st.input_idx == i as u8), ag[0], ag[1], ag[2]];
        }
        bs[33] = [f32::from(st.muted), coral[0], coral[1], coral[2]];

        let mut knobs = l.knobs;
        for i in 0..3 {
            knobs[i][3] = st.tone_norm(i);
        }
        knobs[3][3] = st.servo_vol_pos.clamp(0.0, 1.0);

        SonyStrD1011SUniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            vfd_bezel_rect: l.vfd_bezel_rect,
            vfd_rect: l.vfd_rect,
            seams_and_scale: [l.brow_arch_y, l.ledge_y, l.left_split_x, l.right_split_x],
            sony_emblem_rect: l.sony_emblem_rect,
            model_decal_rect: l.model_decal_rect,
            phones_jack: l.phones_jack,
            hover_and_scale: [self.hovered_btn as f32, self.hovered_knob as f32, l.unit_s, st.vfd_dimmer],
            flags: [
                f32::from(st.muted),
                st.dbfb_mode as f32,
                f32::from(st.pro_logic_mode != 0),
                st.input_idx as f32,
            ],
            knobs,
            buttons: l.buttons,
            btn_states: bs,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for SonyStrD1011SFaceplate {
    fn preset_id(&self) -> &'static str { "hw-sony-str-d1011s" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonyStrD1011SLayout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonyStrD1011SLayout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        SonyStrD1011SLayout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) { (self.state.vfd_dimmer, None) }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) { self.state.apply_tune_params(params); }
    fn clear_hover(&mut self) { self.hovered_btn = -1; self.hovered_knob = -1; }
    fn is_dragging(&self) -> bool { self.drag_knob.is_some() }
    fn on_pointer_up(&mut self) { self.drag_knob = None; }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        let target_vol = self.state.target_volume_norm(ctx.input_gain_norm);
        let manual_vol = matches!(self.drag_knob, Some((3, _)));
        self.state.step_servo(target_vol, ctx.dt_sec, manual_vol);
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_str_d1011s_panel(
                self.state.input_idx,
                self.state.pro_logic_mode,
                self.state.dbfb_mode,
                self.state.dbfb_level,
                self.state.vfd_dimmer,
                self.state.muted,
                self.state.servo_vol_pos,
                self.state.speakers_a,
                self.state.speakers_b,
                self.state.bass_db,
                self.state.treble_db,
                self.state.delay_ms,
                self.state.rear_level_db,
                self.state.test_tone,
                self.state.tuner_is_am,
                self.state.tuner_preset_idx,
                self.state.tuner_freq_khz,
                self.state.memory_armed,
                is_bare,
            );
        }
        let l = SonyStrD1011SLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "input_idx" => self.state.input_idx = value.round().clamp(0.0, 7.0) as u8,
            "pro_logic_mode" => self.state.pro_logic_mode = value.round().clamp(0.0, 6.0) as u8,
            "dbfb_mode" => self.state.dbfb_mode = value.round().clamp(0.0, 2.0) as u8,
            "dbfb_level" => self.state.dbfb_level = fin0(value).clamp(0.0, 1.0),
            "vfd_dimmer" => self.state.vfd_dimmer = fin0(value).clamp(0.25, 1.0),
            "muted" => self.state.muted = value >= 0.5,
            "speakers_a" => self.state.speakers_a = value >= 0.5,
            "speakers_b" => self.state.speakers_b = value >= 0.5,
            "bass_db" => self.state.bass_db = fin0(value).clamp(-10.0, 10.0),
            "treble_db" => self.state.treble_db = fin0(value).clamp(-10.0, 10.0),
            "balance" => self.state.balance = fin0(value).clamp(-1.0, 1.0),
            "delay_ms" => self.state.delay_ms = value.round().clamp(15.0, 30.0) as u8,
            "rear_level_db" => self.state.rear_level_db = value.round().clamp(-10.0, 10.0) as i8,
            "test_tone" => self.state.test_tone = value >= 0.5,
            "tuner_is_am" => {
                self.state.tuner_is_am = value >= 0.5;
                self.state.recall_or_store_preset(self.state.tuner_preset_idx);
            }
            "tuner_preset_idx" => {
                self.state.recall_or_store_preset(value.round().clamp(0.0, 9.0) as u8);
            }
            "volume_norm" => {
                let v = fin0(value).clamp(0.0, 1.0);
                self.state.volume_override = Some(v);
                self.state.servo_vol_pos = v;
                self.state.servo_vol_vel = 0.0;
                self.state.servo_initialized = true;
            }
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = SonyStrD1011SLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let btn = l.hit_test_button(x_px, y_px);
        let knb = l.hit_test_knob(x_px, y_px);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_knob = knb.map(|i| i as i32).unwrap_or(-1);
        btn.is_some() || knb.is_some() || l.hit_test_vfd(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonyStrD1011SLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 100 + ki) {
                return match ki {
                    0 => {
                        self.state.bass_db = 0.0;
                        FaceplateInputOutcome::with_flash("BASS \u{00b7} 0.0 dB", 1.2)
                    }
                    1 => {
                        self.state.treble_db = 0.0;
                        FaceplateInputOutcome::with_flash("TREBLE \u{00b7} 0.0 dB", 1.2)
                    }
                    2 => {
                        self.state.balance = 0.0;
                        FaceplateInputOutcome::with_flash("BALANCE \u{00b7} CENTER", 1.2)
                    }
                    _ => {
                        self.state.volume_override = None;
                        self.state.muted = false;
                        self.drag_knob = None;
                        FaceplateInputOutcome {
                            consumed: true,
                            effects: vec![
                                FaceplateHostEffect::ResetInputGain,
                                FaceplateHostEffect::StatusFlash {
                                    message: "MASTER VOLUME \u{00b7} UNITY (0.0 dB)".into(),
                                    duration_sec: 1.2,
                                },
                            ],
                        }
                    }
                };
            }
            let cur = if ki < 3 {
                self.state.tone_norm(ki)
            } else {
                self.state.target_volume_norm(ctx.input_gain_norm)
            };
            self.drag_knob = Some((ki, cur));
            return FaceplateInputOutcome::consumed();
        }
        if l.hit_test_vfd(x_px, y_px) {
            self.state.pro_logic_mode = (self.state.pro_logic_mode + 1) % 7;
            return FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam {
                        param_id: "d1011s_pro_logic",
                        choice_idx: self.state.pro_logic_mode as usize,
                    },
                    FaceplateHostEffect::StatusFlash {
                        message: format!(
                            "PRO-LOGIC \u{00b7} {}",
                            STR_D1011S_PRO_LOGIC_LABELS[self.state.pro_logic_mode as usize]
                        ),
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
            0 => "SONY STR-D1011S \u{00b7} POWER ON".to_string(),
            1 => {
                self.state.speakers_a = !self.state.speakers_a;
                format!("SPEAKERS A \u{00b7} {}", if self.state.speakers_a { "ON" } else { "OFF" })
            }
            2 => {
                self.state.speakers_b = !self.state.speakers_b;
                format!("SPEAKERS B \u{00b7} {}", if self.state.speakers_b { "ON" } else { "OFF" })
            }
            3 => {
                self.state.speakers_a = false;
                self.state.speakers_b = false;
                "SPEAKERS \u{00b7} OFF".to_string()
            }
            4 => {
                self.state.cycle_delay();
                format!("DELAY TIME \u{00b7} {} ms", self.state.delay_ms)
            }
            5 => {
                self.state.cycle_center_mode();
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "d1011s_pro_logic",
                    choice_idx: self.state.pro_logic_mode as usize,
                });
                format!("CENTER \u{00b7} {}", STR_D1011S_PRO_LOGIC_LABELS[self.state.pro_logic_mode as usize])
            }
            6 => {
                self.state.rear_level_db = if self.state.rear_level_db >= 6 { -6 } else { self.state.rear_level_db + 3 };
                format!("REAR LEVEL \u{00b7} {:+} dB", self.state.rear_level_db)
            }
            7 => {
                self.state.test_tone = !self.state.test_tone;
                format!("TEST TONE \u{00b7} {}", if self.state.test_tone { "ON" } else { "OFF" })
            }
            8 => {
                self.state.toggle_tuner_band();
                if self.state.tuner_is_am {
                    format!("TUNER \u{00b7} AM {} kHz", self.state.tuner_freq_khz)
                } else {
                    format!("TUNER \u{00b7} FM {:.1} MHz", self.state.tuner_freq_khz as f64 / 1000.0)
                }
            }
            9 | 10 => {
                self.state.step_tuner_freq(bi == 10);
                if self.state.tuner_is_am {
                    format!("TUNING \u{00b7} AM {} kHz", self.state.tuner_freq_khz)
                } else {
                    format!("TUNING \u{00b7} FM {:.1} MHz", self.state.tuner_freq_khz as f64 / 1000.0)
                }
            }
            11 => {
                self.state.memory_armed = !self.state.memory_armed;
                format!("MEMORY \u{00b7} {}", if self.state.memory_armed { "ARMED" } else { "OFF" })
            }
            12 => {
                let next_d = self.state.cycle_dimmer();
                effects.push(FaceplateHostEffect::SetCustomParam {
                    index: 2,
                    norm: self.state.dimmer_norm(),
                });
                format!("VFD DIMMER \u{00b7} {:.0}%", next_d * 100.0)
            }
            13..=22 => {
                let k = (bi - 13) as u8;
                let stored = self.state.recall_or_store_preset(k);
                let verb = if stored { "STORED" } else { "CH" };
                if self.state.tuner_is_am {
                    format!("{verb} {:02} \u{00b7} AM {} kHz", k + 1, self.state.tuner_freq_khz)
                } else {
                    format!("{verb} {:02} \u{00b7} FM {:.1} MHz", k + 1, self.state.tuner_freq_khz as f64 / 1000.0)
                }
            }
            23 => {
                self.state.pro_logic_mode = (self.state.pro_logic_mode + 1) % 7;
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "d1011s_pro_logic",
                    choice_idx: self.state.pro_logic_mode as usize,
                });
                format!("SURROUND \u{00b7} {}", STR_D1011S_PRO_LOGIC_LABELS[self.state.pro_logic_mode as usize])
            }
            24 => {
                self.state.dbfb_mode = (self.state.dbfb_mode + 1) % 3;
                format!("DBFB \u{00b7} {}", ["OFF", "LOW", "HIGH"][self.state.dbfb_mode as usize])
            }
            25..=32 => {
                let idx = (bi - 25) as u8;
                self.state.input_idx = idx;
                format!("INPUT \u{00b7} {}", STR_D1011S_INPUT_LABELS[idx as usize])
            }
            33 => {
                self.state.muted = !self.state.muted;
                if self.state.muted {
                    "MUTING \u{00b7} -20 dB".to_string()
                } else {
                    let vn = self.state.target_volume_norm(ctx.input_gain_norm);
                    format!("VOLUME \u{00b7} {:.0} dB", d1011s_gain_norm_to_db(vn, false))
                }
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
        if *ki < 3 {
            self.state.set_tone_norm(*ki, next);
            FaceplateInputOutcome::consumed()
        } else {
            self.state.volume_override = Some(next);
            self.state.muted = false;
            self.state.servo_vol_pos = next;
            self.state.servo_vol_vel = 0.0;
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
        let l = SonyStrD1011SLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_str_d1011s_fp_bg"),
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
            label: Some("sonora_str_d1011s_fp_pass"),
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
    fn d1011s_layout_zero_overlap_mobile_to_5k_and_exact_decal_ar() {
        for (vw, vh) in [
            (320, 200), (390, 844), (1120, 320), (1280, 720),
            (1920, 1080), (2557, 2160), (5120, 420), (5120, 1440), (5120, 2160),
        ] {
            let l = SonyStrD1011SLayout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            let (vfd_b, deck_b) = (rect_aabb(l.vfd_bezel_rect), rect_aabb(l.deck_rect));
            assert!(vfd_b[0] >= deck_b[0] && vfd_b[2] <= deck_b[2] && vfd_b[1] >= deck_b[1] && vfd_b[3] <= deck_b[3], "{vw}x{vh} VFD OOB");
            for i in 0..34 {
                let b = l.buttons[i];
                assert!(b[0] >= deck_b[0] && b[2] <= deck_b[2] && b[1] >= deck_b[1] && b[3] <= deck_b[3], "{vw}x{vh} btn {i} OOB");
                assert!(!overlaps(b, vfd_b), "{vw}x{vh} btn {i} overlaps VFD");
                for j in (i + 1)..34 {
                    assert!(!overlaps(b, l.buttons[j]), "{vw}x{vh} btn {i} overlaps {j}");
                }
            }
            for ki in 0..4 {
                let k = l.knobs[ki];
                let kb = [k[0] - k[2], k[1] - k[2], k[0] + k[2], k[1] + k[2]];
                assert!(kb[0] >= deck_b[0] && kb[2] <= deck_b[2] && kb[1] >= deck_b[1] && kb[3] <= deck_b[3], "{vw}x{vh} knob {ki} OOB");
                assert!(!overlaps(kb, vfd_b), "{vw}x{vh} knob {ki} overlaps VFD");
                for bi in 0..34 {
                    assert!(!overlaps(kb, l.buttons[bi]), "{vw}x{vh} knob {ki} overlaps btn {bi}");
                }
            }
            assert!(!overlaps(rect_aabb(l.sony_emblem_rect), rect_aabb(l.model_decal_rect)));
            assert!(((l.sony_emblem_rect[2] / l.sony_emblem_rect[3]) - SONY_WORDMARK_AR).abs() < 0.03);
            assert!(((l.model_decal_rect[2] / l.model_decal_rect[3]) - SONY_STR_D1011S_SILK_AR).abs() < 0.03);
        }
        assert_eq!(std::mem::size_of::<SonyStrD1011SUniform>() % 16, 0);
    }

    #[test]
    fn d1011s_state_servo_inertia_pro_logic_and_tuner() {
        let mut st = SonyStrD1011SState::default();
        assert_eq!((st.input_idx, st.pro_logic_mode, st.dbfb_mode), (3, 1, 1));
        st.step_servo(0.40, 1.0 / 60.0, false);
        assert_eq!(st.servo_vol_pos, 0.40);
        assert_eq!(st.servo_vol_vel, 0.0);
        // Subsequent step glides smoothly with second-order inertia.
        st.step_servo(0.85, 1.0 / 60.0, false);
        assert!(st.servo_vol_pos > 0.40 && st.servo_vol_pos < 0.85);
        for _ in 0..90 {
            st.step_servo(0.85, 1.0 / 60.0, false);
        }
        assert!((st.servo_vol_pos - 0.85).abs() < 1e-4 && st.servo_vol_vel == 0.0);
        st.cycle_center_mode();
        assert_eq!(st.pro_logic_mode, 2);
        st.step_tuner_freq(true);
        assert_eq!((st.input_idx, st.tuner_freq_khz), (6, 98_900));
        st.apply_tune_params(&[
            ("d1011s_pro_logic", PresetParamValue::Choice(3)),
            ("d1011s_dbfb_level", PresetParamValue::Float(0.80)),
            ("d1011s_vfd_dimmer", PresetParamValue::Float(0.55)),
        ]);
        assert_eq!(st.pro_logic_mode, 3);
        assert!((st.dbfb_level - 0.80).abs() < 1e-4);
        assert!((st.vfd_dimmer - 0.55).abs() < 1e-4);
    }
}
