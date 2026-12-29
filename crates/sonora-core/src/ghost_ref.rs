use crate::math::{fin0, sanitize_signed_zero_eps};
use crate::snapshot::AudioFrameSnapshot;

pub const GHOST_REF_BANDS: usize = 64;
const SILENT_REL_FLOOR_DB: f32 = -48.0;
const ACTIVE_BAND_EPS: f32 = 1.0e-4;
const SONORA_REF_MAGIC: &str = "SONORA_REF_V1";

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Hash)]
pub enum GhostReferenceMode {
    #[default]
    Off,
    HarmanNeutralMaster,
    AnalogTape15Ips,
    ModernSubPunch,
    CapturedLiveTrack,
}

impl GhostReferenceMode {
    pub const ALL: [Self; 5] = [
        Self::Off,
        Self::HarmanNeutralMaster,
        Self::AnalogTape15Ips,
        Self::ModernSubPunch,
        Self::CapturedLiveTrack,
    ];

    pub const fn display_name(self) -> &'static str {
        match self {
            Self::Off => "Off",
            Self::HarmanNeutralMaster => "Harman Neutral Master",
            Self::AnalogTape15Ips => "Analog Tape 15 IPS",
            Self::ModernSubPunch => "Modern Sub-Punch",
            Self::CapturedLiveTrack => "Captured Live Track",
        }
    }

    pub const fn chip_label(self) -> &'static str {
        match self {
            Self::Off => "OFF",
            Self::HarmanNeutralMaster => "HARMAN",
            Self::AnalogTape15Ips => "15 IPS",
            Self::ModernSubPunch => "SUB",
            Self::CapturedLiveTrack => "LIVE",
        }
    }

    pub const fn strip_tag(self) -> &'static str {
        match self {
            Self::Off => "",
            Self::HarmanNeutralMaster => "REF · HARMAN",
            Self::AnalogTape15Ips => "REF · 15 IPS",
            Self::ModernSubPunch => "REF · SUB",
            Self::CapturedLiveTrack => "REF · LIVE",
        }
    }

    pub const fn is_active(self) -> bool {
        !matches!(self, Self::Off)
    }

    pub const fn cycle_next(self) -> Self {
        match self {
            Self::Off => Self::HarmanNeutralMaster,
            Self::HarmanNeutralMaster => Self::AnalogTape15Ips,
            Self::AnalogTape15Ips => Self::ModernSubPunch,
            Self::ModernSubPunch => Self::CapturedLiveTrack,
            Self::CapturedLiveTrack => Self::Off,
        }
    }
}

/// Center frequency of log-spaced band `b` in `[20 Hz .. 20 kHz]`.
#[inline]
pub fn ghost_ref_band_center_hz(band: usize) -> f32 {
    let frac = (band.min(GHOST_REF_BANDS - 1) as f32 + 0.5) / GHOST_REF_BANDS as f32;
    20.0 * 1000.0_f32.powf(frac)
}

/// Smooth analytical ITU-R BS.1770 K-weighting power response (38 Hz HPF + +4 dB head-sphere shelf).
#[inline]
pub fn k_weight_power(freq_hz: f32) -> f64 {
    let f = fin0(freq_hz).max(1.0) as f64;
    let f2 = f * f;
    let hp_num = f2;
    let hp_den = f2 + 38.0 * 38.0;
    let hp = (hp_num / hp_den) * (hp_num / hp_den);
    let shelf_db = 4.0 * (f2 / (f2 + 1_500.0 * 1_500.0));
    let shelf = 10.0_f64.powf(shelf_db / 10.0);
    hp * shelf
}

/// Normalizes a 64-band relative dB curve so its K-weighted mean linear power equals `1.0` (`0.00 dB`).
fn anchor_curve_k_weighted(raw_db: [f32; GHOST_REF_BANDS]) -> [f32; GHOST_REF_BANDS] {
    let mut w_sum = 0.0_f64;
    let mut wp_sum = 0.0_f64;
    for (b, &db) in raw_db.iter().enumerate() {
        let w = k_weight_power(ghost_ref_band_center_hz(b));
        let p = 10.0_f64.powf(fin0(db) as f64 / 10.0);
        w_sum += w;
        wp_sum += w * p;
    }
    let anchor = if wp_sum > 1.0e-18 && w_sum > 1.0e-18 {
        10.0 * (wp_sum / w_sum).log10()
    } else {
        0.0
    };
    let mut out = [0.0_f32; GHOST_REF_BANDS];
    for (b, &db) in raw_db.iter().enumerate() {
        out[b] = fin0(db - anchor as f32).clamp(SILENT_REL_FLOOR_DB, 36.0);
    }
    out
}

/// Extracts loudness-matched 64-band spectral shape relative to the K-weighted active-band RMS anchor.
/// Uniform `+G dB` gain shifts cancel identically to `0.00000 dB` across all active and silent bands.
/// Returns `(rel_db_64, anchor_lufs_s, active_mask_u64)`.
pub fn extract_loudness_matched_bands_db(
    snap: &AudioFrameSnapshot,
) -> ([f32; GHOST_REF_BANDS], f32, u64) {
    let mut band_db = [SILENT_REL_FLOOR_DB; GHOST_REF_BANDS];
    let mut active_mask = 0u64;
    let mut w_sum = 0.0_f64;
    let mut wp_sum = 0.0_f64;

    for b in 0..GHOST_REF_BANDS {
        let v = fin0(snap.bands_64_mid[b]).clamp(0.0, 1.0);
        if v > ACTIVE_BAND_EPS {
            let db = (v as f64) * 90.0 - 90.0;
            band_db[b] = db as f32;
            active_mask |= 1u64 << b;
            let w = k_weight_power(ghost_ref_band_center_hz(b));
            wp_sum += w * 10.0_f64.powf(db / 10.0);
            w_sum += w;
        }
    }

    let spectral_anchor_db = if active_mask != 0 && wp_sum > 1.0e-18 && w_sum > 1.0e-18 {
        10.0 * (wp_sum / w_sum).log10()
    } else {
        -90.0
    };

    let mut rel_db = [SILENT_REL_FLOOR_DB; GHOST_REF_BANDS];
    for b in 0..GHOST_REF_BANDS {
        if ((active_mask >> b) & 1) != 0 {
            rel_db[b] = fin0(band_db[b] - spectral_anchor_db as f32)
                .clamp(SILENT_REL_FLOOR_DB, 36.0);
        } else {
            rel_db[b] = SILENT_REL_FLOOR_DB;
        }
    }

    let anchor_lufs_s = if snap.short_term_lufs.is_finite() && snap.short_term_lufs > -85.0 {
        snap.short_term_lufs.clamp(-85.0, 36.0)
    } else {
        fin0(spectral_anchor_db as f32).clamp(-120.0, 36.0)
    };

    (rel_db, anchor_lufs_s, active_mask)
}

/// Formats a tonal deviation delta into an invariant zero-jitter 9-char slot:
/// `" +0.00 dB"`, `"-12.34 dB"`, `" +2.45 dB"`.
pub fn format_tonal_delta_db_tabular(delta_db: f32) -> String {
    let clamped = fin0(delta_db).clamp(-99.99, 99.99);
    let clean = sanitize_signed_zero_eps(clamped, 0.005);
    if clean == 0.0 {
        " +0.00 dB".to_string()
    } else if clean > 0.0 {
        format!("{clean:+6.2} dB")
    } else {
        format!("{clean:6.2} dB")
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct GhostReferenceProfile {
    pub name: String,
    pub anchor_lufs_s: f32,
    pub frames_integrated: u64,
    pub bands_rel_db_64: [f32; GHOST_REF_BANDS],
}

impl GhostReferenceProfile {
    /// Built-in Harman Neutral Master curve (~-0.9 dB/oct gentle studio downward slope).
    pub fn harman_neutral_master() -> Self {
        let mut raw = [0.0_f32; GHOST_REF_BANDS];
        for (b, slot) in raw.iter_mut().enumerate() {
            let f = ghost_ref_band_center_hz(b);
            let oct = (f / 1_000.0).log2();
            let sub_shelf = 2.8 * (1.0 - (f / 90.0).min(1.0));
            let gentle_tilt = -0.85 * oct;
            let presence = -0.6 * (-((oct - 1.5).powi(2)) / 2.2).exp();
            let air_roll = if f > 12_000.0 {
                -1.8 * ((f - 12_000.0) / 8_000.0).clamp(0.0, 1.0)
            } else {
                0.0
            };
            *slot = sub_shelf + gentle_tilt + presence + air_roll;
        }
        Self {
            name: "Harman Neutral Master".into(),
            anchor_lufs_s: -14.0,
            frames_integrated: 0,
            bands_rel_db_64: anchor_curve_k_weighted(raw),
        }
    }

    /// Built-in Analog Tape 15 IPS curve (warm low-mid head bump + silky HF self-erasure roll-off).
    pub fn analog_tape_15_ips() -> Self {
        let mut raw = [0.0_f32; GHOST_REF_BANDS];
        for (b, slot) in raw.iter_mut().enumerate() {
            let f = ghost_ref_band_center_hz(b);
            let oct = (f / 1_000.0).log2();
            let head_bump = 3.2 * (-(((f / 82.0).log2()).powi(2)) / 0.85).exp();
            let low_mid_warmth = 1.6 * (-(((f / 260.0).log2()).powi(2)) / 1.4).exp();
            let tilt = -1.15 * oct;
            let hf_roll = if f > 5_500.0 {
                -5.4 * ((f / 5_500.0).log2() / 1.86).clamp(0.0, 1.4)
            } else {
                0.0
            };
            *slot = head_bump + low_mid_warmth + tilt + hf_roll;
        }
        Self {
            name: "Analog Tape 15 IPS".into(),
            anchor_lufs_s: -14.0,
            frames_integrated: 0,
            bands_rel_db_64: anchor_curve_k_weighted(raw),
        }
    }

    /// Built-in Modern Sub-Punch curve (extended 30-75 Hz sub anchor + clean low-mid scoop + crisp air).
    pub fn modern_sub_punch() -> Self {
        let mut raw = [0.0_f32; GHOST_REF_BANDS];
        for (b, slot) in raw.iter_mut().enumerate() {
            let f = ghost_ref_band_center_hz(b);
            let sub_anchor = 5.4 * (-(((f / 50.0).log2()).powi(2)) / 1.15).exp();
            let mud_scoop = -2.6 * (-(((f / 340.0).log2()).powi(2)) / 0.95).exp();
            let upper_mid = 1.1 * (-(((f / 2_800.0).log2()).powi(2)) / 1.4).exp();
            let air_lift = 2.4 * ((f / 4_000.0).log2().max(0.0) / 2.3).clamp(0.0, 1.0);
            *slot = sub_anchor + mud_scoop + upper_mid + air_lift;
        }
        Self {
            name: "Modern Sub-Punch".into(),
            anchor_lufs_s: -11.0,
            frames_integrated: 0,
            bands_rel_db_64: anchor_curve_k_weighted(raw),
        }
    }

    /// Human-readable `.sonora-ref` serialization format.
    pub fn to_sonora_ref_string(&self) -> String {
        let clean_name = self.name.replace(['\r', '\n'], " ");
        let mut out = String::with_capacity(960);
        out.push_str(SONORA_REF_MAGIC);
        out.push('\n');
        out.push_str("name=");
        out.push_str(&clean_name);
        out.push('\n');
        out.push_str(&format!("anchor_lufs_s={:.6}\n", fin0(self.anchor_lufs_s)));
        out.push_str(&format!("frames_integrated={}\n", self.frames_integrated));
        out.push_str("bands_rel_db_64=");
        for (i, &v) in self.bands_rel_db_64.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            out.push_str(&format!("{:.6}", fin0(v).clamp(SILENT_REL_FLOOR_DB, 36.0)));
        }
        out.push('\n');
        out
    }

    /// Parses a `.sonora-ref` profile back with strict header, length, and finiteness validation.
    pub fn from_sonora_ref_str(src: &str) -> Result<Self, String> {
        let mut lines = src.lines().map(str::trim).filter(|l| !l.is_empty());
        let header = lines
            .next()
            .ok_or_else(|| "empty .sonora-ref payload".to_string())?;
        if header != SONORA_REF_MAGIC {
            return Err(format!("invalid .sonora-ref header: {header}"));
        }

        let mut name: Option<String> = None;
        let mut anchor_lufs_s: Option<f32> = None;
        let mut frames_integrated: Option<u64> = None;
        let mut bands: Option<[f32; GHOST_REF_BANDS]> = None;

        for line in lines {
            if line.starts_with('#') {
                continue;
            }
            let Some((k, v)) = line.split_once('=') else {
                return Err(format!("malformed .sonora-ref line: {line}"));
            };
            match k.trim() {
                "name" => name = Some(v.trim().to_string()),
                "anchor_lufs_s" => {
                    let parsed: f32 = v
                        .trim()
                        .parse()
                        .map_err(|e| format!("invalid anchor_lufs_s: {e}"))?;
                    if !parsed.is_finite() {
                        return Err("non-finite anchor_lufs_s".into());
                    }
                    anchor_lufs_s = Some(parsed.clamp(-120.0, 36.0));
                }
                "frames_integrated" => {
                    let parsed: u64 = v
                        .trim()
                        .parse()
                        .map_err(|e| format!("invalid frames_integrated: {e}"))?;
                    frames_integrated = Some(parsed);
                }
                "bands_rel_db_64" => {
                    let mut arr = [0.0_f32; GHOST_REF_BANDS];
                    let parts: Vec<&str> = v.split(',').collect();
                    if parts.len() != GHOST_REF_BANDS {
                        return Err(format!(
                            "expected {GHOST_REF_BANDS} bands_rel_db_64 values, got {}",
                            parts.len()
                        ));
                    }
                    for (i, part) in parts.iter().enumerate() {
                        let parsed: f32 = part
                            .trim()
                            .parse()
                            .map_err(|e| format!("invalid band {i}: {e}"))?;
                        if !parsed.is_finite() {
                            return Err(format!("non-finite band {i}"));
                        }
                        arr[i] = parsed.clamp(SILENT_REL_FLOOR_DB, 36.0);
                    }
                    bands = Some(arr);
                }
                other => {
                    return Err(format!("unknown .sonora-ref key: {other}"));
                }
            }
        }

        Ok(Self {
            name: name.ok_or_else(|| "missing name in .sonora-ref".to_string())?,
            anchor_lufs_s: anchor_lufs_s
                .ok_or_else(|| "missing anchor_lufs_s in .sonora-ref".to_string())?,
            frames_integrated: frames_integrated.unwrap_or(0),
            bands_rel_db_64: bands
                .ok_or_else(|| "missing bands_rel_db_64 in .sonora-ref".to_string())?,
        })
    }
}

/// Compact `Copy` evaluation snapshot passed into `StudioUiState` and rendered inside the `E` Drawer.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct GhostTonalComparison {
    pub mode: GhostReferenceMode,
    pub live_rel_db_64: [f32; GHOST_REF_BANDS],
    pub ref_rel_db_64: [f32; GHOST_REF_BANDS],
    pub low_delta_db: f32,
    pub mid_delta_db: f32,
    pub air_delta_db: f32,
    pub tonal_shape_rms_db: f32,
    pub has_captured_profile: bool,
}

impl Default for GhostTonalComparison {
    fn default() -> Self {
        Self {
            mode: GhostReferenceMode::Off,
            live_rel_db_64: [0.0; GHOST_REF_BANDS],
            ref_rel_db_64: [0.0; GHOST_REF_BANDS],
            low_delta_db: 0.0,
            mid_delta_db: 0.0,
            air_delta_db: 0.0,
            tonal_shape_rms_db: 0.0,
            has_captured_profile: false,
        }
    }
}

/// Loudness-matched Ghost Reference DNA comparator holding 3 studio targets plus live capture.
#[derive(Clone, Debug)]
pub struct GhostReferenceState {
    mode: GhostReferenceMode,
    harman: GhostReferenceProfile,
    tape_15ips: GhostReferenceProfile,
    sub_punch: GhostReferenceProfile,
    captured: Option<GhostReferenceProfile>,
    rolling_power_64: [f64; GHOST_REF_BANDS],
    rolling_active_counts: [u64; GHOST_REF_BANDS],
    rolling_lufs_sum: f64,
    rolling_frames: u64,
}

impl Default for GhostReferenceState {
    fn default() -> Self {
        Self::new()
    }
}

impl GhostReferenceState {
    pub fn new() -> Self {
        Self {
            mode: GhostReferenceMode::Off,
            harman: GhostReferenceProfile::harman_neutral_master(),
            tape_15ips: GhostReferenceProfile::analog_tape_15_ips(),
            sub_punch: GhostReferenceProfile::modern_sub_punch(),
            captured: None,
            rolling_power_64: [0.0; GHOST_REF_BANDS],
            rolling_active_counts: [0; GHOST_REF_BANDS],
            rolling_lufs_sum: 0.0,
            rolling_frames: 0,
        }
    }

    pub fn mode(&self) -> GhostReferenceMode {
        self.mode
    }

    pub fn has_captured(&self) -> bool {
        self.captured.is_some()
    }

    pub fn captured_profile(&self) -> Option<&GhostReferenceProfile> {
        self.captured.as_ref()
    }

    pub fn set_captured_profile(&mut self, profile: GhostReferenceProfile) {
        self.captured = Some(profile);
    }

    pub fn profile_for(&self, mode: GhostReferenceMode) -> Option<&GhostReferenceProfile> {
        match mode {
            GhostReferenceMode::Off => None,
            GhostReferenceMode::HarmanNeutralMaster => Some(&self.harman),
            GhostReferenceMode::AnalogTape15Ips => Some(&self.tape_15ips),
            GhostReferenceMode::ModernSubPunch => Some(&self.sub_punch),
            GhostReferenceMode::CapturedLiveTrack => self.captured.as_ref(),
        }
    }

    pub fn active_profile(&self) -> Option<&GhostReferenceProfile> {
        self.profile_for(self.mode)
    }

    /// Accumulates a live loudness-matched frame into the rolling DNA capture buffer (0 heap allocs).
    pub fn ingest_live_snapshot(&mut self, snap: &AudioFrameSnapshot) {
        let (rel_db, anchor_lufs_s, active_mask) = extract_loudness_matched_bands_db(snap);
        if active_mask == 0 {
            return;
        }
        for b in 0..GHOST_REF_BANDS {
            if ((active_mask >> b) & 1) != 0 {
                self.rolling_power_64[b] += 10.0_f64.powf(rel_db[b] as f64 / 10.0);
                self.rolling_active_counts[b] += 1;
            }
        }
        self.rolling_lufs_sum += fin0(anchor_lufs_s) as f64;
        self.rolling_frames += 1;
    }

    pub fn reset_rolling_accumulator(&mut self) {
        self.rolling_power_64 = [0.0; GHOST_REF_BANDS];
        self.rolling_active_counts = [0; GHOST_REF_BANDS];
        self.rolling_lufs_sum = 0.0;
        self.rolling_frames = 0;
    }

    pub fn capture_from_snapshot(&mut self, snap: &AudioFrameSnapshot) -> &GhostReferenceProfile {
        let (rel_db, anchor_lufs_s, _) = extract_loudness_matched_bands_db(snap);
        self.captured = Some(GhostReferenceProfile {
            name: "Captured Live Track".into(),
            anchor_lufs_s,
            frames_integrated: 1,
            bands_rel_db_64: rel_db,
        });
        self.mode = GhostReferenceMode::CapturedLiveTrack;
        self.captured.as_ref().unwrap()
    }

    /// Integrates rolling loudness-matched power history (or falls back to `fallback_snap`).
    pub fn capture_rolling_or_snapshot(
        &mut self,
        fallback_snap: &AudioFrameSnapshot,
    ) -> &GhostReferenceProfile {
        if self.rolling_frames == 0 {
            return self.capture_from_snapshot(fallback_snap);
        }
        let mut raw_db = [SILENT_REL_FLOOR_DB; GHOST_REF_BANDS];
        let mut w_sum = 0.0_f64;
        let mut wp_sum = 0.0_f64;
        let mut active_mask = 0u64;
        for b in 0..GHOST_REF_BANDS {
            let cnt = self.rolling_active_counts[b];
            if cnt > 0 {
                let mean_p = (self.rolling_power_64[b] / cnt as f64).max(1.0e-12);
                raw_db[b] = (10.0 * mean_p.log10()) as f32;
                active_mask |= 1u64 << b;
                let w = k_weight_power(ghost_ref_band_center_hz(b));
                wp_sum += w * mean_p;
                w_sum += w;
            }
        }
        let anchor = if wp_sum > 1.0e-18 && w_sum > 1.0e-18 {
            10.0 * (wp_sum / w_sum).log10()
        } else {
            0.0
        };
        let mut rel_db = [SILENT_REL_FLOOR_DB; GHOST_REF_BANDS];
        for b in 0..GHOST_REF_BANDS {
            if ((active_mask >> b) & 1) != 0 {
                rel_db[b] = fin0(raw_db[b] - anchor as f32).clamp(SILENT_REL_FLOOR_DB, 36.0);
            }
        }
        let profile = GhostReferenceProfile {
            name: "Captured Live Track".into(),
            anchor_lufs_s: fin0((self.rolling_lufs_sum / self.rolling_frames as f64) as f32)
                .clamp(-120.0, 36.0),
            frames_integrated: self.rolling_frames,
            bands_rel_db_64: rel_db,
        };
        self.reset_rolling_accumulator();
        self.captured = Some(profile);
        self.mode = GhostReferenceMode::CapturedLiveTrack;
        self.captured.as_ref().unwrap()
    }

    pub fn set_mode(&mut self, mode: GhostReferenceMode, current_snap: Option<&AudioFrameSnapshot>) {
        if mode == GhostReferenceMode::CapturedLiveTrack && self.captured.is_none() {
            if let Some(snap) = current_snap {
                self.capture_rolling_or_snapshot(snap);
                return;
            }
        }
        self.mode = mode;
    }

    pub fn cycle_mode(&mut self, current_snap: Option<&AudioFrameSnapshot>) -> GhostReferenceMode {
        let next = self.mode.cycle_next();
        if next == GhostReferenceMode::CapturedLiveTrack && self.captured.is_none() {
            if let Some(snap) = current_snap {
                let _ = self.capture_rolling_or_snapshot(snap);
                return self.mode;
            } else {
                self.mode = GhostReferenceMode::Off;
                return self.mode;
            }
        }
        self.mode = next;
        self.mode
    }

    /// Evaluates live audio relative to the active reference profile (zero heap allocations).
    pub fn evaluate(&self, live_snap: &AudioFrameSnapshot) -> GhostTonalComparison {
        let (live_rel, _, live_mask) = extract_loudness_matched_bands_db(live_snap);
        let Some(profile) = self.active_profile() else {
            return GhostTonalComparison {
                mode: self.mode,
                live_rel_db_64: live_rel,
                ref_rel_db_64: self.harman.bands_rel_db_64,
                low_delta_db: 0.0,
                mid_delta_db: 0.0,
                air_delta_db: 0.0,
                tonal_shape_rms_db: 0.0,
                has_captured_profile: self.captured.is_some(),
            };
        };

        let ref_rel = profile.bands_rel_db_64;
        let zone_mean = |start: usize, end: usize| -> f32 {
            let mut sum = 0.0_f64;
            let mut cnt = 0usize;
            for b in start..end {
                if live_mask == 0 || ((live_mask >> b) & 1) != 0 {
                    sum += (live_rel[b] - ref_rel[b]) as f64;
                    cnt += 1;
                }
            }
            if cnt == 0 {
                let mut fsum = 0.0_f64;
                for b in start..end {
                    fsum += (live_rel[b] - ref_rel[b]) as f64;
                }
                fin0((fsum / (end - start).max(1) as f64) as f32)
            } else {
                fin0((sum / cnt as f64) as f32)
            }
        };

        let mut sq_sum = 0.0_f64;
        let mut sq_cnt = 0usize;
        for b in 0..GHOST_REF_BANDS {
            if live_mask == 0 || ((live_mask >> b) & 1) != 0 {
                let d = (live_rel[b] - ref_rel[b]) as f64;
                sq_sum += d * d;
                sq_cnt += 1;
            }
        }
        let rms = if sq_cnt > 0 {
            fin0((sq_sum / sq_cnt as f64).sqrt() as f32)
        } else {
            0.0
        };

        GhostTonalComparison {
            mode: self.mode,
            live_rel_db_64: live_rel,
            ref_rel_db_64: ref_rel,
            low_delta_db: zone_mean(0, 23),
            mid_delta_db: zone_mean(23, 49),
            air_delta_db: zone_mean(49, GHOST_REF_BANDS),
            tonal_shape_rms_db: rms,
            has_captured_profile: self.captured.is_some(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn boost_snapshot_db(base: &AudioFrameSnapshot, gain_db: f32) -> AudioFrameSnapshot {
        let mut s = base.clone();
        let shift = gain_db / 90.0;
        for b in 0..GHOST_REF_BANDS {
            if s.bands_64_mid[b] > ACTIVE_BAND_EPS {
                s.bands_64_mid[b] = (s.bands_64_mid[b] + shift).clamp(0.0, 0.999);
            }
        }
        s.short_term_lufs += gain_db;
        s
    }

    #[test]
    fn ghost_reference_is_invariant_to_plus_6db_gain_shift() {
        let mut base = AudioFrameSnapshot::default();
        base.short_term_lufs = -20.0;
        for b in 0..GHOST_REF_BANDS {
            let x = b as f32 / (GHOST_REF_BANDS - 1) as f32;
            let db = -38.0 + 12.0 * (x * std::f32::consts::TAU * 1.5).sin() - 3.0 * x;
            base.bands_64_mid[b] = ((db + 90.0) / 90.0).clamp(0.0, 1.0);
        }
        // Leave two bands silent to confirm floor-clamped invariance too
        base.bands_64_mid[0] = 0.0;
        base.bands_64_mid[63] = 0.0;

        let boosted = boost_snapshot_db(&base, 6.0);
        let mut state = GhostReferenceState::new();
        state.capture_from_snapshot(&base);

        let cmp = state.evaluate(&boosted);
        assert!(
            cmp.tonal_shape_rms_db < 1.0e-4,
            "expected ~0.00 dB error across +6.0 dB gain shift, got {}",
            cmp.tonal_shape_rms_db
        );
        assert_eq!(format_tonal_delta_db_tabular(cmp.low_delta_db), " +0.00 dB");
        assert_eq!(format_tonal_delta_db_tabular(cmp.mid_delta_db), " +0.00 dB");
        assert_eq!(format_tonal_delta_db_tabular(cmp.air_delta_db), " +0.00 dB");
    }

    #[test]
    fn sonora_ref_round_trips_and_rejects_corrupt_input() {
        let prof = GhostReferenceProfile::analog_tape_15_ips();
        let text = prof.to_sonora_ref_string();
        let parsed = GhostReferenceProfile::from_sonora_ref_str(&text).expect("valid parse");
        assert_eq!(parsed.name, prof.name);
        assert!((parsed.anchor_lufs_s - prof.anchor_lufs_s).abs() < 1.0e-5);
        for b in 0..GHOST_REF_BANDS {
            assert!((parsed.bands_rel_db_64[b] - prof.bands_rel_db_64[b]).abs() < 1.0e-5);
        }
        assert!(GhostReferenceProfile::from_sonora_ref_str("BAD_HEADER\n").is_err());
    }

    #[test]
    fn ghost_delta_formatter_avoids_negative_zero_and_keeps_width() {
        for v in [0.0_f32, -0.0, -0.004, 0.004, -12.34, 9.87, -99.99, 99.99, f32::NAN] {
            let s = format_tonal_delta_db_tabular(v);
            assert_eq!(s.len(), 9, "unexpected len for {v}: {s:?}");
            assert!(!s.contains("-0.00"), "found -0.00 in {s:?}");
        }
        assert_eq!(format_tonal_delta_db_tabular(-0.001), " +0.00 dB");
    }
}
