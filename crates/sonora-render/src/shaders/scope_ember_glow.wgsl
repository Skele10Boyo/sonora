// Ember Glow — 48-Band Molten Harmonic Stage & Buoyant Spectral-Flux Micro-Ember Sparks
// Resolution: 1280 x 512 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const EMBER_BANDS: u32 = 48u;
const MAX_SPARKS: u32 = 96u;

struct ScopesWave14Uniform {
    params_a: vec4<f32>, // [harmonic_drive, draft_buoyancy, spark_flux, ember_mode]
    params_b: vec4<f32>, // [time_sec, hold_flag, flux_energy, avg_energy]
    aux_a: vec4<f32>,    // [peak_db, active_sparks, 0, 0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // DRIVE readout
    label_b: vec4<u32>,  // FLUX readout
    label_c: vec4<u32>,  // PEAK readout
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w14: ScopesWave14Uniform;
// [0..48): 48 harmonic bands [smooth_e, peak_e, flux_e, 0]
// [64..160): 96 buoyant ember spark pips [x_norm, y_norm, temp01, life01]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn blackbody_ember(t: f32) -> vec3<f32> {
    let u = clamp(t, 0.0, 1.0);
    let c0 = vec3<f32>(0.157, 0.027, 0.012); // #280703
    let c1 = vec3<f32>(0.784, 0.196, 0.055); // #c8320e
    let c2 = vec3<f32>(1.000, 0.627, 0.149); // #ffa026
    let c3 = vec3<f32>(1.380, 1.240, 0.960); // #fff4cc HDR crest
    if (u < 0.36) {
        return mix(c0, c1, u / 0.36);
    } else if (u < 0.74) {
        return mix(c1, c2, (u - 0.36) / 0.38);
    }
    return mix(c2, c3, (u - 0.74) / 0.26);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 35u: { return vec2<u32>(0x0A1F0A0Au, 0x0A0A1Fu); } // #
        case 37u: { return vec2<u32>(0x04021919u, 0x131308u); } // %
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 47u: { return vec2<u32>(0x04020101u, 0x101008u); } // /
        case 48u: { return vec2<u32>(0x1513110Eu, 0x0E1119u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); } // 2
        case 51u: { return vec2<u32>(0x0204021Fu, 0x0E1101u); } // 3
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 55u: { return vec2<u32>(0x0402011Fu, 0x080808u); } // 7
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 57u: { return vec2<u32>(0x0F11110Eu, 0x0C0201u); } // 9
        case 58u: { return vec2<u32>(0x000C0C00u, 0x000C0Cu); } // :
        case 65u: { return vec2<u32>(0x1F11110Eu, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0F1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 74u: { return vec2<u32>(0x02020207u, 0x0C1202u); } // J
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x13151911u, 0x111111u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); } // V
        case 87u: { return vec2<u32>(0x15111111u, 0x111B15u); } // W
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 89u: { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 90u: { return vec2<u32>(0x0402011Fu, 0x1F1008u); } // Z
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 109u: { return vec2<u32>(0x151A0000u, 0x111115u); } // m
        case 115u: { return vec2<u32>(0x100F0000u, 0x1E010Eu); } // s
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn sample_glyph_px(code: u32, col: i32, row: i32) -> f32 {
    if (col < 0 || col > 4 || row < 0 || row > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let byte_v = select((bits.y >> (u32(row - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row) * 8u)) & 0xFFu, row < 4);
    return select(0.0, 1.0, ((byte_v >> u32(4 - col)) & 1u) == 1u);
}

fn pick_u32_4(v: vec4<u32>, idx: i32) -> u32 {
    switch (idx) {
        case 0: { return v.x; }
        case 1: { return v.y; }
        case 2: { return v.z; }
        default: { return v.w; }
    }
}

fn draw_packed8(px: f32, py: f32, ox: f32, oy: f32, sc: f32, packed: vec4<u32>) -> f32 {
    let pitch = 6.0 * sc;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * sc) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 8) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * sc) { return 0.0; }
    let word = pick_u32_4(packed, ci >> 1);
    let code = select((word >> 16u) & 0xFFFFu, word & 0xFFFFu, (ci & 1) == 0);
    return sample_glyph_px(code, i32(floor(cx / sc)), i32(floor(ly / sc)));
}

fn draw_badge_bg(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, edge_col: vec3<f32>, cur_col: vec3<f32>) -> vec3<f32> {
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        let on_edge = abs(px - x0) < 1.15 || abs(px - x1) < 1.15 || abs(py - y0) < 1.15 || abs(py - y1) < 1.15;
        let plate = mix(cur_col * 0.22, vec3<f32>(0.024, 0.008, 0.004), 0.90);
        return select(plate, edge_col, on_edge);
    }
    return cur_col;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let w = f32(dims.x);
    let h = f32(dims.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let harm_drive = clamp(u_w14.params_a.x, 0.45, 1.75);
    let ember_alt = u_w14.params_a.w > 0.5;
    let avg_e = safe01(u_w14.params_b.w);

    let x0 = BEZEL_SAFE_INSET_PX;
    let x1 = w - BEZEL_SAFE_INSET_PX;
    let y_top = BEZEL_SAFE_INSET_PX;
    let y_bot = h - BEZEL_SAFE_INSET_PX;
    let plot_w = max(x1 - x0, 1.0);
    let plot_h = max(y_bot - y_top, 1.0);

    let u = clamp((px - x0) / plot_w, 0.0, 1.0);
    let v_up = clamp((y_bot - py) / plot_h, 0.0, 1.0);

    // Warm carbon-forge hearth backdrop
    var col = mix(vec3<f32>(0.042, 0.011, 0.005), vec3<f32>(0.014, 0.005, 0.003), pow(v_up, 0.72));
    col += vec3<f32>(0.24, 0.05, 0.01) * exp(-v_up * 3.8) * (0.28 + 0.62 * avg_e);

    // Faint bronze dB graticule lines
    if (px >= x0 && px <= x1 && py >= y_top && py <= y_bot) {
        let gy = abs(fract(v_up * 6.0 + 0.5) - 0.5) * (plot_h / 6.0);
        if (gy < 0.7 && v_up <= 0.84) {
            col += vec3<f32>(0.26, 0.10, 0.04) * 0.25;
        }
    }

    // 48 molten harmonic resonance columns capped strictly at <= 0.84 vertical headroom
    if (px >= x0 && px <= x1 && py >= y_top && py <= y_bot) {
        let f_pos = u * f32(EMBER_BANDS);
        let bi = u32(clamp(floor(f_pos), 0.0, f32(EMBER_BANDS - 1u)));
        let local_x = fract(f_pos);
        let gap_w = select(0.11, 0.06, ember_alt);
        let col_mask = smoothstep(gap_w, gap_w + 0.10, local_x) * (1.0 - smoothstep(1.0 - gap_w - 0.10, 1.0 - gap_w, local_x));

        let rec = data_buf[bi];
        let lv = clamp(safe01(rec.x) * 0.84 * harm_drive, 0.02, 0.84);
        let pk = clamp(safe01(rec.y) * 0.84 * harm_drive, 0.02, 0.84);
        let flx = safe01(rec.z);

        // Glowing column body with subtle molten core halo
        if (v_up <= lv) {
            let h_t = clamp(v_up / max(lv, 0.02), 0.0, 1.0);
            let temp = clamp(0.18 + 0.62 * h_t + 0.20 * lv + 0.16 * flx, 0.0, 1.0);
            let core_x = 1.0 - abs(local_x - 0.5) * 1.45;
            col += blackbody_ember(temp) * col_mask * (0.76 + 0.42 * core_x);
        }
        // Molten crest lip
        let d_lip = abs(v_up - lv);
        col += blackbody_ember(0.92) * col_mask * exp(-d_lip * 120.0) * (0.45 + 0.85 * lv);

        // White-gold peak-hold cap
        let d_pk = abs(v_up - pk);
        if (d_pk < 0.018 && pk > 0.05) {
            col += vec3<f32>(1.28, 0.96, 0.54) * col_mask * exp(-d_pk * 180.0) * 1.25;
        }
    }

    // 96 buoyant spectral-flux micro-ember spark pips cooling along blackbody curve
    if (px >= x0 && px <= x1 && py >= y_top && py <= y_bot) {
        for (var si: u32 = 0u; si < MAX_SPARKS; si = si + 1u) {
            let sp = data_buf[64u + si];
            let life = safe01(sp.w);
            if (life > 0.02) {
                let sx = x0 + clamp(sp.x, 0.01, 0.99) * plot_w;
                let sy = y_bot - clamp(sp.y, 0.04, 0.94) * plot_h;
                let d2 = (px - sx) * (px - sx) + (py - sy) * (py - sy);
                if (d2 < 81.0) {
                    let temp = clamp(sp.z * life, 0.0, 1.0);
                    let spark_r = 0.24 + 0.16 * (1.0 - life);
                    col += blackbody_ember(0.32 + 0.68 * temp) * exp(-d2 * spark_r) * life * 1.48;
                }
            }
        }
    }

    // Dark-framed upper telemetry plates
    let edge_m = vec3<f32>(1.00, 0.62, 0.18) * 0.70;
    col = draw_badge_bg(px, py, x0 + 8.0, y_top + 6.0, x0 + 142.0, y_top + 32.0, edge_m, col);
    col = draw_badge_bg(px, py, x0 + 156.0, y_top + 6.0, x0 + 290.0, y_top + 32.0, edge_m * 0.85, col);
    col = draw_badge_bg(px, py, x1 - 142.0, y_top + 6.0, x1 - 8.0, y_top + 32.0, edge_m, col);

    var txt = 0.0;
    txt = max(txt, draw_packed8(px, py, x0 + 22.0, y_top + 12.0, 2.0, u_w14.label_a));
    txt = max(txt, draw_packed8(px, py, x0 + 170.0, y_top + 12.0, 2.0, u_w14.label_b));
    txt = max(txt, draw_packed8(px, py, x1 - 128.0, y_top + 12.0, 2.0, u_w14.label_c));
    col = mix(col, vec3<f32>(1.00, 0.94, 0.80), txt * 0.96);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(7.0));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
