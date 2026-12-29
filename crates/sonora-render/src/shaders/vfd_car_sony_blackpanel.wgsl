// 7-Color High-Contrast FL Dot-Matrix Spectrum & DSO Spatial Arc Compute Shader
// Target: 1024x256 Rgba16Float — 2000 Sony CDX-M600 "Black Panel"

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CarWave04OelUniform {
    levels_32: array<vec4<f32>, 8>,
    peaks_32: array<vec4<f32>, 8>,
    eq_curve_32: array<vec4<f32>, 8>,
    peq_12: array<vec4<f32>, 3>,
    status_a: vec4<f32>, // [dbfb_on, dbfb_gain_norm, surround_on, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_meter, r_meter]
    anim: vec4<f32>,     // [anim_time_sec, beat_phase, transient_env, stereo_width]
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_oel: CarWave04OelUniform;

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn safe_fin3(v: vec3<f32>) -> vec3<f32> {
    return vec3<f32>(safe_fin(v.x), safe_fin(v.y), safe_fin(v.z));
}

fn apply_cohort_a_optics(raw_in: vec3<f32>, gid: vec3<u32>, dims: vec2<u32>, tuning: vec4<f32>, is_oel: bool) -> vec3<f32> {
    var col = max(safe_fin3(raw_in), vec3<f32>(0.0));
    let core_ctrl = clamp(safe_fin(tuning.x), 0.0, 1.0);
    let grid_ctrl = clamp(safe_fin(tuning.y), 0.0, 1.0);
    let mesh_ctrl = clamp(safe_fin(tuning.z), 0.0, 1.0);

    let px = f32(gid.x);
    let py = f32(gid.y);
    let fw = max(f32(dims.x), 1.0);
    let fh = max(f32(dims.y), 1.0);
    let inset_x = min(BEZEL_SAFE_INSET_PX, fw * 0.06);
    let inset_y = min(BEZEL_SAFE_INSET_PX, fh * 0.11);
    let in_safe = px >= inset_x && px <= fw - inset_x && py >= inset_y && py <= fh - inset_y;

    // Signal-excited etched-glass graticule resting at 6% and brightening to 24%..28% near active energy
    if (in_safe) {
        let ux = (px - inset_x) / max(fw - 2.0 * inset_x, 1.0);
        let uy = (fh - inset_y - py) / max(fh - 2.0 * inset_y, 1.0);
        let bin_x = i32(clamp(ux * 108.0, 0.0, 127.0));
        let band_e = clamp(safe_fin(textureLoad(t_audio_data, vec2<i32>(bin_x, 1), 0).b), 0.0, 1.0) * PLOT_HEADROOM_CAP;
        let h_line = abs(fract(uy * 4.0) - 0.5) < 0.012;
        let v_line = abs(fract(ux * 8.0) - 0.5) < 0.008;
        if ((h_line || v_line) && uy >= 0.08 && uy <= PLOT_HEADROOM_CAP && max(col.r, max(col.g, col.b)) < 0.18) {
            let near_e = exp(-abs(uy - band_e) * 5.5) * band_e;
            let grat_i = mix(0.06, 0.27, clamp(near_e * (0.45 + 1.05 * grid_ctrl), 0.0, 1.0));
            let grat_tint = select(vec3<f32>(0.24, 0.72, 0.68), vec3<f32>(0.30, 0.68, 0.96), is_oel);
            col += grat_tint * grat_i * 0.35;
        }
    }

    // Incandescent core desaturation toward crisp white while preserving saturated phosphor envelope
    let peak_c = max(col.r, max(col.g, col.b));
    let hot_drive = smoothstep(0.65, 2.20, peak_c);
    let desat = clamp(core_ctrl * hot_drive * 0.62, 0.0, 0.46);
    let hot_white = vec3<f32>(1.00, 0.98, 0.95) * peak_c;
    col = mix(col, hot_white, desat);

    // Subtle hexagonal anode micro-mesh (VFD/FL) or fine dot-pitch pixel matrix (OEL)
    if (is_oel) {
        let px_g = (gid.x & 1u) == 0u;
        let py_g = (gid.y & 1u) == 0u;
        let pitch_atten = select(1.0, 1.0 - 0.14 * (0.35 + 0.65 * mesh_ctrl), px_g || py_g);
        col *= pitch_atten;
    } else {
        let hx = (gid.x + (gid.y & 2u)) & 3u;
        let hy = gid.y & 3u;
        let hex_atten = select(1.0, 1.0 - 0.13 * (0.35 + 0.65 * mesh_ctrl), hx == 0u || hy == 0u);
        col *= hex_atten;
    }

    // Soft outer bezel lip safety attenuation keeping edge text/ticks clear of recessed frames
    let safe_lip = select(0.28, 1.0, px >= inset_x * 0.45 && px <= fw - inset_x * 0.45 && py >= inset_y * 0.40 && py <= fh - inset_y * 0.40);
    return clamp(col * safe_lip, vec3<f32>(0.0), vec3<f32>(16.0));
}


fn read32(arr: array<vec4<f32>, 8>, i: i32) -> f32 {
    let idx = clamp(i, 0, 31);
    let v = arr[idx / 4];
    switch (idx % 4) {
        case 0: { return v.x; }
        case 1: { return v.y; }
        case 2: { return v.z; }
        default: { return v.w; }
    }
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 45u:  { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 48u:  { return vec2<u32>(0x1513110Eu, 0x0E1119u); } // 0
        case 54u:  { return vec2<u32>(0x1E10110Eu, 0x0E1111u); } // 6
        case 65u:  { return vec2<u32>(0x1F11110Eu, 0x111111u); } // A
        case 66u:  { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u:  { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u:  { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 77u:  { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 79u:  { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 83u:  { return vec2<u32>(0x0E10100Fu, 0x1E0101u); } // S
        case 88u:  { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 183u: { return vec2<u32>(0x0C0C0000u, 0x000000u); } // ·
        default:   { return vec2<u32>(0u, 0u); }
    }
}

fn read_dot(code: u32, col_i: i32, row_i: i32) -> f32 {
    if (col_i < 0 || col_i > 4 || row_i < 0 || row_i > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let b = select((bits.y >> (u32(row_i - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row_i) * 8u)) & 0xFFu, row_i < 4);
    return select(0.0, 1.0, ((b >> u32(4 - col_i)) & 1u) == 1u);
}

fn draw_m600_text(px: f32, py: f32, ox: f32, oy: f32, cell: f32, gap: f32, count: i32, kind: i32) -> vec2<f32> {
    let pitch = cell * 5.0 + gap;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= cell * 7.0) { return vec2<f32>(0.0); }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= count) { return vec2<f32>(0.0); }
    let cx = lx - f32(ci) * pitch;
    if (cx >= cell * 5.0) { return vec2<f32>(0.0); }
    let fx = fract(cx / cell);
    let fy = fract(ly / cell);
    let in_dot = 1.0 - smoothstep(0.32, 0.52, length(vec2<f32>(fx - 0.5, fy - 0.5)));
    var ch = 32u;
    if (kind == 0) {
        // "CDX-M600 · D-BASS" (17)
        switch (ci) {
            case 0:  { ch = 67u; } case 1:  { ch = 68u; } case 2:  { ch = 88u; } case 3:  { ch = 45u; }
            case 4:  { ch = 77u; } case 5:  { ch = 54u; } case 6:  { ch = 48u; } case 7:  { ch = 48u; }
            case 8:  { ch = 32u; } case 9:  { ch = 183u; } case 10: { ch = 32u; } case 11: { ch = 68u; }
            case 12: { ch = 45u; } case 13: { ch = 66u; } case 14: { ch = 65u; } case 15: { ch = 83u; }
            case 16: { ch = 83u; } default: {}
        }
    } else {
        // "DSO" (3)
        switch (ci) {
            case 0: { ch = 68u; } case 1: { ch = 83u; } case 2: { ch = 79u; } default: {}
        }
    }
    return vec2<f32>(in_dot, read_dot(ch, i32(floor(cx / cell)), i32(floor(ly / cell))) * in_dot);
}

// 7-color Sony FL high-contrast palette from low cobalt-cyan -> emerald -> amber -> blazing coral-magenta
fn sony_fl_color(h: f32) -> vec3<f32> {
    if (h < 0.16) {
        return vec3<f32>(0.14, 0.42, 1.00); // cobalt
    } else if (h < 0.34) {
        return vec3<f32>(0.08, 0.92, 1.00); // electric cyan
    } else if (h < 0.52) {
        return vec3<f32>(0.12, 1.00, 0.56); // emerald
    } else if (h < 0.68) {
        return vec3<f32>(0.68, 1.00, 0.22); // lime-gold
    } else if (h < 0.82) {
        return vec3<f32>(1.00, 0.68, 0.10); // amber
    } else if (h < 0.92) {
        return vec3<f32>(1.00, 0.33, 0.16); // coral
    }
    return vec3<f32>(1.00, 0.14, 0.48); // blazing coral-magenta
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1024.0, _fh / 256.0);
    let px = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 512.0;
    let py = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 128.0;
    if (px < 0.0 || px >= 1024.0 || py < 0.0 || py >= 256.0) {
        let _mg = select(1.0, 0.92, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.003, 0.006, 0.009) * _mg, 1.0));
        return;
    }
    let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims);

    // Pure pitch-obsidian black-panel substrate so glowing FL spectrum floats in stealth black glass
    let bg = vec3<f32>(0.0006, 0.0010, 0.0018);
    let cyan = vec3<f32>(0.10, 0.94, 1.00);
    let emerald = vec3<f32>(0.12, 1.00, 0.58);
    let magenta = vec3<f32>(1.00, 0.16, 0.52);
    let amber = vec3<f32>(1.00, 0.68, 0.12);

    // Fine dot-matrix anode mesh mask
    let mesh_x = gid.x & 3u;
    let mesh_y = gid.y & 3u;
    let mesh_mask = select(1.0, 0.72, mesh_x == 3u || mesh_y == 3u);

    var col = bg;

    // Header telemetry: "CDX-M600 · D-BASS"
    let hdr = draw_m600_text(px, py, 34.0, 14.0, 3.0, 4.4, 17, 0);
    if (hdr.x > 0.5 && hdr.y > 0.5) {
        col = cyan * 2.25 * mesh_mask;
    }

    // D-BASS 3-step live bar indicator beside header
    let dbass_on = u_oel.status_a.x > 0.5;
    let dbass_lv = clamp(u_oel.status_a.y, 0.0, 1.0);
    for (var s = 0; s < 3; s = s + 1) {
        let sx0 = 408.0 + f32(s) * 28.0;
        let sy0 = 16.0 + f32(2 - s) * 4.0;
        let sy1 = 35.0;
        if (px >= sx0 && px <= sx0 + 20.0 && py >= sy0 && py <= sy1) {
            let step_lit = dbass_on && (f32(s) / 3.0 <= dbass_lv + 0.15);
            let step_col = select(amber * 0.18, mix(emerald, magenta, f32(s) * 0.45) * 2.55, step_lit);
            col = step_col * mesh_mask;
        }
    }

    // Header separator glow line
    if (py >= 48.0 && py < 50.0 && px >= 28.0 && px <= 996.0) {
        col = cyan * 0.36;
    }

    // 13-band wide-bar 3D isometric dot-matrix FL spectrum analyzer
    let rx0 = 34.0;
    let rw = 715.0;
    let top_y = 62.0;
    let bot_y = 232.0;
    if (px >= rx0 && px < rx0 + rw && py >= top_y && py <= bot_y) {
        let col_pitch = rw / 13.0;
        let lx = px - rx0;
        let bi = i32(clamp(floor(lx / col_pitch), 0.0, 12.0));
        let bx = fract(lx / col_pitch);

        let lv = clamp(read32(u_oel.levels_32, bi), 0.0, 0.98);
        let pk = clamp(max(read32(u_oel.peaks_32, bi), lv), lv, 1.0);

        let ny = (bot_y - py) / (bot_y - top_y);
        let segs = 14.0;
        let seg_f = fract(ny * segs);
        let seg_i = floor(ny * segs);
        let seg_thr = (seg_i + 0.5) / segs;

        if (seg_f > 0.16 && seg_f < 0.86) {
            let base_c = sony_fl_color(seg_thr);
            let lit = seg_thr <= lv;
            let is_peak = (pk > 0.004) && abs(seg_thr - pk) < (0.55 / segs);
            let in_front = bx > 0.08 && bx < 0.72;
            let in_side = bx >= 0.72 && bx < 0.86;
            // Subtle isometric slant on right extrusion flank
            let side_shift = (bx - 0.72) / 0.14;
            let ny_iso = ((bot_y - py) - side_shift * 5.0) / (bot_y - top_y);
            let iso_thr = (floor(ny_iso * segs) + 0.5) / segs;
            let iso_lit = iso_thr >= 0.0 && iso_thr <= lv && fract(ny_iso * segs) > 0.16 && fract(ny_iso * segs) < 0.86;

            if (in_front) {
                if (is_peak) {
                    col = magenta * 3.15 * mesh_mask;
                } else if (lit) {
                    // Brighter 3D isometric top bevel cap on each segment
                    let bevel_boost = select(2.05, 2.75, seg_f > 0.68);
                    col = base_c * bevel_boost * mesh_mask;
                } else {
                    col = base_c * 0.032;
                }
            } else if (in_side && iso_lit) {
                col = sony_fl_color(iso_thr) * 0.88 * mesh_mask;
            }
        }
    }

    // Bottom horizontal base line under the 13 wide bars
    if (py >= 235.0 && py < 238.0 && px >= rx0 && px <= rx0 + rw) {
        col = cyan * 0.95;
    }

    // Right-flank DSO (Dynamic Soundstage Organizer) spatial arc indicator
    let dso_cx = 882.0;
    let dso_cy = 198.0;
    let dso_on = u_oel.status_a.z > 0.5;
    let width_f = clamp(u_oel.anim.w, 0.4, 1.4);
    let anim_t = u_oel.anim.x;

    if (px >= 770.0 && px <= 994.0 && py >= 60.0 && py <= 236.0) {
        // Soundstage horizon baseline
        if (abs(py - dso_cy) < 1.8 && abs(px - dso_cx) < 96.0) {
            col = emerald * 1.15;
        }
        // "DSO" badge inside indicator
        let dso_txt = draw_m600_text(px, py, 845.0, 206.0, 3.0, 4.0, 3, 1);
        if (dso_txt.x > 0.5 && dso_txt.y > 0.5) {
            col = select(emerald * 0.65, emerald * 2.45, dso_on) * mesh_mask;
        }
        // 3 concentric elevating virtual soundstage arcs pulsing with stereo correlation
        let dx = (px - dso_cx) / (1.05 + 0.14 * width_f);
        let dy = dso_cy - py;
        if (dy > 0.0) {
            let rad = sqrt(dx * dx + dy * dy);
            let bp_g = smoothstep(0.002, 0.025, abs(u_oel.anim.y) + abs(u_oel.anim.z));
            let pulse = (0.5 + 0.5 * sin(anim_t * 3.0 + u_oel.anim.y * 6.283)) * bp_g;
            for (var k = 0; k < 3; k = k + 1) {
                let target_r = 34.0 + f32(k) * 27.0 + pulse * 3.5;
                let dist = abs(rad - target_r);
                if (dist < 2.8) {
                    let arc_c = select(emerald, select(cyan, magenta, k == 2), k == 1);
                    let intensity = select(0.45, 2.35 - f32(k) * 0.28, dso_on);
                    let glow = exp(-dist * dist * 0.48);
                    col = max(col, arc_c * glow * intensity * mesh_mask);
                }
            }
            // Center focal node dot at soundstage apex
            let apex_d = length(vec2<f32>(dx, dy - (64.0 + u_oel.anim.z * 16.0)));
            if (apex_d < 7.5) {
                col = max(col, amber * (1.0 - apex_d / 7.5) * 2.75);
            }
        }
    }

    // Subtle glass-edge fade keeps display seamlessly floating inside black glass
    let edge_fade = smoothstep(0.0, 0.025, uv.x) * smoothstep(1.0, 0.975, uv.x)
        * smoothstep(0.0, 0.04, uv.y) * smoothstep(1.0, 0.96, uv.y);
    let final_col = clamp(col * edge_fade, vec3<f32>(0.0), vec3<f32>(16.0));
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(final_col, gid, dims, u_oel.tuning, false), 1.0));
}
