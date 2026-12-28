use std::path::Path;
use std::time::Instant;

use glam::{Quat, Vec3, Vec4};
use sonora_app::SonoraApp;
use sonora_audio::{AudioAnalyzer, ReferenceMasteringSynthesizer, SynthSignalMode};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, ChordQuality, DspChainState, EqOverlayMode,
    SoundfieldVenue, TripodOrbitCamera,
};
use sonora_presets::{PRESET_CATALOG, WAVE14_SCOPE_IDS};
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
        loud.bands_128_mid[i] = 0.80;
        loud.bands_128_l[i] = 0.86;
        loud.bands_128_r[i] = 0.78;
        loud.bands_128_side[i] = 0.56;
    }
    for i in 0..84 {
        let pc = i % 12;
        let chord_w = if matches!(pc, 0 | 4 | 7 | 11) { 0.88 } else { 0.16 };
        quiet.cqt_84[i] = 0.02;
        quiet.cqt_harmonic_84[i] = 0.01;
        loud.cqt_84[i] = chord_w;
        loud.cqt_harmonic_84[i] = chord_w * 0.90;
    }
    for i in 0..16 {
        loud.azimuth_16[i] = ((i as f32 - 7.5) / 7.5) * 0.65;
        loud.side_ratio_16[i] = 0.64;
    }
    for i in 0..8 {
        loud.phase_corr_8[i] = 0.74;
    }
    for i in 0..512 {
        let t = i as f32 / SAMPLE_RATE as f32;
        let sl = (t * 2.0 * std::f32::consts::PI * 220.0).sin() * 0.65;
        let sr = (t * 2.0 * std::f32::consts::PI * 220.0 + 0.55).sin() * 0.60;
        loud.pcm_lr[i] = [sl, sr];
        quiet.pcm_lr[i] = [sl * 0.03, sr * 0.03];
    }
    loud.dominant_chord_root = 0; // C
    loud.dominant_chord_quality = ChordQuality::Major;
    loud.dominant_key_root = 0;
    loud.dominant_key_minor = false;
    loud.chord_confidence = 0.92;
    loud.trigger_offset = 0;
    loud.momentary_lufs = -11.4;
    loud.crest_factor_db = 9.2;
    (quiet, loud)
}

/// Wave 14 verification suite: DisplayControllerRegistry mounting, raycast controls,
/// O(1) knob articulation, live 3-slider Shift+A sync, `DiegeticBounceLight`, ember-glow
/// positive spectral-flux burst response, melodic-bloom 84-bin CQT response, and NaN=0 HDR checks.
pub fn run_wave14_suite_gates(
    renderer: &mut SonoraRenderer,
    _snap: &AudioFrameSnapshot,
) -> Result<(), String> {
    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave14_gate_out"),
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

    for w_id in WAVE14_SCOPE_IDS {
        let preset_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == w_id)
            .ok_or_else(|| format!("missing Wave 14 preset {w_id}"))?;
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
        fuzz_snap.pcm_lr[0] = [f32::NAN, f32::NEG_INFINITY];
        fuzz_snap.azimuth_16[2] = f32::NAN;
        fuzz_snap.phase_corr_8[1] = f32::INFINITY;
        let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &fuzz_snap, |_, _, _, _, _, _| {});
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!("{w_id}: NaN/Inf fuzz yielded {nf} non-finite HDR pixels"));
        }

        println!(
            "[PASS] Wave 14 Gate [{w_id}]: {} non-overlapping controls, raycast=OK, Shift+A=OK, bounce={:.2}->{:.2}, NaN=0",
            w_ctrls.len(),
            quiet_bounce.color_power[3],
            loud_bounce.color_power[3]
        );
    }

    Ok(())
}

/// Renders and validates all 8 `1920x1080` Tripod + Askew PNG audit images for Wave 14
/// after 36 modulated stereo + polyphonic CQT chord-bloom + transient burst warm-up frames (`>= 28`).
pub fn render_wave14_audit_pngs() -> Result<(), String> {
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
        label: Some("wave14_warmup_out"),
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
        ("deep-current", "deep_current"),
        ("orbital-halo", "orbital_halo"),
        ("ember-glow", "ember_glow"),
        ("melodic-bloom", "melodic_bloom"),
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

        // 36 modulated warm-up frames (>= 28) populating laminar currents, gyro ellipses,
        // buoyant spectral-flux ember sparks, and symmetric 7-octave CQT chord petals.
        for step in 0..36usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.48;
            let pan_l = 0.44 + 0.52 * (phase * 0.70).sin().abs();
            let pan_r = 0.44 + 0.52 * (phase * 0.70 + 1.10).cos().abs();
            // Periodic positive flux transients every 4 frames for buoyant ember spark shedding
            let burst = if step % 4 == 3 { 1.38 } else { 0.56 + 0.25 * (phase * 0.9).sin().abs() };
            let sweep_hz = 740.0 + 3200.0 * (phase * 0.85).sin().abs();
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                // Lush Cmaj9 harmonic voicings spanning multiple octaves for Melodic Bloom
                let c_chord = 0.22 * (two_pi * 130.81 * t).sin()
                    + 0.20 * (two_pi * 261.63 * t).sin()
                    + 0.18 * (two_pi * 329.63 * t).sin()
                    + 0.16 * (two_pi * 392.00 * t).sin()
                    + 0.14 * (two_pi * 493.88 * t).sin()
                    + 0.12 * (two_pi * 587.33 * t).sin()
                    + 0.10 * (two_pi * 1046.50 * t).sin();
                let trans_l = 0.24 * (two_pi * sweep_hz * t).sin() * pan_l * burst;
                let trans_r = 0.24 * (two_pi * (sweep_hz * 1.18) * t + 1.45).sin() * pan_r * burst;
                let side_air = 0.14 * (two_pi * 2400.0 * t + phase).sin();
                frame[0] = (frame[0] * 0.18 + c_chord * pan_l + trans_l + side_air).clamp(-0.98, 0.98);
                frame[1] = (frame[1] * 0.18 + c_chord * pan_r * 0.96 + trans_r - side_air).clamp(-0.98, 0.98);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            // Reinforce lush Cmaj7 harmonic CQT shell response during Melodic Bloom audit
            if id == "melodic-bloom" {
                for bi in 0..84 {
                    let pc = bi % 12;
                    let oct_w = 0.72 + 0.28 * ((bi / 12) as f32 / 6.0);
                    let target = match pc {
                        0 => 0.88,
                        4 => 0.78,
                        7 => 0.82,
                        11 => 0.68,
                        2 => 0.56,
                        _ => 0.14,
                    } * oct_w * (0.85 + 0.15 * (phase + bi as f32 * 0.12).sin().abs());
                    snap.cqt_84[bi] = snap.cqt_84[bi].max(target);
                    snap.cqt_harmonic_84[bi] = snap.cqt_harmonic_84[bi].max(target * 0.92);
                }
                snap.dominant_chord_root = 0;
                snap.dominant_chord_quality = ChordQuality::Major;
                snap.dominant_key_root = 0;
                snap.dominant_key_minor = false;
                snap.chord_confidence = 0.94;
            }
            // Inject clear positive-flux harmonic peaks on ember-glow bursts so buoyant embers pop
            if id == "ember-glow" && step % 4 == 3 {
                for bi in (2..120).step_by(5) {
                    snap.bands_128_mid[bi] = (snap.bands_128_mid[bi] + 0.42).clamp(0.0, 1.0);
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
                return Err(format!("wave14_{slug}_{pose_tag}: {non_fin} non-finite HDR pixels"));
            }

            let mut cyan_px = 0usize;
            let mut sapphire_px = 0usize;
            let mut ember_px = 0usize;
            let mut orchid_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if g > 115 && b > 115 && b > r.saturating_add(25) {
                    cyan_px += 1;
                }
                if b > 125 && b > r.saturating_add(30) {
                    sapphire_px += 1;
                }
                if r > 155 && g > 45 && r > b.saturating_add(45) {
                    ember_px += 1;
                }
                if r > 110 && b > 115 && r > g.saturating_add(15) {
                    orchid_px += 1;
                }
            }

            match id {
                "deep-current" if cyan_px < 4_000 => {
                    return Err(format!("wave14_{slug}_{pose_tag}: low bioluminescent cyan pixels ({cyan_px})"));
                }
                "orbital-halo" if sapphire_px < 4_000 => {
                    return Err(format!("wave14_{slug}_{pose_tag}: low sapphire halo pixels ({sapphire_px})"));
                }
                "ember-glow" if ember_px < 5_000 => {
                    return Err(format!("wave14_{slug}_{pose_tag}: low molten ember pixels ({ember_px})"));
                }
                "melodic-bloom" if cyan_px < 2_000 && orchid_px < 2_000 => {
                    return Err(format!("wave14_{slug}_{pose_tag}: low CQT rosette pixels (cyan={cyan_px}, orchid={orchid_px})"));
                }
                _ => {}
            }

            let out_s = format!("artifacts/renders/wave14_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, cyan={cyan_px}, saph={sapphire_px}, ember={ember_px}, orchid={orchid_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 14 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
