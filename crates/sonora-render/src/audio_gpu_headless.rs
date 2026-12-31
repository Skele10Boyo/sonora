use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use sonora_core::AudioFrameSnapshot;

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

    /// Verifies Row 7 reassigned 512-bin spectrogram (`sonora_reassigned_spec512`) and Row 1
    /// texel `349` telemetry (`sonora_reassigned_telemetry`) on the GPU.
    /// Returns `[reassigned_0, raw_0, ms_255, peak_511, centroid_hz, crest_db, peak_hz, ms_width]`.
    pub fn verify_group0_reassigned_spec_sampling(
        &mut self,
        snap: &AudioFrameSnapshot,
    ) -> Result<[f32; 8], String> {
        self.upload_snapshot(snap);
        let wgsl = format!(
            r#"{GROUP0_WGSL_HEADER}
@group(1) @binding(0) var<storage, read_write> out_vals: array<f32, 8>;

@compute @workgroup_size(1)
fn main() {{
    let s0 = sonora_reassigned_spec512(0);
    let s255 = sonora_reassigned_spec512(255);
    let s511 = sonora_reassigned_spec512(511);
    let tel = sonora_reassigned_telemetry();
    out_vals[0] = s0.x;
    out_vals[1] = s0.y;
    out_vals[2] = s255.z;
    out_vals[3] = s511.w;
    out_vals[4] = tel.x;
    out_vals[5] = tel.y;
    out_vals[6] = tel.z;
    out_vals[7] = tel.w;
}}
"#
        );
        self.run_group0_readback(&wgsl)
    }

    /// Verifies Row 8 BS.1770-4 loudness, 4x true-peak (`dBTP`), PLR, ISP, and 64-bin distribution
    /// sampling helpers on the GPU.
    /// Returns `[M_lufs, I_lufs, lra_lu, tp_l_dbtp, hold_r_dbtp, plr_lu, isp_over_count, dist_12]`.
    pub fn verify_group0_loudness_metrology_sampling(
        &mut self,
        snap: &AudioFrameSnapshot,
    ) -> Result<[f32; 8], String> {
        self.upload_snapshot(snap);
        let wgsl = format!(
            r#"{GROUP0_WGSL_HEADER}
@group(1) @binding(0) var<storage, read_write> out_vals: array<f32, 8>;

@compute @workgroup_size(1)
fn main() {{
    let lufs = sonora_loudness_lufs_lra();
    let tp_lr = sonora_true_peak_lr_hold();
    let plr_isp = sonora_loudness_plr_isp();
    let clip = sonora_loudness_clip_meta();
    out_vals[0] = lufs.x;
    out_vals[1] = lufs.z;
    out_vals[2] = lufs.w;
    out_vals[3] = tp_lr.x;
    out_vals[4] = tp_lr.w;
    out_vals[5] = plr_isp.z;
    out_vals[6] = clip.y;
    out_vals[7] = sonora_loudness_dist64(12);
}}
"#
        );
        self.run_group0_readback(&wgsl)
    }

    /// Verifies Rows 9..=12 triggered 2048-pair stereo PCM (`sonora_scope_pcm2048_lr`) and Row 8
    /// texels `4..=5` scope pitch/crest/Haas telemetry helpers on the GPU.
    /// Returns `[pcm0_l, pcm1024_r, pcm2047_l, f0_hz, period_samples, pitch_conf, locked, lr_delay]`.
    pub fn verify_group0_scope2048_sampling(
        &mut self,
        snap: &AudioFrameSnapshot,
    ) -> Result<[f32; 8], String> {
        self.upload_snapshot(snap);
        let wgsl = format!(
            r#"{GROUP0_WGSL_HEADER}
@group(1) @binding(0) var<storage, read_write> out_vals: array<f32, 8>;

@compute @workgroup_size(1)
fn main() {{
    let p0 = sonora_scope_pcm2048_lr(0);
    let p1024 = sonora_scope_pcm2048_lr(1024);
    let p2047 = sonora_scope_pcm2048_lr(2047);
    let pitch = sonora_scope_pitch_telemetry();
    let crest_dt = sonora_scope_crest_delay_telemetry();
    out_vals[0] = p0.x;
    out_vals[1] = p1024.y;
    out_vals[2] = p2047.x;
    out_vals[3] = pitch.x;
    out_vals[4] = pitch.y;
    out_vals[5] = pitch.z;
    out_vals[6] = crest_dt.x;
    out_vals[7] = crest_dt.w;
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
