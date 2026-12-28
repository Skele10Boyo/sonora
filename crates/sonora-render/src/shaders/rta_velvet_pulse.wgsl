// Velvet Pulse — HPSS Harmonic Cushion vs. Transient Pearl Needles & Golden Micro-Bokeh (1280x512 Rgba16Float)
// Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;

struct RtaWave12Uniform {
    params_a: vec4<f32>, // [harmonic_body, ember_bloom, needle_decay_ms, mode_flag]
    params_b: vec4<f32>, // [time_sec, hold_flag, hpss_ratio, transient_flux]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w12: RtaWave12Uniform;
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 128 bands: [harmonic, percussive, harm_peak, spark_phase]

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn hash11(p: f32) -> f32 {
    let q = fract(p * 0.1031);
    let r = q * (q + 33.33);
    return fract(r * (r + r));
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 48u: { return vec2<u32>(0x1B19110Eu, 0x0E1113u); }
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); }
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); }
        case 51u: { return vec2<u32>(0x0601111Fu, 0x0E1101u); }
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); }
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); }
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); }
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); }
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); }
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

fn sample_harm_cr(u01: f32) -> vec2<f32> {
    let pos = clamp(u01, 0.0, 1.0) * 127.0;
    let idx = i32(floor(pos));
    let frac = pos - floor(pos);
    let i0 = u32(clamp(idx - 1, 0, 127));
    let i1 = u32(clamp(idx, 0, 127));
    let i2 = u32(clamp(idx + 1, 0, 127));
    let i3 = u32(clamp(idx + 2, 0, 127));
    let hv = safe01(catmull_rom(bands_a[i0].x, bands_a[i1].x, bands_a[i2].x, bands_a[i3].x, frac));
    let pk = safe01(catmull_rom(bands_a[i0].z, bands_a[i1].z, bands_a[i2].z, bands_a[i3].z, frac));
    return vec2<f32>(hv, pk);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let w = f32(dims.x);
    let h = f32(dims.y);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;

    let harm_body = clamp(u_w12.params_a.x, 0.35, 1.6);
    let ember_bloom = clamp(u_w12.params_a.y, 0.25, 2.0);
    let mode_v = u_w12.params_a.w;
    let t_sec = u_w12.params_b.x;

    let pad_x = BEZEL_SAFE_INSET_PX + 10.0;
    let pad_top = BEZEL_SAFE_INSET_PX + 16.0;
    let base_y = h - (BEZEL_SAFE_INSET_PX + 24.0);
    let plot_w = max(w - pad_x * 2.0, 1.0);
    let plot_h = max(base_y - pad_top, 1.0);
    let u_freq = clamp((px - pad_x) / plot_w, 0.0, 1.0);
    let in_plot = px >= pad_x && px <= w - pad_x;

    // Warm smoked-burgundy & espresso boutique lounge glass backing
    let vign = length(vec2<f32>((px / w - 0.5) * 1.4, (py / h - 0.5) * 1.5));
    var col = mix(vec3<f32>(0.055, 0.014, 0.022), vec3<f32>(0.012, 0.004, 0.007), clamp(vign, 0.0, 1.0));

    // Hairline warm champagne dB grid rules
    for (var g_i = 0u; g_i < 5u; g_i = g_i + 1u) {
        let gy = pad_top + plot_h * (f32(g_i) / 4.0);
        let d_g = abs(py - gy);
        col += vec3<f32>(0.42, 0.26, 0.18) * (1.0 - smoothstep(0.4, 1.3, d_g)) * 0.20;
    }

    if (in_plot) {
        let hp = sample_harm_cr(u_freq);
        let harm_y = base_y - clamp(hp.x * harm_body, 0.0, 1.0) * plot_h;
        let peak_y = base_y - clamp(hp.y * harm_body, 0.0, 1.0) * plot_h;

        // Lush HPSS sustained harmonic area spline: #7a1130 burgundy -> #e04472 velvet-rose -> #ffd892 champagne
        let c_burg = vec3<f32>(0.195, 0.006, 0.030);
        let c_rose = vec3<f32>(0.745, 0.058, 0.171);
        let c_champ = vec3<f32>(1.000, 0.687, 0.287);

        if (py >= harm_y && py <= base_y) {
            let fill_t = clamp((base_y - py) / max(base_y - harm_y, 1.0), 0.0, 1.0);
            let h_col = mix(c_burg, c_rose, smoothstep(0.05, 0.72, fill_t));
            let rim_col = mix(h_col, c_champ, smoothstep(0.75, 1.0, fill_t));
            let plush = 0.58 + 0.68 * pow(fill_t, 1.45);
            col = rim_col * plush;
        }
        // Subtle velvet cushion bottom reflection below baseline
        if (py > base_y && py < base_y + 18.0) {
            let rf = exp(-(py - base_y) * 0.22) * hp.x;
            col += c_rose * rf * 0.35;
        }

        // Warm champagne spline crest & silky peak-hold contour
        let d_crest = abs(py - harm_y);
        col += c_champ * ((1.0 - smoothstep(0.5, 2.0, d_crest)) * 1.45 + exp(-d_crest * 0.16) * 0.35 * ember_bloom);
        let d_pk = abs(py - peak_y);
        col += vec3<f32>(1.00, 0.84, 0.56) * (1.0 - smoothstep(0.4, 1.4, d_pk)) * 0.45;

        // Crisp pearl-white HPSS percussive transient impulse needles (64 evenly spaced log stations)
        let n_stations = 64.0;
        let st_f = u_freq * (n_stations - 1.0);
        let st_i = i32(round(st_f));
        let st_x = pad_x + (f32(st_i) / (n_stations - 1.0)) * plot_w;
        let b_idx = u32(clamp(st_i * 2, 0, 127));
        let perc_v = safe01(bands_a[b_idx].y);
        let harm_at = safe01(bands_a[b_idx].x * harm_body);
        let needle_base = base_y - harm_at * plot_h * 0.35;
        let needle_tip = base_y - clamp(harm_at * 0.84 + perc_v * 0.56, 0.04, 0.96) * plot_h;
        let dx_n = abs(px - st_x);
        if (py >= needle_tip && py <= needle_base && dx_n < 4.5 && perc_v > 0.035) {
            let needle_core = 1.0 - smoothstep(0.55, 1.35, dx_n);
            let needle_halo = exp(-dx_n * 0.9) * 0.25 * ember_bloom;
            let pearl = vec3<f32>(1.00, 0.96, 0.90);
            col += pearl * (needle_core * (0.65 + 1.15 * perc_v) + needle_halo * perc_v);
            // Pearl droplet head at top of transient impulse needle
            let head_d = length(vec2<f32>(px - st_x, py - needle_tip));
            col += vec3<f32>(1.00, 0.94, 0.80) * (1.0 - smoothstep(1.2, 3.0, head_d)) * (1.0 + 0.8 * ember_bloom);
        }

        // Rising golden micro-bokeh sparks lifting off transient crests
        let spark_mode_boost = select(1.0, 1.35, mode_v > 0.5);
        let neigh_lo = max(st_i - 1, 0);
        let neigh_hi = min(st_i + 1, 63);
        for (var k = neigh_lo; k <= neigh_hi; k = k + 1) {
            let bi = u32(clamp(k * 2, 0, 127));
            let pv = safe01(bands_a[bi].y);
            if (pv < 0.05) { continue; }
            let bx = pad_x + (f32(k) / (n_stations - 1.0)) * plot_w;
            let h_base = base_y - safe01(bands_a[bi].x * harm_body) * plot_h * 0.84;
            for (var p = 0u; p < 2u; p = p + 1u) {
                let seed = f32(u32(k) * 7u + p * 19u);
                let ph = fract(bands_a[bi].w + t_sec * (0.35 + 0.45 * hash11(seed)) + f32(p) * 0.51);
                let sx = bx + sin(t_sec * 1.8 + seed * 3.1) * 14.0 * ph;
                let sy = h_base - ph * (28.0 + 78.0 * pv) - pv * 26.0;
                let rad = (1.6 + 2.8 * hash11(seed + 4.3)) * (1.0 - 0.5 * ph);
                let d_sp = length(vec2<f32>(px - sx, py - sy));
                if (d_sp < rad * 3.2) {
                    let bokeh = (1.0 - smoothstep(rad * 0.45, rad, d_sp)) * 0.75 + exp(-d_sp * d_sp / max(rad * rad * 1.6, 0.5)) * 0.45;
                    let fade = (1.0 - ph) * smoothstep(0.0, 0.14, ph) * pv;
                    col += vec3<f32>(1.00, 0.76, 0.34) * bokeh * fade * ember_bloom * spark_mode_boost * 1.45;
                }
            }
        }
    }

    // Warm champagne bezel-safe frequency labels below baseline
    let lb_y = base_y + 8.0;
    var txt = 0.0;
    txt = max(txt, draw_label4(px, py, pad_x + 4.0, lb_y, 2.0, 50u, 48u, 72u, 122u));
    txt = max(txt, draw_label4(px, py, pad_x + plot_w * 0.25, lb_y, 2.0, 49u, 48u, 48u, 32u));
    txt = max(txt, draw_label4(px, py, pad_x + plot_w * 0.55, lb_y, 2.0, 49u, 107u, 72u, 122u));
    txt = max(txt, draw_label4(px, py, pad_x + plot_w * 0.78, lb_y, 2.0, 53u, 107u, 72u, 122u));
    txt = max(txt, draw_label4(px, py, w - pad_x - 48.0, lb_y, 2.0, 50u, 48u, 107u, 32u));
    txt = max(txt, draw_label4(px, py, pad_x + 6.0, BEZEL_SAFE_INSET_PX - 2.0, 2.0, 72u, 80u, 83u, 83u)); // HPSS
    col = mix(col, vec3<f32>(1.00, 0.84, 0.56), txt * 0.82);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(7.0));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
