use bytemuck::{Pod, Zeroable};
use half::f16;
use sonora_core::{
    clamp_f16_finite, fin0, AudioFrameSnapshot, AZIMUTH_BANDS, AZIMUTH_HIST_BINS, CHROMA_BINS,
    CQT_BINS, PHASE_CORR_BANDS, STEREO_PCM_1024,
};

pub const AUDIO_TEX_WIDTH: u32 = 512;
pub const AUDIO_TEX_HEIGHT: u32 = 7;
pub const AUDIO_TEX_TEXELS: usize = (AUDIO_TEX_WIDTH * AUDIO_TEX_HEIGHT) as usize;

/// 16-byte-aligned global `@group(0) @binding(0)` uniform block automatically bound
/// to every preset shader. All fields are strictly `fin0`-sanitized.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct AudioUniformBlock {
    pub tempo_and_pulse: [f32; 4], // [bpm, beat_phase, downbeat_pulse, dsp_bypass_flag]
    pub ballistics: [f32; 4],      // [fast_transient, punch_groove, macro_envelope, crest_factor_db]
    pub spectral_energy: [f32; 4], // [spectral_centroid_hz, haas_azimuth_rad, harmonic_energy, percussive_energy]
    pub loudness_a: [f32; 4],      // [momentary_lufs, short_term_lufs, integrated_lufs, lra_lu]
    pub loudness_key: [f32; 4],    // [true_peak_dbfs, key_root, key_minor, key_confidence]
    pub phase_corr_8: [[f32; 4]; 2],
    pub chroma_12: [[f32; 4]; 3],
}

impl AudioUniformBlock {
    pub fn from_snapshot(snap: &AudioFrameSnapshot) -> Self {
        Self {
            tempo_and_pulse: [
                fin0(snap.bpm),
                fin0(snap.beat_phase),
                fin0(snap.downbeat_pulse),
                if snap.dsp_bypass { 1.0 } else { 0.0 },
            ],
            ballistics: [
                fin0(snap.fast_transient),
                fin0(snap.punch_groove),
                fin0(snap.macro_envelope),
                fin0(snap.crest_factor_db),
            ],
            spectral_energy: [
                fin0(snap.spectral_centroid_hz),
                fin0(snap.haas_azimuth_rad),
                fin0(snap.harmonic_energy),
                fin0(snap.percussive_energy),
            ],
            loudness_a: [
                fin0(snap.momentary_lufs),
                fin0(snap.short_term_lufs),
                fin0(snap.integrated_lufs),
                fin0(snap.lra_lu),
            ],
            loudness_key: [
                fin0(snap.true_peak_dbfs),
                snap.dominant_key_root as f32,
                if snap.dominant_key_minor { 1.0 } else { 0.0 },
                fin0(snap.key_confidence),
            ],
            phase_corr_8: [
                [
                    fin0(snap.phase_corr_8[0]),
                    fin0(snap.phase_corr_8[1]),
                    fin0(snap.phase_corr_8[2]),
                    fin0(snap.phase_corr_8[3]),
                ],
                [
                    fin0(snap.phase_corr_8[4]),
                    fin0(snap.phase_corr_8[5]),
                    fin0(snap.phase_corr_8[6]),
                    fin0(snap.phase_corr_8[7]),
                ],
            ],
            chroma_12: [
                [
                    fin0(snap.chroma_12[0]),
                    fin0(snap.chroma_12[1]),
                    fin0(snap.chroma_12[2]),
                    fin0(snap.chroma_12[3]),
                ],
                [
                    fin0(snap.chroma_12[4]),
                    fin0(snap.chroma_12[5]),
                    fin0(snap.chroma_12[6]),
                    fin0(snap.chroma_12[7]),
                ],
                [
                    fin0(snap.chroma_12[8]),
                    fin0(snap.chroma_12[9]),
                    fin0(snap.chroma_12[10]),
                    fin0(snap.chroma_12[11]),
                ],
            ],
        }
    }

    pub fn all_finite(&self) -> bool {
        let words: &[f32] = bytemuck::cast_slice(std::slice::from_ref(self));
        words.iter().all(|v| v.is_finite())
    }
}

#[inline(always)]
fn pack_f16(v: f32) -> u16 {
    f16::from_f32(clamp_f16_finite(v)).to_bits()
}

/// CPU-side staging packer converting `AudioFrameSnapshot` into a `512 x 7` `Rgba16Float`
/// texture (`[[u16; 4]; 3584]`) + `AudioUniformBlock` with zero heap allocations.
pub struct AudioTexturePacker {
    pub texels: Box<[[u16; 4]; AUDIO_TEX_TEXELS]>,
    pub uniform: AudioUniformBlock,
}

impl Default for AudioTexturePacker {
    fn default() -> Self {
        Self::new()
    }
}

impl AudioTexturePacker {
    pub fn new() -> Self {
        Self {
            texels: Box::new([[0_u16; 4]; AUDIO_TEX_TEXELS]),
            uniform: AudioUniformBlock::default(),
        }
    }

    /// Packs all spectral, CQT, HPSS, waveform, azimuth, and correlation rows safely into `f16`.
    pub fn pack(&mut self, snap: &AudioFrameSnapshot) {
        self.uniform = AudioUniformBlock::from_snapshot(snap);
        let w = AUDIO_TEX_WIDTH as usize;

        // Row 0: 512-band spectrum [L, R, Mid, Side]
        for x in 0..512 {
            self.texels[x] = [
                pack_f16(snap.bands_512_l[x]),
                pack_f16(snap.bands_512_r[x]),
                pack_f16(snap.bands_512_mid[x]),
                pack_f16(snap.bands_512_side[x]),
            ];
        }

        // Row 1: packed multi-resolution bands, 84-bin CQT, and 16-band stereo field
        let r1 = w;
        for x in 0..w {
            self.texels[r1 + x] = [0; 4];
        }
        // [0..128]: 128-band [L, R, Mid, Side]
        for i in 0..128 {
            self.texels[r1 + i] = [
                pack_f16(snap.bands_128_l[i]),
                pack_f16(snap.bands_128_r[i]),
                pack_f16(snap.bands_128_mid[i]),
                pack_f16(snap.bands_128_side[i]),
            ];
        }
        // [128..192]: 64-band [L, R, Mid, Side]
        for i in 0..64 {
            self.texels[r1 + 128 + i] = [
                pack_f16(snap.bands_64_l[i]),
                pack_f16(snap.bands_64_r[i]),
                pack_f16(snap.bands_64_mid[i]),
                pack_f16(snap.bands_64_side[i]),
            ];
        }
        // [192..276]: 84-bin CQT [cqt, harmonic, percussive, 0]
        for i in 0..CQT_BINS {
            self.texels[r1 + 192 + i] = [
                pack_f16(snap.cqt_84[i]),
                pack_f16(snap.cqt_harmonic_84[i]),
                pack_f16(snap.cqt_percussive_84[i]),
                0,
            ];
        }
        // [276..292]: 16-band [azimuth_16, side_ratio_16, phase_corr_8[i/2], 0]
        for i in 0..AZIMUTH_BANDS {
            let pc_idx = (i / 2).min(PHASE_CORR_BANDS - 1);
            self.texels[r1 + 276 + i] = [
                pack_f16(snap.azimuth_16[i]),
                pack_f16(snap.side_ratio_16[i]),
                pack_f16(snap.phase_corr_8[pc_idx]),
                0,
            ];
        }

        // Row 2: 512-sample stereo waveform [L, R, Mid, Side]
        let r2 = w * 2;
        for x in 0..512 {
            let l = fin0(snap.waveform_512_l[x]);
            let r = fin0(snap.waveform_512_r[x]);
            self.texels[r2 + x] = [
                pack_f16(l),
                pack_f16(r),
                pack_f16(0.5 * (l + r)),
                pack_f16(0.5 * (l - r)),
            ];
        }

        // Row 3: smoothly resampled 512-texel CQT/Chroma lookup
        let r3 = w * 3;
        for x in 0..w {
            let u = x as f32 / (w - 1) as f32;
            let cqt_pos = u * (CQT_BINS - 1) as f32;
            let c0 = cqt_pos.floor() as usize;
            let c1 = (c0 + 1).min(CQT_BINS - 1);
            let cf = cqt_pos - c0 as f32;
            let cqt_i = snap.cqt_84[c0] + (snap.cqt_84[c1] - snap.cqt_84[c0]) * cf;
            let h_i = snap.cqt_harmonic_84[c0] + (snap.cqt_harmonic_84[c1] - snap.cqt_harmonic_84[c0]) * cf;
            let p_i = snap.cqt_percussive_84[c0] + (snap.cqt_percussive_84[c1] - snap.cqt_percussive_84[c0]) * cf;

            let ch_pos = u * (CHROMA_BINS - 1) as f32;
            let ch0 = ch_pos.floor() as usize;
            let ch1 = (ch0 + 1).min(CHROMA_BINS - 1);
            let chf = ch_pos - ch0 as f32;
            let ch_i = snap.chroma_12[ch0] + (snap.chroma_12[ch1] - snap.chroma_12[ch0]) * chf;

            self.texels[r3 + x] = [pack_f16(cqt_i), pack_f16(h_i), pack_f16(p_i), pack_f16(ch_i)];
        }

        // Row 4: sample-accurate unwindowed 512-frame stereo PCM ring [L, R, Mid, Side]
        let r4 = w * 4;
        let mut sum_sq_l = 0.0_f32;
        let mut sum_sq_r = 0.0_f32;
        for x in 0..512 {
            let l = fin0(snap.pcm_lr[x][0]).clamp(-4.0, 4.0);
            let r = fin0(snap.pcm_lr[x][1]).clamp(-4.0, 4.0);
            sum_sq_l += l * l;
            sum_sq_r += r * r;
            self.texels[r4 + x] = [
                pack_f16(l),
                pack_f16(r),
                pack_f16(0.5 * (l + r)),
                pack_f16(0.5 * (l - r)),
            ];
        }
        let rms_l = (sum_sq_l / 512.0).sqrt();
        let rms_r = (sum_sq_r / 512.0).sqrt();
        // Row 1 metadata texel x=292: [trigger_offset, pcm_len, rms_l, rms_r]
        self.texels[r1 + 292] = [
            pack_f16(snap.trigger_offset.min(511) as f32),
            pack_f16(512.0),
            pack_f16(rms_l),
            pack_f16(rms_r),
        ];
        // Row 1 metadata texel x=293: [transient_punch, stream_sr_khz, stream_bits, stream_is_float]
        self.texels[r1 + 293] = [
            pack_f16(snap.transient_punch),
            pack_f16(snap.stream_sample_rate_hz as f32 * 0.001),
            pack_f16(snap.stream_bits_per_sample as f32),
            pack_f16(if snap.stream_is_float { 1.0 } else { 0.0 }),
        ];
        // Row 1 [296..327]: 31-band multi-rate IEC 61260 + HPSS [iso31_l, iso31_r, harmonic_31, percussive_31]
        for i in 0..sonora_core::ISO_31_BANDS {
            self.texels[r1 + 296 + i] = [
                pack_f16(snap.iso31_l[i]),
                pack_f16(snap.iso31_r[i]),
                pack_f16(snap.harmonic_energy_31[i]),
                pack_f16(snap.percussive_energy_31[i]),
            ];
        }
        // Row 1 [328..330]: 4-band phase correlation, stereo RMS [L,R,M,S], stereo Peak [L,R,M,S]
        self.texels[r1 + 328] = [
            pack_f16(snap.phase_corr_4[0]),
            pack_f16(snap.phase_corr_4[1]),
            pack_f16(snap.phase_corr_4[2]),
            pack_f16(snap.phase_corr_4[3]),
        ];
        self.texels[r1 + 329] = [
            pack_f16(snap.rms_l),
            pack_f16(snap.rms_r),
            pack_f16(snap.rms_mid),
            pack_f16(snap.rms_side),
        ];
        self.texels[r1 + 330] = [
            pack_f16(snap.peak_l),
            pack_f16(snap.peak_r),
            pack_f16(snap.peak_mid),
            pack_f16(snap.peak_side),
        ];
        // Row 1 [332..348]: 64-bin 180-degree stereo azimuth histogram (4 bins per texel)
        for g in 0..(AZIMUTH_HIST_BINS / 4) {
            let b = g * 4;
            self.texels[r1 + 332 + g] = [
                pack_f16(snap.azimuth_64[b]),
                pack_f16(snap.azimuth_64[b + 1]),
                pack_f16(snap.azimuth_64[b + 2]),
                pack_f16(snap.azimuth_64[b + 3]),
            ];
        }

        // Rows 5..=6: 1024 contiguous unmixed stereo PCM pairs [L, R, M, S]
        let has_stereo_1024 = snap
            .stereo_pcm_1024
            .iter()
            .any(|p| fin0(p[0]).abs() > 0.0 || fin0(p[1]).abs() > 0.0);
        let has_pcm512 = !has_stereo_1024
            && snap
                .pcm_lr
                .iter()
                .any(|p| fin0(p[0]).abs() > 0.0 || fin0(p[1]).abs() > 0.0);
        let half = STEREO_PCM_1024 / 2;
        let r5 = w * 5;
        let r6 = w * 6;
        for i in 0..STEREO_PCM_1024 {
            let [raw_l, raw_r] = if has_stereo_1024 {
                snap.stereo_pcm_1024[i]
            } else if has_pcm512 {
                snap.pcm_lr[i & 511]
            } else {
                [0.0, 0.0]
            };
            let l = fin0(raw_l).clamp(-4.0, 4.0);
            let r = fin0(raw_r).clamp(-4.0, 4.0);
            let idx = if i < half { r5 + i } else { r6 + (i - half) };
            self.texels[idx] = [
                pack_f16(l),
                pack_f16(r),
                pack_f16(0.5 * (l + r)),
                pack_f16(0.5 * (r - l)),
            ];
        }
    }

    pub fn all_texels_finite(&self) -> bool {
        self.texels.iter().all(|px| {
            px.iter()
                .all(|&bits| f16::from_bits(bits).is_finite())
        })
    }

    pub fn all_finite(&self) -> bool {
        self.uniform.all_finite() && self.all_texels_finite()
    }
}

/// GPU `@group(0)` resources binding `u_audio` uniform + `Rgba16Float` `t_audio_data`
/// + filtering sampler automatically to every preset shader.
pub struct AudioGroup0Resources {
    pub packer: AudioTexturePacker,
    pub uniform_buffer: wgpu::Buffer,
    pub texture: wgpu::Texture,
    pub texture_view: wgpu::TextureView,
    pub sampler: wgpu::Sampler,
    pub bind_group_layout: wgpu::BindGroupLayout,
    pub bind_group: wgpu::BindGroup,
}

impl AudioGroup0Resources {
    pub fn new(device: &wgpu::Device) -> Self {
        let uniform_buffer = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_group0_audio_uniform"),
            size: std::mem::size_of::<AudioUniformBlock>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_group0_audio_rgba16f"),
            size: wgpu::Extent3d {
                width: AUDIO_TEX_WIDTH,
                height: AUDIO_TEX_HEIGHT,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });

        let texture_view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_group0_audio_sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });

        let bind_group_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_group0_audio_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT | wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT | wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::VERTEX_FRAGMENT | wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });

        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_group0_audio_bg"),
            layout: &bind_group_layout,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform_buffer.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&texture_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&sampler),
                },
            ],
        });

        Self {
            packer: AudioTexturePacker::new(),
            uniform_buffer,
            texture,
            texture_view,
            sampler,
            bind_group_layout,
            bind_group,
        }
    }

    /// Uploads a fresh `AudioFrameSnapshot` into Group 0 uniform buffer + `Rgba16Float` texture.
    pub fn upload(&mut self, queue: &wgpu::Queue, snap: &AudioFrameSnapshot) {
        self.packer.pack(snap);
        queue.write_buffer(&self.uniform_buffer, 0, bytemuck::bytes_of(&self.packer.uniform));
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            bytemuck::cast_slice(self.packer.texels.as_slice()),
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(AUDIO_TEX_WIDTH * 8),
                rows_per_image: Some(AUDIO_TEX_HEIGHT),
            },
            wgpu::Extent3d {
                width: AUDIO_TEX_WIDTH,
                height: AUDIO_TEX_HEIGHT,
                depth_or_array_layers: 1,
            },
        );
    }

    /// Builds a `PipelineLayout` that automatically places Group 0 audio bindings at `@group(0)`
    /// ahead of any preset-specific bind group layouts.
    pub fn create_preset_pipeline_layout(
        &self,
        device: &wgpu::Device,
        extra_group_layouts: &[&wgpu::BindGroupLayout],
    ) -> wgpu::PipelineLayout {
        let mut layouts: Vec<Option<&wgpu::BindGroupLayout>> =
            Vec::with_capacity(1 + extra_group_layouts.len());
        layouts.push(Some(&self.bind_group_layout));
        for &g in extra_group_layouts {
            layouts.push(Some(g));
        }
        device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_preset_pipeline_layout"),
            bind_group_layouts: &layouts,
            immediate_size: 0,
        })
    }
}

pub const GROUP0_WGSL_HEADER: &str = r#"
struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

fn sonora_pcm_lr(idx: i32) -> vec2<f32> {
    return textureLoad(t_audio_data, vec2<i32>(clamp(idx, 0, 511), 4), 0).rg;
}

fn sonora_pcm_trigger_offset() -> u32 {
    return min(u32(max(round(textureLoad(t_audio_data, vec2<i32>(292, 1), 0).r), 0.0)), 511u);
}

fn sonora_iso31_lrhp(band: i32) -> vec4<f32> {
    return textureLoad(t_audio_data, vec2<i32>(296 + clamp(band, 0, 30), 1), 0);
}

fn sonora_transient_punch() -> f32 {
    return textureLoad(t_audio_data, vec2<i32>(293, 1), 0).r;
}

fn sonora_pcm1024_lr(idx: i32) -> vec2<f32> {
    let i = clamp(idx, 0, 1023);
    let row = select(5, 6, i >= 512);
    let col = i - row_offset_pcm1024(row);
    return textureLoad(t_audio_data, vec2<i32>(col, row), 0).rg;
}

fn row_offset_pcm1024(row: i32) -> i32 {
    return select(0, 512, row == 6);
}

fn sonora_phase_corr4() -> vec4<f32> {
    return textureLoad(t_audio_data, vec2<i32>(328, 1), 0);
}

fn sonora_stereo_rms_lrms() -> vec4<f32> {
    return textureLoad(t_audio_data, vec2<i32>(329, 1), 0);
}

fn sonora_stereo_peak_lrms() -> vec4<f32> {
    return textureLoad(t_audio_data, vec2<i32>(330, 1), 0);
}

fn sonora_azimuth64(bin: i32) -> f32 {
    let b = clamp(bin, 0, 63);
    let texel = textureLoad(t_audio_data, vec2<i32>(332 + i32(u32(b) >> 2u), 1), 0);
    let lane = u32(b) & 3u;
    if (lane == 0u) {
        return texel.x;
    } else if (lane == 1u) {
        return texel.y;
    } else if (lane == 2u) {
        return texel.z;
    }
    return texel.w;
}
"#;

/// Headless `wgpu` rendering context executing on Vulkan (Lavapipe) or any available adapter
/// to validate Group 0 audio texture uploads and WGSL preset shader binding.
pub struct HeadlessRenderContext {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub audio_group0: AudioGroup0Resources,
    pub adapter_name: String,
}

pub fn requested_device_limits(adapter: &wgpu::Adapter) -> wgpu::Limits {
    let hw = adapter.limits();
    let mut lim = wgpu::Limits::default()
        .using_resolution(hw.clone())
        .using_alignment(hw.clone());
    lim.max_texture_dimension_2d = hw.max_texture_dimension_2d;
    lim.max_storage_buffer_binding_size = hw.max_storage_buffer_binding_size;
    lim.max_buffer_size = hw.max_buffer_size;
    lim
}

impl HeadlessRenderContext {
    pub fn new_headless() -> Result<Self, String> {
        let instance = wgpu::Instance::default();
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: None,
            force_fallback_adapter: false,
            apply_limit_buckets: false,
        }))
        .or_else(|_| {
            pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::LowPower,
                compatible_surface: None,
                force_fallback_adapter: true,
                apply_limit_buckets: false,
            }))
        })
        .map_err(|e| format!("no wgpu adapter available: {e}"))?;

        let adapter_name = adapter.get_info().name;
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            label: Some("sonora_headless_device"),
            required_limits: requested_device_limits(&adapter),
            ..Default::default()
        }))
        .map_err(|e| format!("request_device failed: {e}"))?;

        let audio_group0 = AudioGroup0Resources::new(&device);
        Ok(Self {
            device,
            queue,
            audio_group0,
            adapter_name,
        })
    }

    pub fn upload_snapshot(&mut self, snap: &AudioFrameSnapshot) {
        self.audio_group0.upload(&self.queue, snap);
    }

    /// Binds `@group(0)` to a WGSL compute preset shader, samples `u_audio` and `t_audio_data`,
    /// reads the results back to CPU, and returns `[bpm, centroid, momentary_lufs, cqt_bin_45, spec_mid_0, wave_l_0, chroma_a, bypass_flag]`.
    pub fn verify_group0_shader_sampling(
        &mut self,
        snap: &AudioFrameSnapshot,
    ) -> Result<[f32; 8], String> {
        self.upload_snapshot(snap);

        let wgsl = format!(
            r#"{GROUP0_WGSL_HEADER}
@group(1) @binding(0) var<storage, read_write> out_vals: array<f32, 8>;

@compute @workgroup_size(1)
fn main() {{
    let cqt45 = textureLoad(t_audio_data, vec2<i32>(192 + 45, 1), 0).r;
    let spec_mid = textureLoad(t_audio_data, vec2<i32>(0, 0), 0).b;
    let wave_l = textureLoad(t_audio_data, vec2<i32>(0, 2), 0).r;
    out_vals[0] = u_audio.tempo_and_pulse.x;
    out_vals[1] = u_audio.spectral_energy.x;
    out_vals[2] = u_audio.loudness_a.x;
    out_vals[3] = cqt45;
    out_vals[4] = spec_mid;
    out_vals[5] = wave_l;
    out_vals[6] = u_audio.chroma_12[2].y;
    out_vals[7] = u_audio.tempo_and_pulse.w;
}}
"#
        );

        self.run_group0_readback(&wgsl)
    }

    /// Verifies Row 4 unwindowed stereo PCM ring (`sonora_pcm_lr`) and Row 1 texel 292
    /// rising-edge trigger offset (`sonora_pcm_trigger_offset`) on the GPU.
    /// Returns `[trig_offset, pcm_l_at_trig, pcm_r_at_trig, pcm_l_0, pcm_r_511, meta_len, rms_l, rms_r]`.
    pub fn verify_group0_pcm_ring_sampling(
        &mut self,
        snap: &AudioFrameSnapshot,
    ) -> Result<[f32; 8], String> {
        self.upload_snapshot(snap);
        let wgsl = format!(
            r#"{GROUP0_WGSL_HEADER}
@group(1) @binding(0) var<storage, read_write> out_vals: array<f32, 8>;

@compute @workgroup_size(1)
fn main() {{
    let trig = sonora_pcm_trigger_offset();
    let lr_trig = sonora_pcm_lr(i32(trig));
    let lr_0 = sonora_pcm_lr(0);
    let lr_511 = sonora_pcm_lr(511);
    let pcm_meta = textureLoad(t_audio_data, vec2<i32>(292, 1), 0);
    out_vals[0] = f32(trig);
    out_vals[1] = lr_trig.x;
    out_vals[2] = lr_trig.y;
    out_vals[3] = lr_0.x;
    out_vals[4] = lr_511.y;
    out_vals[5] = pcm_meta.y;
    out_vals[6] = pcm_meta.z;
    out_vals[7] = pcm_meta.w;
}}
"#
        );
        self.run_group0_readback(&wgsl)
    }

    /// Verifies Rows 5..=6 unmixed 1024-pair stereo PCM (`sonora_pcm1024_lr`) and Row 1
    /// `[328..348]` 4-band phase correlation, stereo RMS/Peak, and 64-bin azimuth on the GPU.
    /// Returns `[pcm0_l, pcm512_r, pcm1023_l, corr_low, rms_mid, peak_side, az_10, az_63]`.
    pub fn verify_group0_stereo1024_sampling(
        &mut self,
        snap: &AudioFrameSnapshot,
    ) -> Result<[f32; 8], String> {
        self.upload_snapshot(snap);
        let wgsl = format!(
            r#"{GROUP0_WGSL_HEADER}
@group(1) @binding(0) var<storage, read_write> out_vals: array<f32, 8>;

@compute @workgroup_size(1)
fn main() {{
    let p0 = sonora_pcm1024_lr(0);
    let p512 = sonora_pcm1024_lr(512);
    let p1023 = sonora_pcm1024_lr(1023);
    let c4 = sonora_phase_corr4();
    let rms = sonora_stereo_rms_lrms();
    let pk = sonora_stereo_peak_lrms();
    out_vals[0] = p0.x;
    out_vals[1] = p512.y;
    out_vals[2] = p1023.x;
    out_vals[3] = c4.y;
    out_vals[4] = rms.z;
    out_vals[5] = pk.w;
    out_vals[6] = sonora_azimuth64(10);
    out_vals[7] = sonora_azimuth64(63);
}}
"#
        );
        self.run_group0_readback(&wgsl)
    }

    fn run_group0_readback(&self, wgsl: &str) -> Result<[f32; 8], String> {
        let shader = self
            .device
            .create_shader_module(wgpu::ShaderModuleDescriptor {
                label: Some("sonora_group0_verify_wgsl"),
                source: wgpu::ShaderSource::Wgsl(wgsl.into()),
            });

        let out_size = (8 * std::mem::size_of::<f32>()) as u64;
        let out_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_group0_verify_out"),
            size: out_size,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_SRC,
            mapped_at_creation: false,
        });
        let read_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_group0_verify_readback"),
            size: out_size,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let bgl1 = self
            .device
            .create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
                label: Some("sonora_group1_out_bgl"),
                entries: &[wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: false },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                }],
            });
        let bg1 = self.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_group1_out_bg"),
            layout: &bgl1,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: out_buf.as_entire_binding(),
            }],
        });

        let pipeline_layout = self
            .audio_group0
            .create_preset_pipeline_layout(&self.device, &[&bgl1]);
        let pipeline = self
            .device
            .create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
                label: Some("sonora_group0_verify_pipeline"),
                layout: Some(&pipeline_layout),
                module: &shader,
                entry_point: Some("main"),
                compilation_options: Default::default(),
                cache: None,
            });

        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("sonora_group0_verify_enc"),
            });
        {
            let mut pass = enc.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_group0_verify_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&pipeline);
            pass.set_bind_group(0, &self.audio_group0.bind_group, &[]);
            pass.set_bind_group(1, &bg1, &[]);
            pass.dispatch_workgroups(1, 1, 1);
        }
        enc.copy_buffer_to_buffer(&out_buf, 0, &read_buf, 0, out_size);
        self.queue.submit(Some(enc.finish()));

        let slice = read_buf.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |res| {
            let _ = tx.send(res);
        });
        let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
        rx.recv()
            .map_err(|e| format!("map recv failed: {e}"))?
            .map_err(|e| format!("map_async failed: {e:?}"))?;

        let data = slice
            .get_mapped_range()
            .map_err(|e| format!("get_mapped_range failed: {e:?}"))?;
        let vals: [f32; 8] = bytemuck::cast_slice(&data)[..8]
            .try_into()
            .map_err(|_| "unexpected readback length".to_string())?;
        drop(data);
        read_buf.unmap();
        Ok(vals)
    }
}
