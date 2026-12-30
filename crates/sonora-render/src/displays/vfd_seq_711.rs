use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue, SEQ_7_BANDS_HZ,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{
    self, DiegeticBounceLight, DisplayController, DisplayProvider,
};
use crate::faceplates::sony_seq_711::{
    Seq711DisplayMode, SEQ711_BAND_LABELS, SEQ711_FACTORY_CURVES_DB, SEQ711_MEM_BTNS,
};
use crate::glb_scene::GlbScene;

const NUM_SEGS: i32 = 21;
const PEAK_HOLD_SEC: f32 = 0.45;
const PEAK_DECAY_PER_SEC: f32 = 0.85;

/// Exact integer-snapped `1:1` physical-pixel geometry for the Sony SEQ-711 dual-stereo VFD.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdSeq711Geometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub grid_y0: u32,
    pub grid_h: u32,
    pub left_grid_x0: u32,
    pub left_grid_w: u32,
    pub ladder_x0: u32,
    pub ladder_w: u32,
    pub right_grid_x0: u32,
    pub right_grid_w: u32,
    pub header_rule_y: u32,
    pub mem_boxes: [[f32; 4]; 5],
    pub scale_s: f32,
}

impl VfdSeq711Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let w_f = tw as f32;
        let h_f = th as f32;

        // Compact top & bottom ink strips keep 5K BareSpectrum well under MAX_PRESET_VRAM_BYTES (64 MiB).
        let top_strip_h = ((h_f * 0.132).round() as u32)
            .clamp(24, if is_bare { 148 } else { 112 });
        let bot_strip_h = ((h_f * 0.118).round() as u32)
            .clamp(20, if is_bare { 118 } else { 96 });
        let grid_y0 = top_strip_h;
        let grid_h = th.saturating_sub(top_strip_h + bot_strip_h).max(84);
        let header_rule_y = top_strip_h.saturating_sub(4).max(1);

        // In FrontFaceplate2D at 5120x1440 (vfd_rect ~2202x566), pad ~13% glass flanks so
        // Left 16k + full +12..-12 dB center ladder + all 7 Right bands + M1..M5 fit inside
        // a single unbroken 1000x560 1:1 crop. BareSpectrum spans wider edge-to-edge.
        let (pad_x, ladder_w_raw) = if is_bare {
            let px = ((w_f * 0.036).round() as u32).clamp(16, 200);
            let lw = ((w_f * 0.044).round() as u32).clamp(42, 240);
            (px, lw)
        } else {
            let px = ((w_f * 0.132).round() as u32).clamp(16, 360);
            let lw = ((w_f * 0.047).round() as u32).clamp(40, 148);
            (px, lw)
        };

        let avail = tw.saturating_sub(2 * pad_x + ladder_w_raw).max(140);
        let bank_w = (avail / 2 / 7 * 7).max(70);
        let total_inner = bank_w * 2 + ladder_w_raw;
        let left_grid_x0 = (tw.saturating_sub(total_inner)) / 2;
        let ladder_x0 = left_grid_x0 + bank_w;
        let right_grid_x0 = ladder_x0 + ladder_w_raw;
        let ladder_w = ladder_w_raw;

        let scale_s = (grid_h as f32 / 424.0).clamp(0.32, 3.2);

        // 5 boxed cyan memory indicators right-aligned above the Right stereo analyzer bank
        let box_h = ((top_strip_h as f32 * 0.56).round()).clamp(14.0, 74.0);
        let box_w = (box_h * 1.38).round().max(20.0);
        let box_gap = (box_h * 0.22).round().max(4.0);
        let mem_total_w = 5.0 * box_w + 4.0 * box_gap;
        let mem_x0 = ((right_grid_x0 + bank_w) as f32 - mem_total_w).round().max(left_grid_x0 as f32);
        let mem_y0 = (((top_strip_h as f32 - 5.0) - box_h) * 0.5).round().max(2.0);
        let mut mem_boxes = [[0.0_f32; 4]; 5];
        for i in 0..5 {
            let x0 = mem_x0 + i as f32 * (box_w + box_gap);
            mem_boxes[i] = [x0, mem_y0, x0 + box_w, mem_y0 + box_h];
        }

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            top_strip_h,
            bot_strip_h,
            grid_y0,
            grid_h,
            left_grid_x0,
            left_grid_w: bank_w,
            ladder_x0,
            ladder_w,
            right_grid_x0,
            right_grid_w: bank_w,
            header_rule_y,
            mem_boxes,
            scale_s,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct VfdSeq711Uniform {
    /// `[total_w, total_h, top_strip_h, bot_strip_h]`
    pub canvas: [f32; 4],
    /// `[left_grid_x0, left_grid_w, ladder_x0, ladder_w]`
    pub horiz_a: [f32; 4],
    /// `[right_grid_x0, right_grid_w, grid_y0, grid_h]`
    pub horiz_b: [f32; 4],
    /// `[header_rule_y, dimmer_gain, active_memory, selected_band]`
    pub state_a: [f32; 4],
    /// `[display_mode, eq_on_01, peak_hold_on_01, cursor_highlight_01]`
    pub state_b: [f32; 4],
    /// `[phosphor_core, graticule_exc, anode_mesh, is_bare_01]`
    pub tuning: [f32; 4],
    /// Left 7-band smoothed spectrum levels `[0..1]` (`[0..4]`, `[4..7, 0]`)
    pub levels_l: [[f32; 4]; 2],
    /// Right 7-band smoothed spectrum levels `[0..1]`
    pub levels_r: [[f32; 4]; 2],
    /// Left 7-band peak holds `[0..1]`
    pub peaks_l: [[f32; 4]; 2],
    /// Right 7-band peak holds `[0..1]`
    pub peaks_r: [[f32; 4]; 2],
    /// 7-band EQ target curve in dB `[-12..+12]`
    pub eq_db: [[f32; 4]; 2],
    /// 5 boxed `M1..M5` rects `[x0, y0, x1, y1]`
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
    align: i32, // -1 left, 0 center, +1 right
    max_width_px: Option<f32>,
) {
    let mut size = px_size.round().max(7.0);
    let mut track = tracking;
    if let Some(max_w) = max_width_px {
        let measured = measure_text(text, font, size, track);
        if measured > max_w && measured > 1.0 {
            let shrink = (max_w / measured).clamp(0.55, 1.0);
            size = (size * shrink).floor().max(6.5);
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
) -> f32 {
    let f_lo = fc * 0.68;
    let f_hi = (fc * 1.45).min(19_500.0);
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
    let raw = (spec_peak * 0.66 + spec_avg * 0.34) * tilt;
    (raw * 1.24 + 0.035 * fin0(transient)).clamp(0.0, 1.0)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    out_w: u32,
    out_h: u32,
    is_bare: bool,
    legend_kind: u8,
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdSeq711`.
pub struct VfdSeq711Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdSeq711Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_seq_711_bgl"),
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
            label: Some("vfd_seq_711_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/vfd_seq_711.wgsl").into()),
        });
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("vfd_seq_711_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdSeq711Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VfdSeq711
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VfdSeq711Controller::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel controller for the `Sony SEQ-711` dual-stereo cyan/vermilion VFD.
pub struct VfdSeq711Controller {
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

    geom: VfdSeq711Geometry,

    // COHORT_A_VFD_PARAMS (Shift+A tuning sliders)
    phosphor_core: f32,
    graticule_exc: f32,
    anode_mesh: f32,

    // Front-panel synced state
    eq_db: [i8; 7],
    active_memory: u8,
    selected_band: u8,
    cursor_highlight: bool,
    display_mode: u8,
    eq_on: bool,
    peak_hold_on: bool,
    dimmer_gain: f32,
    is_bare_viewport: bool,

    // True independent stereo 7-band ballistic & peak-hold state
    levels_l: [f32; 7],
    levels_r: [f32; 7],
    peaks_l: [f32; 7],
    peaks_r: [f32; 7],
    timers_l: [f32; 7],
    timers_r: [f32; 7],
    silence_sec: f32,
    bounce_energy: f32,
}

impl VfdSeq711Controller {
    fn new(
        device: &wgpu::Device,
        bgl: wgpu::BindGroupLayout,
        pipeline: wgpu::ComputePipeline,
    ) -> Self {
        let init_w = 640_u32;
        let init_h = 360_u32;
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_vfd_seq_711_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_seq_711_uniform"),
            size: std::mem::size_of::<VfdSeq711Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let (top_bot_tex, top_bot_view, tb_b) =
            create_r8_tex(device, "sonora_vfd_seq_711_top_bot_ink", 1, 1);
        let (ladder_tex, ladder_view, ld_b) =
            create_r8_tex(device, "sonora_vfd_seq_711_ladder_ink", 1, 1);
        let bg = Self::build_bg(
            device,
            &bgl,
            &view,
            &uniform_buf,
            &top_bot_view,
            &ladder_view,
        );
        let geom = VfdSeq711Geometry::compute(init_w, init_h, false);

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
            phosphor_core: 0.38,
            graticule_exc: 0.55,
            anode_mesh: 0.35,
            eq_db: SEQ711_FACTORY_CURVES_DB[0],
            active_memory: 0,
            selected_band: 3,
            cursor_highlight: true,
            display_mode: 0,
            eq_on: true,
            peak_hold_on: true,
            dimmer_gain: 1.0,
            is_bare_viewport: false,
            levels_l: [0.0; 7],
            levels_r: [0.0; 7],
            peaks_l: [0.0; 7],
            peaks_r: [0.0; 7],
            timers_l: [0.0; 7],
            timers_r: [0.0; 7],
            silence_sec: 0.0,
            bounce_energy: 0.0,
        }
    }

    fn legend_kind(&self) -> u8 {
        let mode = Seq711DisplayMode::from_u8(self.display_mode);
        match mode {
            Seq711DisplayMode::SpectrumPlusEq if self.eq_on => 0,
            Seq711DisplayMode::SpectrumPlusEq | Seq711DisplayMode::SpectrumOnly => 1,
            Seq711DisplayMode::EqPlusPeak => 2,
        }
    }

    fn legend_text(kind: u8) -> &'static str {
        match kind {
            0 => "DUAL CHANNEL SPECTRUM + EQ OVERLAY",
            2 => "PROGRAMMABLE 7-BAND EQ CURVE",
            _ => "DUAL CHANNEL SPECTRUM ANALYZER",
        }
    }

    pub fn max_active_spectrum_level(&self) -> f32 {
        let mut m = 0.0_f32;
        for i in 0..7 {
            m = m.max(self.levels_l[i]).max(self.levels_r[i]).max(self.peaks_l[i]).max(self.peaks_r[i]);
        }
        m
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
            label: Some("sonora_vfd_seq_711_bg"),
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

    fn rebuild_ink_cpu(&mut self, device: &wgpu::Device, geom: VfdSeq711Geometry, legend_kind: u8) -> i64 {
        let tb_w = geom.total_w.max(1);
        let tb_h = (geom.top_strip_h + geom.bot_strip_h).max(1);
        let ld_w = geom.ladder_w.max(1);
        let ld_h = geom.grid_h.max(1);

        let old_bytes = self.ink_bytes as i64;
        if self.top_bot_w != tb_w || self.top_bot_h != tb_h {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_seq_711_top_bot_ink", tb_w, tb_h);
            self.top_bot_tex = t;
            self.top_bot_view = v;
            self.top_bot_w = tb_w;
            self.top_bot_h = tb_h;
            self.ink_bytes = b + (self.ladder_w as u64) * (self.ladder_h as u64);
        }
        if self.ladder_w != ld_w || self.ladder_h != ld_h {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_seq_711_ladder_ink", ld_w, ld_h);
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
        let top_h_f = geom.top_strip_h as f32;
        let bot_y_off = geom.top_strip_h as f32;
        let bot_h_f = geom.bot_strip_h as f32;

        // 1. Top-left dynamic vermilion-orange status legend
        let leg_px = (top_h_f * 0.34).clamp(9.0, 40.0);
        let leg_cy = ((top_h_f - 5.0) * 0.5).round();
        let leg_max_w = (geom.mem_boxes[0][0] - geom.left_grid_x0 as f32 - 20.0).max(80.0);
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            Self::legend_text(legend_kind),
            font,
            geom.left_grid_x0 as f32,
            leg_cy,
            leg_px,
            (leg_px * 0.08).clamp(0.4, 3.0),
            -1,
            Some(leg_max_w),
        );

        // 2. Top-right M1..M5 centered inside hairline boxes
        for (i, label) in SEQ711_MEM_BTNS.iter().enumerate() {
            let b = geom.mem_boxes[i];
            let m_px = ((b[3] - b[1]) * 0.54).clamp(8.0, 32.0);
            rasterize_text_r8(
                &mut self.top_bot_cpu,
                tw,
                th,
                label,
                font,
                (b[0] + b[2]) * 0.5,
                (b[1] + b[3]) * 0.5,
                m_px,
                0.3,
                0,
                Some((b[2] - b[0]) - 6.0),
            );
        }

        // 3. Bottom frequency legends (63..16k Hz) under both Left and Right stereo banks
        let band_w = geom.left_grid_w as f32 / 7.0;
        let freq_px = (bot_h_f * 0.36).clamp(8.0, 32.0);
        let freq_cy = bot_y_off + (bot_h_f * 0.44).round();
        for (i, label) in SEQ711_BAND_LABELS.iter().enumerate() {
            let l_cx = geom.left_grid_x0 as f32 + (i as f32 + 0.5) * band_w;
            let r_cx = geom.right_grid_x0 as f32 + (i as f32 + 0.5) * band_w;
            rasterize_text_r8(
                &mut self.top_bot_cpu,
                tw,
                th,
                label,
                font,
                l_cx,
                freq_cy,
                freq_px,
                0.2,
                0,
                Some((band_w - 6.0).max(12.0)),
            );
            rasterize_text_r8(
                &mut self.top_bot_cpu,
                tw,
                th,
                label,
                font,
                r_cx,
                freq_cy,
                freq_px,
                0.2,
                0,
                Some((band_w - 6.0).max(12.0)),
            );
        }

        // 4. Crisp L & R channel labels flanking outer banks in bottom strip
        let ch_px = (bot_h_f * 0.44).clamp(9.0, 36.0);
        let l_ch_x = (geom.left_grid_x0 as f32 - ch_px * 0.65).max(ch_px * 0.65);
        let r_ch_x = ((geom.right_grid_x0 + geom.right_grid_w) as f32 + ch_px * 0.65)
            .min(geom.total_w as f32 - ch_px * 0.65);
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "L",
            font,
            l_ch_x,
            freq_cy,
            ch_px,
            0.0,
            0,
            None,
        );
        rasterize_text_r8(
            &mut self.top_bot_cpu,
            tw,
            th,
            "R",
            font,
            r_ch_x,
            freq_cy,
            ch_px,
            0.0,
            0,
            None,
        );

        // 5. Center vertical vermilion-orange calibration ladder (+12, +6, 0, -6, -12, dB)
        let grid_h_f = geom.grid_h as f32;
        let seg_h = grid_h_f / NUM_SEGS as f32;
        let lad_px = (seg_h * 0.96).clamp(8.0, 30.0).min(geom.ladder_w as f32 * 0.34);
        let lad_cx = geom.ladder_w as f32 * 0.5;
        let row_cy = |row_idx: i32| -> f32 {
            // row 0 = bottom (-12 dB), row 20 = top (+12 dB)
            grid_h_f - (row_idx as f32 + 0.5) * seg_h
        };
        for &(row_idx, lbl) in &[
            (20, "+12"),
            (15, "+6"),
            (10, "0"),
            (5, "-6"),
            (0, "-12"),
        ] {
            rasterize_text_r8(
                &mut self.ladder_cpu,
                lw,
                lh,
                lbl,
                font,
                lad_cx,
                row_cy(row_idx),
                lad_px,
                0.2,
                0,
                Some((geom.ladder_w as f32 - 22.0).max(16.0)),
            );
        }
        // Small "dB" caption midway between +12 and +6
        rasterize_text_r8(
            &mut self.ladder_cpu,
            lw,
            lh,
            "dB",
            font,
            lad_cx,
            (row_cy(20) + row_cy(15)) * 0.5,
            (lad_px * 0.72).max(7.0),
            0.2,
            0,
            None,
        );

        self.ink_upload_dirty = true;
        self.ink_bytes as i64 - old_bytes
    }

    #[allow(clippy::too_many_arguments)]
    fn step_channel_ballistics(
        levels: &mut [f32; 7],
        peaks: &mut [f32; 7],
        timers: &mut [f32; 7],
        spec_512: &[f32; 512],
        iso_ctx: Option<(&[f32; 31], &[f32; 31], f32)>,
        transient: f32,
        dt: f32,
    ) {
        for i in 0..7 {
            let fc = SEQ_7_BANDS_HZ[i];
            let target = if let Some((iso31, perc31, punch)) = iso_ctx {
                let tilt = 1.0 + (i as f32 / 7.0) * 0.22;
                (controller::sample_iso31_rta01(iso31, perc31, punch, fc) * tilt).clamp(0.0, 1.0)
            } else {
                sample_band_energy(spec_512, fc, i, transient)
            };
            if target >= levels[i] {
                levels[i] = levels[i] * 0.22 + target * 0.78;
            } else {
                let fall = (3.1 * dt).clamp(0.0, 1.0);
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
    }
}

impl DisplayController for VfdSeq711Controller {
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
        for i in 0..7 {
            let fc = SEQ_7_BANDS_HZ[i];
            if has_iso31 {
                let tilt = 1.0 + (i as f32 / 7.0) * 0.22;
                let lv = (controller::sample_iso31_rta01(&snap.iso31_l, &snap.percussive_energy_31, punch, fc) * tilt).clamp(0.0, 1.0);
                let rv = (controller::sample_iso31_rta01(&snap.iso31_r, &snap.percussive_energy_31, punch, fc) * tilt).clamp(0.0, 1.0);
                max_raw = max_raw.max(lv).max(rv);
            } else {
                max_raw = max_raw
                    .max(sample_band_energy(&snap.bands_512_l, fc, i, tr))
                    .max(sample_band_energy(&snap.bands_512_r, fc, i, tr));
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
        for i in 0..7 {
            sum_e += self.levels_l[i] + self.levels_r[i];
        }
        let target_bounce = (sum_e / 14.0).clamp(0.0, 1.0);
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

        let pack7 = |arr: &[f32; 7]| -> [[f32; 4]; 2] {
            [
                [fin0(arr[0]), fin0(arr[1]), fin0(arr[2]), fin0(arr[3])],
                [fin0(arr[4]), fin0(arr[5]), fin0(arr[6]), 0.0],
            ]
        };
        let eq_f = [
            self.eq_db[0] as f32,
            self.eq_db[1] as f32,
            self.eq_db[2] as f32,
            self.eq_db[3] as f32,
            self.eq_db[4] as f32,
            self.eq_db[5] as f32,
            self.eq_db[6] as f32,
        ];

        let u = VfdSeq711Uniform {
            canvas: [
                self.geom.total_w as f32,
                self.geom.total_h as f32,
                self.geom.top_strip_h as f32,
                self.geom.bot_strip_h as f32,
            ],
            horiz_a: [
                self.geom.left_grid_x0 as f32,
                self.geom.left_grid_w as f32,
                self.geom.ladder_x0 as f32,
                self.geom.ladder_w as f32,
            ],
            horiz_b: [
                self.geom.right_grid_x0 as f32,
                self.geom.right_grid_w as f32,
                self.geom.grid_y0 as f32,
                self.geom.grid_h as f32,
            ],
            state_a: [
                self.geom.header_rule_y as f32,
                self.dimmer_gain,
                self.active_memory as f32,
                self.selected_band as f32,
            ],
            state_b: [
                self.display_mode as f32,
                if self.eq_on { 1.0 } else { 0.0 },
                if self.peak_hold_on { 1.0 } else { 0.0 },
                if self.cursor_highlight { 1.0 } else { 0.0 },
            ],
            tuning: [
                self.phosphor_core,
                self.graticule_exc,
                self.anode_mesh,
                if self.geom.is_bare { 1.0 } else { 0.0 },
            ],
            levels_l: pack7(&self.levels_l),
            levels_r: pack7(&self.levels_r),
            peaks_l: pack7(&self.peaks_l),
            peaks_r: pack7(&self.peaks_r),
            eq_db: pack7(&eq_f),
            mem_boxes: self.geom.mem_boxes,
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_seq_711_pass"),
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
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdSeq711Uniform>() as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                match id {
                    "phosphor_core" => self.phosphor_core = fin0(v).clamp(0.0, 1.0),
                    "graticule_exc" => self.graticule_exc = fin0(v).clamp(0.0, 1.0),
                    "anode_mesh" | "scan_contrast" => self.anode_mesh = fin0(v).clamp(0.0, 1.0),
                    _ => {}
                }
            }
        }
    }

    fn sync_seq_711_panel(
        &mut self,
        eq_db: [i8; 7],
        active_memory: u8,
        selected_band: u8,
        cursor_highlight: bool,
        display_mode: u8,
        eq_on: bool,
        peak_hold_on: bool,
        dimmer_gain: f32,
        is_bare_viewport: bool,
    ) {
        self.eq_db = eq_db;
        self.active_memory = active_memory.min(4);
        self.selected_band = selected_band.min(6);
        self.cursor_highlight = cursor_highlight;
        self.display_mode = display_mode.min(2);
        self.eq_on = eq_on;
        self.peak_hold_on = peak_hold_on;
        self.dimmer_gain = fin0(dimmer_gain).clamp(0.25, 1.1);
        self.is_bare_viewport = is_bare_viewport;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.05, 0.14, 0.56],
            color_power: [
                0.24,
                0.88,
                0.96,
                (0.06 + 0.58 * self.bounce_energy) * self.dimmer_gain,
            ],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = width.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let h = height.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let leg = self.legend_kind();
        let key = InkCacheKey {
            out_w: w,
            out_h: h,
            is_bare: self.is_bare_viewport,
            legend_kind: leg,
        };
        if self.out_w == w && self.out_h == h && self.ink_key == Some(key) {
            return 0;
        }

        let mut delta = 0i64;
        if self.out_w != w || self.out_h != h {
            let old_out = self.out_bytes as i64;
            let (tex, view, new_out) =
                controller::create_display_target(device, "sonora_vfd_seq_711_out", w, h);
            self.tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }

        let geom = VfdSeq711Geometry::compute(w, h, self.is_bare_viewport);
        self.geom = geom;
        delta += self.rebuild_ink_cpu(device, geom, leg);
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

    /// Returns strictly the 3 `COHORT_A_VFD_PARAMS` entries to satisfy Wave 17A audit assertions.
    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("phosphor_core".into(), self.phosphor_core),
            ("graticule_exc".into(), self.graticule_exc),
            ("anode_mesh".into(), self.anode_mesh),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seq_711_vfd_geometry_fits_5k_crop_and_vram_budget() {
        let g_fp = VfdSeq711Geometry::compute(2202, 566, false);
        assert_eq!(g_fp.left_grid_w, g_fp.right_grid_w);
        assert_eq!(g_fp.left_grid_x0 + g_fp.left_grid_w, g_fp.ladder_x0);
        assert_eq!(g_fp.ladder_x0 + g_fp.ladder_w, g_fp.right_grid_x0);
        let crop_span = (g_fp.right_grid_x0 + g_fp.right_grid_w) - g_fp.ladder_x0.saturating_sub(110);
        assert!(
            crop_span <= 1000,
            "expected Left-16k + ladder + full Right bank to fit inside 1000px 1:1 crop, got {crop_span}"
        );
        assert!(
            g_fp.mem_boxes[4][2] <= (g_fp.right_grid_x0 + g_fp.right_grid_w) as f32 + 1.0
        );

        let g_bare = VfdSeq711Geometry::compute(5120, 1440, true);
        let out_bytes = 5120_u64 * 1440 * 8;
        let tb_bytes = 5120_u64 * (g_bare.top_strip_h + g_bare.bot_strip_h) as u64;
        let ld_bytes = (g_bare.ladder_w as u64) * (g_bare.grid_h as u64);
        let total = out_bytes + tb_bytes + ld_bytes + std::mem::size_of::<VfdSeq711Uniform>() as u64;
        assert!(
            total <= crate::quality::MAX_PRESET_VRAM_BYTES,
            "5K BareSpectrum VRAM {total} exceeds 64 MiB budget"
        );
    }
}
