// Ridge Horizon — 28-Slice Scrolling Isometric Hidden-Line Acoustic Relief (1280x512 Rgba16Float)
// Strict front-to-back per-column Y-horizon occlusion: newest foreground slices glow molten copper-cyan
// while masking older indigo-obsidian slices receding into depth perspective.
// Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const NUM_SLICES: u32 = 28u;
const NUM_BANDS: u32 = 128u;

struct RtaWave12Uniform {
    params_a: vec4<f32>, // [slice_speed, elevation_gain, depth_perspective, mode_flag]
    params_b: vec4<f32>, // [time_sec, hold_flag, slice_phase, avg_energy]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w12: RtaWave12Uniform;
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 28 * 128 ordered front(0)..back(27), .x=level

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 48u: { return vec2<u32>(0x1B19110Eu, 0x0E1113u); }
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); }
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); }
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); }
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); }
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); }
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); }
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); }
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); }
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); }
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); }
        case 122u: { return vec2<u32>(0x04020F00u, 0x0F0804u); }
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn sample_glyph_px(code: u32, col: i32, row: i32) -> f32 {
    if (col < 0 || col > 4 || row < 0 || row > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let byte_v = select((bits.y >> (u32(row - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row) * 8u)) & 0xFFu, row < 4);
    return select(0.0, 1.0, ((byte_v >> u32(4 - col)) & 1u) == 1u);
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

fn sample_slice_band(slice_idx: u32, u01: f32) -> f32 {
    let pos = clamp(u01, 0.0, 1.0) * f32(NUM_BANDS - 1u);
    let b0 = u32(clamp(floor(pos), 0.0, f32(NUM_BANDS - 1u)));
    let b1 = min(b0 + 1u, NUM_BANDS - 1u);
    let frac = pos - floor(pos);
    let base = slice_idx * NUM_BANDS;
    return safe01(mix(bands_a[base + b0].x, bands_a[base + b1].x, frac));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let w = f32(dims.x);
    let h = f32(dims.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let elev_gain = clamp(u_w12.params_a.y, 0.35, 1.8);
    let depth_persp = clamp(u_w12.params_a.z, 0.35, 1.4);
    let mode_v = u_w12.params_a.w;
    let frac_phase = clamp(u_w12.params_b.z, 0.0, 1.0);

    // Deep gallery obsidian-indigo shadowbox backdrop
    let y_norm = py / h;
    var col = mix(vec3<f32>(0.014, 0.018, 0.044), vec3<f32>(0.004, 0.005, 0.012), clamp(y_norm, 0.0, 1.0));

    let pad_x = BEZEL_SAFE_INSET_PX + 10.0;
    let base_y_front = h - (BEZEL_SAFE_INSET_PX + 26.0);
    let back_top_margin = BEZEL_SAFE_INSET_PX + 96.0;
    let y_up_px = base_y_front - py;

    // Front-to-back strict per-column Y-horizon hidden-line occlusion across 28 isometric slices
    var max_horizon_y = 0.0;
    var hit_found = false;

    for (var s = 0u; s < NUM_SLICES; s = s + 1u) {
        let depth_t = (f32(s) + frac_phase * 0.65) / f32(NUM_SLICES);
        let depth_c = clamp(depth_t, 0.0, 1.0);

        // Isometric perspective narrowing & vertical lift toward the rear horizon
        let row_width = (w - pad_x * 2.0) * (1.0 - 0.34 * depth_persp * depth_c);
        let x_skew = depth_c * 18.0 * depth_persp;
        let row_x0 = (w - row_width) * 0.5 + x_skew * 0.25;
        let row_x1 = row_x0 + row_width;

        if (px < row_x0 || px > row_x1) { continue; }
        let u_band = clamp((px - row_x0) / max(row_width, 1.0), 0.0, 1.0);

        let lv = sample_slice_band(s, u_band);
        let base_y_up = depth_c * (base_y_front - back_top_margin - 48.0);
        let persp_amp = (1.0 - 0.42 * depth_c) * (118.0 * elev_gain);
        let ridge_y_up = base_y_up + lv * persp_amp;

        // Only draw pixels strictly above the foreground occlusion horizon!
        if (ridge_y_up > max_horizon_y) {
            let d_crest = abs(y_up_px - ridge_y_up);
            let is_under = y_up_px >= 0.0 && y_up_px <= ridge_y_up && y_up_px >= max_horizon_y;

            if (!hit_found && is_under) {
                // Opaque dark-obsidian ridge skirt occluding older slices behind it
                let skirt_depth = clamp((ridge_y_up - y_up_px) / max(persp_amp * 0.65, 16.0), 0.0, 1.0);
                let skirt_front = mix(vec3<f32>(0.024, 0.018, 0.030), vec3<f32>(0.010, 0.015, 0.042), depth_c);
                let skirt_fill = skirt_front * (1.0 - 0.50 * skirt_depth);

                // Molten copper-cyan foreground crest (#ff9240 / #42f5e8) fading to indigo-obsidian rear
                let c_copper = vec3<f32>(1.000, 0.285, 0.052);
                let c_cyan = vec3<f32>(0.055, 0.920, 0.815);
                let c_indigo = vec3<f32>(0.072, 0.125, 0.340);
                let front_tint = mix(c_cyan, c_copper, select(smoothstep(0.08, 0.88, lv), 1.0 - u_band, mode_v > 0.5));
                let crest_col = mix(front_tint, c_indigo, pow(depth_c, 0.72));

                let line_w = mix(2.0, 1.05, depth_c);
                let crest_aa = 1.0 - smoothstep(line_w * 0.4, line_w * 1.15, d_crest);
                let crest_glow = exp(-d_crest * 0.26) * (1.0 - depth_c * 0.76) * (0.38 + 0.62 * lv);
                let fade = 1.0 - 0.58 * depth_c;

                col = skirt_fill + crest_col * (crest_aa * (2.05 - 0.85 * depth_c) + crest_glow * 0.78) * fade;
                hit_found = true;
            }
            max_horizon_y = ridge_y_up;
        }
    }

    // Bezel-safe copper calibration labels along bottom shadowbox margin
    let lb_y = h - BEZEL_SAFE_INSET_PX + 2.0;
    var txt = 0.0;
    txt = max(txt, draw_label4(px, py, pad_x + 4.0, lb_y - 16.0, 2.0, 50u, 48u, 72u, 122u));
    txt = max(txt, draw_label4(px, py, w * 0.5 - 24.0, lb_y - 16.0, 2.0, 49u, 107u, 72u, 122u));
    txt = max(txt, draw_label4(px, py, w - pad_x - 48.0, lb_y - 16.0, 2.0, 50u, 48u, 107u, 32u));
    txt = max(txt, draw_label4(px, py, pad_x + 4.0, BEZEL_SAFE_INSET_PX, 2.0, 50u, 56u, 83u, 68u)); // 28SD
    col = mix(col, vec3<f32>(0.96, 0.58, 0.30), txt * 0.82);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(7.0));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
