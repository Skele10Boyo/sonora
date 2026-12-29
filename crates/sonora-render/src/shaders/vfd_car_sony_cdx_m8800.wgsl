// Bespoke 2004 Sony Xplod CDX-M8800 "Motion Blade" 8-Tone Ice-Blue / Crimson FL Shader
// Target: 1024x256 Rgba16Float

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CarWave05VfdUniform {
    levels_32: array<vec4<f32>, 8>,
    peaks_32: array<vec4<f32>, 8>,
    eq_curve_32: array<vec4<f32>, 8>,
    eq_nodes_16: array<vec4<f32>, 4>,
    status_a: vec4<f32>, // [dbfb_on, dbfb_gain_norm, surround_on, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_meter, r_meter]
    anim: vec4<f32>,     // [anim_time_sec, beat_phase, transient_env, stereo_width]
    stage_ta: vec4<f32>, // [fl_cm, fr_cm, eq_cursor_norm, mode_flags]
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w5: CarWave05VfdUniform;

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

fn read16(arr: array<vec4<f32>, 4>, i: i32) -> f32 {
    let idx = clamp(i, 0, 15);
    let v = arr[idx / 4];
    switch (idx % 4) {
        case 0: { return v.x; }
        case 1: { return v.y; }
        case 2: { return v.z; }
        default: { return v.w; }
    }
}

fn glyph5x7(code: u32) -> vec2<u32> {
    switch (code) {
        case 45u:  { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 48u:  { return vec2<u32>(0x1513110Eu, 0x0E1119u); } // 0
        case 50u:  { return vec2<u32>(0x0601110Eu, 0x1F1008u); } // 2
        case 55u:  { return vec2<u32>(0x0402011Fu, 0x080808u); } // 7
        case 56u:  { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 66u:  { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u:  { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u:  { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u:  { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 73u:  { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 77u:  { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 79u:  { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u:  { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 81u:  { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 83u:  { return vec2<u32>(0x0E10100Fu, 0x1E0101u); } // S
        case 88u:  { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 183u: { return vec2<u32>(0x000C0C00u, 0x000000u); } // ·
        default:   { return vec2<u32>(0u, 0u); }
    }
}

fn dot5x7(code: u32, col_i: i32, row_i: i32) -> f32 {
    if (col_i < 0 || col_i > 4 || row_i < 0 || row_i > 6) { return 0.0; }
    let bits = glyph5x7(code);
    let b = select((bits.y >> (u32(row_i - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row_i) * 8u)) & 0xFFu, row_i < 4);
    return select(0.0, 1.0, ((b >> u32(4 - col_i)) & 1u) == 1u);
}

fn draw_m88_str(px: f32, py: f32, ox: f32, oy: f32, cx_sz: f32, cy_sz: f32, gap: f32, count: i32, kind: i32) -> vec2<f32> {
    let pitch = cx_sz * 5.0 + gap;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= cy_sz * 7.0) { return vec2<f32>(0.0); }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= count) { return vec2<f32>(0.0); }
    let cx = lx - f32(ci) * pitch;
    if (cx >= cx_sz * 5.0) { return vec2<f32>(0.0); }
    let fx = fract(cx / cx_sz);
    let fy = fract(ly / cy_sz);
    let in_d = select(0.0, 1.0, fx > 0.14 && fx < 0.86 && fy > 0.14 && fy < 0.86);
    var ch = 32u;
    switch (kind) {
        case 0: { // "CDX-M8800" (9)
            switch (ci) {
                case 0: { ch = 67u; } case 1: { ch = 68u; } case 2: { ch = 88u; } case 3: { ch = 45u; }
                case 4: { ch = 77u; } case 5: { ch = 56u; } case 6: { ch = 56u; } case 7: { ch = 48u; }
                case 8: { ch = 48u; } default: {}
            }
        }
        case 1: { // "BBE MP · DSO II" (15)
            switch (ci) {
                case 0: { ch = 66u; } case 1: { ch = 66u; } case 2: { ch = 69u; } case 3: { ch = 32u; }
                case 4: { ch = 77u; } case 5: { ch = 80u; } case 6: { ch = 32u; } case 7: { ch = 183u; }
                case 8: { ch = 32u; } case 9: { ch = 68u; } case 10: { ch = 83u; } case 11: { ch = 79u; }
                case 12: { ch = 32u; } case 13: { ch = 73u; } case 14: { ch = 73u; } default: {}
            }
        }
        case 2: { // "EQ7" (3)
            switch (ci) { case 0: { ch = 69u; } case 1: { ch = 81u; } case 2: { ch = 55u; } default: {} }
        }
        default: {}
    }
    return vec2<f32>(in_d, dot5x7(ch, i32(floor(cx / cx_sz)), i32(floor(ly / cy_sz))) * in_d);
}

// 8-tone quantized high-voltage Sony ice-blue / frost-white / crimson FL ramp
fn fl_8tone(h: f32) -> vec3<f32> {
    let tone = clamp(i32(floor(h * 8.0)), 0, 7);
    switch (tone) {
        case 0:  { return vec3<f32>(0.05, 0.28, 0.78); } // deep cobalt
        case 1:  { return vec3<f32>(0.08, 0.48, 0.96); } // electric blue
        case 2:  { return vec3<f32>(0.14, 0.66, 1.00); } // Sony ice-blue
        case 3:  { return vec3<f32>(0.22, 0.78, 1.00); } // #38c8ff bright ice-blue
        case 4:  { return vec3<f32>(0.56, 0.88, 1.00); } // frost cyan
        case 5:  { return vec3<f32>(0.88, 0.96, 1.00); } // blue-white
        case 6:  { return vec3<f32>(1.00, 0.36, 0.42); } // crimson highlight
        default: { return vec3<f32>(1.00, 0.157, 0.235); } // #ff283c blazing crimson
    }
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
    let bg = vec3<f32>(0.0010, 0.0016, 0.0032);
    let ice_blue = vec3<f32>(0.220, 0.784, 1.000);  // #38c8ff
    let frost_white = vec3<f32>(0.910, 0.965, 1.000);
    let crimson = vec3<f32>(1.000, 0.157, 0.235);   // #ff283c

    let mesh_mask = select(1.0, 0.74, (gid.x & 3u) == 3u || (gid.y & 3u) == 3u);
    var col = bg;

    // Header telemetry (shifted down clear of top bezel overhang in askew view)
    let hdr_l = draw_m88_str(px, py, 36.0, 24.0, 2.8, 3.6, 4.2, 9, 0);
    if (hdr_l.x > 0.5 && hdr_l.y > 0.5) {
        col = frost_white * 2.05 * mesh_mask;
    }
    let bbe_on = u_w5.status_a.x > 0.5;
    let dso_on = u_w5.status_a.z > 0.5;
    let hdr_r = draw_m88_str(px, py, 680.0, 25.0, 2.4, 3.2, 3.6, 15, 1);
    if (hdr_r.x > 0.5 && hdr_r.y > 0.5) {
        col = select(ice_blue * 1.25, crimson * 2.45, px > 835.0 && dso_on) * mesh_mask;
    }
    if (bbe_on && px >= 660.0 && px <= 671.0 && py >= 28.0 && py <= 43.0) {
        col = crimson * 2.55;
    }
    if (py >= 56.0 && py < 58.0 && px >= 32.0 && px <= 992.0) {
        col = mix(ice_blue, crimson, (px - 32.0) / 960.0) * 0.65;
    }

    // 14-Band Isometric 3D Bar & Ribbon Spectrum Analyzer
    let rx0 = 36.0;
    let rw = 686.0;
    let top_y = 68.0;
    let bot_y = 222.0;
    if (px >= rx0 && px < rx0 + rw && py >= top_y && py <= bot_y) {
        let col_pitch = rw / 14.0; // 49 px/band
        let lx = px - rx0;
        let bi = i32(clamp(floor(lx / col_pitch), 0.0, 13.0));
        let bx = fract(lx / col_pitch);

        let lv = clamp(read32(u_w5.levels_32, bi), 0.0, 0.98);
        let pk = clamp(max(read32(u_w5.peaks_32, bi), lv), lv, 1.0);

        let ny = (bot_y - py) / (bot_y - top_y);
        let segs = 16.0;
        let seg_f = fract(ny * segs);
        let seg_thr = (floor(ny * segs) + 0.5) / segs;

        if (seg_f > 0.14 && seg_f < 0.86) {
            let in_front = bx > 0.08 && bx < 0.70;
            let in_side = bx >= 0.70 && bx < 0.86;
            let base_c = fl_8tone(seg_thr);

            if (in_front) {
                if ((pk > 0.004) && abs(seg_thr - pk) < (0.55 / segs)) {
                    col = crimson * 2.85 * mesh_mask;
                } else if (seg_thr <= lv) {
                    let cap_boost = select(1.05, 1.48, seg_f > 0.66);
                    col = base_c * cap_boost * mesh_mask;
                } else {
                    col = ice_blue * 0.032;
                }
            } else if (in_side) {
                let side_t = (bx - 0.70) / 0.16;
                let ny_iso = ((bot_y - py) - side_t * 6.5) / (bot_y - top_y);
                let iso_thr = (floor(ny_iso * segs) + 0.5) / segs;
                if (iso_thr >= 0.0 && iso_thr <= lv && fract(ny_iso * segs) > 0.14 && fract(ny_iso * segs) < 0.86) {
                    col = fl_8tone(iso_thr) * 0.52 * mesh_mask;
                }
            }
        }

        // Dynamic crest ribbon connecting adjacent band peaks
        let u_x = lx / rw;
        let bf = u_x * 13.0;
        let b0 = i32(clamp(floor(bf), 0.0, 13.0));
        let b1 = min(b0 + 1, 13);
        let r_lv = mix(read32(u_w5.levels_32, b0), read32(u_w5.levels_32, b1), fract(bf));
        let rib_y = bot_y - clamp(r_lv, 0.0, 0.96) * (bot_y - top_y);
        let dy_rib = abs(py - rib_y);
        if (dy_rib < 3.6) {
            col = max(col, ice_blue * exp(-dy_rib * dy_rib * 0.45) * 1.95);
        }
    }

    if (py >= 226.0 && py < 229.0 && px >= rx0 && px <= rx0 + rw) {
        col = ice_blue * 0.85;
    }

    // Right panel: EQ7 7-Band Curve Graphic (label cleanly above slider area)
    let ex0 = 750.0;
    let ew = 240.0;
    let etop = 96.0;
    let ebot = 222.0;
    let emid = 0.5 * (etop + ebot);
    let eq7_lbl = draw_m88_str(px, py, ex0 + 10.0, 68.0, 2.4, 3.0, 3.4, 3, 2);
    if (eq7_lbl.x > 0.5 && eq7_lbl.y > 0.5) {
        col = crimson * 2.45 * mesh_mask;
    }
    if (px >= ex0 && px <= ex0 + ew && py >= etop && py <= ebot) {
        if (abs(py - emid) < 1.2 && (gid.x & 7u) < 4u) {
            col = ice_blue * 0.36;
        }
        let u_e = (px - ex0) / ew;
        let cf = u_e * 31.0;
        let ci0 = i32(floor(cf));
        let ci1 = min(ci0 + 1, 31);
        let eq_v = mix(read32(u_w5.eq_curve_32, ci0), read32(u_w5.eq_curve_32, ci1), fract(cf));
        let curve_y = emid - eq_v * 52.0;
        let dy_c = abs(py - curve_y);
        if (dy_c < 5.0) {
            col = max(col, ice_blue * exp(-dy_c * dy_c * 0.30) * 1.95);
        }
        for (var k = 0; k < 7; k = k + 1) {
            let kx = ex0 + 18.0 + f32(k) * 34.0;
            let ky = emid - read16(u_w5.eq_nodes_16, k) * 52.0;
            if (abs(px - kx) < 1.6 && py >= etop + 4.0 && py <= ebot - 4.0) {
                col = max(col, ice_blue * 0.24);
            }
            if (abs(px - kx) < 7.5 && abs(py - ky) < 4.5) {
                col = max(col, crimson * 2.75 * mesh_mask);
            }
        }
    }

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_w5.tuning, false), 1.0));
}
