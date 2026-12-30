use std::f32::consts::PI;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{
    self, DiegeticBounceLight, DisplayController, DisplayProvider,
};
use crate::faceplates::alpine_cda_9887::{
    safe_clamp_f32, safe_clamp_u32, Cda9887IllumPalette, Cda9887SourceKind, CDA9887_BIOLITE_24_FREQS_HZ,
    CDA9887_ISO_ANCHORS, CDA9887_PEQ_5_FREQS_HZ, CDA9887_PEQ_PRESETS,
};
use crate::glb_scene::GlbScene;

const NUM_BANDS: usize = 24;
const PEAK_HOLD_SEC: f32 = 0.68;
const PEAK_DECAY_PER_SEC: f32 = 0.56;
const ATTACK_RATE: f32 = 24.0;
const RELEASE_RATE: f32 = 5.4;

/// Axis-aligned bounding box of a rasterized BioLite label (`[x0, y0, x1, y1]`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LabelBounds {
    pub x0: f32,
    pub y0: f32,
    pub x1: f32,
    pub y1: f32,
}

impl LabelBounds {
    pub fn overlaps(&self, other: &Self) -> bool {
        self.x0 < other.x1 && self.x1 > other.x0 && self.y0 < other.y1 && self.y1 > other.y0
    }
}

/// Exact integer-snapped `1:1` physical-pixel geometry for the Alpine CDA-9887 BioLite OLED display.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct BioliteAlpineCda9887Geometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub header_rule_y: u32,
    pub content_x0: u32,
    pub content_w: u32,
    pub rta_x0_mode0: u32,
    pub rta_w_mode0: u32,
    pub rta_band_w_mode0: u32,
    pub cabin_x0: u32,
    pub cabin_w: u32,
    pub rta_x0_mode1: u32,
    pub rta_w_mode1: u32,
    pub rta_band_w_mode1: u32,
    pub plot_y0: u32,
    pub plot_h: u32,
    /// Top header boxed status pills `[x0, y0, x1, y1]`: `0`=`6CH T.CORR`, `1`=`MX PRO`, `2`=`4V PREOUT`.
    pub pill_boxes: [[f32; 4]; 3],
    pub title_x0: f32,
    pub title_font_px: f32,
    pub pill_font_px: f32,
    pub vol_x1: f32,
    pub vol_font_px: f32,
    pub freq_font_px: f32,
    pub freq_cy: f32,
}

impl BioliteAlpineCda9887Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = safe_clamp_u32(total_w, 128, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = safe_clamp_u32(total_h, 64, crate::quality::MAX_RENDER_HEIGHT_PX);
        let w_f = tw as f32;
        let h_f = th as f32;

        // Compact ink strips keep 5120x1440 BareSpectrum well below 64 MiB MAX_PRESET_VRAM_BYTES.
        let top_cap = (th / 3).min(if is_bare { 116 } else { 44 }).max(16);
        let bot_cap = (th / 3).min(if is_bare { 104 } else { 40 }).max(14);
        let top_strip_h = safe_clamp_u32((h_f * 0.145).round() as u32, 16, top_cap);
        let bot_strip_h = safe_clamp_u32((h_f * 0.135).round() as u32, 14, bot_cap);
        let plot_y0 = top_strip_h;
        let plot_h = th.saturating_sub(top_strip_h + bot_strip_h).max(20);
        let header_rule_y = top_strip_h.saturating_sub(2).max(1);

        let pad_x = if is_bare {
            safe_clamp_u32((w_f * 0.016).round() as u32, 12, 100)
        } else {
            safe_clamp_u32((w_f * 0.020).round() as u32, 6, 24)
        };
        let content_w = tw.saturating_sub(2 * pad_x).max(96);
        let content_x0 = tw.saturating_sub(content_w) / 2;

        // Mode 0 split: Left ~64% 24-band RTA + Right ~36% Coupé Cabin 6-CH T.CORR Diagram
        let gap_w = safe_clamp_u32(
            ((content_w as f32) * 0.022).round() as u32,
            6,
            if is_bare { 56 } else { 18 },
        );
        let usable_0 = content_w.saturating_sub(gap_w).max(64);
        let rta_avail_0 = ((usable_0 as f32) * 0.64).round() as u32;
        let rta_band_w_mode0 = (rta_avail_0 / NUM_BANDS as u32).max(2);
        let rta_w_mode0 = rta_band_w_mode0 * NUM_BANDS as u32;
        let rta_x0_mode0 = content_x0;
        let cabin_x0 = rta_x0_mode0 + rta_w_mode0 + gap_w;
        let cabin_w = (content_x0 + content_w).saturating_sub(cabin_x0).max(32);

        // Mode 1 full-width 24-band RTA
        let rta_band_w_mode1 = (content_w / NUM_BANDS as u32).max(3);
        let rta_w_mode1 = rta_band_w_mode1 * NUM_BANDS as u32;
        let rta_x0_mode1 = tw.saturating_sub(rta_w_mode1) / 2;

        let th_f = top_strip_h as f32;
        let bh_f = bot_strip_h as f32;
        let title_font_px = safe_clamp_f32(th_f * 0.35, 7.5, if is_bare { 30.0 } else { 13.0 });
        let pill_font_px = safe_clamp_f32(th_f * 0.27, 6.5, if is_bare { 23.0 } else { 9.8 });
        let vol_font_px = safe_clamp_f32(th_f * 0.36, 7.5, if is_bare { 31.0 } else { 13.2 });
        let freq_font_px = safe_clamp_f32(bh_f * 0.37, 7.0, if is_bare { 28.0 } else { 12.2 });
        let freq_cy = top_strip_h as f32 + (bh_f * 0.52).round();

        let title_x0 = content_x0 as f32;
        let vol_x1 = (content_x0 + content_w) as f32;

        // Allocate 3 boxed top status pills between title and right-aligned VOL XX readout.
        let est_title_w = (title_font_px * 21.0).min((content_w as f32) * 0.39);
        let est_vol_w = (vol_font_px * 4.8).min((content_w as f32) * 0.14);
        let pill_gap = (th_f * 0.16).round().max(3.0);
        let pill_h = safe_clamp_f32((th_f * 0.56).round(), 10.0, if is_bare { 54.0 } else { 22.0 });
        let pill_y0 = (((th_f - 3.0) - pill_h) * 0.5).round().max(2.0);
        let pill_y1 = pill_y0 + pill_h;

        let pills_start = (title_x0 + est_title_w + pill_gap * 2.0).round();
        let pills_limit = (vol_x1 - est_vol_w - pill_gap * 2.0).round();
        let avail_pills = (pills_limit - pills_start - pill_gap * 2.0).max(48.0);
        let w0 = safe_clamp_f32(pill_font_px * 7.8, 14.0, (avail_pills * 0.35).max(14.0));
        let w1 = safe_clamp_f32(pill_font_px * 5.8, 12.0, (avail_pills * 0.29).max(12.0));
        let w2 = safe_clamp_f32(pill_font_px * 7.6, 14.0, (avail_pills * 0.36).max(14.0));
        let scale_p = (avail_pills / (w0 + w1 + w2).max(1.0)).min(1.0);
        let bw0 = (w0 * scale_p).floor().max(8.0);
        let bw1 = (w1 * scale_p).floor().max(8.0);
        let bw2 = (w2 * scale_p).floor().max(8.0);

        let p0x0 = pills_start;
        let p0x1 = p0x0 + bw0;
        let p1x0 = p0x1 + pill_gap;
        let p1x1 = p1x0 + bw1;
        let p2x0 = p1x1 + pill_gap;
        let p2x1 = p2x0 + bw2;

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            top_strip_h,
            bot_strip_h,
            header_rule_y,
            content_x0,
            content_w,
            rta_x0_mode0,
            rta_w_mode0,
            rta_band_w_mode0,
            cabin_x0,
            cabin_w,
            rta_x0_mode1,
            rta_w_mode1,
            rta_band_w_mode1,
            plot_y0,
            plot_h,
            pill_boxes: [
                [p0x0, pill_y0, p0x1, pill_y1],
                [p1x0, pill_y0, p1x1, pill_y1],
                [p2x0, pill_y0, p2x1, pill_y1],
            ],
            title_x0,
            title_font_px,
            pill_font_px,
            vol_x1,
            vol_font_px,
            freq_font_px,
            freq_cy,
        }
    }

    pub fn mode0_iso_label_bounds(&self, font: Option<&fontdue::Font>) -> Vec<(String, f32, f32, f32, LabelBounds)> {
        let mut out = Vec::with_capacity(CDA9887_ISO_ANCHORS.len());
        let max_w = (self.rta_band_w_mode0 as f32 * 1.92).max(12.0);
        let mut last_x1 = f32::NEG_INFINITY;
        for &(bi, lbl) in &CDA9887_ISO_ANCHORS {
            let (used_sz, used_tr) = fit_font_size(lbl, font, self.freq_font_px, 0.12, max_w);
            let w = measure_text(lbl, font, used_sz, used_tr);
            let raw_cx = self.rta_x0_mode0 as f32 + (bi as f32 + 0.5) * self.rta_band_w_mode0 as f32;
            let cx = safe_clamp_f32(
                raw_cx,
                w * 0.5 + 1.0,
                ((self.rta_x0_mode0 + self.rta_w_mode0) as f32 - w * 0.5).max(w * 0.5 + 1.0),
            );
            let x0 = cx - w * 0.5;
            if x0 < last_x1 + 2.0 {
                continue;
            }
            let x1 = cx + w * 0.5;
            last_x1 = x1;
            let hh = used_sz * 0.45;
            out.push((
                lbl.to_string(),
                cx,
                used_sz,
                used_tr,
                LabelBounds {
                    x0,
                    y0: self.freq_cy - hh,
                    x1,
                    y1: self.freq_cy + hh,
                },
            ));
        }
        out
    }
}

/// 16-byte-aligned uniform buffer mirrored in `biolite_alpine_cda9887.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct BioliteAlpineCda9887Uniform {
    /// `[total_w, total_h, top_strip_h, bot_strip_h]`
    pub canvas: [f32; 4],
    /// `[content_x0, content_w, header_rule_y, is_bare_01]`
    pub horiz: [f32; 4],
    /// `[rta_x0_mode0, rta_w_mode0, rta_band_w_mode0, cabin_x0]`
    pub split_a: [f32; 4],
    /// `[cabin_w, rta_x0_mode1, rta_w_mode1, rta_band_w_mode1]`
    pub split_b: [f32; 4],
    /// `[plot_y0, plot_h, view_mode, biolite_gain]`
    pub vert_mode: [f32; 4],
    /// `[imprint_on_01, mx_pro_on_01, preset_idx, wave_phase]`
    pub state_a: [f32; 4],
    /// `[accent_r, accent_g, accent_b, silent_gate_01]`
    pub theme: [f32; 4],
    /// 24 smoothed BioLite RTA levels `[0..1]` (exact `0.0` in silence).
    pub levels_24: [[f32; 4]; 6],
    /// 24 floating peak-hold micro-caps `[0..1]` (exact `0.0` in silence).
    pub peaks_24: [[f32; 4]; 6],
    /// 6-channel PreOut RMS `[FRONT L, FRONT R, REAR L, REAR R, SUB L, SUB R]`.
    pub ch_rms_6: [[f32; 4]; 2],
    /// 6-channel PreOut Peak hold `[FRONT L, FRONT R, REAR L, REAR R, SUB L, SUB R]`.
    pub ch_peak_6: [[f32; 4]; 2],
    /// Continuous 64-point log-spaced 5-band RBJ PEQ curve normalized to `-6..+6 dB`.
    pub peq_curve_64: [[f32; 4]; 16],
    /// 5 parametric EQ nodes `[u_x, gain_db, q, active_01]`.
    pub peq_nodes_5: [[f32; 4]; 5],
    /// 3 boxed top telemetry pills `[x0, y0, x1, y1]`.
    pub pill_boxes: [[f32; 4]; 3],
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

pub fn load_cda9887_biolite_font() -> Option<fontdue::Font> {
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

fn measure_text(text: &str, font: Option<&fontdue::Font>, px_size: f32, tracking: f32) -> f32 {
    if let Some(f) = font {
        let mut w = 0.0_f32;
        for ch in text.chars() {
            w += f.metrics(ch, px_size).advance_width + tracking;
        }
        (w - tracking).max(0.0)
    } else {
        text.chars().count() as f32 * (px_size * 0.56 + tracking)
    }
}

fn fit_font_size(
    text: &str,
    font: Option<&fontdue::Font>,
    px_size: f32,
    tracking: f32,
    max_width_px: f32,
) -> (f32, f32) {
    let mut size = px_size.round().max(6.0);
    let mut track = tracking;
    let measured = measure_text(text, font, size, track);
    if measured > max_width_px && measured > 1.0 {
        let shrink = safe_clamp_f32(max_width_px / measured, 0.34, 1.0);
        size = (size * shrink).floor().max(5.5);
        track *= shrink;
    }
    (size, track)
}

#[allow(clippy::too_many_arguments)]
fn rasterize_text_r8(
    buf: &mut [u8],
    bw: usize,
    bh: usize,
    text: &str,
    font: Option<&fontdue::Font>,
    anchor_x: f32,
    cy_px: f32,
    px_size: f32,
    tracking: f32,
    align: i32,
    max_width_px: Option<f32>,
    clip_x1: Option<i32>,
) {
    let (size, track) = if let Some(max_w) = max_width_px {
        fit_font_size(text, font, px_size, tracking, max_w)
    } else {
        (px_size.round().max(6.0), tracking)
    };
    let total_w = measure_text(text, font, size, track);
    let start_x = match align {
        -1 => anchor_x.round(),
        1 => (anchor_x - total_w).round(),
        _ => (anchor_x - total_w * 0.5).round(),
    };

    if let Some(f) = font {
        let (ascent, descent) = f
            .horizontal_line_metrics(size)
            .map(|m| (m.ascent, m.descent))
            .unwrap_or((size * 0.78, -size * 0.22));
        let baseline_y = (cy_px + (ascent + descent) * 0.5).round();
        let mut pen_x = start_x;
        let max_dx = clip_x1.map_or(bw as i32, |c| c.min(bw as i32));
        for ch_c in text.chars() {
            let (metrics, bitmap) = f.rasterize(ch_c, size);
            let gx0 = (pen_x + metrics.xmin as f32).round() as i32;
            let gy0 = (baseline_y - metrics.ymin as f32 - metrics.height as f32).round() as i32;
            for by in 0..metrics.height {
                let dy = gy0 + by as i32;
                if dy < 0 || dy >= bh as i32 {
                    continue;
                }
                let row_off = dy as usize * bw;
                for bx in 0..metrics.width {
                    let dx = gx0 + bx as i32;
                    if dx < 0 || dx >= max_dx {
                        continue;
                    }
                    let c = bitmap[by * metrics.width + bx];
                    let idx = row_off + dx as usize;
                    if c > buf[idx] {
                        buf[idx] = c;
                    }
                }
            }
            pen_x += metrics.advance_width + track;
        }
    }
}

fn create_r8_tex(
    device: &wgpu::Device,
    label: &str,
    w: u32,
    h: u32,
) -> (wgpu::Texture, wgpu::TextureView, u64) {
    let tw = w.max(1);
    let th = h.max(1);
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: tw,
            height: th,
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
    (tex, view, (tw as u64) * (th as u64))
}

#[inline]
fn freq_to_log01(hz: f32) -> f32 {
    safe_clamp_f32((hz.clamp(20.0, 20_000.0) / 20.0).ln() / (1000.0_f32).ln(), 0.0, 1.0)
}

fn rbj_peaking_db(fc_hz: f32, gain_db: f32, q: f32, freq_hz: f32) -> f32 {
    if !gain_db.is_finite() || gain_db.abs() < 1.0e-3 {
        return 0.0;
    }
    let sr = 48_000.0_f64;
    let f0 = (fc_hz as f64).clamp(20.0, 20_000.0);
    let f = (freq_hz as f64).clamp(20.0, 22_000.0);
    let q_val = (q as f64).clamp(0.5, 6.0);
    let a = 10.0_f64.powf((gain_db as f64).clamp(-6.0, 6.0) / 40.0);
    let w0 = 2.0 * PI as f64 * f0 / sr;
    let alpha = w0.sin() / (2.0 * q_val);
    let cos_w = w0.cos();

    let b0 = 1.0 + alpha * a;
    let b1 = -2.0 * cos_w;
    let b2 = 1.0 - alpha * a;
    let a0 = 1.0 + alpha / a;
    let a1 = -2.0 * cos_w;
    let a2 = 1.0 - alpha / a;

    let w = 2.0 * PI as f64 * f / sr;
    let cw = w.cos();
    let sw = w.sin();
    let c2w = (2.0 * w).cos();
    let s2w = (2.0 * w).sin();
    let num_re = b0 + b1 * cw + b2 * c2w;
    let num_im = -(b1 * sw + b2 * s2w);
    let den_re = a0 + a1 * cw + a2 * c2w;
    let den_im = -(a1 * sw + a2 * s2w);
    let num_sq = num_re * num_re + num_im * num_im;
    let den_sq = (den_re * den_re + den_im * den_im).max(1.0e-18);
    let mag_db = 10.0 * (num_sq / den_sq).max(1.0e-12).log10();
    fin0(mag_db as f32).clamp(-6.0, 6.0)
}

fn sample_band_24_lin(
    spec_512: &[f32; 512],
    cqt_84: &[f32; 84],
    fc: f32,
    band_idx: usize,
) -> f32 {
    let f_lo = (fc * 0.85).max(20.0);
    let f_hi = (fc * 1.18).min(20_000.0);
    let bin_lo = safe_clamp_f32((freq_to_log01(f_lo) * 511.0).floor(), 0.0, 511.0) as usize;
    let bin_hi = safe_clamp_f32((freq_to_log01(f_hi) * 511.0).ceil(), bin_lo as f32, 511.0) as usize;
    let mut peak = 0.0_f32;
    let mut sum = 0.0_f32;
    let mut count = 0usize;
    for k in bin_lo..=bin_hi {
        let v = fin0(spec_512[k]).max(0.0);
        peak = peak.max(v);
        sum += v;
        count += 1;
    }
    let avg = sum / count.max(1) as f32;
    let mut cqt_pk = 0.0_f32;
    if fc < 2000.0 {
        let c_lo = (((f_lo / 32.703_197).max(1.0).log2() * 12.0).floor() as i32).clamp(0, 83)
            as usize;
        let c_hi = (((f_hi / 32.703_197).max(1.0).log2() * 12.0).ceil() as i32)
            .clamp(c_lo as i32, 83) as usize;
        for c in c_lo..=c_hi {
            cqt_pk = cqt_pk.max(fin0(cqt_84[c]).max(0.0));
        }
    }
    let tilt = 1.0 + (band_idx as f32 / (NUM_BANDS as f32)) * 0.42;
    let raw = (peak * 0.62 + avg * 0.38).max(cqt_pk * 0.86) * tilt;
    safe_clamp_f32(raw * 1.22, 0.0, 1.0)
}

#[inline]
fn lin_to_meter_01(lin: f32) -> f32 {
    if !lin.is_finite() || lin <= 1.0e-4 {
        return 0.0;
    }
    let db = 20.0 * lin.clamp(1.0e-4, 2.0).log10();
    safe_clamp_f32((db + 48.0) / 48.0, 0.0, 1.0)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    w: u32,
    h: u32,
    is_bare: bool,
    view_mode: u8,
    vol_step: u8,
    source_idx: u8,
    stream_sr_hz: u32,
    stream_bits: u8,
    now_playing_utf8: [u8; 64],
    now_playing_len: u8,
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::OelCarAlpineCda9887`.
pub struct BioliteAlpineCda9887Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    font: Option<fontdue::Font>,
}

impl BioliteAlpineCda9887Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_biolite_cda9887_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("biolite_alpine_cda9887_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/biolite_alpine_cda9887.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL biolite_alpine_cda9887] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for biolite_alpine_cda9887: {err}");
        }
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_biolite_cda9887_pipeline"),
            layout: Some(&layout),
            module: &shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self {
            bgl,
            pipeline,
            font: load_cda9887_biolite_font(),
        }
    }
}

impl DisplayProvider for BioliteAlpineCda9887Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::OelCarAlpineCda9887
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(BioliteAlpineCda9887Controller::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
            self.font.clone(),
        ))
    }
}

/// Active-only `1:1` native-pixel compute controller for the Alpine CDA-9887 BioLite OLED display.
pub struct BioliteAlpineCda9887Controller {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    font: Option<fontdue::Font>,
    uniform_buf: wgpu::Buffer,
    _tex: wgpu::Texture,
    view: wgpu::TextureView,
    bg: wgpu::BindGroup,
    out_w: u32,
    out_h: u32,
    out_bytes: u64,
    top_bot_tex: wgpu::Texture,
    top_bot_view: wgpu::TextureView,
    top_bot_w: u32,
    top_bot_h: u32,
    top_bot_cpu: Vec<u8>,
    ink_bytes: u64,
    ink_key: Option<InkCacheKey>,
    ink_upload_dirty: bool,
    geom: BioliteAlpineCda9887Geometry,
    // Panel-synced state
    view_mode: u8,
    illum_idx: u8,
    imprint_on: bool,
    mx_pro_on: bool,
    preset_idx: u8,
    biolite_gain: f32,
    vol_step: u8,
    source_idx: u8,
    stream_sr_hz: u32,
    stream_bits: u8,
    now_playing_utf8: [u8; 64],
    now_playing_len: u8,
    is_bare: bool,
    // Tune params
    phosphor_core: f32,
    // Ballistics (strictly damped & zeroed in Gate C silence)
    levels_24: [f32; NUM_BANDS],
    peaks_24: [f32; NUM_BANDS],
    timers_24: [f32; NUM_BANDS],
    ch_rms_6: [f32; 6],
    ch_peak_6: [f32; 6],
    ch_timers_6: [f32; 6],
    wave_phase: f32,
    bounce_energy: f32,
    silence_sec: f32,
}

impl BioliteAlpineCda9887Controller {
    fn new(
        device: &wgpu::Device,
        bgl: wgpu::BindGroupLayout,
        pipeline: wgpu::ComputePipeline,
        font: Option<fontdue::Font>,
    ) -> Self {
        let init_w = 803;
        let init_h = 219;
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_biolite_cda9887_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_biolite_cda9887_uniform"),
            size: std::mem::size_of::<BioliteAlpineCda9887Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = BioliteAlpineCda9887Geometry::compute(init_w, init_h, false);
        let tb_h = geom.top_strip_h + geom.bot_strip_h;
        let (top_bot_tex, top_bot_view, ink_bytes) =
            create_r8_tex(device, "sonora_biolite_cda9887_ink_r8", init_w, tb_h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_biolite_cda9887_bg"),
            layout: &bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&top_bot_view),
                },
            ],
        });

        let mut this = Self {
            bgl,
            pipeline,
            font,
            uniform_buf,
            _tex: tex,
            view,
            bg,
            out_w: init_w,
            out_h: init_h,
            out_bytes,
            top_bot_tex,
            top_bot_view,
            top_bot_w: init_w,
            top_bot_h: tb_h,
            top_bot_cpu: Vec::new(),
            ink_bytes,
            ink_key: None,
            ink_upload_dirty: false,
            geom,
            view_mode: 0,
            illum_idx: 1,
            imprint_on: true,
            mx_pro_on: true,
            preset_idx: 0,
            biolite_gain: 1.0,
            vol_step: 24,
            source_idx: 0,
            stream_sr_hz: 48_000,
            stream_bits: 24,
            now_playing_utf8: [0; 64],
            now_playing_len: 0,
            is_bare: false,
            phosphor_core: 0.45,
            levels_24: [0.0; NUM_BANDS],
            peaks_24: [0.0; NUM_BANDS],
            timers_24: [0.0; NUM_BANDS],
            ch_rms_6: [0.0; 6],
            ch_peak_6: [0.0; 6],
            ch_timers_6: [0.0; 6],
            wave_phase: 0.0,
            bounce_energy: 0.0,
            silence_sec: 0.0,
        };
        this.rasterize_ink_strips();
        this
    }

    fn rebuild_bg(&mut self, device: &wgpu::Device) {
        self.bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_biolite_cda9887_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&self.view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: self.uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&self.top_bot_view),
                },
            ],
        });
    }

    fn format_header_label(&self) -> String {
        let sr = if self.stream_sr_hz >= 8_000 {
            self.stream_sr_hz
        } else {
            48_000
        };
        let bits = if self.stream_bits > 0 {
            self.stream_bits
        } else {
            24
        };
        let khz = format!("{:.1} kHz", sr as f64 / 1000.0);
        let src_tag = match Cda9887SourceKind::from_u8(self.source_idx) {
            Cda9887SourceKind::CdImprint => "DISC",
            Cda9887SourceKind::AiNetIpod => "AI-NET",
            Cda9887SourceKind::UsbPcm => "USB",
            Cda9887SourceKind::AuxIn => "AUX",
        };
        if self.now_playing_len > 0 {
            let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
            if let Ok(raw) = std::str::from_utf8(&self.now_playing_utf8[..n]) {
                let trimmed = raw.trim();
                if !trimmed.is_empty() {
                    let track: String = trimmed.chars().take(24).collect();
                    return format!("{src_tag} {khz} \u{00b7} {track}");
                }
            }
        }
        format!("IMPRINT \u{00b7} {src_tag} {bits}-BIT / {khz}")
    }

    fn rasterize_ink_strips(&mut self) {
        let geom = self.geom;
        let bw = self.top_bot_w as usize;
        let bh = self.top_bot_h as usize;
        self.top_bot_cpu.resize(bw * bh, 0);
        self.top_bot_cpu.fill(0);

        let font = self.font.as_ref();
        let top_cy = ((geom.top_strip_h as f32 - 3.0) * 0.5).round();
        let header_text = self.format_header_label();

        // Top-left header telemetry (hard-clipped clear of 6CH T.CORR pill)
        let title_clip_x1 = (geom.pill_boxes[0][0] - 4.0).floor() as i32;
        let max_title_w = (geom.pill_boxes[0][0] - geom.title_x0 - 5.0).max(40.0);
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            bw,
            bh,
            &header_text,
            font,
            geom.title_x0,
            top_cy,
            geom.title_font_px,
            0.18,
            -1,
            Some(max_title_w),
            Some(title_clip_x1),
        );

        // Top 3 boxed status pills
        let pill_labels = ["6CH T.CORR", "MX PRO", "4V PREOUT"];
        for (i, lbl) in pill_labels.iter().enumerate() {
            let pb = geom.pill_boxes[i];
            let p_cx = 0.5 * (pb[0] + pb[2]);
            let p_cy = 0.5 * (pb[1] + pb[3]);
            let p_max_w = ((pb[2] - pb[0]) - 5.0).max(12.0);
            rasterize_text_r8(
                &mut self.top_bot_cpu,
                bw,
                bh,
                lbl,
                font,
                p_cx,
                p_cy,
                geom.pill_font_px,
                0.12,
                0,
                Some(p_max_w),
                None,
            );
        }

        // Top-right VOL XX readout
        let vol_text = format!("VOL {:02}", self.vol_step.min(35));
        let max_vol_w = (geom.vol_x1 - geom.pill_boxes[2][2] - 5.0).max(24.0);
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            bw,
            bh,
            &vol_text,
            font,
            geom.vol_x1,
            top_cy,
            geom.vol_font_px,
            0.16,
            1,
            Some(max_vol_w),
            None,
        );

        // Bottom strip labels depend on active view mode (0=RTA+Cabin, 1=Full PEQ+RTA, 2=6-CH dB scale)
        match self.view_mode {
            0 => {
                let max_lbl_w = (geom.rta_band_w_mode0 as f32 * 1.92).max(12.0);
                for (lbl, cx, sz, tr, _) in geom.mode0_iso_label_bounds(font) {
                    rasterize_text_r8(
                        &mut self.top_bot_cpu,
                        bw,
                        bh,
                        &lbl,
                        font,
                        cx,
                        geom.freq_cy,
                        sz,
                        tr,
                        0,
                        Some(max_lbl_w),
                        None,
                    );
                }
                let cab_cx = geom.cabin_x0 as f32 + geom.cabin_w as f32 * 0.5;
                rasterize_text_r8(
                    &mut self.top_bot_cpu,
                    bw,
                    bh,
                    "6-CH T.CORR \u{00b7} CABIN",
                    font,
                    cab_cx,
                    geom.freq_cy,
                    geom.freq_font_px * 0.92,
                    0.16,
                    0,
                    Some((geom.cabin_w as f32 - 6.0).max(24.0)),
                    None,
                );
            }
            1 => {
                let max_lbl_w = (geom.rta_band_w_mode1 as f32 * 2.2).max(14.0);
                for &(bi, lbl) in &CDA9887_ISO_ANCHORS {
                    let raw_cx =
                        geom.rta_x0_mode1 as f32 + (bi as f32 + 0.5) * geom.rta_band_w_mode1 as f32;
                    let (sz, tr) = fit_font_size(lbl, font, geom.freq_font_px, 0.14, max_lbl_w);
                    let tw_lbl = measure_text(lbl, font, sz, tr);
                    let cx = safe_clamp_f32(
                        raw_cx,
                        tw_lbl * 0.5 + 2.0,
                        (geom.total_w as f32) - tw_lbl * 0.5 - 2.0,
                    );
                    rasterize_text_r8(
                        &mut self.top_bot_cpu,
                        bw,
                        bh,
                        lbl,
                        font,
                        cx,
                        geom.freq_cy,
                        sz,
                        tr,
                        0,
                        Some(max_lbl_w),
                        None,
                    );
                }
            }
            _ => {
                let bar_x0 = geom.content_x0 as f32 + (geom.content_w as f32 * 0.135).max(38.0);
                let bar_x1 = (geom.content_x0 + geom.content_w) as f32
                    - (geom.content_w as f32 * 0.02).max(6.0);
                let bar_w = (bar_x1 - bar_x0).max(40.0);
                let ticks = [
                    (0.0, "-48 dB"),
                    (0.25, "-36"),
                    (0.50, "-24"),
                    (0.75, "-12"),
                    (0.875, "-6"),
                    (1.0, "0 dB / 4V"),
                ];
                for &(t, lbl) in &ticks {
                    let align = if t < 0.05 {
                        -1
                    } else if t > 0.95 {
                        1
                    } else {
                        0
                    };
                    rasterize_text_r8(
                        &mut self.top_bot_cpu,
                        bw,
                        bh,
                        lbl,
                        font,
                        bar_x0 + bar_w * t,
                        geom.freq_cy,
                        geom.freq_font_px * 0.92,
                        0.12,
                        align,
                        Some((bar_w * 0.22).max(20.0)),
                        None,
                    );
                }
            }
        }

        self.ink_key = Some(InkCacheKey {
            w: geom.total_w,
            h: geom.total_h,
            is_bare: geom.is_bare,
            view_mode: self.view_mode,
            vol_step: self.vol_step,
            source_idx: self.source_idx,
            stream_sr_hz: self.stream_sr_hz,
            stream_bits: self.stream_bits,
            now_playing_utf8: self.now_playing_utf8,
            now_playing_len: self.now_playing_len,
        });
        self.ink_upload_dirty = true;
    }

    fn rebuild_ink_tex(&mut self, device: &wgpu::Device, geom: BioliteAlpineCda9887Geometry) -> i64 {
        let old_bytes = self.ink_bytes as i64;
        let tb_w = geom.total_w.max(1);
        let tb_h = (geom.top_strip_h + geom.bot_strip_h).max(1);
        if self.top_bot_w != tb_w || self.top_bot_h != tb_h {
            let (tex, view, bytes) =
                create_r8_tex(device, "sonora_biolite_cda9887_ink_r8", tb_w, tb_h);
            self.top_bot_tex = tex;
            self.top_bot_view = view;
            self.top_bot_w = tb_w;
            self.top_bot_h = tb_h;
            self.ink_bytes = bytes;
            self.rebuild_bg(device);
        }
        self.rasterize_ink_strips();
        self.ink_bytes as i64 - old_bytes
    }

    fn eval_peq_data(&self) -> ([[f32; 4]; 16], [[f32; 4]; 5]) {
        let preset = CDA9887_PEQ_PRESETS[self.preset_idx.min(5) as usize];
        let mx_active = self.mx_pro_on && self.preset_idx != 5;
        let mut curve = [[0.0_f32; 4]; 16];
        for i in 0..64usize {
            let u = i as f32 / 63.0;
            let freq = 20.0 * (1000.0_f32).powf(u);
            let mut db = 0.0_f32;
            for (bi, &(g_db, q)) in preset.iter().enumerate() {
                db += rbj_peaking_db(CDA9887_PEQ_5_FREQS_HZ[bi], g_db, q, freq);
            }
            if mx_active {
                // Subtle visual MediaXpander air/bass contour (display-only; audio stays dry)
                db += rbj_peaking_db(55.0, 1.1, 0.9, freq) + rbj_peaking_db(10_500.0, 1.1, 0.9, freq);
            }
            curve[i / 4][i % 4] = safe_clamp_f32(db / 6.0, -1.0, 1.0);
        }
        let mut nodes = [[0.0_f32; 4]; 5];
        for (bi, &(g_db, q)) in preset.iter().enumerate() {
            nodes[bi] = [
                freq_to_log01(CDA9887_PEQ_5_FREQS_HZ[bi]),
                safe_clamp_f32(g_db, -6.0, 6.0),
                q,
                if self.imprint_on { 1.0 } else { 0.3 },
            ];
        }
        (curve, nodes)
    }
}

impl DisplayController for BioliteAlpineCda9887Controller {
    fn sync_alpine_cda9887_panel(
        &mut self,
        view_mode: u8,
        illum_idx: u8,
        imprint_on: bool,
        mx_pro_on: bool,
        preset_idx: u8,
        biolite_gain: f32,
        vol_step: u8,
        source_idx: u8,
        is_bare_viewport: bool,
    ) {
        self.view_mode = view_mode.min(2);
        self.illum_idx = illum_idx.min(3);
        self.imprint_on = imprint_on;
        self.mx_pro_on = mx_pro_on;
        self.preset_idx = preset_idx.min(5);
        self.biolite_gain = if biolite_gain.is_finite() {
            safe_clamp_f32(biolite_gain, 0.20, 1.25)
        } else {
            1.0
        };
        self.vol_step = vol_step.min(35);
        self.source_idx = source_idx.min(3);
        self.is_bare = is_bare_viewport;
    }

    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        self.stream_sr_hz = snap.stream_sample_rate_hz;
        self.stream_bits = snap.stream_bits_per_sample;
        self.now_playing_utf8 = snap.now_playing_utf8;
        self.now_playing_len = snap.now_playing_len;

        let want_key = InkCacheKey {
            w: self.geom.total_w,
            h: self.geom.total_h,
            is_bare: self.geom.is_bare,
            view_mode: self.view_mode,
            vol_step: self.vol_step,
            source_idx: self.source_idx,
            stream_sr_hz: self.stream_sr_hz,
            stream_bits: self.stream_bits,
            now_playing_utf8: self.now_playing_utf8,
            now_playing_len: self.now_playing_len,
        };
        if self.ink_key != Some(want_key) {
            self.rasterize_ink_strips();
        }
        if self.ink_upload_dirty {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.top_bot_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &self.top_bot_cpu,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(self.top_bot_w),
                    rows_per_image: Some(self.top_bot_h),
                },
                wgpu::Extent3d {
                    width: self.top_bot_w,
                    height: self.top_bot_h,
                    depth_or_array_layers: 1,
                },
            );
            self.ink_upload_dirty = false;
        }

        let dt = safe_clamp_f32(dt_sec, 0.0, 0.05);
        let atk_alpha = 1.0 - (-dt * ATTACK_RATE).exp();
        let rel_alpha = 1.0 - (-dt * RELEASE_RATE).exp();

        let mut max_raw = 0.0_f32;
        let mut targets_24 = [0.0_f32; NUM_BANDS];
        let mut sub_l_sum = 0.0_f32;
        let mut sub_r_sum = 0.0_f32;
        let mut mid_l_sum = 0.0_f32;
        let mut mid_r_sum = 0.0_f32;
        let mut hi_l_sum = 0.0_f32;
        let mut hi_r_sum = 0.0_f32;
        let has_iso31 = controller::snapshot_has_iso31(snap);
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        for bi in 0..NUM_BANDS {
            let fc = CDA9887_BIOLITE_24_FREQS_HZ[bi];
            let (l_v, r_v, m_v) = if has_iso31 {
                let tilt = 1.0 + (bi as f32 / (NUM_BANDS as f32)) * 0.22;
                let lv = (controller::sample_iso31_rta01(&snap.iso31_l, &snap.percussive_energy_31, punch, fc) * tilt).clamp(0.0, 1.0);
                let rv = (controller::sample_iso31_rta01(&snap.iso31_r, &snap.percussive_energy_31, punch, fc) * tilt).clamp(0.0, 1.0);
                let mv = (controller::sample_iso31_rta01(&snap.iso31_mid, &snap.percussive_energy_31, punch, fc) * tilt).clamp(0.0, 1.0);
                (lv, rv, mv)
            } else {
                (
                    sample_band_24_lin(&snap.bands_512_l, &snap.cqt_84, fc, bi),
                    sample_band_24_lin(&snap.bands_512_r, &snap.cqt_84, fc, bi),
                    sample_band_24_lin(&snap.bands_512_mid, &snap.cqt_84, fc, bi),
                )
            };
            let lv = m_v.max(0.5 * (l_v + r_v));
            max_raw = max_raw.max(lv);
            targets_24[bi] = lv;
            if bi <= 6 {
                sub_l_sum += l_v;
                sub_r_sum += r_v;
            } else if bi <= 17 {
                mid_l_sum += l_v;
                mid_r_sum += r_v;
            } else {
                hi_l_sum += l_v;
                hi_r_sum += r_v;
            }
        }

        let mut sq_l = 0.0_f32;
        let mut sq_r = 0.0_f32;
        let mut pk_l = 0.0_f32;
        let mut pk_r = 0.0_f32;
        for s_pair in &snap.pcm_lr {
            let l = fin0(s_pair[0]).abs();
            let r = fin0(s_pair[1]).abs();
            sq_l += l * l;
            sq_r += r * r;
            pk_l = pk_l.max(l);
            pk_r = pk_r.max(r);
        }
        let rms_l = (sq_l / snap.pcm_lr.len().max(1) as f32).sqrt();
        let rms_r = (sq_r / snap.pcm_lr.len().max(1) as f32).sqrt();
        let max_wave = pk_l.max(pk_r);

        let is_silent =
            controller::is_snapshot_silent(snap) && max_raw <= 5.0e-4 && max_wave <= 1.5e-3;
        if is_silent {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }

        // 24-Band RTA ballistics + peak hold
        let mut sum_e = 0.0_f32;
        for (i, &tgt) in targets_24.iter().enumerate() {
            let cur = self.levels_24[i];
            let next = if tgt >= cur {
                cur + (tgt - cur) * atk_alpha
            } else {
                cur + (tgt - cur) * rel_alpha
            };
            self.levels_24[i] = safe_clamp_f32(next, 0.0, 1.0);
            if self.levels_24[i] >= self.peaks_24[i] {
                self.peaks_24[i] = self.levels_24[i];
                self.timers_24[i] = PEAK_HOLD_SEC;
            } else if self.timers_24[i] > 0.0 {
                self.timers_24[i] = (self.timers_24[i] - dt).max(0.0);
            } else {
                self.peaks_24[i] =
                    (self.peaks_24[i] - PEAK_DECAY_PER_SEC * dt).max(self.levels_24[i]);
            }
            sum_e += self.levels_24[i];
        }

        // 6-channel band-split stereo outputs: [FRONT L, FRONT R, REAR L, REAR R, SUB L, SUB R]
        let sub_l = lin_to_meter_01((sub_l_sum / 7.0) * 1.15);
        let sub_r = lin_to_meter_01((sub_r_sum / 7.0) * 1.15);
        let mid_l = mid_l_sum / 11.0;
        let mid_r = mid_r_sum / 11.0;
        let hi_l = hi_l_sum / 6.0;
        let hi_r = hi_r_sum / 6.0;
        let front_l = lin_to_meter_01(rms_l.max(mid_l * 0.65 + hi_l * 0.35) * 1.35);
        let front_r = lin_to_meter_01(rms_r.max(mid_r * 0.65 + hi_r * 0.35) * 1.35);
        let rear_l = lin_to_meter_01((mid_l * 0.78 + rms_l * 0.22) * 1.18);
        let rear_r = lin_to_meter_01((mid_r * 0.78 + rms_r * 0.22) * 1.18);
        let ch_targets = [front_l, front_r, rear_l, rear_r, sub_l, sub_r];
        let ch_pk_targets = [
            lin_to_meter_01(pk_l.max(front_l)),
            lin_to_meter_01(pk_r.max(front_r)),
            lin_to_meter_01(rear_l * 1.05),
            lin_to_meter_01(rear_r * 1.05),
            lin_to_meter_01(sub_l * 1.06),
            lin_to_meter_01(sub_r * 1.06),
        ];
        for ci in 0..6usize {
            let cur = self.ch_rms_6[ci];
            let tgt = ch_targets[ci];
            self.ch_rms_6[ci] = if tgt >= cur {
                cur + (tgt - cur) * atk_alpha
            } else {
                cur + (tgt - cur) * rel_alpha
            };
            if ch_pk_targets[ci] >= self.ch_peak_6[ci] {
                self.ch_peak_6[ci] = ch_pk_targets[ci];
                self.ch_timers_6[ci] = PEAK_HOLD_SEC;
            } else if self.ch_timers_6[ci] > 0.0 {
                self.ch_timers_6[ci] = (self.ch_timers_6[ci] - dt).max(0.0);
            } else {
                self.ch_peak_6[ci] =
                    (self.ch_peak_6[ci] - PEAK_DECAY_PER_SEC * dt).max(self.ch_rms_6[ci]);
            }
        }

        let target_bounce = safe_clamp_f32(sum_e / NUM_BANDS as f32, 0.0, 1.0);
        self.bounce_energy += (target_bounce - self.bounce_energy) * 0.28;

        // Mandatory Gate C true-zero silence decay
        if self.silence_sec > 0.08 {
            let damp = (-dt / 0.035).exp();
            controller::damp_slice_f32(&mut self.levels_24, damp);
            controller::damp_slice_f32(&mut self.peaks_24, damp);
            controller::damp_slice_f32(&mut self.timers_24, damp);
            controller::damp_slice_f32(&mut self.ch_rms_6, damp);
            controller::damp_slice_f32(&mut self.ch_peak_6, damp);
            controller::damp_slice_f32(&mut self.ch_timers_6, damp);
            self.bounce_energy *= damp;
            if self.bounce_energy < 1.0e-4 {
                self.bounce_energy = 0.0;
            }
        }

        // Only advance cabin acoustic wavefront phase when live audio energy > 0.0; freeze/zero when silent!
        let max_ch_energy = self
            .ch_rms_6
            .iter()
            .copied()
            .fold(0.0_f32, f32::max);
        let silent_gate_01 = if !is_silent && max_ch_energy > 0.008 {
            self.wave_phase = (self.wave_phase + dt * 1.45) % 1024.0;
            1.0
        } else if max_ch_energy < 1.0e-4 {
            self.wave_phase = 0.0;
            0.0
        } else {
            safe_clamp_f32((max_ch_energy - 1.0e-4) / 0.02, 0.0, 1.0)
        };

        let pack24 = |arr: &[f32; NUM_BANDS]| -> [[f32; 4]; 6] {
            let mut out = [[0.0_f32; 4]; 6];
            for g in 0..6 {
                for c in 0..4 {
                    out[g][c] = fin0(arr[g * 4 + c]);
                }
            }
            out
        };
        let pack6 = |arr: &[f32; 6]| -> [[f32; 4]; 2] {
            [
                [fin0(arr[0]), fin0(arr[1]), fin0(arr[2]), fin0(arr[3])],
                [fin0(arr[4]), fin0(arr[5]), 0.0, 0.0],
            ]
        };

        let (peq_curve_64, peq_nodes_5) = self.eval_peq_data();
        let accent = Cda9887IllumPalette::from_u8(self.illum_idx).biolite_accent_rgb();

        let u = BioliteAlpineCda9887Uniform {
            canvas: [
                self.geom.total_w as f32,
                self.geom.total_h as f32,
                self.geom.top_strip_h as f32,
                self.geom.bot_strip_h as f32,
            ],
            horiz: [
                self.geom.content_x0 as f32,
                self.geom.content_w as f32,
                self.geom.header_rule_y as f32,
                if self.geom.is_bare { 1.0 } else { 0.0 },
            ],
            split_a: [
                self.geom.rta_x0_mode0 as f32,
                self.geom.rta_w_mode0 as f32,
                self.geom.rta_band_w_mode0 as f32,
                self.geom.cabin_x0 as f32,
            ],
            split_b: [
                self.geom.cabin_w as f32,
                self.geom.rta_x0_mode1 as f32,
                self.geom.rta_w_mode1 as f32,
                self.geom.rta_band_w_mode1 as f32,
            ],
            vert_mode: [
                self.geom.plot_y0 as f32,
                self.geom.plot_h as f32,
                self.view_mode as f32,
                self.biolite_gain * (0.88 + 0.24 * self.phosphor_core),
            ],
            state_a: [
                if self.imprint_on { 1.0 } else { 0.0 },
                if self.mx_pro_on { 1.0 } else { 0.0 },
                self.preset_idx as f32,
                self.wave_phase,
            ],
            theme: [accent[0], accent[1], accent[2], silent_gate_01],
            levels_24: pack24(&self.levels_24),
            peaks_24: pack24(&self.peaks_24),
            ch_rms_6: pack6(&self.ch_rms_6),
            ch_peak_6: pack6(&self.ch_peak_6),
            peq_curve_64,
            peq_nodes_5,
            pill_boxes: self.geom.pill_boxes,
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_biolite_cda9887_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }

    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes + self.ink_bytes + std::mem::size_of::<BioliteAlpineCda9887Uniform>() as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("cda9887_view", PresetParamValue::Choice(i)) => {
                    self.view_mode = (i as u8).min(2);
                }
                ("cda9887_illum", PresetParamValue::Choice(i)) => {
                    self.illum_idx = (i as u8).min(3);
                }
                ("phosphor_core", PresetParamValue::Float(v)) => {
                    self.phosphor_core = safe_clamp_f32(fin0(v), 0.0, 1.0);
                }
                _ => {}
            }
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let a = Cda9887IllumPalette::from_u8(self.illum_idx).biolite_accent_rgb();
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.45],
            color_power: [
                0.45 * 0.85 + 0.55 * a[0],
                0.45 * 0.94 + 0.55 * a[1],
                0.45 * 1.00 + 0.55 * a[2],
                0.05 + 0.58 * self.bounce_energy.clamp(0.0, 1.0),
            ],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = safe_clamp_u32(width, 128, crate::quality::MAX_RENDER_WIDTH_PX);
        let h = safe_clamp_u32(height, 64, crate::quality::MAX_RENDER_HEIGHT_PX);
        if self.out_w == w && self.out_h == h && self.geom.is_bare == self.is_bare {
            return 0;
        }
        let mut delta = 0i64;
        if self.out_w != w || self.out_h != h {
            let old_out = self.out_bytes as i64;
            let (tex, view, new_out) =
                controller::create_display_target(device, "sonora_biolite_cda9887_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let geom = BioliteAlpineCda9887Geometry::compute(w, h, self.is_bare);
        self.geom = geom;
        delta += self.rebuild_ink_tex(device, geom);
        self.rebuild_bg(device);
        delta
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("cda9887_view".into(), self.view_mode as f32),
            ("cda9887_illum".into(), self.illum_idx as f32),
            ("phosphor_core".into(), self.phosphor_core),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn biolite_cda9887_bottom_iso_labels_and_top_pills_never_overlap() {
        let font = load_cda9887_biolite_font();
        for &(w, h, is_bare) in &[
            (803u32, 219u32, false), // 1920x1080 FrontFaceplate2D
            (934, 255, false),       // 5120x1440 FrontFaceplate2D
            (1920, 1080, true),      // 1080p BareSpectrum
            (5120, 1440, true),      // 5K BareSpectrum
            (390, 844, true),        // narrow soak portrait
        ] {
            let g = BioliteAlpineCda9887Geometry::compute(w, h, is_bare);
            for i in 0..2 {
                assert!(
                    g.pill_boxes[i][2] <= g.pill_boxes[i + 1][0],
                    "{w}x{h} top pills {i} and {} overlapped",
                    i + 1
                );
            }
            let labels = g.mode0_iso_label_bounds(font.as_ref());
            if w >= 803 {
                assert_eq!(labels.len(), 11, "{w}x{h} bare={is_bare} should display all 11 ISO labels");
            }
            for (i, (la, _, _, _, ba)) in labels.iter().enumerate() {
                for (lb, _, _, _, bb) in labels.iter().skip(i + 1) {
                    assert!(
                        !ba.overlaps(bb),
                        "{w}x{h} bare={is_bare} ISO labels {la} ({ba:?}) and {lb} ({bb:?}) overlapped"
                    );
                }
            }
        }
        // Verify extreme narrow minimum does not panic
        let _ = BioliteAlpineCda9887Geometry::compute(128, 64, false);
        let _ = BioliteAlpineCda9887Geometry::compute(128, 64, true);
    }

    #[test]
    fn biolite_cda9887_5k_bare_fits_within_64mib_preset_vram_cap() {
        let g = BioliteAlpineCda9887Geometry::compute(5120, 1440, true);
        let out_bytes = (g.total_w as u64) * (g.total_h as u64) * 8;
        let ink_bytes = (g.total_w as u64) * ((g.top_strip_h + g.bot_strip_h) as u64);
        let total = out_bytes + ink_bytes + std::mem::size_of::<BioliteAlpineCda9887Uniform>() as u64;
        assert!(
            total <= crate::MAX_PRESET_VRAM_BYTES,
            "5K bare VRAM {total} > {}",
            crate::MAX_PRESET_VRAM_BYTES
        );
    }
}
