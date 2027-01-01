use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_str_d2020::{
    d2020_volume_norm_to_db, STR_D2020_AM_PRESETS_KHZ, STR_D2020_DIMMER_GAINS,
    STR_D2020_FM_PRESETS_MHZ, STR_D2020_INPUT_LABELS, STR_D2020_MODE_LABELS,
    STR_D2020_SURR_LABELS, STR_D2020_TONE_LABELS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

pub const STR_D2020_DECK_REF_W: f32 = 1120.0;
pub const STR_D2020_DECK_REF_H: f32 = 446.0;
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_STR_D2020_SILK_AR: f32 = 927.0 / 213.0;

const DSP_QUICK_PRESETS: [(&str, [f32; 3], u8, bool); 5] = [
    ("DIRECT FLAT", [0.0, 0.0, 0.0], 0, false),
    ("HALL REF", [2.5, 0.0, 2.0], 1, false),
    ("JAZZ CLUB", [4.0, 1.5, 3.0], 3, false),
    ("STADIUM LIVE", [5.5, -1.5, 4.5], 4, true),
    ("DOLBY SURR", [3.0, 2.0, 2.5], 2, false),
];

/// Interactive panel-local state for the 1990 `Sony STR-D2020` `130W x 2` DSP Receiver.
#[derive(Clone, Copy, Debug)]
pub struct SonyStrD2020State {
    pub vfd_mode: u8,
    pub input_idx: u8,
    pub tuner_is_am: bool,
    pub tuner_preset_idx: u8,
    pub tuner_freq_khz: u32,
    pub dbfb_on: bool,
    pub dbfb_contour_db: f32,
    pub peq_on: bool,
    pub tone_gains_db: [f32; 3],
    pub surr_mode: u8,
    pub speakers_a: bool,
    pub speakers_b: bool,
    pub dimmer_idx: u8,
    pub phosphor_gain: f32,
    pub muted: bool,
    pub volume_norm: f32,
    pub sample_rate_idx: u8,
    pub dsp_preset_idx: u8,
}

impl Default for SonyStrD2020State {
    fn default() -> Self {
        Self {
            vfd_mode: 0,
            input_idx: 0, // OPTICAL cold-boot default
            tuner_is_am: false,
            tuner_preset_idx: 2, // CH 03 -> FM 98.70 MHz
            tuner_freq_khz: (STR_D2020_FM_PRESETS_MHZ[2] * 1000.0).round() as u32,
            dbfb_on: false,
            dbfb_contour_db: 6.0,
            peq_on: true,
            tone_gains_db: [0.0; 3],
            surr_mode: 0, // DIRECT cold-boot default
            speakers_a: true,
            speakers_b: false,
            dimmer_idx: 0,
            phosphor_gain: 1.00,
            muted: false,
            volume_norm: 0.76, // -18.0 dB reference
            sample_rate_idx: 2,
            dsp_preset_idx: 0,
        }
    }
}

impl SonyStrD2020State {
    pub fn dimmer_gain(&self) -> f32 {
        STR_D2020_DIMMER_GAINS[self.dimmer_idx.min(2) as usize]
    }
    pub fn tone_norm(&self, idx: usize) -> f32 {
        (fin0(self.tone_gains_db[idx.min(2)]).clamp(-12.0, 12.0) + 12.0) / 24.0
    }
    pub fn set_tone_from_norm(&mut self, idx: usize, norm: f32) {
        let db = fin0(norm).clamp(0.0, 1.0) * 24.0 - 12.0;
        self.tone_gains_db[idx.min(2)] = ((db * 2.0).round() * 0.5).clamp(-12.0, 12.0);
    }
    pub fn recall_tuner_preset(&mut self, idx: u8) {
        let i = idx.min(9);
        self.tuner_preset_idx = i;
        self.tuner_freq_khz = if self.tuner_is_am {
            STR_D2020_AM_PRESETS_KHZ[i as usize] as u32
        } else {
            (STR_D2020_FM_PRESETS_MHZ[i as usize] * 1000.0).round() as u32
        };
    }
    pub fn toggle_tuner_band(&mut self) {
        self.tuner_is_am = !self.tuner_is_am;
        self.recall_tuner_preset(self.tuner_preset_idx);
    }
    pub fn step_tuner_freq(&mut self, up: bool) {
        if self.tuner_is_am {
            let next = if up { self.tuner_freq_khz.saturating_add(10) } else { self.tuner_freq_khz.saturating_sub(10) };
            self.tuner_freq_khz = next.clamp(530, 1710);
        } else {
            let next = if up { self.tuner_freq_khz.saturating_add(200) } else { self.tuner_freq_khz.saturating_sub(200) };
            self.tuner_freq_khz = next.clamp(87_500, 108_000);
        }
    }
    pub fn recall_dsp_quick_preset(&mut self, idx: u8) -> &'static str {
        let i = idx.min(4);
        let (lbl, gains, surr, dbfb) = DSP_QUICK_PRESETS[i as usize];
        self.dsp_preset_idx = i;
        self.tone_gains_db = gains;
        self.surr_mode = surr;
        self.dbfb_on = dbfb;
        self.peq_on = true;
        lbl
    }
    pub fn track_sample_rate(&mut self, sr_hz: u32) {
        self.sample_rate_idx = if sr_hz == 0 || sr_hz >= 46_000 { 2 } else if sr_hz >= 40_000 { 1 } else { 0 };
    }
    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("d2020_phosphor_gain", PresetParamValue::Float(v)) => self.phosphor_gain = fin0(v).clamp(0.45, 1.65),
                ("d2020_dbfb_contour", PresetParamValue::Float(v)) => self.dbfb_contour_db = fin0(v).clamp(0.0, 12.0),
                ("d2020_dimmer", PresetParamValue::Choice(i)) => self.dimmer_idx = (i as u8).min(2),
                _ => {}
            }
        }
    }
}

/// Pixel-snapped `1120 : 446` monolithic charcoal-aluminum layout for `hw-str-d2020`.
#[derive(Clone, Copy, Debug)]
pub struct SonyStrD2020Layout {
    pub vp_w: f32, pub vp_h: f32, pub top_inset_px: f32, pub is_faceplate_2d: bool,
    pub scale: f32, pub unit_s: f32, pub header_rule_y: f32, pub console_seam_y: f32,
    pub deck_rect: [f32; 4], pub vfd_bezel_rect: [f32; 4], pub vfd_rect: [f32; 4],
    pub sony_emblem_rect: [f32; 4], pub model_decal_rect: [f32; 4],
    pub phones_jack: [f32; 4], pub sr_led_info: [f32; 4],
    /// `[0]=BASS, [1]=MID, [2]=TREBLE, [3]=MASTER VOLUME`.
    pub knobs: [[f32; 4]; 4],
    /// `0=POWER, 1=DIMMER, 2=SPKR A, 3=SPKR B, 4..=13=KEY 1..0, 14=FM/AM, 15=TUN-, 16=TUN+,`
    /// `17=DBFB, 18=SURROUND, 19=PARAMETRIC, 20=DISPLAY, 21=MUTING, 22..=28=7 INPUTS`.
    pub buttons: [[f32; 4]; 29],
}

impl SonyStrD2020Layout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let avail_h = (h - inset).max(160.0);
        if mode == PresentationMode::BareSpectrum {
            return Self {
                vp_w: w, vp_h: h, top_inset_px: 0.0, is_faceplate_2d: false,
                scale: 1.0, unit_s: 1.0, header_rule_y: 0.0, console_seam_y: 0.0,
                deck_rect: [0.0, 0.0, w, h], vfd_bezel_rect: [0.0, 0.0, w, h], vfd_rect: [0.0, 0.0, w, h],
                sony_emblem_rect: [0.0; 4], model_decal_rect: [0.0; 4],
                phones_jack: [0.0; 4], sr_led_info: [0.0; 4],
                knobs: [[0.0; 4]; 4], buttons: [[0.0; 4]; 29],
            };
        }

        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.90).min(avail_h - 28.0).max(115.0);
        let scale = (max_w / STR_D2020_DECK_REF_W).min(max_h / STR_D2020_DECK_REF_H);
        let deck_w = (STR_D2020_DECK_REF_W * scale).round();
        let deck_h = (STR_D2020_DECK_REF_H * scale).round();
        let rx = ((w - deck_w) * 0.5).round();
        let ry = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 14.0);
        let s = deck_w / STR_D2020_DECK_REF_W;

        let header_cy = (ry + 28.0 * s).round();
        let header_rule_y = (ry + 56.0 * s).round();
        let console_seam_y = (ry + 332.0 * s).round();
        let sony_h = (19.0 * s).round().max(6.0);
        let mod_h = (34.0 * s).round().max(8.0);
        let (sony_w, mod_w) = (sony_h * SONY_WORDMARK_AR, mod_h * SONY_STR_D2020_SILK_AR);
        let sony_x = (rx + 26.0 * s).round();
        let mod_x = (rx + deck_w - 26.0 * s - mod_w).round();

        let (bx, by, bw, bh) = ((rx + 108.0 * s).round(), (ry + 70.0 * s).round(), (520.0 * s).round(), (240.0 * s).round());
        let (px, py) = ((8.0 * s).round().max(3.0), (7.0 * s).round().max(3.0));
        let vfd_bezel_rect = [bx, by, bw, bh];
        let vfd_rect = [bx + px, by + py, (bw - 2.0 * px).max(160.0), (bh - 2.0 * py).max(96.0)];

        let btn = |x0: f32, y0: f32, bw_: f32, bh_: f32| {
            let (x, y) = ((rx + x0 * s).round(), (ry + y0 * s).round());
            [x, y, x + (bw_ * s).round().max(10.0), y + (bh_ * s).round().max(8.0)]
        };
        let mut buttons = [[0.0_f32; 4]; 29];
        buttons[0] = btn(24.0, 82.0, 64.0, 28.0);   // POWER
        let sr_led_info = [(rx + 30.0 * s).round(), (ry + 150.0 * s).round(), (ry + 172.0 * s).round(), (ry + 194.0 * s).round()];
        buttons[1] = btn(24.0, 224.0, 64.0, 22.0);  // DIMMER
        buttons[2] = btn(24.0, 258.0, 64.0, 22.0);  // SPKR A
        buttons[3] = btn(24.0, 290.0, 64.0, 22.0);  // SPKR B
        let phones_jack = [(rx + 56.0 * s).round(), (ry + 382.0 * s).round(), (13.5 * s).round().max(5.0), 0.0];

        for i in 0..5 {
            buttons[4 + i] = btn(648.0 + i as f32 * 40.0, 84.0, 34.0, 21.0);   // 1..5
            buttons[9 + i] = btn(648.0 + i as f32 * 40.0, 111.0, 34.0, 21.0);  // 6..0
        }
        buttons[14] = btn(854.0, 84.0, 72.0, 21.0);  // FM / AM
        buttons[15] = btn(854.0, 111.0, 34.0, 21.0); // TUN -
        buttons[16] = btn(892.0, 111.0, 34.0, 21.0); // TUN +
        buttons[17] = btn(648.0, 148.0, 64.0, 22.0); // DBFB
        buttons[18] = btn(718.0, 148.0, 72.0, 22.0); // SURROUND
        buttons[19] = btn(796.0, 148.0, 72.0, 22.0); // PARAMETRIC
        buttons[20] = btn(874.0, 148.0, 52.0, 22.0); // DISPLAY
        buttons[21] = btn(984.0, 282.0, 72.0, 24.0); // MUTING
        for i in 0..7 {
            buttons[22 + i] = btn(122.0 + i as f32 * 139.0, 368.0, 128.0, 28.0);
        }

        let knobs = [
            [(rx + 686.0 * s).round(), (ry + 232.0 * s).round(), (24.0 * s).round().max(9.0), 0.5],
            [(rx + 788.0 * s).round(), (ry + 232.0 * s).round(), (24.0 * s).round().max(9.0), 0.5],
            [(rx + 890.0 * s).round(), (ry + 232.0 * s).round(), (24.0 * s).round().max(9.0), 0.5],
            [(rx + 1020.0 * s).round(), (ry + 188.0 * s).round(), (58.0 * s).round().max(20.0), 0.76],
        ];
        Self {
            vp_w: w, vp_h: h, top_inset_px: inset, is_faceplate_2d: true,
            scale, unit_s: s, header_rule_y, console_seam_y,
            deck_rect: [rx, ry, deck_w, deck_h], vfd_bezel_rect, vfd_rect,
            sony_emblem_rect: [sony_x, (header_cy - sony_h * 0.5).round(), sony_w, sony_h],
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
pub struct SonyStrD2020Uniform {
    pub canvas_and_mode: [f32; 4],
    pub deck_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub seams_and_scale: [f32; 4],
    pub sony_emblem_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub phones_jack: [f32; 4],
    pub sr_led_info: [f32; 4],
    pub optics_and_hover: [f32; 4],
    pub hover_and_flags: [f32; 4],
    pub knobs: [[f32; 4]; 4],
    pub buttons: [[f32; 4]; 29],
    pub btn_states: [[f32; 4]; 29],
    pub cavity_radiance: [[f32; 4]; 4],
}
impl Default for SonyStrD2020Uniform { fn default() -> Self { Self::zeroed() } }

/// Bespoke 2.5D monolithic charcoal-black brushed aluminum faceplate for `hw-str-d2020`.
pub struct SonyStrD2020Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: SonyStrD2020State,
    hovered_btn: i32,
    hovered_knob: i32,
    drag_knob: Option<(usize, f32)>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl SonyStrD2020Faceplate {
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
            label: Some("sonora_str_d2020_fp_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0, visibility: vis, count: None,
                    ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                },
                tex_e(1), smp_e(2), tex_e(3), smp_e(4), tex_e(5), tex_e(6), smp_e(7), tex_e(8),
            ],
        });
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_str_d2020_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/faceplate_str_d2020.wgsl").into()),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!("[WGSL faceplate_str_d2020] {:?} at {:?}: {}", m.message_type, m.location, m.message);
            }
            panic!("WGSL validation failed for faceplate_str_d2020: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_str_d2020_fp_pl"), bind_group_layouts: &[Some(&bgl)], immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_str_d2020_fp_pipeline"), layout: Some(&pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_main"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState {
                module: &shader, entry_point: Some("fs_main"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format: wgpu::TextureFormat::Rgba16Float, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            primitive: wgpu::PrimitiveState::default(), depth_stencil: None,
            multisample: wgpu::MultisampleState::default(), multiview_mask: None, cache: None,
        });
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_str_d2020_fp_uniform"), size: std::mem::size_of::<SonyStrD2020Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_str_d2020_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge, address_mode_v: wgpu::AddressMode::ClampToEdge, ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_str_d2020_model_silk.png");
        Self {
            bgl, pipeline, uniform_buf, sampler, decal_sampler, decal_sony, decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_str_d2020_silk_r8"),
            state: SonyStrD2020State::default(),
            hovered_btn: -1, hovered_knob: -1, drag_knob: None, last_click: None,
        }
    }

    pub fn ensure_deck_silkscreen(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, l: &SonyStrD2020Layout) -> i64 {
        let extra = pack_silk_key((l.vfd_rect[0] - l.deck_rect[0]).round() as i32, (l.console_seam_y - l.deck_rect[1]).round() as i32);
        self.silkscreen.ensure_size(device, queue, l.is_faceplate_2d, l.deck_rect[2], l.deck_rect[3], extra, |c| {
            let (dx, dy, s, rx, ry) = (l.deck_rect[0], l.deck_rect[1], l.unit_s, l.deck_rect[0], l.deck_rect[1]);
            let btn_lbl = |cv: &mut crate::faceplates::DeckSilkscreenCanvas<'_>, i: usize, txt: &str, px: f32, y_off: f32| {
                let b = l.buttons[i];
                let mw = ((b[2] - b[0]) - 4.0 * s.max(1.0)).max(9.0);
                cv.draw_centered(txt, (b[0] + b[2]) * 0.5 - dx, (b[1] + b[3]) * 0.5 + y_off * s - dy, px * s, 0.20 * s, Some(mw));
            };
            c.draw_centered(
                "DIGITAL SIGNAL PROCESSING  \u{00b7}  PULSE D/A CONVERTER  \u{00b7}  130W + 130W",
                rx + 534.0 * s - dx, ry + 28.0 * s - dy, 6.2 * s, 0.45 * s, Some(580.0 * s),
            );
            c.draw_centered("DRLC / POWER", rx + 56.0 * s - dx, ry + 66.0 * s - dy, 4.9 * s, 0.22 * s, Some(68.0 * s));
            btn_lbl(c, 0, "POWER", 7.2, 0.0);
            c.draw_centered("PULSE D/A", rx + 56.0 * s - dx, ry + 129.0 * s - dy, 5.2 * s, 0.34 * s, None);
            for (i, lbl) in ["32kHz", "44.1kHz", "48kHz"].iter().enumerate() {
                c.draw_text(lbl, l.sr_led_info[0] + 10.0 * s - dx, l.sr_led_info[1 + i] - dy, 6.0 * s, 0.16 * s, SilkAlign::Left, Some(48.0 * s));
            }
            btn_lbl(c, 1, "DIMMER", 5.8, 2.5);
            btn_lbl(c, 2, "SPEAKERS A", 5.2, 2.5);
            btn_lbl(c, 3, "SPEAKERS B", 5.2, 2.5);
            c.draw_centered("PHONES", l.phones_jack[0] - dx, l.phones_jack[1] + l.phones_jack[2] + 11.0 * s - dy, 6.0 * s, 0.28 * s, None);

            c.draw_centered("DIRECT QUARTZ TUNING / DSP PRESET", rx + 787.0 * s - dx, ry + 72.0 * s - dy, 5.4 * s, 0.38 * s, Some(274.0 * s));
            for i in 0..10 {
                let lbl = if i == 9 { "0" } else { ["1","2","3","4","5","6","7","8","9"][i] };
                btn_lbl(c, 4 + i, lbl, 6.4, 0.0);
            }
            btn_lbl(c, 14, "FM / AM", 5.6, 2.2);
            btn_lbl(c, 15, "TUN -", 5.2, 0.0);
            btn_lbl(c, 16, "TUN +", 5.2, 0.0);
            btn_lbl(c, 17, "DBFB", 5.8, 2.5);
            btn_lbl(c, 18, "SURROUND", 5.3, 2.5);
            btn_lbl(c, 19, "PARAMETRIC", 4.9, 2.5);
            btn_lbl(c, 20, "DISPLAY", 5.0, 2.5);

            for (ki, (lbl, sub)) in [("BASS", "100Hz"), ("MID", "1.0kHz"), ("TREBLE", "10kHz")].iter().enumerate() {
                let k = l.knobs[ki];
                c.draw_centered(lbl, k[0] - dx, k[1] + k[2] + 16.0 * s - dy, 6.2 * s, 0.34 * s, None);
                c.draw_centered(sub, k[0] - dx, k[1] + k[2] + 28.0 * s - dy, 5.0 * s, 0.20 * s, None);
            }
            c.draw_centered("MASTER VOLUME", l.knobs[3][0] - dx, ry + 114.0 * s - dy, 6.4 * s, 0.44 * s, None);
            btn_lbl(c, 21, "MUTING", 6.1, 2.5);
            c.draw_centered("INPUT FUNCTION SELECTOR", rx + 603.0 * s - dx, ry + 351.0 * s - dy, 5.9 * s, 0.48 * s, None);
            for (i, lbl) in STR_D2020_INPUT_LABELS.iter().enumerate() {
                btn_lbl(c, 22 + i, lbl, 6.2, 2.5);
            }
        })
    }

    pub fn build_uniform(&self, l: &SonyStrD2020Layout, audio_energy: f32, rad: CavityRadiance4) -> SonyStrD2020Uniform {
        let (aq, am, co, em) = ([0.306, 0.949, 0.894], [1.000, 0.690, 0.251], [1.000, 0.365, 0.239], [0.220, 0.949, 0.596]);
        let (st, dim) = (&self.state, self.state.dimmer_gain());
        let mut bs = [[0.0_f32; 4]; 29];
        bs[0] = [1.0, em[0], em[1], em[2]];
        bs[1] = [dim, aq[0], aq[1], aq[2]];
        bs[2] = [f32::from(st.speakers_a), am[0], am[1], am[2]];
        bs[3] = [f32::from(st.speakers_b), am[0], am[1], am[2]];
        let is_tuner = st.input_idx == 3;
        for i in 0..10 {
            let active = if is_tuner { st.tuner_preset_idx == i as u8 } else { i < 5 && st.dsp_preset_idx == i as u8 };
            let c = if is_tuner { aq } else { am };
            bs[4 + i] = [f32::from(active), c[0], c[1], c[2]];
        }
        bs[14] = [f32::from(is_tuner && st.tuner_is_am), am[0], am[1], am[2]];
        bs[15] = [if is_tuner { 0.4 } else { 0.0 }, aq[0], aq[1], aq[2]];
        bs[16] = [if is_tuner { 0.4 } else { 0.0 }, aq[0], aq[1], aq[2]];
        bs[17] = [f32::from(st.dbfb_on), co[0], co[1], co[2]];
        bs[18] = [f32::from(st.surr_mode != 0), aq[0], aq[1], aq[2]];
        bs[19] = [f32::from(st.peq_on), am[0], am[1], am[2]];
        bs[20] = [if st.vfd_mode != 0 { 0.9 } else { 0.3 }, aq[0], aq[1], aq[2]];
        bs[21] = [f32::from(st.muted), co[0], co[1], co[2]];
        for i in 0..7 {
            let c = if i == 3 { aq } else if i == 0 { em } else { am };
            bs[22 + i] = [f32::from(st.input_idx == i as u8), c[0], c[1], c[2]];
        }
        let mut knobs = l.knobs;
        for i in 0..3 { knobs[i][3] = st.tone_norm(i); }
        knobs[3][3] = st.volume_norm.clamp(0.0, 1.0);
        SonyStrD2020Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect, vfd_bezel_rect: l.vfd_bezel_rect, vfd_rect: l.vfd_rect,
            seams_and_scale: [l.header_rule_y, l.console_seam_y, l.unit_s, 0.0],
            sony_emblem_rect: l.sony_emblem_rect, model_decal_rect: l.model_decal_rect,
            phones_jack: l.phones_jack, sr_led_info: l.sr_led_info,
            optics_and_hover: [dim, audio_energy.clamp(0.0, 1.0), st.sample_rate_idx as f32, self.hovered_knob as f32],
            hover_and_flags: [self.hovered_btn as f32, f32::from(st.muted), f32::from(st.dbfb_on), f32::from(st.peq_on)],
            knobs, buttons: l.buttons, btn_states: bs, cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for SonyStrD2020Faceplate {
    fn preset_id(&self) -> &'static str { "hw-str-d2020" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonyStrD2020Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonyStrD2020Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        SonyStrD2020Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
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
            ctrl.sync_str_d2020_panel(
                self.state.vfd_mode, self.state.input_idx, self.state.tuner_is_am,
                self.state.tuner_preset_idx, self.state.tuner_freq_khz,
                self.state.dbfb_on, self.state.dbfb_contour_db, self.state.peq_on,
                self.state.tone_gains_db, self.state.surr_mode,
                self.state.speakers_a, self.state.speakers_b,
                self.state.dimmer_gain(), self.state.phosphor_gain,
                self.state.muted, self.state.volume_norm, is_bare,
            );
        }
        let l = SonyStrD2020Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "vfd_mode" => self.state.vfd_mode = value.round().clamp(0.0, 2.0) as u8,
            "input_idx" => self.state.input_idx = value.round().clamp(0.0, 6.0) as u8,
            "tuner_is_am" => { self.state.tuner_is_am = value >= 0.5; self.state.recall_tuner_preset(self.state.tuner_preset_idx); }
            "tuner_preset_idx" => self.state.recall_tuner_preset(value.round().clamp(0.0, 9.0) as u8),
            "dbfb_on" => self.state.dbfb_on = value >= 0.5,
            "dbfb_contour_db" => self.state.dbfb_contour_db = fin0(value).clamp(0.0, 12.0),
            "peq_on" => self.state.peq_on = value >= 0.5,
            "bass_db" => self.state.tone_gains_db[0] = fin0(value).clamp(-12.0, 12.0),
            "mid_db" => self.state.tone_gains_db[1] = fin0(value).clamp(-12.0, 12.0),
            "treble_db" => self.state.tone_gains_db[2] = fin0(value).clamp(-12.0, 12.0),
            "surr_mode" => self.state.surr_mode = value.round().clamp(0.0, 4.0) as u8,
            "speakers_a" => self.state.speakers_a = value >= 0.5,
            "speakers_b" => self.state.speakers_b = value >= 0.5,
            "dimmer_idx" => self.state.dimmer_idx = value.round().clamp(0.0, 2.0) as u8,
            "muted" => self.state.muted = value >= 0.5,
            "volume_norm" => self.state.volume_norm = fin0(value).clamp(0.0, 1.0),
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = SonyStrD2020Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let (btn, knb, on_vfd) = (l.hit_test_button(x_px, y_px), l.hit_test_knob(x_px, y_px), l.hit_test_vfd(x_px, y_px));
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_knob = knb.map(|i| i as i32).unwrap_or(-1);
        btn.is_some() || knb.is_some() || on_vfd
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonyStrD2020Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 100 + ki) {
                return if ki < 3 {
                    self.state.tone_gains_db[ki] = 0.0;
                    FaceplateInputOutcome::with_flash(format!("{} · 0.0 dB", STR_D2020_TONE_LABELS[ki]), 1.2)
                } else {
                    self.state.volume_norm = 0.76;
                    FaceplateInputOutcome::with_flash("MASTER VOLUME · -18.0 dB", 1.2)
                };
            }
            self.drag_knob = Some((ki, if ki < 3 { self.state.tone_norm(ki) } else { self.state.volume_norm }));
            return FaceplateInputOutcome::consumed();
        }
        if l.hit_test_vfd(x_px, y_px) {
            self.state.vfd_mode = (self.state.vfd_mode + 1) % 3;
            return FaceplateInputOutcome::with_flash(format!("VFD · {}", STR_D2020_MODE_LABELS[self.state.vfd_mode as usize]), 1.3);
        }
        let Some(bi) = l.hit_test_button(x_px, y_px) else { return FaceplateInputOutcome::default(); };
        let mut effects = Vec::new();
        let msg = match bi {
            0 => "SONY STR-D2020 · ON".to_string(),
            1 => {
                self.state.dimmer_idx = (self.state.dimmer_idx + 1) % 3;
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "d2020_dimmer", choice_idx: self.state.dimmer_idx as usize });
                format!("DIMMER · {}%", [100, 72, 48][self.state.dimmer_idx as usize])
            }
            2 => { self.state.speakers_a = !self.state.speakers_a; format!("SPEAKERS A · {}", if self.state.speakers_a { "ON" } else { "OFF" }) }
            3 => { self.state.speakers_b = !self.state.speakers_b; format!("SPEAKERS B · {}", if self.state.speakers_b { "ON" } else { "OFF" }) }
            4..=13 => {
                let k = (bi - 4) as u8;
                if self.state.input_idx == 3 {
                    self.state.recall_tuner_preset(k);
                    if self.state.tuner_is_am {
                        format!("CH {:02} · AM {} kHz", k + 1, self.state.tuner_freq_khz)
                    } else {
                        format!("CH {:02} · FM {:.2} MHz", k + 1, self.state.tuner_freq_khz as f64 / 1000.0)
                    }
                } else if k < 5 {
                    let lbl = self.state.recall_dsp_quick_preset(k);
                    format!("SOUNDFIELD {} · {lbl}", k + 1)
                } else {
                    format!("DIRECT KEY {} (SWITCH TO TUNER)", (k + 1) % 10)
                }
            }
            14 => {
                self.state.input_idx = 3;
                self.state.toggle_tuner_band();
                if self.state.tuner_is_am { format!("TUNER · AM {} kHz", self.state.tuner_freq_khz) } else { format!("TUNER · FM {:.2} MHz", self.state.tuner_freq_khz as f64 / 1000.0) }
            }
            15 | 16 => {
                self.state.input_idx = 3;
                self.state.step_tuner_freq(bi == 16);
                if self.state.tuner_is_am { format!("TUNING · AM {} kHz", self.state.tuner_freq_khz) } else { format!("TUNING · FM {:.2} MHz", self.state.tuner_freq_khz as f64 / 1000.0) }
            }
            17 => { self.state.dbfb_on = !self.state.dbfb_on; format!("DBFB · {}", if self.state.dbfb_on { "ON" } else { "OFF" }) }
            18 => { self.state.surr_mode = (self.state.surr_mode + 1) % 5; format!("SURROUND · {}", STR_D2020_SURR_LABELS[self.state.surr_mode as usize]) }
            19 => { self.state.peq_on = !self.state.peq_on; format!("PARAMETRIC EQ · {}", if self.state.peq_on { "ON" } else { "OFF" }) }
            20 => { self.state.vfd_mode = (self.state.vfd_mode + 1) % 3; format!("DISPLAY · {}", STR_D2020_MODE_LABELS[self.state.vfd_mode as usize]) }
            21 => {
                self.state.muted = !self.state.muted;
                if self.state.muted { "MUTING · ON".into() } else { format!("VOLUME · {:.1} dB", d2020_volume_norm_to_db(self.state.volume_norm)) }
            }
            22..=28 => { let idx = (bi - 22) as u8; self.state.input_idx = idx; format!("INPUT · {}", STR_D2020_INPUT_LABELS[idx as usize]) }
            _ => return FaceplateInputOutcome::default(),
        };
        effects.push(FaceplateHostEffect::StatusFlash { message: msg, duration_sec: 1.4 });
        FaceplateInputOutcome { consumed: true, effects }
    }

    fn on_pointer_drag(&mut self, _x_px: f32, _y_px: f32, _dx: f32, dy: f32, _ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let Some((ki, cur)) = self.drag_knob.as_mut() else { return FaceplateInputOutcome::default(); };
        *cur = (*cur - dy / 170.0).clamp(0.0, 1.0);
        if *ki < 3 { self.state.set_tone_from_norm(*ki, *cur); } else { self.state.volume_norm = *cur; self.state.muted = false; }
        FaceplateInputOutcome::consumed()
    }

    fn draw(&self, encoder: &mut wgpu::CommandEncoder, target_view: &wgpu::TextureView, display_view: &wgpu::TextureView, ctx: &FaceplateDrawCtx<'_>) {
        let l = SonyStrD2020Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&self.build_uniform(&l, ctx.audio_energy, ctx.cavity_radiance)));
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_str_d2020_fp_bg"), layout: &self.bgl,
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
            label: Some("sonora_str_d2020_fp_pass"),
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
    fn str_d2020_layout_zero_overlap_and_exact_decal_ar() {
        for (vw, vh) in [(1920, 1080), (5120, 1440), (2559, 1440), (5120, 420)] {
            let l = SonyStrD2020Layout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            let vfd_b = rect_aabb(l.vfd_bezel_rect);
            let deck_b = rect_aabb(l.deck_rect);
            for i in 0..29 {
                let b = l.buttons[i];
                assert!(b[0] >= deck_b[0] && b[2] <= deck_b[2] && b[1] >= deck_b[1] && b[3] <= deck_b[3], "{vw}x{vh} btn {i} outside deck");
                assert!(!overlaps(b, vfd_b), "{vw}x{vh} btn {i} hits VFD");
                for j in (i + 1)..29 { assert!(!overlaps(b, l.buttons[j]), "{vw}x{vh} btn {i} hits {j}"); }
            }
            for ki in 0..4 {
                let k = l.knobs[ki]; let kb = [k[0] - k[2], k[1] - k[2], k[0] + k[2], k[1] + k[2]];
                assert!(!overlaps(kb, vfd_b), "{vw}x{vh} knob {ki} hits VFD");
                for bi in 0..29 { assert!(!overlaps(kb, l.buttons[bi]), "{vw}x{vh} knob {ki} hits btn {bi}"); }
            }
            assert!(((l.sony_emblem_rect[2] / l.sony_emblem_rect[3]) - SONY_WORDMARK_AR).abs() < 0.02);
            assert!(((l.model_decal_rect[2] / l.model_decal_rect[3]) - SONY_STR_D2020_SILK_AR).abs() < 0.02);
        }
        assert_eq!(std::mem::size_of::<SonyStrD2020Uniform>() % 16, 0);
    }

    #[test]
    fn str_d2020_state_tuner_dbfb_tone_surround_and_sample_rate() {
        let mut st = SonyStrD2020State::default();
        assert_eq!(st.input_idx, 0); assert!(!st.dbfb_on); assert_eq!(st.surr_mode, 0);
        assert_eq!(st.tone_gains_db, [0.0; 3]);
        st.recall_tuner_preset(2); assert_eq!(st.tuner_freq_khz, 98_700);
        st.step_tuner_freq(true); assert_eq!(st.tuner_freq_khz, 98_900);
        st.toggle_tuner_band(); assert!(st.tuner_is_am); assert_eq!(st.tuner_freq_khz, 1010);
        st.step_tuner_freq(false); assert_eq!(st.tuner_freq_khz, 1000);
        st.set_tone_from_norm(0, 0.75); assert!((st.tone_gains_db[0] - 6.0).abs() < 1e-4);
        st.recall_dsp_quick_preset(3); assert!(st.dbfb_on); assert_eq!(st.surr_mode, 4);
        st.track_sample_rate(44_100); assert_eq!(st.sample_rate_idx, 1);
        st.track_sample_rate(32_000); assert_eq!(st.sample_rate_idx, 0);
        st.track_sample_rate(48_000); assert_eq!(st.sample_rate_idx, 2);
    }
}
