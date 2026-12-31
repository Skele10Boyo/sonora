use glam::Vec3;
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller::DiegeticBounceLight;
use crate::displays::scopes_wave13::{
    ScopesWave13Controller, ScopesWave13Uniform, CASCADE_BANDS, CASCADE_SLICES,
    SPECTRAL_TILT_DB_PER_OCT,
};
use crate::glb_scene::GlbScene;

pub(crate) fn pack_ascii8(text: &str) -> [u32; 4] {
    let mut b = [b' '; 8];
    for (i, ch) in text.bytes().take(8).enumerate() {
        b[i] = ch;
    }
    [
        (b[0] as u32) | ((b[1] as u32) << 16),
        (b[2] as u32) | ((b[3] as u32) << 16),
        (b[4] as u32) | ((b[5] as u32) << 16),
        (b[6] as u32) | ((b[7] as u32) << 16),
    ]
}

pub(crate) fn sample_stereo_log_band(snap: &AudioFrameSnapshot, u01: f32) -> (f32, f32, f32, f32) {
    let u = u01.clamp(0.0, 1.0);
    let freq_hz = 20.0 * 1000.0_f32.powf(u);
    let oct_from_1k = (freq_hz / 1000.0).log2();
    let tilt_gain = 10.0_f32.powf((SPECTRAL_TILT_DB_PER_OCT * oct_from_1k) / 20.0);

    let f_pos = u * 127.0;
    let i0 = (f_pos.floor() as usize).min(127);
    let i1 = (i0 + 1).min(127);
    let t = f_pos - i0 as f32;

    let l = fin0(snap.bands_128_l[i0]) * (1.0 - t) + fin0(snap.bands_128_l[i1]) * t;
    let r = fin0(snap.bands_128_r[i0]) * (1.0 - t) + fin0(snap.bands_128_r[i1]) * t;
    let mid = fin0(snap.bands_128_mid[i0]) * (1.0 - t) + fin0(snap.bands_128_mid[i1]) * t;
    let side = fin0(snap.bands_128_side[i0]) * (1.0 - t) + fin0(snap.bands_128_side[i1]) * t;

    (
        (l * tilt_gain).clamp(0.0, 1.15),
        (r * tilt_gain).clamp(0.0, 1.15),
        (mid * tilt_gain).clamp(0.0, 1.15),
        (side * tilt_gain).clamp(0.0, 1.15),
    )
}

pub(crate) fn sample_azimuth_band(snap: &AudioFrameSnapshot, u01: f32) -> (f32, f32, f32) {
    let a_pos = u01.clamp(0.0, 1.0) * 15.0;
    let a0 = (a_pos.floor() as usize).min(15);
    let a1 = (a0 + 1).min(15);
    let at = a_pos - a0 as f32;
    let az = fin0(snap.azimuth_16[a0]) * (1.0 - at) + fin0(snap.azimuth_16[a1]) * at;
    let sr = fin0(snap.side_ratio_16[a0]) * (1.0 - at) + fin0(snap.side_ratio_16[a1]) * at;

    let p_pos = u01.clamp(0.0, 1.0) * 7.0;
    let p0 = (p_pos.floor() as usize).min(7);
    let p1 = (p0 + 1).min(7);
    let pt = p_pos - p0 as f32;
    let corr = fin0(snap.phase_corr_8[p0]) * (1.0 - pt) + fin0(snap.phase_corr_8[p1]) * pt;
    (az.clamp(-1.0, 1.0), sr.clamp(0.0, 1.0), corr.clamp(-1.0, 1.0))
}

impl ScopesWave13Controller {
    pub(crate) fn update_peak_hold(
        level: f32,
        peak: &mut f32,
        timer: &mut f32,
        hold_sec: f32,
        fall_rate: f32,
        dt: f32,
        freeze: bool,
    ) {
        if level >= *peak {
            *peak = level;
            *timer = hold_sec;
        } else if !freeze {
            if *timer > 0.0 {
                *timer = (*timer - dt).max(0.0);
            } else {
                *peak = (*peak - fall_rate * dt).max(level);
            }
        }
    }

    pub(crate) fn update_polar_stereo(
        &mut self,
        dt: f32,
        snap: &AudioFrameSnapshot,
    ) -> ScopesWave13Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk = 1.0 - (-dt / 0.024).exp();
        let dec = 1.0 - (-dt / 0.24).exp();
        let p_dec = 1.0 - (-dt / self.peak_hold_sec.clamp(0.15, 2.5)).exp();

        let mut avg = 0.0_f32;
        let mut side_avg = 0.0_f32;
        let mut corr_avg = 0.0_f32;
        let mut peak_az_deg = 0.0_f32;
        let mut max_e = 0.0_f32;

        for i in 0..64 {
            let u = i as f32 / 63.0;
            let (raw_l, raw_r, raw_m, raw_s) = sample_stereo_log_band(snap, u);
            let (az_raw, sr_raw, corr) = sample_azimuth_band(snap, u);
            let energy = ((raw_m * 0.75 + raw_s * 0.45) * gain).clamp(0.0, 1.0);
            let cur = self.smooth_a[i];
            let next = if energy > cur {
                cur + (energy - cur) * atk
            } else {
                cur + (energy - cur) * dec
            };
            self.smooth_a[i] = next;

            let lr_az = ((raw_r - raw_l) / (raw_r + raw_l + 0.02)).clamp(-1.0, 1.0);
            let az_mix = (az_raw * 0.55 + lr_az * 0.45).clamp(-1.0, 1.0);
            self.az_smooth[i] += (az_mix - self.az_smooth[i]) * (1.0 - (-dt / 0.060).exp());

            if self.hold_toggle {
                if next > self.persist_lobe[i] {
                    self.persist_lobe[i] = next;
                    self.az_peak[i] = self.az_smooth[i];
                }
            } else {
                if next > self.persist_lobe[i] * 0.96 || self.az_smooth[i].abs() > self.az_peak[i].abs() {
                    self.az_peak[i] = self.az_smooth[i];
                } else {
                    self.az_peak[i] *= 1.0 - p_dec * 0.35;
                }
                self.persist_lobe[i] = (self.persist_lobe[i] * (1.0 - p_dec)).max(next);
            }

            if next > max_e {
                max_e = next;
                peak_az_deg = self.az_smooth[i] * 90.0 * self.stage_width;
            }
            avg += next;
            side_avg += sr_raw;
            corr_avg += corr;
            self.gpu_buf[i] = [next, self.az_smooth[i], self.az_peak[i], self.persist_lobe[i]];
        }
        avg /= 64.0;
        side_avg /= 64.0;
        corr_avg /= 64.0;

        for i in 0..32 {
            let u = i as f32 / 31.0;
            let (raw_l, raw_r, raw_m, raw_s) = sample_stereo_log_band(snap, u);
            let tl = (raw_l * gain).clamp(0.0, 1.0);
            let tr = (raw_r * gain).clamp(0.0, 1.0);
            self.smooth_a[64 + i] += (tl - self.smooth_a[64 + i]) * atk;
            self.smooth_b[64 + i] += (tr - self.smooth_b[64 + i]) * atk;
            self.gpu_buf[64 + i] = [
                self.smooth_a[64 + i],
                self.smooth_b[64 + i],
                (raw_m * gain).clamp(0.0, 1.0),
                (raw_s * gain).clamp(0.0, 1.0),
            ];
        }

        let width_pct = (side_avg * 140.0 * self.stage_width).clamp(0.0, 200.0);
        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.056, 0.072, 0.18],
            color_power: [0.16, 0.90, 0.72, 0.14 + 0.36 * avg],
        };

        ScopesWave13Uniform {
            params_a: [
                self.stage_width,
                self.peak_hold_sec,
                self.lobe_gain,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                fin0(snap.haas_azimuth_rad),
                avg,
            ],
            aux_a: [peak_az_deg, width_pct, corr_avg, 0.0],
            label_a: pack_ascii8(&format!("W {:3.0}%", width_pct)),
            label_b: pack_ascii8(&format!("AZ{:+4.0}", peak_az_deg.clamp(-90.0, 90.0))),
            label_c: pack_ascii8(&format!("C {:+.2}", corr_avg)),
            label_d: pack_ascii8(if self.mode_toggle { "M-S ON" } else { "PAN ON" }),
            ..Default::default()
        }
    }

    pub(crate) fn update_bifrost(
        &mut self,
        dt: f32,
        snap: &AudioFrameSnapshot,
        scene: Option<&mut GlbScene>,
    ) -> ScopesWave13Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk = 1.0 - (-dt / 0.020).exp();
        let dec = 1.0 - (-dt / 0.22).exp();

        let mut l_max = 0.0_f32;
        let mut r_max = 0.0_f32;
        let mut mid_sum = 0.0_f32;
        let mut side_sum = 0.0_f32;

        for i in 0..64 {
            let u = i as f32 / 63.0;
            let (raw_l, raw_r, raw_m, raw_s) = sample_stereo_log_band(snap, u);
            let tl = (raw_l * gain).clamp(0.0, 1.0);
            let tr = (raw_r * gain).clamp(0.0, 1.0);
            let tm = (raw_m * gain).clamp(0.0, 1.0);
            let ts = (raw_s * gain).clamp(0.0, 1.0);

            self.smooth_a[i] += (tl - self.smooth_a[i]) * if tl > self.smooth_a[i] { atk } else { dec };
            self.smooth_b[i] += (tr - self.smooth_b[i]) * if tr > self.smooth_b[i] { atk } else { dec };
            self.smooth_a[64 + i] += (tm - self.smooth_a[64 + i]) * atk;
            self.smooth_b[64 + i] += (ts - self.smooth_b[64 + i]) * atk;

            Self::update_peak_hold(self.smooth_a[i], &mut self.peak_a[i], &mut self.timer_a[i], 0.85, 0.42, dt, self.hold_toggle);
            Self::update_peak_hold(self.smooth_b[i], &mut self.peak_b[i], &mut self.timer_b[i], 0.85, 0.42, dt, self.hold_toggle);
            l_max = l_max.max(self.smooth_a[i]);
            r_max = r_max.max(self.smooth_b[i]);
            mid_sum += self.smooth_a[64 + i];
            side_sum += self.smooth_b[64 + i];

            self.gpu_buf[i] = [self.smooth_a[i], self.smooth_b[i], self.peak_a[i], self.peak_b[i]];
            self.gpu_buf[64 + i] = [self.smooth_a[64 + i], self.smooth_b[64 + i], 0.0, 0.0];
        }

        let mid_avg = mid_sum / 64.0;
        let side_avg = side_sum / 64.0;
        let spread_pct = ((side_avg / (mid_avg + side_avg + 0.01)) * 180.0).clamp(0.0, 100.0);
        let mid_glow = (0.18 + mid_avg * 1.15 * self.spine_glow).clamp(0.0, 2.0);

        if let Some(sc) = scene {
            let _ = sc.stage_node_articulation(
                "Central_Prism",
                Vec3::ZERO,
                Vec3::ONE,
                [0.50, mid_glow, 0.0, 0.0],
            );
        }

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.088, 0.068, 0.20],
            color_power: [0.46, 0.84, 0.96, 0.14 + 0.36 * mid_avg + 0.14 * side_avg],
        };

        let l_db = (20.0 * l_max.max(0.001).log10()).clamp(-60.0, 0.0);
        let r_db = (20.0 * r_max.max(0.001).log10()).clamp(-60.0, 0.0);

        ScopesWave13Uniform {
            params_a: [
                self.prism_dispersion,
                self.spine_glow,
                self.beam_gain,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                mid_avg,
                spread_pct,
            ],
            label_a: pack_ascii8(&format!("SPR {:3.0}%", spread_pct)),
            label_b: pack_ascii8(&format!("L{:+.1}dB", l_db)),
            label_c: pack_ascii8(&format!("R{:+.1}dB", r_db)),
            ..Default::default()
        }
    }

    pub(crate) fn update_stereo_cascade(
        &mut self,
        dt: f32,
        snap: &AudioFrameSnapshot,
    ) -> ScopesWave13Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk = 1.0 - (-dt / 0.022).exp();
        let dec_l = 1.0 - (-dt / (self.decay_left_ms * 0.001).clamp(0.0, 0.9)).exp();
        let dec_r = 1.0 - (-dt / (self.decay_right_ms * 0.001).clamp(0.0, 0.9)).exp();

        let mut avg = 0.0_f32;
        for b in 0..CASCADE_BANDS {
            let u = b as f32 / (CASCADE_BANDS - 1) as f32;
            let (raw_l, raw_r, _, _) = sample_stereo_log_band(snap, u);
            let tl = (raw_l * gain).clamp(0.0, 1.0);
            let tr = (raw_r * gain).clamp(0.0, 1.0);
            self.smooth_a[b] += (tl - self.smooth_a[b]) * if tl > self.smooth_a[b] { atk } else { dec_l };
            self.smooth_b[b] += (tr - self.smooth_b[b]) * if tr > self.smooth_b[b] { atk } else { dec_r };
            avg += 0.5 * (self.smooth_a[b] + self.smooth_b[b]);
        }
        avg /= CASCADE_BANDS as f32;

        let casc_silent = crate::displays::controller::is_snapshot_silent(snap) && avg < 1.0e-4;
        if !self.hold_toggle && !casc_silent {
            let interval = 0.036;
            self.cascade_accum += dt;
            if self.cascade_accum >= interval {
                self.cascade_accum %= interval;
                self.cascade_head = (self.cascade_head + CASCADE_SLICES - 1) % CASCADE_SLICES;
            }
            let hbase = self.cascade_head * CASCADE_BANDS;
            for b in 0..CASCADE_BANDS {
                self.cascade_ring_l[hbase + b] = self.smooth_a[b];
                self.cascade_ring_r[hbase + b] = self.smooth_b[b];
            }
        }
        let slice_phase = if casc_silent {
            0.0
        } else {
            (self.cascade_accum / 0.036).clamp(0.0, 0.99)
        };

        for s in 0..CASCADE_SLICES {
            let ring_i = (self.cascade_head + s) % CASCADE_SLICES;
            let r_base = ring_i * CASCADE_BANDS;
            let g_base = s * CASCADE_BANDS;
            for b in 0..CASCADE_BANDS {
                self.gpu_buf[g_base + b] = [
                    self.cascade_ring_l[r_base + b],
                    self.cascade_ring_r[r_base + b],
                    0.0,
                    0.0,
                ];
            }
        }

        let mut corr_sum = 0.0_f32;
        let base_coh = CASCADE_SLICES * CASCADE_BANDS;
        for c in 0..32 {
            let u = c as f32 / 31.0;
            let (_, _, corr) = sample_azimuth_band(snap, u);
            let corr01 = ((corr + 1.0) * 0.5).clamp(0.0, 1.0);
            let eng = 0.5 * (self.smooth_a[c * 2] + self.smooth_b[c * 2]);
            corr_sum += corr;
            self.gpu_buf[base_coh + c] = [corr01, eng, 0.0, 0.0];
        }
        let corr_avg = corr_sum / 32.0;

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.068, 0.072, 0.20],
            color_power: [0.62, 0.72, 0.58, 0.14 + 0.34 * avg],
        };

        ScopesWave13Uniform {
            params_a: [
                self.decay_left_ms,
                self.decay_right_ms,
                self.cascade_elev,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                slice_phase,
                avg,
            ],
            aux_a: [corr_avg, 0.0, 0.0, 0.0],
            label_a: pack_ascii8("L CH CYN"),
            label_b: pack_ascii8("R CH AMB"),
            label_c: pack_ascii8(&format!("C {:+.2}", corr_avg)),
            ..Default::default()
        }
    }

    pub(crate) fn update_solaris(
        &mut self,
        dt: f32,
        snap: &AudioFrameSnapshot,
    ) -> ScopesWave13Uniform {
        let gain = 0.72 + 0.56 * self.master_volume_norm;
        let atk = 1.0 - (-dt / 0.022).exp();
        let dec = 1.0 - (-dt / 0.25).exp();

        let mut avg = 0.0_f32;
        for i in 0..64 {
            let u = i as f32 / 63.0;
            let (raw_l, raw_r, _, _) = sample_stereo_log_band(snap, u);
            let tl = (raw_l * gain).clamp(0.0, 1.0);
            let tr = (raw_r * gain).clamp(0.0, 1.0);
            self.smooth_a[i] += (tl - self.smooth_a[i]) * if tl > self.smooth_a[i] { atk } else { dec };
            self.smooth_b[i] += (tr - self.smooth_b[i]) * if tr > self.smooth_b[i] { atk } else { dec };

            Self::update_peak_hold(self.smooth_a[i], &mut self.peak_a[i], &mut self.timer_a[i], 0.85, 0.35, dt, self.hold_toggle);
            Self::update_peak_hold(self.smooth_b[i], &mut self.peak_b[i], &mut self.timer_b[i], 0.85, 0.35, dt, self.hold_toggle);
            avg += 0.5 * (self.smooth_a[i] + self.smooth_b[i]);
            self.gpu_buf[i] = [self.smooth_a[i], self.smooth_b[i], self.peak_a[i], self.peak_b[i]];
        }
        avg /= 64.0;

        let mut corr_sum = 0.0_f32;
        for p in 0..32 {
            let u = p as f32 / 31.0;
            let (_, _, corr) = sample_azimuth_band(snap, u);
            let corr01 = ((corr + 1.0) * 0.5).clamp(0.0, 1.0);
            let eng = 0.5 * (self.smooth_a[p * 2] + self.smooth_b[p * 2]);
            corr_sum += corr;
            self.gpu_buf[64 + p] = [corr01, eng, 0.0, 0.0];
        }
        let corr_avg = corr_sum / 32.0;
        let lufs = fin0(snap.momentary_lufs).clamp(-70.0, 0.0);
        let crest = fin0(snap.crest_factor_db).clamp(0.0, 36.0);

        self.last_bounce = DiegeticBounceLight {
            pos_radius: [0.0, 0.108, 0.072, 0.19],
            color_power: [1.00, 0.56, 0.16, 0.16 + 0.42 * avg],
        };

        ScopesWave13Uniform {
            params_a: [
                self.flare_gain,
                self.loop_tension,
                self.blackbody_temp,
                if self.mode_toggle { 1.0 } else { 0.0 },
            ],
            params_b: [
                self.time_sec,
                if self.hold_toggle { 1.0 } else { 0.0 },
                corr_avg,
                avg,
            ],
            aux_a: [lufs, crest, 0.0, 0.0],
            label_a: pack_ascii8(&format!("{lufs:+5.1}LU")),
            label_b: pack_ascii8(&format!("CR{crest:4.1}dB")),
            label_c: pack_ascii8(&format!("C {:+.2}", corr_avg)),
            ..Default::default()
        }
    }
}
