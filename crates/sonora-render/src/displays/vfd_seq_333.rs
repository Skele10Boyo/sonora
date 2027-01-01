use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

pub const SEQ333_NUM_BANDS: usize = 10;
pub const SEQ333_NUM_SEGS: i32 = 21;
const PEAK_HOLD_SEC: f32 = 0.56;
const PEAK_DECAY_PER_SEC: f32 = 0.72;
const ATTACK_RATE: f32 = 26.0;
const RELEASE_RATE: f32 = 6.4;

pub const SEQ333_BANDS_10_HZ: [f32; SEQ333_NUM_BANDS] = [
    31.5, 63.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];
pub const SEQ333_BAND_LABELS: [&str; SEQ333_NUM_BANDS] = [
    "31.5", "63", "125", "250", "500", "1k", "2k", "4k", "8k", "16k",
];
pub const SEQ333_INPUT_LABELS: [&str; 3] = ["LINE", "TAPE 1", "TAPE 2"];
pub const SEQ333_ROUTING_LABELS: [&str; 3] = ["EQ", "AEQ", "OFF"];
pub const SEQ333_CH_MODE_LABELS: [&str; 3] = ["L\u{00b7}R", "L", "R"];
pub const SEQ333_MEM_LABELS: [&str; 8] = ["1", "2", "3", "4", "A", "B", "C", "FLAT"];
pub const SEQ333_DIMMER_GAINS: [f32; 3] = [1.00, 0.72, 0.48];

/// Exact integer-snapped `1:1` physical-pixel geometry for the `Sony SEQ-333ES` Dual `10+10` VFD.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdSeq333Geometry {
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
    pub char_badge_rect: [f32; 4],
}

impl VfdSeq333Geometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);
        // Keep 5K BareSpectrum ink under ~1.2 MiB so total active VRAM stays well below 64 MiB.
        let top_strip_h = ((hf * 0.135).round() as u32).clamp(22, if is_bare { 96 } else { 98 });
        let bot_strip_h = ((hf * 0.118).round() as u32).clamp(18, if is_bare { 84 } else { 86 });
        let grid_y0 = top_strip_h;
        let grid_h = th.saturating_sub(top_strip_h + bot_strip_h).max(84);
        let header_rule_y = top_strip_h.saturating_sub(4).max(1);
        let pad_x = ((wf * if is_bare { 0.028 } else { 0.032 }).round() as u32).clamp(16, 150);
        let ladder_w_raw = ((wf * if is_bare { 0.042 } else { 0.056 }).round() as u32).clamp(38, 180);
        let avail = tw.saturating_sub(2 * pad_x + ladder_w_raw).max(200);
        let bank_w = (avail / 2 / 10 * 10).max(100);
        let left_grid_x0 = tw.saturating_sub(bank_w * 2 + ladder_w_raw) / 2;
        let ladder_x0 = left_grid_x0 + bank_w;
        let right_grid_x0 = ladder_x0 + ladder_w_raw;
        // Boxed [CHARACTER] badge tucked inside the top strip between left tags and center ticker.
        let cb_h = (top_strip_h as f32 * 0.56).round().clamp(13.0, 48.0);
        let cb_w = (cb_h * 4.10).round().clamp(52.0, (wf * 0.14).max(52.0));
        let cb_x0 = (left_grid_x0 as f32 + (bank_w as f32 * 0.44).max(cb_w * 1.15))
            .min(ladder_x0 as f32 - cb_w - 8.0)
            .max(left_grid_x0 as f32 + 8.0);
        let cb_y0 = (((top_strip_h as f32 - 5.0) - cb_h) * 0.5).round().max(2.0);
        Self {
            total_w: tw, total_h: th, is_bare, top_strip_h, bot_strip_h, grid_y0, grid_h,
            left_grid_x0, left_grid_w: bank_w, ladder_x0, ladder_w: ladder_w_raw,
            right_grid_x0, right_grid_w: bank_w, header_rule_y,
            char_badge_rect: [cb_x0, cb_y0, cb_x0 + cb_w, cb_y0 + cb_h],
        }
    }

    /// Maps local VFD coordinates `(local_x, local_y)` onto `(is_right, band_0_9, gain_db_even)`.
    pub fn hit_test_band_db(&self, local_x: f32, local_y: f32) -> Option<(bool, u8, i8)> {
        let (gy0, gh) = (self.grid_y0 as f32, self.grid_h as f32);
        if local_y < gy0 || local_y > gy0 + gh { return None; }
        let (lg0, rg0) = (self.left_grid_x0 as f32, self.right_grid_x0 as f32);
        let (is_right, rel_x) = if local_x >= lg0 && local_x < lg0 + self.left_grid_w as f32 {
            (false, local_x - lg0)
        } else if local_x >= rg0 && local_x < rg0 + self.right_grid_w as f32 {
            (true, local_x - rg0)
        } else {
            return None;
        };
        let band = (rel_x / (self.left_grid_w as f32 / SEQ333_NUM_BANDS as f32)).floor().clamp(0.0, 9.0) as u8;
        let raw_db = (1.0 - (local_y - gy0) / gh.max(1.0)).clamp(0.0, 1.0) * 24.0 - 12.0;
        Some((is_right, band, ((raw_db / 2.0).round() as i8 * 2).clamp(-12, 12)))
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdSeq333Uniform {
    pub canvas: [f32; 4], pub horiz_a: [f32; 4], pub horiz_b: [f32; 4],
    pub state_a: [f32; 4], pub state_b: [f32; 4], pub tuning: [f32; 4],
    pub char_badge_rect: [f32; 4],
    pub levels_l: [[f32; 4]; 3], pub levels_r: [[f32; 4]; 3],
    pub peaks_l: [[f32; 4]; 3], pub peaks_r: [[f32; 4]; 3],
    pub eq_l_db: [[f32; 4]; 3], pub eq_r_db: [[f32; 4]; 3],
}
impl Default for VfdSeq333Uniform { fn default() -> Self { Self::zeroed() } }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    out_w: u32, out_h: u32, is_bare: bool, input_sel: u8, mic_cal: bool,
    eq_routing: u8, eq_ch_mode: u8, active_mem: u8, stream_hash: u64,
}

fn fnv1a_stream(sr: u32, bits: u8, is_float: bool, title: &[u8]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    let mut mix = |b: u8| { h ^= b as u64; h = h.wrapping_mul(0x0000_0100_0000_01b3); };
    for b in sr.to_le_bytes() { mix(b); }
    mix(bits);
    mix(u8::from(is_float));
    for &b in title { mix(b); }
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

fn sample_band_fallback(spec_512: &[f32; 512], fc: f32, bi: usize) -> f32 {
    let ls = 1000.0_f32.ln();
    let b0 = ((((fc * 0.72).max(20.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).floor() as usize;
    let b1 = ((((fc * 1.38).min(19_500.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).ceil() as usize;
    let (mut pk, mut sum, mut n) = (0.0_f32, 0.0_f32, 0usize);
    for v in &spec_512[b0.min(511)..=b1.min(511)] {
        let fv = fin0(*v).max(0.0);
        pk = pk.max(fv); sum += fv; n += 1;
    }
    ((pk * 0.66 + (sum / n.max(1) as f32) * 0.34) * (1.0 + (bi as f32 / 10.0) * 0.36) * 1.18).clamp(0.0, 1.0)
}

/// Zero-allocation independent stereo ballistics locked to exact `0.0` in digital silence.
#[derive(Clone, Copy, Debug)]
pub struct Seq333AudioState {
    pub levels_l: [f32; SEQ333_NUM_BANDS], pub levels_r: [f32; SEQ333_NUM_BANDS],
    pub peaks_l: [f32; SEQ333_NUM_BANDS], pub peaks_r: [f32; SEQ333_NUM_BANDS],
    pub timers_l: [f32; SEQ333_NUM_BANDS], pub timers_r: [f32; SEQ333_NUM_BANDS],
    pub punch: f32, pub silent_gate: f32, pub bounce_energy: f32,
}
impl Default for Seq333AudioState {
    fn default() -> Self {
        Self {
            levels_l: [0.0; SEQ333_NUM_BANDS], levels_r: [0.0; SEQ333_NUM_BANDS],
            peaks_l: [0.0; SEQ333_NUM_BANDS], peaks_r: [0.0; SEQ333_NUM_BANDS],
            timers_l: [0.0; SEQ333_NUM_BANDS], timers_r: [0.0; SEQ333_NUM_BANDS],
            punch: 0.0, silent_gate: 0.0, bounce_energy: 0.0,
        }
    }
}

impl Seq333AudioState {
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
        for (i, &fc) in SEQ333_BANDS_10_HZ.iter().enumerate() {
            let (tgt_l, tgt_r) = if has_iso {
                let lin_l = controller::sample_iso31_lin_log(&snap.iso31_l, fc);
                let lin_r = controller::sample_iso31_lin_log(&snap.iso31_r, fc);
                let perc = controller::sample_iso31_lin_log(&snap.percussive_energy_31, fc);
                let p_add = 0.08 * controller::iso31_lin_to_rta01(perc) * punch;
                let tilt = 0.82 + (i as f32 / 9.0) * 0.12;
                // Stereo balance weighting sharpens genuine L vs R independence without brick-walling.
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
        self.bounce_energy += ((sum_e / 20.0).clamp(0.0, 1.0) - self.bounce_energy) * 0.28;
    }
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdSeq333Es`.
pub struct VfdSeq333Provider { bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline }

impl VfdSeq333Provider {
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
            label: Some("sonora_vfd_seq_333_bgl"),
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
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false, min_binding_size: None,
                    },
                },
                tex_ro(2), tex_ro(3),
            ],
        });
        let full_src = format!("{GROUP0_WGSL_HEADER}\n{}", include_str!("../shaders/vfd_seq_333.wgsl"));
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_seq_333_wgsl"), source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("vfd_seq_333_compute"), layout: Some(&layout), module: &module,
            entry_point: Some("main"), compilation_options: Default::default(), cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdSeq333Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool { kind == HardwareDisplayKind::VfdSeq333Es }
    fn create_controller(&self, device: &wgpu::Device, _queue: &wgpu::Queue, _audio_group0: &AudioGroup0Resources, _kind: HardwareDisplayKind) -> Box<dyn DisplayController> {
        Box::new(VfdSeq333Controller::new(device, self.bgl.clone(), self.pipeline.clone()))
    }
}

/// Active `1:1` physical-pixel Dual `10+10` True-Stereo VFD controller for `hw-seq-333`.
pub struct VfdSeq333Controller {
    bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline, uniform_buf: wgpu::Buffer,
    _tex: wgpu::Texture, view: wgpu::TextureView, out_w: u32, out_h: u32, out_bytes: u64,
    top_bot_tex: wgpu::Texture, top_bot_view: wgpu::TextureView, top_bot_w: u32, top_bot_h: u32, top_bot_cpu: Vec<u8>,
    ladder_tex: wgpu::Texture, ladder_view: wgpu::TextureView, ladder_w: u32, ladder_h: u32, ladder_cpu: Vec<u8>,
    ink_bytes: u64, ink_dirty: bool, ink_key: Option<InkCacheKey>, bg: wgpu::BindGroup, geom: VfdSeq333Geometry,
    phosphor_gain: f32, display_mode: u8, dimmer_idx: u8,
    panel_synced: bool, eq_l_db: [i8; SEQ333_NUM_BANDS], eq_r_db: [i8; SEQ333_NUM_BANDS],
    dsp_eq_l_db: [f32; SEQ333_NUM_BANDS], dsp_eq_r_db: [f32; SEQ333_NUM_BANDS], dsp_eq_active: bool,
    input_sel: u8, mic_cal: bool, eq_routing: u8, character_rev: bool, eq_ch_mode: u8,
    active_mem: u8, selected_band: u8, is_bare: bool,
    stream_sr_hz: u32, stream_bits: u8, stream_is_float: bool,
    now_playing_utf8: [u8; 64], now_playing_len: u8,
    pub audio: Seq333AudioState,
}

impl VfdSeq333Controller {
    fn make_bg(device: &wgpu::Device, bgl: &wgpu::BindGroupLayout, out_v: &wgpu::TextureView, ubo: &wgpu::Buffer, tb_v: &wgpu::TextureView, ld_v: &wgpu::TextureView) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_seq_333_bg"), layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(out_v) },
                wgpu::BindGroupEntry { binding: 1, resource: ubo.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(tb_v) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(ld_v) },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (640, 260);
        let (tex, view, out_bytes) = controller::create_display_target(device, "sonora_vfd_seq_333_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_seq_333_uniform"), size: std::mem::size_of::<VfdSeq333Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let (top_bot_tex, top_bot_view, tb_b) = create_r8_tex(device, "sonora_vfd_seq_333_top_bot_ink", 1, 1);
        let (ladder_tex, ladder_view, ld_b) = create_r8_tex(device, "sonora_vfd_seq_333_ladder_ink", 1, 1);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &top_bot_view, &ladder_view);
        Self {
            bgl, pipeline, uniform_buf, _tex: tex, view, out_w: init_w, out_h: init_h, out_bytes,
            top_bot_tex, top_bot_view, top_bot_w: 1, top_bot_h: 1, top_bot_cpu: Vec::new(),
            ladder_tex, ladder_view, ladder_w: 1, ladder_h: 1, ladder_cpu: Vec::new(),
            ink_bytes: tb_b + ld_b, ink_dirty: false, ink_key: None, bg,
            geom: VfdSeq333Geometry::compute(init_w, init_h, false),
            phosphor_gain: 1.00, display_mode: 0, dimmer_idx: 0, panel_synced: false,
            eq_l_db: [0; SEQ333_NUM_BANDS], eq_r_db: [0; SEQ333_NUM_BANDS],
            dsp_eq_l_db: [0.0; SEQ333_NUM_BANDS], dsp_eq_r_db: [0.0; SEQ333_NUM_BANDS], dsp_eq_active: false,
            input_sel: 0, mic_cal: false, eq_routing: 0, character_rev: false,
            eq_ch_mode: 0, active_mem: 7, selected_band: 5, is_bare: false,
            stream_sr_hz: 48_000, stream_bits: 24, stream_is_float: false,
            now_playing_utf8: [0; 64], now_playing_len: 0, audio: Seq333AudioState::default(),
        }
    }

    fn current_ink_key(&self) -> InkCacheKey {
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        InkCacheKey {
            out_w: self.out_w, out_h: self.out_h, is_bare: self.is_bare,
            input_sel: self.input_sel, mic_cal: self.mic_cal,
            eq_routing: self.eq_routing, eq_ch_mode: self.eq_ch_mode, active_mem: self.active_mem,
            stream_hash: fnv1a_stream(self.stream_sr_hz, self.stream_bits, self.stream_is_float, &self.now_playing_utf8[..n]),
        }
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (tb_w, tb_h) = (g.total_w.max(1), (g.top_strip_h + g.bot_strip_h).max(1));
        let (ld_w, ld_h) = (g.ladder_w.max(1), g.grid_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.top_bot_w != tb_w || self.top_bot_h != tb_h {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_seq_333_top_bot_ink", tb_w, tb_h);
            self.top_bot_tex = t; self.top_bot_view = v; self.top_bot_w = tb_w; self.top_bot_h = tb_h;
            self.ink_bytes = b + (self.ladder_w as u64) * (self.ladder_h as u64);
        }
        if self.ladder_w != ld_w || self.ladder_h != ld_h {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_seq_333_ladder_ink", ld_w, ld_h);
            self.ladder_tex = t; self.ladder_view = v; self.ladder_w = ld_w; self.ladder_h = ld_h;
            self.ink_bytes = (self.top_bot_w as u64) * (self.top_bot_h as u64) + b;
        }
        self.top_bot_cpu.resize((tb_w * tb_h) as usize, 0);
        self.top_bot_cpu.fill(0);
        self.ladder_cpu.resize((ld_w * ld_h) as usize, 0);
        self.ladder_cpu.fill(0);

        let font = shared_sans_bold();
        let top_h_f = g.top_strip_h as f32;
        let bot_h_f = g.bot_strip_h as f32;
        let top_cy = ((top_h_f - 5.0) * 0.5).round();
        let bot_cy = top_h_f + (bot_h_f * 0.48).round();
        let fs_top = (top_h_f * 0.34).clamp(7.5, 26.0);
        let fs_bot = (bot_h_f * 0.36).clamp(7.5, 26.0);

        let mut c = DeckSilkscreenCanvas::new(&mut self.top_bot_cpu, tb_w as usize, tb_h as usize, font);
        let in_txt = if self.mic_cal {
            "RTA INPUT: MIC CAL".to_string()
        } else {
            format!("INPUT: {}", SEQ333_INPUT_LABELS[self.input_sel.min(2) as usize])
        };
        let rt_lbl = SEQ333_ROUTING_LABELS[self.eq_routing.min(2) as usize];
        let left_str = format!("[{in_txt}]  [{rt_lbl}]");
        let left_max_w = (g.char_badge_rect[0] - g.left_grid_x0 as f32 - 12.0).max(60.0);
        c.draw_text(&left_str, g.left_grid_x0 as f32, top_cy, fs_top, 0.25, SilkAlign::Left, Some(left_max_w));

        let cb = g.char_badge_rect;
        c.draw_text("CHARACTER", (cb[0] + cb[2]) * 0.5, (cb[1] + cb[3]) * 0.5, ((cb[3] - cb[1]) * 0.52).clamp(6.5, 20.0), 0.3, SilkAlign::Center, Some((cb[2] - cb[0]) - 8.0));

        let ch_lbl = SEQ333_CH_MODE_LABELS[self.eq_ch_mode.min(2) as usize];
        let mem_lbl = SEQ333_MEM_LABELS[self.active_mem.min(7) as usize];
        let right_str = format!("[MODE: {ch_lbl}]  [MEM: {mem_lbl}]");
        let right_end = (g.right_grid_x0 + g.right_grid_w) as f32;
        let right_max_w = (g.right_grid_w as f32 * 0.72).max(80.0);
        c.draw_text(&right_str, right_end, top_cy, fs_top, 0.25, SilkAlign::Right, Some(right_max_w));

        let sr = if self.stream_sr_hz >= 8_000 { self.stream_sr_hz } else { 48_000 };
        let bits = if self.stream_bits > 0 && !self.stream_is_float && self.stream_bits <= 24 { self.stream_bits } else { 24 };
        let n_t = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        let ticker = std::str::from_utf8(&self.now_playing_utf8[..n_t]).ok().map(str::trim).filter(|s| !s.is_empty())
            .map(|s| format!("{:.1}kHz {bits}BIT \u{00b7} {}", sr as f64 / 1000.0, s.chars().take(24).collect::<String>()))
            .unwrap_or_else(|| format!("{:.1}kHz {bits}BIT \u{00b7} DUAL 10+10 RTA", sr as f64 / 1000.0));
        let tick_x0 = cb[2] + 10.0;
        let tick_x1 = right_end - right_max_w.min(c.measure_text(&right_str, fs_top, 0.25)) - 10.0;
        if tick_x1 - tick_x0 > 60.0 {
            c.draw_text(&ticker, (tick_x0 + tick_x1) * 0.5, top_cy, fs_top * 0.88, 0.16, SilkAlign::Center, Some(tick_x1 - tick_x0));
        }

        let band_w = g.left_grid_w as f32 / SEQ333_NUM_BANDS as f32;
        for (i, lbl) in SEQ333_BAND_LABELS.iter().enumerate() {
            let l_cx = g.left_grid_x0 as f32 + (i as f32 + 0.5) * band_w;
            let r_cx = g.right_grid_x0 as f32 + (i as f32 + 0.5) * band_w;
            let max_bw = (band_w - 4.0).max(12.0);
            c.draw_text(lbl, l_cx, bot_cy, fs_bot, 0.15, SilkAlign::Center, Some(max_bw));
            c.draw_text(lbl, r_cx, bot_cy, fs_bot, 0.15, SilkAlign::Center, Some(max_bw));
        }
        let ch_px = (bot_h_f * 0.44).clamp(8.0, 30.0);
        c.draw_text("L", (g.left_grid_x0 as f32 - ch_px * 0.62).max(ch_px * 0.55), bot_cy, ch_px, 0.0, SilkAlign::Center, None);
        c.draw_text("R", (right_end + ch_px * 0.62).min(g.total_w as f32 - ch_px * 0.55), bot_cy, ch_px, 0.0, SilkAlign::Center, None);

        let mut lc = DeckSilkscreenCanvas::new(&mut self.ladder_cpu, ld_w as usize, ld_h as usize, font);
        let gh_f = g.grid_h as f32;
        let seg_h = gh_f / SEQ333_NUM_SEGS as f32;
        let lad_px = (seg_h * 0.94).clamp(7.0, 26.0).min(g.ladder_w as f32 * 0.36);
        let lad_cx = g.ladder_w as f32 * 0.5;
        let row_cy = |r: i32| gh_f - (r as f32 + 0.5) * seg_h;
        for &(r, lbl) in &[(20, "+12"), (17, "+8"), (13, "+4"), (10, "0"), (7, "-4"), (3, "-8"), (0, "-12")] {
            lc.draw_text(lbl, lad_cx, row_cy(r), lad_px, 0.1, SilkAlign::Center, Some((g.ladder_w as f32 - 14.0).max(16.0)));
        }
        lc.draw_text("dB", lad_cx, (row_cy(20) + row_cy(17)) * 0.52, (lad_px * 0.72).max(6.5), 0.1, SilkAlign::Center, None);

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
        self.ink_bytes as i64 - old_b
    }

    pub fn effective_curves_f32(&self) -> ([f32; SEQ333_NUM_BANDS], [f32; SEQ333_NUM_BANDS]) {
        if self.eq_routing == 2 {
            return ([0.0; SEQ333_NUM_BANDS], [0.0; SEQ333_NUM_BANDS]);
        }
        if self.is_bare
            && self.active_mem == 7
            && !self.character_rev
            && self.eq_l_db == [0; SEQ333_NUM_BANDS]
            && self.eq_r_db == [0; SEQ333_NUM_BANDS]
            && self.dsp_eq_active
        {
            return (self.dsp_eq_l_db, self.dsp_eq_r_db);
        }
        let sgn = if self.character_rev { -1.0 } else { 1.0 };
        let mut l = [0.0_f32; SEQ333_NUM_BANDS];
        let mut r = [0.0_f32; SEQ333_NUM_BANDS];
        for i in 0..SEQ333_NUM_BANDS {
            l[i] = (self.eq_l_db[i] as f32 * sgn).clamp(-12.0, 12.0);
            r[i] = (self.eq_r_db[i] as f32 * sgn).clamp(-12.0, 12.0);
        }
        (l, r)
    }

    fn pack10(v: &[f32; SEQ333_NUM_BANDS]) -> [[f32; 4]; 3] {
        [
            [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
            [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
            [fin0(v[8]), fin0(v[9]), 0.0, 0.0],
        ]
    }
}

impl DisplayController for VfdSeq333Controller {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdSeq333Uniform>() as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("seq333_phosphor_gain", PresetParamValue::Float(v)) => {
                    self.phosphor_gain = fin0(v).clamp(0.45, 1.65);
                }
                ("seq333_eq_overlay", PresetParamValue::Choice(i)) => {
                    self.display_mode = (i as u8).min(2);
                }
                ("seq333_dimmer", PresetParamValue::Choice(i)) => {
                    self.dimmer_idx = (i as u8).min(2);
                }
                ("phosphor_core", PresetParamValue::Float(v)) => {
                    self.phosphor_gain = (0.65 + fin0(v).clamp(0.0, 1.0) * 0.85).clamp(0.45, 1.65);
                }
                _ => {}
            }
        }
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.dsp_eq_active = !state.dsp_bypass;
        if !state.dsp_bypass {
            for i in 0..SEQ333_NUM_BANDS {
                self.dsp_eq_l_db[i] = fin0(state.graphic_eq_db[i]).clamp(-12.0, 12.0);
                self.dsp_eq_r_db[i] = fin0(state.graphic_eq_r_db[i]).clamp(-12.0, 12.0);
                if !self.panel_synced {
                    self.eq_l_db[i] = self.dsp_eq_l_db[i].round() as i8;
                    self.eq_r_db[i] = self.dsp_eq_r_db[i].round() as i8;
                }
            }
        }
    }

    fn sync_seq_333_panel(
        &mut self,
        eq_l_db: [i8; 10],
        eq_r_db: [i8; 10],
        input_sel: u8,
        mic_cal: bool,
        eq_routing: u8,
        character_rev: bool,
        eq_ch_mode: u8,
        active_mem: u8,
        selected_band: u8,
        display_mode: u8,
        dimmer_gain: f32,
        phosphor_gain: f32,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.eq_l_db = eq_l_db;
        self.eq_r_db = eq_r_db;
        self.input_sel = input_sel.min(2);
        self.mic_cal = mic_cal;
        self.eq_routing = eq_routing.min(2);
        self.character_rev = character_rev;
        self.eq_ch_mode = eq_ch_mode.min(2);
        self.active_mem = active_mem.min(7);
        self.selected_band = selected_band.min(9);
        self.display_mode = display_mode.min(2);
        self.dimmer_idx = if dimmer_gain < 0.60 { 2 } else if dimmer_gain < 0.85 { 1 } else { 0 };
        self.phosphor_gain = fin0(phosphor_gain).clamp(0.45, 1.65);
        self.is_bare = is_bare_viewport;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let dim = SEQ333_DIMMER_GAINS[self.dimmer_idx.min(2) as usize];
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.56],
            color_power: [0.24, 0.90, 0.86, (0.05 + 0.58 * self.audio.bounce_energy) * dim],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = width.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let h = height.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let key = InkCacheKey { out_w: w, out_h: h, ..self.current_ink_key() };
        if self.out_w == w && self.out_h == h && self.ink_key == Some(key) {
            return 0;
        }
        let mut delta = 0i64;
        if self.out_w != w || self.out_h != h {
            let old_b = self.out_bytes as i64;
            let (tex, view, new_b) = controller::create_display_target(device, "sonora_vfd_seq_333_out", w, h);
            self._tex = tex; self.view = view; self.out_w = w; self.out_h = h; self.out_bytes = new_b;
            delta += new_b as i64 - old_b;
        }
        self.geom = VfdSeq333Geometry::compute(w, h, self.is_bare);
        delta += self.rebuild_ink(device);
        self.bg = Self::make_bg(device, &self.bgl, &self.view, &self.uniform_buf, &self.top_bot_view, &self.ladder_view);
        delta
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
        self.stream_is_float = snap.stream_is_float;
        self.now_playing_utf8 = snap.now_playing_utf8;
        self.now_playing_len = snap.now_playing_len;

        if self.ink_dirty {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo { texture: &self.top_bot_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                &self.top_bot_cpu,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(self.top_bot_w), rows_per_image: Some(self.top_bot_h) },
                wgpu::Extent3d { width: self.top_bot_w, height: self.top_bot_h, depth_or_array_layers: 1 },
            );
            queue.write_texture(
                wgpu::TexelCopyTextureInfo { texture: &self.ladder_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                &self.ladder_cpu,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(self.ladder_w), rows_per_image: Some(self.ladder_h) },
                wgpu::Extent3d { width: self.ladder_w, height: self.ladder_h, depth_or_array_layers: 1 },
            );
            self.ink_dirty = false;
        }

        self.audio.step_audio(snap, dt_sec);
        let (eq_l_f, eq_r_f) = self.effective_curves_f32();
        let g = self.geom;
        let dim_g = SEQ333_DIMMER_GAINS[self.dimmer_idx.min(2) as usize];
        let u = VfdSeq333Uniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.top_strip_h as f32, g.bot_strip_h as f32],
            horiz_a: [g.left_grid_x0 as f32, g.left_grid_w as f32, g.ladder_x0 as f32, g.ladder_w as f32],
            horiz_b: [g.right_grid_x0 as f32, g.right_grid_w as f32, g.grid_y0 as f32, g.grid_h as f32],
            state_a: [g.header_rule_y as f32, dim_g, self.phosphor_gain, self.selected_band as f32],
            state_b: [self.display_mode as f32, self.eq_routing as f32, if self.character_rev { 1.0 } else { 0.0 }, self.eq_ch_mode as f32],
            tuning: [self.audio.silent_gate, self.audio.punch, if g.is_bare { 1.0 } else { 0.0 }, 0.0],
            char_badge_rect: g.char_badge_rect,
            levels_l: Self::pack10(&self.audio.levels_l),
            levels_r: Self::pack10(&self.audio.levels_r),
            peaks_l: Self::pack10(&self.audio.peaks_l),
            peaks_r: Self::pack10(&self.audio.peaks_r),
            eq_l_db: Self::pack10(&eq_l_f),
            eq_r_db: Self::pack10(&eq_r_f),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_seq_333_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("seq333_phosphor_gain".into(), self.phosphor_gain),
            ("seq333_eq_overlay".into(), self.display_mode as f32),
            ("seq333_dimmer".into(), SEQ333_DIMMER_GAINS[self.dimmer_idx.min(2) as usize]),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seq_333_geometry_vram_and_silence_lock_hold() {
        let g = VfdSeq333Geometry::compute(1907, 806, false);
        assert_eq!(g.left_grid_w, g.right_grid_w);
        assert_eq!(g.left_grid_w % 10, 0);
        assert_eq!(g.left_grid_x0 + g.left_grid_w, g.ladder_x0);
        assert_eq!(g.ladder_x0 + g.ladder_w, g.right_grid_x0);
        assert_eq!(g.hit_test_band_db(g.left_grid_x0 as f32 + 5.0, g.grid_y0 as f32 + 2.0), Some((false, 0, 12)));
        assert_eq!(g.hit_test_band_db(g.right_grid_x0 as f32 + g.right_grid_w as f32 - 5.0, g.grid_y0 as f32 + g.grid_h as f32 - 2.0), Some((true, 9, -12)));
        assert_eq!(std::mem::size_of::<VfdSeq333Uniform>() % 16, 0);

        let gb = VfdSeq333Geometry::compute(5120, 1440, true);
        let total = 5120_u64 * 1440 * 8 + 5120_u64 * (gb.top_strip_h + gb.bot_strip_h) as u64 + (gb.ladder_w as u64) * (gb.grid_h as u64) + std::mem::size_of::<VfdSeq333Uniform>() as u64;
        assert!(total <= crate::quality::MAX_PRESET_VRAM_BYTES, "5K Bare VRAM {total} > 64 MiB");

        let mut st = Seq333AudioState::default();
        let mut loud = AudioFrameSnapshot::default();
        for i in 0..512 { loud.pcm_lr[i] = [0.65, -0.25]; }
        for b in 0..31 { loud.iso31_l[b] = 0.72; loud.iso31_r[b] = 0.24; loud.percussive_energy_31[b] = 0.45; }
        loud.transient_punch = 0.8;
        for _ in 0..24 { st.step_audio(&loud, 1.0 / 60.0); }
        assert!(st.levels_l[3] > st.levels_r[3] + 0.10, "true stereo divergence expected");
        let silent = AudioFrameSnapshot::default();
        for _ in 0..45 { st.step_audio(&silent, 1.0 / 60.0); }
        assert!(st.levels_l.iter().chain(st.levels_r.iter()).all(|&v| v == 0.0));
        assert!(st.peaks_l.iter().chain(st.peaks_r.iter()).all(|&v| v == 0.0));
        assert_eq!((st.silent_gate, st.bounce_energy), (0.0, 0.0));
    }
}
