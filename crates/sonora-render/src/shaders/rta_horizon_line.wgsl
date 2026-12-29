// Horizon Line — Frameless Smoked-Quartz Bipolar Water-Horizon Monolith (1536x512 Rgba16Float)
// Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;

struct RtaWave12Uniform {
    params_a: vec4<f32>, // [ripple_damping, twilight_shift, horizon_glow, mode_flag]
    params_b: vec4<f32>, // [time_sec, hold_flag, sub_energy, side_width]
    aux_a: vec4<f32>,    // [peak_u, peak_hz, peak_db, aux]
    aux_b: vec4<f32>,    // [cursor_u, cursor_lv, slice_phase, aux]
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w12: RtaWave12Uniform;
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 256 bands: [smooth, peak, side_width, raw]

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
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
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

fn catmull_rom(p0: f32, p1: f32, p2: f32, p3: f32, t: f32) -> f32 {
    let t2 = t * t;
    let t3 = t2 * t;
    return 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
    );
}

fn sample_band_cr(u01: f32) -> vec3<f32> {
    let pos = clamp(u01, 0.0, 1.0) * 255.0;
    let idx = i32(floor(pos));
    let frac = pos - floor(pos);
    let i0 = u32(clamp(idx - 1, 0, 255));
    let i1 = u32(clamp(idx, 0, 255));
    let i2 = u32(clamp(idx + 1, 0, 255));
    let i3 = u32(clamp(idx + 2, 0, 255));
    let lv = safe01(catmull_rom(bands_a[i0].x, bands_a[i1].x, bands_a[i2].x, bands_a[i3].x, frac));
    let pk = safe01(catmull_rom(bands_a[i0].y, bands_a[i1].y, bands_a[i2].y, bands_a[i3].y, frac));
    let sd = safe01(mix(bands_a[i1].z, bands_a[i2].z, frac));
    return vec3<f32>(lv, pk, sd);
}

fn twilight_grad(elev01: f32, shift_v: f32) -> vec3<f32> {
    // Linear sRGB stops for: #ffb84d golden horizon -> #5b2c82 dusk violet -> #0b1d48 zenith
    let c_gold = vec3<f32>(1.000, 0.480, 0.074);
    let c_dusk = vec3<f32>(0.105, 0.025, 0.223);
    let c_zen = vec3<f32>(0.003, 0.012, 0.065);
    let c_rose = vec3<f32>(0.550, 0.095, 0.145);
    let mid_tint = mix(c_dusk, c_rose, clamp(shift_v * 0.65, 0.0, 0.65));
    let e = clamp(elev01, 0.0, 1.0);
    if (e < 0.42) {
        return mix(c_gold, mid_tint, smoothstep(0.0, 0.42, e));
    }
    return mix(mid_tint, c_zen, smoothstep(0.42, 1.0, e));
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let w = f32(dims.x);
    let h = f32(dims.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let ripple_damp = clamp(u_w12.params_a.x, 0.15, 1.0);
    let twi_shift = clamp(u_w12.params_a.y, 0.0, 1.0);
    let h_glow = clamp(u_w12.params_a.z, 0.25, 2.0);
    let mode_v = u_w12.params_a.w;
    let t_sec = u_w12.params_b.x;
    let sub_e = safe01(u_w12.params_b.z);
    let side_w = safe01(u_w12.params_b.w);

    let pad_x = BEZEL_SAFE_INSET_PX + 10.0;
    let mid_y = h * 0.5;
    let usable_h = mid_y - (BEZEL_SAFE_INSET_PX + 8.0);
    let u_freq = clamp((px - pad_x) / max(w - pad_x * 2.0, 1.0), 0.0, 1.0);
    let in_plot_x = px >= pad_x && px <= w - pad_x;

    // Background zenith-to-horizon twilight atmospheric sky & deep abyss water
    let y_rel = py - mid_y;
    let sky_t = clamp(-y_rel / max(mid_y, 1.0), 0.0, 1.0);
    let wat_t = clamp(y_rel / max(mid_y, 1.0), 0.0, 1.0);

    var col = vec3<f32>(0.0);
    if (y_rel <= 0.0) {
        // Upper sky hemisphere (#0b1d48 zenith -> #5b2c82 dusk -> warm solar haze near horizon)
        let sky_bg = twilight_grad(pow(sky_t, 0.72), twi_shift) * (0.28 + 0.42 * (1.0 - sky_t));
        col = sky_bg;

        if (in_plot_x) {
            let b = sample_band_cr(u_freq);
            let mtn_h = b.x * usable_h;
            let pk_h = b.y * usable_h;
            let dist_up = -y_rel;

            // Subtle vertical dusk-grid ticks
            let oct_grid = pow(max(cos(u_freq * 3.14159265 * 10.0), 0.0), 220.0);
            col += vec3<f32>(0.22, 0.28, 0.48) * oct_grid * 0.14;

            if (dist_up <= mtn_h) {
                let elev = clamp(dist_up / max(usable_h, 1.0), 0.0, 1.0);
                let ridge_frac = clamp(dist_up / max(mtn_h, 1.0), 0.0, 1.0);
                let sil = twilight_grad(clamp(elev * 0.92 + (1.0 - ridge_frac) * 0.10, 0.0, 1.0), twi_shift);
                let body_gain = (0.72 + 1.05 * ridge_frac * ridge_frac) * (0.85 + 0.28 * b.x);
                col = sil * body_gain;
                // Subtle golden rim mist right along the waterline
                col += vec3<f32>(1.00, 0.56, 0.12) * exp(-dist_up * 0.045) * 0.55 * h_glow;
            }
            // Incandescent solar-gold mountain crest contour (1.6 px AA)
            let d_crest = abs(dist_up - mtn_h);
            let crest_line = 1.0 - smoothstep(0.6, 2.2, d_crest);
            let crest_halo = exp(-d_crest * 0.18) * 0.38 * h_glow;
            col += vec3<f32>(1.00, 0.72, 0.24) * (crest_line * 1.65 + crest_halo);

            // Gossamer peak-hold ridge contour above the mountain silhouette
            let d_pk = abs(dist_up - pk_h);
            let pk_line = 1.0 - smoothstep(0.5, 1.6, d_pk);
            let dash = step(0.35, fract(px * 0.06));
            let pk_vis = select(pk_line, pk_line * dash, mode_v > 0.5);
            col += vec3<f32>(0.98, 0.88, 0.68) * pk_vis * 0.62;
        }
    } else {
        // Lower water hemisphere: inverted depth-attenuated reflection + capillary wave ripples
        let depth_atten = exp(-wat_t * 2.15);
        let water_bg = mix(vec3<f32>(0.025, 0.018, 0.055), vec3<f32>(0.002, 0.006, 0.024), smoothstep(0.0, 0.9, wat_t));
        col = water_bg;

        if (in_plot_x) {
            let b_local = sample_band_cr(u_freq);
            let r_sig = sub_e * 0.6 + side_w * 0.4 + b_local.z * 0.35;
            let ripple_amp = (0.022 * r_sig) * smoothstep(0.002, 0.025, r_sig) * (1.25 - 0.82 * ripple_damp);
            // Foreshortened perspective horizontal capillary wave equation
            let persp_z = 1.0 / (wat_t + 0.09);
            let cap_a = sin(persp_z * 9.5 - t_sec * 3.8 + u_freq * 18.0);
            let cap_b = sin(persp_z * 21.0 + t_sec * 5.2 - u_freq * 42.0 + b_local.z * 6.0);
            let cap_c = cos(persp_z * 38.0 - t_sec * 2.4 + u_freq * 68.0);
            let wave = cap_a * 0.50 + cap_b * 0.33 + cap_c * 0.17;

            let u_rip = clamp(u_freq + wave * ripple_amp * smoothstep(0.0, 0.25, wat_t), 0.0, 1.0);
            let b_ref = sample_band_cr(u_rip);
            let ref_h = b_ref.x * usable_h;
            let dist_dn = y_rel;

            let fresnel = 0.28 + 0.72 * pow(1.0 - wat_t, 2.1);
            if (dist_dn <= ref_h) {
                let elev_r = clamp(dist_dn / max(usable_h, 1.0), 0.0, 1.0);
                let ridge_r = clamp(dist_dn / max(ref_h, 1.0), 0.0, 1.0);
                let sil_r = twilight_grad(clamp(elev_r * 0.88 + (1.0 - ridge_r) * 0.12, 0.0, 1.0), twi_shift);
                let shimmer = 0.72 + 0.45 * max(wave, 0.0);
                col = mix(water_bg, sil_r * (0.58 + 0.65 * ridge_r) * shimmer, depth_atten * fresnel * 0.88);
            }
            // Inverted shimmer crest + horizontal capillary gold glint lines
            let d_crest_r = abs(dist_dn - ref_h);
            let crest_r = (1.0 - smoothstep(0.7, 3.0, d_crest_r)) * depth_atten * 0.85;
            col += vec3<f32>(1.00, 0.62, 0.18) * crest_r * (0.75 + 0.45 * wave);

            let glint_band = pow(max(0.5 + 0.5 * cap_a, 0.0), 10.0) * (0.4 + 0.6 * max(cap_b, 0.0));
            let glint_env = exp(-wat_t * 3.1) * (0.18 + 0.82 * b_ref.x) * smoothstep(0.002, 0.025, b_ref.x + sub_e + side_w);
            col += vec3<f32>(1.00, 0.72, 0.28) * glint_band * glint_env * (0.45 + 0.55 * h_glow);
        }
    }

    // Incandescent solar-gold central horizon laser hairline bisecting sky & water
    let d_hz = abs(y_rel);
    let hz_core = 1.0 - smoothstep(0.45, 1.55, d_hz);
    let hz_bloom = exp(-d_hz * 0.16) * 0.68 * h_glow;
    let hz_wide = exp(-d_hz * 0.036) * 0.24 * h_glow;
    col += vec3<f32>(1.00, 0.84, 0.45) * hz_core * 2.10
        + vec3<f32>(1.00, 0.58, 0.14) * hz_bloom
        + vec3<f32>(0.72, 0.26, 0.28) * hz_wide;

    // 24px bezel-safe frequency annotations along top margin
    let lb_y = BEZEL_SAFE_INSET_PX + 2.0;
    var txt = 0.0;
    txt = max(txt, draw_label4(px, py, pad_x + 4.0, lb_y, 2.0, 50u, 48u, 72u, 122u));     // 20Hz
    txt = max(txt, draw_label4(px, py, pad_x + (w - 2.0 * pad_x) * 0.23, lb_y, 2.0, 49u, 48u, 48u, 32u));  // 100
    txt = max(txt, draw_label4(px, py, pad_x + (w - 2.0 * pad_x) * 0.56, lb_y, 2.0, 49u, 107u, 72u, 122u)); // 1kHz
    txt = max(txt, draw_label4(px, py, pad_x + (w - 2.0 * pad_x) * 0.79, lb_y, 2.0, 53u, 107u, 72u, 122u)); // 5kHz
    txt = max(txt, draw_label4(px, py, w - pad_x - 52.0, lb_y, 2.0, 50u, 48u, 107u, 32u)); // 20k
    col = mix(col, vec3<f32>(1.00, 0.86, 0.58), txt * 0.82);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(7.0));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
