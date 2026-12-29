// Melodic Bloom — 12-Tone x 7-Octave 84-Bin Constant-Q (C1..B7) Harmonic Rosette & Outer CQT Rim
// Resolution: 1024 x 1024 Rgba16Float. Compiled with GROUP0_WGSL_HEADER prepended.

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PITCH_CLASSES: u32 = 12u;
const OCTAVE_SHELLS: u32 = 7u;
const CQT_COUNT: u32 = 84u;

struct ScopesWave14Uniform {
    params_a: vec4<f32>, // [bloom_gain, iridescence_shift, symm_mode, oct_accent]
    params_b: vec4<f32>, // [time_sec, hold_flag, key_root, avg_energy]
    aux_a: vec4<f32>,    // [chord_conf, harmonic_energy, 0, 0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // CHORD readout (e.g. "C MAJ")
    label_b: vec4<u32>,  // KEY readout   (e.g. "K:A MIN")
    label_c: vec4<u32>,
    label_d: vec4<u32>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w14: ScopesWave14Uniform;
// [0..84): 84 CQT bins ordered bin = oct * 12 + pitch [smooth_e, harm_e, peak_e, raw_e]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn thin_film_irid(phase: f32, shift: f32) -> vec3<f32> {
    let p = fract(phase + shift * 0.25);
    let c_em = vec3<f32>(0.118, 0.941, 0.659);  // emerald #1ef0a8
    let c_or = vec3<f32>(0.831, 0.357, 1.000);  // orchid  #d45bff
    let c_gd = vec3<f32>(1.000, 0.831, 0.408);  // gold    #ffd468
    if (p < 0.333) {
        return mix(c_em, c_or, p / 0.333);
    } else if (p < 0.666) {
        return mix(c_or, c_gd, (p - 0.333) / 0.333);
    }
    return mix(c_gd, c_em, (p - 0.666) / 0.334);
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
        case 74u: { return vec2<u32>(0x02020207u, 0x0C1202u); } // J
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x13151911u, 0x111111u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); } // V
        case 87u: { return vec2<u32>(0x15111111u, 0x111B15u); } // W
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 89u: { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 90u: { return vec2<u32>(0x0402011Fu, 0x1F1008u); } // Z
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 109u: { return vec2<u32>(0x151A0000u, 0x111115u); } // m
        case 115u: { return vec2<u32>(0x100F0000u, 0x1E010Eu); } // s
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

fn draw_badge_bg(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, edge_col: vec3<f32>, cur_col: vec3<f32>) -> vec3<f32> {
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        let on_edge = abs(px - x0) < 1.15 || abs(px - x1) < 1.15 || abs(py - y0) < 1.15 || abs(py - y1) < 1.15;
        let plate = mix(cur_col * 0.22, vec3<f32>(0.008, 0.012, 0.030), 0.92);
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

    let bloom_gain = clamp(u_w14.params_a.x, 0.45, 1.75);
    let irid_shift = u_w14.params_a.y;
    let symm_alt = u_w14.params_a.z > 0.5;
    let oct_accent = u_w14.params_a.w > 0.5;
    let t_sec = u_w14.params_b.x;
    let avg_e = safe01(u_w14.params_b.w);

    let cx = w * 0.5;
    let cy = h * 0.5;
    let dx = px - cx;
    let dy = cy - py; // +Y upward
    let rad = sqrt(dx * dx + dy * dy);
    // Clockwise angle from 12 o'clock (+Y): C = 0 rad, C# = pi/6 ... B = 11*pi/6
    let ang_cw = fract(atan2(dx, dy) / 6.2831853);

    let r_core = 78.0;
    let r_rosette_in = 86.0;
    let r_rosette_out = 384.0;
    let r_rim_in = 398.0;
    let r_rim_out = 462.0;
    let r_bezel = w * 0.5 - BEZEL_SAFE_INSET_PX - 8.0; // 480 px

    // Deep dark-sapphire optical dish backdrop
    var col = vec3<f32>(0.008, 0.012, 0.030);
    col += vec3<f32>(0.08, 0.04, 0.14) * exp(-max(rad - r_core, 0.0) * 0.011) * (0.22 + 0.36 * avg_e);

    // Subtle concentric octave reticle rings & 12 pitch-class spokes
    if (rad >= r_core && rad <= r_rim_in - 6.0) {
        let sector = fract(ang_cw * f32(PITCH_CLASSES));
        let spoke_d = min(sector, 1.0 - sector) * (6.2831853 * rad / 12.0);
        if (spoke_d < 0.85) {
            col += vec3<f32>(0.24, 0.34, 0.54) * 0.28;
        }
    }

    // 12 radial pitch-class petals x 7 nested translucent octave shells (all 84 CQT bins!)
    if (rad >= r_rosette_in - 4.0 && rad <= r_rosette_out + 8.0) {
        let p_pos = ang_cw * f32(PITCH_CLASSES);
        let p_idx = u32(clamp(floor(p_pos), 0.0, 11.0));
        let p_frac = fract(p_pos) - 0.5; // [-0.5 .. +0.5] centered on petal axis
        let p_mirror = select(p_idx, (12u - p_idx) % 12u, symm_alt && p_idx > 6u);
        let p_sharp = abs(p_frac) * 2.0; // 0 at petal spine -> 1 at edge

        for (var oct: u32 = 0u; oct < OCTAVE_SHELLS; oct = oct + 1u) {
            let bin_a = oct * PITCH_CLASSES + p_idx;
            let bin_m = oct * PITCH_CLASSES + p_mirror;
            let rec_a = data_buf[bin_a];
            let rec_m = data_buf[bin_m];
            let e_bin = clamp((safe01(rec_a.x) * 0.65 + safe01(rec_m.x) * 0.35) * bloom_gain, 0.02, 1.0);
            let h_bin = clamp(safe01(rec_a.y) * bloom_gain, 0.0, 1.0);
            let p_bin = clamp(safe01(rec_a.z) * bloom_gain, 0.0, 1.0);

            let oct_f = f32(oct) / f32(OCTAVE_SHELLS - 1u);
            let shell_r0 = r_rosette_in + f32(oct) * 34.0;
            let petal_span = (48.0 + 46.0 * oct_f) * (0.28 + 0.72 * e_bin);
            let arch = pow(max(1.0 - p_sharp * (1.05 + 0.25 * (1.0 - e_bin)), 0.0), 0.72);
            let shell_r1 = min(shell_r0 + petal_span * arch, r_rosette_out);

            if (rad >= shell_r0 && rad <= shell_r1 && arch > 0.02) {
                let st = (rad - shell_r0) / max(shell_r1 - shell_r0, 1.0);
                let rim = pow(st, 2.2) + pow(1.0 - st, 4.0) * 0.45;
                let oct_boost = select(1.0, 0.75 + 0.55 * oct_f, oct_accent);
                let film_col = thin_film_irid(oct_f * 0.65 + f32(p_idx) / 12.0 + t_sec * 0.02, irid_shift);
                let shell_alpha = (0.14 + 0.24 * e_bin + 0.16 * h_bin) * (0.45 + 0.85 * rim) * oct_boost;
                col += film_col * shell_alpha;
            }
            // Crisp geometric translucent petal rim crest
            let d_crest = abs(rad - shell_r1);
            if (arch > 0.06 && d_crest < 3.4) {
                let rim_col = thin_film_irid(oct_f * 0.65 + f32(p_idx) / 12.0 + 0.15, irid_shift);
                col += rim_col * exp(-d_crest * d_crest * 0.55) * (0.28 + 0.95 * max(e_bin, p_bin));
            }
        }
    }

    // Outer 84-bin circular CQT spectrum rim (C1..B7) + 12 cardinal pitch markers
    if (rad >= r_rim_in - 6.0 && rad <= r_bezel) {
        if (abs(rad - r_bezel) < 1.2) {
            col += vec3<f32>(0.88, 0.82, 0.72) * 0.52;
        }
        if (abs(rad - r_rim_in) < 1.0) {
            col += vec3<f32>(0.42, 0.62, 0.88) * 0.48;
        }
        let f_cqt = ang_cw * f32(CQT_COUNT);
        let ci = u32(clamp(floor(f_cqt), 0.0, f32(CQT_COUNT - 1u)));
        let cf = fract(f_cqt);
        let gap = smoothstep(0.10, 0.24, cf) * (1.0 - smoothstep(0.76, 0.90, cf));

        let crec = data_buf[ci];
        let lv = clamp(safe01(crec.x) * 0.84 * bloom_gain, 0.0, 0.86);
        let pk = clamp(safe01(crec.z) * 0.84 * bloom_gain, 0.0, 0.88);
        let r_tip = r_rim_in + lv * (r_rim_out - r_rim_in);
        let c_col = thin_film_irid(f32(ci) / f32(CQT_COUNT), irid_shift);

        if (lv > 0.004 && rad >= r_rim_in && rad <= r_tip) {
            col += c_col * gap * (0.55 + 0.75 * lv);
        }
        let d_pk = abs(rad - (r_rim_in + pk * (r_rim_out - r_rim_in)));
        if (pk > 0.004 && d_pk < 2.6) {
            col += vec3<f32>(1.00, 0.88, 0.54) * gap * exp(-d_pk * d_pk * 0.75) * 1.25;
        }

        // 12 pitch-class tick marks on outer rim
        let p_tick = fract(ang_cw * 12.0);
        if (rad >= r_rim_out + 4.0 && rad <= r_bezel - 2.0 && (p_tick < 0.04 || p_tick > 0.96)) {
            col += vec3<f32>(0.94, 0.88, 0.76) * 0.78;
        }
    }

    // Inner occulting core + framed center chord/key badge (zero flank badges)
    if (rad <= r_core) {
        col = vec3<f32>(0.010, 0.014, 0.032);
        let d_core = abs(rad - r_core);
        col += thin_film_irid(ang_cw + t_sec * 0.03, irid_shift) * exp(-d_core * 0.36) * 1.12;
    }

    let edge_c = vec3<f32>(0.88, 0.76, 1.00) * 0.72;
    col = draw_badge_bg(px, py, cx - 54.0, cy - 28.0, cx + 54.0, cy - 2.0, edge_c, col);
    col = draw_badge_bg(px, py, cx - 54.0, cy + 4.0, cx + 54.0, cy + 28.0, vec3<f32>(0.24, 0.92, 0.68) * 0.70, col);

    var txt = 0.0;
    txt = max(txt, draw_packed8(px, py, cx - 47.0, cy - 22.0, 2.0, u_w14.label_a));
    txt = max(txt, draw_packed8(px, py, cx - 47.0, cy + 9.0, 2.0, u_w14.label_b));
    col = mix(col, vec3<f32>(0.96, 0.98, 1.00), txt * 0.96);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(7.0));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
