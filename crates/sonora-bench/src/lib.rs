pub mod audits;
pub mod common;
pub mod gates;
pub mod suites;

pub use audits::{
    render_5k_crispness_audit_pngs, render_all_bespoke_units_audit,
    render_alpine_cda9887_audit_pngs, render_av850_audit_pngs, render_d1011s_audit_pngs,
    render_dual_bay_5k_audit_pngs,
    render_ge90_audit_pngs, render_kenwood_kdc_audit_pngs, render_klark_dn60_audit_pngs,
    render_loudness_5k_audit_pngs, render_mhc99es_audit_pngs, render_pcb_enig_audit_pngs,
    render_pcb_kapton_audit_pngs, render_phase1_audit_pngs, render_pioneer_p99rs_audit_pngs, render_rolly_audit_pngs,
    render_scope_5k_audit_pngs,
    render_se_9_audit_pngs, render_seq_333_audit_pngs, render_seq_411_audit_pngs,
    render_seq_711_audit_pngs, render_sh_8066_audit_pngs, render_sony_xrc900_audit_pngs,
    render_spectrogram_5k_audit_pngs, render_str_d2020_audit_pngs, render_ta_e1000_audit_pngs,
    render_ta_e2000_audit_pngs,
    render_ta_e9000_audit_pngs, render_ta_n77es_audit_pngs,
    render_ui_decal_audit_pngs, render_up897_audit_pngs, render_vectorscope_5k_audit_pngs,
    render_xe744_audit_pngs, render_xe90mk2_audit_pngs, render_alpine_3331_audit_pngs,
    render_carrozzeria_fhp999_audit_pngs, render_pioneer_p8600_audit_pngs,
    render_sony_blackpanel_audit_pngs, render_alpine_7909_audit_pngs,
    BespokeAuditSpec, BESPOKE_AUDIT_SPECS,
};
pub use gates::{
    render_wave01_audit_pngs, render_wave02_audit_pngs, render_wave03_audit_pngs,
    render_wave04_audit_pngs, render_wave05_audit_pngs, render_wave06_audit_pngs,
    render_wave07_audit_pngs, render_wave08_audit_pngs, render_wave09_audit_pngs,
    render_wave10_audit_pngs, run_all_stage_f2_gates, run_stage_f3_verification_gate,
    run_stage_f4_verification_gate,
};
pub use suites::wave11::render_wave11_audit_pngs;
pub use suites::wave12::render_wave12_audit_pngs;
pub use suites::wave13::render_wave13_audit_pngs;
pub use suites::wave14::render_wave14_audit_pngs;
pub use suites::wave15::render_wave15_audit_pngs;
pub use suites::wave16::render_wave16_audit_pngs;
pub use suites::wave17a::render_wave17a_audit_pngs;
pub use suites::wave17b::render_wave17b_audit_pngs;
pub use suites::wave18a::render_wave18a_audit_pngs;
pub use suites::wave18b::render_wave18b_audit_pngs;
pub use suites::wave19::render_wave19_audit_pngs;
pub use suites::wave20::render_wave20_audit_pngs;
pub use suites::wave21::render_wave21_audit_pngs;
pub use suites::wave22::render_wave22_audit_pngs;
pub use suites::wave_kinematics_cad::render_kinematics_cad_audit_pngs;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stage_f2_full_verification_gate() {
        run_all_stage_f2_gates(100_000, false).expect("Stage F2 verification gate must pass");
    }
}
