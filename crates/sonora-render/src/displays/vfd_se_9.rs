use bytemuck::{Pod, Zeroable};
use glam::Vec3;
use sonora_core::{fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{
    self, DiegeticBounceLight, DisplayController, DisplayProvider,
};
use crate::faceplates::sansui_se_9::{SE9_BANDS_HZ, SE9_BAND_LABELS, SE9_MEMORY_CURVES_DB, SE9_NUM_BANDS};
use crate::glb_scene::GlbScene;

pub const SE9_VFD_NUM_SEGS: i32 = 25; // -12..+12 dB (row 0 = -12, row 12 = 0, row 24 = +12)
pub const SE9_VFD_TOTAL_COLS: usize = 9; // 8 octave bands (80..10k Hz) + 9th LEVEL column
const PEAK_HOLD_SEC: f32 = 0.45;
const PEAK_DECAY_PER_SEC: f32 = 0.85;

/// Exact integer-snapped `1:1` physical-pixel geometry for the Sansui SE-9
/// 8-octave + dedicated `LEVEL` electric blue-aqua Vacuum Fluorescent Display.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdSe9Geometry {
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
    pub level_x0: u32,
    pub level_w: u32,
    pub grid_y0: u32,
    pub grid_h: u32,
    /// Top status boxed pill rects `[x0, y0, x1, y1]`:
    /// `0`=`ANALYZER`, `1`=`LEFT`, `2`=`RIGHT`, `3`=`EQ ON`, `4`=`OVER`, `5`=`UNDER`
    pub status_boxes: [[f32; 4]; 6],
    /// `MEMORY 1..4` + `FLAT` indicator boxes `[x0, y0, x1, y1]`
    pub mem_boxes: [[f32; 4]; 5],
}

impl VfdSe9Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let w_f = tw as f32;
        let h_f = th as f32;

        // Compact top/bottom ink strips keep 5K BareSpectrum well below 64 MiB MAX_PRESET_VRAM_BYTES.
        let top_strip_h = ((h_f * 0.140).round() as u32)
            .clamp(24, if is_bare { 148 } else { 46 });
        let bot_strip_h = ((h_f * 0.120).round() as u32)
            .clamp(20, if is_bare { 118 } else { 40 });
        let grid_y0 = top_strip_h;
        let grid_h = th.saturating_sub(top_strip_h + bot_strip_h).max(80);
        let header_rule_y = top_strip_h.saturating_sub(4).max(1);

        let (pad_x, ladder_w_raw, div_w_raw) = if is_bare {
            let px = ((w_f * 0.036).round() as u32).clamp(16, 200);
            let lw = ((w_f * 0.038).round() as u32).clamp(38, 200);
            let dw = ((w_f * 0.016).round() as u32).clamp(10, 72);
            (px, lw, dw)
        } else {
            let px = ((w_f * 0.032).round() as u32).clamp(10, 48);
            let lw = ((w_f * 0.068).round() as u32).clamp(34, 62);
            let dw = ((w_f * 0.022).round() as u32).clamp(8, 24);
            (px, lw, dw)
        };

        let avail = tw.saturating_sub(2 * pad_x + ladder_w_raw + div_w_raw).max(160);
        // 8 octave bands + wider dedicated right-hand LEVEL column (~1.22x band width)
        let band_w = ((avail as f32 / 9.22).floor() as u32).max(14);
        let grid_w = band_w * 8;
        let level_w = ((band_w as f32 * 1.22).round() as u32).max(band_w + 4);
        let active_span = ladder_w_raw + grid_w + div_w_raw + level_w;
        let ladder_x0 = tw.saturating_sub(active_span) / 2;
        let grid_x0 = ladder_x0 + ladder_w_raw;
        let div_x0 = grid_x0 + grid_w;
        let level_x0 = div_x0 + div_w_raw;

        let span_x0 = ladder_x0 as f32;
        let span_x1 = (level_x0 + level_w) as f32;
        let span_w = (span_x1 - span_x0).max(200.0);

        let row_h = ((top_strip_h as f32 * 0.56).round()).clamp(13.0, 62.0);
        let row_y0 = (((top_strip_h as f32 - 5.0) - row_h) * 0.5).round().max(2.0);
        let row_y1 = row_y0 + row_h;

        // Right-aligned MEMORY [1][2][3][4][FLAT]
        let m_gap = (span_w * 0.0055).round().max(2.0);
        let m_w = ((span_w * 0.036).round()).clamp(14.0, 64.0);
        let f_w = ((span_w * 0.068).round()).clamp(28.0, 118.0);
        let mem_total_w = 4.0 * m_w + f_w + 4.0 * m_gap;
        let mem_x0 = (span_x1 - mem_total_w).round();
        let mut mem_boxes = [[0.0_f32; 4]; 5];
        let mut mx = mem_x0;
        for (i, slot_box) in mem_boxes.iter_mut().enumerate() {
            let bw = if i < 4 { m_w } else { f_w };
            *slot_box = [mx, row_y0, mx + bw, row_y1];
            mx += bw + m_gap;
        }

        // Left-aligned boxed status indicators: ANALYZER | LEFT | RIGHT | EQ ON | OVER | UNDER
        let mem_label_room = (span_w * 0.095).max(46.0);
        let left_avail = (mem_x0 - span_x0 - mem_label_room).max(160.0);
        let gap_s = (left_avail * 0.014).round().max(3.0);
        let weights: [f32; 6] = [1.85, 0.95, 1.05, 1.15, 0.98, 1.12];
        let w_sum: f32 = weights.iter().sum();
        let usable = (left_avail - gap_s * 5.0).max(110.0);
        let mut status_boxes = [[0.0_f32; 4]; 6];
        let mut cur_x = span_x0;
        for (i, &wt) in weights.iter().enumerate() {
            let bw = (usable * (wt / w_sum)).floor().max(16.0);
            status_boxes[i] = [cur_x, row_y0, cur_x + bw, row_y1];
            cur_x += bw + gap_s;
        }

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            top_strip_h,
            bot_strip_h,
            header_rule_y,
            ladder_x0,
            ladder_w: ladder_w_raw,
            grid_x0,
            grid_w,
            band_w,
            div_x0,
            div_w: div_w_raw,
            level_x0,
            level_w,
            grid_y0,
            grid_h,
            status_boxes,
            mem_boxes,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct VfdSe9Uniform {
    /// `[total_w, total_h, top_strip_h, bot_strip_h]`
    pub canvas: [f32; 4],
    /// `[ladder_x0, ladder_w, grid_x0, grid_w]`
    pub horiz_a: [f32; 4],
    /// `[div_x0, div_w, level_x0, level_w]`
    pub horiz_b: [f32; 4],
    /// `[grid_y0, grid_h, header_rule_y, band_w]`
    pub vert: [f32; 4],
    /// `[active_mem_i, channel_mode, eq_on_01, step_db]`
    pub state_a: [f32; 4],
    /// `[mesh_glow, over_01, under_01, is_bare_01]`
    pub state_b: [f32; 4],
    /// Left 9-column smoothed levels `[0..1]` (`0..7` octaves, `8` = LEVEL)
    pub levels_l: [[f32; 4]; 3],
    /// Right 9-column smoothed levels `[0..1]`
    pub levels_r: [[f32; 4]; 3],
    /// Left 9-column peak holds `[0..1]`
    pub peaks_l: [[f32; 4]; 3],
    /// Right 9-column peak holds `[0..1]`
    pub peaks_r: [[f32; 4]; 3],
    /// Left 8-band motorized fader target curve in dB `[-12..+12]`
    pub eq_l_db: [[f32; 4]; 2],
    /// Right 8-band motorized fader target curve in dB `[-12..+12]`
    pub eq_r_db: [[f32; 4]; 2],
    /// 6 boxed top status indicators `[x0, y0, x1, y1]`
    pub status_boxes: [[f32; 4]; 6],
    /// 5 boxed `MEMORY 1..4` + `FLAT` indicators `[x0, y0, x1, y1]`
    pub mem_boxes: [[f32; 4]; 5],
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

fn sample_octave_energy(
    spec_512: &[f32; 512],
    fc: f32,
    band_idx: usize,
    transient: f32,
) -> f32 {
    let f_lo = fc * 0.707;
    let f_hi = (fc * 1.414).min(19_600.0);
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
    let tilt = 1.0 + (band_idx as f32 / 7.0) * 0.42;
    let raw = (spec_peak * 0.65 + spec_avg * 0.35) * tilt;
    (raw * 1.30 + 0.028 * fin0(transient)).clamp(0.0, 1.0)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    out_w: u32,
    out_h: u32,
    is_bare: bool,
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::SansuiSe9Servo`.
pub struct VfdSe9Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdSe9Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_se_9_bgl"),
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
            label: Some("vfd_se_9_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/vfd_se_9.wgsl").into()),
        });
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("vfd_se_9_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdSe9Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::SansuiSe9Servo
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VfdSe9Controller::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel controller for the Sansui SE-9 8-octave + LEVEL blue-aqua VFD.
pub struct VfdSe9Controller {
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

    geom: VfdSe9Geometry,

    // SANSUI_SE9_PARAMS (Shift+A / Tune popover)
    se9_curve_mode: usize,
    se9_step_db: f32,
    se9_mesh_glow: f32,

    // Front-panel synced state
    eq_l_db: [f32; SE9_NUM_BANDS],
    eq_r_db: [f32; SE9_NUM_BANDS],
    active_memory_i: i32,
    channel_mode: u8,
    eq_on: bool,
    is_bare_viewport: bool,

    // True stereo 8-octave + 9th LEVEL ballistics & peak-hold (starts at exact 0.0)
    levels_l: [f32; SE9_VFD_TOTAL_COLS],
    levels_r: [f32; SE9_VFD_TOTAL_COLS],
    peaks_l: [f32; SE9_VFD_TOTAL_COLS],
    peaks_r: [f32; SE9_VFD_TOTAL_COLS],
    timers_l: [f32; SE9_VFD_TOTAL_COLS],
    timers_r: [f32; SE9_VFD_TOTAL_COLS],
    silence_sec: f32,
    bounce_energy: f32,
}

impl VfdSe9Controller {
    fn new(
        device: &wgpu::Device,
        bgl: wgpu::BindGroupLayout,
        pipeline: wgpu::ComputePipeline,
    ) -> Self {
        let init_w = 640_u32;
        let init_h = 240_u32;
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_vfd_se_9_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_se_9_uniform"),
            size: std::mem::size_of::<VfdSe9Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let (top_bot_tex, top_bot_view, tb_b) =
            create_r8_tex(device, "sonora_vfd_se_9_top_bot_ink", 1, 1);
        let (ladder_tex, ladder_view, ld_b) =
            create_r8_tex(device, "sonora_vfd_se_9_ladder_ink", 1, 1);
        let bg = Self::build_bg(
            device,
            &bgl,
            &view,
            &uniform_buf,
            &top_bot_view,
            &ladder_view,
        );
        let geom = VfdSe9Geometry::compute(init_w, init_h, false);
        let m1 = SE9_MEMORY_CURVES_DB[0];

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
            se9_curve_mode: 2,
            se9_step_db: 1.0,
            se9_mesh_glow: 1.0,
            eq_l_db: m1,
            eq_r_db: m1,
            active_memory_i: 0,
            channel_mode: 2, // L+R split default
            eq_on: true,
            is_bare_viewport: false,
            levels_l: [0.0; SE9_VFD_TOTAL_COLS],
            levels_r: [0.0; SE9_VFD_TOTAL_COLS],
            peaks_l: [0.0; SE9_VFD_TOTAL_COLS],
            peaks_r: [0.0; SE9_VFD_TOTAL_COLS],
            timers_l: [0.0; SE9_VFD_TOTAL_COLS],
            timers_r: [0.0; SE9_VFD_TOTAL_COLS],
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
            label: Some("sonora_vfd_se_9_bg"),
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

    fn rebuild_ink_cpu(&mut self, device: &wgpu::Device, geom: VfdSe9Geometry) -> i64 {
        let tb_w = geom.total_w.max(1);
        let tb_h = (geom.top_strip_h + geom.bot_strip_h).max(1);
        let ld_w = geom.ladder_w.max(1);
        let ld_h = geom.grid_h.max(1);

        let old_bytes = self.ink_bytes as i64;
        if self.top_bot_w != tb_w || self.top_bot_h != tb_h {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_se_9_top_bot_ink", tb_w, tb_h);
            self.top_bot_tex = t;
            self.top_bot_view = v;
            self.top_bot_w = tb_w;
            self.top_bot_h = tb_h;
            self.ink_bytes = b + (self.ladder_w as u64) * (self.ladder_h as u64);
        }
        if self.ladder_w != ld_w || self.ladder_h != ld_h {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_se_9_ladder_ink", ld_w, ld_h);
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

        // 1. Top boxed status legends
        let status_labels: [&str; 6] = ["ANALYZER", "LEFT", "RIGHT", "EQ ON", "OVER", "UNDER"];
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
                (bh * 0.48).clamp(7.0, 26.0),
                0.20,
                0,
                Some((bw - 5.0).max(8.0)),
            );
        }

        let mb0 = geom.mem_boxes[0];
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "MEMORY",
            font,
            mb0[0] - 5.0,
            (mb0[1] + mb0[3]) * 0.5,
            ((mb0[3] - mb0[1]) * 0.45).clamp(6.8, 24.0),
            0.25,
            1,
            Some((mb0[0] - geom.status_boxes[5][2] - 8.0).max(20.0)),
        );

        let mem_labels: [&str; 5] = ["1", "2", "3", "4", "FLAT"];
        for (i, label) in mem_labels.iter().enumerate() {
            let b = geom.mem_boxes[i];
            rasterize_text_r8(
                &mut self.top_bot_cpu,
                tw,
                th,
                label,
                font,
                (b[0] + b[2]) * 0.5,
                (b[1] + b[3]) * 0.5,
                ((b[3] - b[1]) * 0.50).clamp(6.8, 26.0),
                0.1,
                0,
                Some((b[2] - b[0] - 3.0).max(6.0)),
            );
        }

        // 2. Bottom octave frequency labels (80..10k Hz) + LEVEL column + Hz unit tag
        let bot_y_off = geom.top_strip_h as f32;
        let bot_h_f = geom.bot_strip_h as f32;
        let freq_px = (bot_h_f * 0.38).clamp(7.5, 28.0);
        let freq_cy = bot_y_off + (bot_h_f * 0.50).round();
        for (i, label) in SE9_BAND_LABELS.iter().enumerate() {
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
                Some((geom.band_w as f32 - 4.0).max(12.0)),
            );
        }
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "LEVEL",
            font,
            geom.level_x0 as f32 + geom.level_w as f32 * 0.5,
            freq_cy,
            (bot_h_f * 0.35).clamp(7.0, 26.0),
            0.28,
            0,
            Some((geom.level_w as f32 - 4.0).max(18.0)),
        );
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "Hz",
            font,
            geom.ladder_x0 as f32 + geom.ladder_w as f32 - 10.0,
            freq_cy,
            (bot_h_f * 0.32).clamp(6.8, 22.0),
            0.1,
            1,
            Some((geom.ladder_w as f32 - 8.0).max(14.0)),
        );

        // 3. Left vertical dB calibration ladder (+12, +8, +4, 0, -4, -8, -12, dB)
        let grid_h_f = geom.grid_h as f32;
        let seg_h = grid_h_f / SE9_VFD_NUM_SEGS as f32;
        let lad_px = (seg_h * 1.15).clamp(7.0, 25.0).min(geom.ladder_w as f32 * 0.36);
        let lad_x = (geom.ladder_w as f32 - 10.0).max(10.0);
        let row_cy = |row_idx: i32| -> f32 { grid_h_f - (row_idx as f32 + 0.5) * seg_h };
        let min_cy = lad_px * 0.56;
        let max_cy = (grid_h_f - lad_px * 0.56).max(min_cy);
        for &(row_idx, lbl) in &[
            (24, "+12"),
            (20, "+8"),
            (16, "+4"),
            (12, "0"),
            (8, "-4"),
            (4, "-8"),
            (0, "-12"),
        ] {
            rasterize_text_r8(
                &mut self.ladder_cpu,
                lw,
                lh,
                lbl,
                font,
                lad_x,
                row_cy(row_idx).clamp(min_cy, max_cy),
                lad_px,
                0.10,
                1,
                Some((geom.ladder_w as f32 - 12.0).max(14.0)),
            );
        }
        rasterize_text_r8(
            &mut self.ladder_cpu,
            lw,
            lh,
            "dB",
            font,
            lad_x,
            (row_cy(24) + row_cy(20)) * 0.5,
            (lad_px * 0.72).max(6.2),
            0.1,
            1,
            None,
        );

        self.ink_upload_dirty = true;
        self.ink_bytes as i64 - old_bytes
    }

    #[allow(clippy::too_many_arguments)]
    fn step_channel_ballistics(
        levels: &mut [f32; SE9_VFD_TOTAL_COLS],
        peaks: &mut [f32; SE9_VFD_TOTAL_COLS],
        timers: &mut [f32; SE9_VFD_TOTAL_COLS],
        spec_512: &[f32; 512],
        iso_ctx: Option<(&[f32; 31], &[f32; 31], f32)>,
        transient: f32,
        dt: f32,
    ) {
        let mut sum_e = 0.0_f32;
        let mut max_e = 0.0_f32;
        for i in 0..SE9_NUM_BANDS {
            let fc = SE9_BANDS_HZ[i];
            let target = if let Some((iso31, perc31, punch)) = iso_ctx {
                let tilt = 1.0 + (i as f32 / 7.0) * 0.22;
                (controller::sample_iso31_rta01(iso31, perc31, punch, fc) * tilt).clamp(0.0, 1.0)
            } else {
                sample_octave_energy(spec_512, fc, i, transient)
            };
            sum_e += target;
            max_e = max_e.max(target);
            if target >= levels[i] {
                levels[i] = levels[i] * 0.22 + target * 0.78;
            } else {
                let fall = (3.4 * dt).clamp(0.0, 1.0);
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
        // Dedicated right-hand overall LEVEL column (RMS/peak reference)
        let lvl_target = ((sum_e / SE9_NUM_BANDS as f32) * 0.85 + max_e * 0.28).clamp(0.0, 1.0);
        if lvl_target >= levels[8] {
            levels[8] = levels[8] * 0.24 + lvl_target * 0.76;
        } else {
            let fall = (2.9 * dt).clamp(0.0, 1.0);
            levels[8] = (levels[8] + (lvl_target - levels[8]) * fall).max(0.0);
        }
        if levels[8] >= peaks[8] {
            peaks[8] = levels[8];
            timers[8] = PEAK_HOLD_SEC;
        } else if timers[8] > 0.0 {
            timers[8] = (timers[8] - dt).max(0.0);
        } else {
            peaks[8] = (peaks[8] - PEAK_DECAY_PER_SEC * dt).max(levels[8]);
        }
    }
}

impl DisplayController for VfdSe9Controller {
    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        scene: Option<&mut GlbScene>,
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
        for i in 0..SE9_NUM_BANDS {
            let fc = SE9_BANDS_HZ[i];
            if has_iso31 {
                let tilt = 1.0 + (i as f32 / 7.0) * 0.22;
                let lv = (controller::sample_iso31_rta01(&snap.iso31_l, &snap.percussive_energy_31, punch, fc) * tilt).clamp(0.0, 1.0);
                let rv = (controller::sample_iso31_rta01(&snap.iso31_r, &snap.percussive_energy_31, punch, fc) * tilt).clamp(0.0, 1.0);
                max_raw = max_raw.max(lv).max(rv);
            } else {
                max_raw = max_raw
                    .max(sample_octave_energy(&snap.bands_512_l, fc, i, tr))
                    .max(sample_octave_energy(&snap.bands_512_r, fc, i, tr));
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
            dt,
        );
        Self::step_channel_ballistics(
            &mut self.levels_r,
            &mut self.peaks_r,
            &mut self.timers_r,
            &snap.bands_512_r,
            has_iso31.then_some((&snap.iso31_r, &snap.percussive_energy_31, punch)),
            tr,
            dt,
        );

        let mut sum_e = 0.0_f32;
        let mut live_max = 0.0_f32;
        for i in 0..SE9_VFD_TOTAL_COLS {
            sum_e += self.levels_l[i] + self.levels_r[i];
            live_max = live_max.max(self.levels_l[i]).max(self.levels_r[i]);
        }
        let target_bounce = (sum_e / (SE9_VFD_TOTAL_COLS as f32 * 2.0)).clamp(0.0, 1.0);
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
            live_max = 0.0;
            for i in 0..SE9_VFD_TOTAL_COLS {
                live_max = live_max.max(self.levels_l[i]).max(self.levels_r[i]);
            }
        }

        // Preserve optional legacy 3D GLB fader articulation compatibility (wave16 suite)
        if let Some(sc) = scene {
            for fi in 0..SE9_NUM_BANDS {
                let lname = format!("Fader_L{fi}");
                let rname = format!("Fader_R{fi}");
                if sc.control_manual_value(&lname).is_none() {
                    let nl = ((self.eq_l_db[fi] + 12.0) / 24.0).clamp(0.0, 1.0);
                    let _ = sc.stage_node_articulation(
                        &lname,
                        Vec3::new(0.0, (nl - 0.5) * 0.028, 0.0),
                        Vec3::ONE,
                        [1.0, 0.25 + 0.75 * self.levels_l[fi], 0.0, 0.0],
                    );
                }
                if sc.control_manual_value(&rname).is_none() {
                    let nr = ((self.eq_r_db[fi] + 12.0) / 24.0).clamp(0.0, 1.0);
                    let _ = sc.stage_node_articulation(
                        &rname,
                        Vec3::new(0.0, (nr - 0.5) * 0.028, 0.0),
                        Vec3::ONE,
                        [1.0, 0.25 + 0.75 * self.levels_r[fi], 0.0, 0.0],
                    );
                }
            }
            sc.flush_articulated_batches(queue);
        }

        let over_on = live_max > 0.86;
        let under_on = !is_silent && live_max >= 0.03 && live_max < 0.22;

        let pack9 = |arr: &[f32; SE9_VFD_TOTAL_COLS]| -> [[f32; 4]; 3] {
            [
                [fin0(arr[0]), fin0(arr[1]), fin0(arr[2]), fin0(arr[3])],
                [fin0(arr[4]), fin0(arr[5]), fin0(arr[6]), fin0(arr[7])],
                [fin0(arr[8]), 0.0, 0.0, 0.0],
            ]
        };
        let pack8 = |arr: &[f32; SE9_NUM_BANDS]| -> [[f32; 4]; 2] {
            [
                [fin0(arr[0]), fin0(arr[1]), fin0(arr[2]), fin0(arr[3])],
                [fin0(arr[4]), fin0(arr[5]), fin0(arr[6]), fin0(arr[7])],
            ]
        };

        let u = VfdSe9Uniform {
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
                self.geom.level_x0 as f32,
                self.geom.level_w as f32,
            ],
            vert: [
                self.geom.grid_y0 as f32,
                self.geom.grid_h as f32,
                self.geom.header_rule_y as f32,
                self.geom.band_w as f32,
            ],
            state_a: [
                self.active_memory_i as f32,
                self.channel_mode as f32,
                if self.eq_on { 1.0 } else { 0.0 },
                self.se9_step_db,
            ],
            state_b: [
                self.se9_mesh_glow,
                if over_on { 1.0 } else { 0.0 },
                if under_on { 1.0 } else { 0.0 },
                if self.geom.is_bare { 1.0 } else { 0.0 },
            ],
            levels_l: pack9(&self.levels_l),
            levels_r: pack9(&self.levels_r),
            peaks_l: pack9(&self.peaks_l),
            peaks_r: pack9(&self.peaks_r),
            eq_l_db: pack8(&self.eq_l_db),
            eq_r_db: pack8(&self.eq_r_db),
            status_boxes: self.geom.status_boxes,
            mem_boxes: self.geom.mem_boxes,
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_se_9_pass"),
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
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdSe9Uniform>() as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("se9_curve_mode", PresetParamValue::Choice(i)) => {
                    self.se9_curve_mode = i.min(3);
                }
                ("se9_step_db", PresetParamValue::Choice(i)) => {
                    self.se9_step_db = [1.0, 2.0, 3.0][i.min(2)];
                }
                ("se9_mesh_glow", PresetParamValue::Float(v)) => {
                    self.se9_mesh_glow = fin0(v).clamp(0.40, 1.80);
                }
                _ => {}
            }
        }
    }

    fn sync_se_9_panel(
        &mut self,
        eq_l_db: [f32; 8],
        eq_r_db: [f32; 8],
        active_memory: i32,
        channel_mode: u8,
        eq_on: bool,
        is_bare_viewport: bool,
    ) {
        self.eq_l_db = eq_l_db;
        self.eq_r_db = eq_r_db;
        self.active_memory_i = active_memory;
        self.channel_mode = channel_mode.min(2);
        self.eq_on = eq_on;
        self.is_bare_viewport = is_bare_viewport;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.56],
            color_power: [0.17, 0.90, 1.00, 0.05 + 0.58 * self.bounce_energy],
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
                controller::create_display_target(device, "sonora_vfd_se_9_out", w, h);
            self.tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }

        let geom = VfdSe9Geometry::compute(w, h, self.is_bare_viewport);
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
            ("se9_curve_mode".into(), self.se9_curve_mode as f32),
            ("se9_step_db".into(), self.se9_step_db),
            ("se9_mesh_glow".into(), self.se9_mesh_glow),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn se_9_vfd_geometry_fits_faceplate_and_5k_bare_vram_budget() {
        let g_fp = VfdSe9Geometry::compute(769, 282, false);
        assert_eq!(g_fp.grid_x0, g_fp.ladder_x0 + g_fp.ladder_w);
        assert_eq!(g_fp.div_x0, g_fp.grid_x0 + g_fp.grid_w);
        assert_eq!(g_fp.level_x0, g_fp.div_x0 + g_fp.div_w);
        assert!(g_fp.level_w > g_fp.band_w, "LEVEL column must be wider than octave bands");
        assert!(g_fp.status_boxes[5][2] < g_fp.mem_boxes[0][0]);
        assert!(g_fp.mem_boxes[4][2] <= (g_fp.level_x0 + g_fp.level_w) as f32 + 1.0);

        let g_bare = VfdSe9Geometry::compute(5120, 1440, true);
        let out_bytes = 5120_u64 * 1440 * 8;
        let tb_bytes = 5120_u64 * (g_bare.top_strip_h + g_bare.bot_strip_h) as u64;
        let ld_bytes = (g_bare.ladder_w as u64) * (g_bare.grid_h as u64);
        let total = out_bytes + tb_bytes + ld_bytes + std::mem::size_of::<VfdSe9Uniform>() as u64;
        assert!(
            total <= crate::quality::MAX_PRESET_VRAM_BYTES,
            "5K BareSpectrum VRAM {total} exceeds 64 MiB budget"
        );
    }
}
