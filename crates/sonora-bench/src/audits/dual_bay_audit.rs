use std::path::Path;
use std::time::Instant;

use sonora_audio::AudioAnalyzer;
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, BayFocus, PresentationMode, TestSignalMode,
    TripodOrbitCamera,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{
    compute_dual_bay_split, SonoraRenderer, MAX_RESIDENT_VRAM_BYTES,
};
use sonora_ui::{dock_faceplate_offset_px, StudioUiOverlay, StudioUiState};

use crate::common::{max_snapshot_silence_residue, SAMPLE_RATE};

fn pump_dual_audio(
    renderer: &mut SonoraRenderer,
    dummy_view: &wgpu::TextureView,
    w: u32,
    h: u32,
    cam: &TripodOrbitCamera,
    seed: u32,
    silent_case: bool,
) -> AudioFrameSnapshot {
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut stereo_buf = [[0.0_f32; 2]; 1024];
    let silence_buf = [[0.0_f32; 2]; 1024];
    let freqs: [f32; 16] = [
        46.0, 74.0, 118.0, 185.0, 290.0, 440.0, 680.0, 1020.0, 1550.0, 2320.0, 3450.0, 5100.0,
        7400.0, 10200.0, 13400.0, 16200.0,
    ];
    let tau = std::f32::consts::TAU;
    let mut phase_idx = 0u64;
    let mut rng_state = seed;
    let mut lp_l = 0.0_f32;
    let mut lp_r = 0.0_f32;
    let mut snap = AudioFrameSnapshot::default();

    for frame_i in 0..36_u32 {
        let env = if frame_i < 12 {
            0.94_f32
        } else if frame_i < 24 {
            0.74_f32
        } else {
            0.60_f32
        };
        for f in &mut stereo_buf {
            let t = phase_idx as f32 / SAMPLE_RATE as f32;
            rng_state = rng_state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let n_raw = ((rng_state >> 8) as f32 / 16_777_216.0) * 2.0 - 1.0;
            lp_l += 0.14 * (n_raw - lp_l);
            lp_r += 0.14 * (-n_raw * 0.90 - lp_r);
            let mut l = lp_l * 0.06;
            let mut r = lp_r * 0.06;
            for (bi, &fq) in freqs.iter().enumerate() {
                let amp = (0.14 - bi as f32 * 0.0045).max(0.032)
                    * (0.76 + 0.24 * (bi as f32 * 0.87 + frame_i as f32 * 0.23).sin());
                let ph = tau * fq * t;
                l += ph.sin() * amp;
                r += (ph + 0.35).sin() * amp * (0.90 + 0.10 * (bi as f32 * 0.6).cos());
            }
            f[0] = (l * env).clamp(-0.98, 0.98);
            f[1] = (r * env).clamp(-0.98, 0.98);
            phase_idx += 1;
        }
        analyzer.process_stereo_frames(&stereo_buf);
        snap = rx.read().clone();
        let _ = renderer.render_to_view(dummy_view, w, h, cam, &snap, |_, _, _, _, _, _| {});
    }

    if silent_case {
        for _ in 0..95 {
            analyzer.process_stereo_frames(&silence_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(dummy_view, w, h, cam, &snap, |_, _, _, _, _, _| {});
        }
    }
    snap
}

fn make_warmup_view(renderer: &SonoraRenderer, w: u32, h: u32) -> wgpu::TextureView {
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_audit_warmup"),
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

fn build_dock_state(
    focus_id: &str,
    focus_bay: BayFocus,
    snap: &AudioFrameSnapshot,
    show_dock: bool,
    silent_case: bool,
    strip_mode_active: bool,
) -> StudioUiState {
    let preset_index = PRESET_CATALOG
        .iter()
        .position(|p| p.id == focus_id)
        .unwrap_or(0);
    let preset = &PRESET_CATALOG[preset_index];
    let peak_l = snap
        .waveform_512_l
        .iter()
        .fold(0.0_f32, |acc, &v| acc.max(v.abs()));
    let peak_r = snap
        .waveform_512_r
        .iter()
        .fold(0.0_f32, |acc, &v| acc.max(v.abs()));
    let dbfs_l = if silent_case || peak_l < 1.0e-5 {
        -120.0
    } else {
        (20.0 * peak_l.log10()).clamp(-96.0, 6.0)
    };
    let dbfs_r = if silent_case || peak_r < 1.0e-5 {
        -120.0
    } else {
        (20.0 * peak_r.log10()).clamp(-96.0, 6.0)
    };
    StudioUiState {
        preset_id: preset.id.into(),
        preset_index,
        preset_title: preset.title.into(),
        preset_realm: preset.realm,
        presentation_mode: PresentationMode::FrontFaceplate2D,
        has_physical_faceplate: preset.has_physical_faceplate,
        has_bespoke_faceplate: preset.has_bespoke_faceplate,
        dual_bay_enabled: true,
        active_bay_focus: focus_bay,
        strip_mode_active,
        compact_strip_auto_hide: strip_mode_active,
        top_bar_pinned: show_dock,
        dpi_scale: 1.0,
        audio_device_label: "System Loopback".into(),
        audio_sources: vec!["System Audio (Default Output)".into()],
        audio_live_dbfs: if silent_case {
            -120.0
        } else {
            snap.true_peak_dbfs.clamp(-96.0, 6.0)
        },
        audio_live_dbfs_l: dbfs_l,
        audio_live_dbfs_r: dbfs_r,
        audio_live_level_01: if silent_case {
            0.0
        } else {
            ((snap.true_peak_dbfs + 60.0) / 60.0).clamp(0.0, 1.0)
        },
        audio_stream_active: !silent_case,
        test_signal_mode: if silent_case {
            TestSignalMode::Off
        } else {
            TestSignalMode::MusicPulse
        },
        bar_opacity: if show_dock { 1.0 } else { 0.0 },
        dsp_bypass: true,
        ..StudioUiState::default()
    }
}

/// Renders 4 headless Dual-Bay & Strip Mode audit PNGs into `artifacts/dual_bay_audit/`.
pub fn render_dual_bay_5k_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new("artifacts/dual_bay_audit");
    std::fs::create_dir_all(out_dir)
        .map_err(|e| format!("create_dir_all {}: {e}", out_dir.display()))?;

    let hdr_path = Path::new("assets/hdr/studio_softbox_1k.hdr");
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        hdr_path.exists().then_some(hdr_path),
    )?;
    renderer.fixed_dt_override = Some(1.0 / 60.0);
    let mut ui = StudioUiOverlay::new(
        &renderer.device,
        &renderer.queue,
        renderer.output_format(),
    );

    let find_p = |id: &str| {
        PRESET_CATALOG
            .iter()
            .find(|p| p.id == id)
            .ok_or_else(|| format!("missing preset {id}"))
    };
    let e2000 = find_p("hw-ta-e2000")?;
    let n77 = find_p("hw-ta-n77")?;
    let p99rs = find_p("car-pioneer-p99rs")?;
    let cda9887 = find_p("car-alpine-cda9887")?;
    let cam = TripodOrbitCamera::new(e2000.tripod, e2000.bounds);

    // Measure Single-Bay 5K baseline VRAM first
    let warm_5k = make_warmup_view(&renderer, 5120, 1440);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_backdrop_blur_active(true);
    renderer.load_preset(e2000)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        fp.configure_audit_param("active_source", 2.0);
        fp.configure_audit_param("air_hx", 1.0);
        fp.configure_audit_param("dimmer_idx", 0.0);
    }
    let single_snap = AudioFrameSnapshot::default();
    let tel_single =
        renderer.render_to_view(&warm_5k, 5120, 1440, &cam, &single_snap, |_, _, _, _, _, _| {});

    // 1. 01_dual_5k_sony_es_stack_5120x1440.png (TA-E2000ESD | TA-N77ES)
    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(n77)?;
    if let Some(fp_r) = renderer.right_faceplate_mut() {
        fp_r.configure_audit_param("meter_lamp_on", 1.0);
        fp_r.configure_audit_param("peak_hold_on", 1.0);
        fp_r.configure_audit_param("lamp_dim_idx", 0.0);
    }
    let snap1 = pump_dual_audio(&mut renderer, &warm_5k, 5120, 1440, &cam, 0xE200_77E5, false);
    let ui1 = build_dock_state("hw-ta-e2000", BayFocus::Left, &snap1, true, false, false);
    let (rgba1, tel1) = renderer.render_offscreen_rgba_with_backdrop(
        5120,
        1440,
        &cam,
        &snap1,
        |dev, queue, enc, target, backdrop, tw, th| {
            ui.render_with_backdrop(dev, queue, enc, target, backdrop, tw, th, &ui1, &snap1);
        },
    )?;
    if tel1.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "Dual-Bay 5K Sony ES VRAM {} > budget {}",
            tel1.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    let decals_sony_es = renderer.decal_cache.live_count();
    SonoraRenderer::save_rgba_png(
        &out_dir.join("01_dual_5k_sony_es_stack_5120x1440.png"),
        5120,
        1440,
        &rgba1,
    )?;

    // 2. 02_dual_5k_car_legends_5120x1440.png (DEX-P99RS | CDA-9887)
    renderer.load_preset(p99rs)?;
    renderer.load_right_preset(cda9887)?;
    let snap2 = pump_dual_audio(&mut renderer, &warm_5k, 5120, 1440, &cam, 0x9995_9887, false);
    let ui2 = build_dock_state("car-alpine-cda9887", BayFocus::Right, &snap2, true, false, false);
    let (rgba2, tel2) = renderer.render_offscreen_rgba_with_backdrop(
        5120,
        1440,
        &cam,
        &snap2,
        |dev, queue, enc, target, backdrop, tw, th| {
            ui.render_with_backdrop(dev, queue, enc, target, backdrop, tw, th, &ui2, &snap2);
        },
    )?;
    if tel2.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!(
            "Dual-Bay 5K Car Legends VRAM {} > budget {}",
            tel2.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES
        ));
    }
    SonoraRenderer::save_rgba_png(
        &out_dir.join("02_dual_5k_car_legends_5120x1440.png"),
        5120,
        1440,
        &rgba2,
    )?;

    // 3. 03_dual_strip_5120x420_deskbar.png (TA-E2000ESD | TA-N77ES panoramic strip, dock hidden)
    let warm_strip = make_warmup_view(&renderer, 5120, 420);
    renderer.top_bar_inset_px = 0.0;
    renderer.set_backdrop_blur_active(false);
    renderer.load_preset(e2000)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        fp.configure_audit_param("active_source", 2.0);
        fp.configure_audit_param("air_hx", 1.0);
        fp.configure_audit_param("dimmer_idx", 0.0);
    }
    renderer.load_right_preset(n77)?;
    if let Some(fp_r) = renderer.right_faceplate_mut() {
        fp_r.configure_audit_param("meter_lamp_on", 1.0);
        fp_r.configure_audit_param("peak_hold_on", 1.0);
        fp_r.configure_audit_param("lamp_dim_idx", 0.0);
    }
    let snap3 = pump_dual_audio(&mut renderer, &warm_strip, 5120, 420, &cam, 0x5120_0420, false);
    let (rgba3, _tel3) = renderer.render_offscreen_rgba_with_backdrop(
        5120,
        420,
        &cam,
        &snap3,
        |_dev, _queue, _enc, _target, _backdrop, _tw, _th| {},
    )?;
    SonoraRenderer::save_rgba_png(
        &out_dir.join("03_dual_strip_5120x420_deskbar.png"),
        5120,
        420,
        &rgba3,
    )?;

    // 4. 04_dual_5k_silent_zero_1080p.png (1920x1080 Dual-Bay true-zero silence check)
    let warm_1080 = make_warmup_view(&renderer, 1920, 1080);
    let inset_1080 = dock_faceplate_offset_px(1.0, 1.0);
    renderer.top_bar_inset_px = inset_1080;
    renderer.set_backdrop_blur_active(true);
    renderer.load_preset(e2000)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        fp.configure_audit_param("active_source", 2.0);
        fp.configure_audit_param("air_hx", 1.0);
        fp.configure_audit_param("dimmer_idx", 0.0);
    }
    renderer.load_right_preset(n77)?;
    if let Some(fp_r) = renderer.right_faceplate_mut() {
        fp_r.configure_audit_param("meter_lamp_on", 1.0);
        fp_r.configure_audit_param("peak_hold_on", 1.0);
        fp_r.configure_audit_param("lamp_dim_idx", 0.0);
    }
    let snap4 = pump_dual_audio(&mut renderer, &warm_1080, 1920, 1080, &cam, 0x0000_1080, true);
    let max_res = max_snapshot_silence_residue(&snap4);
    if max_res >= 1.0e-4 {
        return Err(format!(
            "Dual-Bay silent audit snapshot residue {max_res:.3e} >= 1e-4"
        ));
    }
    let ui4 = build_dock_state("hw-ta-e2000", BayFocus::Left, &snap4, true, true, false);
    let (rgba4, _tel4) = renderer.render_offscreen_rgba_with_backdrop(
        1920,
        1080,
        &cam,
        &snap4,
        |dev, queue, enc, target, backdrop, tw, th| {
            ui.render_with_backdrop(dev, queue, enc, target, backdrop, tw, th, &ui4, &snap4);
        },
    )?;

    // Check 0 lit cyan VFD pixels in Left Bay TA-E2000ESD display cutout
    let split_1080 = compute_dual_bay_split(1920);
    let cutout = renderer
        .active_faceplate
        .as_ref()
        .map(|fp| fp.display_cutout_rect(split_1080.left_w, 1080, inset_1080))
        .unwrap_or([0.0; 4]);
    let vx0 = cutout[0].round() as usize;
    let vy0 = cutout[1].round() as usize;
    let vw = cutout[2].round() as usize;
    let vh = cutout[3].round() as usize;
    let gy0 = (vy0 + vh / 6).min(1080);
    let gy1 = (vy0 + vh * 5 / 6).min(1080);
    let gx0 = (vx0 + vw / 8).min(split_1080.left_w as usize);
    let gx1 = (vx0 + vw * 7 / 8).min(split_1080.left_w as usize);
    let mut bad_vfd = 0usize;
    for y in gy0..gy1 {
        for x in gx0..gx1 {
            let off = (y * 1920 + x) * 4;
            let (r, g, b) = (rgba4[off], rgba4[off + 1], rgba4[off + 2]);
            if g > 165 && b > 140 && g > r.saturating_add(55) {
                bad_vfd += 1;
            }
        }
    }
    if bad_vfd > 0 {
        return Err(format!(
            "Dual-Bay silent Left TA-E2000ESD cutout had {bad_vfd} lit cyan VFD pixels"
        ));
    }
    SonoraRenderer::save_rgba_png(
        &out_dir.join("04_dual_5k_silent_zero_1080p.png"),
        1920,
        1080,
        &rgba4,
    )?;

    renderer.set_dual_bay_enabled(false);
    let _ = renderer.render_to_view(&warm_5k, 5120, 1440, &cam, &single_snap, |_, _, _, _, _, _| {});

    println!(
        "[PASS] Dual-Bay 5K audit: single={:.2} MB | dual_sony_es={:.2} MB (decals={}) | dual_car={:.2} MB | silent_res={:.2e} | bad_vfd=0 | {:.2}s",
        tel_single.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        tel1.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        decals_sony_es,
        tel2.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        max_res,
        t0.elapsed().as_secs_f32()
    );
    Ok(())
}
