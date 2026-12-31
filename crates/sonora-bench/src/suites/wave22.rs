use std::path::Path;
use std::time::Instant;

use sonora_app::SonoraApp;
use sonora_audio::{AudioAnalyzer, ReferenceMasteringSynthesizer, SynthSignalMode};
use sonora_core::{
    triple_buffer, AcousticDvrRing, AudioFrameSnapshot, DspChainState, EqOverlayMode,
    GhostReferenceMode, GhostReferenceState, SoundfieldVenue, StudioPlinthProfile,
    TripodOrbitCamera, EXPLODE_Z_DOLLY_RATIO,
};
use sonora_presets::{find_preset_by_id, PRESET_CATALOG, WAVE22_CAUSTIC_NATURE_IDS};
use sonora_render::{
    project_watchmaker_tier_anchors, ray_intersect_controls, ray_intersect_controls_offset,
    ControlKinematicsKind, SonoraRenderer, EXPLODE_TIER0_CHASSIS_M, EXPLODE_TIER1_DISPLAY_M,
    EXPLODE_TIER2_CONTROLS_M, EXPLODE_TIER3_GLASS_M,
};
use sonora_ui::{filter_vault_presets, StudioUiOverlay, StudioUiState, VaultTechFilter};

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
    loud.short_term_lufs = -11.6;
    quiet.momentary_lufs = -58.0;
    loud.momentary_lufs = -10.2;
    quiet.true_peak_dbfs = -44.0;
    loud.true_peak_dbfs = -1.0;
    for i in 0..128 {
        quiet.bands_128_l[i] = 0.02;
        quiet.bands_128_r[i] = 0.02;
        quiet.bands_128_mid[i] = 0.02;
        let shape = 0.44 + 0.46 * ((i as f32 * 0.14).sin().abs());
        loud.bands_128_l[i] = (shape * 1.05).clamp(0.0, 0.98);
        loud.bands_128_r[i] = (shape * 0.93).clamp(0.0, 0.98);
        loud.bands_128_mid[i] = shape.clamp(0.0, 0.98);
    }
    for i in 0..64 {
        quiet.bands_64_mid[i] = 0.02;
        loud.bands_64_mid[i] = (0.42 + 0.46 * ((i as f32 * 0.25).cos().abs())).clamp(0.0, 0.98);
    }
    for i in 0..84 {
        quiet.cqt_84[i] = 0.02;
        loud.cqt_84[i] = 0.80;
    }
    loud.harmonic_energy = 0.84;
    loud.downbeat_pulse = 0.92;
    loud.fast_transient = 0.82;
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

fn count_changed_pixels_in_rect(
    a: &[u8],
    b: &[u8],
    width: usize,
    x0: usize,
    y0: usize,
    x1: usize,
    y1: usize,
    min_delta: u8,
) -> usize {
    let mut changed = 0usize;
    for y in y0..y1 {
        let row = y * width;
        for x in x0..x1 {
            let idx = (row + x) * 4;
            if idx + 3 >= a.len() || idx + 3 >= b.len() {
                continue;
            }
            if a[idx].abs_diff(b[idx]) >= min_delta
                || a[idx + 1].abs_diff(b[idx + 1]) >= min_delta
                || a[idx + 2].abs_diff(b[idx + 2]) >= min_delta
            {
                changed += 1;
            }
        }
    }
    changed
}

/// Wave 22 deterministic verification gates:
/// 1. `SonoraRenderer` struct lock == 60 fields, `PRESET_CATALOG.len() == 92`, Vault `92/92`.
/// 2. Cold-boot DRY invariance, 3 functional `Shift+A` params wired to live pixels,
///    `>= 4` non-overlapping controls, 100% assembled + Watchmaker Tier 2 raycast accuracy,
///    `ControlKinematics` rotary sweep (`0.0 vs 1.0`) ROI pixel delta on EVERY rotary knob of all 5 Wave 22 consoles.
/// 3. Watchmaker `X` `axis_dot >= 0.9995`, exact `0 / 24 / 46 / 68 mm` tier offsets.
/// 4. `AcousticDvrRing` scrubbed frame + `GhostReferenceState` overlay delta.
/// 5. `DiegeticBounceLight` quiet -> loud rise, `F12` clean gallery PNG capture, `0` non-finite HDR pixels.
pub fn run_wave22_suite_gates(
    renderer: &mut SonoraRenderer,
    _snap: &AudioFrameSnapshot,
) -> Result<(), String> {
    let fields = count_renderer_struct_fields()?;
    if fields != 60 {
        return Err(format!(
            "Wave 22 violated SonoraRenderer 60-field lock: found {fields}"
        ));
    }
    if PRESET_CATALOG.len() != 92 {
        return Err(format!(
            "Wave 22 expected 92 presets in PRESET_CATALOG, found {}",
            PRESET_CATALOG.len()
        ));
    }
    let vault_all = filter_vault_presets("", VaultTechFilter::All);
    if vault_all.len() != 92 {
        return Err(format!(
            "Wave 22 Ctrl+K Vault expected 92/92 presets, found {}",
            vault_all.len()
        ));
    }

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave22_gate_out"),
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
        let mut s = if i == 42 {
            loud_snap.clone()
        } else {
            quiet_snap.clone()
        };
        s.frame_seq = i as u64 + 1;
        dvr_ring.push_live_frame(&s);
    }
    dvr_ring.freeze_at_frames_back(77);
    let scrubbed = dvr_ring.active_snapshot().clone();

    let mut ghost_state = GhostReferenceState::new();
    let ghost_off = ghost_state.evaluate(&loud_snap);
    ghost_state.set_mode(GhostReferenceMode::HarmanNeutralMaster, Some(&loud_snap));
    let ghost_on = ghost_state.evaluate(&loud_snap);

    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    renderer.set_power_on_ceremony_time(0.50);

    for id in WAVE22_CAUSTIC_NATURE_IDS {
        let p_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(|| format!("missing Wave 22 preset {id}"))?;
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing {id}"))?;

        let mut app =
            SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        if !app.state.is_source_direct_dry() || !app.dsp_command().is_dsp_bypassed() {
            return Err(format!("{id}: failed cold-boot SOURCE DIRECT (DRY) invariance"));
        }
        if preset.params.len() != 3 {
            return Err(format!(
                "{id}: expected 3 Shift+A params, got {}",
                preset.params.len()
            ));
        }

        app.select_preset(p_idx);
        renderer.set_exploded(false, true);
        renderer.sync_ghost_reference(&ghost_off);
        renderer.load_preset(preset)?;
        app.sync_renderer_params(renderer);
        let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        // Verify live Shift+A 3-param controller mutation AND rendered pixel change
        for pi in 0..3 {
            app.set_preset_param_normalized(pi, 0.12);
        }
        app.sync_renderer_params(renderer);
        let at_low = renderer.active_controller_params();
        let (param_lo_px, _) =
            renderer.render_offscreen_rgba(640, 360, &cam, &scrubbed, |_, _, _, _, _, _| {})?;

        for pi in 0..3 {
            app.set_preset_param_normalized(pi, 0.90);
        }
        app.sync_renderer_params(renderer);
        let at_high = renderer.active_controller_params();
        let (param_hi_px, _) =
            renderer.render_offscreen_rgba(640, 360, &cam, &scrubbed, |_, _, _, _, _, _| {})?;

        if at_low.len() < 3 || at_high.len() < 3 {
            return Err(format!("{id}: missing debug_param_summary entries"));
        }
        for i in 0..3 {
            if (at_high[i].1 - at_low[i].1).abs() <= 1.0e-3 {
                return Err(format!(
                    "{id}: Shift+A param `{}` did not mutate live controller ({:?} -> {:?})",
                    preset.params[i].id, at_low[i], at_high[i]
                ));
            }
        }
        let param_changed_px = count_changed_pixels(&param_lo_px, &param_hi_px, 3);
        if param_changed_px < 40 {
            return Err(format!(
                "{id}: Shift+A parameter sweep produced insufficient visual delta ({param_changed_px} px)"
            ));
        }

        // Restore default params
        for (pi, pd) in preset.params.iter().enumerate() {
            app.set_preset_param_normalized(pi, pd.kind.to_normalized(pd.kind.default_value()));
        }
        app.sync_renderer_params(renderer);

        // Verify Watchmaker X axis_dot >= 0.9995 & tier offsets
        let scene = renderer
            .active_scene
            .as_ref()
            .ok_or_else(|| format!("{id}: missing active_scene"))?;
        let dot_axis = scene.explode_axis.dot(scene.display_outward_normal);
        if dot_axis < 0.9995 {
            return Err(format!(
                "{id}: explode_axis dot display_outward_normal = {dot_axis:.6} < 0.9995"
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
            return Err(format!(
                "{id}: expected >= 4 interactive controls, got {}",
                ctrls.len()
            ));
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

        // Assembled + Exploded Tier 2 raycast hit accuracy
        for (idx, ctrl) in ctrls.iter().enumerate() {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&ctrls, (px, py), (1920.0, 1080.0), &cam)
                .ok_or_else(|| format!("{id}: raycast missed {} at ({px:.1},{py:.1})", ctrl.name))?;
            if hit.control_index != idx {
                return Err(format!("{id}: raycast mismatch on {}", ctrl.name));
            }
            app.apply_control_action(hit.action, 0.78);
        }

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
                return Err(format!("{id}: exploded Tier 2 mismatch on {}", ctrl.name));
            }
        }
        if project_watchmaker_tier_anchors(scene, &exp_cam, 1920.0, 1080.0, 1.0).is_none() {
            return Err(format!("{id}: project_watchmaker_tier_anchors returned None"));
        }
        let _ = EXPLODE_Z_DOLLY_RATIO;

        // ControlKinematics rotary pixel delta (0.0 vs 1.0) on ALL rotary knobs of every Wave 22 console
        let rotaries: Vec<(usize, String, glam::Vec3)> = {
            let sc = renderer.active_scene.as_ref().unwrap();
            sc.kinematics
                .iter()
                .filter(|k| k.kind == ControlKinematicsKind::Rotary)
                .map(|k| {
                    (
                        k.control_index,
                        sc.controls[k.control_index].name.clone(),
                        sc.controls[k.control_index].world_center,
                    )
                })
                .collect()
        };
        if rotaries.len() < 4 {
            return Err(format!(
                "{id}: expected >= 4 Rotary ControlKinematics knobs, got {}",
                rotaries.len()
            ));
        }
        let mut min_knob_px = usize::MAX;
        for (ci, kname, kcenter) in &rotaries {
            renderer.set_control_value_immediate(*ci, 0.0, true);
            let (k_lo, _) =
                renderer.render_offscreen_rgba(1280, 720, &cam, &scrubbed, |_, _, _, _, _, _| {})?;
            renderer.set_control_value_immediate(*ci, 1.0, true);
            let (k_hi, _) =
                renderer.render_offscreen_rgba(1280, 720, &cam, &scrubbed, |_, _, _, _, _, _| {})?;
            let (kx, ky) = project_world_to_px(&cam, *kcenter, 1280.0, 720.0);
            let rx0 = (kx - 60.0).max(0.0) as usize;
            let ry0 = (ky - 60.0).max(0.0) as usize;
            let rx1 = (kx + 60.0).min(1280.0) as usize;
            let ry1 = (ky + 60.0).min(720.0) as usize;
            let knob_px_delta =
                count_changed_pixels_in_rect(&k_lo, &k_hi, 1280, rx0, ry0, rx1, ry1, 3);
            if knob_px_delta < 18 {
                return Err(format!(
                    "{id}: ControlKinematics rotary sweep `{kname}` ROI delta too small: {knob_px_delta} px"
                ));
            }
            min_knob_px = min_knob_px.min(knob_px_delta);
            renderer.set_control_value_immediate(*ci, 0.5, false);
        }

        // DiegeticBounceLight quiet -> loud + DVR scrubbed + GhostReference overlay check
        renderer.sync_ghost_reference(&ghost_off);
        let _ =
            renderer.render_to_view(&dummy_view, 1280, 720, &cam, &quiet_snap, |_, _, _, _, _, _| {});
        let quiet_bounce = renderer.active_diegetic_bounce();

        let (off_rgba, _) =
            renderer.render_offscreen_rgba(640, 360, &cam, &scrubbed, |_, _, _, _, _, _| {})?;
        let loud_bounce = renderer.active_diegetic_bounce();
        if loud_bounce.color_power[3] <= quiet_bounce.color_power[3] + 1.0e-3 {
            return Err(format!(
                "{id}: DiegeticBounceLight did not rise quiet->loud ({:.4} -> {:.4})",
                quiet_bounce.color_power[3], loud_bounce.color_power[3]
            ));
        }

        renderer.sync_ghost_reference(&ghost_on);
        let (on_rgba, _) =
            renderer.render_offscreen_rgba(640, 360, &cam, &scrubbed, |_, _, _, _, _, _| {})?;
        let ghost_diff = mean_abs_diff(&off_rgba, &on_rgba);
        let ghost_px = count_changed_pixels(&off_rgba, &on_rgba, 4);
        if ghost_px < 20 || ghost_diff <= 1.0e-4 {
            return Err(format!(
                "{id}: GhostReference overlay did not visibly change display (px={ghost_px}, diff={ghost_diff:.4})"
            ));
        }

        // NaN/Inf fuzz check -> 0 non-finite HDR pixels
        let mut fuzz_snap = loud_snap.clone();
        fuzz_snap.frame_seq = 9999;
        fuzz_snap.bands_128_l[0] = f32::NAN;
        fuzz_snap.bands_128_r[5] = f32::INFINITY;
        fuzz_snap.bands_64_mid[10] = f32::NEG_INFINITY;
        fuzz_snap.fast_transient = f32::NAN;
        let _ =
            renderer.render_to_view(&dummy_view, 1280, 720, &cam, &fuzz_snap, |_, _, _, _, _, _| {});
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!("{id}: NaN/Inf fuzz produced {nf} non-finite HDR pixels"));
        }

        renderer.sync_ghost_reference(&ghost_off);
        println!(
            "[PASS] Wave 22 Gate [{id}]: {} ctrls, axis_dot={dot_axis:.6}, min_knob_px={min_knob_px}, param_px={param_changed_px}, bounce={:.2}->{:.2}, ghost_px={ghost_px}, NaN=0",
            ctrls.len(),
            quiet_bounce.color_power[3],
            loud_bounce.color_power[3],
        );
    }

    // F12 clean gallery capture smoke check on caustic-granite-river into temp dir (excluded from git)
    let tmp_dir = Path::new("artifacts/f12_wave22_check");
    std::fs::create_dir_all(tmp_dir).map_err(|e| format!("create tmp_dir failed: {e}"))?;
    let cgr = find_preset_by_id("caustic-granite-river").ok_or("missing caustic-granite-river")?;
    renderer.load_preset(cgr)?;
    let cgr_cam = TripodOrbitCamera::new(cgr.tripod, cgr.bounds);
    let (cap_path, cap_px, _cap_tel) = renderer.capture_clean_gallery_png(
        1280,
        720,
        &cgr_cam,
        &scrubbed,
        "caustic-granite-river",
        Some(tmp_dir),
    )?;
    if !cap_path.exists() || cap_px.len() != 1280 * 720 * 4 {
        return Err("Wave 22 F12 clean gallery capture failed".into());
    }
    let _ = std::fs::remove_dir_all(tmp_dir);

    Ok(())
}

/// Renders all 10 `1920x1080` Tripod + Askew audit PNGs for Wave 22 under lively musical/pink-burst excitation
/// and prints per-preset F4 budget telemetry.
pub fn render_wave22_audit_pngs() -> Result<(), String> {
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
        label: Some("wave22_warmup_out"),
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

    let units: [(&str, &str); 5] = [
        ("caustic-granite-river", "caustic_granite_river"),
        ("caustic-borosilicate-organ", "caustic_borosilicate_organ"),
        ("nature-basalt-magma", "nature_basalt_magma"),
        ("nature-onyx-vein", "nature_onyx_vein"),
        ("nature-biolum-bark", "nature_biolum_bark"),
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

        // 50 multi-formant musical/pink-burst frames so caustic cusps, cavitation plumes, magma embers & foxfire peak vividly
        for step in 0..50usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.43;
            let kick = if step % 4 == 0 { 1.52 } else { 0.48 };
            let snare = if step % 4 == 2 { 1.38 } else { 0.38 };
            let sweep_hz = 420.0 + 4600.0 * (phase * 0.70).sin().abs();
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                let sub = 0.38 * kick * (two_pi * 62.0 * t).sin();
                let harm = 0.25 * (two_pi * 220.0 * t).sin()
                    + 0.17 * (two_pi * 440.0 * t).sin()
                    + 0.14 * (two_pi * 880.0 * t).sin()
                    + 0.12 * (two_pi * 1760.0 * t).sin();
                let trans = 0.24 * snare * (two_pi * sweep_hz * t).sin();
                let air = 0.17 * (two_pi * 8200.0 * t + phase).sin();
                frame[0] = (frame[0] * 0.22 + sub + harm + trans + air).clamp(-0.98, 0.98);
                frame[1] = (frame[1] * 0.22 + sub * 0.94 + harm * 0.92 - trans * 0.85 - air)
                    .clamp(-0.98, 0.98);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            snap.frame_seq = frame_seq;
            frame_seq += 1;
            let burst = if step <= 36 {
                0.78 + 0.22 * ((step as f32 / 36.0) * std::f32::consts::FRAC_PI_2).sin()
            } else {
                let d_t = (step - 36) as f32 / 13.0;
                1.00 - 0.16 * d_t
            };
            snap.downbeat_pulse = if step == 36 || step % 4 == 0 {
                0.92
            } else {
                0.34
            };
            snap.fast_transient = if step == 36 {
                0.95
            } else if step % 2 == 0 {
                0.68
            } else {
                0.36
            };
            for bi in 0..128 {
                let u = bi as f32 / 127.0;
                let sub_p = 0.64 * (-(u - 0.09).powi(2) / 0.008).exp();
                let mid1 = 0.56 * (-(u - 0.32).powi(2) / 0.007).exp();
                let mid2 = 0.60 * (-(u - 0.58).powi(2) / 0.009).exp();
                let air_p = 0.52 * (-(u - 0.83).powi(2) / 0.007).exp();
                let ripple = 0.11 * (u * 29.0 + phase * 0.45).sin().abs();
                let base_env = (0.16 + sub_p + mid1 + mid2 + air_p + ripple).clamp(0.14, 0.92);
                let val_l =
                    (base_env * burst * (0.97 + 0.06 * (u * 11.0).sin())).clamp(0.12, 0.94);
                let val_r =
                    (base_env * burst * (0.97 - 0.06 * (u * 11.0).sin())).clamp(0.12, 0.94);
                snap.bands_128_l[bi] = val_l;
                snap.bands_128_r[bi] = val_r;
                snap.bands_128_mid[bi] = (0.5 * (val_l + val_r)).clamp(0.12, 0.94);
            }
            for bi in 0..64 {
                let u = bi as f32 / 63.0;
                let sub_p = 0.66 * (-(u - 0.09).powi(2) / 0.008).exp();
                let mid1 = 0.58 * (-(u - 0.32).powi(2) / 0.007).exp();
                let mid2 = 0.62 * (-(u - 0.58).powi(2) / 0.009).exp();
                let air_p = 0.54 * (-(u - 0.83).powi(2) / 0.007).exp();
                let ripple = 0.11 * (u * 23.0 + phase * 0.40).sin().abs();
                let base_env = (0.16 + sub_p + mid1 + mid2 + air_p + ripple).clamp(0.14, 0.92);
                snap.bands_64_mid[bi] = (base_env * burst).clamp(0.12, 0.94);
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
        let axis_dot = renderer
            .active_scene
            .as_ref()
            .map(|s| s.explode_axis.dot(s.display_outward_normal))
            .unwrap_or(0.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            snap.frame_seq = frame_seq;
            frame_seq += 1;
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;
            let nf = renderer.count_non_finite_hdr_clean_pixels()?;
            if nf > 0 {
                return Err(format!("wave22_{slug}_{pose_tag}: {nf} non-finite HDR pixels"));
            }
            let out_s = format!("artifacts/renders/wave22_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} | tris={} | DC={} | GLB={:.2} MB | VRAM={:.2} MB | ctrls={n_ctrls} | axis_dot={axis_dot:.6}",
                tel.triangles,
                tel.draw_calls,
                glb_bytes as f64 / (1024.0 * 1024.0),
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
            );
        }
    }

    println!(
        "[PASS] Wave 22 10x 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
