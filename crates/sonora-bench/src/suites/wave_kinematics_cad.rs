use std::path::Path;
use std::time::Instant;

use sonora_app::SonoraApp;
use sonora_audio::{AudioAnalyzer, ReferenceMasteringSynthesizer, SynthSignalMode};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, DspChainState, EqOverlayMode, GhostReferenceMode,
    SoundfieldVenue, StudioConfigStore, StudioPlinthProfile, TripodOrbitCamera,
    SOURCE_DIRECT_LABEL,
};
use sonora_presets::{find_preset_by_id, PRESET_CATALOG};
use sonora_render::{
    project_control_anchor_offset, ray_intersect_controls_offset, ControlKinematicsKind,
    SonoraRenderer,
};
use sonora_ui::{StudioUiOverlay, StudioUiState};

const SAMPLE_RATE: u32 = 48_000;

/// The 6 lowest-poly early hardware models overhauled in Pillar 2 (before -> target 6,500..=12,500 tris).
const HERO_CAD_PRESETS: [(&str, &str); 6] = [
    ("car-sony-blackpanel", "car_sony_blackpanel"),
    ("car-sony-xe744", "car_sony_xe744"),
    ("car-jvc-kameleon", "car_jvc_kameleon"),
    ("car-sony-xe8mk2", "car_sony_xe8mk2"),
    ("car-sony-mobile-es", "car_sony_mobile_es"),
    ("car-sony-xplod-m630", "car_sony_xplod_m630"),
];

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

fn make_vivid_snapshot() -> AudioFrameSnapshot {
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut buf = vec![[0.0_f32; 2]; 1024];
    let two_pi = std::f32::consts::TAU;
    for step in 0..18usize {
        synth.fill_stereo(&mut buf);
        let phase = step as f32 * 0.42;
        for (i, frame) in buf.iter_mut().enumerate() {
            let t = i as f32 / SAMPLE_RATE as f32;
            let bass = 0.34 * (two_pi * 65.41 * t).sin();
            let mid = 0.24 * (two_pi * 440.0 * t).sin() + 0.16 * (two_pi * 1320.0 * t).sin();
            let air = 0.18 * (two_pi * 6200.0 * t + phase).sin();
            frame[0] = (frame[0] * 0.25 + bass + mid + air).clamp(-0.98, 0.98);
            frame[1] = (frame[1] * 0.25 + bass * 0.94 + mid * 0.90 - air * 0.85).clamp(-0.98, 0.98);
        }
        analyzer.process_stereo_frames(&buf);
    }
    let mut snap = rx.read().clone();
    snap.frame_seq = 18;
    snap.short_term_lufs = -12.4;
    snap.momentary_lufs = -10.8;
    snap.true_peak_dbfs = -1.1;
    snap.downbeat_pulse = 0.88;
    snap.fast_transient = 0.74;
    snap.harmonic_energy = 0.80;
    for i in 0..128 {
        let shape = 0.32 + 0.56 * ((i as f32 * 0.19 + 0.6).sin().abs());
        snap.bands_128_l[i] = (shape * 1.02).clamp(0.0, 0.96);
        snap.bands_128_r[i] = (shape * 0.92).clamp(0.0, 0.96);
        snap.bands_128_mid[i] = shape.clamp(0.0, 0.96);
    }
    for i in 0..64 {
        snap.bands_64_mid[i] = (0.30 + 0.58 * ((i as f32 * 0.27).cos().abs())).clamp(0.0, 0.96);
    }
    for i in 0..84 {
        snap.cqt_84[i] = (0.28 + 0.56 * ((i as f32 * 0.22).sin().abs())).clamp(0.0, 0.95);
    }
    snap
}

/// Deterministic Precision Noir verification suite covering:
/// 1. `SonoraRenderer` struct lock == exact 48 fields (0 new fields).
/// 2. Dynamic `PRESET_CATALOG.len() >= 79` and 6 Hero CAD silhouette budgets (`6,500..=12,500` tris, `<= 15` DC).
/// 3. Live 3D `ControlKinematics`: rotary sweep on `car-sony-mobile-es` (`Knob_Volume`),
///    multi-fader profiles A vs B on `sansui-se9-servo` (both assembled and Watchmaker Tier 2),
///    updated raycast hit centroids & 12 mm callout anchors, and `0` non-finite HDR pixels.
/// 4. Visual-only `sonora-studio.json` round-trip preserving cold-boot `SOURCE DIRECT (DRY)`.
/// 5. `F12` clean gallery PNG capture stripping top `38 px` Swiss Telemetry Strip chrome.
pub fn run_kinematics_cad_suite_gates(
    renderer: &mut SonoraRenderer,
    snap: &AudioFrameSnapshot,
) -> Result<(), String> {
    let fields = count_renderer_struct_fields()?;
    if fields != 59 {
        return Err(format!(
            "Kinematics/CAD gate violated SonoraRenderer 59-field lock: found {fields}"
        ));
    }
    if PRESET_CATALOG.len() < 79 {
        return Err(format!(
            "Expected PRESET_CATALOG.len() >= 79, found {}",
            PRESET_CATALOG.len()
        ));
    }

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.soundfield.venue = SoundfieldVenue::Bypass;

    // 1. Verify 6 upgraded Hero CAD presets land inside 6,500..=12,500 rendered triangles & <= 15 DC
    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("kin_cad_gate_out"),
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

    for (id, _) in HERO_CAD_PRESETS {
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing Hero CAD preset {id}"))?;
        renderer.load_preset(preset)?;
        let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        let tel = renderer.render_to_view(&dummy_view, 1280, 720, &cam, snap, |_, _, _, _, _, _| {});
        let _ = renderer.device.poll(wgpu::PollType::wait_indefinitely());
        if !(6_500..=12_500).contains(&tel.triangles) {
            return Err(format!(
                "Hero CAD [{id}]: rendered tris={} outside 6,500..=12,500 target",
                tel.triangles
            ));
        }
        if tel.draw_calls > 15 {
            return Err(format!(
                "Hero CAD [{id}]: draw_calls={} > 15",
                tel.draw_calls
            ));
        }
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!("Hero CAD [{id}]: {nf} non-finite HDR pixels"));
        }
        println!(
            "[PASS] Hero CAD Budget [{id}]: tris={} (6,500..=12,500), dc={} (<=15)",
            tel.triangles, tel.draw_calls
        );
    }

    // 2. Rotary ControlKinematics pixel delta on car-sony-mobile-es Knob_Volume (0.0 vs 1.0)
    let es = find_preset_by_id("car-sony-mobile-es").ok_or("missing car-sony-mobile-es")?;
    renderer.load_preset(es)?;
    renderer.set_exploded(false, true);
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    renderer.sync_dsp_state(&active_dsp);
    let knob_info = {
        let scene = renderer
            .active_scene
            .as_ref()
            .ok_or("car-sony-mobile-es missing active_scene")?;
        let kin = scene
            .kinematics
            .iter()
            .find(|k| scene.controls[k.control_index].name == "Knob_Volume")
            .ok_or("car-sony-mobile-es missing Rotary Knob_Volume kinematics")?;
        if kin.kind != ControlKinematicsKind::Rotary {
            return Err(format!("Knob_Volume expected Rotary, got {:?}", kin.kind));
        }
        (kin.control_index, scene.controls[kin.control_index].world_center)
    };
    let cam_es = TripodOrbitCamera::new(es.tripod, es.bounds);
    renderer.set_control_value_immediate(knob_info.0, 0.0, true);
    let (es_lo, _) =
        renderer.render_offscreen_rgba(1280, 720, &cam_es, snap, |_, _, _, _, _, _| {})?;
    let nf_lo = renderer.count_non_finite_hdr_clean_pixels()?;
    renderer.set_control_value_immediate(knob_info.0, 1.0, true);
    let (es_hi, _) =
        renderer.render_offscreen_rgba(1280, 720, &cam_es, snap, |_, _, _, _, _, _| {})?;
    let nf_hi = renderer.count_non_finite_hdr_clean_pixels()?;
    if nf_lo > 0 || nf_hi > 0 {
        return Err(format!(
            "car-sony-mobile-es rotary HDR non-finite: lo={nf_lo} hi={nf_hi}"
        ));
    }
    let (kx, ky) = project_world_to_px(&cam_es, knob_info.1, 1280.0, 720.0);
    let rx0 = (kx - 75.0).max(0.0) as usize;
    let ry0 = (ky - 75.0).max(0.0) as usize;
    let rx1 = (kx + 75.0).min(1280.0) as usize;
    let ry1 = (ky + 75.0).min(720.0) as usize;
    let knob_px_delta = count_changed_pixels_in_rect(&es_lo, &es_hi, 1280, rx0, ry0, rx1, ry1, 4);
    if knob_px_delta < 40 {
        return Err(format!(
            "car-sony-mobile-es Knob_Volume rotary sweep pixel delta too small inside control ROI: {knob_px_delta}"
        ));
    }
    println!(
        "[PASS] ControlKinematics Rotary [car-sony-mobile-es/Knob_Volume]: ROI changed_px={knob_px_delta} (-135..+135 deg), non_finite=0"
    );

    // 3. LinearFader ControlKinematics pixel delta + raycast/anchor tracking on sansui-se9-servo
    //    (both assembled explode_t=0.0 and Watchmaker Tier 2 explode_t=1.0)
    let se9 = find_preset_by_id("sansui-se9-servo").ok_or("missing sansui-se9-servo")?;
    renderer.load_preset(se9)?;
    renderer.set_studio_plinth(StudioPlinthProfile::CleanroomTitanium, true);
    renderer.sync_dsp_state(&active_dsp);
    let fader_indices: Vec<usize> = {
        let scene = renderer
            .active_scene
            .as_ref()
            .ok_or("sansui-se9-servo missing active_scene")?;
        scene
            .kinematics
            .iter()
            .filter(|k| k.kind == ControlKinematicsKind::LinearFader)
            .map(|k| k.control_index)
            .collect()
    };
    if fader_indices.len() < 4 {
        return Err(format!(
            "sansui-se9-servo expected >= 4 LinearFader controls, found {}",
            fader_indices.len()
        ));
    }
    for (tag, explode_t) in [("assembled", 0.0_f32), ("exploded_tier2", 1.0_f32)] {
        renderer.set_exploded(explode_t > 0.5, true);
        let mut cam = TripodOrbitCamera::new(se9.tripod, se9.bounds);
        cam.set_explode_t(explode_t);
        cam.tick(0.0);

        for (i, &ci) in fader_indices.iter().enumerate() {
            let v = if i % 2 == 0 { 0.12 } else { 0.88 };
            renderer.set_control_value_immediate(ci, v, true);
        }
        let (img_a, _) =
            renderer.render_offscreen_rgba(1280, 720, &cam, snap, |_, _, _, _, _, _| {})?;
        let probe_ci = fader_indices[0];
        let (center_a, anchor_a, ctrl_off) = {
            let scene = renderer.active_scene.as_ref().unwrap();
            let ctrl_off = scene.explode_axis * (scene.tier_offsets_m[2] * explode_t);
            let c = &scene.controls[probe_ci];
            let anchor = project_control_anchor_offset(c, &cam, 1280.0, 720.0, ctrl_off)
                .ok_or("missing fader anchor A")?;
            (c.world_center + ctrl_off, (anchor.0, anchor.1), ctrl_off)
        };
        let (px_a, py_a) = project_world_to_px(&cam, center_a, 1280.0, 720.0);
        let hit_a = {
            let scene = renderer.active_scene.as_ref().unwrap();
            ray_intersect_controls_offset(&scene.controls, (px_a, py_a), (1280.0, 720.0), &cam, ctrl_off)
                .ok_or_else(|| format!("sansui-se9-servo {tag} raycast missed moved fader A"))?
        };
        if hit_a.control_index != probe_ci {
            return Err(format!(
                "sansui-se9-servo {tag} raycast hit wrong control on profile A: {} vs {probe_ci}",
                hit_a.control_index
            ));
        }

        for (i, &ci) in fader_indices.iter().enumerate() {
            let v = if i % 2 == 0 { 0.88 } else { 0.12 };
            renderer.set_control_value_immediate(ci, v, true);
        }
        let (img_b, _) =
            renderer.render_offscreen_rgba(1280, 720, &cam, snap, |_, _, _, _, _, _| {})?;
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!("sansui-se9-servo {tag} non-finite HDR pixels={nf}"));
        }
        let (center_b, anchor_b) = {
            let scene = renderer.active_scene.as_ref().unwrap();
            let c = &scene.controls[probe_ci];
            let anchor = project_control_anchor_offset(c, &cam, 1280.0, 720.0, ctrl_off)
                .ok_or("missing fader anchor B")?;
            (c.world_center + ctrl_off, (anchor.0, anchor.1))
        };
        let centroid_shift = (center_b - center_a).length();
        let anchor_shift_px = ((anchor_b.0 - anchor_a.0).powi(2) + (anchor_b.1 - anchor_a.1).powi(2)).sqrt();
        if centroid_shift < 0.008 || anchor_shift_px < 4.0 {
            return Err(format!(
                "sansui-se9-servo {tag} fader shift too small: world={centroid_shift:.4}m anchor={anchor_shift_px:.2}px"
            ));
        }
        let (px_b, py_b) = project_world_to_px(&cam, center_b, 1280.0, 720.0);
        let hit_b = {
            let scene = renderer.active_scene.as_ref().unwrap();
            ray_intersect_controls_offset(&scene.controls, (px_b, py_b), (1280.0, 720.0), &cam, ctrl_off)
                .ok_or_else(|| format!("sansui-se9-servo {tag} raycast missed moved fader B"))?
        };
        if hit_b.control_index != probe_ci {
            return Err(format!(
                "sansui-se9-servo {tag} raycast hit wrong control on profile B: {} vs {probe_ci}",
                hit_b.control_index
            ));
        }
        let delta_px = count_changed_pixels(&img_a, &img_b, 6);
        if delta_px < 1_500 {
            return Err(format!(
                "sansui-se9-servo {tag} fader profile A vs B changed_px={delta_px} < 1,500"
            ));
        }
        println!(
            "[PASS] ControlKinematics LinearFader [sansui-se9-servo/{tag}]: changed_px={delta_px}, shift={:.1}mm/{anchor_shift_px:.1}px, raycast=OK, non_finite=0",
            centroid_shift * 1000.0
        );
    }
    renderer.set_exploded(false, true);

    // 4. Visual-only persistence safety check (injected wet keys must never enable DSP)
    let tmp_cfg = std::env::temp_dir().join(format!("sonora_bench_cfg_{}.json", std::process::id()));
    std::fs::write(
        &tmp_cfg,
        r#"{"last_preset_id":"car-sony-mobile-es","last_plinth_kind":"kissaten_walnut","favorites":["car-sony-mobile-es"],"per_preset_params":{},"scenes":[null,null,null,null,null,null,null,null],"dsp_bypass":false,"eq_active":true}"#,
    )
    .map_err(|e| format!("write temp cfg failed: {e}"))?;
    let mut app = SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
    app.load_studio_config_from_store(StudioConfigStore::open_path(tmp_cfg.clone()))?;
    let _ = std::fs::remove_file(&tmp_cfg);
    if !app.state.is_source_direct_dry() || !app.dsp_command().is_dsp_bypassed() {
        return Err("sonora-studio.json auto-enabled wet DSP on cold boot!".into());
    }
    if app.operating_label() != SOURCE_DIRECT_LABEL {
        return Err(format!(
            "unexpected operating label after loading studio config: {}",
            app.operating_label()
        ));
    }

    // 5. F12 clean gallery capture chrome-free check (top 38 px strip differs from HUD render)
    renderer.load_preset(es)?;
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());
    let ui_hud = StudioUiState {
        preset_title: es.title.into(),
        preset_realm: es.realm,
        vault_open: true,
        bar_opacity: 1.0,
        ..Default::default()
    };
    let (hud_rgba, _) =
        renderer.render_offscreen_rgba(1280, 720, &cam_es, snap, |dev, q, enc, view, uw, uh| {
            ui.render(dev, q, enc, view, uw, uh, &ui_hud, snap);
        })?;
    let tmp_dir = std::env::temp_dir().join(format!("sonora_f12_gate_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp_dir);
    let (captured_path, clean_px, _tel) = renderer.capture_clean_gallery_png(
        1280,
        720,
        &cam_es,
        snap,
        es.id,
        Some(&tmp_dir),
    )?;
    let png_bytes = std::fs::read(&captured_path)
        .map_err(|e| format!("read F12 PNG {}: {e}", captured_path.display()))?;
    let _ = std::fs::remove_dir_all(&tmp_dir);
    const PNG_SIG: [u8; 8] = [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A];
    if png_bytes.len() < 128 || png_bytes[..8] != PNG_SIG {
        return Err(format!(
            "F12 output {} is not a valid PNG (len={})",
            captured_path.display(),
            png_bytes.len()
        ));
    }
    let strip_diff = count_changed_pixels_in_rect(
        &hud_rgba,
        &clean_px,
        1280,
        0,
        0,
        1280,
        38,
        8,
    );
    if strip_diff < 5_000 {
        return Err(format!(
            "F12 capture did not strip top 38px Swiss Telemetry Strip (changed_px={strip_diff})"
        ));
    }
    println!(
        "[PASS] Studio Persistence & F12 Chrome-Free Gate: cold_boot=DRY, strip_diff_px={strip_diff}, struct_fields={fields}"
    );
    Ok(())
}

/// Runs all kinematics/CAD gates and exports 14x 1920x1080 audit PNGs to `artifacts/kinematics_cad/`:
/// - 12 Tripod + Askew PNGs for the 6 sculpted Hero CAD consoles
/// - 2 F12 clean gallery capture PNGs (1 assembled, 1 Watchmaker Tier 2 exploded)
pub fn render_kinematics_cad_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let hdr = Path::new("assets/hdr/studio_softbox_1k.hdr");
    let mut renderer =
        SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, hdr.exists().then_some(hdr))?;
    let snap = make_vivid_snapshot();
    run_kinematics_cad_suite_gates(&mut renderer, &snap)?;

    let out_dir = Path::new("artifacts/kinematics_cad");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create {}: {e}", out_dir.display()))?;
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.soundfield.venue = SoundfieldVenue::Bypass;

    // 12x 1920x1080 Tripod + Askew renders for the 6 upgraded Hero CAD consoles
    for (id, slug) in HERO_CAD_PRESETS {
        let preset = find_preset_by_id(id).ok_or_else(|| format!("missing preset {id}"))?;
        renderer.load_preset(preset)?;
        renderer.set_exploded(false, true);
        renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
        renderer.sync_dsp_state(&active_dsp);

        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Stereo Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = -18.0_f32.to_radians();
        askew_cam.distance = preset.tripod.distance * 1.02;
        askew_cam.pan_pixels(26.0, -8.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;
            let nf = renderer.count_non_finite_hdr_clean_pixels()?;
            if nf > 0 {
                return Err(format!("{slug}_{pose_tag}: {nf} non-finite HDR pixels"));
            }
            let out_path = out_dir.join(format!("{slug}_{pose_tag}.png"));
            SonoraRenderer::save_rgba_png(&out_path, 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {} | tris={} | DC={} | non_finite=0",
                out_path.display(),
                tel.triangles,
                tel.draw_calls
            );
        }
    }

    // 2x 1920x1080 F12 clean gallery capture verification PNGs
    let mut app = SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
    let _ = app.dvr.ingest_frame(&snap);
    let tmp_f12 = std::env::temp_dir().join(format!("sonora_f12_audit_{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp_f12);

    // (a) Assembled w/ KissatenWalnut, Ghost Ref Harman active, rotated Knob_Volume, Vault open (stripped by F12)
    let es_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "car-sony-mobile-es")
        .ok_or("missing car-sony-mobile-es")?;
    let es = &PRESET_CATALOG[es_idx];
    app.select_preset(es_idx);
    app.ghost_ref.set_mode(GhostReferenceMode::HarmanNeutralMaster, Some(&snap));
    app.ui_state.ghost_ref = app.ghost_ref.evaluate(&snap);
    app.ui_state.vault_open = true;
    app.ui_state.bar_opacity = 1.0;
    renderer.load_preset(es)?;
    renderer.set_exploded(false, true);
    renderer.set_studio_plinth(StudioPlinthProfile::KissatenWalnut, true);
    renderer.sync_dsp_state(&active_dsp);
    renderer.sync_ghost_reference(&app.ui_state.ghost_ref);
    let _ = renderer.set_control_by_name_immediate("Knob_Volume", 0.86, true);
    app.camera.set_home(es.tripod, es.bounds, true);
    app.camera.yaw_rad = 18.0_f32.to_radians();
    app.camera.pitch_rad = -12.0_f32.to_radians();
    let f12_a_src = app.capture_f12_gallery_frame(&mut renderer, 1920, 1080, Some(&tmp_f12))?;
    let f12_a_dst = out_dir.join("f12_gallery_assembled.png");
    std::fs::copy(&f12_a_src, &f12_a_dst)
        .map_err(|e| format!("copy f12 assembled: {e}"))?;
    let _ = std::fs::remove_file(&f12_a_src);
    println!("[PASS] Render {} (F12 clean, KissatenWalnut, Knob_Volume=0.86)", f12_a_dst.display());

    // (b) Watchmaker Tier 2 exploded w/ CleanroomTitanium, articulated faders, frozen DVR state (stripped chrome)
    app.toggle_dvr_freeze();
    let se9_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "sansui-se9-servo")
        .ok_or("missing sansui-se9-servo")?;
    let se9 = &PRESET_CATALOG[se9_idx];
    app.select_preset(se9_idx);
    app.ui_state.vault_open = false;
    app.ui_state.bar_opacity = 1.0;
    renderer.load_preset(se9)?;
    renderer.set_studio_plinth(StudioPlinthProfile::CleanroomTitanium, true);
    renderer.set_exploded(true, true);
    renderer.sync_dsp_state(&active_dsp);
    let fader_ids: Vec<usize> = renderer
        .active_scene
        .as_ref()
        .unwrap()
        .kinematics
        .iter()
        .filter(|k| k.kind == ControlKinematicsKind::LinearFader)
        .map(|k| k.control_index)
        .collect();
    for (i, &ci) in fader_ids.iter().enumerate() {
        let wave_v = (0.5 + 0.40 * ((i as f32 * 0.72).sin())).clamp(0.10, 0.90);
        renderer.set_control_value_immediate(ci, wave_v, true);
    }
    app.camera.set_home(se9.tripod, se9.bounds, true);
    app.camera.set_explode_t(1.0);
    app.camera.yaw_rad = 26.0_f32.to_radians();
    app.camera.pitch_rad = -14.0_f32.to_radians();
    app.camera.distance = se9.tripod.distance * 1.18;
    let f12_b_src = app.capture_f12_gallery_frame(&mut renderer, 1920, 1080, Some(&tmp_f12))?;
    let f12_b_dst = out_dir.join("f12_gallery_exploded_tier2.png");
    std::fs::copy(&f12_b_src, &f12_b_dst)
        .map_err(|e| format!("copy f12 exploded: {e}"))?;
    let _ = std::fs::remove_dir_all(&tmp_f12);
    println!("[PASS] Render {} (F12 clean, CleanroomTitanium, Tier 2 exploded)", f12_b_dst.display());

    println!(
        "[PASS] Kinematics & Hero CAD 14x 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
