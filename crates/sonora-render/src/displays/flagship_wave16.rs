use bytemuck::{Pod, Zeroable};
use glam::{Quat, Vec3};
use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
    SoundfieldVenue,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{
    DiegeticBounceLight, DisplayController, DisplayProvider, BEZEL_SAFE_INSET_PX,
};
use crate::glb_scene::GlbScene;

pub const W16_DISP_W: u32 = 1536;
pub const W16_DISP_H: u32 = 512;

const MAX_BUF_VEC4: usize = 1600; // 96x64 packed sonogram (1536 vec4) + 64 RTA (64 vec4) = 25,600 bytes
const SONO_ROWS: usize = 96;
const SONO_ROW_VEC4: usize = 16;
const RTA_BASE: usize = 1536;
const BANDS_64: usize = 64;
const BANDS_32: usize = 32;
const BANDS_30: usize = 30;
const BANDS_24: usize = 24;
const BANDS_16: usize = 16;
const BANDS_12: usize = 12;
const SPECTRAL_TILT_DB_PER_OCT: f32 = 1.75;

const ISO_30_FREQS: [f32; 30] = [
    25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0, 160.0, 200.0, 250.0, 315.0, 400.0, 500.0,
    630.0, 800.0, 1000.0, 1250.0, 1600.0, 2000.0, 2500.0, 3150.0, 4000.0, 5000.0, 6300.0, 8000.0,
    10000.0, 12500.0, 16000.0, 20000.0,
];

const SE9_COMPU_CURVES: [[f32; 16]; 4] = [
    // 0: Flat
    [0.0; 16],
    // 1: Room-Comp (gentle sub trim & presence clarity)
    [
        -1.5, -1.0, 0.0, 0.5, 0.0, -0.5, -0.5, 0.0, 0.5, 1.0, 1.5, 2.0, 2.0, 1.5, 1.0, 0.5,
    ],
    // 2: Loudness
    [
        4.5, 4.0, 3.0, 1.8, 0.5, -0.5, -1.0, -0.5, 0.0, 0.8, 1.5, 2.4, 3.2, 3.8, 4.0, 3.5,
    ],
    // 3: JDM Smile
    [
        5.5, 4.8, 3.6, 2.0, 0.4, -1.2, -2.2, -2.0, -1.2, 0.2, 1.6, 3.0, 4.2, 5.0, 5.2, 4.4,
    ],
];

const SH8066_PRESET_CURVES: [[f32; 12]; 4] = [
    // 0: Flat
    [0.0; 12],
    // 1: Vocal Presence
    [-2.5, -2.0, -1.0, 0.0, 1.0, 2.5, 4.0, 4.5, 3.5, 1.5, 0.0, -1.0],
    // 2: Warm Tilt (+3dB low -> -3dB high)
    [3.5, 3.0, 2.4, 1.8, 1.2, 0.4, -0.4, -1.0, -1.8, -2.4, -3.0, -3.5],
    // 3: Bright Air (-2dB low -> +5dB air)
    [-2.0, -1.5, -1.0, -0.5, 0.0, 0.5, 1.5, 2.5, 3.5, 4.5, 5.0, 4.8],
];

#[inline]
pub fn sanitize_signed_zero(val: f32) -> f32 {
    let v = fin0(val);
    if v.abs() < 0.05 { 0.0 } else { v }
}

fn db_from_lin(v: f32) -> f32 {
    sanitize_signed_zero(20.0 * v.max(1.0e-4).log10())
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

/// IEC 61672 A-weighting offset (dB) for 1/3-octave RTA weighting.
pub fn iec_a_weighting_db(freq_hz: f32) -> f32 {
    let f = freq_hz.clamp(20.0, 20_000.0);
    let f2 = f * f;
    let num = 12194.0_f32.powi(2) * f2 * f2;
    let d1 = f2 + 20.6_f32.powi(2);
    let d2 = ((f2 + 107.7_f32.powi(2)) * (f2 + 737.9_f32.powi(2))).sqrt();
    let d3 = f2 + 12194.0_f32.powi(2);
    let ra = num / (d1 * d2 * d3).max(1.0e-12);
    20.0 * ra.max(1.0e-9).log10() + 2.0
}

fn sample_log_lr(snap: &AudioFrameSnapshot, u01: f32) -> (f32, f32, f32) {
    let u = u01.clamp(0.0, 1.0);
    let freq_hz = 20.0 * 1000.0_f32.powf(u);
    let oct_from_1k = (freq_hz / 1000.0).log2();
    let tilt_gain = 10.0_f32.powf((SPECTRAL_TILT_DB_PER_OCT * oct_from_1k) / 20.0);
    let f_pos = u * 127.0;
    let i0 = (f_pos.floor() as usize).min(127);
    let i1 = (i0 + 1).min(127);
    let t = f_pos - i0 as f32;
    let l = fin0(snap.bands_128_l[i0]) * (1.0 - t) + fin0(snap.bands_128_l[i1]) * t;
    let r = fin0(snap.bands_128_r[i0]) * (1.0 - t) + fin0(snap.bands_128_r[i1]) * t;
    (
        freq_hz,
        (l * tilt_gain).clamp(0.0, 1.15),
        (r * tilt_gain).clamp(0.0, 1.15),
    )
}

fn sample_cqt_64(snap: &AudioFrameSnapshot, bi: usize) -> f32 {
    let u = bi as f32 / (BANDS_64 - 1) as f32;
    let cpos = u * 83.0;
    let c0 = (cpos.floor() as usize).min(83);
    let c1 = (c0 + 1).min(83);
    let t = cpos - c0 as f32;
    let cqt = fin0(snap.cqt_84[c0]) * (1.0 - t) + fin0(snap.cqt_84[c1]) * t;
    let (_, l, r) = sample_log_lr(snap, u);
    (0.62 * cqt + 0.38 * 0.5 * (l + r)).clamp(0.0, 1.0)
}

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

/// Estimates per-band RT60 (seconds, clamped `[0.2, 3.0]`) from smoothed energy decay slope.
pub fn estimate_rt60_sec(prev_env: f32, curr_env: f32, dt_sec: f32) -> f32 {
    let dt = dt_sec.max(0.005);
    let drop_db = 20.0 * (prev_env.max(1.0e-4) / curr_env.max(1.0e-4)).log10();
    if drop_db > 0.05 {
        (60.0 * dt / drop_db).clamp(0.2, 3.0)
    } else {
        0.85
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct Wave16FlagshipUniform {
    pub params_a: [f32; 4],
    pub params_b: [f32; 4],
    pub aux_a: [f32; 4],
    pub aux_b: [f32; 4],
    pub label_a: [u32; 4],
    pub label_b: [u32; 4],
    pub label_c: [u32; 4],
    pub label_d: [u32; 4],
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

/// Modular `DisplayProvider` hosting the 5 Wave 16 Group 03E Flagship consoles.
pub struct Wave16FlagshipProvider {
    bgl: wgpu::BindGroupLayout,
    pipe_up897: wgpu::ComputePipeline,
    pipe_se9: wgpu::ComputePipeline,
    pipe_sh8066: wgpu::ComputePipeline,
    pipe_dn60: wgpu::ComputePipeline,
    pipe_rolly: wgpu::ComputePipeline,
}

impl Wave16FlagshipProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave16_flagship_bgl"),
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

        let pipe_up897 = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "sony_up897_thermal",
            include_str!("../shaders/sony_up897_thermal.wgsl"),
        );
        let pipe_se9 = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "sansui_se9_servo",
            include_str!("../shaders/sansui_se9_servo.wgsl"),
        );
        let pipe_sh8066 = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "technics_sh8066_touch",
            include_str!("../shaders/technics_sh8066_touch.wgsl"),
        );
        let pipe_dn60 = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "klark_dn60_rt60",
            include_str!("../shaders/klark_dn60_rt60.wgsl"),
        );
        let pipe_rolly = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "sony_rolly_kinetic",
            include_str!("../shaders/sony_rolly_kinetic.wgsl"),
        );

        Self {
            bgl,
            pipe_up897,
            pipe_se9,
            pipe_sh8066,
            pipe_dn60,
            pipe_rolly,
        }
    }

    fn pipeline_for(&self, kind: HardwareDisplayKind) -> wgpu::ComputePipeline {
        match kind {
            HardwareDisplayKind::SonyUp897Thermal => self.pipe_up897.clone(),
            HardwareDisplayKind::SansuiSe9Servo => self.pipe_se9.clone(),
            HardwareDisplayKind::TechnicsSh8066Touch => self.pipe_sh8066.clone(),
            HardwareDisplayKind::KlarkDn60Rt60 => self.pipe_dn60.clone(),
            HardwareDisplayKind::SonyRollyKinetic => self.pipe_rolly.clone(),
            _ => self.pipe_up897.clone(),
        }
    }
}

impl DisplayProvider for Wave16FlagshipProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind.is_wave16_flagship_console()
            && kind != HardwareDisplayKind::TechnicsSh8066Touch
            && kind != HardwareDisplayKind::SansuiSe9Servo
            && kind != HardwareDisplayKind::KlarkDn60Rt60
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_wave16_display_tex"),
            size: wgpu::Extent3d {
                width: W16_DISP_W,
                height: W16_DISP_H,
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
            label: Some("sonora_wave16_uniform"),
            size: std::mem::size_of::<Wave16FlagshipUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let data_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wave16_data"),
            size: (MAX_BUF_VEC4 * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave16_bg"),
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
        let vram_bytes = (W16_DISP_W * W16_DISP_H) as u64 * 8
            + std::mem::size_of::<Wave16FlagshipUniform>() as u64
            + (MAX_BUF_VEC4 * 16) as u64;

        let mut mem_ref_30 = [0.42_f32; BANDS_30];
        for (i, m) in mem_ref_30.iter_mut().enumerate() {
            *m = 0.36 + 0.14 * (i as f32 * 0.24).sin();
        }

        let _ = BEZEL_SAFE_INSET_PX;
        Box::new(Wave16FlagshipController {
            kind,
            width: W16_DISP_W,
            height: W16_DISP_H,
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
            master_volume_norm: 0.5,
            hold_toggle: false,
            mode_toggle: false,
            dsp_graphic_eq: [0.0; 10],
            // UP-897MD params
            up897_char_contrast: 1.25,
            up897_scroll_rate: 1.0,
            up897_polarity: 0, // 0=silver-halide paper, 1=dark radiology film
            // SE-9 params
            se9_curve_mode: 2, // Loudness default for vivid spline
            se9_step_db: 1.0,
            se9_mesh_glow: 1.0,
            // SH-8066 params
            sh8066_curve_preset: 1,
            sh8066_eq_blend: 0.55,
            sh8066_dyn_window: 30.0,
            // DN60 params
            dn60_ballistics: 1, // 0=Fast, 1=RMS Slow, 2=RT60 Audit
            dn60_scale_div: 1.0,
            dn60_a_weight: 0, // 0=Flat, 1=A-Weight
            // Rolly params
            rolly_wing_gain: 1.15,
            rolly_oel_palette: 0,
            rolly_ring_focus: 0.45,
            // Shared physics state
            smooth_l: [0.0; BANDS_64],
            smooth_r: [0.0; BANDS_64],
            peak_l: [0.0; BANDS_64],
            peak_r: [0.0; BANDS_64],
            timer_l: [0.0; BANDS_64],
            timer_r: [0.0; BANDS_64],
            rt60_est: [0.0; BANDS_30],
            mem_ref_30,
            servo_l: [0.5; BANDS_16],
            servo_r: [0.5; BANDS_16],
            sono_rows: vec![[0.0_f32; BANDS_64]; SONO_ROWS],
            sono_scroll_acc: 0.0,
            wing_angle_l: 0.14,
            wing_angle_r: 0.14,
            gpu_buf: vec![[0.0_f32; 4]; MAX_BUF_VEC4],
            last_bounce: DiegeticBounceLight::default(),
        })
    }
}

pub struct Wave16FlagshipController {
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
    dsp_graphic_eq: [f32; 10],
    // UP-897MD
    up897_char_contrast: f32,
    up897_scroll_rate: f32,
    up897_polarity: usize,
    // SE-9
    se9_curve_mode: usize,
    se9_step_db: f32,
    se9_mesh_glow: f32,
    // SH-8066
    sh8066_curve_preset: usize,
    sh8066_eq_blend: f32,
    sh8066_dyn_window: f32,
    // DN60
    dn60_ballistics: usize,
    dn60_scale_div: f32,
    dn60_a_weight: usize,
    // Rolly
    rolly_wing_gain: f32,
    rolly_oel_palette: usize,
    rolly_ring_focus: f32,
    // Runtime buffers
    smooth_l: [f32; BANDS_64],
    smooth_r: [f32; BANDS_64],
    peak_l: [f32; BANDS_64],
    peak_r: [f32; BANDS_64],
    timer_l: [f32; BANDS_64],
    timer_r: [f32; BANDS_64],
    rt60_est: [f32; BANDS_30],
    mem_ref_30: [f32; BANDS_30],
    servo_l: [f32; BANDS_16],
    servo_r: [f32; BANDS_16],
    sono_rows: Vec<[f32; BANDS_64]>,
    sono_scroll_acc: f32,
    wing_angle_l: f32,
    wing_angle_r: f32,
    gpu_buf: Vec<[f32; 4]>,
    last_bounce: DiegeticBounceLight,
}

impl Wave16FlagshipController {
    fn update_up897(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> Wave16FlagshipUniform {
        let mut live_row = [0.0_f32; BANDS_64];
        let mut max_e = 0.0_f32;
        let mut avg = 0.0_f32;
        let alpha = 1.0 - (-dt * 12.0).exp();

        for bi in 0..BANDS_64 {
            let e = sample_cqt_64(snap, bi);
            let db_norm = e.clamp(0.0, 1.0).powf(0.72);
            self.smooth_l[bi] += (db_norm - self.smooth_l[bi]) * alpha;
            update_peak_hold(
                self.smooth_l[bi],
                &mut self.peak_l[bi],
                &mut self.timer_l[bi],
                0.85,
                0.24,
                dt,
                self.hold_toggle,
            );
            live_row[bi] = self.smooth_l[bi];
            max_e = max_e.max(e);
            avg += self.smooth_l[bi];
            self.gpu_buf[RTA_BASE + bi] = [
                self.smooth_l[bi],
                self.peak_l[bi],
                db_norm,
                self.peak_l[bi],
            ];
        }
        avg /= BANDS_64 as f32;

        if !self.hold_toggle {
            self.sono_scroll_acc += dt.max(0.016) * self.up897_scroll_rate * 125.0;
            let mut shifts = 0usize;
            while self.sono_scroll_acc >= 1.0 && shifts < 4 {
                self.sono_scroll_acc -= 1.0;
                self.sono_rows.remove(0);
                self.sono_rows.push(live_row);
                shifts += 1;
            }
            if shifts == 4 {
                self.sono_scroll_acc = self.sono_scroll_acc.fract();
            }
        }

        for r in 0..SONO_ROWS {
            let src_row = &self.sono_rows[r];
            for q in 0..SONO_ROW_VEC4 {
                let b = q * 4;
                self.gpu_buf[r * SONO_ROW_VEC4 + q] = [
                    src_row[b],
                    src_row[b + 1],
                    src_row[b + 2],
                    src_row[b + 3],
                ];
            }
        }

        let pk_db = db_from_lin(max_e);
        let film = self.up897_polarity > 0;
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.008, 0.088, 0.23],
            color_power: if film {
                [0.24, 0.72, 0.96, 0.14 + 0.44 * avg]
            } else {
                [0.92, 0.88, 0.76, 0.14 + 0.42 * avg]
            },
        };

        Wave16FlagshipUniform {
            params_a: [
                self.up897_char_contrast,
                self.up897_scroll_rate,
                self.up897_polarity as f32,
                if self.hold_toggle { 0.0 } else { 1.0 },
            ],
            params_b: [self.sono_scroll_acc, 1.0, pk_db, avg],
            aux_a: [self.time_sec, (max_e * 1.15).clamp(0.0, 1.0), 1.0, 0.0],
            label_a: pack_ascii8(if film { "FILM NEG" } else { "HALIDE P" }),
            label_b: pack_ascii8(&format!("CTR{:4.2}", self.up897_char_contrast)),
            label_c: pack_ascii8(&format!("P{:5.1}dB", pk_db)),
            label_d: pack_ascii8(&format!("SPD{:4.2}", self.up897_scroll_rate)),
            ..Default::default()
        }
    }

    fn update_se9(
        &mut self,
        queue: &wgpu::Queue,
        mut scene: Option<&mut GlbScene>,
        dt: f32,
        snap: &AudioFrameSnapshot,
    ) -> Wave16FlagshipUniform {
        let curve_idx = self.se9_curve_mode.min(SE9_COMPU_CURVES.len() - 1);
        let curve = &SE9_COMPU_CURVES[curve_idx];
        let alpha = 1.0 - (-dt * 14.0).exp();
        let servo_alpha = 1.0 - (-dt * 6.5).exp();
        let mut avg = 0.0_f32;
        let mut max_e = 0.0_f32;
        let mut max_delta_db = 0.0_f32;

        for bi in 0..BANDS_16 {
            let u = bi as f32 / (BANDS_16 - 1) as f32;
            let (_, el, er) = sample_log_lr(snap, u);
            self.smooth_l[bi] += (el - self.smooth_l[bi]) * alpha;
            self.smooth_r[bi] += (er - self.smooth_r[bi]) * alpha;
            update_peak_hold(
                self.smooth_l[bi],
                &mut self.peak_l[bi],
                &mut self.timer_l[bi],
                0.75,
                0.32,
                dt,
                self.hold_toggle,
            );
            update_peak_hold(
                self.smooth_r[bi],
                &mut self.peak_r[bi],
                &mut self.timer_r[bi],
                0.75,
                0.32,
                dt,
                self.hold_toggle,
            );
            avg += 0.5 * (self.smooth_l[bi] + self.smooth_r[bi]);
            max_e = max_e.max(self.smooth_l[bi].max(self.smooth_r[bi]));

            let eq_idx = ((bi as f32 / 15.0) * 9.0).round() as usize;
            let comp_db = (curve[bi] + self.dsp_graphic_eq[eq_idx.min(9)] * 0.6).clamp(-12.0, 12.0);
            let comp_norm = (comp_db + 12.0) / 24.0;

            let mut target_l = comp_norm;
            let mut target_r = (comp_norm + (self.smooth_r[bi] - self.smooth_l[bi]) * 0.25).clamp(0.0, 0.95);
            if let Some(sc) = scene.as_deref() {
                if let Some(fi) = (0..8usize).find(|&i| (i * 15) / 7 == bi) {
                    if let Some(mv) = sc.control_manual_value(&format!("Fader_L{fi}")) {
                        target_l = mv;
                    }
                    if let Some(mv) = sc.control_manual_value(&format!("Fader_R{fi}")) {
                        target_r = mv;
                    }
                }
            }

            self.servo_l[bi] += (target_l - self.servo_l[bi]) * servo_alpha;
            self.servo_r[bi] += (target_r - self.servo_r[bi]) * servo_alpha;
            let delta_db = sanitize_signed_zero((self.servo_l[bi] - self.servo_r[bi]) * 24.0);
            max_delta_db = max_delta_db.max(delta_db.abs());

            self.gpu_buf[bi] = [
                self.smooth_l[bi],
                self.peak_l[bi],
                self.smooth_r[bi],
                self.peak_r[bi],
            ];
            self.gpu_buf[16 + bi] = [
                self.servo_l[bi],
                self.servo_r[bi],
                comp_norm,
                delta_db,
            ];
        }
        if let Some(sc) = scene.as_deref_mut() {
            for fi in 0..8usize {
                let ci = (fi * 15) / 7;
                let lname = format!("Fader_L{fi}");
                let rname = format!("Fader_R{fi}");
                if sc.control_manual_value(&lname).is_none() {
                    let y_l = (self.servo_l[ci] - 0.5) * 0.028;
                    let _ = sc.stage_node_articulation(
                        &lname,
                        Vec3::new(0.0, y_l, 0.0),
                        Vec3::ONE,
                        [1.0, 0.25 + 0.75 * self.smooth_l[ci], 0.0, 0.0],
                    );
                }
                if sc.control_manual_value(&rname).is_none() {
                    let y_r = (self.servo_r[ci] - 0.5) * 0.028;
                    let _ = sc.stage_node_articulation(
                        &rname,
                        Vec3::new(0.0, y_r, 0.0),
                        Vec3::ONE,
                        [1.0, 0.25 + 0.75 * self.smooth_r[ci], 0.0, 0.0],
                    );
                }
            }
            sc.flush_articulated_batches(queue);
        }

        avg /= BANDS_16 as f32;
        let mode_lbl = match curve_idx {
            0 => "FLAT AEQ",
            1 => "ROOM CMP",
            2 => "LOUDNESS",
            _ => "JDM CURV",
        };
        let pk_db = db_from_lin(max_e);
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [-0.08, 0.022, 0.115, 0.30],
            color_power: [0.16, 0.90, 0.92, 0.14 + 0.44 * avg],
        };

        Wave16FlagshipUniform {
            params_a: [
                curve_idx as f32,
                self.se9_step_db,
                self.se9_mesh_glow,
                if self.hold_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [self.time_sec, avg, pk_db, max_delta_db],
            label_a: pack_ascii8(mode_lbl),
            label_b: pack_ascii8(&format!("RES {:1.0}dB", self.se9_step_db)),
            label_c: pack_ascii8(&format!("D{:4.1}dB", sanitize_signed_zero(max_delta_db))),
            label_d: pack_ascii8(&format!("P{:5.1}dB", pk_db)),
            ..Default::default()
        }
    }

    fn update_sh8066(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> Wave16FlagshipUniform {
        let curve_idx = self.sh8066_curve_preset.min(SH8066_PRESET_CURVES.len() - 1);
        let curve = &SH8066_PRESET_CURVES[curve_idx];
        let alpha = 1.0 - (-dt * 15.0).exp();
        let mut avg = 0.0_f32;
        let mut max_eq_db = 0.0_f32;

        for bi in 0..BANDS_24 {
            let u = bi as f32 / (BANDS_24 - 1) as f32;
            let (_, el, er) = sample_log_lr(snap, u);
            let e = 0.5 * (el + er);
            // Scale against selected dynamic window (20 / 30 / 45 dB)
            let db = 20.0 * e.max(1.0e-4).log10();
            let norm = ((db + self.sh8066_dyn_window) / self.sh8066_dyn_window).clamp(0.0, 1.0);
            self.smooth_l[bi] += (norm - self.smooth_l[bi]) * alpha;
            update_peak_hold(
                self.smooth_l[bi],
                &mut self.peak_l[bi],
                &mut self.timer_l[bi],
                0.70,
                0.30,
                dt,
                self.hold_toggle,
            );
            let cf = u * 11.0;
            let c0 = (cf.floor() as usize).min(11);
            let c1 = (c0 + 1).min(11);
            let eq_db = curve[c0] + (curve[c1] - curve[c0]) * (cf - c0 as f32);
            let eqp = (self.smooth_l[bi] + (eq_db / 24.0) * 0.55).clamp(0.0, 0.98);
            avg += self.smooth_l[bi];
            max_eq_db = max_eq_db.max(eq_db.abs());
            self.gpu_buf[bi] = [self.smooth_l[bi], self.peak_l[bi], eqp, e];
        }
        avg /= BANDS_24 as f32;

        for ci in 0..BANDS_12 {
            let u = ci as f32 / (BANDS_12 - 1) as f32;
            let (_, el, er) = sample_log_lr(snap, u);
            let band_e = 0.5 * (el + er);
            let eq_db = (curve[ci] + self.dsp_graphic_eq[(ci * 9 / 11).min(9)] * 0.5).clamp(-12.0, 12.0);
            let node_n = (eq_db + 12.0) / 24.0;
            self.gpu_buf[24 + ci] = [band_e.clamp(0.0, 1.0), node_n, self.peak_l[ci * 2], 0.0];
        }

        let curve_lbl = match curve_idx {
            0 => "FLAT EQ",
            1 => "VOCAL EQ",
            2 => "WARM TLT",
            _ => "AIR LIFT",
        };
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [-0.06, 0.009, 0.088, 0.24],
            color_power: [0.22, 0.86, 0.80, 0.14 + 0.44 * avg],
        };

        Wave16FlagshipUniform {
            params_a: [
                curve_idx as f32,
                self.sh8066_eq_blend,
                self.sh8066_dyn_window,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [self.time_sec, sanitize_signed_zero(max_eq_db), avg, 0.0],
            label_a: pack_ascii8(&format!("WIN {:2.0}dB", self.sh8066_dyn_window)),
            label_b: pack_ascii8(&format!("BLND{:3.0}%", self.sh8066_eq_blend * 100.0)),
            label_c: pack_ascii8(curve_lbl),
            label_d: pack_ascii8(&format!("EQ+{:4.1}", sanitize_signed_zero(max_eq_db))),
            ..Default::default()
        }
    }

    fn update_dn60(&mut self, dt: f32, snap: &AudioFrameSnapshot) -> Wave16FlagshipUniform {
        let fast_tau = match self.dn60_ballistics {
            0 => 18.0,
            1 => 6.0,
            _ => 3.0,
        };
        let alpha = 1.0 - (-dt * fast_tau).exp();
        let a_wt = self.dn60_a_weight > 0;
        let dyn_span = if self.dn60_scale_div > 1.5 { 48.0 } else { 24.0 };
        let mut overall_sq = 0.0_f32;
        let mut avg_rt60 = 0.0_f32;
        let mut avg = 0.0_f32;

        for bi in 0..BANDS_30 {
            let f_hz = ISO_30_FREQS[bi];
            let u = (f_hz / 20.0).log10() / 3.0;
            let (_, el, er) = sample_log_lr(snap, u);
            let mut lin = 0.5 * (el + er);
            if a_wt {
                let aw_lin = 10.0_f32.powf(iec_a_weighting_db(f_hz) / 20.0);
                lin = (lin * aw_lin).clamp(0.0, 1.25);
            }
            let db = 20.0 * lin.max(1.0e-4).log10();
            let norm = ((db + dyn_span) / dyn_span).clamp(0.0, 1.0);
            let prev = self.smooth_l[bi];
            self.smooth_l[bi] += (norm - self.smooth_l[bi]) * alpha;
            update_peak_hold(
                self.smooth_l[bi],
                &mut self.peak_l[bi],
                &mut self.timer_l[bi],
                1.0,
                0.24,
                dt,
                self.hold_toggle,
            );
            let inst_rt60 = estimate_rt60_sec(prev.max(0.02), self.smooth_l[bi].max(0.02), dt);
            let target_rt = if self.peak_l[bi] < 0.004 && self.smooth_l[bi] < 0.004 {
                0.0
            } else if self.dn60_ballistics == 2 {
                (inst_rt60 * 0.65 + (0.62 + 0.52 * (1.0 - u)) * 0.35).clamp(0.2, 3.0)
            } else {
                (0.45 + 1.15 * self.peak_l[bi] * (1.0 - u * 0.38)).clamp(0.2, 3.0)
            };
            self.rt60_est[bi] += (target_rt - self.rt60_est[bi]) * (1.0 - (-dt * 4.0).exp());
            let rt_norm = ((self.rt60_est[bi] - 0.2) / 2.8).clamp(0.0, 1.0);

            overall_sq += lin * lin;
            avg_rt60 += self.rt60_est[bi];
            avg += self.smooth_l[bi];
            self.gpu_buf[bi] = [
                self.smooth_l[bi],
                self.peak_l[bi],
                self.mem_ref_30[bi],
                rt_norm,
            ];
        }
        let ov_rms = (overall_sq / BANDS_30 as f32).sqrt().max(1.0e-4);
        let ov_db = db_from_lin(ov_rms);
        let ov_norm = ((ov_db + dyn_span) / dyn_span).clamp(0.0, 1.0);
        self.smooth_r[0] += (ov_norm - self.smooth_r[0]) * alpha;
        update_peak_hold(
            self.smooth_r[0],
            &mut self.peak_r[0],
            &mut self.timer_r[0],
            1.0,
            0.22,
            dt,
            self.hold_toggle,
        );
        avg_rt60 /= BANDS_30 as f32;
        avg /= BANDS_30 as f32;
        self.gpu_buf[30] = [
            self.smooth_r[0],
            self.peak_r[0],
            0.52,
            ((avg_rt60 - 0.2) / 2.8).clamp(0.0, 1.0),
        ];

        let ball_lbl = match self.dn60_ballistics {
            0 => "FAST RTA",
            1 => "RMS SLOW",
            _ => "RT60 AUD",
        };
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [-0.02, 0.012, 0.115, 0.30],
            color_power: [1.00, 0.24, 0.14, 0.14 + 0.44 * avg],
        };

        Wave16FlagshipUniform {
            params_a: [
                self.dn60_ballistics as f32,
                self.dn60_scale_div,
                self.dn60_a_weight as f32,
                if self.dn60_ballistics == 2 { 1.0 } else { 0.0 },
            ],
            params_b: [self.time_sec, ov_db, avg_rt60, if self.hold_toggle { 1.0 } else { 0.0 }],
            label_a: pack_ascii8(ball_lbl),
            label_b: pack_ascii8(&format!("{:1.0}dB/DIV", self.dn60_scale_div)),
            label_c: pack_ascii8(if a_wt { "A-WEIGHT" } else { "FLAT LIN" }),
            label_d: pack_ascii8(&format!("RT {:4.2}s", avg_rt60)),
            ..Default::default()
        }
    }

    fn update_rolly(
        &mut self,
        queue: &wgpu::Queue,
        scene: Option<&mut GlbScene>,
        dt: f32,
        snap: &AudioFrameSnapshot,
    ) -> Wave16FlagshipUniform {
        let alpha = 1.0 - (-dt * 15.0).exp();
        let mut avg = 0.0_f32;
        let mut side_sum = 0.0_f32;
        let mut mid_sum = 0.0_f32;
        let mut sub_l_sq = 0.0_f32;
        let mut sub_r_sq = 0.0_f32;
        let mut sub_lr = 0.0_f32;

        for bi in 0..BANDS_32 {
            let u = bi as f32 / (BANDS_32 - 1) as f32;
            let (freq_hz, el, er) = sample_log_lr(snap, u);
            self.smooth_l[bi] += (el - self.smooth_l[bi]) * alpha;
            self.smooth_r[bi] += (er - self.smooth_r[bi]) * alpha;
            update_peak_hold(
                self.smooth_l[bi],
                &mut self.peak_l[bi],
                &mut self.timer_l[bi],
                0.70,
                0.30,
                dt,
                self.hold_toggle,
            );
            update_peak_hold(
                self.smooth_r[bi],
                &mut self.peak_r[bi],
                &mut self.timer_r[bi],
                0.70,
                0.30,
                dt,
                self.hold_toggle,
            );
            let m = 0.5 * (self.smooth_l[bi] + self.smooth_r[bi]);
            let s = (self.smooth_l[bi] - self.smooth_r[bi]).abs();
            avg += m;
            mid_sum += m;
            side_sum += s;
            if freq_hz <= 130.0 {
                sub_l_sq += self.smooth_l[bi] * self.smooth_l[bi];
                sub_r_sq += self.smooth_r[bi] * self.smooth_r[bi];
                sub_lr += self.smooth_l[bi] * self.smooth_r[bi];
            }
            self.gpu_buf[bi] = [
                self.smooth_l[bi],
                self.peak_l[bi],
                self.smooth_r[bi],
                self.peak_r[bi],
            ];
        }
        avg /= BANDS_32 as f32;
        let mid_rms = mid_sum / BANDS_32 as f32;
        let side_rms = side_sum / BANDS_32 as f32;
        let sub_corr = (sub_lr / (sub_l_sq * sub_r_sq).sqrt().max(1.0e-5)).clamp(-1.0, 1.0);
        let beat_p = fin0(snap.downbeat_pulse).max(fin0(snap.fast_transient)).clamp(0.0, 1.0);

        // 32-sector polar azimuth plume & harmonic beat-pulse rings
        for si in 0..32 {
            let ang = (si as f32 / 32.0) * std::f32::consts::TAU - std::f32::consts::PI;
            let wave_l = (ang.cos().max(0.0)) * self.smooth_l[si];
            let wave_r = ((-ang.cos()).max(0.0)) * self.smooth_r[si];
            let az_m = (0.28 + 0.72 * (wave_l + wave_r + 0.35 * self.smooth_l[(si * 3) % 32]))
                .clamp(0.0, 1.0);
            let cqt_i = (si * 84 / 32).min(83);
            let hm = (fin0(snap.cqt_harmonic_84[cqt_i]) + 0.16 * beat_p).clamp(0.0, 1.0);
            self.gpu_buf[32 + si] = [az_m, hm, sub_corr, beat_p];
        }

        // Articulate physical opposing acoustic wing hoods on Sony Rolly studio core
        let wing_l_tgt = (0.12 + (side_rms * 2.1 + mid_rms * 0.55) * self.rolly_wing_gain)
            .clamp(0.0, 0.92);
        let wing_r_tgt = (0.12 + (side_rms * 2.1 + mid_rms * 0.55 + beat_p * 0.18) * self.rolly_wing_gain)
            .clamp(0.0, 0.92);
        let wa = 1.0 - (-dt * 10.0).exp();
        self.wing_angle_l += (wing_l_tgt - self.wing_angle_l) * wa;
        self.wing_angle_r += (wing_r_tgt - self.wing_angle_r) * wa;

        if let Some(sc) = scene {
            if sc.control_manual_value("Wing_Left").is_none() {
                let _ = sc.set_node_rotation(queue, "Wing_Left", Quat::from_rotation_z(self.wing_angle_l * 0.58));
                let _ = sc.set_node_translation(queue, "Wing_Left", Vec3::new(self.wing_angle_l * 0.011, 0.0, 0.0));
            }
            if sc.control_manual_value("Wing_Right").is_none() {
                let _ = sc.set_node_rotation(queue, "Wing_Right", Quat::from_rotation_z(self.wing_angle_r * 0.58));
                let _ = sc.set_node_translation(queue, "Wing_Right", Vec3::new(self.wing_angle_r * 0.011, 0.0, 0.0));
            }
        }

        let pal_lbl = match self.rolly_oel_palette {
            0 => "OEL WHT",
            1 => "CYN-VLT",
            _ => "WRM GLD",
        };
        let bounce_rgb = match self.rolly_oel_palette {
            0 => [0.76, 0.90, 1.00],
            1 => [0.42, 0.62, 1.00],
            _ => [1.00, 0.72, 0.28],
        };
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, -0.012, 0.088, 0.24],
            color_power: [bounce_rgb[0], bounce_rgb[1], bounce_rgb[2], 0.15 + 0.50 * avg],
        };

        Wave16FlagshipUniform {
            params_a: [
                self.rolly_wing_gain,
                self.rolly_oel_palette as f32,
                self.rolly_ring_focus,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [self.time_sec, self.wing_angle_l, self.wing_angle_r, sub_corr],
            aux_a: [mid_rms, side_rms, beat_p, avg],
            label_a: pack_ascii8(pal_lbl),
            label_b: pack_ascii8(&format!("WNG {:3.0}%", self.wing_angle_l * 100.0)),
            label_c: pack_ascii8(&format!("C {:+4.2}", sanitize_signed_zero(sub_corr))),
            label_d: pack_ascii8(&format!("RNG {:3.0}%", self.rolly_ring_focus * 100.0)),
            ..Default::default()
        }
    }
}

impl DisplayController for Wave16FlagshipController {
    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        scene: Option<&mut GlbScene>,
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
            crate::displays::controller::damp_slice_f32(&mut self.smooth_l, damp);
            crate::displays::controller::damp_slice_f32(&mut self.smooth_r, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_l, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_r, damp);
            crate::displays::controller::damp_slice_f32(&mut self.timer_l, damp);
            crate::displays::controller::damp_slice_f32(&mut self.timer_r, damp);
            crate::displays::controller::damp_slice_f32(&mut self.rt60_est, damp);
            crate::displays::controller::damp_slice_f32(&mut self.servo_l, damp);
            crate::displays::controller::damp_slice_f32(&mut self.servo_r, damp);
            for row in &mut self.sono_rows { crate::displays::controller::damp_slice_f32(row, damp); }
            self.wing_angle_l *= damp; if self.wing_angle_l.abs() < 1.0e-4 { self.wing_angle_l = 0.0; }
            self.wing_angle_r *= damp; if self.wing_angle_r.abs() < 1.0e-4 { self.wing_angle_r = 0.0; }
        }

        let u = match self.kind {
            HardwareDisplayKind::SonyUp897Thermal => self.update_up897(dt, snap),
            HardwareDisplayKind::SansuiSe9Servo => self.update_se9(queue, scene, dt, snap),
            HardwareDisplayKind::TechnicsSh8066Touch => self.update_sh8066(dt, snap),
            HardwareDisplayKind::KlarkDn60Rt60 => self.update_dn60(dt, snap),
            HardwareDisplayKind::SonyRollyKinetic => self.update_rolly(queue, scene, dt, snap),
            _ => Wave16FlagshipUniform::default(),
        };

        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(&self.data_buf, 0, bytemuck::cast_slice(&self.gpu_buf));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave16_compute_pass"),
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
            crate::displays::controller::create_display_target(device, "sonora_wave16_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave16_native_bg"),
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
            match (id, val) {
                ("up897_char_contrast", PresetParamValue::Float(v)) => {
                    self.up897_char_contrast = fin0(v).clamp(0.55, 2.10);
                }
                ("up897_scroll_rate", PresetParamValue::Float(v)) => {
                    self.up897_scroll_rate = fin0(v).clamp(0.35, 2.20);
                }
                ("up897_polarity", PresetParamValue::Choice(i)) => {
                    self.up897_polarity = i.min(1);
                }
                ("up897_polarity", PresetParamValue::Float(v)) => {
                    self.up897_polarity = if v >= 0.5 { 1 } else { 0 };
                }
                ("se9_curve_mode", PresetParamValue::Choice(i)) => {
                    self.se9_curve_mode = i.min(3);
                }
                ("se9_step_db", PresetParamValue::Choice(i)) => {
                    self.se9_step_db = [1.0, 2.0, 3.0][i.min(2)];
                }
                ("se9_mesh_glow", PresetParamValue::Float(v)) => {
                    self.se9_mesh_glow = fin0(v).clamp(0.40, 1.80);
                }
                ("sh8066_curve_preset", PresetParamValue::Choice(i)) => {
                    self.sh8066_curve_preset = i.min(3);
                }
                ("sh8066_eq_blend", PresetParamValue::Float(v)) => {
                    self.sh8066_eq_blend = fin0(v).clamp(0.0, 1.0);
                }
                ("sh8066_dyn_window", PresetParamValue::Choice(i)) => {
                    self.sh8066_dyn_window = [20.0, 30.0, 45.0][i.min(2)];
                }
                ("dn60_ballistics", PresetParamValue::Choice(i)) => {
                    self.dn60_ballistics = i.min(2);
                }
                ("dn60_scale_div", PresetParamValue::Choice(i)) => {
                    self.dn60_scale_div = if i == 0 { 1.0 } else { 2.0 };
                }
                ("dn60_a_weight", PresetParamValue::Choice(i)) => {
                    self.dn60_a_weight = i.min(1);
                }
                ("dn60_a_weight", PresetParamValue::Bool(b)) => {
                    self.dn60_a_weight = usize::from(b);
                }
                ("rolly_wing_gain", PresetParamValue::Float(v)) => {
                    self.rolly_wing_gain = fin0(v).clamp(0.40, 2.00);
                }
                ("rolly_oel_palette", PresetParamValue::Choice(i)) => {
                    self.rolly_oel_palette = i.min(2);
                }
                ("rolly_ring_focus", PresetParamValue::Float(v)) => {
                    self.rolly_ring_focus = fin0(v).clamp(0.0, 1.0);
                }
                _ => {}
            }
        }
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.hold_toggle = state.dbfb_enabled;
        self.mode_toggle = state.soundfield.venue != SoundfieldVenue::Bypass;
        self.dsp_graphic_eq = state.graphic_eq_db;
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        self.master_volume_norm = norm.clamp(0.0, 1.0);
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        self.last_bounce
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        match self.kind {
            HardwareDisplayKind::SonyUp897Thermal => vec![
                ("up897_char_contrast".into(), self.up897_char_contrast),
                ("up897_scroll_rate".into(), self.up897_scroll_rate),
                ("up897_polarity".into(), self.up897_polarity as f32),
            ],
            HardwareDisplayKind::SansuiSe9Servo => vec![
                ("se9_curve_mode".into(), self.se9_curve_mode as f32),
                ("se9_step_db".into(), self.se9_step_db),
                ("se9_mesh_glow".into(), self.se9_mesh_glow),
            ],
            HardwareDisplayKind::TechnicsSh8066Touch => vec![
                ("sh8066_curve_preset".into(), self.sh8066_curve_preset as f32),
                ("sh8066_eq_blend".into(), self.sh8066_eq_blend),
                ("sh8066_dyn_window".into(), self.sh8066_dyn_window),
            ],
            HardwareDisplayKind::KlarkDn60Rt60 => vec![
                ("dn60_ballistics".into(), self.dn60_ballistics as f32),
                ("dn60_scale_div".into(), self.dn60_scale_div),
                ("dn60_a_weight".into(), self.dn60_a_weight as f32),
            ],
            HardwareDisplayKind::SonyRollyKinetic => vec![
                ("rolly_wing_gain".into(), self.rolly_wing_gain),
                ("rolly_oel_palette".into(), self.rolly_oel_palette as f32),
                ("rolly_ring_focus".into(), self.rolly_ring_focus),
            ],
            _ => Vec::new(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sanitize_signed_zero_eliminates_negative_zero() {
        assert_eq!(format!("{:+4.1}", sanitize_signed_zero(-0.02)), "+0.0");
        assert_eq!(format!("{:+4.1}", sanitize_signed_zero(-0.0)), "+0.0");
        assert_eq!(format!("{:+4.1}", sanitize_signed_zero(-1.2)), "-1.2");
    }

    #[test]
    fn iec_a_weighting_matches_reference_landmarks() {
        assert!(iec_a_weighting_db(1000.0).abs() < 0.15);
        assert!((iec_a_weighting_db(100.0) - (-19.1)).abs() < 0.5);
        assert!(iec_a_weighting_db(3150.0) > 1.0);
    }

    #[test]
    fn rt60_estimator_clamps_within_physical_bounds() {
        assert!((0.2..=3.0).contains(&estimate_rt60_sec(0.8, 0.79, 0.016)));
        assert!((0.2..=3.0).contains(&estimate_rt60_sec(0.9, 0.1, 0.016)));
        assert!((0.2..=3.0).contains(&estimate_rt60_sec(0.2, 0.8, 0.016)));
    }

    #[test]
    fn wave16_wgsl_shaders_avoid_reserved_identifiers() {
        let reserved = [
            "target", "filter", "mod", "ref", "sample", "matrix", "active", "char", "final",
            "from", "self", "type", "override", "box", "match",
        ];
        let shaders = [
            ("sony_up897_thermal", include_str!("../shaders/sony_up897_thermal.wgsl")),
            ("sansui_se9_servo", include_str!("../shaders/sansui_se9_servo.wgsl")),
            ("technics_sh8066_touch", include_str!("../shaders/technics_sh8066_touch.wgsl")),
            ("klark_dn60_rt60", include_str!("../shaders/klark_dn60_rt60.wgsl")),
            ("sony_rolly_kinetic", include_str!("../shaders/sony_rolly_kinetic.wgsl")),
        ];
        for (name, src) in shaders {
            for line in src.lines() {
                let code = line.split("//").next().unwrap_or("");
                for kw in reserved {
                    let needle_let = format!("let {kw} ");
                    let needle_var = format!("var {kw} ");
                    let needle_let_c = format!("let {kw}:");
                    let needle_var_c = format!("var {kw}:");
                    let needle_fn = format!("fn {kw}(");
                    assert!(
                        !code.contains(&needle_let)
                            && !code.contains(&needle_var)
                            && !code.contains(&needle_let_c)
                            && !code.contains(&needle_var_c)
                            && !code.contains(&needle_fn),
                        "{name}.wgsl uses reserved WGSL identifier '{kw}' in: {code}"
                    );
                }
            }
        }
    }
}
