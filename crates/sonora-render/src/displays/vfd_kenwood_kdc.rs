use std::f32::consts::TAU;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::faceplate_kenwood_kdc::{BMS_LABELS, ES_XOVER_LABELS, SRS_WOW_LABELS, SYS_Q_LABELS};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

pub const KDC_NUM_BANDS: usize = 24;
pub const KDC_WATERFALL_ROWS: usize = 6;
pub const KDC_SUB_BANDS: usize = 8;
const WATERFALL_SHIFT_SEC: f32 = 0.036;
const PEAK_HOLD_SEC: f32 = 0.62;
const PEAK_DECAY_PER_SEC: f32 = 0.58;
const ATTACK_RATE: f32 = 24.0;
const RELEASE_RATE: f32 = 6.0;

pub const KDC_BANDS_24_HZ: [f32; KDC_NUM_BANDS] = [
    25.0, 33.0, 44.0, 58.0, 77.0, 102.0, 135.0, 179.0, 237.0, 315.0, 417.0, 553.0,
    733.0, 972.0, 1288.0, 1708.0, 2265.0, 3003.0, 3981.0, 5279.0, 6999.0, 9280.0, 12_305.0, 18_500.0,
];
pub const KDC_SUB_8_HZ: [f32; KDC_SUB_BANDS] = [40.0, 80.0, 160.0, 315.0, 630.0, 1250.0, 3150.0, 10_000.0];

/// Exact integer-snapped dual-zone FL geometry for `Kenwood eXcelon KDC-X969`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct VfdKenwoodKdcGeometry {
    pub total_w: u32, pub total_h: u32, pub ink_w: u32, pub ink_h: u32, pub is_bare: bool,
    pub x_split: f32, pub top_h: f32, pub bot_h: f32,
    pub plot_x0: f32, pub plot_y0: f32, pub plot_w: f32, pub plot_h: f32,
    pub sub_x0: f32, pub sub_y0: f32, pub sub_w: f32, pub sub_h: f32,
}

impl VfdKenwoodKdcGeometry {
    pub fn compute(total_w: u32, total_h: u32, is_bare: bool) -> Self {
        let tw = total_w.clamp(128, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = total_h.clamp(64, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (wf, hf) = (tw as f32, th as f32);
        // Keep 5120x1440 BareSpectrum well below 64 MiB MAX_PRESET_VRAM_BYTES.
        let (ink_w, ink_h) = if (tw as u64) * (th as u64) <= 2_097_152 { (tw, th) } else { ((tw / 2).max(1), (th / 2).max(1)) };
        let x_split = (wf * 0.232).round().clamp(52.0, wf * 0.30);
        let top_h = (hf * 0.165).round().clamp(18.0, if is_bare { 72.0 } else { 36.0 });
        let bot_h = (hf * 0.165).round().clamp(18.0, if is_bare { 72.0 } else { 36.0 });
        let (plot_x0, plot_y0) = (x_split + 8.0, top_h + 3.0);
        let (plot_w, plot_h) = ((wf - plot_x0 - 8.0).max(64.0), (hf - top_h - bot_h - 6.0).max(28.0));
        let (sub_x0, sub_w, sub_y0) = (6.0, (x_split - 12.0).max(28.0), (hf * 0.50).round());
        let sub_h = (hf - sub_y0 - 6.0).max(18.0);
        Self { total_w: tw, total_h: th, ink_w, ink_h, is_bare, x_split, top_h, bot_h, plot_x0, plot_y0, plot_w, plot_h, sub_x0, sub_y0, sub_w, sub_h }
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdKenwoodKdcUniform {
    pub canvas: [f32; 4], pub plot_rect: [f32; 4], pub sub_rect: [f32; 4],
    pub bar_meta: [f32; 4], pub state_a: [f32; 4], pub dsp_a: [f32; 4],
    pub tone_db: [f32; 4], pub gauges: [f32; 4],
    pub sub_l_8: [[f32; 4]; 2], pub sub_r_8: [[f32; 4]; 2],
    pub levels_24: [[f32; 4]; 6], pub peaks_24: [[f32; 4]; 6], pub waterfall: [[f32; 4]; 36],
}
impl Default for VfdKenwoodKdcUniform { fn default() -> Self { Self::zeroed() } }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    ink_w: u32, ink_h: u32, is_bare: bool, disp_mode: u8, sys_q_preset: u8,
    user_q_active: bool, srs_wow_mode: u8, bms_boost_step: u8, es_xover_mode: u8,
    att_active: bool, vol_step: u8, stream_hash: u64,
}

fn fnv1a_stream(sr: u32, bits: u8, is_float: bool, title: &[u8]) -> u64 {
    let mut h = 0xcbf2_9ce4_8422_2325_u64;
    let mut p = |b: u8| { h ^= b as u64; h = h.wrapping_mul(0x0000_0100_0000_01b3); };
    for b in sr.to_le_bytes() { p(b); }
    p(bits); p(u8::from(is_float));
    for &b in title { p(b); }
    h
}

fn create_r8_tex(device: &wgpu::Device, label: &str, w: u32, h: u32) -> (wgpu::Texture, wgpu::TextureView, u64) {
    let (tw, th) = (w.max(1), h.max(1));
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label), size: wgpu::Extent3d { width: tw, height: th, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::R8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view, (tw as u64) * (th as u64))
}

#[inline]
fn sample_band_fallback(spec_512: &[f32; 512], fc: f32) -> f32 {
    let ls = 1000.0_f32.ln();
    let b0 = ((((fc * 0.84).max(20.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).floor() as usize;
    let b1 = ((((fc * 1.19).min(20_000.0) / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).ceil() as usize;
    let (mut pk, mut sum, mut n) = (0.0_f32, 0.0_f32, 0usize);
    for v in &spec_512[b0.min(511)..=b1.min(511)] {
        let fv = fin0(*v).max(0.0);
        pk = pk.max(fv); sum += fv; n += 1;
    }
    (pk * 0.65 + (sum / n.max(1) as f32) * 0.35).clamp(0.0, 1.0)
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::FlCarKenwoodKdcX969`.
pub struct VfdKenwoodKdcProvider { bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline }

impl VfdKenwoodKdcProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_kdcx969_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0, visibility: vis, count: None,
                    ty: wgpu::BindingType::StorageTexture { access: wgpu::StorageTextureAccess::WriteOnly, format: wgpu::TextureFormat::Rgba16Float, view_dimension: wgpu::TextureViewDimension::D2 },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1, visibility: vis, count: None,
                    ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2, visibility: vis, count: None,
                    ty: wgpu::BindingType::Texture { sample_type: wgpu::TextureSampleType::Float { filterable: false }, view_dimension: wgpu::TextureViewDimension::D2, multisampled: false },
                },
            ],
        });
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let full_src = format!("{GROUP0_WGSL_HEADER}\n{}", include_str!("../shaders/vfd_kenwood_kdc.wgsl"));
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_kenwood_kdc_wgsl"), source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages { eprintln!("[WGSL vfd_kenwood_kdc] {:?} at {:?}: {}", m.message_type, m.location, m.message); }
            panic!("WGSL validation failed for vfd_kenwood_kdc: {err}");
        }
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_kdcx969_pipeline"), layout: Some(&layout),
            module: &shader, entry_point: Some("main"), compilation_options: Default::default(), cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdKenwoodKdcProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool { kind == HardwareDisplayKind::FlCarKenwoodKdcX969 }
    fn create_controller(&self, device: &wgpu::Device, _q: &wgpu::Queue, _a: &AudioGroup0Resources, _k: HardwareDisplayKind) -> Box<dyn DisplayController> {
        Box::new(KenwoodKdcVfdDisplay::new(device, self.bgl.clone(), self.pipeline.clone()))
    }
}

/// Pure CPU audio/waterfall state kept zero-allocation and strictly silence-locked for Gate C.
#[derive(Clone, Copy, Debug)]
pub struct KdcAudioState {
    pub waterfall_rows: [[f32; KDC_NUM_BANDS]; KDC_WATERFALL_ROWS],
    pub waterfall_acc_sec: f32,
    pub levels_24: [f32; KDC_NUM_BANDS],
    pub peaks_24: [f32; KDC_NUM_BANDS],
    pub timers_24: [f32; KDC_NUM_BANDS],
    pub sub_l_8: [f32; KDC_SUB_BANDS],
    pub sub_r_8: [f32; KDC_SUB_BANDS],
    pub gauge_bass_bar: f32,
    pub gauge_lat_g: f32,
    pub ripple_phase: f32,
    pub silent_gate: f32,
    pub bounce_energy: f32,
    pub punch: f32,
}

impl Default for KdcAudioState {
    fn default() -> Self {
        Self {
            waterfall_rows: [[0.0; KDC_NUM_BANDS]; KDC_WATERFALL_ROWS], waterfall_acc_sec: 0.0,
            levels_24: [0.0; KDC_NUM_BANDS], peaks_24: [0.0; KDC_NUM_BANDS], timers_24: [0.0; KDC_NUM_BANDS],
            sub_l_8: [0.0; KDC_SUB_BANDS], sub_r_8: [0.0; KDC_SUB_BANDS],
            gauge_bass_bar: 0.0, gauge_lat_g: 0.0, ripple_phase: 0.0,
            silent_gate: 0.0, bounce_energy: 0.0, punch: 0.0,
        }
    }
}

impl KdcAudioState {
    pub fn step_audio(&mut self, snap: &AudioFrameSnapshot, dt_sec: f32) {
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        let (mut sq_l, mut sq_r, mut pk_pcm) = (0.0_f32, 0.0_f32, 0.0_f32);
        for i in 0..512 {
            let l = fin0(snap.pcm_lr[i][0]).abs().max(fin0(snap.waveform_512_l[i]).abs());
            let r = fin0(snap.pcm_lr[i][1]).abs().max(fin0(snap.waveform_512_r[i]).abs());
            sq_l += l * l; sq_r += r * r; pk_pcm = pk_pcm.max(l.max(r));
        }
        let mut iso_sq = 0.0_f32;
        for b in 0..31 {
            let v = fin0(snap.iso31_mid[b]).max(fin0(snap.iso31_l[b])).max(fin0(snap.iso31_r[b])).max(0.0);
            iso_sq += v * v;
        }
        let rms_lin = if controller::is_snapshot_silent(snap) && pk_pcm <= 5.0e-4 {
            0.0
        } else {
            ((sq_l + sq_r) / 1024.0).sqrt().max((iso_sq / 31.0).sqrt())
        };

        if rms_lin > 1.5e-4 {
            let atk = 1.0 - (-dt * ATTACK_RATE).exp();
            let rel = 1.0 - (-dt * RELEASE_RATE).exp();
            let has_iso = controller::snapshot_has_iso31(snap);
            let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
            self.punch = punch;
            self.ripple_phase = (self.ripple_phase + dt * 2.6).rem_euclid(TAU);

            let mut sum_e = 0.0_f32;
            for (bi, &fc) in KDC_BANDS_24_HZ.iter().enumerate() {
                let tgt = if has_iso {
                    let lin = controller::sample_iso31_lin_log(&snap.iso31_mid, fc).max(
                        0.5 * (controller::sample_iso31_lin_log(&snap.iso31_l, fc) + controller::sample_iso31_lin_log(&snap.iso31_r, fc)),
                    );
                    if lin <= 1.0e-5 { 0.0 } else {
                        let perc = controller::sample_iso31_lin_log(&snap.percussive_energy_31, fc);
                        (controller::iso31_lin_to_rta01(lin) * (0.94 + 0.14 * bi as f32 / (KDC_NUM_BANDS - 1) as f32)
                            + 0.10 * controller::iso31_lin_to_rta01(perc) * punch).clamp(0.0, 1.0)
                    }
                } else { sample_band_fallback(&snap.bands_512_mid, fc) };
                let cur = self.levels_24[bi];
                let nv = (cur + (tgt - cur) * if tgt >= cur { atk } else { rel }).clamp(0.0, 1.0);
                self.levels_24[bi] = nv;
                if nv >= self.peaks_24[bi] { self.peaks_24[bi] = nv; self.timers_24[bi] = PEAK_HOLD_SEC; }
                else if self.timers_24[bi] > 0.0 { self.timers_24[bi] = (self.timers_24[bi] - dt).max(0.0); }
                else { self.peaks_24[bi] = (self.peaks_24[bi] - PEAK_DECAY_PER_SEC * dt).max(nv); }
                sum_e += nv;
            }
            let mut diff_sum = 0.0_f32;
            for (si, &fc) in KDC_SUB_8_HZ.iter().enumerate() {
                let (tl, tr) = if has_iso {
                    (controller::iso31_lin_to_rta01(controller::sample_iso31_lin_log(&snap.iso31_l, fc)),
                     controller::iso31_lin_to_rta01(controller::sample_iso31_lin_log(&snap.iso31_r, fc)))
                } else {
                    (sample_band_fallback(&snap.bands_512_l, fc), sample_band_fallback(&snap.bands_512_r, fc))
                };
                self.sub_l_8[si] += (tl - self.sub_l_8[si]) * if tl >= self.sub_l_8[si] { atk } else { rel };
                self.sub_r_8[si] += (tr - self.sub_r_8[si]) * if tr >= self.sub_r_8[si] { atk } else { rel };
                diff_sum += (tl - tr).abs();
            }
            let bass_avg = self.levels_24[0..7].iter().sum::<f32>() / 7.0;
            let mid_hi_avg = self.levels_24[10..20].iter().sum::<f32>() / 10.0;
            self.gauge_bass_bar += ((bass_avg * 1.32 + punch * 0.36).clamp(0.0, 1.60) - self.gauge_bass_bar) * atk;
            self.gauge_lat_g += ((mid_hi_avg * 0.78 + (diff_sum / KDC_SUB_BANDS as f32) * 0.95 + punch * 0.25).clamp(0.0, 1.20) - self.gauge_lat_g) * atk;

            self.waterfall_acc_sec += dt;
            if self.waterfall_acc_sec >= WATERFALL_SHIFT_SEC {
                self.waterfall_acc_sec = 0.0;
                for r in (1..KDC_WATERFALL_ROWS).rev() { self.waterfall_rows[r] = self.waterfall_rows[r - 1]; }
            }
            self.waterfall_rows[0] = self.levels_24;
            self.silent_gate += (1.0 - self.silent_gate) * 0.55;
            self.bounce_energy += ((sum_e / KDC_NUM_BANDS as f32).clamp(0.0, 1.0) - self.bounce_energy) * 0.28;
        } else {
            // CRITICAL Gate C Silence Lock: monotonic exp(-dt * 30.0) decay snapping < 1e-4 to exact 0.0.
            let damp = (-dt * 30.0).exp();
            let decay_val = |v: &mut f32| { *v *= damp; if !v.is_finite() || *v < 1.0e-4 { *v = 0.0; } };
            for row in &mut self.waterfall_rows { for cell in row { decay_val(cell); } }
            for arr in [&mut self.levels_24, &mut self.peaks_24, &mut self.timers_24] { for v in arr { decay_val(v); } }
            for arr in [&mut self.sub_l_8, &mut self.sub_r_8] { for v in arr { decay_val(v); } }
            for v in [&mut self.gauge_bass_bar, &mut self.gauge_lat_g, &mut self.silent_gate, &mut self.bounce_energy, &mut self.punch] { decay_val(v); }
            self.waterfall_acc_sec = 0.0;
        }
    }
}

/// Active-only Dual-Zone 64-Color Fine-Dot FL Display Controller for `car-kenwood-kdc`.
pub struct KenwoodKdcVfdDisplay {
    bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline, uniform_buf: wgpu::Buffer,
    _tex: wgpu::Texture, view: wgpu::TextureView, bg: wgpu::BindGroup,
    out_w: u32, out_h: u32, out_bytes: u64,
    ink_tex: wgpu::Texture, ink_view: wgpu::TextureView, ink_w: u32, ink_h: u32,
    ink_cpu: Vec<u8>, ink_bytes: u64, ink_key: Option<InkCacheKey>, ink_dirty: bool,
    geom: VfdKenwoodKdcGeometry,
    pub audio: KdcAudioState,
    disp_mode: u8, illum_mode: u8, att_active: bool, dimmer_on: bool,
    sys_q_preset: u8, user_q_active: bool, effective_tone_db: [f32; 3],
    srs_wow_mode: u8, bms_boost_step: u8, es_xover_mode: u8, vol_step: u8,
    is_bare: bool, phosphor_core: f32,
    stream_sr_hz: u32, stream_bits: u8, stream_is_float: bool,
    now_playing_utf8: [u8; 64], now_playing_len: u8,
}
pub type VfdKenwoodKdcController = KenwoodKdcVfdDisplay;

impl KenwoodKdcVfdDisplay {
    fn make_bg(device: &wgpu::Device, bgl: &wgpu::BindGroupLayout, view: &wgpu::TextureView, ubo: &wgpu::Buffer, ink: &wgpu::TextureView) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_kdcx969_bg"), layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(view) },
                wgpu::BindGroupEntry { binding: 1, resource: ubo.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(ink) },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (760, 185);
        let (tex, view, out_bytes) = controller::create_display_target(device, "sonora_vfd_kdcx969_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_kdcx969_uniform"),
            size: std::mem::size_of::<VfdKenwoodKdcUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let geom = VfdKenwoodKdcGeometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) = create_r8_tex(device, "sonora_vfd_kdcx969_ink_r8", geom.ink_w, geom.ink_h);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &ink_view);
        let mut this = Self {
            bgl, pipeline, uniform_buf, _tex: tex, view, bg,
            out_w: init_w, out_h: init_h, out_bytes,
            ink_tex, ink_view, ink_w: geom.ink_w, ink_h: geom.ink_h,
            ink_cpu: Vec::new(), ink_bytes, ink_key: None, ink_dirty: false, geom,
            audio: KdcAudioState::default(),
            disp_mode: 0, illum_mode: 0, att_active: false, dimmer_on: false,
            sys_q_preset: 0, user_q_active: false, effective_tone_db: [0.0; 3],
            srs_wow_mode: 0, bms_boost_step: 0, es_xover_mode: 0, vol_step: 26,
            is_bare: false, phosphor_core: 0.45,
            stream_sr_hz: 48_000, stream_bits: 24, stream_is_float: false,
            now_playing_utf8: [0; 64], now_playing_len: 0,
        };
        this.rasterize_ink();
        this
    }

    fn current_ink_key(&self) -> InkCacheKey {
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        InkCacheKey {
            ink_w: self.geom.ink_w, ink_h: self.geom.ink_h, is_bare: self.geom.is_bare,
            disp_mode: self.disp_mode, sys_q_preset: self.sys_q_preset, user_q_active: self.user_q_active,
            srs_wow_mode: self.srs_wow_mode, bms_boost_step: self.bms_boost_step, es_xover_mode: self.es_xover_mode,
            att_active: self.att_active, vol_step: self.vol_step,
            stream_hash: fnv1a_stream(self.stream_sr_hz, self.stream_bits, self.stream_is_float, &self.now_playing_utf8[..n]),
        }
    }

    fn rasterize_ink(&mut self) {
        let g = self.geom;
        let (bw, bh) = (g.ink_w as usize, g.ink_h as usize);
        let (sx, sy) = (g.ink_w as f32 / g.total_w as f32, g.ink_h as f32 / g.total_h as f32);
        self.ink_cpu.resize(bw * bh, 0);
        self.ink_cpu.fill(0);
        let mut c = DeckSilkscreenCanvas::new(&mut self.ink_cpu, bw, bh, shared_sans_bold());
        let (fs_sm, fs_md, fs_bot) = ((g.top_h * 0.30 * sy).clamp(6.0, 22.0), (g.top_h * 0.37 * sy).clamp(6.5, 26.0), (g.bot_h * 0.36 * sy).clamp(6.5, 24.0));

        // Left 1/4 status badges
        let (lcx, lw) = (g.x_split * 0.5 * sx, (g.x_split - 12.0).max(28.0) * sx);
        let srs_txt = format!("SRS:{}", SRS_WOW_LABELS[self.srs_wow_mode.min(2) as usize]);
        let bms_txt = format!("BMS:{}", BMS_LABELS[self.bms_boost_step.min(3) as usize]);
        for (txt, fy) in [("QUAD 1-BIT", 0.09), ("5V PRE", 0.19), (&srs_txt, 0.29), (&bms_txt, 0.39), (if self.att_active { "ATT -20dB" } else { "ATT OFF" }, 0.475)] {
            c.draw_text(txt, lcx, g.total_h as f32 * fy * sy, fs_sm, 0.15, SilkAlign::Center, Some(lw));
        }

        // Right 3/4 Top Telemetry Ribbon (GSMTC + WASAPI rate/bits + VOL + Q-EX)
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        let track = std::str::from_utf8(&self.now_playing_utf8[..n]).ok().map(str::trim).filter(|s| !s.is_empty())
            .map(|s| s.chars().take(28).collect::<String>()).unwrap_or_else(|| "EXCELON // 3D MASK D.S.P.".to_string());
        let sr = if self.stream_sr_hz >= 8_000 { self.stream_sr_hz } else { 48_000 };
        let bits = if self.stream_bits > 0 { self.stream_bits } else { 24 };
        let fmt_str = if self.stream_is_float { format!("{:.1}kHz 32F", sr as f64 / 1000.0) } else { format!("{:.1}kHz {bits}-BIT", sr as f64 / 1000.0) };
        let q_lbl = if self.user_q_active { "USER" } else { SYS_Q_LABELS[self.sys_q_preset.min(5) as usize] };
        let vol_lbl = if self.att_active { format!("ATT {:02}", self.vol_step) } else { format!("VOL {:02}", self.vol_step) };
        let main_w = (g.total_w as f32 - g.x_split).max(80.0);
        let top_cy = g.top_h * 0.50 * sy;
        c.draw_text(&track, (g.x_split + 8.0) * sx, top_cy, fs_md, 0.16, SilkAlign::Left, Some(main_w * 0.48 * sx));
        c.draw_text(&format!("{fmt_str}  \u{00b7}  {vol_lbl}  \u{00b7}  Q:{q_lbl}"), (g.total_w as f32 - 8.0) * sx, top_cy, fs_md * 0.88, 0.14, SilkAlign::Right, Some(main_w * 0.48 * sx));

        // Right 3/4 Bottom Soft-Key Function Bar aligned above physical keys 2..6
        let (bot_cy, pw) = ((g.total_h as f32 - g.bot_h * 0.50) * sy, main_w / 5.0);
        for (i, lbl) in ["G-MODE", "Q-EX", "SRS WOW", "B.M.S.", "SYS E's+"].iter().enumerate() {
            c.draw_text(lbl, (g.x_split + (i as f32 + 0.5) * pw) * sx, bot_cy, fs_bot, 0.14, SilkAlign::Center, Some((pw - 8.0).max(20.0) * sx));
        }

        if self.disp_mode == 1 {
            let gy_lbl = (g.plot_y0 + g.plot_h - 6.0) * sy;
            c.draw_text("BASS DRIVE (BAR)", (g.plot_x0 + g.plot_w * 0.25) * sx, gy_lbl, fs_sm, 0.12, SilkAlign::Center, Some(g.plot_w * 0.42 * sx));
            c.draw_text("STEREO LAT (G)", (g.plot_x0 + g.plot_w * 0.75) * sx, gy_lbl, fs_sm, 0.12, SilkAlign::Center, Some(g.plot_w * 0.42 * sx));
        } else if self.disp_mode == 3 {
            c.draw_text(&format!("E's+: {}", ES_XOVER_LABELS[self.es_xover_mode.min(2) as usize]), (g.plot_x0 + g.plot_w - 4.0) * sx, (g.plot_y0 + 8.0) * sy, fs_sm, 0.12, SilkAlign::Right, Some(g.plot_w * 0.35 * sx));
            for (u, lbl) in [(0.08, "32"), (0.20, "80"), (0.56, "1k"), (0.85, "12.5k")] {
                c.draw_text(lbl, (g.plot_x0 + g.plot_w * u) * sx, (g.plot_y0 + g.plot_h - 6.0) * sy, fs_sm * 0.9, 0.10, SilkAlign::Center, Some(40.0 * sx));
            }
        }
        self.ink_key = Some(self.current_ink_key());
        self.ink_dirty = true;
    }

    fn pack_8(v: &[f32; KDC_SUB_BANDS]) -> [[f32; 4]; 2] {
        [[fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])], [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])]]
    }
    fn pack_24(v: &[f32; KDC_NUM_BANDS]) -> [[f32; 4]; 6] {
        let mut out = [[0.0_f32; 4]; 6];
        for i in 0..6 { let b = i * 4; out[i] = [fin0(v[b]), fin0(v[b + 1]), fin0(v[b + 2]), fin0(v[b + 3])]; }
        out
    }
    fn rebuild_bg(&mut self, device: &wgpu::Device) {
        self.bg = Self::make_bg(device, &self.bgl, &self.view, &self.uniform_buf, &self.ink_view);
    }
    fn rebuild_ink(&mut self, device: &wgpu::Device, geom: VfdKenwoodKdcGeometry) -> i64 {
        let old_b = self.ink_bytes as i64;
        if self.ink_w != geom.ink_w || self.ink_h != geom.ink_h {
            let (tex, view, bytes) = create_r8_tex(device, "sonora_vfd_kdcx969_ink_r8", geom.ink_w, geom.ink_h);
            self.ink_tex = tex; self.ink_view = view; self.ink_w = geom.ink_w; self.ink_h = geom.ink_h;
            self.ink_bytes = bytes; self.ink_key = None;
        }
        self.geom = geom; self.rasterize_ink();
        self.ink_bytes as i64 - old_b
    }
}

impl DisplayController for KenwoodKdcVfdDisplay {
    fn display_view(&self) -> &wgpu::TextureView { &self.view }
    fn active_vram_bytes(&self) -> u64 { self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdKenwoodKdcUniform>() as u64 }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params { if let ("phosphor_core", PresetParamValue::Float(v)) = (id, val) { self.phosphor_core = fin0(v).clamp(0.0, 1.0); } }
    }
    fn set_master_volume_norm(&mut self, norm: f32) { self.vol_step = (fin0(norm).clamp(0.0, 1.0) * 35.0).round() as u8; }

    fn sync_kenwood_kdc_panel(
        &mut self, disp_mode: u8, illum_mode: u8, att_active: bool, dimmer_on: bool,
        sys_q_preset: u8, user_q_active: bool, effective_tone_db: [f32; 3],
        srs_wow_mode: u8, bms_boost_step: u8, es_xover_mode: u8, vol_step: u8, is_bare_viewport: bool,
    ) {
        self.disp_mode = disp_mode.min(3); self.illum_mode = illum_mode.min(1);
        self.att_active = att_active; self.dimmer_on = dimmer_on;
        self.sys_q_preset = sys_q_preset.min(5); self.user_q_active = user_q_active;
        self.effective_tone_db = effective_tone_db; self.srs_wow_mode = srs_wow_mode.min(2);
        self.bms_boost_step = bms_boost_step.min(3); self.es_xover_mode = es_xover_mode.min(2);
        self.vol_step = vol_step.min(35); self.is_bare = is_bare_viewport;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, -0.02, 0.16, 0.50],
            color_power: [0.28, 0.78, 0.86, (0.04 + 0.52 * self.audio.bounce_energy.clamp(0.0, 1.0)) * if self.dimmer_on { 0.62 } else { 1.0 }],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let (tw, th) = (width.clamp(128, crate::quality::MAX_RENDER_WIDTH_PX), height.clamp(64, crate::quality::MAX_RENDER_HEIGHT_PX));
        let new_geom = VfdKenwoodKdcGeometry::compute(tw, th, self.is_bare);
        if self.out_w == tw && self.out_h == th && self.geom == new_geom { return 0; }
        let mut delta = 0i64;
        if self.out_w != tw || self.out_h != th {
            let old_b = self.out_bytes as i64;
            let (tex, view, bytes) = controller::create_display_target(device, "sonora_vfd_kdcx969_out", tw, th);
            self._tex = tex; self.view = view; self.out_w = tw; self.out_h = th; self.out_bytes = bytes;
            delta += bytes as i64 - old_b;
        }
        delta += self.rebuild_ink(device, new_geom);
        self.rebuild_bg(device);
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
        self.now_playing_utf8 = snap.now_playing_utf8;
        self.now_playing_len = snap.now_playing_len;
        if self.ink_key != Some(self.current_ink_key()) { self.rasterize_ink(); }
        if self.ink_dirty {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo { texture: &self.ink_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                &self.ink_cpu,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(self.ink_w), rows_per_image: Some(self.ink_h) },
                wgpu::Extent3d { width: self.ink_w, height: self.ink_h, depth_or_array_layers: 1 },
            );
            self.ink_dirty = false;
        }
        self.audio.step_audio(snap, dt_sec);
        let mut waterfall = [[0.0_f32; 4]; 36];
        for r in 0..KDC_WATERFALL_ROWS { waterfall[r * 6..r * 6 + 6].copy_from_slice(&Self::pack_24(&self.audio.waterfall_rows[r])); }
        let g = self.geom;
        let u = VfdKenwoodKdcUniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.x_split, g.top_h],
            plot_rect: [g.plot_x0, g.plot_y0, g.plot_w, g.plot_h],
            sub_rect: [g.sub_x0, g.sub_y0, g.sub_w, g.sub_h],
            bar_meta: [g.bot_h, if self.dimmer_on { 0.62 } else { 1.0 }, self.phosphor_core, self.audio.ripple_phase],
            state_a: [self.disp_mode as f32, self.illum_mode as f32, if self.att_active { 1.0 } else { 0.0 }, self.audio.silent_gate],
            dsp_a: [self.sys_q_preset as f32, self.srs_wow_mode as f32, self.bms_boost_step as f32, self.es_xover_mode as f32],
            tone_db: [fin0(self.effective_tone_db[0]), fin0(self.effective_tone_db[1]), fin0(self.effective_tone_db[2]), self.audio.punch * self.audio.silent_gate],
            gauges: [self.audio.gauge_bass_bar, self.audio.gauge_lat_g, if self.user_q_active { 1.0 } else { 0.0 }, 0.0],
            sub_l_8: Self::pack_8(&self.audio.sub_l_8), sub_r_8: Self::pack_8(&self.audio.sub_r_8),
            levels_24: Self::pack_24(&self.audio.levels_24), peaks_24: Self::pack_24(&self.audio.peaks_24), waterfall,
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor { label: Some("sonora_vfd_kdcx969_pass"), timestamp_writes: None });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![("disp_mode".into(), self.disp_mode as f32), ("illum_mode".into(), self.illum_mode as f32),
             ("att_active".into(), if self.att_active { 1.0 } else { 0.0 }), ("dimmer_on".into(), if self.dimmer_on { 1.0 } else { 0.0 }),
             ("phosphor_core".into(), self.phosphor_core)]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waterfall_and_gauges_decay_strictly_to_exact_zero_in_silence() {
        let mut st = KdcAudioState::default();
        let mut loud = AudioFrameSnapshot::default();
        for i in 0..512 { loud.pcm_lr[i] = [0.65, -0.45]; loud.waveform_512_l[i] = 0.65; loud.waveform_512_r[i] = -0.45; }
        for b in 0..31 { loud.iso31_mid[b] = 0.60; loud.iso31_l[b] = 0.72; loud.iso31_r[b] = 0.42; loud.percussive_energy_31[b] = 0.50; }
        loud.transient_punch = 0.85;
        for _ in 0..30 { st.step_audio(&loud, 1.0 / 60.0); }
        assert!(st.waterfall_rows[0][2] > 0.25 && st.waterfall_rows[5][2] > 0.10);
        assert!(st.gauge_bass_bar > 0.2 && st.gauge_lat_g > 0.1);
        let silent = AudioFrameSnapshot::default();
        for _ in 0..45 { st.step_audio(&silent, 1.0 / 60.0); }
        for r in 0..KDC_WATERFALL_ROWS {
            for c in 0..KDC_NUM_BANDS { assert_eq!(st.waterfall_rows[r][c], 0.0, "wf[{r}][{c}]"); }
        }
        assert!(st.levels_24.iter().all(|&v| v == 0.0) && st.peaks_24.iter().all(|&v| v == 0.0));
        assert!(st.sub_l_8.iter().all(|&v| v == 0.0) && st.sub_r_8.iter().all(|&v| v == 0.0));
        assert_eq!((st.gauge_bass_bar, st.gauge_lat_g, st.silent_gate), (0.0, 0.0, 0.0));
        assert_eq!(std::mem::size_of::<VfdKenwoodKdcUniform>() % 16, 0);
    }

    #[test]
    fn vram_stays_below_64mib_at_5k_bare_spectrum() {
        let g = VfdKenwoodKdcGeometry::compute(5120, 1440, true);
        let total = (g.total_w as u64) * (g.total_h as u64) * 8 + (g.ink_w as u64) * (g.ink_h as u64) + std::mem::size_of::<VfdKenwoodKdcUniform>() as u64;
        assert!(total <= crate::MAX_PRESET_VRAM_BYTES, "5K VRAM {total} > 64 MiB");
    }
}
