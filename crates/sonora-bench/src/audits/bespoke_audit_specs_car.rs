use super::bespoke_audit_specs::{BespokeAuditSpec, SilentAuditCheck};

pub const CAR_PIONEER_P99RS_SPEC: BespokeAuditSpec = BespokeAuditSpec {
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
};

pub const CAR_SONY_XR_C900_SPEC: BespokeAuditSpec = BespokeAuditSpec {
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
};

pub const CAR_ALPINE_CDA9887_SPEC: BespokeAuditSpec = BespokeAuditSpec {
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
};

pub const CAR_SONY_XE744_SPEC: BespokeAuditSpec = BespokeAuditSpec {
    preset_id: "car-sony-xe744",
    label: "1993 Sony XE-744",
    out_dir: "artifacts/xe744_audit",
    file_5k: "01_xe744_faceplate_5k_5120x1440.png",
    file_1080_tune: "02_xe744_faceplate_1080p_with_tune.png",
    file_crop_header: "03_crop_1to1_5k_xe744_decals_and_left_keys.png",
    file_crop_display: "04_crop_1to1_5k_xe744_vfd_and_rocker.png",
    file_bare_5k: "05_xe744_bare_5k_5120x1440.png",
    file_silent_1080: "06_xe744_silent_1080p.png",
    audit_params: &[
        ("disp_pattern", 0.0),
        ("sub_lpf", 1.0),
        ("illum_dimmer", 0.92),
        ("preset_idx", 0.0),
        ("sub_level", 0.78),
    ],
    mock_params: &[
        ("Display Pattern", "BAR + PEAK HOLD", 0.0),
        ("Subwoofer LPF", "70 Hz (-18 dB/oct)", 1.0 / 3.0),
        ("Amber / VFD Dimmer", "0.92", 0.89),
    ],
    silent_check: SilentAuditCheck::CarSonyXe744Vfd,
    rng_seed: 0x7440_1993,
};

pub const CAR_SONY_XE90MK2_SPEC: BespokeAuditSpec = BespokeAuditSpec {
    preset_id: "car-sony-xe90mk2",
    label: "Sony XE-90MkII 9-Fader EQ",
    out_dir: "artifacts/xe90mk2_audit",
    file_5k: "01_xe90mk2_faceplate_5k_5120x1440.png",
    file_1080_tune: "02_xe90mk2_faceplate_1080p_with_tune.png",
    file_crop_header: "03_crop_1to1_5k_xe90mk2_decals_and_switches.png",
    file_crop_display: "04_crop_1to1_5k_xe90mk2_vfd_and_faders.png",
    file_bare_5k: "05_xe90mk2_bare_5k_5120x1440.png",
    file_silent_1080: "06_xe90mk2_silent_1080p.png",
    audit_params: &[
        ("eq_contour", 1.0),
        ("sub_xover", 1.0),
        ("amber_dimmer", 0.92),
        ("eq_enabled", 1.0),
        ("peak_hold_on", 1.0),
        ("sub_level", 0.75),
    ],
    mock_params: &[
        ("EQ Contour", "Cruiser Loudness", 0.25),
        ("Sub Crossover", "80 Hz (-12 dB/oct)", 0.50),
        ("Amber / VFD Dimmer", "0.92", 0.89),
    ],
    silent_check: SilentAuditCheck::CarSonyXe90Mk2Vfd,
    rng_seed: 0x9002_1991,
};

pub const CAR_ALPINE_3331_SPEC: BespokeAuditSpec = BespokeAuditSpec {
    preset_id: "car-alpine-3331",
    label: "1991 Alpine 3331 11-Band EQ",
    out_dir: "artifacts/alpine_3331_audit",
    file_5k: "01_alpine_3331_faceplate_5k_5120x1440.png",
    file_1080_tune: "02_alpine_3331_faceplate_1080p_with_tune.png",
    file_crop_header: "03_crop_1to1_5k_alpine_3331_decals_and_left_keys.png",
    file_crop_display: "04_crop_1to1_5k_alpine_3331_vfd_and_chiclets.png",
    file_bare_5k: "05_alpine_3331_bare_5k_5120x1440.png",
    file_silent_1080: "06_alpine_3331_silent_1080p.png",
    audit_params: &[
        ("disp_mode", 0.0),
        ("sub_phase_lpf", 1.0),
        ("emerald_dimmer", 0.92),
        ("eq_defeat", 0.0),
        ("preset_idx", 0.0),
        ("sub_level", 0.78),
    ],
    mock_params: &[
        ("Display Mode", "11-BAND RTA + PEAK", 0.0),
        ("Sub Phase / LPF", "80 Hz / 0\u{00b0} NORM", 1.0 / 3.0),
        ("Emerald / VFD Dimmer", "0.92", 0.89),
    ],
    silent_check: SilentAuditCheck::CarAlpine3331Vfd,
    rng_seed: 0x3331_1991,
};

pub const CAR_ALPINE_7909_SPEC: BespokeAuditSpec = BespokeAuditSpec {
    preset_id: "car-alpine-7909",
    label: "1990 Alpine Juba 7909J + 3347 Stack",
    out_dir: "artifacts/alpine_7909_audit",
    file_5k: "01_a7909_faceplate_5k_5120x1440.png",
    file_1080_tune: "02_a7909_faceplate_1080p_with_tune.png",
    file_crop_header: "03_crop_1to1_5k_a7909_7909j_chiclets_and_vfd.png",
    file_crop_display: "04_crop_1to1_5k_a7909_3347_sfc_vfd.png",
    file_bare_5k: "05_a7909_bare_5k_5120x1440.png",
    file_silent_1080: "06_a7909_silent_1080p.png",
    audit_params: &[
        ("a7909_sfc_venue", 1.0),
        ("a7909_disp_mode", 0.0),
        ("a7909_blackout_dim", 1.00),
    ],
    mock_params: &[
        ("3347 S.F.C. Sound Field", "CONCERT HALL", 0.25),
        ("3347 Analyzer Mode", "11-BAND RTA + S.F.C. SPLINE", 0.0),
        ("Juba VFD Luminance", "1.00 x", 0.5625),
    ],
    silent_check: SilentAuditCheck::CarAlpine7909Vfd,
    rng_seed: 0x7909_3347,
};

pub const CAR_PIONEER_CARROZZERIA_SPEC: BespokeAuditSpec = BespokeAuditSpec {
    preset_id: "car-pioneer-carrozzeria",
    label: "2001 Carrozzeria FH-P999MDR",
    out_dir: "artifacts/carrozzeria_fhp999_audit",
    file_5k: "01_fhp999_faceplate_5k_5120x1440.png",
    file_1080_tune: "02_fhp999_faceplate_1080p_with_tune.png",
    file_crop_header: "03_crop_1to1_5k_fhp999_brow_and_decals.png",
    file_crop_display: "04_crop_1to1_5k_fhp999_theater_vfd_and_floor.png",
    file_bare_5k: "05_fhp999_bare_5k_5120x1440.png",
    file_silent_1080: "06_fhp999_silent_1080p.png",
    audit_params: &[
        ("theater_mode", 0.0),
        ("sfc_mode", 0.0),
        ("oel_dimmer", 1.00),
        ("preset_idx", 0.0),
    ],
    mock_params: &[
        ("ENT Theater Mode", "3D Stage Reflection", 0.0),
        ("SFC Sound Field", "STUDIO", 0.0),
        ("OEL Luminance", "1.00 x", 0.5625),
    ],
    silent_check: SilentAuditCheck::CarPioneerCarrozzeriaVfd,
    rng_seed: 0x999D_2001,
};

pub const CAR_PIONEER_P8600_SPEC: BespokeAuditSpec = BespokeAuditSpec {
    preset_id: "car-pioneer-oel",
    label: "2004 Pioneer Premier DEH-P8600MP",
    out_dir: "artifacts/pioneer_p8600_audit",
    file_5k: "01_p8600_faceplate_5k_5120x1440.png",
    file_1080_tune: "02_p8600_faceplate_1080p_with_tune.png",
    file_crop_header: "03_crop_1to1_5k_p8600_knob_and_brow_decals.png",
    file_crop_display: "04_crop_1to1_5k_p8600_oel_detail.png",
    file_bare_5k: "05_p8600_bare_5k_5120x1440.png",
    file_silent_1080: "06_p8600_silent_1080p.png",
    audit_params: &[
        ("oel_mode", 0.0),
        ("easy_eq", 0.0),
        ("oel_brightness", 1.00),
        ("preset_idx", 0.0),
    ],
    mock_params: &[
        ("ENT OEL Display Mode", "3D HORIZON + 16-BAND RTA", 0.0),
        ("Easy-EQ / BBE Curve", "SUPER BASS", 0.0),
        ("OEL Brightness", "1.00 x", 0.5625),
    ],
    silent_check: SilentAuditCheck::CarPioneerP8600Oel,
    rng_seed: 0x8600_2004,
};

pub const CAR_SONY_BLACKPANEL_SPEC: BespokeAuditSpec = BespokeAuditSpec {
    preset_id: "car-sony-blackpanel",
    label: "2000 Sony CDX-M600 Active Black Panel",
    out_dir: "artifacts/sony_blackpanel_audit",
    file_5k: "01_m600_faceplate_5k_5120x1440.png",
    file_1080_tune: "02_m600_faceplate_1080p_with_tune.png",
    file_crop_header: "03_crop_1to1_5k_m600_cross_nav_and_ir.png",
    file_crop_display: "04_crop_1to1_5k_m600_abp_fl_detail.png",
    file_bare_5k: "05_m600_bare_5k_5120x1440.png",
    file_silent_1080: "06_m600_silent_1080p.png",
    audit_params: &[
        ("abp_pattern", 0.0),
        ("dbass_level", 2.0),
        ("dso_stage", 2.0),
        ("fl_brightness", 1.00),
    ],
    mock_params: &[
        ("ABP Spectrum Pattern", "3D ISOMETRIC FL & DSO", 0.0),
        ("D-BASS Auto-Level", "D-BASS 2", 2.0 / 3.0),
        ("DSO Soundstage Lift", "DSO 2", 2.0 / 3.0),
    ],
    silent_check: SilentAuditCheck::CarSonyBlackPanelFl,
    rng_seed: 0x600A_2000,
};

pub const CAR_KENWOOD_KDC_SPEC: BespokeAuditSpec = BespokeAuditSpec {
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
};
