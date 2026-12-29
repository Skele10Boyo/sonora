// ndsp-waterfall — True 3D Perspective 64x32 Wire-Mesh Spectral Terrain Stage
// Resolution: 1536 x 512 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const WF_BANDS: u32 = 64u;
const WF_SLICES: u32 = 32u;

struct NdspWave15Uniform {
    params_a: vec4<f32>, // [pitch_deg, time_depth, floor_db, hold_flag]
    params_b: vec4<f32>, // [time_sec, peak_norm, avg_energy, floor_lin]
    aux_a: vec4<f32>,    // [peak_hz, peak_db, 0, 0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // PITCH
    label_b: vec4<u32>,  // DEPTH
    label_c: vec4<u32>,  // PEAK HZ
    label_d: vec4<u32>,  // PEAK DB
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w15: NdspWave15Uniform;
// [0..512): 32 slices x 64 bands packed 4 per vec4 (slice z = 0 newest front .. 31 oldest back)
// [512..576): live 64-band baseline RTA [smooth_lv, peak_lv, 0, 0]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn pick_f32_4(v: vec4<f32>, idx: u32) -> f32 {
    switch (idx) {
        case 0u: { return v.x; }
        case 1u: { return v.y; }
        case 2u: { return v.z; }
        default: { return v.w; }
    }
}

fn sample_slice_band(slice_idx: u32, band_idx: u32) -> f32 {
    let flat = slice_idx * WF_BANDS + band_idx;
    let vec_i = flat >> 2u;
    let comp = flat & 3u;
    return safe01(pick_f32_4(data_buf[vec_i], comp));
}

fn sample_slice_linear(slice_idx: u32, u_f: f32) -> f32 {
    let pos = clamp(u_f, 0.0, 1.0) * f32(WF_BANDS - 1u);
    let b0 = u32(floor(pos));
    let b1 = min(b0 + 1u, WF_BANDS - 1u);
    let t = fract(pos);
    return mix(sample_slice_band(slice_idx, b0), sample_slice_band(slice_idx, b1), t);
}

fn mesh_ramp(t: f32) -> vec3<f32> {
    let u = clamp(t, 0.0, 1.0);
    let c_valley = vec3<f32>(0.039, 0.090, 0.212); // #0a1736
    let c_mid = vec3<f32>(0.125, 0.922, 0.847);    // #20ebd8
    let c_amber = vec3<f32>(1.000, 0.753, 0.220);  // #ffc038
    let c_hdr = vec3<f32>(1.000, 0.985, 0.940);    // #ffffff peak
    if (u < 0.45) {
        return mix(c_valley, c_mid, u / 0.45);
    } else if (u < 0.80) {
        return mix(c_mid, c_amber, (u - 0.45) / 0.35);
    }
    return mix(c_amber, c_hdr, (u - 0.80) / 0.20) * 1.45;
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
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
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); } // k
        case 109u: { return vec2<u32>(0x151A0000u, 0x111115u); } // m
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
        let plate = mix(cur_col * 0.16, vec3<f32>(0.006, 0.014, 0.030), 0.92);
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

    let x0 = BEZEL_SAFE_INSET_PX;
    let x1 = w - BEZEL_SAFE_INSET_PX;
    let y_top = BEZEL_SAFE_INSET_PX;
    let y_bot = h - BEZEL_SAFE_INSET_PX;
    let cx = 0.5 * (x0 + x1);
    let half_w = 0.5 * (x1 - x0);

    let pitch_deg = clamp(u_w15.params_a.x, 18.0, 62.0);
    let time_depth = clamp(u_w15.params_a.y, 0.40, 1.80);
    let pitch_n = (pitch_deg - 18.0) / 44.0;

    // Deep midnight terrain backdrop
    let v_all = clamp((py - y_top) / max(y_bot - y_top, 1.0), 0.0, 1.0);
    var col = mix(vec3<f32>(0.008, 0.018, 0.044), vec3<f32>(0.005, 0.010, 0.024), v_all);

    // 3D perspective mesh stage [y_wf_top .. y_wf_bot] + front baseline 64-band RTA apron
    let y_wf_top = y_top + 40.0;
    let y_wf_bot = mix(y_top + 120.0, y_bot - 84.0, 1.0);
    let y_rta_top = y_wf_bot + 12.0;
    let wf_h = max(y_wf_bot - y_wf_top, 1.0);
    let max_ridge_h = wf_h * 0.46; // Keeps combined perspective height <= 0.84 vertical headroom

    if (px >= x0 && px <= x1 && py >= y_wf_top && py <= y_wf_bot) {
        // Subtle vanishing horizon plane grid lines
        let horizon_y = y_wf_bot - wf_h * (0.42 + 0.22 * pitch_n) * clamp(0.75 + 0.25 * time_depth, 0.65, 1.08);
        if (abs(py - horizon_y) < 0.75) {
            col += vec3<f32>(0.06, 0.20, 0.34) * 0.45;
        }

        // True front-to-back hidden-surface occlusion traversal across 32 perspective slices
        let z_front_y = y_wf_bot - 6.0;
        let z_back_y = max(y_wf_top + max_ridge_h * 0.56, horizon_y);
        let spread_back = mix(0.46, 0.34, pitch_n);

        var min_occ_y = y_wf_bot + 16.0;
        for (var zi: u32 = 0u; zi < WF_SLICES; zi = zi + 1u) {
            let z_norm = f32(zi) / f32(WF_SLICES - 1u);
            // Perspective foreshortening
            let persp_k = 1.0 / (1.0 + z_norm * (1.2 + 0.95 * time_depth));
            let persp_back = 1.0 / (1.0 + (1.2 + 0.95 * time_depth));
            let dz = (1.0 - persp_k) / max(1.0 - persp_back, 0.001);

            let span_hw = half_w * mix(0.96, spread_back, dz);
            let sx_l = cx - span_hw;
            let sx_r = cx + span_hw;
            let sy_base = mix(z_front_y, z_back_y, dz);

            // Subtle rightward oblique shift to accentuate 3D X-Y-Z depth
            let obliq_x = (dz - 0.15) * 28.0 * (time_depth - 0.2);
            let u_f = (px - (sx_l + obliq_x)) / max(sx_r - sx_l, 1.0);
            if (u_f >= 0.0 && u_f <= 1.0) {
                let amp_z = sample_slice_linear(zi, u_f);
                let elev = amp_z * max_ridge_h * mix(1.0, 0.52, dz);
                let y_ridge = clamp(sy_base - elev, y_wf_top + 4.0, y_wf_bot);

                if (py < min_occ_y) {
                    // Depth fog attenuation toward back horizon
                    let fog = mix(1.0, 0.34, dz);
                    let d_rib = abs(py - y_ridge);

                    // Transverse time-slice contour rib
                    if (d_rib < 2.2) {
                        let glow = exp(-d_rib * d_rib * 0.65);
                        let rib_col = mesh_ramp(amp_z) * smoothstep(0.002, 0.020, amp_z);
                        col += rib_col * glow * fog * 1.18;
                    }

                    // Solid hidden-surface skirt below ridge with longitudinal frequency splines
                    if (py >= y_ridge) {
                        let skirt_t = clamp((py - y_ridge) / max(sy_base - y_ridge + 8.0, 1.0), 0.0, 1.0);
                        let fill_c = mix(mesh_ramp(amp_z * 0.62) * 0.18, vec3<f32>(0.014, 0.032, 0.082), skirt_t);
                        col = mix(col, fill_c * fog, 0.88);

                        // Highlight crisp transverse ridge crest along top edge on skirt
                        if (d_rib < 1.35) {
                            col += mesh_ramp(amp_z) * fog * 0.92 * smoothstep(0.002, 0.020, amp_z);
                        }

                        // Compute longitudinal spline proximity connecting slice zi -> zi+1 across 64 bands
                        let z_next = min(zi + 1u, WF_SLICES - 1u);
                        let freq_u = u_f * 31.0;
                        let frac_u = fract(freq_u);
                        let dist_u = min(frac_u, 1.0 - frac_u);
                        let long_w = mix(0.085, 0.125, dz);
                        if (dist_u < long_w && zi < WF_SLICES - 1u) {
                            let long_glow = 1.0 - dist_u / long_w;
                            let amp_n = sample_slice_linear(z_next, u_f);
                            let mid_a = 0.5 * (amp_z + amp_n);
                            col += mesh_ramp(mid_a * 0.85) * long_glow * fog * 0.58 * smoothstep(0.002, 0.020, mid_a);
                        }
                        break;
                    }
                    min_occ_y = min(min_occ_y, y_ridge);
                }
            }
        }
    }

    // Front apron baseline 64-band live RTA strip directly matching the front terrain edge
    if (px >= x0 && px <= x1 && py >= y_rta_top && py <= y_bot) {
        let u_x = clamp((px - x0) / max(x1 - x0, 1.0), 0.0, 1.0);
        let b_pos = u_x * f32(WF_BANDS);
        let bi = u32(clamp(floor(b_pos), 0.0, f32(WF_BANDS - 1u)));
        let local_x = fract(b_pos);
        let bar_mask = smoothstep(0.10, 0.20, local_x) * (1.0 - smoothstep(0.80, 0.90, local_x));

        let rec = data_buf[512u + bi];
        let lv = clamp(safe01(rec.x) * 0.84, 0.0, 0.84);
        let pk = clamp(safe01(rec.y) * 0.84, 0.0, 0.88);
        let rta_h = max(y_bot - y_rta_top, 1.0);
        let v_up = (y_bot - py) / rta_h;

        col = mix(col, vec3<f32>(0.010, 0.022, 0.048), 0.55);
        if (v_up <= lv && bar_mask > 0.01) {
            col += mesh_ramp(v_up / max(lv, 0.05) * lv) * bar_mask * 1.15;
        }
        let d_pk = abs(v_up - pk);
        if (pk > 0.004 && d_pk < 0.045) {
            col += vec3<f32>(1.0, 0.92, 0.65) * bar_mask * exp(-d_pk * 85.0) * 1.2;
        }
    }

    // Framed dark-backed top telemetry plates inside bezel safe inset
    let edge_c = vec3<f32>(0.125, 0.922, 0.847) * 0.72;
    col = draw_frame_box(px, py, x0 + 4.0, y_top + 4.0, x0 + 136.0, y_top + 30.0, edge_c, col);
    col = draw_frame_box(px, py, x0 + 148.0, y_top + 4.0, x0 + 280.0, y_top + 30.0, edge_c * 0.85, col);
    col = draw_frame_box(px, py, x1 - 280.0, y_top + 4.0, x1 - 148.0, y_top + 30.0, vec3<f32>(1.0, 0.75, 0.22) * 0.78, col);
    col = draw_frame_box(px, py, x1 - 136.0, y_top + 4.0, x1 - 4.0, y_top + 30.0, vec3<f32>(1.0, 0.75, 0.22) * 0.78, col);

    var txt = 0.0;
    txt = max(txt, draw_packed8(px, py, x0 + 18.0, y_top + 10.0, 1.9, u_w15.label_a));
    txt = max(txt, draw_packed8(px, py, x0 + 162.0, y_top + 10.0, 1.9, u_w15.label_b));
    txt = max(txt, draw_packed8(px, py, x1 - 266.0, y_top + 10.0, 1.9, u_w15.label_c));
    txt = max(txt, draw_packed8(px, py, x1 - 122.0, y_top + 10.0, 1.9, u_w15.label_d));
    col = mix(col, vec3<f32>(0.90, 0.99, 1.00), txt * 0.96);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(6.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
