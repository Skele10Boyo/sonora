use std::sync::Arc;

use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_mhc_99es::{
    mhc99_gain_norm_to_db, MHC99_GROOVE_DBFB_LABELS, MHC99_INPUT_LABELS, MHC99_PFILE_NAMES,
    MHC99_SURROUND_LABELS, MHC99_VFD_VIEW_LABELS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

#[path = "faceplate_mhc_99es_layout.rs"]
mod layout;

pub use self::layout::{
    SonyMhc99EsLayout, SonyMhc99EsState, SonyMhc99EsUniform, MHC99_DECK_REF_H, MHC99_DECK_REF_W,
    SONY_DARK_BRONZE_AR, SONY_ES_INGOT_AR, SONY_MHC_99ES_SILK_AR,
};

const SOURCE_TILE_LABELS: [&str; 5] = ["CD", "TUNER", "TAPE A/B", "MD/VIDEO", "PHONO"];

/// Bespoke Twin-Chassis Satin Champagne-Titanium Mini-ES faceplate for `hw-sony-mhc-99es`.
pub struct SonyMhc99EsFaceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_es: Arc<DecalTexture>,
    decal_sony: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: SonyMhc99EsState,
    hovered_btn: i32,
    hovered_knob: i32,
    drag_knob: Option<(usize, f32)>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl SonyMhc99EsFaceplate {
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
            label: Some("sonora_mhc_99es_fp_bgl"),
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
                tex_e(7),
                smp_e(8),
                tex_e(9),
            ],
        });
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_mhc_99es_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_mhc_99es.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL faceplate_mhc_99es] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for faceplate_mhc_99es: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_mhc_99es_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_mhc_99es_fp_pipeline"),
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
            label: Some("sonora_mhc_99es_fp_uniform"),
            size: std::mem::size_of::<SonyMhc99EsUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_mhc_99es_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_es = decal_cache.get_or_load(device, queue, "sony_es_gold_ingot.png");
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_dark_bronze.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_mhc_99es_model_silk.png");
        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_es,
            decal_sony,
            decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_mhc_99es_silk_r8"),
            state: SonyMhc99EsState::default(),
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
        l: &SonyMhc99EsLayout,
    ) -> i64 {
        let extra = pack_silk_key(
            (l.vfd_rect[0] - l.deck_rect[0]).round() as i32,
            (l.seam_y - l.deck_rect[1]).round() as i32,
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
                    let mw = ((b[2] - b[0]) - 2.5 * s.max(1.0)).max(6.0);
                    cv.draw_centered(
                        txt,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 + y_off * s - dy,
                        px * s,
                        0.06 * s,
                        Some(mw),
                    );
                };

                btn_lbl(c, 0, "POWER", 7.4, 0.0);
                btn_lbl(c, 1, "TUNER BAND", 5.8, 0.0);
                btn_lbl(c, 2, "TIMER / SLEEP", 5.2, 0.0);

                if s >= 0.42 {
                    c.draw_centered("JOG / EQ SHUTTLE", 762.0 * s, 138.0 * s, 5.0 * s, 0.22 * s, Some(160.0 * s));
                    c.draw_centered("BI-AMP REFERENCE AMPLIFIER", 440.0 * s, 274.0 * s, 4.8 * s, 0.34 * s, Some(340.0 * s));
                    c.draw_text("INPUT SELECTOR", 264.0 * s, 400.0 * s, 5.2 * s, 0.24 * s, SilkAlign::Left, Some(260.0 * s));
                    c.draw_centered("MOTORIZED SERVO", 764.0 * s, 304.0 * s, 4.4 * s, 0.26 * s, Some(160.0 * s));
                }

                // Inside dark-obsidian BI-AMP DRIVE escutcheon plaque.
                let bp = l.bi_amp_panel_rect;
                c.draw_text(
                    "BI-AMP DRIVE",
                    bp[0] + bp[2] * 0.5 - dx,
                    bp[1] + 18.0 * s - dy,
                    7.2 * s,
                    0.34 * s,
                    SilkAlign::Center,
                    Some((bp[2] - 20.0 * s).max(40.0)),
                );
                c.draw_text("HIGH", bp[0] + 92.0 * s - dx, bp[1] + 45.0 * s - dy, 6.2 * s, 0.20 * s, SilkAlign::Left, Some(72.0 * s));
                c.draw_text("LOW", bp[0] + 206.0 * s - dx, bp[1] + 45.0 * s - dy, 6.2 * s, 0.20 * s, SilkAlign::Left, Some(72.0 * s));

                btn_lbl(c, 3, "GEQ CTRL", 5.2, 0.0);
                btn_lbl(c, 4, "SPECTRUM", 5.0, 0.0);
                for i in 0..5 {
                    btn_lbl(c, 5 + i, &format!("P{}", i + 1), 6.2, 0.0);
                }
                btn_lbl(c, 10, "EFFECT", 5.2, 0.0);
                btn_lbl(c, 11, "DIMMER", 5.2, 0.0);

                btn_lbl(c, 12, "SOURCE DIRECT", 5.4, 2.0);
                btn_lbl(c, 13, "DBFB", 6.4, 2.0);
                btn_lbl(c, 14, "GROOVE", 6.0, 2.0);

                for (i, lbl) in SOURCE_TILE_LABELS.iter().enumerate() {
                    btn_lbl(c, 15 + i, lbl, 5.4, 0.0);
                }

                c.draw_text("PHONES", l.phones_jack[0] - dx, l.phones_jack[1] + l.phones_jack[2] + 16.0 * s - dy, 5.6 * s, 0.18 * s, SilkAlign::Center, Some(68.0 * s));
                for (ki, lbl) in [(1usize, "BASS"), (2usize, "TREBLE")] {
                    let k = l.knobs[ki];
                    c.draw_centered(lbl, k[0] - dx, k[1] + k[2] + 14.0 * s - dy, 5.8 * s, 0.24 * s, Some(62.0 * s));
                }
                c.draw_centered("MASTER VOLUME", 764.0 * s, 290.0 * s, 6.4 * s, 0.36 * s, Some(180.0 * s));
                btn_lbl(c, 20, "MUTING", 6.2, 2.0);
            },
        )
    }

    pub fn build_uniform(&self, l: &SonyMhc99EsLayout, rad: CavityRadiance4) -> SonyMhc99EsUniform {
        let aqua = [0.180, 0.968, 0.855];
        let em = [0.220, 0.961, 0.620];
        let amber = [1.000, 0.580, 0.165];
        let coral = [1.000, 0.285, 0.140];
        let st = &self.state;
        let mut bs = [[0.0_f32; 4]; 21];

        bs[0] = [1.0, em[0], em[1], em[2]];
        bs[1] = [f32::from(st.input_idx == 1), aqua[0], aqua[1], aqua[2]];
        bs[2] = [f32::from(st.timer_on), amber[0], amber[1], amber[2]];
        bs[3] = [f32::from(st.geq_on), aqua[0], aqua[1], aqua[2]];
        bs[4] = [1.0, aqua[0], aqua[1], aqua[2]];
        for i in 0..5 {
            bs[5 + i] = [f32::from(st.pfile_idx == i as u8), aqua[0], aqua[1], aqua[2]];
        }
        bs[10] = [f32::from(st.surround_mode > 0), aqua[0], aqua[1], aqua[2]];
        bs[11] = [f32::from(st.vfd_dimmer < 0.78), amber[0], amber[1], amber[2]];
        bs[12] = [f32::from(st.groove_dbfb_mode == 0), em[0], em[1], em[2]];
        bs[13] = [f32::from(st.groove_dbfb_mode == 1 || st.groove_dbfb_mode == 2), amber[0], amber[1], amber[2]];
        bs[14] = [f32::from(st.groove_dbfb_mode == 3), coral[0], coral[1], coral[2]];
        for i in 0..5 {
            bs[15 + i] = [f32::from(st.input_idx == i as u8), em[0], em[1], em[2]];
        }
        bs[20] = [f32::from(st.muted), coral[0], coral[1], coral[2]];

        let mut knobs = l.knobs;
        for (i, slot) in knobs.iter_mut().enumerate() {
            slot[3] = st.knob_norm(i);
        }

        let avg_rad = (rad[0][3] + rad[1][3] + rad[2][3] + rad[3][3]) * 0.25;
        SonyMhc99EsUniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect,
            fascia_rect: l.fascia_rect,
            obsidian_trim_rect: l.obsidian_trim_rect,
            bi_amp_panel_rect: l.bi_amp_panel_rect,
            vfd_bezel_rect: l.vfd_bezel_rect,
            vfd_rect: l.vfd_rect,
            es_badge_rect: l.es_badge_rect,
            sony_badge_rect: l.sony_badge_rect,
            model_silk_rect: l.model_silk_rect,
            phones_jack: l.phones_jack,
            seams_and_scale: [l.cheek_w, l.seam_w, l.seam_y, l.unit_s],
            hover_and_opts: [self.hovered_btn as f32, self.hovered_knob as f32, st.vfd_dimmer, avg_rad],
            flags: [1.0, st.groove_dbfb_mode as f32, f32::from(st.muted), st.vfd_view as f32],
            knobs,
            buttons: l.buttons,
            btn_states: bs,
            cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for SonyMhc99EsFaceplate {
    fn preset_id(&self) -> &'static str { "hw-sony-mhc-99es" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonyMhc99EsLayout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonyMhc99EsLayout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        SonyMhc99EsLayout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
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
        self.state.step_servo(target_vol, ctx.dt_sec, matches!(self.drag_knob, Some((3, _))));
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_mhc_99es_panel(
                self.state.vfd_view,
                self.state.groove_dbfb_mode,
                self.state.vfd_dimmer,
                self.state.input_idx,
                self.state.surround_mode,
                self.state.geq_on,
                self.state.geq_15_db,
                self.state.pfile_idx,
                self.state.selected_band,
                self.state.bass_db,
                self.state.treble_db,
                self.state.muted,
                self.state.timer_on,
                self.state.servo_vol_pos,
                self.state.tuner_is_am,
                self.state.tuner_freq_khz,
                is_bare,
            );
        }
        let l = SonyMhc99EsLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "vfd_view" => self.state.vfd_view = value.round().clamp(0.0, 2.0) as u8,
            "groove_dbfb_mode" => self.state.groove_dbfb_mode = value.round().clamp(0.0, 3.0) as u8,
            "vfd_dimmer" => self.state.vfd_dimmer = fin0(value).clamp(0.25, 1.0),
            "input_idx" => self.state.input_idx = value.round().clamp(0.0, 4.0) as u8,
            "surround_mode" => self.state.surround_mode = value.round().clamp(0.0, 3.0) as u8,
            "pfile_idx" => self.state.recall_pfile(value.round().clamp(0.0, 4.0) as u8),
            "geq_on" => self.state.geq_on = value >= 0.5,
            "bass_db" => self.state.bass_db = fin0(value).clamp(-10.0, 10.0),
            "treble_db" => self.state.treble_db = fin0(value).clamp(-10.0, 10.0),
            "muted" => self.state.muted = value >= 0.5,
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
        let l = SonyMhc99EsLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let btn = l.hit_test_button(x_px, y_px);
        let knb = l.hit_test_knob(x_px, y_px);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_knob = knb.map(|i| i as i32).unwrap_or(-1);
        btn.is_some() || knb.is_some() || l.hit_test_vfd(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonyMhc99EsLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 200 + ki) {
                return match ki {
                    0 => {
                        self.state.reset_eq_flat();
                        FaceplateInputOutcome::with_flash("EQ SHUTTLE \u{00b7} FLAT", 1.2)
                    }
                    1 => {
                        self.state.bass_db = 0.0;
                        FaceplateInputOutcome::with_flash("BASS \u{00b7} 0.0 dB", 1.2)
                    }
                    2 => {
                        self.state.treble_db = 0.0;
                        FaceplateInputOutcome::with_flash("TREBLE \u{00b7} 0.0 dB", 1.2)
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
                self.state.knob_norm(ki)
            } else {
                self.state.target_volume_norm(ctx.input_gain_norm)
            };
            self.drag_knob = Some((ki, cur));
            return FaceplateInputOutcome::consumed();
        }
        if l.hit_test_vfd(x_px, y_px) {
            self.state.vfd_view = (self.state.vfd_view + 1) % 3;
            return FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam {
                        param_id: "mhc99_vfd_view",
                        choice_idx: self.state.vfd_view as usize,
                    },
                    FaceplateHostEffect::StatusFlash {
                        message: format!("VFD \u{00b7} {}", MHC99_VFD_VIEW_LABELS[self.state.vfd_view as usize]),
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
            0 => "SONY MHC-99ES \u{00b7} BI-AMP POWER ON".to_string(),
            1 => {
                self.state.toggle_tuner_band();
                if self.state.tuner_is_am {
                    format!("TUNER \u{00b7} AM {} kHz", self.state.tuner_freq_khz)
                } else {
                    format!("TUNER \u{00b7} FM {:.1} MHz", self.state.tuner_freq_khz as f64 / 1000.0)
                }
            }
            2 => {
                self.state.timer_on = !self.state.timer_on;
                format!("TIMER / SLEEP \u{00b7} {}", if self.state.timer_on { "60 MIN" } else { "OFF" })
            }
            3 => {
                self.state.geq_on = !self.state.geq_on;
                format!("15-BAND GEQ \u{00b7} {}", if self.state.geq_on { "ACTIVE" } else { "FLAT" })
            }
            4 => {
                self.state.vfd_view = (self.state.vfd_view + 1) % 3;
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "mhc99_vfd_view",
                    choice_idx: self.state.vfd_view as usize,
                });
                format!("VFD \u{00b7} {}", MHC99_VFD_VIEW_LABELS[self.state.vfd_view as usize])
            }
            5..=9 => {
                let p = (bi - 5) as u8;
                self.state.recall_pfile(p);
                format!("P.FILE \u{00b7} {}", MHC99_PFILE_NAMES[p as usize])
            }
            10 => {
                self.state.surround_mode = (self.state.surround_mode + 1) % 4;
                format!("SURROUND \u{00b7} {}", MHC99_SURROUND_LABELS[self.state.surround_mode as usize])
            }
            11 => {
                let next_d = self.state.cycle_dimmer();
                effects.push(FaceplateHostEffect::SetCustomParam {
                    index: 2,
                    norm: self.state.dimmer_norm(),
                });
                format!("VFD DIMMER \u{00b7} {:.0}%", next_d * 100.0)
            }
            12 => {
                self.state.groove_dbfb_mode = 0;
                self.state.geq_on = false;
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "mhc99_groove_dbfb",
                    choice_idx: 0,
                });
                "SOURCE DIRECT \u{00b7} FLAT".to_string()
            }
            13 => {
                self.state.groove_dbfb_mode = match self.state.groove_dbfb_mode {
                    1 => 2,
                    2 => 0,
                    _ => 1,
                };
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "mhc99_groove_dbfb",
                    choice_idx: self.state.groove_dbfb_mode as usize,
                });
                format!("DBFB \u{00b7} {}", MHC99_GROOVE_DBFB_LABELS[self.state.groove_dbfb_mode as usize])
            }
            14 => {
                self.state.groove_dbfb_mode = if self.state.groove_dbfb_mode == 3 { 1 } else { 3 };
                effects.push(FaceplateHostEffect::SyncChoiceParam {
                    param_id: "mhc99_groove_dbfb",
                    choice_idx: self.state.groove_dbfb_mode as usize,
                });
                format!("GROOVE \u{00b7} {}", MHC99_GROOVE_DBFB_LABELS[self.state.groove_dbfb_mode as usize])
            }
            15..=19 => {
                let idx = (bi - 15) as u8;
                self.state.input_idx = idx;
                format!("INPUT \u{00b7} {}", MHC99_INPUT_LABELS[idx as usize])
            }
            20 => {
                self.state.muted = !self.state.muted;
                if self.state.muted {
                    "MUTING \u{00b7} -20 dB".to_string()
                } else {
                    let vn = self.state.target_volume_norm(ctx.input_gain_norm);
                    format!("VOLUME \u{00b7} {:.0} dB", mhc99_gain_norm_to_db(vn, false))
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
        match *ki {
            0 => {
                self.state.set_jog_contour(next);
                FaceplateInputOutcome::consumed()
            }
            1 => {
                self.state.bass_db = (next * 20.0 - 10.0).round().clamp(-10.0, 10.0);
                FaceplateInputOutcome::consumed()
            }
            2 => {
                self.state.treble_db = (next * 20.0 - 10.0).round().clamp(-10.0, 10.0);
                FaceplateInputOutcome::consumed()
            }
            _ => {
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
    }

    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        ctx: &FaceplateDrawCtx<'_>,
    ) {
        let l = SonyMhc99EsLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(
            &self.uniform_buf,
            0,
            bytemuck::bytes_of(&self.build_uniform(&l, ctx.cavity_radiance)),
        );
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_mhc_99es_fp_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(display_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(self.silkscreen.view()) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&self.decal_sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.decal_es.view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&self.decal_sony.view) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::TextureView(&self.decal_model.view) },
                wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::Sampler(&self.materials.sampler) },
                wgpu::BindGroupEntry { binding: 9, resource: wgpu::BindingResource::TextureView(&self.materials.satin_champagne_gold_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_mhc_99es_fp_pass"),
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
