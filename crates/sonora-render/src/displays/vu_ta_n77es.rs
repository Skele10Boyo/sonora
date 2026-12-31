use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{
    self, DiegeticBounceLight, DisplayController, DisplayProvider,
};
use crate::glb_scene::GlbScene;

const ARC_START: f32 = -0.745 * std::f32::consts::PI;
const ARC_END: f32 = -0.255 * std::f32::consts::PI;

const TAG_BLACK: u8 = 0;
const TAG_CRIMSON: u8 = 85;
const TAG_RANGE_X01: u8 = 170;

const DB_TO_U_KNOTS: [(f32, f32); 10] = [
    (-50.0, 0.00),
    (-40.0, 0.14),
    (-30.0, 0.29),
    (-20.0, 0.45),
    (-10.0, 0.62),
    (-5.0, 0.74),
    (0.0, 0.83),
    (2.0, 0.92),
    (3.0, 0.98),
    (3.6, 1.00),
];

const WATTS_LABELS: [(f32, &str, u8); 9] = [
    (0.00, ".001", TAG_BLACK),
    (0.14, ".005", TAG_BLACK),
    (0.29, ".05", TAG_BLACK),
    (0.45, "0.5", TAG_BLACK),
    (0.62, "5", TAG_BLACK),
    (0.74, "25", TAG_BLACK),
    (0.83, "100", TAG_CRIMSON),
    (0.92, "200", TAG_CRIMSON),
    (0.98, "270W", TAG_CRIMSON),
];

const DB_LABELS: [(f32, &str, u8); 9] = [
    (0.00, "-50", TAG_BLACK),
    (0.14, "-40", TAG_BLACK),
    (0.29, "-30", TAG_BLACK),
    (0.45, "-20", TAG_BLACK),
    (0.62, "-10", TAG_BLACK),
    (0.74, "-5", TAG_BLACK),
    (0.83, "0", TAG_BLACK),
    (0.92, "+2", TAG_CRIMSON),
    (0.98, "+3", TAG_CRIMSON),
];

/// Exact shared integer-snapped geometry for the TA-N77ES twin panoramic analog meter pair.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct MeterPairGeometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub pad_x: u32,
    pub pad_y: u32,
    pub mullion_w: u32,
    pub win_w: u32,
    pub win_h: u32,
    pub left_win: [f32; 4],
    pub right_win: [f32; 4],
    pub pivot_x: f32,
    pub pivot_y: f32,
    pub r_arc: f32,
    pub dial_s: f32,
    pub right_strip_h: u32,
    pub peak_led_rel: [f32; 2],
}

pub fn compute_meter_pair_geometry(total_w: u32, total_h: u32, is_bare: bool) -> MeterPairGeometry {
    let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
    let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);

    let (pad_x, pad_y, mullion_raw) = if is_bare {
        let px = ((tw as f32 * 0.008).round() as u32).clamp(4, 28);
        let py = ((th as f32 * 0.014).round() as u32).clamp(4, 28);
        let mw = ((tw as f32 * 0.010).round() as u32).clamp(6, 40);
        (px, py, mw)
    } else {
        let mw = ((tw as f32 * 0.022).round() as u32).clamp(8, 64);
        (0, 0, mw)
    };

    let avail_w = tw.saturating_sub(2 * pad_x + mullion_raw).max(200);
    let win_w = avail_w / 2;
    let mullion_w = tw.saturating_sub(2 * pad_x + 2 * win_w);
    let win_h = th.saturating_sub(2 * pad_y).max(120);

    let w_f = win_w as f32;
    let h_f = win_h as f32;
    let r_arc = (0.485 * w_f).min(0.870 * h_f).max(40.0);
    let dial_ref_h = r_arc / 0.870;
    let y_arc_top = ((h_f - dial_ref_h).max(0.0) * 0.36 + 0.370 * dial_ref_h).round();
    let pivot_x = (0.5 * w_f).round();
    let pivot_y = (y_arc_top + r_arc).max(h_f + 0.14 * r_arc).round();
    let dial_s = (r_arc / 340.0).clamp(0.32, 4.5);
    let right_strip_h = ((32.0 * dial_s).round() as u32).clamp(18, 120);

    let lx = pad_x as f32;
    let wy = pad_y as f32;
    let rx = (pad_x + win_w + mullion_w) as f32;

    // Recessed ruby PEAK jewel sits cleanly below the upper-right DECIBELS title and above the +3 dB arc.
    let peak_led_rel = [0.905, 0.225];

    MeterPairGeometry {
        total_w: tw,
        total_h: th,
        is_bare,
        pad_x,
        pad_y,
        mullion_w,
        win_w,
        win_h,
        left_win: [lx, wy, w_f, h_f],
        right_win: [rx, wy, w_f, h_f],
        pivot_x,
        pivot_y,
        r_arc,
        dial_s,
        right_strip_h,
        peak_led_rel,
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct VuTaN77EsUniform {
    pub canvas: [f32; 4],
    pub left_win: [f32; 4],
    pub right_win: [f32; 4],
    pub arc_geom: [f32; 4],
    pub needle_state: [f32; 4],
    pub lamps_and_flags: [f32; 4],
    pub extras: [f32; 4],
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

fn load_dial_font() -> Option<fontdue::Font> {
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

/// Analytical anti-aliased Greek capital Omega (`Ω`) when a fallback font lacks U+03A9.
fn stamp_omega(
    cov: &mut [u8],
    tag: &mut [u8],
    cw: usize,
    ch: usize,
    tw: usize,
    th: usize,
    pen_x: f32,
    baseline_y: f32,
    px_size: f32,
    tag_val: u8,
) -> f32 {
    let r = (px_size * 0.28).max(2.0);
    let w = (r * 2.6 + 2.0).ceil();
    let cx = pen_x + w * 0.5;
    let cy = baseline_y - r * 1.18;
    let stroke = (px_size * 0.125).max(0.9);
    let x0 = (cx - w * 0.55 - 1.0).floor().max(0.0) as usize;
    let x1 = (cx + w * 0.55 + 1.0).ceil().min(cw as f32) as usize;
    let y0 = (cy - r - stroke - 1.0).floor().max(0.0) as usize;
    let y1 = (baseline_y + stroke + 1.0).ceil().min(ch as f32) as usize;
    for ry in y0..y1 {
        let fy = ry as f32 + 0.5;
        let row = ry * cw;
        for rx in x0..x1 {
            let fx = rx as f32 + 0.5;
            let dx = fx - cx;
            let dy = fy - cy;
            let ang = dy.atan2(dx);
            let ring_d = if ang > 0.62 && ang < 2.52 {
                999.0
            } else {
                ((dx * dx + dy * dy).sqrt() - r).abs() - stroke * 0.5
            };
            let foot_y = (fy - (baseline_y - stroke * 0.5)).abs() - stroke * 0.5;
            let left_foot = (dx.clamp(-r * 1.15, -r * 0.42) - dx).abs().max(foot_y);
            let right_foot = (dx.clamp(r * 0.42, r * 1.15) - dx).abs().max(foot_y);
            let d = ring_d.min(left_foot).min(right_foot);
            let a = (1.0 - ((d + 0.5) / 1.0).clamp(0.0, 1.0)).clamp(0.0, 1.0);
            let u8c = (a * 255.0).round() as u8;
            if u8c > cov[row + rx] {
                cov[row + rx] = u8c;
                if u8c >= 16 {
                    let tx = (rx / 2).min(tw - 1);
                    let ty = (ry / 2).min(th - 1);
                    tag[ty * tw + tx] = tag_val;
                }
            }
        }
    }
    w
}

fn measure_text(text: &str, font: Option<&fontdue::Font>, px_size: f32, tracking: f32) -> f32 {
    if let Some(f) = font {
        let mut w = 0.0_f32;
        for ch in text.chars() {
            if ch == 'Ω' && f.lookup_glyph_index(ch) == 0 {
                let r = (px_size * 0.28).max(2.0);
                w += (r * 2.6 + 2.0).ceil() + tracking;
            } else {
                w += f.metrics(ch, px_size).advance_width + tracking;
            }
        }
        (w - tracking).max(0.0)
    } else {
        text.chars().count() as f32 * (px_size * 0.58 + tracking)
    }
}

#[allow(clippy::too_many_arguments)]
fn rasterize_text_tagged(
    cov: &mut [u8],
    tag: &mut [u8],
    cw: usize,
    ch: usize,
    tw: usize,
    th: usize,
    text: &str,
    font: Option<&fontdue::Font>,
    anchor_x: f32,
    cy_px: f32,
    px_size: f32,
    tracking: f32,
    align: i32, // -1 left, 0 center, +1 right
    tag_val: u8,
) {
    let size = px_size.round().max(6.5);
    let total_w = measure_text(text, font, size, tracking);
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
            if ch_c == 'Ω' && f.lookup_glyph_index(ch_c) == 0 {
                pen_x += stamp_omega(cov, tag, cw, ch, tw, th, pen_x, baseline_y, size, tag_val) + tracking;
                continue;
            }
            let (metrics, bitmap) = f.rasterize(ch_c, size);
            let gx0 = (pen_x + metrics.xmin as f32).round() as i32;
            let gy0 = (baseline_y - metrics.ymin as f32 - metrics.height as f32).round() as i32;
            for by in 0..metrics.height {
                let dy = gy0 + by as i32;
                if dy < 0 || dy >= ch as i32 {
                    continue;
                }
                let row_off = dy as usize * cw;
                for bx in 0..metrics.width {
                    let dx = gx0 + bx as i32;
                    if dx < 0 || dx >= cw as i32 {
                        continue;
                    }
                    let c = bitmap[by * metrics.width + bx];
                    if c > cov[row_off + dx as usize] {
                        cov[row_off + dx as usize] = c;
                        if c >= 12 {
                            let tx = ((dx as usize) / 2).min(tw - 1);
                            let ty = ((dy as usize) / 2).min(th - 1);
                            tag[ty * tw + tx] = tag_val;
                        }
                    }
                }
            }
            pen_x += metrics.advance_width + tracking;
        }
    } else {
        // Minimal rectangular stroke fallback when no system TTF exists.
        let ch_w = (size * 0.55).round().max(4.0) as i32;
        let ch_h = (size * 0.78).round().max(6.0) as i32;
        let y0 = (cy_px - ch_h as f32 * 0.5).round() as i32;
        let mut pen_x = start_x as i32;
        for ch_c in text.chars() {
            if ch_c != ' ' {
                for ry in 0..ch_h {
                    let dy = y0 + ry;
                    if dy < 0 || dy >= ch as i32 {
                        continue;
                    }
                    for rx in 0..ch_w {
                        let dx = pen_x + rx;
                        if dx < 0 || dx >= cw as i32 {
                            continue;
                        }
                        if rx == 0 || rx + 1 == ch_w || ry == 0 || ry + 1 == ch_h {
                            let idx = dy as usize * cw + dx as usize;
                            cov[idx] = 220;
                            let tx = ((dx as usize) / 2).min(tw - 1);
                            let ty = ((dy as usize) / 2).min(th - 1);
                            tag[ty * tw + tx] = tag_val;
                        }
                    }
                }
            }
            pen_x += ch_w + 2;
        }
    }
}

fn db_to_meter_u(db: f32) -> f32 {
    if !db.is_finite() || db <= -50.0 {
        return 0.0;
    }
    for i in 0..(DB_TO_U_KNOTS.len() - 1) {
        let (d0, u0) = DB_TO_U_KNOTS[i];
        let (d1, u1) = DB_TO_U_KNOTS[i + 1];
        if db <= d1 {
            let t = ((db - d0) / (d1 - d0)).clamp(0.0, 1.0);
            return u0 + (u1 - u0) * t;
        }
    }
    1.0
}

fn atten_norm_to_db(norm: f32) -> Option<f32> {
    let n = fin0(norm).clamp(0.0, 1.0);
    if n <= 0.001 {
        return None;
    }
    if n <= 0.86 {
        Some(-48.0 * (1.0 - n / 0.86))
    } else {
        Some(3.0 * ((n - 0.86) / 0.14))
    }
}

fn create_r8_tex(device: &wgpu::Device, label: &str, w: u32, h: u32) -> (wgpu::Texture, wgpu::TextureView, u64) {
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

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct DialCacheKey {
    total_w: u32,
    total_h: u32,
    is_bare: bool,
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::VuTaN77Es`.
pub struct VuTaN77EsProvider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    mat_sampler: wgpu::Sampler,
    cotton_view: wgpu::TextureView,
}

impl VuTaN77EsProvider {
    pub fn new(
        device: &wgpu::Device,
        audio_group0: &AudioGroup0Resources,
        materials: &crate::faceplates::materials::OpticalMaterialPack,
    ) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vu_ta_n77es_bgl"),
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
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 5,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vu_ta_n77es_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/vu_ta_n77es.wgsl").into()),
        });
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("vu_ta_n77es_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self {
            bgl,
            pipeline,
            mat_sampler: materials.sampler.clone(),
            cotton_view: materials.warm_cotton_cardstock.view.clone(),
        }
    }
}

impl DisplayProvider for VuTaN77EsProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VuTaN77Es
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VuTaN77EsController::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
            self.mat_sampler.clone(),
            self.cotton_view.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel controller for `Sony ES TA-N77ES` twin incandescent wattmeters.
pub struct VuTaN77EsController {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    uniform_buf: wgpu::Buffer,
    tex: wgpu::Texture,
    view: wgpu::TextureView,
    out_w: u32,
    out_h: u32,
    out_bytes: u64,

    dial_font: Option<fontdue::Font>,
    dial_cov_tex: wgpu::Texture,
    dial_cov_view: wgpu::TextureView,
    dial_tag_tex: wgpu::Texture,
    dial_tag_view: wgpu::TextureView,
    dial_cov_w: u32,
    dial_cov_h: u32,
    dial_tag_w: u32,
    dial_tag_h: u32,
    dial_bytes: u64,
    dial_cov_cpu: Vec<u8>,
    dial_tag_cpu: Vec<u8>,
    dial_upload_dirty: bool,
    dial_key: Option<DialCacheKey>,
    mat_sampler: wgpu::Sampler,
    cotton_view: wgpu::TextureView,
    bg: wgpu::BindGroup,

    geom: MeterPairGeometry,

    // Parameters & front-panel state
    atten_left: f32,
    atten_right: f32,
    lamp_warmth: f32,
    meter_lamp_on: bool,
    lamp_dim_gain: f32,
    range_x01: bool,
    peak_hold_on: bool,
    is_bare_viewport: bool,

    // Stereo L/R 2nd-order under-damped d'Arsonval spring-damper ballistics
    pub vu_pos_l: f32,
    pub vu_pos_r: f32,
    vu_vel_l: f32,
    vu_vel_r: f32,
    pub peak_hold_l: f32,
    pub peak_hold_r: f32,
    peak_hold_timer_l: f32,
    peak_hold_timer_r: f32,
    pub peak_led_l: f32,
    pub peak_led_r: f32,
    silence_sec: f32,
    bounce_energy: f32,
}

impl VuTaN77EsController {
    fn new(
        device: &wgpu::Device,
        bgl: wgpu::BindGroupLayout,
        pipeline: wgpu::ComputePipeline,
        mat_sampler: wgpu::Sampler,
        cotton_view: wgpu::TextureView,
    ) -> Self {
        let init_w = 640_u32;
        let init_h = 360_u32;
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_vu_ta_n77es_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vu_ta_n77es_uniform"),
            size: std::mem::size_of::<VuTaN77EsUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let (dial_cov_tex, dial_cov_view, cov_b) =
            create_r8_tex(device, "sonora_vu_ta_n77es_dial_cov", 1, 1);
        let (dial_tag_tex, dial_tag_view, tag_b) =
            create_r8_tex(device, "sonora_vu_ta_n77es_dial_tag", 1, 1);
        let bg = Self::build_bg(
            device,
            &bgl,
            &view,
            &uniform_buf,
            &dial_cov_view,
            &dial_tag_view,
            &mat_sampler,
            &cotton_view,
        );
        let geom = compute_meter_pair_geometry(init_w, init_h, false);

        Self {
            bgl,
            pipeline,
            uniform_buf,
            tex,
            view,
            out_w: init_w,
            out_h: init_h,
            out_bytes,
            dial_font: load_dial_font(),
            dial_cov_tex,
            dial_cov_view,
            dial_tag_tex,
            dial_tag_view,
            dial_cov_w: 1,
            dial_cov_h: 1,
            dial_tag_w: 1,
            dial_tag_h: 1,
            dial_bytes: cov_b + tag_b,
            dial_cov_cpu: Vec::new(),
            dial_tag_cpu: Vec::new(),
            dial_upload_dirty: false,
            dial_key: None,
            mat_sampler,
            cotton_view,
            bg,
            geom,
            atten_left: 0.86,
            atten_right: 0.86,
            lamp_warmth: 0.94,
            meter_lamp_on: true,
            lamp_dim_gain: 1.0,
            range_x01: false,
            peak_hold_on: true,
            is_bare_viewport: false,
            vu_pos_l: 0.0,
            vu_pos_r: 0.0,
            vu_vel_l: 0.0,
            vu_vel_r: 0.0,
            peak_hold_l: 0.0,
            peak_hold_r: 0.0,
            peak_hold_timer_l: 0.0,
            peak_hold_timer_r: 0.0,
            peak_led_l: 0.0,
            peak_led_r: 0.0,
            silence_sec: 0.0,
            bounce_energy: 0.0,
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn build_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_view: &wgpu::TextureView,
        uniform_buf: &wgpu::Buffer,
        cov_view: &wgpu::TextureView,
        tag_view: &wgpu::TextureView,
        mat_sampler: &wgpu::Sampler,
        cotton_view: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vu_ta_n77es_bg"),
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
                    resource: wgpu::BindingResource::TextureView(cov_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(tag_view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::Sampler(mat_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(cotton_view),
                },
            ],
        })
    }

    fn rebuild_dial_ink_cpu(&mut self, device: &wgpu::Device, geom: MeterPairGeometry) -> i64 {
        let cov_w = geom.win_w.max(1);
        let cov_h = geom.win_h.saturating_add(geom.right_strip_h).max(1);
        let tag_w = cov_w.div_ceil(2).max(1);
        let tag_h = cov_h.div_ceil(2).max(1);

        let old_b = self.dial_bytes as i64;
        if self.dial_cov_w != cov_w || self.dial_cov_h != cov_h {
            let (ct, cv, cb) = create_r8_tex(device, "sonora_vu_ta_n77es_dial_cov", cov_w, cov_h);
            let (tt, tv, tb) = create_r8_tex(device, "sonora_vu_ta_n77es_dial_tag", tag_w, tag_h);
            self.dial_cov_tex = ct;
            self.dial_cov_view = cv;
            self.dial_tag_tex = tt;
            self.dial_tag_view = tv;
            self.dial_cov_w = cov_w;
            self.dial_cov_h = cov_h;
            self.dial_tag_w = tag_w;
            self.dial_tag_h = tag_h;
            self.dial_bytes = cb + tb;
        }

        let cw = cov_w as usize;
        let ch = cov_h as usize;
        let tw = tag_w as usize;
        let th = tag_h as usize;
        self.dial_cov_cpu.resize(cw * ch, 0);
        self.dial_cov_cpu.fill(0);
        self.dial_tag_cpu.resize(tw * th, 0);
        self.dial_tag_cpu.fill(0);

        let font = self.dial_font.as_ref();
        let s = geom.dial_s;
        let r_arc = geom.r_arc;
        let px = geom.pivot_x;
        let py = geom.pivot_y;
        let win_h_f = geom.win_h as f32;
        let win_w_f = geom.win_w as f32;

        // Outer WATTS / 8Ω numerals along arc
        let r_watts = r_arc + 24.5 * s;
        let watts_px = (12.0 * s).clamp(7.5, 42.0);
        for &(u, label, tag_val) in &WATTS_LABELS {
            let ang = ARC_START + (ARC_END - ARC_START) * u;
            let tang_x = -ang.sin();
            let tang_y = ang.cos();
            let (r_off, nudge, extra_x, extra_y) = if label == "270W" {
                (6.5 * s, -2.5 * s, 14.0 * s, -2.0 * s)
            } else if label == "200" {
                (1.5 * s, -5.0 * s, 0.0, 0.0)
            } else if label == ".001" {
                (3.0 * s, -5.5 * s, -5.0 * s, 0.0)
            } else {
                (0.0, 0.0, 0.0, 0.0)
            };
            let ax = px + ang.cos() * (r_watts + r_off) + tang_x * nudge + extra_x;
            let ay = py + ang.sin() * (r_watts + r_off) + tang_y * nudge + extra_y;
            rasterize_text_tagged(
                &mut self.dial_cov_cpu,
                &mut self.dial_tag_cpu,
                cw,
                ch,
                tw,
                th,
                label,
                font,
                ax,
                ay,
                watts_px,
                0.25 * s,
                0,
                tag_val,
            );
        }

        // Inner DECIBELS numerals along arc
        let r_db = r_arc - 31.5 * s;
        let db_px = (10.8 * s).clamp(7.0, 38.0);
        for &(u, label, tag_val) in &DB_LABELS {
            let ang = ARC_START + (ARC_END - ARC_START) * u;
            let tang_x = -ang.sin();
            let tang_y = ang.cos();
            let nudge = if label == "+3" {
                5.5 * s
            } else if label == "+2" {
                -2.5 * s
            } else {
                0.0
            };
            let ax = px + ang.cos() * r_db + tang_x * nudge;
            let ay = py + ang.sin() * r_db + tang_y * nudge;
            rasterize_text_tagged(
                &mut self.dial_cov_cpu,
                &mut self.dial_tag_cpu,
                cw,
                ch,
                tw,
                th,
                label,
                font,
                ax,
                ay,
                db_px,
                0.20 * s,
                0,
                tag_val,
            );
        }

        // Upper-left & upper-right dial titles (symmetric horizontal baseline)
        let title_px = (10.5 * s).clamp(7.0, 34.0);
        let title_y = (win_h_f * 0.130).round();
        let side_pad = (28.0 * s).clamp(12.0, 96.0);
        rasterize_text_tagged(
            &mut self.dial_cov_cpu,
            &mut self.dial_tag_cpu,
            cw,
            ch,
            tw,
            th,
            "WATTS / 8Ω",
            font,
            side_pad,
            title_y,
            title_px,
            0.55 * s,
            -1,
            TAG_BLACK,
        );
        rasterize_text_tagged(
            &mut self.dial_cov_cpu,
            &mut self.dial_tag_cpu,
            cw,
            ch,
            tw,
            th,
            "DECIBELS",
            font,
            win_w_f - side_pad,
            title_y,
            title_px,
            0.55 * s,
            1,
            TAG_BLACK,
        );

        // Micro-caption beside recessed ruby PEAK overload jewel LED
        let led_x = geom.peak_led_rel[0] * win_w_f;
        let led_y = geom.peak_led_rel[1] * win_h_f;
        rasterize_text_tagged(
            &mut self.dial_cov_cpu,
            &mut self.dial_tag_cpu,
            cw,
            ch,
            tw,
            th,
            "PEAK",
            font,
            led_x - (11.0 * s).max(7.0),
            led_y,
            (8.6 * s).clamp(6.5, 26.0),
            0.45 * s,
            1,
            TAG_CRIMSON,
        );

        // Lower movement legends: LEFT strictly above bridge cap in main window, RIGHT inside extra bottom strip
        let cap_h_px = (win_h_f * 0.125).clamp(16.0, 120.0);
        let leg_y1 = (win_h_f - 1.04 * cap_h_px).round();
        let strip_h_f = geom.right_strip_h as f32;
        let legend_y_main = (leg_y1 - strip_h_f * 0.50).round();
        let legend_y_right = (win_h_f + strip_h_f * 0.50).round();

        // Conditional RANGE x0.1 indicator (centered neatly between inner dB arc and channel legend)
        let x01_y = (py - r_arc + 96.0 * s).clamp(win_h_f * 0.50, (leg_y1 - strip_h_f - 16.0 * s).max(win_h_f * 0.50));
        rasterize_text_tagged(
            &mut self.dial_cov_cpu,
            &mut self.dial_tag_cpu,
            cw,
            ch,
            tw,
            th,
            "×0.1  (27W MAX)",
            font,
            win_w_f * 0.5,
            x01_y,
            (9.8 * s).clamp(6.8, 30.0),
            0.45 * s,
            0,
            TAG_RANGE_X01,
        );

        let legend_px = (9.6 * s).clamp(6.5, 28.0);
        rasterize_text_tagged(
            &mut self.dial_cov_cpu,
            &mut self.dial_tag_cpu,
            cw,
            ch,
            tw,
            th,
            "PEAK POWER · LEFT CHANNEL",
            font,
            win_w_f * 0.5,
            legend_y_main,
            legend_px,
            0.55 * s,
            0,
            TAG_BLACK,
        );
        rasterize_text_tagged(
            &mut self.dial_cov_cpu,
            &mut self.dial_tag_cpu,
            cw,
            ch,
            tw,
            th,
            "PEAK POWER · RIGHT CHANNEL",
            font,
            win_w_f * 0.5,
            legend_y_right,
            legend_px,
            0.55 * s,
            0,
            TAG_BLACK,
        );

        self.dial_upload_dirty = true;
        self.dial_bytes as i64 - old_b
    }

    pub fn dial_texture_dimensions(&self) -> (u32, u32) {
        (self.dial_cov_w, self.dial_cov_h)
    }

    pub fn output_dimensions(&self) -> (u32, u32) {
        (self.out_w, self.out_h)
    }
}

impl DisplayController for VuTaN77EsController {
    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        if self.dial_upload_dirty {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.dial_cov_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &self.dial_cov_cpu,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(self.dial_cov_w),
                    rows_per_image: Some(self.dial_cov_h),
                },
                wgpu::Extent3d {
                    width: self.dial_cov_w,
                    height: self.dial_cov_h,
                    depth_or_array_layers: 1,
                },
            );
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.dial_tag_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &self.dial_tag_cpu,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(self.dial_tag_w),
                    rows_per_image: Some(self.dial_tag_h),
                },
                wgpu::Extent3d {
                    width: self.dial_tag_w,
                    height: self.dial_tag_h,
                    depth_or_array_layers: 1,
                },
            );
            self.dial_upload_dirty = false;
        }

        let dt = dt_sec.clamp(0.0, 0.05);

        // Compute true independent stereo L/R RMS & peak from PCM ring + waveform + spectrum
        let mut sum_sq_l = 0.0_f32;
        let mut sum_sq_r = 0.0_f32;
        let mut peak_l = 0.0_f32;
        let mut peak_r = 0.0_f32;
        for i in 0..512 {
            let pl = fin0(snap.pcm_lr[i][0]).abs();
            let pr = fin0(snap.pcm_lr[i][1]).abs();
            let wl = fin0(snap.waveform_512_l[i]).abs();
            let wr = fin0(snap.waveform_512_r[i]).abs();
            let l = pl.max(wl);
            let r = pr.max(wr);
            sum_sq_l += l * l;
            sum_sq_r += r * r;
            peak_l = peak_l.max(l);
            peak_r = peak_r.max(r);
        }
        let rms_l = (sum_sq_l / 512.0).sqrt();
        let rms_r = (sum_sq_r / 512.0).sqrt();

        let mut spec_l_sq = 0.0_f32;
        let mut spec_r_sq = 0.0_f32;
        for i in 0..128 {
            let bl = fin0(snap.bands_128_l[i]);
            let br = fin0(snap.bands_128_r[i]);
            spec_l_sq += bl * bl;
            spec_r_sq += br * br;
        }
        let spec_rms_l = (spec_l_sq / 128.0).sqrt() * 0.82;
        let spec_rms_r = (spec_r_sq / 128.0).sqrt() * 0.82;
        let raw_l = rms_l.max(spec_rms_l).max(peak_l * 0.56);
        let raw_r = rms_r.max(spec_rms_r).max(peak_r * 0.56);

        let is_silent = controller::is_snapshot_silent(snap) && peak_l.max(peak_r) <= 5.0e-4;
        if is_silent {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }

        let range_boost_db = if self.range_x01 { 10.0 } else { 0.0 };
        let compute_target = |sig_rms: f32, sig_pk: f32, atten_n: f32| -> (f32, f32) {
            if is_silent {
                return (0.0, 0.0);
            }
            let Some(atten_db) = atten_norm_to_db(atten_n) else {
                return (0.0, 0.0);
            };
            // Reference calibration: RMS ~ 0.35 (-9 dBFS) reads right near -3..0 dB / 50..100W.
            let power_db = 20.0 * (sig_rms.max(1.0e-6)).log10() + 8.5 + atten_db + range_boost_db;
            let pk_dbfs = 20.0 * (sig_pk.max(1.0e-6)).log10() + atten_db + range_boost_db;
            let u_tgt = db_to_meter_u(power_db);
            let led_tgt = if pk_dbfs > -2.5 { 1.0 } else { 0.0 };
            (u_tgt, led_tgt)
        };

        let (tgt_l, led_tgt_l) = compute_target(raw_l, peak_l, self.atten_left);
        let (tgt_r, led_tgt_r) = compute_target(raw_r, peak_r, self.atten_right);

        // Sub-stepped 2nd-order under-damped d'Arsonval spring-damper movement
        let sub_steps = 8;
        let sdt = (dt / sub_steps as f32).max(0.0);
        let omega_n = 28.0_f32;
        let zeta = 0.68_f32;
        let k_spr = omega_n * omega_n;
        let c_damp = 2.0 * zeta * omega_n;
        let step_needle = |pos: &mut f32, vel: &mut f32, tgt: f32| {
            for _ in 0..sub_steps {
                let acc = k_spr * (tgt - *pos) - c_damp * *vel;
                *vel += acc * sdt;
                *pos += *vel * sdt;
                if *pos < 0.0 {
                    *pos = 0.0;
                    if *vel < 0.0 {
                        *vel = 0.0;
                    }
                } else if *pos > 1.012 {
                    *pos = 1.012;
                    if *vel > 0.0 {
                        *vel = 0.0;
                    }
                }
            }
        };
        step_needle(&mut self.vu_pos_l, &mut self.vu_vel_l, tgt_l);
        step_needle(&mut self.vu_pos_r, &mut self.vu_vel_r, tgt_r);

        // Peak hold markers & ruby overload jewel LED ballistics
        let update_peak = |cur: &mut f32, timer: &mut f32, lvl: f32| {
            if lvl >= *cur {
                *cur = lvl;
                *timer = 0.70;
            } else if *timer > 0.0 {
                *timer = (*timer - dt).max(0.0);
            } else {
                *cur = (*cur - 0.65 * dt).max(lvl);
            }
        };
        update_peak(&mut self.peak_hold_l, &mut self.peak_hold_timer_l, self.vu_pos_l);
        update_peak(&mut self.peak_hold_r, &mut self.peak_hold_timer_r, self.vu_pos_r);

        let led_decay = (-dt / 0.060).exp();
        self.peak_led_l = if led_tgt_l > self.peak_led_l {
            led_tgt_l
        } else {
            self.peak_led_l * led_decay
        };
        self.peak_led_r = if led_tgt_r > self.peak_led_r {
            led_tgt_r
        } else {
            self.peak_led_r * led_decay
        };

        let target_bounce = self.vu_pos_l.max(self.vu_pos_r).clamp(0.0, 1.0);
        self.bounce_energy += (target_bounce - self.bounce_energy) * 0.25;

        // Mandatory Gate C true-zero silence decay + exact snap-to-zero (< 1e-5 -> 0.0)
        if self.silence_sec > 0.08 {
            let damp = (-dt / 0.042).exp();
            for v in [
                &mut self.vu_pos_l,
                &mut self.vu_pos_r,
                &mut self.vu_vel_l,
                &mut self.vu_vel_r,
                &mut self.peak_hold_l,
                &mut self.peak_hold_r,
                &mut self.peak_hold_timer_l,
                &mut self.peak_hold_timer_r,
                &mut self.peak_led_l,
                &mut self.peak_led_r,
                &mut self.bounce_energy,
            ] {
                *v *= damp;
                if v.abs() < 1.0e-5 {
                    *v = 0.0;
                }
            }
        }

        let lamp_gain = if self.meter_lamp_on {
            self.lamp_dim_gain * self.lamp_warmth
        } else {
            0.0
        };
        let warmth_norm = ((self.lamp_warmth - 0.45) / (1.12 - 0.45)).clamp(0.0, 1.0);

        let u = VuTaN77EsUniform {
            canvas: [
                self.geom.total_w as f32,
                self.geom.total_h as f32,
                if self.geom.is_bare { 1.0 } else { 0.0 },
                self.geom.dial_s,
            ],
            left_win: self.geom.left_win,
            right_win: self.geom.right_win,
            arc_geom: [
                self.geom.pivot_x,
                self.geom.pivot_y,
                self.geom.r_arc,
                self.geom.win_h as f32,
            ],
            needle_state: [
                self.vu_pos_l,
                self.vu_pos_r,
                self.peak_hold_l,
                self.peak_hold_r,
            ],
            lamps_and_flags: [
                self.peak_led_l,
                self.peak_led_r,
                lamp_gain,
                if self.range_x01 { 1.0 } else { 0.0 },
            ],
            extras: [
                if self.peak_hold_on { 1.0 } else { 0.0 },
                self.geom.peak_led_rel[0],
                self.geom.peak_led_rel[1],
                warmth_norm,
            ],
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vu_ta_n77es_pass"),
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
        self.out_bytes + self.dial_bytes + std::mem::size_of::<VuTaN77EsUniform>() as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                match id {
                    "atten_left" => self.atten_left = fin0(v).clamp(0.0, 1.0),
                    "atten_right" => self.atten_right = fin0(v).clamp(0.0, 1.0),
                    "lamp_warmth" => self.lamp_warmth = fin0(v).clamp(0.45, 1.12),
                    _ => {}
                }
            }
        }
    }

    fn sync_ta_n77es_panel(
        &mut self,
        meter_lamp_on: bool,
        lamp_dim_gain: f32,
        range_x01: bool,
        peak_hold_on: bool,
        is_bare_viewport: bool,
    ) {
        self.meter_lamp_on = meter_lamp_on;
        self.lamp_dim_gain = fin0(lamp_dim_gain).clamp(0.0, 1.2);
        self.range_x01 = range_x01;
        self.peak_hold_on = peak_hold_on;
        self.is_bare_viewport = is_bare_viewport;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let lg = if self.meter_lamp_on {
            self.lamp_dim_gain * self.lamp_warmth
        } else {
            0.0
        };
        DiegeticBounceLight {
            pos_radius: [0.0, 0.05, 0.14, 0.60],
            color_power: [0.98, 0.56, 0.16, (0.28 + 0.32 * self.bounce_energy) * lg],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = width.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let h = height.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let key = DialCacheKey {
            total_w: w,
            total_h: h,
            is_bare: self.is_bare_viewport,
        };
        if self.out_w == w && self.out_h == h && self.dial_key == Some(key) {
            return 0;
        }

        let mut delta = 0i64;
        if self.out_w != w || self.out_h != h {
            let old_out = self.out_bytes as i64;
            let (tex, view, new_out) =
                controller::create_display_target(device, "sonora_vu_ta_n77es_out", w, h);
            self.tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }

        let geom = compute_meter_pair_geometry(w, h, self.is_bare_viewport);
        self.geom = geom;
        delta += self.rebuild_dial_ink_cpu(device, geom);
        self.dial_key = Some(key);
        self.bg = Self::build_bg(
            device,
            &self.bgl,
            &self.view,
            &self.uniform_buf,
            &self.dial_cov_view,
            &self.dial_tag_view,
            &self.mat_sampler,
            &self.cotton_view,
        );
        delta
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("atten_left".into(), self.atten_left),
            ("atten_right".into(), self.atten_right),
            ("lamp_warmth".into(), self.lamp_warmth),
            ("vu_pos_l".into(), self.vu_pos_l),
            ("vu_pos_r".into(), self.vu_pos_r),
            ("peak_led_l".into(), self.peak_led_l),
            ("peak_led_r".into(), self.peak_led_r),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn meter_pair_geometry_is_integer_snapped_and_bounded() {
        for &(w, h, bare) in &[(1920u32, 1080u32, true), (5120, 1440, true), (2538, 755, false)] {
            let g = compute_meter_pair_geometry(w, h, bare);
            assert_eq!(g.left_win[2], g.right_win[2]);
            assert_eq!(g.left_win[3], g.right_win[3]);
            assert_eq!(
                (g.left_win[0] + g.left_win[2] + g.mullion_w as f32).round(),
                g.right_win[0].round()
            );
            assert_eq!(
                (g.right_win[0] + g.right_win[2] + g.pad_x as f32).round(),
                w as f32
            );
            assert!(g.pivot_y > g.win_h as f32);
            assert!(g.r_arc > 40.0);
        }
    }

    #[test]
    fn db_to_meter_u_matches_calibration_knots_and_silence() {
        assert_eq!(db_to_meter_u(-120.0), 0.0);
        assert_eq!(db_to_meter_u(-50.0), 0.0);
        assert_eq!(db_to_meter_u(f32::NAN), 0.0);
        assert!((db_to_meter_u(-10.0) - 0.62).abs() < 1.0e-5);
        assert!((db_to_meter_u(0.0) - 0.83).abs() < 1.0e-5);
        assert!((db_to_meter_u(3.0) - 0.98).abs() < 1.0e-5);
        assert_eq!(atten_norm_to_db(0.0), None);
        assert!((atten_norm_to_db(0.86).unwrap()).abs() < 1.0e-4);
    }
}
