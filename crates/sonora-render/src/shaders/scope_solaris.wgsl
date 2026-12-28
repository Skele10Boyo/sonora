// Solaris — Circular Heliocentric Corona 128-Prominence Radial Spectrum & Eclipse Phase Core
// Resolution: 1024 x 1024 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const HALF_BANDS: u32 = 64u;
const PHASE_SEGS: u32 = 32u;

struct ScopesWave13Uniform {
    params_a: vec4<f32>, // [flare_gain, loop_tension, blackbody_temp, corona_mode]
    params_b: vec4<f32>, // [time_sec, hold_flag, corr_avg, avg_energy]
    aux_a: vec4<f32>,    // [momentary_lufs, crest_db, 0, 0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // LUFS readout
    label_b: vec4<u32>,  // CREST readout
    label_c: vec4<u32>,  // CORR readout
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w13: ScopesWave13Uniform;
// [0..64): [l_smooth, r_smooth, l_peak, r_peak]
// [64..96): 32-seg phase ring [corr01, energy, 0, 0]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn solar_plasma(t: f32, temp_bias: f32) -> vec3<f32> {
    // HDR solar chromosphere blackbody ramp: #d9260e rim -> #ffb82e corona -> #fff9e8 flare crest
    let u = clamp(t + (temp_bias - 1.0) * 0.16, 0.0, 1.0);
    let c_rim = vec3<f32>(0.78, 0.032, 0.006);
    let c_cor = vec3<f32>(1.00, 0.46, 0.035);
    let c_crest = vec3<f32>(1.45, 1.32, 1.05);
    if (u < 0.52) {
        return mix(c_rim, c_cor, u / 0.52);
    }
    return mix(c_cor, c_crest, (u - 0.52) / 0.48);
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
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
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
        let plate = mix(cur_col * 0.25, vec3<f32>(0.016, 0.008, 0.006), 0.90);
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

    let flare_gain = clamp(u_w13.params_a.x, 0.45, 1.8);
    let loop_tens = clamp(u_w13.params_a.y, 0.20, 1.5);
    let temp_bias = clamp(u_w13.params_a.z, 0.55, 1.55);
    let corona_alt = u_w13.params_a.w > 0.5;
    let avg_e = safe01(u_w13.params_b.w);

    let cx = w * 0.5;
    let cy = h * 0.5;
    let dx = px - cx;
    let dy = cy - py; // +Y upward
    let rad = sqrt(dx * dx + dy * dy);
    let r_eclipse = 136.0;
    let r_bezel = w * 0.5 - BEZEL_SAFE_INSET_PX - 6.0; // ~482 px
    let r_prom_max = r_bezel * 0.84; // <= 0.84 cap clearly inside degree ring

    // Deep obsidian solar-observatory backdrop with subtle chromosphere glow halo
    var col = vec3<f32>(0.010, 0.005, 0.004);
    let corona_bg = exp(-max(rad - r_eclipse, 0.0) * 0.012) * (0.14 + 0.28 * avg_e);
    col += solar_plasma(0.18, temp_bias) * corona_bg;

    // Outer 360-degree bezel ticks
    if (rad >= r_bezel - 14.0 && rad <= r_bezel + 4.0) {
        let ang_deg = atan2(dx, dy) * 57.29578 + 180.0;
        let tick_sm = abs(fract(ang_deg / 5.0 + 0.5) - 0.5) * 5.0;
        let tick_lg = abs(fract(ang_deg / 30.0 + 0.5) - 0.5) * 30.0;
        if (abs(rad - r_bezel) < 1.2) {
            col += vec3<f32>(0.86, 0.62, 0.22) * 0.55;
        }
        if (rad > r_bezel - 12.0 && tick_lg < 0.75) {
            col += vec3<f32>(1.00, 0.76, 0.28) * 0.75;
        } else if (rad > r_bezel - 6.0 && tick_sm < 0.45) {
            col += vec3<f32>(0.72, 0.36, 0.14) * 0.48;
        }
    }

    // 128 bilateral radial logarithmic spectrum prominences (64 L left hemisphere, 64 R right hemisphere)
    if (rad >= r_eclipse - 4.0 && rad <= r_bezel - 16.0) {
        let is_left = dx < 0.0;
        // Angle measured from nadir (-Y) sweeping up around left or right hemisphere to zenith (+Y)
        let cos_y = clamp(-dy / max(rad, 1.0), -1.0, 1.0);
        let hemi_t = acos(cos_y) / 3.14159265; // 0.0 at bottom (20Hz), 1.0 at top (20kHz)
        let f_pos = hemi_t * f32(HALF_BANDS - 1u);
        let bi = u32(clamp(floor(f_pos), 0.0, f32(HALF_BANDS - 1u)));
        let local_a = fract(f_pos);

        let rec = data_buf[bi];
        let rec_n = data_buf[min(bi + 1u, HALF_BANDS - 1u)];
        let lv = clamp(safe01(select(rec.y, rec.x, is_left)) * 0.84 * flare_gain, 0.02, 0.86);
        let pk = clamp(safe01(select(rec.w, rec.z, is_left)) * 0.84 * flare_gain, 0.02, 0.88);
        let pk_n = clamp(safe01(select(rec_n.w, rec_n.z, is_left)) * 0.84 * flare_gain, 0.02, 0.88);

        let prom_len = lv * (r_prom_max - r_eclipse);
        let r_tip = r_eclipse + prom_len;
        let spoke_mask = smoothstep(0.06, 0.24, local_a) * (1.0 - smoothstep(0.76, 0.94, local_a));
        let eff_mask = select(spoke_mask, max(spoke_mask, 0.55), corona_alt);

        if (rad <= r_tip) {
            let rt = clamp((rad - r_eclipse) / max(prom_len, 4.0), 0.0, 1.0);
            let p_col = solar_plasma(rt * (0.65 + 0.35 * lv), temp_bias);
            let streamer = 0.72 + 0.55 * pow(rt, 1.4);
            col += p_col * eff_mask * streamer * 1.12;
        }
        // Chromosphere rim flare halo
        let d_rim = max(rad - r_eclipse, 0.0);
        col += vec3<f32>(0.78, 0.032, 0.006) * exp(-d_rim * 0.08) * 0.85;

        // Bright crest ember tip
        let d_tip = abs(rad - r_tip);
        col += solar_plasma(0.92, temp_bias) * exp(-d_tip * 0.38) * eff_mask * (0.45 + 0.95 * lv);

        // Magnetic-arc peak-hold catenary loop connecting adjacent peaks
        let r_pk_a = r_eclipse + pk * (r_prom_max - r_eclipse);
        let r_pk_b = r_eclipse + pk_n * (r_prom_max - r_eclipse);
        let arch_bulge = sin(local_a * 3.14159265) * 10.0 * loop_tens * max(pk, pk_n);
        let r_arc = mix(r_pk_a, r_pk_b, local_a) + arch_bulge;
        let d_arc = abs(rad - r_arc);
        if (d_arc < 3.6 && max(pk, pk_n) > 0.06) {
            col += solar_plasma(0.86, temp_bias) * exp(-d_arc * d_arc * 0.45) * 1.18;
        }
    }

    // Dark eclipse occulting disc with live 360-deg stereo phase-coherence ring
    if (rad <= r_eclipse) {
        col = vec3<f32>(0.012, 0.008, 0.008);
        // Inner incandescent eclipse edge ring
        let d_ec = abs(rad - r_eclipse);
        col += vec3<f32>(1.00, 0.72, 0.22) * exp(-d_ec * 0.42) * 1.65;

        // 32-segment stereo phase-coherence ring
        if (rad >= 98.0 && rad <= 122.0) {
            let a_ring = fract((atan2(dx, dy) + 3.14159265) / 6.2831853);
            let pi_idx = u32(clamp(floor(a_ring * f32(PHASE_SEGS)), 0.0, f32(PHASE_SEGS - 1u)));
            let seg_a = fract(a_ring * f32(PHASE_SEGS));
            let gap = smoothstep(0.08, 0.20, seg_a) * (1.0 - smoothstep(0.80, 0.92, seg_a));
            let prec = data_buf[HALF_BANDS + pi_idx];
            let corr01 = safe01(prec.x);
            let eng = safe01(prec.y);
            let p_col = mix(vec3<f32>(0.85, 0.16, 0.08), vec3<f32>(1.00, 0.84, 0.34), corr01);
            col += p_col * gap * (0.28 + 1.15 * eng);
        }
    }

    // Dark-framed LUFS / CREST tabular readouts inside eclipse core
    col = draw_badge_bg(px, py, cx - 58.0, cy - 42.0, cx + 58.0, cy - 16.0, vec3<f32>(1.0, 0.72, 0.18) * 0.65, col);
    col = draw_badge_bg(px, py, cx - 58.0, cy - 10.0, cx + 58.0, cy + 16.0, vec3<f32>(0.96, 0.38, 0.16) * 0.65, col);
    col = draw_badge_bg(px, py, cx - 58.0, cy + 22.0, cx + 58.0, cy + 48.0, vec3<f32>(1.0, 0.88, 0.56) * 0.65, col);

    var txt = 0.0;
    txt = max(txt, draw_packed8(px, py, cx - 48.0, cy - 36.0, 2.0, u_w13.label_a));
    txt = max(txt, draw_packed8(px, py, cx - 48.0, cy - 4.0, 2.0, u_w13.label_b));
    txt = max(txt, draw_packed8(px, py, cx - 48.0, cy + 28.0, 2.0, u_w13.label_c));
    col = mix(col, vec3<f32>(1.00, 0.96, 0.88), txt * 0.96);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(7.0));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
