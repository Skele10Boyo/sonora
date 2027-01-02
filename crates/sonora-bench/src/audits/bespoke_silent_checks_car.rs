use super::bespoke_audit_specs::SilentAuditCheck;

pub(super) fn verify_car_silent_cutout_pixels(
    check: SilentAuditCheck,
    rgba_silent: &[u8],
    ws: usize,
    h: usize,
    vx0: usize,
    vy0: usize,
    vw: u32,
    vh: u32,
) -> Option<usize> {
    let mut bad = 0usize;
    match check {
        SilentAuditCheck::P99RsOel => {
            let go = sonora_render::displays::oel_pioneer_p99rs::OelPioneerP99RsGeometry::compute(
                vw, vh, false,
            );
            let (gy0, gy1) = (
                vy0 + go.plot_y0 as usize + 1,
                (vy0 + go.plot_y0 as usize + go.plot_h as usize - 1).min(h),
            );
            let (gx0, gx1) = (
                vx0 + go.plot_x0 as usize,
                (vx0 + go.plot_x0 as usize + go.plot_w as usize).min(ws),
            );
            for y in gy0..gy1 {
                for x in gx0..gx1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if (r > 175 && g > 185 && b > 195)
                        || (b > 170 && b > r.saturating_add(40) && g > 110)
                    {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::SonyXrC900Vfd => {
            let gv = sonora_render::displays::vfd_sony_xrc900::VfdSonyXrC900Geometry::compute(
                vw, vh, false,
            );
            let (gy0, gy1) = (
                (vy0 + gv.plot_y0.round() as usize + 1).min(h),
                (vy0 + (gv.plot_y0 + gv.plot_h).round() as usize)
                    .saturating_sub(1)
                    .min(h),
            );
            let (gx0, gx1) = (
                (vx0 + gv.plot_x0.round() as usize).min(ws),
                (vx0 + (gv.plot_x0 + gv.plot_w).round() as usize).min(ws),
            );
            let eq0_y = vy0 + (gv.plot_y0 + gv.plot_h * 0.5).round() as usize;
            for y in gy0..gy1 {
                if y.abs_diff(eq0_y) <= 4 {
                    continue;
                }
                for x in gx0..gx1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if (g > 150 && b > 155 && g > r.saturating_add(45))
                        || (r > 180 && g > 100 && b < 90)
                        || (r > 190 && g < 110 && b < 110)
                    {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::Cda9887BioLite => {
            let gs = sonora_render::displays::biolite_alpine_cda9887::BioliteAlpineCda9887Geometry::compute(
                vw, vh, false,
            );
            let (gy0, gy1) = (
                vy0 + gs.plot_y0 as usize + 1,
                (vy0 + gs.plot_y0 as usize + gs.plot_h as usize - 1).min(h),
            );
            let (gx0, gx1) = (
                vx0 + gs.rta_x0_mode0 as usize,
                (vx0 + gs.rta_x0_mode0 as usize + gs.rta_w_mode0 as usize).min(ws),
            );
            for y in gy0..gy1 {
                for x in gx0..gx1 {
                    let off = (y * ws + x) * 4;
                    if rgba_silent[off] > 185
                        && rgba_silent[off + 1] > 198
                        && rgba_silent[off + 2] > 208
                    {
                        bad += 1;
                    }
                }
            }
            let (cab_x0, cab_w) = (vx0 as f32 + gs.cabin_x0 as f32, gs.cabin_w as f32);
            let (cab_cx, cab_cy) = (
                cab_x0 + cab_w * 0.5,
                vy0 as f32 + gs.plot_y0 as f32 + gs.plot_h as f32 * 0.49,
            );
            let cw_car = (cab_w * 0.58).min(gs.plot_h as f32 * 0.64);
            let ch_car = (gs.plot_h as f32 * 0.80).min(cab_w * 0.82);
            let (listen_x, listen_y) = (cab_cx - cw_car * 0.20, cab_cy - ch_car * 0.08);
            for y in gy0..gy1 {
                for x in (cab_x0.round() as usize)..((cab_x0 + cab_w).round() as usize).min(ws) {
                    if ((x as f32 - listen_x).abs() < cw_car * 0.11)
                        && ((y as f32 - listen_y).abs() < cw_car * 0.11)
                    {
                        continue;
                    }
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if g > 140 && g > r.saturating_add(55) && g > b.saturating_add(25) {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::KenwoodKdcFl => {
            let gk = sonora_render::displays::vfd_kenwood_kdc::VfdKenwoodKdcGeometry::compute(
                vw, vh, false,
            );
            for (rx, ry, rw, rh) in [
                (gk.sub_x0, gk.sub_y0, gk.sub_w, gk.sub_h),
                (gk.plot_x0, gk.plot_y0, gk.plot_w, gk.plot_h),
            ] {
                let (x0, x1) = (
                    (vx0 + rx.round() as usize + 1).min(ws),
                    (vx0 + (rx + rw).round() as usize).saturating_sub(1).min(ws),
                );
                let (y0, y1) = (
                    (vy0 + ry.round() as usize + 1).min(h),
                    (vy0 + (ry + rh).round() as usize).saturating_sub(1).min(h),
                );
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) =
                            (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (g > 150 && b > 165 && g > r.saturating_add(45))
                            || (g > 165 && g > r.saturating_add(55))
                            || (r > 185 && g > 130 && b < 100)
                            || (r > 190 && g < 110 && b < 110)
                        {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::CarSonyXe744Vfd => {
            let gx = sonora_render::displays::vfd_car_sony_xe744::VfdCarSonyXe744Geometry::compute(
                vw, vh, false,
            );
            for rect in [gx.sub_rect, gx.bands_rect, gx.side_rect] {
                let x0 = (vx0 + rect[0].round() as usize + 1).min(ws);
                let x1 = (vx0 + (rect[0] + rect[2]).round() as usize).saturating_sub(1).min(ws);
                let y0 = (vy0 + rect[1].round() as usize + 1).min(h);
                let y1 = (vy0 + (rect[1] + rect[3]).round() as usize).saturating_sub(1).min(h);
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) =
                            (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (g > 120 && b > 110 && g > r.saturating_add(24))
                            || (r > 130 && g > 80 && b < 95)
                            || (r > 140 && r > g.saturating_add(25) && r > b.saturating_add(30))
                            || (r > 180 && g > 185 && b > 190)
                        {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::CarSonyXe90Mk2Vfd => {
            let gx = sonora_render::displays::vfd_car_sony_xe90mk2::VfdCarSonyXe90Mk2Geometry::compute(
                vw, vh, false,
            );
            let sx = vw as f32 / gx.total_w.max(1) as f32;
            let sy = vh as f32 / gx.total_h.max(1) as f32;
            let sr = |r: [f32; 4]| [r[0] * sx, r[1] * sy, r[2] * sx, r[3] * sy];
            let max_x = (vx0 + vw as usize).saturating_sub(1).min(ws);
            let max_y = (vy0 + vh as usize).saturating_sub(1).min(h);
            let interior = [2.0, 2.0, vw.saturating_sub(4) as f32, vh.saturating_sub(4) as f32];
            for rect in [sr(gx.l_ladder_rect), sr(gx.sub_rect), sr(gx.bands_rect), sr(gx.badge_rect), sr(gx.r_ladder_rect), interior] {
                let (x0, x1) = ((vx0 + rect[0].round() as usize + 1).min(max_x), (vx0 + (rect[0] + rect[2]).round() as usize).saturating_sub(1).min(max_x));
                let (y0, y1) = ((vy0 + rect[1].round() as usize + 1).min(max_y), (vy0 + (rect[1] + rect[3]).round() as usize).saturating_sub(1).min(max_y));
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (g > 120 && b > 110 && g > r.saturating_add(24))
                            || (r > 130 && g > 80 && b < 95)
                            || (r > 140 && r > g.saturating_add(25) && r > b.saturating_add(30))
                            || (r > 180 && g > 185 && b > 190)
                        {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::CarAlpine3331Vfd => {
            let ga = sonora_render::displays::vfd_car_alpine_3331::VfdCarAlpine3331Geometry::compute(
                vw, vh, false,
            );
            let sx = vw as f32 / ga.total_w.max(1) as f32;
            let sy = vh as f32 / ga.total_h.max(1) as f32;
            let sr = |r: [f32; 4]| [r[0] * sx, r[1] * sy, r[2] * sx, r[3] * sy];
            let max_x = (vx0 + vw as usize).saturating_sub(1).min(ws);
            let max_y = (vy0 + vh as usize).saturating_sub(1).min(h);
            let interior = [2.0, 2.0, vw.saturating_sub(4) as f32, vh.saturating_sub(4) as f32];
            for rect in [sr(ga.sub_rect), sr(ga.bands_rect), sr(ga.side_rect), interior] {
                let (x0, x1) = ((vx0 + rect[0].round() as usize + 1).min(max_x), (vx0 + (rect[0] + rect[2]).round() as usize).saturating_sub(1).min(max_x));
                let (y0, y1) = ((vy0 + rect[1].round() as usize + 1).min(max_y), (vy0 + (rect[1] + rect[3]).round() as usize).saturating_sub(1).min(max_y));
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (g > 115 && g > r.saturating_add(24))
                            || (r > 135 && r > g.saturating_add(25) && r > b.saturating_add(30))
                            || (r > 170 && g > 180 && b > 100)
                            || (r > 180 && g > 185 && b > 190)
                        {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::CarPioneerCarrozzeriaVfd => {
            let gc = sonora_render::displays::vfd_car_pioneer_carrozzeria::CarrozzeriaDisplayGeom::compute(
                vw, vh, false,
            );
            let sx = vw as f32 / gc.total_w.max(1) as f32;
            let sy = vh as f32 / gc.total_h.max(1) as f32;
            let sr = |r: [f32; 4]| [r[0] * sx, r[1] * sy, r[2] * sx, r[3] * sy];
            let max_x = (vx0 + vw as usize).saturating_sub(1).min(ws);
            let max_y = (vy0 + vh as usize).saturating_sub(1).min(h);
            let interior = [2.0, 2.0, vw.saturating_sub(4) as f32, vh.saturating_sub(4) as f32];
            for rect in [sr(gc.stage_rect), sr(gc.l_ladder_rect), sr(gc.r_ladder_rect), interior] {
                let (x0, x1) = ((vx0 + rect[0].round() as usize + 1).min(max_x), (vx0 + (rect[0] + rect[2]).round() as usize).saturating_sub(1).min(max_x));
                let (y0, y1) = ((vy0 + rect[1].round() as usize + 1).min(max_y), (vy0 + (rect[1] + rect[3]).round() as usize).saturating_sub(1).min(max_y));
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if r > 32 || g > 32 || b > 32 {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::CarPioneerP8600Oel => {
            let gp = sonora_render::displays::oel_pioneer_p8600::P8600DisplayGeom::compute(vw, vh, false);
            let sx = vw as f32 / gp.total_w.max(1) as f32;
            let sy = vh as f32 / gp.total_h.max(1) as f32;
            let sr = |r: [f32; 4]| [r[0] * sx, r[1] * sy, r[2] * sx, r[3] * sy];
            let max_x = (vx0 + vw as usize).saturating_sub(1).min(ws);
            let max_y = (vy0 + vh as usize).saturating_sub(1).min(h);
            let interior = [2.0, 2.0, vw.saturating_sub(4) as f32, vh.saturating_sub(4) as f32];
            for rect in [sr(gp.plot_rect), interior] {
                let (x0, x1) = ((vx0 + rect[0].round() as usize + 1).min(max_x), (vx0 + (rect[0] + rect[2]).round() as usize).saturating_sub(1).min(max_x));
                let (y0, y1) = ((vy0 + rect[1].round() as usize + 1).min(max_y), (vy0 + (rect[1] + rect[3]).round() as usize).saturating_sub(1).min(max_y));
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if r > 32 || g > 32 || b > 32 {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::CarSonyBlackPanelFl => {
            let gm = sonora_render::displays::vfd_car_sony_blackpanel::BlackPanelDisplayGeom::compute(
                vw, vh, false,
            );
            let sx = vw as f32 / gm.total_w.max(1) as f32;
            let sy = vh as f32 / gm.total_h.max(1) as f32;
            let sr = |r: [f32; 4]| [r[0] * sx, r[1] * sy, r[2] * sx, r[3] * sy];
            let max_x = (vx0 + vw as usize).saturating_sub(1).min(ws);
            let max_y = (vy0 + vh as usize).saturating_sub(1).min(h);
            let interior = [2.0, 2.0, vw.saturating_sub(4) as f32, vh.saturating_sub(4) as f32];
            for rect in [sr(gm.rta_mode0_rect), sr(gm.dso_rect), sr(gm.motion_l_rect), sr(gm.motion_r_rect), interior] {
                let (x0, x1) = ((vx0 + rect[0].round() as usize + 1).min(max_x), (vx0 + (rect[0] + rect[2]).round() as usize).saturating_sub(1).min(max_x));
                let (y0, y1) = ((vy0 + rect[1].round() as usize + 1).min(max_y), (vy0 + (rect[1] + rect[3]).round() as usize).saturating_sub(1).min(max_y));
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if r > 32 || g > 32 || b > 32 {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::CarAlpine7909Vfd => {
            let lower_rect = [vx0 as f32, vy0 as f32, vw as f32, vh as f32];
            let upper_rect = sonora_render::faceplates::faceplate_alpine_7909::Alpine7909Layout::upper_from_lower_cutout(lower_rect);
            for rect in [lower_rect, upper_rect] {
                let x0 = (rect[0].round() as usize + 2).min(ws);
                let x1 = ((rect[0] + rect[2]).round() as usize).saturating_sub(2).min(ws);
                let y0 = (rect[1].round() as usize + 2).min(h);
                let y1 = ((rect[1] + rect[3]).round() as usize).saturating_sub(2).min(h);
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if r > 32 || g > 32 || b > 32 {
                            bad += 1;
                        }
                    }
                }
            }
        }
        _ => return None,
    }
    Some(bad)
}

/// Verifies active Carrozzeria FH-P999MDR cutout contains cyan + amber theatre bars,
/// mirrored stage-floor energy below `horizon_y`, and `peak_hdr >= 1.25`.
pub(super) fn verify_carrozzeria_active_cutout_and_hdr(
    rgba: &[u8],
    w: u32,
    h: u32,
    cutout_rect: [f32; 4],
    peak_hdr: f32,
) -> Result<(usize, usize, usize), String> {
    let (vw, vh) = (cutout_rect[2].round() as u32, cutout_rect[3].round() as u32);
    let (vx0, vy0, ws) = (cutout_rect[0].round() as usize, cutout_rect[1].round() as usize, w as usize);
    let gc = sonora_render::displays::vfd_car_pioneer_carrozzeria::CarrozzeriaDisplayGeom::compute(vw, vh, false);
    let sx = vw as f32 / gc.total_w.max(1) as f32;
    let sy = vh as f32 / gc.total_h.max(1) as f32;
    let x0 = (vx0 + (gc.stage_rect[0] * sx).round() as usize).min(ws);
    let x1 = (vx0 + ((gc.stage_rect[0] + gc.stage_rect[2]) * sx).round() as usize).min(ws);
    let y_top = (vy0 + (gc.stage_rect[1] * sy).round() as usize).min(h as usize);
    let y_hor = (vy0 + (gc.horizon_y * sy).round() as usize).min(h as usize);
    let y_bot = (vy0 + ((gc.stage_rect[1] + gc.stage_rect[3]) * sy).round() as usize).min(h as usize);

    let (mut cyan_px, mut amber_px, mut floor_px) = (0usize, 0usize, 0usize);
    for y in y_top..y_hor {
        for x in x0..x1 {
            let off = (y * ws + x) * 4;
            let (r, g, b) = (rgba[off], rgba[off + 1], rgba[off + 2]);
            if b > 120 && g > 110 && b > r.saturating_add(25) { cyan_px += 1; }
            if r > 140 && g > 85 && r > b.saturating_add(35) { amber_px += 1; }
        }
    }
    for y in y_hor..y_bot {
        for x in x0..x1 {
            let off = (y * ws + x) * 4;
            let (r, g, b) = (rgba[off], rgba[off + 1], rgba[off + 2]);
            if (b > 55 && g > 48) || (r > 70 && g > 42 && r > b.saturating_add(20)) { floor_px += 1; }
        }
    }
    if cyan_px < 400 || amber_px < 80 || floor_px < 200 || peak_hdr < 1.25 {
        return Err(format!(
            "car-pioneer-carrozzeria active check failed: cyan={cyan_px} (min 400) amber={amber_px} (min 80) floor={floor_px} (min 200) peak_hdr={peak_hdr:.3} (min 1.25)"
        ));
    }
    Ok((cyan_px, amber_px, floor_px))
}

/// Verifies active Pioneer Premier DEH-P8600MP cutout contains cyan + amber OEL pixels and `peak_hdr >= 1.30`.
pub(super) fn verify_p8600_active_cutout_and_hdr(
    rgba: &[u8],
    w: u32,
    h: u32,
    cutout_rect: [f32; 4],
    peak_hdr: f32,
) -> Result<(usize, usize), String> {
    let (vw, vh) = (cutout_rect[2].round() as u32, cutout_rect[3].round() as u32);
    let (vx0, vy0, ws) = (cutout_rect[0].round() as usize, cutout_rect[1].round() as usize, w as usize);
    let gp = sonora_render::displays::oel_pioneer_p8600::P8600DisplayGeom::compute(vw, vh, false);
    let sx = vw as f32 / gp.total_w.max(1) as f32;
    let sy = vh as f32 / gp.total_h.max(1) as f32;
    let x0 = (vx0 + (gp.plot_rect[0] * sx).round() as usize).min(ws);
    let x1 = (vx0 + ((gp.plot_rect[0] + gp.plot_rect[2]) * sx).round() as usize).min(ws);
    let y0 = (vy0 + (gp.plot_rect[1] * sy).round() as usize).min(h as usize);
    let y1 = (vy0 + ((gp.plot_rect[1] + gp.plot_rect[3]) * sy).round() as usize).min(h as usize);

    let (mut cyan_px, mut amber_px) = (0usize, 0usize);
    for y in y0..y1 {
        for x in x0..x1 {
            let off = (y * ws + x) * 4;
            let (r, g, b) = (rgba[off], rgba[off + 1], rgba[off + 2]);
            if b > 120 && g > 110 && b > r.saturating_add(25) { cyan_px += 1; }
            if r > 140 && g > 85 && r > b.saturating_add(35) { amber_px += 1; }
        }
    }
    if cyan_px < 400 || amber_px < 100 || peak_hdr < 1.30 {
        return Err(format!(
            "car-pioneer-oel active check failed: cyan={cyan_px} (min 400) amber={amber_px} (min 100) peak_hdr={peak_hdr:.3} (min 1.30)"
        ));
    }
    Ok((cyan_px, amber_px))
}

/// Verifies active Sony CDX-M600 Active Black Panel cutout contains ice/cyan + warm/crimson FL pixels and `peak_hdr >= 1.30`.
pub(super) fn verify_sony_blackpanel_active_cutout_and_hdr(
    rgba: &[u8],
    w: u32,
    h: u32,
    cutout_rect: [f32; 4],
    peak_hdr: f32,
) -> Result<(usize, usize), String> {
    let (vw, vh) = (cutout_rect[2].round() as u32, cutout_rect[3].round() as u32);
    let (vx0, vy0, ws) = (cutout_rect[0].round() as usize, cutout_rect[1].round() as usize, w as usize);
    let gm = sonora_render::displays::vfd_car_sony_blackpanel::BlackPanelDisplayGeom::compute(vw, vh, false);
    let sx = vw as f32 / gm.total_w.max(1) as f32;
    let sy = vh as f32 / gm.total_h.max(1) as f32;
    let x0 = (vx0 + (gm.rta_mode0_rect[0] * sx).round() as usize).min(ws);
    let x1 = (vx0 + ((gm.dso_rect[0] + gm.dso_rect[2]) * sx).round() as usize).min(ws);
    let y0 = (vy0 + (gm.rta_mode0_rect[1] * sy).round() as usize).min(h as usize);
    let y1 = (vy0 + ((gm.rta_mode0_rect[1] + gm.rta_mode0_rect[3]) * sy).round() as usize).min(h as usize);

    let (mut ice_px, mut warm_crimson_px) = (0usize, 0usize);
    for y in y0..y1 {
        for x in x0..x1 {
            let off = (y * ws + x) * 4;
            let (r, g, b) = (rgba[off], rgba[off + 1], rgba[off + 2]);
            if (b > 120 && g > 110 && b > r.saturating_add(25))
                || (g > 140 && g > r.saturating_add(30))
            {
                ice_px += 1;
            }
            if r > 140 && r > b.saturating_add(30) {
                warm_crimson_px += 1;
            }
        }
    }
    if ice_px < 400 || warm_crimson_px < 100 || peak_hdr < 1.30 {
        return Err(format!(
            "car-sony-blackpanel active check failed: ice={ice_px} (min 400) warm_crimson={warm_crimson_px} (min 100) peak_hdr={peak_hdr:.3} (min 1.30)"
        ));
    }
    Ok((ice_px, warm_crimson_px))
}

/// Verifies active 1990 Alpine Juba 7909J + 3347 Twin-DIN cutout contains lower emerald + amber
/// 11-band RTA/S.F.C. pixels, upper 7909J emerald readout pixels, and `peak_hdr >= 1.35`.
pub(super) fn verify_alpine_7909_active_cutout_and_hdr(
    rgba: &[u8],
    w: u32,
    h: u32,
    lower_rect: [f32; 4],
    upper_rect: [f32; 4],
    peak_hdr: f32,
) -> Result<(usize, usize, usize), String> {
    let ws = w as usize;
    let lo_x0 = (lower_rect[0].round() as usize + 2).min(ws);
    let lo_x1 = ((lower_rect[0] + lower_rect[2]).round() as usize).saturating_sub(2).min(ws);
    let lo_y0 = (lower_rect[1].round() as usize + 2).min(h as usize);
    let lo_y1 = ((lower_rect[1] + lower_rect[3]).round() as usize).saturating_sub(2).min(h as usize);
    let (mut emerald_px, mut amber_px) = (0usize, 0usize);
    for y in lo_y0..lo_y1 {
        for x in lo_x0..lo_x1 {
            let off = (y * ws + x) * 4;
            let (r, g, b) = (rgba[off], rgba[off + 1], rgba[off + 2]);
            if g > 130 && g > r.saturating_add(30) {
                emerald_px += 1;
            }
            if r > 150 && g > 80 && r > b.saturating_add(45) {
                amber_px += 1;
            }
        }
    }

    let up_x0 = (upper_rect[0].round() as usize + 2).min(ws);
    let up_x1 = ((upper_rect[0] + upper_rect[2]).round() as usize).saturating_sub(2).min(ws);
    let up_y0 = (upper_rect[1].round() as usize + 2).min(h as usize);
    let up_y1 = ((upper_rect[1] + upper_rect[3]).round() as usize).saturating_sub(2).min(h as usize);
    let mut up_emerald_px = 0usize;
    for y in up_y0..up_y1 {
        for x in up_x0..up_x1 {
            let off = (y * ws + x) * 4;
            let (r, g, b) = (rgba[off], rgba[off + 1], rgba[off + 2]);
            if g > 115 && g > r.saturating_add(24) && g > b.saturating_add(10) {
                up_emerald_px += 1;
            }
        }
    }

    if emerald_px < 600 || amber_px < 60 || up_emerald_px < 100 || peak_hdr < 1.35 {
        return Err(format!(
            "car-alpine-7909 active check failed: emerald={emerald_px} (min 600) amber={amber_px} (min 60) up_emerald={up_emerald_px} (min 100) peak_hdr={peak_hdr:.3} (min 1.35)"
        ));
    }
    Ok((emerald_px, amber_px, up_emerald_px))
}

