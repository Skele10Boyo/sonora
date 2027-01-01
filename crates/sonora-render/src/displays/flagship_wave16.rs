use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::controller::{DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::glb_scene::GlbScene;

pub const W16_DISP_W: u32 = 1536;
pub const W16_DISP_H: u32 = 512;

#[inline]
pub fn sanitize_signed_zero(val: f32) -> f32 {
    let v = fin0(val);
    if v.abs() < 0.05 { 0.0 } else { v }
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

/// Retired ABI-compatible uniform layout preserved after all Wave 16 consoles migrated
/// to dedicated bespoke providers (`Up897ThermalProvider`, `OelSonyRollyProvider`, etc.).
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

/// Retired zero-pipeline stub retained after `SonyRollyKinetic` (the final Wave 16 variant)
/// migrated to dedicated `OelSonyRollyProvider`. Allocates zero GPU pipelines and returns `false`
/// from `DisplayProvider::supports`.
pub struct Wave16FlagshipProvider;

impl Wave16FlagshipProvider {
    pub fn new(_device: &wgpu::Device, _audio_group0: &AudioGroup0Resources) -> Self {
        Self
    }
}

impl DisplayProvider for Wave16FlagshipProvider {
    fn supports(&self, _kind: HardwareDisplayKind) -> bool {
        false
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        let tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_wave16_retired_stub"),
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
        Box::new(Wave16FlagshipController { _tex: tex, view })
    }
}

/// Retired zero-VRAM placeholder controller matching `Wave16FlagshipProvider`.
pub struct Wave16FlagshipController {
    _tex: wgpu::Texture,
    view: wgpu::TextureView,
}

impl DisplayController for Wave16FlagshipController {
    fn dispatch_compute(
        &mut self,
        _queue: &wgpu::Queue,
        _encoder: &mut wgpu::CommandEncoder,
        _audio_group0: &AudioGroup0Resources,
        _scene: Option<&mut GlbScene>,
        _snap: &AudioFrameSnapshot,
        _dt_sec: f32,
    ) {
    }

    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn ensure_resolution(&mut self, _device: &wgpu::Device, _width: u32, _height: u32) -> i64 {
        0
    }

    fn active_vram_bytes(&self) -> u64 {
        0
    }

    fn apply_preset_params(&mut self, _params: &[(&str, PresetParamValue)]) {}

    fn sync_dsp_state(&mut self, _state: &DspChainState) {}

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight::default()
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
    fn retired_wave16_provider_supports_no_variants() {
        let stub = Wave16FlagshipProvider;
        assert!(!stub.supports(HardwareDisplayKind::SonyRollyKinetic));
        assert!(!stub.supports(HardwareDisplayKind::SonyUp897Thermal));
        assert!(!stub.supports(HardwareDisplayKind::KlarkDn60Rt60));
        assert!(!stub.supports(HardwareDisplayKind::SansuiSe9Servo));
        assert!(!stub.supports(HardwareDisplayKind::TechnicsSh8066Touch));
    }
}
