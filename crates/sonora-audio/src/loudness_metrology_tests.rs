use super::*;
use std::f64::consts::{FRAC_PI_4, SQRT_2, TAU};

fn feed_sine(meter: &mut LoudnessMasteringMeter, sr: u32, freq_hz: f64, amp: f64, sec: f64) {
    let total = (sr as f64 * sec).round() as usize;
    for n in 0..total {
        let s = amp * (TAU * freq_hz * (n as f64 / sr as f64)).sin();
        meter.step_sample(s, s);
        if (n + 1) % 256 == 0 {
            meter.commit_hop(0, 256);
        }
    }
    if total % 256 != 0 {
        meter.commit_hop(0, total % 256);
    }
}

#[test]
fn bs1770_1khz_0dbfs_stereo_sine_reads_minus_3_01_lufs_across_rates() {
    for sr in [44_100_u32, 48_000, 96_000] {
        let mut m = LoudnessMasteringMeter::with_auto_quench(sr, None);
        feed_sine(&mut m, sr, 1000.0, 1.0, 4.0);
        let f = m.current_frame();
        assert!((f.momentary_lufs - (-3.01)).abs() <= 0.10, "sr={sr} M={}", f.momentary_lufs);
        assert!((f.short_term_lufs - (-3.01)).abs() <= 0.10, "sr={sr} S={}", f.short_term_lufs);
        assert!((f.integrated_lufs - (-3.01)).abs() <= 0.10, "sr={sr} I={}", f.integrated_lufs);
        assert!(f.true_peak_dbfs.abs() <= 0.05, "sr={sr} TP={}", f.true_peak_dbfs);
        assert!(f.sample_peak_dbfs.abs() <= 0.05, "sr={sr} SP={}", f.sample_peak_dbfs);
        assert!((f.plr_lu - 3.01).abs() <= 0.15, "sr={sr} PLR={}", f.plr_lu);
    }
}

#[test]
fn polyphase_4x_detects_plus_3dbtp_intersample_peak() {
    let sr = 48_000_u32;
    let mut m = LoudnessMasteringMeter::with_auto_quench(sr, None);
    // +45 deg phase-shifted fs/4 cosine with exact 0.0 dBFS sample peak (+3.01 dBTP inter-sample peak)
    for n in 0..4096_usize {
        let raw = (n as f64 * std::f64::consts::FRAC_PI_2 + FRAC_PI_4).cos() * SQRT_2;
        let s = raw.clamp(-1.0, 1.0);
        m.step_sample(s, s);
        if (n + 1) % 256 == 0 {
            m.commit_hop(0, 256);
        }
    }
    let f = m.current_frame();
    assert!(f.sample_peak_dbfs <= 0.001, "sample_peak_dbfs={}", f.sample_peak_dbfs);
    assert!(f.true_peak_dbfs > 2.80, "expected > +2.80 dBTP, got {}", f.true_peak_dbfs);
    assert!(f.true_peak_l_dbtp > 2.80 && f.true_peak_r_dbtp > 2.80);
    assert_eq!(f.isp_warn_flag, 1.0);
    assert_eq!(f.isp_clip_flag, 1.0);
    assert!(f.isp_over_count > 0);
}

#[test]
fn dual_gating_ignores_silence_and_quiet_intro() {
    let sr = 48_000_u32;
    let amp_minus14 = 10.0_f64.powf((-14.0 + 3.047) / 20.0);
    let amp_minus25 = 10.0_f64.powf((-25.0 + 3.047) / 20.0);

    // Absolute gate (-70 LUFS): silence blocks must not drag Integrated down.
    let mut m_abs = LoudnessMasteringMeter::with_auto_quench(sr, None);
    feed_sine(&mut m_abs, sr, 1000.0, amp_minus14, 10.0);
    for _ in 0..((sr * 3) / 256) {
        for _ in 0..256 {
            m_abs.step_sample(0.0, 0.0);
        }
        m_abs.commit_hop(1000, 256);
    }
    let f_abs = m_abs.current_frame();
    assert!(
        (f_abs.integrated_lufs - (-14.0)).abs() <= 0.15,
        "abs gate I={} (expected -14.0 +/- 0.15)",
        f_abs.integrated_lufs
    );

    // Relative gate (-10 LU): quiet -25 LUFS intro excluded when followed by -14 LUFS program.
    let mut m_rel = LoudnessMasteringMeter::with_auto_quench(sr, None);
    feed_sine(&mut m_rel, sr, 1000.0, amp_minus25, 2.0);
    feed_sine(&mut m_rel, sr, 1000.0, amp_minus14, 10.0);
    let f_rel = m_rel.current_frame();
    assert!(
        (f_rel.integrated_lufs - (-14.0)).abs() <= 0.15,
        "rel gate I={} (expected -14.0 +/- 0.15)",
        f_rel.integrated_lufs
    );
}

#[test]
fn ebu_3342_lra_measures_10lu_step_and_quenches_cleanly() {
    let sr = 48_000_u32;
    let amp_hi = 10.0_f64.powf((-17.0 + 3.047) / 20.0);
    let amp_lo = 10.0_f64.powf((-27.0 + 3.047) / 20.0);
    let mut m = LoudnessMasteringMeter::with_auto_quench(sr, None);
    feed_sine(&mut m, sr, 1000.0, amp_lo, 10.0);
    feed_sine(&mut m, sr, 1000.0, amp_hi, 10.0);
    let f = m.current_frame();
    assert!((f.lra_lu - 10.0).abs() <= 1.2, "expected LRA ~10 LU, got {}", f.lra_lu);
    assert!(f.loudness_dist_64.iter().copied().fold(0.0_f32, f32::max) > 0.9);

    // Live auto-quench resets cleanly on >= 0.42 s silence.
    let mut live = LoudnessMasteringMeter::new(sr);
    feed_sine(&mut live, sr, 1000.0, 0.95, 1.0);
    assert!(live.current_frame().momentary_lufs > -10.0);
    let q = live.commit_hop((sr as f64 * 0.45) as u64, 256);
    assert_eq!(q.momentary_lufs, LOUDNESS_FLOOR_LUFS);
    assert_eq!(q.short_term_lufs, LOUDNESS_FLOOR_LUFS);
    assert_eq!(q.integrated_lufs, LOUDNESS_FLOOR_LUFS);
    assert_eq!(q.lra_lu, 0.0);
    assert_eq!(q.plr_lu, 0.0);
    assert_eq!(q.true_peak_dbfs, SILENCE_FLOOR_DB);
    assert_eq!(q.isp_over_count, 0);
    assert!(q.loudness_dist_64.iter().all(|&v| v == 0.0));
}

#[test]
fn loudness_meter_survives_100k_hostile_fuzz_frames() {
    let mut m = LoudnessMasteringMeter::new(48_000);
    for i in 0..100_000_usize {
        let (l, r) = match i % 7 {
            0 => (f64::NAN, f64::INFINITY),
            1 => (f64::NEG_INFINITY, 1.0e30),
            2 => (1.0e-312, -1.0e-312),
            3 => (1.0, -1.0),
            4 => (-1.0, 1.0),
            _ => (0.5, 0.5),
        };
        m.step_sample(l, r);
        if (i + 1) % 256 == 0 {
            let f = m.commit_hop(0, 256);
            let mut snap = AudioFrameSnapshot::default();
            f.write_to_snapshot(&mut snap);
            assert!(snap.all_floats_finite(), "non-finite at fuzz sample {i}");
        }
    }
}
