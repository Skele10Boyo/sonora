use std::path::Path;
use std::time::Instant;

use sonora_audio::AudioAnalyzer;
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, BayFocus, PresentationMode, TripodOrbitCamera,
    STEREO_PCM_1024,
};
use sonora_presets::find_preset_by_id;
use sonora_render::{SonoraRenderer, MAX_PRESET_VRAM_BYTES, MAX_RESIDENT_VRAM_BYTES};
use sonora_ui::{StudioUiOverlay, StudioUiState};

use crate::common::{max_snapshot_silence_residue, SAMPLE_RATE};

fn make_warmup_view(renderer: &SonoraRenderer, w: u32, h: u32) -> wgpu::TextureView {
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("vectorscope_audit_warmup"),
        size: wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(),
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    tex.create_view(&wgpu::TextureViewDescriptor::default())
}

fn save_crop(
    path: &str,
    rgba: &[u8],
    full_w: u32,
    full_h: u32,
    x0: u32,
    y0: u32,
    cw: u32,
    ch: u32,
) -> Result<(), String> {
    let x1 = (x0 + cw).min(full_w);
    let y1 = (y0 + ch).min(full_h);
    let w = x1.saturating_sub(x0).max(1);
    let h = y1.saturating_sub(y0).max(1);
    let mut crop_rgba = Vec::with_capacity((w * h * 4) as usize);
    for dy in 0..h {
        let src_row = ((y0 + dy) * full_w) as usize;
        for dx in 0..w {
            let i = (src_row + (x0 + dx) as usize) * 4;
            crop_rgba.extend_from_slice(&rgba[i..i + 4]);
        }
    }
    SonoraRenderer::save_rgba_png(Path::new(path), w, h, &crop_rgba)
}

fn synthesize_rich_stereo_block(buf: &mut [[f32; 2]; 1024], phase_idx: &mut u64, frame_i: u32) {
    let tau = std::f32::consts::TAU;
    let drum_env = (-((frame_i % 12) as f32) * 0.42).exp();
    let f_sweep = 980.0 + 3600.0 * (frame_i as f32 * 0.27).sin().abs();
    for s in buf.iter_mut() {
        let t = *phase_idx as f32 / SAMPLE_RATE as f32;
        // Rich harmonic stereo chord (C major 9 with quadrature wideness + bass + drum transients)
        let sub = 0.28 * (tau * 65.41 * t).sin() * (0.65 + 0.35 * drum_env);
        let c_l = 0.16 * (tau * 130.81 * t).sin()
            + 0.14 * (tau * 196.00 * t).sin()
            + 0.13 * (tau * 261.63 * t).sin()
            + 0.11 * (tau * 329.63 * t).sin()
            + 0.09 * (tau * 392.00 * t + 0.55).sin()
            + 0.08 * (tau * 587.33 * t).sin();
        let c_r = 0.16 * (tau * 130.81 * t + 0.12).sin()
            + 0.14 * (tau * 196.00 * t - 0.35).sin()
            + 0.13 * (tau * 261.63 * t + 1.05).cos()
            + 0.11 * (tau * 329.63 * t + 0.72).sin()
            + 0.09 * (tau * 392.00 * t - 0.85).cos()
            + 0.08 * (tau * 587.33 * t + 1.45).sin();
        let hi_transient = 0.16 * drum_env * (tau * f_sweep * t).sin();
        let hi_r = 0.16 * drum_env * (tau * f_sweep * t + 1.15).cos();
        s[0] = (sub + c_l + hi_transient).clamp(-0.96, 0.96);
        s[1] = (sub * 0.94 + c_r + hi_r).clamp(-0.96, 0.96);
        *phase_idx += 1;
    }
}

fn fill_axis_block(buf: &mut [[f32; 2]; STEREO_PCM_1024], mode: &str, phase_idx: &mut u64) {
    let tau = std::f32::consts::TAU;
    for s in buf.iter_mut() {
        let t = *phase_idx as f32 / SAMPLE_RATE as f32;
        let tone = 0.58 * (tau * 440.0 * t).sin() + 0.12 * (tau * 880.0 * t).sin();
        *s = match mode {
            "pure_left" => [tone, 0.0],
            "pure_right" => [0.0, tone],
            "pure_mono" => [tone * 0.82, tone * 0.82],
            "out_of_phase" => [tone * 0.82, -tone * 0.82],
            _ => [0.0, 0.0],
        };
        *phase_idx += 1;
    }
}

fn count_color_buckets(rgba: &[u8]) -> (usize, usize) {
    let mut cyan_em_px = 0usize;
    let mut yellow_gold_px = 0usize;
    for px in rgba.chunks_exact(4) {
        let (r, g, b) = (px[0], px[1], px[2]);
        if g > 115 && (b > 90 || g > r.saturating_add(25)) {
            cyan_em_px += 1;
        }
        if r > 155 && g > 120 && r > b.saturating_add(35) {
            yellow_gold_px += 1;
        }
    }
    (cyan_em_px, yellow_gold_px)
}

fn diff_pixels_above_baseline(rgba: &[u8], baseline: &[u8], tol: u8) -> usize {
    rgba.chunks_exact(4)
        .zip(baseline.chunks_exact(4))
        .filter(|(a, b)| {
            a[0].abs_diff(b[0]) > tol || a[1].abs_diff(b[1]) > tol || a[2].abs_diff(b[2]) > tol
        })
        .count()
}

fn measure_quadrant_energy(
    rgba: &[u8],
    cold_rgba: &[u8],
    w: u32,
    h: u32,
    cx: f32,
    cy: f32,
    rad: f32,
) -> (f64, f64, f64, f64) {
    let mut e_m = 0.0_f64;
    let mut e_s = 0.0_f64;
    let mut e_l = 0.0_f64;
    let mut e_r = 0.0_f64;
    let r_lim = rad * 0.95;
    for y in 0..h {
        let dy = cy - (y as f32 + 0.5); // +dy = UP (M)
        for x in 0..w {
            let dx = (x as f32 + 0.5) - cx; // +dx = RIGHT (+S)
            let r = (dx * dx + dy * dy).sqrt();
            if r < 24.0 || r > r_lim {
                continue;
            }
            let i = ((y * w + x) * 4) as usize;
            let dr = rgba[i].saturating_sub(cold_rgba[i]);
            let dg = rgba[i + 1].saturating_sub(cold_rgba[i + 1]);
            let db = rgba[i + 2].saturating_sub(cold_rgba[i + 2]);
            if dr.max(dg).max(db) <= 40 {
                continue;
            }
            let lum = (dr as f64 + dg as f64 + db as f64) / 3.0;
            let ang = dx.atan2(dy).abs().to_degrees();
            if ang < 12.0 || ang > 168.0 {
                e_m += lum;
            } else if (ang - 90.0).abs() < 12.0 {
                e_s += lum;
            } else if dx * dy < 0.0 && ((dx.abs() - dy.abs()).abs() / r) < 0.18 {
                e_l += lum;
            } else if dx * dy > 0.0 && ((dx.abs() - dy.abs()).abs() / r) < 0.18 {
                e_r += lum;
            }
        }
    }
    (e_m, e_s, e_l, e_r)
}

/// Renders and verifies Breakthrough Pass E1's 5K Catmull-Rom phosphor M/S goniometer:
/// - Case 1: `5120x1440` rich harmonic chord + drum transients (+ 1:1 crops + `5120x420` Strip Mode)
/// - Case 2: `1920x1080` directional axis calibration (`pure_left`, `pure_right`, `pure_mono`, `out_of_phase`)
/// - Case 3: `5120x1440` Dual-Bay `hw-ta-e2000 | vectorscope` + `1920x1080` True-Zero Silence
pub fn render_vectorscope_5k_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/vectorscope_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create artifacts/vectorscope_audit failed: {e}"))?;

    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)?;
    renderer.fixed_dt_override = Some(1.0 / 60.0);
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let vec_preset = find_preset_by_id("vectorscope").ok_or("missing vectorscope preset")?;
    let e2000 = find_preset_by_id("hw-ta-e2000").ok_or("missing hw-ta-e2000 preset")?;
    let vec_cam = TripodOrbitCamera::new(vec_preset.tripod, vec_preset.bounds);

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut buf = [[0.0_f32; 2]; 1024];
    let silence_buf = [[0.0_f32; 2]; 1024];
    let mut phase_idx = 0_u64;

    // Case 1: 5120x1440 rich stereo harmonic chord + drum transients
    renderer.top_bar_inset_px = sonora_ui::TOP_BAR_HEIGHT_PX;
    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(vec_preset)?;
    let warm_5k = make_warmup_view(&renderer, 5120, 1440);
    let mut rich_snap = AudioFrameSnapshot::default();
    for frame_i in 0..28_u32 {
        synthesize_rich_stereo_block(&mut buf, &mut phase_idx, frame_i);
        analyzer.process_stereo_frames(&buf);
        rich_snap = rx.read().clone();
        let _ = renderer.render_to_view(&warm_5k, 5120, 1440, &vec_cam, &rich_snap, |_, _, _, _, _, _| {});
    }
    let ui_state = StudioUiState {
        preset_id: vec_preset.id.into(),
        preset_title: vec_preset.title.into(),
        preset_realm: vec_preset.realm,
        audio_device_label: "Ref Stereo Mix".into(),
        presentation_mode: PresentationMode::BareSpectrum,
        bar_opacity: 1.0,
        ..Default::default()
    };
    let (rgba_5k, tel_5k) = renderer.render_offscreen_rgba(
        5120,
        1440,
        &vec_cam,
        &rich_snap,
        |dev, q, enc, view, uw, uh| ui.render(dev, q, enc, view, uw, uh, &ui_state, &rich_snap),
    )?;
    if tel_5k.draw_calls != 1 || tel_5k.triangles != 2 {
        return Err(format!("5K vectorscope expected dc=1 tris=2, got dc={} tris={}", tel_5k.draw_calls, tel_5k.triangles));
    }
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err(format!("5K active_preset_bytes {} > 64 MB", renderer.vram.active_preset_bytes));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!("5K resident_vram_bytes {} > 250 MB", tel_5k.resident_vram_bytes));
    }
    let (cy_em, y_g) = count_color_buckets(&rgba_5k);
    if cy_em < 1_500 || y_g < 400 {
        return Err(format!("5K vectorscope color check failed: cy_em={cy_em} y_g={y_g}"));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("case1_5120x1440_rich.png"), 5120, 1440, &rgba_5k)?;
    save_crop("artifacts/vectorscope_audit/case1_crop_scope.png", &rgba_5k, 5120, 1440, 1920, 60, 1280, 1280)?;
    save_crop("artifacts/vectorscope_audit/case1_crop_left_corr.png", &rgba_5k, 5120, 1440, 1120, 300, 820, 820)?;
    save_crop("artifacts/vectorscope_audit/case1_crop_right_meters.png", &rgba_5k, 5120, 1440, 3220, 300, 820, 820)?;
    println!(
        "[PASS] Case 1 5120x1440: dc=1 tris=2 preset={:.2} MB total={:.2} MB cy_em={cy_em} y_g={y_g} corr4={:?}",
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        rich_snap.phase_corr_4,
    );
    if rich_snap.phase_corr_4[1].abs() < 0.05
        || rich_snap.phase_corr_4[2].abs() < 0.05
        || rich_snap.phase_corr_4[3].abs() < 0.05
    {
        return Err(format!(
            "Case 1 expected active LOW/MID/HIGH correlations, got {:?}",
            rich_snap.phase_corr_4
        ));
    }

    // Strip Mode 5120x420
    let (rgba_strip, _) = renderer.render_offscreen_rgba(
        5120,
        420,
        &vec_cam,
        &rich_snap,
        |dev, q, enc, view, uw, uh| ui.render(dev, q, enc, view, uw, uh, &ui_state, &rich_snap),
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("case1_5120x420_strip.png"), 5120, 420, &rgba_strip)?;

    // Case 2: 1920x1080 directional axis calibration
    let warm_1080 = make_warmup_view(&renderer, 1920, 1080);
    let layout_1080 = sonora_render::displays::goniometer_view::GoniometerLayout::compute(
        1920,
        1080,
        sonora_ui::TOP_BAR_HEIGHT_PX,
    );
    let cold_1080_snap = AudioFrameSnapshot::default();
    renderer.load_preset(vec_preset)?;
    let (cold_1080_rgba, _) =
        renderer.render_offscreen_rgba(1920, 1080, &vec_cam, &cold_1080_snap, |_, _, _, _, _, _| {})?;
    for axis in ["pure_left", "pure_right", "pure_mono", "out_of_phase"] {
        renderer.load_preset(vec_preset)?;
        let (ax_tx, mut ax_rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut ax_an = AudioAnalyzer::new(SAMPLE_RATE, ax_tx);
        let mut ax_snap = AudioFrameSnapshot::default();
        for _ in 0..22 {
            fill_axis_block(&mut buf, axis, &mut phase_idx);
            ax_an.process_stereo_frames(&buf);
            ax_snap = ax_rx.read().clone();
            let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &vec_cam, &ax_snap, |_, _, _, _, _, _| {});
        }
        let corr = ax_snap.phase_corr_4[0];
        if axis == "pure_mono" && (corr <= 0.98 || ax_snap.phase_corr_4[2] <= 0.98) {
            return Err(format!("pure_mono expected broad & MID corr > 0.98, got {:?}", ax_snap.phase_corr_4));
        }
        if axis == "out_of_phase" && (corr >= -0.98 || ax_snap.phase_corr_4[2] >= -0.98) {
            return Err(format!("out_of_phase expected broad & MID corr < -0.98, got {:?}", ax_snap.phase_corr_4));
        }
        let (rgba_ax, _) = renderer.render_offscreen_rgba(1920, 1080, &vec_cam, &ax_snap, |_, _, _, _, _, _| {})?;
        let (em, es, el, er) = measure_quadrant_energy(
            &rgba_ax,
            &cold_1080_rgba,
            1920,
            1080,
            layout_1080.scope_cx,
            layout_1080.scope_cy,
            layout_1080.scope_r,
        );
        match axis {
            "pure_left" if el <= (er + em + es) * 3.0 => {
                return Err(format!("axis {axis}: L={el:.0} R={er:.0} M={em:.0} S={es:.0}"));
            }
            "pure_right" if er <= (el + em + es) * 3.0 => {
                return Err(format!("axis {axis}: L={el:.0} R={er:.0} M={em:.0} S={es:.0}"));
            }
            "pure_mono" if em <= (el + er + es) * 3.0 => {
                return Err(format!("axis {axis}: L={el:.0} R={er:.0} M={em:.0} S={es:.0}"));
            }
            "out_of_phase" if es <= (el + er + em) * 3.0 => {
                return Err(format!("axis {axis}: L={el:.0} R={er:.0} M={em:.0} S={es:.0}"));
            }
            _ => {}
        }
        SonoraRenderer::save_rgba_png(
            &out_dir.join(format!("case2_1920x1080_{axis}.png")),
            1920,
            1080,
            &rgba_ax,
        )?;
        println!("[PASS] Case 2 {axis}: corr={corr:+.3} M={em:.0} S={es:.0} L={el:.0} R={er:.0}");
    }

    // Case 3a: 5120x1440 Dual-Bay hw-ta-e2000 | vectorscope
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.load_preset(e2000)?;
    let e2000_cam = TripodOrbitCamera::new(e2000.tripod, e2000.bounds);
    let tel_single = renderer.render_to_view(&warm_5k, 5120, 1440, &e2000_cam, &rich_snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::BareSpectrum);
    renderer.load_right_preset(vec_preset)?;
    for _ in 0..8 {
        let _ = renderer.render_to_view(&warm_5k, 5120, 1440, &e2000_cam, &rich_snap, |_, _, _, _, _, _| {});
    }
    let dual_ui = StudioUiState {
        preset_id: e2000.id.into(),
        preset_title: e2000.title.into(),
        preset_realm: e2000.realm,
        presentation_mode: PresentationMode::FrontFaceplate2D,
        has_physical_faceplate: e2000.has_physical_faceplate,
        has_bespoke_faceplate: e2000.has_bespoke_faceplate,
        dual_bay_enabled: true,
        active_bay_focus: BayFocus::Right,
        bar_opacity: 1.0,
        ..Default::default()
    };
    let (rgba_dual, tel_dual) = renderer.render_offscreen_rgba(
        5120,
        1440,
        &e2000_cam,
        &rich_snap,
        |dev, q, enc, view, uw, uh| ui.render(dev, q, enc, view, uw, uh, &dual_ui, &rich_snap),
    )?;
    if tel_dual.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!("Dual-Bay 5K VRAM {} > 250 MB", tel_dual.resident_vram_bytes));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("case3_5120x1440_dual_bay.png"), 5120, 1440, &rgba_dual)?;
    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&warm_5k, 5120, 1440, &e2000_cam, &rich_snap, |_, _, _, _, _, _| {});
    if tel_after.resident_vram_bytes != single_vram {
        return Err(format!(
            "Dual-Bay toggle-off leak: before={single_vram}, after={}",
            tel_after.resident_vram_bytes
        ));
    }
    println!(
        "[PASS] Case 3a Dual-Bay 5K: dual={:.2} MB (<=250 MB), leak=0 bytes",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0)
    );

    // Case 3b: 1920x1080 True-Zero Silence (verified against cold-silence baseline)
    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(vec_preset)?;
    let cold_snap = AudioFrameSnapshot::default();
    let (rgba_cold, _) =
        renderer.render_offscreen_rgba(1920, 1080, &vec_cam, &cold_snap, |_, _, _, _, _, _| {})?;
    let (sil_tx, mut sil_rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut sil_an = AudioAnalyzer::new(SAMPLE_RATE, sil_tx);
    let mut sil_snap = AudioFrameSnapshot::default();
    for _ in 0..8 {
        synthesize_rich_stereo_block(&mut buf, &mut phase_idx, 0);
        sil_an.process_stereo_frames(&buf);
        sil_snap = sil_rx.read().clone();
        let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &vec_cam, &sil_snap, |_, _, _, _, _, _| {});
    }
    for _ in 0..48 {
        sil_an.process_stereo_frames(&silence_buf);
        sil_snap = sil_rx.read().clone();
        let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &vec_cam, &sil_snap, |_, _, _, _, _, _| {});
    }
    let sil_res = max_snapshot_silence_residue(&sil_snap);
    let (rgba_sil, _) = renderer.render_offscreen_rgba(1920, 1080, &vec_cam, &sil_snap, |_, _, _, _, _, _| {})?;
    let lit_sil = diff_pixels_above_baseline(&rgba_sil, &rgba_cold, 1);
    if sil_res >= 1.0e-4 || lit_sil > 0 {
        return Err(format!("Case 3b silence failed: sil_res={sil_res:.2e}, lit_sil={lit_sil}"));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("case3_1920x1080_silence.png"), 1920, 1080, &rgba_sil)?;
    renderer.fixed_dt_override = None;
    println!(
        "[PASS] Case 3b 1080p Silence: sil_res={sil_res:.2e}, diff_px_vs_cold={lit_sil} ({:.2}s)",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
