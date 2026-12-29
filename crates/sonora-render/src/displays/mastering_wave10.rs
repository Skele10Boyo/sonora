use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, sanitize_signed_zero_eps, AudioFrameSnapshot, ChordQuality, DspChainState,
    HardwareDisplayKind, PresetParamValue, SoundfieldVenue, CQT_BINS,
};
use wgpu::util::DeviceExt;

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::DiegeticBounceLight;

pub const W10_RADAR_W: u32 = 1280;
pub const W10_RADAR_H: u32 = 512;
pub const W10_SPEC_W: u32 = 1536;
pub const W10_SPEC_H: u32 = 512;
pub const W10_VEC_W: u32 = 1024;
pub const W10_VEC_H: u32 = 1024;
pub const W10_CORR_W: u32 = 1280;
pub const W10_CORR_H: u32 = 512;
pub const W10_TONN_W: u32 = 1280;
pub const W10_TONN_H: u32 = 512;

const RADAR_SECTORS: usize = 120;
const RADAR_RTA_BANDS: usize = 32;

const SPEC_WF_COLS: usize = 512;
const SPEC_WF_BINS: usize = 256;
const SPEC_RTA_BANDS: usize = 64;

const VEC_PH_DIM: u32 = 512;
const VEC_RTA_BANDS: usize = 24;

const CORR_BANDS: usize = 8;
const CORR_HIST_COLS: usize = 256;

/// 144-byte 16-byte-aligned uniform shared by all 5 Wave 10 mastering & harmonic display shaders.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct MasteringWave10Uniform {
    pub params_a: [f32; 4],
    pub params_b: [f32; 4],
    pub aux_a: [f32; 4],
    pub aux_b: [f32; 4],
    pub label_a: [u32; 4],
    pub label_b: [u32; 4],
    pub label_c: [u32; 4],
    pub label_d: [u32; 4],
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
        ChordQuality::Major => "MAJOR",
        ChordQuality::Minor => "MINOR",
        ChordQuality::Diminished => "DIM",
        ChordQuality::Augmented => "AUG",
        ChordQuality::None => "",
    }
}

/// ITU-R BS.1770-4 K-weighting approximation factor across log-spaced frequencies (20 Hz..20 kHz).
fn k_weight_gain(freq_hz: f32) -> f32 {
    let rlb = freq_hz * freq_hz / (freq_hz * freq_hz + 38.0 * 38.0);
    let hi_shelf = 1.0 + 0.58 * ((freq_hz / 1681.0).powi(2) / (1.0 + (freq_hz / 1681.0).powi(2)));
    (rlb * hi_shelf).clamp(0.18, 1.58)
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

fn bgl_tex_read(binding: u32) -> wgpu::BindGroupLayoutEntry {
    wgpu::BindGroupLayoutEntry {
        binding,
        visibility: wgpu::ShaderStages::COMPUTE,
        ty: wgpu::BindingType::Texture {
            sample_type: wgpu::TextureSampleType::Float { filterable: false },
            view_dimension: wgpu::TextureViewDimension::D2,
            multisampled: false,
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

fn create_zero_storage(device: &wgpu::Device, label: &str, size_bytes: usize) -> wgpu::Buffer {
    let zeros = vec![0_u8; size_bytes];
    device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some(label),
        contents: &zeros,
        usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
    })
}

fn clear_rgba16_texture(queue: &wgpu::Queue, tex: &wgpu::Texture, w: u32, h: u32) {
    let zeros = vec![0_u8; (w * h * 8) as usize];
    queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: tex,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        &zeros,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(w * 8),
            rows_per_image: Some(h),
        },
        wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
    );
}

pub struct MasteringWave10Pipelines {
    bgl_radar: wgpu::BindGroupLayout,
    bgl_spec: wgpu::BindGroupLayout,
    bgl_vec: wgpu::BindGroupLayout,
    bgl_corr: wgpu::BindGroupLayout,
    bgl_tonn: wgpu::BindGroupLayout,
    pipe_radar: wgpu::ComputePipeline,
    pipe_spec: wgpu::ComputePipeline,
    pipe_vec_decay: wgpu::ComputePipeline,
    pipe_vec_splat: wgpu::ComputePipeline,
    pipe_vec_commit: wgpu::ComputePipeline,
    pipe_vec_render: wgpu::ComputePipeline,
    pipe_corr: wgpu::ComputePipeline,
    pipe_tonn: wgpu::ComputePipeline,
}

impl MasteringWave10Pipelines {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl_radar = make_bgl(
            device,
            "sonora_w10_radar_bgl",
            &[bgl_tex_out(0), bgl_uniform(1), bgl_storage(2, true), bgl_storage(3, true)],
        );
        let bgl_spec = make_bgl(
            device,
            "sonora_w10_spec_bgl",
            &[bgl_tex_out(0), bgl_uniform(1), bgl_storage(2, true), bgl_storage(3, true)],
        );
        let bgl_vec = make_bgl(
            device,
            "sonora_w10_vec_bgl",
            &[
                bgl_tex_out(0),
                bgl_uniform(1),
                bgl_tex_read(2),
                bgl_tex_out(3),
                bgl_storage(4, false),
                bgl_storage(5, true),
            ],
        );
        let bgl_corr = make_bgl(
            device,
            "sonora_w10_corr_bgl",
            &[bgl_tex_out(0), bgl_uniform(1), bgl_storage(2, true), bgl_storage(3, true)],
        );
        let bgl_tonn = make_bgl(
            device,
            "sonora_w10_tonn_bgl",
            &[bgl_tex_out(0), bgl_uniform(1), bgl_storage(2, true), bgl_storage(3, true)],
        );

        let sh_radar = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("w10_radar_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/mastering_loudness_radar.wgsl").into(),
            ),
        });
        let sh_spec = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("w10_spec_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/mastering_log_spectrogram.wgsl").into(),
            ),
        });
        let sh_vec = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("w10_vec_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/mastering_ms_vectorscope.wgsl").into(),
            ),
        });
        let sh_corr = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("w10_corr_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/mastering_multiband_correlometer.wgsl").into(),
            ),
        });
        let sh_tonn = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("w10_tonn_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/harmonic_euler_tonnetz.wgsl").into(),
            ),
        });

        Self {
            pipe_radar: build_compute_pipe(device, audio_group0, &bgl_radar, &sh_radar, "main", "pipe_w10_radar"),
            pipe_spec: build_compute_pipe(device, audio_group0, &bgl_spec, &sh_spec, "main", "pipe_w10_spec"),
            pipe_vec_decay: build_compute_pipe(device, audio_group0, &bgl_vec, &sh_vec, "vec_decay", "pipe_w10_vec_decay"),
            pipe_vec_splat: build_compute_pipe(device, audio_group0, &bgl_vec, &sh_vec, "vec_splat", "pipe_w10_vec_splat"),
            pipe_vec_commit: build_compute_pipe(device, audio_group0, &bgl_vec, &sh_vec, "vec_commit", "pipe_w10_vec_commit"),
            pipe_vec_render: build_compute_pipe(device, audio_group0, &bgl_vec, &sh_vec, "main", "pipe_w10_vec_render"),
            pipe_corr: build_compute_pipe(device, audio_group0, &bgl_corr, &sh_corr, "main", "pipe_w10_corr"),
            pipe_tonn: build_compute_pipe(device, audio_group0, &bgl_tonn, &sh_tonn, "main", "pipe_w10_tonn"),
            bgl_radar,
            bgl_spec,
            bgl_vec,
            bgl_corr,
            bgl_tonn,
        }
    }

    pub fn create_runtime(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        kind: HardwareDisplayKind,
    ) -> MasteringWave10Runtime {
        let (w, h, bgl, buf_a_sz, buf_b_sz, has_ping_pong) = match kind {
            HardwareDisplayKind::MasteringLoudnessRadar => (
                W10_RADAR_W,
                W10_RADAR_H,
                &self.bgl_radar,
                RADAR_SECTORS * 8,
                RADAR_RTA_BANDS * 8,
                false,
            ),
            HardwareDisplayKind::MasteringLogSpectrogram => (
                W10_SPEC_W,
                W10_SPEC_H,
                &self.bgl_spec,
                SPEC_WF_COLS * SPEC_WF_BINS * 4,
                SPEC_RTA_BANDS * 8,
                false,
            ),
            HardwareDisplayKind::MasteringMsVectorscope => (
                W10_VEC_W,
                W10_VEC_H,
                &self.bgl_vec,
                (VEC_PH_DIM * VEC_PH_DIM * 4) as usize,
                VEC_RTA_BANDS * 16,
                true,
            ),
            HardwareDisplayKind::MasteringMultibandCorrelometer => (
                W10_CORR_W,
                W10_CORR_H,
                &self.bgl_corr,
                CORR_BANDS * 16,
                CORR_HIST_COLS * CORR_BANDS * 4,
                false,
            ),
            _ => (
                W10_TONN_W,
                W10_TONN_H,
                &self.bgl_tonn,
                12 * 8,
                CQT_BINS * 8,
                false,
            ),
        };

        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_w10_display_tex"),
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

        let uniform_size = std::mem::size_of::<MasteringWave10Uniform>() as u64;
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_w10_uniform"),
            size: uniform_size,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let buf_a = create_zero_storage(device, "sonora_w10_storage_a", buf_a_sz);
        let buf_b = create_zero_storage(device, "sonora_w10_storage_b", buf_b_sz);

        let mut vram_bytes = (w * h * 8) as u64 + uniform_size + buf_a_sz as u64 + buf_b_sz as u64;

        let (ph_tex_a, ph_tex_b, bg_a, bg_b) = if has_ping_pong {
            let desc = wgpu::TextureDescriptor {
                label: Some("sonora_w10_phosphor_pp"),
                size: wgpu::Extent3d {
                    width: VEC_PH_DIM,
                    height: VEC_PH_DIM,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba16Float,
                usage: wgpu::TextureUsages::STORAGE_BINDING
                    | wgpu::TextureUsages::TEXTURE_BINDING
                    | wgpu::TextureUsages::COPY_DST,
                view_formats: &[],
                texture_binding_view_dimension: None,
            };
            let ta = device.create_texture(&desc);
            let tb = device.create_texture(&desc);
            clear_rgba16_texture(queue, &ta, VEC_PH_DIM, VEC_PH_DIM);
            clear_rgba16_texture(queue, &tb, VEC_PH_DIM, VEC_PH_DIM);
            let va = ta.create_view(&wgpu::TextureViewDescriptor::default());
            let vb = tb.create_view(&wgpu::TextureViewDescriptor::default());
            vram_bytes += (VEC_PH_DIM * VEC_PH_DIM * 8 * 2) as u64;

            let bga = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("sonora_w10_vec_bg_a"),
                layout: bgl,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) },
                    wgpu::BindGroupEntry { binding: 1, resource: uniform_buf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&va) },
                    wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&vb) },
                    wgpu::BindGroupEntry { binding: 4, resource: buf_a.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 5, resource: buf_b.as_entire_binding() },
                ],
            });
            let bgb = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("sonora_w10_vec_bg_b"),
                layout: bgl,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) },
                    wgpu::BindGroupEntry { binding: 1, resource: uniform_buf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&vb) },
                    wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&va) },
                    wgpu::BindGroupEntry { binding: 4, resource: buf_a.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 5, resource: buf_b.as_entire_binding() },
                ],
            });
            (Some(ta), Some(tb), bga, Some(bgb))
        } else {
            let bga = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("sonora_w10_bg"),
                layout: bgl,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) },
                    wgpu::BindGroupEntry { binding: 1, resource: uniform_buf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 2, resource: buf_a.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 3, resource: buf_b.as_entire_binding() },
                ],
            });
            (None, None, bga, None)
        };

        MasteringWave10Runtime {
            kind,
            width: w,
            height: h,
            _tex: tex,
            view,
            bg_a,
            bg_b,
            ph_tex_a,
            ph_tex_b,
            ph_toggle: 0,
            uniform_buf,
            buf_a,
            buf_b,
            vram_bytes,
            silence_sec: 0.0,
            master_volume_norm: 0.72,
            dsp_bypass: true,
            dbfb_active: false,
            surround_active: false,
            anim_time_sec: 0.0,
            // Loudness Radar
            radar_seeded: false,
            radar_head: 0,
            radar_ring: [[0.0; 2]; RADAR_SECTORS],
            radar_rta: [0.0; RADAR_RTA_BANDS],
            radar_rta_peak: [0.0; RADAR_RTA_BANDS],
            // Log Spectrogram
            spec_seeded: false,
            spec_wf_head: 0,
            spec_freq_zoom: 1.0,
            spec_floor_db: -90.0,
            spec_wf: vec![0.0; SPEC_WF_COLS * SPEC_WF_BINS],
            spec_rta: [0.0; SPEC_RTA_BANDS],
            spec_rta_peak: [0.0; SPEC_RTA_BANDS],
            // Vectorscope
            scope_gain: 1.25,
            scope_persist: 0.91,
            ms_mid: [0.0; VEC_RTA_BANDS],
            ms_side: [0.0; VEC_RTA_BANDS],
            ms_mid_peak: [0.0; VEC_RTA_BANDS],
            ms_side_peak: [0.0; VEC_RTA_BANDS],
            // Multiband Correlometer
            corr_seeded: false,
            corr_head: 0,
            corr_trims: [0.5; CORR_BANDS],
            corr_amp: [0.0; CORR_BANDS],
            corr_peak: [0.0; CORR_BANDS],
            corr_hist: vec![0.0; CORR_HIST_COLS * CORR_BANDS],
            // Tonnetz Harmony
            tonnetz_decay: 0.80,
            tonnetz_sens: 1.25,
            chroma_smooth: [0.0; 12],
            chroma_peak: [0.0; 12],
            cqt_smooth: [0.0; CQT_BINS],
            cqt_peak: [0.0; CQT_BINS],
            tuning: [0.36, 0.55, 0.50],
            rta_tilt_db: 3.0,
            bounce_energy: 0.0,
        }
    }

    pub fn resize_runtime(
        &self,
        device: &wgpu::Device,
        rt: &mut MasteringWave10Runtime,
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
            crate::displays::controller::create_display_target(device, "sonora_w10_native", w, h);
        let bgl = match rt.kind {
            HardwareDisplayKind::MasteringLoudnessRadar => &self.bgl_radar,
            HardwareDisplayKind::MasteringLogSpectrogram => &self.bgl_spec,
            HardwareDisplayKind::MasteringMsVectorscope => &self.bgl_vec,
            HardwareDisplayKind::MasteringMultibandCorrelometer => &self.bgl_corr,
            _ => &self.bgl_tonn,
        };
        if let (Some(ref ta), Some(ref tb)) = (&rt.ph_tex_a, &rt.ph_tex_b) {
            let va = ta.create_view(&wgpu::TextureViewDescriptor::default());
            let vb = tb.create_view(&wgpu::TextureViewDescriptor::default());
            rt.bg_a = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("sonora_w10_vec_bg_a_native"),
                layout: bgl,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) },
                    wgpu::BindGroupEntry { binding: 1, resource: rt.uniform_buf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&va) },
                    wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&vb) },
                    wgpu::BindGroupEntry { binding: 4, resource: rt.buf_a.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 5, resource: rt.buf_b.as_entire_binding() },
                ],
            });
            rt.bg_b = Some(device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("sonora_w10_vec_bg_b_native"),
                layout: bgl,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) },
                    wgpu::BindGroupEntry { binding: 1, resource: rt.uniform_buf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(&vb) },
                    wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(&va) },
                    wgpu::BindGroupEntry { binding: 4, resource: rt.buf_a.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 5, resource: rt.buf_b.as_entire_binding() },
                ],
            }));
        } else {
            rt.bg_a = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("sonora_w10_bg_native"),
                layout: bgl,
                entries: &[
                    wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(&view) },
                    wgpu::BindGroupEntry { binding: 1, resource: rt.uniform_buf.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 2, resource: rt.buf_a.as_entire_binding() },
                    wgpu::BindGroupEntry { binding: 3, resource: rt.buf_b.as_entire_binding() },
                ],
            });
            rt.bg_b = None;
        }
        rt._tex = tex;
        rt.view = view;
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
        rt: &mut MasteringWave10Runtime,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        let u = rt.step_and_upload(queue, snap, dt_sec);
        queue.write_buffer(&rt.uniform_buf, 0, bytemuck::bytes_of(&u));

        match rt.kind {
            HardwareDisplayKind::MasteringMsVectorscope => {
                // Separate ping-pong pass steps ensure fresh Rgba16Float phosphor read on Pass 4
                let cur_bg = if rt.ph_toggle == 0 {
                    &rt.bg_a
                } else {
                    rt.bg_b.as_ref().unwrap_or(&rt.bg_a)
                };
                {
                    let mut p = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                        label: Some("w10_vec_accum_pass"),
                        timestamp_writes: None,
                    });
                    p.set_bind_group(0, &audio_group0.bind_group, &[]);
                    p.set_bind_group(1, cur_bg, &[]);
                    p.set_pipeline(&self.pipe_vec_decay);
                    p.dispatch_workgroups(VEC_PH_DIM.div_ceil(16), VEC_PH_DIM.div_ceil(16), 1);
                    p.set_pipeline(&self.pipe_vec_splat);
                    p.dispatch_workgroups(512u32.div_ceil(64), 1, 1);
                    p.set_pipeline(&self.pipe_vec_commit);
                    p.dispatch_workgroups(VEC_PH_DIM.div_ceil(16), VEC_PH_DIM.div_ceil(16), 1);
                }
                // Flip ping-pong so main() samples the texture written by vec_commit immediately
                rt.ph_toggle ^= 1;
                let render_bg = if rt.ph_toggle == 0 {
                    &rt.bg_a
                } else {
                    rt.bg_b.as_ref().unwrap_or(&rt.bg_a)
                };
                let mut p2 = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                    label: Some("w10_vec_render_pass"),
                    timestamp_writes: None,
                });
                p2.set_bind_group(0, &audio_group0.bind_group, &[]);
                p2.set_bind_group(1, render_bg, &[]);
                p2.set_pipeline(&self.pipe_vec_render);
                p2.dispatch_workgroups(rt.width.div_ceil(16), rt.height.div_ceil(16), 1);
            }
            _ => {
                let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
                    label: Some("sonora_w10_compute_pass"),
                    timestamp_writes: None,
                });
                pass.set_bind_group(0, &audio_group0.bind_group, &[]);
                pass.set_bind_group(1, &rt.bg_a, &[]);
                let pipe = match rt.kind {
                    HardwareDisplayKind::MasteringLoudnessRadar => &self.pipe_radar,
                    HardwareDisplayKind::MasteringLogSpectrogram => &self.pipe_spec,
                    HardwareDisplayKind::MasteringMultibandCorrelometer => &self.pipe_corr,
                    _ => &self.pipe_tonn,
                };
                pass.set_pipeline(pipe);
                pass.dispatch_workgroups(rt.width.div_ceil(16), rt.height.div_ceil(16), 1);
            }
        }
    }
}

pub struct MasteringWave10Runtime {
    pub kind: HardwareDisplayKind,
    pub width: u32,
    pub height: u32,
    _tex: wgpu::Texture,
    pub view: wgpu::TextureView,
    bg_a: wgpu::BindGroup,
    bg_b: Option<wgpu::BindGroup>,
    ph_tex_a: Option<wgpu::Texture>,
    ph_tex_b: Option<wgpu::Texture>,
    ph_toggle: usize,
    uniform_buf: wgpu::Buffer,
    buf_a: wgpu::Buffer,
    buf_b: wgpu::Buffer,
    pub vram_bytes: u64,
    pub master_volume_norm: f32,
    dsp_bypass: bool,
    dbfb_active: bool,
    surround_active: bool,
    anim_time_sec: f32,
    // Loudness Radar
    radar_seeded: bool,
    radar_head: usize,
    radar_ring: [[f32; 2]; RADAR_SECTORS],
    radar_rta: [f32; RADAR_RTA_BANDS],
    radar_rta_peak: [f32; RADAR_RTA_BANDS],
    // Log Spectrogram
    spec_seeded: bool,
    spec_wf_head: usize,
    spec_freq_zoom: f32,
    spec_floor_db: f32,
    spec_wf: Vec<f32>,
    spec_rta: [f32; SPEC_RTA_BANDS],
    spec_rta_peak: [f32; SPEC_RTA_BANDS],
    // Vectorscope
    scope_gain: f32,
    scope_persist: f32,
    ms_mid: [f32; VEC_RTA_BANDS],
    ms_side: [f32; VEC_RTA_BANDS],
    ms_mid_peak: [f32; VEC_RTA_BANDS],
    ms_side_peak: [f32; VEC_RTA_BANDS],
    // Correlometer
    corr_seeded: bool,
    corr_head: usize,
    corr_trims: [f32; CORR_BANDS],
    corr_amp: [f32; CORR_BANDS],
    corr_peak: [f32; CORR_BANDS],
    corr_hist: Vec<f32>,
    // Tonnetz Harmony
    tonnetz_decay: f32,
    tonnetz_sens: f32,
    chroma_smooth: [f32; 12],
    chroma_peak: [f32; 12],
    cqt_smooth: [f32; CQT_BINS],
    cqt_peak: [f32; CQT_BINS],
    pub tuning: [f32; 3],
    pub rta_tilt_db: f32,
    pub bounce_energy: f32,
    silence_sec: f32,
}

impl MasteringWave10Runtime {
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
            HardwareDisplayKind::MasteringLoudnessRadar => [0.20, 0.88, 0.98],
            HardwareDisplayKind::MasteringLogSpectrogram => [0.98, 0.44, 0.22],
            HardwareDisplayKind::MasteringMsVectorscope => [0.16, 0.96, 0.62],
            HardwareDisplayKind::MasteringMultibandCorrelometer => [0.22, 0.90, 0.84],
            _ => [0.30, 0.72, 1.00],
        };
        DiegeticBounceLight {
            pos_radius: [0.0, 0.05, 0.16, 0.50],
            color_power: [color[0], color[1], color[2], 0.06 + 0.58 * self.bounce_energy.clamp(0.0, 1.0)],
        }
    }

    pub fn set_master_volume_norm(&mut self, norm: f32) {
        self.master_volume_norm = fin0(norm).clamp(0.0, 1.0);
        self.spec_floor_db = -100.0 + self.master_volume_norm * 40.0;
        self.scope_gain = 0.75 + self.master_volume_norm * 1.65;
        self.tonnetz_sens = 0.75 + self.master_volume_norm * 1.35;
    }

    pub fn spec_freq_zoom(&self) -> f32 {
        self.spec_freq_zoom
    }

    pub fn scope_persist(&self) -> f32 {
        self.scope_persist
    }

    pub fn tonnetz_decay(&self) -> f32 {
        self.tonnetz_decay
    }

    pub fn clear_persistence(&mut self, queue: &wgpu::Queue) {
        self.radar_seeded = false;
        self.radar_head = 0;
        self.radar_ring = [[0.0; 2]; RADAR_SECTORS];
        self.radar_rta = [0.0; RADAR_RTA_BANDS];
        self.radar_rta_peak = [0.0; RADAR_RTA_BANDS];
        self.spec_seeded = false;
        self.spec_wf_head = 0;
        self.spec_wf.fill(0.0);
        self.spec_rta = [0.0; SPEC_RTA_BANDS];
        self.spec_rta_peak = [0.0; SPEC_RTA_BANDS];
        self.ms_mid = [0.0; VEC_RTA_BANDS];
        self.ms_side = [0.0; VEC_RTA_BANDS];
        self.ms_mid_peak = [0.0; VEC_RTA_BANDS];
        self.ms_side_peak = [0.0; VEC_RTA_BANDS];
        self.corr_seeded = false;
        self.corr_head = 0;
        self.corr_amp = [0.0; CORR_BANDS];
        self.corr_peak = [0.0; CORR_BANDS];
        self.corr_hist.fill(0.0);
        self.chroma_smooth = [0.0; 12];
        self.chroma_peak = [0.0; 12];
        self.cqt_smooth = [0.0; CQT_BINS];
        self.cqt_peak = [0.0; CQT_BINS];
        let (a_sz, b_sz) = match self.kind {
            HardwareDisplayKind::MasteringLoudnessRadar => (RADAR_SECTORS * 8, RADAR_RTA_BANDS * 8),
            HardwareDisplayKind::MasteringLogSpectrogram => (SPEC_WF_COLS * SPEC_WF_BINS * 4, SPEC_RTA_BANDS * 8),
            HardwareDisplayKind::MasteringMsVectorscope => ((VEC_PH_DIM * VEC_PH_DIM * 4) as usize, VEC_RTA_BANDS * 16),
            HardwareDisplayKind::MasteringMultibandCorrelometer => (CORR_BANDS * 16, CORR_HIST_COLS * CORR_BANDS * 4),
            _ => (12 * 8, CQT_BINS * 8),
        };
        let zeros_a = vec![0_u8; a_sz];
        let zeros_b = vec![0_u8; b_sz];
        queue.write_buffer(&self.buf_a, 0, &zeros_a);
        queue.write_buffer(&self.buf_b, 0, &zeros_b);
        if let (Some(ref ta), Some(ref tb)) = (&self.ph_tex_a, &self.ph_tex_b) {
            clear_rgba16_texture(queue, ta, VEC_PH_DIM, VEC_PH_DIM);
            clear_rgba16_texture(queue, tb, VEC_PH_DIM, VEC_PH_DIM);
        }
    }

    pub fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.dsp_bypass = state.dsp_bypass;
        self.dbfb_active = state.dbfb_enabled;
        self.surround_active = state.soundfield.venue != SoundfieldVenue::Bypass;

        let g1 = fin0(state.parametric_eq_l[1].gain_db).clamp(-12.0, 12.0);
        let g2 = fin0(state.parametric_eq_l[2].gain_db).clamp(-12.0, 12.0);
        let g3 = fin0(state.parametric_eq_l[3].gain_db).clamp(-12.0, 12.0);

        self.spec_freq_zoom = (1.0 + g2 / 24.0).clamp(0.60, 1.75);
        self.scope_persist = (0.91 + (g3 / 12.0) * 0.05).clamp(0.78, 0.96);
        self.tonnetz_decay = (0.78 + (g1 / 12.0) * 0.14).clamp(0.55, 0.94);

        for b in 0..CORR_BANDS {
            let g = fin0(state.graphic_eq_db[b.min(9)]).clamp(-12.0, 12.0);
            self.corr_trims[b] = (g / 24.0 + 0.5).clamp(0.05, 0.95);
        }
    }

    pub fn step_and_upload(
        &mut self,
        queue: &wgpu::Queue,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) -> MasteringWave10Uniform {
        let dt = fin0(dt_sec).clamp(0.001, 0.1);
        if crate::displays::controller::is_snapshot_silent(snap) {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }
        if self.silence_sec > 0.10 {
            let damp = (-dt / 0.040).exp();
            for slot in &mut self.radar_ring {
                crate::displays::controller::damp_slice_f32(slot, damp);
            }
            crate::displays::controller::damp_slice_f32(&mut self.radar_rta, damp);
            crate::displays::controller::damp_slice_f32(&mut self.radar_rta_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.spec_wf, damp);
            crate::displays::controller::damp_slice_f32(&mut self.spec_rta, damp);
            crate::displays::controller::damp_slice_f32(&mut self.spec_rta_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.ms_mid, damp);
            crate::displays::controller::damp_slice_f32(&mut self.ms_side, damp);
            crate::displays::controller::damp_slice_f32(&mut self.ms_mid_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.ms_side_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.corr_amp, damp);
            crate::displays::controller::damp_slice_f32(&mut self.corr_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.corr_hist, damp);
            crate::displays::controller::damp_slice_f32(&mut self.chroma_smooth, damp);
            crate::displays::controller::damp_slice_f32(&mut self.chroma_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.cqt_smooth, damp);
            crate::displays::controller::damp_slice_f32(&mut self.cqt_peak, damp);
            self.bounce_energy *= damp;
            if self.bounce_energy < 1.0e-4 { self.bounce_energy = 0.0; }
        }
        let _t_scale = 1.0 - ((self.silence_sec - 0.08) / 0.18).clamp(0.0, 1.0);
        self.anim_time_sec += dt * _t_scale;
        let has_signal = snap.bands_64_mid.iter().any(|&v| fin0(v) > 0.02);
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
        let e_cqt: f32 = snap
            .cqt_84
            .iter()
            .map(|&v| fin0(v).clamp(0.0, 1.0))
            .sum::<f32>()
            / 84.0;
        let tr10 = fin0(snap.fast_transient).clamp(0.0, 1.0);
        let e_target = (0.65 * e_mid + 0.35 * e_cqt + 0.18 * tr10).clamp(0.0, 1.0);
        self.bounce_energy = (self.bounce_energy + (e_target - self.bounce_energy) * 0.28).clamp(0.0, 1.0);

        match self.kind {
            HardwareDisplayKind::MasteringLoudnessRadar => {
                // Normalize LUFS (-36..+9 LU around -14 LUFS -> 0.62)
                let silent_rest = self.silence_sec > 0.45;
                let mom = if silent_rest { -70.0 } else { fin0(snap.momentary_lufs).clamp(-70.0, 9.0) };
                let st = if silent_rest { -70.0 } else { fin0(snap.short_term_lufs).clamp(-70.0, 9.0) };
                let int_l = if silent_rest { -70.0 } else { fin0(snap.integrated_lufs).clamp(-70.0, 9.0) };
                let lra = if silent_rest { 0.0 } else { fin0(snap.lra_lu).clamp(0.0, 30.0) };
                let tp = if silent_rest { -70.0 } else { fin0(snap.true_peak_dbfs).clamp(-70.0, 6.0) };

                let st_n = ((st + 42.0) / 45.0).clamp(0.0, 0.98);
                let mom_n = ((mom + 42.0) / 45.0).clamp(0.0, 0.98);
                self.radar_head = (self.radar_head + 1) % RADAR_SECTORS;
                if self.silence_sec > 0.10 {
                    self.radar_ring[self.radar_head] = [0.0, 0.0];
                } else if !self.radar_seeded && has_signal {
                    self.radar_ring[self.radar_head] = [st_n, mom_n];
                    self.radar_seeded = true;
                } else {
                    self.radar_ring[self.radar_head] = [st_n, mom_n];
                }
                queue.write_buffer(&self.buf_a, 0, bytemuck::cast_slice(&self.radar_ring));

                let mut rta_packed = [[0.0_f32; 2]; RADAR_RTA_BANDS];
                for b in 0..RADAR_RTA_BANDS {
                    let freq = 20.0 * (1000.0_f32).powf((b as f32 + 0.5) / RADAR_RTA_BANDS as f32);
                    let kw = k_weight_gain(freq);
                    let i0 = (b * 64) / RADAR_RTA_BANDS;
                    let lv = (fin0(snap.bands_64_mid[i0.min(63)]) * kw * tilt_gain(b as f32 / (RADAR_RTA_BANDS - 1) as f32)).clamp(0.0, 0.98);
                    self.radar_rta[b] = self.radar_rta[b] * 0.45 + lv * 0.55;
                    if self.radar_rta[b] >= self.radar_rta_peak[b] {
                        self.radar_rta_peak[b] = self.radar_rta[b];
                    } else {
                        self.radar_rta_peak[b] = (self.radar_rta_peak[b] - 0.30 * dt).max(self.radar_rta[b]);
                    }
                    rta_packed[b] = [self.radar_rta[b], self.radar_rta_peak[b]];
                }
                queue.write_buffer(&self.buf_b, 0, bytemuck::cast_slice(&rta_packed));

                MasteringWave10Uniform {
                    params_a: [
                        self.radar_head as f32,
                        45.0,
                        if self.dbfb_active { 1.0 } else { 0.0 },
                        if self.dsp_bypass { 1.0 } else { 0.0 },
                    ],
                    params_b: [fin0(self.anim_time_sec), int_l, st, lra],
                    aux_a: [
                        tp,
                        mom,
                        0.75 + self.master_volume_norm * 0.75,
                        if self.surround_active { 1.0 } else { 0.0 },
                    ],
                    aux_b: [0.0; 4],
                    label_a: pack_ascii8(&format!("{:+5.1}LU", sanitize_signed_zero_eps(int_l, 0.05))),
                    label_b: pack_ascii8(&format!("{:+5.1}LU", sanitize_signed_zero_eps(st, 0.05))),
                    label_c: pack_ascii8(&format!("{:5.1}LU", sanitize_signed_zero_eps(lra, 0.05))),
                    label_d: pack_ascii8(&format!("{:+5.1}dB", sanitize_signed_zero_eps(tp, 0.05))),
                    tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
                }
            }
            HardwareDisplayKind::MasteringLogSpectrogram => {
                if !self.spec_seeded && has_signal {
                    for col in 0..SPEC_WF_COLS {
                        let ph = col as f32 * 0.08;
                        let mod_env = 0.88 + 0.12 * ph.sin();
                        let base = col * SPEC_WF_BINS;
                        for bin in 0..SPEC_WF_BINS {
                            let s0 = fin0(snap.bands_512_mid[bin * 2]);
                            let s1 = fin0(snap.bands_512_mid[bin * 2 + 1]);
                            let live = (s0.max(s1) * 1.15).clamp(0.0, 1.0);
                            self.spec_wf[base + bin] = (live * mod_env).clamp(0.0, 1.0);
                        }
                    }
                    self.spec_wf_head = SPEC_WF_COLS - 1;
                    self.spec_seeded = true;
                } else {
                    self.spec_wf_head = (self.spec_wf_head + 1) % SPEC_WF_COLS;
                    let base = self.spec_wf_head * SPEC_WF_BINS;
                    for bin in 0..SPEC_WF_BINS {
                        let s0 = fin0(snap.bands_512_mid[bin * 2]);
                        let s1 = fin0(snap.bands_512_mid[bin * 2 + 1]);
                        let v = (s0.max(s1) * 1.15).clamp(0.0, 1.0);
                        self.spec_wf[base + bin] = v;
                    }
                }
                queue.write_buffer(&self.buf_a, 0, bytemuck::cast_slice(&self.spec_wf));

                let mut peak_bin = 0usize;
                let mut peak_val = 0.0_f32;
                let mut rta_packed = [[0.0_f32; 2]; SPEC_RTA_BANDS];
                for b in 0..SPEC_RTA_BANDS {
                    let lv = (fin0(snap.bands_64_mid[b]) * tilt_gain(b as f32 / (SPEC_RTA_BANDS - 1) as f32)).clamp(0.0, 0.99);
                    if lv > peak_val {
                        peak_val = lv;
                        peak_bin = b;
                    }
                    self.spec_rta[b] = self.spec_rta[b] * 0.45 + lv * 0.55;
                    if self.spec_rta[b] >= self.spec_rta_peak[b] {
                        self.spec_rta_peak[b] = self.spec_rta[b];
                    } else {
                        self.spec_rta_peak[b] = (self.spec_rta_peak[b] - 0.28 * dt).max(self.spec_rta[b]);
                    }
                    rta_packed[b] = [self.spec_rta[b], self.spec_rta_peak[b]];
                }
                queue.write_buffer(&self.buf_b, 0, bytemuck::cast_slice(&rta_packed));

                let peak_hz = 20.0 * (1000.0_f32).powf(peak_bin as f32 / 63.0);
                let pal_name = if self.dbfb_active { "INFERNO" } else { "MAGMA" };
                MasteringWave10Uniform {
                    params_a: [
                        self.spec_wf_head as f32,
                        fin0(self.spec_freq_zoom),
                        fin0(self.spec_floor_db),
                        if self.dbfb_active { 1.0 } else { 0.0 },
                    ],
                    params_b: [
                        fin0(self.anim_time_sec),
                        if self.surround_active { 1.0 } else { 0.0 },
                        if self.dsp_bypass { 1.0 } else { 0.0 },
                        fin0(snap.short_term_lufs).clamp(-70.0, 6.0),
                    ],
                    aux_a: [fin0(peak_hz), fin0(snap.crest_factor_db), fin0(snap.fast_transient), 0.0],
                    aux_b: [0.0; 4],
                    label_a: pack_ascii8(&format!("{:5.0}Hz", sanitize_signed_zero_eps(peak_hz, 0.5))),
                    label_b: pack_ascii8(&format!("{:4.0}dB", sanitize_signed_zero_eps(self.spec_floor_db, 0.5))),
                    label_c: pack_ascii8(pal_name),
                    label_d: [0; 4],
                    tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
                }
            }
            HardwareDisplayKind::MasteringMsVectorscope => {
                let mut ms_packed = [[0.0_f32; 4]; VEC_RTA_BANDS];
                for b in 0..VEC_RTA_BANDS {
                    let i0 = (b * 64) / VEC_RTA_BANDS;
                    let i1 = (((b + 1) * 64) / VEC_RTA_BANDS).max(i0 + 1).min(64);
                    let mut m_max = 0.0_f32;
                    let mut s_max = 0.0_f32;
                    for i in i0..i1 {
                        m_max = m_max.max(fin0(snap.bands_64_mid[i]));
                        s_max = s_max.max(fin0(snap.bands_64_side[i]));
                    }
                    let tg = tilt_gain(b as f32 / (VEC_RTA_BANDS - 1) as f32);
                    self.ms_mid[b] = self.ms_mid[b] * 0.45 + (m_max * tg).clamp(0.0, 1.0) * 0.55;
                    self.ms_side[b] = self.ms_side[b] * 0.45 + (s_max * 1.35 * tg).clamp(0.0, 1.0) * 0.55;
                    self.ms_mid_peak[b] = self.ms_mid[b].max(self.ms_mid_peak[b] - 0.30 * dt);
                    self.ms_side_peak[b] = self.ms_side[b].max(self.ms_side_peak[b] - 0.30 * dt);
                    ms_packed[b] = [
                        self.ms_mid[b],
                        self.ms_side[b],
                        self.ms_mid_peak[b],
                        self.ms_side_peak[b],
                    ];
                }
                queue.write_buffer(&self.buf_b, 0, bytemuck::cast_slice(&ms_packed));

                let mut corr_sum = 0.0_f32;
                for &c in &snap.phase_corr_8 {
                    corr_sum += fin0(c).clamp(-1.0, 1.0);
                }
                let avg_corr = (corr_sum / 8.0).clamp(-1.0, 1.0);

                MasteringWave10Uniform {
                    params_a: [
                        fin0(self.scope_gain),
                        if self.silence_sec > 0.45 { 0.0 } else if self.silence_sec > 0.10 { fin0(self.scope_persist).min(0.68) } else { fin0(self.scope_persist) },
                        if self.dbfb_active { 1.0 } else { 0.0 },
                        if self.surround_active { 1.0 } else { 0.0 },
                    ],
                    params_b: [
                        fin0(self.anim_time_sec),
                        avg_corr,
                        fin0(snap.momentary_lufs).clamp(-70.0, 9.0),
                        if self.dsp_bypass { 1.0 } else { 0.0 },
                    ],
                    aux_a: [fin0(snap.haas_azimuth_rad), fin0(snap.side_ratio_16[4]), fin0(snap.fast_transient), 0.0],
                    aux_b: [0.0; 4],
                    label_a: pack_ascii8(&format!("{:+4.2}", sanitize_signed_zero_eps(avg_corr, 0.005))),
                    label_b: pack_ascii8(if self.dbfb_active { "XY MODE" } else { "M/S P31" }),
                    label_c: pack_ascii8(&format!("D:{:4.2}", sanitize_signed_zero_eps(self.scope_persist, 0.005))),
                    label_d: [0; 4],
                    tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
                }
            }
            HardwareDisplayKind::MasteringMultibandCorrelometer => {
                // 8 log crossover bands mapped onto 64 log-spaced FFT bins
                const RANGES: [(usize, usize); CORR_BANDS] = [
                    (0, 9),
                    (10, 18),
                    (19, 27),
                    (28, 36),
                    (37, 45),
                    (46, 52),
                    (53, 58),
                    (59, 63),
                ];
                let mut band_packed = [[0.0_f32; 4]; CORR_BANDS];
                let mut worst_r = 1.0_f32;
                let mut sum_r = 0.0_f32;
                if !self.corr_seeded && has_signal {
                    for col in 0..CORR_HIST_COLS {
                        let base = col * CORR_BANDS;
                        for b in 0..CORR_BANDS {
                            let rk_base = fin0(snap.phase_corr_8[b]).clamp(-1.0, 1.0);
                            self.corr_hist[base + b] =
                                (rk_base + 0.12 * (col as f32 * 0.06 + b as f32 * 0.8).sin()).clamp(-1.0, 1.0);
                        }
                    }
                    self.corr_head = CORR_HIST_COLS - 1;
                    self.corr_seeded = true;
                } else {
                    self.corr_head = (self.corr_head + 1) % CORR_HIST_COLS;
                }
                let h_base = self.corr_head * CORR_BANDS;

                for b in 0..CORR_BANDS {
                    let rk = if self.silence_sec > 0.10 { 0.0 } else { fin0(snap.phase_corr_8[b]).clamp(-1.0, 1.0) };
                    if rk < worst_r { worst_r = rk; }
                    sum_r += rk;
                    self.corr_hist[h_base + b] = rk;
                    let (lo, hi) = RANGES[b];
                    let mut pk_a = 0.0_f32;
                    for i in lo..=hi {
                        pk_a = pk_a.max(fin0(snap.bands_64_mid[i]));
                    }
                    let trimmed = (pk_a * tilt_gain(b as f32 / (CORR_BANDS - 1) as f32) * (0.55 + self.corr_trims[b] * 0.90)).clamp(0.0, 0.98);
                    self.corr_amp[b] = self.corr_amp[b] * 0.42 + trimmed * 0.58;
                    self.corr_peak[b] = self.corr_amp[b].max(self.corr_peak[b] - 0.25 * dt);
                    band_packed[b] = [rk, self.corr_amp[b], self.corr_peak[b], self.corr_trims[b]];
                }
                queue.write_buffer(&self.buf_a, 0, bytemuck::cast_slice(&band_packed));
                queue.write_buffer(&self.buf_b, 0, bytemuck::cast_slice(&self.corr_hist));

                let avg_r = if self.silence_sec > 0.45 { 0.0 } else { (sum_r / 8.0).clamp(-1.0, 1.0) };
                if self.silence_sec > 0.45 { worst_r = 0.0; }
                let cancel = worst_r < -0.10;
                MasteringWave10Uniform {
                    params_a: [
                        self.corr_head as f32,
                        if self.dbfb_active { 1.0 } else { 0.0 },
                        if self.surround_active { 1.0 } else { 0.0 },
                        0.65 + self.master_volume_norm * 0.70,
                    ],
                    params_b: [
                        fin0(self.anim_time_sec),
                        worst_r,
                        avg_r,
                        if cancel { 1.0 } else { 0.0 },
                    ],
                    aux_a: [0.0; 4],
                    aux_b: [0.0; 4],
                    label_a: pack_ascii8(&format!("{:+4.2}", sanitize_signed_zero_eps(avg_r, 0.005))),
                    label_b: pack_ascii8(&format!("{:+4.2}", sanitize_signed_zero_eps(worst_r, 0.005))),
                    label_c: pack_ascii8(if cancel { "CANCEL" } else { "MONO OK" }),
                    label_d: [0; 4],
                    tuning: [self.tuning[0], self.tuning[1], self.tuning[2], 0.0],
                }
            }
            _ => {
                // HarmonicEulerTonnetz
                let mut ch_packed = [[0.0_f32; 2]; 12];
                for c in 0..12 {
                    let v = fin0(snap.chroma_12[c]).clamp(0.0, 1.0);
                    let prev = self.chroma_smooth[c] * self.tonnetz_decay;
                    self.chroma_smooth[c] = v.max(prev).clamp(0.0, 1.0);
                    self.chroma_peak[c] = self.chroma_smooth[c].max(self.chroma_peak[c] - 0.18 * dt);
                    ch_packed[c] = [self.chroma_smooth[c], self.chroma_peak[c]];
                }
                queue.write_buffer(&self.buf_a, 0, bytemuck::cast_slice(&ch_packed));

                let mut peak_bin = 0usize;
                let mut peak_val = 0.0_f32;
                let mut cqt_packed = [[0.0_f32; 2]; CQT_BINS];
                for b in 0..CQT_BINS {
                    let v = (fin0(snap.cqt_84[b]).max(0.0).sqrt() * 1.18 * tilt_gain(b as f32 / (CQT_BINS - 1) as f32)).clamp(0.0, 1.0);
                    if v > peak_val {
                        peak_val = v;
                        peak_bin = b;
                    }
                    let prev = self.cqt_smooth[b] * self.tonnetz_decay;
                    self.cqt_smooth[b] = v.max(prev).clamp(0.0, 1.0);
                    self.cqt_peak[b] = self.cqt_smooth[b].max(self.cqt_peak[b] - 0.22 * dt);
                    cqt_packed[b] = [self.cqt_smooth[b], self.cqt_peak[b]];
                }
                queue.write_buffer(&self.buf_b, 0, bytemuck::cast_slice(&cqt_packed));

                let peak_hz = 32.703_f32 * 2.0_f32.powf(peak_bin as f32 / 12.0);
                let key_lbl = format!(
                    "{} {}",
                    note_name(snap.dominant_key_root),
                    if snap.dominant_key_minor { "MINOR" } else { "MAJOR" }
                );
                let (eff_root, eff_q, chord_lbl) = if snap.dominant_chord_quality == ChordQuality::None {
                    (
                        snap.dominant_key_root,
                        if snap.dominant_key_minor { 2.0 } else { 1.0 },
                        key_lbl.clone(),
                    )
                } else {
                    (
                        snap.dominant_chord_root,
                        snap.dominant_chord_quality as u8 as f32,
                        format!(
                            "{} {}",
                            note_name(snap.dominant_chord_root),
                            chord_suffix(snap.dominant_chord_quality)
                        ),
                    )
                };

                MasteringWave10Uniform {
                    params_a: [
                        fin0(self.tonnetz_decay),
                        fin0(self.tonnetz_sens),
                        if self.dbfb_active { 1.0 } else { 0.0 },
                        if self.surround_active { 1.0 } else { 0.0 },
                    ],
                    params_b: [
                        fin0(self.anim_time_sec),
                        snap.dominant_key_root as f32,
                        if snap.dominant_key_minor { 1.0 } else { 0.0 },
                        eff_root as f32,
                    ],
                    aux_a: [
                        eff_q,
                        fin0(snap.chord_confidence),
                        fin0(snap.key_confidence),
                        fin0(peak_hz),
                    ],
                    aux_b: [0.0; 4],
                    label_a: pack_ascii8(&key_lbl),
                    label_b: pack_ascii8(&chord_lbl),
                    label_c: pack_ascii8(&format!("{:5.0}Hz", sanitize_signed_zero_eps(peak_hz, 0.5))),
                    label_d: [0; 4],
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
    fn wave10_uniform_is_144_bytes() {
        assert_eq!(std::mem::size_of::<MasteringWave10Uniform>(), 144);
    }

    #[test]
    fn wave10_interactive_dsp_state_couples_cleanly() {
        let ctx = HeadlessRenderContext::new_headless()
            .expect("expected headless Vulkan/Lavapipe adapter");
        let group0 = AudioGroup0Resources::new(&ctx.device);
        let pipes = MasteringWave10Pipelines::new(&ctx.device, &group0);
        let mut rt = pipes.create_runtime(
            &ctx.device,
            &ctx.queue,
            HardwareDisplayKind::MasteringLogSpectrogram,
        );

        let mut dsp = DspChainState::default();
        dsp.parametric_eq_l[1].gain_db = 9.0;
        dsp.parametric_eq_l[2].gain_db = 10.0;
        dsp.parametric_eq_l[3].gain_db = -9.0;
        dsp.graphic_eq_db[0] = 10.0;
        dsp.graphic_eq_db[7] = -10.0;
        rt.sync_dsp_state(&dsp);
        rt.set_master_volume_norm(0.85);

        assert!(rt.spec_freq_zoom() > 1.35);
        assert!(rt.scope_persist() < 0.88);
        assert!(rt.tonnetz_decay() > 0.85);
        assert!(rt.corr_trims[0] > 0.85);
        assert!(rt.corr_trims[7] < 0.15);
        assert!(rt.spec_floor_db > -70.0);
        assert!(rt.scope_gain > 2.0);
        assert!(rt.tonnetz_sens > 1.8);
    }

    #[test]
    fn wave10_shaders_compile_under_naga_and_scrub_non_finite_inputs() {
        let ctx = HeadlessRenderContext::new_headless()
            .expect("expected headless Vulkan/Lavapipe adapter");
        let group0 = AudioGroup0Resources::new(&ctx.device);
        let pipes = MasteringWave10Pipelines::new(&ctx.device, &group0);

        let mut bad_snap = AudioFrameSnapshot::default();
        bad_snap.momentary_lufs = f32::NAN;
        bad_snap.short_term_lufs = f32::INFINITY;
        bad_snap.integrated_lufs = f32::NEG_INFINITY;
        bad_snap.true_peak_dbfs = f32::NAN;
        bad_snap.phase_corr_8[0] = f32::NAN;
        bad_snap.bands_512_mid[0] = f32::INFINITY;
        bad_snap.bands_64_mid[2] = f32::NAN;
        bad_snap.chroma_12[0] = f32::NAN;
        bad_snap.cqt_84[5] = f32::INFINITY;

        for kind in [
            HardwareDisplayKind::MasteringLoudnessRadar,
            HardwareDisplayKind::MasteringLogSpectrogram,
            HardwareDisplayKind::MasteringMsVectorscope,
            HardwareDisplayKind::MasteringMultibandCorrelometer,
            HardwareDisplayKind::HarmonicEulerTonnetz,
        ] {
            let mut rt = pipes.create_runtime(&ctx.device, &ctx.queue, kind);
            assert!(
                rt.vram_bytes < 16 * 1024 * 1024,
                "{kind:?} runtime VRAM too high: {}",
                rt.vram_bytes
            );
            let mut dsp = DspChainState::default();
            dsp.dbfb_enabled = true;
            dsp.parametric_eq_l[2].gain_db = f32::NAN;
            dsp.graphic_eq_db[3] = f32::INFINITY;
            rt.sync_dsp_state(&dsp);

            let u = rt.step_and_upload(&ctx.queue, &bad_snap, 0.016);
            let words: &[f32] = bytemuck::cast_slice(std::slice::from_ref(&u));
            for (idx, &v) in words[..16].iter().chain(words[32..36].iter()).enumerate() {
                assert!(v.is_finite(), "non-finite f32 field {idx} on {kind:?}: {v}");
            }

            // Exercise real GPU compute dispatch + ping-pong swap + persistence zero-clear
            let mut enc = ctx.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("w10_test_enc"),
            });
            pipes.update_and_dispatch(&ctx.queue, &mut enc, &group0, &mut rt, &bad_snap, 0.016);
            ctx.queue.submit(Some(enc.finish()));
            let _ = ctx.device.poll(wgpu::PollType::wait_indefinitely());
            rt.clear_persistence(&ctx.queue);
        }
    }
}
