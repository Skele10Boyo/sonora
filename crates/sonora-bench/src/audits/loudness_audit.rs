use std::f32::consts::{FRAC_PI_4, SQRT_2, TAU};
use std::path::Path;
use std::time::Instant;

use sonora_audio::AudioAnalyzer;
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, BayFocus, PresetParamValue, PresentationMode,
    TripodOrbitCamera,
};
use sonora_presets::find_preset_by_id;
use sonora_render::displays::loudness_view::LoudnessLayout;
use sonora_render::{SonoraRenderer, MAX_PRESET_VRAM_BYTES, MAX_RESIDENT_VRAM_BYTES};
use sonora_ui::{StudioUiOverlay, StudioUiState};

use crate::common::{max_snapshot_silence_residue, SAMPLE_RATE};

fn make_warmup_view(renderer: &SonoraRenderer, w: u32, h: u32) -> wgpu::TextureView {
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("loudness_audit_warmup"),
        size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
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
    let mut crop = Vec::with_capacity((w * h * 4) as usize);
    for dy in 0..h {
        let src_row = ((y0 + dy) * full_w) as usize;
        for dx in 0..w {
            let i = (src_row + (x0 + dx) as usize) * 4;
            crop.extend_from_slice(&rgba[i..i + 4]);
        }
    }
    SonoraRenderer::save_rgba_png(Path::new(path), w, h, &crop)
}

fn synth_dynamic_master_block(buf: &mut [[f32; 2]; 1024], phase_idx: &mut u64, frame_i: u32) {
    // 240 blocks (~5.1 s) quiet verse (-21 dBFS) then 240 blocks loud chorus (-9 dBFS) for full LRA.
    let env = if (frame_i / 240) % 2 == 0 { 0.09 } else { 0.38 };
    let boost = if frame_i % 24 == 0 { 1.45 } else { 1.0 };
    for s in buf.iter_mut() {
        let t = *phase_idx as f32 / SAMPLE_RATE as f32;
        let v = env * boost
            * (0.45 * (TAU * 62.0 * t).sin()
                + 0.35 * (TAU * 440.0 * t).sin()
                + 0.25 * (TAU * 1860.0 * t).cos());
        let w = env * boost * 0.18 * (TAU * 3200.0 * t).sin();
        s[0] = (v + w).clamp(-0.95, 0.95);
        s[1] = (v - w).clamp(-0.95, 0.95);
        *phase_idx += 1;
    }
}

fn synth_isp_clip_block(buf: &mut [[f32; 2]; 1024], sample_idx: &mut usize) {
    for s in buf.iter_mut() {
        let raw = ((*sample_idx as f32) * std::f32::consts::FRAC_PI_2 + FRAC_PI_4).cos() * SQRT_2;
        let v = raw.clamp(-1.0, 1.0);
        *s = [v, v];
        *sample_idx += 1;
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

fn count_palette_buckets(rgba: &[u8]) -> (usize, usize, usize, usize) {
    let mut cyan_em = 0usize;
    let mut blue = 0usize;
    let mut ruby = 0usize;
    let mut bright = 0usize;
    for px in rgba.chunks_exact(4) {
        let (r, g, b) = (px[0], px[1], px[2]);
        if b > 125 && b > r.saturating_add(30) {
            blue += 1;
        }
        if g > 115 && (b > 90 || g > r.saturating_add(25)) {
            cyan_em += 1;
        }
        if r > 145 && g < 85 && b < 100 {
            ruby += 1;
        }
        if r > 170 && g > 170 && b > 170 {
            bright += 1;
        }
    }
    (cyan_em, blue, ruby, bright)
}

/// Renders and verifies Breakthrough Pass E3's 5K ITU-R BS.1770-4 / EBU R128 Loudness Console:
/// - Case 1: `5120x1440` dynamic mastering stream (+ 1:1 crops + `5120x420` Strip Mode)
/// - Case 2: `1920x1080` `+3 dBTP` ISP clip audit & Broadcast EBU R128 Relative LU mode
/// - Case 3a: `5120x1440` Dual-Bay `spectrogram | loudness-radar` & `vectorscope | loudness-radar`
/// - Case 3b: `1920x1080` True-Zero Silence Quench (`sil_res < 1e-4`, `diff_px_vs_cold == 0`)
pub fn render_loudness_5k_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/loudness_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create artifacts/loudness_audit failed: {e}"))?;

    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)?;
    renderer.fixed_dt_override = Some(1.0 / 60.0);
    renderer.top_bar_inset_px = sonora_ui::TOP_BAR_HEIGHT_PX;
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let loud_p = find_preset_by_id("loudness-radar").ok_or("missing loudness-radar preset")?;
    let spec_p = find_preset_by_id("spectrogram").ok_or("missing spectrogram preset")?;
    let vec_p = find_preset_by_id("vectorscope").ok_or("missing vectorscope preset")?;
    let loud_cam = TripodOrbitCamera::new(loud_p.tripod, loud_p.bounds);

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut buf = [[0.0_f32; 2]; 1024];
    let silence_buf = [[0.0_f32; 2]; 1024];
    let mut phase_idx = 0_u64;

    // Case 1: 5120x1440 dynamic mastering program (480 blocks = 10.24 s, full quiet -> loud LRA span)
    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(loud_p)?;
    let warm_small = make_warmup_view(&renderer, 640, 360);
    let warm_5k = make_warmup_view(&renderer, 5120, 1440);
    let mut master_snap = AudioFrameSnapshot::default();
    for frame_i in 0..480_u32 {
        synth_dynamic_master_block(&mut buf, &mut phase_idx, frame_i);
        analyzer.process_stereo_frames(&buf);
        master_snap = rx.read().clone();
        if frame_i < 476 {
            if frame_i % 2 == 0 {
                let _ = renderer.render_to_view(&warm_small, 640, 360, &loud_cam, &master_snap, |_, _, _, _, _, _| {});
            }
        } else {
            let _ = renderer.render_to_view(&warm_5k, 5120, 1440, &loud_cam, &master_snap, |_, _, _, _, _, _| {});
        }
    }
    if master_snap.lra_lu <= 1.0 || master_snap.plr_lu <= 3.0 {
        return Err(format!(
            "Case 1 dynamic program failed to populate LRA/PLR: lra={:.2} plr={:.2}",
            master_snap.lra_lu, master_snap.plr_lu
        ));
    }
    let ui_state = StudioUiState {
        preset_id: loud_p.id.into(),
        preset_title: loud_p.title.into(),
        preset_realm: loud_p.realm,
        audio_device_label: "Ref Master Mix".into(),
        presentation_mode: PresentationMode::BareSpectrum,
        bar_opacity: 1.0,
        ..Default::default()
    };
    let (rgba_5k, tel_5k) = renderer.render_offscreen_rgba(
        5120,
        1440,
        &loud_cam,
        &master_snap,
        |dev, q, enc, view, uw, uh| ui.render(dev, q, enc, view, uw, uh, &ui_state, &master_snap),
    )?;
    if tel_5k.draw_calls != 1 || tel_5k.triangles != 2 {
        return Err(format!("5K loudness expected dc=1 tris=2, got dc={} tris={}", tel_5k.draw_calls, tel_5k.triangles));
    }
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err(format!("5K active_preset_bytes {} > 64 MB", renderer.vram.active_preset_bytes));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!("5K resident_vram_bytes {} > 250 MB", tel_5k.resident_vram_bytes));
    }
    let (cy_em, blue_px, ruby_px, bright_px) = count_palette_buckets(&rgba_5k);
    if cy_em < 1_000 || blue_px < 600 || bright_px < 400 {
        return Err(format!("5K loudness palette bucket check failed: cy_em={cy_em} blue={blue_px} bright={bright_px}"));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("case1_5120x1440_mastering.png"), 5120, 1440, &rgba_5k)?;
    let l5k = LoudnessLayout::compute(5120, 1440, sonora_ui::TOP_BAR_HEIGHT_PX);
    save_crop(
        "artifacts/loudness_audit/case1_crop_timeline.png",
        &rgba_5k,
        5120,
        1440,
        (l5k.lu_rect[0] + l5k.lu_rect[2] - 1280.0).max(0.0) as u32,
        l5k.tp_rect[1] as u32,
        1280,
        (l5k.tp_rect[3] + l5k.lu_rect[3] + 24.0).min(1100.0) as u32,
    )?;
    save_crop(
        "artifacts/loudness_audit/case1_crop_bargraphs.png",
        &rgba_5k,
        5120,
        1440,
        l5k.dist_rect[0].max(0.0) as u32,
        l5k.bar_rect[1] as u32,
        (l5k.dist_rect[2] + l5k.bar_rect[2] + 32.0) as u32,
        l5k.bar_rect[3] as u32,
    )?;
    save_crop(
        "artifacts/loudness_audit/case1_crop_readout_deck.png",
        &rgba_5k,
        5120,
        1440,
        l5k.deck_rect[0] as u32,
        l5k.deck_rect[1] as u32,
        l5k.deck_rect[2] as u32,
        l5k.deck_rect[3] as u32,
    )?;
    println!(
        "[PASS] Case 1 5120x1440: dc=1 tris=2 preset={:.2} MB total={:.2} MB cy_em={cy_em} blue={blue_px} ruby={ruby_px} white={bright_px} I={:.1} S={:.1} M={:.1} LRA={:.1} PLR={:.1}",
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        master_snap.integrated_lufs,
        master_snap.short_term_lufs,
        master_snap.momentary_lufs,
        master_snap.lra_lu,
        master_snap.plr_lu,
    );

    let (rgba_strip, _) = renderer.render_offscreen_rgba(
        5120,
        420,
        &loud_cam,
        &master_snap,
        |dev, q, enc, view, uw, uh| ui.render(dev, q, enc, view, uw, uh, &ui_state, &master_snap),
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("case1_5120x420_strip.png"), 5120, 420, &rgba_strip)?;

    // Case 2a: 1920x1080 +3 dBTP ISP clip audit
    let warm_1080 = make_warmup_view(&renderer, 1920, 1080);
    renderer.load_preset(loud_p)?;
    let (itx, mut irx) = triple_buffer(AudioFrameSnapshot::default());
    let mut i_an = AudioAnalyzer::new(SAMPLE_RATE, itx);
    let mut isp_idx = 0_usize;
    let mut isp_snap = AudioFrameSnapshot::default();
    for _ in 0..24 {
        synth_isp_clip_block(&mut buf, &mut isp_idx);
        i_an.process_stereo_frames(&buf);
        isp_snap = irx.read().clone();
        let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &loud_cam, &isp_snap, |_, _, _, _, _, _| {});
    }
    if isp_snap.true_peak_dbfs <= 2.80 || isp_snap.isp_clip_flag < 0.5 {
        return Err(format!("Case 2 ISP clip failed: tp={:.2} flag={}", isp_snap.true_peak_dbfs, isp_snap.isp_clip_flag));
    }
    let (rgba_isp, _) = renderer.render_offscreen_rgba(1920, 1080, &loud_cam, &isp_snap, |_, _, _, _, _, _| {})?;
    let (_, _, isp_ruby, _) = count_palette_buckets(&rgba_isp);
    if isp_ruby < 200 {
        return Err(format!("Case 2 ISP ruby warning illumination too low: {isp_ruby}"));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("case2_1920x1080_isp_clip.png"), 1920, 1080, &rgba_isp)?;
    println!("[PASS] Case 2a ISP Clip: tp={:.2} dBTP sp={:.2} dBFS over={} ruby={isp_ruby}", isp_snap.true_peak_dbfs, isp_snap.sample_peak_dbfs, isp_snap.isp_over_count);

    // Case 2b: Broadcast EBU R128 -23 LUFS / Relative LU mode
    renderer.load_preset(loud_p)?;
    renderer.apply_preset_params(&[
        ("target_standard", PresetParamValue::Choice(2)),
        ("history_scale_mode", PresetParamValue::Choice(4)),
        ("loudness_palette", PresetParamValue::Choice(1)),
    ]);
    for _ in 0..24 {
        let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &loud_cam, &master_snap, |_, _, _, _, _, _| {});
    }
    let (rgba_ebu, _) = renderer.render_offscreen_rgba(1920, 1080, &loud_cam, &master_snap, |_, _, _, _, _, _| {})?;
    SonoraRenderer::save_rgba_png(&out_dir.join("case2_1920x1080_ebu_r128_rel_lu.png"), 1920, 1080, &rgba_ebu)?;

    // Case 3a: Dual-Bay 5K pairings
    for (left_p, fname, label) in [
        (spec_p, "case3a_5120x1440_dual_spectrogram_loudness.png", "spectrogram|loudness-radar"),
        (vec_p, "case3a_5120x1440_dual_vectorscope_loudness.png", "vectorscope|loudness-radar"),
    ] {
        renderer.set_dual_bay_enabled(false);
        renderer.presentation_mode = PresentationMode::BareSpectrum;
        renderer.load_preset(left_p)?;
        let l_cam = TripodOrbitCamera::new(left_p.tripod, left_p.bounds);
        let tel_single = renderer.render_to_view(&warm_5k, 5120, 1440, &l_cam, &master_snap, |_, _, _, _, _, _| {});
        let single_vram = tel_single.resident_vram_bytes;

        renderer.set_dual_bay_enabled(true);
        renderer.set_right_presentation_mode(PresentationMode::BareSpectrum);
        renderer.load_right_preset(loud_p)?;
        for _ in 0..12 {
            let _ = renderer.render_to_view(&warm_5k, 5120, 1440, &l_cam, &master_snap, |_, _, _, _, _, _| {});
        }
        let dual_ui = StudioUiState {
            preset_id: left_p.id.into(),
            preset_title: left_p.title.into(),
            preset_realm: left_p.realm,
            presentation_mode: PresentationMode::BareSpectrum,
            dual_bay_enabled: true,
            active_bay_focus: BayFocus::Right,
            bar_opacity: 1.0,
            ..Default::default()
        };
        let (rgba_dual, tel_dual) = renderer.render_offscreen_rgba(
            5120,
            1440,
            &l_cam,
            &master_snap,
            |dev, q, enc, view, uw, uh| ui.render(dev, q, enc, view, uw, uh, &dual_ui, &master_snap),
        )?;
        if tel_dual.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
            return Err(format!("Dual-Bay {label} VRAM {} > 250 MB", tel_dual.resident_vram_bytes));
        }
        SonoraRenderer::save_rgba_png(&out_dir.join(fname), 5120, 1440, &rgba_dual)?;
        renderer.set_dual_bay_enabled(false);
        let tel_after = renderer.render_to_view(&warm_5k, 5120, 1440, &l_cam, &master_snap, |_, _, _, _, _, _| {});
        if tel_after.resident_vram_bytes != single_vram {
            return Err(format!("Dual-Bay {label} toggle-off leak: before={single_vram}, after={}", tel_after.resident_vram_bytes));
        }
        println!("[PASS] Case 3a Dual-Bay {label} 5K: dual={:.2} MB, leak=0 bytes", tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0));
    }

    // Case 3b: 1920x1080 True-Zero Silence Quench
    let cold_snap = AudioFrameSnapshot::default();
    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(loud_p)?;
    let (rgba_cold, _) = renderer.render_offscreen_rgba(1920, 1080, &loud_cam, &cold_snap, |_, _, _, _, _, _| {})?;
    let (sil_tx, mut sil_rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut sil_an = AudioAnalyzer::new(SAMPLE_RATE, sil_tx);
    let mut sil_snap = AudioFrameSnapshot::default();
    for frame_i in 0..12_u32 {
        synth_dynamic_master_block(&mut buf, &mut phase_idx, frame_i);
        sil_an.process_stereo_frames(&buf);
        sil_snap = sil_rx.read().clone();
        let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &loud_cam, &sil_snap, |_, _, _, _, _, _| {});
    }
    for _ in 0..48 {
        sil_an.process_stereo_frames(&silence_buf);
        sil_snap = sil_rx.read().clone();
        let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &loud_cam, &sil_snap, |_, _, _, _, _, _| {});
    }
    let sil_res = max_snapshot_silence_residue(&sil_snap);
    let (rgba_sil, _) = renderer.render_offscreen_rgba(1920, 1080, &loud_cam, &sil_snap, |_, _, _, _, _, _| {})?;
    let lit_sil = diff_pixels_above_baseline(&rgba_sil, &rgba_cold, 1);
    if sil_res >= 1.0e-4 || lit_sil > 0 {
        return Err(format!("Case 3b silence failed: sil_res={sil_res:.2e}, lit_sil={lit_sil}"));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("case3b_1920x1080_silence.png"), 1920, 1080, &rgba_sil)?;
    renderer.fixed_dt_override = None;
    println!("[PASS] Case 3b 1080p Silence: sil_res={sil_res:.2e}, diff_px_vs_cold={lit_sil} ({:.2}s)", t0.elapsed().as_secs_f64());
    Ok(())
}
