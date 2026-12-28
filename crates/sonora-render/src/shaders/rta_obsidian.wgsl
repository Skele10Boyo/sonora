// Obsidian — Pure-Black Optical Glass Mastering Spline Monolith (1536x512 Rgba16Float)
// 3-layer mastering curve: (a) 3s Leq platinum-smoke fill, (b) 1.5px pure silver-white AA Catmull-Rom
// spline across 256 log-frequency points, (c) gossamer titanium peak-hold contour + peak crosshair callout.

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
    params_a: vec4<f32>, // [pink_tilt_db, leq_window_sec, peak_hold_ms, mode_flag]
    params_b: vec4<f32>, // [time_sec, hold_flag, peak_u, peak_val]
    aux_a: vec4<f32>,    // [peak_hz, crest_db, rms_norm, tilt_norm]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // peak Hz string (8 chars)
    label_b: vec4<u32>,  // musical note + cents (8 chars)
    label_c: vec4<u32>,  // dBFS string (8 chars)
    label_d: vec4<u32>,  // mode / tilt label (8 chars)
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w11: RtaWave11Uniform;
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 256 log-freq pts: [smooth, leq, peak, raw]

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 35u: { return vec2<u32>(0x0A1F0A0Au, 0x0A0A1Fu); } // #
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
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0E1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 99u: { return vec2<u32>(0x10100E00u, 0x0E1010u); } // c
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); } // k
        case 111u: { return vec2<u32>(0x11110E00u, 0x0E1111u); } // o
        case 115u: { return vec2<u32>(0x0E100F00u, 0x1E0101u); } // s
        case 116u: { return vec2<u32>(0x08081C08u, 0x060808u); } // t
        case 122u: { return vec2<u32>(0x04020F00u, 0x0F0804u); } // z
        case 183u: { return vec2<u32>(0x0C000000u, 0x00000Cu); } // middle dot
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

fn sample_spline(u: f32) -> vec3<f32> {
    let pos = clamp(u, 0.0, 1.0) * 255.0;
    let i1 = i32(floor(pos));
    let t = pos - floor(pos);
    let i0 = clamp(i1 - 1, 0, 255);
    let i2 = clamp(i1 + 1, 0, 255);
    let i3 = clamp(i1 + 2, 0, 255);
    let a = bands_a[u32(i0)];
    let b = bands_a[u32(i1)];
    let c = bands_a[u32(i2)];
    let d = bands_a[u32(i3)];
    return vec3<f32>(
        safe01(catmull_rom(a.x, b.x, c.x, d.x, t)),
        safe01(catmull_rom(a.y, b.y, c.y, d.y, t)),
        safe01(catmull_rom(a.z, b.z, c.z, d.z, t)),
    );
}

fn draw_freq_label(px: f32, py: f32, x0: f32, x1: f32, base_y: f32) -> f32 {
    var m = 0.0;
    let pw = x1 - x0;
    m = max(m, draw_label4(px, py, x0 + pw * 0.00 - 4.0, base_y, 1.7, 50u, 48u, 32u, 32u));   // 20
    m = max(m, draw_label4(px, py, x0 + pw * 0.133 - 6.0, base_y, 1.7, 53u, 48u, 32u, 32u));  // 50
    m = max(m, draw_label4(px, py, x0 + pw * 0.233 - 10.0, base_y, 1.7, 49u, 48u, 48u, 32u)); // 100
    m = max(m, draw_label4(px, py, x0 + pw * 0.333 - 10.0, base_y, 1.7, 50u, 48u, 48u, 32u)); // 200
    m = max(m, draw_label4(px, py, x0 + pw * 0.466 - 10.0, base_y, 1.7, 53u, 48u, 48u, 32u)); // 500
    m = max(m, draw_label4(px, py, x0 + pw * 0.566 - 8.0, base_y, 1.7, 49u, 107u, 32u, 32u)); // 1k
    m = max(m, draw_label4(px, py, x0 + pw * 0.666 - 8.0, base_y, 1.7, 50u, 107u, 32u, 32u)); // 2k
    m = max(m, draw_label4(px, py, x0 + pw * 0.799 - 8.0, base_y, 1.7, 53u, 107u, 32u, 32u)); // 5k
    m = max(m, draw_label4(px, py, x0 + pw * 0.899 - 12.0, base_y, 1.7, 49u, 48u, 107u, 32u)); // 10k
    m = max(m, draw_label4(px, py, x0 + pw * 0.992 - 22.0, base_y, 1.7, 50u, 48u, 107u, 32u)); // 20k
    return m;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let px = f32(gid.x);
    let py = f32(gid.y);
    let w = f32(dims.x); // 1536
    let h = f32(dims.y); // 512

    // Pure #030406 optical glass substrate
    var col = vec3<f32>(0.001, 0.0014, 0.0020);

    // Strictly respect BEZEL_SAFE_INSET_PX = 24.0
    let x0 = BEZEL_SAFE_INSET_PX + 48.0;       // 72
    let x1 = w - BEZEL_SAFE_INSET_PX - 18.0;   // 1494
    let y0 = BEZEL_SAFE_INSET_PX + 44.0;       // 68
    let y1 = h - BEZEL_SAFE_INSET_PX - 26.0;   // 462
    let pw = x1 - x0;
    let ph = y1 - y0;

    let ink = vec3<f32>(0.76, 0.81, 0.89);
    let silver = vec3<f32>(0.96, 0.98, 1.00);
    let platinum = vec3<f32>(0.54, 0.60, 0.68);
    let accent = vec3<f32>(0.48, 0.82, 0.98);

    // Top HUD header strictly inside bezel safe zone
    col = mix(col, ink * 0.72, draw_label4(px, py, BEZEL_SAFE_INSET_PX + 8.0, BEZEL_SAFE_INSET_PX + 6.0, 2.0, 79u, 66u, 83u, 68u)); // OBSD
    col = mix(col, silver * 0.85, draw_label4(px, py, BEZEL_SAFE_INSET_PX + 72.0, BEZEL_SAFE_INSET_PX + 6.0, 2.0, 83u, 80u, 76u, 78u)); // SPLN
    col = mix(col, platinum * 0.85, draw_packed8(px, py, BEZEL_SAFE_INSET_PX + 148.0, BEZEL_SAFE_INSET_PX + 6.0, 1.9, u_w11.label_d));

    // Peak crosshair telemetry header right-aligned inside bezel safe zone
    let hx = x1 - 418.0;
    col = mix(col, platinum * 0.75, draw_label4(px, py, hx, BEZEL_SAFE_INSET_PX + 6.0, 1.9, 80u, 69u, 65u, 75u)); // PEAK
    col = mix(col, silver * 1.15, draw_packed8(px, py, hx + 62.0, BEZEL_SAFE_INSET_PX + 6.0, 2.0, u_w11.label_a));
    col = mix(col, accent * 1.05, draw_packed8(px, py, hx + 184.0, BEZEL_SAFE_INSET_PX + 6.0, 2.0, u_w11.label_b));
    col = mix(col, silver * 0.95, draw_packed8(px, py, hx + 306.0, BEZEL_SAFE_INSET_PX + 6.0, 2.0, u_w11.label_c));

    // Fine dB horizontal grid lines + left scale labels
    for (var gi = 0; gi < 6; gi = gi + 1) {
        let frac = f32(gi) / 5.0;
        let gy = y0 + frac * ph;
        let is_zero = gi == 0;
        if (px >= x0 && px <= x1 && abs(py - gy) < 0.75) {
            col = max(col, vec3<f32>(select(0.032, 0.09, is_zero), select(0.036, 0.10, is_zero), select(0.044, 0.12, is_zero)));
        }
        var d0 = 32u;
        var d1 = 48u;
        var d2 = 32u;
        switch (gi) {
            case 0: { d0 = 48u; d1 = 100u; d2 = 66u; }  // 0dB
            case 1: { d0 = 45u; d1 = 49u; d2 = 50u; }   // -12
            case 2: { d0 = 45u; d1 = 50u; d2 = 52u; }   // -24
            case 3: { d0 = 45u; d1 = 51u; d2 = 54u; }   // -36
            case 4: { d0 = 45u; d1 = 52u; d2 = 56u; }   // -48
            default: { d0 = 45u; d1 = 54u; d2 = 48u; }  // -60
        }
        col = mix(col, ink * 0.52, draw_label4(px, py, BEZEL_SAFE_INSET_PX + 4.0, gy - 5.0, 1.65, d0, d1, d2, 32u));
    }

    // Subtle vertical log-decade lines
    for (var vi = 0; vi < 10; vi = vi + 1) {
        var frac = 0.0;
        switch (vi) {
            case 0: { frac = 0.000; }
            case 1: { frac = 0.133; }
            case 2: { frac = 0.233; }
            case 3: { frac = 0.333; }
            case 4: { frac = 0.466; }
            case 5: { frac = 0.566; }
            case 6: { frac = 0.666; }
            case 7: { frac = 0.799; }
            case 8: { frac = 0.899; }
            default: { frac = 0.999; }
        }
        let gx = x0 + frac * pw;
        if (py >= y0 && py <= y1 && abs(px - gx) < 0.75) {
            col = max(col, vec3<f32>(0.025, 0.029, 0.036));
        }
    }

    // Bottom ISO log frequency legend strictly above bezel bottom edge
    col = mix(col, ink * 0.62, draw_freq_label(px, py, x0, x1, y1 + 9.0));

    // Main 3-layer Catmull-Rom spline plot
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        let u = (px - x0) / pw;
        let vals = sample_spline(u);
        let du = 1.0 / pw;
        let v_r = sample_spline(min(u + du, 1.0));
        let v_l = sample_spline(max(u - du, 0.0));

        // Convert normalized [0..1] amplitude into screen Y (0 = bottom, 1 = top)
        let y_sp = y1 - vals.x * ph;
        let y_lq = y1 - vals.y * ph;
        let y_pk = y1 - vals.z * ph;

        let slope_sp = (v_r.x - v_l.x) * ph * 0.5;
        let slope_pk = (v_r.z - v_l.z) * ph * 0.5;
        let dist_sp = abs(py - y_sp) / sqrt(1.0 + slope_sp * slope_sp);
        let dist_pk = abs(py - y_pk) / sqrt(1.0 + slope_pk * slope_pk);

        // (a) 3s integrated Leq translucent platinum-smoke under-fill
        if (py >= y_lq) {
            let depth_f = clamp((y1 - py) / max(y1 - y_lq, 1.0), 0.0, 1.0);
            let smoke = (0.04 + 0.14 * depth_f) * (0.45 + 0.55 * vals.y);
            col += vec3<f32>(0.42, 0.48, 0.56) * smoke;
        }
        // Subtle live trace soft ambient skirt
        if (py >= y_sp) {
            let under_d = (py - y_sp) / ph;
            col += vec3<f32>(0.28, 0.34, 0.42) * exp(-under_d * 10.5) * 0.24;
        }

        // (c) Gossamer titanium peak-hold contour
        let aa_pk = 1.0 - smoothstep(0.45, 1.35, dist_pk);
        col = mix(col, platinum * 0.92, aa_pk * 0.62);

        // (b) Surgical 1.5px pure silver-white anti-aliased Catmull-Rom spline + faint optical halo
        let core_sp = 1.0 - smoothstep(0.50, 1.55, dist_sp);
        let halo_sp = exp(-dist_sp * dist_sp * 0.14) * 0.28;
        col += silver * halo_sp;
        col = mix(col, silver * 1.42, core_sp);

        // Subtle dominant peak crosshair lines tracking resonant peak
        let pk_u = safe01(u_w11.params_b.z);
        let pk_val = safe01(u_w11.params_b.w);
        let cx = x0 + pk_u * pw;
        let cy = y1 - pk_val * ph;
        let dx_c = abs(px - cx);
        let dy_c = abs(py - cy);
        let dash_y = step(0.45, fract(py / 10.0));
        let dash_x = step(0.45, fract(px / 10.0));
        if (dx_c < 0.7 && py >= y0 && py <= y1) {
            col = max(col, accent * 0.30 * dash_y);
        }
        if (dy_c < 0.7 && px >= x0 && px <= x1) {
            col = max(col, accent * 0.28 * dash_x);
        }
        let d_ring = abs(length(vec2<f32>(px - cx, py - cy)) - 7.5);
        col += accent * (1.0 - smoothstep(0.6, 1.8, d_ring)) * 1.15;
    }

    // Subtle crisp inset glass frame hairline
    let on_frame = (px >= x0 && px <= x1 && (abs(py - y0) < 0.8 || abs(py - y1) < 0.8))
        || (py >= y0 && py <= y1 && (abs(px - x0) < 0.8 || abs(px - x1) < 0.8));
    if (on_frame) {
        col = max(col, vec3<f32>(0.085, 0.095, 0.115));
    }

    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(4.5)), 1.0));
}
