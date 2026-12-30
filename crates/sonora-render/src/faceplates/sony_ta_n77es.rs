use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::PresentationMode;

use crate::displays::vu_ta_n77es::compute_meter_pair_geometry;
use crate::faceplates::decal::{
    create_decal_trilinear_sampler, DecalTexture, SonySharedBrandDecals,
};
use crate::faceplates::FaceplateButtonCommand;

pub const N77_DECK_REF_W: f32 = 1120.0;
pub const N77_DECK_REF_H: f32 = 486.0;

// Native pixel aspect ratios of the 5 Nano-Banana 2K transparent RGBA decals.
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_ES_INGOT_AR: f32 = 667.0 / 418.0;
pub const SONY_SPONTANEOUS_TD_AR: f32 = 1156.0 / 182.0;
pub const SONY_TA_N77ES_SILK_AR: f32 = 941.0 / 158.0;
pub const SONY_GIBRALTAR_PLAQUE_AR: f32 = 1160.0 / 322.0;

pub const N77_BTN_LABELS: [&str; 5] = ["POWER", "METER", "LAMP DIM", "RANGE ×0.1", "PEAK HOLD"];

/// Interactive panel-local state for the bespoke `Sony ES TA-N77ES` power amplifier.
#[derive(Clone, Copy, Debug)]
pub struct SonyTaN77EsState {
    pub meter_lamp_on: bool,
    /// `0` = FULL (`1.0`), `1` = MID (`0.68`), `2` = NIGHT (`0.40`).
    pub lamp_dim_idx: u8,
    pub range_x01: bool,
    pub peak_hold_on: bool,
}

impl Default for SonyTaN77EsState {
    fn default() -> Self {
        Self {
            meter_lamp_on: true,
            lamp_dim_idx: 0,
            range_x01: false,
            peak_hold_on: true,
        }
    }
}

impl SonyTaN77EsState {
    pub fn cycle_lamp_dim(&mut self) -> u8 {
        self.lamp_dim_idx = (self.lamp_dim_idx + 1) % 3;
        self.lamp_dim_idx
    }

    pub fn lamp_dim_gain(&self) -> f32 {
        match self.lamp_dim_idx {
            1 => 0.68,
            2 => 0.40,
            _ => 1.0,
        }
    }
}

/// Complete pixel-snapped `1120 : 486` orthographic layout for `hw-ta-n77`.
#[derive(Clone, Copy, Debug)]
pub struct SonyTaN77EsLayout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub cheek_w: f32,
    pub seam_w: f32,
    pub header_rule_y: f32,
    pub meters_rect: [f32; 4],
    pub left_meter_rect: [f32; 4],
    pub right_meter_rect: [f32; 4],
    pub sony_emblem_rect: [f32; 4],
    pub es_badge_rect: [f32; 4],
    pub spontaneous_td_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub gibraltar_plaque_rect: [f32; 4],
    /// `[0] = ATTENUATOR L`, `[1] = ATTENUATOR R`
    pub knobs: [[f32; 4]; 2],
    /// `0 = POWER`, `1 = METER`, `2 = LAMP DIM`, `3 = RANGE ×0.1`, `4 = PEAK HOLD`
    pub buttons: [[f32; 4]; 5],
}

impl SonyTaN77EsLayout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let avail_h = (h - inset).max(160.0);

        if mode == PresentationMode::BareSpectrum {
            let geom = compute_meter_pair_geometry(w as u32, h as u32, true);
            return Self {
                vp_w: w,
                vp_h: h,
                top_inset_px: 0.0,
                is_faceplate_2d: false,
                scale: 1.0,
                unit_s: 1.0,
                deck_rect: [0.0, 0.0, w, h],
                fascia_rect: [0.0, 0.0, w, h],
                cheek_w: 0.0,
                seam_w: 0.0,
                header_rule_y: 0.0,
                meters_rect: [0.0, 0.0, w, h],
                left_meter_rect: geom.left_win,
                right_meter_rect: geom.right_win,
                sony_emblem_rect: [0.0; 4],
                es_badge_rect: [0.0; 4],
                spontaneous_td_rect: [0.0; 4],
                model_decal_rect: [0.0; 4],
                gibraltar_plaque_rect: [0.0; 4],
                knobs: [[0.0; 4]; 2],
                buttons: [[0.0; 4]; 5],
            };
        }

        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.90).min(avail_h - 28.0).max(120.0);
        let scale = (max_w / N77_DECK_REF_W).min(max_h / N77_DECK_REF_H);
        let deck_w = (N77_DECK_REF_W * scale).round();
        let deck_h = (N77_DECK_REF_H * scale).round();
        let deck_x = ((w - deck_w) * 0.5).round();
        let deck_y = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 14.0);

        let cheek_w = (deck_w * 0.026).round().max(6.0);
        let seam_w = (2.0 * scale.clamp(0.75, 2.5)).round().max(2.0);
        let rx = (deck_x + cheek_w + seam_w).round();
        let rw = (deck_w - 2.0 * (cheek_w + seam_w)).max(200.0).round();
        let proud_y = (1.5 * scale).round().max(1.0);
        let ry = (deck_y + proud_y).round();
        let rh = (deck_h - 2.0 * proud_y).max(100.0).round();

        let s = rw / 1060.0;
        let header_cy = (ry + 0.050 * rh).round();
        let header_rule_y = (ry + 0.095 * rh).round();

        // Massive twin panoramic incandescent wattmeter window
        let mx = (rx + 0.028 * rw).round();
        let my = (ry + 0.118 * rh).round();
        let mw = (0.944 * rw).round();
        let mh = (0.615 * rh).round();
        let mgeom = compute_meter_pair_geometry(mw as u32, mh as u32, false);
        let left_meter_rect = [
            mx + mgeom.left_win[0],
            my + mgeom.left_win[1],
            mgeom.left_win[2],
            mgeom.left_win[3],
        ];
        let right_meter_rect = [
            mx + mgeom.right_win[0],
            my + mgeom.right_win[1],
            mgeom.right_win[2],
            mgeom.right_win[3],
        ];

        // Upper-left header branding decals (exact native AR, integer-snapped origin/height)
        let sony_h = (19.5 * s).round().max(6.0);
        let sony_w = sony_h * SONY_WORDMARK_AR;
        let sony_x = (mx - sony_w * (12.0 / 1537.0)).round();
        let sony_y = (header_cy - sony_h * 0.5).round();

        let es_h = (22.5 * s).round().max(7.0);
        let es_w = es_h * SONY_ES_INGOT_AR;
        let es_x = (sony_x + sony_w + 10.5 * s).round();
        let es_y = (header_cy - es_h * 0.5).round();

        let std_h = (18.5 * s).round().max(6.0);
        let std_w = std_h * SONY_SPONTANEOUS_TD_AR;
        let std_x = (es_x + es_w + 12.0 * s).round();
        let std_y = (header_cy - std_h * 0.5).round();

        // Upper-right two-line model silkscreen
        let mod_h = (23.0 * s).round().max(7.0);
        let mod_w = mod_h * SONY_TA_N77ES_SILK_AR;
        let mod_x = (mx + mw - mod_w * (1.0 - 10.0 / 941.0)).round();
        let mod_y = (header_cy - mod_h * 0.5).round();

        // Lower fascia band hosting left switch bank, center Gibraltar plaque, right twin attenuators
        let band_y = (my + mh + 0.028 * rh).round();
        let band_h = ((ry + rh - 0.022 * rh) - band_y).round().max(36.0);
        let band_cy = (band_y + band_h * 0.52).round();

        let pwr_h = (28.0 * s).clamp(11.0, band_h * 0.42).round();
        let pwr_w = (54.0 * s).round().max(24.0);
        let pwr_x0 = (mx + 6.0 * s).round();
        let pwr_y0 = (band_cy - pwr_h * 0.5 + 3.0 * s).round();

        let btn_h = (24.0 * s).clamp(10.0, band_h * 0.36).round();
        let btn_w = (58.0 * s).round().max(24.0);
        let btn_gap = (7.0 * s).round().max(2.0);
        let btn_y0 = (band_cy - btn_h * 0.5 + 3.0 * s).round();
        let bank_x0 = (pwr_x0 + pwr_w + 18.0 * s).round();

        let mut buttons = [[0.0_f32; 4]; 5];
        buttons[0] = [pwr_x0, pwr_y0, pwr_x0 + pwr_w, pwr_y0 + pwr_h];
        for i in 0..4 {
            let x0 = bank_x0 + i as f32 * (btn_w + btn_gap);
            buttons[1 + i] = [x0, btn_y0, x0 + btn_w, btn_y0 + btn_h];
        }
        let bank_end_x = buttons[4][2];

        // Right twin machined spun-aluminum input attenuator knobs
        let knob_r = (26.0 * s).clamp(10.0, band_h * 0.34).round();
        let knob_cy = (band_cy - 5.0 * s).round();
        let knob_r_cx = (mx + mw - 56.0 * s).round();
        let knob_l_cx = (knob_r_cx - 118.0 * s).round();
        let knobs = [
            [knob_l_cx, knob_cy, knob_r, 0.86],
            [knob_r_cx, knob_cy, knob_r, 0.86],
        ];
        let att_left_edge = knob_l_cx - knob_r - 18.0 * s;

        // Lower-center cast 24k brushed-gold & bronze GIBRALTAR CHASSIS plaque
        let gib_h = (64.0 * s).clamp(20.0, band_h * 0.74).round();
        let gib_w = gib_h * SONY_GIBRALTAR_PLAQUE_AR;
        let center_x = ((bank_end_x + att_left_edge) * 0.5).round();
        let gib_x = (center_x - gib_w * 0.5).round();
        let gib_y = (band_y + (band_h - gib_h) * 0.5).round();

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            scale,
            unit_s: s,
            deck_rect: [deck_x, deck_y, deck_w, deck_h],
            fascia_rect: [rx, ry, rw, rh],
            cheek_w,
            seam_w,
            header_rule_y,
            meters_rect: [mx, my, mw, mh],
            left_meter_rect,
            right_meter_rect,
            sony_emblem_rect: [sony_x, sony_y, sony_w, sony_h],
            es_badge_rect: [es_x, es_y, es_w, es_h],
            spontaneous_td_rect: [std_x, std_y, std_w, std_h],
            model_decal_rect: [mod_x, mod_y, mod_w, mod_h],
            gibraltar_plaque_rect: [gib_x, gib_y, gib_w, gib_h],
            knobs,
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.meters_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.meters_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    /// Maps knob hit-test index to `sonora-app` custom parameter slots:
    /// `0` = ATTENUATOR L (`params[0]`), `1` = ATTENUATOR R (`params[1]`).
    pub fn hit_test_knob(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        for (i, k) in self.knobs.iter().enumerate() {
            let dx = px - k[0];
            let dy = py - k[1];
            let hit_r = k[2] + 9.0 * self.unit_s.max(0.7);
            if dx * dx + dy * dy <= hit_r * hit_r {
                return Some(i);
            }
        }
        None
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<(usize, FaceplateButtonCommand)> {
        if !self.is_faceplate_2d {
            return None;
        }
        for (i, b) in self.buttons.iter().enumerate() {
            if px >= b[0] && px <= b[2] && py >= b[1] - 10.0 * self.unit_s && py <= b[3] + 3.0 {
                let cmd = match i {
                    0 => FaceplateButtonCommand::N77PowerStatus,
                    1 => FaceplateButtonCommand::ToggleN77MeterLamp,
                    2 => FaceplateButtonCommand::CycleN77LampDim,
                    3 => FaceplateButtonCommand::ToggleN77RangeX01,
                    4 => FaceplateButtonCommand::ToggleN77PeakHold,
                    _ => return None,
                };
                return Some((i, cmd));
            }
        }
        None
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SonyTaN77EsUniform {
    pub canvas_and_mode: [f32; 4],
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub meters_rect: [f32; 4],
    pub cheek_and_scale: [f32; 4],
    pub sony_emblem_rect: [f32; 4],
    pub es_badge_rect: [f32; 4],
    pub spontaneous_td_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub gibraltar_plaque_rect: [f32; 4],
    pub optics_and_hover: [f32; 4],
    pub hover_btn_and_audio: [f32; 4],
    pub knobs: [[f32; 4]; 2],
    pub buttons: [[f32; 4]; 5],
    pub btn_states: [[f32; 4]; 5],
}

impl Default for SonyTaN77EsUniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

fn load_first_font(candidates: &[&str]) -> Option<fontdue::Font> {
    for p in candidates {
        if let Ok(bytes) = std::fs::read(p) {
            if let Ok(f) = fontdue::Font::from_bytes(bytes, fontdue::FontSettings::default()) {
                return Some(f);
            }
        }
    }
    None
}

fn load_sans_bold() -> Option<fontdue::Font> {
    load_first_font(&[
        "C:\\Windows\\Fonts\\seguisb.ttf",
        "C:\\Windows\\Fonts\\segoeuib.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
        "C:\\Windows\\Fonts\\arialbd.ttf",
        "C:\\Windows\\Fonts\\arial.ttf",
    ])
}

fn stamp_infinity_canvas(
    pixels: &mut [u8],
    cw: usize,
    ch: usize,
    pen_x: f32,
    cy: f32,
    px_size: f32,
) -> f32 {
    let r = (px_size * 0.24).max(2.0);
    let sep = r * 1.02;
    let stroke = (px_size * 0.11).max(0.95);
    let w = (sep * 2.0 + r * 2.0 + stroke + 2.0).ceil();
    let cx = pen_x + w * 0.5;
    let x0 = (cx - w * 0.5 - 1.0).floor().max(0.0) as usize;
    let x1 = (cx + w * 0.5 + 1.0).ceil().min(cw as f32) as usize;
    let y0 = (cy - r - stroke - 1.0).floor().max(0.0) as usize;
    let y1 = (cy + r + stroke + 1.0).ceil().min(ch as f32) as usize;
    for ry in y0..y1 {
        let dy = ry as f32 + 0.5 - cy;
        let row = ry * cw;
        for rx in x0..x1 {
            let fx = rx as f32 + 0.5 - cx;
            let d1 = ((fx + sep) * (fx + sep) + dy * dy).sqrt() - r;
            let d2 = ((fx - sep) * (fx - sep) + dy * dy).sqrt() - r;
            let d = d1.abs().min(d2.abs()) - stroke * 0.5;
            let cov = (1.0 - ((d + 0.5) / 1.0).clamp(0.0, 1.0)).clamp(0.0, 1.0);
            let u8c = (cov * 255.0).round() as u8;
            if u8c > pixels[row + rx] {
                pixels[row + rx] = u8c;
            }
        }
    }
    w
}

fn measure_label_width(
    text: &str,
    font: Option<&fontdue::Font>,
    px_size: f32,
    tracking_px: f32,
) -> f32 {
    if let Some(f) = font {
        let mut w = 0.0_f32;
        for ch in text.chars() {
            if ch == '∞' && f.lookup_glyph_index(ch) == 0 {
                let r = (px_size * 0.24).max(2.0);
                let stroke = (px_size * 0.11).max(0.95);
                w += (r * 4.04 + stroke + 2.0).ceil() + tracking_px;
            } else {
                w += f.metrics(ch, px_size).advance_width + tracking_px;
            }
        }
        (w - tracking_px).max(0.0)
    } else {
        let ch_w = (px_size * 0.56).round().max(4.0);
        text.chars().count() as f32 * (ch_w + 2.0)
    }
}

#[allow(clippy::too_many_arguments)]
fn rasterize_centered_on_deck(
    pixels: &mut [u8],
    cw: usize,
    ch: usize,
    text: &str,
    font: Option<&fontdue::Font>,
    cx_px: f32,
    cy_px: f32,
    px_size: f32,
    tracking_px: f32,
    max_width_px: Option<f32>,
) {
    let mut size = px_size.round().max(6.5);
    let mut track = tracking_px;
    if let Some(max_w) = max_width_px {
        let measured = measure_label_width(text, font, size, track);
        if measured > max_w && measured > 1.0 {
            let shrink = (max_w / measured).clamp(0.55, 1.0);
            size = (size * shrink).floor().max(6.0);
            track *= shrink;
        }
    }
    let total_w = measure_label_width(text, font, size, track);
    let start_x = (cx_px - total_w * 0.5).round();

    if let Some(f) = font {
        let (ascent, descent) = f
            .horizontal_line_metrics(size)
            .map(|m| (m.ascent, m.descent))
            .unwrap_or((size * 0.78, -size * 0.22));
        let baseline_y = (cy_px + (ascent + descent) * 0.5).round();

        let mut pen_x = start_x;
        for ch_c in text.chars() {
            if ch_c == '∞' && f.lookup_glyph_index(ch_c) == 0 {
                pen_x += stamp_infinity_canvas(pixels, cw, ch, pen_x, cy_px.round(), size) + track;
                continue;
            }
            let (metrics, bitmap) = f.rasterize(ch_c, size);
            let gx0 = (pen_x + metrics.xmin as f32).round() as i32;
            let gy0 = (baseline_y - metrics.ymin as f32 - metrics.height as f32).round() as i32;
            for by in 0..metrics.height {
                let dst_y = gy0 + by as i32;
                if dst_y < 0 || dst_y >= ch as i32 {
                    continue;
                }
                let row_off = dst_y as usize * cw;
                for bx in 0..metrics.width {
                    let dst_x = gx0 + bx as i32;
                    if dst_x < 0 || dst_x >= cw as i32 {
                        continue;
                    }
                    let cov = bitmap[by * metrics.width + bx];
                    let idx = row_off + dst_x as usize;
                    if cov > pixels[idx] {
                        pixels[idx] = cov;
                    }
                }
            }
            pen_x += metrics.advance_width + track;
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct N77SilkCacheKey {
    deck_w: u32,
    deck_h: u32,
    fascia_rel_x: i32,
    fascia_rel_y: i32,
    fascia_w: u32,
    fascia_h: u32,
}

fn create_silk_tex(device: &wgpu::Device, w: u32, h: u32) -> (wgpu::Texture, wgpu::TextureView) {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("sonora_ta_n77es_silk_deck_1to1"),
        size: wgpu::Extent3d {
            width: w.max(1),
            height: h.max(1),
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::R8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view)
}

/// Dedicated static GPU compositor for `hw-ta-n77` (`Sony ES TA-N77ES`).
/// Reuses shared `SONY` and `ES` GPU decal textures via `SonySharedBrandDecals`.
pub struct SonyTaN77EsFaceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_es: Arc<DecalTexture>,
    decal_std: DecalTexture,
    decal_model: DecalTexture,
    decal_gibraltar: DecalTexture,
    sans_font: Option<fontdue::Font>,
    silk_tex: wgpu::Texture,
    silk_view: wgpu::TextureView,
    silk_w: u32,
    silk_h: u32,
    silk_pixels: Vec<u8>,
    silk_cache_key: Option<N77SilkCacheKey>,
    silk_vram_bytes: u64,
}

impl SonyTaN77EsFaceplate {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
        let shared = SonySharedBrandDecals::new(device, queue);
        Self::new_with_shared(device, queue, shared)
    }

    pub fn new_with_shared(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        shared: SonySharedBrandDecals,
    ) -> Self {
        let tex_entry = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_ta_n77es_fp_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                tex_entry(1), // t_disp (live twin incandescent wattmeters)
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(3), // t_silk (1:1 deck-space control silkscreen)
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(5), // t_decal_sony (shared)
                tex_entry(6), // t_decal_es (shared)
                tex_entry(7), // t_decal_std (SPONTANEOUS TWIN DRIVE)
                tex_entry(8), // t_decal_model (TA-N77ES)
                tex_entry(9), // t_decal_gibraltar (GIBRALTAR CHASSIS plaque)
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_sony_ta_n77es_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_sony_ta_n77es.wgsl").into(),
            ),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_ta_n77es_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_ta_n77es_fp_pipeline"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Rgba16Float,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });

        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_ta_n77es_fp_uniform"),
            size: std::mem::size_of::<SonyTaN77EsUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_ta_n77es_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);

        // Reuse shared SONY/ES textures; load only the 3 TA-N77ES-specific decals (do NOT load SEQ-711).
        let decal_sony = shared.sony_wordmark;
        let decal_es = shared.es_ingot;
        let decal_std =
            DecalTexture::from_branding_file(device, queue, "sony_spontaneous_twin_drive.png");
        let decal_model =
            DecalTexture::from_branding_file(device, queue, "sony_ta_n77es_model_silk.png");
        let decal_gibraltar =
            DecalTexture::from_branding_file(device, queue, "sony_gibraltar_chassis_plaque.png");

        let (silk_tex, silk_view) = create_silk_tex(device, 1, 1);

        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_sony,
            decal_es,
            decal_std,
            decal_model,
            decal_gibraltar,
            sans_font: load_sans_bold(),
            silk_tex,
            silk_view,
            silk_w: 1,
            silk_h: 1,
            silk_pixels: Vec::new(),
            silk_cache_key: None,
            silk_vram_bytes: 0,
        }
    }

    pub fn silk_dimensions(&self) -> (u32, u32) {
        (self.silk_w, self.silk_h)
    }

    pub fn release_silkscreen(&mut self, device: &wgpu::Device) -> i64 {
        if self.silk_w == 1 && self.silk_h == 1 && self.silk_vram_bytes == 0 {
            return 0;
        }
        let old = self.silk_vram_bytes as i64;
        let (tex, view) = create_silk_tex(device, 1, 1);
        self.silk_tex = tex;
        self.silk_view = view;
        self.silk_w = 1;
        self.silk_h = 1;
        self.silk_pixels.clear();
        self.silk_pixels.shrink_to_fit();
        self.silk_cache_key = None;
        self.silk_vram_bytes = 0;
        -old
    }

    pub fn ensure_deck_silkscreen(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        layout: &SonyTaN77EsLayout,
    ) -> i64 {
        if !layout.is_faceplate_2d {
            return self.release_silkscreen(device);
        }
        let dw = (layout.deck_rect[2].round() as u32).clamp(1, crate::quality::MAX_RENDER_WIDTH_PX);
        let dh = (layout.deck_rect[3].round() as u32).clamp(1, crate::quality::MAX_RENDER_HEIGHT_PX);
        let key = N77SilkCacheKey {
            deck_w: dw,
            deck_h: dh,
            fascia_rel_x: (layout.fascia_rect[0] - layout.deck_rect[0]).round() as i32,
            fascia_rel_y: (layout.fascia_rect[1] - layout.deck_rect[1]).round() as i32,
            fascia_w: layout.fascia_rect[2].round() as u32,
            fascia_h: layout.fascia_rect[3].round() as u32,
        };
        if self.silk_cache_key == Some(key) {
            return 0;
        }

        let old_bytes = self.silk_vram_bytes as i64;
        if self.silk_w != dw || self.silk_h != dh {
            let (tex, view) = create_silk_tex(device, dw, dh);
            self.silk_tex = tex;
            self.silk_view = view;
            self.silk_w = dw;
            self.silk_h = dh;
        }
        let cw = dw as usize;
        let ch = dh as usize;
        self.silk_pixels.resize(cw * ch, 0);
        self.silk_pixels.fill(0);

        let dx = layout.deck_rect[0];
        let dy = layout.deck_rect[1];
        let s = layout.unit_s;
        let sans = self.sans_font.as_ref();

        // 5 Tactile Switch labels centered inside caps
        for (i, label) in N77_BTN_LABELS.iter().enumerate() {
            let b = layout.buttons[i];
            let max_bw = ((b[2] - b[0]) - 5.0 * s.max(1.0)).max(12.0);
            let px_sz = if i == 0 { 8.0 * s } else { 7.4 * s };
            rasterize_centered_on_deck(
                &mut self.silk_pixels,
                cw,
                ch,
                label,
                sans,
                (b[0] + b[2]) * 0.5 - dx,
                (b[1] + b[3]) * 0.5 - dy,
                px_sz,
                0.28 * s,
                Some(max_bw),
            );
        }

        // Twin INPUT LEVEL / ATTENUATOR L & R labels + -∞ / 0dB skirt markings
        let kl = layout.knobs[0];
        let kr = layout.knobs[1];
        let mid_k_x = (kl[0] + kr[0]) * 0.5;
        rasterize_centered_on_deck(
            &mut self.silk_pixels,
            cw,
            ch,
            "INPUT LEVEL",
            sans,
            mid_k_x - dx,
            kl[1] - kl[2] - 11.5 * s - dy,
            7.8 * s,
            0.65 * s,
            None,
        );
        let start_a = -1.25 * std::f32::consts::PI;
        let end_a = 0.25 * std::f32::consts::PI;
        for (ki, lbl) in ["ATTENUATOR L", "ATTENUATOR R"].iter().enumerate() {
            let k = layout.knobs[ki];
            rasterize_centered_on_deck(
                &mut self.silk_pixels,
                cw,
                ch,
                lbl,
                sans,
                k[0] - dx,
                k[1] + k[2] + 14.5 * s - dy,
                7.6 * s,
                0.40 * s,
                None,
            );
            let mark_r = k[2] + 13.5 * s;
            rasterize_centered_on_deck(
                &mut self.silk_pixels,
                cw,
                ch,
                "-∞",
                sans,
                k[0] + start_a.cos() * mark_r - dx,
                k[1] + start_a.sin() * mark_r + 1.0 * s - dy,
                8.2 * s,
                0.2 * s,
                None,
            );
            rasterize_centered_on_deck(
                &mut self.silk_pixels,
                cw,
                ch,
                "0dB",
                sans,
                k[0] + end_a.cos() * (mark_r + 2.0 * s) - dx,
                k[1] + end_a.sin() * (mark_r + 2.0 * s) + 1.0 * s - dy,
                7.2 * s,
                0.15 * s,
                None,
            );
        }

        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.silk_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &self.silk_pixels,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(dw),
                rows_per_image: Some(dh),
            },
            wgpu::Extent3d {
                width: dw,
                height: dh,
                depth_or_array_layers: 1,
            },
        );

        self.silk_cache_key = Some(key);
        let new_bytes = (cw as u64) * (ch as u64);
        self.silk_vram_bytes = new_bytes;
        new_bytes as i64 - old_bytes
    }

    #[allow(clippy::too_many_arguments)]
    pub fn build_uniform(
        &self,
        layout: &SonyTaN77EsLayout,
        state: &SonyTaN77EsState,
        custom_params: [f32; 3],
        audio_energy: f32,
        hovered_knob: i32,
        hovered_btn: i32,
    ) -> SonyTaN77EsUniform {
        let emerald = [0.220, 0.949, 0.596];
        let amber = [1.00, 0.62, 0.20];

        let dim_g = state.lamp_dim_gain();
        let lamp_trim = custom_params[2].clamp(0.45, 1.12);
        let btn_states = [
            [1.0, emerald[0], emerald[1], emerald[2]],
            [if state.meter_lamp_on { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]],
            [dim_g, amber[0], amber[1], amber[2]],
            [if state.range_x01 { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]],
            [if state.peak_hold_on { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]],
        ];

        let mut knobs = layout.knobs;
        knobs[0][3] = custom_params[0].clamp(0.0, 1.0);
        knobs[1][3] = custom_params[1].clamp(0.0, 1.0);

        let lamp_spill = if state.meter_lamp_on {
            (0.42 + 0.58 * audio_energy.clamp(0.0, 1.0)) * dim_g * lamp_trim
        } else {
            0.0
        };

        SonyTaN77EsUniform {
            canvas_and_mode: [
                layout.vp_w,
                layout.vp_h,
                layout.top_inset_px,
                if layout.is_faceplate_2d { 1.0 } else { 0.0 },
            ],
            deck_rect: layout.deck_rect,
            fascia_rect: layout.fascia_rect,
            meters_rect: layout.meters_rect,
            cheek_and_scale: [layout.cheek_w, layout.seam_w, layout.unit_s, layout.header_rule_y],
            sony_emblem_rect: layout.sony_emblem_rect,
            es_badge_rect: layout.es_badge_rect,
            spontaneous_td_rect: layout.spontaneous_td_rect,
            model_decal_rect: layout.model_decal_rect,
            gibraltar_plaque_rect: layout.gibraltar_plaque_rect,
            optics_and_hover: [
                lamp_spill,
                if state.meter_lamp_on { 1.0 } else { 0.0 },
                dim_g,
                hovered_knob as f32,
            ],
            hover_btn_and_audio: [
                hovered_btn as f32,
                audio_energy.clamp(0.0, 1.0),
                if state.range_x01 { 1.0 } else { 0.0 },
                if state.peak_hold_on { 1.0 } else { 0.0 },
            ],
            knobs,
            buttons: layout.buttons,
            btn_states,
        }
    }

    pub fn draw(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        enc: &mut wgpu::CommandEncoder,
        hdr_target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        uniform: &SonyTaN77EsUniform,
    ) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(uniform));
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_ta_n77es_fp_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(display_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&self.silk_view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::Sampler(&self.decal_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&self.decal_sony.view),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(&self.decal_es.view),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(&self.decal_std.view),
                },
                wgpu::BindGroupEntry {
                    binding: 8,
                    resource: wgpu::BindingResource::TextureView(&self.decal_model.view),
                },
                wgpu::BindGroupEntry {
                    binding: 9,
                    resource: wgpu::BindingResource::TextureView(&self.decal_gibraltar.view),
                },
            ],
        });
        let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_ta_n77es_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: hdr_target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color {
                        r: 0.002,
                        g: 0.002,
                        b: 0.003,
                        a: 1.0,
                    }),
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

    #[test]
    fn ta_n77es_layout_respects_ratio_all_5_decals_and_hit_tests() {
        let l1080 = SonyTaN77EsLayout::compute(1920, 1080, 56.0, PresentationMode::FrontFaceplate2D);
        let ratio = l1080.deck_rect[2] / l1080.deck_rect[3];
        assert!((ratio - (N77_DECK_REF_W / N77_DECK_REF_H)).abs() < 0.02, "unexpected ratio {ratio}");
        assert!(l1080.deck_rect[2] <= 1920.0 * 0.93);
        assert!(l1080.deck_rect[1] >= 56.0);

        let check_ar = |r: [f32; 4], expected_ar: f32, name: &str| {
            let got = r[2] / r[3];
            assert!(
                (got - expected_ar).abs() < 1.0e-4,
                "{name} aspect mismatch: got={got:.6} expected={expected_ar:.6}"
            );
        };
        check_ar(l1080.sony_emblem_rect, SONY_WORDMARK_AR, "sony");
        check_ar(l1080.es_badge_rect, SONY_ES_INGOT_AR, "es");
        check_ar(l1080.spontaneous_td_rect, SONY_SPONTANEOUS_TD_AR, "spontaneous");
        check_ar(l1080.model_decal_rect, SONY_TA_N77ES_SILK_AR, "model");
        check_ar(l1080.gibraltar_plaque_rect, SONY_GIBRALTAR_PLAQUE_AR, "gibraltar");

        // Header separation
        assert!(
            l1080.spontaneous_td_rect[0] + l1080.spontaneous_td_rect[2] + 64.0
                < l1080.model_decal_rect[0]
        );
        // Lower fascia separation: buttons < gibraltar plaque < attenuator knobs
        assert!(l1080.buttons[4][2] + 24.0 < l1080.gibraltar_plaque_rect[0]);
        assert!(
            l1080.gibraltar_plaque_rect[0] + l1080.gibraltar_plaque_rect[2] + 24.0
                < l1080.knobs[0][0] - l1080.knobs[0][2]
        );

        // Hit-tests
        assert_eq!(l1080.hit_test_knob(l1080.knobs[0][0], l1080.knobs[0][1]), Some(0));
        assert_eq!(l1080.hit_test_knob(l1080.knobs[1][0], l1080.knobs[1][1]), Some(1));
        for (i, expected_cmd) in [
            FaceplateButtonCommand::N77PowerStatus,
            FaceplateButtonCommand::ToggleN77MeterLamp,
            FaceplateButtonCommand::CycleN77LampDim,
            FaceplateButtonCommand::ToggleN77RangeX01,
            FaceplateButtonCommand::ToggleN77PeakHold,
        ]
        .iter()
        .enumerate()
        {
            let b = l1080.buttons[i];
            assert_eq!(
                l1080.hit_test_button((b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5),
                Some((i, *expected_cmd))
            );
        }

        // BareSpectrum spans full viewport
        let lbare = SonyTaN77EsLayout::compute(5120, 1440, 56.0, PresentationMode::BareSpectrum);
        assert_eq!(lbare.display_target_size(), (5120, 1440));
    }
}
