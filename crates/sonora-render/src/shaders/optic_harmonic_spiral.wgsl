// Circular CNC Optical-Glass 7-Octave Constant-Q Harmonic Pitch Spiral (1024x1024 Rgba16Float)

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct Wave09Uniform {
    params_a: vec4<f32>, // [gain_trim, tilt_db_oct, filament_gain, lock_mode]
    params_b: vec4<f32>, // [time_sec, dsp_bypass, transient_env, key_root]
    aux_a: vec4<f32>,    // [key_minor, chord_root, chord_qual, pair_count]
    aux_b: vec4<f32>,    // [pair0_a, pair0_b, pair1_a, pair1_b]
    aux_c: vec4<f32>,    // [pair2_a, pair2_b, pair3_a, pair3_b]
    label_a: vec4<u32>,  // KEY readout
    label_b: vec4<u32>,  // CHORD readout
    label_c: vec4<u32>,  // Peak Hz readout,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w9: Wave09Uniform;
@group(1) @binding(2) var<storage, read> cqt_84: array<vec2<f32>>; // 84 bins: [smooth, peak_hold]

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn safe_fin3(v: vec3<f32>) -> vec3<f32> {
    return vec3<f32>(safe_fin(v.x), safe_fin(v.y), safe_fin(v.z));
}

fn apply_cohort_b_optics(raw_in: vec3<f32>, gid: vec3<u32>, dims: vec2<u32>, tuning: vec4<f32>, is_oel: bool, grid_mode: i32) -> vec3<f32> {
    var col = max(safe_fin3(raw_in), vec3<f32>(0.0));
    let core_ctrl = clamp(safe_fin(tuning.x), 0.0, 1.0);
    let grid_ctrl = clamp(safe_fin(tuning.y), 0.0, 1.0);
    let mesh_ctrl = clamp(safe_fin(tuning.z), 0.0, 1.0);

    let px = f32(gid.x);
    let py = f32(gid.y);
    let fw = max(f32(dims.x), 1.0);
    let fh = max(f32(dims.y), 1.0);
    let inset_x = min(BEZEL_SAFE_INSET_PX, fw * 0.06);
    let inset_y = min(BEZEL_SAFE_INSET_PX, fh * 0.11);
    let in_safe = px >= inset_x && px <= fw - inset_x && py >= inset_y && py <= fh - inset_y;

    // Signal-excited etched-glass graticule resting at 6% and brightening to 27% near active energy,
    // strictly masked behind lit pixels (< 0.18) and clamped vertically to [0.08..PLOT_HEADROOM_CAP].
    if (in_safe && max(col.r, max(col.g, col.b)) < 0.18) {
        let ux = (px - inset_x) / max(fw - 2.0 * inset_x, 1.0);
        let uy = (fh - inset_y - py) / max(fh - 2.0 * inset_y, 1.0);
        if (uy >= 0.08 && uy <= PLOT_HEADROOM_CAP) {
            let bin_x = i32(clamp(ux * 108.0, 0.0, 127.0));
            let band_e = clamp(safe_fin(textureLoad(t_audio_data, vec2<i32>(bin_x, 1), 0).b), 0.0, 1.0) * PLOT_HEADROOM_CAP;
            var hit_grid = false;
            if (grid_mode == 1) {
                // Polar/radial etched graticule for circular/diamond scopes
                let asp = fw / fh;
                let rel = vec2<f32>((ux - 0.5) * asp, uy - 0.5);
                let rr = length(rel);
                let ang = atan2(rel.y, rel.x) / 6.2831853 + 0.5;
                let ring = abs(fract(rr * 6.0) - 0.5) < 0.014;
                let spoke = abs(fract(ang * 12.0) - 0.5) < 0.008;
                hit_grid = (ring || spoke) && rr >= 0.08 && rr <= 0.44;
            } else if (grid_mode == 2) {
                // Isometric harmonic lattice etched graticule (Euler Tonnetz)
                let p = vec2<f32>((ux - 0.5) * 6.0, (uy - 0.5) * 3.0);
                let l0 = abs(fract(p.y) - 0.5) < 0.014;
                let l1 = abs(fract(p.x * 0.5 + p.y * 0.866) - 0.5) < 0.014;
                let l2 = abs(fract(p.x * 0.5 - p.y * 0.866) - 0.5) < 0.014;
                hit_grid = l0 || l1 || l2;
            } else {
                let h_line = abs(fract(uy * 4.0) - 0.5) < 0.012;
                let v_line = abs(fract(ux * 8.0) - 0.5) < 0.008;
                hit_grid = h_line || v_line;
            }
            if (hit_grid) {
                let near_e = exp(-abs(uy - band_e) * 5.5) * band_e;
                let grat_i = mix(0.06, 0.27, clamp(near_e * (0.45 + 1.05 * grid_ctrl), 0.0, 1.0));
                let grat_tint = select(vec3<f32>(0.24, 0.72, 0.68), vec3<f32>(0.30, 0.68, 0.96), is_oel);
                col += grat_tint * grat_i * 0.35;
            }
        }
    }

    // Incandescent core desaturation toward warm white while preserving saturated phosphor/die chroma
    let peak_c = max(col.r, max(col.g, col.b));
    let hot_drive = smoothstep(1.90, 3.80, peak_c);
    let desat = clamp(core_ctrl * hot_drive * 0.45, 0.0, 0.34);
    let hot_white = vec3<f32>(1.00, 0.98, 0.95) * peak_c;
    col = mix(col, hot_white, desat);

    // Subtle hexagonal anode micro-mesh (VFD/FL) or fine dot-pitch pixel matrix (OEL/OLED/PICT/TFT/LED/Mastering)
    if (is_oel) {
        let px_g = (gid.x & 1u) == 0u;
        let py_g = (gid.y & 1u) == 0u;
        let pitch_atten = select(1.0, 1.0 - 0.10 * (0.35 + 0.65 * mesh_ctrl), px_g || py_g);
        col *= pitch_atten;
    } else {
        let hx = (gid.x + (gid.y & 2u)) & 3u;
        let hy = gid.y & 3u;
        let hex_atten = select(1.0, 1.0 - 0.13 * (0.35 + 0.65 * mesh_ctrl), hx == 0u || hy == 0u);
        col *= hex_atten;
    }

    // Soft outer bezel lip safety attenuation keeping edge text/ticks clear of recessed frames
    let safe_lip = select(0.28, 1.0, px >= inset_x * 0.45 && px <= fw - inset_x * 0.45 && py >= inset_y * 0.40 && py <= fh - inset_y * 0.40);
    return clamp(col * safe_lip, vec3<f32>(0.0), vec3<f32>(16.0));
}


const PI: f32 = 3.14159265;
const TWO_PI: f32 = 6.28318530;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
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
        case 35u: { return vec2<u32>(0x1F0A0A00u, 0x0A0A1Fu); } // #
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0E1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 74u: { return vec2<u32>(0x02020207u, 0x0C1212u); } // J
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 109u: { return vec2<u32>(0x151F0000u, 0x111515u); } // m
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

fn draw_char(px: f32, py: f32, ox: f32, oy: f32, sc: f32, code: u32) -> f32 {
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || lx >= 5.0 * sc || ly >= 7.0 * sc) { return 0.0; }
    return sample_glyph_px(code, i32(floor(lx / sc)), i32(floor(ly / sc)));
}

fn spiral_pos(bin_f: f32) -> vec2<f32> {
    let r_min = 0.235;
    let r_step = 0.090; // 7 turns -> 0.235 + 7 * 0.090 = 0.865
    let turns = bin_f / 12.0;
    let theta = turns * TWO_PI - PI * 0.5; // C starts at 12 o'clock (-PI/2)
    let rad = r_min + r_step * turns;
    return vec2<f32>(cos(theta) * rad, sin(theta) * rad);
}

fn dist_to_segment(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
    return length(pa - ba * h);
}

fn pitch_name(idx: i32, slot: i32) -> u32 {
    // 0:C, 1:C#, 2:D, 3:D#, 4:E, 5:F, 6:F#, 7:G, 8:G#, 9:A, 10:A#, 11:B
    var n = 67u;
    var sharp = 32u;
    switch (idx) {
        case 0: { n = 67u; sharp = 32u; }
        case 1: { n = 67u; sharp = 35u; }
        case 2: { n = 68u; sharp = 32u; }
        case 3: { n = 68u; sharp = 35u; }
        case 4: { n = 69u; sharp = 32u; }
        case 5: { n = 70u; sharp = 32u; }
        case 6: { n = 70u; sharp = 35u; }
        case 7: { n = 71u; sharp = 32u; }
        case 8: { n = 71u; sharp = 35u; }
        case 9: { n = 65u; sharp = 32u; }
        case 10: { n = 65u; sharp = 35u; }
        default: { n = 66u; sharp = 32u; }
    }
    return select(sharp, n, slot == 0);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1024.0, _fh / 1024.0);
    let px = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 512.0;
    let py = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 512.0;
    if (px < 0.0 || px >= 1024.0 || py < 0.0 || py >= 1024.0) {
        let _mg = select(1.0, 0.92, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.003, 0.006, 0.009) * _mg, 1.0));
        return;
    }
    let p = vec2<f32>((px - 512.0) / 512.0, (py - 512.0) / 512.0);
    let rad = length(p);

    let bg_void = vec3<f32>(0.008, 0.014, 0.028);
    let spoke_c = vec3<f32>(0.09, 0.16, 0.24);
    let sapphire = vec3<f32>(0.10, 0.44, 1.00);
    let emerald = vec3<f32>(0.12, 0.94, 0.62);
    let gold = vec3<f32>(1.00, 0.84, 0.28);
    let white_gold = vec3<f32>(1.20, 1.12, 0.86);

    var col = bg_void + vec3<f32>(0.006, 0.012, 0.024) * (1.0 - smoothstep(0.0, 0.98, rad));

    // Etched 12 radial pitch-class clock spokes (C..B)
    let raw_ang = atan2(p.y, p.x) + PI * 0.5;
    let ang_01 = fract(raw_ang / TWO_PI);
    let spoke_f = ang_01 * 12.0;
    let spoke_frac = abs(fract(spoke_f + 0.5) - 0.5);
    let arc_dist = spoke_frac * (TWO_PI / 12.0) * max(rad, 0.01);
    if (rad >= 0.20 && rad <= 0.89 && arc_dist < 0.0032) {
        col += spoke_c * 1.15;
    }

    // Concentric subtle 7-octave turn reference rings
    let r_min = 0.235;
    let r_step = 0.090;
    let turn_exact = (rad - r_min) / r_step;
    let turn_aligned = turn_exact - ang_01;
    let nearest_turn = clamp(round(turn_aligned), 0.0, 6.0);
    let r_spiral = r_min + r_step * (nearest_turn + ang_01);
    let d_spiral = abs(rad - r_spiral);

    // Subtle etched spiral track guide
    if (rad >= 0.22 && rad <= 0.89 && d_spiral < 0.006) {
        col += vec3<f32>(0.045, 0.085, 0.135) * smoothstep(0.006, 0.001, d_spiral);
    }

    // Outer brass-tinted calibration ring & 12 pitch labels
    if (abs(rad - 0.895) < 0.004 || abs(rad - 0.968) < 0.003) {
        col += vec3<f32>(0.24, 0.21, 0.13);
    }
    for (var k: i32 = 0; k < 12; k = k + 1) {
        let th = (f32(k) / 12.0) * TWO_PI - PI * 0.5;
        let lx = 512.0 + cos(th) * 474.0;
        let ly = 512.0 + sin(th) * 474.0;
        let c0 = draw_char(px, py, lx - 14.0, ly - 10.0, 3.0, pitch_name(k, 0));
        let c1 = draw_char(px, py, lx + 4.0, ly - 10.0, 3.0, pitch_name(k, 1));
        col = mix(col, select(gold * 0.95, emerald * 1.15, k == 0), max(c0, c1));
    }

    // Active 84-bin CQT spiral ribbon (C1..B7)
    let gain_trim = clamp(u_w9.params_a.x, 0.5, 2.0);
    let fil_gain = clamp(u_w9.params_a.z, 0.0, 2.0);
    if (rad >= 0.21 && rad <= 0.89 && d_spiral < 0.036) {
        let bin_f = clamp((nearest_turn + ang_01) * 12.0, 0.0, 83.0);
        let b0 = i32(floor(bin_f));
        let b1 = min(b0 + 1, 83);
        let bf = bin_f - f32(b0);
        let s0 = cqt_84[b0];
        let s1 = cqt_84[b1];
        let mag = pow(clamp(mix(safe01(s0.x), safe01(s1.x), bf) * gain_trim * 1.45, 0.0, 1.0), 0.72);
        let pk = pow(clamp(mix(safe01(s0.y), safe01(s1.y), bf) * gain_trim * 1.45, 0.0, 1.0), 0.72);

        let ribbon_hw = 0.005 + 0.025 * mag;
        if (d_spiral < ribbon_hw) {
            let core = smoothstep(ribbon_hw, ribbon_hw * 0.15, d_spiral);
            let tint = select(
                mix(sapphire, emerald, clamp(mag * 1.4, 0.0, 1.0)),
                mix(emerald, white_gold, clamp((mag - 0.45) * 1.8, 0.0, 1.0)),
                mag > 0.45
            );
            col += tint * core * (0.28 + 1.05 * mag);
        }
        // Floating peak ring spark along spiral
        if (pk > 0.16 && abs(d_spiral - (0.006 + 0.026 * pk)) < 0.0032) {
            col += gold * pk * 0.55;
        }
    }

    // Gossamer radial octave (2f) filaments linking co-active octaves on the same spoke
    if (rad >= 0.235 && rad <= 0.865 && arc_dist < 0.0055 && fil_gain > 0.05) {
        let pitch_cls = i32(round(ang_01 * 12.0)) % 12;
        let oct_lo = i32(clamp(floor(turn_exact), 0.0, 5.0));
        let e_lo = safe01(cqt_84[oct_lo * 12 + pitch_cls].x);
        let e_hi = safe01(cqt_84[(oct_lo + 1) * 12 + pitch_cls].x);
        let link = min(e_lo, e_hi) * fil_gain;
        if (link > 0.04) {
            col += emerald * smoothstep(0.0055, 0.0008, arc_dist) * link * 0.95;
        }
    }

    // Gossamer chordal fifth (3f / +19 semitone) filaments from top-ranked uniform pairs
    if (fil_gain > 0.05 && rad >= 0.20 && rad <= 0.88) {
        let d0 = dist_to_segment(p, spiral_pos(clamp(u_w9.aux_b.x, 0.0, 83.0)), spiral_pos(clamp(u_w9.aux_b.y, 0.0, 83.0)));
        let d1 = dist_to_segment(p, spiral_pos(clamp(u_w9.aux_b.z, 0.0, 83.0)), spiral_pos(clamp(u_w9.aux_b.w, 0.0, 83.0)));
        let d2 = dist_to_segment(p, spiral_pos(clamp(u_w9.aux_c.x, 0.0, 83.0)), spiral_pos(clamp(u_w9.aux_c.y, 0.0, 83.0)));
        let d3 = dist_to_segment(p, spiral_pos(clamp(u_w9.aux_c.z, 0.0, 83.0)), spiral_pos(clamp(u_w9.aux_c.w, 0.0, 83.0)));
        let pair_cnt = u_w9.aux_a.w;
        var g_fil = 0.0;
        if (pair_cnt > 0.5) { g_fil = max(g_fil, smoothstep(0.0065, 0.0010, d0)); }
        if (pair_cnt > 1.5) { g_fil = max(g_fil, smoothstep(0.0065, 0.0010, d1) * 0.85); }
        if (pair_cnt > 2.5) { g_fil = max(g_fil, smoothstep(0.0065, 0.0010, d2) * 0.72); }
        if (pair_cnt > 3.5) { g_fil = max(g_fil, smoothstep(0.0065, 0.0010, d3) * 0.60); }
        col += mix(emerald, gold, 0.55) * g_fil * 0.52 * min(fil_gain, 1.4);
    }

    // Center Key / Chord dark-sapphire optical readout hub
    if (rad <= 0.215) {
        col = vec3<f32>(0.014, 0.024, 0.048);
        if (rad >= 0.205) {
            col = emerald * 0.85;
        }
        let k_txt = draw_packed8(px, py, 446.0, 448.0, 3.2, u_w9.label_a);
        let c_txt = draw_packed8(px, py, 446.0, 496.0, 3.2, u_w9.label_b);
        let f_txt = draw_packed8(px, py, 446.0, 544.0, 2.5, u_w9.label_c);
        col = mix(col, white_gold * 1.15, k_txt);
        col = mix(col, emerald * 1.15, c_txt);
        col = mix(col, vec3<f32>(0.68, 0.86, 1.00), f_txt);
    }

    // Mask corners outside circular aperture cleanly
    if (rad > 0.992) {
        col = vec3<f32>(0.010, 0.012, 0.018);
    }

    col = apply_cohort_b_optics(col, gid, dims, u_w9.tuning, true, 1);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
