use std::f64::consts::TAU;

use sonora_core::{AudioFrameSnapshot, SCOPE_PCM_2048};

use crate::scope_trigger::ScopeTriggerEngine;

const SR: u32 = 48_000;

fn run_tone(
    f0_hz: f64,
    harmonics: &[(f64, f64)],
    invert_r: bool,
    r_delay_samples: usize,
    hops: usize,
) -> (ScopeTriggerEngine, AudioFrameSnapshot) {
    let mut eng = ScopeTriggerEngine::new(SR);
    let mut snap = AudioFrameSnapshot::default();
    let hop = 256usize;
    let total = hops * hop;
    let mut delay_line = vec![0.0_f32; r_delay_samples.max(1)];
    let mut d_pos = 0usize;
    let mut sample_idx = 0usize;

    for _ in 0..hops {
        for _ in 0..hop {
            let t = sample_idx as f64 / SR as f64;
            let mut v = 0.0_f64;
            for &(mult, amp) in harmonics {
                v += amp * (TAU * f0_hz * mult * t).sin();
            }
            let l = v.clamp(-0.98, 0.98) as f32;
            let r_src = if r_delay_samples == 0 {
                l
            } else {
                let delayed = delay_line[d_pos];
                delay_line[d_pos] = l;
                d_pos = (d_pos + 1) % r_delay_samples;
                delayed
            };
            let r = if invert_r { -r_src } else { r_src };
            eng.step_sample(l, r);
            sample_idx += 1;
        }
        eng.commit_hop_into(0, &mut snap);
    }
    assert_eq!(sample_idx, total);
    (eng, snap)
}

#[test]
fn nsdf_subsample_f0_accuracy_and_octave_immunity() {
    let freqs = [32.703, 110.0, 440.0, 1000.0];
    let sine = &[(1.0, 0.65)];
    let rich_saw = &[
        (1.0, 0.36),
        (2.0, 0.42),
        (3.0, 0.34),
        (4.0, 0.18),
        (5.0, 0.12),
    ];

    for &f0 in &freqs {
        for (label, harm, invert_r) in [
            ("sine", sine.as_slice(), false),
            ("rich_harmonics", rich_saw.as_slice(), false),
            ("out_of_phase_180", sine.as_slice(), true),
        ] {
            let (_eng, snap) = run_tone(f0, harm, invert_r, 0, 40);
            assert!(
                snap.scope_trig_locked,
                "{label} @ {f0} Hz failed to lock (conf={}, f0_est={})",
                snap.scope_pitch_conf, snap.scope_f0_hz
            );
            let rel_err = ((snap.scope_f0_hz as f64 - f0).abs()) / f0;
            assert!(
                rel_err < 0.0015,
                "{label} @ {f0} Hz error {:.4}% (got {:.4} Hz, period={:.4}, conf={:.3})",
                rel_err * 100.0,
                snap.scope_f0_hz,
                snap.scope_period_samples,
                snap.scope_pitch_conf
            );
            assert!(
                snap.scope_crest_l_db > 1.5 && snap.scope_crest_r_db > 1.5,
                "{label} @ {f0} Hz crest invalid: L={}, R={}",
                snap.scope_crest_l_db,
                snap.scope_crest_r_db
            );
        }
    }
}

#[test]
fn trigger_phase_jitter_under_0_03_samples_across_32_hops() {
    let f0 = 110.0_f64;
    let period = SR as f64 / f0;
    let mut eng = ScopeTriggerEngine::new(SR);
    let mut snap = AudioFrameSnapshot::default();
    let hop = 256usize;
    let mut idx = 0usize;

    // Warm up 24 hops so trigger LPF settles.
    for _ in 0..24 {
        for _ in 0..hop {
            let t = idx as f64 / SR as f64;
            let s = (0.50 * (TAU * f0 * t).sin() + 0.22 * (TAU * 2.0 * f0 * t).sin()) as f32;
            eng.step_sample(s, s);
            idx += 1;
        }
        eng.commit_hop_into(0, &mut snap);
    }

    // Measure continuous phase of the raw fundamental at the exported trigger point (u = frac_trig).
    let mut phases = [0.0_f64; 32];
    for slot in &mut phases {
        for _ in 0..hop {
            let t = idx as f64 / SR as f64;
            let s = (0.50 * (TAU * f0 * t).sin() + 0.22 * (TAU * 2.0 * f0 * t).sin()) as f32;
            eng.step_sample(s, s);
            idx += 1;
        }
        eng.commit_hop_into(0, &mut snap);
        assert!(snap.scope_trig_locked, "lost trigger lock during jitter check");

        // Project scope_pcm_2048[0..floor(3*period)] onto fundamental sine/cosine to extract exact phase at index 0.
        let n_proj = (period * 4.0).round() as usize;
        let mut re = 0.0_f64;
        let mut im = 0.0_f64;
        for i in 0..n_proj {
            let ang = TAU * (i as f64) / period;
            let v = snap.scope_pcm_2048[i][0] as f64;
            re += v * ang.cos();
            im += v * ang.sin();
        }
        // For s(i) = A sin(2pi*i/P + phi0): re ≈ (N/2) A sin(phi0), im ≈ (N/2) A cos(phi0).
        let phi_at_0 = re.atan2(im);
        let phi_at_trig = phi_at_0 + TAU * (snap.scope_frac_trig as f64) / period;
        let sample_err = (phi_at_trig / TAU) * period;
        *slot = sample_err;
    }

    let min_e = phases.iter().copied().fold(f64::INFINITY, f64::min);
    let max_e = phases.iter().copied().fold(f64::NEG_INFINITY, f64::max);
    let pp_jitter = max_e - min_e;
    assert!(
        pp_jitter < 0.03,
        "trigger phase jitter {pp_jitter:.5} samples >= 0.03 (min={min_e:.5}, max={max_e:.5})"
    );
}

#[test]
fn haas_interchannel_delay_reports_within_half_sample() {
    let mut eng = ScopeTriggerEngine::new(SR);
    let mut snap = AudioFrameSnapshot::default();
    let delay = 12usize;
    let mut ring = vec![0.0_f32; delay];
    let mut pos = 0usize;
    let mut rng = 0x1234_5678_u32;

    for _ in 0..4800 {
        rng = rng.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let white = ((rng >> 8) as f32 / 16_777_216.0) * 2.0 - 1.0;
        let l = 0.65 * white;
        let r = ring[pos];
        ring[pos] = l;
        pos = (pos + 1) % delay;
        eng.step_sample(l, r);
    }
    eng.commit_hop_into(0, &mut snap);
    assert!(
        (snap.scope_lr_delay_samples - 12.0).abs() <= 0.5,
        "expected +12.0 sample Haas delay, got {}",
        snap.scope_lr_delay_samples
    );
}

#[test]
fn silence_and_watchdog_reset_clear_all_scope_outputs() {
    let (mut eng, excited) = run_tone(440.0, &[(1.0, 0.55)], false, 0, 20);
    assert!(excited.scope_trig_locked);
    assert!(excited.scope_f0_hz > 400.0);

    // Watchdog reset immediately clears ring and all outputs
    eng.reset_immediate_zero();
    let mut snap_wd = excited;
    eng.commit_hop_into(0, &mut snap_wd);
    assert!(!snap_wd.scope_trig_locked);
    assert_eq!(snap_wd.scope_f0_hz, 0.0);
    assert_eq!(snap_wd.scope_period_samples, 0.0);
    assert_eq!(snap_wd.scope_pitch_conf, 0.0);
    assert_eq!(snap_wd.scope_frac_trig, 0.0);
    assert_eq!(snap_wd.scope_crest_l_db, 0.0);
    assert_eq!(snap_wd.scope_crest_r_db, 0.0);
    assert_eq!(snap_wd.scope_lr_delay_samples, 0.0);
    assert!(snap_wd.scope_pcm_2048.iter().all(|&p| p == [0.0, 0.0]));

    // Re-excite then feed 2048 zero samples
    let (mut eng2, excited2) = run_tone(220.0, &[(1.0, 0.5)], false, 0, 20);
    assert!(excited2.scope_trig_locked);
    for _ in 0..SCOPE_PCM_2048 {
        eng2.step_sample(0.0, 0.0);
    }
    let mut snap_sil = excited2;
    eng2.commit_hop_into(SCOPE_PCM_2048 as u64, &mut snap_sil);
    assert!(!snap_sil.scope_trig_locked);
    assert_eq!(snap_sil.scope_f0_hz, 0.0);
    assert!(snap_sil.scope_pcm_2048.iter().all(|&p| p == [0.0, 0.0]));
}
