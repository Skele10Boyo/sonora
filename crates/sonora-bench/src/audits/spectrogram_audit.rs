use std::path::Path;
use std::time::Instant;

use sonora_audio::AudioAnalyzer;
use sonora_core::{
    freq_to_reassigned_bin_f32, triple_buffer, AudioFrameSnapshot, BayFocus, PresetParamValue,
    PresentationMode, TripodOrbitCamera, REASSIGNED_SPEC_BINS,
};
use sonora_presets::find_preset_by_id;
use sonora_render::displays::spectrogram_view::SpectrogramLayout;
use sonora_render::{SonoraRenderer, MAX_PRESET_VRAM_BYTES, MAX_RESIDENT_VRAM_BYTES};
use sonora_ui::{StudioUiOverlay, StudioUiState};

use crate::common::{max_snapshot_silence_residue, SAMPLE_RATE};

fn make_warmup_view(renderer: &SonoraRenderer, w: u32, h: u32) -> wgpu::TextureView {
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("spectrogram_audit_warmup"),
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

#[allow(clippy::too_many_arguments)]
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

fn synthesize_rich_master_block(buf: &mut [[f32; 2]; 1024], phase_idx: &mut u64, frame_i: u32) {
    let tau = std::f32::consts::TAU;
    let sweep_hz = 600.0 + 4500.0 * (frame_i as f32 * 0.22).sin().abs();
    let click_frame = frame_i % 12 == 0;
    for (k, s) in buf.iter_mut().enumerate() {
        let t = *phase_idx as f32 / SAMPLE_RATE as f32;
        let sub = 0.34 * (tau * 50.0 * t).sin();
        let h_m = 0.16 * (tau * 130.81 * t).sin()
            + 0.14 * (tau * 196.00 * t).sin()
            + 0.13 * (tau * 261.63 * t).sin()
            + 0.11 * (tau * 329.63 * t).sin()
            + 0.10 * (tau * 392.00 * t).sin()
            + 0.09 * (tau * 587.33 * t).sin();
        let h_s = 0.12 * (tau * 1174.66 * t).cos()
            + 0.10 * (tau * 2637.02 * t).cos()
            + 0.08 * (tau * 5274.04 * t).sin()
            + 0.07 * (tau * 10548.08 * t).sin();
        let sweep = 0.14 * (tau * sweep_hz * t).sin();
        let click = if click_frame && k < 48 {
            0.55 * (-(k as f32) / 10.0).exp()
        } else {
            0.0
        };
        s[0] = (sub + h_m + h_s + sweep + click).clamp(-0.96, 0.96);
        s[1] = (sub * 0.96 + h_m - h_s * 0.85 + sweep * 0.8 + click).clamp(-0.96, 0.96);
        *phase_idx += 1;
    }
}

fn fill_sine_block(buf: &mut [[f32; 2]; 1024], freq_hz: f32, l_gain: f32, r_gain: f32, phase_idx: &mut u64) {
    let tau = std::f32::consts::TAU;
    for s in buf.iter_mut() {
        let v = (tau * freq_hz * (*phase_idx as f32 / SAMPLE_RATE as f32)).sin();
        s[0] = v * l_gain;
        s[1] = v * r_gain;
        *phase_idx += 1;
    }
}

fn diff_pixels_above_baseline(rgba: &[u8], baseline: &[u8], tol: u8) -> usize {
    rgba.chunks_exact(4)
        .zip(baseline.chunks_exact(4))
        .filter(|(a, b)| {
            a[0].abs_diff(b[0]) > tol || a[1].abs_diff(b[1]) > tol || a[2].abs_diff(b[2]) > tol
        })
        .count()
}

fn count_magma_buckets(rgba: &[u8]) -> (usize, usize, usize) {
    let mut warm_px = 0usize;
    let mut yellow_gold_px = 0usize;
    let mut ruby_px = 0usize;
    for px in rgba.chunks_exact(4) {
        let (r, g, b) = (px[0], px[1], px[2]);
        if r > 140 && r > b.saturating_add(20) {
            warm_px += 1;
        }
        if r > 155 && g > 120 && r > b.saturating_add(35) {
            yellow_gold_px += 1;
        }
        if r > 145 && g < 85 && b < 100 {
            ruby_px += 1;
        }
    }
    (warm_px, yellow_gold_px, ruby_px)
}

fn measure_waterfall_peak_y(
    rgba: &[u8],
    cold_rgba: &[u8],
    w: u32,
    wf_rect: [f32; 4],
) -> (f32, f64, f64) {
    let x0 = (wf_rect[0] + wf_rect[2] - 140.0).max(wf_rect[0]).round() as u32;
    let x1 = (wf_rect[0] + wf_rect[2] - 24.0).max((x0 + 4) as f32).round() as u32;
    let y0 = wf_rect[1].round() as u32;
    let y1 = (wf_rect[1] + wf_rect[3]).round() as u32;

    let mut best_y = y0 as f32;
    let mut best_lum = -1.0_f64;
    for y in y0..y1 {
        let mut row_lum = 0.0_f64;
        for x in x0..x1 {
            let i = ((y * w + x) * 4) as usize;
            let dr = rgba[i].saturating_sub(cold_rgba[i]) as f64;
            let dg = rgba[i + 1].saturating_sub(cold_rgba[i + 1]) as f64;
            let db = rgba[i + 2].saturating_sub(cold_rgba[i + 2]) as f64;
            row_lum += dr.max(dg).max(db);
        }
        if row_lum > best_lum {
            best_lum = row_lum;
            best_y = y as f32;
        }
    }

    let ry0 = (best_y as u32).saturating_sub(8).max(y0);
    let ry1 = ((best_y as u32) + 8).min(y1);
    let mut r_sum = 0.0_f64;
    let mut g_sum = 0.0_f64;
    for y in ry0..ry1 {
        for x in x0..x1 {
            let i = ((y * w + x) * 4) as usize;
            r_sum += rgba[i].saturating_sub(cold_rgba[i]) as f64;
            g_sum += rgba[i + 1].saturating_sub(cold_rgba[i + 1]) as f64;
        }
    }
    (best_y, r_sum, g_sum)
}

/// Renders and verifies Breakthrough Pass E2's 5K Multi-Resolution Reassigned Spectrogram:
/// - Case 1: `5120x1440` rich harmonic + 50 Hz sub-bass + 1 ms click transients + sweep (+ 1:1 crops + `5120x420` Strip)
/// - Case 2: `1920x1080` log-frequency axis calibration (`100`, `1000`, `10000 Hz`) + Palette 3 M/S separation
/// - Case 3a: `5120x1440` Dual-Bay `vectorscope | spectrogram` & `hw-ta-e2000 | spectrogram` (`<= 250 MB`, 0-byte leak)
/// - Case 3b: `1920x1080` True-Zero Silence Quench (`sil_res < 1e-4`, 0 diff px vs cold baseline)
pub fn render_spectrogram_5k_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/spectrogram_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create artifacts/spectrogram_audit failed: {e}"))?;

    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)?;
    renderer.fixed_dt_override = Some(1.0 / 60.0);
    renderer.top_bar_inset_px = sonora_ui::TOP_BAR_HEIGHT_PX;
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let spec_p = find_preset_by_id("spectrogram").ok_or("missing spectrogram preset")?;
    let vec_p = find_preset_by_id("vectorscope").ok_or("missing vectorscope preset")?;
    let e2000 = find_preset_by_id("hw-ta-e2000").ok_or("missing hw-ta-e2000 preset")?;
    let spec_cam = TripodOrbitCamera::new(spec_p.tripod, spec_p.bounds);

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut buf = [[0.0_f32; 2]; 1024];
    let silence_buf = [[0.0_f32; 2]; 1024];
    let mut phase_idx = 0_u64;

    // Case 1: 5120x1440 rich harmonic + sub-bass + 1 ms click transients + sweep
    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(spec_p)?;
    let warm_5k = make_warmup_view(&renderer, 5120, 1440);
    let mut rich_snap = AudioFrameSnapshot::default();
    for frame_i in 0..36_u32 {
        synthesize_rich_master_block(&mut buf, &mut phase_idx, frame_i);
        analyzer.process_stereo_frames(&buf);
        rich_snap = rx.read().clone();
        let _ = renderer.render_to_view(&warm_5k, 5120, 1440, &spec_cam, &rich_snap, |_, _, _, _, _, _| {});
    }
    let ui_state = StudioUiState {
        preset_id: spec_p.id.into(),
        preset_title: spec_p.title.into(),
        preset_realm: spec_p.realm,
        audio_device_label: "Ref Master Mix".into(),
        presentation_mode: PresentationMode::BareSpectrum,
        bar_opacity: 1.0,
        ..Default::default()
    };
    let (rgba_5k, tel_5k) = renderer.render_offscreen_rgba(
        5120,
        1440,
        &spec_cam,
        &rich_snap,
        |dev, q, enc, view, uw, uh| ui.render(dev, q, enc, view, uw, uh, &ui_state, &rich_snap),
    )?;
    if tel_5k.draw_calls != 1 || tel_5k.triangles != 2 {
        return Err(format!("5K spectrogram expected dc=1 tris=2, got dc={} tris={}", tel_5k.draw_calls, tel_5k.triangles));
    }
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err(format!("5K active_preset_bytes {} > 64 MB", renderer.vram.active_preset_bytes));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!("5K resident_vram_bytes {} > 250 MB", tel_5k.resident_vram_bytes));
    }
    let (warm_px, y_g_px, ruby_px) = count_magma_buckets(&rgba_5k);
    if warm_px < 1_000 || (y_g_px < 500 && ruby_px < 500) {
        return Err(format!("5K spectrogram HDR magma check failed: warm={warm_px} y_g={y_g_px} ruby={ruby_px}"));
    }
    if rich_snap.reassigned_peak_hz <= 20.0
        || rich_snap.reassigned_centroid_hz <= 20.0
        || rich_snap.spectral_crest_db <= 1.0
        || rich_snap.reassigned_ms_width <= 0.01
    {
        return Err(format!(
            "Case 1 telemetry inactive: pk={:.1} ct={:.1} crest={:.1} ms={:.3}",
            rich_snap.reassigned_peak_hz,
            rich_snap.reassigned_centroid_hz,
            rich_snap.spectral_crest_db,
            rich_snap.reassigned_ms_width
        ));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("case1_5120x1440_rich.png"), 5120, 1440, &rgba_5k)?;
    let l5k = SpectrogramLayout::compute(5120, 1440, sonora_ui::TOP_BAR_HEIGHT_PX);
    save_crop(
        "artifacts/spectrogram_audit/case1_crop_waterfall_ridges.png",
        &rgba_5k,
        5120,
        1440,
        (l5k.wf_rect[0] + l5k.wf_rect[2] - 1280.0).max(0.0) as u32,
        l5k.wf_rect[1] as u32,
        1280,
        (l5k.wf_rect[3] as u32).min(960),
    )?;
    save_crop(
        "artifacts/spectrogram_audit/case1_crop_rta_peak_hold.png",
        &rgba_5k,
        5120,
        1440,
        (l5k.rta_rect[0] - 120.0).max(0.0) as u32,
        l5k.rta_rect[1] as u32,
        (l5k.rta_rect[2] + 150.0) as u32,
        l5k.rta_rect[3] as u32,
    )?;
    save_crop(
        "artifacts/spectrogram_audit/case1_crop_footer_metrology.png",
        &rgba_5k,
        5120,
        1440,
        l5k.footer_rect[0] as u32,
        (l5k.footer_rect[1] - 24.0).max(0.0) as u32,
        l5k.footer_rect[2] as u32,
        (l5k.footer_rect[3] + 40.0) as u32,
    )?;
    println!(
        "[PASS] Case 1 5120x1440: dc=1 tris=2 preset={:.2} MB total={:.2} MB warm={warm_px} y_g={y_g_px} ruby={ruby_px} pk={:.1}Hz ct={:.1}Hz crest={:.1}dB ms={:.2}",
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        rich_snap.reassigned_peak_hz,
        rich_snap.reassigned_centroid_hz,
        rich_snap.spectral_crest_db,
        rich_snap.reassigned_ms_width,
    );

    let (rgba_strip, _) = renderer.render_offscreen_rgba(
        5120,
        420,
        &spec_cam,
        &rich_snap,
        |dev, q, enc, view, uw, uh| ui.render(dev, q, enc, view, uw, uh, &ui_state, &rich_snap),
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("case1_5120x420_strip.png"), 5120, 420, &rgba_strip)?;

    // Case 2: 1920x1080 log-frequency axis calibration & Palette 3 Mid/Side separation
    let warm_1080 = make_warmup_view(&renderer, 1920, 1080);
    let l1080 = SpectrogramLayout::compute(1920, 1080, sonora_ui::TOP_BAR_HEIGHT_PX);
    let cold_snap = AudioFrameSnapshot::default();
    renderer.load_preset(spec_p)?;
    let (cold_1080_rgba, _) =
        renderer.render_offscreen_rgba(1920, 1080, &spec_cam, &cold_snap, |_, _, _, _, _, _| {})?;

    for (freq, fname) in [
        (100.0_f32, "case2_1920x1080_100hz.png"),
        (1000.0_f32, "case2_1920x1080_1000hz.png"),
        (10_000.0_f32, "case2_1920x1080_10000hz.png"),
    ] {
        renderer.load_preset(spec_p)?;
        let (f_tx, mut f_rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut f_an = AudioAnalyzer::new(SAMPLE_RATE, f_tx);
        let mut f_snap = AudioFrameSnapshot::default();
        for _ in 0..14 {
            fill_sine_block(&mut buf, freq, 0.5, 0.5, &mut phase_idx);
            f_an.process_stereo_frames(&buf);
            f_snap = f_rx.read().clone();
            let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &spec_cam, &f_snap, |_, _, _, _, _, _| {});
        }
        let (rgba_f, _) = renderer.render_offscreen_rgba(1920, 1080, &spec_cam, &f_snap, |_, _, _, _, _, _| {})?;
        let (peak_y, _, _) = measure_waterfall_peak_y(&rgba_f, &cold_1080_rgba, 1920, l1080.wf_rect);
        let exp_bin = freq_to_reassigned_bin_f32(freq);
        let exp_y = l1080.wf_rect[1] + (1.0 - exp_bin / (REASSIGNED_SPEC_BINS - 1) as f32) * l1080.wf_rect[3];
        if (peak_y - exp_y).abs() > 4.0 {
            return Err(format!("{freq} Hz: waterfall peak_y={peak_y:.1} vs expected {exp_y:.1} (>4 px err)"));
        }
        SonoraRenderer::save_rgba_png(&out_dir.join(fname), 1920, 1080, &rgba_f)?;
        println!("[PASS] Case 2 {freq:.0} Hz: peak_y={peak_y:.1} exp_y={exp_y:.1} err={:.2}px", (peak_y - exp_y).abs());
    }

    for (tag, r_gain, fname) in [
        ("ms_mid", 0.5_f32, "case2_1920x1080_ms_mid.png"),
        ("ms_side", -0.5_f32, "case2_1920x1080_ms_side.png"),
    ] {
        renderer.load_preset(spec_p)?;
        renderer.apply_preset_params(&[("spec_palette", PresetParamValue::Choice(3))]);
        let (ms_tx, mut ms_rx) = triple_buffer(AudioFrameSnapshot::default());
        let mut ms_an = AudioAnalyzer::new(SAMPLE_RATE, ms_tx);
        let mut ms_snap = AudioFrameSnapshot::default();
        for _ in 0..14 {
            fill_sine_block(&mut buf, 1000.0, 0.5, r_gain, &mut phase_idx);
            ms_an.process_stereo_frames(&buf);
            ms_snap = ms_rx.read().clone();
            let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &spec_cam, &ms_snap, |_, _, _, _, _, _| {});
        }
        let (rgba_ms, _) = renderer.render_offscreen_rgba(1920, 1080, &spec_cam, &ms_snap, |_, _, _, _, _, _| {})?;
        let (peak_y, r_sum, g_sum) = measure_waterfall_peak_y(&rgba_ms, &cold_1080_rgba, 1920, l1080.wf_rect);
        if tag == "ms_mid" && g_sum <= r_sum * 1.8 {
            return Err(format!("M/S Mid separation failed: r={r_sum:.0} g={g_sum:.0}"));
        }
        if tag == "ms_side" && r_sum <= g_sum * 1.8 {
            return Err(format!("M/S Side separation failed: r={r_sum:.0} g={g_sum:.0}"));
        }
        SonoraRenderer::save_rgba_png(&out_dir.join(fname), 1920, 1080, &rgba_ms)?;
        println!("[PASS] Case 2 {tag}: peak_y={peak_y:.1} r_sum={r_sum:.0} g_sum={g_sum:.0}");
    }

    // Case 3a: Dual-Bay 5K vectorscope|spectrogram & hw-ta-e2000|spectrogram
    for (left_p, left_mode, fname, focus_label) in [
        (vec_p, PresentationMode::BareSpectrum, "case3a_5120x1440_dual_vectorscope_spectrogram.png", "vectorscope|spectrogram"),
        (e2000, PresentationMode::FrontFaceplate2D, "case3a_5120x1440_dual_e2000_spectrogram.png", "hw-ta-e2000|spectrogram"),
    ] {
        renderer.set_dual_bay_enabled(false);
        renderer.presentation_mode = left_mode;
        renderer.load_preset(left_p)?;
        let l_cam = TripodOrbitCamera::new(left_p.tripod, left_p.bounds);
        let tel_single = renderer.render_to_view(&warm_5k, 5120, 1440, &l_cam, &rich_snap, |_, _, _, _, _, _| {});
        let single_vram = tel_single.resident_vram_bytes;

        renderer.set_dual_bay_enabled(true);
        renderer.set_right_presentation_mode(PresentationMode::BareSpectrum);
        renderer.load_right_preset(spec_p)?;
        for _ in 0..12 {
            let _ = renderer.render_to_view(&warm_5k, 5120, 1440, &l_cam, &rich_snap, |_, _, _, _, _, _| {});
        }
        let dual_ui = StudioUiState {
            preset_id: left_p.id.into(),
            preset_title: left_p.title.into(),
            preset_realm: left_p.realm,
            presentation_mode: left_mode,
            has_physical_faceplate: left_p.has_physical_faceplate,
            has_bespoke_faceplate: left_p.has_bespoke_faceplate,
            dual_bay_enabled: true,
            active_bay_focus: BayFocus::Right,
            bar_opacity: 1.0,
            ..Default::default()
        };
        let (rgba_dual, tel_dual) = renderer.render_offscreen_rgba(
            5120,
            1440,
            &l_cam,
            &rich_snap,
            |dev, q, enc, view, uw, uh| ui.render(dev, q, enc, view, uw, uh, &dual_ui, &rich_snap),
        )?;
        if tel_dual.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
            return Err(format!("Dual-Bay {focus_label} 5K VRAM {} > 250 MB", tel_dual.resident_vram_bytes));
        }
        SonoraRenderer::save_rgba_png(&out_dir.join(fname), 5120, 1440, &rgba_dual)?;
        renderer.set_dual_bay_enabled(false);
        let tel_after = renderer.render_to_view(&warm_5k, 5120, 1440, &l_cam, &rich_snap, |_, _, _, _, _, _| {});
        if tel_after.resident_vram_bytes != single_vram {
            return Err(format!(
                "Dual-Bay {focus_label} toggle-off leak: before={single_vram}, after={}",
                tel_after.resident_vram_bytes
            ));
        }
        println!(
            "[PASS] Case 3a Dual-Bay {focus_label} 5K: dual={:.2} MB (<=250 MB), leak=0 bytes",
            tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0)
        );
    }

    // Case 3b: 1920x1080 True-Zero Silence Quench
    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(spec_p)?;
    let (rgba_cold, _) =
        renderer.render_offscreen_rgba(1920, 1080, &spec_cam, &cold_snap, |_, _, _, _, _, _| {})?;
    let (sil_tx, mut sil_rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut sil_an = AudioAnalyzer::new(SAMPLE_RATE, sil_tx);
    let mut sil_snap = AudioFrameSnapshot::default();
    for frame_i in 0..10_u32 {
        synthesize_rich_master_block(&mut buf, &mut phase_idx, frame_i);
        sil_an.process_stereo_frames(&buf);
        sil_snap = sil_rx.read().clone();
        let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &spec_cam, &sil_snap, |_, _, _, _, _, _| {});
    }
    for _ in 0..48 {
        sil_an.process_stereo_frames(&silence_buf);
        sil_snap = sil_rx.read().clone();
        let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &spec_cam, &sil_snap, |_, _, _, _, _, _| {});
    }
    let sil_res = max_snapshot_silence_residue(&sil_snap);
    let (rgba_sil, _) = renderer.render_offscreen_rgba(1920, 1080, &spec_cam, &sil_snap, |_, _, _, _, _, _| {})?;
    let lit_sil = diff_pixels_above_baseline(&rgba_sil, &rgba_cold, 1);
    if sil_res >= 1.0e-4 || lit_sil > 0 {
        return Err(format!("Case 3b silence failed: sil_res={sil_res:.2e}, lit_sil={lit_sil}"));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("case3b_1920x1080_silence.png"), 1920, 1080, &rgba_sil)?;
    renderer.fixed_dt_override = None;
    println!(
        "[PASS] Case 3b 1080p Silence: sil_res={sil_res:.2e}, diff_px_vs_cold={lit_sil} ({:.2}s)",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
