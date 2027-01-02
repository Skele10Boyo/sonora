use super::bespoke_audit_specs::{BespokeAuditSpec, SilentAuditCheck};

pub(super) fn verify_silent_cutout_pixels(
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
        SilentAuditCheck::PcbKaptonFlex => {
            let gk = sonora_render::displays::pcb_kapton_flex::PcbKaptonFlexGeometry::compute(
                vw, vh, false,
            );
            let x0 = (vx0 + gk.matrix_rect[0].round() as usize + 1).min(ws);
            let x1 = (vx0 + (gk.matrix_rect[0] + gk.matrix_rect[2]).round() as usize)
                .saturating_sub(1)
                .min(ws);
            let y0 = (vy0 + gk.matrix_rect[1].round() as usize + 1).min(h as usize);
            let y1 = (vy0 + (gk.matrix_rect[1] + gk.matrix_rect[3]).round() as usize)
                .saturating_sub(1)
                .min(h as usize);
            for y in y0..y1 {
                for x in x0..x1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    let lit_ice_cyan = b > 125 && b > r.saturating_add(35);
                    let lit_incandescent = r > 205 && g > 175 && b > 115;
                    if lit_ice_cyan || lit_incandescent {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::PcbEnigBus => {
            let gp = sonora_render::displays::pcb_enig_bus::PcbEnigBusGeometry::compute(
                vw, vh, false,
            );
            let x0 = (vx0 + gp.matrix_rect[0].round() as usize + 1).min(ws);
            let x1 = (vx0 + (gp.matrix_rect[0] + gp.matrix_rect[2]).round() as usize)
                .saturating_sub(1)
                .min(ws);
            let y0 = (vy0 + gp.matrix_rect[1].round() as usize + 1).min(h as usize);
            let y1 = (vy0 + (gp.matrix_rect[1] + gp.matrix_rect[3]).round() as usize)
                .saturating_sub(1)
                .min(h as usize);
            for y in y0..y1 {
                for x in x0..x1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    let lit_emerald = g > 130 && g > r.saturating_add(40);
                    let lit_vermilion = r > 150 && g < 85 && b < 75;
                    if lit_emerald || lit_vermilion {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::SonyRollyOel => {
            let x0 = (vx0 + 3).min(ws);
            let x1 = (vx0 + vw as usize).saturating_sub(3).min(ws);
            let y0 = (vy0 + 3).min(h as usize);
            let y1 = (vy0 + vh as usize).saturating_sub(3).min(h as usize);
            for y in y0..y1 {
                for x in x0..x1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if r > 32 || g > 36 || b > 44 {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::Up897Thermal => {
            let film_mode = spec
                .audit_params
                .iter()
                .find(|(k, _)| *k == "polarity")
                .is_some_and(|(_, v)| *v >= 0.5);
            let gv = sonora_render::displays::up897_thermal::Up897ThermalGeometry::compute(
                vw, vh, false,
            );
            // Left 66% scrolling sonogram plot: clean unburned ivory paper OR dark radiology film.
            let sx0 = (vx0 + gv.sono_plot_rect[0].round() as usize + 2).min(ws);
            let sx1 = (vx0 + (gv.sono_plot_rect[0] + gv.sono_plot_rect[2]).round() as usize)
                .saturating_sub(2)
                .min(ws);
            let sy0 = (vy0 + gv.sono_plot_rect[1].round() as usize + 2).min(h as usize);
            let sy1 = (vy0 + (gv.sono_plot_rect[1] + gv.sono_plot_rect[3]).round() as usize)
                .saturating_sub(2)
                .min(h as usize);
            for y in sy0..sy1 {
                for x in sx0..sx1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if film_mode {
                        // Unexposed blue-base film must have zero bright cyan/bone-white signal burn.
                        if (g > 110 && b > 130) || r > 120 {
                            bad += 1;
                        }
                    } else {
                        // Clean unburned UPP-110HG ivory paper must have zero dark char & zero orange glow.
                        let is_dark_char = r < 140 || g < 135 || b < 125;
                        let is_orange_glow = r > 240 && r > b.saturating_add(48);
                        if is_dark_char || is_orange_glow {
                            bad += 1;
                        }
                    }
                }
            }
            // Right 34% 64-band clinical RTA plot: zero lit emerald-cyan/amber bars or peak pips.
            let rx0 = (vx0 + gv.rta_plot_rect[0].round() as usize + 1).min(ws);
            let rx1 = (vx0 + (gv.rta_plot_rect[0] + gv.rta_plot_rect[2]).round() as usize)
                .saturating_sub(1)
                .min(ws);
            let ry0 = (vy0 + gv.rta_plot_rect[1].round() as usize + 1).min(h as usize);
            let ry1 = (vy0 + (gv.rta_plot_rect[1] + gv.rta_plot_rect[3]).round() as usize)
                .saturating_sub(1)
                .min(h as usize);
            for y in ry0..ry1 {
                for x in rx0..rx1 {
                    let off = (y * ws + x) * 4;
                    let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                    if (g > 135 && b > 110 && g > r.saturating_add(26))
                        || (r > 150 && g > 105 && r > b.saturating_add(36))
                        || (r > 205 && g > 205 && b > 205)
                    {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::Mhc99EsVfd => {
            let gv = sonora_render::displays::vfd_mhc_99es::VfdMhc99EsGeometry::compute(vw, vh, false);
            for rect in [gv.main_rect, gv.side_rect] {
                let x0 = (vx0 + rect[0].round() as usize + 1).min(ws);
                let x1 = (vx0 + (rect[0] + rect[2]).round() as usize).saturating_sub(1).min(ws);
                let y0 = (vy0 + rect[1].round() as usize + 1).min(h as usize);
                let y1 = (vy0 + (rect[1] + rect[3]).round() as usize).saturating_sub(1).min(h as usize);
                for y in y0..y1 {
                    for x in x0..x1 {
                        let off = (y * ws + x) * 4;
                        let (r, g, b) = (rgba_silent[off], rgba_silent[off + 1], rgba_silent[off + 2]);
                        if (g > 135 && b > 120 && g > r.saturating_add(28))
                            || (r > 140 && r > g.saturating_add(25) && r > b.saturating_add(35))
                            || (r > 205 && g > 210 && b > 210)
                        {
                            bad += 1;
                        }
                    }
                }
            }
        }
        SilentAuditCheck::Ge90Vfd => {
            let gv = sonora_render::displays::vfd_technics_ge90::VfdTechnicsGe90Geometry::compute(vw, vh, false);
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
                    if (g > 135 && b > 120 && g > r.saturating_add(30))
                        || (r > 145 && r > g.saturating_add(25) && r > b.saturating_add(40))
                        || (r > 205 && g > 210 && b > 210)
                    {
                        bad += 1;
                    }
                }
            }
        }
        SilentAuditCheck::StrD1011SVfd => {
            let gv = sonora_render::displays::vfd_str_d1011s::VfdStrD1011SGeometry::compute(vw, vh, false);
            for rect in [gv.z1_rect, gv.z2_rect] {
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
        SilentAuditCheck::StrAv850Vfd => {
            let gv = sonora_render::displays::vfd_str_av850::VfdStrAv850Geometry::compute(vw, vh, false);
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
        SilentAuditCheck::CarSonyXe744Vfd => {
            let gx = sonora_render::displays::vfd_car_sony_xe744::VfdCarSonyXe744Geometry::compute(vw, vh, false);
            for rect in [gx.sub_rect, gx.bands_rect, gx.side_rect] {
                let x0 = (vx0 + rect[0].round() as usize + 1).min(ws);
                let x1 = (vx0 + (rect[0] + rect[2]).round() as usize).saturating_sub(1).min(ws);
                let y0 = (vy0 + rect[1].round() as usize + 1).min(h as usize);
                let y1 = (vy0 + (rect[1] + rect[3]).round() as usize).saturating_sub(1).min(h as usize);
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
        SilentAuditCheck::CarSonyXe90Mk2Vfd => {
            let gx = sonora_render::displays::vfd_car_sony_xe90mk2::VfdCarSonyXe90Mk2Geometry::compute(
                vw, vh, false,
            );
            let sx = vw as f32 / gx.total_w.max(1) as f32;
            let sy = vh as f32 / gx.total_h.max(1) as f32;
            let scale_r = |r: [f32; 4]| [r[0] * sx, r[1] * sy, r[2] * sx, r[3] * sy];
            let max_x = (vx0 + vw as usize).saturating_sub(1).min(ws);
            let max_y = (vy0 + vh as usize).saturating_sub(1).min(h as usize);
            let interior = [2.0, 2.0, vw.saturating_sub(4) as f32, vh.saturating_sub(4) as f32];
            for rect in [
                scale_r(gx.l_ladder_rect),
                scale_r(gx.sub_rect),
                scale_r(gx.bands_rect),
                scale_r(gx.badge_rect),
                scale_r(gx.r_ladder_rect),
                interior,
            ] {
                let x0 = (vx0 + rect[0].round() as usize + 1).min(max_x);
                let x1 = (vx0 + (rect[0] + rect[2]).round() as usize)
                    .saturating_sub(1)
                    .min(max_x);
                let y0 = (vy0 + rect[1].round() as usize + 1).min(max_y);
                let y1 = (vy0 + (rect[1] + rect[3]).round() as usize)
                    .saturating_sub(1)
                    .min(max_y);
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
            let scale_r = |r: [f32; 4]| [r[0] * sx, r[1] * sy, r[2] * sx, r[3] * sy];
            let max_x = (vx0 + vw as usize).saturating_sub(1).min(ws);
            let max_y = (vy0 + vh as usize).saturating_sub(1).min(h as usize);
            let interior = [2.0, 2.0, vw.saturating_sub(4) as f32, vh.saturating_sub(4) as f32];
            for rect in [
                scale_r(ga.sub_rect),
                scale_r(ga.bands_rect),
                scale_r(ga.side_rect),
                interior,
            ] {
                let x0 = (vx0 + rect[0].round() as usize + 1).min(max_x);
                let x1 = (vx0 + (rect[0] + rect[2]).round() as usize)
                    .saturating_sub(1)
                    .min(max_x);
                let y0 = (vy0 + rect[1].round() as usize + 1).min(max_y);
                let y1 = (vy0 + (rect[1] + rect[3]).round() as usize)
                    .saturating_sub(1)
                    .min(max_y);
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
    }

    if bad > 0 {
        return Err(format!("{} silent audit: found {bad} lit display pixels (expected 0)", spec.preset_id));
    }
    Ok(bad)
}
