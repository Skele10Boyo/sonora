use std::path::Path;
use std::time::Instant;

use glam::{Mat4, Vec3, Vec4};
use sonora_app::SonoraApp;
use sonora_audio::{AudioAnalyzer, ReferenceMasteringSynthesizer, SynthSignalMode};
use sonora_core::{
    triple_buffer, AudioFrameSnapshot, DspChainState, EqOverlayMode, SoundfieldVenue,
    TripodOrbitCamera, PCM_RING_FRAMES,
};
use sonora_presets::{PRESET_CATALOG, WAVE11_RTA_IDS, WAVE17A_COHORT_A_IDS, WAVE17B_COHORT_B_IDS};
use sonora_render::{
    ray_intersect_controls, ControlAction, SonoraRenderer, BEZEL_SAFE_INSET_PX,
};
use sonora_ui::{StudioUiOverlay, StudioUiState};

const SAMPLE_RATE: u32 = 48_000;
const JEWEL_UV: (f32, f32, f32, f32) = (0.0, 0.12, 0.88, 0.97);
const AMBER_UV: (f32, f32, f32, f32) = (0.30, 0.44, 0.88, 0.97);

fn project_world_to_px(cam: &TripodOrbitCamera, p: Vec3, w: f32, h: f32) -> (f32, f32) {
    let clip = cam.view_proj_matrix(w / h) * Vec4::new(p.x, p.y, p.z, 1.0);
    let ndc = clip.truncate() / clip.w;
    ((ndc.x * 0.5 + 0.5) * w, (0.5 - ndc.y * 0.5) * h)
}

fn rect_intersects(umin: f32, umax: f32, vmin: f32, vmax: f32, r: (f32, f32, f32, f32)) -> bool {
    umin < r.1 && umax > r.0 && vmin < r.3 && vmax > r.2
}

fn in_reserved_vert(u: f32, v: f32) -> Option<&'static str> {
    if u < JEWEL_UV.1 && v > JEWEL_UV.2 && v < JEWEL_UV.3 {
        Some("jewel_led")
    } else if u >= AMBER_UV.0 && u < AMBER_UV.1 && v > AMBER_UV.2 && v < AMBER_UV.3 {
        Some("amber_led")
    } else {
        None
    }
}

fn is_emitter_label(s: &str) -> bool {
    let lower = s.to_ascii_lowercase();
    lower.contains("display")
        || lower.contains("sculpture_emitter")
        || lower.contains("emitter")
        || lower.contains("prism")
        || lower.contains("cap")
        || lower.contains("filament")
}

fn collect_node_world_tris(
    node: &gltf::Node<'_>,
    parent: Mat4,
    buffers: &[gltf::buffer::Data],
    out: &mut Vec<(String, Vec<[f32; 3]>, Vec<[f32; 3]>, Vec<u32>)>,
) {
    let local = Mat4::from_cols_array_2d(&node.transform().matrix());
    let world = parent * local;
    let nmat = glam::Mat3::from_mat4(world);
    if let Some(mesh) = node.mesh() {
        let name = node.name().unwrap_or("").to_string();
        for prim in mesh.primitives() {
            let reader = prim.reader(|b| Some(&buffers[b.index()]));
            let Some(pos_it) = reader.read_positions() else {
                continue;
            };
            let positions: Vec<[f32; 3]> = pos_it
                .map(|p| world.transform_point3(Vec3::from(p)).to_array())
                .collect();
            let normals: Vec<[f32; 3]> = reader
                .read_normals()
                .map(|it| {
                    it.map(|n| (nmat * Vec3::from(n)).normalize_or_zero().to_array())
                        .collect()
                })
                .unwrap_or_else(|| vec![[0.0, 0.0, 1.0]; positions.len()]);
            let indices: Vec<u32> = reader
                .read_indices()
                .map(|it| it.into_u32().collect())
                .unwrap_or_else(|| (0..positions.len() as u32).collect());
            out.push((name.clone(), positions, normals, indices));
        }
    }
    for child in node.children() {
        collect_node_world_tris(&child, world, buffers, out);
    }
}

fn primary_front_plane(
    positions: &[[f32; 3]],
    indices: &[u32],
    ref_normal: Option<Vec3>,
) -> Option<(Vec3, Vec3)> {
    let mut best_area = 0.0_f32;
    let mut best_n = Vec3::Z;
    for tri in indices.chunks_exact(3) {
        let a = Vec3::from(positions[tri[0] as usize]);
        let b = Vec3::from(positions[tri[1] as usize]);
        let c = Vec3::from(positions[tri[2] as usize]);
        let cr = (b - a).cross(c - a);
        let area = cr.length();
        if area <= 1.0e-10 {
            continue;
        }
        let n = cr / area;
        if let Some(rn) = ref_normal {
            if n.dot(rn) < 0.90 {
                continue;
            }
        }
        if area > best_area {
            best_area = area;
            best_n = n;
        }
    }
    if best_area <= 1.0e-10 {
        return None;
    }
    // Average vertices belonging to faces aligned with best_n
    let mut sum = Vec3::ZERO;
    let mut cnt = 0usize;
    for tri in indices.chunks_exact(3) {
        let a = Vec3::from(positions[tri[0] as usize]);
        let b = Vec3::from(positions[tri[1] as usize]);
        let c = Vec3::from(positions[tri[2] as usize]);
        let cr = (b - a).cross(c - a);
        let len = cr.length();
        if len > 1.0e-10 && (cr / len).dot(best_n) > 0.95 {
            sum += a + b + c;
            cnt += 3;
        }
    }
    if cnt == 0 {
        return None;
    }
    Some((sum / cnt as f32, best_n))
}

/// Automated UV emissive-band, auxiliary `>= 8px` mip-gutter, and tilted screen/glass alignment gate
/// across all 75 catalog `.glb` assets (100% strict, 0 legacy exemptions).
pub fn verify_catalog_uv_and_tilt_hygiene() -> Result<(), String> {
    if (BEZEL_SAFE_INSET_PX - 24.0).abs() > 1.0e-5 {
        return Err(format!(
            "BEZEL_SAFE_INSET_PX expected 24.0, got {BEZEL_SAFE_INSET_PX}"
        ));
    }

    let gutter = 8.0 / 1024.0_f32;
    let mut wave11_checked = 0usize;
    let mut legacy_checked = 0usize;

    for preset in PRESET_CATALOG {
        let id = preset.id;
        let Some(glb_rel) = preset.glb_path else {
            let _ = (&mut wave11_checked, &mut legacy_checked);
            continue;
        };
        let glb_path = Path::new(glb_rel);
        let (doc, buffers, _) =
            gltf::import(glb_path).map_err(|e| format!("{id}: gltf::import failed: {e}"))?;
        let is_w11 = preset.display_kind.is_wave11_rta_sculpture()
            || preset.display_kind.is_wave12_rta_sculpture()
            || preset.display_kind.is_wave13_stereo_scope()
            || preset.display_kind.is_wave14_stereo_cqt_scope()
            || preset.display_kind.is_wave15_ndsp_console()
            || preset.display_kind.is_wave16_flagship_console()
            || preset.display_kind.is_wave20_physical_optics()
            || preset.display_kind.is_wave21_voxel_pcb()
            || preset.display_kind.is_wave22_caustic_nature()
            || WAVE17A_COHORT_A_IDS.contains(&id)
            || WAVE17B_COHORT_B_IDS.contains(&id);
        if !is_w11 {
            return Err(format!("{id}: legacy exemption retired; preset must be Wave 11+ strict"));
        }

        for mesh in doc.meshes() {
            let mesh_name = mesh.name().unwrap_or("");
            for prim in mesh.primitives() {
                let mat_name = prim.material().name().unwrap_or("");
                let combined = format!("{mesh_name} {mat_name}");
                let reader = prim.reader(|b| Some(&buffers[b.index()]));
                let Some(uv_it) = reader.read_tex_coords(0) else {
                    continue;
                };
                let uvs: Vec<[f32; 2]> = uv_it.into_f32().collect();
                let indices: Vec<u32> = reader
                    .read_indices()
                    .map(|it| it.into_u32().collect())
                    .unwrap_or_else(|| (0..uvs.len() as u32).collect());

                if is_w11 {
                    if is_emitter_label(&combined) {
                        continue;
                    }
                    // Strict vertex check
                    for &[u, v] in &uvs {
                        if let Some(zone) = in_reserved_vert(u, v) {
                            return Err(format!(
                                "{id}/{mesh_name} ({mat_name}): non-emissive vertex ({u:.4},{v:.4}) inside reserved {zone}"
                            ));
                        }
                    }
                    // Strict triangle UV AABB check
                    for tri in indices.chunks_exact(3) {
                        let p0 = uvs[tri[0] as usize];
                        let p1 = uvs[tri[1] as usize];
                        let p2 = uvs[tri[2] as usize];
                        let umin = p0[0].min(p1[0]).min(p2[0]);
                        let umax = p0[0].max(p1[0]).max(p2[0]);
                        let vmin = p0[1].min(p1[1]).min(p2[1]);
                        let vmax = p0[1].max(p1[1]).max(p2[1]);
                        for (zname, r) in [("jewel_led", JEWEL_UV), ("amber_led", AMBER_UV)] {
                            if rect_intersects(umin, umax, vmin, vmax, r) {
                                return Err(format!(
                                    "{id}/{mesh_name} ({mat_name}): non-emissive tri UV AABB [{umin:.4}..{umax:.4}]x[{vmin:.4}..{vmax:.4}] intersects {zname}"
                                ));
                            }
                        }
                    }
                    // Auxiliary swatch mip-wrap clearance check
                    for &[u, v] in &uvs {
                        if v >= 0.87 {
                            if v < 0.89 - 1.0e-4 || v > 0.96 + 1.0e-4 {
                                return Err(format!(
                                    "{id}/{mesh_name}: auxiliary swatch v={v:.4} outside safe [0.89..0.96]"
                                ));
                            }
                            if u < gutter - 1.0e-5 || u > 1.0 - gutter + 1.0e-5 {
                                return Err(format!(
                                    "{id}/{mesh_name}: auxiliary swatch u={u:.4} violates >=8px mip-wrap gutter"
                                ));
                            }
                            for (zname, r) in [("jewel_led", JEWEL_UV), ("amber_led", AMBER_UV)] {
                                if u > r.0 - gutter && u < r.1 + gutter {
                                    return Err(format!(
                                        "{id}/{mesh_name}: auxiliary swatch u={u:.4} within 8px of reserved {zname}"
                                    ));
                                }
                            }
                        }
                    }
                }
            }
        }

        if is_w11 {
            // Check Display_* vs Glass_* transformed alignment when both exist
            let mut node_tris = Vec::new();
            for scene in doc.scenes() {
                for node in scene.nodes() {
                    collect_node_world_tris(&node, Mat4::IDENTITY, &buffers, &mut node_tris);
                }
            }
            let check_pair = |disp_prefix: &str, glass_prefix: &str| -> Result<(), String> {
                let disp_entry = node_tris.iter().find(|(n, _, _, _)| n.starts_with(disp_prefix));
                let glass_entry = node_tris.iter().find(|(n, _, _, _)| n.starts_with(glass_prefix));
                if let (Some((dn, dpos, _, didx)), Some((gn, gpos, _, gidx))) = (disp_entry, glass_entry) {
                    let (d_center, d_norm) = primary_front_plane(dpos, didx, None)
                        .ok_or_else(|| format!("{id}: failed to extract display front plane for {dn}"))?;
                    let (g_center, g_norm) = primary_front_plane(gpos, gidx, Some(d_norm))
                        .ok_or_else(|| format!("{id}: failed to extract aligned glass front plane for {gn}"))?;
                    let dot = d_norm.dot(g_norm);
                    if dot <= 0.999 {
                        return Err(format!(
                            "{id}: {dn} vs {gn} normal mismatch dot={dot:.6} (expected > 0.999)"
                        ));
                    }
                    let delta = g_center - d_center;
                    let normal_off = delta.dot(d_norm);
                    let tangent_err = (delta - d_norm * normal_off).length();
                    if tangent_err > 1.0e-3 {
                        return Err(format!(
                            "{id}: {dn} vs {gn} tangential origin offset {tangent_err:.6} m > 0.001 m"
                        ));
                    }
                    if normal_off <= 0.0004 {
                        return Err(format!(
                            "{id}: {gn} normal offset {normal_off:.6} m must be > +0.0004 m ahead of {dn}"
                        ));
                    }
                }
                Ok(())
            };
            let has_upper = node_tris.iter().any(|(n, _, _, _)| n.starts_with("Display_Upper"));
            let has_lower = node_tris.iter().any(|(n, _, _, _)| n.starts_with("Display_Lower"));
            let has_fiber = node_tris.iter().any(|(n, _, _, _)| n.starts_with("Display_Fiber"));
            let has_tubes = node_tris.iter().any(|(n, _, _, _)| n.starts_with("Display_Tubes"));
            if has_upper && has_lower {
                check_pair("Display_Upper", "Glass_Upper")?;
                check_pair("Display_Lower", "Glass_Lower")?;
            } else if has_fiber && has_tubes {
                check_pair("Display_Fiber", "Glass_Fiber")?;
                check_pair("Display_Tubes", "Glass_Tubes")?;
            } else {
                check_pair("Display_", "Glass_")?;
            }
            wave11_checked += 1;
        } else {
            legacy_checked += 1;
        }
    }

    let expected_catalog = PRESET_CATALOG.len();
    if expected_catalog < 90 || wave11_checked != expected_catalog || legacy_checked != 0 {
        return Err(format!(
            "UV & Tilt Hygiene Gate cohort split mismatch: got {wave11_checked} strict + {legacy_checked} legacy (expected {expected_catalog} strict + 0 legacy)"
        ));
    }
    println!(
        "[PASS] UV & Tilt Hygiene Gate: {wave11_checked} Wave 11+ strict (0 UV intrusions, >=8px mip-gutter, Display/Glass aligned) + {legacy_checked} legacy standalone checks clean"
    );
    Ok(())
}

fn make_quiet_and_loud_snapshots() -> (AudioFrameSnapshot, AudioFrameSnapshot) {
    let mut quiet = AudioFrameSnapshot::default();
    let mut loud = AudioFrameSnapshot::default();
    for i in 0..128 {
        quiet.bands_128_mid[i] = 0.02;
        quiet.bands_128_l[i] = 0.02;
        quiet.bands_128_r[i] = 0.02;
        loud.bands_128_mid[i] = 0.85;
        loud.bands_128_l[i] = 0.88;
        loud.bands_128_r[i] = 0.78;
    }
    for i in 0..84 {
        quiet.cqt_84[i] = 0.02;
        loud.cqt_84[i] = 0.82;
        loud.cqt_harmonic_84[i] = 0.72;
        loud.cqt_percussive_84[i] = 0.65;
    }
    for i in 0..PCM_RING_FRAMES {
        let ph = i as f32 * 0.08;
        loud.pcm_lr[i] = [0.65 * ph.sin(), 0.65 * ph.cos()];
    }
    loud.fast_transient = 0.75;
    loud.crest_factor_db = 9.5;
    (quiet, loud)
}

/// Wave 11 suite verification: PCM ring invariants, DisplayController lifecycle, raycast single-fire
/// toggles, live Shift+A param wiring, 3D prism/tube articulation, diegetic bounce spill, and NaN=0.
pub fn run_wave11_suite_gates(
    renderer: &mut SonoraRenderer,
    snap: &AudioFrameSnapshot,
) -> Result<(), String> {
    // 1. Validate sample-accurate unwindowed stereo PCM ring & rising-edge zero-crossing trigger
    if snap.pcm_lr.len() != PCM_RING_FRAMES {
        return Err(format!("pcm_lr len {} != {PCM_RING_FRAMES}", snap.pcm_lr.len()));
    }
    if snap.trigger_offset >= PCM_RING_FRAMES as u32 {
        return Err(format!(
            "trigger_offset {} >= {PCM_RING_FRAMES}",
            snap.trigger_offset
        ));
    }
    let mut sum_l = 0.0_f32;
    let mut sum_r = 0.0_f32;
    for &[l, r] in &snap.pcm_lr {
        if !l.is_finite() || !r.is_finite() {
            return Err("pcm_lr contains non-finite sample".into());
        }
        sum_l += l * l;
        sum_r += r * r;
    }
    let rms_l = (sum_l / PCM_RING_FRAMES as f32).sqrt();
    let rms_r = (sum_r / PCM_RING_FRAMES as f32).sqrt();
    if rms_l < 0.01 || rms_r < 0.01 {
        return Err(format!("pcm_lr RMS too low (L={rms_l:.4}, R={rms_r:.4})"));
    }
    if snap.trigger_offset > 0 {
        let ti = snap.trigger_offset as usize;
        let prev = snap.pcm_lr[ti - 1][0];
        let curr = snap.pcm_lr[ti][0];
        if !(prev <= 0.05 && curr >= prev) {
            return Err(format!(
                "pcm_lr trigger_offset={ti} is not a rising edge (prev={prev:.5}, curr={curr:.5})"
            ));
        }
    }
    println!(
        "[PASS] Wave 11 PCM Ring: 512 stereo frames finite, rms=({rms_l:.3}, {rms_r:.3}), trigger_offset={}",
        snap.trigger_offset
    );

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave11_gate_out"),
        size: wgpu::Extent3d {
            width: 1280,
            height: 720,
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
    let (quiet_snap, loud_snap) = make_quiet_and_loud_snapshots();

    for w_id in WAVE11_RTA_IDS {
        let preset_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == w_id)
            .ok_or_else(|| format!("missing Wave 11 preset {w_id}"))?;
        let preset = &PRESET_CATALOG[preset_idx];
        renderer.load_preset(preset)?;
        if renderer.active_controller.is_none() {
            return Err(format!("{w_id}: DisplayControllerRegistry did not mount controller"));
        }

        let w_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        let w_ctrls = renderer
            .active_scene
            .as_ref()
            .ok_or_else(|| format!("{w_id}: missing active_scene"))?
            .controls
            .clone();
        if w_ctrls.len() < 4 {
            return Err(format!("{w_id}: expected >= 4 interactive controls, found {}", w_ctrls.len()));
        }

        // Assert zero overlapping 3D control AABBs
        for (i, a) in w_ctrls.iter().enumerate() {
            for b in &w_ctrls[i + 1..] {
                let overlap = a.min.x < b.max.x
                    && a.max.x > b.min.x
                    && a.min.y < b.max.y
                    && a.max.y > b.min.y
                    && a.min.z < b.max.z
                    && a.max.z > b.min.z;
                if overlap {
                    return Err(format!("{w_id}: overlapping control AABBs {} & {}", a.name, b.name));
                }
            }
        }

        // Raycast controls from 1920x1080 Tripod screen space (fire stateful toggles at most once!)
        let mut w_app = SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
        w_app.select_preset(preset_idx);
        let mut fired_dbfb = false;
        let mut fired_surr = false;
        let mut fired_bypass = false;
        let mut fired_flat = false;

        for ctrl in &w_ctrls {
            let center = (ctrl.min + ctrl.max) * 0.5;
            let (px, py) = project_world_to_px(&w_cam, center, 1920.0, 1080.0);
            let hit = ray_intersect_controls(&w_ctrls, (px, py), (1920.0, 1080.0), &w_cam)
                .ok_or_else(|| format!("{w_id}: raycast missed {} at ({px:.1}, {py:.1})", ctrl.name))?;
            match hit.action {
                ControlAction::ToggleDbfb => {
                    if !fired_dbfb {
                        w_app.apply_control_action(hit.action, 1.0);
                        fired_dbfb = true;
                    }
                }
                ControlAction::ToggleSurround => {
                    if !fired_surr {
                        w_app.apply_control_action(hit.action, 1.0);
                        fired_surr = true;
                    }
                }
                ControlAction::ToggleBypass => {
                    if !fired_bypass {
                        w_app.apply_control_action(hit.action, 1.0);
                        fired_bypass = true;
                    }
                }
                ControlAction::EqFlat => {
                    if !fired_flat {
                        w_app.apply_control_action(hit.action, 1.0);
                        fired_flat = true;
                    }
                }
                other => w_app.apply_control_action(other, 0.72),
            }
        }
        renderer.sync_dsp_state(&w_app.dsp_command().snapshot_state());
        let mut w_buf = vec![[0.0_f32; 2]; 1024];
        w_app.audio.pump_headless_synth(&mut w_buf);
        if !w_buf.iter().all(|f| f[0].is_finite() && f[1].is_finite()) {
            return Err(format!("{w_id}: wet DSP output non-finite"));
        }

        // Verify live Shift+A 3-parameter wiring into active DisplayController
        if preset.params.len() != 3 {
            return Err(format!("{w_id}: expected 3 Shift+A params, got {}", preset.params.len()));
        }
        for i in 0..3 {
            if !w_app.set_preset_param_normalized(i, 0.15) {
                return Err(format!("{w_id}: set_preset_param_normalized({i}, 0.15) failed"));
            }
        }
        w_app.sync_renderer_params(renderer);
        let p_lo = renderer.active_controller_params();
        if p_lo.len() != 3 {
            return Err(format!("{w_id}: expected 3 controller params, got {}", p_lo.len()));
        }
        for i in 0..3 {
            if !w_app.set_preset_param_normalized(i, 0.85) {
                return Err(format!("{w_id}: set_preset_param_normalized({i}, 0.85) failed"));
            }
        }
        w_app.sync_renderer_params(renderer);
        let p_hi = renderer.active_controller_params();
        for i in 0..3 {
            if p_lo[i].0 != p_hi[i].0 || (p_hi[i].1 - p_lo[i].1).abs() <= 1.0e-3 {
                return Err(format!(
                    "{w_id}: Shift+A param {} failed live controller sync ({:?} -> {:?})",
                    p_lo[i].0, p_lo[i], p_hi[i]
                ));
            }
        }
        // Reset back to defaults before rendering checks
        w_app.select_preset(preset_idx);
        w_app.sync_renderer_params(renderer);

        // Render quiet frames then loud frames to verify articulation & diegetic bounce
        let mut quiet_prism = None;
        let mut quiet_cap = None;
        if w_id == "glacier" {
            for _ in 0..6 {
                let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &quiet_snap, |_, _, _, _, _, _| {});
            }
            let sc = renderer.active_scene.as_ref().unwrap();
            for i in 0..64 {
                if !sc.has_node(&format!("Prism_{i:02}")) || !sc.has_node(&format!("Cap_{i:02}")) {
                    return Err(format!("glacier: missing Prism_{i:02} or Cap_{i:02}"));
                }
            }
            quiet_prism = sc.node_model_matrix("Prism_31");
            quiet_cap = sc.node_model_matrix("Cap_31");
        }
        if w_id == "tungsten" {
            let sc = renderer.active_scene.as_ref().unwrap();
            for i in 0..48 {
                for pfx in ["Tube", "Collar", "Getter", "Filament"] {
                    if !sc.has_node(&format!("{pfx}_{i:02}")) {
                        return Err(format!("tungsten: missing {pfx}_{i:02}"));
                    }
                }
            }
            let t0 = sc.node_base_translation("Tube_00").unwrap();
            let t1 = sc.node_base_translation("Tube_01").unwrap();
            if (t0.y - t1.y).abs() < 0.01 || (t0.z - t1.z).abs() < 0.01 {
                return Err(format!("tungsten: expected staggered two-tier (Y,Z) layout, got {t0:?} vs {t1:?}"));
            }
        }

        // Disable HOLD before loud test so glacier/tungsten articulate freely
        let mut live_dsp = DspChainState::default();
        live_dsp.dsp_bypass = false;
        live_dsp.dbfb_enabled = false;
        renderer.sync_dsp_state(&live_dsp);
        for _ in 0..8 {
            let _ = renderer.render_to_view(&dummy_view, 1280, 720, &w_cam, &loud_snap, |_, _, _, _, _, _| {});
        }
        let _ = renderer.device.poll(wgpu::PollType::wait_indefinitely());

        if w_id == "glacier" {
            let sc = renderer.active_scene.as_ref().unwrap();
            let loud_prism = sc.node_model_matrix("Prism_31");
            let loud_cap = sc.node_model_matrix("Cap_31");
            if loud_prism == quiet_prism || loud_cap == quiet_cap {
                return Err("glacier: Prism_31 or Cap_31 did not articulate between quiet and loud snapshots".into());
            }
        }

        let bounce = renderer.active_diegetic_bounce();
        if bounce.color_power[3] <= 0.02 || !bounce.color_power.iter().all(|v| v.is_finite()) {
            return Err(format!("{w_id}: invalid diegetic bounce {bounce:?}"));
        }

        let non_fin = renderer.count_non_finite_hdr_clean_pixels()?;
        if non_fin > 0 {
            return Err(format!("{w_id}: {non_fin} non-finite HDR pixels detected"));
        }

        println!(
            "[PASS] Wave 11 Suite [{w_id}]: {} ctrls raycast=OK, 3 Shift+A params live=OK, bounce={:.3}, NaN=0",
            w_ctrls.len(),
            bounce.color_power[3]
        );
    }

    Ok(())
}

/// Renders and audits all 12 `1920x1080` Tripod + Askew PNGs for Wave 11 3D RTA Sculptures A.
pub fn render_wave11_audit_pngs() -> Result<(), String> {
    let t0 = Instant::now();
    let mut renderer = SonoraRenderer::new_headless(
        wgpu::TextureFormat::Rgba8UnormSrgb,
        Some(Path::new("assets/hdr/studio_softbox_1k.hdr")),
    )?;
    let mut ui =
        StudioUiOverlay::new(&renderer.device, &renderer.queue, renderer.output_format());

    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SAMPLE_RATE, tx);
    let mut synth =
        ReferenceMasteringSynthesizer::new(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix);
    let mut warmup_buf = vec![[0.0_f32; 2]; 36_000];
    synth.fill_stereo(&mut warmup_buf);
    let two_pi = 2.0 * std::f32::consts::PI;
    for (i, frame) in warmup_buf.iter_mut().enumerate() {
        let t = i as f32 / SAMPLE_RATE as f32;
        let sub = 0.36 * (two_pi * 65.41 * t).sin();
        let chord = 0.24 * (two_pi * 130.81 * t).sin()
            + 0.20 * (two_pi * 196.00 * t).sin()
            + 0.22 * (two_pi * 261.63 * t).sin()
            + 0.18 * (two_pi * 392.00 * t).sin()
            + 0.16 * (two_pi * 523.25 * t).sin()
            + 0.14 * (two_pi * 987.77 * t).sin();
        let side = 0.20 * (two_pi * 440.0 * t).cos() + 0.16 * (two_pi * 2900.0 * t).cos();
        let air = 0.15 * (two_pi * 7600.0 * t).sin();
        frame[0] = (frame[0] * 0.40 + sub + chord * 0.72 + side + air * 0.85).clamp(-1.0, 1.0);
        frame[1] = (frame[1] * 0.40 + sub * 0.94 + chord * 0.68 - side * 0.70 + air).clamp(-1.0, 1.0);
    }
    analyzer.process_stereo_frames(&warmup_buf);
    let mut step_buf = vec![[0.0_f32; 2]; 2048];
    let mut snap = rx.read().clone();

    let mut active_dsp = DspChainState::default();
    active_dsp.dsp_bypass = false;
    active_dsp.dbfb_enabled = false;
    active_dsp.soundfield = SoundfieldVenue::Bypass.default_params();
    renderer.sync_dsp_state(&active_dsp);
    renderer.set_master_volume_norm(0.76);

    let dummy_tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("wave11_warmup_out"),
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

    let mut app = SonoraApp::new_headless(SAMPLE_RATE, SynthSignalMode::ReferenceMasterMix, None, false);
    let units = [
        ("glacier", "glacier"),
        ("tungsten", "tungsten"),
        ("obsidian", "obsidian"),
        ("prism-silk", "prism_silk"),
        ("dieter", "dieter"),
        ("classic-hifi", "classic_hifi"),
    ];

    for (id, slug) in units {
        let p_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == id)
            .ok_or_else(|| format!("missing preset {id}"))?;
        let preset = &PRESET_CATALOG[p_idx];
        renderer.load_preset(preset)?;
        app.select_preset(p_idx);
        app.sync_renderer_params(&mut renderer);
        let warmup_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);

        // 28 warm-up frames (>= 24) feeding live dynamic stereo audio
        for step in 0..28usize {
            synth.fill_stereo(&mut step_buf);
            let phase = step as f32 * 0.42;
            let sweep_hz = 1100.0 + 5400.0 * (phase * 0.8).sin().abs();
            let burst = if step % 3 == 0 { 0.40 } else { 0.18 };
            for (i, frame) in step_buf.iter_mut().enumerate() {
                let t = i as f32 / SAMPLE_RATE as f32;
                let sub = 0.36 * (two_pi * 55.0 * t).sin() + 0.24 * (two_pi * 110.0 * t).sin();
                let mids = 0.22 * (two_pi * 261.63 * t).sin()
                    + 0.20 * (two_pi * 329.63 * t).sin()
                    + 0.22 * (two_pi * 440.0 * t).sin()
                    + 0.18 * (two_pi * 880.0 * t).sin();
                let q_l = 0.22 * (two_pi * 392.0 * t).sin() + burst * (two_pi * sweep_hz * t).sin();
                let q_r = 0.22 * (two_pi * 392.0 * t).cos() + burst * (two_pi * (sweep_hz * 1.12) * t).sin();
                let hi = 0.18 * (two_pi * 8400.0 * t).sin();
                frame[0] = (frame[0] * 0.35 + sub + mids * 0.72 + q_l * 0.76 + hi).clamp(-1.0, 1.0);
                frame[1] = (frame[1] * 0.35 + sub * 0.90 + mids * 0.68 + q_r * 0.76 + hi * 0.88).clamp(-1.0, 1.0);
            }
            analyzer.process_stereo_frames(&step_buf);
            snap = rx.read().clone();
            let _ = renderer.render_to_view(
                &dummy_view,
                1920,
                1080,
                &warmup_cam,
                &snap,
                |_, _, _, _, _, _| {},
            );
        }

        let ui_state = StudioUiState {
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            audio_device_label: "Ref Stereo Mix".into(),
            dsp_bypass: false,
            eq_overlay: EqOverlayMode::Off,
            quality: renderer.quality,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
            tuning_params: app.ui_state.tuning_params.clone(),
            ..Default::default()
        };

        let mut tripod_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        tripod_cam.tick(0.0);
        let mut askew_cam = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        askew_cam.yaw_rad = 32.0_f32.to_radians();
        askew_cam.pitch_rad = -20.0_f32.to_radians();
        askew_cam.distance = preset.tripod.distance * 0.95;
        askew_cam.pan_pixels(36.0, -14.0, 1080.0);

        for (pose_tag, cam) in [("tripod", &tripod_cam), ("askew", &askew_cam)] {
            let (rgba, tel) =
                renderer.render_offscreen_rgba(1920, 1080, cam, &snap, |dev, q, enc, view, uw, uh| {
                    ui.render(dev, q, enc, view, uw, uh, &ui_state, &snap);
                })?;
            let non_fin = renderer.count_non_finite_hdr_clean_pixels()?;
            if non_fin > 0 {
                return Err(format!("wave11_{slug}_{pose_tag}: {non_fin} non-finite HDR pixels"));
            }

            let mut cyan_px = 0usize;
            let mut amber_px = 0usize;
            let mut green_px = 0usize;
            let mut coral_px = 0usize;
            let mut white_px = 0usize;
            let mut chroma_px = 0usize;
            for px in rgba.chunks_exact(4) {
                let (r, g, b) = (px[0], px[1], px[2]);
                if g > 110 && b > 120 && b > r.saturating_add(25) {
                    cyan_px += 1;
                }
                if r > 150 && g > 80 && r > b.saturating_add(45) {
                    amber_px += 1;
                }
                if g > 110 && g > r.saturating_add(25) && g > b.saturating_add(15) {
                    green_px += 1;
                }
                if r > 150 && g < 110 && b < 95 {
                    coral_px += 1;
                }
                if r > 170 && g > 170 && b > 170 {
                    white_px += 1;
                }
                let mx = r.max(g).max(b);
                let mn = r.min(g).min(b);
                if mx > 90 && mx - mn > 35 {
                    chroma_px += 1;
                }
            }

            match id {
                "glacier" if cyan_px < 2_500 || white_px < 300 => {
                    return Err(format!(
                        "wave11_{slug}_{pose_tag}: insufficient glacier sapphire pixels (cyan={cyan_px}, white={white_px})"
                    ));
                }
                "tungsten" if amber_px < 1_500 => {
                    return Err(format!(
                        "wave11_{slug}_{pose_tag}: insufficient tungsten blackbody amber pixels (amber={amber_px})"
                    ));
                }
                "obsidian" if white_px < 500 => {
                    return Err(format!(
                        "wave11_{slug}_{pose_tag}: insufficient obsidian spline pixels (white={white_px})"
                    ));
                }
                "prism-silk" if chroma_px < 2_500 => {
                    return Err(format!(
                        "wave11_{slug}_{pose_tag}: insufficient prism-silk chromatic ribbon pixels (chroma={chroma_px})"
                    ));
                }
                "dieter" if green_px < 1_200 => {
                    return Err(format!(
                        "wave11_{slug}_{pose_tag}: insufficient dieter LED die pixels (green={green_px}, amber={amber_px})"
                    ));
                }
                "classic-hifi" if cyan_px < 1_500 => {
                    return Err(format!(
                        "wave11_{slug}_{pose_tag}: insufficient classic-hifi VFD pixels (cyan={cyan_px}, coral={coral_px})"
                    ));
                }
                _ => {}
            }

            let out_s = format!("artifacts/renders/wave11_{slug}_{pose_tag}.png");
            SonoraRenderer::save_rgba_png(Path::new(&out_s), 1920, 1080, &rgba)?;
            println!(
                "[PASS] Render {out_s} ({} DC, {} tris, {:.2} MB preset, cyan={cyan_px}, amber={amber_px}, green={green_px}, coral={coral_px}, white={white_px}, chroma={chroma_px})",
                tel.draw_calls,
                tel.triangles,
                renderer.vram.active_preset_bytes as f64 / (1024.0 * 1024.0)
            );
        }
    }

    println!(
        "[PASS] Wave 11 1080p PNG audit renders completed in {:.2}s",
        t0.elapsed().as_secs_f64()
    );
    Ok(())
}
