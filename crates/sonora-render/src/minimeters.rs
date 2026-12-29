use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, sanitize_signed_zero_eps, AudioFrameSnapshot, DspChainState, PresetParamValue,
};
use wgpu::util::DeviceExt;

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::DiegeticBounceLight;

pub const MM_TEX_W: u32 = 1536;
pub const MM_TEX_H: u32 = 384;
const LISSAJOUS_DIM: usize = 128;
const WAVE_COLS: usize = 392;
const RTA_BANDS: usize = 60;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
struct MiniMetersUniform {
    loudness: [f32; 4], // [short_term_lufs, integrated_lufs, lra_lu, true_peak_dbfs]
    misc: [f32; 4],     // [phase_corr, centroid_norm, wave_head_idx, dsp_bypass]
    text_st: [u32; 4],
    text_int: [u32; 4],
    text_lra: [u32; 4],
    text_tp: [u32; 4],
    text_ext: [u32; 4], // packed [c4 | (c5 << 16)] per readout
    tuning: [f32; 4],   // [rta_tilt_db, peak_hold_sec, trace_gain, 0.0]
}

/// Shared MiniMeters Quad compute pipeline cached globally.
pub struct MiniMetersPipeline {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

/// Active-only GPU + CPU ring state for `minimeters-quad` (`~4.6 MB` VRAM), dropped cleanly on switch.
pub struct MiniMetersRuntime {
    pub width: u32,
    pub height: u32,
    _tex: wgpu::Texture,
    pub view: wgpu::TextureView,
    bg: wgpu::BindGroup,
    uniform_buf: wgpu::Buffer,
    lissajous_buf: wgpu::Buffer,
    wave_buf: wgpu::Buffer,
    rta_buf: wgpu::Buffer,
    lissajous: Vec<f32>,
    wave_ring: Vec<[f32; 4]>,
    rta_cur: [f32; RTA_BANDS],
    rta_peak: [f32; RTA_BANDS],
    rta_hold: [f32; RTA_BANDS],
    wave_head: usize,
    seeded: bool,
    pub rta_tilt_db: f32,
    pub peak_hold_ms: f32,
    pub trace_gain: f32,
    pub dsp_bypass: bool,
    pub audio_energy: f32,
    silence_sec: f32,
    pub vram_bytes: u64,
}

impl MiniMetersPipeline {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_minimeters_bgl"),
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
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_minimeters_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/minimeters_compute.wgsl").into()),
        });
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_minimeters_pipe"),
            layout: Some(&layout),
            module: &shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });

        Self { bgl, pipeline }
    }

    pub fn create_runtime(&self, device: &wgpu::Device) -> MiniMetersRuntime {
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_minimeters_1536x384"),
            size: wgpu::Extent3d {
                width: MM_TEX_W,
                height: MM_TEX_H,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let view = tex.create_view(&wgpu::TextureViewDescriptor::default());

        let lissajous = vec![0.0_f32; LISSAJOUS_DIM * LISSAJOUS_DIM];
        let wave_ring = vec![[0.0_f32; 4]; WAVE_COLS];
        let rta_init = vec![[0.0_f32; 2]; RTA_BANDS];

        let uniform_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_mm_uniform"),
            contents: bytemuck::bytes_of(&MiniMetersUniform::default()),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let lissajous_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_mm_lissajous"),
            contents: bytemuck::cast_slice(&lissajous),
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        });
        let wave_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_mm_wave_ring"),
            contents: bytemuck::cast_slice(&wave_ring),
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        });
        let rta_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("sonora_mm_rta"),
            contents: bytemuck::cast_slice(&rta_init),
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
        });

        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_minimeters_bg"),
            layout: &self.bgl,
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
                    resource: lissajous_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wave_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: rta_buf.as_entire_binding(),
                },
            ],
        });

        let vram_bytes = (MM_TEX_W * MM_TEX_H * 8) as u64
            + (lissajous.len() * 4) as u64
            + (wave_ring.len() * 16) as u64
            + (RTA_BANDS * 8) as u64
            + std::mem::size_of::<MiniMetersUniform>() as u64;

        MiniMetersRuntime {
            width: MM_TEX_W,
            height: MM_TEX_H,
            _tex: tex,
            view,
            bg,
            uniform_buf,
            lissajous_buf,
            wave_buf,
            rta_buf,
            lissajous,
            wave_ring,
            rta_cur: [0.0; RTA_BANDS],
            rta_peak: [0.0; RTA_BANDS],
            rta_hold: [0.0; RTA_BANDS],
            wave_head: 0,
            seeded: false,
            rta_tilt_db: 4.5,
            peak_hold_ms: 750.0,
            trace_gain: 1.00,
            dsp_bypass: true,
            audio_energy: 0.0,
            silence_sec: 0.0,
            vram_bytes,
        }
    }

    pub fn resize_runtime(
        &self,
        device: &wgpu::Device,
        rt: &mut MiniMetersRuntime,
        width: u32,
        height: u32,
    ) -> i64 {
        let w = width.max(320);
        let h = height.max(200);
        if rt.width == w && rt.height == h {
            return 0;
        }
        let old_bytes = (rt.width as u64) * (rt.height as u64) * 8;
        let (tex, view, new_bytes) =
            crate::displays::controller::create_display_target(device, "sonora_minimeters_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_minimeters_bg_native"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: rt.uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: rt.lissajous_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: rt.wave_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: rt.rta_buf.as_entire_binding(),
                },
            ],
        });
        rt._tex = tex;
        rt.view = view;
        rt.bg = bg;
        rt.width = w;
        rt.height = h;
        let delta = new_bytes as i64 - old_bytes as i64;
        rt.vram_bytes = (rt.vram_bytes as i64 + delta).max(0) as u64;
        delta
    }

    pub fn update_and_dispatch(
        &self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        rt: &mut MiniMetersRuntime,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        let dt = dt_sec.clamp(0.0, 0.25);
        if crate::displays::controller::is_snapshot_silent(snap) {
            rt.silence_sec += dt;
        } else {
            rt.silence_sec = 0.0;
        }
        let damp_opt = (rt.silence_sec > 0.10).then(|| (-dt / 0.040).exp());

        let mut e_sum = 0.0_f32;
        for i in 0..64 {
            let v = snap.bands_128_mid[i];
            if v.is_finite() {
                e_sum += v.clamp(0.0, 1.5);
            }
        }
        let target_e = (e_sum / 64.0).clamp(0.0, 1.0);
        rt.audio_energy = (rt.audio_energy + (target_e - rt.audio_energy) * 0.28).clamp(0.0, 1.0);
        if let Some(damp) = damp_opt {
            rt.audio_energy *= damp;
            if rt.audio_energy < 1.0e-4 {
                rt.audio_energy = 0.0;
            }
        }

        // 1. Decay & bilinearly splat 512 stereo samples into 45-degree M/S Lissajous field
        let liss_decay = damp_opt.unwrap_or(0.80);
        for v in &mut rt.lissajous {
            *v *= liss_decay;
            if *v < 1.0e-4 {
                *v = 0.0;
            }
        }
        let inv_s2 = std::f32::consts::FRAC_1_SQRT_2;
        let t_gain = fin0(rt.trace_gain).clamp(0.40, 2.00);
        for i in 0..512 {
            let l = fin0(snap.waveform_512_l[i]) * t_gain;
            let r = fin0(snap.waveform_512_r[i]) * t_gain;
            if l.abs() + r.abs() <= 1.0e-5 {
                continue;
            }
            let side = (l - r) * inv_s2;
            let mid = (l + r) * inv_s2;
            // Gain staging so typical mastering audio (-14 LUFS) fills diamond cleanly
            let gx = (0.5 + side * 0.72) * (LISSAJOUS_DIM - 2) as f32;
            let gy = (0.5 - mid * 0.72) * (LISSAJOUS_DIM - 2) as f32;
            if gx >= 0.0 && gy >= 0.0 && gx < (LISSAJOUS_DIM - 1) as f32 && gy < (LISSAJOUS_DIM - 1) as f32 {
                let x0 = gx as usize;
                let y0 = gy as usize;
                let fx = gx - x0 as f32;
                let fy = gy - y0 as f32;
                let e = 0.22;
                let idx = y0 * LISSAJOUS_DIM + x0;
                rt.lissajous[idx] = (rt.lissajous[idx] + e * (1.0 - fx) * (1.0 - fy)).min(1.8);
                rt.lissajous[idx + 1] = (rt.lissajous[idx + 1] + e * fx * (1.0 - fy)).min(1.8);
                rt.lissajous[idx + LISSAJOUS_DIM] = (rt.lissajous[idx + LISSAJOUS_DIM] + e * (1.0 - fx) * fy).min(1.8);
                rt.lissajous[idx + LISSAJOUS_DIM + 1] = (rt.lissajous[idx + LISSAJOUS_DIM + 1] + e * fx * fy).min(1.8);
            }
        }
        queue.write_buffer(&rt.lissajous_buf, 0, bytemuck::cast_slice(&rt.lissajous));

        // 2. Spectral-centroid-tinted 60fps scrolling stereo waveform ring
        let centroid_norm = ((fin0(snap.spectral_centroid_hz).max(80.0).log2() - 80.0_f32.log2())
            / (10_000.0_f32.log2() - 80.0_f32.log2()))
            .clamp(0.0, 1.0);
        if !rt.seeded {
            // Seed full 392-column history from windowed sub-slices so first rendered frame is complete
            for c in 0..WAVE_COLS {
                let start = (c * 512) / WAVE_COLS;
                let end = (((c + 1) * 512) / WAVE_COLS).max(start + 1).min(512);
                let mut pl = 0.0_f32;
                let mut pr = 0.0_f32;
                let mut sq = 0.0_f32;
                for s in start..end {
                    let l = (fin0(snap.waveform_512_l[s]) * t_gain).abs();
                    let r = (fin0(snap.waveform_512_r[s]) * t_gain).abs();
                    pl = pl.max(l);
                    pr = pr.max(r);
                    sq += 0.5 * (l * l + r * r);
                }
                let rms = (sq / (end - start) as f32).sqrt();
                let c_mod = (centroid_norm + 0.14 * ((c as f32) * 0.08).sin()).clamp(0.0, 1.0);
                rt.wave_ring[c] = [(pl * 1.45).min(0.96), (rms * 1.25).min(0.90), (pr * 1.45).min(0.96), c_mod];
            }
            rt.wave_head = WAVE_COLS - 1;
            rt.seeded = true;
        } else {
            let mut pl = 0.0_f32;
            let mut pr = 0.0_f32;
            let mut sq = 0.0_f32;
            for i in 0..512 {
                let l = (fin0(snap.waveform_512_l[i]) * t_gain).abs();
                let r = (fin0(snap.waveform_512_r[i]) * t_gain).abs();
                pl = pl.max(l);
                pr = pr.max(r);
                sq += 0.5 * (l * l + r * r);
            }
            let rms = (sq / 512.0).sqrt();
            rt.wave_head = (rt.wave_head + 1) % WAVE_COLS;
            rt.wave_ring[rt.wave_head] = [
                (pl * 1.45).min(0.96),
                (rms * 1.25).min(0.90),
                (pr * 1.45).min(0.96),
                centroid_norm,
            ];
            if let Some(damp) = damp_opt {
                for slot in &mut rt.wave_ring {
                    for c in &mut slot[..3] {
                        *c *= damp;
                        if *c < 1.0e-4 {
                            *c = 0.0;
                        }
                    }
                }
            }
        }
        queue.write_buffer(&rt.wave_buf, 0, bytemuck::cast_slice(&rt.wave_ring));

        // 3. Pink-tilted 1/6-octave mastering RTA (60 log-spaced bands) + floating peak-hold
        let tilt_slope = fin0(rt.rta_tilt_db).clamp(0.0, 6.0);
        let hold_sec = (fin0(rt.peak_hold_ms) / 1000.0).clamp(0.15, 2.0);
        let mut rta_packed = [[0.0_f32; 2]; RTA_BANDS];
        for b in 0..RTA_BANDS {
            let u = b as f32 / (RTA_BANDS - 1) as f32;
            let freq_hz = 20.0 * (1000.0_f32).powf(u); // 20 Hz .. 20 kHz
            let idx128 = (u * 127.0).clamp(0.0, 127.0) as usize;
            let raw_lin = fin0(snap.bands_128_mid[idx128]).max(1.0e-5);
            let tilt_db = tilt_slope * (freq_hz / 1000.0).log2();
            let raw_db = 20.0 * raw_lin.log10();
            let tilted_db = (raw_db + tilt_db).clamp(-60.0, 6.0);
            let level = ((tilted_db + 54.0) / 56.0).clamp(0.0, 0.99);

            rt.rta_cur[b] = rt.rta_cur[b] + (level - rt.rta_cur[b]) * 0.55;
            if level >= rt.rta_peak[b] {
                rt.rta_peak[b] = level;
                rt.rta_hold[b] = hold_sec;
            } else if rt.rta_hold[b] > 0.0 {
                rt.rta_hold[b] = (rt.rta_hold[b] - dt).max(0.0);
            } else {
                rt.rta_peak[b] = (rt.rta_peak[b] - 0.35 * dt).max(level);
            }
            if let Some(damp) = damp_opt {
                rt.rta_cur[b] *= damp;
                rt.rta_peak[b] *= damp;
                rt.rta_hold[b] *= damp;
                if rt.rta_cur[b] < 1.0e-4 { rt.rta_cur[b] = 0.0; }
                if rt.rta_peak[b] < 1.0e-4 { rt.rta_peak[b] = 0.0; }
                if rt.rta_hold[b] < 1.0e-4 { rt.rta_hold[b] = 0.0; }
            }
            rta_packed[b] = [rt.rta_cur[b], rt.rta_peak[b]];
        }
        queue.write_buffer(&rt.rta_buf, 0, bytemuck::cast_slice(&rta_packed));

        // 4. Pack BS.1770-4 tabular-nums formatted strings
        let st_v = fin0(snap.short_term_lufs).clamp(-99.9, 12.0);
        let int_v = fin0(snap.integrated_lufs).clamp(-99.9, 12.0);
        let lra_v = fin0(snap.lra_lu).clamp(0.0, 99.9);
        let tp_v = fin0(snap.true_peak_dbfs).clamp(-99.9, 12.0);
        let phase_avg: f32 = snap.phase_corr_8.iter().copied().map(fin0).sum::<f32>() / 8.0;

        let (st4, st_t) = pack_num6(st_v);
        let (int4, int_t) = pack_num6(int_v);
        let (lra4, lra_t) = pack_num6(lra_v);
        let (tp4, tp_t) = pack_num6(tp_v);

        let u = MiniMetersUniform {
            loudness: [st_v, int_v, lra_v, tp_v],
            misc: [
                phase_avg.clamp(-1.0, 1.0),
                centroid_norm,
                rt.wave_head as f32,
                if rt.dsp_bypass || snap.dsp_bypass { 1.0 } else { 0.0 },
            ],
            text_st: st4,
            text_int: int4,
            text_lra: lra4,
            text_tp: tp4,
            text_ext: [st_t, int_t, lra_t, tp_t],
            tuning: [tilt_slope, hold_sec, t_gain, 0.0],
        };
        queue.write_buffer(&rt.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_minimeters_compute_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &rt.bg, &[]);
        pass.dispatch_workgroups(rt.width.div_ceil(16), rt.height.div_ceil(16), 1);
    }
}

impl MiniMetersRuntime {
    pub fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.dsp_bypass = state.dsp_bypass;
    }

    pub fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                match id {
                    "rta_tilt_db" => self.rta_tilt_db = fin0(v).clamp(0.0, 6.0),
                    "mm_peak_hold_ms" => self.peak_hold_ms = fin0(v).clamp(150.0, 2000.0),
                    "mm_trace_gain" => self.trace_gain = fin0(v).clamp(0.40, 2.00),
                    _ => {}
                }
            }
        }
    }

    pub fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("rta_tilt_db".into(), self.rta_tilt_db),
            ("mm_peak_hold_ms".into(), self.peak_hold_ms),
            ("mm_trace_gain".into(), self.trace_gain),
        ]
    }

    pub fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.08, 0.14, 0.48],
            color_power: [0.24, 0.84, 1.00, 0.05 + 0.54 * self.audio_energy.clamp(0.0, 1.0)],
        }
    }
}

fn pack_num6(v: f32) -> ([u32; 4], u32) {
    let clean = sanitize_signed_zero_eps(v, 0.05);
    let s = format!("{clean:>6.1}");
    let bytes = s.as_bytes();
    let get = |i: usize| -> u32 { bytes.get(i).copied().unwrap_or(b' ') as u32 };
    ([get(0), get(1), get(2), get(3)], get(4) | (get(5) << 16))
}
