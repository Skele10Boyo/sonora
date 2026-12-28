// Bifrost — Dual-Wing Opposing 64+64 L/R Dispersive Spectrum Beams + Central Mid Spine LUT
// Resolution: 1536 x 512 Rgba16Float.
// Left wing UV u in [0.006..0.488] shoots 64 L beams leftward from the center spine.
// Center spine UV u in [0.488..0.512] feeds Central_Prism sculpture_emitter sampling at u=0.50.
// Right wing UV u in [0.512..0.994] shoots 64 R beams rightward from the center spine.
// Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const BEAM_BANDS: u32 = 64u;

struct ScopesWave13Uniform {
    params_a: vec4<f32>, // [dispersion, spine_glow, beam_gain, spread_mode]
    params_b: vec4<f32>, // [time_sec, hold_flag, mid_energy, spread_pct]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // spread % readout
    label_b: vec4<u32>,  // left peak readout
    label_c: vec4<u32>,  // right peak readout
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w13: ScopesWave13Uniform;
// [0..64): [l_smooth, r_smooth, l_peak, r_peak]
// [64..128): [mid_smooth, side_smooth, 0, 0]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn dispersive_color(t_y: f32, disp_shift: f32) -> vec3<f32> {
    // Indigo sub-bass (0.0 bottom) -> emerald-cyan mids (0.5) -> gold-magenta highs (1.0 top)
    let u = clamp(t_y + (disp_shift - 1.0) * 0.14 * (t_y - 0.5), 0.0, 1.0);
    let c_indigo = vec3<f32>(0.22, 0.12, 0.96);
    let c_emerald = vec3<f32>(0.08, 0.94, 0.72);
    let c_gold = vec3<f32>(1.00, 0.76, 0.18);
    let c_magenta = vec3<f32>(0.98, 0.18, 0.72);
    if (u < 0.36) {
        return mix(c_indigo, c_emerald, u / 0.36);
    } else if (u < 0.72) {
        return mix(c_emerald, c_gold, (u - 0.36) / 0.36);
    }
    return mix(c_gold, c_magenta, (u - 0.72) / 0.28);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 37u: { return vec2<u32>(0x04081919u, 0x131302u); } // %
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
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 87u: { return vec2<u32>(0x11111111u, 0x0A1B15u); } // W
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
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

fn draw_badge_bg(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, border_col: vec3<f32>, cur_col: vec3<f32>) -> vec3<f32> {
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        let on_edge = abs(px - x0) < 1.1 || abs(px - x1) < 1.1 || abs(py - y0) < 1.1 || abs(py - y1) < 1.1;
        let plate = mix(cur_col * 0.25, vec3<f32>(0.010, 0.012, 0.022), 0.90);
        return select(plate, border_col, on_edge);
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
    let uv_x = px / w;

    let disp_shift = clamp(u_w13.params_a.x, 0.45, 1.65);
    let spine_glow = clamp(u_w13.params_a.y, 0.35, 2.0);
    let beam_gain = clamp(u_w13.params_a.z, 0.45, 1.8);
    let spread_mode = u_w13.params_a.w > 0.5;

    // Vertical band mapping: bottom = sub-bass (0), top = treble (63)
    let y_top = BEZEL_SAFE_INSET_PX + 28.0;
    let y_bot = h - BEZEL_SAFE_INSET_PX - 18.0;
    let span_y = max(y_bot - y_top, 1.0);
    let y_t = clamp((y_bot - py) / span_y, 0.0, 1.0);
    let bi_f = y_t * f32(BEAM_BANDS - 1u);
    let bi = u32(clamp(floor(bi_f), 0.0, f32(BEAM_BANDS - 1u)));
    let y_local = fract(bi_f);

    // Center crystal-spine LUT column sampled by 3D Central_Prism at u=0.50
    if (uv_x >= 0.488 && uv_x <= 0.512) {
        let m_rec = data_buf[BEAM_BANDS + bi];
        let mid_lv = safe01(m_rec.x);
        let side_lv = safe01(m_rec.y);
        let base_c = dispersive_color(y_t, disp_shift);
        let spine_col = base_c * (0.28 + 1.85 * mid_lv + 0.45 * side_lv) * spine_glow
            + vec3<f32>(0.88, 0.96, 1.0) * pow(mid_lv, 2.0) * 0.42;
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(spine_col, vec3<f32>(0.0), vec3<f32>(6.0)), 1.0));
        return;
    }

    // Dark obsidian glass wing backdrop
    var col = mix(vec3<f32>(0.008, 0.009, 0.018), vec3<f32>(0.004, 0.006, 0.012), y_t);

    // Determine Left vs Right wing coordinates shooting horizontally outward from inner spine edge
    let is_left = uv_x < 0.488;
    let wing_x0 = select(0.512 * w + 12.0, 0.006 * w + BEZEL_SAFE_INSET_PX, is_left);
    let wing_x1 = select(0.994 * w - BEZEL_SAFE_INSET_PX, 0.488 * w - 12.0, is_left);
    let wing_span = max(wing_x1 - wing_x0, 1.0);
    // out_u = 0 at central spine, 1 at outer wing bezel
    let out_u = select((px - wing_x0) / wing_span, (wing_x1 - px) / wing_span, is_left);

    // Subtle horizontal frequency guide rules
    if (out_u >= 0.0 && out_u <= 1.0 && py >= y_top && py <= y_bot) {
        let g_y = abs(fract(y_t * 4.0) - 0.5);
        let g_x = abs(fract(out_u * 4.0) - 0.5);
        if (g_y > 0.490 || g_x > 0.494) {
            col += vec3<f32>(0.032, 0.044, 0.068);
        }

        // 64 discrete horizontal beams per wing capped <= 0.83 wing width
        let rec = data_buf[bi];
        let side_m = data_buf[BEAM_BANDS + bi].y;
        let ch_raw = select(rec.y, rec.x, is_left);
        let pk_raw = select(rec.w, rec.z, is_left);
        let lv = clamp(safe01(ch_raw) * 0.83 * beam_gain, 0.0, 0.85);
        let pk = clamp(safe01(pk_raw) * 0.83 * beam_gain, 0.0, 0.85);

        let beam_tint = dispersive_color(y_t, disp_shift);
        let ribbon_mask = smoothstep(0.08, 0.24, y_local) * (1.0 - smoothstep(0.76, 0.92, y_local));
        let spine_halo = exp(-out_u * 9.0) * (0.14 + 0.45 * safe01(data_buf[BEAM_BANDS + bi].x));
        col += beam_tint * spine_halo;

        if (out_u <= lv) {
            let edge_fade = smoothstep(lv, max(lv - 0.06, 0.0), out_u);
            let boost = select(1.0, 1.0 + 0.45 * safe01(side_m), spread_mode);
            let core = (0.72 + 0.58 * (1.0 - out_u / max(lv, 0.05))) * boost;
            col += beam_tint * ribbon_mask * core * (0.35 + 0.65 * edge_fade) * 1.48;
            // Bright incandescent leading tip at beam end
            let tip_d = abs(out_u - lv);
            col += mix(beam_tint, vec3<f32>(1.0, 0.98, 0.92), 0.62) * exp(-tip_d * 110.0) * ribbon_mask * 1.25;
        }

        // Diamond SDF peak-hold marker
        let row_cy = y_bot - (f32(bi) + 0.5) * (span_y / f32(BEAM_BANDS));
        let pk_x = select(wing_x0 + pk * wing_span, wing_x1 - pk * wing_span, is_left);
        let d_diam = abs(px - pk_x) + abs(py - row_cy);
        if (pk > 0.04 && d_diam < 4.8) {
            let rim = smoothstep(4.8, 3.0, d_diam);
            col = mix(col, vec3<f32>(1.0, 0.95, 0.84) * 1.65, rim * 0.92);
        }
    }

    // Dark-framed stereo spread % telemetry badge on inner top of both wings
    if (is_left) {
        let bx0 = 0.006 * w + 32.0;
        let bx1 = bx0 + 168.0;
        col = draw_badge_bg(px, py, bx0, 28.0, bx1, 58.0, vec3<f32>(0.24, 0.92, 0.78) * 0.65, col);
        let t = draw_packed8(px, py, bx0 + 14.0, 36.0, 2.0, u_w13.label_b); // L pk
        col = mix(col, vec3<f32>(0.90, 0.99, 1.0), t * 0.95);
    } else {
        let bx1 = 0.994 * w - 32.0;
        let bx0 = bx1 - 168.0;
        col = draw_badge_bg(px, py, bx0, 28.0, bx1, 58.0, vec3<f32>(1.0, 0.76, 0.24) * 0.65, col);
        let t = draw_packed8(px, py, bx0 + 14.0, 36.0, 2.0, u_w13.label_a); // Spread %
        col = mix(col, vec3<f32>(1.0, 0.96, 0.86), t * 0.95);
    }

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
