use super::*;
    use sonora_core::{GhostReferenceMode, SoundfieldVenue, SOURCE_DIRECT_LABEL};

    #[test]
    fn app_cold_boots_dry_even_with_wet_persisted_session() {
        let mut wet = DspChainState::default();
        wet.dsp_bypass = false;
        wet.reverb_wet = 0.5;
        wet.dbfb_enabled = true;
        wet.dbfb_gain_db = 8.0;
        wet.graphic_eq_db = [6.0; 10];
        wet.soundfield = SoundfieldVenue::Hall1.default_params();

        let app = SonoraApp::new_headless(48_000, SynthSignalMode::ReferenceMasterMix, Some(&wet), false);
        assert!(app.state.is_source_direct_dry());
        assert_eq!(app.operating_label(), SOURCE_DIRECT_LABEL);
        assert!(app.dsp_command().is_dsp_bypassed());
    }

    #[test]
    fn app_shift_b_latches_dry_and_uploads_group0() {
        let mut app = SonoraApp::new_headless(48_000, SynthSignalMode::ReferenceMasterMix, None, false);
        app.dsp_command().set_soundfield(SoundfieldVenue::Hall1.default_params());
        app.dsp_command().set_reverb_wet(0.45);
        app.dsp_command().set_dbfb(true, 6.0);
        app.dsp_command().apply_eq_command(EqBandCommand::SetGraphicBand {
            band: 0,
            gain_db: 9.0,
        });

        let mut buf = [[0.0_f32; 2]; 2048];
        app.audio.pump_headless_synth(&mut buf);
        let wet_snap = app.tick_frame().clone();
        assert!(!wet_snap.dsp_bypass);
        assert!(wet_snap.all_floats_finite());

        assert_eq!(
            app.handle_key_event(KeyEvent::shift_b()),
            Some(GlobalCommand::PanicBypassSourceDirect)
        );
        assert!(app.state.is_source_direct_dry());
        assert!(app.dsp_command().is_dsp_bypassed());

        let mut tail = [[0.0_f32; 2]; 512];
        app.audio.pump_headless_buffer(&mut tail);
        assert_eq!(tail[511], [0.0, 0.0]);
        let dry_snap = app.tick_frame();
        assert!(dry_snap.dsp_bypass);
        assert!(dry_snap.all_floats_finite());
    }

    #[test]
    fn app_shift_l_cycles_four_plinths_without_altering_dry_audio() {
        let mut app = SonoraApp::new_headless(48_000, SynthSignalMode::ReferenceMasterMix, None, false);
        assert_eq!(app.studio_plinth, StudioPlinthProfile::ObsidianSlate);
        assert!(app.state.is_source_direct_dry());

        let expected = [
            StudioPlinthProfile::KissatenWalnut,
            StudioPlinthProfile::CleanroomTitanium,
            StudioPlinthProfile::OledMidnightVoid,
            StudioPlinthProfile::ObsidianSlate,
        ];
        for exp in expected {
            assert_eq!(
                app.handle_key_event(KeyEvent::shift_l()),
                Some(GlobalCommand::CycleStudioPlinth)
            );
            assert_eq!(app.studio_plinth, exp);
            assert!(app.state.is_source_direct_dry());
            assert!(app.dsp_command().is_dsp_bypassed());
        }
    }

    #[test]
    fn app_wave19_dvr_ghost_ref_and_explode_preserve_source_direct() {
        let mut app = SonoraApp::new_headless(48_000, SynthSignalMode::ReferenceMasterMix, None, false);
        let mut buf = [[0.0_f32; 2]; 1024];
        for _ in 0..5 {
            app.audio.pump_headless_synth(&mut buf);
            let _ = app.tick_frame();
        }
        assert_eq!(app.dvr.len(), 5);
        assert!(app.dvr.is_live());

        app.toggle_dvr_freeze();
        assert!(!app.dvr.is_live());
        app.step_dvr(-2);
        assert_eq!(app.dvr.cursor_frames_back(), 2);
        let frozen_seq = app.tick_frame().frame_seq;
        // Pushing while frozen must not advance displayed historical frame
        app.audio.pump_headless_synth(&mut buf);
        assert_eq!(app.tick_frame().frame_seq, frozen_seq);
        app.resume_dvr_live();
        assert!(app.dvr.is_live());

        assert_eq!(
            app.handle_key_event(KeyEvent::ctrl_r()),
            Some(GlobalCommand::CycleGhostReference)
        );
        assert_eq!(app.ghost_ref.mode(), GhostReferenceMode::HarmanNeutralMaster);
        assert_eq!(
            app.handle_key_event(KeyEvent::shift_r()),
            Some(GlobalCommand::CaptureGhostReference)
        );
        assert_eq!(app.ghost_ref.mode(), GhostReferenceMode::CapturedLiveTrack);
        assert!(app.ghost_ref.has_captured());
        assert!(app.toggle_exploded_view());
        assert_eq!(app.ui_state.explode_t, 1.0);
        assert!(app.state.is_source_direct_dry());
        assert!(app.dsp_command().is_dsp_bypassed());
    }

    #[test]
    fn loading_any_sonora_studio_json_preserves_cold_boot_source_direct_dry() {
        let unique = format!(
            "sonora_studio_cfg_test_{}_{}.json",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        );
        let tmp_path = std::env::temp_dir().join(unique);
        let raw_json = r#"{
  "last_preset_id": "car-sony-mobile-es",
  "last_plinth_kind": "kissaten_walnut",
  "favorites": ["car-sony-mobile-es", "sansui-se9-servo"],
  "per_preset_params": { "car-sony-mobile-es": [0.2, 0.8, 0.65] },
  "scenes": [
    {
      "name": "SCENE 01",
      "preset_id": "sansui-se9-servo",
      "plinth_kind": "cleanroom_titanium",
      "custom_params": [0.15, 0.85, 0.45],
      "camera_yaw_rad": 0.42,
      "camera_pitch_rad": -0.22,
      "camera_distance": 0.72,
      "ghost_ref_mode": "harman_neutral_master"
    },
    null, null, null, null, null, null, null
  ],
  "dsp_bypass": false,
  "reverb_wet": 0.9,
  "eq_active": true
}"#;
        std::fs::write(&tmp_path, raw_json).expect("write temp config");

        let mut app = SonoraApp::new_headless(48_000, SynthSignalMode::ReferenceMasterMix, None, false);
        app.load_studio_config_from_store(StudioConfigStore::open_path(tmp_path.clone()))
            .expect("load studio config");
        let _ = std::fs::remove_file(&tmp_path);

        assert!(app.state.is_source_direct_dry());
        assert!(app.dsp_command().is_dsp_bypassed());
        assert_eq!(app.operating_label(), SOURCE_DIRECT_LABEL);
        assert_eq!(app.active_preset().id, "car-sony-mobile-es");
        assert_eq!(app.studio_plinth, StudioPlinthProfile::KissatenWalnut);
        assert!(app.ui_state.favorites.contains("car-sony-mobile-es"));
        assert!(app.ui_state.favorites.contains("sansui-se9-servo"));
        assert!(app.ui_state.scene_slots[0].is_some());
    }

    #[test]
    fn scene_slot_save_and_recall_glides_camera_and_preserves_dry_audio() {
        let mut app = SonoraApp::new_headless(48_000, SynthSignalMode::ReferenceMasterMix, None, false);
        let es_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == "car-sony-mobile-es")
            .expect("car-sony-mobile-es exists");
        app.select_preset(es_idx);
        app.studio_plinth = StudioPlinthProfile::CleanroomTitanium;
        app.ghost_ref.set_mode(GhostReferenceMode::HarmanNeutralMaster, None);
        app.apply_custom_params_array([0.25, 0.75, 0.90]);
        let saved_params = app.current_custom_params_array();
        app.camera.orbit_pixels(120.0, -40.0);
        for _ in 0..45 {
            app.camera.tick(1.0 / 60.0);
        }
        let saved_yaw = app.camera.yaw_rad;
        let saved_pitch = app.camera.pitch_rad;
        let saved_dist = app.camera.distance;

        let slot = app.save_scene_slot(0).expect("save scene 0");
        assert_eq!(slot.preset_id, "car-sony-mobile-es");
        assert!(app.ui_state.status_flash.is_some());

        // Switch away to a completely different preset & plinth
        let other_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == "sansui-se9-servo")
            .expect("sansui-se9-servo exists");
        app.select_preset(other_idx);
        app.studio_plinth = StudioPlinthProfile::ObsidianSlate;
        app.ghost_ref.set_mode(GhostReferenceMode::Off, None);

        assert!(app.recall_scene_slot(0, None, false));
        for _ in 0..180 {
            app.camera.tick(1.0 / 60.0);
        }
        assert_eq!(app.active_preset().id, "car-sony-mobile-es");
        assert_eq!(app.studio_plinth, StudioPlinthProfile::CleanroomTitanium);
        assert_eq!(app.ghost_ref.mode(), GhostReferenceMode::HarmanNeutralMaster);
        assert!((app.camera.yaw_rad - saved_yaw).abs() < 1e-3);
        assert!((app.camera.pitch_rad - saved_pitch).abs() < 1e-3);
        assert!((app.camera.distance - saved_dist).abs() < 1e-3);
        for i in 0..3 {
            assert!((app.current_custom_params_array()[i] - saved_params[i]).abs() < 0.05);
        }
        assert!(app.state.is_source_direct_dry());
        assert!(app.dsp_command().is_dsp_bypassed());
    }

    #[test]
    fn default_presentation_mode_enables_only_bespoke_units() {
        for p in PRESET_CATALOG {
            let expected = if matches!(
                p.id,
                "hw-str-d2020"
                    | "hw-ta-e1000"
                    | "hw-ta-e2000"
                    | "hw-sony-str-d1011s"
                    | "hw-str-av850"
                    | "hw-seq-333"
                    | "hw-seq-711"
                    | "hw-seq-411"
                    | "hw-sony-mhc-99es"
                    | "technics-vfd"
                    | "car-sony-xe744"
                    | "car-sony-xe90mk2"
                    | "car-alpine-3331"
                    | "car-pioneer-carrozzeria"
                    | "car-pioneer-oel"
                    | "car-pioneer-p99rs"
                    | "car-sony-blackpanel"
                    | "car-sony-xr-c900"
                    | "car-alpine-7909"
                    | "car-alpine-cda9887"
                    | "car-kenwood-kdc"
                    | "sony-up897-thermal"
                    | "sansui-se9-servo"
                    | "technics-sh8066-touch"
                    | "klark-dn60-rt60"
                    | "sony-rolly-kinetic"
                    | "pcb-enig-bus-rta"
                    | "pcb-kapton-flex-asic"
                    | "hw-ta-n77"
                    | "hw-ta-e9000"
            ) {
                PresentationMode::FrontFaceplate2D
            } else {
                PresentationMode::BareSpectrum
            };
            assert_eq!(default_preset_presentation_mode(p), expected, "preset {}", p.id);
        }
    }

    #[test]
    fn catalog_bespoke_flag_matches_renderer_registry() {
        let mut true_count = 0usize;
        let mut false_count = 0usize;
        for p in PRESET_CATALOG {
            assert_eq!(
                p.has_bespoke_faceplate,
                sonora_render::is_registered_bespoke_faceplate(p.id),
                "has_bespoke_faceplate mismatch for preset {}",
                p.id
            );
            if p.has_bespoke_faceplate {
                true_count += 1;
            } else {
                false_count += 1;
            }
        }
        assert_eq!(true_count, 30);
        assert_eq!(false_count, 62);
    }

    #[test]
    fn strip_window_geometry_docks_cleanly_at_1080p_and_5k() {
        // 5120x1440 primary monitor
        let (sx, sy, sw, sh) =
            compute_strip_window_geometry((0, 0), (5120, 1440), false, StripDockMode::BottomStrip);
        assert_eq!(sh, 389);
        assert_eq!(sw, 2355);
        assert_eq!(sx, (5120 - 2355) / 2);
        assert_eq!(sy, 1440 - 389 - 48);

        let (dx, dy, dw, dh) =
            compute_strip_window_geometry((0, 0), (5120, 1440), true, StripDockMode::TopStrip);
        assert_eq!(dh, 389);
        assert_eq!(dw, 4506);
        assert_eq!(dx, (5120 - 4506) / 2);
        assert_eq!(dy, 8);

        // 1920x1080 monitor clamps height to >= 320 and width to <= monitor width
        let (lx, ly, lw, lh) =
            compute_strip_window_geometry((100, 50), (1920, 1080), false, StripDockMode::BottomStrip);
        assert_eq!(lh, 320);
        assert_eq!(lw, 1120);
        assert_eq!(lx, 100 + (1920 - 1120) / 2);
        assert_eq!(ly, 50 + 1080 - 320 - 48);

        let (ldx, ldy, ldw, ldh) =
            compute_strip_window_geometry((-1920, 0), (1920, 1080), true, StripDockMode::TopStrip);
        assert_eq!(ldh, 320);
        assert_eq!(ldw, 1920);
        assert_eq!(ldx, -1920);
        assert_eq!(ldy, 8);
    }

