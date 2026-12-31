use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue, SoundfieldVenue,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{
    DiegeticBounceLight, DisplayController, DisplayProvider, BEZEL_SAFE_INSET_PX,
};
use crate::glb_scene::GlbScene;

pub const W13_POLAR_W: u32 = 1280;
pub const W13_POLAR_H: u32 = 640;
pub const W13_BIFROST_W: u32 = 1536;
pub const W13_BIFROST_H: u32 = 512;
pub const W13_CASCADE_W: u32 = 1536;
pub const W13_CASCADE_H: u32 = 512;
pub const W13_SOLARIS_W: u32 = 1024;
pub const W13_SOLARIS_H: u32 = 1024;

pub(crate) const MAX_BUF_VEC4: usize = 2048;
pub(crate) const CASCADE_SLICES: usize = 24;
pub(crate) const CASCADE_BANDS: usize = 64;
pub(crate) const SPECTRAL_TILT_DB_PER_OCT: f32 = 1.8;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct ScopesWave13Uniform {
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
        HardwareDisplayKind::ScopePolarStereo => (W13_POLAR_W, W13_POLAR_H),
        HardwareDisplayKind::ScopeBifrostPrism => (W13_BIFROST_W, W13_BIFROST_H),
        HardwareDisplayKind::ScopeStereoCascade => (W13_CASCADE_W, W13_CASCADE_H),
        HardwareDisplayKind::ScopeSolarisCorona => (W13_SOLARIS_W, W13_SOLARIS_H),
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

/// Modular `DisplayProvider` hosting the remaining 4 Wave 13 stereo goniometer, crystal bridge,
/// split waterfall, and heliocentric corona presets (`phosphor-scope` upgraded to `ScopeProvider` in E4).
pub struct ScopesWave13Provider {
    bgl: wgpu::BindGroupLayout,
    pipe_polar: wgpu::ComputePipeline,
    pipe_bifrost: wgpu::ComputePipeline,
    pipe_cascade: wgpu::ComputePipeline,
    pipe_solaris: wgpu::ComputePipeline,
}

impl ScopesWave13Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_wave13_scopes_bgl"),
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

        let pipe_polar = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_polar_stereo",
            include_str!("../shaders/scope_polar_stereo.wgsl"),
        );
        let pipe_bifrost = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_bifrost",
            include_str!("../shaders/scope_bifrost.wgsl"),
        );
        let pipe_cascade = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_stereo_cascade",
            include_str!("../shaders/scope_stereo_cascade.wgsl"),
        );
        let pipe_solaris = make_compute_pipe(
            device,
            audio_group0,
            &bgl,
            "scope_solaris",
            include_str!("../shaders/scope_solaris.wgsl"),
        );

        Self {
            bgl,
            pipe_polar,
            pipe_bifrost,
            pipe_cascade,
            pipe_solaris,
        }
    }

    fn pipeline_for(&self, kind: HardwareDisplayKind) -> wgpu::ComputePipeline {
        match kind {
            HardwareDisplayKind::ScopePolarStereo => self.pipe_polar.clone(),
            HardwareDisplayKind::ScopeBifrostPrism => self.pipe_bifrost.clone(),
            HardwareDisplayKind::ScopeStereoCascade => self.pipe_cascade.clone(),
            HardwareDisplayKind::ScopeSolarisCorona => self.pipe_solaris.clone(),
            _ => self.pipe_polar.clone(),
        }
    }
}

impl DisplayProvider for ScopesWave13Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind.is_wave13_stereo_scope()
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
            label: Some("sonora_wave13_display_tex"),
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
            label: Some("sonora_wave13_uniform"),
            size: std::mem::size_of::<ScopesWave13Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let data_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_wave13_data"),
            size: (MAX_BUF_VEC4 * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave13_bg"),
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
            + std::mem::size_of::<ScopesWave13Uniform>() as u64
            + (MAX_BUF_VEC4 * 16) as u64;

        let mut ctrl = ScopesWave13Controller {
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
            stage_width: 1.0,
            peak_hold_sec: 0.85,
            lobe_gain: 1.05,
            prism_dispersion: 1.0,
            spine_glow: 1.15,
            beam_gain: 1.02,
            decay_left_ms: 210.0,
            decay_right_ms: 210.0,
            cascade_elev: 1.05,
            cascade_ring_l: vec![0.0; CASCADE_SLICES * CASCADE_BANDS],
            cascade_ring_r: vec![0.0; CASCADE_SLICES * CASCADE_BANDS],
            cascade_head: 0,
            cascade_accum: 0.0,
            flare_gain: 1.05,
            loop_tension: 0.85,
            blackbody_temp: 1.0,
            smooth_a: [0.0; 128],
            smooth_b: [0.0; 128],
            peak_a: [0.0; 128],
            peak_b: [0.0; 128],
            timer_a: [0.0; 128],
            timer_b: [0.0; 128],
            az_smooth: [0.0; 64],
            az_peak: [0.0; 64],
            persist_lobe: [0.0; 64],
            gpu_buf: vec![[0.0; 4]; MAX_BUF_VEC4],
            last_bounce: DiegeticBounceLight::default(),
        };
        ctrl.init_defaults();
        Box::new(ctrl)
    }
}

pub struct ScopesWave13Controller {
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
    pub(crate) time_sec: f32,
    silence_sec: f32,
    pub(crate) master_volume_norm: f32,
    pub(crate) hold_toggle: bool,
    pub(crate) mode_toggle: bool,
    pub(crate) stage_width: f32,
    pub(crate) peak_hold_sec: f32,
    pub(crate) lobe_gain: f32,
    pub(crate) prism_dispersion: f32,
    pub(crate) spine_glow: f32,
    pub(crate) beam_gain: f32,
    pub(crate) decay_left_ms: f32,
    pub(crate) decay_right_ms: f32,
    pub(crate) cascade_elev: f32,
    pub(crate) cascade_ring_l: Vec<f32>,
    pub(crate) cascade_ring_r: Vec<f32>,
    pub(crate) cascade_head: usize,
    pub(crate) cascade_accum: f32,
    pub(crate) flare_gain: f32,
    pub(crate) loop_tension: f32,
    pub(crate) blackbody_temp: f32,
    pub(crate) smooth_a: [f32; 128],
    pub(crate) smooth_b: [f32; 128],
    pub(crate) peak_a: [f32; 128],
    pub(crate) peak_b: [f32; 128],
    pub(crate) timer_a: [f32; 128],
    pub(crate) timer_b: [f32; 128],
    pub(crate) az_smooth: [f32; 64],
    pub(crate) az_peak: [f32; 64],
    pub(crate) persist_lobe: [f32; 64],
    pub(crate) gpu_buf: Vec<[f32; 4]>,
    pub(crate) last_bounce: DiegeticBounceLight,
}

impl ScopesWave13Controller {
    fn init_defaults(&mut self) {
        let _ = BEZEL_SAFE_INSET_PX;
    }
}

impl DisplayController for ScopesWave13Controller {
    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        mut scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        let dt = dt_sec.clamp(0.001, 0.1);
        let t_scale = 1.0 - ((self.silence_sec - 0.08) / 0.18).clamp(0.0, 1.0);
        self.time_sec += dt * t_scale;
        if crate::displays::controller::is_snapshot_silent(snap) {
            self.silence_sec += dt;
        } else {
            self.silence_sec = 0.0;
        }
        if self.silence_sec > 0.10 {
            let damp = (-dt / 0.040).exp();
            crate::displays::controller::damp_slice_f32(&mut self.cascade_ring_l, damp);
            crate::displays::controller::damp_slice_f32(&mut self.cascade_ring_r, damp);
            crate::displays::controller::damp_slice_f32(&mut self.smooth_a, damp);
            crate::displays::controller::damp_slice_f32(&mut self.smooth_b, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_a, damp);
            crate::displays::controller::damp_slice_f32(&mut self.peak_b, damp);
            crate::displays::controller::damp_slice_f32(&mut self.timer_a, damp);
            crate::displays::controller::damp_slice_f32(&mut self.timer_b, damp);
            crate::displays::controller::damp_slice_f32(&mut self.az_smooth, damp);
            crate::displays::controller::damp_slice_f32(&mut self.az_peak, damp);
            crate::displays::controller::damp_slice_f32(&mut self.persist_lobe, damp);
        }

        let u = match self.kind {
            HardwareDisplayKind::ScopePolarStereo => self.update_polar_stereo(dt, snap),
            HardwareDisplayKind::ScopeBifrostPrism => {
                self.update_bifrost(dt, snap, scene.as_deref_mut())
            }
            HardwareDisplayKind::ScopeStereoCascade => self.update_stereo_cascade(dt, snap),
            HardwareDisplayKind::ScopeSolarisCorona => self.update_solaris(dt, snap),
            _ => ScopesWave13Uniform::default(),
        };

        if let Some(sc) = scene {
            sc.flush_articulated_batches(queue);
        }

        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(&self.data_buf, 0, bytemuck::cast_slice(&self.gpu_buf));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_wave13_compute_pass"),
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
            crate::displays::controller::create_display_target(device, "sonora_wave13_native", w, h);
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_wave13_native_bg"),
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
                    "stage_width" => self.stage_width = v.clamp(0.35, 1.80),
                    "peak_hold_sec" => self.peak_hold_sec = v.clamp(0.15, 2.50),
                    "lobe_gain" => self.lobe_gain = v.clamp(0.40, 1.80),
                    "prism_dispersion" => self.prism_dispersion = v.clamp(0.45, 1.65),
                    "spine_glow" => self.spine_glow = v.clamp(0.35, 2.00),
                    "beam_gain" => self.beam_gain = v.clamp(0.45, 1.80),
                    "decay_left_ms" => self.decay_left_ms = v.clamp(50.0, 900.0),
                    "decay_right_ms" => self.decay_right_ms = v.clamp(50.0, 900.0),
                    "cascade_elev" => self.cascade_elev = v.clamp(0.45, 1.80),
                    "flare_gain" => self.flare_gain = v.clamp(0.45, 1.80),
                    "loop_tension" => self.loop_tension = v.clamp(0.20, 1.50),
                    "blackbody_temp" => self.blackbody_temp = v.clamp(0.55, 1.55),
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
            HardwareDisplayKind::ScopePolarStereo => vec![
                ("stage_width".into(), self.stage_width),
                ("peak_hold_sec".into(), self.peak_hold_sec),
                ("lobe_gain".into(), self.lobe_gain),
            ],
            HardwareDisplayKind::ScopeBifrostPrism => vec![
                ("prism_dispersion".into(), self.prism_dispersion),
                ("spine_glow".into(), self.spine_glow),
                ("beam_gain".into(), self.beam_gain),
            ],
            HardwareDisplayKind::ScopeStereoCascade => vec![
                ("decay_left_ms".into(), self.decay_left_ms),
                ("decay_right_ms".into(), self.decay_right_ms),
                ("cascade_elev".into(), self.cascade_elev),
            ],
            HardwareDisplayKind::ScopeSolarisCorona => vec![
                ("flare_gain".into(), self.flare_gain),
                ("loop_tension".into(), self.loop_tension),
                ("blackbody_temp".into(), self.blackbody_temp),
            ],
            _ => Vec::new(),
        }
    }
}
