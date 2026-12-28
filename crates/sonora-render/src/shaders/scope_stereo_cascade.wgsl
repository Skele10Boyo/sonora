// Stereo Cascade — Diverging 24-Slice Left (Ice-Cyan) & Right (Solar-Amber) Split Waterfall
// + Central 32-Band Stereo Coherence Bargraph Tower (1536 x 512 Rgba16Float)
// Left wing u in [0.006..0.445], Center tower u in [0.455..0.545], Right wing u in [0.555..0.994].
// Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const CASCADE_SLICES: u32 = 24u;
const CASCADE_BANDS: u32 = 64u;
const COH_BANDS: u32 = 32u;

struct ScopesWave13Uniform {
    params_a: vec4<f32>, // [decay_l, decay_r, elev_gain, mode_flag]
    params_b: vec4<f32>, // [time_sec, freeze_flag, slice_phase, avg_energy]
    aux_a: vec4<f32>,    // [corr_avg, 0, 0, 0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w13: ScopesWave13Uniform;
// [0..24*64): ordered newest(0)..oldest(23), .x = Left, .y = Right
// [1536..1568): 32-band coherence [corr01, energy, 0, 0]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 37u: { return vec2<u32>(0x04081919u, 0x131302u); } // %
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
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 89u: { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); } // k
        case 122u: { return vec2<u32>(0x04020F00u, 0x0F0804u); } // z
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

fn sample_slice(slice_i: u32, u01: f32, is_left: bool) -> f32 {
    let pos = clamp(u01, 0.0, 1.0) * f32(CASCADE_BANDS - 1u);
    let b0 = u32(clamp(floor(pos), 0.0, f32(CASCADE_BANDS - 1u)));
    let b1 = min(b0 + 1u, CASCADE_BANDS - 1u);
    let frac = pos - floor(pos);
    let base = slice_i * CASCADE_BANDS;
    let v0 = select(data_buf[base + b0].y, data_buf[base + b0].x, is_left);
    let v1 = select(data_buf[base + b1].y, data_buf[base + b1].x, is_left);
    return safe01(mix(v0, v1, frac));
}

fn draw_badge_bg(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, border_col: vec3<f32>, cur_col: vec3<f32>) -> vec3<f32> {
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        let on_edge = abs(px - x0) < 1.1 || abs(px - x1) < 1.1 || abs(py - y0) < 1.1 || abs(py - y1) < 1.1;
        let plate = mix(cur_col * 0.25, vec3<f32>(0.010, 0.012, 0.020), 0.90);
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

    let elev_gain = clamp(u_w13.params_a.z, 0.45, 1.8);
    let mode_alt = u_w13.params_a.w > 0.5;
    let slice_phase = clamp(u_w13.params_b.z, 0.0, 1.0);

    // Center 32-band vertical stereo coherence LED tower [0.455..0.545]
    if (uv_x >= 0.450 && uv_x <= 0.550) {
        let tx0 = 0.455 * w + 10.0;
        let tx1 = 0.545 * w - 10.0;
        let ty0 = BEZEL_SAFE_INSET_PX + 28.0;
        let ty1 = h - BEZEL_SAFE_INSET_PX - 12.0;
        var tcol = vec3<f32>(0.010, 0.012, 0.016);
        if (px >= tx0 && px <= tx1 && py >= ty0 && py <= ty1) {
            let yn = clamp((ty1 - py) / max(ty1 - ty0, 1.0), 0.0, 1.0);
            let bi = u32(clamp(floor(yn * f32(COH_BANDS)), 0.0, f32(COH_BANDS - 1u)));
            let ly = fract(yn * f32(COH_BANDS));
            let rec = data_buf[CASCADE_SLICES * CASCADE_BANDS + bi];
            let corr01 = safe01(rec.x);
            let eng = safe01(rec.y);
            let nx = (px - (tx0 + tx1) * 0.5) / max((tx1 - tx0) * 0.5, 1.0); // -1..+1
            let half_bar = 0.14 + 0.80 * corr01 * (0.45 + 0.55 * eng);
            let seg = smoothstep(0.14, 0.28, ly) * (1.0 - smoothstep(0.72, 0.86, ly));
            let led_tint = mix(vec3<f32>(1.00, 0.30, 0.18), mix(vec3<f32>(1.00, 0.72, 0.18), vec3<f32>(0.20, 0.96, 0.80), smoothstep(0.45, 0.92, corr01)), smoothstep(0.15, 0.55, corr01));
            if (abs(nx) <= half_bar) {
                tcol += led_tint * seg * (0.85 + 1.15 * eng);
            } else {
                tcol += vec3<f32>(0.032, 0.038, 0.044) * seg;
            }
            if (abs(nx) < 0.03) {
                tcol += vec3<f32>(0.30, 0.24, 0.18) * 0.5;
            }
        }
        // Top label plate
        tcol = draw_badge_bg(px, py, 0.455 * w + 6.0, 14.0, 0.545 * w - 6.0, 38.0, vec3<f32>(0.92, 0.68, 0.36) * 0.6, tcol);
        let tt = draw_packed8(px, py, 0.455 * w + 16.0, 20.0, 2.0, u_w13.label_c);
        tcol = mix(tcol, vec3<f32>(1.0, 0.92, 0.78), tt * 0.95);
        textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(tcol, vec3<f32>(0.0), vec3<f32>(6.0)), 1.0));
        return;
    }

    let is_left = uv_x < 0.450;
    let c_ice = vec3<f32>(0.204, 0.863, 1.000);   // #34dcff ice-cyan
    let c_amber = vec3<f32>(1.000, 0.612, 0.165); // #ff9c2a solar-amber
    let primary = select(c_amber, c_ice, is_left);
    let deep_tail = select(vec3<f32>(0.18, 0.06, 0.02), vec3<f32>(0.02, 0.10, 0.24), is_left);

    let wing_x0 = select(0.555 * w + 14.0, 0.006 * w + BEZEL_SAFE_INSET_PX, is_left);
    let wing_x1 = select(0.994 * w - BEZEL_SAFE_INSET_PX, 0.445 * w - 14.0, is_left);
    let wing_w = max(wing_x1 - wing_x0, 1.0);
    let base_y_front = h - (BEZEL_SAFE_INSET_PX + 24.0);
    let back_y_top = BEZEL_SAFE_INSET_PX + 92.0;
    let y_up_px = base_y_front - py;

    var col = mix(vec3<f32>(0.010, 0.014, 0.024), vec3<f32>(0.004, 0.006, 0.010), clamp(py / h, 0.0, 1.0));

    // Diverging 24-slice perspective cascade receding away from center seam toward outer vanishing point
    var max_horizon_y = 0.0;
    var hit_found = false;

    for (var s = 0u; s < CASCADE_SLICES; s = s + 1u) {
        let depth_t = clamp((f32(s) + slice_phase * 0.72) / f32(CASCADE_SLICES), 0.0, 1.0);
        // Perspective shrinks toward the outer vanishing point (away from the central coherence tower)
        let row_w = wing_w * (1.0 - 0.34 * depth_t);
        let shift_outer = depth_t * wing_w * 0.30;
        let rx0 = select(wing_x0 + shift_outer, wing_x0, is_left);
        let rx1 = select(wing_x1, wing_x1 - shift_outer, is_left);
        let span = max(rx1 - rx0, 1.0);
        if (px < rx0 || px > rx1) { continue; }
        let u_band = clamp((px - rx0) / span, 0.0, 1.0);
        let freq_u = select(u_band, 1.0 - u_band, is_left);
        let lv = sample_slice(s, freq_u, is_left);

        let base_up = depth_t * (base_y_front - back_y_top - 42.0);
        let amp_max = (1.0 - 0.40 * depth_t) * (108.0 * elev_gain);
        let ridge_up = base_up + lv * amp_max * 0.82;

        if (ridge_up > max_horizon_y) {
            let d_crest = abs(y_up_px - ridge_up);
            let is_under = y_up_px >= 0.0 && y_up_px <= ridge_up && y_up_px >= max_horizon_y;
            if (!hit_found && is_under) {
                let skirt_d = clamp((ridge_up - y_up_px) / max(amp_max * 0.65, 14.0), 0.0, 1.0);
                let skirt = mix(deep_tail * 0.55, vec3<f32>(0.008, 0.010, 0.016), depth_t) * (1.0 - 0.48 * skirt_d);
                let crest_col = mix(primary, deep_tail * 2.2, pow(depth_t, 0.80));
                let lw = mix(2.2, 1.0, depth_t);
                let crest_aa = 1.0 - smoothstep(lw * 0.4, lw * 1.15, d_crest);
                let glow = exp(-d_crest * 0.24) * (1.0 - depth_t * 0.70) * (0.36 + 0.64 * lv);
                let fill_tint = select(0.14, 0.30, mode_alt) * primary * (1.0 - skirt_d) * (1.0 - depth_t * 0.75);
                col = skirt + fill_tint + crest_col * (crest_aa * (2.15 - 0.85 * depth_t) + glow * 0.80);
                hit_found = true;
            }
            max_horizon_y = ridge_up;
        }
    }

    // Dark framed wing badge
    let bx0 = select(wing_x1 - 156.0, wing_x0 + 6.0, is_left);
    let bx1 = bx0 + 150.0;
    col = draw_badge_bg(px, py, bx0, 26.0, bx1, 54.0, primary * 0.65, col);
    let tl = draw_packed8(px, py, bx0 + 14.0, 34.0, 2.0, select(u_w13.label_b, u_w13.label_a, is_left));
    col = mix(col, mix(primary, vec3<f32>(1.0), 0.65), tl * 0.95);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
