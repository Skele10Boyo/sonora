pub mod alpine_3331_audit;
pub mod alpine_7909_audit;
pub mod av850_audit;
pub mod bespoke_audit_specs;
pub mod bespoke_audit_specs_car;
pub mod bespoke_silent_checks;
pub mod bespoke_silent_checks_car;
pub mod bespoke_unit_audit;
pub mod bespoke_unit_audit_helpers;
pub mod carrozzeria_fhp999_audit;
pub mod d1011s_audit;
pub mod dual_bay_audit;
pub mod ge90_audit;
pub mod loudness_audit;
pub mod mhc99es_audit;
pub mod pcb_enig_audit;
pub mod pcb_kapton_audit;
pub mod phase1_and_ui;
pub mod pioneer_p8600_audit;
pub mod rolly_audit;
pub mod scope_audit;
pub mod seq_411_audit;
pub mod sony_blackpanel_audit;
pub mod spectrogram_audit;
pub mod str_d2020_audit;
pub mod ta_e1000_audit;
pub mod up897_audit;
pub mod vectorscope_audit;
pub mod xe744_audit;
pub mod xe90mk2_audit;

pub use alpine_3331_audit::render_alpine_3331_full_audit as render_alpine_3331_audit_pngs;
pub use alpine_7909_audit::render_alpine_7909_full_audit as render_alpine_7909_audit_pngs;
pub use av850_audit::render_av850_full_audit as render_av850_audit_pngs;
pub use carrozzeria_fhp999_audit::render_carrozzeria_fhp999_full_audit as render_carrozzeria_fhp999_audit_pngs;
pub use d1011s_audit::render_d1011s_full_audit as render_d1011s_audit_pngs;
pub use mhc99es_audit::render_mhc99es_full_audit as render_mhc99es_audit_pngs;
pub use pcb_enig_audit::render_pcb_enig_full_audit as render_pcb_enig_audit_pngs;
pub use pcb_kapton_audit::render_pcb_kapton_full_audit as render_pcb_kapton_audit_pngs;
pub use pioneer_p8600_audit::render_pioneer_p8600_full_audit as render_pioneer_p8600_audit_pngs;
pub use rolly_audit::render_rolly_full_audit as render_rolly_audit_pngs;
pub use sony_blackpanel_audit::render_sony_blackpanel_full_audit as render_sony_blackpanel_audit_pngs;
pub use up897_audit::render_up897_full_audit as render_up897_audit_pngs;
pub use xe744_audit::render_xe744_full_audit as render_xe744_audit_pngs;
pub use xe90mk2_audit::render_xe90mk2_full_audit as render_xe90mk2_audit_pngs;
pub use bespoke_unit_audit::{
    render_all_bespoke_units_audit, BespokeAuditSpec, BESPOKE_AUDIT_SPECS,
};
pub use dual_bay_audit::render_dual_bay_5k_audit_pngs;
pub use ge90_audit::render_ge90_full_audit as render_ge90_audit_pngs;
pub use loudness_audit::render_loudness_5k_audit_pngs;
pub use phase1_and_ui::{render_phase1_audit_pngs, render_ui_decal_audit_pngs};
pub use scope_audit::render_scope_5k_audit_pngs;
pub use seq_411_audit::render_seq_411_full_audit as render_seq_411_audit_pngs;
pub use spectrogram_audit::render_spectrogram_5k_audit_pngs;
pub use str_d2020_audit::render_str_d2020_full_audit as render_str_d2020_audit_pngs;
pub use ta_e1000_audit::render_ta_e1000_full_audit as render_ta_e1000_audit_pngs;
pub use vectorscope_audit::render_vectorscope_5k_audit_pngs;

pub fn render_ta_e2000_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::run_single_spec("hw-ta-e2000")
}

pub fn render_5k_crispness_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::run_single_spec("hw-ta-e2000")
}

pub fn render_ta_n77es_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::run_single_spec("hw-ta-n77")
}

pub fn render_ta_e9000_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::render_ta_e9000_full_audit()
}

pub fn render_seq_333_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::render_seq_333_full_audit()
}

pub fn render_seq_711_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::run_single_spec("hw-seq-711")
}

pub fn render_sh_8066_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::run_single_spec("technics-sh8066-touch")
}

pub fn render_se_9_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::run_single_spec("sansui-se9-servo")
}

pub fn render_klark_dn60_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::run_single_spec("klark-dn60-rt60")
}

pub fn render_pioneer_p99rs_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::run_single_spec("car-pioneer-p99rs")
}

pub fn render_alpine_cda9887_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::run_single_spec("car-alpine-cda9887")
}

pub fn render_sony_xrc900_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::run_single_spec("car-sony-xr-c900")
}

pub fn render_kenwood_kdc_audit_pngs() -> Result<(), String> {
    bespoke_unit_audit::render_kenwood_kdc_full_audit()
}
