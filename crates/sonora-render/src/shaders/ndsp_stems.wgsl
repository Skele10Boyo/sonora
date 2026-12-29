// ndsp-stems — 4-Stem Real-Time HPSS Energy Separator & Stacked 64-Band Contribution RTA
// Resolution: 1536 x 512 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const STEM_HIST_LEN: u32 = 48u;
const STACK_BANDS: u32 = 64u;

struct NdspWave15Uniform {
    params_a: vec4<f32>, // [separation, scroll_speed, rta_gain, solo_mask]
    params_b: vec4<f32>, // [time_sec, cursor_head, avg_energy, onset_pulse]
    aux_a: vec4<f32>,    // [sub_rms, drums_rms, vox_rms, air_rms]
    aux_b: vec4<f32>,    // [aux0, aux1, aux2, aux3]
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w15: NdspWave15Uniform;
// [0..48): scrolling stem envelopes [sub, drums, vox, air]
// [48..96): scrolling onset flags [sub, drums, vox, air]
// [256..320): 64-band stacked stem contribution [sub, drums, vox, air]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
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
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x13151911u, 0x111111u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); } // V
        case 87u: { return vec2<u32>(0x15111111u, 0x111B15u); } // W
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 90u: { return vec2<u32>(0x0402011Fu, 0x1F1008u); } // Z
        case 98u: { return vec2<u32>(0x111E1010u, 0x1E1111u); } // b
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); } // k
        case 115u: { return vec2<u32>(0x100F0000u, 0x1E010Eu); } // s
        case 122u: { return vec2<u32>(0x04021F00u, 0x1F0804u); } // z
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

fn draw_frame_box(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, edge_col: vec3<f32>, cur_col: vec3<f32>) -> vec3<f32> {
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        let on_edge = abs(px - x0) < 1.15 || abs(px - x1) < 1.15 || abs(py - y0) < 1.15 || abs(py - y1) < 1.15;
        let plate = mix(cur_col * 0.16, vec3<f32>(0.008, 0.014, 0.024), 0.92);
        return select(plate, edge_col, on_edge);
    }
    return cur_col;
}

fn pick_f32_4(v: vec4<f32>, lane: u32) -> f32 {
    switch (lane) {
        case 0u: { return v.x; }
        case 1u: { return v.y; }
        case 2u: { return v.z; }
        default: { return v.w; }
    }
}

fn stem_color(lane: u32) -> vec3<f32> {
    switch (lane) {
        case 0u: { return vec3<f32>(0.24, 0.44, 1.00); } // SUB/BASS cobalt-indigo
        case 1u: { return vec3<f32>(1.00, 0.27, 0.35); } // DRUMS coral-crimson
        case 2u: { return vec3<f32>(0.10, 0.90, 0.72); } // VOX/LEAD emerald-cyan
        default: { return vec3<f32>(1.00, 0.83, 0.38); } // AIR champagne-gold
    }
}

fn draw_lane_title(px: f32, py: f32, ox: f32, oy: f32, sc: f32, lane: u32) -> f32 {
    var p = vec4<u32>(0u);
    switch (lane) {
        case 0u: { p = vec4<u32>(83u | (85u << 16u), 66u | (47u << 16u), 66u | (65u << 16u), 83u | (83u << 16u)); } // SUB/BASS
        case 1u: { p = vec4<u32>(68u | (82u << 16u), 85u | (77u << 16u), 83u | (32u << 16u), 32u | (32u << 16u)); } // DRUMS
        case 2u: { p = vec4<u32>(86u | (79u << 16u), 88u | (47u << 16u), 76u | (69u << 16u), 65u | (68u << 16u)); } // VOX/LEAD
        default: { p = vec4<u32>(65u | (73u << 16u), 82u | (32u << 16u), 72u | (73u << 16u), 32u | (32u << 16u)); } // AIR HI
    }
    return draw_packed8(px, py, ox, oy, sc, p);
}

fn draw_freq_label(px: f32, py: f32, x0: f32, x1: f32, y_lbl: f32, cur_col: vec3<f32>) -> vec3<f32> {
    let cw = x1 - x0;
    var t = 0.0;
    // 32Hz, 125Hz, 500Hz, 2kHz, 8kHz, 16kHz log positions
    t = max(t, draw_packed8(px, py, x0 + cw * 0.055, y_lbl, 1.5, vec4<u32>(51u | (50u << 16u), 72u | (122u << 16u), 32u | (32u << 16u), 32u | (32u << 16u))));
    t = max(t, draw_packed8(px, py, x0 + cw * 0.245, y_lbl, 1.5, vec4<u32>(49u | (50u << 16u), 53u | (32u << 16u), 32u | (32u << 16u), 32u | (32u << 16u))));
    t = max(t, draw_packed8(px, py, x0 + cw * 0.440, y_lbl, 1.5, vec4<u32>(53u | (48u << 16u), 48u | (32u << 16u), 32u | (32u << 16u), 32u | (32u << 16u))));
    t = max(t, draw_packed8(px, py, x0 + cw * 0.648, y_lbl, 1.5, vec4<u32>(50u | (107u << 16u), 32u | (32u << 16u), 32u | (32u << 16u), 32u | (32u << 16u))));
    t = max(t, draw_packed8(px, py, x0 + cw * 0.855, y_lbl, 1.5, vec4<u32>(56u | (107u << 16u), 32u | (32u << 16u), 32u | (32u << 16u), 32u | (32u << 16u))));
    t = max(t, draw_packed8(px, py, x0 + cw * 0.945, y_lbl, 1.5, vec4<u32>(49u | (54u << 16u), 107u | (32u << 16u), 32u | (32u << 16u), 32u | (32u << 16u))));
    return mix(cur_col, vec3<f32>(0.68, 0.78, 0.90), t * 0.82);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let w = f32(dims.x);
    let h = f32(dims.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let x0 = BEZEL_SAFE_INSET_PX;
    let x1 = w - BEZEL_SAFE_INSET_PX;
    let y_top = BEZEL_SAFE_INSET_PX;
    let y_bot = h - BEZEL_SAFE_INSET_PX;

    let rta_gain = clamp(u_w15.params_a.z, 0.50, 1.80);
    let head_u = u_w15.params_b.y;

    // Deep slate studio backdrop
    let v_all = clamp((py - y_top) / max(y_bot - y_top, 1.0), 0.0, 1.0);
    var col = mix(vec3<f32>(0.012, 0.018, 0.032), vec3<f32>(0.006, 0.009, 0.016), v_all);

    // Upper 56%: 4 parallel scrolling stem lanes [y_lanes_top .. y_lanes_bot]
    let y_lanes_top = y_top + 6.0;
    let y_lanes_bot = 290.0;
    let lane_span = (y_lanes_bot - y_lanes_top) / 4.0;
    let track_x0 = x0 + 118.0;
    let track_x1 = x1 - 122.0;
    let track_w = max(track_x1 - track_x0, 1.0);

    for (var li: u32 = 0u; li < 4u; li = li + 1u) {
        let ly0 = y_lanes_top + f32(li) * lane_span + 3.0;
        let ly1 = y_lanes_top + f32(li + 1u) * lane_span - 3.0;
        let l_mid = 0.5 * (ly0 + ly1);
        let l_half = 0.5 * (ly1 - ly0) * 0.82;
        let s_col = stem_color(li);

        if (py >= ly0 && py <= ly1 && px >= x0 && px <= x1) {
            if (px >= track_x0 && px <= track_x1) {
                col = mix(col, vec3<f32>(0.010, 0.015, 0.026), 0.80);
                // Faint scrolling grid ticks + center axis
                let u_tr = (px - track_x0) / track_w;
                let g_v = abs(fract(u_tr * 16.0 - head_u * 16.0) - 0.5) * (track_w / 16.0);
                if (g_v < 0.7) {
                    col += s_col * 0.06;
                }
                if (abs(py - l_mid) < 0.65) {
                    col += s_col * 0.16;
                }

                // Linear interpolation across scrolling 128-frame ring history
                let h_pos = u_tr * f32(STEM_HIST_LEN - 1u);
                let hi0 = u32(clamp(floor(h_pos), 0.0, f32(STEM_HIST_LEN - 1u)));
                let hi1 = min(hi0 + 1u, STEM_HIST_LEN - 1u);
                let ht = fract(h_pos);

                let e0 = safe01(pick_f32_4(data_buf[hi0], li));
                let e1 = safe01(pick_f32_4(data_buf[hi1], li));
                let env = clamp(mix(e0, e1, ht), 0.0, 0.96);

                let on0 = safe01(pick_f32_4(data_buf[STEM_HIST_LEN + hi0], li));
                let on1 = safe01(pick_f32_4(data_buf[STEM_HIST_LEN + hi1], li));
                let onset = max(on0, on1);

                let dy = abs(py - l_mid);
                let env_px = env * l_half;
                if (env > 0.004) {
                    if (dy <= env_px) {
                        let inner = 1.0 - dy / max(env_px, 0.5);
                        col += s_col * (0.34 + 0.72 * inner);
                    }
                    let d_edge = abs(dy - env_px);
                    if (d_edge < 2.2) {
                        col += mix(s_col, vec3<f32>(1.0), 0.45) * exp(-d_edge * 1.45) * 1.25;
                    }
                }
                // Crisp vertical onset tick markers
                if (onset > 0.35 && fract(h_pos) < 0.14 && dy > env_px * 0.45) {
                    col += mix(s_col, vec3<f32>(1.0), 0.72) * onset * 1.10;
                }
            }
            // Framed left stem title badge & right readout plate
            col = draw_frame_box(px, py, x0 + 2.0, ly0 + 5.0, track_x0 - 8.0, ly1 - 5.0, s_col * 0.78, col);
            let txt_l = draw_lane_title(px, py, x0 + 12.0, l_mid - 6.0, 1.8, li);
            col = mix(col, mix(s_col, vec3<f32>(1.0), 0.55), txt_l * 0.96);

            col = draw_frame_box(px, py, track_x1 + 8.0, ly0 + 5.0, x1 - 2.0, ly1 - 5.0, s_col * 0.68, col);
            var lbl = u_w15.label_a;
            switch (li) {
                case 0u: { lbl = u_w15.label_a; }
                case 1u: { lbl = u_w15.label_b; }
                case 2u: { lbl = u_w15.label_c; }
                default: { lbl = u_w15.label_d; }
            }
            let txt_r = draw_packed8(px, py, track_x1 + 20.0, l_mid - 6.0, 1.9, lbl);
            col = mix(col, vec3<f32>(0.90, 0.96, 1.00), txt_r * 0.95);
        }
    }

    // Horizontal divider between scrolling stem lanes and 64-band stacked RTA
    let y_rta_top = 308.0;
    let y_rta_bot = y_bot - 18.0;
    let rta_h = max(y_rta_bot - y_rta_top, 1.0);
    if (px >= x0 && px <= x1 && abs(py - (y_rta_top - 8.0)) < 0.95) {
        col += vec3<f32>(0.24, 0.42, 0.68) * 0.65;
    }

    // Lower 44%: 64-band stacked 4-color stem contribution RTA (<= 0.84 vertical headroom)
    if (px >= x0 && px <= x1 && py >= y_rta_top && py <= y_rta_bot) {
        // Horizontal graticule lines at 25%, 50%, 75%
        for (var gi: u32 = 1u; gi <= 3u; gi = gi + 1u) {
            let gy = y_rta_bot - rta_h * (f32(gi) * 0.25 * 0.84);
            if (abs(py - gy) < 0.65) {
                col += vec3<f32>(0.18, 0.28, 0.44) * 0.32;
            }
        }
        let u_x = clamp((px - x0) / max(x1 - x0, 1.0), 0.0, 1.0);
        let b_pos = u_x * f32(STACK_BANDS);
        let bi = u32(clamp(floor(b_pos), 0.0, f32(STACK_BANDS - 1u)));
        let local_x = fract(b_pos);
        let bar_mask = smoothstep(0.08, 0.16, local_x) * (1.0 - smoothstep(0.84, 0.92, local_x));

        let stk = data_buf[256u + bi];
        let h_sub = safe01(stk.x) * rta_gain;
        let h_drm = safe01(stk.y) * rta_gain;
        let h_vox = safe01(stk.z) * rta_gain;
        let h_air = safe01(stk.w) * rta_gain;
        let sum_raw = h_sub + h_drm + h_vox + h_air;
        let norm_s = select(1.0, 0.84 / sum_raw, sum_raw > 0.84);

        let y0_s = h_sub * norm_s;
        let y1_s = y0_s + h_drm * norm_s;
        let y2_s = y1_s + h_vox * norm_s;
        let y3_s = y2_s + h_air * norm_s;
        let v_up = (y_rta_bot - py) / rta_h;

        if (v_up <= y3_s && bar_mask > 0.01) {
            let seg_m = smoothstep(0.08, 0.22, fract(v_up * 20.0));
            var sc = stem_color(0u);
            if (v_up > y2_s) {
                sc = stem_color(3u);
            } else if (v_up > y1_s) {
                sc = stem_color(2u);
            } else if (v_up > y0_s) {
                sc = stem_color(1u);
            }
            col += sc * bar_mask * (0.48 + 0.58 * seg_m) * (0.95 + 0.28 * (v_up / max(y3_s, 0.05)));
        }
        let d_cap = abs(v_up - y3_s);
        if (d_cap < 0.025 && y3_s > 0.02) {
            col += vec3<f32>(0.92, 0.96, 1.00) * bar_mask * exp(-d_cap * 110.0) * 1.15;
        }
    }

    // Crisp frequency axis below stacked RTA inside bezel safe inset
    col = draw_freq_label(px, py, x0, x1, y_bot - 12.0, col);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
