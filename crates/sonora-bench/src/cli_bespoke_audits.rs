/// Single-unit bespoke hardware `--*-audit-renders` CLI flags extracted from `main.rs`.
#[derive(clap::Args, Debug)]
pub(crate) struct BespokeAuditCliFlags {
    /// Render the 5 mandatory high-resolution TA-E2000ESD visual audit PNGs into artifacts/ta_e2000_audit/.
    #[arg(long)]
    pub ta_e2000_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p TA-N77ES visual audit PNGs into artifacts/ta_n77es_audit/.
    #[arg(long)]
    pub ta_n77es_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p SEQ-711 visual audit PNGs into artifacts/seq_711_audit/.
    #[arg(long)]
    pub seq_711_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p Technics SH-8066 visual audit PNGs into artifacts/sh_8066_audit/.
    #[arg(long)]
    pub sh_8066_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p Sansui SE-9 visual audit PNGs into artifacts/se_9_audit/.
    #[arg(long)]
    pub se_9_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p Klark Teknik DN60 visual audit PNGs into artifacts/klark_dn60_audit/.
    #[arg(long)]
    pub klark_dn60_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p Pioneer DEX-P99RS visual audit PNGs into artifacts/pioneer_p99rs_audit/.
    #[arg(long)]
    pub pioneer_p99rs_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p Alpine CDA-9887 visual audit PNGs into artifacts/alpine_cda9887_audit/.
    #[arg(long)]
    pub alpine_cda9887_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p Sony Mobile ES XR-C900 + XDP-4000X visual audit PNGs into artifacts/sony_xrc900_audit/.
    #[arg(long)]
    pub sony_xrc900_audit_renders: bool,

    /// Render the 5K & 1080p Kenwood eXcelon KDC-X969 visual audit PNGs (incl. all 4 FL modes & Emerald illum) into artifacts/kenwood_kdc_audit/.
    #[arg(long)]
    pub kenwood_kdc_audit_renders: bool,

    /// Render the 5K & 1080p Sony ES TA-E9000ES visual audit PNGs (incl. all 3 VFD modes & Dual-Bay ES showdown) into artifacts/ta_e9000_audit/.
    #[arg(long)]
    pub ta_e9000_audit_renders: bool,

    /// Render the 5K & 1080p Sony STR-D2020 visual audit PNGs (incl. TUNER, Mode 2 delay, & Dual-Bay charcoal stack) into artifacts/str_d2020_audit/.
    #[arg(long)]
    pub str_d2020_audit_renders: bool,

    /// Render the 5K & 1080p Sony TA-E1000ESD 3-Zone VFD visual audit PNGs (incl. Early Ref & Dual-Bay ES stack) into artifacts/ta_e1000_audit/.
    #[arg(long)]
    pub ta_e1000_audit_renders: bool,

    /// Render the 5K & 1080p Sony SEQ-333ES Dual 10+10 visual audit PNGs (incl. CHARACTER reverse & Dual-Bay ES stack) into artifacts/seq_333_audit/.
    #[arg(long)]
    pub seq_333_audit_renders: bool,

    /// Render the 5K & 1080p Sony SEQ-411 14-Fader visual audit PNGs (incl. bypass LEDs, 1:1 crops, Mode 2 curve, & Dual-Bay charcoal stack) into artifacts/seq_411_audit/.
    #[arg(long)]
    pub seq_411_audit_renders: bool,

    /// Render the 5K21, 1:1 crop, Dual-Bay Technics stack, F10 Strip, and silent zero-stop audit PNGs for 1992 Technics SH-GE90 into artifacts/ge90_audit/.
    #[arg(long)]
    pub ge90_audit_renders: bool,

    /// Render the 5K21, 1:1 crop, Dual-Bay Sony stack, F10 Strip, and silent zero-stop audit PNGs for 1987 Sony STR-AV850 into artifacts/str_av850_audit/.
    #[arg(long)]
    pub av850_audit_renders: bool,

    /// Render the 5K21, 1:1 crop, Dual-Bay Sony D-series stack, F10 Strip, and silent zero-stop audit PNGs for 1993 Sony STR-D1011S into artifacts/str_d1011s_audit/.
    #[arg(long)]
    pub d1011s_audit_renders: bool,

    /// Render the 5K21, 1:1 crop, Dual-Bay Sony champagne stack, F10 Strip, and silent zero-stop audit PNGs for 1995 Sony MHC-99ES into artifacts/mhc_99es_audit/.
    #[arg(long)]
    pub mhc99es_audit_renders: bool,

    /// Render the 5K21 Paper/Film, 1:1 crop, Dual-Bay UP-897MD|DN60 stack, F10 Strip, and silent zero-stop audit PNGs for Sony UP-897MD into artifacts/up897_audit/.
    #[arg(long)]
    pub up897_audit_renders: bool,

    /// Render the 5K21 palettes, 1:1 ovoid/wing crop, Dual-Bay Rolly|MHC-99ES stack, F10 Strip, and silent zero-stop audit PNGs for Sony Rolly SEP-10BT into artifacts/rolly_audit/.
    #[arg(long)]
    pub rolly_audit_renders: bool,

    /// Render the 5K21 active/ghost, 1:1 QFP-64 ASIC & 0402 meniscus crop, Dual-Bay ENIG-32|UP-897MD stack, F10 Strip, and silent zero-stop audit PNGs for ENIG-32 PCB RTA into artifacts/pcb_enig_audit/.
    #[arg(long)]
    pub pcb_enig_audit_renders: bool,

    /// Render the 5K21 active/ghost, 1:1 Kyocera open-cavity ASIC wire-bond & COF die crop, Dual-Bay Kapton|ENIG-32 stack, F10 Strip, and silent zero-stop audit PNGs for Kapton-HN Flex Rig into artifacts/pcb_kapton_audit/.
    #[arg(long)]
    pub pcb_kapton_audit_renders: bool,

    /// Render the 5K21 active modes, 1:1 amber keys/VFD/rocker crop, Dual-Bay xe744|xrc900 stack, F10 Strip, 390x844 mobile, and silent zero-stop audit PNGs for 1993 Sony XE-744 into artifacts/xe744_audit/.
    #[arg(long)]
    pub xe744_audit_renders: bool,

    /// Render the 5K21 active, 1:1 9-fader amber-LED caps & VFD crop, EQ defeat, Dual-Bay xe90mk2|xe744 stack, F10 Strip, 390x844 mobile, and silent zero-stop audit PNGs for Sony XE-90MkII into artifacts/xe90mk2_audit/.
    #[arg(long)]
    pub xe90mk2_audit_renders: bool,

    /// Render the 5K21 active modes, 1:1 6 translucent emerald chiclets & 11-band VFD crop, Dual-Bay alpine-3331|cda9887 stack, F10 Strip, 390x844 mobile, and silent zero-stop audit PNGs for 1991 Alpine 3331 into artifacts/alpine_3331_audit/.
    #[arg(long)]
    pub alpine_3331_audit_renders: bool,

    /// Render the 16-shot 5K/1080p/F10/mobile/Dual-Bay/silence audit PNGs for 2001 Carrozzeria FH-P999MDR into artifacts/carrozzeria_fhp999_audit/.
    #[arg(long)]
    pub carrozzeria_fhp999_audit_renders: bool,

    /// Render the 17-shot 5K/1080p/F10/mobile/Dual-Bay/silence audit PNGs for 2004 Pioneer Premier DEH-P8600MP into artifacts/pioneer_p8600_audit/.
    #[arg(long)]
    pub pioneer_p8600_audit_renders: bool,

    /// Render the 17-shot 5K/1080p/F10/mobile/Dual-Bay/silence audit PNGs for 2000 Sony CDX-M600 Active Black Panel into artifacts/sony_blackpanel_audit/.
    #[arg(long)]
    pub sony_blackpanel_audit_renders: bool,

    /// Render the 18-shot 5K/1080p/F10/mobile/Dual-Bay/silence audit PNGs for 1990 Alpine Juba 7909J + 3347 Twin-DIN Stack into artifacts/alpine_7909_audit/.
    #[arg(long)]
    pub alpine_7909_audit_renders: bool,
}

impl BespokeAuditCliFlags {
    pub(crate) fn run_if_requested(&self) -> Result<bool, String> {
        let mut ran = false;
        let checks: [(bool, fn() -> Result<(), String>); 30] = [
            (self.ta_e2000_audit_renders, sonora_bench::render_ta_e2000_audit_pngs),
            (self.ta_n77es_audit_renders, sonora_bench::render_ta_n77es_audit_pngs),
            (self.str_d2020_audit_renders, sonora_bench::render_str_d2020_audit_pngs),
            (self.ta_e1000_audit_renders, sonora_bench::render_ta_e1000_audit_pngs),
            (self.seq_333_audit_renders, sonora_bench::render_seq_333_audit_pngs),
            (self.seq_411_audit_renders, sonora_bench::render_seq_411_audit_pngs),
            (self.ge90_audit_renders, sonora_bench::render_ge90_audit_pngs),
            (self.av850_audit_renders, sonora_bench::render_av850_audit_pngs),
            (self.d1011s_audit_renders, sonora_bench::render_d1011s_audit_pngs),
            (self.mhc99es_audit_renders, sonora_bench::render_mhc99es_audit_pngs),
            (self.up897_audit_renders, sonora_bench::render_up897_audit_pngs),
            (self.rolly_audit_renders, sonora_bench::render_rolly_audit_pngs),
            (self.pcb_enig_audit_renders, sonora_bench::render_pcb_enig_audit_pngs),
            (self.pcb_kapton_audit_renders, sonora_bench::render_pcb_kapton_audit_pngs),
            (self.xe744_audit_renders, sonora_bench::render_xe744_audit_pngs),
            (self.xe90mk2_audit_renders, sonora_bench::render_xe90mk2_audit_pngs),
            (self.alpine_3331_audit_renders, sonora_bench::render_alpine_3331_audit_pngs),
            (self.alpine_7909_audit_renders, sonora_bench::render_alpine_7909_audit_pngs),
            (self.carrozzeria_fhp999_audit_renders, sonora_bench::render_carrozzeria_fhp999_audit_pngs),
            (self.pioneer_p8600_audit_renders, sonora_bench::render_pioneer_p8600_audit_pngs),
            (self.sony_blackpanel_audit_renders, sonora_bench::render_sony_blackpanel_audit_pngs),
            (self.seq_711_audit_renders, sonora_bench::render_seq_711_audit_pngs),
            (self.sh_8066_audit_renders, sonora_bench::render_sh_8066_audit_pngs),
            (self.se_9_audit_renders, sonora_bench::render_se_9_audit_pngs),
            (self.klark_dn60_audit_renders, sonora_bench::render_klark_dn60_audit_pngs),
            (self.pioneer_p99rs_audit_renders, sonora_bench::render_pioneer_p99rs_audit_pngs),
            (self.alpine_cda9887_audit_renders, sonora_bench::render_alpine_cda9887_audit_pngs),
            (self.sony_xrc900_audit_renders, sonora_bench::render_sony_xrc900_audit_pngs),
            (self.kenwood_kdc_audit_renders, sonora_bench::render_kenwood_kdc_audit_pngs),
            (self.ta_e9000_audit_renders, sonora_bench::render_ta_e9000_audit_pngs),
        ];
        for (enabled, func) in checks {
            if enabled {
                ran = true;
                func()?;
            }
        }
        Ok(ran)
    }
}
