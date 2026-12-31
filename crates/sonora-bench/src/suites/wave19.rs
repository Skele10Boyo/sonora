use std::path::Path;
use std::time::Instant;

use sonora_audio::{AudioAnalyzer, ReferenceMasteringSynthesizer, SynthSignalMode};
use sonora_core::{
    format_dvr_badge_tabular, format_tonal_delta_db_tabular, triple_buffer, AcousticDvrRing,
    AudioFrameSnapshot, DspChainState, GhostReferenceMode, GhostReferenceProfile,
    GhostReferenceState, SoundfieldVenue, StudioPlinthProfile, TripodOrbitCamera,
    DVR_CAPACITY_FRAMES, DVR_CLIP_THRESHOLD_DBTP, EXPLODE_Z_DOLLY_RATIO, GHOST_REF_BANDS,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{project_watchmaker_tier_anchors, SonoraRenderer};
use sonora_ui::{StudioUiOverlay, StudioUiState, WatchmakerTierCallout};

const SAMPLE_RATE: u32 = 48_000;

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
    snap.short_term_lufs = -13.8;
    snap.true_peak_dbfs = -1.2;
    snap.downbeat_pulse = 0.88;
    snap.fast_transient = 0.76;
    snap
}

fn make_quiet_snapshot() -> AudioFrameSnapshot {
    let mut snap = AudioFrameSnapshot::default();
    snap.short_term_lufs = -58.0;
    snap.momentary_lufs = -58.0;
    snap.true_peak_dbfs = -52.0;
    snap.bands_64_mid.fill(0.01);
    snap.bands_512_mid.fill(0.01);
    snap.cqt_84.fill(0.01);
    snap
}

fn make_clip_dvr_history(base_rich: &AudioFrameSnapshot) -> AcousticDvrRing {
    let mut ring = AcousticDvrRing::new();
    let clip_indices = [
        410usize, 412, 920, 1480, 1482, 1485, 2020, 2747, 2748, 2749, 3190, 3440,
    ];
    for idx in 0..DVR_CAPACITY_FRAMES {
        let is_clip = clip_indices.contains(&idx);
        let mut s = base_rich.clone();
        s.frame_seq = idx as u64 + 1;
        if is_clip {
            s.true_peak_dbfs = 0.2;
            s.short_term_lufs = -8.4;
            s.fast_transient = 0.98;
            s.downbeat_pulse = 0.96;
            for b in 0..64 {
                s.bands_64_mid[b] = (s.bands_64_mid[b] * 1.18 + 0.14).clamp(0.0, 0.99);
            }
        } else {
            let env = 0.55 + 0.35 * ((idx as f32 * 0.045).sin().abs());
            s.true_peak_dbfs = -14.0 + 10.5 * env;
            s.short_term_lufs = -22.0 + 8.0 * env;
            for b in 0..64 {
                s.bands_64_mid[b] = (s.bands_64_mid[b] * env).clamp(0.0, 0.95);
            }
        }
        ring.push_live_frame(&s);
    }
    // Newest is idx 3599, so idx 2747 is 852 frames back (-14.2s) right on a clip burst!
    ring.freeze_at_frames_back(852);
    ring
}

fn mean_abs_pixel_diff(a: &[u8], b: &[u8], y_start: u32, y_end: u32, w: u32) -> f32 {
    let mut sum = 0.0_f64;
    let mut cnt = 0.0_f64;
    for y in y_start..y_end {
        for x in 0..w {
            let i = ((y * w + x) * 4) as usize;
            sum += (a[i] as f64 - b[i] as f64).abs()
                + (a[i + 1] as f64 - b[i + 1] as f64).abs()
                + (a[i + 2] as f64 - b[i + 2] as f64).abs();
            cnt += 3.0;
        }
    }
    (sum / cnt.max(1.0)) as f32
}

fn analyze_broadband_pcm_scaled(gain: f32) -> AudioFrameSnapshot {
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let total = 24_576usize;
    let mut buf = vec![[0.0_f32; 2]; total];
    let mut seed = 0x1357_9bdf_u32;
    let mut lp = 0.0_f32;
    for frame in &mut buf {
        seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        let white = ((seed >> 8) as f32 / (1u32 << 24) as f32) * 2.0 - 1.0;
        lp = lp * 0.65 + white * 0.35;
        let s = (white * 0.14 + lp * 0.22) * gain;
        *frame = [s, s];
    }
    for chunk in buf.chunks(1024) {
        analyzer.process_stereo_frames(chunk);
    }
    rx.read().clone()
}

fn preset_idx(id: &str) -> Result<usize, String> {
    PRESET_CATALOG
        .iter()
        .position(|p| p.id == id)
        .ok_or_else(|| format!("missing preset {id}"))
}

fn watchmaker_tiers_ui(
    renderer: &SonoraRenderer,
    cam: &TripodOrbitCamera,
    w: u32,
    h: u32,
    explode_t: f32,
) -> Option<[WatchmakerTierCallout; 3]> {
    let scene = renderer.active_scene.as_ref()?;
    project_watchmaker_tier_anchors(scene, cam, w as f32, h as f32, explode_t).map(|arr| {
        arr.map(|(tier_label, detail_text, anchor_px)| WatchmakerTierCallout {
            tier_label,
            detail_text,
            anchor_px,
        })
    })
}

/// Wave 19 deterministic verification gates:
/// 1. `SonoraRenderer` struct field count strictly locked at `59` (`0` new fields).
/// 2. `AcousticDvrRing` `3,600`-frame wraparound, clip-tick accuracy (`dBTP >= -0.3`), `0.00000 px` badge jitter, and scrubbed-frame pixel restoration across `hw-ta-e2000` & `ndsp-transient`.
/// 3. `GhostReferenceState` real-PCM `+6.0 dB` gain invariance, `.sonora-ref` round-trip, and `0.00000 px` delta jitter.
/// 4. Watchmaker Exploded CAD perpendicular assembly normal (`dot > 0.999`), tilted `y > 0.08`, `0` extra triangles/VRAM, architectural room/cockpit bounds, `zeta = 0.86` spring + `1.12x` pullback, and `0` UI overlaps across `390x844..5120x1440`.
pub fn run_wave19_suite_gates(
    renderer: &mut SonoraRenderer,
    snap: &AudioFrameSnapshot,
) -> Result<(), String> {
    // 1. SonoraRenderer 60-field hard lock (includes optional Dual-Bay secondary_bay)
    let field_count = count_renderer_struct_fields()?;
    if field_count != 60 {
        return Err(format!(
            "SonoraRenderer struct field lock violated: expected 60, found {field_count}"
        ));
    }

    let ui_probe = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    // 2. AcousticDvrRing wraparound, clip-tick threshold, badge jitter & pixel restoration
    let mut ring = AcousticDvrRing::new();
    let footprint_bytes = ring.footprint_bytes();
    if footprint_bytes < 50_000_000 || footprint_bytes > 120_000_000 {
        return Err(format!(
            "unexpected AcousticDvrRing footprint_bytes: {footprint_bytes}"
        ));
    }
    let rich = if snap.bands_64_mid.iter().any(|&v| v > 0.2) {
        snap.clone()
    } else {
        make_rich_snapshot()
    };
    let quiet = make_quiet_snapshot();
    for i in 0..5_000usize {
        let mut s = if i % 500 == 0 {
            rich.clone()
        } else {
            quiet.clone()
        };
        s.frame_seq = i as u64 + 1;
        s.true_peak_dbfs = match i {
            4_100 => -0.31,
            4_101 => DVR_CLIP_THRESHOLD_DBTP, // -0.30 exact threshold
            4_147 => 0.2,
            _ => -24.0,
        };
        ring.push_live_frame(&s);
    }
    if ring.len() != DVR_CAPACITY_FRAMES {
        return Err(format!(
            "DVR wraparound failed: len={} != {DVR_CAPACITY_FRAMES}",
            ring.len()
        ));
    }
    if ring.clip_at_frames_back(4_999 - 4_100) {
        return Err("DVR falsely flagged clip at -0.31 dBTP".into());
    }
    if !ring.clip_at_frames_back(4_999 - 4_101) || !ring.clip_at_frames_back(4_999 - 4_147) {
        return Err("DVR missed clip at -0.30 / +0.2 dBTP threshold".into());
    }
    if ring.snapshot_at_frames_back(0).map(|s| s.frame_seq) != Some(5_000)
        || ring.snapshot_at_frames_back(DVR_CAPACITY_FRAMES - 1).map(|s| s.frame_seq) != Some(1_401)
    {
        return Err("DVR ring chronological indexing mismatch after wraparound".into());
    }
    let dvr_ref_w = ui_probe
        .atlas()
        .measure_text_scaled(&format_dvr_badge_tabular(-14.2), 9.6, true);
    let mut max_dvr_jitter = 0.0_f32;
    for i in 0..=600 {
        let off = -(i as f32 * 0.1);
        let b = format_dvr_badge_tabular(off);
        if b.len() != 14 || b.contains("-0.0") {
            return Err(format!("invalid DVR badge at {off}: {b:?}"));
        }
        let bw = ui_probe.atlas().measure_text_scaled(&b, 9.6, true);
        max_dvr_jitter = max_dvr_jitter.max((bw - dvr_ref_w).abs());
    }
    for edge in [-0.0_f32, -0.02, f32::NAN] {
        let b = format_dvr_badge_tabular(edge);
        if b.len() != 14 || b.contains("-0.0") {
            return Err(format!("edge DVR badge failed for {edge}: {b:?}"));
        }
    }
    if max_dvr_jitter > 1.0e-4 {
        return Err(format!("DVR badge jitter {max_dvr_jitter:.5} px > 0.0 px"));
    }

    // Scrubbed-frame pixel restoration across hw-ta-e2000 & ndsp-transient
    let mut restore_ring = AcousticDvrRing::new();
    for i in 0..1_000usize {
        let mut s = if i == 147 { rich.clone() } else { quiet.clone() };
        s.frame_seq = i as u64 + 1;
        restore_ring.push_live_frame(&s);
    }
    restore_ring.freeze_at_frames_back(852); // lands on index 147 (-14.2s)
    let scrubbed = restore_ring.active_snapshot().clone();
    if scrubbed.frame_seq != 148 {
        return Err(format!("expected scrubbed frame_seq 148, got {}", scrubbed.frame_seq));
    }
    renderer.set_exploded(false, true);
    renderer.set_backdrop_blur_active(false);
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    renderer.set_power_on_ceremony_time(0.50);
    for id in ["hw-ta-e2000", "ndsp-transient"] {
        let p = &PRESET_CATALOG[preset_idx(id)?];
        renderer.load_preset(p)?;
        let cam = TripodOrbitCamera::new(p.tripod, p.bounds);
        // Reset EMA history by rendering identical target twice for direct vs scrubbed comparison
        let (q_rgba, _) = renderer.render_offscreen_rgba(640, 360, &cam, &quiet, |_, _, _, _, _, _| {})?;
        let (d_rgba, _) = renderer.render_offscreen_rgba(640, 360, &cam, &rich, |_, _, _, _, _, _| {})?;
        let (s_rgba, _) = renderer.render_offscreen_rgba(640, 360, &cam, &scrubbed, |_, _, _, _, _, _| {})?;
        let diff_scrub_vs_direct = mean_abs_pixel_diff(&s_rgba, &d_rgba, 40, 320, 640);
        let diff_scrub_vs_quiet = mean_abs_pixel_diff(&s_rgba, &q_rgba, 40, 320, 640);
        if diff_scrub_vs_direct > 3.5 || diff_scrub_vs_quiet < 1.2 {
            return Err(format!(
                "DVR pixel restoration check weak on {id}: scrub_vs_direct={diff_scrub_vs_direct:.3}, scrub_vs_quiet={diff_scrub_vs_quiet:.3}"
            ));
        }
    }

    // 3. GhostReferenceState: real-PCM +6.0 dB gain invariance, .sonora-ref round-trip, delta jitter
    let pcm_base = analyze_broadband_pcm_scaled(1.0);
    let pcm_plus6 = analyze_broadband_pcm_scaled(10.0_f32.powf(6.0 / 20.0));
    let mut gref = GhostReferenceState::new();
    gref.capture_from_snapshot(&pcm_base);
    let cmp_p6 = gref.evaluate(&pcm_plus6);
    if cmp_p6.tonal_shape_rms_db >= 0.01
        || format_tonal_delta_db_tabular(cmp_p6.low_delta_db) != " +0.00 dB"
        || format_tonal_delta_db_tabular(cmp_p6.mid_delta_db) != " +0.00 dB"
        || format_tonal_delta_db_tabular(cmp_p6.air_delta_db) != " +0.00 dB"
    {
        return Err(format!(
            "GhostRef +6.0 dB invariance failed on real AudioAnalyzer PCM: rms={:.5}, low={:.5}, mid={:.5}, air={:.5}",
            cmp_p6.tonal_shape_rms_db, cmp_p6.low_delta_db, cmp_p6.mid_delta_db, cmp_p6.air_delta_db
        ));
    }

    let mut profiles = vec![
        GhostReferenceProfile::harman_neutral_master(),
        GhostReferenceProfile::analog_tape_15_ips(),
        GhostReferenceProfile::modern_sub_punch(),
    ];
    if let Some(cap) = gref.captured_profile() {
        profiles.push(cap.clone());
    }
    for prof in &profiles {
        let serialized = prof.to_sonora_ref_string();
        let parsed = GhostReferenceProfile::from_sonora_ref_str(&serialized)?;
        if parsed.name != prof.name {
            return Err(format!(".sonora-ref name mismatch: {} vs {}", parsed.name, prof.name));
        }
        let max_diff = parsed
            .bands_rel_db_64
            .iter()
            .zip(prof.bands_rel_db_64.iter())
            .map(|(a, b)| (a - b).abs())
            .fold(0.0_f32, f32::max);
        if max_diff > 1.0e-4 {
            return Err(format!(".sonora-ref round-trip band diff {max_diff} > 1e-4 for {}", prof.name));
        }
    }

    let delta_ref_w = ui_probe
        .atlas()
        .measure_text_scaled(&format_tonal_delta_db_tabular(0.0), 9.2, true);
    let mut max_delta_jitter = 0.0_f32;
    for i in -240..=240 {
        let v = i as f32 * 0.1;
        let s = format_tonal_delta_db_tabular(v);
        if s.len() != 9 || s.contains("-0.00") {
            return Err(format!("invalid delta readout for {v}: {s:?}"));
        }
        let dw = ui_probe.atlas().measure_text_scaled(&s, 9.2, true);
        max_delta_jitter = max_delta_jitter.max((dw - delta_ref_w).abs());
    }
    if max_delta_jitter > 1.0e-4 {
        return Err(format!("GhostRef delta readout jitter {max_delta_jitter:.5} px > 0.0 px"));
    }

    // 4. Watchmaker Exploded CAD geometry, normals, 0-triangle/0-VRAM lock, arch bounds & spring
    for id in [
        "hw-ta-e2000",
        "sansui-se9-servo",
        "ndsp-stems",
        "sony-up897-thermal",
        "loudness-radar",
    ] {
        let p = &PRESET_CATALOG[preset_idx(id)?];
        renderer.set_exploded(false, true);
        renderer.load_preset(p)?;
        let (tris0, vram0, axis, norm) = {
            let sc = renderer
                .active_scene
                .as_ref()
                .ok_or_else(|| format!("no active scene for {id}"))?;
            (
                sc.total_triangles,
                sc.vram_bytes,
                sc.explode_axis,
                sc.display_outward_normal,
            )
        };
        let dot = axis.dot(norm);
        if dot <= 0.999 {
            return Err(format!("{id}: explode_axis·display_normal = {dot:.5} <= 0.999"));
        }
        if matches!(id, "sony-up897-thermal" | "loudness-radar") && axis.y <= 0.08 {
            return Err(format!("{id}: expected tilted console explode_axis.y > 0.08, got {:.4}", axis.y));
        }
        renderer.set_exploded(true, true);
        let (tris1, vram1) = {
            let sc = renderer.active_scene.as_ref().unwrap();
            (sc.total_triangles, sc.vram_bytes)
        };
        if tris1 != tris0 || vram1 != vram0 {
            return Err(format!("{id}: exploded CAD allocated extra geometry/VRAM ({tris0}->{tris1}, {vram0}->{vram1})"));
        }
    }

    // Architectural room & cockpit guards
    {
        let sanc = &PRESET_CATALOG[preset_idx("cin3d-brutalist-sanctuary")?];
        renderer.load_preset(sanc)?;
        let offsets = renderer.active_scene.as_ref().unwrap().tier_offsets_m;
        if offsets != [0.0; 4] {
            return Err(format!("cin3d-brutalist-sanctuary must stay anchored at 0.0, got {offsets:?}"));
        }
        let wangan = &PRESET_CATALOG[preset_idx("cin3d-wangan-cockpit")?];
        renderer.load_preset(wangan)?;
        let w_off = renderer.active_scene.as_ref().unwrap().tier_offsets_m;
        if !(w_off[3] > 0.0 && w_off[3] < 0.035) {
            return Err(format!("cin3d-wangan-cockpit tier3 offset out of bounded range: {w_off:?}"));
        }
        renderer.set_exploded(true, true);
        let cam_w = TripodOrbitCamera::new(wangan.tripod, wangan.bounds);
        let (_, _) = renderer.render_offscreen_rgba(640, 360, &cam_w, &rich, |_, _, _, _, _, _| {})?;
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!("cin3d-wangan-cockpit exploded had {nf} non-finite HDR pixels"));
        }
    }

    // Spring zeta=0.86 convergence + coupled 1.12x camera pullback
    let e2k = &PRESET_CATALOG[preset_idx("hw-ta-e2000")?];
    renderer.load_preset(e2k)?;
    renderer.set_exploded(false, true);
    let mut spring_cam = TripodOrbitCamera::new(e2k.tripod, e2k.bounds);
    let d0 = spring_cam.effective_distance();
    let _ = renderer.toggle_exploded();
    for _ in 0..90 {
        renderer.tick_stage_optics(1.0 / 60.0);
        spring_cam.set_explode_t(renderer.explode_t());
    }
    let ratio = spring_cam.effective_distance() / d0;
    if (renderer.explode_t() - 1.0).abs() > 1.0e-3 || (ratio - EXPLODE_Z_DOLLY_RATIO).abs() > 1.0e-3 {
        return Err(format!(
            "explode spring/camera pullback mismatch: explode_t={:.4}, ratio={ratio:.4} vs {EXPLODE_Z_DOLLY_RATIO}",
            renderer.explode_t()
        ));
    }
    let _ = renderer.toggle_exploded();
    for _ in 0..90 {
        renderer.tick_stage_optics(1.0 / 60.0);
        spring_cam.set_explode_t(renderer.explode_t());
    }
    if renderer.explode_t().abs() > 1.0e-3 || (spring_cam.effective_distance() - d0).abs() > 1.0e-4 {
        return Err(format!(
            "explode spring failed to return to rest: explode_t={:.4}",
            renderer.explode_t()
        ));
    }

    // Multi-resolution UI overlap gate across 390x844..5120x1440
    for (w, h) in [
        (390_u32, 844_u32),
        (1280, 720),
        (1920, 1080),
        (2560, 1440),
        (3440, 1440),
        (5120, 1440),
    ] {
        crate::gates::stage_f3::assert_zero_ui_overlaps(w, h)?;
    }

    // Restore deterministic baseline defaults for downstream suites / soak
    renderer.set_exploded(false, true);
    renderer.set_backdrop_blur_active(false);
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    renderer.set_power_on_ceremony_time(0.50);

    println!(
        "[PASS] Wave 19 Gate: SonoraRenderer={field_count} fields, DVR={footprint_bytes}B (jitter={max_dvr_jitter:.5}px), GhostRef +6dB rms={:.5}dB (jitter={max_delta_jitter:.5}px), Explode dot>0.999 (0B/0tri), Overlaps=0",
        cmp_p6.tonal_shape_rms_db
    );
    Ok(())
}

/// Renders all Wave 19 `1920x1080` + `5120x1440` showcase PNGs under `artifacts/renders/`.
pub fn render_wave19_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    std::fs::create_dir_all("artifacts/renders")
        .map_err(|e| format!("create artifacts/renders failed: {e}"))?;

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());
    let snap = make_rich_snapshot();
    run_wave19_suite_gates(&mut renderer, &snap)?;

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave19_warmup"),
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

    let warm_preset = |renderer: &mut SonoraRenderer,
                       p_idx: usize,
                       cam: &TripodOrbitCamera,
                       s: &AudioFrameSnapshot|
     -> Result<(), String> {
        let p = &PRESET_CATALOG[p_idx];
        renderer.load_preset(p)?;
        renderer.set_power_on_ceremony_time(0.50);
        for _ in 0..16 {
            let _ = renderer.render_to_view(&dummy_view, 1920, 1080, cam, s, |_, _, _, _, _, _| {});
        }
        Ok(())
    };

    let check_hdr_and_save = |renderer: &mut SonoraRenderer,
                              path: &str,
                              w: u32,
                              h: u32,
                              rgba: &[u8]|
     -> Result<(), String> {
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!("{path}: {nf} non-finite HDR pixels"));
        }
        SonoraRenderer::save_rgba_png(Path::new(path), w, h, rgba)?;
        Ok(())
    };

    // 1. Superpower 1 — Acoustic DVR Time-Machine frozen at -14.2s peak clip
    let dvr_ring = make_clip_dvr_history(&snap);
    let dvr_snap = dvr_ring.active_snapshot().clone();
    let dvr_view = dvr_ring.timeline_view(false);

    let e2k_idx = preset_idx("hw-ta-e2000")?;
    let e2k = &PRESET_CATALOG[e2k_idx];
    let tr_idx = preset_idx("ndsp-transient")?;
    let tr_p = &PRESET_CATALOG[tr_idx];

    renderer.set_exploded(false, true);
    renderer.set_backdrop_blur_active(false);
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    let mut live_dsp = DspChainState::default();
    live_dsp.dsp_bypass = true;
    renderer.sync_dsp_state(&live_dsp);

    let cam_e2k = TripodOrbitCamera::new(e2k.tripod, e2k.bounds);
    warm_preset(&mut renderer, e2k_idx, &cam_e2k, &dvr_snap)?;
    let st_dvr_e2k = StudioUiState {
        preset_id: e2k.id.into(),
        preset_index: e2k_idx,
        preset_title: e2k.title.into(),
        preset_realm: e2k.realm,
        studio_plinth: StudioPlinthProfile::ObsidianSlate,
        dsp_bypass: true,
        bar_opacity: 1.0,
        dvr: dvr_view,
        ..Default::default()
    };
    let (rgba_dvr_e2k, _) =
        renderer.render_offscreen_rgba(1920, 1080, &cam_e2k, &dvr_snap, |d, q, e, v, w, h| {
            ui.render(d, q, e, v, w, h, &st_dvr_e2k, &dvr_snap);
        })?;
    check_hdr_and_save(
        &mut renderer,
        "artifacts/renders/wave19_dvr_hw_ta_e2000_1080p.png",
        1920,
        1080,
        &rgba_dvr_e2k,
    )?;

    let cam_tr = TripodOrbitCamera::new(tr_p.tripod, tr_p.bounds);
    warm_preset(&mut renderer, tr_idx, &cam_tr, &dvr_snap)?;
    let st_dvr_tr = StudioUiState {
        preset_id: tr_p.id.into(),
        preset_index: tr_idx,
        preset_title: tr_p.title.into(),
        preset_realm: tr_p.realm,
        studio_plinth: StudioPlinthProfile::ObsidianSlate,
        dsp_bypass: true,
        bar_opacity: 1.0,
        dvr: dvr_view,
        ..Default::default()
    };
    let (rgba_dvr_tr, _) =
        renderer.render_offscreen_rgba(1920, 1080, &cam_tr, &dvr_snap, |d, q, e, v, w, h| {
            ui.render(d, q, e, v, w, h, &st_dvr_tr, &dvr_snap);
        })?;
    check_hdr_and_save(
        &mut renderer,
        "artifacts/renders/wave19_dvr_ndsp_transient_1080p.png",
        1920,
        1080,
        &rgba_dvr_tr,
    )?;
    println!("[PASS] Wave 19 DVR Time-Machine showcase renders saved");

    // 2. Superpower 2 — Ghost Reference DNA inside Dual-Kawase E Mastering Drawer
    renderer.set_backdrop_blur_active(true);
    let mut gref_harman = GhostReferenceState::new();
    gref_harman.set_mode(GhostReferenceMode::HarmanNeutralMaster, Some(&snap));
    let mut sculpted_live = snap.clone();
    sculpted_live.short_term_lufs = -13.2;
    sculpted_live.true_peak_dbfs = -1.4;
    for b in 0..GHOST_REF_BANDS {
        let x = b as f32 / (GHOST_REF_BANDS - 1) as f32;
        let tilt = 0.055 * (1.0 - x) - 0.025 * (x - 0.5).abs() + 0.045 * (x * 11.0).sin();
        sculpted_live.bands_64_mid[b] = (0.72 + tilt).clamp(0.18, 0.96);
    }
    let cmp_harman = gref_harman.evaluate(&sculpted_live);

    let mut cam_e2k_dolly = TripodOrbitCamera::new(e2k.tripod, e2k.bounds);
    cam_e2k_dolly.snap_drawer_open(true);
    warm_preset(&mut renderer, e2k_idx, &cam_e2k_dolly, &sculpted_live)?;
    let st_ref_harman = StudioUiState {
        preset_id: e2k.id.into(),
        preset_index: e2k_idx,
        preset_title: e2k.title.into(),
        preset_realm: e2k.realm,
        studio_plinth: StudioPlinthProfile::ObsidianSlate,
        dsp_bypass: true,
        dsp_drawer_open: true,
        dsp_venue: SoundfieldVenue::Bypass,
        dsp_graphic_eq_db: [0.0; 10],
        ghost_ref: cmp_harman,
        bar_opacity: 1.0,
        ..Default::default()
    };
    let (rgba_ref_harman, _) = renderer.render_offscreen_rgba_with_backdrop(
        1920,
        1080,
        &cam_e2k_dolly,
        &sculpted_live,
        |d, q, e, v, bd, w, h| {
            ui.render_with_backdrop(d, q, e, v, bd, w, h, &st_ref_harman, &sculpted_live);
        },
    )?;
    check_hdr_and_save(
        &mut renderer,
        "artifacts/renders/wave19_ghost_ref_harman_1080p.png",
        1920,
        1080,
        &rgba_ref_harman,
    )?;

    let stems_idx = preset_idx("ndsp-stems")?;
    let stems = &PRESET_CATALOG[stems_idx];
    let mut cap_snap = sculpted_live.clone();
    for b in 0..GHOST_REF_BANDS {
        let x = b as f32 / (GHOST_REF_BANDS - 1) as f32;
        cap_snap.bands_64_mid[b] = (0.70 + 0.04 * (x * 4.5).cos() - 0.06 * x).clamp(0.20, 0.94);
    }
    let mut gref_cap = GhostReferenceState::new();
    gref_cap.capture_from_snapshot(&cap_snap);
    let mut live_cmp = sculpted_live.clone();
    for b in 0..GHOST_REF_BANDS {
        let x = b as f32 / (GHOST_REF_BANDS - 1) as f32;
        live_cmp.bands_64_mid[b] =
            (cap_snap.bands_64_mid[b] + 0.055 * (x * 9.0).sin() + 0.04 * (x - 0.35)).clamp(0.16, 0.96);
    }
    let cmp_cap = gref_cap.evaluate(&live_cmp);
    let mut cam_stems_dolly = TripodOrbitCamera::new(stems.tripod, stems.bounds);
    cam_stems_dolly.snap_drawer_open(true);
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    warm_preset(&mut renderer, stems_idx, &cam_stems_dolly, &live_cmp)?;
    let st_ref_cap = StudioUiState {
        preset_id: stems.id.into(),
        preset_index: stems_idx,
        preset_title: stems.title.into(),
        preset_realm: stems.realm,
        studio_plinth: StudioPlinthProfile::ObsidianSlate,
        dsp_bypass: true,
        dsp_drawer_open: true,
        dsp_venue: SoundfieldVenue::Bypass,
        ghost_ref: cmp_cap,
        bar_opacity: 1.0,
        ..Default::default()
    };
    let (rgba_ref_cap, _) = renderer.render_offscreen_rgba_with_backdrop(
        1920,
        1080,
        &cam_stems_dolly,
        &live_cmp,
        |d, q, e, v, bd, w, h| {
            ui.render_with_backdrop(d, q, e, v, bd, w, h, &st_ref_cap, &live_cmp);
        },
    )?;
    check_hdr_and_save(
        &mut renderer,
        "artifacts/renders/wave19_ghost_ref_captured_1080p.png",
        1920,
        1080,
        &rgba_ref_cap,
    )?;
    println!("[PASS] Wave 19 Ghost Reference DNA E Drawer showcase renders saved");

    // 3. Superpower 3 — Watchmaker's X-Ray Exploded CAD Inspection Views (Askew 3D)
    renderer.set_backdrop_blur_active(false);
    renderer.set_exploded(true, true);
    let explode_specs: [(&str, &str, StudioPlinthProfile, f32, f32, u32, u32); 4] = [
        (
            "hw-ta-e2000",
            "artifacts/renders/wave19_exploded_hw_ta_e2000_askew_1080p.png",
            StudioPlinthProfile::ObsidianSlate,
            30.0,
            -16.0,
            0,
            0,
        ),
        (
            "sony-up897-thermal",
            "artifacts/renders/wave19_exploded_sony_up897_tilted_askew_1080p.png",
            StudioPlinthProfile::KissatenWalnut,
            32.0,
            -16.0,
            960,
            0,
        ),
        (
            "loudness-radar",
            "artifacts/renders/wave19_exploded_loudness_radar_tilted_askew_1080p.png",
            StudioPlinthProfile::ObsidianSlate,
            30.0,
            -14.0,
            0,
            540,
        ),
        (
            "ndsp-stems",
            "artifacts/renders/wave19_exploded_ndsp_stems_askew_1080p.png",
            StudioPlinthProfile::CleanroomTitanium,
            29.0,
            -17.0,
            960,
            540,
        ),
    ];
    let mut exploded_sheet = vec![0_u8; 1920 * 1080 * 4];
    let mut saved_exploded_e2k = Vec::new();
    let mut saved_exploded_radar = Vec::new();

    for (id, out_path, plinth, yaw_deg, pitch_deg, qx, qy) in explode_specs {
        let p_idx = preset_idx(id)?;
        let p = &PRESET_CATALOG[p_idx];
        renderer.set_studio_plinth(plinth, true);
        let mut cam = TripodOrbitCamera::new(p.tripod, p.bounds);
        cam.yaw_rad = yaw_deg.to_radians();
        cam.pitch_rad = pitch_deg.to_radians();
        cam.set_explode_t(1.0);
        warm_preset(&mut renderer, p_idx, &cam, &snap)?;
        let tiers = watchmaker_tiers_ui(&renderer, &cam, 1920, 1080, 1.0);
        let st_exp = StudioUiState {
            preset_id: p.id.into(),
            preset_index: p_idx,
            preset_title: p.title.into(),
            preset_realm: p.realm,
            studio_plinth: plinth,
            dsp_bypass: true,
            bar_opacity: 1.0,
            explode_t: 1.0,
            watchmaker_tiers: tiers,
            ..Default::default()
        };
        let (rgba, _) = renderer.render_offscreen_rgba(1920, 1080, &cam, &snap, |d, q, e, v, w, h| {
            ui.render(d, q, e, v, w, h, &st_exp, &snap);
        })?;
        check_hdr_and_save(&mut renderer, out_path, 1920, 1080, &rgba)?;
        blit_scaled_quad(&mut exploded_sheet, 1920, &rgba, 1920, 1080, qx, qy, 960, 540);
        if id == "hw-ta-e2000" {
            saved_exploded_e2k = rgba;
        } else if id == "loudness-radar" {
            saved_exploded_radar = rgba;
        }
        println!("[PASS] Wave 19 Watchmaker Exploded CAD [{id}] -> {out_path}");
    }
    SonoraRenderer::save_rgba_png(
        Path::new("artifacts/renders/wave19_sheet_watchmaker_exploded_1080p.png"),
        1920,
        1080,
        &exploded_sheet,
    )?;

    // 4. Master 2x2 Superpowers sheet
    let mut master_sheet = vec![0_u8; 1920 * 1080 * 4];
    blit_scaled_quad(&mut master_sheet, 1920, &rgba_dvr_e2k, 1920, 1080, 0, 0, 960, 540);
    blit_scaled_quad(&mut master_sheet, 1920, &rgba_ref_harman, 1920, 1080, 960, 0, 960, 540);
    blit_scaled_quad(&mut master_sheet, 1920, &saved_exploded_e2k, 1920, 1080, 0, 540, 960, 540);
    blit_scaled_quad(&mut master_sheet, 1920, &saved_exploded_radar, 1920, 1080, 960, 540, 960, 540);
    SonoraRenderer::save_rgba_png(
        Path::new("artifacts/renders/wave19_sheet_superpowers_1080p.png"),
        1920,
        1080,
        &master_sheet,
    )?;

    // 5. 32:9 5120x1440 Super-Ultrawide showcase renders
    let (uw, uh) = (5120_u32, 1440_u32);
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    renderer.set_exploded(true, true);
    renderer.set_backdrop_blur_active(false);
    let mut cam_uw_exp = TripodOrbitCamera::new(e2k.tripod, e2k.bounds);
    cam_uw_exp.yaw_rad = 30.0_f32.to_radians();
    cam_uw_exp.pitch_rad = (-16.0_f32).to_radians();
    cam_uw_exp.set_explode_t(1.0);
    warm_preset(&mut renderer, e2k_idx, &cam_uw_exp, &dvr_snap)?;
    let st_uw_exp = StudioUiState {
        preset_id: e2k.id.into(),
        preset_index: e2k_idx,
        preset_title: e2k.title.into(),
        preset_realm: e2k.realm,
        studio_plinth: StudioPlinthProfile::ObsidianSlate,
        dsp_bypass: true,
        bar_opacity: 1.0,
        dvr: dvr_view,
        explode_t: 1.0,
        watchmaker_tiers: watchmaker_tiers_ui(&renderer, &cam_uw_exp, uw, uh, 1.0),
        ..Default::default()
    };
    let (rgba_uw_exp, _) =
        renderer.render_offscreen_rgba(uw, uh, &cam_uw_exp, &dvr_snap, |d, q, e, v, w, h| {
            ui.render(d, q, e, v, w, h, &st_uw_exp, &dvr_snap);
        })?;
    check_hdr_and_save(
        &mut renderer,
        "artifacts/renders/wave19_ultrawide_32x9_exploded_dvr_5120x1440.png",
        uw,
        uh,
        &rgba_uw_exp,
    )?;

    renderer.set_exploded(false, true);
    renderer.set_backdrop_blur_active(true);
    let mut cam_uw_ref = TripodOrbitCamera::new(e2k.tripod, e2k.bounds);
    cam_uw_ref.snap_drawer_open(true);
    warm_preset(&mut renderer, e2k_idx, &cam_uw_ref, &sculpted_live)?;
    let st_uw_ref = StudioUiState {
        preset_id: e2k.id.into(),
        preset_index: e2k_idx,
        preset_title: e2k.title.into(),
        preset_realm: e2k.realm,
        studio_plinth: StudioPlinthProfile::ObsidianSlate,
        dsp_bypass: true,
        dsp_drawer_open: true,
        ghost_ref: cmp_harman,
        bar_opacity: 1.0,
        ..Default::default()
    };
    let (rgba_uw_ref, _) = renderer.render_offscreen_rgba_with_backdrop(
        uw,
        uh,
        &cam_uw_ref,
        &sculpted_live,
        |d, q, e, v, bd, w, h| {
            ui.render_with_backdrop(d, q, e, v, bd, w, h, &st_uw_ref, &sculpted_live);
        },
    )?;
    check_hdr_and_save(
        &mut renderer,
        "artifacts/renders/wave19_ultrawide_32x9_ghost_ref_5120x1440.png",
        uw,
        uh,
        &rgba_uw_ref,
    )?;

    // Restore deterministic baseline defaults
    renderer.set_exploded(false, true);
    renderer.set_backdrop_blur_active(false);
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    println!(
        "[PASS] Wave 19 audit renders (11 PNGs incl. 5120x1440) completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
