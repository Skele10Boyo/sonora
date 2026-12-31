use std::f32::consts::TAU;
use std::path::Path;
use std::time::Instant;

use sonora_audio::AudioAnalyzer;
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, BayFocus, PresetParamValue, PresentationMode,
    TripodOrbitCamera,
};
use sonora_presets::find_preset_by_id;
use sonora_render::displays::scope_view::ScopeLayout;
use sonora_render::{SonoraRenderer, MAX_PRESET_VRAM_BYTES, MAX_RESIDENT_VRAM_BYTES};
use sonora_ui::{StudioUiOverlay, StudioUiState};

use crate::common::{max_snapshot_silence_residue, SAMPLE_RATE};

fn make_warmup_view(renderer: &SonoraRenderer, w: u32, h: u32) -> wgpu::TextureView {
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("scope_audit_warmup"),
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

fn synth_harmonic_haas_block(
    buf: &mut [[f32; 2]; 1024],
    phase_idx: &mut u64,
    delay_line: &mut [f32; 12],
    d_pos: &mut usize,
    frame_i: u32,
) {
    let f0 = 110.0_f32; // A2 exact
    let drum_env = (-((frame_i % 16) as f32) * 0.65).exp();
    for s in buf.iter_mut() {
        let t = *phase_idx as f32 / SAMPLE_RATE as f32;
        let harmonic = 0.44 * (TAU * f0 * t).sin()
            + 0.20 * (TAU * 2.0 * f0 * t).sin()
            + 0.14 * (TAU * 3.0 * f0 * t).sin()
            + 0.09 * (TAU * 4.0 * f0 * t).sin()
            + 0.06 * (TAU * 5.0 * f0 * t).sin();
        let perc = 0.14 * drum_env * (TAU * 1320.0 * t).sin();
        let l = (harmonic + perc).clamp(-0.95, 0.95);
        // Delay R by exactly 12 samples (+0.250 ms Haas delay at 48 kHz)
        let r = delay_line[*d_pos];
        delay_line[*d_pos] = l;
        *d_pos = (*d_pos + 1) % delay_line.len();
        *s = [l, r];
        *phase_idx += 1;
    }
}

fn count_trace_buckets(rgba: &[u8]) -> (usize, usize, usize, usize) {
    let mut emerald = 0usize;
    let mut cyan = 0usize;
    let mut amber = 0usize;
    let mut white_hot = 0usize;
    for px in rgba.chunks_exact(4) {
        let (r, g, b) = (px[0], px[1], px[2]);
        if g > 130 && g > r.saturating_add(30) && g > b.saturating_add(15) {
            emerald += 1;
        }
        if b > 130 && g > 105 && b > r.saturating_add(25) {
            cyan += 1;
        }
        if r > 145 && g > 95 && r > b.saturating_add(45) {
            amber += 1;
        }
        if r > 195 && g > 205 && b > 190 {
            white_hot += 1;
        }
    }
    (emerald, cyan, amber, white_hot)
}

fn diff_pixels_above_baseline(rgba: &[u8], baseline: &[u8], tol: u8) -> usize {
    rgba.chunks_exact(4)
        .zip(baseline.chunks_exact(4))
        .filter(|(a, b)| {
            a[0].abs_diff(b[0]) > tol || a[1].abs_diff(b[1]) > tol || a[2].abs_diff(b[2]) > tol
        })
        .count()
}

/// Renders and verifies Breakthrough Pass E4's 5K Tektronix 2465B / DPO7000 CRT Oscilloscope:
/// - Case 1: `5120x1440` harmonic stereo synth + `+0.25 ms` Haas delay (+ 1:1 readout & trace crops, M/S mode, `5120x420` Strip Mode)
/// - Case 2: `5120x1440` Dual-Bay `vectorscope | phosphor-scope` XY + XT Mastering Desk (0-byte leak)
/// - Case 3: `1920x1080` True-Zero Silence (`sil_res = 0.00e0`, `diff_px_vs_cold = 0`, zero horizontal burn-in line)
pub fn render_scope_5k_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/scope_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create artifacts/scope_audit failed: {e}"))?;

    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)?;
    renderer.fixed_dt_override = Some(1.0 / 60.0);
    renderer.top_bar_inset_px = sonora_ui::TOP_BAR_HEIGHT_PX;
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let scope_p = find_preset_by_id("phosphor-scope").ok_or("missing phosphor-scope preset")?;
    let vec_p = find_preset_by_id("vectorscope").ok_or("missing vectorscope preset")?;
    let scope_cam = TripodOrbitCamera::new(scope_p.tripod, scope_p.bounds);

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut buf = [[0.0_f32; 2]; 1024];
    let silence_buf = [[0.0_f32; 2]; 1024];
    let mut delay_line = [0.0_f32; 12];
    let mut d_pos = 0usize;
    let mut phase_idx = 0_u64;

    // Case 1: 5120x1440 pitch-locked harmonic stereo signal with +12-sample Haas delay
    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(scope_p)?;
    let warm_5k = make_warmup_view(&renderer, 5120, 1440);
    let mut lock_snap = AudioFrameSnapshot::default();
    for frame_i in 0..32_u32 {
        synth_harmonic_haas_block(&mut buf, &mut phase_idx, &mut delay_line, &mut d_pos, frame_i);
        analyzer.process_stereo_frames(&buf);
        lock_snap = rx.read().clone();
        let _ = renderer.render_to_view(&warm_5k, 5120, 1440, &scope_cam, &lock_snap, |_, _, _, _, _, _| {});
    }
    if !lock_snap.scope_trig_locked || (lock_snap.scope_f0_hz - 110.0).abs() > 0.25 {
        return Err(format!(
            "Case 1 pitch lock failed: locked={} f0={:.3} Hz conf={:.3}",
            lock_snap.scope_trig_locked, lock_snap.scope_f0_hz, lock_snap.scope_pitch_conf
        ));
    }
    if (lock_snap.scope_lr_delay_samples - 12.0).abs() > 1.0 {
        return Err(format!(
            "Case 1 Haas delay mismatch: got {:.2} samples (expected ~12.0)",
            lock_snap.scope_lr_delay_samples
        ));
    }
    let ui_state = StudioUiState {
        preset_id: scope_p.id.into(),
        preset_title: scope_p.title.into(),
        preset_realm: scope_p.realm,
        audio_device_label: "Ref Stereo A2 +0.25ms".into(),
        presentation_mode: PresentationMode::BareSpectrum,
        bar_opacity: 1.0,
        ..Default::default()
    };
    let (rgba_5k, tel_5k) = renderer.render_offscreen_rgba(
        5120,
        1440,
        &scope_cam,
        &lock_snap,
        |dev, q, enc, view, uw, uh| ui.render(dev, q, enc, view, uw, uh, &ui_state, &lock_snap),
    )?;
    if tel_5k.draw_calls != 1 || tel_5k.triangles != 2 {
        return Err(format!("5K scope expected dc=1 tris=2, got dc={} tris={}", tel_5k.draw_calls, tel_5k.triangles));
    }
    if renderer.vram.active_preset_bytes > MAX_PRESET_VRAM_BYTES {
        return Err(format!("5K active_preset_bytes {} > 64 MB", renderer.vram.active_preset_bytes));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!("5K resident_vram_bytes {} > 250 MB", tel_5k.resident_vram_bytes));
    }
    let (em_px, cy_px, _am_px, wh_px) = count_trace_buckets(&rgba_5k);
    if em_px < 1_200 || cy_px < 1_200 {
        return Err(format!("5K scope trace buckets too low: emerald={em_px} cyan={cy_px} white={wh_px}"));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("case1_5120x1440_scope.png"), 5120, 1440, &rgba_5k)?;
    let l5k = ScopeLayout::compute(5120, 1440, sonora_ui::TOP_BAR_HEIGHT_PX);
    save_crop(
        "artifacts/scope_audit/case1_crop_top_readout.png",
        &rgba_5k,
        5120,
        1440,
        l5k.deck_rect[0] as u32,
        l5k.deck_rect[1] as u32,
        l5k.deck_rect[2] as u32,
        (l5k.top_margin_h as u32 + 12).min(96),
    )?;
    save_crop(
        "artifacts/scope_audit/case1_crop_bottom_readout.png",
        &rgba_5k,
        5120,
        1440,
        l5k.deck_rect[0] as u32,
        (l5k.deck_rect[1] + l5k.deck_rect[3] - l5k.bot_margin_h - 12.0).max(0.0) as u32,
        l5k.deck_rect[2] as u32,
        (l5k.bot_margin_h as u32 + 12).min(96),
    )?;
    save_crop(
        "artifacts/scope_audit/case1_crop_crest_detail.png",
        &rgba_5k,
        5120,
        1440,
        (l5k.crt_rect[0] + l5k.crt_rect[2] * 0.15) as u32,
        (l5k.crt_rect[1] + l5k.crt_rect[3] * 0.10) as u32,
        1100,
        760,
    )?;
    println!(
        "[PASS] Case 1 5120x1440: dc=1 tris=2 preset={:.2} MB total={:.2} MB em={em_px} cy={cy_px} wh={wh_px} f0={:.2}Hz dt={:.2}smp",
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        lock_snap.scope_f0_hz,
        lock_snap.scope_lr_delay_samples,
    );

    // Strip mode 5120x420
    let (rgba_strip, _) = renderer.render_offscreen_rgba(
        5120,
        420,
        &scope_cam,
        &lock_snap,
        |dev, q, enc, view, uw, uh| ui.render(dev, q, enc, view, uw, uh, &ui_state, &lock_snap),
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join("case1_5120x420_strip.png"), 5120, 420, &rgba_strip)?;

    // Mid/Side Mastering Overlay variant at 1920x1080
    let warm_1080 = make_warmup_view(&renderer, 1920, 1080);
    renderer.load_preset(scope_p)?;
    renderer.apply_preset_params(&[("trace_mode", PresetParamValue::Choice(2))]);
    for _ in 0..16 {
        let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &scope_cam, &lock_snap, |_, _, _, _, _, _| {});
    }
    let (rgba_ms, _) = renderer.render_offscreen_rgba(1920, 1080, &scope_cam, &lock_snap, |_, _, _, _, _, _| {})?;
    let (_, _, ms_amber, _) = count_trace_buckets(&rgba_ms);
    if ms_amber < 200 {
        return Err(format!("M/S mode amber Side trace too low: {ms_amber}"));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("case1_1920x1080_ms_overlay.png"), 1920, 1080, &rgba_ms)?;

    // Case 2: 5120x1440 Dual-Bay vectorscope | phosphor-scope XY + XT Mastering Desk
    renderer.set_dual_bay_enabled(false);
    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(vec_p)?;
    let vec_cam = TripodOrbitCamera::new(vec_p.tripod, vec_p.bounds);
    let tel_single = renderer.render_to_view(&warm_5k, 5120, 1440, &vec_cam, &lock_snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::BareSpectrum);
    renderer.load_right_preset(scope_p)?;
    for _ in 0..14 {
        let _ = renderer.render_to_view(&warm_5k, 5120, 1440, &vec_cam, &lock_snap, |_, _, _, _, _, _| {});
    }
    let dual_ui = StudioUiState {
        preset_id: vec_p.id.into(),
        preset_title: vec_p.title.into(),
        preset_realm: vec_p.realm,
        presentation_mode: PresentationMode::BareSpectrum,
        dual_bay_enabled: true,
        active_bay_focus: BayFocus::Right,
        bar_opacity: 1.0,
        ..Default::default()
    };
    let (rgba_dual, tel_dual) = renderer.render_offscreen_rgba(
        5120,
        1440,
        &vec_cam,
        &lock_snap,
        |dev, q, enc, view, uw, uh| ui.render(dev, q, enc, view, uw, uh, &dual_ui, &lock_snap),
    )?;
    if tel_dual.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!("Dual-Bay vectorscope|phosphor-scope VRAM {} > 250 MB", tel_dual.resident_vram_bytes));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("case2_5120x1440_dual_vectorscope_scope.png"), 5120, 1440, &rgba_dual)?;
    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&warm_5k, 5120, 1440, &vec_cam, &lock_snap, |_, _, _, _, _, _| {});
    if tel_after.resident_vram_bytes != single_vram {
        return Err(format!("Dual-Bay toggle-off leak: before={single_vram}, after={}", tel_after.resident_vram_bytes));
    }
    println!(
        "[PASS] Case 2 Dual-Bay vectorscope|phosphor-scope 5K: dual={:.2} MB, leak=0 bytes",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0)
    );

    // Case 3: 1920x1080 True-Zero Silence Quench (Z-axis beam blanking, zero burn-in line)
    let cold_snap = AudioFrameSnapshot::default();
    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(scope_p)?;
    let (rgba_cold, _) = renderer.render_offscreen_rgba(1920, 1080, &scope_cam, &cold_snap, |_, _, _, _, _, _| {})?;
    let (sil_tx, mut sil_rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut sil_an = AudioAnalyzer::new(SAMPLE_RATE, sil_tx);
    let mut sil_snap = AudioFrameSnapshot::default();
    for frame_i in 0..12_u32 {
        synth_harmonic_haas_block(&mut buf, &mut phase_idx, &mut delay_line, &mut d_pos, frame_i);
        sil_an.process_stereo_frames(&buf);
        sil_snap = sil_rx.read().clone();
        let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &scope_cam, &sil_snap, |_, _, _, _, _, _| {});
    }
    for _ in 0..48 {
        sil_an.process_stereo_frames(&silence_buf);
        sil_snap = sil_rx.read().clone();
        let _ = renderer.render_to_view(&warm_1080, 1920, 1080, &scope_cam, &sil_snap, |_, _, _, _, _, _| {});
    }
    let sil_res = max_snapshot_silence_residue(&sil_snap);
    let (rgba_sil, _) = renderer.render_offscreen_rgba(1920, 1080, &scope_cam, &sil_snap, |_, _, _, _, _, _| {})?;
    let lit_sil = diff_pixels_above_baseline(&rgba_sil, &rgba_cold, 0);
    if sil_res >= 1.0e-4 || lit_sil > 0 {
        return Err(format!("Case 3 silence failed: sil_res={sil_res:.2e}, lit_sil={lit_sil}"));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join("case3_1920x1080_silence.png"), 1920, 1080, &rgba_sil)?;
    renderer.fixed_dt_override = None;
    println!("[PASS] Case 3 1080p Silence: sil_res={sil_res:.2e}, diff_px_vs_cold={lit_sil} ({:.2}s)", t0.elapsed().as_secs_f64());
    Ok(())
}
