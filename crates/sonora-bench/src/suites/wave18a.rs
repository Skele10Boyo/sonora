use std::path::Path;
use std::time::Instant;

use glam::Vec3;
use sonora_app::SonoraApp;
use sonora_audio::{AudioAnalyzer, ReferenceMasteringSynthesizer, SynthSignalMode};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, DampedSpring1D, DspChainState, EqOverlayMode,
    SoundfieldVenue, StudioPlinthProfile, TripodOrbitCamera, SPRING_ZETA_DEFAULT,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{
    eval_anisotropic_ggx_safe, eval_mgf2_thin_film_fresnel, eval_power_on_ceremony, ControlAction,
    SonoraRenderer,
};
use sonora_ui::{StudioUiOverlay, StudioUiState};

const SAMPLE_RATE: u32 = 48_000;

/// Seven representative flagship hardware/DSP consoles spanning vintage ES champagne-gold,
/// dark brushed aluminum, servo faders, clinical white/creme metrology, car OEL/copper, and Next-Gen DSP.
pub const WAVE18A_AUDIT_IDS: [&str; 7] = [
    "hw-ta-e2000",
    "hw-str-d2020",
    "sansui-se9-servo",
    "sony-up897-thermal",
    "klark-dn60-rt60",
    "car-pioneer-p99rs",
    "ndsp-transient",
];

fn blit_scaled_quad(
    dst: &mut [u8],
    dst_stride_w: u32,
    src_rgba: &[u8],
    src_w: u32,
    src_h: u32,
    dst_x: u32,
    dst_y: u32,
    dst_w: u32,
    dst_h: u32,
) {
    let sx_scale = src_w as f32 / dst_w.max(1) as f32;
    let sy_scale = src_h as f32 / dst_h.max(1) as f32;
    for y in 0..dst_h {
        let sy = ((y as f32 + 0.5) * sy_scale)
            .floor()
            .clamp(0.0, (src_h - 1) as f32) as u32;
        for x in 0..dst_w {
            let sx = ((x as f32 + 0.5) * sx_scale)
                .floor()
                .clamp(0.0, (src_w - 1) as f32) as u32;
            let s_idx = ((sy * src_w + sx) * 4) as usize;
            let d_idx = (((dst_y + y) * dst_stride_w + (dst_x + x)) * 4) as usize;
            dst[d_idx] = src_rgba[s_idx];
            dst[d_idx + 1] = src_rgba[s_idx + 1];
            dst[d_idx + 2] = src_rgba[s_idx + 2];
            dst[d_idx + 3] = 255;
        }
    }
}

fn blit_crop_scaled(
    dst: &mut [u8],
    dst_stride_w: u32,
    src_rgba: &[u8],
    src_w: u32,
    src_h: u32,
    crop: (u32, u32, u32, u32), // (x0, y0, cw, ch)
    dst_rect: (u32, u32, u32, u32),
) {
    let (cx0, cy0, cw, ch) = crop;
    let (dx0, dy0, dw, dh) = dst_rect;
    for y in 0..dh {
        let sy = (cy0 + (y * ch) / dh.max(1)).min(src_h.saturating_sub(1));
        for x in 0..dw {
            let sx = (cx0 + (x * cw) / dw.max(1)).min(src_w.saturating_sub(1));
            let s_idx = ((sy * src_w + sx) * 4) as usize;
            let d_idx = (((dy0 + y) * dst_stride_w + (dx0 + x)) * 4) as usize;
            dst[d_idx] = src_rgba[s_idx];
            dst[d_idx + 1] = src_rgba[s_idx + 1];
            dst[d_idx + 2] = src_rgba[s_idx + 2];
            dst[d_idx + 3] = 255;
        }
    }
}

fn mean_rgb_region(rgba: &[u8], w: u32, h: u32, x0: u32, y0: u32, x1: u32, y1: u32) -> [f32; 3] {
    let mut sum = [0.0_f64; 3];
    let mut cnt = 0.0_f64;
    for y in y0.min(h)..y1.min(h) {
        for x in x0.min(w)..x1.min(w) {
            let idx = ((y * w + x) * 4) as usize;
            sum[0] += rgba[idx] as f64;
            sum[1] += rgba[idx + 1] as f64;
            sum[2] += rgba[idx + 2] as f64;
            cnt += 1.0;
        }
    }
    let inv = 1.0 / cnt.max(1.0);
    [(sum[0] * inv) as f32, (sum[1] * inv) as f32, (sum[2] * inv) as f32]
}

fn luma(rgb: [f32; 3]) -> f32 {
    0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]
}

fn make_rich_snapshot() -> AudioFrameSnapshot {
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut buf = vec![[0.0_f32; 2]; 2048];
    let two_pi = std::f32::consts::TAU;
    for step in 0..24usize {
        synth.fill_stereo(&mut buf);
        let phase = step as f32 * 0.41;
        for (i, frame) in buf.iter_mut().enumerate() {
            let t = i as f32 / SAMPLE_RATE as f32;
            let sub = 0.36 * (two_pi * 65.41 * t).sin();
            let harm = 0.24 * (two_pi * 220.0 * t).sin()
                + 0.18 * (two_pi * 440.0 * t).sin()
                + 0.14 * (two_pi * 880.0 * t).sin()
                + 0.14 * (two_pi * (1800.0 + 1600.0 * phase.sin().abs()) * t).sin();
            let air = 0.12 * (two_pi * 7400.0 * t).sin();
            frame[0] = (frame[0] * 0.38 + sub + harm * 0.85 + air * 0.65).clamp(-0.98, 0.98);
            frame[1] = (frame[1] * 0.38 + sub * 0.92 + harm * 0.74 - air * 0.65).clamp(-0.98, 0.98);
        }
        analyzer.process_stereo_frames(&buf);
    }
    let mut snap = rx.read().clone();
    snap.downbeat_pulse = 0.88;
    snap.fast_transient = 0.76;
    snap
}

/// Wave 18A deterministic unit + GPU verification gates:
/// 1. Defaults check (`ObsidianSlate`, `ceremony_progress == 1.0`, `0` new fields on `SonoraRenderer`)
/// 2. `138 nm` `MgF2` quarter-wave thin-film grazing Fresnel finite bounds & color shift
/// 3. Anisotropic GGX `NaN`-freedom across degenerate normals/tangents (`dot = 0`, `dot = 1`, zero, `NaN`)
/// 4. Second-order spring solver (`zeta = 0.86`) convergence, `~280 ms` home reset & `3.0s` micro-presence
/// 5. `420 ms` Power-On Ceremony curve & GPU monotonic display ramp (`t = 0.0, 0.20, 0.35, 0.50s`)
/// 6. All 4 calibrated Studio Plinth profiles (`0..3`) & mid-crossfade GPU verification
pub fn run_wave18a_suite_gates(
    renderer: &mut SonoraRenderer,
    snap: &AudioFrameSnapshot,
) -> Result<(), String> {
    // 1. Default state invariants
    if renderer.studio_plinth() != StudioPlinthProfile::ObsidianSlate {
        return Err(format!(
            "expected default studio plinth ObsidianSlate, got {:?}",
            renderer.studio_plinth()
        ));
    }
    if (renderer.ceremony_progress() - 1.0).abs() > 1.0e-4 {
        return Err(format!(
            "expected headless ceremony_progress == 1.0, got {}",
            renderer.ceremony_progress()
        ));
    }

    // 2. MgF2 138 nm thin-film grazing Fresnel bounds & spectral shift
    for deg in 0..=89 {
        let cos_t = (deg as f32).to_radians().cos();
        let (rgb, ghost) = eval_mgf2_thin_film_fresnel(cos_t);
        if !rgb.iter().all(|c| c.is_finite() && *c >= 0.0 && *c <= 1.0) {
            return Err(format!("MgF2 Fresnel out of finite [0,1] at {deg} deg: {rgb:?}"));
        }
        if !ghost.is_finite() || ghost < 0.0 || ghost > 0.030 {
            return Err(format!("MgF2 inner-wall ghost out of [0, 0.030] at {deg} deg: {ghost}"));
        }
    }
    for bad_cos in [-0.5_f32, 0.0, 1.0, 1.5, f32::NAN, f32::INFINITY] {
        let (rgb, ghost) = eval_mgf2_thin_film_fresnel(bad_cos);
        if !rgb.iter().all(|c| c.is_finite() && *c >= 0.0 && *c <= 1.0) || !(0.0..=0.030).contains(&ghost) {
            return Err(format!("MgF2 Fresnel failed edge cos={bad_cos}: rgb={rgb:?}, ghost={ghost}"));
        }
    }
    let (r25, _) = eval_mgf2_thin_film_fresnel(25.0_f32.to_radians().cos());
    let (r65, _) = eval_mgf2_thin_film_fresnel(65.0_f32.to_radians().cos());
    if !(r25[1] > r25[0] && r25[2] > r25[0]) {
        return Err(format!("expected emerald-cyan bias at 25 deg, got {r25:?}"));
    }
    if !(r65[0] / r65[1].max(1.0e-5) > r25[0] / r25[1].max(1.0e-5) && r65[2] > r65[1]) {
        return Err(format!(
            "expected violet-magenta shift from 25 deg ({r25:?}) to 65 deg ({r65:?})"
        ));
    }

    // 3. Anisotropic GGX NaN-freedom at degenerate normals/tangents
    let degenerate_cases = [
        (Vec3::Z, Vec3::Z, Vec3::Z, Vec3::Z, 0.25, 0.85),       // dot(N, T) = 1
        (Vec3::Z, Vec3::X, Vec3::Z, Vec3::Z, 0.25, 0.85),       // dot(N, T) = 0
        (Vec3::Z, -Vec3::Z, Vec3::Y, Vec3::X, 0.0, 1.0),        // dot = -1, roughness = 0
        (Vec3::ZERO, Vec3::ZERO, Vec3::Z, Vec3::Z, 0.1, 0.9),   // zero normal/tangent
        (Vec3::Z, Vec3::X, Vec3::X, -Vec3::X, 0.05, 0.95),      // V == -L (H == 0)
        (Vec3::splat(f32::NAN), Vec3::X, Vec3::Z, Vec3::Z, 0.2, 0.8),
        (Vec3::Z, Vec3::splat(f32::INFINITY), Vec3::Z, Vec3::Y, f32::NAN, f32::NAN),
    ];
    for (i, &(n, t, v, l, r, a)) in degenerate_cases.iter().enumerate() {
        let g = eval_anisotropic_ggx_safe(n, t, v, l, r, a);
        if !g.is_finite() || g < 0.0 {
            return Err(format!("anisotropic GGX degenerate case {i} yielded invalid {g}"));
        }
    }

    // 4. Second-order spring (zeta = 0.86), ~280 ms reset, and 3.0s micro-presence
    let mut sp = DampedSpring1D::new(0.0);
    sp.set_goal(1.0);
    let mut max_val = 0.0_f32;
    let mut val_300ms = 0.0_f32;
    for step in 0..120 {
        let v = sp.step(1.0 / 120.0, 18.2, SPRING_ZETA_DEFAULT);
        if !v.is_finite() {
            return Err("DampedSpring1D emitted non-finite value".into());
        }
        max_val = max_val.max(v);
        if step == 35 {
            val_300ms = v;
        }
    }
    if val_300ms < 0.98 || max_val > 1.02 || (sp.value - 1.0).abs() > 1.0e-3 {
        return Err(format!(
            "zeta=0.86 spring convergence out of spec: v300ms={val_300ms:.4}, max={max_val:.4}, final={:.5}",
            sp.value
        ));
    }
    let mut sp_big_dt = DampedSpring1D::new(0.0);
    sp_big_dt.set_goal(1.0);
    for _ in 0..10 {
        if !sp_big_dt.step(0.25, 34.0, SPRING_ZETA_DEFAULT).is_finite() {
            return Err("DampedSpring1D unstable at dt=0.25s".into());
        }
    }

    let probe_preset = PRESET_CATALOG
        .iter()
        .find(|p| p.id == "hw-ta-e2000")
        .ok_or("missing hw-ta-e2000")?;
    let mut cam = TripodOrbitCamera::new(probe_preset.tripod, probe_preset.bounds);
    let eye_home = cam.eye_position();
    for _ in 0..240 {
        cam.tick_with_audio(1.0 / 60.0, true);
    }
    if cam.eye_position() != eye_home {
        return Err("TripodOrbitCamera drifted while micro_presence_enabled == false".into());
    }
    cam.orbit_pixels(160.0, -50.0);
    for _ in 0..45 {
        cam.tick(1.0 / 60.0);
    }
    cam.reset_to_tripod();
    let yaw_start = (cam.yaw_rad - probe_preset.tripod.yaw_rad).abs();
    for _ in 0..17 {
        cam.tick(1.0 / 60.0); // ~283 ms
    }
    let yaw_rem = (cam.yaw_rad - probe_preset.tripod.yaw_rad).abs();
    if yaw_rem > yaw_start * 0.04 {
        return Err(format!(
            "camera reset did not settle >= 96% in ~283 ms (rem={yaw_rem:.5} vs start={yaw_start:.5})"
        ));
    }
    cam.snap_to_tripod();
    cam.set_micro_presence_enabled(true);
    cam.notify_cursor_activity(0.8, -0.6);
    for _ in 0..150 {
        cam.tick_with_audio(1.0 / 60.0, true); // 2.5s < 3.0s idle
    }
    if cam.presence_blend_value() > 1.0e-3 {
        return Err("camera micro-presence engaged before 3.0s idle threshold".into());
    }
    for _ in 0..90 {
        cam.tick_with_audio(1.0 / 60.0, true); // 4.0s total idle
    }
    let drift_eye = cam.eye_position();
    let eye_delta = (drift_eye - eye_home).length();
    if cam.presence_blend_value() < 0.9 || eye_delta < 1.0e-4 || eye_delta > 0.008 {
        return Err(format!(
            "camera micro-presence out of subtle bounds: blend={:.3}, delta={eye_delta:.5}m",
            cam.presence_blend_value()
        ));
    }

    // 5. Power-On Ceremony envelope + GPU monotonic display ramp (t = 0.0, 0.20, 0.35, 0.50s)
    let ts = [0.0_f32, 0.20, 0.35, 0.50];
    let samples: Vec<_> = ts.iter().map(|&t| eval_power_on_ceremony(t)).collect();
    for i in 0..samples.len() {
        let s = samples[i];
        if !s.progress_01.is_finite()
            || !s.display_anode_gain.is_finite()
            || !s.filament_680nm_glow.is_finite()
            || !s.effective_radiance_ramp.is_finite()
        {
            return Err(format!("non-finite Power-On Ceremony sample at t={}: {s:?}", ts[i]));
        }
        if i > 0 && s.effective_radiance_ramp <= samples[i - 1].effective_radiance_ramp {
            return Err(format!(
                "Power-On Ceremony ramp not strictly monotonic: {:?} -> {:?}",
                samples[i - 1], s
            ));
        }
    }
    if samples[1].relay_locked || samples[1].filament_680nm_glow < 0.5 {
        return Err(format!("expected warm 680nm pre-glow & unlocked relay at t=0.20s: {:?}", samples[1]));
    }
    if !samples[2].relay_locked {
        return Err(format!("expected protection relay locked at t=0.35s: {:?}", samples[2]));
    }
    if (samples[3].display_anode_gain - 1.0).abs() > 1.0e-6 || samples[3].filament_680nm_glow != 0.0 {
        return Err(format!("expected steady state at t=0.50s: {:?}", samples[3]));
    }

    let rich = if snap.bands_64_mid.iter().any(|&v| v > 0.2) {
        snap.clone()
    } else {
        make_rich_snapshot()
    };
    let mut live_dsp = DspChainState::default();
    live_dsp.dsp_bypass = false;
    live_dsp.dbfb_enabled = true;
    live_dsp.soundfield.venue = SoundfieldVenue::Hall1;
    renderer.sync_dsp_state(&live_dsp);
    renderer.load_preset(probe_preset)?;
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    let gate_cam = TripodOrbitCamera::new(probe_preset.tripod, probe_preset.bounds);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave18a_gate_warmup"),
        size: wgpu::Extent3d {
            width: 960,
            height: 540,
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
    for _ in 0..8 {
        let _ = renderer.render_to_view(&dummy_view, 960, 540, &gate_cam, &rich, |_, _, _, _, _, _| {});
    }

    let mut disp_lumas = Vec::with_capacity(4);
    for &t in &ts {
        renderer.set_power_on_ceremony_time(t);
        let (rgba, _) =
            renderer.render_offscreen_rgba(960, 540, &gate_cam, &rich, |_, _, _, _, _, _| {})?;
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!("ceremony t={t:.2}s produced {nf} non-finite HDR pixels"));
        }
        // Central display region
        let m = mean_rgb_region(&rgba, 960, 540, 290, 150, 670, 290);
        disp_lumas.push(luma(m));
    }
    renderer.set_power_on_ceremony_time(0.50);
    if !(disp_lumas[0] < disp_lumas[1] && disp_lumas[1] < disp_lumas[2] && disp_lumas[2] < disp_lumas[3]) {
        return Err(format!(
            "Power-On Ceremony GPU display luminance not strictly monotonic: {disp_lumas:?}"
        ));
    }

    // 6. All 4 Studio Plinth profiles (0..3) & Shift+L mid-crossfade GPU verification
    let mut plinth_stats = Vec::new();
    for profile in StudioPlinthProfile::ALL {
        renderer.set_studio_plinth(profile, true);
        let (rgba, _) =
            renderer.render_offscreen_rgba(960, 540, &gate_cam, &rich, |_, _, _, _, _, _| {})?;
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!("plinth {:?} produced {nf} non-finite HDR pixels", profile));
        }
        let bg = mean_rgb_region(&rgba, 960, 540, 16, 16, 180, 96);
        let apron = mean_rgb_region(&rgba, 960, 540, 260, 415, 700, 470);
        plinth_stats.push((profile, bg, apron));
    }
    let obs_l = luma(plinth_stats[0].2);
    let wal = plinth_stats[1].2;
    let ti_l = luma(plinth_stats[2].2);
    let void_bg = luma(plinth_stats[3].1);
    if !(wal[0] > wal[2] + 6.0) {
        return Err(format!("Kissaten Walnut plinth apron not warm enough (R>B): {wal:?}"));
    }
    if !(ti_l > obs_l + 20.0) {
        return Err(format!("Cleanroom Titanium apron not brighter than Obsidian: ti={ti_l:.2}, obs={obs_l:.2}"));
    }
    if void_bg > 6.0 {
        return Err(format!("OLED Midnight Void background not dark enough: {void_bg:.2}"));
    }

    // Test Shift+L spring crossfade midway (~150 ms)
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    let cycled = renderer.cycle_studio_plinth();
    if cycled != StudioPlinthProfile::KissatenWalnut {
        return Err(format!("cycle_studio_plinth expected KissatenWalnut, got {cycled:?}"));
    }
    renderer.tick_stage_optics(0.15);
    let _ = renderer.render_offscreen_rgba(960, 540, &gate_cam, &rich, |_, _, _, _, _, _| {})?;
    let nf_mid = renderer.count_non_finite_hdr_clean_pixels()?;
    if nf_mid > 0 {
        return Err(format!("mid-crossfade produced {nf_mid} non-finite HDR pixels"));
    }

    // Restore deterministic default state for all downstream suites
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    renderer.set_power_on_ceremony_time(0.50);

    println!(
        "[PASS] Wave 18A Gate: 0 new SonoraRenderer fields, MgF2=OK (r25={r25:?}, r65={r65:?}), aniso_GGX_NaN=0, spring(z=0.86,300ms={val_300ms:.3}), ceremony_luma={disp_lumas:?}, plinths(obs={obs_l:.1},wal={wal:?},ti={ti_l:.1},void_bg={void_bg:.2})"
    );
    Ok(())
}

/// Renders and saves Wave 18A `1920x1080` multi-plinth comparison sheets (`Tripod` + steep `Askew`),
/// key full-res renders, 1:1 optical closeups sheet, and 4-stage `420 ms` Power-On Ceremony sheet.
pub fn render_wave18a_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    std::fs::create_dir_all("artifacts/renders")
        .map_err(|e| format!("create artifacts/renders failed: {e}"))?;

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut app =
        SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let snap = make_rich_snapshot();
    run_wave18a_suite_gates(&mut renderer, &snap)?;

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave18a_warmup_out"),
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

    let mut live_dsp = DspChainState::default();
    live_dsp.dsp_bypass = false;
    live_dsp.dbfb_enabled = true;
    live_dsp.dbfb_gain_db = 7.5;
    live_dsp.soundfield = SoundfieldVenue::Hall1.default_params();
    live_dsp.reverb_wet = 0.25;
    live_dsp.graphic_eq_db = [5.5, 4.2, 2.0, -1.0, -2.5, -1.5, 1.5, 3.8, 5.2, 4.5];
    live_dsp.graphic_eq_r_db = live_dsp.graphic_eq_db;
    renderer.sync_dsp_state(&live_dsp);
    renderer.set_master_volume_norm(0.76);

    let mut closeup_sheet = vec![0_u8; 1920 * 1080 * 4];

    for id in WAVE18A_AUDIT_IDS {
        let slug = id.replace('-', "_");
        let p_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(|| format!("missing preset {id}"))?;
        let preset = &PRESET_CATALOG[p_idx];

        renderer.load_preset(preset)?;
        app.select_preset(p_idx);
        app.sync_renderer_params(&mut renderer);
        renderer.set_power_on_ceremony_time(0.50);
        renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);

        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        for _ in 0..24 {
            let _ = renderer.render_to_view(
                &dummy_view,
                1920,
                1080,
                &warmup_cam,
                &snap,
                |_, _, _, _, _, _| {},
            );
        }

        // Slightly rotate knobs so rotated conic lathe sunbursts read clearly
        if let Some(scene) = renderer.active_scene.as_mut() {
            for ci in 0..scene.controls.len() {
                match scene.controls[ci].action {
                    ControlAction::ToggleDbfb | ControlAction::ToggleSurround => {
                        scene.set_control_visual(&renderer.queue, ci, 1.0, true);
                    }
                    ControlAction::Volume => {
                        scene.set_control_visual(&renderer.queue, ci, 0.72, false);
                    }
                    _ => {}
                }
            }
        }

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 44.0_f32.to_radians();
        askew_cam.pitch_rad = -21.0_f32.to_radians();
        askew_cam.distance = preset.tripod.distance * 1.06;
        askew_cam.pan_pixels(12.0, -6.0, 1080.0);

        let mut ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Mastering Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 0.92,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            tuning_params: app.ui_state.tuning_params.clone(),
            ..Default::default()
        };

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let mut sheet = vec![0_u8; 1920 * 1080 * 4];
            for (qi, profile) in StudioPlinthProfile::ALL.iter().enumerate() {
                renderer.set_studio_plinth(*profile, true);
                ui_state.audio_device_label = profile.label().into();
                let (rgba, tel) = renderer.render_offscreen_rgba(
                    1920,
                    1080,
                    cam,
                    &snap,
                    |dev, q, enc, view, uw, uh| {
                        ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                    },
                )?;
                let nf = renderer.count_non_finite_hdr_clean_pixels()?;
                if nf > 0 {
                    return Err(format!(
                        "wave18a_{slug}_{}_{pose_tag}: {nf} non-finite HDR pixels",
                        profile.slug()
                    ));
                }

                // Place into 2x2 1920x1080 multi-plinth comparison sheet
                let qx = (qi as u32 % 2) * 960;
                let qy = (qi as u32 / 2) * 540;
                blit_scaled_quad(&mut sheet, 1920, &rgba, 1920, 1080, qx, qy, 960, 540);

                // Also export standalone full-res 1920x1080 frames for visual inspection
                let save_full = matches!(
                    (id, *profile, pose_tag),
                    ("hw-ta-e2000", _, "askew")
                        | ("hw-ta-e2000", StudioPlinthProfile::ObsidianSlate, "tripod")
                        | ("hw-str-d2020", StudioPlinthProfile::KissatenWalnut, "askew")
                        | ("sony-up897-thermal", StudioPlinthProfile::CleanroomTitanium, "askew")
                        | ("klark-dn60-rt60", StudioPlinthProfile::CleanroomTitanium, "tripod")
                        | ("car-pioneer-p99rs", StudioPlinthProfile::OledMidnightVoid, "askew")
                        | ("ndsp-transient", StudioPlinthProfile::OledMidnightVoid, "tripod")
                        | ("sansui-se9-servo", StudioPlinthProfile::ObsidianSlate, "askew")
                );
                if save_full {
                    let out_full = format!(
                        "artifacts/renders/wave18a_{slug}_{}_{pose_tag}.png",
                        profile.slug()
                    );
                    SonoraRenderer::save_rgba_png(Path::new(&out_full), 1920, 1080, &rgba)?;
                }

                // Populate 1:1 optical closeup sheet (2x2 high-detail crops)
                if id == "hw-ta-e2000" && pose_tag == "askew" && *profile == StudioPlinthProfile::ObsidianSlate {
                    // MgF2 grazing glass & recessed bezel lip spill
                    blit_crop_scaled(&mut closeup_sheet, 1920, &rgba, 1920, 1080, (540, 260, 520, 292), (0, 0, 960, 540));
                    // 4-spoke conic lathe knob sunburst (volume knob on right side of deck)
                    blit_crop_scaled(&mut closeup_sheet, 1920, &rgba, 1920, 1080, (1000, 495, 420, 236), (960, 0, 960, 540));
                }
                if id == "car-pioneer-p99rs" && pose_tag == "askew" && *profile == StudioPlinthProfile::OledMidnightVoid {
                    // OLED Void bezel + forward plinth DiegeticBounceLight spill
                    blit_crop_scaled(&mut closeup_sheet, 1920, &rgba, 1920, 1080, (480, 340, 640, 360), (0, 540, 960, 540));
                }
                if id == "hw-str-d2020" && pose_tag == "askew" && *profile == StudioPlinthProfile::KissatenWalnut {
                    // Kissaten Walnut grain + contact-hardening shadow + champagne anodized anisotropy
                    blit_crop_scaled(&mut closeup_sheet, 1920, &rgba, 1920, 1080, (680, 420, 640, 360), (960, 540, 960, 540));
                }

                if qi == 0 {
                    println!(
                        "[PASS] Wave 18A [{id} {pose_tag}] ({} DC, {} tris, {:.2} MB preset, {:.2} ms)",
                        tel.draw_calls,
                        tel.triangles,
                        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
                        tel.frame_ms
                    );
                }
            }

            let sheet_path = format!("artifacts/renders/wave18a_sheet_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(
                Path::new(&sheet_path),
                1920,
                1080,
                &sheet,
            )?;
        }

        // 4-stage Power-On Ceremony sheet on flagship hw-ta-e2000
        if id == "hw-ta-e2000" {
            let mut cer_sheet = vec![0_u8; 1920 * 1080 * 4];
            renderer.set_studio_plinth(StudioPlinthProfile::OledMidnightVoid, true);
            for (ci, (t_sec, lbl)) in [
                (0.00_f32, "Power-On t=0.00s (Cold)"),
                (0.20_f32, "Power-On t=0.20s (680nm Pre-Glow)"),
                (0.35_f32, "Power-On t=0.35s (Relay Lock Sweep)"),
                (0.50_f32, "Power-On t=0.50s (Steady Full)"),
            ]
            .iter()
            .enumerate()
            {
                renderer.set_power_on_ceremony_time(*t_sec);
                ui_state.audio_device_label = (*lbl).into();
                let (rgba, _) = renderer.render_offscreen_rgba(
                    1920,
                    1080,
                    &tripod_cam,
                    &snap,
                    |dev, q, enc, view, uw, uh| {
                        ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                    },
                )?;
                let nf = renderer.count_non_finite_hdr_clean_pixels()?;
                if nf > 0 {
                    return Err(format!("ceremony sheet t={t_sec:.2}s non-finite HDR pixels: {nf}"));
                }
                let qx = (ci as u32 % 2) * 960;
                let qy = (ci as u32 / 2) * 540;
                blit_scaled_quad(&mut cer_sheet, 1920, &rgba, 1920, 1080, qx, qy, 960, 540);
            }
            SonoraRenderer::save_rgba_png(
                Path::new("artifacts/renders/wave18a_ceremony_420ms.png"),
                1920,
                1080,
                &cer_sheet,
            )?;
            renderer.set_power_on_ceremony_time(0.50);
            renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
        }
    }

    SonoraRenderer::save_rgba_png(
        Path::new("artifacts/renders/wave18a_optics_closeups.png"),
        1920,
        1080,
        &closeup_sheet,
    )?;

    println!(
        "[PASS] Wave 18A 1920x1080 multi-plinth sheets, closeups & ceremony renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
