use std::f32::consts::TAU;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{
    self, DiegeticBounceLight, DisplayController, DisplayProvider,
};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

const NUM_BARS: usize = 20;
const PEAK_HOLD_SEC: f32 = 0.65;
const PEAK_DECAY_PER_SEC: f32 = 0.58;
const ATTACK_RATE: f32 = 24.0;
const RELEASE_RATE: f32 = 5.5;

pub const XRC900_BANDS_20_HZ: [f32; NUM_BARS] = [
    25.0, 36.0, 50.0, 72.0, 100.0, 145.0, 200.0, 290.0, 400.0, 580.0, 800.0, 1150.0, 1600.0,
    2300.0, 3200.0, 4600.0, 6400.0, 9200.0, 13_000.0, 18_500.0,
];

const MEM_LABELS: [&str; 5] = ["FLAT", "ES-REF", "STAGE", "IMPACT", "CUSTOM"];
const MODE_LABELS: [&str; 3] = ["FIR-RTA", "4W-XOVER", "ALIGN-PEAK"];

/// Exact integer-snapped `1:1` physical-pixel geometry for the Sony Mobile ES `XDP-4000X` VFD.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdSonyXrC900Geometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub plot_x0: f32,
    pub plot_y0: f32,
    pub plot_w: f32,
    pub plot_h: f32,
    pub pill_boxes: [[f32; 4]; 3],
    pub vol_x1: f32,
    pub font_top_px: f32,
    pub font_bot_px: f32,
}

impl VfdSonyXrC900Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(128, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(64, crate::quality::MAX_RENDER_HEIGHT_PX);
        let wf = tw as f32;
        let hf = th as f32;

        // Compact R8Unorm ink strip keeps 5120x1440 BareSpectrum well below 64 MiB MAX_PRESET_VRAM_BYTES.
        let top_strip_h = ((hf * 0.145).round() as u32).clamp(
            if is_bare { 24 } else { 20 },
            if is_bare { 96 } else { 36 },
        );
        let bot_strip_h = ((hf * 0.125).round() as u32).clamp(
            if is_bare { 22 } else { 18 },
            if is_bare { 84 } else { 32 },
        );
        let pad_x = ((wf * 0.024).round()).clamp(8.0, if is_bare { 96.0 } else { 24.0 });
        let plot_x0 = pad_x;
        let plot_w = (wf - 2.0 * pad_x).max(80.0);
        let plot_y0 = top_strip_h as f32 + 2.0;
        let plot_h = (hf - top_strip_h as f32 - bot_strip_h as f32 - 4.0).max(24.0);

        let th_f = top_strip_h as f32;
        let bh_f = bot_strip_h as f32;
        let font_top_px = (th_f * 0.36).clamp(7.5, if is_bare { 28.0 } else { 12.0 });
        let font_bot_px = (bh_f * 0.40).clamp(7.0, if is_bare { 24.0 } else { 10.5 });

        let gap = (th_f * 0.22).round().max(4.0);
        let pill_h = (th_f * 0.62).round().clamp(12.0, if is_bare { 52.0 } else { 22.0 });
        let py0 = ((th_f - 2.0 - pill_h) * 0.5).round().max(1.5);
        let py1 = py0 + pill_h;
        let avail_p = (plot_w * 0.62).max(96.0);
        let w0 = (font_top_px * 7.8).min(avail_p * 0.42);
        let w1 = (font_top_px * 5.6).min(avail_p * 0.30);
        let w2 = (font_top_px * 4.9).min(avail_p * 0.26);
        let x0 = plot_x0;
        let x1 = x0 + w0 + gap;
        let x2 = x1 + w1 + gap;

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            top_strip_h,
            bot_strip_h,
            plot_x0,
            plot_y0,
            plot_w,
            plot_h,
            pill_boxes: [
                [x0.round(), py0, (x0 + w0).round(), py1],
                [x1.round(), py0, (x1 + w1).round(), py1],
                [x2.round(), py0, (x2 + w2).round(), py1],
            ],
            vol_x1: plot_x0 + plot_w,
            font_top_px,
            font_bot_px,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct VfdSonyXrC900Uniform {
    pub canvas: [f32; 4],
    pub plot_rect: [f32; 4],
    pub state_a: [f32; 4],
    pub state_b: [f32; 4],
    pub meters: [f32; 4],
    pub levels_20: [[f32; 4]; 5],
    pub peaks_20: [[f32; 4]; 5],
    pub eq_gains_10: [[f32; 4]; 3],
    pub pill_boxes: [[f32; 4]; 3],
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    w: u32,
    h: u32,
    is_bare: bool,
    dsp_mode: u8,
    mem_code: u8,
    direct_vol: bool,
    vol_step: u8,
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
fn lin_to_meter_01(lin: f32) -> f32 {
    if !lin.is_finite() || lin <= 1.0e-4 {
        return 0.0;
    }
    let db = 20.0 * lin.clamp(1.0e-4, 2.0).log10();
    ((db + 60.0) / 60.0).clamp(0.0, 1.0)
}

#[inline]
fn sample_bar_fallback(spec_512: &[f32; 512], fc: f32, bi: usize) -> f32 {
    let f_lo = (fc * 0.84).max(20.0);
    let f_hi = (fc * 1.19).min(20_000.0);
    let log_scale = 1000.0_f32.ln();
    let b0 = (((f_lo / 20.0).ln() / log_scale).clamp(0.0, 1.0) * 511.0).floor() as usize;
    let b1 = (((f_hi / 20.0).ln() / log_scale).clamp(0.0, 1.0) * 511.0).ceil() as usize;
    let mut peak = 0.0_f32;
    let mut sum = 0.0_f32;
    let mut n = 0usize;
    for v in &spec_512[b0.min(511)..=b1.min(511)] {
        let fv = fin0(*v).max(0.0);
        peak = peak.max(fv);
        sum += fv;
        n += 1;
    }
    let tilt = 1.0 + (bi as f32 / NUM_BARS as f32) * 0.32;
    ((peak * 0.65 + (sum / n.max(1) as f32) * 0.35) * tilt * 1.18).clamp(0.0, 1.0)
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdCarSonyXrC900`.
pub struct VfdSonyXrC900Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdSonyXrC900Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_xrc900_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0, visibility: vis, count: None,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1, visibility: vis, count: None,
                    ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2, visibility: vis, count: None,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
                    },
                },
            ],
        });
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let full_src = format!("{GROUP0_WGSL_HEADER}\n{}", include_str!("../shaders/vfd_sony_xrc900.wgsl"));
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_sony_xrc900_wgsl"), source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!("[WGSL vfd_sony_xrc900] {:?} at {:?}: {}", m.message_type, m.location, m.message);
            }
            panic!("WGSL validation failed for vfd_sony_xrc900: {err}");
        }
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_xrc900_pipeline"), layout: Some(&layout),
            module: &shader, entry_point: Some("main"), compilation_options: Default::default(), cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdSonyXrC900Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool { kind == HardwareDisplayKind::VfdCarSonyXrC900 }
    fn create_controller(&self, device: &wgpu::Device, _q: &wgpu::Queue, _a: &AudioGroup0Resources, _k: HardwareDisplayKind) -> Box<dyn DisplayController> {
        Box::new(VfdSonyXrC900Controller::new(device, self.bgl.clone(), self.pipeline.clone()))
    }
}

/// Active-only `1:1` native-pixel compute controller for the Sony `XDP-4000X` 3-mode optical VFD.
pub struct VfdSonyXrC900Controller {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    uniform_buf: wgpu::Buffer,
    _tex: wgpu::Texture,
    view: wgpu::TextureView,
    bg: wgpu::BindGroup,
    out_w: u32, out_h: u32, out_bytes: u64,
    top_bot_tex: wgpu::Texture, top_bot_view: wgpu::TextureView,
    top_bot_w: u32, top_bot_h: u32, top_bot_cpu: Vec<u8>,
    ink_bytes: u64, ink_key: Option<InkCacheKey>, ink_dirty: bool,
    geom: VfdSonyXrC900Geometry,
    dsp_mode: u8, illum_mode: u8, direct_vol: bool, mem_code: u8, vol_step: u8,
    eq_gains_db: [f32; 10],
    is_bare: bool, phosphor_core: f32,
    levels_20: [f32; NUM_BARS], peaks_20: [f32; NUM_BARS], timers_20: [f32; NUM_BARS],
    l_rms_01: f32, r_rms_01: f32, l_peak_01: f32, r_peak_01: f32,
    l_peak_timer: f32, r_peak_timer: f32,
    wave_phase: f32, silent_gate: f32, bounce_energy: f32, silence_sec: f32,
}

impl VfdSonyXrC900Controller {
    fn make_bg(device: &wgpu::Device, bgl: &wgpu::BindGroupLayout, view: &wgpu::TextureView, ubo: &wgpu::Buffer, ink: &wgpu::TextureView) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_xrc900_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(view) },
                wgpu::BindGroupEntry { binding: 1, resource: ubo.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(ink) },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (760, 228);
        let (tex, view, out_bytes) = controller::create_display_target(device, "sonora_vfd_xrc900_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_xrc900_uniform"),
            size: std::mem::size_of::<VfdSonyXrC900Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let geom = VfdSonyXrC900Geometry::compute(init_w, init_h, false);
        let tb_h = geom.top_strip_h + geom.bot_strip_h;
        let (top_bot_tex, top_bot_view, ink_bytes) = create_r8_tex(device, "sonora_vfd_xrc900_ink_r8", init_w, tb_h);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &top_bot_view);
        let mut this = Self {
            bgl, pipeline, uniform_buf, _tex: tex, view, bg,
            out_w: init_w, out_h: init_h, out_bytes,
            top_bot_tex, top_bot_view, top_bot_w: init_w, top_bot_h: tb_h, top_bot_cpu: Vec::new(),
            ink_bytes, ink_key: None, ink_dirty: false, geom,
            dsp_mode: 0, illum_mode: 0, direct_vol: false, mem_code: 0, vol_step: 38,
            eq_gains_db: [0.0; 10], is_bare: false, phosphor_core: 0.42,
            levels_20: [0.0; NUM_BARS], peaks_20: [0.0; NUM_BARS], timers_20: [0.0; NUM_BARS],
            l_rms_01: 0.0, r_rms_01: 0.0, l_peak_01: 0.0, r_peak_01: 0.0,
            l_peak_timer: 0.0, r_peak_timer: 0.0,
            wave_phase: 0.0, silent_gate: 0.0, bounce_energy: 0.0, silence_sec: 0.0,
        };
        let _ = this.rebuild_ink_cpu(device, geom);
        this
    }

    fn rebuild_bg(&mut self, device: &wgpu::Device) {
        self.bg = Self::make_bg(device, &self.bgl, &self.view, &self.uniform_buf, &self.top_bot_view);
    }

    fn rasterize_ink_strips(&mut self) {
        let g = self.geom;
        let bw = self.top_bot_w as usize;
        let bh = self.top_bot_h as usize;
        self.top_bot_cpu.resize(bw * bh, 0);
        self.top_bot_cpu.fill(0);
        let mut canvas = DeckSilkscreenCanvas::new(&mut self.top_bot_cpu, bw, bh, shared_sans_bold());

        let labels = [
            MODE_LABELS[self.dsp_mode.min(2) as usize],
            MEM_LABELS[self.mem_code.min(4) as usize],
            "D.VOL",
        ];
        for (i, lbl) in labels.iter().enumerate() {
            let pb = g.pill_boxes[i];
            let p_cx = 0.5 * (pb[0] + pb[2]);
            let p_cy = 0.5 * (pb[1] + pb[3]);
            canvas.draw_text(
                lbl,
                p_cx,
                p_cy,
                g.font_top_px * 0.88,
                0.20,
                SilkAlign::Center,
                Some((pb[2] - pb[0] - 4.0).max(16.0)),
            );
        }

        let top_cy = (g.top_strip_h as f32 - 2.0) * 0.5;
        let right_text = if self.direct_vol {
            format!("24-BIT FIR \u{00b7} D.VOL {:02}", self.vol_step)
        } else {
            format!("24-BIT FIR \u{00b7} VOL {:02}", self.vol_step)
        };
        let max_rt_w = (g.vol_x1 - g.pill_boxes[2][2] - 8.0).max(40.0);
        canvas.draw_text(
            &right_text,
            g.vol_x1,
            top_cy,
            g.font_top_px * 0.90,
            0.22,
            SilkAlign::Right,
            Some(max_rt_w),
        );

        let bot_cy = g.top_strip_h as f32 + g.bot_strip_h as f32 * 0.52;
        match self.dsp_mode {
            1 => {
                let marks: [(f32, &str); 9] = [
                    (20.0, "20"),
                    (50.0, "50"),
                    (80.0, "80"),
                    (200.0, "200"),
                    (315.0, "315"),
                    (1000.0, "1k"),
                    (3200.0, "3.2k"),
                    (10_000.0, "10k"),
                    (20_000.0, "20k"),
                ];
                let ls = 1000.0_f32.ln();
                for (hz, lbl) in marks {
                    let u = ((hz / 20.0).ln() / ls).clamp(0.0, 1.0);
                    let x = (g.plot_x0 + u * g.plot_w).clamp(14.0, g.total_w as f32 - 14.0);
                    canvas.draw_text(lbl, x, bot_cy, g.font_bot_px, 0.12, SilkAlign::Center, Some(48.0));
                }
            }
            2 => {
                canvas.draw_text(
                    "FIR DELAY: FL 1.42ms / FR 0.85ms",
                    g.plot_x0,
                    bot_cy,
                    g.font_bot_px * 0.92,
                    0.18,
                    SilkAlign::Left,
                    Some(g.plot_w * 0.44),
                );
                canvas.draw_text(
                    "-60  -40  -24  -12  -6  -3  0 dBFS",
                    g.vol_x1,
                    bot_cy,
                    g.font_bot_px * 0.90,
                    0.18,
                    SilkAlign::Right,
                    Some(g.plot_w * 0.54),
                );
            }
            _ => {
                const LBLS: [&str; 10] = [
                    "31.5", "63", "125", "250", "500", "1k", "2k", "4k", "8k", "16k",
                ];
                for (i, lbl) in LBLS.iter().enumerate() {
                    let u = (i as f32 + 0.5) / 10.0;
                    let x = g.plot_x0 + u * g.plot_w;
                    canvas.draw_text(
                        lbl,
                        x,
                        bot_cy,
                        g.font_bot_px,
                        0.12,
                        SilkAlign::Center,
                        Some((g.plot_w / 10.5).max(16.0)),
                    );
                }
            }
        }

        self.ink_key = Some(InkCacheKey {
            w: g.total_w,
            h: g.total_h,
            is_bare: g.is_bare,
            dsp_mode: self.dsp_mode,
            mem_code: self.mem_code,
            direct_vol: self.direct_vol,
            vol_step: self.vol_step,
        });
        self.ink_dirty = true;
    }

    fn rebuild_ink_cpu(&mut self, device: &wgpu::Device, geom: VfdSonyXrC900Geometry) -> i64 {
        let tb_h = (geom.top_strip_h + geom.bot_strip_h).max(2);
        let old_b = self.ink_bytes as i64;
        if self.top_bot_w != geom.total_w || self.top_bot_h != tb_h {
            let (tex, view, bytes) =
                create_r8_tex(device, "sonora_vfd_xrc900_ink_r8", geom.total_w, tb_h);
            self.top_bot_tex = tex;
            self.top_bot_view = view;
            self.top_bot_w = geom.total_w;
            self.top_bot_h = tb_h;
            self.ink_bytes = bytes;
            self.ink_key = None;
            self.rebuild_bg(device);
        }
        self.geom = geom;
        self.rasterize_ink_strips();
        self.ink_bytes as i64 - old_b
    }

    fn pack_20(vals: &[f32; NUM_BARS]) -> [[f32; 4]; 5] {
        let mut out = [[0.0_f32; 4]; 5];
        for i in 0..5 {
            let b = i * 4;
            out[i] = [
                fin0(vals[b]),
                fin0(vals[b + 1]),
                fin0(vals[b + 2]),
                fin0(vals[b + 3]),
            ];
        }
        out
    }
}

impl DisplayController for VfdSonyXrC900Controller {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdSonyXrC900Uniform>() as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let ("phosphor_core", PresetParamValue::Float(v)) = (id, val) {
                self.phosphor_core = fin0(v).clamp(0.0, 1.0);
            }
        }
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        self.vol_step = (fin0(norm).clamp(0.0, 1.0) * 50.0).round() as u8;
    }

    fn sync_sony_xrc900_panel(
        &mut self,
        dsp_mode: u8,
        illum_mode: u8,
        direct_vol: bool,
        mem_code: u8,
        vol_step: u8,
        eq_gains_db: [f32; 10],
        is_bare_viewport: bool,
    ) {
        self.dsp_mode = dsp_mode.min(2);
        self.illum_mode = illum_mode.min(1);
        self.direct_vol = direct_vol;
        self.mem_code = mem_code.min(4);
        self.vol_step = vol_step.min(50);
        self.eq_gains_db = eq_gains_db;
        self.is_bare = is_bare_viewport;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let accent = if self.illum_mode == 1 {
            [0.27, 0.94, 0.54]
        } else {
            [1.00, 0.62, 0.17]
        };
        DiegeticBounceLight {
            pos_radius: [0.0, -0.02, 0.16, 0.50],
            color_power: [
                0.55 * 0.30 + 0.45 * accent[0],
                0.55 * 0.91 + 0.45 * accent[1],
                0.55 * 1.00 + 0.45 * accent[2],
                0.04 + 0.54 * self.bounce_energy.clamp(0.0, 1.0),
            ],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let tw = width.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = height.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let new_geom = VfdSonyXrC900Geometry::compute(tw, th, self.is_bare);
        if self.out_w == tw && self.out_h == th && self.geom == new_geom {
            return 0;
        }
        let old_b = self.out_bytes as i64;
        let mut delta = 0i64;
        if self.out_w != tw || self.out_h != th {
            let (tex, view, bytes) =
                controller::create_display_target(device, "sonora_vfd_xrc900_out", tw, th);
            self._tex = tex;
            self.view = view;
            self.out_w = tw;
            self.out_h = th;
            self.out_bytes = bytes;
            delta += bytes as i64 - old_b;
        }
        delta += self.rebuild_ink_cpu(device, new_geom);
        self.rebuild_bg(device);
        delta
    }

    fn dispatch_compute(
        &mut self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources, _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot, dt_sec: f32,
    ) {
        let want_key = InkCacheKey {
            w: self.geom.total_w, h: self.geom.total_h, is_bare: self.geom.is_bare,
            dsp_mode: self.dsp_mode, mem_code: self.mem_code,
            direct_vol: self.direct_vol, vol_step: self.vol_step,
        };
        if self.ink_key != Some(want_key) { self.rasterize_ink_strips(); }
        if self.ink_dirty {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo { texture: &self.top_bot_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                &self.top_bot_cpu,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(self.top_bot_w), rows_per_image: Some(self.top_bot_h) },
                wgpu::Extent3d { width: self.top_bot_w, height: self.top_bot_h, depth_or_array_layers: 1 },
            );
            self.ink_dirty = false;
        }

        let dt = dt_sec.clamp(0.0, 0.05);
        let atk = 1.0 - (-dt * ATTACK_RATE).exp();
        let rel = 1.0 - (-dt * RELEASE_RATE).exp();
        let has_iso = controller::snapshot_has_iso31(snap);
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        let mut max_raw = 0.0_f32;
        let mut targets = [0.0_f32; NUM_BARS];
        for (bi, &fc) in XRC900_BANDS_20_HZ.iter().enumerate() {
            let lv = if has_iso {
                let lin = controller::sample_iso31_lin_log(&snap.iso31_mid, fc)
                    .max(0.5 * (controller::sample_iso31_lin_log(&snap.iso31_l, fc) + controller::sample_iso31_lin_log(&snap.iso31_r, fc)));
                if lin <= 1.0e-5 { 0.0 } else {
                    let perc = controller::sample_iso31_lin_log(&snap.percussive_energy_31, fc);
                    (controller::iso31_lin_to_rta01(lin) * (0.94 + 0.14 * bi as f32 / (NUM_BARS - 1) as f32)
                        + 0.10 * controller::iso31_lin_to_rta01(perc) * punch).clamp(0.0, 1.0)
                }
            } else {
                sample_bar_fallback(&snap.bands_512_mid, fc, bi)
            };
            max_raw = max_raw.max(lv);
            targets[bi] = lv;
        }

        let (mut sq_l, mut sq_r, mut pk_l, mut pk_r) = (0.0_f32, 0.0_f32, 0.0_f32, 0.0_f32);
        for i in 0..512 {
            let l = fin0(snap.pcm_lr[i][0]).abs().max(fin0(snap.waveform_512_l[i]).abs());
            let r = fin0(snap.pcm_lr[i][1]).abs().max(fin0(snap.waveform_512_r[i]).abs());
            sq_l += l * l; sq_r += r * r; pk_l = pk_l.max(l); pk_r = pk_r.max(r);
        }
        let (rms_l, rms_r, max_wave) = ((sq_l / 512.0).sqrt(), (sq_r / 512.0).sqrt(), pk_l.max(pk_r));
        let is_silent = controller::is_snapshot_silent(snap) && max_raw <= 5.0e-4 && max_wave <= 1.5e-3;
        if is_silent { self.silence_sec += dt; } else { self.silence_sec = 0.0; self.wave_phase = (self.wave_phase + dt * 2.4).rem_euclid(TAU); }

        let step_peak = |val: f32, floor: f32, peak: &mut f32, timer: &mut f32| {
            if val >= *peak { *peak = val; *timer = PEAK_HOLD_SEC; }
            else if *timer > 0.0 { *timer = (*timer - dt).max(0.0); }
            else { *peak = (*peak - PEAK_DECAY_PER_SEC * dt).max(floor); }
        };
        let mut sum_e = 0.0_f32;
        for (i, &tgt) in targets.iter().enumerate() {
            let cur = self.levels_20[i];
            self.levels_20[i] = (cur + (tgt - cur) * if tgt >= cur { atk } else { rel }).clamp(0.0, 1.0);
            step_peak(self.levels_20[i], self.levels_20[i], &mut self.peaks_20[i], &mut self.timers_20[i]);
            sum_e += self.levels_20[i];
        }
        let (tl, tr) = (lin_to_meter_01(rms_l * 1.45), lin_to_meter_01(rms_r * 1.45));
        self.l_rms_01 += (tl - self.l_rms_01) * if tl >= self.l_rms_01 { atk } else { rel };
        self.r_rms_01 += (tr - self.r_rms_01) * if tr >= self.r_rms_01 { atk } else { rel };
        step_peak(lin_to_meter_01(pk_l), self.l_rms_01, &mut self.l_peak_01, &mut self.l_peak_timer);
        step_peak(lin_to_meter_01(pk_r), self.r_rms_01, &mut self.r_peak_01, &mut self.r_peak_timer);

        let gate_tgt = if is_silent { 0.0 } else { 1.0 };
        self.silent_gate += (gate_tgt - self.silent_gate) * if gate_tgt > self.silent_gate { 0.55 } else { 0.25 };
        self.bounce_energy += ((sum_e / NUM_BARS as f32).clamp(0.0, 1.0) - self.bounce_energy) * 0.28;
        if self.silence_sec > 0.08 {
            let damp = (-dt / 0.036).exp();
            controller::damp_slice_f32(&mut self.levels_20, damp);
            controller::damp_slice_f32(&mut self.peaks_20, damp);
            controller::damp_slice_f32(&mut self.timers_20, damp);
            for v in [&mut self.l_rms_01, &mut self.r_rms_01, &mut self.l_peak_01, &mut self.r_peak_01, &mut self.silent_gate, &mut self.bounce_energy] {
                *v *= damp;
                if *v < 1.0e-4 { *v = 0.0; }
            }
        }

        let e = &self.eq_gains_db;
        let u = VfdSonyXrC900Uniform {
            canvas: [self.geom.total_w as f32, self.geom.total_h as f32, self.geom.top_strip_h as f32, self.geom.bot_strip_h as f32],
            plot_rect: [self.geom.plot_x0, self.geom.plot_y0, self.geom.plot_w, self.geom.plot_h],
            state_a: [self.dsp_mode as f32, self.illum_mode as f32, if self.direct_vol { 1.0 } else { 0.0 }, self.mem_code as f32],
            state_b: [self.phosphor_core, self.wave_phase, self.silent_gate, punch * self.silent_gate],
            meters: [self.l_rms_01, self.r_rms_01, self.l_peak_01, self.r_peak_01],
            levels_20: Self::pack_20(&self.levels_20), peaks_20: Self::pack_20(&self.peaks_20),
            eq_gains_10: [
                [fin0(e[0]), fin0(e[1]), fin0(e[2]), fin0(e[3])],
                [fin0(e[4]), fin0(e[5]), fin0(e[6]), fin0(e[7])],
                [fin0(e[8]), fin0(e[9]), 0.0, 0.0],
            ],
            pill_boxes: self.geom.pill_boxes,
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor { label: Some("sonora_vfd_xrc900_pass"), timestamp_writes: None });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("dsp_mode".into(), self.dsp_mode as f32),
            ("illum_mode".into(), self.illum_mode as f32),
            ("direct_vol".into(), if self.direct_vol { 1.0 } else { 0.0 }),
            ("phosphor_core".into(), self.phosphor_core),
        ]
    }
}
