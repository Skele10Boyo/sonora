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
        HardwareDisplayKind::HarmonicEulerTonnetz,
    );

    let mut dsp = DspChainState::default();
    dsp.parametric_eq_l[1].gain_db = 9.0;
    dsp.parametric_eq_l[2].gain_db = 10.0;
    dsp.parametric_eq_l[3].gain_db = -9.0;
    dsp.graphic_eq_db[0] = 10.0;
    dsp.graphic_eq_db[7] = -10.0;
    rt.sync_dsp_state(&dsp);
    rt.set_master_volume_norm(0.85);

    assert!(rt.tonnetz_decay() > 0.85);
    assert!(rt.corr_trims[0] > 0.85);
    assert!(rt.corr_trims[7] < 0.15);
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

        let mut enc = ctx.device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
            label: Some("w10_test_enc"),
        });
        pipes.update_and_dispatch(&ctx.queue, &mut enc, &group0, &mut rt, &bad_snap, 0.016);
        ctx.queue.submit(Some(enc.finish()));
        let _ = ctx.device.poll(wgpu::PollType::wait_indefinitely());
        rt.clear_persistence(&ctx.queue);
    }
}
