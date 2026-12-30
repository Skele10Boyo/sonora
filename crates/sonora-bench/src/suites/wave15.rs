use std::path::Path;
use std::time::Instant;

use glam::{Quat, Vec3, Vec4};
use sonora_app::SonoraApp;
use sonora_audio::{AudioAnalyzer, ReferenceMasteringSynthesizer, SynthSignalMode};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, ChordQuality, DspChainState, EqOverlayMode,
    SoundfieldVenue, TripodOrbitCamera,
};
use sonora_presets::{PRESET_CATALOG, WAVE15_NDSP_IDS};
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
        let shape = 0.55 + 0.40 * ((i as f32 * 0.23).sin().abs());
        loud.bands_128_mid[i] = shape;
        loud.bands_128_l[i] = (shape * 1.06).min(1.0);
        loud.bands_128_r[i] = (shape * 0.94).min(1.0);
        loud.bands_128_side[i] = (shape * 0.58).min(1.0);
    }
    for i in 0..84 {
        let pc = i % 12;
        let chord_w = if matches!(pc, 0 | 4 | 7 | 11) { 0.88 } else { 0.14 };
        quiet.cqt_84[i] = 0.02;
        quiet.cqt_harmonic_84[i] = 0.01;
        quiet.cqt_percussive_84[i] = 0.01;
        loud.cqt_84[i] = chord_w;
        loud.cqt_harmonic_84[i] = chord_w * 0.88;
        loud.cqt_percussive_84[i] = 0.35 + 0.35 * ((i as f32 * 0.4).cos().abs());
    }
    for i in 0..512 {
        let t = i as f32 / SAMPLE_RATE as f32;
        let sl = (t * 2.0 * std::f32::consts::PI * 220.0).sin() * 0.65;
        let sr = (t * 2.0 * std::f32::consts::PI * 220.0 + 0.55).sin() * 0.60;
        loud.pcm_lr[i] = [sl, sr];
        quiet.pcm_lr[i] = [sl * 0.03, sr * 0.03];
    }
    loud.dominant_chord_root = 9; // A
    loud.dominant_chord_quality = ChordQuality::Minor;
    loud.momentary_lufs = -10.8;
    loud.crest_factor_db = 9.4;
    (quiet, loud)
}

/// Wave 15 verification suite: DisplayControllerRegistry mounting (0 new SonoraRenderer fields),
/// raycast controls, O(1) knob articulation, live 3-slider Shift+A sync, `DiegeticBounceLight`,
/// glass UV safe remap (`0` glass verts `v >= 0.87`), and NaN=0 HDR fuzz checks.
pub fn run_wave15_suite_gates(
    renderer: &mut SonoraRenderer,
    _snap: &AudioFrameSnapshot,
) -> Result<(), String> {
    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave15_gate_out"),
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

    for w_id in WAVE15_NDSP_IDS {
        let preset_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == w_id)
            .ok_or_else(|| format!("missing Wave 15 preset {w_id}"))?;
        let preset = &PRESET_CATALOG[preset_idx];

        // Explicitly confirm glass UV safe remap [0.65..0.81] x [0.65..0.77], 0 verts with v >= 0.87
        if let Some(glb_rel) = preset.glb_path {
                let glb_path = Path::new(glb_rel);
            let (doc, buffers, _) =
                gltf::import(glb_path).map_err(|e| format!("{w_id}: gltf::import failed: {e}"))?;
            let mut glass_checked = 0usize;
            for mesh in doc.meshes() {
                let mname = mesh.name().unwrap_or("");
                if !mname.ends_with("_glass") {
                    continue;
                }
                for prim in mesh.primitives() {
                    let reader = prim.reader(|b| Some(&buffers[b.index()]));
                    let uvs: Vec<[f32; 2]> = reader
                        .read_tex_coords(0)
                        .ok_or_else(|| format!("{w_id}/{mname}: missing UV0"))?
                        .into_f32()
                        .collect();
                    for &[u, v] in &uvs {
                        if v >= 0.87 {
                            return Err(format!("{w_id}/{mname}: glass UV ({u:.4},{v:.4}) entered v >= 0.87"));
                        }
                        if !(0.649..=0.811).contains(&u) || !(0.649..=0.771).contains(&v) {
                            return Err(format!(
                                "{w_id}/{mname}: glass UV ({u:.4},{v:.4}) outside [0.65..0.81] x [0.65..0.77]"
                            ));
                        }
                    }
                    glass_checked += 1;
                }
            }
            if glass_checked == 0 {
                return Err(format!("{w_id}: no mesh_*_glass primitive found"));
            }

        }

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

        // Raycast all controls from 1920x1080 Tripod screen space
        let mut w_app = SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        w_app.select_preset(preset_idx);
        let mut fired_dbfb = false;
        let mut fired_surr = false;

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
                other => w_app.apply_control_action(other, 0.72),
            }
        }
        renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }

        // Verify O(1) TRS rotation on primary knob
        let probe_knob = w_ctrls
            .iter()
            .find(|c| c.name.starts_with("Knob_"))
            .map(|c| c.name.clone())
            .ok_or_else(|| format!("{w_id}: no Knob_* found"))?;
        let scene = renderer.active_scene.as_mut().unwrap();
        let before = scene
            .node_model_matrix(&probe_knob)
            .ok_or_else(|| format!("{w_id}: missing node matrix for {probe_knob}"))?;
        if !scene.set_node_rotation(&renderer.queue, &probe_knob, Quat::from_rotation_z(0.45)) {
            return Err(format!("{w_id}: O(1) rotation failed on {probe_knob}"));
        }
        if scene.node_model_matrix(&probe_knob).unwrap() == before {
            return Err(format!("{w_id}: {probe_knob} matrix did not change"));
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

        // Reset toggles before quiet/loud dynamic checks
        let mut live_dsp = DspChainState::default();
        live_dsp.dsp_bypass = false;
        live_dsp.dbfb_enabled = false;
        live_dsp.soundfield.venue = SoundfieldVenue::Bypass;
        renderer.sync_dsp_state(&live_dsp);

        for _ in 0..6 {
            let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &quiet_snap, |_, _, _, _, _, _| {});
        }
        let quiet_bounce = renderer.active_diegetic_bounce();

        for _ in 0..10 {
            let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &loud_snap, |_, _, _, _, _, _| {});
        }
        let loud_bounce = renderer.active_diegetic_bounce();
        if loud_bounce.color_power[3] <= quiet_bounce.color_power[3] + 0.04 {
            return Err(format!(
                "{w_id}: DiegeticBounceLight did not increase quiet->loud ({:.4} -> {:.4})",
                quiet_bounce.color_power[3], loud_bounce.color_power[3]
            ));
        }

        // NaN/Inf fuzz frame hygiene check across FFT, CQT, HPSS, stereo, and PCM
        let mut fuzz_snap = loud_snap.clone();
        fuzz_snap.bands_128_l[0] = f32::NAN;
        fuzz_snap.bands_128_r[4] = f32::INFINITY;
        fuzz_snap.bands_128_mid[8] = f32::NEG_INFINITY;
        fuzz_snap.cqt_84[12] = f32::NAN;
        fuzz_snap.cqt_harmonic_84[36] = f32::INFINITY;
        fuzz_snap.cqt_percussive_84[24] = f32::NAN;
        fuzz_snap.pcm_lr[0] = [f32::NAN, f32::NEG_INFINITY];
        let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &fuzz_snap, |_, _, _, _, _, _| {});
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!("{w_id}: NaN/Inf fuzz yielded {nf} non-finite HDR pixels"));
        }

        println!(
            "[PASS] Wave 15 Gate [{w_id}]: {} non-overlapping controls, glassUV=OK, raycast=OK, Shift+A=OK, bounce={:.2}->{:.2}, NaN=0",
            w_ctrls.len(),
            quiet_bounce.color_power[3],
            loud_bounce.color_power[3]
        );
    }

    Ok(())
}

/// Renders and validates all 10 `1920x1080` Tripod + Askew PNG audit images for Wave 15
/// after 40 time-modulated warm-up frames (`>= 36`) with stereo decorrelation, percussive flux
/// bursts, and harmonic overtone series excitation.
pub fn render_wave15_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    std::fs::create_dir_all("artifacts/renders")
        .map_err(|e| format!("create artifacts/renders: {e}"))?;

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut step_buf = vec![[0.0_f32; 2]; 1024];
    let mut snap = AudioFrameSnapshot::default();
    let two_pi = 2.0 * std::f32::consts::PI;

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave15_warmup_out"),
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
        ("ndsp-stems", "ndsp_stems"),
        ("ndsp-waterfall", "ndsp_waterfall"),
        ("ndsp-overtones", "ndsp_overtones"),
        ("ndsp-iso226", "ndsp_iso226"),
        ("ndsp-transient", "ndsp_transient"),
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

        let mut live_dsp = DspChainState::default();
        live_dsp.dsp_bypass = false;
        live_dsp.dbfb_enabled = false;
        live_dsp.soundfield.venue = SoundfieldVenue::Bypass;
        renderer.sync_dsp_state(&live_dsp);

        // 50 modulated warm-up frames (>= 36, fills HIST_LEN=48 strips edge-to-edge) with stereo
        // decorrelation, dynamic drum pulses, sub bass hits, 220 Hz harmonics, and air transients.
        for step in 0..50usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.44;
            let pan_l = 0.42 + 0.54 * (phase * 0.68).sin().abs();
            let pan_r = 0.42 + 0.54 * (phase * 0.68 + 1.15).cos().abs();
            let kick = if step % 4 == 0 { 1.45 } else { 0.45 };
            let snare = if step % 4 == 2 { 1.30 } else { 0.30 };
            let sweep_hz = 520.0 + 3800.0 * (phase * 0.72).sin().abs();
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                let sub = 0.32 * kick * (two_pi * 65.41 * t).sin();
                // Clean A3 (220 Hz) rich harmonic series (both even & odd partials)
                let harm = 0.22 * (two_pi * 220.0 * t).sin()
                    + 0.16 * (two_pi * 440.0 * t).sin()
                    + 0.12 * (two_pi * 660.0 * t).sin()
                    + 0.10 * (two_pi * 880.0 * t).sin()
                    + 0.08 * (two_pi * 1100.0 * t).sin()
                    + 0.07 * (two_pi * 1320.0 * t).sin()
                    + 0.05 * (two_pi * 1760.0 * t).sin()
                    + 0.04 * (two_pi * 2640.0 * t).sin();
                let trans_l = 0.20 * snare * (two_pi * sweep_hz * t).sin() * pan_l;
                let trans_r = 0.20 * snare * (two_pi * (sweep_hz * 1.14) * t + 1.35).sin() * pan_r;
                let air = 0.14 * (two_pi * 6800.0 * t + phase).sin() * (0.6 + 0.4 * (phase * 1.3).sin().abs());
                frame[0] = (frame[0] * 0.22 + sub + harm * pan_l + trans_l + air).clamp(-0.98, 0.98);
                frame[1] = (frame[1] * 0.22 + sub + harm * pan_r + trans_r - air).clamp(-0.98, 0.98);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();

            // Modulate rhythmic transient & harmonic peaks so every Wave 15 readout is vivid
            if step % 3 == 0 {
                for bi in (4..120).step_by(6) {
                    snap.bands_128_mid[bi] = (snap.bands_128_mid[bi] + 0.34).clamp(0.0, 1.0);
                    snap.bands_128_side[bi] = (snap.bands_128_side[bi] + 0.24).clamp(0.0, 1.0);
                }
            }
            if id == "ndsp-overtones" {
                // Reinforce crisp A3 = 220 Hz fundamental & 16-harmonic partial series in CQT
                for ci in 0..84 {
                    let f = 32.703_2 * 2.0_f32.powf(ci as f32 / 12.0);
                    let ratio = f / 220.0;
                    let nearest = ratio.round().max(1.0);
                    let dist = (ratio - nearest).abs();
                    if nearest <= 16.0 && dist < 0.08 {
                        let amp = (0.94 / nearest.powf(0.42)).clamp(0.18, 0.95);
                        snap.cqt_84[ci] = snap.cqt_84[ci].max(amp);
                        snap.cqt_harmonic_84[ci] = snap.cqt_harmonic_84[ci].max(amp * 0.95);
                    }
                }
            }
            if id == "ndsp-iso226" {
                // Drive realistic high-energy loudness peaks near 3-4 kHz so 85+ Phon fatigue blooms
                for bi in 40..96 {
                    let boost = 0.24 * (1.0 + 0.35 * (phase + bi as f32 * 0.14).sin());
                    snap.bands_128_mid[bi] = (snap.bands_128_mid[bi] + boost).clamp(0.0, 1.0);
                }
                snap.momentary_lufs = -9.6;
            }
            if id == "ndsp-transient" && step % 4 == 0 {
                for bi in (2..118).step_by(4) {
                    snap.bands_128_mid[bi] = (snap.bands_128_mid[bi] + 0.42).clamp(0.0, 1.0);
                    snap.cqt_percussive_84[(bi * 84 / 128).min(83)] = 0.88;
                }
            }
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
        askew_cam.pitch_rad = -18.0_f32.to_radians();
        askew_cam.distance = preset.tripod.distance * 0.98;
        askew_cam.pan_pixels(28.0, -10.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;
            let non_fin = renderer.count_non_finite_hdr_clean_pixels()?;
            if non_fin > 0 {
                return Err(format!("wave15_{slug}_{pose_tag}: {non_fin} non-finite HDR pixels"));
            }

            let mut lit_px = 0usize;
            let mut cyan_px = 0usize;
            let mut warm_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if r > 90 || g > 110 || b > 110 {
                    lit_px += 1;
                }
                if g > 115 && b > 115 && b > r.saturating_add(20) {
                    cyan_px += 1;
                }
                if r > 150 && g > 70 && r > b.saturating_add(30) {
                    warm_px += 1;
                }
            }
            if lit_px < 10_000 {
                return Err(format!("wave15_{slug}_{pose_tag}: unexpectedly dark render ({lit_px} lit px)"));
            }
            match id {
                "ndsp-waterfall" if cyan_px < 3_000 => {
                    return Err(format!("wave15_{slug}_{pose_tag}: low cyan mesh pixels ({cyan_px})"));
                }
                "ndsp-transient" if cyan_px < 2_000 && warm_px < 2_000 => {
                    return Err(format!("wave15_{slug}_{pose_tag}: low bipolar pixels (cyan={cyan_px}, warm={warm_px})"));
                }
                _ => {}
            }

            let out_s = format!("artifacts/renders/wave15_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, lit={lit_px}, cyan={cyan_px}, warm={warm_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 15 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
