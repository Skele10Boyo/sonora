use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_ta_e1000::{
    e1000_volume_norm_to_db, TA_E1000_BAND_LABELS, TA_E1000_CENTER_LABELS, TA_E1000_DIMMER_GAINS,
    TA_E1000_INPUT_LABELS, TA_E1000_Q_VALUES, TA_E1000_SF_LABELS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

pub const TA_E1000_DECK_REF_W: f32 = 1120.0;
pub const TA_E1000_DECK_REF_H: f32 = 462.0;
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_ES_INGOT_AR: f32 = 667.0 / 418.0;
pub const SONY_TA_E1000_SILK_AR: f32 = 1217.0 / 210.0;

/// Interactive panel-local state for the 1989 `Sony ES TA-E1000ESD` Digital Processing Control Amplifier.
#[derive(Clone, Copy, Debug)]
pub struct SonyTaE1000State {
    pub peq_on: bool, pub drc_on: bool, pub surr_on: bool,
    /// `0` = LOW (80 Hz), `1` = MID (1.0 kHz), `2` = HIGH (8.0 kHz).
    pub selected_band: u8, pub peq_gains_db: [f32; 3],
    /// `0..=3` indexing `[0.7, 1.4, 2.8, 5.6]`.
    pub peq_q_steps: [u8; 3],
    /// `-9` (Expander) .. `0` (Linear) .. `+9` (Compressor).
    pub drc_step: i8,
    /// `0` = 3-Band PEQ, `1` = Early Reflections (0..180 ms), `2` = Dual PEQ + Reflections.
    pub vfd_center_mode: u8,
    /// `0` = DIRECT, `1` = HALL, `2` = OPERA, `3` = JAZZ, `4` = DOLBY SURR.
    pub sf_prog: u8,
    /// `0..=6`: OPT 1, OPT 2, COAX, CD, DAT, TUNER, PHONO.
    pub input_idx: u8,
    /// `0` = 100%, `1` = 72%, `2` = 48%.
    pub dimmer_idx: u8,
    /// `0.78` = `-18.0 dB` default reference attenuation.
    pub volume_norm: f32, pub muted: bool, pub phosphor_gain: f32,
    /// `0` = 32kHz, `1` = 44.1kHz, `2` = 48kHz (auto-tracked from live stream rate).
    pub sample_rate_idx: u8,
}

impl Default for SonyTaE1000State {
    fn default() -> Self {
        Self {
            peq_on: true, drc_on: true, surr_on: false,
            selected_band: 1, peq_gains_db: [0.0; 3], peq_q_steps: [1; 3],
            drc_step: 0, vfd_center_mode: 0, sf_prog: 0, input_idx: 0, dimmer_idx: 0,
            volume_norm: 0.78, muted: false, phosphor_gain: 1.00, sample_rate_idx: 2,
        }
    }
}

impl SonyTaE1000State {
    pub fn dimmer_gain(&self) -> f32 { TA_E1000_DIMMER_GAINS[self.dimmer_idx.min(2) as usize] }
    pub fn drc_norm(&self) -> f32 { ((self.drc_step.clamp(-9, 9) as f32) + 9.0) / 18.0 }
    pub fn set_drc_from_norm(&mut self, norm: f32) {
        self.drc_step = ((fin0(norm).clamp(0.0, 1.0) * 18.0).round() as i8 - 9).clamp(-9, 9);
    }
    pub fn selected_peq_norm(&self) -> f32 {
        (fin0(self.peq_gains_db[self.selected_band.min(2) as usize]).clamp(-12.0, 12.0) + 12.0) / 24.0
    }
    pub fn set_selected_peq_from_norm(&mut self, norm: f32) {
        let bi = self.selected_band.min(2) as usize;
        let db = fin0(norm).clamp(0.0, 1.0) * 24.0 - 12.0;
        self.peq_gains_db[bi] = ((db * 2.0).round() * 0.5).clamp(-12.0, 12.0);
    }
    pub fn cycle_soundfield(&mut self, prog: u8) { self.sf_prog = prog.min(4); self.surr_on = self.sf_prog != 0; }
    pub fn reset_flat(&mut self) { self.peq_gains_db = [0.0; 3]; self.drc_step = 0; }
    pub fn track_sample_rate(&mut self, sr_hz: u32) {
        self.sample_rate_idx = if sr_hz == 0 || sr_hz >= 46_000 { 2 } else if sr_hz >= 40_000 { 1 } else { 0 };
    }
    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("e1000_phosphor_gain", PresetParamValue::Float(v)) => self.phosphor_gain = fin0(v).clamp(0.45, 1.65),
                ("e1000_drc_slope", PresetParamValue::Float(v)) => self.drc_step = (fin0(v).round() as i8).clamp(-9, 9),
                ("e1000_dimmer", PresetParamValue::Choice(i)) => self.dimmer_idx = (i as u8).min(2),
                _ => {}
            }
        }
    }
}

/// Complete pixel-snapped `1120 : 462` orthographic layout matching `TA-E2000ESD` & `TA-E9000ES`.
#[derive(Clone, Copy, Debug)]
pub struct SonyTaE1000Layout {
    pub vp_w: f32, pub vp_h: f32, pub top_inset_px: f32, pub is_faceplate_2d: bool,
    pub scale: f32, pub unit_s: f32, pub cheek_w: f32, pub seam_w: f32, pub header_rule_y: f32,
    pub deck_rect: [f32; 4], pub fascia_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4], pub vfd_rect: [f32; 4], pub bay_rect: [f32; 4],
    pub sony_emblem_rect: [f32; 4], pub es_badge_rect: [f32; 4], pub model_decal_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    /// `[led_x, y_32, y_441, y_48]`.
    pub sr_led_info: [f32; 4],
    /// `[0] = D.R.C. / COMP-EXP`, `[1] = PEQ LEVEL`, `[2] = MASTER VOLUME`.
    pub knobs: [[f32; 4]; 3],
    /// `0=POWER, 1=DIMMER, 2=PARAM EQ, 3=DYNAMICS, 4=SURROUND, 5=BAND, 6=SLOPE, 7=DISPLAY, 8=FLAT,`
    /// `9=MUTING, 10..=14=DIRECT/HALL/OPERA/JAZZ/DOLBY, 15..=21=OPT1/OPT2/COAX/CD/DAT/TUNER/PHONO`.
    pub buttons: [[f32; 4]; 22],
}

impl SonyTaE1000Layout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let avail_h = (h - inset).max(160.0);
        if mode == PresentationMode::BareSpectrum {
            return Self {
                vp_w: w, vp_h: h, top_inset_px: 0.0, is_faceplate_2d: false,
                scale: 1.0, unit_s: 1.0, cheek_w: 0.0, seam_w: 0.0, header_rule_y: 0.0,
                deck_rect: [0.0, 0.0, w, h], fascia_rect: [0.0, 0.0, w, h],
                vfd_bezel_rect: [0.0, 0.0, w, h], vfd_rect: [0.0, 0.0, w, h], bay_rect: [0.0; 4],
                sony_emblem_rect: [0.0; 4], es_badge_rect: [0.0; 4], model_decal_rect: [0.0; 4],
                phones_jack: [0.0; 4], sr_led_info: [0.0; 4],
                knobs: [[0.0; 4]; 3], buttons: [[0.0; 4]; 22],
            };
        }

        // Exact 1:1 outer deck formula matching TaE9000Layout & SonyTaE2000Layout for Dual-Bay parity.
        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.90).min(avail_h - 28.0).max(115.0);
        let scale = (max_w / TA_E1000_DECK_REF_W).min(max_h / TA_E1000_DECK_REF_H);
        let deck_w = (TA_E1000_DECK_REF_W * scale).round();
        let deck_h = (TA_E1000_DECK_REF_H * scale).round();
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

        let header_cy = (ry + 28.0 * s).round();
        let header_rule_y = (ry + 56.0 * s).round();
        let (sony_h, es_h, mod_h) = ((19.0 * s).round().max(6.0), (22.5 * s).round().max(7.0), (31.0 * s).round().max(8.0));
        let (sony_w, es_w, mod_w) = (sony_h * SONY_WORDMARK_AR, es_h * SONY_ES_INGOT_AR, mod_h * SONY_TA_E1000_SILK_AR);
        let sony_x = (rx + 22.0 * s).round();
        let es_x = (sony_x + sony_w + 10.0 * s).round();
        let mod_x = (rx + rw - 22.0 * s - mod_w).round();

        // Center-left recessed smoked-glass 3-Zone VFD aperture.
        let (bx, by, bw, bh) = ((rx + 108.0 * s).round(), (ry + 72.0 * s).round(), (540.0 * s).round(), (244.0 * s).round());
        let (pad_x, pad_y) = ((8.0 * s).round().max(3.0), (7.0 * s).round().max(3.0));
        let vfd_bezel_rect = [bx, by, bw, bh];
        let vfd_rect = [bx + pad_x, by + pad_y, (bw - 2.0 * pad_x).max(160.0), (bh - 2.0 * pad_y).max(96.0)];
        let bay_rect = [(rx + 108.0 * s).round(), (ry + 334.0 * s).round(), (930.0 * s).round(), (102.0 * s).round()];

        let btn = |x0: f32, y0: f32, bw_: f32, bh_: f32| {
            let (x, y) = ((rx + x0 * s).round(), (ry + y0 * s).round());
            [x, y, x + (bw_ * s).round().max(10.0), y + (bh_ * s).round().max(8.0)]
        };
        let mut buttons = [[0.0_f32; 4]; 22];
        buttons[0] = btn(22.0, 84.0, 62.0, 28.0);   // POWER
        buttons[1] = btn(22.0, 242.0, 62.0, 24.0);  // DIMMER
        let sr_led_info = [(rx + 30.0 * s).round(), (ry + 156.0 * s).round(), (ry + 180.0 * s).round(), (ry + 204.0 * s).round()];
        let phones_jack = [(rx + 53.0 * s).round(), (ry + 382.0 * s).round(), (13.5 * s).round().max(5.0), 0.0];
        buttons[2] = btn(666.0, 88.0, 66.0, 24.0);  // PARAM EQ
        buttons[3] = btn(738.0, 88.0, 64.0, 24.0);  // DYNAMICS
        buttons[4] = btn(808.0, 88.0, 66.0, 24.0);  // SURROUND
        buttons[5] = btn(666.0, 132.0, 48.0, 22.0); // BAND
        buttons[6] = btn(720.0, 132.0, 48.0, 22.0); // SLOPE
        buttons[7] = btn(774.0, 132.0, 48.0, 22.0); // DISPLAY
        buttons[8] = btn(828.0, 132.0, 46.0, 22.0); // FLAT
        buttons[9] = btn(934.0, 290.0, 64.0, 24.0); // MUTING
        for i in 0..5 { buttons[10 + i] = btn(122.0 + i as f32 * 68.0, 372.0, 62.0, 26.0); }
        for i in 0..7 { buttons[15 + i] = btn(494.0 + i as f32 * 76.0, 372.0, 70.0, 26.0); }

        let knobs = [
            [(rx + 716.0 * s).round(), (ry + 232.0 * s).round(), (26.0 * s).round().max(10.0), 0.5],
            [(rx + 824.0 * s).round(), (ry + 232.0 * s).round(), (26.0 * s).round().max(10.0), 0.5],
            [(rx + 966.0 * s).round(), (ry + 198.0 * s).round(), (56.0 * s).round().max(20.0), 0.78],
        ];
        Self {
            vp_w: w, vp_h: h, top_inset_px: inset, is_faceplate_2d: true,
            scale, unit_s: s, cheek_w, seam_w, header_rule_y,
            deck_rect: [deck_x, deck_y, deck_w, deck_h], fascia_rect: [rx, ry, rw, rh],
            vfd_bezel_rect, vfd_rect, bay_rect,
            sony_emblem_rect: [sony_x, (header_cy - sony_h * 0.5).round(), sony_w, sony_h],
            es_badge_rect: [es_x, (header_cy - es_h * 0.5).round(), es_w, es_h],
            model_decal_rect: [mod_x, (header_cy - mod_h * 0.5).round(), mod_w, mod_h],
            phones_jack, sr_led_info, knobs, buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        ((self.vfd_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
         (self.vfd_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX))
    }
    pub fn hit_test_knob(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d { return None; }
        for (i, k) in self.knobs.iter().enumerate() {
            let (dx, dy, hr) = (px - k[0], py - k[1], k[2] + 5.0 * self.unit_s.max(0.7));
            if dx * dx + dy * dy <= hr * hr { return Some(i); }
        }
        None
    }
    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d { return None; }
        self.buttons.iter().position(|b| px >= b[0] - 1.5 && px <= b[2] + 1.5 && py >= b[1] - 2.0 && py <= b[3] + 2.0)
    }
    pub fn hit_test_vfd(&self, px: f32, py: f32) -> bool {
        let v = self.vfd_rect;
        self.is_faceplate_2d && px >= v[0] && px <= v[0] + v[2] && py >= v[1] && py <= v[1] + v[3]
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SonyTaE1000Uniform {
    pub canvas_and_mode: [f32; 4], pub deck_rect: [f32; 4], pub fascia_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4], pub vfd_rect: [f32; 4], pub bay_rect: [f32; 4],
    pub cheek_and_scale: [f32; 4], pub sony_emblem_rect: [f32; 4], pub es_badge_rect: [f32; 4],
    pub model_decal_rect: [f32; 4], pub phones_jack: [f32; 4], pub sr_led_info: [f32; 4],
    pub optics_and_hover: [f32; 4], pub hover_and_flags: [f32; 4],
    pub knobs: [[f32; 4]; 3], pub buttons: [[f32; 4]; 22], pub btn_states: [[f32; 4]; 22],
    pub cavity_radiance: [[f32; 4]; 4],
}
impl Default for SonyTaE1000Uniform { fn default() -> Self { Self::zeroed() } }

/// Bespoke 2.5D Santos Rosewood & brushed-black ES faceplate for `hw-ta-e1000`.
pub struct SonyTaE1000Faceplate {
    bgl: wgpu::BindGroupLayout, pipeline: wgpu::RenderPipeline, uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler, decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>, decal_es: Arc<DecalTexture>, decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>, silkscreen: DeckSilkscreenBuffer,
    pub state: SonyTaE1000State,
    hovered_btn: i32, hovered_knob: i32, drag_knob: Option<(usize, f32)>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl SonyTaE1000Faceplate {
    pub fn new_with_cache(
        device: &wgpu::Device, queue: &wgpu::Queue,
        decal_cache: &mut BrandDecalCache, materials: &Arc<OpticalMaterialPack>,
    ) -> Self {
        let vis = wgpu::ShaderStages::FRAGMENT;
        let tex_e = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: vis, count: None,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
            },
        };
        let smp_e = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: vis, count: None,
            ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_ta_e1000_fp_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0, visibility: vis, count: None,
                    ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                },
                tex_e(1), smp_e(2), tex_e(3), smp_e(4), tex_e(5), tex_e(6), tex_e(7),
                smp_e(8), tex_e(9), tex_e(10),
            ],
        });
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_ta_e1000_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/faceplate_ta_e1000.wgsl").into()),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!("[WGSL faceplate_ta_e1000] {:?} at {:?}: {}", m.message_type, m.location, m.message);
            }
            panic!("WGSL validation failed for faceplate_ta_e1000: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_ta_e1000_fp_pl"), bind_group_layouts: &[Some(&bgl)], immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_ta_e1000_fp_pipeline"), layout: Some(&pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_main"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState {
                module: &shader, entry_point: Some("fs_main"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format: wgpu::TextureFormat::Rgba16Float, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            primitive: wgpu::PrimitiveState::default(), depth_stencil: None,
            multisample: wgpu::MultisampleState::default(), multiview_mask: None, cache: None,
        });
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_ta_e1000_fp_uniform"), size: std::mem::size_of::<SonyTaE1000Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_ta_e1000_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge, address_mode_v: wgpu::AddressMode::ClampToEdge, ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_es = decal_cache.get_or_load(device, queue, "sony_es_gold_ingot.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_ta_e1000esd_model_silk.png");
        Self {
            bgl, pipeline, uniform_buf, sampler, decal_sampler, decal_sony, decal_es, decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_ta_e1000_silk_r8"),
            state: SonyTaE1000State::default(),
            hovered_btn: -1, hovered_knob: -1, drag_knob: None, last_click: None,
        }
    }

    pub fn ensure_deck_silkscreen(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, l: &SonyTaE1000Layout) -> i64 {
        let extra = pack_silk_key((l.fascia_rect[0] - l.deck_rect[0]).round() as i32, (l.vfd_rect[0] - l.deck_rect[0]).round() as i32);
        self.silkscreen.ensure_size(device, queue, l.is_faceplate_2d, l.deck_rect[2], l.deck_rect[3], extra, |c| {
            let (dx, dy, s, rx, ry) = (l.deck_rect[0], l.deck_rect[1], l.unit_s, l.fascia_rect[0], l.fascia_rect[1]);
            let btn_lbl = |cv: &mut crate::faceplates::DeckSilkscreenCanvas<'_>, i: usize, txt: &str, px: f32| {
                let b = l.buttons[i];
                let mw = ((b[2] - b[0]) - 5.0 * s.max(1.0)).max(10.0);
                let y_off = if i == 0 { 0.0 } else { 2.5 * s };
                cv.draw_centered(txt, (b[0] + b[2]) * 0.5 - dx, (b[1] + b[3]) * 0.5 + y_off - dy, px * s, 0.22 * s, Some(mw));
            };
            btn_lbl(c, 0, "POWER", 7.4);
            c.draw_centered("SAMPLING", rx + 53.0 * s - dx, ry + 132.0 * s - dy, 5.4 * s, 0.45 * s, None);
            c.draw_centered("FREQUENCY", rx + 53.0 * s - dx, ry + 141.0 * s - dy, 5.0 * s, 0.35 * s, None);
            for (i, lbl) in ["32kHz", "44.1kHz", "48kHz"].iter().enumerate() {
                c.draw_text(lbl, l.sr_led_info[0] + 10.0 * s - dx, l.sr_led_info[1 + i] - dy, 6.2 * s, 0.20 * s, SilkAlign::Left, Some(48.0 * s));
            }
            btn_lbl(c, 1, "DIMMER", 6.5);
            c.draw_centered("PHONES", l.phones_jack[0] - dx, l.phones_jack[1] + l.phones_jack[2] + 10.5 * s - dy, 6.2 * s, 0.30 * s, None);
            c.draw_centered("DIGITAL PROCESSING CONTROL", rx + 770.0 * s - dx, ry + 75.0 * s - dy, 6.0 * s, 0.42 * s, Some(212.0 * s));
            for (i, lbl, px) in [(2, "PARAM EQ", 5.8), (3, "DYNAMICS", 5.8), (4, "SURROUND", 5.8), (5, "BAND", 5.8), (6, "SLOPE", 5.8), (7, "DISPLAY", 5.6), (8, "FLAT", 5.8)] {
                btn_lbl(c, i, lbl, px);
            }
            let (k0, k1, k2) = (l.knobs[0], l.knobs[1], l.knobs[2]);
            c.draw_centered("D.R.C.", k0[0] - dx, k0[1] + k0[2] + 16.0 * s - dy, 6.4 * s, 0.38 * s, None);
            c.draw_centered("EXP   LIN   COMP", k0[0] - dx, k0[1] + k0[2] + 29.0 * s - dy, 4.9 * s, 0.20 * s, Some(92.0 * s));
            c.draw_centered("PEQ LEVEL", k1[0] - dx, k1[1] + k1[2] + 16.0 * s - dy, 6.2 * s, 0.35 * s, None);
            c.draw_centered("-12    0    +12", k1[0] - dx, k1[1] + k1[2] + 29.0 * s - dy, 4.9 * s, 0.20 * s, Some(92.0 * s));
            c.draw_centered("MASTER VOLUME", k2[0] - dx, ry + 122.0 * s - dy, 6.6 * s, 0.48 * s, None);
            btn_lbl(c, 9, "MUTING", 6.4);
            c.draw_centered("SOUNDFIELD PROGRAM", rx + 289.0 * s - dx, ry + 354.0 * s - dy, 6.0 * s, 0.50 * s, None);
            for (i, lbl) in TA_E1000_SF_LABELS.iter().enumerate() { btn_lbl(c, 10 + i, lbl, 6.0); }
            c.draw_centered("INPUT FUNCTION", rx + 757.0 * s - dx, ry + 354.0 * s - dy, 6.0 * s, 0.50 * s, None);
            for (i, lbl) in TA_E1000_INPUT_LABELS.iter().enumerate() { btn_lbl(c, 15 + i, lbl, 6.1); }
        })
    }

    pub fn build_uniform(&self, l: &SonyTaE1000Layout, audio_energy: f32, rad: CavityRadiance4) -> SonyTaE1000Uniform {
        let (em, aq, am, vm) = ([0.220, 0.949, 0.596], [0.329, 0.949, 0.863], [1.000, 0.643, 0.220], [1.000, 0.353, 0.220]);
        let (st, dim) = (&self.state, self.state.dimmer_gain());
        let mut bs = [[0.0_f32; 4]; 22];
        bs[0] = [1.0, em[0], em[1], em[2]];
        bs[1] = [dim, aq[0], aq[1], aq[2]];
        bs[2] = [f32::from(st.peq_on), am[0], am[1], am[2]];
        bs[3] = [f32::from(st.drc_on), aq[0], aq[1], aq[2]];
        bs[4] = [f32::from(st.surr_on), em[0], em[1], em[2]];
        bs[5] = [0.55, am[0], am[1], am[2]];
        bs[6] = [0.35 + 0.2 * st.peq_q_steps[st.selected_band.min(2) as usize] as f32, aq[0], aq[1], aq[2]];
        bs[7] = [if st.vfd_center_mode != 0 { 0.9 } else { 0.3 }, aq[0], aq[1], aq[2]];
        bs[8] = [f32::from(st.drc_step == 0 && st.peq_gains_db.iter().all(|&g| g.abs() < 0.05)), em[0], em[1], em[2]];
        bs[9] = [f32::from(st.muted), vm[0], vm[1], vm[2]];
        for i in 0..5 { let c = if i == 0 { em } else { aq }; bs[10 + i] = [f32::from(st.sf_prog == i as u8), c[0], c[1], c[2]]; }
        for i in 0..7 { bs[15 + i] = [f32::from(st.input_idx == i as u8), am[0], am[1], am[2]]; }
        let mut knobs = l.knobs;
        knobs[0][3] = st.drc_norm(); knobs[1][3] = st.selected_peq_norm(); knobs[2][3] = st.volume_norm.clamp(0.0, 1.0);
        SonyTaE1000Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect, fascia_rect: l.fascia_rect, vfd_bezel_rect: l.vfd_bezel_rect, vfd_rect: l.vfd_rect, bay_rect: l.bay_rect,
            cheek_and_scale: [l.cheek_w, l.seam_w, l.unit_s, l.header_rule_y],
            sony_emblem_rect: l.sony_emblem_rect, es_badge_rect: l.es_badge_rect, model_decal_rect: l.model_decal_rect,
            phones_jack: l.phones_jack, sr_led_info: l.sr_led_info,
            optics_and_hover: [dim, audio_energy.clamp(0.0, 1.0), st.sample_rate_idx as f32, self.hovered_knob as f32],
            hover_and_flags: [self.hovered_btn as f32, f32::from(st.muted), f32::from(st.peq_on), f32::from(st.drc_on)],
            knobs, buttons: l.buttons, btn_states: bs, cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for SonyTaE1000Faceplate {
    fn preset_id(&self) -> &'static str { "hw-ta-e1000" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonyTaE1000Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonyTaE1000Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        SonyTaE1000Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) { (self.state.dimmer_gain(), None) }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) { self.state.apply_tune_params(params); }
    fn clear_hover(&mut self) { self.hovered_btn = -1; self.hovered_knob = -1; }
    fn is_dragging(&self) -> bool { self.drag_knob.is_some() }
    fn on_pointer_up(&mut self) { self.drag_knob = None; }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        self.state.track_sample_rate(ctx.snap.stream_sample_rate_hz);
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_ta_e1000_panel(
                self.state.peq_on, self.state.drc_on, self.state.surr_on, self.state.selected_band,
                self.state.peq_gains_db, self.state.peq_q_steps, self.state.drc_step,
                self.state.vfd_center_mode, self.state.sf_prog, self.state.input_idx,
                self.state.dimmer_gain(), self.state.phosphor_gain, self.state.muted, self.state.volume_norm, is_bare,
            );
        }
        let l = SonyTaE1000Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "peq_on" => self.state.peq_on = value >= 0.5,
            "drc_on" => self.state.drc_on = value >= 0.5,
            "surr_on" => self.state.surr_on = value >= 0.5,
            "selected_band" => self.state.selected_band = value.round().clamp(0.0, 2.0) as u8,
            "peq_low_db" => self.state.peq_gains_db[0] = fin0(value).clamp(-12.0, 12.0),
            "peq_mid_db" => self.state.peq_gains_db[1] = fin0(value).clamp(-12.0, 12.0),
            "peq_high_db" => self.state.peq_gains_db[2] = fin0(value).clamp(-12.0, 12.0),
            "peq_q_step" => self.state.peq_q_steps = [value.round().clamp(0.0, 3.0) as u8; 3],
            "drc_step" => self.state.drc_step = (value.round() as i8).clamp(-9, 9),
            "vfd_center_mode" => self.state.vfd_center_mode = value.round().clamp(0.0, 2.0) as u8,
            "sf_prog" => self.state.cycle_soundfield(value.round().clamp(0.0, 4.0) as u8),
            "input_idx" => self.state.input_idx = value.round().clamp(0.0, 6.0) as u8,
            "dimmer_idx" => self.state.dimmer_idx = value.round().clamp(0.0, 2.0) as u8,
            "muted" => self.state.muted = value >= 0.5,
            "volume_norm" => self.state.volume_norm = fin0(value).clamp(0.0, 1.0),
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = SonyTaE1000Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let (btn, knb, on_vfd) = (l.hit_test_button(x_px, y_px), l.hit_test_knob(x_px, y_px), l.hit_test_vfd(x_px, y_px));
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_knob = knb.map(|i| i as i32).unwrap_or(-1);
        btn.is_some() || knb.is_some() || on_vfd
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonyTaE1000Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 100 + ki) {
                return match ki {
                    0 => {
                        self.state.drc_step = 0;
                        FaceplateInputOutcome {
                            consumed: true,
                            effects: vec![FaceplateHostEffect::ResetCustomParam(1), FaceplateHostEffect::StatusFlash { message: "D.R.C. · LINEAR (0)".into(), duration_sec: 1.2 }],
                        }
                    }
                    1 => {
                        let bi = self.state.selected_band.min(2) as usize;
                        self.state.peq_gains_db[bi] = 0.0;
                        FaceplateInputOutcome::with_flash(format!("PEQ {} · 0.0 dB", TA_E1000_BAND_LABELS[bi]), 1.2)
                    }
                    _ => { self.state.volume_norm = 0.78; FaceplateInputOutcome::with_flash("MASTER VOLUME · -18.0 dB", 1.2) }
                };
            }
            self.drag_knob = Some((ki, match ki { 0 => self.state.drc_norm(), 1 => self.state.selected_peq_norm(), _ => self.state.volume_norm }));
            return FaceplateInputOutcome::consumed();
        }
        if l.hit_test_vfd(x_px, y_px) {
            self.state.vfd_center_mode = (self.state.vfd_center_mode + 1) % 3;
            return FaceplateInputOutcome::with_flash(format!("VFD · {}", TA_E1000_CENTER_LABELS[self.state.vfd_center_mode as usize]), 1.3);
        }
        let Some(bi) = l.hit_test_button(x_px, y_px) else { return FaceplateInputOutcome::default(); };
        let mut effects = Vec::new();
        let msg = match bi {
            0 => "SONY TA-E1000ESD · ON".to_string(),
            1 => {
                self.state.dimmer_idx = (self.state.dimmer_idx + 1) % 3;
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "e1000_dimmer", choice_idx: self.state.dimmer_idx as usize });
                format!("DIMMER · {}%", [100, 72, 48][self.state.dimmer_idx as usize])
            }
            2 => { self.state.peq_on = !self.state.peq_on; format!("PARAMETRIC EQ · {}", if self.state.peq_on { "ON" } else { "OFF" }) }
            3 => { self.state.drc_on = !self.state.drc_on; format!("DYNAMICS · {}", if self.state.drc_on { "ON" } else { "OFF" }) }
            4 => { self.state.surr_on = !self.state.surr_on; format!("SURROUND · {}", if self.state.surr_on { "ON" } else { "OFF" }) }
            5 => { self.state.selected_band = (self.state.selected_band + 1) % 3; format!("EQ BAND · {}", TA_E1000_BAND_LABELS[self.state.selected_band as usize]) }
            6 => {
                let b = self.state.selected_band.min(2) as usize;
                self.state.peq_q_steps[b] = (self.state.peq_q_steps[b] + 1) % 4;
                format!("EQ SLOPE ({}) · Q {:.1}", TA_E1000_BAND_LABELS[b], TA_E1000_Q_VALUES[self.state.peq_q_steps[b] as usize])
            }
            7 => { self.state.vfd_center_mode = (self.state.vfd_center_mode + 1) % 3; format!("DISPLAY · {}", TA_E1000_CENTER_LABELS[self.state.vfd_center_mode as usize]) }
            8 => { self.state.reset_flat(); effects.push(FaceplateHostEffect::ResetCustomParam(1)); "FLAT · PEQ 0 dB & D.R.C. LIN".to_string() }
            9 => {
                self.state.muted = !self.state.muted;
                if self.state.muted { "MUTING · ON".into() } else { format!("VOLUME · {:.1} dB", e1000_volume_norm_to_db(self.state.volume_norm)) }
            }
            10..=14 => { let p = (bi - 10) as u8; self.state.cycle_soundfield(p); format!("SOUNDFIELD · {}", TA_E1000_SF_LABELS[p as usize]) }
            15..=21 => { let idx = (bi - 15) as u8; self.state.input_idx = idx; format!("INPUT · {}", TA_E1000_INPUT_LABELS[idx as usize]) }
            _ => return FaceplateInputOutcome::default(),
        };
        effects.push(FaceplateHostEffect::StatusFlash { message: msg, duration_sec: 1.4 });
        FaceplateInputOutcome { consumed: true, effects }
    }

    fn on_pointer_drag(&mut self, _x_px: f32, _y_px: f32, _dx: f32, dy: f32, _ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let Some((ki, cur)) = self.drag_knob.as_mut() else { return FaceplateInputOutcome::default(); };
        *cur = (*cur - dy / 170.0).clamp(0.0, 1.0);
        match *ki {
            0 => {
                self.state.set_drc_from_norm(*cur);
                FaceplateInputOutcome { consumed: true, effects: vec![FaceplateHostEffect::SetCustomParam { index: 1, norm: self.state.drc_norm() }] }
            }
            1 => { self.state.set_selected_peq_from_norm(*cur); FaceplateInputOutcome::consumed() }
            _ => { self.state.volume_norm = *cur; self.state.muted = false; FaceplateInputOutcome::consumed() }
        }
    }

    fn draw(&self, encoder: &mut wgpu::CommandEncoder, target_view: &wgpu::TextureView, display_view: &wgpu::TextureView, ctx: &FaceplateDrawCtx<'_>) {
        let l = SonyTaE1000Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&self.build_uniform(&l, ctx.audio_energy, ctx.cavity_radiance)));
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_ta_e1000_fp_bg"), layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(display_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(self.silkscreen.view()) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&self.decal_sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.decal_sony.view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&self.decal_es.view) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::TextureView(&self.decal_model.view) },
                wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::Sampler(&self.materials.sampler) },
                wgpu::BindGroupEntry { binding: 9, resource: wgpu::BindingResource::TextureView(&self.materials.santos_rosewood.view) },
                wgpu::BindGroupEntry { binding: 10, resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_ta_e1000_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target_view, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.002, g: 0.002, b: 0.003, a: 1.0 }), store: wgpu::StoreOp::Store },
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

    fn overlaps(a: [f32; 4], b: [f32; 4]) -> bool { a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1] }
    fn rect_aabb(r: [f32; 4]) -> [f32; 4] { [r[0], r[1], r[0] + r[2], r[1] + r[3]] }

    #[test]
    fn ta_e1000_layout_parity_zero_overlap_and_exact_decal_ar() {
        for (vw, vh) in [(1920, 1080), (5120, 1440), (2559, 1440), (5120, 420)] {
            let l = SonyTaE1000Layout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            let e9 = crate::faceplates::faceplate_ta_e9000::TaE9000Layout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            assert_eq!(l.deck_rect, e9.deck_rect, "exact 1120x462 parity at {vw}x{vh}");
            let vfd_b = rect_aabb(l.vfd_bezel_rect);
            for i in 0..22 {
                assert!(!overlaps(l.buttons[i], vfd_b), "{vw}x{vh} btn {i} hits VFD");
                for j in (i + 1)..22 { assert!(!overlaps(l.buttons[i], l.buttons[j]), "{vw}x{vh} btn {i} hits {j}"); }
            }
            for ki in 0..3 {
                let k = l.knobs[ki]; let kb = [k[0] - k[2], k[1] - k[2], k[0] + k[2], k[1] + k[2]];
                assert!(!overlaps(kb, vfd_b), "{vw}x{vh} knob {ki} hits VFD");
                for bi in 0..22 { assert!(!overlaps(kb, l.buttons[bi]), "{vw}x{vh} knob {ki} hits btn {bi}"); }
            }
            assert!(((l.sony_emblem_rect[2] / l.sony_emblem_rect[3]) - SONY_WORDMARK_AR).abs() < 0.02);
            assert!(((l.es_badge_rect[2] / l.es_badge_rect[3]) - SONY_ES_INGOT_AR).abs() < 0.02);
            assert!(((l.model_decal_rect[2] / l.model_decal_rect[3]) - SONY_TA_E1000_SILK_AR).abs() < 0.02);
        }
        assert_eq!(std::mem::size_of::<SonyTaE1000Uniform>() % 16, 0);
    }

    #[test]
    fn ta_e1000_state_drc_peq_soundfield_and_sample_rate() {
        let mut st = SonyTaE1000State::default();
        assert_eq!(st.sf_prog, 0); assert!(!st.surr_on); assert!(st.peq_on && st.drc_on); assert_eq!(st.drc_step, 0);
        st.set_drc_from_norm(1.0); assert_eq!(st.drc_step, 9);
        st.set_drc_from_norm(0.0); assert_eq!(st.drc_step, -9);
        st.selected_band = 2; st.set_selected_peq_from_norm(0.75);
        assert!((st.peq_gains_db[2] - 6.0).abs() < 1e-4);
        st.reset_flat(); assert_eq!(st.drc_step, 0); assert_eq!(st.peq_gains_db, [0.0; 3]);
        st.cycle_soundfield(1); assert!(st.surr_on);
        st.track_sample_rate(44_100); assert_eq!(st.sample_rate_idx, 1);
        st.track_sample_rate(32_000); assert_eq!(st.sample_rate_idx, 0);
        st.track_sample_rate(48_000); assert_eq!(st.sample_rate_idx, 2);
    }
}
