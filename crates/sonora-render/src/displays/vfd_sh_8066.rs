use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{
    self, DiegeticBounceLight, DisplayController, DisplayProvider,
};
use crate::faceplates::technics_sh_8066::{
    Sh8066DisplayMode, SH8066_BANDS_HZ, SH8066_BAND_LABELS, SH8066_FACTORY_CURVES_DB,
    SH8066_NUM_BANDS,
};
use crate::glb_scene::GlbScene;

pub const SH8066_NUM_SEGS: i32 = 25;
pub const SH8066_TOTAL_COLS: usize = 13; // 12 frequency bands + 13th FULL RANGE bar
const PEAK_HOLD_SEC: f32 = 0.45;
const PEAK_DECAY_PER_SEC: f32 = 0.85;

/// Exact integer-snapped `1:1` physical-pixel geometry for the Technics SH-8066
/// 12-band + hairline calibration divider + wider 13th `FULL RANGE` fluorescent VFD.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdSh8066Geometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub header_rule_y: u32,
    pub ladder_x0: u32,
    pub ladder_w: u32,
    pub grid_x0: u32,
    pub grid_w: u32,
    pub band_w: u32,
    pub div_x0: u32,
    pub div_w: u32,
    pub full_x0: u32,
    pub full_w: u32,
    pub grid_y0: u32,
    pub grid_h: u32,
    /// Top status boxed pill rects `[x0, y0, x1, y1]`:
    /// `0`=`SPECTRUM ANALYZER`, `1`=`EQ LEVEL`, `2`=`L`, `3`=`R`, `4`=`L·R`, `5`=`EQ ON`, `6`=`LOCK`
    pub status_boxes: [[f32; 4]; 7],
    /// `MEMORY 1..8` indicator boxes `[x0, y0, x1, y1]`
    pub mem_boxes: [[f32; 4]; 8],
    pub scale_s: f32,
}

impl VfdSh8066Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let w_f = tw as f32;
        let h_f = th as f32;

        // Compact top/bottom ink strips keep 5K BareSpectrum well below 64 MiB MAX_PRESET_VRAM_BYTES.
        let top_strip_h = ((h_f * 0.145).round() as u32)
            .clamp(24, if is_bare { 148 } else { 58 });
        let bot_strip_h = ((h_f * 0.125).round() as u32)
            .clamp(20, if is_bare { 118 } else { 48 });
        let grid_y0 = top_strip_h;
        let grid_h = th.saturating_sub(top_strip_h + bot_strip_h).max(80);
        let header_rule_y = top_strip_h.saturating_sub(4).max(1);

        // In FrontFaceplate2D at 5K (vfd_rect ~1152x329), ~95 px glass flanks let the entire
        // ladder + 12 bands + divider + FULL RANGE fit inside one unbroken 1000x560 1:1 crop.
        // In BareSpectrum, span wide edge-to-edge across the 5K monitor!
        let (pad_x, ladder_w_raw, div_w_raw) = if is_bare {
            let px = ((w_f * 0.032).round() as u32).clamp(16, 180);
            let lw = ((w_f * 0.040).round() as u32).clamp(38, 210);
            let dw = ((w_f * 0.014).round() as u32).clamp(10, 64);
            (px, lw, dw)
        } else {
            let px = ((w_f * 0.082).round() as u32).clamp(14, 140);
            let lw = ((w_f * 0.056).round() as u32).clamp(32, 72);
            let dw = ((w_f * 0.018).round() as u32).clamp(8, 26);
            (px, lw, dw)
        };

        let avail = tw.saturating_sub(2 * pad_x + ladder_w_raw + div_w_raw).max(160);
        // 12 bands + wider 13th FULL RANGE (~1.48x band width)
        let band_w = ((avail as f32 / 13.48).floor() as u32).max(10);
        let grid_w = band_w * 12;
        let full_w = ((band_w as f32 * 1.48).round() as u32).max(band_w + 4);
        let active_span = ladder_w_raw + grid_w + div_w_raw + full_w;
        let ladder_x0 = tw.saturating_sub(active_span) / 2;
        let grid_x0 = ladder_x0 + ladder_w_raw;
        let div_x0 = grid_x0 + grid_w;
        let full_x0 = div_x0 + div_w_raw;
        let ladder_w = ladder_w_raw;
        let div_w = div_w_raw;

        let span_x0 = ladder_x0 as f32;
        let span_x1 = (full_x0 + full_w) as f32;
        let span_w = (span_x1 - span_x0).max(200.0);

        // Top status pill row + right-aligned MEMORY 1..8 indicators
        let row_h = ((top_strip_h as f32 * 0.56).round()).clamp(13.0, 66.0);
        let row_y0 = (((top_strip_h as f32 - 5.0) - row_h) * 0.5).round().max(2.0);
        let row_y1 = row_y0 + row_h;

        // Allocate clean proportional horizontal slots so zero text collisions occur at any width
        let m_gap = (span_w * 0.0045).round().max(2.0);
        let m_w = ((span_w * 0.025).round()).clamp(11.0, 48.0);
        let mem_total_w = 8.0 * m_w + 7.0 * m_gap;
        let mem_x0 = (span_x1 - mem_total_w).round();
        let mut mem_boxes = [[0.0_f32; 4]; 8];
        for i in 0..8 {
            let x0 = mem_x0 + i as f32 * (m_w + m_gap);
            mem_boxes[i] = [x0, row_y0, x0 + m_w, row_y1];
        }

        // 7 boxed status indicators packed cleanly from span_x0 up to (mem_x0 - "MEMORY " room)
        let left_avail = (mem_x0 - span_x0 - (span_w * 0.072).max(34.0)).max(160.0);
        let gap_s = (left_avail * 0.012).round().max(3.0);
        let weights: [f32; 7] = [3.10, 1.55, 0.58, 0.58, 0.80, 1.18, 1.05];
        let w_sum: f32 = weights.iter().sum();
        let usable = (left_avail - gap_s * 6.0).max(120.0);
        let mut status_boxes = [[0.0_f32; 4]; 7];
        let mut cur_x = span_x0;
        for (i, &wt) in weights.iter().enumerate() {
            let bw = (usable * (wt / w_sum)).floor().max(12.0);
            status_boxes[i] = [cur_x, row_y0, cur_x + bw, row_y1];
            cur_x += bw + gap_s;
        }

        let scale_s = (grid_h as f32 / 240.0).clamp(0.35, 3.5);

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            top_strip_h,
            bot_strip_h,
            header_rule_y,
            ladder_x0,
            ladder_w,
            grid_x0,
            grid_w,
            band_w,
            div_x0,
            div_w,
            full_x0,
            full_w,
            grid_y0,
            grid_h,
            status_boxes,
            mem_boxes,
            scale_s,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct VfdSh8066Uniform {
    /// `[total_w, total_h, top_strip_h, bot_strip_h]`
    pub canvas: [f32; 4],
    /// `[ladder_x0, ladder_w, grid_x0, grid_w]`
    pub horiz_a: [f32; 4],
    /// `[div_x0, div_w, full_x0, full_w]`
    pub horiz_b: [f32; 4],
    /// `[grid_y0, grid_h, header_rule_y, band_w]`
    pub vert: [f32; 4],
    /// `[active_memory, channel_mode, display_mode, eq_on_01]`
    pub state_a: [f32; 4],
    /// `[locked_01, eq_blend, dyn_window_db, is_bare_01]`
    pub state_b: [f32; 4],
    /// Left 13-bar smoothed levels `[0..1]` (bands `0..11`, index `12` = FULL RANGE)
    pub levels_l: [[f32; 4]; 4],
    /// Right 13-bar smoothed levels `[0..1]`
    pub levels_r: [[f32; 4]; 4],
    /// Left 13-bar peak holds `[0..1]`
    pub peaks_l: [[f32; 4]; 4],
    /// Right 13-bar peak holds `[0..1]`
    pub peaks_r: [[f32; 4]; 4],
    /// 12-band EQ target curve Left in dB `[-12..+12]`
    pub eq_l_db: [[f32; 4]; 3],
    /// 12-band EQ target curve Right in dB `[-12..+12]`
    pub eq_r_db: [[f32; 4]; 3],
    /// 7 boxed top status indicators `[x0, y0, x1, y1]`
    pub status_boxes: [[f32; 4]; 7],
    /// 8 boxed `MEMORY 1..8` indicators `[x0, y0, x1, y1]`
    pub mem_boxes: [[f32; 4]; 8],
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

fn load_vfd_font() -> Option<fontdue::Font> {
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
    let mut size = px_size.round().max(6.5);
    let mut track = tracking;
    if let Some(max_w) = max_width_px {
        let measured = measure_text(text, font, size, track);
        if measured > max_w && measured > 1.0 {
            let shrink = (max_w / measured).clamp(0.45, 1.0);
            size = (size * shrink).floor().max(6.0);
            track *= shrink;
        }
    }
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

fn freq_to_log01(hz: f32) -> f32 {
    ((hz.clamp(20.0, 20_000.0) / 20.0).ln() / (1000.0_f32).ln()).clamp(0.0, 1.0)
}

fn sample_band_energy(
    spec_512: &[f32; 512],
    fc: f32,
    band_idx: usize,
    transient: f32,
    dyn_window_db: f32,
) -> f32 {
    let f_lo = fc * 0.72;
    let f_hi = (fc * 1.38).min(19_600.0);
    let bin_lo = (freq_to_log01(f_lo) * 511.0).floor().clamp(0.0, 511.0) as usize;
    let bin_hi = (freq_to_log01(f_hi) * 511.0).ceil().clamp(bin_lo as f32, 511.0) as usize;
    let mut spec_peak = 0.0_f32;
    let mut spec_sum = 0.0_f32;
    let mut count = 0usize;
    for k in bin_lo..=bin_hi {
        let v = fin0(spec_512[k]);
        spec_peak = spec_peak.max(v);
        spec_sum += v;
        count += 1;
    }
    let spec_avg = spec_sum / count.max(1) as f32;
    let tilt = 1.0 + (band_idx as f32 / 12.0) * 0.44;
    let raw = (spec_peak * 0.66 + spec_avg * 0.34) * tilt;
    let win_scale = (30.0 / dyn_window_db.max(10.0)).clamp(0.65, 1.45);
    ((raw * 1.24 + 0.032 * fin0(transient)) * win_scale).clamp(0.0, 1.0)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    out_w: u32,
    out_h: u32,
    is_bare: bool,
    dyn_win_i: i32,
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::TechnicsSh8066Touch`.
pub struct VfdSh8066Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdSh8066Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_sh_8066_bgl"),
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
            label: Some("vfd_sh_8066_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/vfd_sh_8066.wgsl").into()),
        });
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("vfd_sh_8066_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdSh8066Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::TechnicsSh8066Touch
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VfdSh8066Controller::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel controller for the Technics SH-8066 12-band + FULL RANGE VFD.
pub struct VfdSh8066Controller {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    uniform_buf: wgpu::Buffer,
    tex: wgpu::Texture,
    view: wgpu::TextureView,
    out_w: u32,
    out_h: u32,
    out_bytes: u64,

    vfd_font: Option<fontdue::Font>,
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

    geom: VfdSh8066Geometry,

    // TECHNICS_SH8066_PARAMS (Shift+A / Tune popover)
    sh8066_curve_preset: usize,
    sh8066_eq_blend: f32,
    sh8066_dyn_window: f32,

    // Front-panel synced state
    eq_l_db: [i8; SH8066_NUM_BANDS],
    eq_r_db: [i8; SH8066_NUM_BANDS],
    active_memory: u8,
    channel_mode: u8,
    display_mode: u8,
    eq_on: bool,
    locked: bool,
    is_bare_viewport: bool,

    // True stereo 12-band + 13th FULL RANGE ballistics & peak-hold
    levels_l: [f32; SH8066_TOTAL_COLS],
    levels_r: [f32; SH8066_TOTAL_COLS],
    peaks_l: [f32; SH8066_TOTAL_COLS],
    peaks_r: [f32; SH8066_TOTAL_COLS],
    timers_l: [f32; SH8066_TOTAL_COLS],
    timers_r: [f32; SH8066_TOTAL_COLS],
    silence_sec: f32,
    bounce_energy: f32,
}

impl VfdSh8066Controller {
    fn new(
        device: &wgpu::Device,
        bgl: wgpu::BindGroupLayout,
        pipeline: wgpu::ComputePipeline,
    ) -> Self {
        let init_w = 640_u32;
        let init_h = 360_u32;
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_vfd_sh_8066_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_sh_8066_uniform"),
            size: std::mem::size_of::<VfdSh8066Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let (top_bot_tex, top_bot_view, tb_b) =
            create_r8_tex(device, "sonora_vfd_sh_8066_top_bot_ink", 1, 1);
        let (ladder_tex, ladder_view, ld_b) =
            create_r8_tex(device, "sonora_vfd_sh_8066_ladder_ink", 1, 1);
        let bg = Self::build_bg(
            device,
            &bgl,
            &view,
            &uniform_buf,
            &top_bot_view,
            &ladder_view,
        );
        let geom = VfdSh8066Geometry::compute(init_w, init_h, false);

        Self {
            bgl,
            pipeline,
            uniform_buf,
            tex,
            view,
            out_w: init_w,
            out_h: init_h,
            out_bytes,
            vfd_font: load_vfd_font(),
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
            sh8066_curve_preset: 1,
            sh8066_eq_blend: 0.55,
            sh8066_dyn_window: 30.0,
            eq_l_db: SH8066_FACTORY_CURVES_DB[0],
            eq_r_db: SH8066_FACTORY_CURVES_DB[0],
            active_memory: 0,
            channel_mode: 2, // L·R
            display_mode: Sh8066DisplayMode::SpectrumPlusEq.as_u8(),
            eq_on: true,
            locked: false,
            is_bare_viewport: false,
            levels_l: [0.0; SH8066_TOTAL_COLS],
            levels_r: [0.0; SH8066_TOTAL_COLS],
            peaks_l: [0.0; SH8066_TOTAL_COLS],
            peaks_r: [0.0; SH8066_TOTAL_COLS],
            timers_l: [0.0; SH8066_TOTAL_COLS],
            timers_r: [0.0; SH8066_TOTAL_COLS],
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
            label: Some("sonora_vfd_sh_8066_bg"),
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

    fn rebuild_ink_cpu(
        &mut self,
        device: &wgpu::Device,
        geom: VfdSh8066Geometry,
        dyn_win_i: i32,
    ) -> i64 {
        let tb_w = geom.total_w.max(1);
        let tb_h = (geom.top_strip_h + geom.bot_strip_h).max(1);
        let ld_w = geom.ladder_w.max(1);
        let ld_h = geom.grid_h.max(1);

        let old_bytes = self.ink_bytes as i64;
        if self.top_bot_w != tb_w || self.top_bot_h != tb_h {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_sh_8066_top_bot_ink", tb_w, tb_h);
            self.top_bot_tex = t;
            self.top_bot_view = v;
            self.top_bot_w = tb_w;
            self.top_bot_h = tb_h;
            self.ink_bytes = b + (self.ladder_w as u64) * (self.ladder_h as u64);
        }
        if self.ladder_w != ld_w || self.ladder_h != ld_h {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_sh_8066_ladder_ink", ld_w, ld_h);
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

        let font = self.vfd_font.as_ref();

        // 1. Top boxed fluorescent legends
        let status_labels: [&str; 7] = [
            "SPECTRUM ANALYZER",
            "EQ LEVEL",
            "L",
            "R",
            "L·R",
            "EQ ON",
            "LOCK",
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
                (bh * 0.48).clamp(7.0, 28.0),
                0.25,
                0,
                Some((bw - 6.0).max(8.0)),
            );
        }

        // "MEMORY" label right-aligned before boxes 1..8
        let mb0 = geom.mem_boxes[0];
        let mb_cy = (mb0[1] + mb0[3]) * 0.5;
        let mb_h = mb0[3] - mb0[1];
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "MEMORY",
            font,
            mb0[0] - 6.0,
            mb_cy,
            (mb_h * 0.46).clamp(7.0, 26.0),
            0.35,
            1,
            Some(((mb0[0] - geom.status_boxes[6][2]) - 10.0).max(20.0)),
        );

        for i in 0..8usize {
            let b = geom.mem_boxes[i];
            let digit = (b'1' + i as u8) as char;
            let s = digit.to_string();
            rasterize_text_r8(
                &mut self.top_bot_cpu,
                tw,
                th,
                &s,
                font,
                (b[0] + b[2]) * 0.5,
                (b[1] + b[3]) * 0.5,
                ((b[3] - b[1]) * 0.52).clamp(7.0, 28.0),
                0.0,
                0,
                Some((b[2] - b[0] - 3.0).max(6.0)),
            );
        }

        // 2. Bottom frequency legends (25..16k Hz) + 13th FULL RANGE label
        let bot_y_off = geom.top_strip_h as f32;
        let bot_h_f = geom.bot_strip_h as f32;
        let freq_px = (bot_h_f * 0.36).clamp(7.5, 28.0);
        let freq_cy = bot_y_off + (bot_h_f * 0.46).round();
        for (i, label) in SH8066_BAND_LABELS.iter().enumerate() {
            let cx = geom.grid_x0 as f32 + (i as f32 + 0.5) * geom.band_w as f32;
            rasterize_text_r8(
                &mut self.top_bot_cpu,
                tw,
                th,
                label,
                font,
                cx,
                freq_cy,
                freq_px,
                0.15,
                0,
                Some((geom.band_w as f32 - 4.0).max(10.0)),
            );
        }

        // Two-line crisp FULL / RANGE caption under the wider 13th column
        let full_cx = geom.full_x0 as f32 + geom.full_w as f32 * 0.5;
        let full_max_w = (geom.full_w as f32 - 4.0).max(16.0);
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "FULL",
            font,
            full_cx,
            bot_y_off + (bot_h_f * 0.31).round(),
            (bot_h_f * 0.28).clamp(6.5, 22.0),
            0.30,
            0,
            Some(full_max_w),
        );
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "RANGE",
            font,
            full_cx,
            bot_y_off + (bot_h_f * 0.68).round(),
            (bot_h_f * 0.26).clamp(6.5, 20.0),
            0.22,
            0,
            Some(full_max_w),
        );

        // Dynamic range tag ("30dB") aligned cleanly under the left dB ladder
        let range_tag = format!("{dyn_win_i}dB");
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            &range_tag,
            font,
            geom.ladder_x0 as f32 + geom.ladder_w as f32 * 0.45,
            freq_cy,
            (bot_h_f * 0.30).clamp(6.5, 22.0),
            0.1,
            0,
            Some((geom.ladder_w as f32 - 6.0).max(18.0)),
        );

        // 3. Left vertical dB calibration ladder (+12, +6, 0, -6, -12, dB)
        let grid_h_f = geom.grid_h as f32;
        let seg_h = grid_h_f / SH8066_NUM_SEGS as f32;
        let lad_px = (seg_h * 1.15).clamp(7.0, 26.0).min(geom.ladder_w as f32 * 0.34);
        let lad_x = (geom.ladder_w as f32 - 12.0).max(10.0);
        let row_cy = |row_idx: i32| -> f32 {
            grid_h_f - (row_idx as f32 + 0.5) * seg_h
        };
        for &(row_idx, lbl) in &[
            (24, "+12"),
            (18, "+6"),
            (12, "0"),
            (6, "-6"),
            (0, "-12"),
        ] {
            rasterize_text_r8(
                &mut self.ladder_cpu,
                lw,
                lh,
                lbl,
                font,
                lad_x,
                row_cy(row_idx),
                lad_px,
                0.15,
                1,
                Some((geom.ladder_w as f32 - 14.0).max(14.0)),
            );
        }
        rasterize_text_r8(
            &mut self.ladder_cpu,
            lw,
            lh,
            "dB",
            font,
            lad_x,
            (row_cy(24) + row_cy(18)) * 0.5,
            (lad_px * 0.72).max(6.5),
            0.15,
            1,
            None,
        );

        self.ink_upload_dirty = true;
        self.ink_bytes as i64 - old_bytes
    }

    #[allow(clippy::too_many_arguments)]
    fn step_channel_ballistics(
        levels: &mut [f32; SH8066_TOTAL_COLS],
        peaks: &mut [f32; SH8066_TOTAL_COLS],
        timers: &mut [f32; SH8066_TOTAL_COLS],
        spec_512: &[f32; 512],
        iso_ctx: Option<(&[f32; 31], &[f32; 31], f32)>,
        transient: f32,
        dyn_window_db: f32,
        dt: f32,
    ) {
        let mut full_sum = 0.0_f32;
        let mut full_pk = 0.0_f32;
        for i in 0..SH8066_NUM_BANDS {
            let fc = SH8066_BANDS_HZ[i];
            let target = if let Some((iso31, perc31, punch)) = iso_ctx {
                let tilt = 1.0 + (i as f32 / 12.0) * 0.22;
                let win_scale = (30.0 / dyn_window_db.max(10.0)).clamp(0.65, 1.45);
                (controller::sample_iso31_rta01(iso31, perc31, punch, fc) * tilt * win_scale)
                    .clamp(0.0, 1.0)
            } else {
                sample_band_energy(spec_512, fc, i, transient, dyn_window_db)
            };
            full_sum += target;
            full_pk = full_pk.max(target);
            if target >= levels[i] {
                levels[i] = levels[i] * 0.22 + target * 0.78;
            } else {
                let fall = (3.2 * dt).clamp(0.0, 1.0);
                levels[i] = (levels[i] + (target - levels[i]) * fall).max(0.0);
            }
            if levels[i] >= peaks[i] {
                peaks[i] = levels[i];
                timers[i] = PEAK_HOLD_SEC;
            } else if timers[i] > 0.0 {
                timers[i] = (timers[i] - dt).max(0.0);
            } else {
                peaks[i] = (peaks[i] - PEAK_DECAY_PER_SEC * dt).max(levels[i]);
            }
        }
        // 13th FULL RANGE combined-energy bar column
        let full_target = ((full_sum / SH8066_NUM_BANDS as f32) * 0.90 + full_pk * 0.22).clamp(0.0, 1.0);
        if full_target >= levels[12] {
            levels[12] = levels[12] * 0.26 + full_target * 0.74;
        } else {
            let fall = (2.8 * dt).clamp(0.0, 1.0);
            levels[12] = (levels[12] + (full_target - levels[12]) * fall).max(0.0);
        }
        if levels[12] >= peaks[12] {
            peaks[12] = levels[12];
            timers[12] = PEAK_HOLD_SEC;
        } else if timers[12] > 0.0 {
            timers[12] = (timers[12] - dt).max(0.0);
        } else {
            peaks[12] = (peaks[12] - PEAK_DECAY_PER_SEC * dt).max(levels[12]);
        }
    }
}

impl DisplayController for VfdSh8066Controller {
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
        let tr = fin0(snap.fast_transient);
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        let has_iso31 = controller::snapshot_has_iso31(snap);

        let mut max_raw = 0.0_f32;
        for i in 0..SH8066_NUM_BANDS {
            let fc = SH8066_BANDS_HZ[i];
            if has_iso31 {
                let tilt = 1.0 + (i as f32 / 12.0) * 0.22;
                let win_scale = (30.0 / self.sh8066_dyn_window.max(10.0)).clamp(0.65, 1.45);
                let lv = (controller::sample_iso31_rta01(&snap.iso31_l, &snap.percussive_energy_31, punch, fc) * tilt * win_scale).clamp(0.0, 1.0);
                let rv = (controller::sample_iso31_rta01(&snap.iso31_r, &snap.percussive_energy_31, punch, fc) * tilt * win_scale).clamp(0.0, 1.0);
                max_raw = max_raw.max(lv).max(rv);
            } else {
                max_raw = max_raw
                    .max(sample_band_energy(
                        &snap.bands_512_l,
                        fc,
                        i,
                        tr,
                        self.sh8066_dyn_window,
                    ))
                    .max(sample_band_energy(
                        &snap.bands_512_r,
                        fc,
                        i,
                        tr,
                        self.sh8066_dyn_window,
                    ));
            }
        }

        let is_silent = controller::is_snapshot_silent(snap) && max_raw <= 5.0e-4;
        if is_silent {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }

        Self::step_channel_ballistics(
            &mut self.levels_l,
            &mut self.peaks_l,
            &mut self.timers_l,
            &snap.bands_512_l,
            has_iso31.then_some((&snap.iso31_l, &snap.percussive_energy_31, punch)),
            tr,
            self.sh8066_dyn_window,
            dt,
        );
        Self::step_channel_ballistics(
            &mut self.levels_r,
            &mut self.peaks_r,
            &mut self.timers_r,
            &snap.bands_512_r,
            has_iso31.then_some((&snap.iso31_r, &snap.percussive_energy_31, punch)),
            tr,
            self.sh8066_dyn_window,
            dt,
        );

        let mut sum_e = 0.0_f32;
        for i in 0..SH8066_NUM_BANDS {
            sum_e += self.levels_l[i] + self.levels_r[i];
        }
        let target_bounce = (sum_e / 24.0).clamp(0.0, 1.0);
        self.bounce_energy += (target_bounce - self.bounce_energy) * 0.28;

        // Mandatory Gate C true-zero silence decay + exact snap-to-zero (< 1e-4 -> 0.0)
        if self.silence_sec > 0.08 {
            let damp = (-dt / 0.040).exp();
            controller::damp_slice_f32(&mut self.levels_l, damp);
            controller::damp_slice_f32(&mut self.levels_r, damp);
            controller::damp_slice_f32(&mut self.peaks_l, damp);
            controller::damp_slice_f32(&mut self.peaks_r, damp);
            controller::damp_slice_f32(&mut self.timers_l, damp);
            controller::damp_slice_f32(&mut self.timers_r, damp);
            self.bounce_energy *= damp;
            if self.bounce_energy < 1.0e-4 {
                self.bounce_energy = 0.0;
            }
        }

        let pack13 = |arr: &[f32; SH8066_TOTAL_COLS]| -> [[f32; 4]; 4] {
            [
                [fin0(arr[0]), fin0(arr[1]), fin0(arr[2]), fin0(arr[3])],
                [fin0(arr[4]), fin0(arr[5]), fin0(arr[6]), fin0(arr[7])],
                [fin0(arr[8]), fin0(arr[9]), fin0(arr[10]), fin0(arr[11])],
                [fin0(arr[12]), 0.0, 0.0, 0.0],
            ]
        };
        let pack12 = |arr: &[i8; SH8066_NUM_BANDS]| -> [[f32; 4]; 3] {
            [
                [arr[0] as f32, arr[1] as f32, arr[2] as f32, arr[3] as f32],
                [arr[4] as f32, arr[5] as f32, arr[6] as f32, arr[7] as f32],
                [arr[8] as f32, arr[9] as f32, arr[10] as f32, arr[11] as f32],
            ]
        };

        let u = VfdSh8066Uniform {
            canvas: [
                self.geom.total_w as f32,
                self.geom.total_h as f32,
                self.geom.top_strip_h as f32,
                self.geom.bot_strip_h as f32,
            ],
            horiz_a: [
                self.geom.ladder_x0 as f32,
                self.geom.ladder_w as f32,
                self.geom.grid_x0 as f32,
                self.geom.grid_w as f32,
            ],
            horiz_b: [
                self.geom.div_x0 as f32,
                self.geom.div_w as f32,
                self.geom.full_x0 as f32,
                self.geom.full_w as f32,
            ],
            vert: [
                self.geom.grid_y0 as f32,
                self.geom.grid_h as f32,
                self.geom.header_rule_y as f32,
                self.geom.band_w as f32,
            ],
            state_a: [
                self.active_memory as f32,
                self.channel_mode as f32,
                self.display_mode as f32,
                if self.eq_on { 1.0 } else { 0.0 },
            ],
            state_b: [
                if self.locked { 1.0 } else { 0.0 },
                self.sh8066_eq_blend,
                self.sh8066_dyn_window,
                if self.geom.is_bare { 1.0 } else { 0.0 },
            ],
            levels_l: pack13(&self.levels_l),
            levels_r: pack13(&self.levels_r),
            peaks_l: pack13(&self.peaks_l),
            peaks_r: pack13(&self.peaks_r),
            eq_l_db: pack12(&self.eq_l_db),
            eq_r_db: pack12(&self.eq_r_db),
            status_boxes: self.geom.status_boxes,
            mem_boxes: self.geom.mem_boxes,
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_sh_8066_pass"),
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
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdSh8066Uniform>() as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("sh8066_curve_preset", PresetParamValue::Choice(i)) => {
                    self.sh8066_curve_preset = i.min(3);
                }
                ("sh8066_eq_blend", PresetParamValue::Float(v)) => {
                    self.sh8066_eq_blend = fin0(v).clamp(0.0, 1.0);
                }
                ("sh8066_dyn_window", PresetParamValue::Choice(i)) => {
                    self.sh8066_dyn_window = [20.0, 30.0, 45.0][i.min(2)];
                }
                _ => {}
            }
        }
    }

    fn sync_sh_8066_panel(
        &mut self,
        eq_l_db: [i8; 12],
        eq_r_db: [i8; 12],
        active_memory: u8,
        channel_mode: u8,
        display_mode: u8,
        eq_on: bool,
        locked: bool,
        is_bare_viewport: bool,
    ) {
        self.eq_l_db = eq_l_db;
        self.eq_r_db = eq_r_db;
        self.active_memory = active_memory.min(7);
        self.channel_mode = channel_mode.min(2);
        self.display_mode = display_mode.min(2);
        self.eq_on = eq_on;
        self.locked = locked;
        self.is_bare_viewport = is_bare_viewport;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.56],
            color_power: [0.24, 0.94, 0.84, 0.06 + 0.58 * self.bounce_energy],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = width.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let h = height.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let dyn_win_i = self.sh8066_dyn_window.round() as i32;
        let key = InkCacheKey {
            out_w: w,
            out_h: h,
            is_bare: self.is_bare_viewport,
            dyn_win_i,
        };
        if self.out_w == w && self.out_h == h && self.ink_key == Some(key) {
            return 0;
        }

        let mut delta = 0i64;
        if self.out_w != w || self.out_h != h {
            let old_out = self.out_bytes as i64;
            let (tex, view, new_out) =
                controller::create_display_target(device, "sonora_vfd_sh_8066_out", w, h);
            self.tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }

        let geom = VfdSh8066Geometry::compute(w, h, self.is_bare_viewport);
        self.geom = geom;
        delta += self.rebuild_ink_cpu(device, geom, dyn_win_i);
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
            ("sh8066_curve_preset".into(), self.sh8066_curve_preset as f32),
            ("sh8066_eq_blend".into(), self.sh8066_eq_blend),
            ("sh8066_dyn_window".into(), self.sh8066_dyn_window),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sh_8066_vfd_geometry_fits_5k_crop_and_vram_budget() {
        let g_fp = VfdSh8066Geometry::compute(1152, 329, false);
        assert_eq!(g_fp.grid_x0, g_fp.ladder_x0 + g_fp.ladder_w);
        assert_eq!(g_fp.div_x0, g_fp.grid_x0 + g_fp.grid_w);
        assert_eq!(g_fp.full_x0, g_fp.div_x0 + g_fp.div_w);
        assert!(g_fp.full_w > g_fp.band_w, "13th FULL RANGE bar must be wider than octave bands");
        let active_span = (g_fp.full_x0 + g_fp.full_w) - g_fp.ladder_x0;
        assert!(
            active_span <= 1000,
            "entire ladder + 12 bands + divider + FULL RANGE must fit inside 1000px 1:1 crop, got {active_span}"
        );
        assert!(g_fp.mem_boxes[7][2] <= (g_fp.full_x0 + g_fp.full_w) as f32 + 1.0);
        assert!(g_fp.status_boxes[6][2] < g_fp.mem_boxes[0][0]);

        let g_bare = VfdSh8066Geometry::compute(5120, 1440, true);
        let out_bytes = 5120_u64 * 1440 * 8;
        let tb_bytes = 5120_u64 * (g_bare.top_strip_h + g_bare.bot_strip_h) as u64;
        let ld_bytes = (g_bare.ladder_w as u64) * (g_bare.grid_h as u64);
        let total = out_bytes + tb_bytes + ld_bytes + std::mem::size_of::<VfdSh8066Uniform>() as u64;
        assert!(
            total <= crate::quality::MAX_PRESET_VRAM_BYTES,
            "5K BareSpectrum VRAM {total} exceeds 64 MiB budget"
        );
    }
}
