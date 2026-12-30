use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{
    self, DiegeticBounceLight, DisplayController, DisplayProvider,
};
use crate::faceplates::pioneer_p99rs::{
    P99RsSourceKind, P99RS_ISO_31_FREQS_HZ, P99RS_OCTAVE_ANCHORS,
};
use crate::glb_scene::GlbScene;

const NUM_BANDS: usize = 31;
const PEAK_HOLD_SEC: f32 = 0.70;
const PEAK_DECAY_PER_SEC: f32 = 0.55;
const ATTACK_RATE: f32 = 24.0;
const RELEASE_RATE: f32 = 5.2;

/// Axis-aligned bounding box of a rasterized OEL label (`[x0, y0, x1, y1]`).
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

/// Exact integer-snapped `1:1` physical-pixel geometry for the Pioneer DEX-P99RS
/// pure-white & ice-sapphire OEL reference display.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct OelPioneerP99RsGeometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub header_rule_y: u32,
    pub plot_x0: u32,
    pub plot_w: u32,
    pub band_w: u32,
    pub plot_y0: u32,
    pub plot_h: u32,
    pub rta_y0: u32,
    /// Top header micro-pills `[x0, y0, x1, y1]`: `0`=`AUTO TA`, `1`=`4-WAY DSP`, `2`=`SOURCE DIRECT`.
    pub pill_boxes: [[f32; 4]; 3],
    pub title_x0: f32,
    pub title_font_px: f32,
    pub pill_font_px: f32,
    pub vol_x1: f32,
    pub vol_font_px: f32,
    pub freq_font_px: f32,
    pub freq_cy: f32,
}

impl OelPioneerP99RsGeometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(128, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(64, crate::quality::MAX_RENDER_HEIGHT_PX);
        let w_f = tw as f32;
        let h_f = th as f32;

        // Compact ink strips keep 5120x1440 BareSpectrum well below 64 MiB MAX_PRESET_VRAM_BYTES.
        let top_strip_h = ((h_f * 0.145).round() as u32)
            .clamp(22, if is_bare { 116 } else { 44 });
        let bot_strip_h = ((h_f * 0.135).round() as u32)
            .clamp(20, if is_bare { 104 } else { 40 });
        let plot_y0 = top_strip_h;
        let plot_h = th.saturating_sub(top_strip_h + bot_strip_h).max(40);
        let rta_y0 = plot_y0 + ((plot_h as f32) * 0.23).round() as u32;
        let header_rule_y = top_strip_h.saturating_sub(2).max(1);

        let pad_x = if is_bare {
            ((w_f * 0.016).round() as u32).clamp(16, 110)
        } else {
            ((w_f * 0.022).round() as u32).clamp(10, 28)
        };
        let avail_w = tw.saturating_sub(2 * pad_x).max(NUM_BANDS as u32 * 3);
        let band_w = (avail_w / NUM_BANDS as u32).max(3);
        let plot_w = band_w * NUM_BANDS as u32;
        let plot_x0 = tw.saturating_sub(plot_w) / 2;

        let th_f = top_strip_h as f32;
        let bh_f = bot_strip_h as f32;
        let title_font_px = (th_f * 0.36).clamp(8.5, if is_bare { 32.0 } else { 13.5 });
        let pill_font_px = (th_f * 0.27).clamp(7.0, if is_bare { 24.0 } else { 10.0 });
        let vol_font_px = (th_f * 0.36).clamp(8.5, if is_bare { 32.0 } else { 13.5 });
        let freq_font_px = (bh_f * 0.38).clamp(8.0, if is_bare { 30.0 } else { 13.0 });
        let freq_cy = top_strip_h as f32 + (bh_f * 0.52).round();

        let title_x0 = plot_x0 as f32;
        let vol_x1 = (plot_x0 + plot_w) as f32;

        // Allocate 3 clean boxed micro-pills between left source header and right VOL readout.
        let est_title_w = (title_font_px * 18.2).min(plot_w as f32 * 0.34);
        let est_vol_w = (vol_font_px * 13.0).min(plot_w as f32 * 0.24);
        let pill_gap = (th_f * 0.16).round().max(4.0);
        let pill_h = (th_f * 0.56).round().clamp(12.0, if is_bare { 56.0 } else { 22.0 });
        let pill_y0 = (((th_f - 3.0) - pill_h) * 0.5).round().max(2.0);
        let pill_y1 = pill_y0 + pill_h;

        let pills_start = (title_x0 + est_title_w + pill_gap * 2.2).round();
        let pills_limit = (vol_x1 - est_vol_w - pill_gap * 2.2).round();
        let avail_pills = (pills_limit - pills_start - pill_gap * 2.0).max(60.0);
        let w0 = (pill_font_px * 6.0).clamp(16.0, (avail_pills * 0.29).max(16.0));
        let w1 = (pill_font_px * 7.2).clamp(20.0, (avail_pills * 0.33).max(20.0));
        let w2 = (pill_font_px * 9.5).clamp(24.0, (avail_pills * 0.42).max(24.0));
        let scale_p = (avail_pills / (w0 + w1 + w2).max(1.0)).min(1.0);
        let bw0 = (w0 * scale_p).floor();
        let bw1 = (w1 * scale_p).floor();
        let bw2 = (w2 * scale_p).floor();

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
            plot_x0,
            plot_w,
            band_w,
            plot_y0,
            plot_h,
            rta_y0,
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

    pub fn octave_label_bounds(&self, font: Option<&fontdue::Font>) -> Vec<(String, LabelBounds)> {
        let mut out = Vec::with_capacity(P99RS_OCTAVE_ANCHORS.len());
        let max_w = (self.band_w as f32 * 2.75).max(20.0);
        for &(bi, lbl) in &P99RS_OCTAVE_ANCHORS {
            let (used_sz, used_tr) = fit_font_size(lbl, font, self.freq_font_px, 0.15, max_w);
            let w = measure_text(lbl, font, used_sz, used_tr);
            let raw_cx = self.plot_x0 as f32 + (bi as f32 + 0.5) * self.band_w as f32;
            let cx = raw_cx.clamp(w * 0.5 + 2.0, (self.total_w as f32) - w * 0.5 - 2.0);
            let hh = used_sz * 0.45;
            out.push((
                lbl.to_string(),
                LabelBounds {
                    x0: cx - w * 0.5,
                    y0: self.freq_cy - hh,
                    x1: cx + w * 0.5,
                    y1: self.freq_cy + hh,
                },
            ));
        }
        out
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct OelPioneerP99RsUniform {
    /// `[total_w, total_h, top_strip_h, bot_strip_h]`
    pub canvas: [f32; 4],
    /// `[plot_x0, plot_w, band_w, header_rule_y]`
    pub horiz: [f32; 4],
    /// `[plot_y0, plot_h, rta_y0, is_bare_01]`
    pub vert: [f32; 4],
    /// `[oel_mode, xover_on_01, xover_focus, auto_ta_on_01]`
    pub state_a: [f32; 4],
    /// `[oel_gain, phosphor_core, scope_gate, trigger_offset]`
    pub state_b: [f32; 4],
    /// `[l_rms_01, r_rms_01, l_peak_01, r_peak_01]`
    pub meters: [f32; 4],
    /// `[l_db_tenths, r_db_tenths, graticule_exc, scan_contrast]`
    pub meter_db: [f32; 4],
    /// 31 smoothed 1/3-octave RTA levels `[0..1]` (exact `0.0` in silence).
    pub levels_31: [[f32; 4]; 8],
    /// 31 floating peak-hold micro-caps `[0..1]` (exact `0.0` in silence).
    pub peaks_31: [[f32; 4]; 8],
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

pub fn load_p99rs_oel_font() -> Option<fontdue::Font> {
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
        let shrink = (max_width_px / measured).clamp(0.45, 1.0);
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

fn sample_third_octave_lin(
    spec_512: &[f32; 512],
    cqt_84: &[f32; 84],
    fc: f32,
    band_idx: usize,
) -> f32 {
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
    let mut cqt_pk = 0.0_f32;
    if fc < 1600.0 {
        let c_lo = (((f_lo / 32.703_197).max(1.0).log2() * 12.0).floor() as i32).clamp(0, 83)
            as usize;
        let c_hi = (((f_hi / 32.703_197).max(1.0).log2() * 12.0).ceil() as i32)
            .clamp(c_lo as i32, 83) as usize;
        for c in c_lo..=c_hi {
            cqt_pk = cqt_pk.max(fin0(cqt_84[c]).max(0.0));
        }
    }
    let tilt = 1.0 + (band_idx as f32 / (NUM_BANDS as f32)) * 0.42;
    let raw = (peak * 0.62 + avg * 0.38).max(cqt_pk * 0.85) * tilt;
    (raw * 1.18).clamp(0.0, 1.0)
}

#[inline]
fn lin_to_meter_01(lin: f32) -> f32 {
    if !lin.is_finite() || lin <= 1.0e-4 {
        return 0.0;
    }
    let db = 20.0 * lin.clamp(1.0e-4, 2.0).log10();
    ((db + 48.0) / 48.0).clamp(0.0, 1.0)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    w: u32,
    h: u32,
    is_bare: bool,
    vol_step: u8,
    source_idx: u8,
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::OelCarPioneerP99Rs`.
pub struct OelPioneerP99RsProvider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    font: Option<fontdue::Font>,
}

impl OelPioneerP99RsProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_oel_p99rs_bgl"),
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
            label: Some("oel_pioneer_p99rs_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/oel_pioneer_p99rs.wgsl").into(),
            ),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL oel_pioneer_p99rs] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for oel_pioneer_p99rs: {err}");
        }
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_oel_p99rs_pipeline"),
            layout: Some(&layout),
            module: &shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self {
            bgl,
            pipeline,
            font: load_p99rs_oel_font(),
        }
    }
}

impl DisplayProvider for OelPioneerP99RsProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::OelCarPioneerP99Rs
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(OelPioneerP99RsController::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
            self.font.clone(),
        ))
    }
}

/// Active-only `1:1` native-pixel compute controller for the Pioneer DEX-P99RS OEL display.
pub struct OelPioneerP99RsController {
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
    geom: OelPioneerP99RsGeometry,
    // Panel-synced state
    oel_mode: u8,
    xover_on: bool,
    xover_focus: u8,
    auto_ta_on: bool,
    oel_gain: f32,
    vol_step: u8,
    source_idx: u8,
    is_bare: bool,
    // Tune params
    phosphor_core: f32,
    graticule_exc: f32,
    scan_contrast: f32,
    // Live ballistics (all decay strictly to exact 0.0 in Gate C silence)
    levels_31: [f32; NUM_BANDS],
    peaks_31: [f32; NUM_BANDS],
    timers_31: [f32; NUM_BANDS],
    l_rms_01: f32,
    r_rms_01: f32,
    l_peak_01: f32,
    r_peak_01: f32,
    l_peak_timer: f32,
    r_peak_timer: f32,
    l_db_tenths: f32,
    r_db_tenths: f32,
    scope_gate: f32,
    bounce_energy: f32,
    silence_sec: f32,
}

impl OelPioneerP99RsController {
    fn new(
        device: &wgpu::Device,
        bgl: wgpu::BindGroupLayout,
        pipeline: wgpu::ComputePipeline,
        font: Option<fontdue::Font>,
    ) -> Self {
        let init_w = 806;
        let init_h = 214;
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_oel_p99rs_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_oel_p99rs_uniform"),
            size: std::mem::size_of::<OelPioneerP99RsUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = OelPioneerP99RsGeometry::compute(init_w, init_h, false);
        let tb_h = geom.top_strip_h + geom.bot_strip_h;
        let (top_bot_tex, top_bot_view, ink_bytes) =
            create_r8_tex(device, "sonora_oel_p99rs_ink_r8", init_w, tb_h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_oel_p99rs_bg"),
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
            oel_mode: 0,
            xover_on: true,
            xover_focus: 0,
            auto_ta_on: true,
            oel_gain: 1.0,
            vol_step: 50,
            source_idx: 0,
            is_bare: false,
            phosphor_core: 0.42,
            graticule_exc: 0.55,
            scan_contrast: 0.45,
            levels_31: [0.0; NUM_BANDS],
            peaks_31: [0.0; NUM_BANDS],
            timers_31: [0.0; NUM_BANDS],
            l_rms_01: 0.0,
            r_rms_01: 0.0,
            l_peak_01: 0.0,
            r_peak_01: 0.0,
            l_peak_timer: 0.0,
            r_peak_timer: 0.0,
            l_db_tenths: -999.0,
            r_db_tenths: -999.0,
            scope_gate: 0.0,
            bounce_energy: 0.0,
            silence_sec: 0.0,
        };
        let _ = this.rebuild_ink_cpu(device, geom);
        this
    }

    fn rebuild_bg(&mut self, device: &wgpu::Device) {
        self.bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_oel_p99rs_bg"),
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

    fn rebuild_ink_cpu(&mut self, device: &wgpu::Device, geom: OelPioneerP99RsGeometry) -> i64 {
        let old_bytes = self.ink_bytes as i64;
        let tb_w = geom.total_w.max(1);
        let tb_h = (geom.top_strip_h + geom.bot_strip_h).max(1);
        if self.top_bot_w != tb_w || self.top_bot_h != tb_h {
            let (tex, view, bytes) =
                create_r8_tex(device, "sonora_oel_p99rs_ink_r8", tb_w, tb_h);
            self.top_bot_tex = tex;
            self.top_bot_view = view;
            self.top_bot_w = tb_w;
            self.top_bot_h = tb_h;
            self.ink_bytes = bytes;
            self.rebuild_bg(device);
        }
        let bw = self.top_bot_w as usize;
        let bh = self.top_bot_h as usize;
        self.top_bot_cpu.resize(bw * bh, 0);
        self.top_bot_cpu.fill(0);

        let font = self.font.as_ref();
        let top_cy = ((geom.top_strip_h as f32 - 3.0) * 0.5).round();
        let src_kind = P99RsSourceKind::from_u8(self.source_idx);

        // Top-left master format telemetry header
        let max_title_w = (geom.pill_boxes[0][0] - geom.title_x0 - 6.0).max(60.0);
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            bw,
            bh,
            src_kind.oel_header(),
            font,
            geom.title_x0,
            top_cy,
            geom.title_font_px,
            0.22,
            -1,
            Some(max_title_w),
        );

        // 3 top boxed OEL micro-pills
        let pill_labels = ["AUTO TA", "4-WAY DSP", "SOURCE DIRECT"];
        for (i, lbl) in pill_labels.iter().enumerate() {
            let pb = geom.pill_boxes[i];
            let p_cx = 0.5 * (pb[0] + pb[2]);
            let p_cy = 0.5 * (pb[1] + pb[3]);
            let p_max_w = ((pb[2] - pb[0]) - 6.0).max(20.0);
            rasterize_text_r8(
                &mut self.top_bot_cpu,
                bw,
                bh,
                lbl,
                font,
                p_cx,
                p_cy,
                geom.pill_font_px,
                0.15,
                0,
                Some(p_max_w),
            );
        }

        // Top-right VOL XX / ATT -XX.X dB attenuator telemetry
        let vol_text = if self.vol_step == 0 {
            format!("VOL {:02} / ATT -INF dB", self.vol_step)
        } else {
            let abs_db = (62u8.saturating_sub(self.vol_step)) as f32;
            if abs_db < 0.05 {
                format!("VOL {:02} / ATT  0.0 dB", self.vol_step)
            } else {
                format!("VOL {:02} / ATT -{abs_db:.1} dB", self.vol_step)
            }
        };
        let max_vol_w = (geom.vol_x1 - geom.pill_boxes[2][2] - 8.0).max(60.0);
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            bw,
            bh,
            &vol_text,
            font,
            geom.vol_x1,
            top_cy,
            geom.vol_font_px,
            0.18,
            1,
            Some(max_vol_w),
        );

        // Bottom non-overlapping ISO octave anchors (20, 40, 80, 160, 315, 630, 1.25k, 2.5k, 5k, 10k, 20k)
        let max_lbl_w = (geom.band_w as f32 * 2.75).max(20.0);
        for &(bi, lbl) in &P99RS_OCTAVE_ANCHORS {
            let raw_cx = geom.plot_x0 as f32 + (bi as f32 + 0.5) * geom.band_w as f32;
            let (sz, tr) = fit_font_size(lbl, font, geom.freq_font_px, 0.15, max_lbl_w);
            let tw_lbl = measure_text(lbl, font, sz, tr);
            let cx = raw_cx.clamp(tw_lbl * 0.5 + 2.0, (geom.total_w as f32) - tw_lbl * 0.5 - 2.0);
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
            );
        }

        self.ink_key = Some(InkCacheKey {
            w: geom.total_w,
            h: geom.total_h,
            is_bare: geom.is_bare,
            vol_step: self.vol_step,
            source_idx: self.source_idx,
        });
        self.ink_upload_dirty = true;
        self.ink_bytes as i64 - old_bytes
    }
}

impl DisplayController for OelPioneerP99RsController {
    fn sync_pioneer_p99rs_panel(
        &mut self,
        oel_mode: u8,
        xover_on: bool,
        xover_focus: u8,
        auto_ta_on: bool,
        oel_gain: f32,
        vol_step: u8,
        source_idx: u8,
        is_bare_viewport: bool,
    ) {
        self.oel_mode = oel_mode.min(2);
        self.xover_on = xover_on;
        self.xover_focus = xover_focus.min(4);
        self.auto_ta_on = auto_ta_on;
        self.oel_gain = if oel_gain.is_finite() {
            oel_gain.clamp(0.20, 1.20)
        } else {
            1.0
        };
        self.vol_step = vol_step.min(62);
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
        let want_key = InkCacheKey {
            w: self.geom.total_w,
            h: self.geom.total_h,
            is_bare: self.geom.is_bare,
            vol_step: self.vol_step,
            source_idx: self.source_idx,
        };
        if self.ink_key != Some(want_key) {
            // Re-rasterize top/bottom strip CPU bytes in-place when volume or source changes
            // (dimensions are already allocated by `ensure_resolution`).
            let geom = self.geom;
            let bw = self.top_bot_w as usize;
            let bh = self.top_bot_h as usize;
            if self.top_bot_cpu.len() == bw * bh {
                self.top_bot_cpu.fill(0);
                let font = self.font.as_ref();
                let top_cy = ((geom.top_strip_h as f32 - 3.0) * 0.5).round();
                let src_kind = P99RsSourceKind::from_u8(self.source_idx);
                let max_title_w = (geom.pill_boxes[0][0] - geom.title_x0 - 6.0).max(60.0);
                rasterize_text_r8(
                    &mut self.top_bot_cpu,
                    bw,
                    bh,
                    src_kind.oel_header(),
                    font,
                    geom.title_x0,
                    top_cy,
                    geom.title_font_px,
                    0.22,
                    -1,
                    Some(max_title_w),
                );
                let pill_labels = ["AUTO TA", "4-WAY DSP", "SOURCE DIRECT"];
                for (i, lbl) in pill_labels.iter().enumerate() {
                    let pb = geom.pill_boxes[i];
                    let p_cx = 0.5 * (pb[0] + pb[2]);
                    let p_cy = 0.5 * (pb[1] + pb[3]);
                    let p_max_w = ((pb[2] - pb[0]) - 6.0).max(20.0);
                    rasterize_text_r8(
                        &mut self.top_bot_cpu,
                        bw,
                        bh,
                        lbl,
                        font,
                        p_cx,
                        p_cy,
                        geom.pill_font_px,
                        0.15,
                        0,
                        Some(p_max_w),
                    );
                }
                let vol_text = if self.vol_step == 0 {
                    format!("VOL {:02} / ATT -INF dB", self.vol_step)
                } else {
                    let abs_db = (62u8.saturating_sub(self.vol_step)) as f32;
                    if abs_db < 0.05 {
                        format!("VOL {:02} / ATT  0.0 dB", self.vol_step)
                    } else {
                        format!("VOL {:02} / ATT -{abs_db:.1} dB", self.vol_step)
                    }
                };
                let max_vol_w = (geom.vol_x1 - geom.pill_boxes[2][2] - 8.0).max(60.0);
                rasterize_text_r8(
                    &mut self.top_bot_cpu,
                    bw,
                    bh,
                    &vol_text,
                    font,
                    geom.vol_x1,
                    top_cy,
                    geom.vol_font_px,
                    0.18,
                    1,
                    Some(max_vol_w),
                );
                let max_lbl_w = (geom.band_w as f32 * 2.75).max(20.0);
                for &(bi, lbl) in &P99RS_OCTAVE_ANCHORS {
                    let raw_cx = geom.plot_x0 as f32 + (bi as f32 + 0.5) * geom.band_w as f32;
                    let (sz, tr) = fit_font_size(lbl, font, geom.freq_font_px, 0.15, max_lbl_w);
                    let tw_lbl = measure_text(lbl, font, sz, tr);
                    let cx = raw_cx.clamp(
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
                    );
                }
                self.ink_key = Some(want_key);
                self.ink_upload_dirty = true;
            }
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

        let dt = dt_sec.clamp(0.0, 0.05);
        let atk_alpha = 1.0 - (-dt * ATTACK_RATE).exp();
        let rel_alpha = 1.0 - (-dt * RELEASE_RATE).exp();

        let mut max_raw = 0.0_f32;
        let mut targets = [0.0_f32; NUM_BANDS];
        for bi in 0..NUM_BANDS {
            let fc = P99RS_ISO_31_FREQS_HZ[bi];
            let l_v = sample_third_octave_lin(&snap.bands_512_l, &snap.cqt_84, fc, bi);
            let r_v = sample_third_octave_lin(&snap.bands_512_r, &snap.cqt_84, fc, bi);
            let m_v = sample_third_octave_lin(&snap.bands_512_mid, &snap.cqt_84, fc, bi);
            let lv = m_v.max(0.5 * (l_v + r_v));
            max_raw = max_raw.max(lv);
            targets[bi] = lv;
        }

        // Independent L / R waveform RMS & peak extraction for Mode 1, Mode 2, and ribbon scope gate
        let mut sq_l = 0.0_f32;
        let mut sq_r = 0.0_f32;
        let mut max_wave_l = 0.0_f32;
        let mut max_wave_r = 0.0_f32;
        for s_pair in &snap.pcm_lr {
            let l = fin0(s_pair[0]).abs();
            let r = fin0(s_pair[1]).abs();
            sq_l += l * l;
            sq_r += r * r;
            max_wave_l = max_wave_l.max(l);
            max_wave_r = max_wave_r.max(r);
        }
        let rms_l = (sq_l / snap.pcm_lr.len().max(1) as f32).sqrt();
        let rms_r = (sq_r / snap.pcm_lr.len().max(1) as f32).sqrt();
        let max_wave = max_wave_l.max(max_wave_r);

        let is_silent =
            controller::is_snapshot_silent(snap) && max_raw <= 5.0e-4 && max_wave <= 1.5e-3;
        if is_silent {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }

        // 31-band ballistics + peak hold
        let mut sum_e = 0.0_f32;
        for (i, &tgt) in targets.iter().enumerate() {
            let cur = self.levels_31[i];
            let next = if tgt >= cur {
                cur + (tgt - cur) * atk_alpha
            } else {
                cur + (tgt - cur) * rel_alpha
            };
            self.levels_31[i] = next.clamp(0.0, 1.0);
            if self.levels_31[i] >= self.peaks_31[i] {
                self.peaks_31[i] = self.levels_31[i];
                self.timers_31[i] = PEAK_HOLD_SEC;
            } else if self.timers_31[i] > 0.0 {
                self.timers_31[i] = (self.timers_31[i] - dt).max(0.0);
            } else {
                self.peaks_31[i] =
                    (self.peaks_31[i] - PEAK_DECAY_PER_SEC * dt).max(self.levels_31[i]);
            }
            sum_e += self.levels_31[i];
        }

        // Stereo L/R RMS & Peak meters
        let tl_rms = lin_to_meter_01(rms_l * 1.45);
        let tr_rms = lin_to_meter_01(rms_r * 1.45);
        let tl_pk = lin_to_meter_01(max_wave_l);
        let tr_pk = lin_to_meter_01(max_wave_r);
        self.l_rms_01 = if tl_rms >= self.l_rms_01 {
            self.l_rms_01 + (tl_rms - self.l_rms_01) * atk_alpha
        } else {
            self.l_rms_01 + (tl_rms - self.l_rms_01) * rel_alpha
        };
        self.r_rms_01 = if tr_rms >= self.r_rms_01 {
            self.r_rms_01 + (tr_rms - self.r_rms_01) * atk_alpha
        } else {
            self.r_rms_01 + (tr_rms - self.r_rms_01) * rel_alpha
        };
        if tl_pk >= self.l_peak_01 {
            self.l_peak_01 = tl_pk;
            self.l_peak_timer = PEAK_HOLD_SEC;
        } else if self.l_peak_timer > 0.0 {
            self.l_peak_timer = (self.l_peak_timer - dt).max(0.0);
        } else {
            self.l_peak_01 = (self.l_peak_01 - PEAK_DECAY_PER_SEC * dt).max(self.l_rms_01);
        }
        if tr_pk >= self.r_peak_01 {
            self.r_peak_01 = tr_pk;
            self.r_peak_timer = PEAK_HOLD_SEC;
        } else if self.r_peak_timer > 0.0 {
            self.r_peak_timer = (self.r_peak_timer - dt).max(0.0);
        } else {
            self.r_peak_01 = (self.r_peak_01 - PEAK_DECAY_PER_SEC * dt).max(self.r_rms_01);
        }

        let scope_tgt = if max_wave > 1.5e-3 { 1.0 } else { 0.0 };
        self.scope_gate += (scope_tgt - self.scope_gate)
            * if scope_tgt > self.scope_gate { 0.45 } else { 0.25 };

        let target_bounce = (sum_e / NUM_BANDS as f32).clamp(0.0, 1.0);
        self.bounce_energy += (target_bounce - self.bounce_energy) * 0.28;

        // Mandatory Gate C true-zero silence decay
        if self.silence_sec > 0.08 {
            let damp = (-dt / 0.036).exp();
            controller::damp_slice_f32(&mut self.levels_31, damp);
            controller::damp_slice_f32(&mut self.peaks_31, damp);
            controller::damp_slice_f32(&mut self.timers_31, damp);
            self.l_rms_01 *= damp;
            if self.l_rms_01 < 1.0e-4 {
                self.l_rms_01 = 0.0;
            }
            self.r_rms_01 *= damp;
            if self.r_rms_01 < 1.0e-4 {
                self.r_rms_01 = 0.0;
            }
            self.l_peak_01 *= damp;
            if self.l_peak_01 < 1.0e-4 {
                self.l_peak_01 = 0.0;
            }
            self.r_peak_01 *= damp;
            if self.r_peak_01 < 1.0e-4 {
                self.r_peak_01 = 0.0;
            }
            self.l_peak_timer *= damp;
            if self.l_peak_timer < 1.0e-4 {
                self.l_peak_timer = 0.0;
            }
            self.r_peak_timer *= damp;
            if self.r_peak_timer < 1.0e-4 {
                self.r_peak_timer = 0.0;
            }
            self.scope_gate *= damp;
            if self.scope_gate < 1.0e-3 {
                self.scope_gate = 0.0;
            }
            self.bounce_energy *= damp;
            if self.bounce_energy < 1.0e-4 {
                self.bounce_energy = 0.0;
            }
        }

        // Digital dB tenths for Mode 2 instant peak readout (-999.0 sentinel == "-INF")
        self.l_db_tenths = if self.l_peak_01 <= 1.0e-4 {
            -999.0
        } else {
            ((self.l_peak_01 - 1.0) * 48.0 * 10.0).round()
        };
        self.r_db_tenths = if self.r_peak_01 <= 1.0e-4 {
            -999.0
        } else {
            ((self.r_peak_01 - 1.0) * 48.0 * 10.0).round()
        };

        let pack31 = |arr: &[f32; NUM_BANDS]| -> [[f32; 4]; 8] {
            let mut out = [[0.0_f32; 4]; 8];
            for g in 0..8 {
                for c in 0..4 {
                    let idx = g * 4 + c;
                    if idx < NUM_BANDS {
                        out[g][c] = fin0(arr[idx]);
                    }
                }
            }
            out
        };

        let u = OelPioneerP99RsUniform {
            canvas: [
                self.geom.total_w as f32,
                self.geom.total_h as f32,
                self.geom.top_strip_h as f32,
                self.geom.bot_strip_h as f32,
            ],
            horiz: [
                self.geom.plot_x0 as f32,
                self.geom.plot_w as f32,
                self.geom.band_w as f32,
                self.geom.header_rule_y as f32,
            ],
            vert: [
                self.geom.plot_y0 as f32,
                self.geom.plot_h as f32,
                self.geom.rta_y0 as f32,
                if self.geom.is_bare { 1.0 } else { 0.0 },
            ],
            state_a: [
                self.oel_mode as f32,
                if self.xover_on { 1.0 } else { 0.0 },
                self.xover_focus as f32,
                if self.auto_ta_on { 1.0 } else { 0.0 },
            ],
            state_b: [
                self.oel_gain,
                self.phosphor_core,
                self.scope_gate,
                snap.trigger_offset.min(511) as f32,
            ],
            meters: [self.l_rms_01, self.r_rms_01, self.l_peak_01, self.r_peak_01],
            meter_db: [
                self.l_db_tenths,
                self.r_db_tenths,
                self.graticule_exc,
                self.scan_contrast,
            ],
            levels_31: pack31(&self.levels_31),
            peaks_31: pack31(&self.peaks_31),
            pill_boxes: self.geom.pill_boxes,
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_oel_p99rs_pass"),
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
        self.out_bytes + self.ink_bytes + std::mem::size_of::<OelPioneerP99RsUniform>() as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("p99rs_oel_mode", PresetParamValue::Choice(i)) => {
                    self.oel_mode = (i as u8).min(2);
                }
                ("p99rs_xover", PresetParamValue::Choice(i)) => {
                    self.xover_on = i > 0;
                }
                ("p99rs_xover", PresetParamValue::Bool(b)) => {
                    self.xover_on = b;
                }
                ("phosphor_core", PresetParamValue::Float(v)) => {
                    self.phosphor_core = fin0(v).clamp(0.0, 1.0);
                }
                ("graticule_exc", PresetParamValue::Float(v)) => {
                    self.graticule_exc = fin0(v).clamp(0.0, 1.0);
                }
                ("scan_contrast", PresetParamValue::Float(v)) => {
                    self.scan_contrast = fin0(v).clamp(0.0, 1.0);
                }
                _ => {}
            }
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.45],
            color_power: [0.78, 0.90, 1.00, 0.05 + 0.60 * self.bounce_energy.clamp(0.0, 1.0)],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = width.clamp(128, crate::quality::MAX_RENDER_WIDTH_PX);
        let h = height.clamp(64, crate::quality::MAX_RENDER_HEIGHT_PX);
        if self.out_w == w && self.out_h == h && self.geom.is_bare == self.is_bare {
            return 0;
        }
        let mut delta = 0i64;
        if self.out_w != w || self.out_h != h {
            let old_out = self.out_bytes as i64;
            let (tex, view, new_out) =
                controller::create_display_target(device, "sonora_oel_p99rs_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let geom = OelPioneerP99RsGeometry::compute(w, h, self.is_bare);
        self.geom = geom;
        delta += self.rebuild_ink_cpu(device, geom);
        self.rebuild_bg(device);
        delta
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("p99rs_oel_mode".into(), self.oel_mode as f32),
            ("p99rs_xover".into(), if self.xover_on { 1.0 } else { 0.0 }),
            ("phosphor_core".into(), self.phosphor_core),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn oel_p99rs_bottom_iso_labels_and_top_pills_never_overlap() {
        let font = load_p99rs_oel_font();
        for &(w, h, is_bare) in &[
            (806u32, 214u32, false),   // 1920x1080 FrontFaceplate2D
            (937, 249, false),         // 5120x1440 FrontFaceplate2D
            (1920, 1080, true),        // 1080p BareSpectrum
            (5120, 1440, true),        // 5K BareSpectrum
        ] {
            let g = OelPioneerP99RsGeometry::compute(w, h, is_bare);
            let labels = g.octave_label_bounds(font.as_ref());
            assert_eq!(labels.len(), 11);
            for i in 0..labels.len() {
                for j in (i + 1)..labels.len() {
                    assert!(
                        !labels[i].1.overlaps(&labels[j].1),
                        "{w}x{h} bare={is_bare}: ISO labels '{}' and '{}' overlapped",
                        labels[i].0,
                        labels[j].0
                    );
                }
            }
            // Top micro-pills strictly ordered and separated from right volume text
            assert!(g.pill_boxes[0][2] < g.pill_boxes[1][0], "{w}x{h} pill 0/1 overlap");
            assert!(g.pill_boxes[1][2] < g.pill_boxes[2][0], "{w}x{h} pill 1/2 overlap");
            assert!(g.pill_boxes[2][2] < g.vol_x1 - 40.0, "{w}x{h} pill 2 encroached on VOL text");
        }
    }

    #[test]
    fn oel_p99rs_5k_bare_vram_fits_under_64_mib() {
        let g = OelPioneerP99RsGeometry::compute(5120, 1440, true);
        let out_bytes = 5120u64 * 1440u64 * 8u64;
        let ink_bytes = 5120u64 * (g.top_strip_h + g.bot_strip_h) as u64;
        let total = out_bytes + ink_bytes + std::mem::size_of::<OelPioneerP99RsUniform>() as u64;
        assert!(
            total <= crate::MAX_PRESET_VRAM_BYTES,
            "5K bare VRAM {total} > {}",
            crate::MAX_PRESET_VRAM_BYTES
        );
    }

    #[test]
    fn oel_p99rs_uniform_size_is_16b_aligned() {
        assert_eq!(std::mem::size_of::<OelPioneerP99RsUniform>() % 16, 0);
    }
}
