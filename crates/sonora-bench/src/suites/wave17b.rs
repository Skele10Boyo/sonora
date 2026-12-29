use std::path::Path;
use std::time::Instant;

use glam::{Quat, Vec3, Vec4};
use sonora_app::SonoraApp;
use sonora_audio::{AudioAnalyzer, ReferenceMasteringSynthesizer, SynthSignalMode};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, ChordQuality, DspChainState, EqOverlayMode,
    SoundfieldVenue, TripodOrbitCamera, PCM_RING_FRAMES,
};
use sonora_presets::{PRESET_CATALOG, WAVE17B_COHORT_B_IDS};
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

    for i in 0..64 {
        let shape = 0.54 + 0.40 * ((i as f32 * 0.25).sin().abs());
        quiet.bands_64_mid[i] = 0.02;
        quiet.bands_64_side[i] = 0.01;
        loud.bands_64_mid[i] = shape;
        loud.bands_64_side[i] = (shape * 0.65).min(1.0);
    }
    for i in 0..128 {
        let shape = 0.56 + 0.38 * ((i as f32 * 0.21).sin().abs());
        quiet.bands_128_mid[i] = 0.02;
        quiet.bands_128_l[i] = 0.02;
        quiet.bands_128_r[i] = 0.02;
        quiet.bands_128_side[i] = 0.01;
        loud.bands_128_mid[i] = shape;
        loud.bands_128_l[i] = (shape * 1.06).min(1.0);
        loud.bands_128_r[i] = (shape * 0.92).min(1.0);
        loud.bands_128_side[i] = (shape * 0.62).min(1.0);
    }
    for i in 0..512 {
        let shape = 0.52 + 0.42 * ((i as f32 * 0.075).sin().abs());
        quiet.bands_512_mid[i] = 0.02;
        quiet.bands_512_l[i] = 0.02;
        quiet.bands_512_r[i] = 0.02;
        loud.bands_512_mid[i] = shape;
        loud.bands_512_l[i] = (shape * 1.06).min(1.0);
        loud.bands_512_r[i] = (shape * 0.90).min(1.0);

        let t = i as f32 / SAMPLE_RATE as f32;
        let wl = (t * std::f32::consts::TAU * 220.0).sin() * 0.68;
        let wr = (t * std::f32::consts::TAU * 220.0 + 0.55).sin() * 0.62;
        loud.waveform_512_l[i] = wl;
        loud.waveform_512_r[i] = wr;
        quiet.waveform_512_l[i] = wl * 0.02;
        quiet.waveform_512_r[i] = wr * 0.02;
    }
    for i in 0..12 {
        quiet.chroma_12[i] = 0.02;
        loud.chroma_12[i] = if matches!(i, 0 | 4 | 7 | 11) { 0.88 } else { 0.25 };
    }
    for i in 0..84 {
        let pc = i % 12;
        let chord_w = if matches!(pc, 0 | 4 | 7 | 11) { 0.90 } else { 0.24 };
        quiet.cqt_84[i] = 0.02;
        quiet.cqt_harmonic_84[i] = 0.01;
        quiet.cqt_percussive_84[i] = 0.01;
        loud.cqt_84[i] = chord_w;
        loud.cqt_harmonic_84[i] = chord_w * 0.88;
        loud.cqt_percussive_84[i] = 0.36 + 0.36 * ((i as f32 * 0.4).cos().abs());
    }
    for i in 0..PCM_RING_FRAMES {
        let t = i as f32 / SAMPLE_RATE as f32;
        let sl = (t * std::f32::consts::TAU * 220.0).sin() * 0.68;
        let sr = (t * std::f32::consts::TAU * 220.0 + 0.55).sin() * 0.62;
        loud.pcm_lr[i] = [sl, sr];
        quiet.pcm_lr[i] = [sl * 0.02, sr * 0.02];
    }
    quiet.phase_corr_8 = [0.9; 8];
    loud.phase_corr_8 = [0.62; 8];
    quiet.spectral_centroid_hz = 620.0;
    loud.spectral_centroid_hz = 2850.0;
    quiet.harmonic_energy = 0.04;
    loud.harmonic_energy = 0.82;
    quiet.short_term_lufs = -42.0;
    loud.short_term_lufs = -11.4;
    quiet.integrated_lufs = -40.0;
    loud.integrated_lufs = -12.8;
    quiet.lra_lu = 2.0;
    loud.lra_lu = 7.4;
    quiet.true_peak_dbfs = -28.0;
    loud.true_peak_dbfs = -0.8;
    loud.dominant_chord_root = 9;
    loud.dominant_chord_quality = ChordQuality::Minor;
    loud.downbeat_pulse = 0.85;
    loud.fast_transient = 0.72;
    loud.momentary_lufs = -10.2;
    loud.crest_factor_db = 9.6;
    (quiet, loud)
}

/// Wave 17B Cohort B verification suite (final 22 legacy presets promoted to Wave 11+ strict):
/// DRY boot invariance, strict glass UV safe remap (`0` verts `v >= 0.87`, `min_glass = 2` on
/// `car-audiocontrol-eqs`), `>= 4` non-overlapping controls + 100% raycast + O(1) TRS on all 22
/// presets (incl. `cin3d-wangan-cockpit`), live 3-param Shift+A sync, `DiegeticBounceLight`
/// quiet->loud response, and `NaN=0` HDR fuzz checks.
pub fn run_wave17b_suite_gates(
    renderer: &mut SonoraRenderer,
    _snap: &AudioFrameSnapshot,
) -> Result<(), String> {
    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave17b_gate_out"),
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

    for w_id in WAVE17B_COHORT_B_IDS {
        let preset_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == w_id)
            .ok_or_else(|| format!("missing Wave 17B preset {w_id}"))?;
        let preset = &PRESET_CATALOG[preset_idx];

        let mut w_app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        if !(w_app.ui_state.dsp_bypass && w_app.dsp_command().snapshot_state().dsp_bypass) {
            return Err(format!(
                "{w_id}: cold-boot SOURCE DIRECT (DRY) invariance violated"
            ));
        }
        w_app.select_preset(preset_idx);

        renderer.load_preset(preset)?;
        let w_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        // Confirm strict glass UV safe remap [0.65..0.81] x [0.65..0.77], 0 verts with v >= 0.87
        let glb_path =
            Path::new(preset.glb_path.ok_or_else(|| format!("{w_id}: missing glb_path"))?);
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
                        return Err(format!(
                            "{w_id}/{mname}: glass UV ({u:.4},{v:.4}) entered v >= 0.87"
                        ));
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
        let min_glass = if w_id == "car-audiocontrol-eqs" { 2 } else { 1 };
        if glass_checked < min_glass {
            return Err(format!(
                "{w_id}: expected >= {min_glass} mesh_*_glass primitive(s), found {glass_checked}"
            ));
        }

        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or_else(|| format!("{w_id}: missing active_scene"))?
            .controls
            .clone();
        if w_ctrls.len() < 4 {
            return Err(format!(
                "{w_id}: expected >= 4 interactive controls, found {}",
                w_ctrls.len()
            ));
        }
        for (i, a) in w_ctrls.iter().enumerate() {
            for b in &w_ctrls[i + 1..] {
                let overlap = a.min.x < b.max.x
                    && a.max.x > b.min.x
                    && a.min.y < b.max.y
                    && a.max.y > b.min.y
                    && a.min.z < b.max.z
                    && a.max.z > b.min.z;
                if overlap {
                    return Err(format!(
                        "{w_id}: overlapping control AABBs {} & {}",
                        a.name, b.name
                    ));
                }
            }
        }

        // Raycast all controls from 1920x1080 Tripod screen space
        let mut fired_dbfb = false;
        let mut fired_surr = false;
        for ctrl in &w_ctrls {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| {
                    format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name)
                })?;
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

        // Verify O(1) TRS rotation if preset has a Knob_*
        if let Some(probe_knob) = w_ctrls
            .iter()
            .find(|c| c.name.starts_with("Knob_"))
            .map(|c| c.name.clone())
        {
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
        }
        let ctrl_summary = format!("{}ctrls,glass={glass_checked}", w_ctrls.len());

        // Verify live Shift+A 3-parameter wiring into active runtime
        if preset.params.len() != 3 {
            return Err(format!(
                "{w_id}: expected 3 Shift+A params, got {}",
                preset.params.len()
            ));
        }
        for i in 0..3 {
            if !w_app.set_preset_param_normalized(i, 0.15) {
                return Err(format!(
                    "{w_id}: set_preset_param_normalized({i}, 0.15) failed"
                ));
            }
        }
        w_app.sync_renderer_params(renderer);
        let p_lo = renderer.active_controller_params();
        if p_lo.len() != 3 {
            return Err(format!(
                "{w_id}: expected 3 controller params, got {}",
                p_lo.len()
            ));
        }
        for i in 0..3 {
            if !w_app.set_preset_param_normalized(i, 0.85) {
                return Err(format!(
                    "{w_id}: set_preset_param_normalized({i}, 0.85) failed"
                ));
            }
        }
        w_app.sync_renderer_params(renderer);
        let p_hi = renderer.active_controller_params();
        for i in 0..3 {
            if p_lo[i].0 != p_hi[i].0 || (p_hi[i].1 - p_lo[i].1).abs() <= 1.0e-3 {
                return Err(format!(
                    "{w_id}: Shift+A param {} failed live runtime sync ({:?} -> {:?})",
                    p_lo[i].0, p_lo[i], p_hi[i]
                ));
            }
        }
        w_app.select_preset(preset_idx);
        w_app.sync_renderer_params(renderer);

        // Quiet -> loud DiegeticBounceLight response
        let mut live_dsp = DspChainState::default();
        live_dsp.dsp_bypass = false;
        live_dsp.dbfb_enabled = false;
        live_dsp.soundfield.venue = SoundfieldVenue::Bypass;
        renderer.sync_dsp_state(&live_dsp);

        for _ in 0..8 {
            let _ = renderer.render_to_view(
                &dummy_view,
                1280,
                720,
                &w_cam,
                &quiet_snap,
                |_, _, _, _, _, _| {},
            );
        }
        let quiet_bounce = renderer.active_diegetic_bounce();

        for _ in 0..12 {
            let _ = renderer.render_to_view(
                &dummy_view,
                1280,
                720,
                &w_cam,
                &loud_snap,
                |_, _, _, _, _, _| {},
            );
        }
        let loud_bounce = renderer.active_diegetic_bounce();
        if loud_bounce.color_power[3] <= quiet_bounce.color_power[3] + 0.04 {
            return Err(format!(
                "{w_id}: DiegeticBounceLight did not increase quiet->loud ({:.4} -> {:.4})",
                quiet_bounce.color_power[3], loud_bounce.color_power[3]
            ));
        }

        // NaN/Inf fuzz frame hygiene check across FFT, CQT, chroma, phase, waveform, PCM & loudness
        let mut fuzz_snap = loud_snap.clone();
        fuzz_snap.bands_64_mid[0] = f32::NAN;
        fuzz_snap.bands_64_side[2] = f32::INFINITY;
        fuzz_snap.bands_128_l[0] = f32::NAN;
        fuzz_snap.bands_128_r[4] = f32::INFINITY;
        fuzz_snap.bands_128_mid[8] = f32::NEG_INFINITY;
        fuzz_snap.bands_512_mid[16] = f32::NAN;
        fuzz_snap.bands_512_l[24] = f32::INFINITY;
        fuzz_snap.bands_512_r[32] = f32::NEG_INFINITY;
        fuzz_snap.chroma_12[3] = f32::NAN;
        fuzz_snap.cqt_84[12] = f32::NAN;
        fuzz_snap.cqt_harmonic_84[36] = f32::INFINITY;
        fuzz_snap.cqt_percussive_84[24] = f32::NAN;
        fuzz_snap.phase_corr_8[1] = f32::NAN;
        fuzz_snap.waveform_512_l[4] = f32::NAN;
        fuzz_snap.waveform_512_r[8] = f32::INFINITY;
        fuzz_snap.pcm_lr[0] = [f32::NAN, f32::NEG_INFINITY];
        fuzz_snap.momentary_lufs = f32::NAN;
        fuzz_snap.short_term_lufs = f32::NAN;
        fuzz_snap.integrated_lufs = f32::NEG_INFINITY;
        fuzz_snap.true_peak_dbfs = f32::INFINITY;
        fuzz_snap.spectral_centroid_hz = f32::INFINITY;
        fuzz_snap.harmonic_energy = f32::NAN;
        let _ = renderer.render_to_view(
            &dummy_view,
            1280,
            720,
            &w_cam,
            &fuzz_snap,
            |_, _, _, _, _, _| {},
        );
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!(
                "{w_id}: NaN/Inf fuzz yielded {nf} non-finite HDR pixels"
            ));
        }

        println!(
            "[PASS] Wave 17B Gate [{w_id}]: {ctrl_summary}, dry=OK, Shift+A=OK, bounce={:.2}->{:.2}, NaN=0",
            quiet_bounce.color_power[3], loud_bounce.color_power[3]
        );
    }

    Ok(())
}

/// Renders and validates all 44 `1920x1080` Tripod + Askew PNG audit images for Wave 17B Cohort B
/// after 40 time-modulated warm-up frames (`>= 36`).
pub fn render_wave17b_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    std::fs::create_dir_all("artifacts/renders")
        .map_err(|e| format!("create artifacts/renders failed: {e}"))?;

    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)?;
    let mut app =
        SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave17b_warmup_out"),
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

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut step_buf = vec![[0.0_f32; 2]; 1024];
    let two_pi = std::f32::consts::TAU;
    let mut snap = AudioFrameSnapshot::default();

    run_wave17b_suite_gates(&mut renderer, &snap)?;

    for id in WAVE17B_COHORT_B_IDS {
        let slug = id.replace('-', "_");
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
        live_dsp.dbfb_enabled = true;
        live_dsp.soundfield.venue = SoundfieldVenue::Hall1;
        renderer.sync_dsp_state(&live_dsp);

        for step in 0..40usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.42;
            let pan_l = 0.44 + 0.54 * (phase * 0.65).sin().abs();
            let pan_r = 0.44 + 0.54 * (phase * 0.65 + 1.15).cos().abs();
            let kick = if step % 4 == 0 { 1.45 } else { 0.52 };
            let snare = if step % 4 == 2 { 1.32 } else { 0.36 };
            let sweep_hz = 480.0 + 4200.0 * (phase * 0.72).sin().abs();
            let invert_mid = id == "multiband-correlometer";
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                let sub = 0.34 * kick * (two_pi * 65.41 * t).sin();
                let harm = 0.24 * (two_pi * 220.0 * t).sin()
                    + 0.16 * (two_pi * 330.0 * t).sin()
                    + 0.16 * (two_pi * 440.0 * t).sin()
                    + 0.12 * (two_pi * 660.0 * t).sin()
                    + 0.10 * (two_pi * 880.0 * t).sin()
                    + 0.08 * (two_pi * 1320.0 * t).sin()
                    + 0.06 * (two_pi * 2640.0 * t).sin();
                let trans_l = 0.22 * snare * (two_pi * sweep_hz * t).sin() * pan_l;
                let trans_r =
                    0.22 * snare * (two_pi * (sweep_hz * 1.16) * t + 1.25).sin() * pan_r;
                let anti = if invert_mid {
                    0.38 * (two_pi * 1600.0 * t).sin()
                } else {
                    0.0
                };
                let air = 0.14
                    * (two_pi * 7200.0 * t + phase).sin()
                    * (0.6 + 0.4 * (phase * 1.2).sin().abs());
                frame[0] = (frame[0] * 0.22 + sub + harm * pan_l + trans_l + anti + air)
                    .clamp(-0.98, 0.98);
                frame[1] = (frame[1] * 0.22 + sub + harm * pan_r + trans_r - anti - air)
                    .clamp(-0.98, 0.98);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            snap.downbeat_pulse = if step % 4 == 0 { 0.92 } else { 0.28 };
            snap.fast_transient = if step % 2 == 0 { 0.78 } else { 0.32 };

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
            let (rgba, tel) = renderer.render_offscreen_rgba(
                1920,
                1080,
                cam,
                &snap,
                |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                },
            )?;
            let non_fin = renderer.count_non_finite_hdr_clean_pixels()?;
            if non_fin > 0 {
                return Err(format!(
                    "wave17b_{slug}_{pose_tag}: {non_fin} non-finite HDR pixels"
                ));
            }

            let mut lit_px = 0usize;
            for px in rgba.chunks_exact(4) {
                if px[0] > 80 || px[1] > 80 || px[2] > 80 {
                    lit_px += 1;
                }
            }
            if lit_px < 10_000 {
                return Err(format!(
                    "wave17b_{slug}_{pose_tag}: unexpectedly dark render ({lit_px} lit px)"
                ));
            }

            let out_s = format!("artifacts/renders/wave17b_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, lit={lit_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 17B Cohort B 44x 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
