// Bespoke Panoramic 15-Band 3D-Stepped + Mirrored Reflection Waterfall VFD Shader
// Target: 1024x384 Rgba16Float — Sony MHC-99ES Bi-Amped Component Spectrum Mini-Stack

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct SonyWave02VfdUniform {
    levels_24: array<vec4<f32>, 6>,
    peaks_24: array<vec4<f32>, 6>,
    eq_markers_24: array<vec4<f32>, 6>,
    eq_curve_32: array<vec4<f32>, 8>,
    status_a: vec4<f32>, // [dbfb_active, dbfb_gain_norm, surround_active, venue_code]
    status_b: vec4<f32>,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_scan_contrast, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: SonyWave02VfdUniform;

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


fn read24(arr: array<vec4<f32>, 6>, i: i32) -> f32 {
    let idx = clamp(i, 0, 23);
    return arr[idx / 4][idx % 4];
}

fn read32(arr: array<vec4<f32>, 8>, i: i32) -> f32 {
    let idx = clamp(i, 0, 31);
    return arr[idx / 4][idx % 4];
}

fn sample_eq_curve(u: f32) -> f32 {
    let f = clamp(u, 0.0, 1.0) * 31.0;
    let i0 = i32(floor(f));
    let i1 = min(i0 + 1, 31);
    return mix(read32(u_vfd.eq_curve_32, i0), read32(u_vfd.eq_curve_32, i1), fract(f));
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 48u: { return vec2<u32>(0x1B19110Eu, 0x0E1113u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 57u: { return vec2<u32>(0x0F11110Eu, 0x0C0201u); } // 9
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0F1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 183u: { return vec2<u32>(0x0C0C0000u, 0x000000u); } // ·
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn sample_dot(code: u32, col: i32, row: i32) -> f32 {
    if (col < 0 || col > 4 || row < 0 || row > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let byte = select((bits.y >> (u32(row - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row) * 8u)) & 0xFFu, row < 4);
    return select(0.0, 1.0, ((byte >> u32(4 - col)) & 1u) == 1u);
}

fn draw_str(px: f32, py: f32, ox: f32, oy: f32, cell: f32, gap: f32, count: i32, kind: i32) -> vec2<f32> {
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
        // "MHC-99ES · 15-BAND" (18)
        switch (ci) {
            case 0: { ch = 77u; } case 1: { ch = 72u; } case 2: { ch = 67u; } case 3: { ch = 45u; }
            case 4: { ch = 57u; } case 5: { ch = 57u; } case 6: { ch = 69u; } case 7: { ch = 83u; }
            case 8: { ch = 32u; } case 9: { ch = 183u; } case 10: { ch = 32u; } case 11: { ch = 49u; }
            case 12: { ch = 53u; } case 13: { ch = 45u; } case 14: { ch = 66u; } case 15: { ch = 65u; }
            case 16: { ch = 78u; } case 17: { ch = 68u; } default: {}
        }
    } else if (kind == 1) {
        // "DBFB HIGH" (9)
        switch (ci) {
            case 0: { ch = 68u; } case 1: { ch = 66u; } case 2: { ch = 70u; } case 3: { ch = 66u; }
            case 4: { ch = 32u; } case 5: { ch = 72u; } case 6: { ch = 73u; } case 7: { ch = 71u; }
            case 8: { ch = 72u; } default: {}
        }
    } else {
        // "HALL" (4)
        switch (ci) {
            case 0: { ch = 72u; } case 1: { ch = 65u; } case 2: { ch = 76u; } case 3: { ch = 76u; }
            default: {}
        }
    }
    return vec2<f32>(in_dot, sample_dot(ch, i32(floor(cx / cell)), i32(floor(ly / cell))) * in_dot);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1024.0, _fh / 384.0);
    let px = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 512.0;
    let py = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 192.0;
    if (px < 0.0 || px >= 1024.0 || py < 0.0 || py >= 384.0) {
        let _mg = select(1.0, 0.92, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.003, 0.006, 0.009) * _mg, 1.0));
        return;
    }
    let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims);

    let bg = vec3<f32>(0.0020, 0.0068, 0.0085);
    let emerald = vec3<f32>(0.180, 0.968, 0.745); // #2ef7be
    let rim_cyan = vec3<f32>(0.14, 0.72, 0.96);
    let coral = vec3<f32>(1.000, 0.298, 0.149);   // #ff4c26
    let filament = vec3<f32>(0.92, 0.36, 0.12);

    let gx = (gid.x + (gid.y & 2u)) & 3u;
    let gy = gid.y & 3u;
    let mesh_mask = select(1.0, 0.90, gx == 0u || gy == 0u);
    let fil = filament * (
        exp(-pow((uv.y - 0.18) * 180.0, 2.0))
        + exp(-pow((uv.y - 0.44) * 180.0, 2.0))
        + exp(-pow((uv.y - 0.74) * 180.0, 2.0))
    ) * 0.22;

    var col = bg;

    // Header bar
    let th = draw_str(px, py, 30.0, 16.0, 2.8, 4.4, 18, 0);
    if (th.x > 0.5) { col = mix(bg + emerald * 0.05, emerald * 2.05, th.y) * mesh_mask; }

    let dbfb_on = u_vfd.status_a.x > 0.5;
    if (px >= 560.0 && px <= 764.0 && py >= 12.0 && py <= 42.0) {
        let on_bdr = px < 562.0 || px > 762.0 || py < 14.0 || py > 40.0;
        if (on_bdr) { col += select(emerald * 0.20, coral * 2.2, dbfb_on); }
        let td = draw_str(px, py, 582.0, 18.0, 2.3, 3.6, 9, 1);
        if (td.x > 0.5) { col = mix(bg + coral * 0.05, select(emerald * 0.8, coral * 2.6, dbfb_on), td.y) * mesh_mask; }
    }

    let hall_on = u_vfd.status_a.z > 0.5;
    if (px >= 786.0 && px <= 992.0 && py >= 12.0 && py <= 42.0) {
        let on_bdr = px < 788.0 || px > 990.0 || py < 14.0 || py > 40.0;
        if (on_bdr) { col += select(emerald * 0.20, emerald * 2.1, hall_on); }
        let tv = draw_str(px, py, 850.0, 18.0, 2.3, 3.6, 4, 2);
        if (tv.x > 0.5) { col = mix(bg + emerald * 0.05, select(emerald * 0.8, emerald * 2.3, hall_on), tv.y) * mesh_mask; }
    }

    if (py >= 52.0 && py < 54.0 && px >= 24.0 && px <= 1000.0) { col += emerald * 0.22; }

    // 15-Band 3D-Stepped Spectrum Analyzer + Lower Mirrored Reflection Waterfall
    let rx0 = 28.0;
    let rw = 968.0;
    let horizon = 252.0;
    let top_y = 70.0;
    let bot_y = 354.0;
    if (px >= rx0 && px < rx0 + rw && py >= top_y && py <= bot_y) {
        let lx = (px - rx0) / rw;
        let bi_f = floor(lx * 15.0);
        let bi = i32(clamp(bi_f, 0.0, 14.0));
        let bx = fract(lx * 15.0);

        let s_bin = i32(clamp((bi_f + 0.5) / 15.0 * 485.0, 0.0, 511.0));
        let raw_fft = safe_fin(textureLoad(t_audio_data, vec2<i32>(s_bin, 0), 0).b);
        let level = clamp(max(read24(u_vfd.levels_24, bi) * 0.90, raw_fft * 0.80), 0.0, 0.92);
        let peak = clamp(max(read24(u_vfd.peaks_24, bi), select(0.0, level + 0.06, level > 0.004)), level, 0.98);

        if (py <= horizon) {
            // Upper 3D-stepped front anode face + crisp cyan-blue right bevel side-wall
            let ny = (horizon - py) / (horizon - top_y);
            let segs = 20.0;
            let seg_y = fract(ny * segs);
            let seg_thr = (floor(ny * segs) + 0.5) / segs;

            if (seg_y > 0.18 && seg_y < 0.86) {
                let in_front = bx > 0.11 && bx < 0.78;
                let in_bevel = bx >= 0.78 && bx < 0.89;
                if (in_front) {
                    let lit = seg_thr <= level;
                    let is_pk = (peak > 0.004) && abs(seg_thr - peak) < (0.55 / segs);
                    var c = select(emerald * 0.055, emerald * (1.65 + 0.65 * seg_thr), lit);
                    if (seg_y > 0.74 && lit) { c += rim_cyan * 0.55; } // 3D top step highlight
                    if (is_pk) { c = coral * 2.95; }
                    col = bg + c * mesh_mask;
                } else if (in_bevel && seg_thr <= level) {
                    // 3D stepped side extrusion face
                    col = bg + rim_cyan * (0.68 + 0.25 * seg_thr) * mesh_mask;
                }
            }
        } else {
            // Mirrored lower reflection waterfall fading smoothly downward
            let ry = (py - horizon) / (bot_y - horizon);
            let refl_h = level * 0.86;
            let segs_r = 12.0;
            let seg_y = fract(ry * segs_r);
            let seg_thr = (floor(ry * segs_r) + 0.5) / segs_r;
            if (bx > 0.11 && bx < 0.84 && seg_y > 0.20 && seg_y < 0.84 && seg_thr <= refl_h) {
                let fade = (1.0 - ry * 0.78) * (1.0 - ry * 0.55);
                col = bg + mix(rim_cyan, emerald, 0.50) * (1.35 * fade + 0.14) * mesh_mask;
            }
        }
    }

    // Horizon line & subtle live EQ transfer curve overlay across bottom waterfall
    if (abs(py - horizon) < 1.5 && px >= 24.0 && px <= 1000.0) {
        col += emerald * 0.55;
    }
    if (px >= rx0 && px < rx0 + rw && py >= 268.0 && py <= 356.0) {
        let cu = (px - rx0) / rw;
        let cv = (356.0 - py) / 88.0;
        let eq_v = sample_eq_curve(cu);
        let ey = 0.5 + eq_v * 0.40;
        let glow = exp(-pow((cv - ey) * 32.0, 2.0));
        col += coral * glow * 1.45;
    }

    let bdr = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    if (bdr < 0.012) { col += emerald * 0.14; }

    col += fil;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(apply_cohort_a_optics(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), gid, dims, u_vfd.tuning, false), 1.0));
}
