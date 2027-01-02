const COHORT_A_SHADERS: [(&str, &str); 23] = [
    ("vfd_str_d2020.wgsl", include_str!("../shaders/vfd_str_d2020.wgsl")),
    ("minimeters_compute.wgsl", include_str!("../shaders/minimeters_compute.wgsl")),
    ("sanctuary.wgsl", include_str!("../shaders/sanctuary.wgsl")),
    ("sanctuary_motes_cs.wgsl", include_str!("../shaders/sanctuary_motes_cs.wgsl")),
    ("vfd_ta_e1000.wgsl", include_str!("../shaders/vfd_ta_e1000.wgsl")),
    ("vfd_ta_e2000.wgsl", include_str!("../shaders/vfd_ta_e2000.wgsl")),
    ("vfd_str_d1011s.wgsl", include_str!("../shaders/vfd_str_d1011s.wgsl")),
    ("vfd_str_av850.wgsl", include_str!("../shaders/vfd_str_av850.wgsl")),
    ("vfd_seq_333.wgsl", include_str!("../shaders/vfd_seq_333.wgsl")),
    ("vfd_seq_711.wgsl", include_str!("../shaders/vfd_seq_711.wgsl")),
    ("vfd_seq_411.wgsl", include_str!("../shaders/vfd_seq_411.wgsl")),
    ("vfd_mhc_99es.wgsl", include_str!("../shaders/vfd_mhc_99es.wgsl")),
    ("vfd_technics_ge90.wgsl", include_str!("../shaders/vfd_technics_ge90.wgsl")),
    ("vfd_car_sony_xe744.wgsl", include_str!("../shaders/vfd_car_sony_xe744.wgsl")),
    ("vfd_car_sony_xe90mk2.wgsl", include_str!("../shaders/vfd_car_sony_xe90mk2.wgsl")),
    ("vfd_car_alpine_3331.wgsl", include_str!("../shaders/vfd_car_alpine_3331.wgsl")),
    ("vfd_car_pioneer_carrozzeria.wgsl", include_str!("../shaders/vfd_car_pioneer_carrozzeria.wgsl")),
    ("oel_car_pioneer_p8600.wgsl", include_str!("../shaders/oel_car_pioneer_p8600.wgsl")),
    ("oel_car_pioneer_p99rs.wgsl", include_str!("../shaders/oel_car_pioneer_p99rs.wgsl")),
    ("vfd_car_sony_blackpanel.wgsl", include_str!("../shaders/vfd_car_sony_blackpanel.wgsl")),
    ("vfd_car_sony_xr_c900.wgsl", include_str!("../shaders/vfd_car_sony_xr_c900.wgsl")),
    ("vfd_car_alpine_7909.wgsl", include_str!("../shaders/vfd_car_alpine_7909.wgsl")),
    ("vfd_car_sony_cdx_m8800.wgsl", include_str!("../shaders/vfd_car_sony_cdx_m8800.wgsl")),
];

const COHORT_B_SHADERS: [(&str, &str); 20] = [
    ("oled_car_sony_xav9500es.wgsl", include_str!("../shaders/oled_car_sony_xav9500es.wgsl")),
    ("vfd_car_sony_xe8mk2.wgsl", include_str!("../shaders/vfd_car_sony_xe8mk2.wgsl")),
    ("vfd_car_sony_xplod_m630.wgsl", include_str!("../shaders/vfd_car_sony_xplod_m630.wgsl")),
    ("vfd_car_alpine_cda7930.wgsl", include_str!("../shaders/vfd_car_alpine_cda7930.wgsl")),
    ("oel_car_pioneer_deh_p9400mp.wgsl", include_str!("../shaders/oel_car_pioneer_deh_p9400mp.wgsl")),
    ("pict_car_jvc_kameleon.wgsl", include_str!("../shaders/pict_car_jvc_kameleon.wgsl")),
    ("fl_car_kenwood_kdc_x969.wgsl", include_str!("../shaders/fl_car_kenwood_kdc_x969.wgsl")),
    ("vfd_car_eclipse_cd8455.wgsl", include_str!("../shaders/vfd_car_eclipse_cd8455.wgsl")),
    ("led_car_audiocontrol_eqs.wgsl", include_str!("../shaders/led_car_audiocontrol_eqs.wgsl")),
    ("vfd_car_jdm_tower.wgsl", include_str!("../shaders/vfd_car_jdm_tower.wgsl")),
    ("tft_auto8_r34mfd.wgsl", include_str!("../shaders/tft_auto8_r34mfd.wgsl")),
    ("vfd_cin3d_wangan_cockpit.wgsl", include_str!("../shaders/vfd_cin3d_wangan_cockpit.wgsl")),
    ("wangan.wgsl", include_str!("../shaders/wangan.wgsl")),
    ("dpx_tektronix_rsa5126b.wgsl", include_str!("../shaders/dpx_tektronix_rsa5126b.wgsl")),
    ("rgb_pioneer_club_deck.wgsl", include_str!("../shaders/rgb_pioneer_club_deck.wgsl")),
    ("sdr_panadapter_waterfall.wgsl", include_str!("../shaders/sdr_panadapter_waterfall.wgsl")),
    ("optic_harmonic_spiral.wgsl", include_str!("../shaders/optic_harmonic_spiral.wgsl")),
    ("mastering_tonal_balance.wgsl", include_str!("../shaders/mastering_tonal_balance.wgsl")),
    ("mastering_multiband_correlometer.wgsl", include_str!("../shaders/mastering_multiband_correlometer.wgsl")),
    ("harmonic_euler_tonnetz.wgsl", include_str!("../shaders/harmonic_euler_tonnetz.wgsl")),
];

const WAVE20_SHADERS: [(&str, &str); 4] = [
    ("fluid_matrix_rta.wgsl", include_str!("../shaders/fluid_matrix_rta.wgsl")),
    ("kinetic_flipdot_rta.wgsl", include_str!("../shaders/kinetic_flipdot_rta.wgsl")),
    ("phys_ultrasonic_levitator.wgsl", include_str!("../shaders/phys_ultrasonic_levitator.wgsl")),
    ("optics_fiber_magiceye.wgsl", include_str!("../shaders/optics_fiber_magiceye.wgsl")),
];

const WAVE21_SHADERS: [(&str, &str); 6] = [
    ("voxel_pulse_void.wgsl", include_str!("../shaders/voxel_pulse_void.wgsl")),
    ("voxel_noir_shadowbox.wgsl", include_str!("../shaders/voxel_noir_shadowbox.wgsl")),
    ("voxel_horizon_mirror.wgsl", include_str!("../shaders/voxel_horizon_mirror.wgsl")),
    ("voxel_crystal_strata.wgsl", include_str!("../shaders/voxel_crystal_strata.wgsl")),
    ("pcb_enig_bus_rta.wgsl", include_str!("../shaders/pcb_enig_bus_rta.wgsl")),
    ("pcb_kapton_flex_asic.wgsl", include_str!("../shaders/pcb_kapton_flex_asic.wgsl")),
];

const WAVE22_SHADERS: [(&str, &str); 5] = [
    ("caustic_granite_river.wgsl", include_str!("../shaders/caustic_granite_river.wgsl")),
    ("caustic_borosilicate_organ.wgsl", include_str!("../shaders/caustic_borosilicate_organ.wgsl")),
    ("nature_basalt_magma.wgsl", include_str!("../shaders/nature_basalt_magma.wgsl")),
    ("nature_onyx_vein.wgsl", include_str!("../shaders/nature_onyx_vein.wgsl")),
    ("nature_biolum_bark.wgsl", include_str!("../shaders/nature_biolum_bark.wgsl")),
];

const RESERVED_WGSL_IDS: &[&str] = &[
    "sample", "target", "filter", "mod", "ref", "type", "move", "self", "super", "box",
    "final", "macro", "match", "override", "priv", "typeof", "unsized", "virtual", "yield",
    "abstract",
];

fn assert_no_reserved_word_bindings(shaders: &[(&str, &str)]) {
    for &(name, src) in shaders {
        for line in src.lines() {
            let code = line.split("//").next().unwrap_or("").trim();
            for kw in ["let ", "var ", "fn "] {
                if let Some(rest) = code.strip_prefix(kw) {
                    let ident: String = rest
                        .chars()
                        .take_while(|c| c.is_ascii_alphanumeric() || *c == '_')
                        .collect();
                    assert!(
                        !RESERVED_WGSL_IDS.contains(&ident.as_str()),
                        "{name}: WGSL reserved word used as binding/fn identifier `{ident}` in `{code}`"
                    );
                }
            }
        }
    }
}

#[test]
fn cohort_a_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&COHORT_A_SHADERS);
}

#[test]
fn cohort_b_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&COHORT_B_SHADERS);
}

#[test]
fn wave20_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&WAVE20_SHADERS);
}

#[test]
fn wave21_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&WAVE21_SHADERS);
}

const PASS2_TA_N77ES_SHADERS: [(&str, &str); 2] = [
    ("vu_ta_n77es.wgsl", include_str!("../shaders/vu_ta_n77es.wgsl")),
    ("faceplate_sony_ta_n77es.wgsl", include_str!("../shaders/faceplate_sony_ta_n77es.wgsl")),
];

const PASS3_SEQ_711_SHADERS: [(&str, &str); 2] = [
    ("vfd_seq_711.wgsl", include_str!("../shaders/vfd_seq_711.wgsl")),
    ("faceplate_sony_seq_711.wgsl", include_str!("../shaders/faceplate_sony_seq_711.wgsl")),
];

const PASS4_SH_8066_SHADERS: [(&str, &str); 2] = [
    ("vfd_sh_8066.wgsl", include_str!("../shaders/vfd_sh_8066.wgsl")),
    ("faceplate_technics_sh_8066.wgsl", include_str!("../shaders/faceplate_technics_sh_8066.wgsl")),
];

const PASS6_KLARK_DN60_SHADERS: [(&str, &str); 2] = [
    ("led_klark_dn60.wgsl", include_str!("../shaders/led_klark_dn60.wgsl")),
    ("faceplate_klark_dn60.wgsl", include_str!("../shaders/faceplate_klark_dn60.wgsl")),
];

const PASS7_PIONEER_P99RS_SHADERS: [(&str, &str); 2] = [
    ("oel_pioneer_p99rs.wgsl", include_str!("../shaders/oel_pioneer_p99rs.wgsl")),
    ("faceplate_pioneer_p99rs.wgsl", include_str!("../shaders/faceplate_pioneer_p99rs.wgsl")),
];

const PASS8_ALPINE_CDA9887_SHADERS: [(&str, &str); 2] = [
    ("biolite_alpine_cda9887.wgsl", include_str!("../shaders/biolite_alpine_cda9887.wgsl")),
    ("faceplate_alpine_cda_9887.wgsl", include_str!("../shaders/faceplate_alpine_cda_9887.wgsl")),
];

const PASS_E1_GONIOMETER_SHADERS: [(&str, &str); 2] = [
    ("goniometer_compute.wgsl", include_str!("../shaders/goniometer_compute.wgsl")),
    ("goniometer_view.wgsl", include_str!("../shaders/goniometer_view.wgsl")),
];

const PASS_E2_SPECTROGRAM_SHADERS: [(&str, &str); 2] = [
    ("spectrogram_compute.wgsl", include_str!("../shaders/spectrogram_compute.wgsl")),
    ("spectrogram_view.wgsl", include_str!("../shaders/spectrogram_view.wgsl")),
];

#[test]
fn wave22_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&WAVE22_SHADERS);
}

#[test]
fn pass2_ta_n77es_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS2_TA_N77ES_SHADERS);
}

#[test]
fn pass3_seq_711_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS3_SEQ_711_SHADERS);
}

#[test]
fn pass4_sh_8066_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS4_SH_8066_SHADERS);
}

#[test]
fn pass6_klark_dn60_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS6_KLARK_DN60_SHADERS);
}

#[test]
fn pass7_pioneer_p99rs_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS7_PIONEER_P99RS_SHADERS);
}

#[test]
fn pass8_alpine_cda9887_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS8_ALPINE_CDA9887_SHADERS);
}

#[test]
fn pass_e1_goniometer_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_E1_GONIOMETER_SHADERS);
}

#[test]
fn pass_e2_spectrogram_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_E2_SPECTROGRAM_SHADERS);
}

const PASS_E3_LOUDNESS_SHADERS: [(&str, &str); 2] = [
    ("loudness_compute.wgsl", include_str!("../shaders/loudness_compute.wgsl")),
    ("loudness_view.wgsl", include_str!("../shaders/loudness_view.wgsl")),
];

#[test]
fn pass_e3_loudness_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_E3_LOUDNESS_SHADERS);
}

const PASS_E4_SCOPE_SHADERS: [(&str, &str); 2] = [
    ("scope_compute.wgsl", include_str!("../shaders/scope_compute.wgsl")),
    ("scope_view.wgsl", include_str!("../shaders/scope_view.wgsl")),
];

#[test]
fn pass_e4_scope_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_E4_SCOPE_SHADERS);
}

const PASS_F1_TA_E9000_SHADERS: [(&str, &str); 2] = [
    ("vfd_ta_e9000.wgsl", include_str!("../shaders/vfd_ta_e9000.wgsl")),
    ("faceplate_ta_e9000.wgsl", include_str!("../shaders/faceplate_ta_e9000.wgsl")),
];

#[test]
fn pass_f1_ta_e9000_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_F1_TA_E9000_SHADERS);
}

const PASS_F2_SEQ_333_SHADERS: [(&str, &str); 2] = [
    ("vfd_seq_333.wgsl", include_str!("../shaders/vfd_seq_333.wgsl")),
    ("faceplate_seq_333.wgsl", include_str!("../shaders/faceplate_seq_333.wgsl")),
];

#[test]
fn pass_f2_seq_333_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_F2_SEQ_333_SHADERS);
}

const PASS_F3_TA_E1000_SHADERS: [(&str, &str); 2] = [
    ("vfd_ta_e1000.wgsl", include_str!("../shaders/vfd_ta_e1000.wgsl")),
    ("faceplate_ta_e1000.wgsl", include_str!("../shaders/faceplate_ta_e1000.wgsl")),
];

#[test]
fn pass_f3_ta_e1000_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_F3_TA_E1000_SHADERS);
}

const PASS_F4_STR_D2020_SHADERS: [(&str, &str); 2] = [
    ("vfd_str_d2020.wgsl", include_str!("../shaders/vfd_str_d2020.wgsl")),
    ("faceplate_str_d2020.wgsl", include_str!("../shaders/faceplate_str_d2020.wgsl")),
];

#[test]
fn pass_f4_str_d2020_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_F4_STR_D2020_SHADERS);
}

const PASS_F5_SEQ_411_SHADERS: [(&str, &str); 2] = [
    ("vfd_seq_411.wgsl", include_str!("../shaders/vfd_seq_411.wgsl")),
    ("faceplate_seq_411.wgsl", include_str!("../shaders/faceplate_seq_411.wgsl")),
];

#[test]
fn pass_f5_seq_411_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_F5_SEQ_411_SHADERS);
}

const PASS_G1_TECHNICS_GE90_SHADERS: [(&str, &str); 2] = [
    ("vfd_technics_ge90.wgsl", include_str!("../shaders/vfd_technics_ge90.wgsl")),
    ("faceplate_technics_ge90.wgsl", include_str!("../shaders/faceplate_technics_ge90.wgsl")),
];

#[test]
fn pass_g1_technics_ge90_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_G1_TECHNICS_GE90_SHADERS);
}

const PASS_G2_STR_AV850_SHADERS: [(&str, &str); 2] = [
    ("vfd_str_av850.wgsl", include_str!("../shaders/vfd_str_av850.wgsl")),
    ("faceplate_str_av850.wgsl", include_str!("../shaders/faceplate_str_av850.wgsl")),
];

#[test]
fn pass_g2_str_av850_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_G2_STR_AV850_SHADERS);
    const EXTRA_RESERVED: &[&str] = &["active", "meta", "target", "filter", "mod"];
    for &(name, src) in &PASS_G2_STR_AV850_SHADERS {
        for (li, line) in src.lines().enumerate() {
            let code = line.split("//").next().unwrap_or("");
            for tok in code.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')) {
                assert!(
                    !EXTRA_RESERVED.contains(&tok),
                    "{name}:{}: disallowed WGSL identifier `{tok}` in `{code}`",
                    li + 1
                );
            }
        }
    }
}

const PASS_G3_STR_D1011S_SHADERS: [(&str, &str); 2] = [
    ("vfd_str_d1011s.wgsl", include_str!("../shaders/vfd_str_d1011s.wgsl")),
    ("faceplate_str_d1011s.wgsl", include_str!("../shaders/faceplate_str_d1011s.wgsl")),
];

#[test]
fn pass_g3_str_d1011s_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_G3_STR_D1011S_SHADERS);
    const EXTRA_RESERVED: &[&str] = &["active", "meta", "target", "filter", "mod"];
    for &(name, src) in &PASS_G3_STR_D1011S_SHADERS {
        for (li, line) in src.lines().enumerate() {
            let code = line.split("//").next().unwrap_or("");
            for tok in code.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')) {
                assert!(
                    !EXTRA_RESERVED.contains(&tok),
                    "{name}:{}: disallowed WGSL identifier `{tok}` in `{code}`",
                    li + 1
                );
            }
        }
    }
}

const PASS_G4_MHC_99ES_SHADERS: [(&str, &str); 2] = [
    ("vfd_mhc_99es.wgsl", include_str!("../shaders/vfd_mhc_99es.wgsl")),
    ("faceplate_mhc_99es.wgsl", include_str!("../shaders/faceplate_mhc_99es.wgsl")),
];

#[test]
fn pass_g4_mhc_99es_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_G4_MHC_99ES_SHADERS);
    const EXTRA_RESERVED: &[&str] = &["active", "meta", "target", "filter", "mod"];
    for &(name, src) in &PASS_G4_MHC_99ES_SHADERS {
        for (li, line) in src.lines().enumerate() {
            let code = line.split("//").next().unwrap_or("");
            for tok in code.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')) {
                assert!(
                    !EXTRA_RESERVED.contains(&tok),
                    "{name}:{}: disallowed WGSL identifier `{tok}` in `{code}`",
                    li + 1
                );
            }
        }
    }
}

const PASS_H1_UP897_SHADERS: [(&str, &str); 2] = [
    ("sony_up897_thermal.wgsl", include_str!("../shaders/sony_up897_thermal.wgsl")),
    ("faceplate_up897.wgsl", include_str!("../shaders/faceplate_up897.wgsl")),
];

#[test]
fn pass_h1_up897_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_H1_UP897_SHADERS);
    const EXTRA_RESERVED: &[&str] = &["active", "meta", "target", "filter", "mod"];
    for &(name, src) in &PASS_H1_UP897_SHADERS {
        for (li, line) in src.lines().enumerate() {
            let code = line.split("//").next().unwrap_or("");
            for tok in code.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')) {
                assert!(
                    !EXTRA_RESERVED.contains(&tok),
                    "{name}:{}: disallowed WGSL identifier `{tok}` in `{code}`",
                    li + 1
                );
            }
        }
    }
}

const PASS_H2_SONY_ROLLY_SHADERS: [(&str, &str); 2] = [
    ("sony_rolly_kinetic.wgsl", include_str!("../shaders/sony_rolly_kinetic.wgsl")),
    ("faceplate_sony_rolly.wgsl", include_str!("../shaders/faceplate_sony_rolly.wgsl")),
];

#[test]
fn pass_h2_sony_rolly_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_H2_SONY_ROLLY_SHADERS);
    const EXTRA_RESERVED: &[&str] = &["active", "meta", "target", "filter", "mod"];
    for &(name, src) in &PASS_H2_SONY_ROLLY_SHADERS {
        for (li, line) in src.lines().enumerate() {
            let code = line.split("//").next().unwrap_or("");
            for tok in code.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')) {
                assert!(
                    !EXTRA_RESERVED.contains(&tok),
                    "{name}:{}: disallowed WGSL identifier `{tok}` in `{code}`",
                    li + 1
                );
            }
        }
    }
}

const PASS_H3_PCB_ENIG_SHADERS: [(&str, &str); 2] = [
    ("pcb_enig_bus_rta.wgsl", include_str!("../shaders/pcb_enig_bus_rta.wgsl")),
    ("faceplate_pcb_enig.wgsl", include_str!("../shaders/faceplate_pcb_enig.wgsl")),
];

#[test]
fn pass_h3_pcb_enig_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_H3_PCB_ENIG_SHADERS);
    const EXTRA_RESERVED: &[&str] = &["active", "meta", "target", "filter", "mod"];
    for &(name, src) in &PASS_H3_PCB_ENIG_SHADERS {
        for (li, line) in src.lines().enumerate() {
            let code = line.split("//").next().unwrap_or("");
            for tok in code.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')) {
                assert!(
                    !EXTRA_RESERVED.contains(&tok),
                    "{name}:{}: disallowed WGSL identifier `{tok}` in `{code}`",
                    li + 1
                );
            }
        }
    }
}

const PASS_H4_PCB_KAPTON_SHADERS: [(&str, &str); 2] = [
    ("pcb_kapton_flex_asic.wgsl", include_str!("../shaders/pcb_kapton_flex_asic.wgsl")),
    ("faceplate_pcb_kapton.wgsl", include_str!("../shaders/faceplate_pcb_kapton.wgsl")),
];

#[test]
fn pass_h4_pcb_kapton_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_H4_PCB_KAPTON_SHADERS);
    const EXTRA_RESERVED: &[&str] = &["active", "meta", "target", "filter", "mod"];
    for &(name, src) in &PASS_H4_PCB_KAPTON_SHADERS {
        for (li, line) in src.lines().enumerate() {
            let code = line.split("//").next().unwrap_or("");
            for tok in code.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')) {
                assert!(
                    !EXTRA_RESERVED.contains(&tok),
                    "{name}:{}: disallowed WGSL identifier `{tok}` in `{code}`",
                    li + 1
                );
            }
        }
    }
}

const PASS_I1_SONY_XE744_SHADERS: [(&str, &str); 2] = [
    ("vfd_car_sony_xe744.wgsl", include_str!("../shaders/vfd_car_sony_xe744.wgsl")),
    ("faceplate_sony_xe744.wgsl", include_str!("../shaders/faceplate_sony_xe744.wgsl")),
];

#[test]
fn pass_i1_sony_xe744_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_I1_SONY_XE744_SHADERS);
    const EXTRA_RESERVED: &[&str] = &["active", "meta", "target", "filter", "mod"];
    for &(name, src) in &PASS_I1_SONY_XE744_SHADERS {
        for (li, line) in src.lines().enumerate() {
            let code = line.split("//").next().unwrap_or("");
            for tok in code.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')) {
                assert!(
                    !EXTRA_RESERVED.contains(&tok),
                    "{name}:{}: disallowed WGSL identifier `{tok}` in `{code}`",
                    li + 1
                );
            }
        }
    }
}

const PASS_I2_SONY_XE90MK2_SHADERS: [(&str, &str); 2] = [
    ("vfd_car_sony_xe90mk2.wgsl", include_str!("../shaders/vfd_car_sony_xe90mk2.wgsl")),
    ("faceplate_sony_xe90mk2.wgsl", include_str!("../shaders/faceplate_sony_xe90mk2.wgsl")),
];

#[test]
fn pass_i2_sony_xe90mk2_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_I2_SONY_XE90MK2_SHADERS);
    const EXTRA_RESERVED: &[&str] = &["active", "meta", "target", "filter", "mod"];
    for &(name, src) in &PASS_I2_SONY_XE90MK2_SHADERS {
        for (li, line) in src.lines().enumerate() {
            let code = line.split("//").next().unwrap_or("");
            for tok in code.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')) {
                assert!(
                    !EXTRA_RESERVED.contains(&tok),
                    "{name}:{}: disallowed WGSL identifier `{tok}` in `{code}`",
                    li + 1
                );
            }
        }
    }
}

const PASS_I3_ALPINE_3331_SHADERS: [(&str, &str); 2] = [
    ("vfd_car_alpine_3331.wgsl", include_str!("../shaders/vfd_car_alpine_3331.wgsl")),
    ("faceplate_alpine_3331.wgsl", include_str!("../shaders/faceplate_alpine_3331.wgsl")),
];

#[test]
fn pass_i3_alpine_3331_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_I3_ALPINE_3331_SHADERS);
    const EXTRA_RESERVED: &[&str] = &["active", "meta", "target", "filter", "mod"];
    for &(name, src) in &PASS_I3_ALPINE_3331_SHADERS {
        for (li, line) in src.lines().enumerate() {
            let code = line.split("//").next().unwrap_or("");
            for tok in code.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')) {
                assert!(
                    !EXTRA_RESERVED.contains(&tok),
                    "{name}:{}: disallowed WGSL identifier `{tok}` in `{code}`",
                    li + 1
                );
            }
        }
    }
}

const PASS_I4_CARROZZERIA_FHP999_SHADERS: [(&str, &str); 2] = [
    ("vfd_car_pioneer_carrozzeria.wgsl", include_str!("../shaders/vfd_car_pioneer_carrozzeria.wgsl")),
    ("faceplate_pioneer_carrozzeria.wgsl", include_str!("../shaders/faceplate_pioneer_carrozzeria.wgsl")),
];

#[test]
fn pass_i4_carrozzeria_fhp999_wgsl_has_zero_reserved_word_bindings() {
    assert_no_reserved_word_bindings(&PASS_I4_CARROZZERIA_FHP999_SHADERS);
    const EXTRA_RESERVED: &[&str] = &["active", "meta", "target", "filter", "mod"];
    for &(name, src) in &PASS_I4_CARROZZERIA_FHP999_SHADERS {
        for (li, line) in src.lines().enumerate() {
            let code = line.split("//").next().unwrap_or("");
            for tok in code.split(|c: char| !(c.is_ascii_alphanumeric() || c == '_')) {
                assert!(
                    !EXTRA_RESERVED.contains(&tok),
                    "{name}:{}: disallowed WGSL identifier `{tok}` in `{code}`",
                    li + 1
                );
            }
        }
    }
}


