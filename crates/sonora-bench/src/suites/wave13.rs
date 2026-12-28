use std::path::Path;
use std::time::Instant;

use glam::{Quat, Vec3, Vec4};
use sonora_app::SonoraApp;
use sonora_audio::{AudioAnalyzer, ReferenceMasteringSynthesizer, SynthSignalMode};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, DspChainState, EqOverlayMode, SoundfieldVenue,
    TripodOrbitCamera,
};
use sonora_presets::{PRESET_CATALOG, WAVE13_SCOPE_IDS};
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
    for i in 0..16 {
        loud.azimuth_16[i] = ((i as f32 - 7.5) / 7.5) * 0.65;
        loud.side_ratio_16[i] = 0.62;
    }
    for i in 0..8 {
        loud.phase_corr_8[i] = 0.72;
    }
    for i in 0..512 {
        let t = i as f32 / SAMPLE_RATE as f32;
        let sl = (t * 2.0 * std::f32::consts::PI * 220.0).sin() * 0.65;
        let sr = (t * 2.0 * std::f32::consts::PI * 220.0 + 0.55).sin() * 0.60;
        loud.pcm_lr[i] = [sl, sr];
        quiet.pcm_lr[i] = [sl * 0.03, sr * 0.03];
    }
    loud.trigger_offset = 0;
    loud.momentary_lufs = -11.4;
    loud.crest_factor_db = 9.2;
    (quiet, loud)
}

/// Wave 13 verification suite: DisplayControllerRegistry mounting, raycast controls,
/// O(1) knob articulation, live 3-slider Shift+A sync, `bifrost` `Central_Prism` Mid-channel
/// articulation, `phosphor-scope` YT+FFT / XY toggle, `DiegeticBounceLight`, and NaN=0 HDR checks.
pub fn run_wave13_suite_gates(
    renderer: &mut SonoraRenderer,
    _snap: &AudioFrameSnapshot,
) -> Result<(), String> {
    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave13_gate_out"),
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

    for w_id in WAVE13_SCOPE_IDS {
        let preset_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == w_id)
            .ok_or_else(|| format!("missing Wave 13 preset {w_id}"))?;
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
        let quiet_prism = if w_id == "bifrost" {
            renderer
                .active_scene
                .as_ref()
                .and_then(|sc| sc.node_instance_params("Central_Prism"))
                .ok_or_else(|| "bifrost: missing Central_Prism node instance params".to_string())?
        } else {
            [0.0; 4]
        };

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

        if w_id == "bifrost" {
            let loud_prism = renderer
                .active_scene
                .as_ref()
                .and_then(|sc| sc.node_instance_params("Central_Prism"))
                .ok_or_else(|| "bifrost: missing Central_Prism after loud pass".to_string())?;
            if loud_prism[1] <= quiet_prism[1] + 0.15 {
                return Err(format!(
                    "bifrost: Central_Prism Mid-channel glow did not articulate ({:.3} -> {:.3})",
                    quiet_prism[1], loud_prism[1]
                ));
            }
        }

        // Verify phosphor-scope XY vector mode toggle produces zero non-finite HDR pixels
        if w_id == "phosphor-scope" {
            let mut xy_dsp = live_dsp.clone();
            xy_dsp.soundfield.venue = SoundfieldVenue::Studio;
            renderer.sync_dsp_state(&xy_dsp);
            for _ in 0..4 {
                let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &loud_snap, |_, _, _, _, _, _| {});
            }
            let nf_xy = renderer.count_non_finite_hdr_clean_pixels()?;
            if nf_xy > 0 {
                return Err(format!("phosphor-scope XY mode produced {nf_xy} non-finite HDR pixels"));
            }
            renderer.sync_dsp_state(&live_dsp);
        }

        // NaN/Inf fuzz frame hygiene check
        let mut fuzz_snap = loud_snap.clone();
        fuzz_snap.bands_128_l[0] = f32::NAN;
        fuzz_snap.bands_128_r[4] = f32::INFINITY;
        fuzz_snap.pcm_lr[0] = [f32::NAN, f32::NEG_INFINITY];
        fuzz_snap.azimuth_16[2] = f32::NAN;
        fuzz_snap.phase_corr_8[1] = f32::INFINITY;
        let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &fuzz_snap, |_, _, _, _, _, _| {});
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!("{w_id}: NaN/Inf fuzz yielded {nf} non-finite HDR pixels"));
        }

        println!(
            "[PASS] Wave 13 Gate [{w_id}]: {} non-overlapping controls, raycast=OK, Shift+A=OK, bounce={:.2}->{:.2}, NaN=0",
            w_ctrls.len(),
            quiet_bounce.color_power[3],
            loud_bounce.color_power[3]
        );
    }

    Ok(())
}

/// Renders and validates all 10 `1920x1080` Tripod + Askew PNG audit images for Wave 13
/// after 36 modulated stereo warm-up frames (`>= 28`).
pub fn render_wave13_audit_pngs() -> Result<(), String> {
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
        label: Some("wave13_warmup_out"),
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
        ("polar-stereo", "polar_stereo"),
        ("bifrost", "bifrost"),
        ("stereo-cascade", "stereo_cascade"),
        ("phosphor-scope", "phosphor_scope"),
        ("solaris", "solaris"),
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

        // Ensure HOLD/bypass are disabled so cascades advance and P31 scope triggers live
        let mut live_dsp = DspChainState::default();
        live_dsp.dsp_bypass = false;
        live_dsp.dbfb_enabled = false;
        live_dsp.soundfield.venue = SoundfieldVenue::Bypass;
        renderer.sync_dsp_state(&live_dsp);

        // 36 modulated stereo warm-up frames (>= 28) populating 24-slice cascades & stable triggered PCM
        for step in 0..36usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.46;
            let pan_l = 0.42 + 0.54 * (phase * 0.72).sin().abs();
            let pan_r = 0.42 + 0.54 * (phase * 0.72 + 1.15).cos().abs();
            let burst_hz = 680.0 + 3600.0 * (phase * 0.90).sin().abs();
            let dist_front = (35usize.saturating_sub(step)) as f32;
            let wave_env = 0.34 + 0.66 * (dist_front * 0.54).cos().abs();
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                // Phase-coherent harmonic pair guarantees rock-steady rising-edge trigger on phosphor-scope
                let fund = 0.44 * (two_pi * 187.5 * t).sin() + 0.22 * (two_pi * 375.0 * t).sin();
                let fund_r = 0.40 * (two_pi * 187.5 * t + 0.72).sin() + 0.24 * (two_pi * 562.5 * t).sin();
                let sweep_l = 0.26 * (two_pi * burst_hz * t).sin() * pan_l * wave_env;
                let sweep_r = 0.26 * (two_pi * (burst_hz * 1.18) * t).sin() * pan_r * wave_env;
                let air = 0.16 * (two_pi * 7600.0 * t).sin();
                frame[0] = (frame[0] * 0.25 + fund + sweep_l + air * pan_l).clamp(-0.98, 0.98);
                frame[1] = (frame[1] * 0.25 + fund_r + sweep_r + air * pan_r).clamp(-0.98, 0.98);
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
                return Err(format!("wave13_{slug}_{pose_tag}: {non_fin} non-finite HDR pixels"));
            }

            let mut emerald_px = 0usize;
            let mut cyan_px = 0usize;
            let mut amber_px = 0usize;
            let mut plasma_px = 0usize;
            let mut magenta_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if g > 130 && g > r.saturating_add(30) {
                    emerald_px += 1;
                }
                if g > 115 && b > 125 && b > r.saturating_add(25) {
                    cyan_px += 1;
                }
                if r > 150 && g > 85 && r > b.saturating_add(35) {
                    amber_px += 1;
                }
                if r > 165 && g > 30 && r > b.saturating_add(45) {
                    plasma_px += 1;
                }
                if r > 115 && b > 95 && r > g.saturating_add(20) {
                    magenta_px += 1;
                }
            }

            match id {
                "polar-stereo" if emerald_px < 4_000 => {
                    return Err(format!("wave13_{slug}_{pose_tag}: low emerald radar pixels ({emerald_px})"));
                }
                "bifrost" if cyan_px < 2_500 && magenta_px < 1_000 => {
                    return Err(format!("wave13_{slug}_{pose_tag}: low dispersive wing pixels (cyan={cyan_px}, magenta={magenta_px})"));
                }
                "stereo-cascade" if cyan_px < 2_500 || amber_px < 2_500 => {
                    return Err(format!("wave13_{slug}_{pose_tag}: low split waterfall pixels (cyan={cyan_px}, amber={amber_px})"));
                }
                "phosphor-scope" if emerald_px < 3_500 => {
                    return Err(format!("wave13_{slug}_{pose_tag}: low P31 phosphor pixels ({emerald_px})"));
                }
                "solaris" if plasma_px < 5_000 => {
                    return Err(format!("wave13_{slug}_{pose_tag}: low solar plasma pixels ({plasma_px})"));
                }
                _ => {}
            }

            let out_s = format!("artifacts/renders/wave13_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, emerald={emerald_px}, cyan={cyan_px}, amber={amber_px}, plasma={plasma_px}, mag={magenta_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 13 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
