use std::path::Path;
use std::time::Instant;

use glam::{Vec3, Vec4};
use sonora_app::SonoraApp;
use sonora_audio::{AudioAnalyzer, ReferenceMasteringSynthesizer, SynthSignalMode};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, DspChainState, EqOverlayMode, SoundfieldVenue,
    TripodOrbitCamera,
};
use sonora_presets::{PRESET_CATALOG, WAVE12_RTA_IDS};
use sonora_render::{ray_intersect_controls, ControlAction, SonoraRenderer};
use sonora_ui::{StudioUiOverlay, StudioUiState};

const SAMPLE_RATE: u32 = 48_000;

fn project_world_to_px(cam: &TripodOrbitCamera, p: Vec3, w: f32, h: f32) -> (f32, f32) {
    let clip = cam.view_proj_matrix(w / h) * Vec4::new(p.x, p.y, p.z, 1.0);
    let ndc = clip.truncate() / clip.w;
    ((ndc.x * 0.5 + 0.5) * w, (0.5 - ndc.y * 0.5) * h)
}

fn make_quiet_and_loud_snapshots() -> (AudioFrameSnapshot, AudioFrameSnapshot) {
    let mut quiet = AudioFrameSnapshot::default();
    let mut loud = AudioFrameSnapshot::default();
    for i in 0..128 {
        quiet.bands_128_mid[i] = 0.02;
        quiet.bands_128_l[i] = 0.02;
        quiet.bands_128_r[i] = 0.02;
        quiet.bands_128_side[i] = 0.01;
        loud.bands_128_mid[i] = 0.84;
        loud.bands_128_l[i] = 0.88;
        loud.bands_128_r[i] = 0.78;
        loud.bands_128_side[i] = 0.55;
    }
    for i in 0..84 {
        quiet.cqt_84[i] = 0.02;
        quiet.cqt_harmonic_84[i] = 0.02;
        quiet.cqt_percussive_84[i] = 0.01;
        loud.cqt_84[i] = 0.80;
        loud.cqt_harmonic_84[i] = 0.76;
        loud.cqt_percussive_84[i] = 0.72;
    }
    loud.fast_transient = 0.82;
    loud.crest_factor_db = 9.0;
    (quiet, loud)
}

fn make_peaked_snapshot(band_128_idx: usize, cqt_idx: usize) -> AudioFrameSnapshot {
    let mut snap = AudioFrameSnapshot::default();
    for i in 0..128 {
        let d = (i as f32 - band_128_idx as f32).abs();
        snap.bands_128_mid[i] = (0.04 + 0.94 * (-d * d / 8.0).exp()).clamp(0.0, 1.0);
        snap.bands_128_l[i] = snap.bands_128_mid[i];
        snap.bands_128_r[i] = snap.bands_128_mid[i];
    }
    for i in 0..84 {
        let d = (i as f32 - cqt_idx as f32).abs();
        snap.cqt_84[i] = (0.04 + 0.90 * (-d * d / 6.0).exp()).clamp(0.0, 1.0);
    }
    snap
}

/// Wave 12 verification suite: DisplayControllerRegistry mounting, raycast controls, Shift+A live
/// parameter wiring, `blueprint` `Cursor_Rule` auto peak tracking & manual drag override,
/// `liquid-silk` 64-rib specular mercury articulation, `DiegeticBounceLight`, and NaN=0 HDR checks.
pub fn run_wave12_suite_gates(
    renderer: &mut SonoraRenderer,
    _snap: &AudioFrameSnapshot,
) -> Result<(), String> {
    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave12_gate_out"),
        size: wgpu::Extent3d {
            width: 1280,
            height: 720,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let (quiet_snap, loud_snap) = make_quiet_and_loud_snapshots();

    for w_id in WAVE12_RTA_IDS {
        let preset_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == w_id)
            .ok_or_else(|| format!("missing Wave 12 preset {w_id}"))?;
        let preset = &PRESET_CATALOG[preset_idx];
        renderer.load_preset(preset)?;
        if renderer.active_controller.is_none() {
            return Err(format!("{w_id}: DisplayControllerRegistry did not mount controller"));
        }

        let w_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or_else(|| format!("{w_id}: missing active_scene"))?
            .controls
            .clone();
        if w_ctrls.len() < 4 {
            return Err(format!("{w_id}: expected >= 4 interactive controls, found {}", w_ctrls.len()));
        }

        // Assert zero overlapping 3D control AABBs
        for (i, a) in w_ctrls.iter().enumerate() {
            for b in &w_ctrls[i + 1..] {
                let overlap = a.min.x < b.max.x
                    && a.max.x > b.min.x
                    && a.min.y < b.max.y
                    && a.max.y > b.min.y
                    && a.min.z < b.max.z
                    && a.max.z > b.min.z;
                if overlap {
                    return Err(format!("{w_id}: overlapping control AABBs {} & {}", a.name, b.name));
                }
            }
        }

        // Raycast all controls from 1920x1080 Tripod screen space (fire stateful toggles at most once)
        let mut w_app = SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        w_app.select_preset(preset_idx);
        let mut fired_dbfb = false;
        let mut fired_surr = false;
        let mut fired_bypass = false;
        let mut fired_flat = false;

        for ctrl in &w_ctrls {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
            match hit.action {
                ControlAction::ToggleDbfb => {
                    if !fired_dbfb {
                        w_app.apply_control_action(hit.action, 1.0);
                        fired_dbfb = true;
                    }
                }
                ControlAction::ToggleSurround => {
                    if !fired_surr {
                        w_app.apply_control_action(hit.action, 1.0);
                        fired_surr = true;
                    }
                }
                ControlAction::ToggleBypass => {
                    if !fired_bypass {
                        w_app.apply_control_action(hit.action, 1.0);
                        fired_bypass = true;
                    }
                }
                ControlAction::EqFlat => {
                    if !fired_flat {
                        w_app.apply_control_action(hit.action, 1.0);
                        fired_flat = true;
                    }
                }
                other => w_app.apply_control_action(other, 0.72),
            }
        }
        renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }

        // Verify live Shift+A 3-parameter wiring into active DisplayController
        if preset.params.len() != 3 {
            return Err(format!("{w_id}: expected 3 Shift+A params, got {}", preset.params.len()));
        }
        for i in 0..3 {
            if !w_app.set_preset_param_normalized(i, 0.15) {
                return Err(format!("{w_id}: set_preset_param_normalized({i}, 0.15) failed"));
            }
        }
        w_app.sync_renderer_params(renderer);
        let p_lo = renderer.active_controller_params();
        if p_lo.len() != 3 {
            return Err(format!("{w_id}: expected 3 controller params, got {}", p_lo.len()));
        }
        for i in 0..3 {
            if !w_app.set_preset_param_normalized(i, 0.85) {
                return Err(format!("{w_id}: set_preset_param_normalized({i}, 0.85) failed"));
            }
        }
        w_app.sync_renderer_params(renderer);
        let p_hi = renderer.active_controller_params();
        for i in 0..3 {
            if p_lo[i].0 != p_hi[i].0 || (p_hi[i].1 - p_lo[i].1).abs() <= 1.0e-3 {
                return Err(format!(
                    "{w_id}: Shift+A param {} failed live controller sync ({:?} -> {:?})",
                    p_lo[i].0, p_lo[i], p_hi[i]
                ));
            }
        }
        w_app.select_preset(preset_idx);
        w_app.sync_renderer_params(renderer);

        // Disable HOLD before dynamic articulation checks
        let mut live_dsp = DspChainState::default();
        live_dsp.dsp_bypass = false;
        live_dsp.dbfb_enabled = false;
        renderer.sync_dsp_state(&live_dsp);

        // Quiet baseline pass
        for _ in 0..6 {
            let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &quiet_snap, |_, _, _, _, _, _| {});
        }
        let quiet_bounce = renderer.active_diegetic_bounce();
        let quiet_rib = if w_id == "liquid-silk" {
            let sc = renderer.active_scene.as_ref().unwrap();
            for i in 0..64 {
                if !sc.has_node(&format!("Rib_{i:02}")) {
                    return Err(format!("liquid-silk: missing Rib_{i:02}"));
                }
            }
            sc.node_model_matrix("Rib_24")
        } else {
            None
        };

        // Loud dynamic pass
        for _ in 0..10 {
            let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &loud_snap, |_, _, _, _, _, _| {});
        }
        let _ = renderer.device.poll(wgpu::PollType::wait_indefinitely());

        if w_id == "liquid-silk" {
            let sc = renderer.active_scene.as_ref().unwrap();
            let loud_rib = sc.node_model_matrix("Rib_24");
            if loud_rib == quiet_rib {
                return Err("liquid-silk: Rib_24 did not articulate between quiet and loud snapshots".into());
            }
        }

        // Blueprint Cursor_Rule auto peak tracking & manual drag override gate
        if w_id == "blueprint" {
            let lo_peak = make_peaked_snapshot(20, 14); // ~100 Hz
            let hi_peak = make_peaked_snapshot(106, 70); // ~6.4 kHz
            for _ in 0..24 {
                let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &lo_peak, |_, _, _, _, _, _| {});
            }
            let x_lo = renderer
                .active_scene
                .as_ref()
                .and_then(|s| s.node_model_matrix("Cursor_Rule"))
                .ok_or("blueprint: missing Cursor_Rule node")?
                .w_axis
                .x;
            for _ in 0..24 {
                let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &hi_peak, |_, _, _, _, _, _| {});
            }
            let x_hi = renderer
                .active_scene
                .as_ref()
                .and_then(|s| s.node_model_matrix("Cursor_Rule"))
                .ok_or("blueprint: missing Cursor_Rule node")?
                .w_axis
                .x;
            if x_hi <= x_lo + 0.04 {
                return Err(format!(
                    "blueprint: Cursor_Rule failed auto peak tracking (x_lo={x_lo:.4}, x_hi={x_hi:.4})"
                ));
            }

            // Manual drag override via raycast + set_control_visual locks Cursor_Rule until cleared
            let ci = renderer
                .active_scene
                .as_ref()
                .unwrap()
                .controls
                .iter()
                .position(|c| c.name == "Cursor_Rule")
                .ok_or("blueprint: Cursor_Rule not registered as interactive control")?;
            let q = renderer.queue.clone();
            if let Some(sc) = renderer.active_scene.as_mut() {
                sc.set_control_visual(&q, ci, 0.20, true);
            }
            for _ in 0..10 {
                let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &hi_peak, |_, _, _, _, _, _| {});
            }
            let x_drag_lo = renderer.active_scene.as_ref().unwrap().node_model_matrix("Cursor_Rule").unwrap().w_axis.x;
            if let Some(sc) = renderer.active_scene.as_mut() {
                sc.set_control_visual(&q, ci, 0.82, true);
            }
            for _ in 0..6 {
                let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &lo_peak, |_, _, _, _, _, _| {});
            }
            let x_drag_hi = renderer.active_scene.as_ref().unwrap().node_model_matrix("Cursor_Rule").unwrap().w_axis.x;
            if x_drag_lo > -0.05 || x_drag_hi < 0.05 {
                return Err(format!(
                    "blueprint: Cursor_Rule manual drag override failed (x_drag_lo={x_drag_lo:.4}, x_drag_hi={x_drag_hi:.4})"
                ));
            }
            // Clear manual override and confirm auto tracking resumes
            if let Some(sc) = renderer.active_scene.as_mut() {
                sc.clear_control_manual("Cursor_Rule");
            }
            for _ in 0..24 {
                let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &lo_peak, |_, _, _, _, _, _| {});
            }
            let x_resumed = renderer.active_scene.as_ref().unwrap().node_model_matrix("Cursor_Rule").unwrap().w_axis.x;
            if x_resumed >= x_drag_hi - 0.04 {
                return Err(format!(
                    "blueprint: Cursor_Rule did not resume auto tracking after clear_control_manual (x_resumed={x_resumed:.4}, x_drag_hi={x_drag_hi:.4})"
                ));
            }
        }

        let loud_bounce = renderer.active_diegetic_bounce();
        if loud_bounce.color_power[3] <= 0.02
            || loud_bounce.color_power[3] <= quiet_bounce.color_power[3]
            || !loud_bounce.color_power.iter().all(|v| v.is_finite())
        {
            return Err(format!(
                "{w_id}: invalid diegetic bounce quiet={quiet_bounce:?} loud={loud_bounce:?}"
            ));
        }

        let non_fin = renderer.count_non_finite_hdr_clean_pixels()?;
        if non_fin > 0 {
            return Err(format!("{w_id}: {non_fin} non-finite HDR pixels detected"));
        }

        println!(
            "[PASS] Wave 12 Suite [{w_id}]: {} ctrls raycast=OK, 3 Shift+A params live=OK, bounce={:.3}->{:.3}, NaN=0",
            w_ctrls.len(),
            quiet_bounce.color_power[3],
            loud_bounce.color_power[3],
        );
    }

    Ok(())
}

/// Renders and audits all 10 `1920x1080` Tripod + Askew PNGs for Wave 12 3D RTA Sculptures B.
pub fn render_wave12_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut warmup_buf = vec![[0.0_f32; 2]; 36_000];
    synth.fill_stereo(&mut warmup_buf);
    let two_pi = 2.0 * std::f32::consts::PI;
    for (i, frame) in warmup_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        let sub = 0.36 * (two_pi * 55.0 * t).sin() + 0.22 * (two_pi * 110.0 * t).sin();
        let chord = 0.24 * (two_pi * 130.81 * t).sin()
            + 0.20 * (two_pi * 196.00 * t).sin()
            + 0.24 * (two_pi * 261.63 * t).sin()
            + 0.20 * (two_pi * 392.00 * t).sin()
            + 0.16 * (two_pi * 523.25 * t).sin()
            + 0.14 * (two_pi * 987.77 * t).sin();
        let side = 0.22 * (two_pi * 440.0 * t).cos() + 0.18 * (two_pi * 3200.0 * t).cos();
        let air = 0.16 * (two_pi * 7600.0 * t).sin();
        frame[0] = (frame[0] * 0.38 + sub + chord * 0.72 + side + air * 0.85).clamp(-1.0, 1.0);
        frame[1] = (frame[1] * 0.38 + sub * 0.90 + chord * 0.68 - side * 0.75 + air).clamp(-1.0, 1.0);
    }
    analyzer.process_stereo_frames(&warmup_buf);
    let mut step_buf = vec![[0.0_f32; 2]; 2048];
    let mut snap = rx.read().clone();

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = false;
    active_dsp.soundfield = SoundfieldVenue::Bypass.default_params();
    renderer.sync_dsp_state(&active_dsp);
    renderer.set_master_volume_norm(0.76);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave12_warmup_out"),
        size: wgpu::Extent3d {
            width: 1920,
            height: 1080,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    let mut app = SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
    let units = [
        ("horizon-line", "horizon_line"),
        ("velvet-pulse", "velvet_pulse"),
        ("blueprint", "blueprint"),
        ("liquid-silk", "liquid_silk"),
        ("ridge-horizon", "ridge_horizon"),
    ];

    for (id, slug) in units {
        let p_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(|| format!("missing preset {id}"))?;
        let preset = &PRESET_CATALOG[p_idx];
        renderer.load_preset(preset)?;
        app.select_preset(p_idx);
        app.sync_renderer_params(&mut renderer);
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        // 32 warm-up frames (>= 28) feeding dynamic stereo audio & populating 28-slice ridge history
        for step in 0..32usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.44;
            let sweep_hz = 900.0 + 4800.0 * (phase * 0.85).sin().abs();
            let burst = if step % 3 == 0 { 0.46 } else { 0.16 };
            let dist_front = (31usize.saturating_sub(step)) as f32;
            let bass_pulse = 0.30 + 0.70 * (dist_front * 0.52).cos().abs();
            let mid_pulse = 0.28 + 0.72 * (dist_front * 0.68 + 0.42).cos().abs();
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                let sub = (0.40 * (two_pi * 55.0 * t).sin() + 0.26 * (two_pi * 110.0 * t).sin()) * bass_pulse;
                let mids = (0.26 * (two_pi * 261.63 * t).sin()
                    + 0.22 * (two_pi * 329.63 * t).sin()
                    + 0.26 * (two_pi * 440.0 * t).sin()
                    + 0.20 * (two_pi * 880.0 * t).sin()) * mid_pulse;
                let q_l = 0.22 * (two_pi * 392.0 * t).sin() + burst * (two_pi * sweep_hz * t).sin();
                let q_r = 0.22 * (two_pi * 392.0 * t).cos() + burst * (two_pi * (sweep_hz * 1.15) * t).sin();
                let hi = 0.18 * (two_pi * 8200.0 * t).sin();
                frame[0] = (frame[0] * 0.35 + sub + mids * 0.72 + q_l * 0.78 + hi).clamp(-1.0, 1.0);
                frame[1] = (frame[1] * 0.35 + sub * 0.90 + mids * 0.68 + q_r * 0.78 + hi * 0.88).clamp(-1.0, 1.0);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(
                &dummy_view,
                1920,
                1080,
                &warmup_cam,
                &snap,
                |_, _, _, _, _, _| {},
            );
        }

        let ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Stereo Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            tuning_params: app.ui_state.tuning_params.clone(),
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = if id == "liquid-silk" {
            -28.0_f32.to_radians()
        } else {
            -20.0_f32.to_radians()
        };
        askew_cam.distance = preset.tripod.distance * 0.96;
        askew_cam.pan_pixels(36.0, -14.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;
            let non_fin = renderer.count_non_finite_hdr_clean_pixels()?;
            if non_fin > 0 {
                return Err(format!("wave12_{slug}_{pose_tag}: {non_fin} non-finite HDR pixels"));
            }

            let mut gold_px = 0usize;
            let mut rose_px = 0usize;
            let mut blue_px = 0usize;
            let mut cyan_px = 0usize;
            let mut silver_px = 0usize;
            let mut high_chroma_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if r > 150 && g > 90 && r > b.saturating_add(40) {
                    gold_px += 1;
                }
                if r > 130 && r > g.saturating_add(35) && r > b.saturating_add(15) {
                    rose_px += 1;
                }
                if b > 95 && b > r.saturating_add(28) {
                    blue_px += 1;
                }
                if g > 110 && b > 105 && b > r.saturating_add(25) {
                    cyan_px += 1;
                }
                let mx = r.max(g).max(b);
                let mn = r.min(g).min(b);
                if mx > 135 && mx - mn < 32 {
                    silver_px += 1;
                }
                if mx > 100 && mx - mn > 75 {
                    high_chroma_px += 1;
                }
            }

            match id {
                "horizon-line" if gold_px < 1_500 => {
                    return Err(format!(
                        "wave12_{slug}_{pose_tag}: insufficient solar-gold horizon pixels (gold={gold_px})"
                    ));
                }
                "velvet-pulse" if rose_px < 1_500 => {
                    return Err(format!(
                        "wave12_{slug}_{pose_tag}: insufficient velvet-rose pixels (rose={rose_px})"
                    ));
                }
                "blueprint" if blue_px < 10_000 => {
                    return Err(format!(
                        "wave12_{slug}_{pose_tag}: insufficient Prussian cyanotype blue pixels (blue={blue_px})"
                    ));
                }
                "liquid-silk" => {
                    if silver_px < 6_000 {
                        return Err(format!(
                            "wave12_{slug}_{pose_tag}: insufficient specular silver-chrome pixels (silver={silver_px})"
                        ));
                    }
                    // Guard against rainbow-pastel overlap with prism-silk
                    if high_chroma_px > silver_px {
                        return Err(format!(
                            "wave12_{slug}_{pose_tag}: too much high-chroma pastel vs liquid chrome (chroma={high_chroma_px}, silver={silver_px})"
                        ));
                    }
                }
                "ridge-horizon" if gold_px < 1_000 && cyan_px < 1_000 => {
                    return Err(format!(
                        "wave12_{slug}_{pose_tag}: insufficient copper/cyan ridge pixels (gold={gold_px}, cyan={cyan_px})"
                    ));
                }
                _ => {}
            }

            let out_s = format!("artifacts/renders/wave12_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, gold={gold_px}, rose={rose_px}, blue={blue_px}, cyan={cyan_px}, silver={silver_px}, chroma={high_chroma_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 12 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
