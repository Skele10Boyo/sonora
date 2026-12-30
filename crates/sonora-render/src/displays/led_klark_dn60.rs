use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{
    self, DiegeticBounceLight, DisplayController, DisplayProvider,
};
use crate::displays::flagship_wave16::iec_a_weighting_db;
use crate::faceplates::klark_dn60::{
    DN60_ISO_FREQS_HZ, DN60_ISO_LABELS, DN60_NUM_ISO_BANDS, DN60_NUM_ROWS, DN60_TOTAL_COLS,
};
use crate::glb_scene::GlbScene;

pub const DN60_LED_NUM_ROWS: i32 = DN60_NUM_ROWS as i32; // 16 rows: 0 bottom .. 15 top
pub const DN60_LED_TOTAL_COLS: usize = DN60_TOTAL_COLS; // 30 ISO 1/3-oct + 31st OVERALL (O/L)
const PEAK_HOLD_SEC: f32 = 1.60;
const PEAK_DECAY_PER_SEC: f32 = 0.28;
const DN60_DISPLAY_CAL_DB: f32 = 9.5; // Maps normalized music RMS cleanly into -6..+4 dB LED window

/// Axis-aligned bounding box of a rasterized ISO bottom label (`[x0, y0, x1, y1]`).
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

/// Exact integer-snapped `1:1` physical-pixel geometry for the Klark Teknik DN60
/// 30 ISO 1/3-octave + 31st `OVERALL` (`O/L`) ruby-crimson GaAsP LED matrix.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct LedKlarkDn60Geometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub header_rule_y: u32,
    pub left_lad_x0: u32,
    pub left_lad_w: u32,
    pub grid_x0: u32,
    pub grid_w: u32,
    pub band_w: u32,
    pub div_x0: u32,
    pub div_w: u32,
    pub overall_x0: u32,
    pub overall_w: u32,
    pub right_lad_x0: u32,
    pub right_lad_w: u32,
    pub grid_y0: u32,
    pub grid_h: u32,
    /// Top status boxed pill rects `[x0, y0, x1, y1]`:
    /// `0`=`DN60 RTA`, `1`=`MIC`, `2`=`A-WTG`, `3`=`1 dB`, `4`=`2 dB`,
    /// `5`=`FAST`, `6`=`MED`, `7`=`SLOW`, `8`=`PEAK`, `9`=`MAX HOLD`, `10`=`MEM`.
    pub status_boxes: [[f32; 4]; 11],
}

impl LedKlarkDn60Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let w_f = tw as f32;
        let h_f = th as f32;

        // Compact ink strips keep 5120x1440 BareSpectrum well below 64 MiB MAX_PRESET_VRAM_BYTES.
        let top_strip_h = ((h_f * 0.120).round() as u32)
            .clamp(24, if is_bare { 116 } else { 36 });
        let bot_strip_h = ((h_f * 0.185).round() as u32)
            .clamp(32, if is_bare { 132 } else { 48 });
        let grid_y0 = top_strip_h;
        let grid_h = th.saturating_sub(top_strip_h + bot_strip_h).max(96);
        let header_rule_y = top_strip_h.saturating_sub(3).max(1);

        let (pad_x, lad_w, div_w) = if is_bare {
            let px = ((w_f * 0.015).round() as u32).clamp(18, 96);
            let lw = ((w_f * 0.044).round() as u32).clamp(72, 216);
            let dw = ((w_f * 0.012).round() as u32).clamp(12, 64);
            (px, lw, dw)
        } else {
            let px = ((w_f * 0.008).round() as u32).clamp(4, 12);
            let lw = ((w_f * 0.084).round() as u32).clamp(58, 88);
            let dw = ((w_f * 0.017).round() as u32).clamp(10, 18);
            (px, lw, dw)
        };

        let avail = tw.saturating_sub(2 * pad_x + 2 * lad_w + div_w).max(320);
        // 30 ISO 1/3-octave columns + wider 31st OVERALL (O/L) column (~1.32x band_w)
        let band_w = ((avail as f32 / 31.32).floor() as u32).max(10);
        let grid_w = band_w * (DN60_NUM_ISO_BANDS as u32);
        let overall_w = ((band_w as f32 * 1.32).round() as u32).max(band_w + 3);
        let active_span = lad_w + grid_w + div_w + overall_w + lad_w;
        let left_lad_x0 = tw.saturating_sub(active_span) / 2;
        let grid_x0 = left_lad_x0 + lad_w;
        let div_x0 = grid_x0 + grid_w;
        let overall_x0 = div_x0 + div_w;
        let right_lad_x0 = overall_x0 + overall_w;

        // Top boxed status indicators spanning strictly inside [grid_x0 .. grid_x0 + grid_w]
        let row_h = ((top_strip_h as f32 * 0.56).round()).clamp(13.0, 48.0);
        let row_y0 = (((top_strip_h as f32 - 4.0) - row_h) * 0.5).round().max(2.0);
        let row_y1 = row_y0 + row_h;

        let span_w = (grid_w as f32).max(280.0);
        let gap = (span_w * 0.0085).round().max(3.0);
        let weights: [f32; 11] = [
            1.60, 0.88, 1.08, 0.90, 0.90, 0.92, 0.88, 0.96, 0.96, 1.52, 1.15,
        ];
        let w_sum: f32 = weights.iter().sum();
        let usable = (span_w - gap * 10.0).max(220.0);
        let mut status_boxes = [[0.0_f32; 4]; 11];
        let mut cx = grid_x0 as f32;
        for (i, &wt) in weights.iter().enumerate() {
            let bw = (usable * (wt / w_sum)).floor().max(18.0);
            status_boxes[i] = [cx, row_y0, cx + bw, row_y1];
            cx += bw + gap;
        }

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            top_strip_h,
            bot_strip_h,
            header_rule_y,
            left_lad_x0,
            left_lad_w: lad_w,
            grid_x0,
            grid_w,
            band_w,
            div_x0,
            div_w,
            overall_x0,
            overall_w,
            right_lad_x0,
            right_lad_w: lad_w,
            grid_y0,
            grid_h,
            status_boxes,
        }
    }

    /// Computes exact font size and center Y for both staggered tiers of bottom ISO labels.
    #[inline]
    pub fn bottom_label_metrics(&self) -> (f32, f32, f32) {
        let bot_h = self.bot_strip_h as f32;
        let px_size = (bot_h * 0.255).clamp(7.0, 24.0).min(self.band_w as f32 * 0.48);
        let tier0_cy = self.top_strip_h as f32 + (bot_h * 0.34).round();
        let tier1_cy = self.top_strip_h as f32 + (bot_h * 0.74).round();
        (px_size, tier0_cy, tier1_cy)
    }

    /// Computes bounding boxes for all 30 staggered ISO frequency labels + `O/L` label
    /// using the supplied `fontdue::Font` (or conservative fallback metrics).
    pub fn iso_label_bounds(&self, font: Option<&fontdue::Font>) -> Vec<(String, LabelBounds)> {
        let (px_size, tier0_cy, tier1_cy) = self.bottom_label_metrics();
        let mut out = Vec::with_capacity(DN60_TOTAL_COLS);
        let max_tier_w = (self.band_w as f32 * 1.92).max(16.0);
        for (i, lbl) in DN60_ISO_LABELS.iter().enumerate() {
            let (used_sz, used_tr) = fit_font_size(lbl, font, px_size, 0.08, max_tier_w);
            let w = measure_text(lbl, font, used_sz, used_tr);
            let cx = self.grid_x0 as f32 + (i as f32 + 0.5) * self.band_w as f32;
            let cy = if i % 2 == 0 { tier0_cy } else { tier1_cy };
            let hh = used_sz * 0.44;
            out.push((
                (*lbl).to_string(),
                LabelBounds {
                    x0: cx - w * 0.5,
                    y0: cy - hh,
                    x1: cx + w * 0.5,
                    y1: cy + hh,
                },
            ));
        }
        let ol_max_w = (self.overall_w as f32 + self.div_w as f32 * 0.5).max(18.0);
        let (ol_sz, ol_tr) = fit_font_size("O/L", font, px_size * 1.05, 0.12, ol_max_w);
        let ol_w = measure_text("O/L", font, ol_sz, ol_tr);
        let ol_cx = self.overall_x0 as f32 + self.overall_w as f32 * 0.5;
        let ol_cy = tier0_cy;
        out.push((
            "O/L".to_string(),
            LabelBounds {
                x0: ol_cx - ol_w * 0.5,
                y0: ol_cy - ol_sz * 0.44,
                x1: ol_cx + ol_w * 0.5,
                y1: ol_cy + ol_sz * 0.44,
            },
        ));
        out
    }
}

/// Maps a calibrated dB reading onto the DN60 16-row LED bar (`0.0` .. `1.0`).
/// - `1 dB` scale (`res_2db == false`): `+6 .. -9 dB` across rows `15 .. 0` (`16 dB` span).
/// - `2 dB` scale (`res_2db == true`): `+6 .. -24 dB` across rows `15 .. 0` (`32 dB` span).
#[inline]
pub fn map_db_to_dn60_norm(db: f32, res_2db: bool) -> f32 {
    if !db.is_finite() {
        return 0.0;
    }
    if res_2db {
        ((db + 26.0) / 32.0).clamp(0.0, 1.0)
    } else {
        ((db + 10.0) / 16.0).clamp(0.0, 1.0)
    }
}

/// Authentic DN60 attack / release rates `(attack_rate, release_rate)` for `RESP 1/2/3` and `AVG/PK`.
#[inline]
pub fn dn60_resp_rates(resp_mode: u8, peak_detector: bool) -> (f32, f32) {
    let (atk, rel) = match resp_mode {
        0 => (26.0_f32, 6.2_f32), // 1 FAST
        2 => (4.2_f32, 1.25_f32), // 3 SLOW
        _ => (10.5_f32, 2.8_f32), // 2 MED
    };
    if peak_detector {
        (atk * 1.9, rel * 0.55)
    } else {
        (atk, rel)
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct LedKlarkDn60Uniform {
    /// `[total_w, total_h, top_strip_h, bot_strip_h]`
    pub canvas: [f32; 4],
    /// `[left_lad_x0, left_lad_w, grid_x0, grid_w]`
    pub horiz_a: [f32; 4],
    /// `[div_x0, div_w, overall_x0, overall_w]`
    pub horiz_b: [f32; 4],
    /// `[right_lad_x0, right_lad_w, grid_y0, grid_h]`
    pub horiz_c: [f32; 4],
    /// `[header_rule_y, band_w, intensity_gain, is_bare_01]`
    pub metrics: [f32; 4],
    /// `[input_mic_01, a_weight_01, res_2db_01, resp_mode_f]`
    pub state_a: [f32; 4],
    /// `[detector_peak_01, max_hold_01, active_mem_i, 0.0]`
    pub state_b: [f32; 4],
    /// 31 live smoothed levels `[0..1]` (`0..30` ISO 1/3-octave + `30` `OVERALL`).
    pub levels_31: [[f32; 4]; 8],
    /// 31 `MAX HOLD` held peak caps `[0..1]` (exact `0.0` in silence).
    pub peaks_31: [[f32; 4]; 8],
    /// 31 stored `MEM 1..3` comparison levels `[0..1]` (`0.0` when overlay inactive).
    pub mem_31: [[f32; 4]; 8],
    /// 11 top status indicator boxes `[x0, y0, x1, y1]`.
    pub status_boxes: [[f32; 4]; 11],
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

pub fn load_dn60_led_font() -> Option<fontdue::Font> {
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
    let mut size = px_size.round().max(6.5);
    let mut track = tracking;
    let measured = measure_text(text, font, size, track);
    if measured > max_width_px && measured > 1.0 {
        let shrink = (max_width_px / measured).clamp(0.42, 1.0);
        size = (size * shrink).floor().max(6.0);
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
) {
    let (size, track) = if let Some(max_w) = max_width_px {
        fit_font_size(text, font, px_size, tracking, max_w)
    } else {
        (px_size.round().max(6.5), tracking)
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
                    if dx < 0 || dx >= bw as i32 {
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
    ((hz.clamp(20.0, 20_000.0) / 20.0).ln() / (1000.0_f32).ln()).clamp(0.0, 1.0)
}

fn sample_third_octave_lin(spec_512: &[f32; 512], fc: f32, band_idx: usize) -> f32 {
    // Standard IEC/ISO 1/3-octave band edges: fc * 2^(-1/6) .. fc * 2^(+1/6)
    let f_lo = (fc * 0.890_898_7).max(20.0);
    let f_hi = (fc * 1.122_462).min(20_000.0);
    let bin_lo = (freq_to_log01(f_lo) * 511.0).floor().clamp(0.0, 511.0) as usize;
    let bin_hi = (freq_to_log01(f_hi) * 511.0).ceil().clamp(bin_lo as f32, 511.0) as usize;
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
    let raw = peak * 0.62 + avg * 0.38;
    // Gentle HF tilt compensation so 20 Hz..20 kHz music reads balanced on a studio RTA
    let oct_from_1k = (fc / 1000.0).log2();
    let tilt_db = 1.65 * oct_from_1k;
    let _ = band_idx;
    let tilted = raw * 10.0_f32.powf(tilt_db / 20.0);
    if raw <= 5.0e-4 {
        0.0
    } else {
        tilted.clamp(0.0, 1.8)
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    out_w: u32,
    out_h: u32,
    is_bare: bool,
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::KlarkDn60Rt60`.
pub struct LedKlarkDn60Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl LedKlarkDn60Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_led_dn60_bgl"),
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
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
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
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("led_klark_dn60_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/led_klark_dn60.wgsl").into()),
        });
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("led_klark_dn60_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for LedKlarkDn60Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::KlarkDn60Rt60
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(LedKlarkDn60Controller::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel controller for the Klark Teknik DN60 `31 x 16` ruby-crimson GaAsP LED matrix.
pub struct LedKlarkDn60Controller {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    uniform_buf: wgpu::Buffer,
    tex: wgpu::Texture,
    view: wgpu::TextureView,
    out_w: u32,
    out_h: u32,
    out_bytes: u64,

    led_font: Option<fontdue::Font>,
    top_bot_tex: wgpu::Texture,
    top_bot_view: wgpu::TextureView,
    top_bot_w: u32,
    top_bot_h: u32,
    top_bot_cpu: Vec<u8>,

    ladder_tex: wgpu::Texture,
    ladder_view: wgpu::TextureView,
    ladder_w: u32,
    ladder_h: u32,
    ladder_cpu: Vec<u8>,
    ink_bytes: u64,
    ink_upload_dirty: bool,
    ink_key: Option<InkCacheKey>,
    bg: wgpu::BindGroup,

    geom: LedKlarkDn60Geometry,

    // KLARK_DN60_PARAMS (Tune popover sync & front-panel mirrors)
    input_mic: bool,
    a_weighting: bool,
    res_2db: bool,
    resp_mode: u8, // 0=1 FAST, 1=2 MED, 2=3 SLOW
    peak_detector: bool,
    max_hold_on: bool,
    active_memory_i: i32,
    mem_curve_31: [f32; DN60_LED_TOTAL_COLS],
    ref_offset_db: f32,
    intensity_gain: f32,
    last_clear_epoch: u32,
    is_bare_viewport: bool,

    // 30 ISO 1/3-octave + 31st OVERALL ballistics & peak-hold (exact 0.0 on cold boot / silence)
    levels_31: [f32; DN60_LED_TOTAL_COLS],
    peaks_31: [f32; DN60_LED_TOTAL_COLS],
    timers_31: [f32; DN60_LED_TOTAL_COLS],
    silence_sec: f32,
    bounce_energy: f32,
}

impl LedKlarkDn60Controller {
    fn new(
        device: &wgpu::Device,
        bgl: wgpu::BindGroupLayout,
        pipeline: wgpu::ComputePipeline,
    ) -> Self {
        let init_w = 820_u32;
        let init_h = 240_u32;
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_led_dn60_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_led_dn60_uniform"),
            size: std::mem::size_of::<LedKlarkDn60Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let (top_bot_tex, top_bot_view, tb_b) =
            create_r8_tex(device, "sonora_led_dn60_top_bot_ink", 1, 1);
        let (ladder_tex, ladder_view, ld_b) =
            create_r8_tex(device, "sonora_led_dn60_ladder_ink", 1, 1);
        let bg = Self::build_bg(
            device,
            &bgl,
            &view,
            &uniform_buf,
            &top_bot_view,
            &ladder_view,
        );
        let geom = LedKlarkDn60Geometry::compute(init_w, init_h, false);

        Self {
            bgl,
            pipeline,
            uniform_buf,
            tex,
            view,
            out_w: init_w,
            out_h: init_h,
            out_bytes,
            led_font: load_dn60_led_font(),
            top_bot_tex,
            top_bot_view,
            top_bot_w: 1,
            top_bot_h: 1,
            top_bot_cpu: Vec::new(),
            ladder_tex,
            ladder_view,
            ladder_w: 1,
            ladder_h: 1,
            ladder_cpu: Vec::new(),
            ink_bytes: tb_b + ld_b,
            ink_upload_dirty: false,
            ink_key: None,
            bg,
            geom,
            input_mic: false,
            a_weighting: false,
            res_2db: false,
            resp_mode: 1,
            peak_detector: false,
            max_hold_on: true,
            active_memory_i: -1,
            mem_curve_31: [0.0; DN60_LED_TOTAL_COLS],
            ref_offset_db: 0.0,
            intensity_gain: 1.0,
            last_clear_epoch: 0,
            is_bare_viewport: false,
            levels_31: [0.0; DN60_LED_TOTAL_COLS],
            peaks_31: [0.0; DN60_LED_TOTAL_COLS],
            timers_31: [0.0; DN60_LED_TOTAL_COLS],
            silence_sec: 0.0,
            bounce_energy: 0.0,
        }
    }

    fn build_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_view: &wgpu::TextureView,
        uniform_buf: &wgpu::Buffer,
        top_bot_view: &wgpu::TextureView,
        ladder_view: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_led_dn60_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(out_view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(top_bot_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(ladder_view),
                },
            ],
        })
    }

    fn rebuild_ink_cpu(&mut self, device: &wgpu::Device, geom: LedKlarkDn60Geometry) -> i64 {
        let tb_w = geom.total_w.max(1);
        let tb_h = (geom.top_strip_h + geom.bot_strip_h).max(1);
        let ld_w = (geom.left_lad_w + geom.right_lad_w).max(2);
        let ld_h = geom.grid_h.max(1);

        let old_bytes = self.ink_bytes as i64;
        if self.top_bot_w != tb_w || self.top_bot_h != tb_h {
            let (t, v, b) = create_r8_tex(device, "sonora_led_dn60_top_bot_ink", tb_w, tb_h);
            self.top_bot_tex = t;
            self.top_bot_view = v;
            self.top_bot_w = tb_w;
            self.top_bot_h = tb_h;
            self.ink_bytes = b + (self.ladder_w as u64) * (self.ladder_h as u64);
        }
        if self.ladder_w != ld_w || self.ladder_h != ld_h {
            let (t, v, b) = create_r8_tex(device, "sonora_led_dn60_ladder_ink", ld_w, ld_h);
            self.ladder_tex = t;
            self.ladder_view = v;
            self.ladder_w = ld_w;
            self.ladder_h = ld_h;
            self.ink_bytes = (self.top_bot_w as u64) * (self.top_bot_h as u64) + b;
        }

        let tw = tb_w as usize;
        let th = tb_h as usize;
        self.top_bot_cpu.resize(tw * th, 0);
        self.top_bot_cpu.fill(0);

        let lw = ld_w as usize;
        let lh = ld_h as usize;
        self.ladder_cpu.resize(lw * lh, 0);
        self.ladder_cpu.fill(0);

        let font = self.led_font.as_ref();

        // 1. Top strip boxed status legends
        let status_labels: [&str; 11] = [
            "DN60 RTA", "MIC", "A-WTG", "1 dB", "2 dB", "FAST", "MED", "SLOW", "PEAK", "MAX HOLD",
            "MEM",
        ];
        for (i, label) in status_labels.iter().enumerate() {
            let b = geom.status_boxes[i];
            let bh = b[3] - b[1];
            let bw = b[2] - b[0];
            rasterize_text_r8(
                &mut self.top_bot_cpu,
                tw,
                th,
                label,
                font,
                (b[0] + b[2]) * 0.5,
                (b[1] + b[3]) * 0.5,
                (bh * 0.48).clamp(6.8, 22.0),
                0.15,
                0,
                Some((bw - 4.0).max(10.0)),
            );
        }

        // Top scale sub-headers directly above dual left (`2dB | 1dB`) & right (`1dB | 2dB` O/L) ladders
        let top_cy = (geom.top_strip_h as f32 * 0.46).round();
        let top_hdr_sz = (geom.top_strip_h as f32 * 0.25).clamp(6.5, 22.0);
        let ll_x0 = geom.left_lad_x0 as f32;
        let ll_hw = geom.left_lad_w as f32 * 0.5;
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "2dB",
            font,
            ll_x0 + ll_hw * 0.5,
            top_cy,
            top_hdr_sz,
            0.05,
            0,
            Some((ll_hw - 3.0).max(16.0)),
        );
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "1dB",
            font,
            ll_x0 + ll_hw * 1.5,
            top_cy,
            top_hdr_sz,
            0.05,
            0,
            Some((ll_hw - 3.0).max(16.0)),
        );

        let rl_x0 = geom.right_lad_x0 as f32;
        let rl_hw = geom.right_lad_w as f32 * 0.5;
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "1dB",
            font,
            rl_x0 + rl_hw * 0.5,
            top_cy,
            top_hdr_sz,
            0.05,
            0,
            Some((rl_hw - 3.0).max(16.0)),
        );
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "2dB",
            font,
            rl_x0 + rl_hw * 1.5,
            top_cy,
            top_hdr_sz,
            0.05,
            0,
            Some((rl_hw - 3.0).max(16.0)),
        );

        // "+10dB" tag centered above the 31st OVERALL column
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "+10dB",
            font,
            geom.overall_x0 as f32 + geom.overall_w as f32 * 0.5,
            top_cy,
            top_hdr_sz * 0.90,
            0.05,
            0,
            Some((geom.overall_w as f32 + geom.div_w as f32 * 0.4).max(20.0)),
        );

        // 2. Bottom staggered two-tier ISO 1/3-octave frequency labels (25..20k) + Hz + O/L
        let (freq_px, tier0_cy, tier1_cy) = geom.bottom_label_metrics();
        let max_tier_w = (geom.band_w as f32 * 1.92).max(16.0);
        for (i, label) in DN60_ISO_LABELS.iter().enumerate() {
            let cx = geom.grid_x0 as f32 + (i as f32 + 0.5) * geom.band_w as f32;
            let cy = if i % 2 == 0 { tier0_cy } else { tier1_cy };
            rasterize_text_r8(
                &mut self.top_bot_cpu,
                tw,
                th,
                label,
                font,
                cx,
                cy,
                freq_px,
                0.08,
                0,
                Some(max_tier_w),
            );
        }
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "O/L",
            font,
            geom.overall_x0 as f32 + geom.overall_w as f32 * 0.5,
            tier0_cy,
            freq_px * 1.05,
            0.12,
            0,
            Some((geom.overall_w as f32 + geom.div_w as f32 * 0.5).max(18.0)),
        );
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "Hz",
            font,
            ll_x0 + geom.left_lad_w as f32 - 6.0,
            tier0_cy,
            freq_px * 0.95,
            0.08,
            1,
            Some((geom.left_lad_w as f32 - 8.0).max(14.0)),
        );
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "dB",
            font,
            rl_x0 + 6.0,
            tier0_cy,
            freq_px * 0.95,
            0.08,
            -1,
            Some((geom.right_lad_w as f32 - 8.0).max(14.0)),
        );
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "OVERALL",
            font,
            geom.overall_x0 as f32,
            tier1_cy,
            freq_px * 0.78,
            0.08,
            -1,
            Some((geom.overall_w as f32 + geom.right_lad_w as f32 - 4.0).max(28.0)),
        );

        // 3. Dual Left (2dB | 1dB) and Right (+10 dB OVERALL 1dB | 2dB) vertical calibration graticules
        let grid_h_f = geom.grid_h as f32;
        let row_h = grid_h_f / DN60_LED_NUM_ROWS as f32;
        let lad_px = (row_h * 1.15)
            .clamp(6.8, 22.0)
            .min(ll_hw * 0.48);
        let min_cy = lad_px * 0.56;
        let max_cy = (grid_h_f - lad_px * 0.56).max(min_cy);
        let row_cy = |row_idx: i32| -> f32 {
            (grid_h_f - (row_idx as f32 + 0.5) * row_h).clamp(min_cy, max_cy)
        };

        let rows_and_labels: [(i32, &str, &str, &str, &str); 6] = [
            (15, "+6", "+6", "+16", "+16"),
            (12, "0", "+3", "+13", "+10"),
            (9, "-6", "0", "+10", "+4"),
            (6, "-12", "-3", "+7", "-2"),
            (3, "-18", "-6", "+4", "-8"),
            (0, "-24", "-9", "+1", "-14"),
        ];
        let right_base_x = geom.left_lad_w as f32;
        for &(row_idx, l_2db, l_1db, r_1db, r_2db) in &rows_and_labels {
            let cy = row_cy(row_idx);
            // Left outer: 2dB scale
            rasterize_text_r8(
                &mut self.ladder_cpu,
                lw,
                lh,
                l_2db,
                font,
                ll_hw - 3.0,
                cy,
                lad_px,
                0.04,
                1,
                Some((ll_hw - 4.0).max(12.0)),
            );
            // Left inner: 1dB scale
            rasterize_text_r8(
                &mut self.ladder_cpu,
                lw,
                lh,
                l_1db,
                font,
                geom.left_lad_w as f32 - 6.5,
                cy,
                lad_px,
                0.04,
                1,
                Some((ll_hw - 7.5).max(12.0)),
            );
            // Right inner: +10 dB OVERALL 1dB scale
            rasterize_text_r8(
                &mut self.ladder_cpu,
                lw,
                lh,
                r_1db,
                font,
                right_base_x + 6.5,
                cy,
                lad_px,
                0.04,
                -1,
                Some((rl_hw - 7.5).max(12.0)),
            );
            // Right outer: +10 dB OVERALL 2dB scale
            rasterize_text_r8(
                &mut self.ladder_cpu,
                lw,
                lh,
                r_2db,
                font,
                right_base_x + rl_hw + 3.0,
                cy,
                lad_px,
                0.04,
                -1,
                Some((rl_hw - 4.0).max(12.0)),
            );
        }

        self.ink_upload_dirty = true;
        self.ink_bytes as i64 - old_bytes
    }
}

impl DisplayController for LedKlarkDn60Controller {
    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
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
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.ladder_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &self.ladder_cpu,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(self.ladder_w),
                    rows_per_image: Some(self.ladder_h),
                },
                wgpu::Extent3d {
                    width: self.ladder_w,
                    height: self.ladder_h,
                    depth_or_array_layers: 1,
                },
            );
            self.ink_upload_dirty = false;
        }

        let dt = dt_sec.clamp(0.0, 0.05);
        let (atk_rate, rel_rate) = dn60_resp_rates(self.resp_mode, self.peak_detector);
        let atk_alpha = 1.0 - (-dt * atk_rate).exp();
        let rel_alpha = 1.0 - (-dt * rel_rate).exp();

        let mut max_raw = 0.0_f32;
        let mut overall_sq = 0.0_f32;
        let mut targets = [0.0_f32; DN60_LED_TOTAL_COLS];
        let has_iso31 = controller::snapshot_has_iso31(snap);
        let spec = &snap.bands_512_mid;
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        for bi in 0..DN60_NUM_ISO_BANDS {
            let fc = DN60_ISO_FREQS_HZ[bi];
            let (mut lin, gate_thresh, cal_db) = if has_iso31 {
                let iso_idx = bi + 1;
                let raw_lin = fin0(snap.iso31_mid[iso_idx])
                    .max(0.5 * (fin0(snap.iso31_l[iso_idx]) + fin0(snap.iso31_r[iso_idx])))
                    .max(0.0);
                let perc_boost = 1.0
                    + 0.18
                        * punch
                        * (fin0(snap.percussive_energy_31[iso_idx]) / (raw_lin + 1.0e-6))
                            .clamp(0.0, 1.0);
                let tilt_db = 1.15 * (fc / 1000.0).log2();
                let tilted = raw_lin * perc_boost * 10.0_f32.powf(tilt_db / 20.0);
                max_raw = max_raw.max(raw_lin);
                (tilted, 1.0e-5, 27.5)
            } else {
                let l_v = sample_third_octave_lin(&snap.bands_512_l, fc, bi);
                let r_v = sample_third_octave_lin(&snap.bands_512_r, fc, bi);
                let m_v = sample_third_octave_lin(spec, fc, bi);
                let v = m_v.max(0.5 * (l_v + r_v));
                max_raw = max_raw.max(v);
                (v, 5.0e-4, DN60_DISPLAY_CAL_DB)
            };
            if lin > gate_thresh {
                if self.a_weighting {
                    lin *= 10.0_f32.powf(iec_a_weighting_db(fc) / 20.0);
                }
                overall_sq += lin * lin;
                let db = 20.0 * lin.max(1.0e-6).log10() + cal_db + self.ref_offset_db;
                targets[bi] = map_db_to_dn60_norm(db, self.res_2db);
            }
        }
        // 31st OVERALL (O/L) wideband power-sum column mapped onto the +10 dB-offset scale
        if overall_sq > 1.0e-6 {
            let cal_db = if has_iso31 { 27.5 } else { DN60_DISPLAY_CAL_DB };
            let ov_lin = overall_sq.sqrt();
            let ov_db = 20.0 * ov_lin.max(1.0e-6).log10() + cal_db + self.ref_offset_db;
            // Subtract 10 dB to align physically against the right-hand +10 dB-offset scale
            targets[30] = map_db_to_dn60_norm(ov_db - 10.0, self.res_2db);
        }

        let is_silent = controller::is_snapshot_silent(snap) && max_raw <= 5.0e-4;
        if is_silent {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }

        let mut sum_e = 0.0_f32;
        for (i, &tgt) in targets.iter().enumerate() {
            let cur = self.levels_31[i];
            let next = if tgt >= cur {
                cur + (tgt - cur) * atk_alpha
            } else {
                cur + (tgt - cur) * rel_alpha
            };
            self.levels_31[i] = next.clamp(0.0, 1.0);

            if self.max_hold_on {
                if self.levels_31[i] >= self.peaks_31[i] {
                    self.peaks_31[i] = self.levels_31[i];
                    self.timers_31[i] = PEAK_HOLD_SEC;
                } else if self.timers_31[i] > 0.0 {
                    self.timers_31[i] = (self.timers_31[i] - dt).max(0.0);
                } else {
                    self.peaks_31[i] =
                        (self.peaks_31[i] - PEAK_DECAY_PER_SEC * dt).max(self.levels_31[i]);
                }
            } else {
                self.peaks_31[i] = 0.0;
                self.timers_31[i] = 0.0;
            }
            sum_e += self.levels_31[i];
        }

        let target_bounce = (sum_e / DN60_LED_TOTAL_COLS as f32).clamp(0.0, 1.0);
        self.bounce_energy += (target_bounce - self.bounce_energy) * 0.25;

        // Mandatory Gate C true-zero silence decay across all 31 live columns AND all 31 MAX HOLD caps
        if self.silence_sec > 0.08 {
            let damp = (-dt / 0.040).exp();
            controller::damp_slice_f32(&mut self.levels_31, damp);
            controller::damp_slice_f32(&mut self.peaks_31, damp);
            controller::damp_slice_f32(&mut self.timers_31, damp);
            self.bounce_energy *= damp;
            if self.bounce_energy < 1.0e-4 {
                self.bounce_energy = 0.0;
            }
        }

        let pack31 = |arr: &[f32; DN60_LED_TOTAL_COLS]| -> [[f32; 4]; 8] {
            let mut out = [[0.0_f32; 4]; 8];
            for g in 0..8 {
                for c in 0..4 {
                    let idx = g * 4 + c;
                    if idx < DN60_LED_TOTAL_COLS {
                        out[g][c] = fin0(arr[idx]);
                    }
                }
            }
            out
        };

        let u = LedKlarkDn60Uniform {
            canvas: [
                self.geom.total_w as f32,
                self.geom.total_h as f32,
                self.geom.top_strip_h as f32,
                self.geom.bot_strip_h as f32,
            ],
            horiz_a: [
                self.geom.left_lad_x0 as f32,
                self.geom.left_lad_w as f32,
                self.geom.grid_x0 as f32,
                self.geom.grid_w as f32,
            ],
            horiz_b: [
                self.geom.div_x0 as f32,
                self.geom.div_w as f32,
                self.geom.overall_x0 as f32,
                self.geom.overall_w as f32,
            ],
            horiz_c: [
                self.geom.right_lad_x0 as f32,
                self.geom.right_lad_w as f32,
                self.geom.grid_y0 as f32,
                self.geom.grid_h as f32,
            ],
            metrics: [
                self.geom.header_rule_y as f32,
                self.geom.band_w as f32,
                self.intensity_gain,
                if self.geom.is_bare { 1.0 } else { 0.0 },
            ],
            state_a: [
                if self.input_mic { 1.0 } else { 0.0 },
                if self.a_weighting { 1.0 } else { 0.0 },
                if self.res_2db { 1.0 } else { 0.0 },
                self.resp_mode as f32,
            ],
            state_b: [
                if self.peak_detector { 1.0 } else { 0.0 },
                if self.max_hold_on { 1.0 } else { 0.0 },
                self.active_memory_i as f32,
                0.0,
            ],
            levels_31: pack31(&self.levels_31),
            peaks_31: pack31(&self.peaks_31),
            mem_31: if self.active_memory_i >= 0 {
                pack31(&self.mem_curve_31)
            } else {
                [[0.0; 4]; 8]
            },
            status_boxes: self.geom.status_boxes,
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_led_dn60_pass"),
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
        self.out_bytes + self.ink_bytes + std::mem::size_of::<LedKlarkDn60Uniform>() as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("dn60_ballistics", PresetParamValue::Choice(i)) => {
                    self.resp_mode = i.min(2) as u8;
                }
                ("dn60_scale_div", PresetParamValue::Choice(i)) => {
                    self.res_2db = i > 0;
                }
                ("dn60_a_weight", PresetParamValue::Choice(i)) => {
                    self.a_weighting = i > 0;
                }
                ("dn60_a_weight", PresetParamValue::Bool(b)) => {
                    self.a_weighting = b;
                }
                _ => {}
            }
        }
    }

    fn sync_klark_dn60_panel(
        &mut self,
        input_mic: bool,
        a_weighting: bool,
        res_2db: bool,
        resp_mode: u8,
        peak_detector: bool,
        max_hold_on: bool,
        clear_peaks_epoch: u32,
        active_memory: i32,
        mem_curve_31: [f32; 31],
        ref_offset_db: f32,
        intensity_gain: f32,
        is_bare_viewport: bool,
    ) {
        self.input_mic = input_mic;
        self.a_weighting = a_weighting;
        self.res_2db = res_2db;
        self.resp_mode = resp_mode.min(2);
        self.peak_detector = peak_detector;
        self.max_hold_on = max_hold_on;
        if clear_peaks_epoch != self.last_clear_epoch {
            self.last_clear_epoch = clear_peaks_epoch;
            self.peaks_31 = [0.0; DN60_LED_TOTAL_COLS];
            self.timers_31 = [0.0; DN60_LED_TOTAL_COLS];
        }
        self.active_memory_i = active_memory;
        self.mem_curve_31 = mem_curve_31;
        self.ref_offset_db = fin0(ref_offset_db).clamp(-16.0, 16.0);
        self.intensity_gain = fin0(intensity_gain).clamp(0.40, 1.20);
        self.is_bare_viewport = is_bare_viewport;
    }

    fn dn60_live_levels(&self) -> Option<[f32; 31]> {
        Some(self.levels_31)
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.56],
            color_power: [1.00, 0.12, 0.14, 0.04 + 0.52 * self.bounce_energy],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = width.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let h = height.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let key = InkCacheKey {
            out_w: w,
            out_h: h,
            is_bare: self.is_bare_viewport,
        };
        if self.out_w == w && self.out_h == h && self.ink_key == Some(key) {
            return 0;
        }

        let mut delta = 0i64;
        if self.out_w != w || self.out_h != h {
            let old_out = self.out_bytes as i64;
            let (tex, view, new_out) =
                controller::create_display_target(device, "sonora_led_dn60_out", w, h);
            self.tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }

        let geom = LedKlarkDn60Geometry::compute(w, h, self.is_bare_viewport);
        self.geom = geom;
        delta += self.rebuild_ink_cpu(device, geom);
        self.ink_key = Some(key);
        self.bg = Self::build_bg(
            device,
            &self.bgl,
            &self.view,
            &self.uniform_buf,
            &self.top_bot_view,
            &self.ladder_view,
        );
        delta
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("dn60_ballistics".into(), self.resp_mode as f32),
            ("dn60_scale_div".into(), if self.res_2db { 2.0 } else { 1.0 }),
            ("dn60_a_weight".into(), if self.a_weighting { 1.0 } else { 0.0 }),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dn60_resolution_mapping_and_resp_ballistics() {
        // 1 dB/div: +6 dB -> top (1.0), 0 dB -> 10/16 = 0.625, -9 dB -> 1/16 = 0.0625
        assert!((map_db_to_dn60_norm(6.0, false) - 1.0).abs() < 1.0e-5);
        assert!((map_db_to_dn60_norm(0.0, false) - 0.625).abs() < 1.0e-5);
        assert!((map_db_to_dn60_norm(-9.0, false) - 0.0625).abs() < 1.0e-5);
        assert_eq!(map_db_to_dn60_norm(-15.0, false), 0.0);

        // 2 dB/div: +6 dB -> 1.0, 0 dB -> 26/32 = 0.8125, -24 dB -> 2/32 = 0.0625
        assert!((map_db_to_dn60_norm(6.0, true) - 1.0).abs() < 1.0e-5);
        assert!((map_db_to_dn60_norm(0.0, true) - 0.8125).abs() < 1.0e-5);
        assert!((map_db_to_dn60_norm(-24.0, true) - 0.0625).abs() < 1.0e-5);
        assert_eq!(map_db_to_dn60_norm(-40.0, true), 0.0);

        // RESP 1 FAST > 2 MED > 3 SLOW; PEAK faster attack & slower decay than AVG
        let (af, rf) = dn60_resp_rates(0, false);
        let (am, rm) = dn60_resp_rates(1, false);
        let (asl, rsl) = dn60_resp_rates(2, false);
        assert!(af > am && am > asl);
        assert!(rf > rm && rm > rsl);
        let (amp, rmp) = dn60_resp_rates(1, true);
        assert!(amp > am && rmp < rm);
    }

    #[test]
    fn dn60_led_geometry_zero_iso_label_overlap_and_5k_vram_budget() {
        let font = load_dn60_led_font();
        for &(w, h, bare) in &[(827u32, 231u32, false), (966, 270, false), (5120, 1440, true)] {
            let g = LedKlarkDn60Geometry::compute(w, h, bare);
            assert_eq!(g.grid_x0, g.left_lad_x0 + g.left_lad_w);
            assert_eq!(g.div_x0, g.grid_x0 + g.grid_w);
            assert_eq!(g.overall_x0, g.div_x0 + g.div_w);
            assert_eq!(g.right_lad_x0, g.overall_x0 + g.overall_w);
            assert!(g.overall_w > g.band_w, "O/L column must be wider than ISO bands");
            assert!(g.right_lad_x0 + g.right_lad_w <= w);

            let labels = g.iso_label_bounds(font.as_ref());
            assert_eq!(labels.len(), DN60_TOTAL_COLS);
            for i in 0..labels.len() {
                for j in (i + 1)..labels.len() {
                    assert!(
                        !labels[i].1.overlaps(&labels[j].1),
                        "ISO labels '{}' {:?} and '{}' {:?} overlap at {w}x{h} (bare={bare})",
                        labels[i].0,
                        labels[i].1,
                        labels[j].0,
                        labels[j].1
                    );
                }
            }
            if bare && w == 5120 {
                let out_bytes = 5120_u64 * 1440 * 8;
                let tb_bytes = 5120_u64 * (g.top_strip_h + g.bot_strip_h) as u64;
                let ld_bytes = ((g.left_lad_w + g.right_lad_w) as u64) * (g.grid_h as u64);
                let total =
                    out_bytes + tb_bytes + ld_bytes + std::mem::size_of::<LedKlarkDn60Uniform>() as u64;
                assert!(
                    total <= crate::quality::MAX_PRESET_VRAM_BYTES,
                    "5K BareSpectrum VRAM {total} exceeds 64 MiB budget"
                );
            }
        }
    }
}
