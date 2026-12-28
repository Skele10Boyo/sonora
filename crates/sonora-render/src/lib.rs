pub mod audio_gpu;
pub mod displays;
pub mod glb_scene;
pub mod ibl;
pub mod minimeters;
pub mod picking;
pub mod post;
pub mod quality;
pub mod renderer;
pub mod sanctuary;

pub use audio_gpu::{
    AudioGroup0Resources, AudioTexturePacker, AudioUniformBlock, HeadlessRenderContext,
    AUDIO_TEX_HEIGHT, AUDIO_TEX_TEXELS, AUDIO_TEX_WIDTH, GROUP0_WGSL_HEADER,
};
pub use displays::{HardwareDisplayCompute, VfdOverlayUniform};
pub use glb_scene::{CameraUniform, GlbScene, InstanceData, PbrSharedPipeline, VertexPbr};
pub use ibl::StudioIblResources;
pub use minimeters::{MiniMetersPipeline, MiniMetersRuntime, MM_TEX_H, MM_TEX_W};
pub use picking::{
    classify_control_name, ray_aabb_hit, ray_intersect_controls, ControlAction, HitControl,
    InteractiveControl,
};
pub use post::{verify_ieee754_hdr_sanitize_gpu, PostChain, PostTargets};
pub use quality::{
    FrameCapMode, QualityProfile, VramResidencyBudget, MAX_NOMINAL_PIXELS, MAX_PRESET_VRAM_BYTES,
    MAX_RESIDENT_VRAM_BYTES,
};
pub use renderer::{FrameTelemetry, SonoraRenderer};
pub use sanctuary::{SanctuaryPipeline, SanctuaryRuntime, DUST_MOTE_COUNT};

#[cfg(test)]
mod tests {
    use super::*;
    use sonora_core::AudioFrameSnapshot;

    #[test]
    fn packer_clamps_non_finite_and_f16_overflow() {
        let mut snap = AudioFrameSnapshot::default();
        snap.bpm = f32::NAN;
        snap.spectral_centroid_hz = 100_000.0;
        snap.cqt_84[45] = 0.75;
        snap.bands_512_mid[0] = 0.42;
        snap.waveform_512_l[0] = f32::INFINITY;
        snap.chroma_12[9] = 0.9;
        snap.dsp_bypass = true;

        let mut packer = AudioTexturePacker::new();
        packer.pack(&snap);
        assert!(packer.all_finite());
        assert_eq!(packer.uniform.tempo_and_pulse[0], 0.0);
        assert_eq!(packer.uniform.tempo_and_pulse[3], 1.0);
    }

    #[test]
    fn quality_profile_defaults_to_nominal_and_caps_5k() {
        assert_eq!(QualityProfile::default(), QualityProfile::NominalDesktop);
        assert_eq!(FrameCapMode::default(), FrameCapMode::Vsync60);
        assert_eq!(FrameCapMode::Vsync60.present_mode(), wgpu::PresentMode::Fifo);
        assert_eq!(QualityProfile::NominalDesktop.msaa_samples(), 1);
        assert!(!QualityProfile::NominalDesktop.gtao_enabled());
        assert!(!QualityProfile::NominalDesktop.planar_reflections_enabled());
        assert_eq!(MAX_NOMINAL_PIXELS, 2560 * 1440);
        assert_eq!(MAX_PRESET_VRAM_BYTES, 35 * 1024 * 1024);
        assert_eq!(
            QualityProfile::NominalDesktop.internal_render_resolution(1920, 1080),
            (1920, 1080)
        );
        assert_eq!(
            QualityProfile::NominalDesktop.internal_render_resolution(2560, 1440),
            (2560, 1440)
        );
        assert_eq!(
            QualityProfile::NominalDesktop.internal_render_resolution(5120, 1440),
            (3620, 1018)
        );
        assert_eq!(
            QualityProfile::NominalDesktop.internal_render_resolution(390, 844),
            (390, 844)
        );
        assert_eq!(
            QualityProfile::NominalDesktop.internal_render_resolution(1, 1),
            (2, 2)
        );
        assert_eq!(QualityProfile::UltraStudio.msaa_samples(), 4);
        assert!(QualityProfile::UltraStudio.planar_reflections_enabled());
        assert_eq!(
            QualityProfile::UltraStudio.internal_render_resolution(5120, 1440),
            (5120, 1440)
        );
    }

    #[test]
    fn headless_wgpu_group0_upload_and_wgsl_readback() {
        let mut ctx = HeadlessRenderContext::new_headless()
            .expect("expected headless Vulkan/Lavapipe wgpu adapter");
        let mut snap = AudioFrameSnapshot::default();
        snap.bpm = 124.0;
        snap.spectral_centroid_hz = 1000.0;
        snap.momentary_lufs = -18.0;
        snap.cqt_84[45] = 0.75;
        snap.bands_512_mid[0] = 0.5;
        snap.waveform_512_l[0] = -0.25;
        snap.chroma_12[9] = 0.88;
        snap.dsp_bypass = false;

        let out = ctx
            .verify_group0_shader_sampling(&snap)
            .expect("WGSL Group 0 readback should succeed");
        assert!(out.iter().all(|v| v.is_finite()), "non-finite GPU readback: {out:?}");
        assert!((out[0] - 124.0).abs() < 0.01);
        assert!((out[1] - 1000.0).abs() < 0.1);
        assert!((out[2] - (-18.0)).abs() < 0.01);
        assert!((out[3] - 0.75).abs() < 0.01);
        assert!((out[4] - 0.5).abs() < 0.01);
        assert!((out[5] - (-0.25)).abs() < 0.01);
        assert!((out[6] - 0.88).abs() < 0.01);
        assert!((out[7] - 0.0).abs() < 0.01);
    }

    #[test]
    fn ieee754_hdr_sanitize_scrubs_nan_inf_and_subnormals_on_gpu() {
        let ctx = HeadlessRenderContext::new_headless()
            .expect("expected headless Vulkan/Lavapipe wgpu adapter");
        verify_ieee754_hdr_sanitize_gpu(&ctx.device, &ctx.queue)
            .expect("IEEE-754 hdr_sanitize.wgsl must scrub hostile bit patterns");
    }
}
