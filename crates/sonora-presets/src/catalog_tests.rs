use super::*;
use sonora_core::PresentationMode;

#[test]
fn catalog_exposes_seventy_five_bespoke_presets_without_diagnostic_placeholders() {
    assert_eq!(PRESET_CATALOG.len(), 92, "expected 92 active bespoke presets");
    for id in F4_GOLDEN_IDS {
        assert!(
            find_preset_by_id(id).is_some(),
            "missing golden F4 preset {id}"
        );
    }
    for id in WAVE01_SONY_IDS {
        assert!(
            find_preset_by_id(id).is_some(),
            "missing Wave 01 Sony preset {id}"
        );
    }
    for id in WAVE02_SPECTRUM_IDS {
        assert!(
            find_preset_by_id(id).is_some(),
            "missing Wave 02 spectrum preset {id}"
        );
    }
    for id in WAVE03_CAR_IDS {
        assert!(
            find_preset_by_id(id).is_some(),
            "missing Wave 03 car audio preset {id}"
        );
    }
    for id in WAVE04_CAR_IDS {
        assert!(
            find_preset_by_id(id).is_some(),
            "missing Wave 04 car audio OEL preset {id}"
        );
    }
    for id in WAVE05_CAR_IDS {
        assert!(
            find_preset_by_id(id).is_some(),
            "missing Wave 05 car audio preset {id}"
        );
    }
    for id in WAVE06_CAR_IDS {
        assert!(
            find_preset_by_id(id).is_some(),
            "missing Wave 06 car audio preset {id}"
        );
    }
    for id in WAVE07_CAR_IDS {
        assert!(
            find_preset_by_id(id).is_some(),
            "missing Wave 07 car audio preset {id}"
        );
    }
    for id in WAVE08_AUTOMOTIVE_IDS {
        assert!(
            find_preset_by_id(id).is_some(),
            "missing Wave 08 automotive preset {id}"
        );
    }
    for id in WAVE09_MASTERING_IDS {
        assert!(
            find_preset_by_id(id).is_some(),
            "missing Wave 09 mastering preset {id}"
        );
    }
    for id in WAVE10_MASTERING_IDS {
        assert!(
            find_preset_by_id(id).is_some(),
            "missing Wave 10 mastering preset {id}"
        );
    }
    for id in WAVE11_RTA_IDS {
        let p = find_preset_by_id(id)
            .unwrap_or_else(|| panic!("missing Wave 11 RTA sculpture preset {id}"));
        assert_eq!(
            p.params.len(),
            3,
            "Wave 11 preset {id} must declare exactly 3 functional Shift+A params"
        );
    }
    for id in WAVE12_RTA_IDS {
        let p = find_preset_by_id(id)
            .unwrap_or_else(|| panic!("missing Wave 12 RTA sculpture preset {id}"));
        assert_eq!(
            p.params.len(),
            3,
            "Wave 12 preset {id} must declare exactly 3 functional Shift+A params"
        );
    }
    for id in WAVE13_SCOPE_IDS {
        let p = find_preset_by_id(id)
            .unwrap_or_else(|| panic!("missing Wave 13 stereo & scope preset {id}"));
        assert_eq!(
            p.params.len(),
            3,
            "Wave 13 preset {id} must declare exactly 3 functional Shift+A params"
        );
    }
    for id in WAVE14_SCOPE_IDS {
        let p = find_preset_by_id(id)
            .unwrap_or_else(|| panic!("missing Wave 14 stereo & CQT scope preset {id}"));
        assert_eq!(
            p.params.len(),
            3,
            "Wave 14 preset {id} must declare exactly 3 functional Shift+A params"
        );
    }
    for id in WAVE15_NDSP_IDS {
        let p = find_preset_by_id(id)
            .unwrap_or_else(|| panic!("missing Wave 15 Next-Gen DSP preset {id}"));
        assert_eq!(
            p.params.len(),
            3,
            "Wave 15 preset {id} must declare exactly 3 functional Shift+A params"
        );
    }
    for id in WAVE16_FLAGSHIP_IDS {
        let p = find_preset_by_id(id)
            .unwrap_or_else(|| panic!("missing Wave 16 Flagship preset {id}"));
        assert_eq!(
            p.params.len(),
            3,
            "Wave 16 preset {id} must declare exactly 3 functional Shift+A params"
        );
    }
    for id in WAVE20_PHYSICAL_OPTICS_IDS {
        let p = find_preset_by_id(id)
            .unwrap_or_else(|| panic!("missing Wave 20 Physical-Optics preset {id}"));
        assert_eq!(
            p.params.len(),
            3,
            "Wave 20 preset {id} must declare exactly 3 functional Shift+A params"
        );
    }
    for id in WAVE21_VOXEL_PCB_IDS {
        let p = find_preset_by_id(id)
            .unwrap_or_else(|| panic!("missing Wave 21 Voxel/PCB preset {id}"));
        assert_eq!(
            p.params.len(),
            3,
            "Wave 21 preset {id} must declare exactly 3 functional Shift+A params"
        );
    }
    for id in WAVE22_CAUSTIC_NATURE_IDS {
        let p = find_preset_by_id(id)
            .unwrap_or_else(|| panic!("missing Wave 22 Caustic/Nature preset {id}"));
        assert_eq!(
            p.params.len(),
            3,
            "Wave 22 preset {id} must declare exactly 3 functional Shift+A params"
        );
    }
    assert_eq!(WAVE17A_COHORT_A_IDS.len(), 23);
    assert_eq!(WAVE17B_COHORT_B_IDS.len(), 22);
    assert_eq!(WAVE17A_COHORT_A_IDS.len() + WAVE17B_COHORT_B_IDS.len(), 45);
    for (i, &id) in WAVE17A_COHORT_A_IDS.iter().enumerate() {
        assert_eq!(
            PRESET_CATALOG[i].id, id,
            "PRESET_CATALOG[{i}] must match WAVE17A_COHORT_A_IDS[{i}]"
        );
        assert_eq!(
            PRESET_CATALOG[i].params.len(),
            3,
            "Wave 17A Cohort A preset {id} must declare exactly 3 functional Shift+A params"
        );
    }
    for (j, &id) in WAVE17B_COHORT_B_IDS.iter().enumerate() {
        let idx = 23 + j;
        assert_eq!(
            PRESET_CATALOG[idx].id, id,
            "PRESET_CATALOG[{idx}] must match WAVE17B_COHORT_B_IDS[{j}]"
        );
        assert_eq!(
            PRESET_CATALOG[idx].params.len(),
            3,
            "Wave 17B Cohort B preset {id} must declare exactly 3 functional Shift+A params"
        );
    }
    for p in PRESET_CATALOG {
        assert_eq!(
            p.params.len(),
            3,
            "preset {} must declare exactly 3 functional Shift+A params (100% catalog parity)",
            p.id
        );
    }
    for diag_id in ["f3-diagnostic-pbr", "sony-es-ta-e9000", "car-pioneer-oel-p99"] {
        assert!(
            find_preset_by_id(diag_id).is_none(),
            "diagnostic placeholder {diag_id} must not appear in user-facing PRESET_CATALOG"
        );
    }
    assert!(F3_DIAGNOSTIC_PRESET.glb_path.is_none());
    assert!(F3_DIAGNOSTIC_ES_PRESET.glb_path.is_none());
    assert!(F3_DIAGNOSTIC_CAR_PRESET.glb_path.is_none());

    for p in PRESET_CATALOG {
        assert!(
            p.glb_path.is_none(),
            "retired 3D GLB path must be None in native-DPI 2D/2.5D mode for {}",
            p.id
        );
    }
    assert!(!presets_in_realm(VisualRealm::SonyEsHeritage).is_empty());
    assert!(!presets_in_realm(VisualRealm::CarAudioOel).is_empty());
    assert!(!presets_in_realm(VisualRealm::SoundArt).is_empty());
    assert!(!presets_in_realm(VisualRealm::LabMastering).is_empty());
    assert!(!presets_in_realm(VisualRealm::HarmonicOptics).is_empty());
    assert!(!presets_in_realm(VisualRealm::KineticPhysics).is_empty());
    assert!(!presets_in_realm(VisualRealm::OpticalShaders).is_empty());

    let fp_true = PRESET_CATALOG.iter().filter(|p| p.has_physical_faceplate).count();
    let fp_false = PRESET_CATALOG.iter().filter(|p| !p.has_physical_faceplate).count();
    assert_eq!(PRESET_CATALOG.len(), 92);
    assert_eq!(fp_true, 40, "expected exactly 40 physical-faceplate presets");
    assert_eq!(fp_false, 52, "expected exactly 52 bare-spectrum presets");
    for p in PRESET_CATALOG {
        if p.has_physical_faceplate {
            assert_eq!(
                p.effective_presentation_mode(PresentationMode::FrontFaceplate2D),
                PresentationMode::FrontFaceplate2D
            );
            assert_eq!(
                p.effective_presentation_mode(PresentationMode::BareSpectrum),
                PresentationMode::BareSpectrum
            );
            let _ = preset_faceplate_profile(p);
        } else {
            assert_eq!(
                p.effective_presentation_mode(PresentationMode::FrontFaceplate2D),
                PresentationMode::BareSpectrum
            );
        }
    }
}

#[test]
fn preset_catalog_preserves_exact_92_index_order() {
    let expected: [&str; 92] = [
        "hw-str-d2020", "cin3d-brutalist-sanctuary", "minimeters-quad", "hw-ta-e1000",
        "hw-ta-e2000", "hw-sony-str-d1011s", "hw-str-av850", "hw-seq-333",
        "hw-seq-711", "hw-seq-411", "hw-sony-mhc-99es", "technics-vfd",
        "car-sony-xe744", "car-sony-xe90mk2", "car-alpine-3331", "car-pioneer-carrozzeria",
        "car-pioneer-oel", "car-pioneer-p99rs", "car-sony-blackpanel", "car-sony-xr-c900",
        "car-alpine-7909", "car-alpine-cda9887", "car-sony-cdx-m8800", "car-sony-mobile-es",
        "car-sony-xe8mk2", "car-sony-xplod-m630", "car-alpine-cda7930", "car-pioneer-deh-p9400mp",
        "car-jvc-kameleon", "car-kenwood-kdc", "car-eclipse-dsp", "car-audiocontrol-eqs",
        "car-jdm-tower", "auto8-r34mfd", "cin3d-wangan-cockpit", "spec-rtsa-dpx",
        "rgb-waveform", "tele-sdr-waterfall", "harmonic-spiral", "tonal-balance",
        "loudness-radar", "spectrogram", "vectorscope", "multiband-correlometer",
        "tonnetz-harmony", "glacier", "tungsten", "obsidian",
        "prism-silk", "dieter", "classic-hifi", "horizon-line",
        "velvet-pulse", "blueprint", "liquid-silk", "ridge-horizon",
        "polar-stereo", "bifrost", "stereo-cascade", "phosphor-scope",
        "solaris", "deep-current", "orbital-halo", "ember-glow",
        "melodic-bloom", "ndsp-stems", "ndsp-waterfall", "ndsp-overtones",
        "ndsp-iso226", "ndsp-transient", "sony-up897-thermal", "sansui-se9-servo",
        "technics-sh8066-touch", "klark-dn60-rt60", "sony-rolly-kinetic", "fluid-matrix-rta",
        "kinetic-flipdot-rta", "phys-ultrasonic-levitator", "optics-fiber-magiceye", "voxel-pulse-void",
        "voxel-noir-shadowbox", "voxel-horizon-mirror", "voxel-crystal-strata", "pcb-enig-bus-rta",
        "pcb-kapton-flex-asic", "caustic-granite-river", "caustic-borosilicate-organ", "nature-basalt-magma",
        "nature-onyx-vein", "nature-biolum-bark", "hw-ta-n77", "hw-ta-e9000",
    ];
    let actual: Vec<&str> = PRESET_CATALOG.iter().map(|p| p.id).collect();
    assert_eq!(actual.as_slice(), &expected);
    assert_eq!(PRESET_CATALOG.iter().filter(|p| p.has_physical_faceplate).count(), 40);
    assert_eq!(PRESET_CATALOG.iter().filter(|p| p.has_bespoke_faceplate).count(), 30);
    assert_eq!(PRESET_CATALOG.iter().filter(|p| !p.has_bespoke_faceplate).count(), 62);
    let fhp = &PRESET_CATALOG[15];
    assert_eq!(fhp.id, "car-pioneer-carrozzeria");
    assert!(fhp.has_bespoke_faceplate);
    assert_eq!(fhp.params.len(), 3);
    let param_ids: Vec<&str> = fhp.params.iter().map(|d| d.id).collect();
    assert_eq!(param_ids, vec!["fhp999_disp_theater", "fhp999_sfc_mode", "fhp999_oel_dimmer"]);
    let p86 = &PRESET_CATALOG[16];
    assert_eq!(p86.id, "car-pioneer-oel");
    assert!(p86.has_bespoke_faceplate);
    assert_eq!(p86.material_set, "satin_black_hairline_aluminum");
    assert_eq!(p86.params.len(), 3);
    let p86_ids: Vec<&str> = p86.params.iter().map(|d| d.id).collect();
    assert_eq!(p86_ids, vec!["p8600_oel_mode", "p8600_easy_eq", "p8600_oel_brightness"]);
    let m600 = &PRESET_CATALOG[18];
    assert_eq!(m600.id, "car-sony-blackpanel");
    assert!(m600.has_bespoke_faceplate);
    assert_eq!(m600.material_set, "satin_black_hairline_aluminum");
    assert_eq!(m600.params.len(), 3);
    let m600_ids: Vec<&str> = m600.params.iter().map(|d| d.id).collect();
    assert_eq!(m600_ids, vec!["m600_abp_pattern", "m600_dbass_level", "m600_dso_stage"]);
    let a7909 = &PRESET_CATALOG[20];
    assert_eq!(a7909.id, "car-alpine-7909");
    assert!(a7909.has_bespoke_faceplate);
    assert_eq!(a7909.material_set, "satin_black_hairline_aluminum");
    assert_eq!(a7909.params.len(), 3);
    let a7909_ids: Vec<&str> = a7909.params.iter().map(|d| d.id).collect();
    assert_eq!(a7909_ids, vec!["a7909_sfc_venue", "a7909_disp_mode", "a7909_blackout_dim"]);
}

#[test]
fn default_companion_preset_pairs_matched_units_cleanly() {
    assert_eq!(default_companion_preset_id("hw-str-d2020"), "hw-seq-711");
    assert_eq!(default_companion_preset_id("hw-sony-str-d1011s"), "hw-str-d2020");
    assert_eq!(default_companion_preset_id("hw-str-av850"), "hw-seq-411");
    assert_eq!(default_companion_preset_id("hw-ta-e1000"), "hw-seq-333");
    assert_eq!(default_companion_preset_id("hw-ta-e2000"), "hw-ta-n77");
    assert_eq!(default_companion_preset_id("hw-ta-n77"), "hw-ta-e2000");
    assert_eq!(default_companion_preset_id("hw-ta-e9000"), "hw-ta-e2000");
    assert_eq!(default_companion_preset_id("hw-seq-333"), "hw-ta-n77");
    assert_eq!(default_companion_preset_id("hw-seq-711"), "hw-ta-n77");
    assert_eq!(default_companion_preset_id("hw-seq-411"), "hw-str-d2020");
    assert_eq!(default_companion_preset_id("hw-sony-mhc-99es"), "hw-ta-e9000");
    assert_eq!(default_companion_preset_id("technics-vfd"), "technics-sh8066-touch");
    assert_eq!(default_companion_preset_id("technics-sh8066-touch"), "sansui-se9-servo");
    assert_eq!(default_companion_preset_id("sansui-se9-servo"), "technics-sh8066-touch");
    assert_eq!(default_companion_preset_id("sony-up897-thermal"), "klark-dn60-rt60");
    assert_eq!(default_companion_preset_id("sony-rolly-kinetic"), "hw-sony-mhc-99es");
    assert_eq!(default_companion_preset_id("pcb-enig-bus-rta"), "sony-up897-thermal");
    assert_eq!(default_companion_preset_id("pcb-kapton-flex-asic"), "pcb-enig-bus-rta");
    assert_eq!(default_companion_preset_id("klark-dn60-rt60"), "vectorscope");
    assert_eq!(default_companion_preset_id("car-sony-xe744"), "car-sony-xr-c900");
    assert_eq!(default_companion_preset_id("car-sony-xe90mk2"), "car-sony-xe744");
    assert_eq!(default_companion_preset_id("car-alpine-3331"), "car-alpine-cda9887");
    assert_eq!(default_companion_preset_id("car-alpine-7909"), "car-alpine-3331");
    assert_eq!(default_companion_preset_id("car-pioneer-carrozzeria"), "car-pioneer-p99rs");
    assert_eq!(default_companion_preset_id("car-pioneer-oel"), "car-pioneer-p99rs");
    assert_eq!(default_companion_preset_id("car-pioneer-p99rs"), "car-alpine-cda9887");
    assert_eq!(default_companion_preset_id("car-sony-blackpanel"), "car-sony-xr-c900");
    assert_eq!(default_companion_preset_id("car-sony-xr-c900"), "car-pioneer-p99rs");
    assert_eq!(default_companion_preset_id("car-alpine-cda9887"), "car-pioneer-p99rs");
    assert_eq!(default_companion_preset_id("car-kenwood-kdc"), "car-alpine-cda9887");
    assert_eq!(default_companion_preset_id("vectorscope"), "phosphor-scope");
    assert_eq!(default_companion_preset_id("phosphor-scope"), "vectorscope");
    assert_eq!(default_companion_preset_id("spectrogram"), "loudness-radar");
    assert_eq!(default_companion_preset_id("loudness-radar"), "spectrogram");
    assert_eq!(default_companion_preset_id("glacier"), "hw-ta-n77");
    for p in PRESET_CATALOG {
        let comp = default_companion_preset_id(p.id);
        assert_ne!(comp, p.id, "companion for {} must differ from itself", p.id);
        assert!(find_preset_by_id(comp).is_some(), "companion {comp} missing for {}", p.id);
    }
}
