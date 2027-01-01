use std::path::Path;
use std::time::Instant;

use sonora_audio::AudioAnalyzer;
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, PresentationMode, TestSignalMode, TripodOrbitCamera,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{
    FrameTelemetry, QualityProfile, SonoraRenderer, MAX_PRESET_VRAM_BYTES,
    MAX_RESIDENT_VRAM_BYTES,
};
use sonora_ui::{dock_faceplate_offset_px, StudioUiOverlay, StudioUiState};

use crate::common::{copy_crop_1to1, max_snapshot_silence_residue, SAMPLE_RATE};

pub use super::bespoke_audit_specs::{BespokeAuditSpec, SilentAuditCheck, BESPOKE_AUDIT_SPECS};

pub(super) fn pump_audit_audio(
    renderer: &mut SonoraRenderer,
    dummy_view: &wgpu::TextureView,
    w: u32,
    h: u32,
    cam: &TripodOrbitCamera,
    rng_seed: u32,
    silent_case: bool,
) -> AudioFrameSnapshot {
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut stereo_buf = vec![[0.0_f32; 2]; 800];
    let silence_buf = vec![[0.0_f32; 2]; 800];
    let mut snap = rx.read().clone();
    let freqs: [f32; 16] = [
        31.5, 50.0, 80.0, 125.0, 200.0, 315.0, 500.0, 800.0, 1250.0, 2000.0, 3150.0, 5000.0,
        8000.0, 10000.0, 12500.0, 16000.0,
    ];
    let (mut phase_idx, mut rng_state, mut lp_l, mut lp_r) = (0usize, rng_seed, 0.0_f32, 0.0_f32);
    let tau = std::f32::consts::TAU;

    for frame_i in 0..34usize {
        let env = if frame_i < 16 { 0.94_f32 } else if frame_i < 24 { 0.72 } else { 0.58 };
        for f in &mut stereo_buf {
            let t = phase_idx as f32 / SAMPLE_RATE as f32;
            rng_state = rng_state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            let n_raw = ((rng_state >> 8) as f32 / 16_777_216.0) * 2.0 - 1.0;
            lp_l += 0.14 * (n_raw - lp_l);
            lp_r += 0.14 * (-n_raw * 0.90 - lp_r);
            let (mut l, mut r) = (lp_l * 0.06, lp_r * 0.06);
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

fn verify_silent_cutout_pixels(
    spec: &BespokeAuditSpec,
    rgba_silent: &[u8],
    w: u32,
    h: u32,
    cutout_rect: [f32; 4],
) -> Result<usize, String> {
    let (vw, vh) = (cutout_rect[2].round() as u32, cutout_rect[3].round() as u32);
    let (vx0, vy0, ws) = (cutout_rect[0].round() as usize, cutout_rect[1].round() as usize, w as usize);
    let mut bad = 0usize;

    match spec.silent_check {
        SilentAuditCheck::SnapshotOnly => return Ok(0),
        SilentAuditCheck::StrD2020Vfd => {
            let gv = sonora_render::displays::vfd_str_d2020::VfdStrD2020Geometry::compute(vw, vh, false);
            for rect in [gv.m0_left_rect, gv.m0_right_rect] {
                let x0 = (vx0 + rect[0].round() as usize + 1).min(ws);
                let x1 = (vx0 + (rect[0] + rect[2]).round() as usize).saturating_sub(1).min(ws);
                let y0 = (vy0 + rect[1].round() as usize + 1).min(h as usize);
                let y1 = (vy0 + (rect[1] + rect[3]).round() as usize).saturating_sub(1).min(h as usize);
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (r > 180 && g > 115 && b < 110)
                            || (r > 210 && g > 185)
                            || (g > 155 && b > 145 && g > r.saturating_add(40))
                            || (r > 185 && g < 110 && b < 95)
                        {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::TaE1000Vfd => {
            let gv = sonora_render::displays::vfd_ta_e1000::VfdTaE1000Geometry::compute(vw, vh, false);
            for rect in [gv.z1_rect, gv.z2_rect, gv.z3_rect] {
                let x0 = (vx0 + rect[0].round() as usize + 1).min(ws);
                let x1 = (vx0 + (rect[0] + rect[2]).round() as usize).saturating_sub(1).min(ws);
                let y0 = (vy0 + rect[1].round() as usize + 1).min(h as usize);
                let y1 = (vy0 + (rect[1] + rect[3]).round() as usize).saturating_sub(1).min(h as usize);
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (r > 180 && g > 115 && b < 110)
                            || (r > 210 && g > 185)
                            || (g > 155 && b > 145 && g > r.saturating_add(40))
                            || (r > 185 && g < 110 && b < 95)
                        {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::TaE2000Vfd => {
            let (gy0, gy1) = ((vy0 + vh as usize / 6).min(h as usize), (vy0 + vh as usize * 5 / 6).min(h as usize));
            let (gx0, gx1) = ((vx0 + vw as usize / 8).min(ws), (vx0 + vw as usize * 7 / 8).min(ws));
            for y in gy0..gy1 {
                for x in gx0..gx1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if g > 165 && b > 140 && g > r.saturating_add(55) { bad += 1; }
                }
            }
        }
        SilentAuditCheck::TaE9000Vfd => {
            let gv = sonora_render::displays::vfd_ta_e9000::VfdTaE9000Geometry::compute(vw, vh, false);
            let regions = [
                (gv.plot_x0, gv.plot_y0, gv.plot_w, gv.plot_h),
                (gv.spk_x0, gv.spk_y0, gv.spk_w, gv.spk_h),
            ];
            for (rx, ry, rw, rh) in regions {
                let x0 = (vx0 + rx.round() as usize + 1).min(ws);
                let x1 = (vx0 + (rx + rw).round() as usize).saturating_sub(1).min(ws);
                let y0 = (vy0 + ry.round() as usize + 1).min(h as usize);
                let y1 = (vy0 + (ry + rh).round() as usize).saturating_sub(1).min(h as usize);
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (r > 180 && g > 115 && b < 110)
                            || (r > 210 && g > 185)
                            || (g > 155 && b > 145 && g > r.saturating_add(40))
                            || (r > 185 && g < 110 && b < 95)
                        {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::Seq333Vfd => {
            let gv = sonora_render::displays::vfd_seq_333::VfdSeq333Geometry::compute(vw, vh, false);
            let (gy0, gy1) = (vy0 + gv.grid_y0 as usize + 1, (vy0 + gv.grid_y0 as usize + gv.grid_h as usize).saturating_sub(1).min(h as usize));
            for &(gx_rel, gw_rel) in &[(gv.left_grid_x0, gv.left_grid_w), (gv.right_grid_x0, gv.right_grid_w)] {
                let (x0, x1) = (vx0 + gx_rel as usize, (vx0 + gx_rel as usize + gw_rel as usize).min(ws));
                for y in gy0..gy1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (g > 140 && b > 140 && g > r.saturating_add(30)) || (r > 200 && g > 215 && b > 220) { bad += 1; }
                    }
                }
            }
        }
        SilentAuditCheck::Seq411Vfd => {
            let gv = sonora_render::displays::vfd_seq_411::VfdSeq411Geometry::compute(vw, vh, false);
            let (gy0, gy1) = (
                (vy0 + gv.grid_y0 as usize + 1).min(h as usize),
                (vy0 + gv.grid_y0 as usize + gv.grid_h as usize).saturating_sub(1).min(h as usize),
            );
            let (gx0, gx1) = (
                (vx0 + gv.grid_x0 as usize + 1).min(ws),
                (vx0 + gv.grid_x0 as usize + gv.grid_w as usize).saturating_sub(1).min(ws),
            );
            for y in gy0..gy1 {
                for x in gx0..gx1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if (g > 145 && b > 125 && g > r.saturating_add(32))
                        || (r > 135 && r > g.saturating_add(32) && r > b.saturating_add(40))
                        || (r > 205 && g > 215 && b > 215)
                    {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::Seq711Vfd => {
            let gv = sonora_render::displays::vfd_seq_711::VfdSeq711Geometry::compute(vw, vh, false);
            let (gy0, gy1) = (vy0 + gv.grid_y0 as usize, (vy0 + gv.grid_y0 as usize + gv.grid_h as usize).min(h as usize));
            for &(gx_rel, gw_rel) in &[(gv.left_grid_x0, gv.left_grid_w), (gv.right_grid_x0, gv.right_grid_w)] {
                let (x0, x1) = (vx0 + gx_rel as usize, (vx0 + gx_rel as usize + gw_rel as usize).min(ws));
                for y in gy0..gy1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (g > 140 && b > 150 && g > r.saturating_add(30)) || (r > 200 && g > 215 && b > 225) { bad += 1; }
                    }
                }
            }
        }
        SilentAuditCheck::Sh8066Vfd => {
            let gv = sonora_render::displays::vfd_sh_8066::VfdSh8066Geometry::compute(vw, vh, false);
            let (gy0, gy1) = (vy0 + gv.grid_y0 as usize, (vy0 + gv.grid_y0 as usize + gv.grid_h as usize).min(h as usize));
            for &(gx_rel, gw_rel) in &[(gv.grid_x0, gv.grid_w), (gv.full_x0, gv.full_w)] {
                let (x0, x1) = (vx0 + gx_rel as usize, (vx0 + gx_rel as usize + gw_rel as usize).min(ws));
                for y in gy0..gy1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if g > 140 && b > 125 && g > r.saturating_add(45) { bad += 1; }
                    }
                }
            }
        }
        SilentAuditCheck::Se9Vfd => {
            let gv = sonora_render::displays::vfd_se_9::VfdSe9Geometry::compute(vw, vh, false);
            let (gy0, gy1) = (vy0 + gv.grid_y0 as usize, (vy0 + gv.grid_y0 as usize + gv.grid_h as usize).min(h as usize));
            for &(gx_rel, gw_rel) in &[(gv.grid_x0, gv.grid_w), (gv.level_x0, gv.level_w)] {
                let (x0, x1) = (vx0 + gx_rel as usize, (vx0 + gx_rel as usize + gw_rel as usize).min(ws));
                for y in gy0..gy1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (b > 145 && g > 130 && b > r.saturating_add(45)) || (r > 220 && g > 235 && b > 240) { bad += 1; }
                    }
                }
            }
        }
        SilentAuditCheck::Dn60Led => {
            let gl = sonora_render::displays::led_klark_dn60::LedKlarkDn60Geometry::compute(vw, vh, false);
            let (gy0, gy1) = (vy0 + gl.grid_y0 as usize, (vy0 + gl.grid_y0 as usize + gl.grid_h as usize).min(h as usize));
            for &(gx_rel, gw_rel) in &[(gl.grid_x0, gl.grid_w), (gl.overall_x0, gl.overall_w)] {
                let (x0, x1) = (vx0 + gx_rel as usize, (vx0 + gx_rel as usize + gw_rel as usize).min(ws));
                for y in gy0..gy1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if r > 120 && r > g.saturating_add(45) && r > b.saturating_add(45) { bad += 1; }
                    }
                }
            }
        }
        SilentAuditCheck::P99RsOel => {
            let go = sonora_render::displays::oel_pioneer_p99rs::OelPioneerP99RsGeometry::compute(vw, vh, false);
            let (gy0, gy1) = (vy0 + go.plot_y0 as usize + 1, (vy0 + go.plot_y0 as usize + go.plot_h as usize - 1).min(h as usize));
            let (gx0, gx1) = (vx0 + go.plot_x0 as usize, (vx0 + go.plot_x0 as usize + go.plot_w as usize).min(ws));
            for y in gy0..gy1 {
                for x in gx0..gx1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if (r > 175 && g > 185 && b > 195) || (b > 170 && b > r.saturating_add(40) && g > 110) { bad += 1; }
                }
            }
        }
        SilentAuditCheck::SonyXrC900Vfd => {
            let gv = sonora_render::displays::vfd_sony_xrc900::VfdSonyXrC900Geometry::compute(vw, vh, false);
            let (gy0, gy1) = ((vy0 + gv.plot_y0.round() as usize + 1).min(h as usize), (vy0 + (gv.plot_y0 + gv.plot_h).round() as usize).saturating_sub(1).min(h as usize));
            let (gx0, gx1) = ((vx0 + gv.plot_x0.round() as usize).min(ws), (vx0 + (gv.plot_x0 + gv.plot_w).round() as usize).min(ws));
            let eq0_y = vy0 + (gv.plot_y0 + gv.plot_h * 0.5).round() as usize;
            for y in gy0..gy1 {
                if y.abs_diff(eq0_y) <= 4 { continue; }
                for x in gx0..gx1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if (g > 150 && b > 155 && g > r.saturating_add(45)) || (r > 180 && g > 100 && b < 90) || (r > 190 && g < 110 && b < 110) { bad += 1; }
                }
            }
        }
        SilentAuditCheck::Cda9887BioLite => {
            let gs = sonora_render::displays::biolite_alpine_cda9887::BioliteAlpineCda9887Geometry::compute(vw, vh, false);
            let (gy0, gy1) = (vy0 + gs.plot_y0 as usize + 1, (vy0 + gs.plot_y0 as usize + gs.plot_h as usize - 1).min(h as usize));
            let (gx0, gx1) = (vx0 + gs.rta_x0_mode0 as usize, (vx0 + gs.rta_x0_mode0 as usize + gs.rta_w_mode0 as usize).min(ws));
            for y in gy0..gy1 {
                for x in gx0..gx1 {
                    let off = (y * ws + x) * 4;
                    if rgba_silent[off] > 185 && rgba_silent[off + 1] > 198 && rgba_silent[off + 2] > 208 { bad += 1; }
                }
            }
            let (cab_x0, cab_w) = (vx0 as f32 + gs.cabin_x0 as f32, gs.cabin_w as f32);
            let (cab_cx, cab_cy) = (cab_x0 + cab_w * 0.5, vy0 as f32 + gs.plot_y0 as f32 + gs.plot_h as f32 * 0.49);
            let cw_car = (cab_w * 0.58).min(gs.plot_h as f32 * 0.64);
            let ch_car = (gs.plot_h as f32 * 0.80).min(cab_w * 0.82);
            let (listen_x, listen_y) = (cab_cx - cw_car * 0.20, cab_cy - ch_car * 0.08);
            for y in gy0..gy1 {
                for x in (cab_x0.round() as usize)..((cab_x0 + cab_w).round() as usize).min(ws) {
                    if ((x as f32 - listen_x).abs() < cw_car * 0.11) && ((y as f32 - listen_y).abs() < cw_car * 0.11) { continue; }
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if g > 140 && g > r.saturating_add(55) && g > b.saturating_add(25) { bad += 1; }
                }
            }
        }
        SilentAuditCheck::KenwoodKdcFl => {
            let gk = sonora_render::displays::vfd_kenwood_kdc::VfdKenwoodKdcGeometry::compute(vw, vh, false);
            for (rx, ry, rw, rh) in [(gk.sub_x0, gk.sub_y0, gk.sub_w, gk.sub_h), (gk.plot_x0, gk.plot_y0, gk.plot_w, gk.plot_h)] {
                let (x0, x1) = ((vx0 + rx.round() as usize + 1).min(ws), (vx0 + (rx + rw).round() as usize).saturating_sub(1).min(ws));
                let (y0, y1) = ((vy0 + ry.round() as usize + 1).min(h as usize), (vy0 + (ry + rh).round() as usize).saturating_sub(1).min(h as usize));
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (g > 150 && b > 165 && g > r.saturating_add(45)) || (g > 165 && g > r.saturating_add(55))
                            || (r > 185 && g > 130 && b < 100) || (r > 190 && g < 110 && b < 110) { bad += 1; }
                    }
                }
            }
        }
    }

    if bad > 0 {
        return Err(format!("{} silent audit: found {bad} lit display pixels (expected 0)", spec.preset_id));
    }
    Ok(bad)
}

#[allow(clippy::too_many_arguments)]
pub(super) fn render_bespoke_case(
    renderer: &mut SonoraRenderer,
    ui: &mut StudioUiOverlay,
    spec: &BespokeAuditSpec,
    preset_idx: usize,
    w: u32, h: u32, dpi: f32,
    mode: PresentationMode,
    show_dock: bool, tune_open: bool, silent_case: bool,
) -> Result<(Vec<u8>, FrameTelemetry, [f32; 4], [f32; 4], (u32, u32)), String> {
    let preset = &PRESET_CATALOG[preset_idx];
    let eff_mode = preset.effective_presentation_mode(mode);
    let cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
    let (warm_w, warm_h) = (w.min(640), h.min(360));
    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("audit_bespoke_warmup_target"),
        size: wgpu::Extent3d { width: warm_w, height: warm_h, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(), usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let dummy_view = dummy_tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.unload_preset();
    renderer.presentation_mode = eff_mode;
    let bar_op = if show_dock { 1.0 } else { 0.0 };
    let top_inset = dock_faceplate_offset_px(dpi, bar_op);
    renderer.top_bar_inset_px = top_inset;
    renderer.input_gain_norm = sonora_ui::db_to_gain_norm(0.0);
    renderer.hovered_fp_knob = -1;
    renderer.hovered_fp_btn = -1;
    renderer.set_backdrop_blur_active(show_dock || tune_open);
    renderer.load_preset(preset)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        for &(k, v) in spec.audit_params { fp.configure_audit_param(k, v); }
    }

    let snap = pump_audit_audio(renderer, &dummy_view, warm_w, warm_h, &cam, spec.rng_seed, silent_case);
    if silent_case {
        let max_res = max_snapshot_silence_residue(&snap);
        if max_res >= 1.0e-4 {
            return Err(format!("{} silent audit: snapshot residue {max_res:.3e} >= 1e-4", spec.preset_id));
        }
    }

    let ui_state = StudioUiState {
        preset_id: preset.id.into(), preset_index: preset_idx, preset_title: preset.title.into(),
        preset_realm: preset.realm, presentation_mode: eff_mode,
        has_physical_faceplate: preset.has_physical_faceplate,
        has_bespoke_faceplate: preset.has_bespoke_faceplate,
        top_bar_pinned: show_dock, dpi_scale: dpi,
        audio_device_label: "System Audio (Windows Default Output)".into(),
        audio_sources: vec!["System Audio (Windows Default Output)".to_string(), "[Loopback] Speakers (Realtek Audio)".to_string()],
        audio_active_source_idx: 0,
        audio_live_dbfs: if silent_case { -120.0 } else { snap.true_peak_dbfs.clamp(-96.0, 6.0) },
        audio_live_level_01: if silent_case { 0.0 } else { ((snap.true_peak_dbfs + 60.0) / 60.0).clamp(0.0, 1.0) },
        audio_stream_active: !silent_case,
        test_signal_mode: if silent_case { TestSignalMode::Off } else { TestSignalMode::MusicPulse },
        input_gain_db: 0.0, bar_opacity: bar_op, tuning_open: tune_open,
        tuning_params: spec.mock_params.iter().map(|(l, v, n)| (l.to_string(), v.to_string(), *n)).collect(),
        dsp_bypass: true,
        ..StudioUiState::default()
    };

    let (rgba, tel) = renderer.render_offscreen_rgba_with_backdrop(
        w, h, &cam, &snap,
        |dev, queue, enc, target, backdrop, tw, th| {
            if show_dock || tune_open {
                ui.render_with_backdrop(dev, queue, enc, target, backdrop, tw, th, &ui_state, &snap);
            }
        },
    )?;

    let (deck_rect, cutout_rect, silk_dims) = renderer
        .active_faceplate
        .as_ref()
        .map(|fp| (fp.deck_rect(w, h, top_inset, eff_mode), fp.display_cutout_rect(w, h, top_inset), fp.silk_dimensions()))
        .unwrap_or(([0.0; 4], [0.0; 4], (0, 0)));
    Ok((rgba, tel, deck_rect, cutout_rect, silk_dims))
}

pub fn render_bespoke_unit_audit_with_renderer(
    renderer: &mut SonoraRenderer,
    ui: &mut StudioUiOverlay,
    spec: &BespokeAuditSpec,
) -> Result<(), String> {
    let t0 = Instant::now();
    let out_dir = Path::new(spec.out_dir);
    std::fs::create_dir_all(out_dir).map_err(|e| format!("create_dir_all {}: {e}", out_dir.display()))?;
    let preset_idx = PRESET_CATALOG.iter().position(|p| p.id == spec.preset_id)
        .ok_or_else(|| format!("missing {} in PRESET_CATALOG", spec.preset_id))?;

    let (rgba_5k, tel_5k, deck_5k, disp_5k, silk_5k) = render_bespoke_case(
        renderer, ui, spec, preset_idx, 5120, 1440, 1.0, PresentationMode::FrontFaceplate2D, true, false, false,
    )?;
    let exp_silk = (deck_5k[2].round() as u32, deck_5k[3].round() as u32);
    if silk_5k != exp_silk {
        return Err(format!("{} 5K silkscreen mismatch: got {silk_5k:?}, expected {exp_silk:?}", spec.preset_id));
    }
    if tel_5k.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!("{} 5K resident VRAM {} > {}", spec.preset_id, tel_5k.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_5k), 5120, 1440, &rgba_5k)?;

    let (crop_w, crop_h) = (1000u32, 560u32);
    let hdr_x = (deck_5k[0].round() as i32).clamp(0, (5120 - crop_w) as i32) as u32;
    let hdr_y = (deck_5k[1].round() as i32).clamp(0, (1440 - crop_h) as i32) as u32;
    let mut crop_hdr = vec![0u8; (crop_w * crop_h * 4) as usize];
    copy_crop_1to1(&rgba_5k, 5120, 1440, hdr_x, hdr_y, crop_w, crop_h, &mut crop_hdr, crop_w, crop_h, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_crop_header), crop_w, crop_h, &crop_hdr)?;

    let disp_x = ((disp_5k[0] + disp_5k[2] * 0.5 - crop_w as f32 * 0.5).round() as i32).clamp(0, (5120 - crop_w) as i32) as u32;
    let disp_y = ((disp_5k[1] + disp_5k[3] * 0.5 - crop_h as f32 * 0.5).round() as i32).clamp(0, (1440 - crop_h) as i32) as u32;
    let mut crop_disp = vec![0u8; (crop_w * crop_h * 4) as usize];
    copy_crop_1to1(&rgba_5k, 5120, 1440, disp_x, disp_y, crop_w, crop_h, &mut crop_disp, crop_w, crop_h, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_crop_display), crop_w, crop_h, &crop_disp)?;

    let (rgba_1080, _, _, _, _) = render_bespoke_case(
        renderer, ui, spec, preset_idx, 1920, 1080, 1.0, PresentationMode::FrontFaceplate2D, true, true, false,
    )?;
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_1080_tune), 1920, 1080, &rgba_1080)?;

    let (rgba_bare, tel_bare, _, _, silk_bare) = render_bespoke_case(
        renderer, ui, spec, preset_idx, 5120, 1440, 1.0, PresentationMode::BareSpectrum, true, false, false,
    )?;
    if tel_bare.resident_vram_bytes > MAX_RESIDENT_VRAM_BYTES {
        return Err(format!("{} 5K bare resident VRAM {} > {}", spec.preset_id, tel_bare.resident_vram_bytes, MAX_RESIDENT_VRAM_BYTES));
    }
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_bare_5k), 5120, 1440, &rgba_bare)?;

    let (rgba_silent, _, _, disp_silent, _) = render_bespoke_case(
        renderer, ui, spec, preset_idx, 1920, 1080, 1.0, PresentationMode::FrontFaceplate2D, true, false, true,
    )?;
    let silent_px = verify_silent_cutout_pixels(spec, &rgba_silent, 1920, 1080, disp_silent)?;
    SonoraRenderer::save_rgba_png(&out_dir.join(spec.file_silent_1080), 1920, 1080, &rgba_silent)?;

    println!(
        "[PASS] {} ({}) | 5K silk={silk_5k:?} bare_silk={silk_bare:?} active_vram={:.2}/{:.1}MB total_vram={:.1}/{:.1}MB silent_px={silent_px} ({:.2}s)",
        spec.label, spec.preset_id,
        renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0),
        MAX_PRESET_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        tel_5k.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
        t0.elapsed().as_secs_f64(),
    );
    Ok(())
}

pub(super) fn new_audit_renderer() -> Result<(SonoraRenderer, StudioUiOverlay), String> {
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    renderer.set_quality(QualityProfile::NominalDesktop);
    renderer.fixed_dt_override = Some(1.0 / 60.0);
    let ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());
    Ok((renderer, ui))
}

pub(super) fn run_single_spec(preset_id: &str) -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS.iter().find(|s| s.preset_id == preset_id)
        .ok_or_else(|| format!("missing BespokeAuditSpec for {preset_id}"))?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)
}

pub fn render_all_bespoke_units_audit() -> Result<(), String> {
    let t0 = Instant::now();
    let (mut renderer, mut ui) = new_audit_renderer()?;
    if renderer.device.limits().max_texture_dimension_2d < 8192 {
        return Err("device max_texture_dimension_2d < 8192".into());
    }
    for spec in BESPOKE_AUDIT_SPECS {
        render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    }
    println!("[PASS] All {} bespoke 2.5D hardware unit 5K audits completed in {:.2}s", BESPOKE_AUDIT_SPECS.len(), t0.elapsed().as_secs_f64());
    Ok(())
}

pub(super) fn render_kenwood_kdc_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS.iter().find(|s| s.preset_id == "car-kenwood-kdc")
        .ok_or_else(|| "missing BespokeAuditSpec for car-kenwood-kdc".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG.iter().position(|p| p.id == "car-kenwood-kdc")
        .ok_or_else(|| "missing car-kenwood-kdc in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);
    let variants: [(&str, &[(&str, f32)]); 4] = [
        ("07_kdc_mode1_g_analyzer.png", &[("disp_mode", 1.0), ("bms_boost_step", 1.0)]),
        ("08_kdc_mode2_prism_skyline.png", &[("disp_mode", 2.0), ("srs_wow_mode", 1.0)]),
        ("09_kdc_mode3_sys_qex_es_xover.png", &[("disp_mode", 3.0), ("sys_q_preset", 4.0), ("srs_wow_mode", 2.0), ("bms_boost_step", 2.0), ("es_xover_mode", 1.0)]),
        ("10_kdc_emerald_illum.png", &[("disp_mode", 0.0), ("illum_mode", 1.0), ("sys_q_preset", 1.0), ("srs_wow_mode", 1.0), ("att_active", 1.0)]),
    ];
    for (fname, params) in variants {
        let mut s_copy = *spec;
        s_copy.audit_params = params;
        let (rgba, _, _, _, _) = render_bespoke_case(&mut renderer, &mut ui, &s_copy, preset_idx, 1920, 1080, 1.0, PresentationMode::FrontFaceplate2D, true, false, false)?;
        SonoraRenderer::save_rgba_png(&out_dir.join(fname), 1920, 1080, &rgba)?;
        println!("[PASS] Showcase render {}/{fname}", spec.out_dir);
    }
    Ok(())
}

pub(super) fn render_ta_e9000_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS.iter().find(|s| s.preset_id == "hw-ta-e9000")
        .ok_or_else(|| "missing BespokeAuditSpec for hw-ta-e9000".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG.iter().position(|p| p.id == "hw-ta-e9000")
        .ok_or_else(|| "missing hw-ta-e9000 in PRESET_CATALOG".to_string())?;
    let e2_p = PRESET_CATALOG.iter().find(|p| p.id == "hw-ta-e2000")
        .ok_or_else(|| "missing hw-ta-e2000 in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    // Extra 5K 1:1 crop of right-hand model silkscreen + MASTER VOLUME knob with ruby-orange LED dot.
    let (rgba_5k, _, deck_5k, _, _) = render_bespoke_case(&mut renderer, &mut ui, spec, preset_idx, 5120, 1440, 1.0, PresentationMode::FrontFaceplate2D, true, false, false)?;
    let (cw, ch) = (1100u32, 820u32);
    let rx = ((deck_5k[0] + deck_5k[2] - cw as f32).round() as i32).clamp(0, (5120 - cw) as i32) as u32;
    let ry = (deck_5k[1].round() as i32).clamp(0, (1440 - ch) as i32) as u32;
    let mut crop_r = vec![0u8; (cw * ch * 4) as usize];
    copy_crop_1to1(&rgba_5k, 5120, 1440, rx, ry, cw, ch, &mut crop_r, cw, ch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("07_crop_1to1_5k_model_silk_and_volume.png"), cw, ch, &crop_r)?;

    // Modes 1 & 2 showcase renders.
    for (fname, params) in [
        ("08_ta_e9000_mode1_dcs_51_stage.png", &[("vfd_mode", 1.0), ("sf_mode", 1.0)][..]),
        ("09_ta_e9000_mode2_peq_and_stream.png", &[("vfd_mode", 2.0), ("sf_mode", 1.0), ("eq_preset", 1.0), ("stream_diag", 1.0)][..]),
    ] {
        let mut s_copy = *spec;
        s_copy.audit_params = params;
        let (rgba, _, _, _, _) = render_bespoke_case(&mut renderer, &mut ui, &s_copy, preset_idx, 1920, 1080, 1.0, PresentationMode::FrontFaceplate2D, true, false, false)?;
        SonoraRenderer::save_rgba_png(&out_dir.join(fname), 1920, 1080, &rgba)?;
        println!("[PASS] Showcase render {}/{fname}", spec.out_dir);
    }

    // Dual-Bay 5120x1440 ES Preamp Showdown: hw-ta-e9000 (left) | hw-ta-e2000 (right) + 0-byte leak check.
    let e9_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(e9_p.tripod, e9_p.bounds);
    let top_inset = dock_faceplate_offset_px(1.0, 1.0);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = top_inset;
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(e9_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate { fp.configure_audit_param("vfd_mode", 0.0); fp.configure_audit_param("sf_mode", 1.0); }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("e9000_dual_warm"), size: wgpu::Extent3d { width: 640, height: 360, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(), usage: wgpu::TextureUsages::RENDER_ATTACHMENT, view_formats: &[], texture_binding_view_dimension: None,
    });
    let warm_v = warm_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let snap = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let (_, tel_single) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {})?;

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(e2_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: e9_p.id.into(), preset_index: preset_idx, preset_title: e9_p.title.into(),
        preset_realm: e9_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
        has_physical_faceplate: true, has_bespoke_faceplate: true, dual_bay_enabled: true,
        top_bar_pinned: true, bar_opacity: 1.0, dpi_scale: 1.0, audio_stream_active: true,
        audio_device_label: "System Audio".into(), audio_sources: vec!["System Audio".into()],
        dsp_bypass: true, ..StudioUiState::default()
    };
    let (dual_rgba, tel_dual) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |dev, q, enc, tgt, bg, tw, th| {
        ui.render_with_backdrop(dev, q, enc, tgt, bg, tw, th, &ui_st, &snap);
    })?;
    SonoraRenderer::save_rgba_png(&out_dir.join("10_dual_bay_5k_e9000_vs_e2000.png"), 5120, 1440, &dual_rgba)?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {})?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!("Dual-Bay e9000|e2000 leaked VRAM: before={} after={}", tel_single.resident_vram_bytes, tel_after.resident_vram_bytes));
    }
    println!(
        "[PASS] Dual-Bay 5K showdown e9000|e2000 | dual_vram={:.1}/{:.1}MB leak=0B",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}

pub(super) fn render_seq_333_full_audit() -> Result<(), String> {
    let spec = BESPOKE_AUDIT_SPECS.iter().find(|s| s.preset_id == "hw-seq-333")
        .ok_or_else(|| "missing BespokeAuditSpec for hw-seq-333".to_string())?;
    let (mut renderer, mut ui) = new_audit_renderer()?;
    render_bespoke_unit_audit_with_renderer(&mut renderer, &mut ui, spec)?;
    let preset_idx = PRESET_CATALOG.iter().position(|p| p.id == "hw-seq-333")
        .ok_or_else(|| "missing hw-seq-333 in PRESET_CATALOG".to_string())?;
    let n77_p = PRESET_CATALOG.iter().find(|p| p.id == "hw-ta-n77")
        .ok_or_else(|| "missing hw-ta-n77 in PRESET_CATALOG".to_string())?;
    let out_dir = Path::new(spec.out_dir);

    // Extra 5K 1:1 crop of right-hand SEQ-333ES silkscreen + CHARACTER/cursor/memory bank.
    let (rgba_5k, _, deck_5k, _, _) = render_bespoke_case(&mut renderer, &mut ui, spec, preset_idx, 5120, 1440, 1.0, PresentationMode::FrontFaceplate2D, true, false, false)?;
    let (cw, ch) = (1020u32, (deck_5k[3].round() as u32).clamp(400, 1200));
    let rx = ((deck_5k[0] + deck_5k[2] - cw as f32).round() as i32).clamp(0, (5120 - cw) as i32) as u32;
    let ry = (deck_5k[1].round() as i32).clamp(0, (1440 - ch) as i32) as u32;
    let mut crop_r = vec![0u8; (cw * ch * 4) as usize];
    copy_crop_1to1(&rgba_5k, 5120, 1440, rx, ry, cw, ch, &mut crop_r, cw, ch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("07_crop_1to1_5k_seq333_model_silk_and_controls.png"), cw, ch, &crop_r)?;

    // Showcase 08: 5K 1:1 VFD + CHARACTER reverse active with Preset B inverted.
    let mut s_rev = *spec;
    s_rev.audit_params = &[("select_memory", 5.0), ("character_reverse", 1.0), ("selected_band", 0.0), ("eq_routing", 0.0)];
    let (rgba_rev, _, deck_rev, _, _) = render_bespoke_case(&mut renderer, &mut ui, &s_rev, preset_idx, 5120, 1440, 1.0, PresentationMode::FrontFaceplate2D, true, false, false)?;
    let (vcw, vch) = (2100u32, (deck_rev[3].round() as u32).clamp(400, 1140));
    let vcx = ((deck_rev[0] + (deck_rev[2] - vcw as f32) * 0.5).round() as i32).clamp(0, (5120 - vcw) as i32) as u32;
    let vcy = (deck_rev[1].round() as i32).clamp(0, (1440 - vch) as i32) as u32;
    let mut crop_rev = vec![0u8; (vcw * vch * 4) as usize];
    copy_crop_1to1(&rgba_rev, 5120, 1440, vcx, vcy, vcw, vch, &mut crop_rev, vcw, vch, 0, 0)?;
    SonoraRenderer::save_rgba_png(&out_dir.join("08_seq_333_character_reverse_5k_crop.png"), vcw, vch, &crop_rev)?;

    // Dual-Bay 5120x1440 Rosewood ES Golden-Era Stack: hw-seq-333 | hw-ta-n77 + 0-byte leak check.
    let s3_p = &PRESET_CATALOG[preset_idx];
    let cam = TripodOrbitCamera::new(s3_p.tripod, s3_p.bounds);
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = dock_faceplate_offset_px(1.0, 1.0);
    renderer.set_dual_bay_enabled(false);
    renderer.load_preset(s3_p)?;
    if let Some(ref mut fp) = renderer.active_faceplate {
        fp.configure_audit_param("select_memory", 5.0);
        fp.configure_audit_param("character_reverse", 1.0);
    }
    let warm_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("seq333_dual_warm"), size: wgpu::Extent3d { width: 640, height: 360, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: renderer.output_format(), usage: wgpu::TextureUsages::RENDER_ATTACHMENT, view_formats: &[], texture_binding_view_dimension: None,
    });
    let warm_v = warm_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let snap = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let (_, tel_single) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {})?;

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(n77_p)?;
    let _ = pump_audit_audio(&mut renderer, &warm_v, 640, 360, &cam, spec.rng_seed, false);
    let ui_st = StudioUiState {
        preset_id: s3_p.id.into(), preset_index: preset_idx, preset_title: s3_p.title.into(),
        preset_realm: s3_p.realm, presentation_mode: PresentationMode::FrontFaceplate2D,
        has_physical_faceplate: true, has_bespoke_faceplate: true, dual_bay_enabled: true,
        top_bar_pinned: true, bar_opacity: 1.0, dpi_scale: 1.0, audio_stream_active: true,
        audio_device_label: "System Audio".into(), audio_sources: vec!["System Audio".into()],
        dsp_bypass: true, ..StudioUiState::default()
    };
    let (dual_rgba, tel_dual) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |dev, q, enc, tgt, bg, tw, th| {
        ui.render_with_backdrop(dev, q, enc, tgt, bg, tw, th, &ui_st, &snap);
    })?;
    SonoraRenderer::save_rgba_png(&out_dir.join("09_dual_bay_5k_seq333_vs_tan77es.png"), 5120, 1440, &dual_rgba)?;
    renderer.set_dual_bay_enabled(false);
    let (_, tel_after) = renderer.render_offscreen_rgba_with_backdrop(5120, 1440, &cam, &snap, |_, _, _, _, _, _, _| {})?;
    if tel_after.resident_vram_bytes != tel_single.resident_vram_bytes {
        return Err(format!("Dual-Bay seq333|n77 leaked VRAM: before={} after={}", tel_single.resident_vram_bytes, tel_after.resident_vram_bytes));
    }
    println!(
        "[PASS] Dual-Bay 5K rosewood stack seq333|n77 | dual_vram={:.1}/{:.1}MB leak=0B",
        tel_dual.resident_vram_bytes as f64 / (1024.0 * 1024.0),
        MAX_RESIDENT_VRAM_BYTES as f64 / (1024.0 * 1024.0),
    );
    Ok(())
}

