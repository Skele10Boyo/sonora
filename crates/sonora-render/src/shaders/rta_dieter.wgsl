// Dieter LED — Braun Frankfurt Functionalist 31-Band Solid-State RTA Console (1280x384 Rgba16Float)
// 31 ISO 1/3-octave columns x 24 razor-sharp flat-top recessed rectangular LED dies (zero neon fog).

const BEZEL_SAFE_INSET_PX: f32 = 24.0;

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct RtaWave11Uniform {
    params_a: vec4<f32>, // [db_range, led_decay_ms, peak_hold_ms, flat_flag]
    params_b: vec4<f32>, // [time_sec, hold_flag, aux, aux]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // range label
    label_b: vec4<u32>,  // decay label
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w11: RtaWave11Uniform;
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 31 ISO bands: [smooth, peak, raw, 0]

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 43u: { return vec2<u32>(0x04041F04u, 0x000004u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 48u: { return vec2<u32>(0x1B19110Eu, 0x0E1113u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); } // 2
        case 51u: { return vec2<u32>(0x0601111Fu, 0x0E1101u); } // 3
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 55u: { return vec2<u32>(0x0402011Fu, 0x080808u); } // 7
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 57u: { return vec2<u32>(0x0F11110Eu, 0x0C0201u); } // 9
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0E1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); } // k
        case 109u: { return vec2<u32>(0x15151Au, 0x111115u); } // m
        case 115u: { return vec2<u32>(0x0E100F00u, 0x1E0101u); } // s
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

fn draw_label4(px: f32, py: f32, ox: f32, oy: f32, sc: f32, c0: u32, c1: u32, c2: u32, c3: u32) -> f32 {
    let pitch = 6.0 * sc;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * sc) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 4) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * sc) { return 0.0; }
    var code = c0;
    switch (ci) {
        case 1: { code = c1; }
        case 2: { code = c2; }
        case 3: { code = c3; }
        default: { code = c0; }
    }
    return sample_glyph_px(code, i32(floor(cx / sc)), i32(floor(ly / sc)));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let px = f32(gid.x);
    let py = f32(gid.y);
    let w = f32(dims.x); // 1280
    let h = f32(dims.y); // 384

    // Matte charcoal recessed LED cavity matrix
    var col = vec3<f32>(0.011, 0.012, 0.013);

    // Strictly inside BEZEL_SAFE_INSET_PX = 24.0
    let x0 = BEZEL_SAFE_INSET_PX + 46.0;      // 70
    let x1 = w - BEZEL_SAFE_INSET_PX - 18.0;  // 1238
    let y0 = BEZEL_SAFE_INSET_PX + 28.0;      // 52
    let y1 = h - BEZEL_SAFE_INSET_PX - 26.0;  // 334
    let pw = x1 - x0;
    let ph = y1 - y0;

    let ink = vec3<f32>(0.76, 0.78, 0.80);
    // Braun signal colors (linear sRGB)
    let c_green = vec3<f32>(0.025, 0.425, 0.133);  // #2cae66
    let c_amber = vec3<f32>(0.784, 0.397, 0.045);  // #e5a93c
    let c_verm = vec3<f32>(0.745, 0.065, 0.026);   // #e0482d

    // Clean top functionalist header bar
    let hold_on = u_w11.params_b.y > 0.5;
    let flat_on = u_w11.params_a.w > 0.5;
    col = mix(col, ink * 0.78, draw_label4(px, py, BEZEL_SAFE_INSET_PX + 4.0, BEZEL_SAFE_INSET_PX + 5.0, 1.85, 82u, 84u, 65u, 32u));
    col = mix(col, c_amber * 1.1, draw_packed8(px, py, BEZEL_SAFE_INSET_PX + 68.0, BEZEL_SAFE_INSET_PX + 5.0, 1.8, u_w11.label_a));
    col = mix(col, ink * 0.65, draw_packed8(px, py, BEZEL_SAFE_INSET_PX + 190.0, BEZEL_SAFE_INSET_PX + 5.0, 1.8, u_w11.label_b));
    col = mix(col, select(ink * 0.25, c_green * 1.25, hold_on), draw_label4(px, py, x1 - 154.0, BEZEL_SAFE_INSET_PX + 5.0, 1.8, 72u, 79u, 76u, 68u));
    col = mix(col, select(ink * 0.25, c_amber * 1.25, flat_on), draw_label4(px, py, x1 - 74.0, BEZEL_SAFE_INSET_PX + 5.0, 1.8, 70u, 76u, 65u, 84u));

    // Left dB tick labels
    for (var ti = 0; ti < 5; ti = ti + 1) {
        var frac = 0.0;
        var a0 = 32u;
        var a1 = 48u;
        var a2 = 32u;
        switch (ti) {
            case 0: { frac = 0.04; a0 = 43u; a1 = 54u; a2 = 32u; }  // +6
            case 1: { frac = 0.17; a0 = 32u; a1 = 48u; a2 = 32u; }  // 0
            case 2: { frac = 0.36; a0 = 45u; a1 = 54u; a2 = 32u; }  // -6
            case 3: { frac = 0.62; a0 = 45u; a1 = 49u; a2 = 56u; }  // -18
            default: { frac = 0.90; a0 = 45u; a1 = 51u; a2 = 54u; } // -36
        }
        let ty = y0 + frac * ph;
        col = mix(col, ink * 0.65, draw_label4(px, py, BEZEL_SAFE_INSET_PX + 4.0, ty - 5.0, 1.6, a0, a1, a2, 32u));
        if (px >= x0 && px <= x1 && abs(py - ty) < 0.7 && ti == 1) {
            col = max(col, vec3<f32>(0.08, 0.08, 0.08));
        }
    }

    // Bottom ISO 31-band key labels (unclipped inside safe bezel)
    for (var fi = 0; fi < 7; fi = fi + 1) {
        var bi = 0.0;
        var l0 = 50u; var l1 = 48u; var l2 = 32u; var l3 = 32u;
        switch (fi) {
            case 0: { bi = 0.0;  l0 = 50u; l1 = 48u; l2 = 32u; l3 = 32u; } // 20
            case 1: { bi = 5.0;  l0 = 54u; l1 = 51u; l2 = 32u; l3 = 32u; } // 63
            case 2: { bi = 10.0; l0 = 50u; l1 = 48u; l2 = 48u; l3 = 32u; } // 200
            case 3: { bi = 15.0; l0 = 54u; l1 = 51u; l2 = 48u; l3 = 32u; } // 630
            case 4: { bi = 20.0; l0 = 50u; l1 = 107u; l2 = 32u; l3 = 32u; } // 2k
            case 5: { bi = 25.0; l0 = 54u; l1 = 107u; l2 = 32u; l3 = 32u; } // 6k
            default: { bi = 30.0; l0 = 50u; l1 = 48u; l2 = 107u; l3 = 32u; } // 20k
        }
        let fx = x0 + (bi + 0.5) / 31.0 * pw - 10.0;
        col = mix(col, ink * 0.72, draw_label4(px, py, clamp(fx, x0, x1 - 32.0), y1 + 8.0, 1.55, l0, l1, l2, l3));
    }

    // 31 columns x 24 flat-top recessed rectangular LED dies
    if (px >= x0 && px < x1 && py >= y0 && py < y1) {
        let col_w = pw / 31.0;
        let row_h = ph / 24.0;
        let cx = (px - x0) / col_w;
        let ry = (y1 - py) / row_h;
        let bi = min(u32(floor(cx)), 30u);
        let ri = min(u32(floor(ry)), 23u);
        let fx = fract(cx);
        let fy = fract(ry);

        // Crisp recessed flat-top rectangular die inset (zero blurry bloom cloud!)
        let in_cavity = fx >= 0.08 && fx <= 0.92 && fy >= 0.14 && fy <= 0.86;
        let in_die = fx >= 0.16 && fx <= 0.84 && fy >= 0.23 && fy <= 0.77;

        let b = bands_a[bi];
        let lv = safe01(b.x);
        let pk = safe01(b.y);
        let lit_rows = u32(floor(lv * 24.0 + 0.001));
        let pk_row = u32(min(floor(pk * 23.0 + 0.2), 23.0));
        let is_lit = ri < lit_rows;
        let is_peak = pk > 0.04 && ri == pk_row;

        var die_col = c_green;
        if (ri >= 21u) {
            die_col = c_verm;
        } else if (ri >= 16u) {
            die_col = c_amber;
        }

        if (in_cavity && !in_die) {
            // Recessed matte dark bevel housing around each LED die
            col = vec3<f32>(0.017, 0.018, 0.020);
        } else if (in_die) {
            if (is_lit || is_peak) {
                // Subtle physical flat-top die edge falloff so every rectangle reads crisp and tactile
                let edge_x = 1.0 - smoothstep(0.30, 0.34, abs(fx - 0.5));
                let edge_y = 1.0 - smoothstep(0.24, 0.27, abs(fy - 0.5));
                let mult = select(1.48, 1.85, is_peak && !is_lit);
                col = die_col * mult * (0.86 + 0.14 * edge_x * edge_y);
            } else {
                // Dim unlit die face (6% physical substrate ghost)
                col = die_col * 0.045 + vec3<f32>(0.012, 0.013, 0.014);
            }
        }
    }

    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(3.2)), 1.0));
}
