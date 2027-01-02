use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller::{is_snapshot_silent, snapshot_has_iso31};

/// Live 4-zone horizontal display-to-bezel cavity radiosity probe.
/// Each zone stores `[r, g, b, intensity]` in linear space; `radiance_rgb = zone.rgb * zone.w`.
/// Strictly `[[0.0; 4]; 4]` whenever `AudioFrameSnapshot` is silent.
pub type CavityRadiance4 = [[f32; 4]; 4];

/// Computes deterministic 4-zone horizontal cavity bounce light directly from `AudioFrameSnapshot`
/// on the CPU (zero GPU stall) colored by each bespoke unit's active display emission palette.
pub fn compute_cavity_radiance_4zone(
    preset_id: &str,
    snap: &AudioFrameSnapshot,
    dimmer_gain: f32,
    accent_override: Option<[f32; 3]>,
) -> CavityRadiance4 {
    let gain = fin0(dimmer_gain).clamp(0.0, 1.25);
    let pcm_silent = snap
        .pcm_lr
        .iter()
        .all(|lr| fin0(lr[0]).abs() <= 5.0e-4 && fin0(lr[1]).abs() <= 5.0e-4);
    if gain <= 1.0e-5 || (is_snapshot_silent(snap) && pcm_silent) {
        return [[0.0; 4]; 4];
    }

    let mix3 = |a: [f32; 3], b: [f32; 3], t: f32| -> [f32; 3] {
        let u = t.clamp(0.0, 1.0);
        [
            a[0] + (b[0] - a[0]) * u,
            a[1] + (b[1] - a[1]) * u,
            a[2] + (b[2] - a[2]) * u,
        ]
    };

    // 4 horizontal spectral quarters across the display cutout (Left -> Right):
    // Zone 0: Sub-bass/Bass (iso31[0..=7]), Zone 1: Low-Mid (8..=15),
    // Zone 2: Presence (16..=22), Zone 3: Brilliance (23..=30).
    let has_iso = snapshot_has_iso31(snap);
    let mut e = [0.0_f32; 4];
    if preset_id == "hw-ta-n77" {
        let mut sq_l = 0.0_f32;
        let mut sq_r = 0.0_f32;
        let mut pk_l = 0.0_f32;
        let mut pk_r = 0.0_f32;
        for i in 0..512 {
            let l = fin0(snap.pcm_lr[i][0]).abs().max(fin0(snap.waveform_512_l[i]).abs());
            let r = fin0(snap.pcm_lr[i][1]).abs().max(fin0(snap.waveform_512_r[i]).abs());
            sq_l += l * l;
            sq_r += r * r;
            pk_l = pk_l.max(l);
            pk_r = pk_r.max(r);
        }
        let mut iso_sq_l = 0.0_f32;
        let mut iso_sq_r = 0.0_f32;
        for i in 0..31 {
            let bl = fin0(snap.iso31_l[i]).max(0.0);
            let br = fin0(snap.iso31_r[i]).max(0.0);
            iso_sq_l += bl * bl;
            iso_sq_r += br * br;
        }
        let rms_l = (sq_l / 512.0).sqrt().max((iso_sq_l / 31.0).sqrt());
        let rms_r = (sq_r / 512.0).sqrt().max((iso_sq_r / 31.0).sqrt());
        let lvl_l = (rms_l * 1.45).max(pk_l * 0.72).clamp(0.0, 1.0);
        let lvl_r = (rms_r * 1.45).max(pk_r * 0.72).clamp(0.0, 1.0);
        e = [lvl_l, lvl_l * 0.92, lvl_r * 0.92, lvl_r];
    } else if has_iso {
        const RANGES: [(usize, usize); 4] = [(0, 8), (8, 16), (16, 23), (23, 31)];
        for (zi, &(lo, hi)) in RANGES.iter().enumerate() {
            let mut sum_sq = 0.0_f32;
            let mut mx = 0.0_f32;
            for b in lo..hi {
                let v = fin0(snap.iso31_l[b])
                    .max(fin0(snap.iso31_r[b]))
                    .max(fin0(snap.iso31_mid[b]))
                    .max(0.0);
                sum_sq += v * v;
                mx = mx.max(v);
            }
            let rms = (sum_sq / (hi - lo) as f32).sqrt();
            e[zi] = (0.65 * rms + 0.35 * mx).clamp(0.0, 1.0);
        }
    } else {
        for zi in 0..4 {
            let lo = zi * 16;
            let hi = lo + 16;
            let mut sum_sq = 0.0_f32;
            let mut mx = 0.0_f32;
            for b in lo..hi {
                let v = fin0(snap.bands_64_l[b]).max(fin0(snap.bands_64_r[b])).max(0.0);
                sum_sq += v * v;
                mx = mx.max(v);
            }
            let rms = (sum_sq / 16.0).sqrt();
            e[zi] = (0.65 * rms + 0.35 * mx).clamp(0.0, 1.0);
        }
    }

    let mut out = [[0.0_f32; 4]; 4];
    for z in 0..4 {
        let energy = e[z];
        if energy <= 1.0e-5 {
            continue;
        }
        let intensity = (energy * gain).clamp(0.0, 1.0);
        let crest = ((energy - 0.68) / 0.32).clamp(0.0, 1.0);
        let rgb = match preset_id {
            "hw-sony-str-d1011s" => {
                if z < 2 {
                    mix3([0.200, 0.957, 0.824], [1.000, 0.275, 0.145], 0.18 + 0.56 * crest)
                } else {
                    mix3([0.200, 0.957, 0.824], [1.000, 0.275, 0.145], 0.24 + 0.52 * crest)
                }
            }
            "hw-str-av850" => {
                if z < 2 {
                    mix3([0.188, 0.941, 0.816], [1.000, 0.240, 0.122], 0.18 + 0.56 * crest)
                } else {
                    mix3([0.188, 0.941, 0.816], [1.000, 0.240, 0.122], 0.26 + 0.52 * crest)
                }
            }
            "hw-str-d2020" => {
                if z < 2 {
                    mix3([0.306, 0.949, 0.894], [1.000, 0.690, 0.251], 0.20 + 0.50 * crest)
                } else {
                    mix3([0.306, 0.949, 0.894], [1.000, 0.365, 0.239], 0.22 + 0.56 * crest)
                }
            }
            "hw-ta-e1000" => {
                if z < 2 {
                    mix3([1.00, 0.64, 0.22], [0.33, 0.95, 0.86], 0.22 + 0.48 * crest)
                } else {
                    mix3([1.00, 0.64, 0.22], [1.00, 0.33, 0.22], crest * 0.62)
                }
            }
            "hw-ta-e2000" => {
                if z < 2 {
                    mix3([1.00, 0.46, 0.09], [0.95, 0.62, 0.24], crest * 0.45)
                } else {
                    mix3([0.16, 0.95, 0.80], [1.00, 0.32, 0.12], crest * 0.65)
                }
            }
            "hw-ta-n77" => mix3([1.00, 0.48, 0.11], [1.00, 0.14, 0.05], crest * 0.85),
            "hw-seq-333" => mix3([0.306, 0.949, 0.894], [1.000, 0.392, 0.220], 0.25 + 0.50 * crest),
            "hw-seq-411" => mix3([0.239, 0.961, 0.808], [1.000, 0.282, 0.180], 0.20 + 0.54 * crest),
            "hw-seq-711" => {
                if z == 0 || z == 3 {
                    mix3([0.16, 0.90, 0.98], [1.00, 0.34, 0.16], crest * 0.35)
                } else {
                    mix3([0.42, 0.68, 0.74], [1.00, 0.30, 0.14], crest * 0.55)
                }
            }
            "technics-vfd" => mix3([0.267, 0.949, 0.847], [1.000, 0.471, 0.220], 0.18 + 0.56 * crest),
            "hw-sony-mhc-99es" => {
                if z < 2 {
                    mix3([0.180, 0.968, 0.855], [1.000, 0.580, 0.165], 0.20 + 0.52 * crest)
                } else {
                    mix3([0.180, 0.968, 0.855], [1.000, 0.285, 0.140], 0.22 + 0.56 * crest)
                }
            }
            "technics-sh8066-touch" => mix3([0.14, 0.95, 0.78], [1.00, 0.38, 0.12], crest * 0.70),
            "sansui-se9-servo" => mix3([0.12, 0.84, 1.00], [0.92, 0.56, 0.38], crest * 0.55),
            "klark-dn60-rt60" => [1.00, 0.11, 0.07],
            "car-sony-xe744" => {
                let amber = accent_override.unwrap_or([1.000, 0.549, 0.102]);
                if z == 0 {
                    mix3([0.160, 0.960, 0.780], [1.000, 0.240, 0.100], 0.22 + 0.58 * crest)
                } else {
                    mix3([0.160, 0.960, 0.780], amber, 0.28 + 0.52 * crest)
                }
            }
            "car-sony-xe90mk2" => {
                let amber = accent_override.unwrap_or([1.000, 0.533, 0.094]);
                if z == 0 {
                    mix3([0.141, 0.941, 0.741], [1.000, 0.231, 0.102], 0.22 + 0.58 * crest)
                } else {
                    mix3([0.141, 0.941, 0.741], amber, 0.30 + 0.50 * crest)
                }
            }
            "car-alpine-3331" => {
                let emerald = accent_override.unwrap_or([0.118, 0.910, 0.471]);
                if z == 0 {
                    mix3(emerald, [1.000, 0.290, 0.110], 0.20 + 0.55 * crest)
                } else {
                    mix3(emerald, [0.851, 1.000, 0.451], 0.18 + 0.42 * crest)
                }
            }
            "car-alpine-7909" => {
                let emerald = accent_override.unwrap_or([0.063, 0.918, 0.306]);
                mix3(emerald, [1.000, 0.604, 0.094], 0.14 + 0.58 * crest)
            }
            "car-pioneer-carrozzeria" => {
                let amber = accent_override.unwrap_or([1.000, 0.659, 0.161]);
                if z < 2 {
                    mix3([0.220, 0.839, 1.000], amber, 0.20 + 0.52 * crest)
                } else {
                    mix3([0.220, 0.839, 1.000], amber, 0.30 + 0.52 * crest)
                }
            }
            "car-pioneer-oel" => {
                let cyan = accent_override.unwrap_or([0.102, 0.902, 1.000]);
                mix3(cyan, [1.000, 0.604, 0.102], 0.22 + 0.58 * crest)
            }
            "car-pioneer-p99rs" => mix3([0.62, 0.84, 1.00], [0.92, 0.96, 1.00], crest * 0.45),
            "car-sony-blackpanel" => {
                let ice = accent_override.unwrap_or([0.078, 0.863, 1.000]);
                mix3(ice, [1.000, 0.161, 0.259], 0.18 + 0.62 * crest)
            }
            "car-sony-xr-c900" => {
                let accent = accent_override.unwrap_or([1.00, 0.62, 0.17]);
                if z >= 2 {
                    mix3([0.30, 0.91, 1.00], accent, 0.50 + 0.35 * crest)
                } else {
                    mix3([0.30, 0.91, 1.00], accent, 0.25 + 0.30 * crest)
                }
            }
            "car-alpine-cda9887" => {
                let base = accent_override.unwrap_or([0.16, 0.78, 1.00]);
                if z == 3 {
                    mix3(base, [0.18, 0.92, 0.54], 0.42)
                } else {
                    base
                }
            }
            "car-kenwood-kdc" => {
                // Blend electric cyan (#38BDF8), emerald (#34D399), gold (#FBBF24), and crimson (#F43F5E)
                match z {
                    0 => mix3([0.22, 0.74, 0.97], [0.20, 0.83, 0.60], crest * 0.45),
                    1 => mix3([0.20, 0.83, 0.60], [0.98, 0.75, 0.14], crest * 0.55),
                    2 => mix3([0.98, 0.75, 0.14], [0.96, 0.25, 0.37], crest * 0.55),
                    _ => mix3([0.22, 0.74, 0.97], [0.96, 0.25, 0.37], 0.45 + 0.40 * crest),
                }
            }
            "hw-ta-e9000" => {
                if z < 2 {
                    mix3([1.00, 0.72, 0.30], [1.00, 0.91, 0.68], crest * 0.50)
                } else {
                    mix3([0.37, 0.97, 0.87], [1.00, 0.34, 0.22], crest * 0.55)
                }
            }
            "sony-up897-thermal" => {
                let tint = accent_override.unwrap_or([0.96, 0.72, 0.34]);
                if z < 2 {
                    mix3(tint, [0.98, 0.56, 0.16], 0.20 + 0.55 * crest)
                } else {
                    mix3([0.22, 0.92, 0.62], [0.98, 0.66, 0.18], 0.22 + 0.54 * crest)
                }
            }
            "sony-rolly-kinetic" => {
                let base = accent_override.unwrap_or([0.80, 0.92, 1.00]);
                mix3(base, [0.96, 0.98, 1.00], 0.18 + 0.52 * crest)
            }
            "pcb-enig-bus-rta" => {
                let base = accent_override.unwrap_or([0.14, 0.94, 0.48]);
                mix3(base, [1.00, 0.68, 0.18], 0.16 + 0.62 * crest)
            }
            "pcb-kapton-flex-asic" => {
                let base = accent_override.unwrap_or([0.96, 0.60, 0.18]);
                if z < 2 {
                    mix3(base, [0.16, 0.86, 1.00], 0.20 + 0.42 * crest)
                } else {
                    mix3(base, [1.00, 0.72, 0.18], 0.24 + 0.56 * crest)
                }
            }
            _ => [0.22, 0.88, 0.84],
        };
        out[z] = [rgb[0], rgb[1], rgb[2], intensity];
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cavity_radiance_is_strictly_zero_in_silence_and_spatially_tracks_bands() {
        let silent = AudioFrameSnapshot::default();
        let all_ids = [
            "sony-up897-thermal",
            "sony-rolly-kinetic",
            "pcb-enig-bus-rta",
            "pcb-kapton-flex-asic",
            "hw-sony-mhc-99es",
            "hw-sony-str-d1011s",
            "hw-str-av850",
            "hw-str-d2020",
            "hw-ta-e1000",
            "hw-ta-e2000",
            "hw-ta-n77",
            "hw-ta-e9000",
            "hw-seq-333",
            "hw-seq-411",
            "hw-seq-711",
            "technics-vfd",
            "technics-sh8066-touch",
            "sansui-se9-servo",
            "klark-dn60-rt60",
            "car-sony-xe744",
            "car-sony-xe90mk2",
            "car-alpine-3331",
            "car-alpine-7909",
            "car-pioneer-carrozzeria",
            "car-pioneer-oel",
            "car-pioneer-p99rs",
            "car-sony-blackpanel",
            "car-sony-xr-c900",
            "car-alpine-cda9887",
            "car-kenwood-kdc",
        ];
        for id in all_ids {
            assert_eq!(
                compute_cavity_radiance_4zone(id, &silent, 1.0, None),
                [[0.0; 4]; 4],
                "{id} must emit exact zero cavity radiance in silence"
            );
        }

        let mut bass = AudioFrameSnapshot::default();
        for b in 0..6 {
            bass.iso31_l[b] = 0.85;
            bass.iso31_r[b] = 0.85;
        }
        let mut treble = AudioFrameSnapshot::default();
        for b in 25..31 {
            treble.iso31_l[b] = 0.85;
            treble.iso31_r[b] = 0.85;
        }

        for id in [
            "sony-up897-thermal",
            "sony-rolly-kinetic",
            "pcb-enig-bus-rta",
            "pcb-kapton-flex-asic",
            "hw-sony-mhc-99es",
            "hw-sony-str-d1011s",
            "hw-str-av850",
            "hw-str-d2020",
            "hw-ta-e1000",
            "hw-ta-e2000",
            "hw-ta-e9000",
            "hw-seq-333",
            "hw-seq-411",
            "hw-seq-711",
            "technics-vfd",
            "technics-sh8066-touch",
            "sansui-se9-servo",
            "klark-dn60-rt60",
            "car-sony-xe744",
            "car-sony-xe90mk2",
            "car-alpine-3331",
            "car-alpine-7909",
            "car-pioneer-carrozzeria",
            "car-pioneer-oel",
            "car-pioneer-p99rs",
            "car-sony-blackpanel",
            "car-sony-xr-c900",
            "car-alpine-cda9887",
            "car-kenwood-kdc",
        ] {
            let rad_bass = compute_cavity_radiance_4zone(id, &bass, 1.0, None);
            assert!(
                rad_bass[0][3] > 0.35 && rad_bass[3][3] == 0.0 && rad_bass[0][3] > rad_bass[3][3] * 4.0,
                "{id} bass zone tracking failed: {rad_bass:?}"
            );
            let rad_treble = compute_cavity_radiance_4zone(id, &treble, 1.0, None);
            assert!(
                rad_treble[3][3] > 0.35
                    && rad_treble[0][3] == 0.0
                    && rad_treble[3][3] > rad_treble[0][3] * 4.0,
                "{id} treble zone tracking failed: {rad_treble:?}"
            );
        }

        // On TA-N77ES, left-only vs right-only stereo signal tracks left vs right wattmeter zones.
        let mut left_only = AudioFrameSnapshot::default();
        let mut right_only = AudioFrameSnapshot::default();
        for i in 0..512 {
            left_only.pcm_lr[i][0] = 0.72;
            right_only.pcm_lr[i][1] = 0.72;
        }
        let n77_l = compute_cavity_radiance_4zone("hw-ta-n77", &left_only, 1.0, None);
        let n77_r = compute_cavity_radiance_4zone("hw-ta-n77", &right_only, 1.0, None);
        assert!(n77_l[0][3] > 0.5 && n77_l[3][3] == 0.0, "n77 L failed: {n77_l:?}");
        assert!(n77_r[3][3] > 0.5 && n77_r[0][3] == 0.0, "n77 R failed: {n77_r:?}");
        assert_eq!(
            compute_cavity_radiance_4zone("hw-ta-n77", &left_only, 0.0, None),
            [[0.0; 4]; 4],
            "n77 lamp off must emit zero cavity radiance"
        );
    }
}
