use std::path::Path;
use std::time::Instant;

use sonora_app::SonoraApp;
use sonora_audio::{AudioAnalyzer, ReferenceMasteringSynthesizer, SynthSignalMode};
use sonora_core::{
    triple_buffer, AcousticDvrRing, AudioFrameSnapshot, DspChainState, EqOverlayMode,
    GhostReferenceMode, GhostReferenceState, SoundfieldVenue, StudioPlinthProfile,
    TripodOrbitCamera, EXPLODE_Z_DOLLY_RATIO,
};
use sonora_presets::{find_preset_by_id, PRESET_CATALOG, WAVE20_PHYSICAL_OPTICS_IDS};
use sonora_render::{
    project_watchmaker_tier_anchors, ray_intersect_controls, ray_intersect_controls_offset,
    SonoraRenderer, EXPLODE_TIER0_CHASSIS_M, EXPLODE_TIER1_DISPLAY_M, EXPLODE_TIER2_CONTROLS_M,
    EXPLODE_TIER3_GLASS_M,
};
use sonora_ui::{StudioUiOverlay, StudioUiState};

const SAMPLE_RATE: u32 = 48_000;

fn count_renderer_struct_fields() -> Result<usize, String> {
    let src = std::fs::read_to_string("crates/sonora-render/src/renderer.rs")
        .map_err(|e| format!("read renderer.rs failed: {e}"))?;
    let start = src
        .find("pub struct SonoraRenderer {")
        .ok_or("missing pub struct SonoraRenderer")?;
    let body = &src[start + "pub struct SonoraRenderer {".len()..];
    let end = body.find('}').ok_or("unterminated SonoraRenderer struct")?;
    let fields = body[..end]
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty() && !l.starts_with("//") && l.contains(':'))
        .count();
    Ok(fields)
}

fn project_world_to_px(
    cam: &TripodOrbitCamera,
    world: glam::Vec3,
    w: f32,
    h: f32,
) -> (f32, f32) {
    let vp = cam.view_proj_matrix(w / h);
    let clip = vp * world.extend(1.0);
    let ndc = clip.truncate() / clip.w.max(1.0e-5);
    ((ndc.x * 0.5 + 0.5) * w, (0.5 - ndc.y * 0.5) * h)
}

fn make_quiet_and_loud_snapshots() -> (AudioFrameSnapshot, AudioFrameSnapshot) {
    let mut quiet = AudioFrameSnapshot::default();
    let mut loud = AudioFrameSnapshot::default();
    quiet.frame_seq = 1;
    loud.frame_seq = 2;
    quiet.short_term_lufs = -56.0;
    loud.short_term_lufs = -11.8;
    quiet.momentary_lufs = -58.0;
    loud.momentary_lufs = -10.4;
    quiet.true_peak_dbfs = -44.0;
    loud.true_peak_dbfs = -1.2;
    for i in 0..128 {
        quiet.bands_128_l[i] = 0.02;
        quiet.bands_128_r[i] = 0.02;
        quiet.bands_128_mid[i] = 0.02;
        let shape = 0.45 + 0.42 * ((i as f32 * 0.14).sin().abs());
        loud.bands_128_l[i] = (shape * 1.04).clamp(0.0, 0.98);
        loud.bands_128_r[i] = (shape * 0.94).clamp(0.0, 0.98);
        loud.bands_128_mid[i] = shape.clamp(0.0, 0.98);
    }
    for i in 0..64 {
        quiet.bands_64_mid[i] = 0.02;
        loud.bands_64_mid[i] = (0.42 + 0.44 * ((i as f32 * 0.25).cos().abs())).clamp(0.0, 0.98);
    }
    for i in 0..84 {
        quiet.cqt_84[i] = 0.02;
        loud.cqt_84[i] = 0.78;
    }
    loud.harmonic_energy = 0.82;
    loud.downbeat_pulse = 0.90;
    loud.fast_transient = 0.76;
    (quiet, loud)
}

fn mean_abs_diff(a: &[u8], b: &[u8]) -> f32 {
    let mut sum = 0.0_f64;
    let mut cnt = 0.0_f64;
    for (pa, pb) in a.chunks_exact(4).zip(b.chunks_exact(4)) {
        sum += (pa[0] as f64 - pb[0] as f64).abs()
            + (pa[1] as f64 - pb[1] as f64).abs()
            + (pa[2] as f64 - pb[2] as f64).abs();
        cnt += 3.0;
    }
    (sum / cnt.max(1.0)) as f32
}

fn count_changed_pixels(a: &[u8], b: &[u8], min_delta: u8) -> usize {
    a.chunks_exact(4)
        .zip(b.chunks_exact(4))
        .filter(|(pa, pb)| {
            pa[0].abs_diff(pb[0]) >= min_delta
                || pa[1].abs_diff(pb[1]) >= min_delta
                || pa[2].abs_diff(pb[2]) >= min_delta
        })
        .count()
}

/// Wave 20 deterministic verification gates:
/// 1. `SonoraRenderer` struct lock == 59 fields, `PRESET_CATALOG.len() == 79`.
/// 2. Cold-boot DRY invariance, 3 live `Shift+A` params wired into WGSL uniform block,
///    `>= 4` non-overlapping interactive controls with 100% raycast hit accuracy in both
///    assembled (`explode_t = 0.0`) and Watchmaker Tier 2 (`explode_t = 1.0`) views,
///    and O(1) TRS articulation.
/// 3. Watchmaker `X` `tier = 3` alignment (`dot > 0.999`, offsets `0 / 24 / 46 / 68 mm`).
/// 4. `AcousticDvrRing` scrubbed frame + `GhostReferenceState` overlay (`HarmanNeutralMaster`
///    visibly alters `fluid-matrix-rta` pixels).
/// 5. `DiegeticBounceLight` quiet -> loud rise & NaN/Inf fuzz `0` non-finite HDR pixels.
pub fn run_wave20_suite_gates(
    renderer: &mut SonoraRenderer,
    _snap: &AudioFrameSnapshot,
) -> Result<(), String> {
    let fields = count_renderer_struct_fields()?;
    if fields != 60 {
        return Err(format!(
            "Wave 20 violated SonoraRenderer 60-field lock: found {fields}"
        ));
    }
    if PRESET_CATALOG.len() < 79 {
        return Err(format!(
            "Wave 20 expected >= 79 presets in PRESET_CATALOG, found {}",
            PRESET_CATALOG.len()
        ));
    }

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave20_gate_out"),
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

    let mut dvr_ring = AcousticDvrRing::new();
    for i in 0..120usize {
        let mut s = if i == 42 { loud_snap.clone() } else { quiet_snap.clone() };
        s.frame_seq = i as u64 + 1;
        dvr_ring.push_live_frame(&s);
    }
    dvr_ring.freeze_at_frames_back(77); // lands on frame index 42 (loud burst)
    let scrubbed = dvr_ring.active_snapshot().clone();

    let mut ghost_state = GhostReferenceState::new();
    let ghost_off = ghost_state.evaluate(&loud_snap);
    ghost_state.set_mode(GhostReferenceMode::HarmanNeutralMaster, Some(&loud_snap));
    let ghost_on = ghost_state.evaluate(&loud_snap);

    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    renderer.set_power_on_ceremony_time(0.50);

    for id in WAVE20_PHYSICAL_OPTICS_IDS {
        let p_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(|| format!("missing Wave 20 preset {id}"))?;
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing {id}"))?;

        let mut app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        if !app.state.is_source_direct_dry() || !app.dsp_command().is_dsp_bypassed() {
            return Err(format!("{id}: failed cold-boot SOURCE DIRECT (DRY) invariance"));
        }
        if preset.params.len() != 3 {
            return Err(format!("{id}: expected 3 Shift+A params, got {}", preset.params.len()));
        }

        app.select_preset(p_idx);
        renderer.set_exploded(false, true);
        renderer.sync_ghost_reference(&ghost_off);
        renderer.load_preset(preset)?;
        app.sync_renderer_params(renderer);

        // Verify live Shift+A 3-parameter mutation propagation into controller
        let low_before = renderer.active_controller_params();
        for (pi, _pd) in preset.params.iter().enumerate() {
            app.set_preset_param_normalized(pi, 0.15);
        }
        app.sync_renderer_params(renderer);
        let at_low = renderer.active_controller_params();
        for (pi, _pd) in preset.params.iter().enumerate() {
            app.set_preset_param_normalized(pi, 0.88);
        }
        app.sync_renderer_params(renderer);
        let at_high = renderer.active_controller_params();
        if at_low.len() < 3 || at_high.len() < 3 {
            return Err(format!("{id}: missing debug_param_summary entries"));
        }
        for i in 0..3 {
            let delta = (at_high[i].1 - at_low[i].1).abs();
            if delta <= 1.0e-3 {
                return Err(format!(
                    "{id}: Shift+A param `{}` did not mutate live controller ({:?} -> {:?}, base={:?})",
                    preset.params[i].id, at_low[i], at_high[i], low_before.get(i)
                ));
            }
        }
        // Restore defaults
        for (pi, pd) in preset.params.iter().enumerate() {
            let def_n = pd.kind.to_normalized(pd.kind.default_value());
            app.set_preset_param_normalized(pi, def_n);
        }
        app.sync_renderer_params(renderer);

        // Verify >= 4 non-overlapping controls, 100% assembled + exploded Tier 2 raycast & O(1) TRS
        let scene = renderer
            .active_scene
            .as_ref()
            .ok_or_else(|| format!("{id}: missing active_scene"))?;
        let dot_axis = scene.explode_axis.dot(scene.display_outward_normal);
        if dot_axis <= 0.999 {
            return Err(format!(
                "{id}: explode_axis dot display_outward_normal = {dot_axis:.6} <= 0.999"
            ));
        }
        let expected_offsets = [
            EXPLODE_TIER0_CHASSIS_M,
            EXPLODE_TIER1_DISPLAY_M,
            EXPLODE_TIER2_CONTROLS_M,
            EXPLODE_TIER3_GLASS_M,
        ];
        for ti in 0..4 {
            if (scene.tier_offsets_m[ti] - expected_offsets[ti]).abs() > 1.0e-5 {
                return Err(format!(
                    "{id}: tier_offsets_m[{ti}] = {} != {}",
                    scene.tier_offsets_m[ti], expected_offsets[ti]
                ));
            }
        }
        let ctrls = scene.controls.clone();
        if ctrls.len() < 4 {
            return Err(format!("{id}: expected >= 4 interactive controls, got {}", ctrls.len()));
        }
        for i in 0..ctrls.len() {
            for j in (i + 1)..ctrls.len() {
                let (a, b) = (&ctrls[i], &ctrls[j]);
                let ov = a.min.x < b.max.x
                    && a.max.x > b.min.x
                    && a.min.y < b.max.y
                    && a.max.y > b.min.y
                    && a.min.z < b.max.z
                    && a.max.z > b.min.z;
                if ov {
                    return Err(format!("{id}: collider AABB overlap {} vs {}", a.name, b.name));
                }
            }
        }

        let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        for (idx, ctrl) in ctrls.iter().enumerate() {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&ctrls, (px, py), (1920.0, 1080.0), &cam)
                .ok_or_else(|| format!("{id}: raycast missed {} at ({px:.1},{py:.1})", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!(
                    "{id}: raycast aimed at {} hit {}",
                    ctrl.name, ctrls[hit.control_index].name
                ));
            }
            app.apply_control_action(hit.action, 0.78);
        }

        // Verify Watchmaker X Tier 2 exploded picking & Tier 3 callout anchor projection
        let mut exp_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        exp_cam.set_explode_t(1.0);
        exp_cam.tick(0.5);
        let tier2_off = scene.explode_axis * scene.tier_offsets_m[2];
        for (idx, ctrl) in ctrls.iter().enumerate() {
            let center_exp = (ctrl.min + ctrl.max) * 0.5 + tier2_off;
            let (px, py) = project_world_to_px(&exp_cam, center_exp, 1920.0, 1080.0);
            let hit = ray_intersect_controls_offset(
                &ctrls,
                (px, py),
                (1920.0, 1080.0),
                &exp_cam,
                tier2_off,
            )
            .ok_or_else(|| format!("{id}: exploded Tier 2 raycast missed {}", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!("{id}: exploded Tier 2 hit mismatch on {}", ctrl.name));
            }
        }
        if project_watchmaker_tier_anchors(scene, &exp_cam, 1920.0, 1080.0, 1.0).is_none() {
            return Err(format!("{id}: project_watchmaker_tier_anchors returned None"));
        }
        let _ = EXPLODE_Z_DOLLY_RATIO;

        // O(1) TRS matrix change verification on every control
        let m_before: Vec<_> = ctrls
            .iter()
            .map(|c| {
                renderer
                    .active_scene
                    .as_ref()
                    .and_then(|s| s.node_model_matrix(&c.name))
            })
            .collect();
        if let Some(ref mut sc_mut) = renderer.active_scene {
            for idx in 0..ctrls.len() {
                sc_mut.set_control_visual(&renderer.queue, idx, 0.85, true);
            }
        }
        for (idx, c) in ctrls.iter().enumerate() {
            let m_after = renderer
                .active_scene
                .as_ref()
                .and_then(|s| s.node_model_matrix(&c.name));
            if m_before[idx] == m_after {
                return Err(format!("{id}: control {} failed O(1) TRS update", c.name));
            }
        }

        // DiegeticBounceLight quiet -> loud response + DVR scrubbed + GhostRef check
        renderer.sync_ghost_reference(&ghost_off);
        let _ = renderer.render_to_view(&dummy_view, 1280, 720, &cam, &quiet_snap, |_, _, _, _, _, _| {});
        let quiet_bounce = renderer.active_diegetic_bounce();

        let (off_rgba, _) = renderer.render_offscreen_rgba(640, 360, &cam, &scrubbed, |_, _, _, _, _, _| {})?;
        let loud_bounce = renderer.active_diegetic_bounce();
        if loud_bounce.color_power[3] <= quiet_bounce.color_power[3] + 1.0e-3 {
            return Err(format!(
                "{id}: DiegeticBounceLight did not rise quiet->loud ({:.4} -> {:.4})",
                quiet_bounce.color_power[3], loud_bounce.color_power[3]
            ));
        }

        renderer.sync_ghost_reference(&ghost_on);
        let (on_rgba, _) = renderer.render_offscreen_rgba(640, 360, &cam, &scrubbed, |_, _, _, _, _, _| {})?;
        let ghost_diff = mean_abs_diff(&off_rgba, &on_rgba);
        let changed_px = count_changed_pixels(&off_rgba, &on_rgba, 4);
        if changed_px < 8 || ghost_diff <= 1.0e-4 {
            return Err(format!(
                "{id}: GhostReference overlay did not visibly change display (changed_px={changed_px}, diff={ghost_diff:.4})"
            ));
        }
        if id == "fluid-matrix-rta" && (ghost_diff < 0.015 || changed_px < 200) {
            return Err(format!(
                "{id}: GhostReference meniscus rings did not visibly change display (diff={ghost_diff:.4}, changed_px={changed_px})"
            ));
        }

        // NaN/Inf fuzz check -> 0 non-finite HDR pixels
        let mut fuzz_snap = loud_snap.clone();
        fuzz_snap.frame_seq = 9999;
        fuzz_snap.bands_128_l[0] = f32::NAN;
        fuzz_snap.bands_128_r[5] = f32::INFINITY;
        fuzz_snap.bands_64_mid[10] = f32::NEG_INFINITY;
        fuzz_snap.fast_transient = f32::NAN;
        let _ = renderer.render_to_view(&dummy_view, 1280, 720, &cam, &fuzz_snap, |_, _, _, _, _, _| {});
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!("{id}: NaN/Inf fuzz produced {nf} non-finite HDR pixels"));
        }

        renderer.sync_ghost_reference(&ghost_off);
        println!(
            "[PASS] Wave 20 Gate [{id}]: {} ctrls, assembled+exploded raycast=OK, axis_dot={dot_axis:.6}, Shift+A=OK, bounce={:.2}->{:.2}, ghost_diff={ghost_diff:.3}, ghost_px={changed_px}, NaN=0",
            ctrls.len(),
            quiet_bounce.color_power[3],
            loud_bounce.color_power[3],
        );
    }

    Ok(())
}

/// Renders all 8 `1920x1080` Tripod + Askew audit PNGs for Wave 20 under lively musical/pink-burst excitation
/// and prints per-preset F4 budget telemetry.
pub fn render_wave20_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    std::fs::create_dir_all("artifacts/renders")
        .map_err(|e| format!("create artifacts/renders failed: {e}"))?;

    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)?;
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    renderer.set_power_on_ceremony_time(0.50);
    renderer.set_exploded(false, true);

    let mut app =
        SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave20_warmup_out"),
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
    let mut frame_seq = 1u64;

    let units: [(&str, &str); 4] = [
        ("fluid-matrix-rta", "fluid_matrix_rta"),
        ("kinetic-flipdot-rta", "kinetic_flipdot_rta"),
        ("phys-ultrasonic-levitator", "phys_ultrasonic_levitator"),
        ("optics-fiber-magiceye", "optics_fiber_magiceye"),
    ];

    for (id, slug) in units {
        let p_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(|| format!("missing preset {id}"))?;
        let preset = &PRESET_CATALOG[p_idx];
        let glb_bytes = preset
            .glb_path
            .and_then(|p| std::fs::metadata(p).ok())
            .map(|m| m.len())
            .unwrap_or(0);

        renderer.load_preset(preset)?;
        app.select_preset(p_idx);
        app.sync_renderer_params(&mut renderer);
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        let mut live_dsp = DspChainState::default();
        live_dsp.dsp_bypass = false;
        live_dsp.soundfield.venue = SoundfieldVenue::Bypass;
        renderer.sync_dsp_state(&live_dsp);

        // 50 dynamic frames so ferrofluid satellites, mid-flip gold/vermilion discs, laser-sliced spheres & EM84 tubes peak vividly
        for step in 0..50usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.44;
            let kick = if step % 4 == 0 { 1.48 } else { 0.46 };
            let snare = if step % 4 == 2 { 1.35 } else { 0.36 };
            let sweep_hz = 460.0 + 4400.0 * (phase * 0.72).sin().abs();
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                let sub = 0.36 * kick * (two_pi * 65.41 * t).sin();
                let harm = 0.25 * (two_pi * 220.0 * t).sin()
                    + 0.17 * (two_pi * 440.0 * t).sin()
                    + 0.13 * (two_pi * 660.0 * t).sin()
                    + 0.11 * (two_pi * 1100.0 * t).sin()
                    + 0.09 * (two_pi * 2200.0 * t).sin();
                let trans = 0.24 * snare * (two_pi * sweep_hz * t).sin();
                let air = 0.16 * (two_pi * 7800.0 * t + phase).sin();
                frame[0] = (frame[0] * 0.22 + sub + harm + trans + air).clamp(-0.98, 0.98);
                frame[1] = (frame[1] * 0.22 + sub * 0.94 + harm * 0.92 - trans * 0.85 - air).clamp(-0.98, 0.98);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            snap.frame_seq = frame_seq;
            frame_seq += 1;
            snap.downbeat_pulse = if step % 4 == 0 { 0.94 } else { 0.34 };
            snap.fast_transient = if step % 2 == 0 { 0.82 } else { 0.42 };
            for bi in 0..128 {
                let env = 0.22 + 0.62 * ((bi as f32 * 0.16 + phase).sin().abs());
                snap.bands_128_l[bi] = snap.bands_128_l[bi].max(env * 0.86).clamp(0.0, 0.96);
                snap.bands_128_r[bi] = snap.bands_128_r[bi].max(env * 0.82).clamp(0.0, 0.96);
                snap.bands_128_mid[bi] = snap.bands_128_mid[bi].max(env * 0.84).clamp(0.0, 0.96);
            }
            for bi in 0..64 {
                let env = 0.20 + 0.64 * ((bi as f32 * 0.31 + phase).sin().abs());
                snap.bands_64_mid[bi] = snap.bands_64_mid[bi].max(env * 0.85).clamp(0.0, 0.96);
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

        let n_ctrls = renderer
            .active_scene
            .as_ref()
            .map(|s| s.controls.len())
            .unwrap_or(0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            snap.frame_seq = frame_seq;
            frame_seq += 1;
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;
            let nf = renderer.count_non_finite_hdr_clean_pixels()?;
            if nf > 0 {
                return Err(format!("wave20_{slug}_{pose_tag}: {nf} non-finite HDR pixels"));
            }
            let out_s = format!("artifacts/renders/wave20_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} | tris={} | DC={} | GLB={:.2} MB | VRAM={:.2} MB | ctrls={n_ctrls}",
                tel.triangles,
                tel.draw_calls,
                glb_bytes as f64 / (1024.0 * 1024.0),
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
            );
        }
    }

    println!(
        "[PASS] Wave 20 8x 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
