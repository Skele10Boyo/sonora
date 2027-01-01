use std::f32::consts::PI;

use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, BiquadFilterType, DspChainState, HardwareDisplayKind,
    PresetParamValue, ISO_GRAPHIC_10_FREQS_HZ,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

pub const SEQ411_NUM_BANDS: usize = 7;
pub const SEQ411_NUM_SEGS: i32 = 16;
/// Authentic 1991 Sony SEQ-411 manual (`W0009662M.pdf`) 7 graphic-EQ center frequencies (Hz).
pub const SEQ411_BANDS_7_HZ: [f32; SEQ411_NUM_BANDS] =
    [60.0, 150.0, 400.0, 1000.0, 2400.0, 6000.0, 14_000.0];
pub const SEQ411_BAND_LABELS: [&str; SEQ411_NUM_BANDS] =
    ["60", "150", "400", "1k", "2.4k", "6k", "14k"];
pub const SEQ411_DIMMER_GAINS: [f32; 2] = [1.00, 0.70];

const PEAK_HOLD_SEC: f32 = 0.650;
const PEAK_DECAY_PER_SEC: f32 = 0.68;
const ATTACK_RATE: f32 = 26.0;
const RELEASE_RATE: f32 = 6.4;

/// Integer-snapped `1:1` physical-pixel geometry for the `Sony SEQ-411` center `7 x 2` FL bridge.
/// Sizes depend strictly on `(total_w, total_h, is_bare)` — invariant to audio snapshot content.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdSeq411Geometry {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub top_strip_h: u32,
    pub bot_strip_h: u32,
    pub scale_x0: u32,
    pub scale_w: u32,
    pub grid_x0: u32,
    pub grid_w: u32,
    pub grid_y0: u32,
    pub grid_h: u32,
    pub header_rule_y: u32,
}

impl VfdSeq411Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);
        let top_strip_h = ((hf * if is_bare { 0.118 } else { 0.145 }).round() as u32)
            .clamp(22, if is_bare { 86 } else { 92 });
        let bot_strip_h = ((hf * if is_bare { 0.098 } else { 0.125 }).round() as u32)
            .clamp(18, if is_bare { 72 } else { 82 });
        let grid_y0 = top_strip_h;
        let grid_h = th.saturating_sub(top_strip_h + bot_strip_h).max(84);
        let header_rule_y = top_strip_h.saturating_sub(4).max(1);
        let pad_x = ((wf * if is_bare { 0.024 } else { 0.028 }).round() as u32).clamp(10, 128);
        let scale_w = ((wf * if is_bare { 0.036 } else { 0.068 }).round() as u32).clamp(30, 112);
        let avail_w = tw.saturating_sub(2 * pad_x + scale_w).max(140);
        let grid_w = (avail_w / 7 * 7).max(140);
        let scale_x0 = tw.saturating_sub(scale_w + grid_w) / 2;
        let grid_x0 = scale_x0 + scale_w;
        Self {
            total_w: tw, total_h: th, is_bare, top_strip_h, bot_strip_h,
            scale_x0, scale_w, grid_x0, grid_w, grid_y0, grid_h, header_rule_y,
        }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdSeq411Uniform {
    pub canvas: [f32; 4],    // [total_w, total_h, top_strip_h, bot_strip_h]
    pub grid: [f32; 4],      // [grid_x0, grid_w, grid_y0, grid_h]
    pub scale_box: [f32; 4], // [scale_x0, scale_w, header_rule_y, is_bare_01]
    pub state_a: [f32; 4],   // [vfd_mode, eq_on_01, tape_mon_01, lr_linked_01]
    pub state_b: [f32; 4],   // [dimmer_gain, phosphor_gain, silent_gate, punch]
    pub badge_x: [f32; 4],   // [eq_badge_x1, tape_badge_x1, link_badge_x1, 0.0]
    pub levels_l: [[f32; 4]; 2],
    pub levels_r: [[f32; 4]; 2],
    pub peaks_l: [[f32; 4]; 2],
    pub peaks_r: [[f32; 4]; 2],
    pub eq_l_db: [[f32; 4]; 2],
    pub eq_r_db: [[f32; 4]; 2],
}
impl Default for VfdSeq411Uniform {
    fn default() -> Self { Self::zeroed() }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    out_w: u32, out_h: u32, is_bare: bool, eq_on: bool,
    tape_monitor: bool, lr_linked: bool, stream_hash: u64,
}

fn fnv1a_stream(sr: u32, bits: u8, is_float: bool) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    let mut mix = |b: u8| { h ^= b as u64; h = h.wrapping_mul(0x0000_0100_0000_01b3); };
    for b in sr.to_le_bytes() { mix(b); }
    mix(bits);
    mix(u8::from(is_float));
    h
}

fn create_r8_tex(device: &wgpu::Device, label: &str, w: u32, h: u32) -> (wgpu::Texture, wgpu::TextureView, u64) {
    let (tw, th) = (w.max(1), h.max(1));
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d { width: tw, height: th, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::R8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view, (tw as u64) * (th as u64))
}

fn rbj_mag_db(ft: BiquadFilterType, fc_hz: f32, gain_db: f32, q: f32, freq_hz: f32) -> f32 {
    if !gain_db.is_finite() || gain_db.abs() < 1.0e-3 { return 0.0; }
    let sr = 48_000.0_f64;
    let (f0, f, qv) = ((fc_hz as f64).clamp(20.0, 20_000.0), (freq_hz as f64).clamp(20.0, 22_000.0), (q as f64).clamp(0.2, 18.0));
    let a = 10.0_f64.powf((gain_db as f64).clamp(-15.0, 15.0) / 40.0);
    let w0 = 2.0 * PI as f64 * f0 / sr;
    let (cw0, alpha) = (w0.cos(), w0.sin() / (2.0 * qv));
    let (b0, b1, b2, a0, a1, a2) = match ft {
        BiquadFilterType::Peaking => (1.0 + alpha * a, -2.0 * cw0, 1.0 - alpha * a, 1.0 + alpha / a, -2.0 * cw0, 1.0 - alpha / a),
        BiquadFilterType::LowShelf => {
            let t = 2.0 * a.sqrt() * alpha;
            (a * ((a + 1.0) - (a - 1.0) * cw0 + t), 2.0 * a * ((a - 1.0) - (a + 1.0) * cw0), a * ((a + 1.0) - (a - 1.0) * cw0 - t),
             (a + 1.0) + (a - 1.0) * cw0 + t, -2.0 * ((a - 1.0) + (a + 1.0) * cw0), (a + 1.0) + (a - 1.0) * cw0 - t)
        }
        BiquadFilterType::HighShelf => {
            let t = 2.0 * a.sqrt() * alpha;
            (a * ((a + 1.0) + (a - 1.0) * cw0 + t), -2.0 * a * ((a - 1.0) + (a + 1.0) * cw0), a * ((a + 1.0) + (a - 1.0) * cw0 - t),
             (a + 1.0) - (a - 1.0) * cw0 + t, 2.0 * ((a - 1.0) - (a + 1.0) * cw0), (a + 1.0) - (a - 1.0) * cw0 - t)
        }
    };
    let w = 2.0 * PI as f64 * f / sr;
    let (cw, sw, c2w, s2w) = (w.cos(), w.sin(), (2.0 * w).cos(), (2.0 * w).sin());
    let num = (b0 + b1 * cw + b2 * c2w).powi(2) + (-(b1 * sw + b2 * s2w)).powi(2);
    let den = ((a0 + a1 * cw + a2 * c2w).powi(2) + (-(a1 * sw + a2 * s2w)).powi(2)).max(1.0e-18);
    fin0((10.0 * (num / den).max(1.0e-12).log10()) as f32).clamp(-18.0, 18.0)
}

fn eval_host_eq_db(state: &DspChainState, hz: f32, is_right: bool) -> f32 {
    let mut db = 0.0_f32;
    let peq = if is_right { &state.parametric_eq_r } else { &state.parametric_eq_l };
    let geq = if is_right { &state.graphic_eq_r_db } else { &state.graphic_eq_db };
    for b in peq { db += rbj_mag_db(b.filter_type, b.freq_hz, b.gain_db, b.q, hz); }
    let lf = hz.max(20.0).log2();
    for (i, &g) in geq.iter().enumerate() {
        if g.abs() > 1.0e-3 {
            let d = (lf - ISO_GRAPHIC_10_FREQS_HZ[i].log2()).abs();
            db += g * (-d * d * 2.3).exp();
        }
    }
    if state.dbfb_enabled && state.dbfb_gain_db > 0.0 {
        db += rbj_mag_db(BiquadFilterType::LowShelf, 75.0, state.dbfb_gain_db * 0.65, 0.85, hz);
    }
    fin0(db).clamp(-10.0, 10.0)
}

fn sample_band_fallback(spec_512: &[f32; 512], fc: f32, bi: usize) -> f32 {
    let ls = 1000.0_f32.ln();
    let b0 = ((((fc * 0.68).max(20.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).floor() as usize;
    let b1 = ((((fc * 1.45).min(19_500.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).ceil() as usize;
    let (mut pk, mut sum, mut n) = (0.0_f32, 0.0_f32, 0usize);
    for v in &spec_512[b0.min(511)..=b1.min(511)] {
        let fv = fin0(*v).max(0.0); pk = pk.max(fv); sum += fv; n += 1;
    }
    ((pk * 0.66 + (sum / n.max(1) as f32) * 0.34) * (0.94 + (bi as f32 / 6.0) * 0.24) * 1.15).clamp(0.0, 1.0)
}

/// Zero-allocation independent `7 x 2` split-stereo ballistics locked to `0.0` in digital silence.
#[derive(Clone, Copy, Debug)]
pub struct Seq411AudioState {
    pub levels_l: [f32; SEQ411_NUM_BANDS], pub levels_r: [f32; SEQ411_NUM_BANDS],
    pub peaks_l: [f32; SEQ411_NUM_BANDS], pub peaks_r: [f32; SEQ411_NUM_BANDS],
    pub timers_l: [f32; SEQ411_NUM_BANDS], pub timers_r: [f32; SEQ411_NUM_BANDS],
    pub punch: f32, pub silent_gate: f32, pub bounce_energy: f32,
}

impl Default for Seq411AudioState {
    fn default() -> Self {
        Self {
            levels_l: [0.0; SEQ411_NUM_BANDS], levels_r: [0.0; SEQ411_NUM_BANDS],
            peaks_l: [0.0; SEQ411_NUM_BANDS], peaks_r: [0.0; SEQ411_NUM_BANDS],
            timers_l: [0.0; SEQ411_NUM_BANDS], timers_r: [0.0; SEQ411_NUM_BANDS],
            punch: 0.0, silent_gate: 0.0, bounce_energy: 0.0,
        }
    }
}

impl Seq411AudioState {
    pub fn step_audio(&mut self, snap: &AudioFrameSnapshot, dt_sec: f32) {
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        let has_iso = controller::snapshot_has_iso31(snap);
        let mut pk_pcm = 0.0_f32;
        for i in 0..512 {
            pk_pcm = pk_pcm.max(fin0(snap.pcm_lr[i][0]).abs()).max(fin0(snap.pcm_lr[i][1]).abs())
                .max(fin0(snap.waveform_512_l[i]).abs()).max(fin0(snap.waveform_512_r[i]).abs());
        }
        if controller::is_snapshot_silent(snap) && pk_pcm <= 5.0e-4 {
            let damp = (-dt * 30.0).exp();
            for s in [&mut self.levels_l, &mut self.levels_r, &mut self.peaks_l, &mut self.peaks_r, &mut self.timers_l, &mut self.timers_r] {
                controller::damp_slice_f32(s, damp);
            }
            for v in [&mut self.punch, &mut self.silent_gate, &mut self.bounce_energy] {
                *v *= damp;
                if !v.is_finite() || *v < 1.0e-4 { *v = 0.0; }
            }
            return;
        }
        let (atk, rel) = (1.0 - (-dt * ATTACK_RATE).exp(), 1.0 - (-dt * RELEASE_RATE).exp());
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        self.punch = punch;
        let mut sum_e = 0.0_f32;
        for (i, &fc) in SEQ411_BANDS_7_HZ.iter().enumerate() {
            let (tgt_l, tgt_r) = if has_iso {
                let lin_l = controller::sample_iso31_lin_log(&snap.iso31_l, fc);
                let lin_r = controller::sample_iso31_lin_log(&snap.iso31_r, fc);
                let perc = controller::sample_iso31_lin_log(&snap.percussive_energy_31, fc);
                let p_add = 0.08 * controller::iso31_lin_to_rta01(perc) * punch;
                let tilt = 0.84 + (i as f32 / 6.0) * 0.10;
                let bal = ((lin_l - lin_r) / (lin_l + lin_r + 1.0e-5)).clamp(-1.0, 1.0);
                let bl = if lin_l <= 1.0e-5 { 0.0 } else { controller::iso31_lin_to_rta01(lin_l) * tilt + p_add + 0.10 * bal.max(0.0) };
                let br = if lin_r <= 1.0e-5 { 0.0 } else { controller::iso31_lin_to_rta01(lin_r) * tilt + p_add + 0.10 * (-bal).max(0.0) };
                (bl.clamp(0.0, 1.0), br.clamp(0.0, 1.0))
            } else {
                (sample_band_fallback(&snap.bands_512_l, fc, i), sample_band_fallback(&snap.bands_512_r, fc, i))
            };
            let step_ch = |lvl: &mut f32, pk: &mut f32, tm: &mut f32, tgt: f32| {
                let nv = (*lvl + (tgt - *lvl) * if tgt >= *lvl { atk } else { rel }).clamp(0.0, 1.0);
                *lvl = if nv < 1.0e-4 { 0.0 } else { nv };
                if *lvl >= *pk { *pk = *lvl; *tm = PEAK_HOLD_SEC; }
                else if *tm > 0.0 { *tm = (*tm - dt).max(0.0); }
                else { *pk = (*pk - PEAK_DECAY_PER_SEC * dt).max(*lvl); }
            };
            step_ch(&mut self.levels_l[i], &mut self.peaks_l[i], &mut self.timers_l[i], tgt_l);
            step_ch(&mut self.levels_r[i], &mut self.peaks_r[i], &mut self.timers_r[i], tgt_r);
            sum_e += self.levels_l[i] + self.levels_r[i];
        }
        self.silent_gate += (1.0 - self.silent_gate) * 0.62;
        self.bounce_energy += ((sum_e / 14.0).clamp(0.0, 1.0) - self.bounce_energy) * 0.28;
    }
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdSeq411`.
pub struct VfdSeq411Provider { bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline }

impl VfdSeq411Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let tex_ro = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: vis, count: None,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
            },
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_seq_411_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0, visibility: vis, count: None,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float, view_dimension: wgpu::TextureViewDimension::D2,
                    },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1, visibility: vis, count: None,
                    ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                },
                tex_ro(2), tex_ro(3),
            ],
        });
        let full_src = format!("{GROUP0_WGSL_HEADER}\n{}", include_str!("../shaders/vfd_seq_411.wgsl"));
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_seq_411_wgsl"), source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages { eprintln!("[WGSL vfd_seq_411] {:?} at {:?}: {}", m.message_type, m.location, m.message); }
            panic!("WGSL validation failed for vfd_seq_411: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("vfd_seq_411_compute"), layout: Some(&layout), module: &module,
            entry_point: Some("main"), compilation_options: Default::default(), cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdSeq411Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool { kind == HardwareDisplayKind::VfdSeq411 }
    fn create_controller(&self, device: &wgpu::Device, _queue: &wgpu::Queue, _audio_group0: &AudioGroup0Resources, _kind: HardwareDisplayKind) -> Box<dyn DisplayController> {
        Box::new(VfdSeq411Controller::new(device, self.bgl.clone(), self.pipeline.clone()))
    }
}

/// Active `1:1` physical-pixel `7 x 2` split-stereo FL controller for `hw-seq-411`.
pub struct VfdSeq411Controller {
    bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline, uniform_buf: wgpu::Buffer,
    _tex: wgpu::Texture, view: wgpu::TextureView, out_w: u32, out_h: u32, out_bytes: u64,
    top_bot_tex: wgpu::Texture, top_bot_view: wgpu::TextureView, top_bot_w: u32, top_bot_h: u32, top_bot_cpu: Vec<u8>,
    scale_tex: wgpu::Texture, scale_view: wgpu::TextureView, scale_w: u32, scale_h: u32, scale_cpu: Vec<u8>,
    ink_bytes: u64, ink_dirty: bool, ink_key: Option<InkCacheKey>, bg: wgpu::BindGroup, geom: VfdSeq411Geometry,
    badge_x: [f32; 4], phosphor_gain: f32, vfd_mode: u8, dimmer_idx: u8,
    eq_on: bool, tape_monitor: bool, lr_linked: bool, panel_synced: bool,
    eq_l_db: [f32; SEQ411_NUM_BANDS], eq_r_db: [f32; SEQ411_NUM_BANDS],
    dsp_eq_l_db: [f32; SEQ411_NUM_BANDS], dsp_eq_r_db: [f32; SEQ411_NUM_BANDS], dsp_eq_active: bool,
    is_bare: bool, stream_sr_hz: u32, stream_bits: u8, stream_is_float: bool,
    pub audio: Seq411AudioState,
}

impl VfdSeq411Controller {
    fn make_bg(device: &wgpu::Device, bgl: &wgpu::BindGroupLayout, out_v: &wgpu::TextureView, ubo: &wgpu::Buffer, tb_v: &wgpu::TextureView, sc_v: &wgpu::TextureView) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_seq_411_bg"), layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(out_v) },
                wgpu::BindGroupEntry { binding: 1, resource: ubo.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(tb_v) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(sc_v) },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (640, 260);
        let (tex, view, out_bytes) = controller::create_display_target(device, "sonora_vfd_seq_411_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_seq_411_uniform"), size: std::mem::size_of::<VfdSeq411Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let (top_bot_tex, top_bot_view, tb_b) = create_r8_tex(device, "sonora_vfd_seq_411_top_bot_ink", 1, 1);
        let (scale_tex, scale_view, sc_b) = create_r8_tex(device, "sonora_vfd_seq_411_scale_ink", 1, 1);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &top_bot_view, &scale_view);
        Self {
            bgl, pipeline, uniform_buf, _tex: tex, view, out_w: init_w, out_h: init_h, out_bytes,
            top_bot_tex, top_bot_view, top_bot_w: 1, top_bot_h: 1, top_bot_cpu: Vec::new(),
            scale_tex, scale_view, scale_w: 1, scale_h: 1, scale_cpu: Vec::new(),
            ink_bytes: tb_b + sc_b, ink_dirty: false, ink_key: None, bg,
            geom: VfdSeq411Geometry::compute(init_w, init_h, false),
            badge_x: [0.0; 4], phosphor_gain: 1.00, vfd_mode: 0, dimmer_idx: 0,
            eq_on: true, tape_monitor: false, lr_linked: true, panel_synced: false,
            eq_l_db: [0.0; SEQ411_NUM_BANDS], eq_r_db: [0.0; SEQ411_NUM_BANDS],
            dsp_eq_l_db: [0.0; SEQ411_NUM_BANDS], dsp_eq_r_db: [0.0; SEQ411_NUM_BANDS],
            dsp_eq_active: false, is_bare: false, stream_sr_hz: 48_000, stream_bits: 24, stream_is_float: false,
            audio: Seq411AudioState::default(),
        }
    }

    fn current_ink_key(&self) -> InkCacheKey {
        InkCacheKey {
            out_w: self.out_w, out_h: self.out_h, is_bare: self.is_bare,
            eq_on: self.eq_on, tape_monitor: self.tape_monitor, lr_linked: self.lr_linked,
            stream_hash: fnv1a_stream(self.stream_sr_hz, self.stream_bits, self.stream_is_float),
        }
    }

    fn sliders_are_flat(&self) -> bool {
        self.eq_l_db.iter().chain(self.eq_r_db.iter()).all(|v| v.abs() < 0.05)
    }

    fn effective_curves_f32(&self) -> ([f32; SEQ411_NUM_BANDS], [f32; SEQ411_NUM_BANDS]) {
        if !self.eq_on { return ([0.0; SEQ411_NUM_BANDS], [0.0; SEQ411_NUM_BANDS]); }
        if self.is_bare && self.sliders_are_flat() && self.dsp_eq_active { return (self.dsp_eq_l_db, self.dsp_eq_r_db); }
        (self.eq_l_db, self.eq_r_db)
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (tb_w, tb_h) = (g.total_w.max(1), (g.top_strip_h + g.bot_strip_h).max(1));
        let (sc_w, sc_h) = (g.scale_w.max(1), g.grid_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.top_bot_w != tb_w || self.top_bot_h != tb_h {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_seq_411_top_bot_ink", tb_w, tb_h);
            self.top_bot_tex = t; self.top_bot_view = v; self.top_bot_w = tb_w; self.top_bot_h = tb_h;
            self.ink_bytes = b + (self.scale_w as u64) * (self.scale_h as u64);
        }
        if self.scale_w != sc_w || self.scale_h != sc_h {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_seq_411_scale_ink", sc_w, sc_h);
            self.scale_tex = t; self.scale_view = v; self.scale_w = sc_w; self.scale_h = sc_h;
            self.ink_bytes = (self.top_bot_w as u64) * (self.top_bot_h as u64) + b;
        }
        self.top_bot_cpu.resize((tb_w * tb_h) as usize, 0); self.top_bot_cpu.fill(0);
        self.scale_cpu.resize((sc_w * sc_h) as usize, 0); self.scale_cpu.fill(0);

        let font = shared_sans_bold();
        let (top_h_f, bot_h_f) = (g.top_strip_h as f32, g.bot_strip_h as f32);
        let (top_cy, bot_cy) = (((top_h_f - 4.0) * 0.5).round(), top_h_f + (bot_h_f * 0.48).round());
        let (fs_top, fs_bot) = ((top_h_f * 0.34).clamp(7.5, 25.0), (bot_h_f * 0.38).clamp(7.5, 25.0));

        let mut c = DeckSilkscreenCanvas::new(&mut self.top_bot_cpu, tb_w as usize, tb_h as usize, font);
        let eq_lbl = if self.eq_on { "[EQ ON]" } else { "[BYPASS]" };
        let in_lbl = if self.tape_monitor { "[TAPE]" } else { "[LINE]" };
        let lk_lbl = if self.lr_linked { "[L\u{00b7}R LINK]" } else { "[INDEP]" };
        let gap = (fs_top * 0.72).round().max(6.0);
        let x0 = g.scale_x0 as f32;
        let sr = if self.stream_sr_hz >= 8_000 { self.stream_sr_hz } else { 48_000 };
        let bits = if self.stream_bits > 0 && !self.stream_is_float && self.stream_bits <= 24 { self.stream_bits } else { 24 };
        let stream_txt = format!("{:.1}kHz {bits}BIT", sr as f64 / 1000.0);
        let right_end = (g.grid_x0 + g.grid_w) as f32;
        let stream_w = c.measure_text(&stream_txt, fs_top * 0.90, 0.14);
        let avail_b = (right_end - stream_w - x0 - gap * 2.0).max(90.0);
        let eq_w = c.measure_text(eq_lbl, fs_top, 0.16).min(avail_b * 0.35);
        c.draw_text(eq_lbl, x0, top_cy, fs_top, 0.16, SilkAlign::Left, Some(eq_w + 2.0));
        let x1 = x0 + eq_w + gap;
        let in_w = c.measure_text(in_lbl, fs_top, 0.16).min(avail_b * 0.28);
        c.draw_text(in_lbl, x1, top_cy, fs_top, 0.16, SilkAlign::Left, Some(in_w + 2.0));
        let x2 = x1 + in_w + gap;
        let lk_w = c.measure_text(lk_lbl, fs_top, 0.16).min(avail_b * 0.37);
        c.draw_text(lk_lbl, x2, top_cy, fs_top, 0.16, SilkAlign::Left, Some(lk_w + 2.0));
        c.draw_text(&stream_txt, right_end, top_cy, fs_top * 0.90, 0.14, SilkAlign::Right, Some(stream_w + 4.0));
        self.badge_x = [x1 - gap * 0.5, x2 - gap * 0.5, x2 + lk_w + gap * 0.5, 0.0];

        let band_w = g.grid_w as f32 / SEQ411_NUM_BANDS as f32;
        for (i, lbl) in SEQ411_BAND_LABELS.iter().enumerate() {
            c.draw_text(lbl, g.grid_x0 as f32 + (i as f32 + 0.5) * band_w, bot_cy, fs_bot, 0.14, SilkAlign::Center, Some((band_w - 4.0).max(14.0)));
        }
        c.draw_text("L\u{00b7}R", g.scale_x0 as f32 + g.scale_w as f32 * 0.5, bot_cy, (fs_bot * 0.85).max(7.0), 0.12, SilkAlign::Center, Some((g.scale_w as f32 - 4.0).max(12.0)));

        let mut sc = DeckSilkscreenCanvas::new(&mut self.scale_cpu, sc_w as usize, sc_h as usize, font);
        let gh_f = g.grid_h as f32;
        let seg_h = gh_f / SEQ411_NUM_SEGS as f32;
        let fs_db = (seg_h * 0.95).clamp(7.0, 24.0).min(g.scale_w as f32 * 0.38);
        let (max_sc_w, rx_sc) = ((g.scale_w as f32 - 8.0).max(14.0), g.scale_w as f32 - 5.0);
        sc.draw_text("+10", rx_sc, (seg_h * 0.85).max(fs_db * 0.6), fs_db, 0.08, SilkAlign::Right, Some(max_sc_w));
        sc.draw_text("0", rx_sc, gh_f * 0.5, fs_db, 0.08, SilkAlign::Right, Some(max_sc_w));
        sc.draw_text("-10", rx_sc, (gh_f - seg_h * 0.85).min(gh_f - fs_db * 0.6), fs_db, 0.08, SilkAlign::Right, Some(max_sc_w));
        sc.draw_text("dB", rx_sc, gh_f * 0.25, (fs_db * 0.78).max(6.5), 0.08, SilkAlign::Right, Some(max_sc_w));

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
        self.ink_bytes as i64 - old_b
    }

    fn pack7(v: &[f32; SEQ411_NUM_BANDS]) -> [[f32; 4]; 2] {
        [[fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])], [fin0(v[4]), fin0(v[5]), fin0(v[6]), 0.0]]
    }
}

impl DisplayController for VfdSeq411Controller {
    fn display_view(&self) -> &wgpu::TextureView { &self.view }
    fn active_vram_bytes(&self) -> u64 { self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdSeq411Uniform>() as u64 }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("seq411_phosphor_gain", PresetParamValue::Float(v)) => self.phosphor_gain = fin0(v).clamp(0.45, 1.65),
                ("seq411_fader_pips", PresetParamValue::Choice(i)) => self.vfd_mode = (i as u8).min(2),
                ("seq411_dimmer", PresetParamValue::Choice(i)) => self.dimmer_idx = (i as u8).min(1),
                ("phosphor_core", PresetParamValue::Float(v)) => self.phosphor_gain = (0.65 + fin0(v).clamp(0.0, 1.0) * 0.85).clamp(0.45, 1.65),
                _ => {}
            }
        }
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.dsp_eq_active = !state.dsp_bypass;
        if !state.dsp_bypass {
            for (i, &hz) in SEQ411_BANDS_7_HZ.iter().enumerate() {
                self.dsp_eq_l_db[i] = eval_host_eq_db(state, hz, false);
                self.dsp_eq_r_db[i] = eval_host_eq_db(state, hz, true);
                if !self.panel_synced { self.eq_l_db[i] = self.dsp_eq_l_db[i]; self.eq_r_db[i] = self.dsp_eq_r_db[i]; }
            }
        }
    }

    fn sync_seq_411_panel(
        &mut self, eq_l_db: [f32; 7], eq_r_db: [f32; 7], eq_on: bool, tape_monitor: bool,
        lr_linked: bool, vfd_mode: u8, dimmer_gain: f32, phosphor_gain: f32, is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.eq_l_db = eq_l_db.map(|v| fin0(v).clamp(-10.0, 10.0));
        self.eq_r_db = eq_r_db.map(|v| fin0(v).clamp(-10.0, 10.0));
        self.eq_on = eq_on; self.tape_monitor = tape_monitor; self.lr_linked = lr_linked;
        self.vfd_mode = vfd_mode.min(2); self.dimmer_idx = u8::from(dimmer_gain < 0.85);
        self.phosphor_gain = fin0(phosphor_gain).clamp(0.45, 1.65); self.is_bare = is_bare_viewport;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let dim = SEQ411_DIMMER_GAINS[self.dimmer_idx.min(1) as usize];
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.56],
            color_power: [0.239, 0.961, 0.808, (0.04 + 0.58 * self.audio.bounce_energy) * dim],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = width.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let h = height.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let key = InkCacheKey { out_w: w, out_h: h, ..self.current_ink_key() };
        if self.out_w == w && self.out_h == h && self.ink_key == Some(key) { return 0; }
        let mut delta = 0i64;
        if self.out_w != w || self.out_h != h {
            let old_b = self.out_bytes as i64;
            let (tex, view, new_b) = controller::create_display_target(device, "sonora_vfd_seq_411_out", w, h);
            self._tex = tex; self.view = view; self.out_w = w; self.out_h = h; self.out_bytes = new_b;
            delta += new_b as i64 - old_b;
        }
        self.geom = VfdSeq411Geometry::compute(w, h, self.is_bare);
        delta += self.rebuild_ink(device);
        self.bg = Self::make_bg(device, &self.bgl, &self.view, &self.uniform_buf, &self.top_bot_view, &self.scale_view);
        delta
    }

    fn dispatch_compute(
        &mut self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources, _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot, dt_sec: f32,
    ) {
        self.stream_sr_hz = snap.stream_sample_rate_hz;
        self.stream_bits = snap.stream_bits_per_sample;
        self.stream_is_float = snap.stream_is_float;
        if self.ink_dirty {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo { texture: &self.top_bot_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                &self.top_bot_cpu,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(self.top_bot_w), rows_per_image: Some(self.top_bot_h) },
                wgpu::Extent3d { width: self.top_bot_w, height: self.top_bot_h, depth_or_array_layers: 1 },
            );
            queue.write_texture(
                wgpu::TexelCopyTextureInfo { texture: &self.scale_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                &self.scale_cpu,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(self.scale_w), rows_per_image: Some(self.scale_h) },
                wgpu::Extent3d { width: self.scale_w, height: self.scale_h, depth_or_array_layers: 1 },
            );
            self.ink_dirty = false;
        }
        self.audio.step_audio(snap, dt_sec);
        let (eq_l_f, eq_r_f) = self.effective_curves_f32();
        let g = self.geom;
        let dim_g = SEQ411_DIMMER_GAINS[self.dimmer_idx.min(1) as usize];
        let u = VfdSeq411Uniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.top_strip_h as f32, g.bot_strip_h as f32],
            grid: [g.grid_x0 as f32, g.grid_w as f32, g.grid_y0 as f32, g.grid_h as f32],
            scale_box: [g.scale_x0 as f32, g.scale_w as f32, g.header_rule_y as f32, f32::from(g.is_bare)],
            state_a: [self.vfd_mode as f32, f32::from(self.eq_on), f32::from(self.tape_monitor), f32::from(self.lr_linked)],
            state_b: [dim_g, self.phosphor_gain, self.audio.silent_gate, self.audio.punch],
            badge_x: self.badge_x,
            levels_l: Self::pack7(&self.audio.levels_l), levels_r: Self::pack7(&self.audio.levels_r),
            peaks_l: Self::pack7(&self.audio.peaks_l), peaks_r: Self::pack7(&self.audio.peaks_r),
            eq_l_db: Self::pack7(&eq_l_f), eq_r_db: Self::pack7(&eq_r_f),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor { label: Some("sonora_vfd_seq_411_pass"), timestamp_writes: None });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("seq411_phosphor_gain".into(), self.phosphor_gain),
            ("seq411_fader_pips".into(), self.vfd_mode as f32),
            ("seq411_dimmer".into(), SEQ411_DIMMER_GAINS[self.dimmer_idx.min(1) as usize]),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seq_411_geometry_vram_and_silence_lock_hold() {
        let g = VfdSeq411Geometry::compute(1080, 560, false);
        assert_eq!(g.grid_w % 7, 0);
        assert_eq!(g.scale_x0 + g.scale_w, g.grid_x0);
        assert_eq!(std::mem::size_of::<VfdSeq411Uniform>() % 16, 0);
        let gb = VfdSeq411Geometry::compute(5120, 1440, true);
        let total = 5120_u64 * 1440 * 8 + 5120_u64 * (gb.top_strip_h + gb.bot_strip_h) as u64
            + (gb.scale_w as u64) * (gb.grid_h as u64) + std::mem::size_of::<VfdSeq411Uniform>() as u64;
        assert!(total <= crate::quality::MAX_PRESET_VRAM_BYTES, "5K Bare VRAM {total} > 64 MiB");

        let mut st = Seq411AudioState::default();
        let mut loud = AudioFrameSnapshot::default();
        for i in 0..512 { loud.pcm_lr[i] = [0.68, -0.22]; }
        for b in 0..31 { loud.iso31_l[b] = 0.74; loud.iso31_r[b] = 0.22; loud.percussive_energy_31[b] = 0.42; }
        loud.transient_punch = 0.75;
        for _ in 0..24 { st.step_audio(&loud, 1.0 / 60.0); }
        assert!(st.levels_l[3] > st.levels_r[3] + 0.10, "true stereo divergence expected");
        let silent = AudioFrameSnapshot::default();
        for _ in 0..45 { st.step_audio(&silent, 1.0 / 60.0); }
        assert!(st.levels_l.iter().chain(st.levels_r.iter()).all(|&v| v == 0.0));
        assert!(st.peaks_l.iter().chain(st.peaks_r.iter()).all(|&v| v == 0.0));
        assert_eq!((st.silent_gate, st.bounce_energy), (0.0, 0.0));
    }
}
