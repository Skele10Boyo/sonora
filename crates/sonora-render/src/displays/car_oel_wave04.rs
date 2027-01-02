use bytemuck::{Pod, Zeroable};
use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
    ISO_GRAPHIC_10_FREQS_HZ,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::DiegeticBounceLight;

pub const WAVE04_W: u32 = 1024;
pub const WAVE04_H_1DIN: u32 = 256;
pub const WAVE04_H_2DIN: u32 = 384;

pub const BANDS_16_P8600_HZ: [f32; 16] = [
    31.5, 48.0, 72.0, 110.0, 165.0, 250.0, 380.0, 580.0, 880.0, 1320.0, 2000.0, 3050.0, 4600.0,
    7000.0, 10_600.0, 16_000.0,
];

pub const BANDS_13_M600_HZ: [f32; 13] = [
    40.0, 63.0, 100.0, 160.0, 250.0, 400.0, 630.0, 1000.0, 1600.0, 2500.0, 4000.0, 8000.0,
    16_000.0,
];

pub const BANDS_20_XDP4000_HZ: [f32; 20] = [
    25.0, 36.0, 50.0, 72.0, 100.0, 145.0, 200.0, 290.0, 400.0, 580.0, 800.0, 1150.0, 1600.0,
    2300.0, 3200.0, 4600.0, 6400.0, 9200.0, 13_000.0, 18_500.0,
];

pub const PEQ_10_XDP4000_HZ: [f32; 10] = ISO_GRAPHIC_10_FREQS_HZ;

/// Retired 16-byte-aligned uniform layout preserved for ABI compatibility with legacy callers.
/// Total size: 496 bytes (`31 x vec4<f32>`).
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct CarWave04OelUniform {
    pub levels_32: [[f32; 4]; 8],
    pub peaks_32: [[f32; 4]; 8],
    pub eq_curve_32: [[f32; 4]; 8],
    /// 10-band discrete parametric EQ markers padded to 12 floats (`3 x vec4<f32>`).
    pub peq_12: [[f32; 4]; 3],
    /// `[dbfb_on, dbfb_gain_norm, surround_on, venue_code]`
    pub status_a: [f32; 4],
    /// `[master_volume_norm, dsp_bypass, l_meter, r_meter]`
    pub status_b: [f32; 4],
    /// `[anim_time_sec, beat_phase, transient_env, stereo_width]`
    pub anim: [f32; 4],
    /// `[phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]`
    pub tuning: [f32; 4],
}

/// Retired zero-pipeline stub retaining `SonoraRenderer`'s locked 61-field struct shape
/// after all 4 Wave 04 automotive units migrated to bespoke `DisplayController` providers.
pub struct CarOelWave04Pipelines;

impl CarOelWave04Pipelines {
    pub fn new(_device: &wgpu::Device, _audio_group0: &AudioGroup0Resources) -> Self {
        Self
    }

    pub fn create_runtime(
        &self,
        device: &wgpu::Device,
        kind: HardwareDisplayKind,
    ) -> CarOelWave04Runtime {
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_wave04_car_oel_retired_stub"),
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
        CarOelWave04Runtime {
            kind,
            width: 1,
            height: 1,
            _tex: tex,
            view,
            dbfb_active: false,
            dbfb_gain_norm: 0.0,
            surround_active: false,
            venue_code: 0.0,
            master_volume_norm: 0.72,
            dsp_bypass: true,
            l_meter: 0.0,
            r_meter: 0.0,
            tuning: [0.38, 0.55, 0.35],
            bounce_energy: 0.0,
            vram_bytes: 0,
        }
    }

    pub fn resize_runtime(
        &self,
        _device: &wgpu::Device,
        rt: &mut CarOelWave04Runtime,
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
        _rt: &mut CarOelWave04Runtime,
        _snap: &AudioFrameSnapshot,
        _dt_sec: f32,
    ) {
    }
}

/// Retired placeholder runtime kept solely so `SonoraRenderer` keeps its locked field count.
pub struct CarOelWave04Runtime {
    pub kind: HardwareDisplayKind,
    pub width: u32,
    pub height: u32,
    _tex: wgpu::Texture,
    pub view: wgpu::TextureView,
    pub dbfb_active: bool,
    pub dbfb_gain_norm: f32,
    pub surround_active: bool,
    pub venue_code: f32,
    pub master_volume_norm: f32,
    pub dsp_bypass: bool,
    pub l_meter: f32,
    pub r_meter: f32,
    pub tuning: [f32; 3],
    pub bounce_energy: f32,
    pub vram_bytes: u64,
}

impl CarOelWave04Runtime {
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
        let p3 = if matches!(self.kind, HardwareDisplayKind::OelCarPioneerDehP8600) {
            "scan_contrast"
        } else {
            "anode_mesh"
        };
        vec![
            ("phosphor_core".into(), self.tuning[0]),
            ("graticule_exc".into(), self.tuning[1]),
            (p3.into(), self.tuning[2]),
        ]
    }

    pub fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight::default()
    }

    pub fn sync_dsp_state(&mut self, _state: &DspChainState) {}
}
