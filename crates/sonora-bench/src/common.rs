#![allow(unused_imports)]
use std::collections::HashMap;
use std::io::Cursor;
use std::path::Path;
use std::time::Instant;

use sonora_app::SonoraApp;
use sonora_audio::{
    freq_to_cqt_bin, select_safe_physical_output, validate_output_sink_interlock, AudioAnalyzer,
    AudioEndpointInfo, AudioWorkerCore, DspChain, EndpointDirection, EqBandCommand,
    PathologicalRegime, ReferenceMasteringSynthesizer, SpscStereoRingBuffer, SynthSignalMode,
    TestSignalGenerator, WavIrLoader, WASAPI_IDLE_WATCHDOG_NS,
};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, BiquadFilterType, DspChainState, EqChannel, EqOverlayMode,
    GlobalCommand, KeyEvent, PresentationMode, SoundfieldVenue, StudioConfigStore, TestSignalMode,
    TripodOrbitCamera, DEFAULT_PARAMETRIC_5_FREQS_HZ, SEQ_7_TO_ISO_10_IDX, SOURCE_DIRECT_LABEL,
};
use sonora_presets::{
    find_preset_by_id, F3_DIAGNOSTIC_CAR_PRESET, F3_DIAGNOSTIC_ES_PRESET, F3_DIAGNOSTIC_PRESET,
    PRESET_CATALOG,
};
use sonora_render::{
    verify_ieee754_hdr_sanitize_gpu, AudioTexturePacker, ControlAction, Faceplate2dLayout,
    FrameCapMode, HeadlessRenderContext, QualityProfile, SonoraRenderer, MAX_PRESET_VRAM_BYTES,
    MAX_RESIDENT_VRAM_BYTES,
};
use sonora_ui::{
    audio_dropdown_row_rect, audio_dropdown_visible_rows, compute_studio_layout,
    test_dropdown_row_rect, StudioUiOverlay, StudioUiState,
};

pub const SAMPLE_RATE: u32 = 48_000;

pub fn analyze_tone(freq_hz: f32, gain: f32, frames: usize) -> AudioFrameSnapshot {
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut an = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth = ReferenceMasteringSynthesizer::new(
        SAMPLE_RATE,
        SynthSignalMode::CalibrationSine {
            freq_hz,
            gain_linear: gain,
        },
    );
    let mut buf = vec![[0.0_f32; 2]; frames];
    synth.fill_stereo(&mut buf);
    an.process_stereo_frames(&buf);
    rx.read().clone()
}

pub fn argmax(slice: &[f32]) -> (usize, f32) {
    slice
        .iter()
        .enumerate()
        .max_by(|a, b| a.1.total_cmp(b.1))
        .map(|(i, &v)| (i, v))
        .unwrap_or((0, 0.0))
}

pub fn dir_size_bytes(path: &Path) -> Result<u64, String> {
    let mut total = 0u64;
    let entries = std::fs::read_dir(path)
        .map_err(|e| format!("read_dir {}: {e}", path.display()))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("dir entry error: {e}"))?;
        let meta = entry
            .metadata()
            .map_err(|e| format!("metadata {}: {e}", entry.path().display()))?;
        if meta.is_dir() {
            total = total.saturating_add(dir_size_bytes(&entry.path())?);
        } else {
            total = total.saturating_add(meta.len());
        }
    }
    Ok(total)
}

pub fn shared_assets_size_bytes(assets_dir: &Path) -> Result<u64, String> {
    let models_dir = assets_dir.join("models");
    let mut total = 0u64;
    let entries = std::fs::read_dir(assets_dir)
        .map_err(|e| format!("read_dir {}: {e}", assets_dir.display()))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("dir entry error: {e}"))?;
        let p = entry.path();
        if p == models_dir {
            continue;
        }
        let meta = entry
            .metadata()
            .map_err(|e| format!("metadata {}: {e}", p.display()))?;
        if meta.is_dir() {
            total = total.saturating_add(dir_size_bytes(&p)?);
        } else {
            total = total.saturating_add(meta.len());
        }
    }
    Ok(total)
}


pub fn mean_abs_rgb_diff(a: &[u8], b: &[u8]) -> f64 {
    let n_px = (a.len().min(b.len())) / 4;
    if n_px == 0 {
        return 0.0;
    }
    let mut sum = 0.0_f64;
    for i in 0..n_px {
        let base = i * 4;
        sum += (a[base] as f64 - b[base] as f64).abs();
        sum += (a[base + 1] as f64 - b[base + 1] as f64).abs();
        sum += (a[base + 2] as f64 - b[base + 2] as f64).abs();
    }
    sum / (n_px * 3) as f64
}

pub fn max_snapshot_silence_residue(snap: &AudioFrameSnapshot) -> f32 {
    let mut m = 0.0_f32;
    for &v in snap
        .bands_64_l
        .iter()
        .chain(snap.bands_64_r.iter())
        .chain(snap.bands_64_mid.iter())
        .chain(snap.bands_64_side.iter())
        .chain(snap.bands_128_l.iter())
        .chain(snap.bands_128_r.iter())
        .chain(snap.bands_128_mid.iter())
        .chain(snap.bands_128_side.iter())
        .chain(snap.bands_512_l.iter())
        .chain(snap.bands_512_r.iter())
        .chain(snap.bands_512_mid.iter())
        .chain(snap.bands_512_side.iter())
        .chain(snap.cqt_84.iter())
        .chain(snap.cqt_harmonic_84.iter())
        .chain(snap.cqt_percussive_84.iter())
        .chain(snap.iso31_l.iter())
        .chain(snap.iso31_r.iter())
        .chain(snap.iso31_mid.iter())
        .chain(snap.harmonic_energy_31.iter())
        .chain(snap.percussive_energy_31.iter())
    {
        m = m.max(v.abs());
    }
    m = m.max(snap.transient_punch.abs());
    m = m.max(snap.fast_transient.abs());
    m = m.max(snap.punch_groove.abs());
    m = m.max(snap.macro_envelope.abs());
    m = m.max(snap.rms_l.abs());
    m = m.max(snap.rms_r.abs());
    m = m.max(snap.rms_mid.abs());
    m = m.max(snap.rms_side.abs());
    m = m.max(snap.peak_l.abs());
    m = m.max(snap.peak_r.abs());
    m = m.max(snap.peak_mid.abs());
    m = m.max(snap.peak_side.abs());
    for &v in snap.phase_corr_4.iter().chain(snap.azimuth_64.iter()) {
        m = m.max(v.abs());
    }
    for &[l, r] in &snap.stereo_pcm_1024 {
        m = m.max(l.abs()).max(r.abs());
    }
    let floor = sonora_core::SILENCE_FLOOR_DB;
    for &db in snap
        .spec_reassigned_dbfs
        .iter()
        .chain(snap.spec_raw_dbfs.iter())
        .chain(snap.spec_peak_hold_dbfs.iter())
    {
        m = m.max((db - floor).max(0.0));
    }
    for &v in &snap.spec_ms_balance {
        m = m.max(v.abs());
    }
    m = m.max(snap.reassigned_centroid_hz.abs());
    m = m.max(snap.spectral_crest_db.abs());
    m = m.max(snap.reassigned_peak_hz.abs());
    m = m.max(snap.reassigned_ms_width.abs());
    let lu_floor = sonora_core::LOUDNESS_FLOOR_LUFS;
    for lu in [snap.momentary_lufs, snap.short_term_lufs, snap.integrated_lufs] {
        m = m.max((lu - lu_floor).max(0.0));
    }
    for tp in [
        snap.true_peak_dbfs,
        snap.true_peak_l_dbtp,
        snap.true_peak_r_dbtp,
        snap.true_peak_hold_l_dbtp,
        snap.true_peak_hold_r_dbtp,
        snap.sample_peak_dbfs,
    ] {
        m = m.max((tp - floor).max(0.0));
    }
    m = m.max(snap.lra_lu.abs());
    m = m.max(snap.plr_lu.abs());
    m = m.max(snap.isp_warn_flag.abs());
    m = m.max(snap.isp_clip_flag.abs());
    m = m.max(snap.isp_over_count as f32);
    for &v in &snap.loudness_dist_64 {
        m = m.max(v.abs());
    }
    for &[l, r] in &snap.scope_pcm_2048 {
        m = m.max(l.abs()).max(r.abs());
    }
    for v in [
        snap.scope_f0_hz,
        snap.scope_period_samples,
        snap.scope_pitch_conf,
        snap.scope_frac_trig,
        snap.scope_crest_l_db,
        snap.scope_crest_r_db,
        snap.scope_lr_delay_samples,
        if snap.scope_trig_locked { 1.0 } else { 0.0 },
    ] {
        m = m.max(v.abs());
    }
    m
}


pub fn copy_crop_1to1(
    src: &[u8],
    src_w: u32,
    src_h: u32,
    src_x: u32,
    src_y: u32,
    crop_w: u32,
    crop_h: u32,
    dst: &mut [u8],
    dst_w: u32,
    dst_h: u32,
    dst_x: u32,
    dst_y: u32,
) -> Result<(), String> {
    if src_x + crop_w > src_w || src_y + crop_h > src_h {
        return Err(format!(
            "source crop ({src_x},{src_y} {crop_w}x{crop_h}) out of bounds for {src_w}x{src_h}"
        ));
    }
    if dst_x + crop_w > dst_w || dst_y + crop_h > dst_h {
        return Err(format!(
            "destination blit ({dst_x},{dst_y} {crop_w}x{crop_h}) out of bounds for {dst_w}x{dst_h}"
        ));
    }
    let row_bytes = (crop_w as usize) * 4;
    for row in 0..crop_h {
        let s_off = (((src_y + row) * src_w + src_x) as usize) * 4;
        let d_off = (((dst_y + row) * dst_w + dst_x) as usize) * 4;
        dst[d_off..d_off + row_bytes].copy_from_slice(&src[s_off..s_off + row_bytes]);
    }
    Ok(())
}

