// Blueprint — Prussian-Blue Cyanotype Technical Drafting RTA (1536x512 Rgba16Float)
// Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;

struct RtaWave12Uniform {
    params_a: vec4<f32>, // [db_per_div, cursor_slew_ms, cyan_exposure, auto_mode]
    params_b: vec4<f32>, // [time_sec, hold_flag, cursor_u, cursor_lv]
    aux_a: vec4<f32>,    // [peak_hz, peak_dbfs, slope_db_oct, cursor_freq_hz]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // PEAK HZ (8 chars)
    label_b: vec4<u32>,  // PEAK dBFS (8 chars)
    label_c: vec4<u32>,  // SCALE (8 chars)
    label_d: vec4<u32>,  // SLOPE (8 chars)
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w12: RtaWave12Uniform;
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 60 ISO 1/6-oct columns: [smooth, peak, raw, 0]

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 43u: { return vec2<u32>(0x04041F04u, 0x000004u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 47u: { return vec2<u32>(0x04020100u, 0x100804u); } // /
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
        case 58u: { return vec2<u32>(0x0C0C0000u, 0x000C0Cu); } // :
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); } // V
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); } // k
        case 111u: { return vec2<u32>(0x11110E00u, 0x0E1111u); } // o
        case 115u: { return vec2<u32>(0x0E100F00u, 0x1E0101u); } // s
        case 116u: { return vec2<u32>(0x08081C08u, 0x060808u); } // t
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

fn draw_label6(px: f32, py: f32, ox: f32, oy: f32, sc: f32, c0: u32, c1: u32, c2: u32, c3: u32, c4: u32, c5: u32) -> f32 {
    let pitch = 6.0 * sc;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * sc) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 6) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * sc) { return 0.0; }
    var code = c0;
    switch (ci) {
        case 1: { code = c1; }
        case 2: { code = c2; }
        case 3: { code = c3; }
        case 4: { code = c4; }
        case 5: { code = c5; }
        default: { code = c0; }
    }
    return sample_glyph_px(code, i32(floor(cx / sc)), i32(floor(ly / sc)));
}

fn draw_label8(
    px: f32, py: f32, ox: f32, oy: f32, sc: f32,
    c0: u32, c1: u32, c2: u32, c3: u32, c4: u32, c5: u32, c6: u32, c7: u32,
) -> f32 {
    let pitch = 6.0 * sc;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * sc) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 8) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * sc) { return 0.0; }
    var code = c0;
    switch (ci) {
        case 1: { code = c1; }
        case 2: { code = c2; }
        case 3: { code = c3; }
        case 4: { code = c4; }
        case 5: { code = c5; }
        case 6: { code = c6; }
        case 7: { code = c7; }
        default: { code = c0; }
    }
    return sample_glyph_px(code, i32(floor(cx / sc)), i32(floor(ly / sc)));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let w = f32(dims.x);
    let h = f32(dims.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let exposure = clamp(u_w12.params_a.z, 0.45, 1.8);
    let cursor_u = clamp(u_w12.params_b.z, 0.0, 1.0);
    let cursor_lv = safe01(u_w12.params_b.w);

    // Authentic backlit Prussian-blue cyanotype paper (#0a2546 margin -> #15467a center)
    let c_edge = vec3<f32>(0.003, 0.019, 0.061);
    let c_mid = vec3<f32>(0.007, 0.061, 0.195);
    let dist_c = length(vec2<f32>((px / w - 0.5) * 1.15, (py / h - 0.5) * 1.35));
    let fiber = fract(sin(dot(vec2<f32>(px, py), vec2<f32>(12.9898, 78.233))) * 43758.5453);
    var col = mix(c_mid, c_edge, clamp(dist_c, 0.0, 1.0)) * (0.95 + 0.08 * fiber) * exposure;

    let chalk = vec3<f32>(0.885, 0.942, 1.000);
    let ink_dim = vec3<f32>(0.36, 0.62, 0.88);
    let bx0 = BEZEL_SAFE_INSET_PX;
    let by0 = BEZEL_SAFE_INSET_PX;
    let bx1 = w - BEZEL_SAFE_INSET_PX;
    let by1 = h - BEZEL_SAFE_INSET_PX;

    // Double-ruled architectural drafting border inside 24px bezel safety margin
    let in_outer = px >= bx0 && px <= bx1 && py >= by0 && py <= by1;
    let on_outer = in_outer && (abs(px - bx0) < 1.2 || abs(px - bx1) < 1.2 || abs(py - by0) < 1.2 || abs(py - by1) < 1.2);
    let on_inner = (px >= bx0 + 5.0 && px <= bx1 - 5.0 && py >= by0 + 5.0 && py <= by1 - 5.0)
        && (abs(px - (bx0 + 5.0)) < 0.9 || abs(px - (bx1 - 5.0)) < 0.9 || abs(py - (by0 + 5.0)) < 0.9 || abs(py - (by1 - 5.0)) < 0.9);
    if (on_outer) { col = mix(col, chalk, 0.78); }
    if (on_inner) { col = mix(col, ink_dim, 0.45); }

    let plot_x0 = bx0 + 18.0;
    let plot_x1 = bx1 - 18.0;
    let plot_y0 = by0 + 26.0;
    let plot_y1 = by1 - 68.0; // reserves lower band for engineering title block & freq ticks
    let plot_w = max(plot_x1 - plot_x0, 1.0);
    let plot_h = max(plot_y1 - plot_y0, 1.0);

    // Fine 24px drafting sheet grid + major 120px octave grid
    if (px >= plot_x0 && px <= plot_x1 && py >= plot_y0 && py <= plot_y1) {
        let minor_x = abs(fract((px - plot_x0) / 24.0) - 0.5) > 0.475;
        let minor_y = abs(fract((py - plot_y0) / 24.0) - 0.5) > 0.475;
        let major_x = abs(fract((px - plot_x0) / (plot_w / 10.0)) - 0.5) > 0.493;
        let major_y = abs(fract((py - plot_y0) / (plot_h / 5.0)) - 0.5) > 0.488;
        if (minor_x || minor_y) { col += ink_dim * 0.14; }
        if (major_x || major_y) { col += chalk * 0.24; }

        // 60 ISO 1/6-octave cross-hatched elevation columns
        let cols = 60.0;
        let col_w = plot_w / cols;
        let col_f = (px - plot_x0) / col_w;
        let ci = u32(clamp(floor(col_f), 0.0, 59.0));
        let lx = fract(col_f) * col_w;
        let pad_c = 2.0;
        let b_data = bands_a[ci];
        let lv = safe01(b_data.x);
        let pk = safe01(b_data.y);
        let top_y = plot_y1 - lv * plot_h;
        let pk_y = plot_y1 - pk * plot_h;

        if (lx >= pad_c && lx <= col_w - pad_c) {
            // 45-degree technical drafting cross-hatch fill inside each elevation column
            if (py >= top_y && py <= plot_y1) {
                let diag_a = abs(fract((px + py) * 0.14) - 0.5) < 0.09;
                let diag_b = abs(fract((px - py) * 0.14) - 0.5) < 0.06;
                let hatch = select(0.0, 0.58, diag_a) + select(0.0, 0.18, diag_b && lv > 0.55);
                col += chalk * (0.09 + hatch * 0.65);

                // Crisp 1px chalk vertical walls
                let on_wall = lx < pad_c + 1.05 || lx > col_w - pad_c - 1.05;
                if (on_wall) { col = mix(col, chalk, 0.85); }
            }
            // Razor-sharp 2px crest cap
            if (abs(py - top_y) < 1.2) { col = mix(col, chalk, 0.96); }

            // Dashed peak-hold datum tick above column
            if (abs(py - pk_y) < 1.0 && fract(lx * 0.25) < 0.65) {
                col = mix(col, vec3<f32>(0.78, 0.92, 1.00), 0.82);
            }
        }

        // Automated dimension leader crosshair tracking cursor_u (matches 3D Cursor_Rule!)
        let cur_gate = smoothstep(0.001, 0.015, cursor_lv);
        if (cur_gate > 0.001) {
            let cur_x = plot_x0 + cursor_u * plot_w;
            let cur_y = plot_y1 - cursor_lv * plot_h;
            let d_cx = abs(px - cur_x);
            if (d_cx < 1.0 && fract(py * 0.08) < 0.68) {
                col = mix(col, chalk, 0.82 * cur_gate);
            }
            // Horizontal dimension arrow from left axis to cursor peak
            if (abs(py - cur_y) < 0.9 && px >= plot_x0 && px <= cur_x) {
                col = mix(col, chalk, 0.52 * cur_gate);
            }
            // 45-degree architectural arrowhead at (cur_x, cur_y)
            let dx_a = cur_x - px;
            let dy_a = abs(py - cur_y);
            if (dx_a >= 0.0 && dx_a <= 9.0 && abs(dy_a - dx_a * 0.45) < 0.95) {
                col = mix(col, chalk, 0.92 * cur_gate);
            }
            // Small target diamond around dominant peak node
            let d_diam = abs(px - cur_x) + abs(py - cur_y);
            if (abs(d_diam - 7.0) < 1.1) {
                col = mix(col, vec3<f32>(1.0, 1.0, 1.0), 0.96 * cur_gate);
            }
            // Annotated 45-deg callout leader extending right from cursor node
            let call_dx = px - cur_x;
            let call_dy = cur_y - py;
            if (call_dx > 7.0 && call_dx < 38.0 && abs(call_dy - call_dx * 0.65) < 0.95) {
                col = mix(col, chalk, 0.86 * cur_gate);
            }
            if (call_dx >= 38.0 && call_dx < 164.0 && abs(call_dy - 24.7) < 0.95) {
                col = mix(col, chalk, 0.86 * cur_gate);
            }
            let tag_x = cur_x + 42.0;
            let tag_y = max(cur_y - 42.0, plot_y0 + 2.0);
            if (tag_x + 110.0 < plot_x1) {
                if (px >= tag_x - 4.0 && px <= tag_x + 102.0 && py >= tag_y - 3.0 && py <= tag_y + 17.0) {
                    col = mix(col, c_edge * 0.7, 0.82 * cur_gate);
                    let on_tag_b = abs(px - (tag_x - 4.0)) < 0.9 || abs(px - (tag_x + 102.0)) < 0.9
                        || abs(py - (tag_y - 3.0)) < 0.9 || abs(py - (tag_y + 17.0)) < 0.9;
                    if (on_tag_b) { col = mix(col, chalk, 0.55 * cur_gate); }
                }
                let t_pk = draw_packed8(px, py, tag_x, tag_y, 2.0, u_w12.label_a);
                col = mix(col, chalk, t_pk * 0.95 * cur_gate);
            }
        }
    }

    // Ruled Engineering Title Block (bottom-right inside 24px border)
    let tb_x0 = w - 660.0;
    let tb_x1 = bx1 - 12.0;
    let tb_y0 = plot_y1 + 12.0;
    let tb_y1 = by1 - 10.0;
    if (px >= tb_x0 && px <= tb_x1 && py >= tb_y0 && py <= tb_y1) {
        let on_tb = abs(px - tb_x0) < 1.1 || abs(px - tb_x1) < 1.1 || abs(py - tb_y0) < 1.1 || abs(py - tb_y1) < 1.1;
        let on_mid = abs(py - (tb_y0 + 22.0)) < 0.9 || abs(px - (tb_x0 + 266.0)) < 0.9 || abs(px - (tb_x0 + 440.0)) < 0.9;
        col = mix(col, c_edge * 0.75, 0.55);
        if (on_tb || on_mid) { col = mix(col, chalk, 0.82); }
    }

    // Title block tabular-nums readouts & header
    var txt = 0.0;
    txt = max(txt, draw_label6(px, py, tb_x0 + 12.0, tb_y0 + 6.0, 2.0, 83u, 79u, 78u, 79u, 82u, 65u)); // SONORA
    txt = max(txt, draw_label8(px, py, tb_x0 + 94.0, tb_y0 + 6.0, 2.0, 65u, 67u, 79u, 85u, 83u, 84u, 73u, 67u)); // ACOUSTIC
    txt = max(txt, draw_label6(px, py, tb_x0 + 200.0, tb_y0 + 6.0, 2.0, 80u, 76u, 65u, 84u, 32u, 32u)); // PLAT
    txt = max(txt, draw_packed8(px, py, tb_x0 + 286.0, tb_y0 + 6.0, 2.0, u_w12.label_c)); // SCALE
    txt = max(txt, draw_packed8(px, py, tb_x0 + 458.0, tb_y0 + 6.0, 2.0, u_w12.label_d)); // SLOPE
    txt = max(txt, draw_packed8(px, py, tb_x0 + 14.0, tb_y0 + 29.0, 2.0, u_w12.label_a)); // PEAK HZ
    txt = max(txt, draw_packed8(px, py, tb_x0 + 286.0, tb_y0 + 29.0, 2.0, u_w12.label_b)); // dBFS
    txt = max(txt, draw_label6(px, py, tb_x0 + 458.0, tb_y0 + 29.0, 2.0, 49u, 47u, 54u, 79u, 67u, 84u)); // 1/6OCT
    // Lower-left frequency markings (true log spacing, clear of title block at x=876)
    txt = max(txt, draw_label6(px, py, plot_x0 + 4.0, plot_y1 + 18.0, 2.0, 50u, 48u, 72u, 122u, 32u, 32u)); // 20Hz
    txt = max(txt, draw_label6(px, py, plot_x0 + plot_w * 0.233, plot_y1 + 18.0, 2.0, 49u, 48u, 48u, 72u, 122u, 32u)); // 100Hz
    txt = max(txt, draw_label6(px, py, plot_x0 + plot_w * 0.466, plot_y1 + 18.0, 2.0, 53u, 48u, 48u, 72u, 122u, 32u)); // 500Hz
    col = mix(col, chalk, txt * 0.94);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.0));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
