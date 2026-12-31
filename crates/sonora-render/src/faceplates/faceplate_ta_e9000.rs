use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_ta_e9000::{
    e9000_volume_norm_to_db, E9000_DIMMER_GAINS, E9000_EQ_PRESETS, E9000_INPUTS, E9000_SOUND_FIELDS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::materials::OpticalMaterialPack;
use crate::faceplates::{
    track_knob_click, BespokeFaceplate, DeckSilkscreenBuffer, FaceplateDrawCtx, FaceplateHitCtx,
    FaceplateHostEffect, FaceplateInputOutcome, FaceplatePrepareCtx, SilkAlign,
};

pub const E9000_DECK_REF_W: f32 = 1120.0;
pub const E9000_DECK_REF_H: f32 = 462.0;

pub const E9000_ES_INGOT_AR: f32 = 667.0 / 418.0;
pub const E9000_SONY_BRONZE_AR: f32 = 1018.0 / 205.0;
pub const E9000_MODEL_SILK_AR: f32 = 1927.0 / 93.0;

const E9000_VFD_MODE_LABELS: [&str; 3] = [
    "18-BAND CINEMA RTA",
    "DCS 5.1 REFLECTION STAGE",
    "3-BAND PEQ + RTA",
];

/// Interactive panel-local state for the bespoke `1998 Sony ES TA-E9000ES`.
#[derive(Clone, Copy, Debug)]
pub struct TaE9000State {
    pub vfd_mode: u8,
    pub sf_mode: u8,
    pub eq_preset: u8,
    pub input_idx: u8,
    pub stream_diag: bool,
    pub dimmer_idx: u8,
    pub muted: bool,
    /// `0.78` = exact `-18.0 dB` default reference attenuation.
    pub volume_norm: f32,
}

impl Default for TaE9000State {
    fn default() -> Self {
        Self {
            vfd_mode: 0,
            sf_mode: 0, // 2CH DIRECT on cold boot
            eq_preset: 0, // FLAT on cold boot
            input_idx: 0, // DVD OPT
            stream_diag: false,
            dimmer_idx: 0, // 100%
            muted: false,
            volume_norm: 0.78, // -18.0 dB
        }
    }
}

impl TaE9000State {
    pub fn dimmer_gain(&self) -> f32 {
        E9000_DIMMER_GAINS[self.dimmer_idx.min(3) as usize]
    }
    pub fn cycle_vfd_mode(&mut self) -> u8 {
        self.vfd_mode = (self.vfd_mode + 1) % 3;
        self.vfd_mode
    }
    pub fn cycle_sf_mode(&mut self) -> u8 {
        self.sf_mode = (self.sf_mode + 1) % 5;
        self.sf_mode
    }
    pub fn cycle_eq_preset(&mut self) -> u8 {
        self.eq_preset = (self.eq_preset + 1) % 4;
        self.eq_preset
    }
    pub fn toggle_stream_diag(&mut self) -> bool {
        self.stream_diag = !self.stream_diag;
        self.stream_diag
    }
    pub fn cycle_dimmer(&mut self) -> u8 {
        self.dimmer_idx = (self.dimmer_idx + 1) % 4;
        self.dimmer_idx
    }
    pub fn toggle_muting(&mut self) -> bool {
        self.muted = !self.muted;
        self.muted
    }
    pub fn step_input(&mut self, delta: i32) -> u8 {
        self.input_idx = ((self.input_idx as i32 + delta).rem_euclid(8)) as u8;
        self.input_idx
    }
    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("e9000_vfd_mode", PresetParamValue::Choice(i)) => self.vfd_mode = (i as u8).min(2),
                ("e9000_sound_field", PresetParamValue::Choice(i)) => self.sf_mode = (i as u8).min(4),
                _ => {}
            }
        }
    }
}

/// Complete pixel-snapped `1120 : 462` orthographic layout matching `SonyTaE2000Layout` 1:1.
#[derive(Clone, Copy, Debug)]
pub struct TaE9000Layout {
    pub vp_w: f32, pub vp_h: f32, pub top_inset_px: f32, pub is_faceplate_2d: bool,
    pub scale: f32, pub unit_s: f32, pub cheek_w: f32, pub seam_w: f32,
    pub deck_rect: [f32; 4], pub fascia_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4], pub vfd_rect: [f32; 4], pub door_rect: [f32; 4],
    pub es_badge_rect: [f32; 4], pub sony_badge_rect: [f32; 4], pub model_silk_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    pub knob_input: [f32; 4], pub knob_volume: [f32; 4],
    /// `[0]` = POWER, `[1..=6]` = 6 flip-down door micro-switches.
    pub buttons: [[f32; 4]; 7],
}

impl TaE9000Layout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let avail_h = (h - inset).max(160.0);

        if mode == PresentationMode::BareSpectrum {
            return Self {
                vp_w: w, vp_h: h, top_inset_px: 0.0, is_faceplate_2d: false,
                scale: 1.0, unit_s: 1.0, cheek_w: 0.0, seam_w: 0.0,
                deck_rect: [0.0, 0.0, w, h], fascia_rect: [0.0, 0.0, w, h],
                vfd_bezel_rect: [0.0, 0.0, w, h], vfd_rect: [0.0, 0.0, w, h],
                door_rect: [0.0; 4], es_badge_rect: [0.0; 4], sony_badge_rect: [0.0; 4],
                model_silk_rect: [0.0; 4], phones_jack: [0.0; 4],
                knob_input: [0.0; 4], knob_volume: [0.0; 4], buttons: [[0.0; 4]; 7],
            };
        }

        // Exact 1:1 outer deck_rect formula matching SonyTaE2000Layout::compute for Dual-Bay parity.
        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.90).min(avail_h - 28.0).max(115.0);
        let scale = (max_w / E9000_DECK_REF_W).min(max_h / E9000_DECK_REF_H);
        let deck_w = (E9000_DECK_REF_W * scale).round();
        let deck_h = (E9000_DECK_REF_H * scale).round();
        let deck_x = ((w - deck_w) * 0.5).round();
        let deck_y = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 14.0);

        let cheek_w = (deck_w * 0.025).round().max(6.0);
        let seam_w = (2.0 * scale.clamp(0.75, 2.5)).round().max(2.0);
        let rx = (deck_x + cheek_w + seam_w).round();
        let rw = (deck_w - 2.0 * (cheek_w + seam_w)).max(200.0).round();
        let proud_y = (1.5 * scale).round().max(1.0);
        let ry = (deck_y + proud_y).round();
        let rh = (deck_h - 2.0 * proud_y).max(100.0).round();
        let s = rw / 1060.0;

        // Centered smoked VFD window between left INPUT SELECTOR and right MASTER VOLUME.
        let vw = (594.0 * s).round();
        let vh = (212.0 * s).round();
        let vx = (rx + (rw - vw) * 0.5).round();
        let vy = (ry + 76.0 * s).round();
        let bz_pad = (8.0 * s).round().max(3.0);
        let vfd_bezel_rect = [vx - bz_pad, vy - bz_pad, vw + bz_pad * 2.0, vh + bz_pad * 2.0];

        // Header branding decals (integer-snapped height + exact native AR).
        let header_cy = (ry + 36.0 * s).round();
        let es_h = (25.0 * s).round().max(8.0);
        let es_badge_rect = [(rx + 28.0 * s).round(), (header_cy - es_h * 0.5).round(), es_h * E9000_ES_INGOT_AR, es_h];
        let sony_h = (21.0 * s).round().max(7.0);
        let sony_w = sony_h * E9000_SONY_BRONZE_AR;
        let sony_badge_rect = [(rx + (rw - sony_w) * 0.5).round(), (header_cy - sony_h * 0.5).round(), sony_w, sony_h];
        let mod_h = (13.5 * s).round().max(5.0);
        let mod_w = mod_h * E9000_MODEL_SILK_AR;
        let model_silk_rect = [(rx + rw - 28.0 * s - mod_w).round(), (header_cy - mod_h * 0.5).round(), mod_w, mod_h];

        // Lower-center hinged champagne control door bay beneath VFD.
        let door_y = (vy + vh + 28.0 * s).round();
        let door_h = ((ry + rh - 28.0 * s) - door_y).round().max(48.0);
        let door_rect = [vx, door_y, vw, door_h];

        // Left hardware: POWER round pushbutton, gold PHONES jack, turned INPUT SELECTOR knob.
        let pwr_cx = (rx + 56.0 * s).round();
        let pwr_cy = (ry + 186.0 * s).round();
        let pwr_r = (15.5 * s).round().max(6.0);
        let phones_jack = [pwr_cx, (ry + 372.0 * s).round(), (10.5 * s).round().max(4.0), 0.0];
        let knob_input = [(rx + 154.0 * s).round(), (ry + 210.0 * s).round(), (44.0 * s).round().max(14.0), 0.0];

        // Right extra-large motorized MASTER VOLUME knob.
        let knob_volume = [(rx + rw - 114.0 * s).round(), (ry + 224.0 * s).round(), (68.0 * s).round().max(22.0), 0.78];

        let mut buttons = [[0.0_f32; 4]; 7];
        buttons[0] = [pwr_cx - pwr_r, pwr_cy - pwr_r, pwr_cx + pwr_r, pwr_cy + pwr_r];
        let sw_w = (72.0 * s).round().max(24.0);
        let sw_h = (22.0 * s).round().max(10.0);
        let sw_gap = ((vw - 36.0 * s - sw_w * 6.0) / 5.0).max(4.0);
        let sw_x0 = (vx + 18.0 * s).round();
        let sw_y0 = (door_y + door_h * 0.44).round();
        for i in 0..6 {
            let x0 = (sw_x0 + i as f32 * (sw_w + sw_gap)).round();
            buttons[1 + i] = [x0, sw_y0, x0 + sw_w, sw_y0 + sw_h];
        }

        Self {
            vp_w: w, vp_h: h, top_inset_px: inset, is_faceplate_2d: true,
            scale, unit_s: s, cheek_w, seam_w,
            deck_rect: [deck_x, deck_y, deck_w, deck_h],
            fascia_rect: [rx, ry, rw, rh],
            vfd_bezel_rect, vfd_rect: [vx, vy, vw, vh], door_rect,
            es_badge_rect, sony_badge_rect, model_silk_rect, phones_jack,
            knob_input, knob_volume, buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        if !self.is_faceplate_2d {
            (self.vp_w.round().max(128.0) as u32, self.vp_h.round().max(64.0) as u32)
        } else {
            (self.vfd_rect[2].round().max(128.0) as u32, self.vfd_rect[3].round().max(64.0) as u32)
        }
    }

    pub fn hit_test_vfd(&self, x: f32, y: f32) -> bool {
        let r = self.vfd_rect;
        x >= r[0] && x <= r[0] + r[2] && y >= r[1] && y <= r[1] + r[3]
    }
    pub fn hit_test_knob(&self, x: f32, y: f32) -> Option<usize> {
        for (idx, k) in [self.knob_input, self.knob_volume].iter().enumerate() {
            let dx = x - k[0];
            let dy = y - k[1];
            if dx * dx + dy * dy <= (k[2] + 4.0) * (k[2] + 4.0) { return Some(idx); }
        }
        None
    }
    pub fn hit_test_button(&self, x: f32, y: f32) -> Option<usize> {
        for (i, b) in self.buttons.iter().enumerate() {
            if x >= b[0] - 2.0 && x <= b[2] + 2.0 && y >= b[1] - 4.0 && y <= b[3] + 4.0 { return Some(i); }
        }
        None
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct TaE9000Uniform {
    pub canvas_and_mode: [f32; 4],
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub door_rect: [f32; 4],
    pub es_badge_rect: [f32; 4],
    pub sony_badge_rect: [f32; 4],
    pub model_silk_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    pub knob_input: [f32; 4],
    pub knob_volume: [f32; 4],
    pub optics: [f32; 4],
    pub interact: [f32; 4],
    pub buttons: [[f32; 4]; 7],
    pub btn_led_a: [f32; 4],
    pub btn_led_b: [f32; 4],
    pub cavity_radiance: [[f32; 4]; 4],
}

/// Bespoke photorealistic 2.5D faceplate for `hw-ta-e9000` (`Sony ES TA-E9000ES`).
pub struct SonyTaE9000Faceplate {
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
    pub state: TaE9000State,
    hovered_btn: i32,
    hovered_knob: i32,
    drag_knob: Option<(usize, f32)>,
    drag_input_accum: f32,
    last_click: Option<(std::time::Instant, usize)>,
}

impl SonyTaE9000Faceplate {
    pub fn new_with_cache(
        device: &wgpu::Device, queue: &wgpu::Queue,
        decal_cache: &mut BrandDecalCache, materials: &Arc<OpticalMaterialPack>,
    ) -> Self {
        let vis = wgpu::ShaderStages::FRAGMENT;
        let tex = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: vis, count: None,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
            },
        };
        let smp = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: vis, count: None,
            ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        };
        let ubo = wgpu::BindGroupLayoutEntry {
            binding: 0, visibility: vis, count: None,
            ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_ta_e9000_fp_bgl"),
            entries: &[ubo, tex(1), smp(2), tex(3), smp(4), tex(5), tex(6), tex(7), smp(8), tex(9)],
        });
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_ta_e9000_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/faceplate_ta_e9000.wgsl").into()),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!("[WGSL faceplate_ta_e9000] {:?} at {:?}: {}", m.message_type, m.location, m.message);
            }
            panic!("WGSL validation failed for faceplate_ta_e9000: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_ta_e9000_fp_pl"), bind_group_layouts: &[Some(&bgl)], immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_ta_e9000_fp_pipeline"), layout: Some(&pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_main"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState {
                module: &shader, entry_point: Some("fs_main"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format: wgpu::TextureFormat::Rgba16Float, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None, multisample: wgpu::MultisampleState::default(), multiview_mask: None, cache: None,
        });
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_ta_e9000_fp_uniform"),
            size: std::mem::size_of::<TaE9000Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_ta_e9000_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge, address_mode_v: wgpu::AddressMode::ClampToEdge, ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_es = decal_cache.get_or_load(device, queue, "sony_es_gold_ingot.png");
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_dark_bronze.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_ta_e9000es_champagne_silk.png");
        Self {
            bgl, pipeline, uniform_buf, sampler, decal_sampler, decal_es, decal_sony, decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_ta_e9000_silk_r8"),
            state: TaE9000State::default(),
            hovered_btn: -1, hovered_knob: -1, drag_knob: None, drag_input_accum: 0.0, last_click: None,
        }
    }

    fn ensure_silkscreen(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, l: &TaE9000Layout) -> i64 {
        let key = 0xE900_0E50_0000_0001_u64;
        self.silkscreen.ensure_size(device, queue, l.is_faceplate_2d, l.deck_rect[2], l.deck_rect[3], key, |c| {
            let (dx, dy, s) = (l.deck_rect[0], l.deck_rect[1], l.unit_s);
            let pwr = l.buttons[0];
            c.draw_text("POWER", (pwr[0] + pwr[2]) * 0.5 - dx, pwr[3] - dy + 13.0 * s, 7.6 * s, 0.35 * s, SilkAlign::Center, Some(68.0 * s));
            c.draw_text("PHONES", l.phones_jack[0] - dx, l.phones_jack[1] + l.phones_jack[2] - dy + 12.0 * s, 7.2 * s, 0.32 * s, SilkAlign::Center, Some(68.0 * s));
            c.draw_text("INPUT SELECTOR", l.knob_input[0] - dx, l.knob_input[1] + l.knob_input[2] - dy + 18.0 * s, 7.6 * s, 0.38 * s, SilkAlign::Center, Some(128.0 * s));
            c.draw_text("MASTER VOLUME", l.knob_volume[0] - dx, l.knob_volume[1] + l.knob_volume[2] - dy + 22.0 * s, 8.2 * s, 0.42 * s, SilkAlign::Center, Some(156.0 * s));
            c.draw_text(
                "DIGITAL CINEMA SOUND  \u{00b7}  24-BIT DSP  \u{00b7}  DOLBY DIGITAL / DTS",
                l.door_rect[0] + l.door_rect[2] * 0.5 - dx, l.door_rect[1] - dy + 15.0 * s,
                6.8 * s, 0.44 * s, SilkAlign::Center, Some((l.door_rect[2] - 24.0 * s).max(120.0)),
            );
            const DOOR_LABELS: [&str; 6] = ["SOUND FIELD", "DISPLAY", "EQ CURVE", "STREAM", "DIMMER", "MUTING"];
            for (i, lbl) in DOOR_LABELS.iter().enumerate() {
                let b = l.buttons[1 + i];
                c.draw_text(lbl, (b[0] + b[2]) * 0.5 - dx, b[3] - dy + 12.0 * s, 6.8 * s, 0.24 * s, SilkAlign::Center, Some((b[2] - b[0] + 10.0 * s).max(32.0)));
            }
        })
    }
}

impl BespokeFaceplate for SonyTaE9000Faceplate {
    fn preset_id(&self) -> &'static str { "hw-ta-e9000" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        TaE9000Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        TaE9000Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        TaE9000Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) { (self.state.dimmer_gain(), None) }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_ta_e9000_panel(
                self.state.vfd_mode, self.state.sf_mode, self.state.eq_preset, self.state.input_idx,
                self.state.stream_diag, self.state.dimmer_gain(), self.state.muted, self.state.volume_norm,
                ctx.mode == PresentationMode::BareSpectrum,
            );
        }
        let l = TaE9000Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) { self.state.apply_tune_params(params); }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        let v = fin0(value).round() as i32;
        match key {
            "vfd_mode" => self.state.vfd_mode = v.clamp(0, 2) as u8,
            "sf_mode" => self.state.sf_mode = v.clamp(0, 4) as u8,
            "eq_preset" => self.state.eq_preset = v.clamp(0, 3) as u8,
            "input_idx" => self.state.input_idx = v.clamp(0, 7) as u8,
            "stream_diag" => self.state.stream_diag = value > 0.5,
            "dimmer_idx" => self.state.dimmer_idx = v.clamp(0, 3) as u8,
            "muted" => self.state.muted = value > 0.5,
            "volume_norm" => self.state.volume_norm = fin0(value).clamp(0.0, 1.0),
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = TaE9000Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let (k, b) = (l.hit_test_knob(x_px, y_px), l.hit_test_button(x_px, y_px));
        self.hovered_knob = k.map(|i| i as i32).unwrap_or(-1);
        self.hovered_btn = b.map(|i| i as i32).unwrap_or(-1);
        k.is_some() || b.is_some() || l.hit_test_vfd(x_px, y_px)
    }

    fn clear_hover(&mut self) { self.hovered_btn = -1; self.hovered_knob = -1; }
    fn is_dragging(&self) -> bool { self.drag_knob.is_some() }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = TaE9000Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 100 + ki) {
                if ki == 0 {
                    self.state.input_idx = 0;
                    return FaceplateInputOutcome::with_flash("INPUT: DVD OPT (RESET)", 0.85);
                }
                self.state.volume_norm = 0.78;
                return FaceplateInputOutcome::with_flash("MASTER VOL: -18.0 dB (RESET)", 0.85);
            }
            if ki == 0 {
                self.drag_input_accum = 0.0;
                self.drag_knob = Some((0, self.state.input_idx as f32));
                let idx = self.state.step_input(1);
                return FaceplateInputOutcome::with_flash(format!("INPUT: {}", E9000_INPUTS[idx as usize]), 0.85);
            }
            self.drag_knob = Some((1, self.state.volume_norm));
            return FaceplateInputOutcome::consumed();
        }
        if let Some(bi) = l.hit_test_button(x_px, y_px) {
            let effects = match bi {
                0 => vec![FaceplateHostEffect::StatusFlash { message: "TA-E9000ES STANDBY / ACTIVE".into(), duration_sec: 0.9 }],
                1 => {
                    let sf = self.state.cycle_sf_mode();
                    vec![
                        FaceplateHostEffect::SyncChoiceParam { param_id: "e9000_sound_field", choice_idx: sf as usize },
                        FaceplateHostEffect::StatusFlash { message: format!("SOUND FIELD: {}", E9000_SOUND_FIELDS[sf as usize]), duration_sec: 0.9 },
                    ]
                }
                2 => {
                    let m = self.state.cycle_vfd_mode();
                    vec![
                        FaceplateHostEffect::SyncChoiceParam { param_id: "e9000_vfd_mode", choice_idx: m as usize },
                        FaceplateHostEffect::StatusFlash { message: format!("VFD: {}", E9000_VFD_MODE_LABELS[m as usize]), duration_sec: 0.9 },
                    ]
                }
                3 => {
                    let eq = self.state.cycle_eq_preset();
                    vec![FaceplateHostEffect::StatusFlash { message: format!("EQ CURVE: {}", E9000_EQ_PRESETS[eq as usize]), duration_sec: 0.9 }]
                }
                4 => {
                    let d = self.state.toggle_stream_diag();
                    vec![FaceplateHostEffect::StatusFlash { message: if d { "VFD: RAW BITSTREAM DIAG" } else { "VFD: NOW PLAYING METADATA" }.into(), duration_sec: 0.9 }]
                }
                5 => {
                    let di = self.state.cycle_dimmer();
                    let pct = (E9000_DIMMER_GAINS[di as usize] * 100.0).round() as u32;
                    vec![FaceplateHostEffect::StatusFlash { message: format!("DIMMER: {pct}%"), duration_sec: 0.85 }]
                }
                _ => {
                    let m = self.state.toggle_muting();
                    vec![FaceplateHostEffect::StatusFlash { message: if m { "MUTING -20 dB ACTIVE" } else { "MUTING OFF" }.into(), duration_sec: 0.9 }]
                }
            };
            return FaceplateInputOutcome { consumed: true, effects };
        }
        if l.hit_test_vfd(x_px, y_px) {
            let m = self.state.cycle_vfd_mode();
            return FaceplateInputOutcome { consumed: true, effects: vec![
                FaceplateHostEffect::SyncChoiceParam { param_id: "e9000_vfd_mode", choice_idx: m as usize },
                FaceplateHostEffect::StatusFlash { message: format!("VFD: {}", E9000_VFD_MODE_LABELS[m as usize]), duration_sec: 0.9 },
            ]};
        }
        FaceplateInputOutcome::default()
    }

    fn on_pointer_drag(&mut self, _x: f32, _y: f32, dx: f32, dy: f32, _ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        if let Some((ki, raw)) = self.drag_knob {
            if ki == 0 {
                self.drag_input_accum += -dy + dx * 0.5;
                if self.drag_input_accum.abs() >= 18.0 {
                    let step = if self.drag_input_accum > 0.0 { 1 } else { -1 };
                    self.drag_input_accum = 0.0;
                    let idx = self.state.step_input(step);
                    return FaceplateInputOutcome::with_flash(format!("INPUT: {}", E9000_INPUTS[idx as usize]), 0.80);
                }
                return FaceplateInputOutcome::consumed();
            }
            let next = (raw - dy * 0.0055 + dx * 0.002).clamp(0.0, 1.0);
            self.drag_knob = Some((1, next));
            self.state.volume_norm = next;
            return FaceplateInputOutcome::with_flash(format!("MASTER VOL: {:.1} dB", e9000_volume_norm_to_db(next)), 0.65);
        }
        FaceplateInputOutcome::default()
    }

    fn on_pointer_up(&mut self) { self.drag_knob = None; self.drag_input_accum = 0.0; }

    fn draw(&self, encoder: &mut wgpu::CommandEncoder, target_view: &wgpu::TextureView, display_view: &wgpu::TextureView, ctx: &FaceplateDrawCtx<'_>) {
        let l = TaE9000Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let on = |b: bool| if b { 1.0 } else { 0.0 };
        let u = TaE9000Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, if l.is_faceplate_2d { 1.0 } else { 0.0 }],
            deck_rect: l.deck_rect, fascia_rect: l.fascia_rect,
            vfd_bezel_rect: l.vfd_bezel_rect, vfd_rect: l.vfd_rect, door_rect: l.door_rect,
            es_badge_rect: l.es_badge_rect, sony_badge_rect: l.sony_badge_rect, model_silk_rect: l.model_silk_rect,
            phones_jack: l.phones_jack,
            knob_input: [l.knob_input[0], l.knob_input[1], l.knob_input[2], self.state.input_idx as f32 / 7.0],
            knob_volume: [l.knob_volume[0], l.knob_volume[1], l.knob_volume[2], self.state.volume_norm],
            optics: [l.unit_s, l.cheek_w, l.seam_w, self.state.dimmer_gain()],
            interact: [self.hovered_btn as f32, self.hovered_knob as f32, on(self.state.muted), fin0(ctx.audio_energy).clamp(0.0, 1.0)],
            buttons: l.buttons,
            btn_led_a: [1.0, on(self.state.sf_mode > 0), on(self.state.vfd_mode > 0), on(self.state.eq_preset > 0)],
            btn_led_b: [on(self.state.stream_diag), on(self.state.dimmer_idx > 0), on(self.state.muted), 0.0],
            cavity_radiance: ctx.cavity_radiance,
        };
        ctx.queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_ta_e9000_fp_bg"), layout: &self.bgl,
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
            label: Some("sonora_ta_e9000_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target_view, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
            })],
            depth_stencil_attachment: None, timestamp_writes: None, occlusion_query_set: None, multiview_mask: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &bg, &[]);
        pass.draw(0..3, 0..1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::faceplates::sony_ta_e2000::SonyTaE2000Layout;

    #[test]
    fn ta_e9000_deck_rect_matches_ta_e2000_across_resolutions() {
        for (w, h, inset) in [(1920, 1080, 48.0), (5120, 1440, 48.0), (2559, 1440, 48.0), (1280, 720, 48.0)] {
            let e9 = TaE9000Layout::compute(w, h, inset, PresentationMode::FrontFaceplate2D);
            let e2 = SonyTaE2000Layout::compute(w, h, inset, PresentationMode::FrontFaceplate2D);
            assert_eq!(e9.deck_rect, e2.deck_rect, "Dual-Bay 1:1 parity failed at {w}x{h}");
            assert!((e9.deck_rect[2] / e9.deck_rect[3] - (1120.0 / 462.0)).abs() < 0.02);
        }
    }

    #[test]
    fn state_cycles_and_hit_tests_match_all_controls() {
        let mut st = TaE9000State::default();
        assert!((st.volume_norm - 0.78).abs() < 1e-6);
        assert!((e9000_volume_norm_to_db(st.volume_norm) - (-18.0)).abs() < 1e-4);
        assert_eq!((st.cycle_sf_mode(), st.cycle_sf_mode()), (1, 2));
        for exp in [1, 2, 0] { assert_eq!(st.cycle_vfd_mode(), exp); }
        for exp in [1, 2, 3, 0] { assert_eq!(st.cycle_eq_preset(), exp); }
        assert!(st.toggle_stream_diag() && !st.toggle_stream_diag());
        for exp in [1, 2, 3, 0] { assert_eq!(st.cycle_dimmer(), exp); }
        assert!(st.toggle_muting() && !st.toggle_muting());
        assert_eq!((st.step_input(1), st.step_input(-2)), (1, 7));

        let l = TaE9000Layout::compute(1920, 1080, 48.0, PresentationMode::FrontFaceplate2D);
        assert_eq!(l.hit_test_knob(l.knob_input[0], l.knob_input[1]), Some(0));
        assert_eq!(l.hit_test_knob(l.knob_volume[0], l.knob_volume[1]), Some(1));
        assert!(l.hit_test_vfd(l.vfd_rect[0] + 20.0, l.vfd_rect[1] + 20.0));
        for (i, b) in l.buttons.iter().enumerate() {
            assert_eq!(l.hit_test_button((b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5), Some(i));
        }
        assert_eq!(std::mem::size_of::<TaE9000Uniform>() % 16, 0);
    }
}
