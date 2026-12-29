// Prism Silk — Optical Glass Vitrine & 4-Envelope Dispersive Cauchy Ribbon Chamber (1536x512 Rgba16Float)
// Four overlapping acoustic silk sheets (Left, Right, Harmonic Sustain, Percussive Flux) undulating
// across 20 Hz..20 kHz with Cauchy wavelength dispersion, caustic intersections, and floor reflection bloom.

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
    params_a: vec4<f32>, // [cauchy_dispersion, silk_damping, vitrine_bloom, mode_flag]
    params_b: vec4<f32>, // [time_sec, hold_flag, aux, aux]
    aux_a: vec4<f32>,
    aux_b: vec4<f32>,
    label_a: vec4<u32>,
    label_b: vec4<u32>,
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w11: RtaWave11Uniform;
@group(1) @binding(2) var<storage, read> bands_a: array<vec4<f32>>; // 256 pts: [L, R, Harmonic, Percussive]

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 48u: { return vec2<u32>(0x1B19110Eu, 0x0E1113u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0201110Eu, 0x1F0804u); } // 2
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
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

fn catmull_rom4(a: vec4<f32>, b: vec4<f32>, c: vec4<f32>, d: vec4<f32>, t: f32) -> vec4<f32> {
    let t2 = t * t;
    let t3 = t2 * t;
    return 0.5 * (
        (2.0 * b)
        + (-a + c) * t
        + (2.0 * a - 5.0 * b + 4.0 * c - d) * t2
        + (-a + 3.0 * b - 3.0 * c + d) * t3
    );
}

fn sample_envelopes(u: f32) -> vec4<f32> {
    let pos = clamp(u, 0.0, 1.0) * 255.0;
    let i1 = i32(floor(pos));
    let t = pos - floor(pos);
    let a = bands_a[u32(clamp(i1 - 1, 0, 255))];
    let b = bands_a[u32(clamp(i1, 0, 255))];
    let c = bands_a[u32(clamp(i1 + 1, 0, 255))];
    let d = bands_a[u32(clamp(i1 + 2, 0, 255))];
    let r = catmull_rom4(a, b, c, d, t);
    return vec4<f32>(safe01(r.x), safe01(r.y), safe01(r.z), safe01(r.w));
}

// Cauchy spectral wavelength palette: violet-indigo sub-bass -> cyan-emerald mid -> golden-coral highs
fn cauchy_tint(u: f32, shift: f32) -> vec3<f32> {
    let p = clamp(u + shift, 0.0, 1.0);
    let c0 = vec3<f32>(0.34, 0.16, 0.96); // violet-indigo
    let c1 = vec3<f32>(0.08, 0.78, 0.88); // cyan
    let c2 = vec3<f32>(0.16, 0.94, 0.56); // emerald
    let c3 = vec3<f32>(1.00, 0.68, 0.24); // golden-amber
    let c4 = vec3<f32>(1.00, 0.38, 0.36); // coral presence
    if (p < 0.28) {
        return mix(c0, c1, p / 0.28);
    } else if (p < 0.52) {
        return mix(c1, c2, (p - 0.28) / 0.24);
    } else if (p < 0.78) {
        return mix(c2, c3, (p - 0.52) / 0.26);
    }
    return mix(c3, c4, (p - 0.78) / 0.22);
}

fn silk_eval(u: f32, y_rel: f32, amp: f32, phase: f32, width: f32, tint: vec3<f32>) -> vec4<f32> {
    let gate = smoothstep(0.002, 0.025, amp);
    if (gate <= 0.0001) {
        return vec4<f32>(0.0);
    }
    let wave = (0.032 * sin(u * 14.0 + phase) + 0.016 * cos(u * 29.0 - phase * 1.4)) * gate;
    let ridge = clamp(amp * 0.88 + wave, 0.0, 0.96);
    let dist = abs(y_rel - ridge);
    let fold_line = exp(-dist * dist / (width * width * 0.06)) * gate;
    let veil = select(0.0, exp(-(ridge - y_rel) * 5.2) * (0.28 + 0.35 * amp) * gate, y_rel < ridge);
    let rim = exp(-dist * 72.0) * gate;
    return vec4<f32>(tint * (veil * 0.52 + fold_line * 1.15 + rim * 0.85), fold_line + rim * 0.55);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let px = f32(gid.x);
    let py = f32(gid.y);
    let w = f32(dims.x);
    let h = f32(dims.y);

    let x0 = BEZEL_SAFE_INSET_PX + 20.0;
    let x1 = w - BEZEL_SAFE_INSET_PX - 20.0;
    let y0 = BEZEL_SAFE_INSET_PX + 26.0;
    let floor_y = h - BEZEL_SAFE_INSET_PX - 84.0;
    let y_bot = h - BEZEL_SAFE_INSET_PX - 18.0;
    let pw = x1 - x0;
    let ph = floor_y - y0;

    let disp = clamp(u_w11.params_a.x, 0.15, 2.0);
    let bloom_gain = clamp(u_w11.params_a.z, 0.25, 1.8);
    let t_sec = u_w11.params_b.x;

    // Deep optical museum chamber with subtle specular horizon
    var col = vec3<f32>(0.005, 0.007, 0.013);
    let vig = 1.0 - 0.35 * pow(abs((px / w) - 0.5) * 2.0, 2.0);
    col *= vig;

    // Corner labels inside BEZEL_SAFE_INSET_PX
    let ink = vec3<f32>(0.82, 0.88, 0.96);
    col = mix(col, ink * 0.72, draw_label4(px, py, x0 + 2.0, BEZEL_SAFE_INSET_PX + 4.0, 1.9, 83u, 73u, 76u, 75u)); // SILK
    col = mix(col, cauchy_tint(0.15, 0.0) * 0.9, draw_label4(px, py, x0 + 78.0, BEZEL_SAFE_INSET_PX + 4.0, 1.8, 76u, 45u, 82u, 32u));
    col = mix(col, cauchy_tint(0.50, 0.0) * 0.9, draw_label4(px, py, x0 + 148.0, BEZEL_SAFE_INSET_PX + 4.0, 1.8, 72u, 82u, 77u, 32u));
    col = mix(col, cauchy_tint(0.84, 0.0) * 0.9, draw_label4(px, py, x0 + 220.0, BEZEL_SAFE_INSET_PX + 4.0, 1.8, 70u, 76u, 85u, 88u));

    col = mix(col, ink * 0.62, draw_label4(px, py, x0, y_bot + 2.0, 1.55, 50u, 48u, 72u, 122u)); // 20Hz
    col = mix(col, ink * 0.62, draw_label4(px, py, x0 + pw * 0.50 - 16.0, y_bot + 2.0, 1.55, 53u, 48u, 48u, 32u)); // 500
    col = mix(col, ink * 0.62, draw_label4(px, py, x1 - 44.0, y_bot + 2.0, 1.55, 50u, 48u, 107u, 32u)); // 20k

    if (px >= x0 && px <= x1 && py >= y0 && py <= y_bot) {
        let u = (px - x0) / pw;
        let is_refl = py > floor_y;
        var y_rel = (floor_y - py) / ph;
        var refl_atten = 1.0;
        if (is_refl) {
            y_rel = (py - floor_y) / max(y_bot - floor_y, 1.0) * 0.92;
            refl_atten = (1.0 - y_rel * 0.85) * 0.42 * bloom_gain;
            // Mirror ripple scaled strictly by live audio energy
            let sil_e = smoothstep(0.002, 0.030, safe01(u_audio.spectral_energy.x) + safe01(u_audio.ballistics.x));
            y_rel += 0.008 * sin(u * 38.0 + t_sec * 2.1) * sil_e;
        }

        // Cauchy RGB chromatic spread around center sample
        let d_off = 0.009 * disp * (0.4 + 0.6 * u);
        let env_r = sample_envelopes(clamp(u - d_off, 0.0, 1.0));
        let env_g = sample_envelopes(u);
        let env_b = sample_envelopes(clamp(u + d_off, 0.0, 1.0));

        let amp_l = env_g.x * 0.72 + env_r.x * 0.28;
        let amp_r = env_g.y * 0.72 + env_b.y * 0.28;
        let amp_h = env_g.z;
        let amp_p = env_g.w;

        let s_l = silk_eval(u, y_rel, amp_l, t_sec * 1.15, 0.055, cauchy_tint(u, -0.14 * disp));
        let s_r = silk_eval(u, y_rel, amp_r, -t_sec * 0.95 + 1.2, 0.050, cauchy_tint(u, 0.02));
        let s_h = silk_eval(u, y_rel, amp_h, t_sec * 0.72 + 2.6, 0.068, cauchy_tint(u, 0.16 * disp));
        let s_p = silk_eval(u, y_rel, amp_p, -t_sec * 1.55 + 4.1, 0.044, cauchy_tint(u, 0.28 * disp));

        var silk_col = (s_l.rgb + s_r.rgb + s_h.rgb + s_p.rgb) * (0.68 + 0.26 * bloom_gain);

        // Additive pure-white caustic highlights where silk ribbon folds intersect
        let hit_lr = s_l.w * s_r.w;
        let hit_lh = s_l.w * s_h.w;
        let hit_rh = s_r.w * s_h.w;
        let hit_hp = s_h.w * s_p.w;
        let hit_lp = s_l.w * s_p.w;
        let caustic = (hit_lr + hit_lh + hit_rh + hit_hp + hit_lp) * 0.85;
        silk_col += vec3<f32>(1.00, 0.98, 0.95) * caustic * (0.95 + 0.35 * u_audio.ballistics.x);

        // Delicate mirror seam line at vitrine floor
        if (abs(py - floor_y) < 1.3) {
            silk_col += vec3<f32>(0.42, 0.56, 0.72) * 0.36;
        }
        col += silk_col * refl_atten;
    }

    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(4.8)), 1.0));
}
