use std::f32::consts::TAU;
use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::materials::OpticalMaterialPack;
use crate::faceplates::{
    track_knob_click, BespokeFaceplate, DeckSilkscreenBuffer, FaceplateDrawCtx,
    FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome, FaceplatePrepareCtx, SilkAlign,
};

/// Exact Dual-DIN (`2-DIN`) competition stack proportions (`928 : 400 = 2.32 : 1`).
pub const XRC900_DECK_REF_W: f32 = 928.0;
pub const XRC900_DECK_REF_H: f32 = 400.0;
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_MOBILE_ES_AR: f32 = 815.0 / 310.0;

pub const XRC900_FADER_LABELS: [&str; 10] = [
    "31.5", "63", "125", "250", "500", "1k", "2k", "4k", "8k", "16k",
];

pub const XRC900_PRESETS_DB: [[f32; 10]; 4] = [
    [0.0; 10],                                                // 0: FLAT (cold boot)
    [2.5, 1.5, 0.0, -0.5, 0.0, 0.5, 1.5, 2.0, 2.5, 2.0],      // 1: ES REFERENCE
    [1.0, 2.0, 1.5, 0.5, 1.0, 2.0, 1.5, 1.0, 1.5, 2.5],       // 2: ACOUSTIC STAGE
    [5.5, 4.0, 1.5, -1.0, -0.5, 0.5, 1.5, 2.5, 3.0, 2.0],     // 3: SUB IMPACT
];

const PRESET_NAMES: [&str; 4] = ["FLAT", "ES REFERENCE", "ACOUSTIC STAGE", "SUB IMPACT"];
const DSP_MODE_NAMES: [&str; 3] = ["FIR RTA", "4-WAY XOVER", "SEAT ALIGN"];

/// Interactive panel-local state for `car-sony-xr-c900` (`Sony Mobile ES XR-C900 + XDP-4000X`).
#[derive(Clone, Copy, Debug)]
pub struct SonyXrC900State {
    pub volume_norm: f32,
    pub illum_mode: u8,
    pub dsp_mode: u8,
    pub direct_vol: bool,
    pub preset_idx: u8,
    pub custom_eq: bool,
    pub eq_gains_db: [f32; 10],
    pub reel_phase_rad: f32,
    last_tune_dsp_mode: usize,
    last_tune_illum: usize,
}

impl Default for SonyXrC900State {
    fn default() -> Self {
        Self {
            volume_norm: 0.76, // VOL 38 / 50
            illum_mode: 0,     // 0 = Mobile ES Amber (#FF9E2C)
            dsp_mode: 0,       // 0 = FIR RTA
            direct_vol: false,
            preset_idx: 0,     // 0 = FLAT (0.0 dB across all 10 bands on cold boot)
            custom_eq: false,
            eq_gains_db: [0.0; 10],
            reel_phase_rad: 0.0,
            last_tune_dsp_mode: 0,
            last_tune_illum: 0,
        }
    }
}

impl SonyXrC900State {
    pub fn vol_step(&self) -> u8 {
        (fin0(self.volume_norm).clamp(0.0, 1.0) * 50.0).round() as u8
    }

    pub fn mem_code(&self) -> u8 {
        if self.custom_eq { 4 } else { self.preset_idx.min(3) }
    }

    pub fn memory_label(&self) -> &'static str {
        if self.custom_eq { "CUSTOM" } else { PRESET_NAMES[self.preset_idx.min(3) as usize] }
    }

    pub fn toggle_illum(&mut self) -> u8 {
        self.illum_mode = if self.illum_mode == 0 { 1 } else { 0 };
        self.last_tune_illum = self.illum_mode as usize;
        self.illum_mode
    }

    pub fn cycle_dsp_mode(&mut self) -> u8 {
        self.dsp_mode = (self.dsp_mode + 1) % 3;
        self.last_tune_dsp_mode = self.dsp_mode as usize;
        self.dsp_mode
    }

    pub fn toggle_direct_vol(&mut self) -> bool {
        self.direct_vol = !self.direct_vol;
        self.direct_vol
    }

    pub fn cycle_memory(&mut self) -> u8 {
        self.preset_idx = (self.preset_idx + 1) % 4;
        self.custom_eq = false;
        self.eq_gains_db = XRC900_PRESETS_DB[self.preset_idx as usize];
        self.preset_idx
    }

    pub fn set_fader_db(&mut self, idx: usize, db: f32) {
        if idx < 10 {
            self.eq_gains_db[idx] = fin0(db).clamp(-12.0, 12.0);
            self.custom_eq = true;
        }
    }

    pub fn reset_fader_db(&mut self, idx: usize) {
        if idx < 10 {
            self.eq_gains_db[idx] = 0.0;
            self.custom_eq = true;
        }
    }

    /// Integrates cassette reel phase on CPU ONLY when `rms_lin > 1.0e-4` (Gate C silence lock).
    pub fn step_reel_phase(&mut self, rms_lin: f32, dt_sec: f32) {
        if fin0(rms_lin) > 1.0e-4 {
            let dt = fin0(dt_sec).clamp(0.0, 0.25);
            self.reel_phase_rad = (self.reel_phase_rad + dt * 1.85).rem_euclid(TAU);
        }
    }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("xrc900_dsp_mode", PresetParamValue::Choice(i)) => {
                    let idx = i.min(2);
                    if idx != self.last_tune_dsp_mode {
                        self.last_tune_dsp_mode = idx;
                        self.dsp_mode = idx as u8;
                    }
                }
                ("xrc900_illum", PresetParamValue::Choice(i)) => {
                    let idx = i.min(1);
                    if idx != self.last_tune_illum {
                        self.last_tune_illum = idx;
                        self.illum_mode = idx as u8;
                    }
                }
                _ => {}
            }
        }
    }
}

/// Complete integer-snapped Dual-DIN (`928 : 400 = 2.32 : 1`) layout for `car-sony-xr-c900`.
#[derive(Clone, Copy, Debug)]
pub struct SonyXrC900Layout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub unit_s: f32,
    pub split_y: f32,
    pub deck_rect: [f32; 4],
    pub upper_fascia: [f32; 4],
    pub lower_fascia: [f32; 4],
    pub sony_badge_rect: [f32; 4],
    pub mobile_es_rect: [f32; 4],
    pub win_bezel_rect: [f32; 4],
    pub tape_rect: [f32; 4],
    pub unilink_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub fader_bank_rect: [f32; 4],
    pub knob_vol: [f32; 4],
    pub buttons: [[f32; 4]; 4],
    pub fader_x: [f32; 10],
    pub fader_y_top: f32,
    pub fader_y_bot: f32,
    pub fader_cap_w: f32,
    pub fader_cap_h: f32,
}

impl SonyXrC900Layout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let avail_h = (h - inset).max(160.0);

        if mode == PresentationMode::BareSpectrum {
            return Self {
                vp_w: w, vp_h: h, top_inset_px: 0.0, is_faceplate_2d: false,
                unit_s: 1.0, split_y: 0.0, deck_rect: [0.0, 0.0, w, h],
                upper_fascia: [0.0; 4], lower_fascia: [0.0; 4],
                sony_badge_rect: [0.0; 4], mobile_es_rect: [0.0; 4],
                win_bezel_rect: [0.0; 4], tape_rect: [0.0; 4], unilink_rect: [0.0; 4],
                vfd_bezel_rect: [0.0, 0.0, w, h], vfd_rect: [0.0, 0.0, w, h],
                fader_bank_rect: [0.0; 4], knob_vol: [0.0; 4], buttons: [[0.0; 4]; 4],
                fader_x: [0.0; 10], fader_y_top: 0.0, fader_y_bot: 0.0,
                fader_cap_w: 0.0, fader_cap_h: 0.0,
            };
        }

        let max_w = (w * 0.90).min(w - 28.0).max(220.0);
        let h_frac = if avail_h < 520.0 { 0.84 } else if w / avail_h > 2.6 { 0.61 } else { 0.65 };
        let max_h = (avail_h * h_frac).min(avail_h - 24.0).max(96.0);
        let scale = (max_w / XRC900_DECK_REF_W).min(max_h / XRC900_DECK_REF_H);
        let dw = (XRC900_DECK_REF_W * scale).round();
        let dh = (XRC900_DECK_REF_H * scale).round();
        let dx = ((w - dw) * 0.5).round();
        let dy = (inset + (avail_h - dh) * 0.50).round().max(inset + 10.0);
        let s = dw / XRC900_DECK_REF_W;
        let r = |x: f32, y: f32, rw: f32, rh: f32| -> [f32; 4] {
            [(dx + x * s).round(), (dy + y * s).round(), (rw * s).round(), (rh * s).round()]
        };

        let sony_h = (20.0 * s).round().max(8.0);
        let es_h = (22.0 * s).round().max(9.0);
        let sony_x = (dx + 24.0 * s).round();
        let sony_w = sony_h * SONY_WORDMARK_AR;
        let es_x = (sony_x + sony_w + 14.0 * s).round();
        let mut fader_x = [0.0_f32; 10];
        for (i, slot) in fader_x.iter_mut().enumerate() {
            *slot = (dx + (575.0 + i as f32 * 34.0) * s).round();
        }
        let mk_btn = |x0: f32, y0: f32, x1: f32, y1: f32| -> [f32; 4] {
            [(dx + x0 * s).round(), (dy + y0 * s).round(), (dx + x1 * s).round(), (dy + y1 * s).round()]
        };

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            unit_s: s,
            split_y: (dy + 194.0 * s).round(),
            deck_rect: [dx, dy, dw, dh],
            upper_fascia: r(12.0, 10.0, 904.0, 182.0),
            lower_fascia: r(12.0, 196.0, 904.0, 194.0),
            sony_badge_rect: [sony_x, (dy + 19.0 * s).round(), sony_w, sony_h],
            mobile_es_rect: [es_x, (dy + 18.0 * s).round(), es_h * SONY_MOBILE_ES_AR, es_h],
            win_bezel_rect: r(156.0, 48.0, 576.0, 130.0),
            tape_rect: r(162.0, 54.0, 238.0, 118.0),
            unilink_rect: r(404.0, 54.0, 322.0, 118.0),
            vfd_bezel_rect: r(24.0, 224.0, 492.0, 156.0),
            vfd_rect: [
                (dx + 32.0 * s).round(),
                (dy + 231.0 * s).round(),
                (476.0 * s).round().max(128.0),
                (142.0 * s).round().max(64.0),
            ],
            fader_bank_rect: r(526.0, 224.0, 378.0, 156.0),
            knob_vol: [(dx + 86.0 * s).round(), (dy + 108.0 * s).round(), (36.0 * s).round().max(12.0), 0.76],
            buttons: [
                mk_btn(748.0, 62.0, 822.0, 110.0),  // 0: ILLUM
                mk_btn(830.0, 62.0, 904.0, 110.0),  // 1: DSP MODE
                mk_btn(748.0, 120.0, 822.0, 168.0), // 2: D.VOL
                mk_btn(830.0, 120.0, 904.0, 168.0), // 3: MEM / FLAT
            ],
            fader_x,
            fader_y_top: (dy + 244.0 * s).round(),
            fader_y_bot: (dy + 348.0 * s).round(),
            fader_cap_w: (20.0 * s).round().max(8.0),
            fader_cap_h: (12.0 * s).round().max(6.0),
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.vfd_rect[2].round() as u32).clamp(128, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.vfd_rect[3].round() as u32).clamp(64, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    pub fn fader_db_at_y(&self, py: f32) -> f32 {
        let span = (self.fader_y_bot - self.fader_y_top).max(1.0);
        let t = ((py - self.fader_y_top) / span).clamp(0.0, 1.0);
        let db = 12.0 - 24.0 * t;
        if db.abs() < 0.30 { 0.0 } else { db.clamp(-12.0, 12.0) }
    }

    pub fn hit_test_knob(&self, px: f32, py: f32) -> bool {
        if !self.is_faceplate_2d { return false; }
        let dx = px - self.knob_vol[0];
        let dy = py - self.knob_vol[1];
        let r = self.knob_vol[2] + 6.0 * self.unit_s;
        dx * dx + dy * dy <= r * r
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d { return None; }
        self.buttons.iter().position(|b| px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3])
    }

    pub fn hit_test_vfd(&self, px: f32, py: f32) -> bool {
        if !self.is_faceplate_2d { return false; }
        let v = self.vfd_bezel_rect;
        px >= v[0] && px <= v[0] + v[2] && py >= v[1] && py <= v[1] + v[3]
    }

    pub fn hit_test_fader(&self, px: f32, py: f32, clamped: Option<usize>) -> Option<(usize, f32)> {
        if !self.is_faceplate_2d { return None; }
        if let Some(fi) = clamped {
            return (fi < 10).then(|| (fi, self.fader_db_at_y(py)));
        }
        if py < self.fader_y_top - self.fader_cap_h || py > self.fader_y_bot + self.fader_cap_h {
            return None;
        }
        let half_w = (15.0 * self.unit_s).max(self.fader_cap_w * 0.65);
        self.fader_x.iter().position(|&fx| (px - fx).abs() <= half_w).map(|fi| (fi, self.fader_db_at_y(py)))
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct SonyXrC900Uniform {
    pub canvas_and_mode: [f32; 4],
    pub deck_rect: [f32; 4],
    pub upper_fascia: [f32; 4],
    pub lower_fascia: [f32; 4],
    pub sony_badge_rect: [f32; 4],
    pub mobile_es_rect: [f32; 4],
    pub win_bezel_rect: [f32; 4],
    pub tape_rect: [f32; 4],
    pub unilink_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4],
    pub vfd_rect: [f32; 4],
    pub fader_bank_rect: [f32; 4],
    pub knob_vol: [f32; 4],
    pub optics: [f32; 4],
    pub state_a: [f32; 4],
    pub interact: [f32; 4],
    pub fader_geom: [f32; 4],
    pub fader_x: [[f32; 4]; 3],
    pub fader_db: [[f32; 4]; 3],
    pub buttons: [[f32; 4]; 4],
    pub btn_states: [[f32; 4]; 4],
    pub cavity_radiance: [[f32; 4]; 4],
}

fn fnv1a_silk_key(vol_step: u8, direct_vol: bool, sr_hz: u32, bits: u8, is_float: bool, title: &[u8]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    let mut push = |b: u8| { h ^= b as u64; h = h.wrapping_mul(0x0000_0100_0000_01b3); };
    push(vol_step);
    push(u8::from(direct_vol));
    for b in sr_hz.to_le_bytes() { push(b); }
    push(bits);
    push(u8::from(is_float));
    for &b in title { push(b); }
    h
}

pub struct SonyXrC900Faceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_es: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: SonyXrC900State,
    hovered_btn: i32,
    hovered_knob: i32,
    hovered_fader: i32,
    active_drag_knob: Option<f32>,
    active_drag_fader: Option<usize>,
    last_click: Option<(std::time::Instant, usize)>,
    stream_sr_hz: u32,
    stream_bits: u8,
    stream_is_float: bool,
    now_playing_utf8: [u8; 64],
    now_playing_len: u8,
}

impl SonyXrC900Faceplate {
    pub fn new_with_cache(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        decal_cache: &mut BrandDecalCache,
        materials: &Arc<OpticalMaterialPack>,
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
            label: Some("sonora_xrc900_fp_bgl"),
            entries: &[ubo, tex(1), smp(2), tex(3), smp(4), tex(5), tex(6), smp(7), tex(8), tex(9)],
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_sony_xrc900_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/faceplate_sony_xrc900.wgsl").into()),
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_xrc900_fp_pl"), bind_group_layouts: &[Some(&bgl)], immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_xrc900_fp_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_main"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState {
                module: &shader, entry_point: Some("fs_main"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format: wgpu::TextureFormat::Rgba16Float, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None, multisample: wgpu::MultisampleState::default(), multiview_mask: None, cache: None,
        });
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_xrc900_fp_uniform"),
            size: std::mem::size_of::<SonyXrC900Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_xrc900_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge, address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_es = decal_cache.get_or_load(device, queue, "sony_mobile_es_gold_badge.png");
        Self {
            bgl, pipeline, uniform_buf, sampler, decal_sampler, decal_sony, decal_es,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_xrc900_silk_r8"),
            state: SonyXrC900State::default(),
            hovered_btn: -1, hovered_knob: -1, hovered_fader: -1,
            active_drag_knob: None, active_drag_fader: None, last_click: None,
            stream_sr_hz: 48_000, stream_bits: 24, stream_is_float: false,
            now_playing_utf8: [0; 64], now_playing_len: 0,
        }
    }

    fn ensure_silkscreen(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, l: &SonyXrC900Layout) -> i64 {
        let title_len = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        let title_bytes = &self.now_playing_utf8[..title_len];
        let sr = if self.stream_sr_hz >= 8_000 { self.stream_sr_hz } else { 48_000 };
        let bits = if self.stream_bits > 0 { self.stream_bits } else { 24 };
        let (vol_step, dvol) = (self.state.vol_step(), self.state.direct_vol);
        let key = fnv1a_silk_key(vol_step, dvol, sr, bits, self.stream_is_float, title_bytes);
        let track_str = std::str::from_utf8(title_bytes).ok().map(str::trim).filter(|t| !t.is_empty())
            .map(|t| t.chars().take(28).collect::<String>()).unwrap_or_else(|| "UNI-LINK // OPTICAL PCM".to_string());
        let rate_str = if self.stream_is_float { format!("{:.1}kHz 32F", sr as f64 / 1000.0) } else { format!("{:.1}kHz {bits}-BIT", sr as f64 / 1000.0) };
        let vol_str = if dvol { format!("D.VOL {:02}", vol_step) } else { format!("VOL {:02}", vol_step) };

        self.silkscreen.ensure_size(device, queue, l.is_faceplate_2d, l.deck_rect[2], l.deck_rect[3], key, |c| {
            let (dx, dy, s) = (l.deck_rect[0], l.deck_rect[1], l.unit_s);
            c.draw_text("XR-C900  OPTICAL DIGITAL MASTER  //  COPPER CHASSIS", 904.0 * s, 28.0 * s, 8.2 * s, 0.55 * s, SilkAlign::Right, Some(480.0 * s));
            c.draw_text("PUSH SEL / VOL", l.knob_vol[0] - dx, 170.0 * s, 6.8 * s, 0.42 * s, SilkAlign::Center, Some(120.0 * s));
            c.draw_text("LASER AMORPHOUS HEAD \u{00b7} DOLBY B-C NR", (l.tape_rect[0] + l.tape_rect[2] * 0.5) - dx, (l.tape_rect[1] + l.tape_rect[3] * 0.91) - dy, 5.8 * s, 0.20 * s, SilkAlign::Center, Some((l.tape_rect[2] - 8.0 * s).max(80.0)));
            let (ulx, uly, ulw) = (l.unilink_rect[0] - dx, l.unilink_rect[1] - dy, l.unilink_rect[2]);
            c.draw_text("XDP-4000X FIR LINK", ulx + 74.0 * s, uly + 18.0 * s, 6.2 * s, 0.26 * s, SilkAlign::Center, Some(118.0 * s));
            c.draw_text(&rate_str, ulx + ulw - 12.0 * s, uly + 18.0 * s, 7.6 * s, 0.25 * s, SilkAlign::Right, Some(150.0 * s));
            c.draw_text(&track_str, ulx + 12.0 * s, uly + 58.0 * s, 11.4 * s, 0.35 * s, SilkAlign::Left, Some((ulw - 24.0 * s).max(80.0)));
            c.draw_text(&vol_str, ulx + ulw - 12.0 * s, uly + 90.0 * s, 13.5 * s, 0.50 * s, SilkAlign::Right, Some(140.0 * s));
            c.draw_text("OPTICAL DIGITAL PCM", ulx + 12.0 * s, uly + 90.0 * s, 7.0 * s, 0.32 * s, SilkAlign::Left, Some(160.0 * s));
            for (bi, lbl) in ["ILLUM", "DSP MODE", "D.VOL", "MEM / FLAT"].iter().enumerate() {
                let b = l.buttons[bi];
                c.draw_text(lbl, (b[0] + b[2]) * 0.5 - dx, (b[1] + b[3]) * 0.5 - dy + 5.0 * s, 7.4 * s, 0.28 * s, SilkAlign::Center, Some((b[2] - b[0] - 8.0 * s).max(24.0)));
            }
            c.draw_text("XDP-4000X  DIGITAL SOUND PROCESSOR  //  24-BIT FFT-FIR  \u{00b7}  CS4329 D/A", 28.0 * s, 211.0 * s, 7.8 * s, 0.45 * s, SilkAlign::Left, Some(680.0 * s));
            for (ti, lbl) in ["+12", "+6", "0", "-6", "-12"].iter().enumerate() {
                let ty = l.fader_y_top + (ti as f32 / 4.0) * (l.fader_y_bot - l.fader_y_top) - dy;
                c.draw_text(lbl, (l.fader_bank_rect[0] - dx) + 27.0 * s, ty, 6.4 * s, 0.12 * s, SilkAlign::Right, Some(26.0 * s));
            }
            for (fi, lbl) in XRC900_FADER_LABELS.iter().enumerate() {
                c.draw_text(lbl, l.fader_x[fi] - dx, 368.0 * s, 6.2 * s, 0.12 * s, SilkAlign::Center, Some(30.0 * s));
            }
        })
    }

    fn pack_10(v: &[f32; 10]) -> [[f32; 4]; 3] {
        [[v[0], v[1], v[2], v[3]], [v[4], v[5], v[6], v[7]], [v[8], v[9], 0.0, 0.0]]
    }
}

impl BespokeFaceplate for SonyXrC900Faceplate {
    fn preset_id(&self) -> &'static str { "car-sony-xr-c900" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonyXrC900Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonyXrC900Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        SonyXrC900Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        (1.0, Some(if self.state.illum_mode == 1 { [0.27, 0.94, 0.54] } else { [1.00, 0.62, 0.17] }))
    }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        self.stream_sr_hz = ctx.snap.stream_sample_rate_hz;
        self.stream_bits = ctx.snap.stream_bits_per_sample;
        self.stream_is_float = ctx.snap.stream_is_float;
        self.now_playing_utf8 = ctx.snap.now_playing_utf8;
        self.now_playing_len = ctx.snap.now_playing_len;
        // Compute RMS strictly from PCM / waveform for Gate C silence-locked reel integration
        let mut sq = 0.0_f32;
        for i in 0..512 {
            let l = fin0(ctx.snap.pcm_lr[i][0]).abs().max(fin0(ctx.snap.waveform_512_l[i]).abs());
            let r = fin0(ctx.snap.pcm_lr[i][1]).abs().max(fin0(ctx.snap.waveform_512_r[i]).abs());
            sq += 0.5 * (l * l + r * r);
        }
        self.state.step_reel_phase((sq / 512.0).sqrt(), ctx.dt_sec);
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_sony_xrc900_panel(
                self.state.dsp_mode, self.state.illum_mode, self.state.direct_vol,
                self.state.mem_code(), self.state.vol_step(), self.state.eq_gains_db,
                ctx.mode == PresentationMode::BareSpectrum,
            );
        }
        let l = SonyXrC900Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) { self.state.apply_tune_params(params); }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = SonyXrC900Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let (k, b, f) = (l.hit_test_knob(x_px, y_px), l.hit_test_button(x_px, y_px), l.hit_test_fader(x_px, y_px, None).map(|(i, _)| i));
        self.hovered_knob = if k { 0 } else { -1 };
        self.hovered_btn = b.map(|i| i as i32).unwrap_or(-1);
        self.hovered_fader = f.map(|i| i as i32).unwrap_or(-1);
        k || b.is_some() || f.is_some() || l.hit_test_vfd(x_px, y_px)
    }

    fn clear_hover(&mut self) { self.hovered_btn = -1; self.hovered_knob = -1; self.hovered_fader = -1; }
    fn is_dragging(&self) -> bool { self.active_drag_knob.is_some() || self.active_drag_fader.is_some() }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonyXrC900Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 100) {
                self.state.volume_norm = 0.76;
                return FaceplateInputOutcome::with_flash("VOL 38 (RESET)", 0.85);
            }
            self.active_drag_knob = Some(self.state.volume_norm);
            return FaceplateInputOutcome::consumed();
        }
        if let Some((fi, db)) = l.hit_test_fader(x_px, y_px, None) {
            if track_knob_click(&mut self.last_click, fi) {
                self.state.reset_fader_db(fi);
                return FaceplateInputOutcome::with_flash(format!("EQ {}: 0.0 dB (CUSTOM)", XRC900_FADER_LABELS[fi]), 0.85);
            }
            self.state.set_fader_db(fi, db);
            self.active_drag_fader = Some(fi);
            return FaceplateInputOutcome::with_flash(format!("EQ {}: {db:+.1} dB (CUSTOM)", XRC900_FADER_LABELS[fi]), 0.65);
        }
        if let Some(bi) = l.hit_test_button(x_px, y_px) {
            let effects = match bi {
                0 => {
                    let m = self.state.toggle_illum();
                    vec![
                        FaceplateHostEffect::SyncChoiceParam { param_id: "xrc900_illum", choice_idx: m as usize },
                        FaceplateHostEffect::StatusFlash { message: if m == 1 { "ILLUM: MOBILE ES EMERALD" } else { "ILLUM: MOBILE ES AMBER" }.into(), duration_sec: 0.9 },
                    ]
                }
                1 => {
                    let m = self.state.cycle_dsp_mode();
                    vec![
                        FaceplateHostEffect::SyncChoiceParam { param_id: "xrc900_dsp_mode", choice_idx: m as usize },
                        FaceplateHostEffect::StatusFlash { message: format!("XDP-4000X: {}", DSP_MODE_NAMES[m as usize]), duration_sec: 0.9 },
                    ]
                }
                2 => {
                    let on = self.state.toggle_direct_vol();
                    vec![FaceplateHostEffect::StatusFlash { message: if on { "D.VOL BYPASS ON" } else { "D.VOL BYPASS OFF" }.into(), duration_sec: 0.9 }]
                }
                _ => {
                    let idx = self.state.cycle_memory();
                    vec![FaceplateHostEffect::StatusFlash { message: format!("MEM: {}", PRESET_NAMES[idx as usize]), duration_sec: 0.9 }]
                }
            };
            return FaceplateInputOutcome { consumed: true, effects };
        }
        if l.hit_test_vfd(x_px, y_px) {
            let m = self.state.cycle_dsp_mode();
            return FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam { param_id: "xrc900_dsp_mode", choice_idx: m as usize },
                    FaceplateHostEffect::StatusFlash { message: format!("XDP-4000X: {}", DSP_MODE_NAMES[m as usize]), duration_sec: 0.9 },
                ],
            };
        }
        FaceplateInputOutcome::default()
    }

    fn on_pointer_drag(&mut self, x_px: f32, y_px: f32, dx: f32, dy: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        if let Some(raw) = self.active_drag_knob {
            let next = (raw - dy * 0.006 + dx * 0.002).clamp(0.0, 1.0);
            self.active_drag_knob = Some(next);
            self.state.volume_norm = next;
            return FaceplateInputOutcome::with_flash(format!("VOL {:02}", self.state.vol_step()), 0.65);
        }
        if let Some(fi) = self.active_drag_fader {
            let l = SonyXrC900Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
            if let Some((_, db)) = l.hit_test_fader(x_px, y_px, Some(fi)) {
                self.state.set_fader_db(fi, db);
                return FaceplateInputOutcome::with_flash(format!("EQ {}: {db:+.1} dB (CUSTOM)", XRC900_FADER_LABELS[fi]), 0.65);
            }
        }
        FaceplateInputOutcome::default()
    }

    fn on_pointer_up(&mut self) { self.active_drag_knob = None; self.active_drag_fader = None; }

    fn draw(&self, encoder: &mut wgpu::CommandEncoder, target_view: &wgpu::TextureView, display_view: &wgpu::TextureView, ctx: &FaceplateDrawCtx<'_>) {
        let l = SonyXrC900Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let u = SonyXrC900Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, if l.is_faceplate_2d { 1.0 } else { 0.0 }],
            deck_rect: l.deck_rect, upper_fascia: l.upper_fascia, lower_fascia: l.lower_fascia,
            sony_badge_rect: l.sony_badge_rect, mobile_es_rect: l.mobile_es_rect,
            win_bezel_rect: l.win_bezel_rect, tape_rect: l.tape_rect, unilink_rect: l.unilink_rect,
            vfd_bezel_rect: l.vfd_bezel_rect, vfd_rect: l.vfd_rect, fader_bank_rect: l.fader_bank_rect,
            knob_vol: [l.knob_vol[0], l.knob_vol[1], l.knob_vol[2], self.state.volume_norm],
            optics: [l.unit_s, self.state.reel_phase_rad, fin0(ctx.audio_energy).clamp(0.0, 1.0), l.split_y],
            state_a: [self.state.illum_mode as f32, self.state.dsp_mode as f32, if self.state.direct_vol { 1.0 } else { 0.0 }, self.state.mem_code() as f32],
            interact: [self.hovered_btn as f32, self.hovered_knob as f32, self.hovered_fader as f32, self.active_drag_fader.map(|i| i as f32).unwrap_or(-1.0)],
            fader_geom: [l.fader_y_top, l.fader_y_bot, l.fader_cap_w, l.fader_cap_h],
            fader_x: Self::pack_10(&l.fader_x), fader_db: Self::pack_10(&self.state.eq_gains_db),
            buttons: l.buttons,
            btn_states: [
                [if self.state.illum_mode == 1 { 1.0 } else { 0.45 }, 0.0, 0.0, 0.0],
                [if self.state.dsp_mode > 0 { 1.0 } else { 0.45 }, 0.0, 0.0, 0.0],
                [if self.state.direct_vol { 1.0 } else { 0.0 }, 0.0, 0.0, 0.0],
                [if !self.state.custom_eq && self.state.preset_idx > 0 { 1.0 } else { 0.25 }, 0.0, 0.0, 0.0],
            ],
            cavity_radiance: ctx.cavity_radiance,
        };
        ctx.queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_xrc900_fp_bg"), layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(display_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(self.silkscreen.view()) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&self.decal_sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.decal_sony.view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&self.decal_es.view) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::Sampler(&self.materials.sampler) },
                wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&self.materials.clear_silver_al.view) },
                wgpu::BindGroupEntry { binding: 9, resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_xrc900_fp_pass"),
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

    #[test]
    fn dual_din_layout_preserves_232_aspect_and_fits_all_viewports() {
        for (w, h, inset) in [(1920, 1080, 48.0), (5120, 1440, 48.0), (2559, 1440, 48.0), (5120, 420, 32.0)] {
            let l = SonyXrC900Layout::compute(w, h, inset, PresentationMode::FrontFaceplate2D);
            let ar = l.deck_rect[2] / l.deck_rect[3];
            assert!((ar - 2.32).abs() < 0.04, "viewport {w}x{h} aspect={ar:.3}");
            assert!(l.deck_rect[1] >= inset && l.deck_rect[1] + l.deck_rect[3] <= h as f32);
        }
    }

    #[test]
    fn controls_cycle_faders_clamp_and_reel_locks_in_silence() {
        let mut st = SonyXrC900State::default();
        assert_eq!(st.eq_gains_db, [0.0; 10]);
        assert_eq!(st.toggle_illum(), 1);
        assert_eq!(st.toggle_illum(), 0);
        assert_eq!(st.cycle_dsp_mode(), 1);
        assert_eq!(st.cycle_dsp_mode(), 2);
        assert_eq!(st.cycle_dsp_mode(), 0);
        assert!(st.toggle_direct_vol());
        assert!(!st.toggle_direct_vol());
        for expected_idx in [1, 2, 3, 0] {
            assert_eq!(st.cycle_memory(), expected_idx);
            assert_eq!(st.eq_gains_db, XRC900_PRESETS_DB[expected_idx as usize]);
        }
        st.set_fader_db(0, 99.0);
        assert_eq!(st.eq_gains_db[0], 12.0);
        assert!(st.custom_eq);
        st.set_fader_db(9, -42.0);
        assert_eq!(st.eq_gains_db[9], -12.0);
        st.reset_fader_db(0);
        assert_eq!(st.eq_gains_db[0], 0.0);

        let initial_bits = st.reel_phase_rad.to_bits();
        st.step_reel_phase(0.0, 1.0 / 60.0);
        assert_eq!(st.reel_phase_rad.to_bits(), initial_bits);
        st.step_reel_phase(1.0e-4, 1.0 / 60.0);
        assert_eq!(st.reel_phase_rad.to_bits(), initial_bits);
        st.step_reel_phase(0.25, 1.0 / 60.0);
        assert_ne!(st.reel_phase_rad.to_bits(), initial_bits);
    }

    #[test]
    fn xrc900_wgsl_shaders_avoid_reserved_identifiers() {
        const RESERVED: &[&str] = &["sample", "target", "filter", "mod", "ref", "type", "move", "self", "super", "box", "final", "macro", "match", "override", "priv", "typeof", "unsized", "virtual", "yield", "abstract"];
        for (name, src) in [
            ("faceplate_sony_xrc900.wgsl", include_str!("../shaders/faceplate_sony_xrc900.wgsl")),
            ("vfd_sony_xrc900.wgsl", include_str!("../shaders/vfd_sony_xrc900.wgsl")),
        ] {
            for line in src.lines() {
                let code = line.split("//").next().unwrap_or("").trim();
                for kw in ["let ", "var ", "fn "] {
                    if let Some(rest) = code.strip_prefix(kw) {
                        let ident: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
                        assert!(!RESERVED.contains(&ident.as_str()), "{name}: reserved WGSL id `{ident}`");
                    }
                }
            }
        }
    }
}
