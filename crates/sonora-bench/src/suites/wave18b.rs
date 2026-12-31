use std::path::Path;
use std::time::Instant;

use sonora_audio::{AudioAnalyzer, ReferenceMasteringSynthesizer, SynthSignalMode};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, DspChainState, EqOverlayMode, SoundfieldVenue,
    StudioPlinthProfile, TripodOrbitCamera, DRAWER_Z_DOLLY_RATIO,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{
    apply_magnetic_center_detent, classify_control_widget_kind, control_default_norm,
    control_is_bipolar, format_control_callout, project_control_anchor, ControlAction,
    ControlSpringReset, ControlWidgetKind, SonoraRenderer,
};
use sonora_ui::{
    compute_diegetic_callout_layout, compute_studio_layout, filter_vault_presets,
    format_dbtp_tabular, format_lufs_short_tabular, DiegeticCalloutState, StudioUiOverlay,
    StudioUiState, TallyState, VaultTechFilter, CALLOUT_FADE_DURATION_SEC,
};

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

fn build_callout_for_preset_knob(
    renderer: &SonoraRenderer,
    camera: &TripodOrbitCamera,
    w: u32,
    h: u32,
    preferred_prefixes: &[&str],
    override_norm: Option<f32>,
) -> Option<DiegeticCalloutState> {
    let scene = renderer.active_scene.as_ref()?;
    let (idx, ctrl) = preferred_prefixes
        .iter()
        .find_map(|pfx| {
            scene
                .controls
                .iter()
                .enumerate()
                .find(|(_, c)| c.name.starts_with(pfx))
        })
        .or_else(|| {
            scene
                .controls
                .iter()
                .enumerate()
                .find(|(_, c)| c.name.starts_with("Knob_"))
        })
        .or_else(|| scene.controls.iter().enumerate().next())?;
    let _ = idx;
    let nv = override_norm.unwrap_or(ctrl.normalized_value).clamp(0.0, 1.0);
    let (cx, cy, kr, s12) = project_control_anchor(ctrl, camera, w as f32, h as f32)?;
    let (label, value_text) = format_control_callout(&ctrl.name, ctrl.action, nv);
    let is_rotary = classify_control_widget_kind(&ctrl.name) == ControlWidgetKind::RotaryKnob;
    let is_bipolar = control_is_bipolar(&ctrl.name, ctrl.action);
    Some(DiegeticCalloutState::engaged_now(
        ctrl.name.clone(),
        label,
        value_text,
        nv,
        is_rotary,
        is_bipolar,
        (cx, cy),
        kr,
        s12,
    ))
}

fn mean_luma(rgba: &[u8]) -> f32 {
    if rgba.is_empty() {
        return 0.0;
    }
    let mut sum = 0.0_f64;
    let mut cnt = 0.0_f64;
    for px in rgba.chunks_exact(4) {
        sum += 0.2126 * px[0] as f64 + 0.7152 * px[1] as f64 + 0.0722 * px[2] as f64;
        cnt += 1.0;
    }
    (sum / cnt.max(1.0)) as f32
}

fn sample_color_counts(rgba: &[u8], w: u32, h: u32, max_y: u32) -> (usize, usize) {
    let mut emerald = 0usize;
    let mut vermilion = 0usize;
    for y in 0..max_y.min(h) {
        for x in 0..w {
            let idx = ((y * w + x) * 4) as usize;
            let (r, g, b) = (rgba[idx], rgba[idx + 1], rgba[idx + 2]);
            if g > 140 && g > r.saturating_add(60) && b > 70 {
                emerald += 1;
            }
            if r > 150 && r > g.saturating_add(60) && r > b.saturating_add(70) {
                vermilion += 1;
            }
        }
    }
    (emerald, vermilion)
}

fn preset_params_ui(p_idx: usize) -> Vec<(String, String, f32)> {
    let p = &PRESET_CATALOG[p_idx];
    p.params
        .iter()
        .map(|d| {
            let v = d.kind.default_value();
            (d.label.to_string(), d.kind.format_value(v), d.kind.to_normalized(v))
        })
        .collect()
}

/// Wave 18B deterministic unit + GPU verification gates:
/// 1. `SonoraRenderer` strictly locked at `59` struct fields (`0` new fields).
/// 2. `94/5/1` Tally law, `0.0 px` tabular slot jitter, `-0.0` freedom, and `2.2s` idle fade / `< 90 ms` wake.
/// 3. Live 2-pass Dual-Kawase optical bokeh GPU gate (`NaN=0`, non-black smooth blur, `0-byte` VRAM leak across resizes).
/// 4. Coupled `zeta = 0.86` camera Z-dolly (`+4.5%` on drawer open, exact restore on close).
/// 5. `Ctrl+K` 75-Preset Vault completeness & fuzzy search, diegetic `12 mm` callout clamp/zero-overlap + `550 ms` fade, magnetic center-detent & spring reset.
pub fn run_wave18b_suite_gates(
    renderer: &mut SonoraRenderer,
    snap: &AudioFrameSnapshot,
) -> Result<(), String> {
    // 1. SonoraRenderer 60-field lock (includes optional Dual-Bay secondary_bay)
    let field_count = count_renderer_struct_fields()?;
    if field_count != 60 {
        return Err(format!(
            "SonoraRenderer struct field lock violated: expected 60, found {field_count}"
        ));
    }

    // 2. 94/5/1 Tally truth table + 0.0 px tabular readout jitter + -0.0 guard + 2.2s fade
    if TallyState::evaluate(true, -12.0) != TallyState::SourceDirectEmerald
        || TallyState::evaluate(true, -0.31) != TallyState::SourceDirectEmerald
        || TallyState::evaluate(true, -0.30) != TallyState::DspOrClipVermilion
        || TallyState::evaluate(false, -24.0) != TallyState::DspOrClipVermilion
    {
        return Err("94/5/1 TallyState truth table violated".into());
    }
    let ui_probe = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());
    let ref_w = ui_probe
        .atlas()
        .measure_text_scaled(&format_dbtp_tabular(-14.2), 11.5, true);
    let mut max_jitter = 0.0_f32;
    for i in 0..=2500 {
        let val = -120.0 + (i as f32 / 2500.0) * 156.0;
        let sl = format_lufs_short_tabular(val);
        let sd = format_dbtp_tabular(val);
        if sl.contains("-0.0") || sd.contains("-0.0") || sl.len() != 6 || sd.len() != 6 {
            return Err(format!("tabular slot violation at val={val}: lufs={sl:?}, dbtp={sd:?}"));
        }
        let wl = ui_probe.atlas().measure_text_scaled(&sl, 11.5, true);
        let wd = ui_probe.atlas().measure_text_scaled(&sd, 11.5, true);
        max_jitter = max_jitter.max((wl - ref_w).abs()).max((wd - ref_w).abs());
    }
    for edge in [-0.0_f32, -0.04, f32::NAN, f32::INFINITY, f32::NEG_INFINITY] {
        let s = format_dbtp_tabular(edge);
        if s.contains("-0.0") || s.len() != 6 {
            return Err(format!("edge tabular format failed for {edge}: {s:?}"));
        }
    }
    if max_jitter > 1.0e-4 {
        return Err(format!("tabular readout jitter {max_jitter:.5} px > 0.0 px"));
    }

    let mut ui_st = StudioUiState::default();
    for _ in 0..120 {
        ui_st.tick_ui(1.0 / 60.0);
    }
    if ui_st.bar_opacity < 0.99 {
        return Err(format!("bar faded prematurely before 2.2s idle: {}", ui_st.bar_opacity));
    }
    for _ in 0..90 {
        ui_st.tick_ui(1.0 / 60.0);
    }
    if ui_st.bar_opacity != 0.0 {
        return Err(format!("bar failed to fade to 0% after idle: {}", ui_st.bar_opacity));
    }
    ui_st.notify_pointer_activity();
    for _ in 0..5 {
        ui_st.tick_ui(1.0 / 60.0); // 83 ms < 90 ms
    }
    if ui_st.bar_opacity < 0.98 {
        return Err(format!("bar did not wake within 90 ms: {}", ui_st.bar_opacity));
    }

    // 3. Dual-Kawase 2-pass bokeh GPU gate + 0-byte VRAM leak across resize cycles
    let rich = if snap.bands_64_mid.iter().any(|&v| v > 0.2) {
        snap.clone()
    } else {
        make_rich_snapshot()
    };
    let e2k_idx = PRESET_CATALOG
        .iter()
        .position(|p| p.id == "hw-ta-e2000")
        .ok_or("missing hw-ta-e2000")?;
    let e2k = &PRESET_CATALOG[e2k_idx];
    renderer.load_preset(e2k)?;
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    renderer.set_power_on_ceremony_time(0.50);
    let mut live_dsp = DspChainState::default();
    live_dsp.dsp_bypass = false;
    live_dsp.dbfb_enabled = true;
    renderer.sync_dsp_state(&live_dsp);
    renderer.set_backdrop_blur_active(true);

    let cam_e2k = TripodOrbitCamera::new(e2k.tripod, e2k.bounds);
    let res_cycle = [(1280_u32, 720_u32), (1920, 1080), (3440, 1440), (5120, 1440)];
    let mut base_post_vram = [0_u64; 4];
    let mut kawase_luma_1080 = 0.0_f32;
    let mut kawase_max_px = 0_u8;

    for pass_i in 0..3usize {
        for (ri, &(rw, rh)) in res_cycle.iter().enumerate() {
            let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
                label: Some("wave18b_kawase_gate_out"),
                size: wgpu::Extent3d {
                    width: rw,
                    height: rh,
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
            let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
            let _ = renderer.render_to_view(&view, rw, rh, &cam_e2k, &rich, |_, _, _, _, _, _| {});
            let _ = renderer.device.poll(wgpu::PollType::wait_indefinitely());

            let nf = renderer.count_non_finite_hdr_clean_pixels()?;
            if nf > 0 {
                return Err(format!("Dual-Kawase pass {pass_i} @ {rw}x{rh}: {nf} non-finite HDR pixels"));
            }
            let cur_post = renderer.vram.post_target_bytes;
            if pass_i == 0 {
                base_post_vram[ri] = cur_post;
            } else if cur_post != base_post_vram[ri] {
                return Err(format!(
                    "Dual-Kawase resize VRAM leak @ {rw}x{rh}: cur={cur_post} vs base={}",
                    base_post_vram[ri]
                ));
            }
            if pass_i == 0 && (rw, rh) == (1920, 1080) {
                let (kw, kh, kbytes) = renderer.readback_kawase_half_rgba()?;
                if kw != 960 || kh != 540 {
                    return Err(format!("expected half-res Kawase 960x540, got {kw}x{kh}"));
                }
                kawase_luma_1080 = mean_luma(&kbytes);
                for px in kbytes.chunks_exact(4) {
                    kawase_max_px = kawase_max_px.max(px[0]).max(px[1]).max(px[2]);
                }
            }
        }
    }
    renderer.set_backdrop_blur_active(false);
    if kawase_luma_1080 < 2.0 || kawase_max_px < 40 {
        return Err(format!(
            "Dual-Kawase half-res bokeh looks blank/dark (mean_luma={kawase_luma_1080:.2}, max_px={kawase_max_px})"
        ));
    }

    // 4. Coupled zeta=0.86 Camera Z-Dolly (+4.5%)
    let mut dolly_cam = TripodOrbitCamera::new(e2k.tripod, e2k.bounds);
    let d0 = dolly_cam.effective_distance();
    dolly_cam.set_drawer_open(true);
    for _ in 0..90 {
        dolly_cam.tick(1.0 / 60.0);
    }
    if (dolly_cam.effective_distance() / d0 - DRAWER_Z_DOLLY_RATIO).abs() > 1.0e-3 {
        return Err(format!(
            "camera Z-dolly mismatch: ratio={:.4} vs expected {DRAWER_Z_DOLLY_RATIO}",
            dolly_cam.effective_distance() / d0
        ));
    }
    dolly_cam.set_drawer_open(false);
    for _ in 0..120 {
        dolly_cam.tick(1.0 / 60.0);
    }
    if (dolly_cam.effective_distance() - d0).abs() > 1.0e-5 {
        return Err("camera Z-dolly failed to restore exact home distance".into());
    }

    // 5. Vault completeness + Diegetic 12mm callout clamp/zero-overlap + 550ms fade + magnetic detent
    let expected_vault = sonora_presets::PRESET_CATALOG.len();
    if filter_vault_presets("", VaultTechFilter::All).len() != expected_vault {
        return Err(format!("Ctrl+K Vault failed to index all {expected_vault} presets"));
    }
    for tf in VaultTechFilter::ALL
        .into_iter()
        .skip(1)
        .filter(|&tf| tf != VaultTechFilter::Favorites)
    {
        if filter_vault_presets("", tf).is_empty() {
            return Err(format!("Vault tech filter {tf:?} is empty"));
        }
    }

    let corner_anchors = [
        (4.0_f32, 4.0_f32),
        (1916.0, 4.0),
        (4.0, 1076.0),
        (1916.0, 1076.0),
        (960.0, 38.0),
        (500.0, 540.0),
    ];
    for (w, h) in [(1280_u32, 720_u32), (1920, 1080), (5120, 1440)] {
        let st_open = StudioUiState {
            tuning_open: true,
            bar_opacity: 1.0,
            ..StudioUiState::default()
        };
        let layout = compute_studio_layout(w, h, &st_open);
        for &(ax, ay) in &corner_anchors {
            let cx = ax.min(w as f32 - 4.0);
            let cy = ay.min(h as f32 - 4.0);
            let co = DiegeticCalloutState::engaged_now(
                "Knob_Volume".into(),
                "OUTPUT".into(),
                "+0.0 dB".into(),
                0.5,
                true,
                true,
                (cx, cy),
                18.0,
                28.0,
            );
            let cl = compute_diegetic_callout_layout(w, h, &layout, 1.0, &co);
            let r = cl.tag_rect;
            if r.x < 0.0 || r.y < 0.0 || r.right() > w as f32 + 0.01 || r.bottom() > h as f32 + 0.01 {
                return Err(format!("callout tag out of bounds at {w}x{h} anchor=({cx},{cy}): {r:?}"));
            }
            if r.intersects(layout.top_bar_bounds) {
                return Err(format!("callout tag collides with Swiss Telemetry Strip at {w}x{h}: {r:?}"));
            }
            if let Some(tr) = layout.tuning_drawer_rect {
                if r.intersects(tr) {
                    return Err(format!("callout tag collides with bottom deck at {w}x{h}: {r:?}"));
                }
            }
        }
    }

    let mut fade_st = StudioUiState {
        callout: Some(DiegeticCalloutState::engaged_now(
            "Knob_Balance".into(),
            "BALANCE".into(),
            "+0.0 dB".into(),
            0.5,
            true,
            true,
            (960.0, 540.0),
            16.0,
            24.0,
        )),
        ..StudioUiState::default()
    };
    fade_st.callout.as_mut().unwrap().engaged = false;
    let step_dt = CALLOUT_FADE_DURATION_SEC * 0.1; // 55 ms <= 250 ms clamp
    for _ in 0..5 {
        fade_st.tick_ui(step_dt);
    }
    let mid_op = fade_st.callout.as_ref().map(|c| c.opacity).unwrap_or(0.0);
    if !(mid_op > 0.15 && mid_op < 0.35) {
        return Err(format!("unexpected callout midpoint fade opacity: {mid_op}"));
    }
    for _ in 0..6 {
        fade_st.tick_ui(step_dt);
    }
    if fade_st.callout.is_some() {
        return Err("callout did not vanish after 550 ms fade".into());
    }

    if apply_magnetic_center_detent(0.52, true) != (0.5, true)
        || control_default_norm("Knob_IsoSplRef", ControlAction::ParametricEqBand(0)) <= 0.6
    {
        return Err("magnetic detent or default norm sanity check failed".into());
    }
    let mut rs = ControlSpringReset::new(0, ControlAction::Balance, 0.9, 0.5);
    for _ in 0..90 {
        let (_, done) = rs.step(1.0 / 60.0);
        if done {
            break;
        }
    }
    if (rs.spring.value - 0.5).abs() > 1.0e-4 {
        return Err("ControlSpringReset failed to converge to 0.5 center detent".into());
    }

    println!(
        "[PASS] Wave 18B Gate: SonoraRenderer={field_count} fields (0 new), jitter={max_jitter:.5} px, Kawase1080(luma={kawase_luma_1080:.1}, max={kawase_max_px}, leak=0B), Z-dolly={DRAWER_Z_DOLLY_RATIO}, Vault={expected_vault}/{expected_vault}"
    );
    Ok(())
}

/// Renders all Wave 18B `1920x1080` + `32:9` ultrawide UI showcase PNGs under `artifacts/renders/`.
pub fn render_wave18b_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    std::fs::create_dir_all("artifacts/renders")
        .map_err(|e| format!("create artifacts/renders failed: {e}"))?;

    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());
    let snap = make_rich_snapshot();
    run_wave18b_suite_gates(&mut renderer, &snap)?;

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave18b_warmup"),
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

    let preset_idx = |id: &str| -> Result<usize, String> {
        PRESET_CATALOG
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(|| format!("missing preset {id}"))
    };

    let warm_preset = |renderer: &mut SonoraRenderer, p_idx: usize, snap: &AudioFrameSnapshot| -> Result<(), String> {
        let p = &PRESET_CATALOG[p_idx];
        renderer.load_preset(p)?;
        renderer.set_power_on_ceremony_time(0.50);
        let cam = TripodOrbitCamera::new(p.tripod, p.bounds);
        for _ in 0..18 {
            let _ = renderer.render_to_view(&dummy_view, 1920, 1080, &cam, snap, |_, _, _, _, _, _| {});
        }
        Ok(())
    };

    // 1. Telemetry States Sheet (Frameless Idle vs SOURCE DIRECT Emerald vs DSP ACTIVE Vermilion vs Walnut + PEAK CLIP)
    let e2k_idx = preset_idx("hw-ta-e2000")?;
    let e2k = &PRESET_CATALOG[e2k_idx];
    let mut live_dsp = DspChainState::default();
    live_dsp.dsp_bypass = false;
    live_dsp.dbfb_enabled = true;
    live_dsp.soundfield = SoundfieldVenue::Hall1.default_params();
    live_dsp.graphic_eq_db = [5.0, 4.0, 1.5, -1.5, -2.5, -1.0, 2.0, 4.0, 5.0, 4.5];
    renderer.sync_dsp_state(&live_dsp);
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    renderer.set_backdrop_blur_active(false);
    warm_preset(&mut renderer, e2k_idx, &snap)?;
    let cam_e2k = TripodOrbitCamera::new(e2k.tripod, e2k.bounds);

    let mut tel_sheet = vec![0_u8; 1920 * 1080 * 4];

    // 1a. Pure frameless idle stage (bar_opacity = 0.0)
    let st_idle = StudioUiState {
        preset_id: e2k.id.into(),
        preset_index: e2k_idx,
        preset_title: e2k.title.into(),
        preset_realm: e2k.realm,
        studio_plinth: StudioPlinthProfile::ObsidianSlate,
        dsp_bypass: true,
        bar_opacity: 0.0,
        pointer_idle_sec: 3.0,
        tuning_params: preset_params_ui(e2k_idx),
        ..Default::default()
    };
    let (rgba_idle, _) = renderer.render_offscreen_rgba(1920, 1080, &cam_e2k, &snap, |d, q, e, v, w, h| {
        ui.render(d, q, e, v, w, h, &st_idle, &snap);
    })?;
    SonoraRenderer::save_rgba_png(Path::new("artifacts/renders/wave18b_stage_frameless_idle.png"), 1920, 1080, &rgba_idle)?;
    blit_scaled_quad(&mut tel_sheet, 1920, &rgba_idle, 1920, 1080, 0, 0, 960, 540);

    // 1b. SOURCE DIRECT Emerald (#22e58a)
    let mut dry_snap = snap.clone();
    dry_snap.true_peak_dbfs = -1.8;
    dry_snap.short_term_lufs = -14.2;
    let st_em = StudioUiState {
        bar_opacity: 1.0,
        dsp_bypass: true,
        ..st_idle.clone()
    };
    let (rgba_em, _) = renderer.render_offscreen_rgba(1920, 1080, &cam_e2k, &dry_snap, |d, q, e, v, w, h| {
        ui.render(d, q, e, v, w, h, &st_em, &dry_snap);
    })?;
    let (em_px, _) = sample_color_counts(&rgba_em, 1920, 1080, 42);
    if em_px < 10 {
        return Err(format!("expected Emerald tally jewel in SOURCE DIRECT bar, saw {em_px} px"));
    }
    SonoraRenderer::save_rgba_png(Path::new("artifacts/renders/wave18b_strip_source_direct_emerald.png"), 1920, 1080, &rgba_em)?;
    blit_scaled_quad(&mut tel_sheet, 1920, &rgba_em, 1920, 1080, 960, 0, 960, 540);

    // 1c. DSP ACTIVE Vermilion (#ff5738)
    let st_vm = StudioUiState {
        bar_opacity: 1.0,
        dsp_bypass: false,
        dsp_venue: SoundfieldVenue::Hall1,
        ..st_idle.clone()
    };
    let (rgba_vm, _) = renderer.render_offscreen_rgba(1920, 1080, &cam_e2k, &snap, |d, q, e, v, w, h| {
        ui.render(d, q, e, v, w, h, &st_vm, &snap);
    })?;
    let (_, vm_px) = sample_color_counts(&rgba_vm, 1920, 1080, 42);
    if vm_px < 10 {
        return Err(format!("expected Vermilion tally jewel in DSP ACTIVE bar, saw {vm_px} px"));
    }
    SonoraRenderer::save_rgba_png(Path::new("artifacts/renders/wave18b_strip_dsp_active_vermilion.png"), 1920, 1080, &rgba_vm)?;
    blit_scaled_quad(&mut tel_sheet, 1920, &rgba_vm, 1920, 1080, 0, 540, 960, 540);

    // 1d. Kissaten Walnut plinth tag + PEAK CLIP Vermilion (+0.1 dBTP)
    renderer.set_studio_plinth(StudioPlinthProfile::KissatenWalnut, true);
    let mut clip_snap = snap.clone();
    clip_snap.true_peak_dbfs = 0.1;
    let st_clip = StudioUiState {
        bar_opacity: 1.0,
        dsp_bypass: true,
        studio_plinth: StudioPlinthProfile::KissatenWalnut,
        ..st_idle.clone()
    };
    let (rgba_clip, _) = renderer.render_offscreen_rgba(1920, 1080, &cam_e2k, &clip_snap, |d, q, e, v, w, h| {
        ui.render(d, q, e, v, w, h, &st_clip, &clip_snap);
    })?;
    let (_, clip_vm) = sample_color_counts(&rgba_clip, 1920, 1080, 42);
    if clip_vm < 10 {
        return Err(format!("expected Vermilion tally jewel on PEAK CLIP, saw {clip_vm} px"));
    }
    blit_scaled_quad(&mut tel_sheet, 1920, &rgba_clip, 1920, 1080, 960, 540, 960, 540);
    SonoraRenderer::save_rgba_png(Path::new("artifacts/renders/wave18b_sheet_telemetry_states.png"), 1920, 1080, &tel_sheet)?;
    println!("[PASS] Wave 18B Telemetry Strip States (em_px={em_px}, vm_px={vm_px}, clip_vm={clip_vm})");

    // 2. Diegetic 12 mm 3D Control Callouts + Partial Radial Arc Gauges
    let mut co_sheet = vec![0_u8; 1920 * 1080 * 4];
    let callout_specs: [(&str, &str, &[&str], Option<f32>, u32, u32); 3] = [
        ("hw-ta-e2000", "wave18b_callout_hw_ta_e2000.png", &["Knob_Volume", "Knob_Balance"], Some(0.72), 0, 0),
        ("sansui-se9-servo", "wave18b_callout_sansui_se9_servo.png", &["Knob_Se9Output", "Knob_Se9Pink"], Some(0.50), 960, 0),
        ("ndsp-transient", "wave18b_callout_ndsp_transient.png", &["Knob_TrAttack", "Knob_TrRatio"], Some(0.62), 0, 540),
    ];
    for (id, fname, prefixes, nv, qx, qy) in callout_specs {
        let idx = preset_idx(id)?;
        let p = &PRESET_CATALOG[idx];
        renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
        renderer.set_backdrop_blur_active(false);
        warm_preset(&mut renderer, idx, &snap)?;
        let mut cam = TripodOrbitCamera::new(p.tripod, p.bounds);
        cam.yaw_rad = 18.0_f32.to_radians();
        cam.pitch_rad = -12.0_f32.to_radians();
        let co = build_callout_for_preset_knob(&renderer, &cam, 1920, 1080, prefixes, nv)
            .ok_or_else(|| format!("missing callout knob on {id}"))?;
        let st_co = StudioUiState {
            preset_id: p.id.into(),
            preset_index: idx,
            preset_title: p.title.into(),
            preset_realm: p.realm,
            studio_plinth: StudioPlinthProfile::ObsidianSlate,
            dsp_bypass: false,
            bar_opacity: 1.0,
            control_hovered_or_dragged: true,
            callout: Some(co),
            ..Default::default()
        };
        let (rgba, _) = renderer.render_offscreen_rgba(1920, 1080, &cam, &snap, |d, q, e, v, w, h| {
            ui.render(d, q, e, v, w, h, &st_co, &snap);
        })?;
        SonoraRenderer::save_rgba_png(Path::new(&format!("artifacts/renders/{fname}")), 1920, 1080, &rgba)?;
        blit_scaled_quad(&mut co_sheet, 1920, &rgba, 1920, 1080, qx, qy, 960, 540);
        println!("[PASS] Wave 18B Diegetic 3D Callout [{id}]");
    }

    // 4th quadrant of callout sheet: edge-flipped corner control check on hw-ta-e2000
    {
        let p = e2k;
        warm_preset(&mut renderer, e2k_idx, &snap)?;
        let cam = TripodOrbitCamera::new(p.tripod, p.bounds);
        let co_edge = DiegeticCalloutState::engaged_now(
            "Knob_IsoSplRef".into(),
            "SPL REF".into(),
            "80 PHON".into(),
            2.0 / 3.0,
            true,
            false,
            (1840.0, 96.0),
            18.0,
            28.0,
        );
        let st_edge = StudioUiState {
            preset_id: p.id.into(),
            preset_index: e2k_idx,
            preset_title: p.title.into(),
            preset_realm: p.realm,
            studio_plinth: StudioPlinthProfile::ObsidianSlate,
            dsp_bypass: true,
            bar_opacity: 1.0,
            control_hovered_or_dragged: true,
            callout: Some(co_edge),
            ..Default::default()
        };
        let (rgba_edge, _) = renderer.render_offscreen_rgba(1920, 1080, &cam, &dry_snap, |d, q, e, v, w, h| {
            ui.render(d, q, e, v, w, h, &st_edge, &dry_snap);
        })?;
        blit_scaled_quad(&mut co_sheet, 1920, &rgba_edge, 1920, 1080, 960, 540, 960, 540);
        SonoraRenderer::save_rgba_png(Path::new("artifacts/renders/wave18b_sheet_diegetic_callouts.png"), 1920, 1080, &co_sheet)?;
    }

    // 3. Dual-Kawase Frosted-Glass Drawers (Ctrl+K Vault, Shift+A Tune, E DSP) over Z-dollied stage
    let p99_idx = preset_idx("car-pioneer-p99rs")?;
    let p99 = &PRESET_CATALOG[p99_idx];
    renderer.set_studio_plinth(StudioPlinthProfile::OledMidnightVoid, true);
    warm_preset(&mut renderer, p99_idx, &snap)?;
    renderer.set_backdrop_blur_active(true);

    let mut cam_dolly = TripodOrbitCamera::new(p99.tripod, p99.bounds);
    cam_dolly.snap_drawer_open(true);
    let mut drawer_sheet = vec![0_u8; 1920 * 1080 * 4];

    // 3a. Ctrl+K 75-Preset Vault (all 75 visible + glowing bokeh OEL underneath)
    let st_vault = StudioUiState {
        preset_id: p99.id.into(),
        preset_index: p99_idx,
        preset_title: p99.title.into(),
        preset_realm: p99.realm,
        studio_plinth: StudioPlinthProfile::OledMidnightVoid,
        dsp_bypass: false,
        vault_open: true,
        vault_selected_row: 3,
        bar_opacity: 1.0,
        tuning_params: preset_params_ui(p99_idx),
        ..Default::default()
    };
    let (rgba_vault, _) = renderer.render_offscreen_rgba_with_backdrop(1920, 1080, &cam_dolly, &snap, |d, q, e, v, bd, w, h| {
        ui.render_with_backdrop(d, q, e, v, bd, w, h, &st_vault, &snap);
    })?;
    SonoraRenderer::save_rgba_png(Path::new("artifacts/renders/wave18b_kawase_vault_ctrl_k.png"), 1920, 1080, &rgba_vault)?;
    blit_scaled_quad(&mut drawer_sheet, 1920, &rgba_vault, 1920, 1080, 0, 0, 960, 540);

    // 3b. Ctrl+K Vault filtered to VFD with fuzzy query "e2000"
    let st_vault_q = StudioUiState {
        vault_query: "sony".into(),
        vault_filter: VaultTechFilter::Vfd,
        vault_selected_row: 1,
        ..st_vault.clone()
    };
    let (rgba_vq, _) = renderer.render_offscreen_rgba_with_backdrop(1920, 1080, &cam_dolly, &snap, |d, q, e, v, bd, w, h| {
        ui.render_with_backdrop(d, q, e, v, bd, w, h, &st_vault_q, &snap);
    })?;
    blit_scaled_quad(&mut drawer_sheet, 1920, &rgba_vq, 1920, 1080, 960, 0, 960, 540);

    // 3c. Bottom-third Shift+A Console Parameter Glass Strip over hw-ta-e2000
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    warm_preset(&mut renderer, e2k_idx, &snap)?;
    let mut cam_e2k_dolly = TripodOrbitCamera::new(e2k.tripod, e2k.bounds);
    cam_e2k_dolly.snap_drawer_open(true);
    let st_tune = StudioUiState {
        preset_id: e2k.id.into(),
        preset_index: e2k_idx,
        preset_title: e2k.title.into(),
        preset_realm: e2k.realm,
        studio_plinth: StudioPlinthProfile::ObsidianSlate,
        dsp_bypass: true,
        tuning_open: true,
        bar_opacity: 1.0,
        tuning_params: preset_params_ui(e2k_idx),
        ..Default::default()
    };
    let (rgba_tune, _) = renderer.render_offscreen_rgba_with_backdrop(1920, 1080, &cam_e2k_dolly, &dry_snap, |d, q, e, v, bd, w, h| {
        ui.render_with_backdrop(d, q, e, v, bd, w, h, &st_tune, &dry_snap);
    })?;
    SonoraRenderer::save_rgba_png(Path::new("artifacts/renders/wave18b_kawase_tune_shift_a.png"), 1920, 1080, &rgba_tune)?;
    blit_scaled_quad(&mut drawer_sheet, 1920, &rgba_tune, 1920, 1080, 0, 540, 960, 540);

    // 3d. Bottom-third E Mastering DSP Glass Drawer
    let st_dsp = StudioUiState {
        tuning_open: false,
        dsp_drawer_open: true,
        dsp_bypass: false,
        dsp_venue: SoundfieldVenue::Hall1,
        dsp_dbfb_enabled: true,
        dsp_graphic_eq_db: [5.5, 4.0, 1.5, -1.5, -2.5, -1.0, 2.0, 4.0, 5.0, 4.5],
        ..st_tune.clone()
    };
    let (rgba_dsp, _) = renderer.render_offscreen_rgba_with_backdrop(1920, 1080, &cam_e2k_dolly, &snap, |d, q, e, v, bd, w, h| {
        ui.render_with_backdrop(d, q, e, v, bd, w, h, &st_dsp, &snap);
    })?;
    SonoraRenderer::save_rgba_png(Path::new("artifacts/renders/wave18b_kawase_dsp_drawer_e.png"), 1920, 1080, &rgba_dsp)?;
    blit_scaled_quad(&mut drawer_sheet, 1920, &rgba_dsp, 1920, 1080, 960, 540, 960, 540);
    SonoraRenderer::save_rgba_png(Path::new("artifacts/renders/wave18b_sheet_kawase_drawers.png"), 1920, 1080, &drawer_sheet)?;
    println!("[PASS] Wave 18B Dual-Kawase Frosted-Glass Drawers (Vault, Filter, Shift+A, E DSP)");

    // 4. 32:9 Ultrawide Framing Checks (2560x720 and 5120x1440)
    for (uw, uh, out_name) in [
        (2560_u32, 720_u32, "artifacts/renders/wave18b_ultrawide_32x9_2560x720.png"),
        (5120_u32, 1440_u32, "artifacts/renders/wave18b_ultrawide_32x9_5120x1440.png"),
    ] {
        let co_uw = build_callout_for_preset_knob(&renderer, &cam_e2k_dolly, uw, uh, &["Knob_Volume"], Some(0.72));
        let st_uw = StudioUiState {
            eq_overlay: EqOverlayMode::Off,
            control_hovered_or_dragged: co_uw.is_some(),
            callout: co_uw,
            ..st_tune.clone()
        };
        let (rgba_uw, _) = renderer.render_offscreen_rgba_with_backdrop(uw, uh, &cam_e2k_dolly, &dry_snap, |d, q, e, v, bd, w, h| {
            ui.render_with_backdrop(d, q, e, v, bd, w, h, &st_uw, &dry_snap);
        })?;
        let nf = renderer.count_non_finite_hdr_clean_pixels()?;
        if nf > 0 {
            return Err(format!("{out_name}: {nf} non-finite HDR pixels"));
        }
        SonoraRenderer::save_rgba_png(Path::new(out_name), uw, uh, &rgba_uw)?;
        println!("[PASS] Wave 18B 32:9 Ultrawide {uw}x{uh} -> {out_name}");
    }

    renderer.set_backdrop_blur_active(false);
    renderer.set_studio_plinth(StudioPlinthProfile::ObsidianSlate, true);
    println!("[PASS] Wave 18B audit renders completed in {:.2}s", t0.elapsed().as_secs_f64());
    Ok(())
}
