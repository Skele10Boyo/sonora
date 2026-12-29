use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
    SoundfieldVenue,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{
    DiegeticBounceLight, DisplayController, DisplayProvider, BEZEL_SAFE_INSET_PX,
};
use crate::glb_scene::GlbScene;

pub const W15_STEMS_W: u32 = 1536;
pub const W15_STEMS_H: u32 = 512;
pub const W15_WATERFALL_W: u32 = 1536;
pub const W15_WATERFALL_H: u32 = 512;
pub const W15_OVERTONES_W: u32 = 1280;
pub const W15_OVERTONES_H: u32 = 512;
pub const W15_ISO226_W: u32 = 1280;
pub const W15_ISO226_H: u32 = 512;
pub const W15_TRANSIENT_W: u32 = 1280;
pub const W15_TRANSIENT_H: u32 = 512;

const MAX_BUF_VEC4: usize = 576; // 512 (32x64 waterfall mesh) + 64 (baseline RTA) = 9,216 bytes
const BANDS_64: usize = 64;
const WF_SLICES: usize = 32;
const HIST_LEN: usize = 48;
const FINE_BINS: usize = 256;
const HARM_COUNT: usize = 16;
const SPECTRAL_TILT_DB_PER_OCT: f32 = 1.75; // Wave 12+ moderate 1.6-1.9 dB/oct standard

const PITCH_NAMES: [&str; 12] = [
    "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
];

// Standard ISO 226 equal-loudness third-octave table (29 bands: 20 Hz .. 12.5 kHz)
// extended smoothly with upper-air ear-canal rolloff for 16 kHz and 20 kHz.
const ISO226_FREQS: [f32; 31] = [
    20.0, 25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0, 160.0, 200.0, 250.0, 315.0, 400.0,
    500.0, 630.0, 800.0, 1000.0, 1250.0, 1600.0, 2000.0, 2500.0, 3150.0, 4000.0, 5000.0, 6300.0,
    8000.0, 10000.0, 12500.0, 16000.0, 20000.0,
];
const ISO226_AF: [f32; 31] = [
    0.635, 0.602, 0.569, 0.537, 0.509, 0.482, 0.456, 0.433, 0.412, 0.391, 0.373, 0.357, 0.343,
    0.330, 0.320, 0.311, 0.303, 0.300, 0.295, 0.292, 0.290, 0.290, 0.289, 0.289, 0.289, 0.293,
    0.303, 0.323, 0.354, 0.390, 0.425,
];
const ISO226_LU: [f32; 31] = [
    -31.5, -27.2, -23.1, -19.3, -16.1, -13.1, -10.4, -8.0, -6.0, -4.2, -2.7, -1.5, -0.6, 0.0, 0.3,
    0.4, 0.3, 0.0, -2.7, -4.1, -1.0, 1.7, 2.5, 1.2, -2.1, -7.1, -11.2, -10.7, -3.1, -8.5, -14.0,
];
const ISO226_TF: [f32; 31] = [
    78.1, 68.7, 59.5, 51.1, 44.0, 37.5, 31.5, 26.5, 22.1, 17.9, 14.4, 11.4, 8.6, 6.2, 4.4, 3.0,
    2.2, 2.4, 3.5, 1.7, -1.3, -4.2, -6.0, -5.4, -1.5, 6.0, 12.6, 13.9, 12.3, 18.0, 26.0,
];

fn iso226_spl_for_phon(freq_hz: f32, phon: f32) -> f32 {
    let f = freq_hz.clamp(20.0, 20_000.0);
    let ln = phon.clamp(0.0, 100.0);
    let log_f = f.log10();
    let mut idx = 0usize;
    for i in 0..ISO226_FREQS.len() - 1 {
        if f >= ISO226_FREQS[i] {
            idx = i;
        }
    }
    let idx1 = (idx + 1).min(ISO226_FREQS.len() - 1);
    let l0 = ISO226_FREQS[idx].log10();
    let l1 = ISO226_FREQS[idx1].log10();
    let t = if l1 > l0 {
        ((log_f - l0) / (l1 - l0)).clamp(0.0, 1.0)
    } else {
        0.0
    };
    let af = ISO226_AF[idx] + (ISO226_AF[idx1] - ISO226_AF[idx]) * t;
    let lu = ISO226_LU[idx] + (ISO226_LU[idx1] - ISO226_LU[idx]) * t;
    let tf = ISO226_TF[idx] + (ISO226_TF[idx1] - ISO226_TF[idx]) * t;

    let bf = (0.4 * 10.0_f32.powf(((tf + lu) / 10.0) - 9.0)).powf(af);
    let af_term = 10.0_f32.powf(-0.030 * 94.0) * (10.0_f32.powf(0.030 * ln) - 1.15) + bf;
    let inner = af_term.max(1.0e-12);
    (10.0 / af) * inner.log10() - lu + 94.0
}

#[inline]
fn sanitize_signed_zero(val: f32) -> f32 {
    let v = fin0(val);
    if v.abs() < 0.05 { 0.0 } else { v }
}

fn pack_ascii8(text: &str) -> [u32; 4] {
    let mut b = [b' '; 8];
    for (i, ch) in text.bytes().take(8).enumerate() {
        b[i] = ch;
    }
    [
        (b[0] as u32) | ((b[1] as u32) << 16),
        (b[2] as u32) | ((b[3] as u32) << 16),
        (b[4] as u32) | ((b[5] as u32) << 16),
        (b[6] as u32) | ((b[7] as u32) << 16),
    ]
}

fn sample_log_mid_side(snap: &AudioFrameSnapshot, u01: f32) -> (f32, f32, f32) {
    let u = u01.clamp(0.0, 1.0);
    let freq_hz = 20.0 * 1000.0_f32.powf(u);
    let oct_from_1k = (freq_hz / 1000.0).log2();
    let tilt_gain = 10.0_f32.powf((SPECTRAL_TILT_DB_PER_OCT * oct_from_1k) / 20.0);
    let f_pos = u * 127.0;
    let i0 = (f_pos.floor() as usize).min(127);
    let i1 = (i0 + 1).min(127);
    let t = f_pos - i0 as f32;
    let mid = fin0(snap.bands_128_mid[i0]) * (1.0 - t) + fin0(snap.bands_128_mid[i1]) * t;
    let side = fin0(snap.bands_128_side[i0]) * (1.0 - t) + fin0(snap.bands_128_side[i1]) * t;
    (
        freq_hz,
        (mid * tilt_gain).clamp(0.0, 1.15),
        (side * tilt_gain).clamp(0.0, 1.15),
    )
}

fn sample_cqt_hpss(snap: &AudioFrameSnapshot, freq_hz: f32) -> (f32, f32, f32) {
    // 84-bin CQT covers 7 octaves from C1 (~32.703 Hz)
    let midi = 69.0 + 12.0 * (freq_hz.max(20.0) / 440.0).log2();
    let cqt_pos = (midi - 24.0).clamp(0.0, 83.0);
    let c0 = (cqt_pos.floor() as usize).min(83);
    let c1 = (c0 + 1).min(83);
    let t = cqt_pos - c0 as f32;
    let tot = fin0(snap.cqt_84[c0]) * (1.0 - t) + fin0(snap.cqt_84[c1]) * t;
    let harm = fin0(snap.cqt_harmonic_84[c0]) * (1.0 - t) + fin0(snap.cqt_harmonic_84[c1]) * t;
    let perc = fin0(snap.cqt_percussive_84[c0]) * (1.0 - t) + fin0(snap.cqt_percussive_84[c1]) * t;
    (tot.clamp(0.0, 1.15), harm.clamp(0.0, 1.15), perc.clamp(0.0, 1.15))
}

fn db_from_lin(v: f32) -> f32 {
    sanitize_signed_zero(20.0 * v.max(1.0e-4).log10())
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct NdspWave15Uniform {
    pub params_a: [f32; 4],
    pub params_b: [f32; 4],
    pub aux_a: [f32; 4],
    pub aux_b: [f32; 4],
    pub label_a: [u32; 4],
    pub label_b: [u32; 4],
    pub label_c: [u32; 4],
    pub label_d: [u32; 4],
}

fn display_dims(kind: HardwareDisplayKind) -> (u32, u32) {
    match kind {
        HardwareDisplayKind::NdspStems => (W15_STEMS_W, W15_STEMS_H),
        HardwareDisplayKind::NdspWaterfall => (W15_WATERFALL_W, W15_WATERFALL_H),
        HardwareDisplayKind::NdspOvertones => (W15_OVERTONES_W, W15_OVERTONES_H),
        HardwareDisplayKind::NdspIso226 => (W15_ISO226_W, W15_ISO226_H),
        HardwareDisplayKind::NdspTransient => (W15_TRANSIENT_W, W15_TRANSIENT_H),
        _ => (256, 64),
    }
}

fn make_compute_pipe(
    device: &wgpu::Device,
    audio_group0: &AudioGroup0Resources,
    bgl1: &wgpu::BindGroupLayout,
    label: &str,
    src: &str,
) -> wgpu::ComputePipeline {
    let full_src = format!("{GROUP0_WGSL_HEADER}\n{src}");
    let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some(label),
        source: wgpu::ShaderSource::Wgsl(full_src.into()),
    });
    let layout = audio_group0.create_preset_pipeline_layout(device, &[bgl1]);
    device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some(label),
        layout: Some(&layout),
        module: &module,
        entry_point: Some("main"),
        compilation_options: Default::default(),
        cache: None,
    })
}

/// Modular `DisplayProvider` hosting the first 5 Group 03D Next-Gen Compute DSP consoles.
pub struct NdspWave15Provider {
    bgl: wgpu::BindGroupLayout,
    pipe_stems: wgpu::ComputePipeline,
    pipe_waterfall: wgpu::ComputePipeline,
    pipe_overtones: wgpu::ComputePipeline,
    pipe_iso226: wgpu::ComputePipeline,
    pipe_transient: wgpu::ComputePipeline,
}

impl NdspWave15Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave15_ndsp_bgl"),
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
            ],
        });

        let pipe_stems = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "ndsp_stems",
            include_str!("../shaders/ndsp_stems.wgsl"),
        );
        let pipe_waterfall = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "ndsp_waterfall",
            include_str!("../shaders/ndsp_waterfall.wgsl"),
        );
        let pipe_overtones = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "ndsp_overtones",
            include_str!("../shaders/ndsp_overtones.wgsl"),
        );
        let pipe_iso226 = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "ndsp_iso226",
            include_str!("../shaders/ndsp_iso226.wgsl"),
        );
        let pipe_transient = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "ndsp_transient",
            include_str!("../shaders/ndsp_transient.wgsl"),
        );

        Self {
            bgl,
            pipe_stems,
            pipe_waterfall,
            pipe_overtones,
            pipe_iso226,
            pipe_transient,
        }
    }

    fn pipeline_for(&self, kind: HardwareDisplayKind) -> wgpu::ComputePipeline {
        match kind {
            HardwareDisplayKind::NdspStems => self.pipe_stems.clone(),
            HardwareDisplayKind::NdspWaterfall => self.pipe_waterfall.clone(),
            HardwareDisplayKind::NdspOvertones => self.pipe_overtones.clone(),
            HardwareDisplayKind::NdspIso226 => self.pipe_iso226.clone(),
            HardwareDisplayKind::NdspTransient => self.pipe_transient.clone(),
            _ => self.pipe_stems.clone(),
        }
    }
}

impl DisplayProvider for NdspWave15Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind.is_wave15_ndsp_console()
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        let (w, h) = display_dims(kind);
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_wave15_display_tex"),
            size: wgpu::Extent3d {
                width: w,
                height: h,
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
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wave15_uniform"),
            size: std::mem::size_of::<NdspWave15Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let data_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wave15_data"),
            size: (MAX_BUF_VEC4 * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave15_bg"),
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
                    resource: data_buf.as_entire_binding(),
                },
            ],
        });
        let vram_bytes = (w * h) as u64 * 8
            + std::mem::size_of::<NdspWave15Uniform>() as u64
            + (MAX_BUF_VEC4 * 16) as u64;

        let mut iso_contours_a = [[0.0_f32; 4]; BANDS_64];
        let mut iso_contours_b = [[0.0_f32; 4]; BANDS_64];
        for i in 0..BANDS_64 {
            let u = i as f32 / (BANDS_64 - 1) as f32;
            let hz = 20.0 * 1000.0_f32.powf(u);
            let norm_spl = |db: f32| (db / 118.0).clamp(0.0, 0.99);
            iso_contours_a[i] = [
                norm_spl(iso226_spl_for_phon(hz, 20.0)),
                norm_spl(iso226_spl_for_phon(hz, 40.0)),
                norm_spl(iso226_spl_for_phon(hz, 60.0)),
                norm_spl(iso226_spl_for_phon(hz, 80.0)),
            ];
            iso_contours_b[i] = [
                norm_spl(iso226_spl_for_phon(hz, 90.0)),
                norm_spl(iso226_spl_for_phon(hz, 85.0)),
                0.0,
                0.0,
            ];
        }

        let _ = BEZEL_SAFE_INSET_PX;
        Box::new(NdspWave15Controller {
            kind,
            width: w,
            height: h,
            bgl: self.bgl.clone(),
            pipeline: self.pipeline_for(kind),
            _tex: tex,
            view,
            uniform_buf,
            data_buf,
            bind_group,
            vram_bytes,
            time_sec: 0.0,
            silence_sec: 0.0,
            master_volume_norm: 0.72,
            hold_toggle: false,
            mode_toggle: false,
            // ndsp-stems
            stem_separation: 1.15,
            stem_scroll_speed: 1.00,
            rta_stack_gain: 1.08,
            stem_hist: [[0.0; 4]; HIST_LEN],
            stem_onsets: [[0.0; 4]; HIST_LEN],
            prev_stem_env: [0.0; 4],
            stem_cursor: 0,
            // ndsp-waterfall
            wf_pitch_deg: 36.0,
            wf_time_depth: 1.05,
            wf_floor_db: -54.0,
            wf_slices: vec![[0.0; BANDS_64]; WF_SLICES],
            // ndsp-overtones
            harm_cursor_n: 4.0,
            harm_sensitivity: 1.10,
            comb_glow: 1.12,
            tracked_f0_hz: 220.0,
            // ndsp-iso226
            iso_spl_ref: 80.0,
            iso_trim_db: 0.0,
            iso_excess_gain: 1.10,
            iso_contours_a,
            iso_contours_b,
            // ndsp-transient
            tr_attack_gate: 0.25,
            tr_sustain_rel_ms: 220.0,
            tr_split_ratio: 1.15,
            tr_hist: [[0.0; 4]; HIST_LEN],
            tr_cursor: 0,
            // Shared ballistics
            prev_bands: [0.0; BANDS_64],
            smooth_a: [0.0; FINE_BINS],
            smooth_b: [0.0; FINE_BINS],
            peak_a: [0.0; FINE_BINS],
            peak_b: [0.0; FINE_BINS],
            timer_a: [0.0; FINE_BINS],
            timer_b: [0.0; FINE_BINS],
            gpu_buf: vec![[0.0; 4]; MAX_BUF_VEC4],
            last_bounce: DiegeticBounceLight::default(),
        })
    }
}

pub struct NdspWave15Controller {
    kind: HardwareDisplayKind,
    width: u32,
    height: u32,
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    _tex: wgpu::Texture,
    view: wgpu::TextureView,
    uniform_buf: wgpu::Buffer,
    data_buf: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    vram_bytes: u64,
    time_sec: f32,
    silence_sec: f32,
    master_volume_norm: f32,
    hold_toggle: bool,
    mode_toggle: bool,
    // ndsp-stems
    stem_separation: f32,
    stem_scroll_speed: f32,
    rta_stack_gain: f32,
    stem_hist: [[f32; 4]; HIST_LEN],
    stem_onsets: [[f32; 4]; HIST_LEN],
    prev_stem_env: [f32; 4],
    stem_cursor: usize,
    // ndsp-waterfall
    wf_pitch_deg: f32,
    wf_time_depth: f32,
    wf_floor_db: f32,
    wf_slices: Vec<[f32; BANDS_64]>,
    // ndsp-overtones
    harm_cursor_n: f32,
    harm_sensitivity: f32,
    comb_glow: f32,
    tracked_f0_hz: f32,
    // ndsp-iso226
    iso_spl_ref: f32,
    iso_trim_db: f32,
    iso_excess_gain: f32,
    iso_contours_a: [[f32; 4]; BANDS_64],
    iso_contours_b: [[f32; 4]; BANDS_64],
    // ndsp-transient
    tr_attack_gate: f32,
    tr_sustain_rel_ms: f32,
    tr_split_ratio: f32,
    tr_hist: [[f32; 4]; HIST_LEN],
    tr_cursor: usize,
    // Shared ballistics
    prev_bands: [f32; BANDS_64],
    smooth_a: [f32; FINE_BINS],
    smooth_b: [f32; FINE_BINS],
    peak_a: [f32; FINE_BINS],
    peak_b: [f32; FINE_BINS],
    timer_a: [f32; FINE_BINS],
    timer_b: [f32; FINE_BINS],
    gpu_buf: Vec<[f32; 4]>,
    last_bounce: DiegeticBounceLight,
}

impl NdspWave15Controller {
    fn update_peak_hold(
        level: f32,
        peak: &mut f32,
        timer: &mut f32,
        hold_sec: f32,
        fall_rate: f32,
        dt: f32,
        freeze: bool,
    ) {
        if level >= *peak {
            *peak = level;
            *timer = hold_sec;
        } else if !freeze {
            if *timer > 0.0 {
                *timer = (*timer - dt).max(0.0);
            } else {
                *peak = (*peak - fall_rate * dt).max(level);
            }
        }
    }

    fn update_stems(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> NdspWave15Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let sep = self.stem_separation.clamp(0.4, 2.0);
        let atk = 1.0 - (-dt / 0.020).exp();
        let dec = 1.0 - (-dt / 0.16).exp();
        let mut stem_sum = [0.0_f32; 4];
        let mut total_e = 0.0_f32;

        for bi in 0..BANDS_64 {
            let u = bi as f32 / (BANDS_64 - 1) as f32;
            let (hz, mid, side) = sample_log_mid_side(snap, u);
            let (_, cqt_h, cqt_p) = sample_cqt_hpss(snap, hz);
            let energy = (mid * 0.85 + side * 0.25) * gain;
            let flux = (energy - self.prev_bands[bi]).max(0.0);
            self.prev_bands[bi] = energy;

            let harm_ratio = ((cqt_h + 0.04) / (cqt_h + cqt_p + 0.08)).clamp(0.0, 1.0);
            let log_hz = hz.log2();
            let w_sub = (-(log_hz - 62.0_f32.log2()).powi(2) / 1.85).exp() * (0.45 + 0.55 * harm_ratio);
            let w_drum = ((flux * 3.8 * sep + cqt_p * 0.70).clamp(0.0, 1.4)) * (0.35 + 0.65 * (1.0 - harm_ratio));
            let w_vox = (-(log_hz - 980.0_f32.log2()).powi(2) / 4.2).exp() * (0.25 + 0.75 * harm_ratio) * (0.65 + 0.35 * sep);
            let w_air = ((log_hz - 3800.0_f32.log2()) / 1.65).clamp(0.0, 1.0).powf(0.85) * (0.65 + 0.55 * side.min(1.0));

            let w_sum = (w_sub + w_drum + w_vox + w_air).max(1.0e-4);
            let s_sub = (energy * w_sub / w_sum).clamp(0.0, 0.92);
            let s_drm = (energy * w_drum / w_sum).clamp(0.0, 0.92);
            let s_vox = (energy * w_vox / w_sum).clamp(0.0, 0.92);
            let s_air = (energy * w_air / w_sum).clamp(0.0, 0.92);

            let base_i = bi * 4;
            let raw_arr = [s_sub, s_drm, s_vox, s_air];
            for k in 0..4 {
                let idx = base_i + k;
                let k_rate = if raw_arr[k] > self.smooth_a[idx] { atk } else { dec };
                self.smooth_a[idx] += (raw_arr[k] - self.smooth_a[idx]) * k_rate;
                stem_sum[k] += self.smooth_a[idx];
            }
            total_e += energy;
            self.gpu_buf[256 + bi] = [
                self.smooth_a[base_i],
                self.smooth_a[base_i + 1],
                self.smooth_a[base_i + 2],
                self.smooth_a[base_i + 3],
            ];
        }

        let avg = (total_e / BANDS_64 as f32).clamp(0.0, 1.0);
        let envs = [
            (stem_sum[0] / 12.0).clamp(0.0, 0.95),
            (stem_sum[1] / 11.0).clamp(0.0, 0.95),
            (stem_sum[2] / 14.0).clamp(0.0, 0.95),
            (stem_sum[3] / 11.0).clamp(0.0, 0.95),
        ];
        let mut onsets = [0.0_f32; 4];
        for k in 0..4 {
            let delta = envs[k] - self.prev_stem_env[k];
            onsets[k] = if delta > 0.045 { (delta * 9.0).clamp(0.0, 1.0) } else { 0.0 };
            self.prev_stem_env[k] = envs[k];
        }
        let stems_silent = crate::displays::controller::is_snapshot_silent(snap) && avg < 1.0e-4;
        if !self.hold_toggle && !stems_silent {
            let advance = if self.stem_scroll_speed > 1.35 { 2 } else { 1 };
            for _ in 0..advance {
                self.stem_cursor = (self.stem_cursor + 1) % HIST_LEN;
                self.stem_hist[self.stem_cursor] = envs;
                self.stem_onsets[self.stem_cursor] = onsets;
            }
        }
        // Unroll ring oldest (left) -> newest (right)
        for i in 0..HIST_LEN {
            let ri = (self.stem_cursor + 1 + i) % HIST_LEN;
            self.gpu_buf[i] = self.stem_hist[ri];
            self.gpu_buf[HIST_LEN + i] = self.stem_onsets[ri];
        }

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.017, 0.092, 0.24],
            color_power: [
                0.24 + 0.55 * envs[1],
                0.56 + 0.34 * envs[2],
                0.86 + 0.14 * envs[0],
                0.14 + 0.42 * avg,
            ],
        };

        NdspWave15Uniform {
            params_a: [
                self.stem_separation,
                self.stem_scroll_speed,
                self.rta_stack_gain,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if stems_silent { 0.0 } else { (self.stem_cursor as f32) / (HIST_LEN as f32) },
                avg,
                onsets[1],
            ],
            aux_a: envs,
            label_a: pack_ascii8(&format!("{:+5.1}dB", db_from_lin(envs[0]))),
            label_b: pack_ascii8(&format!("{:+5.1}dB", db_from_lin(envs[1]))),
            label_c: pack_ascii8(&format!("{:+5.1}dB", db_from_lin(envs[2]))),
            label_d: pack_ascii8(&format!("{:+5.1}dB", db_from_lin(envs[3]))),
            ..Default::default()
        }
    }

    fn update_waterfall(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> NdspWave15Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let floor_lin = 10.0_f32.powf(self.wf_floor_db / 20.0);
        let dyn_span = (1.0 - floor_lin).max(0.25);

        let mut cur_slice = [0.0_f32; BANDS_64];
        let mut avg = 0.0_f32;
        let mut pk_val = 0.0_f32;
        let mut pk_hz = 1000.0_f32;

        let atk = 1.0 - (-dt / 0.018).exp();
        let dec = 1.0 - (-dt / 0.14).exp();

        for bi in 0..BANDS_64 {
            let u = bi as f32 / (BANDS_64 - 1) as f32;
            let (hz, mid, side) = sample_log_mid_side(snap, u);
            let raw = (mid * 0.85 + side * 0.25) * gain;
            let norm = ((raw - floor_lin) / dyn_span).clamp(0.0, 1.0);
            cur_slice[bi] = norm;
            avg += norm;
            if raw > pk_val {
                pk_val = raw;
                pk_hz = hz;
            }
            self.smooth_a[bi] += (norm - self.smooth_a[bi]) * if norm > self.smooth_a[bi] { atk } else { dec };
            Self::update_peak_hold(
                self.smooth_a[bi],
                &mut self.peak_a[bi],
                &mut self.timer_a[bi],
                0.70,
                0.38,
                dt,
                self.hold_toggle,
            );
            self.gpu_buf[512 + bi] = [self.smooth_a[bi], self.peak_a[bi], 0.0, 0.0];
        }
        avg /= BANDS_64 as f32;

        if !self.hold_toggle {
            for z in (1..WF_SLICES).rev() {
                self.wf_slices[z] = self.wf_slices[z - 1];
            }
            self.wf_slices[0] = cur_slice;
        }
        for z in 0..WF_SLICES {
            for g in 0..(BANDS_64 / 4) {
                let b = g * 4;
                self.gpu_buf[z * (BANDS_64 / 4) + g] = [
                    self.wf_slices[z][b],
                    self.wf_slices[z][b + 1],
                    self.wf_slices[z][b + 2],
                    self.wf_slices[z][b + 3],
                ];
            }
        }

        let pk_db = db_from_lin(pk_val.max(1.0e-4));
        let hz_str = if pk_hz >= 1000.0 {
            format!("PK{:4.1}k", pk_hz / 1000.0)
        } else {
            format!("PK{:4.0}H", pk_hz)
        };
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.020, 0.095, 0.25],
            color_power: [0.16, 0.88, 0.84, 0.14 + 0.42 * avg],
        };

        NdspWave15Uniform {
            params_a: [
                self.wf_pitch_deg,
                self.wf_time_depth,
                self.wf_floor_db,
                if self.hold_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [self.time_sec, pk_val.clamp(0.0, 1.0), avg, floor_lin],
            aux_a: [pk_hz, pk_db, 0.0, 0.0],
            label_a: pack_ascii8(&format!("PIT {:2.0}D", self.wf_pitch_deg)),
            label_b: pack_ascii8(&format!("DEP{:4.1}X", self.wf_time_depth)),
            label_c: pack_ascii8(&hz_str),
            label_d: pack_ascii8(&format!("{:+5.1}dB", pk_db)),
            ..Default::default()
        }
    }

    fn update_overtones(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> NdspWave15Uniform {
        let sens = self.harm_sensitivity.clamp(0.5, 2.0);
        let gain = (0.72 + 0.56 * self.master_volume_norm) * sens;
        let atk = 1.0 - (-dt / 0.020).exp();
        let dec = 1.0 - (-dt / 0.16).exp();
        let mut avg = 0.0_f32;

        // 256-point fine linearly-interpolated log spectrum [20 Hz .. 20 kHz]
        for bi in 0..FINE_BINS {
            let u = bi as f32 / (FINE_BINS - 1) as f32;
            let (hz, mid, side) = sample_log_mid_side(snap, u);
            let (_, cqt_h, _) = sample_cqt_hpss(snap, hz);
            let raw = (mid * 0.50 + cqt_h * 0.30 + side * 0.06) * gain;
            let v = raw.clamp(0.0, 0.96);
            self.smooth_a[bi] += (v - self.smooth_a[bi]) * if v > self.smooth_a[bi] { atk } else { dec };
            Self::update_peak_hold(
                self.smooth_a[bi],
                &mut self.peak_a[bi],
                &mut self.timer_a[bi],
                0.75,
                0.34,
                dt,
                self.hold_toggle,
            );
            avg += self.smooth_a[bi];
            self.gpu_buf[bi] = [self.smooth_a[bi], self.peak_a[bi], 0.0, 0.0];
        }
        avg /= FINE_BINS as f32;

        // Track dominant fundamental f0 across musical C2..C5 range (65 Hz..523 Hz)
        let mut best_hz = self.tracked_f0_hz;
        let mut best_score = 0.0_f32;
        for cqt_i in 12..48 {
            let f0 = 32.703_2 * 2.0_f32.powf(cqt_i as f32 / 12.0);
            let (_, h1, _) = sample_cqt_hpss(snap, f0);
            let (_, h2, _) = sample_cqt_hpss(snap, f0 * 2.0);
            let (_, h3, _) = sample_cqt_hpss(snap, f0 * 3.0);
            let score = h1 * 1.15 + h2 * 0.55 + h3 * 0.35;
            if score > best_score {
                best_score = score;
                best_hz = f0;
            }
        }
        if self.silence_sec > 0.45 && avg < 1.0e-4 {
            self.tracked_f0_hz = 220.0;
        } else if !self.hold_toggle && best_score > 0.08 {
            self.tracked_f0_hz += (best_hz - self.tracked_f0_hz) * (1.0 - (-dt / 0.09).exp());
        }
        let f0 = self.tracked_f0_hz.clamp(40.0, 800.0);

        // Extract exact integer-multiple harmonic partials H1..H16
        let mut even_sum = 0.0_f32;
        let mut odd_sum = 0.0_f32;
        let mut h1_amp = 0.01_f32;
        let mut harm_sq_sum = 0.0_f32;

        for n in 1..=HARM_COUNT {
            let nhz = f0 * n as f32;
            let u_log = if nhz <= 20_000.0 {
                (nhz / 20.0).log10() / 3.0
            } else {
                -1.0
            };
            let amp = if u_log >= 0.0 && u_log <= 1.0 {
                let bi = (u_log * (FINE_BINS - 1) as f32).round() as usize;
                let (_, cqt_h, _) = sample_cqt_hpss(snap, nhz);
                (self.smooth_a[bi.min(FINE_BINS - 1)].max(cqt_h * gain)).clamp(0.0, 1.0)
            } else {
                0.0
            };
            let is_even = if n % 2 == 0 { 1.0 } else { 0.0 };
            if n == 1 {
                h1_amp = amp.max(0.05);
            } else {
                harm_sq_sum += amp * amp;
                if n % 2 == 0 { even_sum += amp; } else { odd_sum += amp; }
            }
            self.gpu_buf[256 + (n - 1)] = [amp, u_log, is_even, nhz];
        }
        let eo_tot = (even_sum + odd_sum).max(1.0e-4);
        let even_pct = (even_sum / eo_tot * 100.0).clamp(0.0, 100.0);
        let odd_pct = (100.0 - even_pct).clamp(0.0, 100.0);
        let thd_pct = ((harm_sq_sum.sqrt() / h1_amp) * 100.0).clamp(0.0, 99.9);

        let midi_f = 69.0 + 12.0 * (f0 / 440.0).log2();
        let midi_r = midi_f.round() as i32;
        let cents = sanitize_signed_zero((midi_f - midi_r as f32) * 100.0);
        let note_name = PITCH_NAMES[(midi_r.rem_euclid(12)) as usize];
        let oct = midi_r / 12 - 1;

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.017, 0.090, 0.23],
            color_power: [0.36, 0.88, 0.62, 0.14 + 0.40 * avg],
        };

        let ev_i = even_pct.round().clamp(0.0, 99.0);
        let od_i = (100.0 - ev_i).clamp(0.0, 99.0);
        NdspWave15Uniform {
            params_a: [
                self.harm_cursor_n,
                self.harm_sensitivity,
                self.comb_glow,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [f0, even_pct, odd_pct, thd_pct],
            aux_a: [avg, best_score.clamp(0.0, 1.0), 0.0, 0.0],
            label_a: pack_ascii8(&format!("F0 {:3.0}Hz", f0)),
            label_b: pack_ascii8(&format!("{note_name}{oct} {cents:+4.1}c")),
            label_c: pack_ascii8(&format!("E{:02.0} O{:02.0}%", ev_i, od_i)),
            label_d: pack_ascii8(&format!("THD{:4.1}%", thd_pct)),
            ..Default::default()
        }
    }

    fn update_iso226(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> NdspWave15Uniform {
        let trim_lin = 10.0_f32.powf(self.iso_trim_db / 20.0);
        let gain = (0.72 + 0.56 * self.master_volume_norm) * trim_lin;
        let atk = 1.0 - (-dt / 0.024).exp();
        let dec = 1.0 - (-dt / 0.20).exp();

        let mut avg = 0.0_f32;
        let mut max_phon = 0.0_f32;
        let mut excess_cnt = 0u32;

        for bi in 0..BANDS_64 {
            let u = bi as f32 / (BANDS_64 - 1) as f32;
            let (hz, mid, side) = sample_log_mid_side(snap, u);
            let (spl_db, raw_norm, excess, est_phon, phon_norm) = if mid + side < 1.0e-4 {
                (0.0, 0.0, 0.0, 0.0, 0.0)
            } else {
                let raw_lin = ((mid * 0.85 + side * 0.25) * gain).clamp(1.0e-4, 1.8);
                // Map normalized audio energy around calibrated listening SPL (0 dBFS ~ 98 dB SPL)
                let s_db = (96.0 + 20.0 * raw_lin.log10()).clamp(10.0, 114.0);
                let r_norm = (s_db / 118.0).clamp(0.0, 0.99);
                let ref85 = iso226_spl_for_phon(hz, 85.0);
                let exc = ((s_db - ref85) / 14.0).clamp(0.0, 1.0);
                if s_db >= ref85 {
                    excess_cnt += 1;
                }
                let ref80 = iso226_spl_for_phon(hz, 80.0);
                let e_phon = (80.0 + (s_db - ref80)).clamp(10.0, 110.0);
                let p_norm = (e_phon / 118.0).clamp(0.0, 0.99);
                (s_db, r_norm, exc, e_phon, p_norm)
            };
            let _ = spl_db;
            if est_phon > max_phon {
                max_phon = est_phon;
            }

            let target_v = if self.mode_toggle { raw_norm } else { phon_norm };
            self.smooth_a[bi] += (target_v - self.smooth_a[bi]) * if target_v > self.smooth_a[bi] { atk } else { dec };
            Self::update_peak_hold(
                self.smooth_a[bi],
                &mut self.peak_a[bi],
                &mut self.timer_a[bi],
                0.78,
                0.30,
                dt,
                self.hold_toggle,
            );
            avg += self.smooth_a[bi];
            self.gpu_buf[bi] = [self.smooth_a[bi], self.peak_a[bi], raw_norm, excess];
            self.gpu_buf[64 + bi] = self.iso_contours_a[bi];
            self.gpu_buf[128 + bi] = self.iso_contours_b[bi];
        }
        avg /= BANDS_64 as f32;

        let lufs = if self.silence_sec > 0.45 { -70.0 } else { sanitize_signed_zero(snap.momentary_lufs) };
        let fatigue_t = (excess_cnt as f32 / 24.0).clamp(0.0, 1.0);
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.018, 0.092, 0.24],
            color_power: [
                0.22 + 0.78 * fatigue_t,
                0.80 - 0.32 * fatigue_t,
                0.56 - 0.26 * fatigue_t,
                0.14 + 0.42 * avg,
            ],
        };

        NdspWave15Uniform {
            params_a: [
                self.iso_spl_ref,
                self.iso_trim_db,
                self.iso_excess_gain,
                if self.mode_toggle { 0.0 } else { 1.0 },
            ],
            params_b: [
                if self.hold_toggle { 1.0 } else { 0.0 },
                max_phon,
                excess_cnt as f32,
                lufs,
            ],
            aux_a: [avg, 0.0, 0.0, 0.0],
            label_a: pack_ascii8(&format!("REF {:2.0}P", self.iso_spl_ref)),
            label_b: pack_ascii8(&format!("{:+5.1}LU", lufs)),
            label_c: pack_ascii8(&format!("MAX {:2.0}P", max_phon.min(99.0))),
            label_d: pack_ascii8(&format!("EXC {:02}B", excess_cnt)),
            ..Default::default()
        }
    }

    fn update_transient(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> NdspWave15Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk_fast = 1.0 - (-dt / 0.008).exp();
        let atk_dec = 1.0 - (-dt / 0.095).exp();
        let sus_atk = 1.0 - (-dt / 0.055).exp();
        let sus_dec = 1.0 - (-dt / (self.tr_sustain_rel_ms / 1000.0).clamp(0.06, 0.60)).exp();
        let gate = self.tr_attack_gate.clamp(0.05, 1.0) * 0.20;

        let mut atk_sq = 0.0_f32;
        let mut sus_sq = 0.0_f32;
        let mut avg = 0.0_f32;

        for bi in 0..BANDS_64 {
            let u = bi as f32 / (BANDS_64 - 1) as f32;
            let (hz, mid, side) = sample_log_mid_side(snap, u);
            let (_, cqt_h, cqt_p) = sample_cqt_hpss(snap, hz);
            let energy = (mid * 0.85 + side * 0.20) * gain;
            let flux = (energy - self.prev_bands[bi]).max(0.0);
            self.prev_bands[bi] = energy;

            let raw_atk = if flux * 4.5 + cqt_p * 0.55 > gate {
                (flux * 4.8 + cqt_p * 0.65).clamp(0.0, 1.0)
            } else {
                0.02
            };
            let raw_sus = (energy * 0.62 + cqt_h * 0.45).clamp(0.0, 1.0);

            self.smooth_a[bi] += (raw_atk - self.smooth_a[bi]) * if raw_atk > self.smooth_a[bi] { atk_fast } else { atk_dec };
            self.smooth_b[bi] += (raw_sus - self.smooth_b[bi]) * if raw_sus > self.smooth_b[bi] { sus_atk } else { sus_dec };

            Self::update_peak_hold(
                self.smooth_a[bi],
                &mut self.peak_a[bi],
                &mut self.timer_a[bi],
                0.68,
                0.50,
                dt,
                self.hold_toggle,
            );
            Self::update_peak_hold(
                self.smooth_b[bi],
                &mut self.peak_b[bi],
                &mut self.timer_b[bi],
                0.78,
                0.34,
                dt,
                self.hold_toggle,
            );
            atk_sq += self.smooth_a[bi] * self.smooth_a[bi];
            sus_sq += self.smooth_b[bi] * self.smooth_b[bi];
            avg += 0.5 * (self.smooth_a[bi] + self.smooth_b[bi]);
            self.gpu_buf[bi] = [
                self.smooth_a[bi],
                self.peak_a[bi],
                self.smooth_b[bi],
                self.peak_b[bi],
            ];
        }
        let atk_rms = (atk_sq / BANDS_64 as f32).sqrt().max(1.0e-4);
        let sus_rms = (sus_sq / BANDS_64 as f32).sqrt().max(1.0e-4);
        avg /= BANDS_64 as f32;

        let atk_db = db_from_lin(atk_rms);
        let sus_db = db_from_lin(sus_rms);
        let crest_db = sanitize_signed_zero(atk_db - sus_db);
        let crest_norm = (crest_db / 18.0).clamp(-1.0, 1.0);
        let onset = if crest_db > 2.5 { 1.0 } else { 0.0 };

        if !self.hold_toggle {
            self.tr_cursor = (self.tr_cursor + 1) % HIST_LEN;
            self.tr_hist[self.tr_cursor] = [crest_norm, atk_rms, sus_rms, onset];
        }
        for i in 0..HIST_LEN {
            let ri = (self.tr_cursor + 1 + i) % HIST_LEN;
            self.gpu_buf[64 + i] = self.tr_hist[ri];
        }

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.017, 0.090, 0.23],
            color_power: [
                0.28 + 0.65 * (1.0 - crest_norm.max(0.0)),
                0.56 + 0.34 * crest_norm.max(0.0),
                0.20 + 0.78 * crest_norm.max(0.0),
                0.14 + 0.42 * avg,
            ],
        };

        NdspWave15Uniform {
            params_a: [
                self.tr_attack_gate,
                self.tr_sustain_rel_ms,
                self.tr_split_ratio,
                if self.hold_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [atk_db, sus_db, crest_db, avg],
            aux_a: [(self.tr_cursor as f32) / (HIST_LEN as f32), 0.0, 0.0, 0.0],
            label_a: pack_ascii8(&format!("A{:5.1}dB", atk_db)),
            label_b: pack_ascii8(&format!("S{:5.1}dB", sus_db)),
            label_c: pack_ascii8(&format!("C{:+5.1}dB", crest_db)),
            label_d: pack_ascii8(&format!("R {:4.2}x", self.tr_split_ratio)),
            ..Default::default()
        }
    }
}

impl DisplayController for NdspWave15Controller {
    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        let dt = dt_sec.clamp(0.001, 0.1);
        let _t_scale = 1.0 - ((self.silence_sec - 0.08) / 0.18).clamp(0.0, 1.0);
        self.time_sec += dt * _t_scale;
        if crate::displays::controller::is_snapshot_silent(snap) {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }
        if self.silence_sec > 0.10 {
            let damp = (-dt / 0.040).exp();
            for row in &mut self.stem_hist { crate::displays::controller::damp_slice_f32(row, damp); }
            for row in &mut self.stem_onsets { crate::displays::controller::damp_slice_f32(row, damp); }
            crate::displays::controller::damp_slice_f32(&mut self.prev_stem_env, damp);
            for row in &mut self.wf_slices { crate::displays::controller::damp_slice_f32(row, damp); }
            for row in &mut self.tr_hist { crate::displays::controller::damp_slice_f32(row, damp); }
            crate::displays::controller::damp_slice_f32(&mut self.prev_bands, damp);
            crate::displays::controller::damp_slice_f32(&mut self.smooth_a, damp);
            crate::displays::controller::damp_slice_f32(&mut self.smooth_b, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_a, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_b, damp);
            crate::displays::controller::damp_slice_f32(&mut self.timer_a, damp);
            crate::displays::controller::damp_slice_f32(&mut self.timer_b, damp);
            self.tracked_f0_hz *= damp;
            if self.tracked_f0_hz < 1.0e-4 { self.tracked_f0_hz = 0.0; }
        }

        let u = match self.kind {
            HardwareDisplayKind::NdspStems => self.update_stems(dt, snap),
            HardwareDisplayKind::NdspWaterfall => self.update_waterfall(dt, snap),
            HardwareDisplayKind::NdspOvertones => self.update_overtones(dt, snap),
            HardwareDisplayKind::NdspIso226 => self.update_iso226(dt, snap),
            HardwareDisplayKind::NdspTransient => self.update_transient(dt, snap),
            _ => NdspWave15Uniform::default(),
        };

        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(&self.data_buf, 0, bytemuck::cast_slice(&self.gpu_buf));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave15_compute_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bind_group, &[]);
        pass.dispatch_workgroups(self.width.div_ceil(16), self.height.div_ceil(16), 1);
    }

    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = width.max(320);
        let h = height.max(200);
        if self.width == w && self.height == h {
            return 0;
        }
        let old_bytes = (self.width as u64) * (self.height as u64) * 8;
        let (tex, view, new_bytes) =
            crate::displays::controller::create_display_target(device, "sonora_wave15_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave15_native_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(&view),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: self.uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: self.data_buf.as_entire_binding(),
                },
            ],
        });
        self._tex = tex;
        self.view = view;
        self.bind_group = bg;
        self.width = w;
        self.height = h;
        let delta = new_bytes as i64 - old_bytes as i64;
        self.vram_bytes = (self.vram_bytes as i64 + delta).max(0) as u64;
        delta
    }

    fn active_vram_bytes(&self) -> u64 {
        self.vram_bytes
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                let v = fin0(v);
                match id {
                    "stem_separation" => self.stem_separation = v.clamp(0.40, 2.00),
                    "stem_scroll_speed" => self.stem_scroll_speed = v.clamp(0.40, 2.00),
                    "rta_stack_gain" => self.rta_stack_gain = v.clamp(0.50, 1.80),
                    "wf_pitch_deg" => self.wf_pitch_deg = v.clamp(18.0, 62.0),
                    "wf_time_depth" => self.wf_time_depth = v.clamp(0.40, 1.80),
                    "wf_floor_db" => self.wf_floor_db = v.clamp(-72.0, -24.0),
                    "harm_cursor_n" => self.harm_cursor_n = v.clamp(1.0, 16.0),
                    "harm_sensitivity" => self.harm_sensitivity = v.clamp(0.50, 2.00),
                    "comb_glow" => self.comb_glow = v.clamp(0.45, 1.80),
                    "iso_spl_ref" => self.iso_spl_ref = v.clamp(60.0, 90.0),
                    "iso_trim_db" => self.iso_trim_db = v.clamp(-12.0, 12.0),
                    "iso_excess_gain" => self.iso_excess_gain = v.clamp(0.50, 1.80),
                    "tr_attack_gate" => self.tr_attack_gate = v.clamp(0.05, 1.00),
                    "tr_sustain_rel_ms" => self.tr_sustain_rel_ms = v.clamp(60.0, 600.0),
                    "tr_split_ratio" => self.tr_split_ratio = v.clamp(0.45, 2.00),
                    _ => {}
                }
            }
        }
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.hold_toggle = state.dbfb_enabled;
        self.mode_toggle = state.soundfield.venue != SoundfieldVenue::Bypass;
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        self.master_volume_norm = norm.clamp(0.0, 1.0);
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        self.last_bounce
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        match self.kind {
            HardwareDisplayKind::NdspStems => vec![
                ("stem_separation".into(), self.stem_separation),
                ("stem_scroll_speed".into(), self.stem_scroll_speed),
                ("rta_stack_gain".into(), self.rta_stack_gain),
            ],
            HardwareDisplayKind::NdspWaterfall => vec![
                ("wf_pitch_deg".into(), self.wf_pitch_deg),
                ("wf_time_depth".into(), self.wf_time_depth),
                ("wf_floor_db".into(), self.wf_floor_db),
            ],
            HardwareDisplayKind::NdspOvertones => vec![
                ("harm_cursor_n".into(), self.harm_cursor_n),
                ("harm_sensitivity".into(), self.harm_sensitivity),
                ("comb_glow".into(), self.comb_glow),
            ],
            HardwareDisplayKind::NdspIso226 => vec![
                ("iso_spl_ref".into(), self.iso_spl_ref),
                ("iso_trim_db".into(), self.iso_trim_db),
                ("iso_excess_gain".into(), self.iso_excess_gain),
            ],
            HardwareDisplayKind::NdspTransient => vec![
                ("tr_attack_gate".into(), self.tr_attack_gate),
                ("tr_sustain_rel_ms".into(), self.tr_sustain_rel_ms),
                ("tr_split_ratio".into(), self.tr_split_ratio),
            ],
            _ => Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso226_contours_match_physical_landmarks() {
        let spl_1k_60 = iso226_spl_for_phon(1000.0, 60.0);
        let spl_31_60 = iso226_spl_for_phon(31.5, 60.0);
        let spl_3150_60 = iso226_spl_for_phon(3150.0, 60.0);
        assert!((spl_1k_60 - 60.0).abs() < 0.5, "1kHz 60P = {spl_1k_60}");
        assert!(spl_31_60 > 85.0, "31.5Hz sub-bass rise = {spl_31_60}");
        assert!(spl_3150_60 < 57.0, "3.15kHz ear-canal dip = {spl_3150_60}");
    }

    #[test]
    fn sanitize_signed_zero_eliminates_negative_zero() {
        assert_eq!(format!("{:+4.1}", sanitize_signed_zero(-0.02)), "+0.0");
        assert_eq!(format!("{:+4.1}", sanitize_signed_zero(-0.0)), "+0.0");
        assert_eq!(format!("{:+4.1}", sanitize_signed_zero(-1.2)), "-1.2");
    }
}
