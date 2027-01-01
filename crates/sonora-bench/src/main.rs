use clap::Parser;

#[derive(Parser, Debug)]
#[command(name = "sonora-bench", about = "Sonora Native Stage F2/F3/F4 Verification & DSP Benchmark Gate")]
struct Cli {
    /// Run the complete Stage F2 verification suite including the pathological audio fuzzer.
    #[arg(long)]
    fuzz_audio: bool,

    /// Number of stereo frames per pathological regime.
    #[arg(long, default_value_t = 100_000)]
    frames: usize,

    /// Also run a 10-second stereo realtime-factor throughput benchmark.
    #[arg(long)]
    bench_throughput: bool,

    /// Run the complete Stage F3 verification gate (assets, PBR, VFD, IEEE-754 HDR sanitize, 1080p + 5K renders).
    #[arg(long)]
    verify_f3: bool,

    /// Run the complete Stage F4 golden trio verification gate (budgets, CCW normals, raycast DSP).
    #[arg(long)]
    verify_f4: bool,

    /// Run the 120-switch multi-aspect soak (390x844, 1920x1080, 5120x1440) with zero-leak & NaN checks.
    #[arg(long)]
    soak: bool,

    /// Export 1080p and 5K Tripod + Askew PNG snapshots for all 3 F4 golden archetypes.
    #[arg(long)]
    snapshots: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 4 Wave 01 Sony VFD units.
    #[arg(long)]
    wave01_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 5 Wave 02 VFD EQ/spectrum units.
    #[arg(long)]
    wave02_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 4 Wave 03 car audio spectrum EQ units.
    #[arg(long)]
    wave03_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 4 Wave 04 Pioneer OEL & Sony Black-Panel/Mobile ES units.
    #[arg(long)]
    wave04_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 4 Wave 05 Alpine & Sony car spectrum decks.
    #[arg(long)]
    wave05_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 4 Wave 06 JDM car spectrum decks.
    #[arg(long)]
    wave06_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 4 Wave 07 competition car audio decks.
    #[arg(long)]
    wave07_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 3 Wave 08 JDM tower, R34 MFD & Wangan cockpit flagships.
    #[arg(long)]
    wave08_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 5 Wave 09 mastering/DJ/SDR/DPX units.
    #[arg(long)]
    wave09_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 5 Wave 10 mastering & harmonic consoles.
    #[arg(long)]
    wave10_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 6 Wave 11 3D RTA sculptures A.
    #[arg(long)]
    wave11_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 5 Wave 12 3D RTA sculptures B.
    #[arg(long)]
    wave12_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 5 Wave 13 stereo & scope units.
    #[arg(long)]
    wave13_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 4 Wave 14 stereo & CQT rosette scopes.
    #[arg(long)]
    wave14_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 5 Wave 15 Next-Gen Compute DSP consoles.
    #[arg(long)]
    wave15_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 5 Wave 16 Flagship consoles.
    #[arg(long)]
    wave16_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 23 Wave 17A Cohort A presets.
    #[arg(long)]
    wave17a_renders: bool,

    /// Render and validate 1920x1080 Tripod + Askew PNGs for all 22 Wave 17B Cohort B presets.
    #[arg(long)]
    wave17b_renders: bool,

    /// Run Wave 18A optical/plinth/ceremony gates and export 1920x1080 multi-plinth & Askew audit sheets.
    #[arg(long)]
    wave18a_renders: bool,

    /// Run Wave 18B Swiss telemetry, Dual-Kawase frosted glass & diegetic callout gates and export 1080p + 32:9 showcase PNGs.
    #[arg(long)]
    wave18b_renders: bool,

    /// Run Wave 19 DVR, Ghost Reference DNA & Watchmaker Exploded CAD gates and export 1080p + 32:9 showcase PNGs.
    #[arg(long)]
    wave19_renders: bool,

    /// Run Wave 20 Physical-Optics & Electro-Fluidic Quartet renders (8x 1920x1080 Tripod + Askew PNGs).
    #[arg(long)]
    wave20_renders: bool,

    /// Run Wave 21 Volumetric Voxel-Light Quartet + Exposed PCB & Flex-Circuit Duo renders (12x 1920x1080 Tripod + Askew PNGs).
    #[arg(long)]
    wave21_renders: bool,

    /// Run Wave 22 Refractive Caustic Duo + Organic Nature Fissure Trio renders (10x 1920x1080 Tripod + Askew PNGs).
    #[arg(long)]
    wave22_renders: bool,

    /// Run Precision Noir Kinematics, 6 Hero CAD silhouettes, Studio Persistence & F12 Gallery Capture suite (14x 1080p PNGs).
    #[arg(long)]
    kinematics_cad_renders: bool,

    /// Render the 11 mandatory 1920x1080 Phase 1 visual audit PNGs into artifacts/phase1_audit/.
    #[arg(long)]
    phase1_audit_renders: bool,

    /// Render the 5 mandatory high-resolution TA-E2000ESD visual audit PNGs into artifacts/ta_e2000_audit/.
    #[arg(long)]
    ta_e2000_audit_renders: bool,

    /// Render the 5 mandatory HiDPI UI & Nano-Banana decal visual audit PNGs into artifacts/ui_decal_audit/.
    #[arg(long)]
    ui_decal_audit_renders: bool,

    /// Render the 5K/5K2K native-pixel crispness audit PNGs & 1:1 crops into artifacts/5k_crispness_audit/.
    #[arg(long)]
    audit_5k_crispness: bool,

    /// Render the 6 mandatory 5K & 1080p TA-N77ES visual audit PNGs into artifacts/ta_n77es_audit/.
    #[arg(long)]
    ta_n77es_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p SEQ-711 visual audit PNGs into artifacts/seq_711_audit/.
    #[arg(long)]
    seq_711_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p Technics SH-8066 visual audit PNGs into artifacts/sh_8066_audit/.
    #[arg(long)]
    sh_8066_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p Sansui SE-9 visual audit PNGs into artifacts/se_9_audit/.
    #[arg(long)]
    se_9_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p Klark Teknik DN60 visual audit PNGs into artifacts/klark_dn60_audit/.
    #[arg(long)]
    klark_dn60_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p Pioneer DEX-P99RS visual audit PNGs into artifacts/pioneer_p99rs_audit/.
    #[arg(long)]
    pioneer_p99rs_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p Alpine CDA-9887 visual audit PNGs into artifacts/alpine_cda9887_audit/.
    #[arg(long)]
    alpine_cda9887_audit_renders: bool,

    /// Render the 6 mandatory 5K & 1080p Sony Mobile ES XR-C900 + XDP-4000X visual audit PNGs into artifacts/sony_xrc900_audit/.
    #[arg(long)]
    sony_xrc900_audit_renders: bool,

    /// Render the 5K & 1080p Kenwood eXcelon KDC-X969 visual audit PNGs (incl. all 4 FL modes & Emerald illum) into artifacts/kenwood_kdc_audit/.
    #[arg(long)]
    kenwood_kdc_audit_renders: bool,

    /// Render the 5K & 1080p Sony ES TA-E9000ES visual audit PNGs (incl. all 3 VFD modes & Dual-Bay ES showdown) into artifacts/ta_e9000_audit/.
    #[arg(long)]
    ta_e9000_audit_renders: bool,

    /// Render the 5K & 1080p Sony STR-D2020 visual audit PNGs (incl. TUNER, Mode 2 delay, & Dual-Bay charcoal stack) into artifacts/str_d2020_audit/.
    #[arg(long)]
    str_d2020_audit_renders: bool,

    /// Render the 5K & 1080p Sony TA-E1000ESD 3-Zone VFD visual audit PNGs (incl. Early Ref & Dual-Bay ES stack) into artifacts/ta_e1000_audit/.
    #[arg(long)]
    ta_e1000_audit_renders: bool,

    /// Render the 5K & 1080p Sony SEQ-333ES Dual 10+10 visual audit PNGs (incl. CHARACTER reverse & Dual-Bay ES stack) into artifacts/seq_333_audit/.
    #[arg(long)]
    seq_333_audit_renders: bool,

    /// Render the 5K & 1080p Sony SEQ-411 14-Fader visual audit PNGs (incl. bypass LEDs, 1:1 crops, Mode 2 curve, & Dual-Bay charcoal stack) into artifacts/seq_411_audit/.
    #[arg(long)]
    seq_411_audit_renders: bool,

    /// Render the 5K21, 1:1 crop, Dual-Bay Technics stack, F10 Strip, and silent zero-stop audit PNGs for 1992 Technics SH-GE90 into artifacts/ge90_audit/.
    #[arg(long)]
    ge90_audit_renders: bool,

    /// Render the 5K21, 1:1 crop, Dual-Bay Sony stack, F10 Strip, and silent zero-stop audit PNGs for 1987 Sony STR-AV850 into artifacts/str_av850_audit/.
    #[arg(long)]
    av850_audit_renders: bool,

    /// Render the 5K21, 1:1 crop, Dual-Bay Sony D-series stack, F10 Strip, and silent zero-stop audit PNGs for 1993 Sony STR-D1011S into artifacts/str_d1011s_audit/.
    #[arg(long)]
    d1011s_audit_renders: bool,

    /// Render the 5K21, 1:1 crop, Dual-Bay Sony champagne stack, F10 Strip, and silent zero-stop audit PNGs for 1995 Sony MHC-99ES into artifacts/mhc_99es_audit/.
    #[arg(long)]
    mhc99es_audit_renders: bool,

    /// Render and verify 5K Faceplate, 5K BareSpectrum, 1:1 crops, and 1080p Silent Zero-Stop for all 19 bespoke hardware units.
    #[arg(long)]
    audit_all_bespoke_units: bool,

    /// Render the 4 mandatory Dual-Bay 5K & Strip Mode visual audit PNGs into artifacts/dual_bay_audit/.
    #[arg(long)]
    dual_bay_5k_audit: bool,

    /// Render the Breakthrough Pass E1 5K vectorscope goniometer audit PNGs into artifacts/vectorscope_audit/.
    #[arg(long)]
    vectorscope_5k_audit: bool,

    /// Render the Breakthrough Pass E2 5K reassigned spectrogram audit PNGs into artifacts/spectrogram_audit/.
    #[arg(long)]
    spectrogram_5k_audit: bool,

    /// Render the Breakthrough Pass E3 5K BS.1770-4 / EBU R128 loudness & 4x true-peak audit PNGs into artifacts/loudness_audit/.
    #[arg(long)]
    loudness_5k_audit: bool,

    /// Render the Breakthrough Pass E4 5K DPO CRT oscilloscope audit PNGs into artifacts/scope_audit/.
    #[arg(long)]
    scope_5k_audit: bool,
}

fn main() {
    let cli = Cli::parse();
    let mut ran_any = false;

    if cli.fuzz_audio || cli.bench_throughput {
        ran_any = true;
        if let Err(err) = sonora_bench::run_all_stage_f2_gates(cli.frames, cli.bench_throughput) {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.verify_f3 {
        ran_any = true;
        if let Err(err) = sonora_bench::run_stage_f3_verification_gate() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.verify_f4 || cli.soak || cli.snapshots {
        ran_any = true;
        if let Err(err) = sonora_bench::run_stage_f4_verification_gate(cli.soak, cli.snapshots) {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave01_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave01_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave02_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave02_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave03_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave03_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave04_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave04_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave05_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave05_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave06_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave06_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave07_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave07_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave08_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave08_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave09_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave09_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave10_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave10_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave11_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave11_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave12_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave12_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave13_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave13_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave14_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave14_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave15_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave15_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave16_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave16_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave17a_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave17a_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave17b_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave17b_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave18a_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave18a_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave18b_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave18b_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave19_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave19_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave20_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave20_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave21_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave21_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.wave22_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_wave22_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.kinematics_cad_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_kinematics_cad_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.phase1_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_phase1_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.ta_e2000_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_ta_e2000_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.ui_decal_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_ui_decal_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.audit_5k_crispness {
        ran_any = true;
        if let Err(err) = sonora_bench::render_5k_crispness_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.ta_n77es_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_ta_n77es_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.str_d2020_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_str_d2020_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.ta_e1000_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_ta_e1000_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.seq_333_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_seq_333_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.seq_411_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_seq_411_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.ge90_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_ge90_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.av850_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_av850_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.d1011s_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_d1011s_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.mhc99es_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_mhc99es_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.seq_711_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_seq_711_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.sh_8066_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_sh_8066_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.se_9_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_se_9_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.klark_dn60_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_klark_dn60_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.pioneer_p99rs_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_pioneer_p99rs_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.audit_all_bespoke_units {
        ran_any = true;
        if let Err(err) = sonora_bench::render_all_bespoke_units_audit() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.alpine_cda9887_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_alpine_cda9887_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.sony_xrc900_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_sony_xrc900_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.kenwood_kdc_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_kenwood_kdc_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.ta_e9000_audit_renders {
        ran_any = true;
        if let Err(err) = sonora_bench::render_ta_e9000_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.dual_bay_5k_audit {
        ran_any = true;
        if let Err(err) = sonora_bench::render_dual_bay_5k_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.vectorscope_5k_audit {
        ran_any = true;
        if let Err(err) = sonora_bench::render_vectorscope_5k_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.spectrogram_5k_audit {
        ran_any = true;
        if let Err(err) = sonora_bench::render_spectrogram_5k_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.loudness_5k_audit {
        ran_any = true;
        if let Err(err) = sonora_bench::render_loudness_5k_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if cli.scope_5k_audit {
        ran_any = true;
        if let Err(err) = sonora_bench::render_scope_5k_audit_pngs() {
            eprintln!("[FAIL] {err}");
            std::process::exit(1);
        }
    }

    if !ran_any {
        println!("Run with --fuzz-audio, --verify-f3, --verify-f4 [--soak] [--snapshots], --dual-bay-5k-audit, --vectorscope-5k-audit, --spectrogram-5k-audit, --loudness-5k-audit, --scope-5k-audit, --audit-5k-crispness, --str-d2020-audit-renders, --ta-n77es-audit-renders, --ta-e1000-audit-renders, --seq-333-audit-renders, --seq-411-audit-renders, --seq-711-audit-renders, --sh-8066-audit-renders, --se-9-audit-renders, --klark-dn60-audit-renders, --pioneer-p99rs-audit-renders, --alpine-cda9887-audit-renders, --sony-xrc900-audit-renders, --kenwood-kdc-audit-renders, --ta-e9000-audit-renders, --ge90-audit-renders, --av850-audit-renders, --d1011s-audit-renders, --mhc99es-audit-renders, --audit-all-bespoke-units, --phase1-audit-renders, --ta-e2000-audit-renders, --ui-decal-audit-renders, --wave01-renders .. --wave16-renders, --wave17a-renders, --wave17b-renders, --wave18a-renders, --wave18b-renders, --wave19-renders, --wave20-renders, --wave21-renders, --wave22-renders, --kinematics-cad-renders.");
    }
}
