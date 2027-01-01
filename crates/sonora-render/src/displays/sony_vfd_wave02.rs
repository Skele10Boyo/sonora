use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::DiegeticBounceLight;

pub const WAVE02_W_STD: u32 = 1024;
pub const WAVE02_H_MHC: u32 = 384;

pub const BANDS_15_MHC_HZ: [f32; 15] = [
    31.5, 50.0, 80.0, 125.0, 200.0, 315.0, 500.0, 800.0, 1250.0, 2000.0, 3150.0, 5000.0, 8000.0,
    12500.0, 16000.0,
];

/// Retired 16-byte-aligned uniform layout preserved for ABI compatibility with legacy callers.
/// Total size: 464 bytes (`29 x vec4<f32>`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct SonyWave02VfdUniform {
    pub levels_24: [[f32; 4]; 6],
    pub peaks_24: [[f32; 4]; 6],
    pub eq_markers_24: [[f32; 4]; 6],
    pub eq_curve_32: [[f32; 4]; 8],
    /// `[dbfb_active, dbfb_gain_norm, surround_active, venue_code]`
    pub status_a: [f32; 4],
    /// `[master_volume_norm, dsp_bypass, l_peak_meter, r_peak_meter]`
    pub status_b: [f32; 4],
    /// `[phosphor_core, graticule_exc, anode_mesh, 0.0]`
    pub tuning: [f32; 4],
}

/// Retired zero-pipeline stub retaining `SonoraRenderer`'s locked 61-field struct shape
/// after `HardwareDisplayKind::VfdMhc99Es` migrated to `VfdMhc99EsProvider`.
pub struct SonyVfdWave02Pipelines;

impl SonyVfdWave02Pipelines {
    pub fn new(_device: &wgpu::Device, _audio_group0: &AudioGroup0Resources) -> Self {
        Self
    }

    pub fn create_runtime(
        &self,
        device: &wgpu::Device,
        kind: HardwareDisplayKind,
    ) -> SonyVfdWave02Runtime {
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_wave02_vfd_retired_stub"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
        SonyVfdWave02Runtime {
            kind,
            width: 1,
            height: 1,
            _tex: tex,
            view,
            master_volume_norm: 0.72,
            tuning: [0.38, 0.55, 0.35],
            bounce_energy: 0.0,
            vram_bytes: 0,
        }
    }

    pub fn resize_runtime(
        &self,
        _device: &wgpu::Device,
        rt: &mut SonyVfdWave02Runtime,
        width: u32,
        height: u32,
    ) -> i64 {
        rt.width = width.max(1);
        rt.height = height.max(1);
        0
    }

    pub fn update_and_dispatch(
        &self,
        _queue: &wgpu::Queue,
        _encoder: &mut wgpu::CommandEncoder,
        _audio_group0: &AudioGroup0Resources,
        _rt: &mut SonyVfdWave02Runtime,
        _snap: &AudioFrameSnapshot,
        _dt_sec: f32,
    ) {
    }
}

/// Retired placeholder runtime kept solely so `SonoraRenderer` keeps its locked field count.
pub struct SonyVfdWave02Runtime {
    pub kind: HardwareDisplayKind,
    pub width: u32,
    pub height: u32,
    _tex: wgpu::Texture,
    pub view: wgpu::TextureView,
    pub master_volume_norm: f32,
    pub tuning: [f32; 3],
    pub bounce_energy: f32,
    pub vram_bytes: u64,
}

impl SonyVfdWave02Runtime {
    pub fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                match id {
                    "phosphor_core" => self.tuning[0] = fin0(v).clamp(0.0, 1.0),
                    "graticule_exc" => self.tuning[1] = fin0(v).clamp(0.0, 1.0),
                    "anode_mesh" | "scan_contrast" => self.tuning[2] = fin0(v).clamp(0.0, 1.0),
                    _ => {}
                }
            }
        }
    }

    pub fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("phosphor_core".into(), self.tuning[0]),
            ("graticule_exc".into(), self.tuning[1]),
            ("anode_mesh".into(), self.tuning[2]),
        ]
    }

    pub fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight::default()
    }

    pub fn sync_dsp_state(&mut self, _state: &DspChainState) {}
}
