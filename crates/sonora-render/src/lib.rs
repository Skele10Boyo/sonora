pub mod audio_gpu;
pub mod audio_gpu_headless;
pub mod controllers;
pub mod displays;
pub mod dual_bay;
pub mod faceplate_2d;
pub mod faceplates;
mod glb_loader;
pub mod glb_scene;
pub mod kinematics;
pub mod ibl;
pub mod minimeters;
pub mod picking;
pub mod post;
pub mod quality;
pub mod renderer;
mod renderer_composite;
mod renderer_frame;
mod renderer_frame_waves;
mod renderer_lifecycle;
mod renderer_readback;
#[cfg(test)]
mod dual_bay_wave_j_tests;
pub mod stage_optics;
pub mod sanctuary;
pub mod wangan;

pub use audio_gpu::{
    requested_device_limits, AudioGroup0Resources, AudioTexturePacker, AudioUniformBlock,
    HeadlessRenderContext, AUDIO_TEX_HEIGHT, AUDIO_TEX_TEXELS, AUDIO_TEX_WIDTH, GROUP0_WGSL_HEADER,
};
pub use dual_bay::{
    compute_dual_bay_split, DualBaySplit, SecondaryDisplayRuntime, SecondaryRenderBay,
};
pub use faceplate_2d::{
    family_to_id, finish_to_id, Faceplate2dCompositor, Faceplate2dLayout, Faceplate2dUniform,
};
pub use faceplates::{
    alpine_cda_9887::{
        AlpineCda9887Faceplate, AlpineCda9887Layout, AlpineCda9887State, AlpineCda9887Uniform,
        Cda9887DimmerStep, Cda9887IllumPalette, Cda9887SourceKind, Cda9887ViewMode,
    },
    faceplate_kenwood_kdc::{
        KenwoodKdcFaceplate, KenwoodKdcLayout, KenwoodKdcState, KenwoodKdcUniform,
    },
    faceplate_mhc_99es::{
        SonyMhc99EsFaceplate, SonyMhc99EsLayout, SonyMhc99EsState, SonyMhc99EsUniform,
    },
    faceplate_seq_411::{
        SonySeq411Faceplate, SonySeq411Layout, SonySeq411State, SonySeq411Uniform,
    },
    faceplate_sony_xrc900::{
        SonyXrC900Faceplate, SonyXrC900Layout, SonyXrC900State, SonyXrC900Uniform,
    },
    faceplate_str_av850::{
        SonyStrAv850Faceplate, SonyStrAv850Layout, SonyStrAv850State, SonyStrAv850Uniform,
    },
    faceplate_str_d1011s::{
        SonyStrD1011SFaceplate, SonyStrD1011SLayout, SonyStrD1011SState, SonyStrD1011SUniform,
    },
    faceplate_ta_e9000::{
        SonyTaE9000Faceplate, TaE9000Layout, TaE9000State, TaE9000Uniform,
    },
    faceplate_technics_ge90::{
        TechnicsGe90Faceplate, TechnicsGe90Layout, TechnicsGe90State, TechnicsGe90Uniform,
    },
    faceplate_pcb_enig::{
        PcbEnigFaceplate, PcbEnigLayout, PcbEnigState, PcbEnigUniform,
    },
    faceplate_pcb_kapton::{
        PcbKaptonFaceplate, PcbKaptonLayout, PcbKaptonState, PcbKaptonUniform,
    },
    faceplate_sony_blackpanel::{
        SonyBlackPanelFaceplate, SonyBlackPanelLayout, SonyBlackPanelState, SonyBlackPanelUniform,
    },
    faceplate_sony_rolly::{
        SonyRollyFaceplate, SonyRollyLayout, SonyRollyState, SonyRollyUniform,
    },
    faceplate_alpine_3331::{
        Alpine3331Faceplate, Alpine3331Layout, Alpine3331State, Alpine3331Uniform,
    },
    faceplate_alpine_7909::{
        Alpine7909Faceplate, Alpine7909Layout, Alpine7909State, Alpine7909Uniform,
    },
    faceplate_pioneer_carrozzeria::{
        CarrozzeriaFhp999Faceplate, CarrozzeriaFhp999Layout, CarrozzeriaFhp999State,
        CarrozzeriaFhp999Uniform,
    },
    faceplate_pioneer_p8600::{
        PioneerP8600Faceplate, PioneerP8600Layout, PioneerP8600State, PioneerP8600Uniform,
    },
    faceplate_sony_xe744::{
        SonyXe744Faceplate, SonyXe744Layout, SonyXe744State, SonyXe744Uniform,
    },
    faceplate_sony_xe90mk2::{
        SonyXe90Mk2Faceplate, SonyXe90Mk2Layout, SonyXe90Mk2State, SonyXe90Mk2Uniform,
    },
    faceplate_up897::{
        SonyUp897Faceplate, SonyUp897Layout, SonyUp897State, SonyUp897Uniform,
    },
    create_bespoke_faceplate, create_decal_trilinear_sampler, create_material_periodic_sampler,
    compute_cavity_radiance_4zone, has_bespoke_faceplate_2d, is_registered_bespoke_faceplate,
    klark_dn60::{
        Dn60DetectorMode, Dn60InputMode, Dn60MemoryOutcome, Dn60ResponseMode, KlarkDn60Faceplate,
        KlarkDn60Layout, KlarkDn60State, KlarkDn60Uniform,
    },
    pioneer_p99rs::{
        P99RsDimmerStep, P99RsDisplayMode, P99RsSourceKind, P99RsXoverFocus, PioneerP99RsFaceplate,
        PioneerP99RsLayout, PioneerP99RsState, PioneerP99RsUniform,
    },
    sansui_se_9::{
        SansuiSe9Faceplate, SansuiSe9Layout, SansuiSe9State, SansuiSe9Uniform,
        Se9ChannelDisplayMode, Se9MonitorSource,
    },
    sony_seq_711::{
        Seq711DisplayMode, SonySeq711Faceplate, SonySeq711Layout, SonySeq711State,
        SonySeq711Uniform,
    },
    sony_ta_e2000::{SonyTaE2000Faceplate, SonyTaE2000Layout, SonyTaE2000State, E2000_SOURCES},
    sony_ta_n77es::{SonyTaN77EsFaceplate, SonyTaN77EsLayout, SonyTaN77EsState},
    technics_sh_8066::{
        Sh8066ChannelMode, Sh8066DisplayMode, TechnicsSh8066Faceplate, TechnicsSh8066Layout,
        TechnicsSh8066State, TechnicsSh8066Uniform,
    },
    BespokeFaceplate, BrandDecalCache, CavityRadiance4, DecalCpuMipChain, DecalTexture,
    DeckSilkscreenBuffer, DeckSilkscreenCanvas, FaceplateButtonCommand, FaceplateDrawCtx,
    FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome, FaceplatePrepareCtx,
    OpticalMaterialCpuMipChain, OpticalMaterialPack, OpticalMaterialTexture, SilkAlign,
    SilkArrowDir, SonySharedBrandDecals,
};
pub use displays::{
    BioliteAlpineCda9887Controller, BioliteAlpineCda9887Provider, BioliteAlpineCda9887Uniform,
    CarVfdWave03Pipelines, CarVfdWave03Runtime, CarVfdWave05Pipelines, CarVfdWave05Runtime,
    CarVfdWave06Pipelines, CarVfdWave06Runtime, CarVfdWave07Pipelines, CarVfdWave07Runtime,
    CarVfdWave08Pipelines, CarVfdWave08Runtime, CarWave03VfdUniform, CarWave05VfdUniform,
    CarWave06VfdUniform, CarWave07VfdUniform, CarWave08VfdUniform, DiegeticBounceLight,
    DisplayController, DisplayControllerRegistry, DisplayProvider, GoniometerController,
    GoniometerProvider, HardwareDisplayCompute,
    KenwoodKdcVfdDisplay, LedKlarkDn60Controller, LedKlarkDn60Provider, LedKlarkDn60Uniform,
    LoudnessController, LoudnessPipelines, LoudnessProvider,
    OelPioneerP8600Controller, OelPioneerP8600Provider, OelPioneerP8600Uniform,
    P8600AudioState, P8600DisplayGeom, P8600OelGeometry,
    OelPioneerP99RsController, OelPioneerP99RsProvider, OelPioneerP99RsUniform,
    OelSonyRollyController, OelSonyRollyGeometry, OelSonyRollyProvider, OelSonyRollyUniform,
    PcbEnigAudioState, PcbEnigBusController, PcbEnigBusGeometry, PcbEnigBusProvider,
    PcbEnigBusUniform,
    PcbKaptonAudioState, PcbKaptonFlexController, PcbKaptonFlexGeometry, PcbKaptonFlexProvider,
    PcbKaptonFlexUniform,
    RollyAudioState, RollyWingServo,
    MasteringWave10Pipelines, MasteringWave10Runtime, MasteringWave10Uniform, RtaWave11Provider,
    RtaWave12Provider, ScopeController, ScopePipelines, ScopeProvider, ScopesWave13Provider,
    ScopesWave14Provider, NdspWave15Provider,
    TaE9000VfdDisplay,
    Up897AudioState, Up897ThermalController, Up897ThermalGeometry, Up897ThermalProvider,
    Up897ThermalUniform,
    Alpine3331AudioState, VfdCarAlpine3331Controller, VfdCarAlpine3331Geometry,
    VfdCarAlpine3331Provider, VfdCarAlpine3331Uniform,
    Alpine7909AudioState, Alpine7909DisplayGeom, VfdAlpine7909Uniform,
    VfdCarAlpine7909Controller, VfdCarAlpine7909Provider,
    CarrozzeriaAudioState, CarrozzeriaDisplayGeom, CarrozzeriaFhp999Controller,
    CarrozzeriaFhp999VfdUniform, VfdCarPioneerCarrozzeriaController,
    VfdCarPioneerCarrozzeriaGeometry, VfdCarPioneerCarrozzeriaProvider,
    BlackPanelAudioState, BlackPanelDisplayGeom, SonyBlackPanelAudioState,
    VfdCarSonyBlackPanelController, VfdCarSonyBlackPanelGeometry, VfdCarSonyBlackPanelProvider,
    VfdCarSonyBlackPanelUniform,
    VfdCarSonyXe744Controller, VfdCarSonyXe744Geometry, VfdCarSonyXe744Provider,
    VfdCarSonyXe744Uniform, Xe744AudioState,
    VfdCarSonyXe90Mk2Controller, VfdCarSonyXe90Mk2Geometry, VfdCarSonyXe90Mk2Provider,
    VfdCarSonyXe90Mk2Uniform, Xe90Mk2AudioState,
    VfdKenwoodKdcController, VfdKenwoodKdcGeometry, VfdKenwoodKdcProvider, VfdKenwoodKdcUniform,
    VfdMhc99EsController, VfdMhc99EsGeometry, VfdMhc99EsProvider, VfdMhc99EsUniform,
    VfdSe9Controller, VfdSe9Provider, VfdSe9Uniform,
    VfdSeq411Controller, VfdSeq411Geometry, VfdSeq411Provider, VfdSeq411Uniform,
    VfdSeq711Controller, VfdSeq711Provider, VfdSeq711Uniform,
    VfdSh8066Controller, VfdSh8066Provider, VfdSh8066Uniform,
    VfdSonyXrC900Controller, VfdSonyXrC900Geometry, VfdSonyXrC900Provider, VfdSonyXrC900Uniform,
    VfdStrAv850Controller, VfdStrAv850Geometry, VfdStrAv850Provider, VfdStrAv850Uniform,
    VfdStrD1011SController, VfdStrD1011SGeometry, VfdStrD1011SProvider, VfdStrD1011SUniform,
    VfdStrD2020Controller, VfdStrD2020Geometry, VfdStrD2020Provider, VfdStrD2020Uniform,
    VfdTaE9000Geometry, VfdTaE9000Provider, VfdTaE9000Uniform,
    VfdTechnicsGe90Controller, VfdTechnicsGe90Geometry, VfdTechnicsGe90Provider,
    VfdTechnicsGe90Uniform,
    VuTaN77EsController, VuTaN77EsProvider, VuTaN77EsUniform,
    Wave16FlagshipProvider, Wave20PhysicalOpticsController, Wave20PhysicalOpticsProvider,
    Wave21VoxelPcbController, Wave21VoxelPcbProvider,
    Wave22CausticNatureController, Wave22CausticNatureProvider,
    SonyVfdWave01Pipelines, SonyVfdWave01Runtime,
    SonyVfdWave02Pipelines, SonyVfdWave02Runtime, SonyWave01VfdUniform, SonyWave02VfdUniform,
    SpectrogramController, SpectrogramPipelines, SpectrogramProvider,
    BEZEL_SAFE_INSET_PX,
};
pub use glb_scene::{
    eval_anisotropic_ggx_safe, eval_mgf2_thin_film_fresnel, eval_power_on_ceremony, CameraUniform,
    CeremonySample, ControlKinematics, ControlKinematicsKind, GlbScene, InstanceData,
    NodeInstanceRecord, PbrSharedPipeline, StageOpticsState, VertexPbr, BUTTON_DEPRESS_METERS,
    CEREMONY_DURATION_SEC, CEREMONY_FILAMENT_END_SEC, CEREMONY_RELAY_LOCK_SEC,
    CONTROL_KINEMATICS_OMEGA, CONTROL_KINEMATICS_ZETA, EXPLODE_TIER0_CHASSIS_M,
    EXPLODE_TIER1_DISPLAY_M, EXPLODE_TIER2_CONTROLS_M, EXPLODE_TIER3_GLASS_M,
    ROCKER_HALF_TILT_RAD, ROTARY_HALF_SWEEP_RAD, SLIDE_SWITCH_TRAVEL_METERS, WING_HALF_FLARE_RAD,
};
pub use ibl::StudioIblResources;
pub use minimeters::{MiniMetersPipeline, MiniMetersRuntime, MM_TEX_H, MM_TEX_W};
pub use picking::{
    apply_magnetic_center_detent, classify_control_name, classify_control_widget_kind,
    control_default_norm, control_is_bipolar, format_control_callout, project_control_anchor,
    project_control_anchor_offset, project_watchmaker_tier_anchors, ray_aabb_hit,
    ray_intersect_controls, ray_intersect_controls_offset, ControlAction, ControlSpringReset,
    ControlWidgetKind, HitControl, InteractiveControl, MAGNETIC_CENTER_DETENT_RADIUS,
};
pub use post::{verify_ieee754_hdr_sanitize_gpu, PostChain, PostTargets};
pub use quality::{
    FrameCapMode, QualityProfile, VramResidencyBudget, MAX_NOMINAL_PIXELS, MAX_PRESET_VRAM_BYTES,
    MAX_RENDER_HEIGHT_PX, MAX_RENDER_WIDTH_PX, MAX_RESIDENT_VRAM_BYTES,
};
pub use renderer::{
    format_utc_compact_timestamp, resolve_gallery_capture_dir, FrameTelemetry, SonoraRenderer,
};
pub use sanctuary::{SanctuaryPipeline, SanctuaryRuntime, DUST_MOTE_COUNT};
pub use wangan::{WanganPipeline, WanganRuntime, WANGAN_CRUISE_KMH};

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
    fn quality_profile_defaults_to_nominal_and_unlocks_8k_1to1() {
        assert_eq!(QualityProfile::default(), QualityProfile::NominalDesktop);
        assert_eq!(FrameCapMode::default(), FrameCapMode::Vsync60);
        assert_eq!(FrameCapMode::Vsync60.present_mode(), wgpu::PresentMode::Fifo);
        assert_eq!(QualityProfile::NominalDesktop.msaa_samples(), 1);
        assert!(!QualityProfile::NominalDesktop.gtao_enabled());
        assert!(!QualityProfile::NominalDesktop.planar_reflections_enabled());
        assert_eq!(MAX_NOMINAL_PIXELS, 8192 * 4320);
        assert_eq!(MAX_PRESET_VRAM_BYTES, 64 * 1024 * 1024);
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
            (5120, 1440)
        );
        assert_eq!(
            QualityProfile::NominalDesktop.internal_render_resolution(5120, 2160),
            (5120, 2160)
        );
        assert_eq!(
            QualityProfile::NominalDesktop.internal_render_resolution(8192, 4320),
            (8192, 4320)
        );
        assert_eq!(
            QualityProfile::NominalDesktop.internal_render_resolution(9000, 5000),
            (8192, 4320)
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
        let renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
            .expect("headless renderer");
        assert!(
            renderer.device.limits().max_texture_dimension_2d >= 8192,
            "expected max_texture_dimension_2d >= 8192, got {}",
            renderer.device.limits().max_texture_dimension_2d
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

    #[test]
    fn glb_named_node_articulation_updates_instance_matrix_o1() {
        use glam::{Mat4, Quat, Vec3};
        let base_t = Vec3::new(0.16, 0.01, 0.02);
        let mut rec = NodeInstanceRecord {
            batch_index: 0,
            instance_index: 0,
            parent_world: Mat4::IDENTITY,
            base_translation: base_t,
            base_rotation: Quat::IDENTITY,
            base_scale: Vec3::ONE,
            local_translation: Vec3::ZERO,
            local_rotation: Quat::IDENTITY,
            local_scale: Vec3::ONE,
            local_aabb: (Vec3::splat(-0.01), Vec3::splat(0.01)),
            control_index: None,
        };
        let base_mat = rec.effective_matrix();
        rec.local_rotation = Quat::from_rotation_z(0.75);
        rec.local_translation = Vec3::new(0.0, 0.012, -0.004);
        rec.local_scale = Vec3::new(1.1, 1.1, 1.0);
        let updated = rec.effective_matrix();
        assert_ne!(base_mat, updated);
        let base_p = base_mat.w_axis.truncate();
        let upd_p = updated.w_axis.truncate();
        assert!((upd_p - (base_p + Vec3::new(0.0, 0.012, -0.004))).length() < 1.0e-5);
    }

    #[test]
    fn headless_wgpu_group0_pcm_ring_and_rising_trigger_readback() {
        let mut ctx = HeadlessRenderContext::new_headless()
            .expect("expected headless Vulkan/Lavapipe wgpu adapter");
        let mut snap = AudioFrameSnapshot::default();
        snap.pcm_lr[0] = [f32::NAN, -0.2];
        snap.pcm_lr[42] = [0.375, -0.125];
        snap.pcm_lr[511] = [0.1, 0.625];
        snap.trigger_offset = 42;

        let out = ctx
            .verify_group0_pcm_ring_sampling(&snap)
            .expect("WGSL Group 0 PCM ring readback should succeed");
        assert!(out.iter().all(|v| v.is_finite()), "non-finite PCM GPU readback: {out:?}");
        assert_eq!(out[0] as u32, 42);
        assert!((out[1] - 0.375).abs() < 0.002);
        assert!((out[2] - (-0.125)).abs() < 0.002);
        assert_eq!(out[3], 0.0);
        assert!((out[4] - 0.625).abs() < 0.002);
        assert_eq!(out[5] as u32, 512);
        assert!(out[6] > 0.0 && out[7] > 0.0);
    }

    #[test]
    fn headless_wgpu_group0_stereo1024_and_telemetry_readback() {
        let mut ctx = HeadlessRenderContext::new_headless()
            .expect("expected headless Vulkan/Lavapipe wgpu adapter");
        let mut snap = AudioFrameSnapshot::default();
        snap.stereo_pcm_1024[0] = [0.625, -0.5];
        snap.stereo_pcm_1024[512] = [-0.25, 0.75];
        snap.stereo_pcm_1024[1023] = [-0.375, 0.125];
        snap.phase_corr_4 = [0.5, 0.92, -0.35, 0.1];
        snap.rms_mid = 0.44;
        snap.peak_side = 0.81;
        snap.azimuth_64[10] = 0.33;
        snap.azimuth_64[63] = 0.77;

        let out = ctx
            .verify_group0_stereo1024_sampling(&snap)
            .expect("WGSL Group 0 stereo 1024 readback should succeed");
        assert!(out.iter().all(|v| v.is_finite()), "non-finite stereo1024 readback: {out:?}");
        assert!((out[0] - 0.625).abs() < 0.002);
        assert!((out[1] - 0.75).abs() < 0.002);
        assert!((out[2] - (-0.375)).abs() < 0.002);
        assert!((out[3] - 0.92).abs() < 0.002);
        assert!((out[4] - 0.44).abs() < 0.002);
        assert!((out[5] - 0.81).abs() < 0.002);
        assert!((out[6] - 0.33).abs() < 0.002);
        assert!((out[7] - 0.77).abs() < 0.002);
    }

    #[test]
    fn headless_wgpu_group0_reassigned_spec512_readback() {
        let mut ctx = HeadlessRenderContext::new_headless()
            .expect("expected headless Vulkan/Lavapipe wgpu adapter");
        let mut snap = AudioFrameSnapshot::default();
        snap.spec_reassigned_dbfs[0] = -24.5;
        snap.spec_raw_dbfs[0] = -31.25;
        snap.spec_ms_balance[255] = 0.625;
        snap.spec_peak_hold_dbfs[511] = -12.75;
        snap.reassigned_centroid_hz = 2450.0;
        snap.spectral_crest_db = 18.5;
        snap.reassigned_peak_hz = 1000.0;
        snap.reassigned_ms_width = 0.375;

        let out = ctx
            .verify_group0_reassigned_spec_sampling(&snap)
            .expect("WGSL Group 0 reassigned spec512 readback should succeed");
        assert!(out.iter().all(|v| v.is_finite()), "non-finite reassigned spec readback: {out:?}");
        assert!((out[0] - (-24.5)).abs() < 0.1, "reassigned_0={}", out[0]);
        assert!((out[1] - (-31.25)).abs() < 0.1, "raw_0={}", out[1]);
        assert!((out[2] - 0.625).abs() < 0.01, "ms_255={}", out[2]);
        assert!((out[3] - (-12.75)).abs() < 0.1, "peak_511={}", out[3]);
        assert!((out[4] - 2450.0).abs() < 4.0, "centroid_hz={}", out[4]);
        assert!((out[5] - 18.5).abs() < 0.1, "crest_db={}", out[5]);
        assert!((out[6] - 1000.0).abs() < 4.0, "peak_hz={}", out[6]);
        assert!((out[7] - 0.375).abs() < 0.01, "ms_width={}", out[7]);
    }

    #[test]
    fn headless_wgpu_group0_loudness_metrology_readback() {
        let mut ctx = HeadlessRenderContext::new_headless()
            .expect("expected headless Vulkan/Lavapipe wgpu adapter");
        let mut snap = AudioFrameSnapshot::default();
        snap.momentary_lufs = -13.5;
        snap.short_term_lufs = -14.25;
        snap.integrated_lufs = -14.0;
        snap.lra_lu = 6.5;
        snap.true_peak_l_dbtp = -1.25;
        snap.true_peak_r_dbtp = 2.5;
        snap.true_peak_hold_l_dbtp = -0.5;
        snap.true_peak_hold_r_dbtp = 2.75;
        snap.true_peak_dbfs = 2.75;
        snap.sample_peak_dbfs = -0.1;
        snap.plr_lu = 16.75;
        snap.isp_warn_flag = 1.0;
        snap.isp_clip_flag = 1.0;
        snap.isp_over_count = 42;
        snap.loudness_dist_64[12] = 0.875;

        let out = ctx
            .verify_group0_loudness_metrology_sampling(&snap)
            .expect("WGSL Group 0 loudness metrology readback should succeed");
        assert!(out.iter().all(|v| v.is_finite()), "non-finite loudness readback: {out:?}");
        assert!((out[0] - (-13.5)).abs() < 0.05, "M_lufs={}", out[0]);
        assert!((out[1] - (-14.0)).abs() < 0.05, "I_lufs={}", out[1]);
        assert!((out[2] - 6.5).abs() < 0.05, "lra_lu={}", out[2]);
        assert!((out[3] - (-1.25)).abs() < 0.05, "tp_l_dbtp={}", out[3]);
        assert!((out[4] - 2.75).abs() < 0.05, "hold_r_dbtp={}", out[4]);
        assert!((out[5] - 16.75).abs() < 0.05, "plr_lu={}", out[5]);
        assert!((out[6] - 42.0).abs() < 0.5, "isp_over_count={}", out[6]);
        assert!((out[7] - 0.875).abs() < 0.01, "dist_12={}", out[7]);
    }

    #[test]
    fn headless_wgpu_group0_scope2048_and_pitch_telemetry_readback() {
        let mut ctx = HeadlessRenderContext::new_headless()
            .expect("expected headless Vulkan/Lavapipe wgpu adapter");
        let mut snap = AudioFrameSnapshot::default();
        snap.scope_pcm_2048[0] = [0.625, -0.25];
        snap.scope_pcm_2048[1024] = [-0.5, 0.75];
        snap.scope_pcm_2048[2047] = [-0.375, 0.125];
        snap.scope_f0_hz = 440.0;
        snap.scope_period_samples = 109.09;
        snap.scope_pitch_conf = 0.98;
        snap.scope_frac_trig = 0.375;
        snap.scope_trig_locked = true;
        snap.scope_crest_l_db = 3.01;
        snap.scope_crest_r_db = 6.02;
        snap.scope_lr_delay_samples = 12.0;

        let out = ctx
            .verify_group0_scope2048_sampling(&snap)
            .expect("WGSL Group 0 scope2048 readback should succeed");
        assert!(out.iter().all(|v| v.is_finite()), "non-finite scope2048 readback: {out:?}");
        assert!((out[0] - 0.625).abs() < 0.002);
        assert!((out[1] - 0.75).abs() < 0.002);
        assert!((out[2] - (-0.375)).abs() < 0.002);
        assert!((out[3] - 440.0).abs() < 1.0, "f0_hz={}", out[3]);
        assert!((out[4] - 109.09).abs() < 0.25, "period={}", out[4]);
        assert!((out[5] - 0.98).abs() < 0.01, "pitch_conf={}", out[5]);
        assert_eq!(out[6], 1.0, "trig_locked={}", out[6]);
        assert!((out[7] - 12.0).abs() < 0.05, "lr_delay={}", out[7]);
    }
}
