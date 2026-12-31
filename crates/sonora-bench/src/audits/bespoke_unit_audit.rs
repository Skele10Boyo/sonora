use std::path::Path;
use std::time::Instant;

use sonora_audio::AudioAnalyzer;
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, PresentationMode, TestSignalMode, TripodOrbitCamera,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{
    FrameTelemetry, QualityProfile, SonoraRenderer, MAX_PRESET_VRAM_BYTES,
    MAX_RESIDENT_VRAM_BYTES,
};
use sonora_ui::{dock_faceplate_offset_px, StudioUiOverlay, StudioUiState};

use crate::common::{copy_crop_1to1, max_snapshot_silence_residue, SAMPLE_RATE};

#[derive(Clone, Copy, Debug)]
pub enum SilentAuditCheck {
    SnapshotOnly,
    Seq711Vfd,
    Sh8066Vfd,
    Se9Vfd,
    Dn60Led,
    P99RsOel,
    SonyXrC900Vfd,
    Cda9887BioLite,
    KenwoodKdcFl,
    TaE2000Vfd,
}

#[derive(Clone, Copy, Debug)]
pub struct BespokeAuditSpec {
    pub preset_id: &'static str,
    pub label: &'static str,
    pub out_dir: &'static str,
    pub file_5k: &'static str,
    pub file_1080_tune: &'static str,
    pub file_crop_header: &'static str,
    pub file_crop_display: &'static str,
    pub file_bare_5k: &'static str,
    pub file_silent_1080: &'static str,
    pub audit_params: &'static [(&'static str, f32)],
    pub mock_params: &'static [(&'static str, &'static str, f32)],
    pub silent_check: SilentAuditCheck,
    pub rng_seed: u32,
}

pub const BESPOKE_AUDIT_SPECS: &[BespokeAuditSpec] = &[
    BespokeAuditSpec {
        preset_id: "hw-ta-e2000",
        label: "Sony TA-E2000ESD",
        out_dir: "artifacts/ta_e2000_audit",
        file_5k: "01_ta_e2000_faceplate_5k_5120x1440.png",
        file_1080_tune: "02_ta_e2000_faceplate_1080p_with_tune.png",
        file_crop_header: "03_crop_1to1_5k_header_decals.png",
        file_crop_display: "04_crop_1to1_5k_vfd_and_buttons.png",
        file_bare_5k: "05_ta_e2000_bare_5k_5120x1440.png",
        file_silent_1080: "06_ta_e2000_silent_1080p.png",
        audit_params: &[("active_source", 2.0), ("air_hx", 1.0), ("dimmer_idx", 0.0)],
        mock_params: &[
            ("VFD Glow", "1.12", 0.56),
            ("Air HX", "On", 1.0),
            ("Dimmer", "100%", 0.0),
        ],
        silent_check: SilentAuditCheck::TaE2000Vfd,
        rng_seed: 0xE200_0E5D,
    },
    BespokeAuditSpec {
        preset_id: "hw-ta-n77",
        label: "Sony TA-N77ES",
        out_dir: "artifacts/ta_n77es_audit",
        file_5k: "01_ta_n77es_faceplate_5k_5120x1440.png",
        file_1080_tune: "02_ta_n77es_faceplate_1080p_with_tune.png",
        file_crop_header: "03_crop_1to1_5k_n77_header_and_plaque.png",
        file_crop_display: "04_crop_1to1_5k_n77_dial_and_needle.png",
        file_bare_5k: "05_ta_n77es_bare_5k_5120x1440.png",
        file_silent_1080: "06_ta_n77es_silent_1080p.png",
        audit_params: &[("meter_lamp_on", 1.0), ("peak_hold_on", 1.0), ("lamp_dim_idx", 0.0)],
        mock_params: &[
            ("Attenuator L", "0.86", 0.86),
            ("Attenuator R", "0.86", 0.86),
            ("Lamp Trim", "0.94", 0.73),
        ],
        silent_check: SilentAuditCheck::SnapshotOnly,
        rng_seed: 0x77E5_0001,
    },
    BespokeAuditSpec {
        preset_id: "hw-seq-711",
        label: "Sony SEQ-711",
        out_dir: "artifacts/seq_711_audit",
        file_5k: "01_seq_711_faceplate_5k_5120x1440.png",
        file_1080_tune: "02_seq_711_faceplate_1080p_with_tune.png",
        file_crop_header: "03_crop_1to1_5k_seq711_decals_and_cursor.png",
        file_crop_display: "04_crop_1to1_5k_seq711_vfd_detail.png",
        file_bare_5k: "05_seq_711_bare_5k_5120x1440.png",
        file_silent_1080: "06_seq_711_silent_1080p.png",
        audit_params: &[
            ("select_memory", 0.0),
            ("selected_band", 3.0),
            ("eq_on", 1.0),
            ("peak_hold_on", 1.0),
            ("dimmer_idx", 0.0),
        ],
        mock_params: &[
            ("VFD Glow", "1.10", 0.55),
            ("Curve Slot", "M1", 0.0),
            ("Dimmer", "100%", 0.0),
        ],
        silent_check: SilentAuditCheck::Seq711Vfd,
        rng_seed: 0x5E00_0711,
    },
    BespokeAuditSpec {
        preset_id: "technics-sh8066-touch",
        label: "Technics SH-8066",
        out_dir: "artifacts/sh_8066_audit",
        file_5k: "01_sh_8066_faceplate_5k_5120x1440.png",
        file_1080_tune: "02_sh_8066_faceplate_1080p_with_tune.png",
        file_crop_header: "03_crop_1to1_5k_sh8066_decals_and_touchpad.png",
        file_crop_display: "04_crop_1to1_5k_sh8066_vfd_detail.png",
        file_bare_5k: "05_sh_8066_bare_5k_5120x1440.png",
        file_silent_1080: "06_sh_8066_silent_1080p.png",
        audit_params: &[
            ("select_memory", 3.0),
            ("channel_mode", 0.0),
            ("display_mode", 0.0),
            ("eq_on", 1.0),
            ("locked", 0.0),
        ],
        mock_params: &[
            ("Touch Curve", "M4", 0.42),
            ("Channel", "L+R", 0.0),
            ("Display", "SPEC+EQ", 0.0),
        ],
        silent_check: SilentAuditCheck::Sh8066Vfd,
        rng_seed: 0x8066_1986,
    },
    BespokeAuditSpec {
        preset_id: "sansui-se9-servo",
        label: "Sansui SE-9",
        out_dir: "artifacts/se_9_audit",
        file_5k: "01_se_9_faceplate_5k_5120x1440.png",
        file_1080_tune: "02_se_9_faceplate_1080p_with_tune.png",
        file_crop_header: "03_crop_1to1_5k_se9_decals_and_faders.png",
        file_crop_display: "04_crop_1to1_5k_se9_vfd_and_console.png",
        file_bare_5k: "05_se_9_bare_5k_5120x1440.png",
        file_silent_1080: "06_se_9_silent_1080p.png",
        audit_params: &[("select_memory", 1.0)],
        mock_params: &[
            ("Curve Mode", "Room-Comp", 0.33),
            ("Step Size", "2 dB", 0.5),
            ("Servo Trim", "0.75", 0.75),
        ],
        silent_check: SilentAuditCheck::Se9Vfd,
        rng_seed: 0x5E90_1981,
    },
    BespokeAuditSpec {
        preset_id: "klark-dn60-rt60",
        label: "Klark Teknik DN60",
        out_dir: "artifacts/klark_dn60_audit",
        file_5k: "01_dn60_faceplate_5k_5120x1440.png",
        file_1080_tune: "02_dn60_faceplate_1080p_with_tune.png",
        file_crop_header: "03_crop_1to1_5k_dn60_xlr_and_nameplate.png",
        file_crop_display: "04_crop_1to1_5k_dn60_leds_and_graticule.png",
        file_bare_5k: "05_dn60_bare_5k_5120x1440.png",
        file_silent_1080: "06_dn60_silent_1080p.png",
        audit_params: &[("res_2db", 0.0), ("a_weighting", 0.0), ("active_memory", -1.0)],
        mock_params: &[
            ("Weighting", "Flat", 0.0),
            ("Scale/Div", "1 dB", 0.0),
            ("Ballistics", "Medium", 0.5),
        ],
        silent_check: SilentAuditCheck::Dn60Led,
        rng_seed: 0xD460_1980,
    },
    BespokeAuditSpec {
        preset_id: "car-pioneer-p99rs",
        label: "Pioneer DEX-P99RS",
        out_dir: "artifacts/pioneer_p99rs_audit",
        file_5k: "01_p99rs_faceplate_5k_5120x1440.png",
        file_1080_tune: "02_p99rs_faceplate_1080p_with_tune.png",
        file_crop_header: "03_crop_1to1_5k_p99rs_knob_and_decals.png",
        file_crop_display: "04_crop_1to1_5k_p99rs_oel_detail.png",
        file_bare_5k: "05_p99rs_bare_5k_5120x1440.png",
        file_silent_1080: "06_p99rs_silent_1080p.png",
        audit_params: &[],
        mock_params: &[
            ("OEL Mode", "RTA + Scope", 0.0),
            ("Crossover", "4-Way", 0.5),
            ("OEL Dim", "100%", 0.0),
        ],
        silent_check: SilentAuditCheck::P99RsOel,
        rng_seed: 0x9985_2010,
    },
    BespokeAuditSpec {
        preset_id: "car-sony-xr-c900",
        label: "Sony Mobile ES XR-C900 + XDP-4000X",
        out_dir: "artifacts/sony_xrc900_audit",
        file_5k: "01_xrc900_faceplate_5k_5120x1440.png",
        file_1080_tune: "02_xrc900_faceplate_1080p_with_tune.png",
        file_crop_header: "03_crop_1to1_5k_xrc900_decals_and_cassette.png",
        file_crop_display: "04_crop_1to1_5k_xrc900_vfd_and_faders.png",
        file_bare_5k: "05_xrc900_bare_5k_5120x1440.png",
        file_silent_1080: "06_xrc900_silent_1080p.png",
        audit_params: &[],
        mock_params: &[
            ("DSP Mode", "FIR RTA + PEQ", 0.0),
            ("Illumination", "Mobile ES Amber", 0.0),
            ("VFD Core", "0.42", 0.42),
        ],
        silent_check: SilentAuditCheck::SonyXrC900Vfd,
        rng_seed: 0xC900_4000,
    },
    BespokeAuditSpec {
        preset_id: "car-alpine-cda9887",
        label: "Alpine CDA-9887 BioLite",
        out_dir: "artifacts/alpine_cda9887_audit",
        file_5k: "01_cda9887_faceplate_5k_5120x1440.png",
        file_1080_tune: "02_cda9887_faceplate_1080p_with_tune.png",
        file_crop_header: "03_crop_1to1_5k_cda9887_chicklets_and_knob.png",
        file_crop_display: "04_crop_1to1_5k_cda9887_biolite_and_cabin.png",
        file_bare_5k: "05_cda9887_bare_5k_5120x1440.png",
        file_silent_1080: "06_cda9887_silent_1080p.png",
        audit_params: &[],
        mock_params: &[
            ("BioLite View", "24-Band + Cabin", 0.0),
            ("Illumination", "Emerald + Blue", 1.0 / 3.0),
            ("OLED Core", "0.45", 0.45),
        ],
        silent_check: SilentAuditCheck::Cda9887BioLite,
        rng_seed: 0xCDA9_8870,
    },
    BespokeAuditSpec {
        preset_id: "car-kenwood-kdc",
        label: "Kenwood eXcelon KDC-X969",
        out_dir: "artifacts/kenwood_kdc_audit",
        file_5k: "01_kdc_faceplate_5k_5120x1440.png",
        file_1080_tune: "02_kdc_faceplate_1080p_with_tune.png",
        file_crop_header: "03_crop_1to1_5k_kdc_decals_and_encoder.png",
        file_crop_display: "04_crop_1to1_5k_kdc_fl_and_softkeys.png",
        file_bare_5k: "05_kdc_bare_5k_5120x1440.png",
        file_silent_1080: "06_kdc_silent_1080p.png",
        audit_params: &[],
        mock_params: &[
            ("FL Mode", "3D Waterfall", 0.0),
            ("Illumination", "eXcelon Crimson", 0.0),
            ("FL Core", "0.45", 0.45),
        ],
        silent_check: SilentAuditCheck::KenwoodKdcFl,
        rng_seed: 0xEDC9_6900,
    },
];

fn pump_audit_audio(
    renderer: &mut SonoraRenderer,
    dummy_view: &wgpu::TextureView,
    w: u32,
    h: u32,
    cam: &TripodOrbitCamera,
    rng_seed: u32,
    silent_case: bool,
) -> AudioFrameSnapshot {
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut stereo_buf = vec![[0.0_f32; 2]; 800];
    let silence_buf = vec![[0.0_f32; 2]; 800];
    let mut snap = rx.read().clone();

    let freqs: [f32; 16] = [
        31.5, 50.0, 80.0, 125.0, 200.0, 315.0, 500.0, 800.0, 1250.0, 2000.0, 3150.0, 5000.0,
        8000.0, 10000.0, 12500.0, 16000.0,
    ];
    let mut phase_idx = 0usize;
    let mut rng_state = rng_seed;
    let mut lp_l = 0.0_f32;
    let mut lp_r = 0.0_f32;
    let tau = std::f32::consts::TAU;

    for frame_i in 0..34usize {
        let env = if frame_i < 16 {
            0.94_f32
        } else if frame_i < 24 {
            0.72_f32
        } else {
            0.58_f32
        };
        for f in &mut stereo_buf {
            let t = phase_idx as f32 / SAMPLE_RATE as f32;
            rng_state = rng_state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let n_raw = ((rng_state >> 8) as f32 / 16_777_216.0) * 2.0 - 1.0;
            lp_l += 0.14 * (n_raw - lp_l);
            lp_r += 0.14 * (-n_raw * 0.90 - lp_r);
            let mut l = lp_l * 0.06;
            let mut r = lp_r * 0.06;
            for (bi, &fq) in freqs.iter().enumerate() {
                let amp = (0.14 - bi as f32 * 0.0045).max(0.032)
                    * (0.76 + 0.24 * (bi as f32 * 0.87 + frame_i as f32 * 0.23).sin());
                let ph = tau * fq * t;
                l += ph.sin() * amp;
                r += (ph + 0.35).sin() * amp * (0.90 + 0.10 * (bi as f32 * 0.6).cos());
            }
            f[0] = (l * env).clamp(-0.98, 0.98);
            f[1] = (r * env).clamp(-0.98, 0.98);
            phase_idx += 1;
        }
        analyzer.process_stereo_frames(&stereo_buf);
        snap = rx.read().clone();
        let _ = renderer.render_to_view(dummy_view, w, h, cam, &snap, |_, _, _, _, _, _| {});
    }

    if silent_case {
        for _ in 0..95 {
            analyzer.process_stereo_frames(&silence_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(dummy_view, w, h, cam, &snap, |_, _, _, _, _, _| {});
        }
    }
    snap
}

fn verify_silent_cutout_pixels(
    spec: &BespokeAuditSpec,
    rgba_silent: &[u8],
    w: u32,
    h: u32,
    cutout_rect: [f32; 4],
) -> Result<usize, String> {
    let vw = cutout_rect[2].round() as u32;
    let vh = cutout_rect[3].round() as u32;
    let vx0 = cutout_rect[0].round() as usize;
    let vy0 = cutout_rect[1].round() as usize;
    let ws = w as usize;
    let mut bad = 0usize;

    match spec.silent_check {
        SilentAuditCheck::SnapshotOnly => return Ok(0),
        SilentAuditCheck::TaE2000Vfd => {
            let gy0 = (vy0 + vh as usize / 6).min(h as usize);
            let gy1 = (vy0 + vh as usize * 5 / 6).min(h as usize);
            let gx0 = (vx0 + vw as usize / 8).min(ws);
            let gx1 = (vx0 + vw as usize * 7 / 8).min(ws);
            for y in gy0..gy1 {
                for x in gx0..gx1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if g > 165 && b > 140 && g > r.saturating_add(55) {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::Seq711Vfd => {
            let gv = sonora_render::displays::vfd_seq_711::VfdSeq711Geometry::compute(vw, vh, false);
            let gy0 = vy0 + gv.grid_y0 as usize;
            let gy1 = (gy0 + gv.grid_h as usize).min(h as usize);
            for &(gx_rel, gw_rel) in &[(gv.left_grid_x0, gv.left_grid_w), (gv.right_grid_x0, gv.right_grid_w)] {
                let x0 = vx0 + gx_rel as usize;
                let x1 = (x0 + gw_rel as usize).min(ws);
                for y in gy0..gy1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (g > 140 && b > 150 && g > r.saturating_add(30))
                            || (r > 200 && g > 215 && b > 225)
                        {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::Sh8066Vfd => {
            let gv = sonora_render::displays::vfd_sh_8066::VfdSh8066Geometry::compute(vw, vh, false);
            let gy0 = vy0 + gv.grid_y0 as usize;
            let gy1 = (gy0 + gv.grid_h as usize).min(h as usize);
            for &(gx_rel, gw_rel) in &[(gv.grid_x0, gv.grid_w), (gv.full_x0, gv.full_w)] {
                let x0 = vx0 + gx_rel as usize;
                let x1 = (x0 + gw_rel as usize).min(ws);
                for y in gy0..gy1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if g > 140 && b > 125 && g > r.saturating_add(45) {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::Se9Vfd => {
            let gv = sonora_render::displays::vfd_se_9::VfdSe9Geometry::compute(vw, vh, false);
            let gy0 = vy0 + gv.grid_y0 as usize;
            let gy1 = (gy0 + gv.grid_h as usize).min(h as usize);
            for &(gx_rel, gw_rel) in &[(gv.grid_x0, gv.grid_w), (gv.level_x0, gv.level_w)] {
                let x0 = vx0 + gx_rel as usize;
                let x1 = (x0 + gw_rel as usize).min(ws);
                for y in gy0..gy1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (b > 145 && g > 130 && b > r.saturating_add(45))
                            || (r > 220 && g > 235 && b > 240)
                        {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::Dn60Led => {
            let gl = sonora_render::displays::led_klark_dn60::LedKlarkDn60Geometry::compute(vw, vh, false);
            let gy0 = vy0 + gl.grid_y0 as usize;
            let gy1 = (gy0 + gl.grid_h as usize).min(h as usize);
            for &(gx_rel, gw_rel) in &[(gl.grid_x0, gl.grid_w), (gl.overall_x0, gl.overall_w)] {
                let x0 = vx0 + gx_rel as usize;
                let x1 = (x0 + gw_rel as usize).min(ws);
                for y in gy0..gy1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if r > 120 && r > g.saturating_add(45) && r > b.saturating_add(45) {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::P99RsOel => {
            let go = sonora_render::displays::oel_pioneer_p99rs::OelPioneerP99RsGeometry::compute(vw, vh, false);
            let gy0 = vy0 + go.plot_y0 as usize + 1;
            let gy1 = (vy0 + go.plot_y0 as usize + go.plot_h as usize - 1).min(h as usize);
            let gx0 = vx0 + go.plot_x0 as usize;
            let gx1 = (gx0 + go.plot_w as usize).min(ws);
            for y in gy0..gy1 {
                for x in gx0..gx1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if (r > 175 && g > 185 && b > 195)
                        || (b > 170 && b > r.saturating_add(40) && g > 110)
                    {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::SonyXrC900Vfd => {
            let gv = sonora_render::displays::vfd_sony_xrc900::VfdSonyXrC900Geometry::compute(vw, vh, false);
            let gy0 = (vy0 + gv.plot_y0.round() as usize + 1).min(h as usize);
            let gy1 = (vy0 + (gv.plot_y0 + gv.plot_h).round() as usize).saturating_sub(1).min(h as usize);
            let gx0 = (vx0 + gv.plot_x0.round() as usize).min(ws);
            let gx1 = (vx0 + (gv.plot_x0 + gv.plot_w).round() as usize).min(ws);
            let eq0_y = vy0 + (gv.plot_y0 + gv.plot_h * 0.5).round() as usize;
            for y in gy0..gy1 {
                // Exclude +/-4 px stationary 0.0 dB flat EQ reference centerline and diamonds.
                if y.abs_diff(eq0_y) <= 4 {
                    continue;
                }
                for x in gx0..gx1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if (g > 150 && b > 155 && g > r.saturating_add(45))
                        || (r > 180 && g > 100 && b < 90)
                        || (r > 190 && g < 110 && b < 110)
                    {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::Cda9887BioLite => {
            let gs = sonora_render::displays::biolite_alpine_cda9887::BioliteAlpineCda9887Geometry::compute(vw, vh, false);
            let gy0 = vy0 + gs.plot_y0 as usize + 1;
            let gy1 = (vy0 + gs.plot_y0 as usize + gs.plot_h as usize - 1).min(h as usize);
            let gx0 = vx0 + gs.rta_x0_mode0 as usize;
            let gx1 = (gx0 + gs.rta_w_mode0 as usize).min(ws);
            for y in gy0..gy1 {
                for x in gx0..gx1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if r > 185 && g > 198 && b > 208 {
                        bad += 1;
                    }
                }
            }
            let cab_x0 = vx0 as f32 + gs.cabin_x0 as f32;
            let cab_w = gs.cabin_w as f32;
            let cab_cx = cab_x0 + cab_w * 0.5;
            let cab_cy = vy0 as f32 + gs.plot_y0 as f32 + gs.plot_h as f32 * 0.49;
            let cw_car = (cab_w * 0.58).min(gs.plot_h as f32 * 0.64);
            let ch_car = (gs.plot_h as f32 * 0.80).min(cab_w * 0.82);
            let listen_x = cab_cx - cw_car * 0.20;
            let listen_y = cab_cy - ch_car * 0.08;
            for y in gy0..gy1 {
                for x in (cab_x0.round() as usize)..((cab_x0 + cab_w).round() as usize).min(ws) {
                    if ((x as f32 - listen_x).abs() < cw_car * 0.11)
                        && ((y as f32 - listen_y).abs() < cw_car * 0.11)
                    {
                        continue;
                    }
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if g > 140 && g > r.saturating_add(55) && g > b.saturating_add(25) {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::KenwoodKdcFl => {
            let gk = sonora_render::displays::vfd_kenwood_kdc::VfdKenwoodKdcGeometry::compute(vw, vh, false);
            let regions = [
                (gk.sub_x0, gk.sub_y0, gk.sub_w, gk.sub_h),
                (gk.plot_x0, gk.plot_y0, gk.plot_w, gk.plot_h),
            ];
            for (rx, ry, rw, rh) in regions {
                let x0 = (vx0 + rx.round() as usize + 1).min(ws);
                let x1 = (vx0 + (rx + rw).round() as usize).saturating_sub(1).min(ws);
                let y0 = (vy0 + ry.round() as usize + 1).min(h as usize);
                let y1 = (vy0 + (ry + rh).round() as usize).saturating_sub(1).min(h as usize);
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (g > 150 && b > 165 && g > r.saturating_add(45))
                            || (g > 165 && g > r.saturating_add(55))
                            || (r > 185 && g > 130 && b < 100)
                            || (r > 190 && g < 110 && b < 110)
                        {
                            bad += 1;
                        }
                    }
                }
            }
        }
    }

    if bad > 0 {
        return Err(format!(
            "{} silent audit: found {bad} lit display pixels (expected 0)",
            spec.preset_id
        ));
    }
    Ok(bad)
}

fn render_bespoke_case(
    renderer: &mut SonoraRenderer,
    ui: &mut StudioUiOverlay,
    spec: &BespokeAuditSpec,
    preset_idx: usize,
    w: u32,
    h: u32,
    dpi: f32,
    mode: PresentationMode,
    show_dock: bool,
    tune_open: bool,
    silent_case: bool,
) -> Result<(Vec<u8>, FrameTelemetry, [f32; 4], [f32; 4], (u32, u32)), String> {
    let preset = &PRESET_CATALOG[preset_idx];
    let eff_mode = preset.effective_presentation_mode(mode);
    let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
    let (warm_w, warm_h) = (w.min(640), h.min(360));
    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("audit_bespoke_warmup_target"),
        size: wgpu::Extent3d {
            width: warm_w,
            height: warm_h,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.unload_preset();
    renderer.presentation_mode = eff_mode;
    let bar_op = if show_dock { 1.0 } else { 0.0 };
    let top_inset = dock_faceplate_offset_px(dpi, bar_op);
    renderer.top_bar_inset_px = top_inset;
    renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
    renderer.hovered_fp_knob = -1;
    renderer.hovered_fp_btn = -1;
    renderer.set_backdrop_blur_active(show_dock || tune_open);
    renderer.load_preset(preset)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        for &(k, v) in spec.audit_params {
            fp.configure_audit_param(k, v);
        }
    }

    let snap = pump_audit_audio(renderer, &dummy_view, warm_w, warm_h, &cam, spec.rng_seed, silent_case);
    if silent_case {
        let max_res = max_snapshot_silence_residue(&snap);
        if max_res >= 1.0e-4 {
            return Err(format!(
                "{} silent audit: snapshot residue {max_res:.3e} >= 1e-4",
                spec.preset_id
            ));
        }
    }

    let ui_state = StudioUiState {
        preset_id: preset.id.into(),
        preset_index: preset_idx,
        preset_title: preset.title.into(),
        preset_realm: preset.realm,
        presentation_mode: eff_mode,
        has_physical_faceplate: preset.has_physical_faceplate,
        has_bespoke_faceplate: preset.has_bespoke_faceplate,
        top_bar_pinned: show_dock,
        dpi_scale: dpi,
        audio_device_label: "System Audio (Windows Default Output)".into(),
        audio_sources: vec![
            "System Audio (Windows Default Output)".to_string(),
            "[Loopback] Speakers (Realtek Audio)".to_string(),
        ],
        audio_active_source_idx: 0,
        audio_live_dbfs: if silent_case {
            -120.0
        } else {
            snap.true_peak_dbfs.clamp(-96.0, 6.0)
        },
        audio_live_level_01: if silent_case {
            0.0
        } else {
            ((snap.true_peak_dbfs + 60.0) / 60.0).clamp(0.0, 1.0)
        },
        audio_stream_active: !silent_case,
        test_signal_mode: if silent_case {
            TestSignalMode::Off
        } else {
            TestSignalMode::MusicPulse
        },
        input_gain_db: 0.0,
        bar_opacity: bar_op,
        tuning_open: tune_open,
        tuning_params: spec
            .mock_params
            .iter()
            .map(|(l, v, n)| (l.to_string(), v.to_string(), *n))
            .collect(),
        dsp_bypass: true,
        ..StudioUiState::default()
    };

    let (rgba, tel) = renderer.render_offscreen_rgba_with_backdrop(
        w,
        h,
        &cam,
        &snap,
        |dev, queue, enc, target, backdrop, tw, th| {
            if show_dock || tune_open {
                ui.render_with_backdrop(dev, queue, enc, target, backdrop, tw, th, &ui_state, &snap);
            }
        },
    )?;

    let (deck_rect, cutout_rect, silk_dims) = renderer
        .active_faceplate
        .as_ref()
        .map(|fp| {
            (
                fp.deck_rect(w, h, top_inset, eff_mode),
                fp.display_cutout_rect(w, h, top_inset),
                fp.silk_dimensions(),
            )
        })
        .unwrap_or(([0.0; 4], [0.0; 4], (0, 0)));
    Ok((rgba, tel, deck_rect, cutout_rect, silk_dims))
}

pub fn render_bespoke_unit_audit_with_renderer(
    renderer: &mut SonoraRenderer,
    ui: &mut StudioUiOverlay,
    spec: &BespokeAuditSpec,
) -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new(spec.out_dir);
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create_dir_all {}: {e}", out_dir.display()))?;
    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == spec.preset_id)
        .ok_or_else(|| format!("missing {} in PRESET_CATALOG", spec.preset_id))?;

    // 1. 5120x1440 Faceplate
    let (rgba_5k, tel_5k, deck_5k, disp_5k, silk_5k) = render_bespoke_case(
        renderer,
        ui,
        spec,
        preset_idx,
        5120,
        1440,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        false,
    )?;
    let exp_silk = (deck_5k[2].round() as u32, deck_5k[3].round() as u32);
    if silk_5k != exp_silk {
        return Err(format!(
            "{} 5K silkscreen mismatch: got {silk_5k:?}, expected {exp_silk:?}",
            spec.preset_id
        ));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "{} 5K resident VRAM {} > {}",
            spec.preset_id, tel_5k.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_5k), 5120, 1440, &rgba_5k)?;

    // 2. 1:1 5K crops (header/decals + display detail)
    let crop_w = 1000u32;
    let crop_h = 560u32;
    let hdr_x = (deck_5k[0].round() as i32).clamp(0, (5120 - crop_w) as i32) as u32;
    let hdr_y = (deck_5k[1].round() as i32).clamp(0, (1440 - crop_h) as i32) as u32;
    let mut crop_hdr = vec![0u8; (crop_w * crop_h * 4) as usize];
    copy_crop_1to1(
        &rgba_5k,
        5120,
        1440,
        hdr_x,
        hdr_y,
        crop_w,
        crop_h,
        &mut crop_hdr,
        crop_w,
        crop_h,
        0,
        0,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_crop_header), crop_w, crop_h, &crop_hdr)?;

    let dc_cx = disp_5k[0] + disp_5k[2] * 0.5;
    let dc_cy = disp_5k[1] + disp_5k[3] * 0.5;
    let disp_x = ((dc_cx - crop_w as f32 * 0.5).round() as i32).clamp(0, (5120 - crop_w) as i32) as u32;
    let disp_y = ((dc_cy - crop_h as f32 * 0.5).round() as i32).clamp(0, (1440 - crop_h) as i32) as u32;
    let mut crop_disp = vec![0u8; (crop_w * crop_h * 4) as usize];
    copy_crop_1to1(
        &rgba_5k,
        5120,
        1440,
        disp_x,
        disp_y,
        crop_w,
        crop_h,
        &mut crop_disp,
        crop_w,
        crop_h,
        0,
        0,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_crop_display), crop_w, crop_h, &crop_disp)?;

    // 3. 1920x1080 Faceplate + Tune popover
    let (rgba_1080, _tel_1080, _, _, _) = render_bespoke_case(
        renderer,
        ui,
        spec,
        preset_idx,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        true,
        false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_1080_tune), 1920, 1080, &rgba_1080)?;

    // 4. 5120x1440 BareSpectrum
    let (rgba_bare, tel_bare, _, _, silk_bare) = render_bespoke_case(
        renderer,
        ui,
        spec,
        preset_idx,
        5120,
        1440,
        1.0,
        PresentationMode::BareSpectrum,
        true,
        false,
        false,
    )?;
    if tel_bare.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "{} 5K bare resident VRAM {} > {}",
            spec.preset_id, tel_bare.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_bare_5k), 5120, 1440, &rgba_bare)?;

    // 5. 1920x1080 Silent Zero-Stop
    let (rgba_silent, _tel_silent, _, disp_silent, _) = render_bespoke_case(
        renderer,
        ui,
        spec,
        preset_idx,
        1920,
        1080,
        1.0,
        PresentationMode::FrontFaceplate2D,
        true,
        false,
        true,
    )?;
    let silent_px = verify_silent_cutout_pixels(spec, &rgba_silent, 1920, 1080, disp_silent)?;
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_silent_1080), 1920, 1080, &rgba_silent)?;

    println!(
        "[PASS] {} ({}) | 5K silk={silk_5k:?} bare_silk={silk_bare:?} active_vram={:.2}/{:.1}MB total_vram={:.1}/{:.1}MB silent_px={silent_px} ({:.2}s)",
        spec.label,
        spec.preset_id,
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        MAX_PRESET_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        t0.elapsed().as_secs_f64(),
    );
    Ok(())
}

pub(super) fn run_single_spec(preset_id: &str) -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS
        .iter()
        .find(|s| s.preset_id == preset_id)
        .ok_or_else(|| format!("missing BespokeAuditSpec for {preset_id}"))?;
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)
}

pub fn render_all_bespoke_units_audit() -> Result<(), String> {
    let t0 = Instant::now();
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);
    if renderer.device.limits().max_texture_dimension_2d < 8192 {
        return Err("device max_texture_dimension_2d < 8192".into());
    }
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());
    for spec in BESPOKE_AUDIT_SPECS {
        render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    }
    println!(
        "[PASS] All {} bespoke 2.5D hardware unit 5K audits completed in {:.2}s",
        BESPOKE_AUDIT_SPECS.len(),
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}

pub(super) fn render_kenwood_kdc_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS
        .iter()
        .find(|s| s.preset_id == "car-kenwood-kdc")
        .ok_or_else(|| "missing BespokeAuditSpec for car-kenwood-kdc".to_string())?;
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;

    let preset_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "car-kenwood-kdc")
        .ok_or_else(|| "missing car-kenwood-kdc in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);
    let variants: [(&str, &[(&str, f32)]); 4] = [
        ("07_kdc_mode1_g_analyzer.png", &[("disp_mode", 1.0), ("bms_boost_step", 1.0)]),
        ("08_kdc_mode2_prism_skyline.png", &[("disp_mode", 2.0), ("srs_wow_mode", 1.0)]),
        ("09_kdc_mode3_sys_qex_es_xover.png", &[("disp_mode", 3.0), ("sys_q_preset", 4.0), ("srs_wow_mode", 2.0), ("bms_boost_step", 2.0), ("es_xover_mode", 1.0)]),
        ("10_kdc_emerald_illum.png", &[("disp_mode", 0.0), ("illum_mode", 1.0), ("sys_q_preset", 1.0), ("srs_wow_mode", 1.0), ("att_active", 1.0)]),
    ];
    for (fname, params) in variants {
        let mut s_copy = *spec;
        s_copy.audit_params = params;
        let (rgba, _, _, _, _) = render_bespoke_case(
            &mut renderer, &mut ui, &s_copy, preset_idx, 1920, 1080, 1.0,
            PresentationMode::FrontFaceplate2D, true, false, false,
        )?;
        SonoraRenderer::save_rgba_png(&out_dir.join(fname), 1920, 1080, &rgba)?;
        println!("[PASS] Showcase render {}/{fname}", spec.out_dir);
    }
    Ok(())
}
