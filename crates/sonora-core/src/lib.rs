pub mod camera;
pub mod dvr;
pub mod ghost_ref;
pub mod math;
pub mod now_playing;
pub mod preset;
pub mod preset_modes;
pub mod snapshot;
pub mod state;
pub mod studio_config;
pub mod triple_buffer;

pub use camera::{
    SceneAabb, TripodOrbitCamera, TripodPose, DRAWER_Z_DOLLY_RATIO, EXPLODE_Z_DOLLY_RATIO,
};
pub use dvr::{
    format_dvr_badge_tabular, AcousticDvrRing, DvrTimelineView, DVR_CAPACITY_FRAMES,
    DVR_CLIP_THRESHOLD_DBTP, DVR_CLIP_WORDS, DVR_FRAME_RATE_HZ,
};
pub use ghost_ref::{
    extract_loudness_matched_bands_db, format_tonal_delta_db_tabular, ghost_ref_band_center_hz,
    k_weight_power, GhostReferenceMode, GhostReferenceProfile, GhostReferenceState,
    GhostTonalComparison, GHOST_REF_BANDS,
};
pub use math::{
    clamp_f16_finite, fin0, fin0_f64, flush_denorm_f32, flush_denorm_f64, lin_to_db_floor,
    sanitize_signed_zero_eps, DampedSpring1D, DampedSpring3D, StudioPlinthProfile,
    SPRING_ZETA_DEFAULT,
};
pub use preset::{
    BayFocus, EqOverlayMode, FaceplateFamily, FaceplateFinish, HardwareDisplayKind,
    PresentationMode, PresetMetadata, PresetParamDescriptor, PresetParamKind, PresetParamValue,
    SceneEngineKind, TestSignalMode, VisualRealm,
};
pub use snapshot::{
    format_artist_title_hardware, freq_to_reassigned_bin_f32, reassigned_bin_freq_hz,
    sanitize_hardware_track_label, AudioFrameSnapshot, ChordQuality, NowPlayingSlot,
    AZIMUTH_BANDS, AZIMUTH_HIST_BINS, CHROMA_BINS, CQT_BINS, ISO_31_BANDS, ISO_31_CENTERS_HZ,
    LOUDNESS_DIST_BINS, LOUDNESS_FLOOR_LUFS, NOW_PLAYING_CAP, PCM_RING_FRAMES,
    PHASE_CORR_4_BANDS, PHASE_CORR_BANDS, REASSIGNED_F_MAX_HZ, REASSIGNED_F_MIN_HZ,
    REASSIGNED_SPEC_BINS, SCOPE_PCM_2048, SILENCE_FLOOR_DB, STEREO_PCM_1024,
};
pub use state::{
    default_parametric_eq_5, BiquadFilterType, DspChainState, EqChannel, GlobalCommand,
    GlobalShortcutRouter, KeyCode, KeyEvent, KeyModifiers, ParametricBandConfig, SoundfieldParams,
    SoundfieldVenue, ACTIVE_DSP_LABEL, DEFAULT_PARAMETRIC_5_FREQS_HZ, ISO_GRAPHIC_10_FREQS_HZ,
    SEQ_7_BANDS_HZ, SEQ_7_TO_ISO_10_IDX, SOURCE_DIRECT_LABEL,
};
pub use studio_config::{
    default_studio_config_path, StudioConfigStore, StudioSceneSlot, StudioVisualConfig,
    STUDIO_SCENE_SLOT_COUNT,
};
pub use triple_buffer::{triple_buffer, TripleBufferReader, TripleBufferWriter};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cold_boot_default_is_source_direct_dry() {
        let dry = DspChainState::default();
        assert!(dry.dsp_bypass);
        assert_eq!(dry.operating_label(), "SOURCE DIRECT (DRY)");
        assert_eq!(dry.reverb_wet, 0.0);
        assert!(!dry.dbfb_enabled);
        assert_eq!(dry.dbfb_gain_db, 0.0);
        assert!(dry.graphic_eq_db.iter().all(|&g| g == 0.0));
        assert!(dry.parametric_eq_l.iter().all(|b| b.gain_db == 0.0));
        assert!(dry.parametric_eq_r.iter().all(|b| b.gain_db == 0.0));
        assert_eq!(dry.soundfield.venue, SoundfieldVenue::Bypass);
        assert!(dry.is_source_direct_dry());

        let mut prev_wet = DspChainState::default();
        prev_wet.dsp_bypass = false;
        prev_wet.reverb_wet = 0.42;
        prev_wet.dbfb_enabled = true;
        prev_wet.dbfb_gain_db = 6.5;
        prev_wet.graphic_eq_db = [6.0; 10];
        prev_wet.parametric_eq_l[0].gain_db = 5.0;
        prev_wet.soundfield = SoundfieldVenue::Hall1.default_params();

        let booted = DspChainState::cold_boot_from_session(Some(&prev_wet));
        assert!(booted.is_source_direct_dry());
        assert_eq!(booted, DspChainState::default());
    }

    #[test]
    fn shift_b_classifies_as_panic_bypass() {
        assert_eq!(
            GlobalShortcutRouter::classify(KeyEvent::shift_b()),
            Some(GlobalCommand::PanicBypassSourceDirect)
        );
        assert_eq!(
            GlobalShortcutRouter::classify(KeyEvent {
                code: KeyCode::B,
                modifiers: KeyModifiers::default(),
            }),
            None
        );
        assert_eq!(
            GlobalShortcutRouter::classify(KeyEvent {
                code: KeyCode::B,
                modifiers: KeyModifiers {
                    shift: true,
                    ctrl: true,
                    ..KeyModifiers::default()
                },
            }),
            None
        );
    }

    #[test]
    fn fin0_and_snapshot_sanitizer_eliminate_non_finite() {
        assert_eq!(fin0(f32::NAN), 0.0);
        assert_eq!(fin0(f32::INFINITY), 0.0);
        assert_eq!(fin0(f32::NEG_INFINITY), 0.0);
        assert_eq!(fin0(-0.5), -0.5);
        assert_eq!(clamp_f16_finite(100_000.0), 65_504.0);
        assert_eq!(clamp_f16_finite(f32::NAN), 0.0);

        let mut snap = AudioFrameSnapshot::default();
        snap.bands_512_l[10] = f32::NAN;
        snap.cqt_84[45] = f32::INFINITY;
        snap.iso31_l[2] = f32::NAN;
        snap.harmonic_energy_31[5] = f32::INFINITY;
        snap.percussive_energy_31[10] = f32::NEG_INFINITY;
        snap.transient_punch = f32::NAN;
        snap.phase_corr_8[0] = f32::NEG_INFINITY;
        snap.momentary_lufs = f32::NAN;
        snap.true_peak_dbfs = f32::INFINITY;
        snap.scope_pcm_2048[7] = [f32::NAN, 9.0];
        snap.scope_f0_hz = f32::INFINITY;
        snap.scope_period_samples = -5.0;
        snap.scope_pitch_conf = 2.5;
        snap.scope_frac_trig = 1.5;
        snap.scope_crest_l_db = f32::NEG_INFINITY;
        snap.scope_crest_r_db = 99.0;
        snap.scope_lr_delay_samples = -120.0;
        assert!(!snap.all_floats_finite());

        snap.sanitize_in_place();
        assert!(snap.all_floats_finite());
        assert_eq!(snap.momentary_lufs, SILENCE_FLOOR_DB);
        assert_eq!(snap.true_peak_dbfs, SILENCE_FLOOR_DB);
        assert_eq!(snap.transient_punch, 0.0);
        assert_eq!(snap.scope_pcm_2048[7], [0.0, 4.0]);
        assert_eq!(snap.scope_f0_hz, 0.0);
        assert_eq!(snap.scope_period_samples, 0.0);
        assert_eq!(snap.scope_pitch_conf, 1.0);
        assert_eq!(snap.scope_frac_trig, 0.9999);
        assert_eq!(snap.scope_crest_l_db, 0.0);
        assert_eq!(snap.scope_crest_r_db, 60.0);
        assert_eq!(snap.scope_lr_delay_samples, -64.0);
    }

    #[test]
    fn now_playing_sanitizes_unicode_and_roundtrips_lock_free() {
        let (b, n) = format_artist_title_hardware("  Björk · Sigur  ", "  Jóga — Live’99  ");
        let mut snap = AudioFrameSnapshot::default();
        snap.set_now_playing_bytes(b, n);
        assert_eq!(snap.now_playing_str(), "BJORK - SIGUR - JOGA - LIVE'99");

        let slot = NowPlayingSlot::new();
        assert_eq!(slot.read().1, 0);
        slot.write(b, n);
        let (rb, rn) = slot.read();
        assert_eq!(rn, n);
        assert_eq!(&rb[..rn as usize], &b[..n as usize]);
        slot.clear();
        assert_eq!(slot.read().1, 0);

        let (empty_b, empty_n) = format_artist_title_hardware("  ", "\t");
        assert_eq!(empty_n, 0);
        assert!(empty_b.iter().all(|&x| x == 0));

        // Ensure Copy works on AudioFrameSnapshot
        let copied = snap;
        assert_eq!(copied.now_playing_str(), snap.now_playing_str());
    }

    #[test]
    fn triple_buffer_wait_free_publishes_latest() {
        let (mut tx, mut rx) = triple_buffer(0u64);
        assert_eq!(*rx.read(), 0);
        assert!(!rx.has_new());

        *tx.write_slot() = 1;
        tx.publish();
        *tx.write_slot() = 2;
        tx.publish();
        *tx.write_slot() = 3;
        tx.publish();

        assert!(rx.has_new());
        assert_eq!(*rx.read(), 3);
        assert!(!rx.has_new());
        assert_eq!(*rx.read(), 3);
    }

    #[test]
    fn eq_overlay_cycles_all_7_modes() {
        let mut mode = EqOverlayMode::Off;
        for _ in 0..7 {
            mode = mode.cycle_next();
        }
        assert_eq!(mode, EqOverlayMode::Off);
    }

    #[test]
    fn pcm_ring_and_param_kind_helpers_sanitize_cleanly() {
        let mut snap = AudioFrameSnapshot::default();
        snap.pcm_lr[12] = [f32::NAN, 99.0];
        snap.pcm_lr[40] = [-99.0, f32::NEG_INFINITY];
        snap.trigger_offset = 9999;
        assert!(!snap.all_floats_finite());
        snap.sanitize_in_place();
        assert!(snap.all_floats_finite());
        assert_eq!(snap.pcm_lr[12], [0.0, 4.0]);
        assert_eq!(snap.pcm_lr[40], [-4.0, 0.0]);
        assert_eq!(snap.trigger_offset, (PCM_RING_FRAMES - 1) as u32);

        let kind = PresetParamKind::FloatSlider {
            min: 0.0,
            max: 6.0,
            default: 3.5,
            step: 0.25,
            unit: "dB/oct",
        };
        assert_eq!(kind.default_value(), PresetParamValue::Float(3.5));
        assert_eq!(
            kind.sanitize_value(PresetParamValue::Float(f32::NAN)),
            PresetParamValue::Float(0.0)
        );
        assert_eq!(
            kind.sanitize_value(PresetParamValue::Bool(true)),
            PresetParamValue::Float(3.5)
        );
        let n = kind.to_normalized(PresetParamValue::Float(3.0));
        assert!((n - 0.5).abs() < 1e-6);
        assert_eq!(kind.from_normalized(0.51), PresetParamValue::Float(3.0));
        assert_eq!(kind.format_value(PresetParamValue::Float(3.5)), "3.5 dB/oct");
        assert_eq!(sanitize_signed_zero_eps(-0.0, 0.05), 0.0);
        assert_eq!(sanitize_signed_zero_eps(-0.0, 0.05).to_bits(), 0.0_f32.to_bits());
        assert_eq!(sanitize_signed_zero_eps(-0.02, 0.05).to_bits(), 0.0_f32.to_bits());
        assert_eq!(kind.format_value(PresetParamValue::Float(-0.0)), "0.0 dB/oct");
        let signed_kind = PresetParamKind::FloatSlider {
            min: -6.0,
            max: 6.0,
            default: 0.0,
            step: 0.1,
            unit: "dB",
        };
        assert_eq!(signed_kind.format_value(PresetParamValue::Float(-0.02)), "0.0 dB");
    }
}
