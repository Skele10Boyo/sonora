use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, sanitize_signed_zero_eps, AudioFrameSnapshot, ChordQuality, DspChainState,
    HardwareDisplayKind, PresetParamValue, SoundfieldVenue, CQT_BINS,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::DiegeticBounceLight;

pub const W09_DPX_W: u32 = 1280;
pub const W09_DPX_H: u32 = 512;
pub const W09_RGB_W: u32 = 1536;
pub const W09_RGB_H: u32 = 512;
pub const W09_SDR_W: u32 = 1280;
pub const W09_SDR_H: u32 = 512;
pub const W09_SPIRAL_W: u32 = 1024;
pub const W09_SPIRAL_H: u32 = 1024;
pub const W09_TONAL_W: u32 = 1280;
pub const W09_TONAL_H: u32 = 512;

const DPX_GRID_W: usize = 512;
const DPX_GRID_H: usize = 256;
const DPX_BINS: usize = 512;

const RGB_RING_COLS: usize = 768;
const RGB_RTA_BANDS: usize = 32;

const SDR_WF_W: usize = 512;
const SDR_WF_H: usize = 192;

const TONAL_BANDS: usize = 64;

/// 144-byte 16-byte-aligned uniform shared by all 5 Wave 09 mastering/DJ/RF/optical display shaders.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct MasteringWave09Uniform {
    pub params_a: [f32; 4],
    pub params_b: [f32; 4],
    pub aux_a: [f32; 4],
    pub aux_b: [f32; 4],
    pub aux_c: [f32; 4],
    pub label_a: [u32; 4],
    pub label_b: [u32; 4],
    pub label_c: [u32; 4],
    /// `[phosphor_core, graticule_exc, rta_tilt_norm, 0.0]`
    pub tuning: [f32; 4],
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

fn note_name(root: u8) -> &'static str {
    match root % 12 {
        0 => "C",
        1 => "C#",
        2 => "D",
        3 => "D#",
        4 => "E",
        5 => "F",
        6 => "F#",
        7 => "G",
        8 => "G#",
        9 => "A",
        10 => "A#",
        _ => "B",
    }
}

fn chord_suffix(q: ChordQuality) -> &'static str {
    match q {
        ChordQuality::Major => "MAJ",
        ChordQuality::Minor => "MIN",
        ChordQuality::Diminished => "DIM",
        ChordQuality::Augmented => "AUG",
        ChordQuality::None => "",
    }
}

fn venue_to_tonal_profile(venue: SoundfieldVenue) -> u32 {
    match venue {
        SoundfieldVenue::OperaHouse
        | SoundfieldVenue::Hall1
        | SoundfieldVenue::JazzClub
        | SoundfieldVenue::Church => 1,
        SoundfieldVenue::Stadium => 2,
        SoundfieldVenue::Studio | SoundfieldVenue::Bypass | SoundfieldVenue::CustomIr => 0,
    }
}

fn tonal_windows_for_profile(profile: u32) -> ([f32; 4], [f32; 4]) {
    match profile {
        1 => ([0.32, 0.44, 0.40, 0.24], [0.54, 0.68, 0.62, 0.44]), // ACOUSTIC
        2 => ([0.56, 0.32, 0.36, 0.34], [0.82, 0.52, 0.58, 0.58]), // CLUB
        _ => ([0.42, 0.36, 0.34, 0.28], [0.66, 0.56, 0.56, 0.50]), // MODERN
    }
}

fn make_bgl(device: &wgpu::Device, label: &str, entries: &[wgpu::BindGroupLayoutEntry]) -> wgpu::BindGroupLayout {
    device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some(label),
        entries,
    })
}

fn bgl_tex_out(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::StorageTexture {
            access: wgpu::StorageTextureAccess::WriteOnly,
            format: wgpu::TextureFormat::Rgba16Float,
            view_dimension: wgpu::TextureViewDimension::D2,
        },
        count: None,
    }
}

fn bgl_uniform(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Uniform,
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn bgl_storage(binding: u32, read_only: bool) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Buffer {
            ty: wgpu::BufferBindingType::Storage { read_only },
            has_dynamic_offset: false,
            min_binding_size: None,
        },
        count: None,
    }
}

fn build_compute_pipe(
    device: &wgpu::Device,
    audio_group0: &AudioGroup0Resources,
    bgl1: &wgpu::BindGroupLayout,
    shader: &wgpu::ShaderModule,
    entry: &str,
    label: &str,
) -> wgpu::ComputePipeline {
    let layout = audio_group0.create_preset_pipeline_layout(device, &[bgl1]);
    device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
        label: Some(label),
        layout: Some(&layout),
        module: shader,
        entry_point: Some(entry),
        compilation_options: Default::default(),
        cache: None,
    })
}

pub struct MasteringWave09Pipelines {
    bgl_dpx: wgpu::BindGroupLayout,
    bgl_rgb: wgpu::BindGroupLayout,
    bgl_sdr: wgpu::BindGroupLayout,
    bgl_spiral: wgpu::BindGroupLayout,
    bgl_tonal: wgpu::BindGroupLayout,
    pipe_dpx_accum: wgpu::ComputePipeline,
    pipe_dpx_render: wgpu::ComputePipeline,
    pipe_rgb: wgpu::ComputePipeline,
    pipe_sdr: wgpu::ComputePipeline,
    pipe_spiral: wgpu::ComputePipeline,
    pipe_tonal: wgpu::ComputePipeline,
}

impl MasteringWave09Pipelines {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl_dpx = make_bgl(
            device,
            "sonora_w09_dpx_bgl",
            &[bgl_tex_out(0), bgl_uniform(1), bgl_storage(2, false), bgl_storage(3, true)],
        );
        let bgl_rgb = make_bgl(
            device,
            "sonora_w09_rgb_bgl",
            &[bgl_tex_out(0), bgl_uniform(1), bgl_storage(2, true), bgl_storage(3, true)],
        );
        let bgl_sdr = make_bgl(
            device,
            "sonora_w09_sdr_bgl",
            &[bgl_tex_out(0), bgl_uniform(1), bgl_storage(2, true), bgl_storage(3, true)],
        );
        let bgl_spiral = make_bgl(
            device,
            "sonora_w09_spiral_bgl",
            &[bgl_tex_out(0), bgl_uniform(1), bgl_storage(2, true)],
        );
        let bgl_tonal = make_bgl(
            device,
            "sonora_w09_tonal_bgl",
            &[bgl_tex_out(0), bgl_uniform(1), bgl_storage(2, true)],
        );

        let sh_dpx = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("w09_dpx_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/dpx_tektronix_rsa5126b.wgsl").into(),
            ),
        });
        let sh_rgb = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("w09_rgb_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/rgb_pioneer_club_deck.wgsl").into(),
            ),
        });
        let sh_sdr = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("w09_sdr_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/sdr_panadapter_waterfall.wgsl").into(),
            ),
        });
        let sh_spiral = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("w09_spiral_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/optic_harmonic_spiral.wgsl").into(),
            ),
        });
        let sh_tonal = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("w09_tonal_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/mastering_tonal_balance.wgsl").into(),
            ),
        });

        Self {
            pipe_dpx_accum: build_compute_pipe(device, audio_group0, &bgl_dpx, &sh_dpx, "dpx_accumulate", "pipe_w09_dpx_accum"),
            pipe_dpx_render: build_compute_pipe(device, audio_group0, &bgl_dpx, &sh_dpx, "main", "pipe_w09_dpx_render"),
            pipe_rgb: build_compute_pipe(device, audio_group0, &bgl_rgb, &sh_rgb, "main", "pipe_w09_rgb"),
            pipe_sdr: build_compute_pipe(device, audio_group0, &bgl_sdr, &sh_sdr, "main", "pipe_w09_sdr"),
            pipe_spiral: build_compute_pipe(device, audio_group0, &bgl_spiral, &sh_spiral, "main", "pipe_w09_spiral"),
            pipe_tonal: build_compute_pipe(device, audio_group0, &bgl_tonal, &sh_tonal, "main", "pipe_w09_tonal"),
            bgl_dpx,
            bgl_rgb,
            bgl_sdr,
            bgl_spiral,
            bgl_tonal,
        }
    }

    pub fn create_runtime(&self, device: &wgpu::Device, kind: HardwareDisplayKind) -> MasteringWave09Runtime {
        let (w, h, bgl, buf_a_size, buf_b_size) = match kind {
            HardwareDisplayKind::DpxTektronixRsa5126B => (
                W09_DPX_W,
                W09_DPX_H,
                &self.bgl_dpx,
                (DPX_GRID_W * DPX_GRID_H * 4) as u64,
                Some((DPX_BINS * 16) as u64),
            ),
            HardwareDisplayKind::RgbPioneerClubDeck => (
                W09_RGB_W,
                W09_RGB_H,
                &self.bgl_rgb,
                (RGB_RING_COLS * 16) as u64,
                Some((RGB_RTA_BANDS * 8) as u64),
            ),
            HardwareDisplayKind::SdrPanadapterWaterfall => (
                W09_SDR_W,
                W09_SDR_H,
                &self.bgl_sdr,
                (SDR_WF_W * SDR_WF_H * 4) as u64,
                Some((DPX_BINS * 8) as u64),
            ),
            HardwareDisplayKind::OpticHarmonicSpiral => (
                W09_SPIRAL_W,
                W09_SPIRAL_H,
                &self.bgl_spiral,
                (CQT_BINS * 8) as u64,
                None,
            ),
            _ => (
                W09_TONAL_W,
                W09_TONAL_H,
                &self.bgl_tonal,
                (TONAL_BANDS * 8) as u64,
                None,
            ),
        };

        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_w09_display_tex"),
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

        let uniform_size = std::mem::size_of::<MasteringWave09Uniform>() as u64;
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_w09_uniform"),
            size: uniform_size,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let buf_a = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_w09_storage_a"),
            size: buf_a_size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let buf_b = buf_b_size.map(|sz| {
            device.create_buffer(&wgpu::BufferDescriptor {
                label: Some("sonora_w09_storage_b"),
                size: sz,
                usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
                mapped_at_creation: false,
            })
        });

        let mut entries = vec![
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
                resource: buf_a.as_entire_binding(),
            },
        ];
        if let Some(ref b) = buf_b {
            entries.push(wgpu::BindGroupEntry {
                binding: 3,
                resource: b.as_entire_binding(),
            });
        }
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_w09_bg"),
            layout: bgl,
            entries: &entries,
        });

        let vram_bytes = (w * h * 8) as u64
            + uniform_size
            + buf_a_size
            + buf_b_size.unwrap_or(0);

        MasteringWave09Runtime {
            kind,
            width: w,
            height: h,
            _tex: tex,
            view,
            bg,
            uniform_buf,
            buf_a,
            buf_b,
            vram_bytes,
            silence_sec: 0.0,
            master_volume_norm: 0.72,
            dsp_bypass: true,
            dbfb_active: false,
            surround_active: false,
            venue_code: SoundfieldVenue::Bypass,
            anim_time_sec: 0.0,
            frame_seq: 0,
            // DPX state
            dpx_center_shift: 0.0,
            dpx_span_zoom: 1.0,
            dpx_ref_dbm: 0.0,
            dpx_max_hold: vec![0.08; DPX_BINS],
            dpx_avg: vec![0.08; DPX_BINS],
            // RGB DJ Deck state
            rgb_zoom: 1.0,
            rgb_head: 0,
            rgb_seeded: false,
            rgb_ring: vec![[0.0; 4]; RGB_RING_COLS],
            rgb_rta: [0.0; RGB_RTA_BANDS],
            rgb_rta_peak: [0.0; RGB_RTA_BANDS],
            // SDR Panadapter / Waterfall state
            vfo_center_norm: 0.50,
            vfo_bw_khz: 2.8,
            pbt_offset_norm: 0.0,
            sdr_wf_head: 0,
            sdr_seeded: false,
            sdr_wf: vec![0.0; SDR_WF_W * SDR_WF_H],
            sdr_pan_peak: vec![0.08; DPX_BINS],
            // Harmonic Spiral state
            spiral_gain: 1.05,
            spiral_tilt: 0.0,
            spiral_fil_gain: 1.0,
            spiral_smooth: [0.0; CQT_BINS],
            spiral_peak: [0.0; CQT_BINS],
            // Tonal Balance state
            tonal_profile_idx: 0,
            tonal_cur: [0.0; TONAL_BANDS],
            tonal_peak: [0.0; TONAL_BANDS],
            tonal_reg_ema: [0.52, 0.46, 0.44, 0.38],
            tuning: [0.36, 0.55, 0.50],
            rta_tilt_db: 3.0,
            bounce_energy: 0.0,
        }
    }

    pub fn resize_runtime(
        &self,
        device: &wgpu::Device,
        rt: &mut MasteringWave09Runtime,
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
            crate::displays::controller::create_display_target(device, "sonora_w09_native", w, h);
        let bgl = match rt.kind {
            HardwareDisplayKind::DpxTektronixRsa5126B => &self.bgl_dpx,
            HardwareDisplayKind::RgbPioneerClubDeck => &self.bgl_rgb,
            HardwareDisplayKind::SdrPanadapterWaterfall => &self.bgl_sdr,
            HardwareDisplayKind::OpticHarmonicSpiral => &self.bgl_spiral,
            _ => &self.bgl_tonal,
        };
        let mut entries = vec![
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
                resource: rt.buf_a.as_entire_binding(),
            },
        ];
        if let Some(ref b) = rt.buf_b {
            entries.push(wgpu::BindGroupEntry {
                binding: 3,
                resource: b.as_entire_binding(),
            });
        }
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_w09_bg_native"),
            layout: bgl,
            entries: &entries,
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
        rt: &mut MasteringWave09Runtime,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        let u = rt.step_and_upload(queue, snap, dt_sec);
        queue.write_buffer(&rt.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_w09_compute_pass"),
            timestamp_writes: None,
        });
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &rt.bg, &[]);

        match rt.kind {
            HardwareDisplayKind::DpxTektronixRsa5126B => {
                pass.set_pipeline(&self.pipe_dpx_accum);
                pass.dispatch_workgroups(
                    (DPX_GRID_W as u32).div_ceil(16),
                    (DPX_GRID_H as u32).div_ceil(16),
                    1,
                );
                pass.set_pipeline(&self.pipe_dpx_render);
                pass.dispatch_workgroups(rt.width.div_ceil(16), rt.height.div_ceil(16), 1);
            }
            HardwareDisplayKind::RgbPioneerClubDeck => {
                pass.set_pipeline(&self.pipe_rgb);
                pass.dispatch_workgroups(rt.width.div_ceil(16), rt.height.div_ceil(16), 1);
            }
            HardwareDisplayKind::SdrPanadapterWaterfall => {
                pass.set_pipeline(&self.pipe_sdr);
                pass.dispatch_workgroups(rt.width.div_ceil(16), rt.height.div_ceil(16), 1);
            }
            HardwareDisplayKind::OpticHarmonicSpiral => {
                pass.set_pipeline(&self.pipe_spiral);
                pass.dispatch_workgroups(rt.width.div_ceil(16), rt.height.div_ceil(16), 1);
            }
            _ => {
                pass.set_pipeline(&self.pipe_tonal);
                pass.dispatch_workgroups(rt.width.div_ceil(16), rt.height.div_ceil(16), 1);
            }
        }
    }
}

pub struct MasteringWave09Runtime {
    pub kind: HardwareDisplayKind,
    pub width: u32,
    pub height: u32,
    _tex: wgpu::Texture,
    pub view: wgpu::TextureView,
    bg: wgpu::BindGroup,
    uniform_buf: wgpu::Buffer,
    buf_a: wgpu::Buffer,
    buf_b: Option<wgpu::Buffer>,
    pub vram_bytes: u64,
    pub master_volume_norm: f32,
    dsp_bypass: bool,
    dbfb_active: bool,
    surround_active: bool,
    venue_code: SoundfieldVenue,
    anim_time_sec: f32,
    frame_seq: u32,
    // DPX
    dpx_center_shift: f32,
    dpx_span_zoom: f32,
    dpx_ref_dbm: f32,
    dpx_max_hold: Vec<f32>,
    dpx_avg: Vec<f32>,
    // RGB
    rgb_zoom: f32,
    rgb_head: usize,
    rgb_seeded: bool,
    rgb_ring: Vec<[f32; 4]>,
    rgb_rta: [f32; RGB_RTA_BANDS],
    rgb_rta_peak: [f32; RGB_RTA_BANDS],
    // SDR
    vfo_center_norm: f32,
    vfo_bw_khz: f32,
    pbt_offset_norm: f32,
    sdr_wf_head: usize,
    sdr_seeded: bool,
    sdr_wf: Vec<f32>,
    sdr_pan_peak: Vec<f32>,
    // Spiral
    spiral_gain: f32,
    spiral_tilt: f32,
    spiral_fil_gain: f32,
    spiral_smooth: [f32; CQT_BINS],
    spiral_peak: [f32; CQT_BINS],
    // Tonal
    tonal_profile_idx: u32,
    tonal_cur: [f32; TONAL_BANDS],
    tonal_peak: [f32; TONAL_BANDS],
    tonal_reg_ema: [f32; 4],
    pub tuning: [f32; 3],
    pub rta_tilt_db: f32,
    pub bounce_energy: f32,
    silence_sec: f32,
}

impl MasteringWave09Runtime {
    pub fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                match id {
                    "phosphor_core" => self.tuning[0] = fin0(v).clamp(0.0, 1.0),
                    "graticule_exc" => self.tuning[1] = fin0(v).clamp(0.0, 1.0),
                    "rta_tilt" => {
                        self.rta_tilt_db = fin0(v).clamp(0.0, 6.0);
                        self.tuning[2] = (self.rta_tilt_db / 6.0).clamp(0.0, 1.0);
                    }
                    _ => {}
                }
            }
        }
    }

    pub fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("phosphor_core".into(), self.tuning[0]),
            ("graticule_exc".into(), self.tuning[1]),
            ("rta_tilt".into(), self.rta_tilt_db),
        ]
    }

    pub fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let color = match self.kind {
            HardwareDisplayKind::DpxTektronixRsa5126B => [0.18, 0.88, 0.96],
            HardwareDisplayKind::RgbPioneerClubDeck => [0.96, 0.34, 0.52],
            HardwareDisplayKind::SdrPanadapterWaterfall => [0.20, 0.78, 1.00],
            HardwareDisplayKind::OpticHarmonicSpiral => [0.24, 0.92, 0.84],
            _ => [0.26, 0.86, 0.94],
        };
        DiegeticBounceLight {
            pos_radius: [0.0, 0.05, 0.16, 0.50],
            color_power: [color[0], color[1], color[2], 0.06 + 0.58 * self.bounce_energy.clamp(0.0, 1.0)],
        }
    }

    pub fn dpx_center_shift(&self) -> f32 {
        self.dpx_center_shift
    }

    pub fn dpx_span_zoom(&self) -> f32 {
        self.dpx_span_zoom
    }

    pub fn dpx_ref_dbm(&self) -> f32 {
        self.dpx_ref_dbm
    }

    pub fn vfo_center_norm(&self) -> f32 {
        self.vfo_center_norm
    }

    pub fn vfo_bw_khz(&self) -> f32 {
        self.vfo_bw_khz
    }

    pub fn tonal_profile_idx(&self) -> u32 {
        self.tonal_profile_idx
    }

    pub fn tonal_target_windows(&self) -> ([f32; 4], [f32; 4]) {
        tonal_windows_for_profile(self.tonal_profile_idx)
    }

    pub fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.dsp_bypass = state.dsp_bypass;
        self.dbfb_active = state.dbfb_enabled;
        self.surround_active = state.soundfield.venue != SoundfieldVenue::Bypass;
        self.venue_code = state.soundfield.venue;

        let g1 = fin0(state.parametric_eq_l[1].gain_db).clamp(-12.0, 12.0);
        let g2 = fin0(state.parametric_eq_l[2].gain_db).clamp(-12.0, 12.0);
        let g3 = fin0(state.parametric_eq_l[3].gain_db).clamp(-12.0, 12.0);
        let n2 = (g2 / 24.0 + 0.5).clamp(0.0, 1.0);
        let n3 = (g3 / 24.0 + 0.5).clamp(0.0, 1.0);
        let vol = fin0(self.master_volume_norm).clamp(0.0, 1.0);

        match self.kind {
            HardwareDisplayKind::DpxTektronixRsa5126B => {
                self.dpx_center_shift = ((g2 / 12.0) * 0.32).clamp(-0.32, 0.32);
                self.dpx_span_zoom = (1.0 + n3 * 2.0).clamp(1.0, 3.0);
                self.dpx_ref_dbm = (-20.0 + vol * 30.0).clamp(-20.0, 10.0);
            }
            HardwareDisplayKind::RgbPioneerClubDeck => {
                self.rgb_zoom = (0.65 + n2 * 1.20).clamp(0.65, 1.85);
            }
            HardwareDisplayKind::SdrPanadapterWaterfall => {
                self.vfo_center_norm = (0.14 + n2 * 0.72).clamp(0.14, 0.86);
                self.pbt_offset_norm = (g1 / 12.0).clamp(-1.0, 1.0);
                self.vfo_bw_khz = (2.8 + n3 * (15.0 - 2.8)).clamp(2.8, 15.0);
            }
            HardwareDisplayKind::OpticHarmonicSpiral => {
                self.spiral_gain = (0.65 + vol * 1.15).clamp(0.5, 2.0);
                self.spiral_tilt = (g1 / 12.0) * 3.0;
                self.spiral_fil_gain = (0.20 + n3 * 1.60).clamp(0.0, 2.0);
            }
            _ => {
                self.tonal_profile_idx = venue_to_tonal_profile(state.soundfield.venue);
            }
        }
    }

    pub fn set_master_volume_norm(&mut self, norm: f32) {
        self.master_volume_norm = fin0(norm).clamp(0.0, 1.0);
        match self.kind {
            HardwareDisplayKind::DpxTektronixRsa5126B => {
                self.dpx_ref_dbm = (-20.0 + self.master_volume_norm * 30.0).clamp(-20.0, 10.0);
            }
            HardwareDisplayKind::OpticHarmonicSpiral => {
                self.spiral_gain = (0.65 + self.master_volume_norm * 1.15).clamp(0.5, 2.0);
            }
            _ => {}
        }
    }

    pub fn step_and_upload(
        &mut self,
        queue: &wgpu::Queue,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) -> MasteringWave09Uniform {
        let dt = fin0(dt_sec).clamp(0.0, 0.25);
        if crate::displays::controller::is_snapshot_silent(snap) {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }
        if self.silence_sec > 0.10 {
            let damp = (-dt / 0.040).exp();
            crate::displays::controller::damp_slice_f32(&mut self.dpx_max_hold, damp);
            crate::displays::controller::damp_slice_f32(&mut self.dpx_avg, damp);
            for slot in &mut self.rgb_ring {
                crate::displays::controller::damp_slice_f32(slot, damp);
            }
            crate::displays::controller::damp_slice_f32(&mut self.rgb_rta, damp);
            crate::displays::controller::damp_slice_f32(&mut self.rgb_rta_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.sdr_wf, damp);
            crate::displays::controller::damp_slice_f32(&mut self.sdr_pan_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.spiral_smooth, damp);
            crate::displays::controller::damp_slice_f32(&mut self.spiral_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.tonal_cur, damp);
            crate::displays::controller::damp_slice_f32(&mut self.tonal_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.tonal_reg_ema, damp);
            self.bounce_energy *= damp;
            if self.bounce_energy < 1.0e-4 { self.bounce_energy = 0.0; }
        }
        let _t_scale = 1.0 - ((self.silence_sec - 0.08) / 0.18).clamp(0.0, 1.0);
        self.anim_time_sec = (self.anim_time_sec + dt * _t_scale) % 3600.0;
        self.frame_seq = self.frame_seq.wrapping_add(1);
        let tr = fin0(snap.fast_transient).clamp(0.0, 1.0);
        let tilt_delta_db = self.rta_tilt_db - 3.0;
        let tilt_gain = |u01: f32| -> f32 {
            10.0_f32.powf((tilt_delta_db * (u01 - 0.5) * 2.0) / 20.0)
        };
        let e_mid: f32 = snap
            .bands_64_mid
            .iter()
            .enumerate()
            .map(|(i, &v)| (fin0(v) * tilt_gain(i as f32 / 63.0)).clamp(0.0, 1.0))
            .sum::<f32>()
            / 64.0;
        let e_target = (e_mid * 1.15 + tr * 0.20).clamp(0.0, 1.0);
        self.bounce_energy = (self.bounce_energy + (e_target - self.bounce_energy) * 0.28).clamp(0.0, 1.0);

        match self.kind {
            HardwareDisplayKind::DpxTektronixRsa5126B => {
                let mut trace = vec![[0.0_f32; 4]; DPX_BINS];
                let mut peak_bin = 256usize;
                let mut peak_val = 0.0_f32;
                let ref_shift = self.dpx_ref_dbm * 0.008;
                for x in 0..DPX_BINS {
                    let u = x as f32 / (DPX_BINS - 1) as f32;
                    let src_u = (0.5 + (u - 0.5) / self.dpx_span_zoom + self.dpx_center_shift)
                        .clamp(0.0, 1.0);
                    let sb = (src_u * 511.0).round() as usize;
                    let raw = (fin0(snap.bands_512_mid[sb]) * tilt_gain(u)).clamp(0.0, 1.0);
                    let cur = (raw * 0.94 - ref_shift).clamp(0.0, 0.97);
                    self.dpx_avg[x] = self.dpx_avg[x] * 0.90 + cur * 0.10;
                    if cur >= self.dpx_max_hold[x] {
                        self.dpx_max_hold[x] = cur;
                    } else {
                        self.dpx_max_hold[x] = (self.dpx_max_hold[x] - 0.08 * dt).max(cur);
                    }
                    if cur > peak_val {
                        peak_val = cur;
                        peak_bin = x;
                    }
                    trace[x] = [cur, self.dpx_max_hold[x], self.dpx_avg[x], tr];
                }
                if let Some(ref b) = self.buf_b {
                    queue.write_buffer(b, 0, bytemuck::cast_slice(&trace));
                }
                let mkr_u = peak_bin as f32 / (DPX_BINS - 1) as f32;
                let mkr_mhz = 2400.0 + (mkr_u - 0.5) * 85.0 / self.dpx_span_zoom + self.dpx_center_shift * 200.0;
                let mkr_dbm = (-100.0 + peak_val * 100.0 + self.dpx_ref_dbm * 0.5).clamp(-100.0, 10.0);
                MasteringWave09Uniform {
                    params_a: [
                        fin0(self.dpx_center_shift),
                        fin0(self.dpx_span_zoom),
                        fin0(self.dpx_ref_dbm),
                        if self.dbfb_active { 1.0 } else { 0.0 },
                    ],
                    params_b: [
                        fin0(self.anim_time_sec),
                        if self.dsp_bypass { 1.0 } else { 0.0 },
                        tr,
                        if self.surround_active { 1.0 } else { 0.0 },
                    ],
                    aux_a: [fin0(mkr_u), fin0(mkr_dbm), fin0(mkr_mhz), self.frame_seq as f32],
                    aux_b: [0.0; 4],
                    aux_c: [0.0; 4],
                    label_a: pack_ascii8(&format!("{:6.1}M", sanitize_signed_zero_eps(mkr_mhz, 0.05))),
                    label_b: pack_ascii8(&format!("{:5.1}dB", sanitize_signed_zero_eps(mkr_dbm, 0.05))),
                    label_c: pack_ascii8(&format!("{:+5.1}dBm", sanitize_signed_zero_eps(self.dpx_ref_dbm, 0.05))),
                    tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
                }
            }
            HardwareDisplayKind::RgbPioneerClubDeck => {
                // Tri-band split across 512 log-spaced bands (20 Hz..20 kHz):
                // Low <250 Hz [0..186], Mid 250..2.5 kHz [187..356], High >2.5 kHz [357..511]
                let band_avg = |lo: usize, hi: usize| -> f32 {
                    let mut sum = 0.0_f32;
                    let mut pk = 0.0_f32;
                    let cnt = (hi - lo + 1) as f32;
                    for i in lo..=hi {
                        let v = fin0(snap.bands_512_mid[i]).clamp(0.0, 1.0);
                        sum += v;
                        if v > pk { pk = v; }
                    }
                    (sum / cnt * 0.48 + pk * 0.52).clamp(0.0, 1.0)
                };
                let low = (band_avg(0, 186) * 1.24).clamp(0.0, 0.97);
                let mid = (band_avg(187, 356) * 1.18).clamp(0.0, 0.86);
                let high = (band_avg(357, 511) * 1.28).clamp(0.0, 0.76);
                self.rgb_seeded = true;
                self.rgb_head = (self.rgb_head + 1) % RGB_RING_COLS;
                if self.silence_sec > 0.10 {
                    self.rgb_ring[self.rgb_head] = [0.0, 0.0, 0.0, 0.0];
                } else {
                    self.rgb_ring[self.rgb_head] = [low, mid, high, tr];
                }
                queue.write_buffer(&self.buf_a, 0, bytemuck::cast_slice(&self.rgb_ring));

                let mut rta_packed = [[0.0_f32; 2]; RGB_RTA_BANDS];
                for b in 0..RGB_RTA_BANDS {
                    let i0 = (b * 64) / RGB_RTA_BANDS;
                    let lv = (fin0(snap.bands_64_mid[i0.min(63)]) * tilt_gain(b as f32 / (RGB_RTA_BANDS - 1) as f32)).clamp(0.0, 0.98);
                    self.rgb_rta[b] = self.rgb_rta[b] * 0.45 + lv * 0.55;
                    if self.rgb_rta[b] >= self.rgb_rta_peak[b] {
                        self.rgb_rta_peak[b] = self.rgb_rta[b];
                    } else {
                        self.rgb_rta_peak[b] = (self.rgb_rta_peak[b] - 0.35 * dt).max(self.rgb_rta[b]);
                    }
                    rta_packed[b] = [self.rgb_rta[b], self.rgb_rta_peak[b]];
                }
                if let Some(ref b) = self.buf_b {
                    queue.write_buffer(b, 0, bytemuck::cast_slice(&rta_packed));
                }

                let silent_rest = self.silence_sec > 0.45;
                let rest_snap = AudioFrameSnapshot::default();
                let bpm = if silent_rest {
                    fin0(rest_snap.bpm).clamp(60.0, 200.0)
                } else {
                    fin0(snap.bpm).clamp(60.0, 200.0)
                };
                let crest = if silent_rest {
                    fin0(rest_snap.crest_factor_db).clamp(3.0, 24.0)
                } else {
                    fin0(snap.crest_factor_db).clamp(3.0, 24.0)
                };
                let key_str = if silent_rest {
                    format!(
                        "{}{}",
                        note_name(rest_snap.dominant_key_root),
                        if rest_snap.dominant_key_minor { "m" } else { "" }
                    )
                } else {
                    format!(
                        "{}{}",
                        note_name(snap.dominant_key_root),
                        if snap.dominant_key_minor { "m" } else { "" }
                    )
                };
                MasteringWave09Uniform {
                    params_a: [
                        fin0(self.rgb_zoom),
                        self.rgb_head as f32,
                        bpm,
                        fin0(snap.beat_phase).clamp(0.0, 1.0),
                    ],
                    params_b: [
                        fin0(self.anim_time_sec),
                        if self.dsp_bypass { 1.0 } else { 0.0 },
                        tr,
                        crest,
                    ],
                    aux_a: [
                        snap.dominant_key_root as f32,
                        if snap.dominant_key_minor { 1.0 } else { 0.0 },
                        fin0(snap.downbeat_pulse).clamp(0.0, 1.0),
                        (if self.dbfb_active { 1.0 } else { 0.0 }) + (if self.surround_active { 2.0 } else { 0.0 }),
                    ],
                    aux_b: [0.0; 4],
                    aux_c: [0.0; 4],
                    label_a: pack_ascii8(&format!("{:5.1}", sanitize_signed_zero_eps(bpm, 0.05))),
                    label_b: pack_ascii8(&key_str),
                    label_c: pack_ascii8(&format!("{:4.1}dB", sanitize_signed_zero_eps(crest, 0.05))),
                    tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
                }
            }
            HardwareDisplayKind::SdrPanadapterWaterfall => {
                self.sdr_seeded = true;
                self.sdr_wf_head = (self.sdr_wf_head + 1) % SDR_WF_H;
                let off = self.sdr_wf_head * SDR_WF_W;
                if self.silence_sec > 0.10 {
                    for x in 0..SDR_WF_W {
                        self.sdr_wf[off + x] = 0.0;
                    }
                } else {
                    for x in 0..SDR_WF_W {
                        let u = x as f32 / (SDR_WF_W - 1) as f32;
                        let base = (fin0(snap.bands_512_mid[x]) * tilt_gain(u)).clamp(0.0, 1.0);
                        self.sdr_wf[off + x] = (base * 0.92 + tr * 0.12).clamp(0.0, 0.99);
                    }
                }
                queue.write_buffer(&self.buf_a, 0, bytemuck::cast_slice(&self.sdr_wf));

                let mut pan = [[0.0_f32; 2]; DPX_BINS];
                let vfo_half_bw = ((self.vfo_bw_khz / 96.0).clamp(0.03, 0.36)) * 0.5;
                let mut pb_peak = 0.0_f32;
                let row_off = self.sdr_wf_head * SDR_WF_W;
                for x in 0..DPX_BINS {
                    let u = x as f32 / (DPX_BINS - 1) as f32;
                    let cur = fin0(self.sdr_wf[row_off + x]).clamp(0.0, 0.98);
                    if cur >= self.sdr_pan_peak[x] {
                        self.sdr_pan_peak[x] = cur;
                    } else {
                        self.sdr_pan_peak[x] = (self.sdr_pan_peak[x] - 0.18 * dt).max(cur);
                    }
                    if (u - self.vfo_center_norm).abs() <= vfo_half_bw && cur > pb_peak {
                        pb_peak = cur;
                    }
                    pan[x] = [cur, self.sdr_pan_peak[x]];
                }
                if let Some(ref b) = self.buf_b {
                    queue.write_buffer(b, 0, bytemuck::cast_slice(&pan));
                }

                let vfo_mhz = 14.074 + (self.vfo_center_norm - 0.5) * 0.240;
                let s_meter = (pb_peak * 1.10).clamp(0.0, 0.98);
                let s_lbl = if s_meter > 0.65 {
                    let plus = ((s_meter - 0.65) / 0.35 * 60.0).round() as i32;
                    format!("S9+{plus:02}dB")
                } else {
                    let s_num = (1.0 + s_meter * 12.0).round().clamp(1.0, 9.0) as i32;
                    format!("S{s_num}      ")
                };
                let peak_dbm = -130.0 + pb_peak * 120.0;

                MasteringWave09Uniform {
                    params_a: [
                        fin0(self.vfo_center_norm),
                        fin0((self.vfo_bw_khz / 96.0).clamp(0.03, 0.36)),
                        fin0(self.pbt_offset_norm),
                        self.sdr_wf_head as f32,
                    ],
                    params_b: [
                        fin0(self.anim_time_sec),
                        if self.dsp_bypass { 1.0 } else { 0.0 },
                        tr,
                        s_meter,
                    ],
                    aux_a: [fin0(self.vfo_bw_khz), fin0(vfo_mhz), fin0(peak_dbm), 0.0],
                    aux_b: [0.0; 4],
                    aux_c: [0.0; 4],
                    label_a: pack_ascii8(&format!("{:6.3}M", sanitize_signed_zero_eps(vfo_mhz, 0.0005))),
                    label_b: pack_ascii8(&format!("{:4.1}kHz", sanitize_signed_zero_eps(self.vfo_bw_khz, 0.05))),
                    label_c: pack_ascii8(&s_lbl),
                    tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
                }
            }
            HardwareDisplayKind::OpticHarmonicSpiral => {
                let mut cqt_packed = [[0.0_f32; 2]; CQT_BINS];
                let mut peak_bin = 0usize;
                let mut peak_mag = 0.0_f32;
                for k in 0..CQT_BINS {
                    let oct = k as f32 / 12.0 - 3.0;
                    let tilt = 10.0_f32.powf(((self.spiral_tilt + tilt_delta_db * 0.65) * oct) / 20.0);
                    let raw = (fin0(snap.cqt_84[k]) * tilt).clamp(0.0, 1.0);
                    self.spiral_smooth[k] = self.spiral_smooth[k] * 0.55 + raw * 0.45;
                    if self.spiral_smooth[k] >= self.spiral_peak[k] {
                        self.spiral_peak[k] = self.spiral_smooth[k];
                    } else {
                        self.spiral_peak[k] = (self.spiral_peak[k] - 0.25 * dt).max(self.spiral_smooth[k]);
                    }
                    if self.spiral_smooth[k] > peak_mag {
                        peak_mag = self.spiral_smooth[k];
                        peak_bin = k;
                    }
                    cqt_packed[k] = [self.spiral_smooth[k], self.spiral_peak[k]];
                }
                queue.write_buffer(&self.buf_a, 0, bytemuck::cast_slice(&cqt_packed));

                // Extract top 4 co-active fifth (3f / +19 semitone) harmonic filament pairs
                let mut pairs: Vec<(f32, usize, usize)> = Vec::new();
                for k in 0..(CQT_BINS - 19) {
                    let score = self.spiral_smooth[k] * self.spiral_smooth[k + 19];
                    if score > 0.015 {
                        pairs.push((score, k, k + 19));
                    }
                }
                pairs.sort_by(|a, b| b.0.total_cmp(&a.0));
                let mut p_arr = [0.0_f32; 8];
                let count = pairs.len().min(4);
                for i in 0..count {
                    p_arr[i * 2] = pairs[i].1 as f32;
                    p_arr[i * 2 + 1] = pairs[i].2 as f32;
                }

                let peak_hz = 32.703_197 * 2.0_f32.powf(peak_bin as f32 / 12.0);
                let key_lbl = format!(
                    "{}{}",
                    note_name(snap.dominant_key_root),
                    if snap.dominant_key_minor { "m" } else { " MAJ" }
                );
                let chord_lbl = format!(
                    "{} {}",
                    note_name(snap.dominant_chord_root),
                    chord_suffix(snap.dominant_chord_quality)
                );

                MasteringWave09Uniform {
                    params_a: [
                        fin0(self.spiral_gain),
                        fin0(self.spiral_tilt),
                        fin0(self.spiral_fil_gain),
                        if self.surround_active { 1.0 } else { 0.0 },
                    ],
                    params_b: [
                        fin0(self.anim_time_sec),
                        if self.dsp_bypass { 1.0 } else { 0.0 },
                        tr,
                        snap.dominant_key_root as f32,
                    ],
                    aux_a: [
                        if snap.dominant_key_minor { 1.0 } else { 0.0 },
                        snap.dominant_chord_root as f32,
                        snap.dominant_chord_quality as u8 as f32,
                        count as f32,
                    ],
                    aux_b: [p_arr[0], p_arr[1], p_arr[2], p_arr[3]],
                    aux_c: [p_arr[4], p_arr[5], p_arr[6], p_arr[7]],
                    label_a: pack_ascii8(&key_lbl),
                    label_b: pack_ascii8(&chord_lbl),
                    label_c: pack_ascii8(&format!("{:5.0}Hz", sanitize_signed_zero_eps(peak_hz, 0.5))),
                    tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
                }
            }
            _ => {
                // MasteringTonalBalance: 64-band fine spectrum + 3-second regional EMA bars
                let mut spec_packed = [[0.0_f32; 2]; TONAL_BANDS];
                for b in 0..TONAL_BANDS {
                    let lv = (fin0(snap.bands_64_mid[b]) * tilt_gain(b as f32 / (TONAL_BANDS - 1) as f32)).clamp(0.0, 0.99);
                    self.tonal_cur[b] = self.tonal_cur[b] * 0.45 + lv * 0.55;
                    if self.tonal_cur[b] >= self.tonal_peak[b] {
                        self.tonal_peak[b] = self.tonal_cur[b];
                    } else {
                        self.tonal_peak[b] = (self.tonal_peak[b] - 0.22 * dt).max(self.tonal_cur[b]);
                    }
                    spec_packed[b] = [self.tonal_cur[b], self.tonal_peak[b]];
                }
                queue.write_buffer(&self.buf_a, 0, bytemuck::cast_slice(&spec_packed));

                // Region band slices on 64 log-spaced bands (20 Hz..20 kHz):
                // LOW <250Hz [0..23], LOW-MID 250..2k [24..42], HIGH-MID 2k..8k [43..55], HIGH >8k [56..63]
                let avg_slice = |lo: usize, hi: usize| -> f32 {
                    let mut s = 0.0_f32;
                    for i in lo..=hi {
                        s += self.tonal_cur[i];
                    }
                    (s / (hi - lo + 1) as f32).clamp(0.0, 0.96)
                };
                let inst_reg = [
                    avg_slice(0, 23),
                    avg_slice(24, 42),
                    avg_slice(43, 55),
                    avg_slice(56, 63),
                ];
                let alpha = (dt / 3.0).clamp(0.02, 0.40);
                for r in 0..4 {
                    self.tonal_reg_ema[r] =
                        fin0(self.tonal_reg_ema[r] + (inst_reg[r] - self.tonal_reg_ema[r]) * alpha)
                            .clamp(0.0, 0.96);
                }

                let (win_lo, win_hi) = tonal_windows_for_profile(self.tonal_profile_idx);
                let prof_name = match self.tonal_profile_idx {
                    1 => "ACOUSTIC",
                    2 => "CLUB",
                    _ => "MODERN",
                };
                let crest = fin0(snap.crest_factor_db).clamp(2.0, 24.0);
                let lufs_s = fin0(snap.short_term_lufs).clamp(-70.0, 6.0);
                let lufs_i = fin0(snap.integrated_lufs).clamp(-70.0, 6.0);

                MasteringWave09Uniform {
                    params_a: [self.tonal_profile_idx as f32, crest, lufs_s, lufs_i],
                    params_b: [
                        fin0(self.anim_time_sec),
                        if self.dsp_bypass { 1.0 } else { 0.0 },
                        tr,
                        1.0,
                    ],
                    aux_a: self.tonal_reg_ema,
                    aux_b: win_lo,
                    aux_c: win_hi,
                    label_a: pack_ascii8(prof_name),
                    label_b: pack_ascii8(&format!("{:4.1}dB", sanitize_signed_zero_eps(crest, 0.05))),
                    label_c: pack_ascii8(&format!("{:5.1}", sanitize_signed_zero_eps(lufs_s, 0.05))),
                    tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio_gpu::HeadlessRenderContext;

    #[test]
    fn wave09_uniform_is_144_bytes() {
        assert_eq!(std::mem::size_of::<MasteringWave09Uniform>(), 144);
    }

    #[test]
    fn wave09_signed_zero_readouts_are_sanitized() {
        let s1 = format!("{:+5.1}dBm", sanitize_signed_zero_eps(-0.0001, 0.05));
        let s2 = format!("{:5.1}", sanitize_signed_zero_eps(-0.0001, 0.05));
        assert_eq!(s1, " +0.0dBm");
        assert_eq!(s2, "  0.0");
        assert!(!s1.contains("-0.0") && !s2.contains("-0.0"));
    }

    #[test]
    fn wave09_shaders_compile_under_naga_and_scrub_non_finite_inputs() {
        let ctx = HeadlessRenderContext::new_headless()
            .expect("expected headless Vulkan/Lavapipe adapter");
        let group0 = AudioGroup0Resources::new(&ctx.device);
        let pipes = MasteringWave09Pipelines::new(&ctx.device, &group0);

        let mut bad_snap = AudioFrameSnapshot::default();
        bad_snap.fast_transient = f32::NAN;
        bad_snap.crest_factor_db = f32::INFINITY;
        bad_snap.bpm = f32::NAN;
        bad_snap.beat_phase = f32::NEG_INFINITY;
        bad_snap.short_term_lufs = f32::NAN;
        bad_snap.bands_512_mid[0] = f32::NAN;
        bad_snap.bands_64_mid[1] = f32::INFINITY;
        bad_snap.cqt_84[12] = f32::NAN;

        for kind in [
            HardwareDisplayKind::DpxTektronixRsa5126B,
            HardwareDisplayKind::RgbPioneerClubDeck,
            HardwareDisplayKind::SdrPanadapterWaterfall,
            HardwareDisplayKind::OpticHarmonicSpiral,
            HardwareDisplayKind::MasteringTonalBalance,
        ] {
            let mut rt = pipes.create_runtime(&ctx.device, kind);
            assert!(rt.vram_bytes < 10 * 1024 * 1024, "{kind:?} runtime VRAM too high: {}", rt.vram_bytes);
            let mut dsp = DspChainState::default();
            dsp.dbfb_enabled = true;
            dsp.soundfield = SoundfieldVenue::OperaHouse.default_params();
            dsp.parametric_eq_l[2].gain_db = f32::NAN;
            rt.sync_dsp_state(&dsp);

            let u = rt.step_and_upload(&ctx.queue, &bad_snap, 0.016);
            let words: &[f32] = bytemuck::cast_slice(std::slice::from_ref(&u));
            // First 20 floats are f32 fields (params_a..aux_c)
            for (idx, &v) in words[..20].iter().chain(words[32..36].iter()).enumerate() {
                assert!(v.is_finite(), "non-finite f32 field {idx} on {kind:?}: {v}");
            }
        }
    }

    #[test]
    fn wave09_interactive_dsp_state_shifts_ranges_and_profiles() {
        let ctx = HeadlessRenderContext::new_headless()
            .expect("expected headless Vulkan/Lavapipe adapter");
        let group0 = AudioGroup0Resources::new(&ctx.device);
        let pipes = MasteringWave09Pipelines::new(&ctx.device, &group0);

        let mut dpx = pipes.create_runtime(&ctx.device, HardwareDisplayKind::DpxTektronixRsa5126B);
        let mut dsp = DspChainState::default();
        dsp.parametric_eq_l[2].gain_db = 9.0;
        dsp.parametric_eq_l[3].gain_db = 12.0;
        dpx.set_master_volume_norm(0.90);
        dpx.sync_dsp_state(&dsp);
        assert!(dpx.dpx_center_shift() > 0.15);
        assert!(dpx.dpx_span_zoom() > 2.5);
        assert!(dpx.dpx_ref_dbm() > 5.0);

        let mut sdr = pipes.create_runtime(&ctx.device, HardwareDisplayKind::SdrPanadapterWaterfall);
        dsp.parametric_eq_l[2].gain_db = -7.2;
        dsp.parametric_eq_l[3].gain_db = -10.0;
        sdr.sync_dsp_state(&dsp);
        let vfo_lo = sdr.vfo_center_norm();
        let bw_lo = sdr.vfo_bw_khz();
        dsp.parametric_eq_l[2].gain_db = 7.2;
        dsp.parametric_eq_l[3].gain_db = 10.0;
        sdr.sync_dsp_state(&dsp);
        assert!(sdr.vfo_center_norm() > vfo_lo + 0.35);
        assert!(sdr.vfo_bw_khz() > bw_lo + 8.0);

        let mut ton = pipes.create_runtime(&ctx.device, HardwareDisplayKind::MasteringTonalBalance);
        dsp.soundfield = SoundfieldVenue::Studio.default_params();
        ton.sync_dsp_state(&dsp);
        assert_eq!(ton.tonal_profile_idx(), 0);
        let (lo0, _) = ton.tonal_target_windows();

        dsp.soundfield = SoundfieldVenue::OperaHouse.default_params();
        ton.sync_dsp_state(&dsp);
        assert_eq!(ton.tonal_profile_idx(), 1);
        let (lo1, _) = ton.tonal_target_windows();

        dsp.soundfield = SoundfieldVenue::Stadium.default_params();
        ton.sync_dsp_state(&dsp);
        assert_eq!(ton.tonal_profile_idx(), 2);
        let (lo2, _) = ton.tonal_target_windows();

        assert_ne!(lo0, lo1);
        assert_ne!(lo1, lo2);
    }
}
