// Pioneer DEH-P9400MP Integer-Locked 256x64 Bi-Color OEL Spectrum Theater
// Target: 1024x256 Rgba16Float (exact 4x4 texels per logical OEL pixel with 1px dark inter-pixel gutters)
// 19-band cyan (#32ebff) & warm-gold (#ffb428) dot-matrix spectrum analyzer,
// live AUTO-EQ / 13-BAND DSP frequency spline, and ASL · SFEQ pixel badges.

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CarWave06VfdUniform {
    levels_32: array<vec4<f32>, 8>,
    peaks_32: array<vec4<f32>, 8>,
    eq_curve_32: array<vec4<f32>, 8>,
    eq_nodes_16: array<vec4<f32>, 4>,
    status_a: vec4<f32>, // [asl_on, dbfb_gain_norm, sfeq_on, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_meter, r_meter]
    anim: vec4<f32>,     // [anim_time_sec, beat_phase, transient_env, stereo_width]
    stage_ta: vec4<f32>,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w6: CarWave06VfdUniform;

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


fn read32(arr: array<vec4<f32>, 8>, i: i32) -> f32 {
    let idx = clamp(i, 0, 31);
    let v = arr[idx / 4];
    switch (idx % 4) {
        case 0: { return v.x; }
        case 1: { return v.y; }
        case 2: { return v.z; }
        default: { return v.w; }
    }
}

fn read16(arr: array<vec4<f32>, 4>, i: i32) -> f32 {
    let idx = clamp(i, 0, 15);
    let v = arr[idx / 4];
    switch (idx % 4) {
        case 0: { return v.x; }
        case 1: { return v.y; }
        case 2: { return v.z; }
        default: { return v.w; }
    }
}

// 3x5 bitmap packed row-major: row 0 bits [14..12], row 4 bits [2..0]
fn glyph3x5(code: u32) -> u32 {
    switch (code) {
        case 45u: { return 0x01C0u; } // -
        case 49u: { return 0x2497u; } // 1
        case 51u: { return 0x73CFu; } // 3
        case 65u: { return 0x2BEDu; } // A
        case 66u: { return 0x6BAEu; } // B
        case 68u: { return 0x6B6Eu; } // D
        case 69u: { return 0x79A7u; } // E
        case 70u: { return 0x79A4u; } // F
        case 73u: { return 0x7497u; } // I
        case 76u: { return 0x4927u; } // L
        case 78u: { return 0x5B7Du; } // N
        case 79u: { return 0x7B6Fu; } // O
        case 80u: { return 0x6BA4u; } // P
        case 81u: { return 0x7B79u; } // Q
        case 82u: { return 0x6BADu; } // R
        case 83u: { return 0x79CFu; } // S
        case 84u: { return 0x7492u; } // T
        case 85u: { return 0x5B6Fu; } // U
        case 183u: { return 0x0080u; } // ·
        default: { return 0u; }
    }
}

fn read_dot3x5(code: u32, col_i: i32, row_i: i32) -> bool {
    if (col_i < 0 || col_i > 2 || row_i < 0 || row_i > 4) { return false; }
    let shift = u32((4 - row_i) * 3 + (2 - col_i));
    return ((glyph3x5(code) >> shift) & 1u) == 1u;
}

// Header badge: "PIONEER · AUTO-EQ · 13-BAND DSP" (31 chars)
fn draw_p9400_header(ox: i32, oy: i32) -> i32 {
    if (oy < 5 || oy > 9) { return 0; }
    let rel_x = ox - 8;
    if (rel_x < 0 || rel_x >= 124) { return 0; }
    let ci = rel_x / 4;
    let cx = rel_x % 4;
    if (cx == 3) { return 0; }
    let ry = oy - 5;
    var ch = 32u;
    var tone = 1; // 1 = cyan, 2 = gold
    switch (ci) {
        case 0: { ch = 80u; tone = 1; } // P
        case 1: { ch = 73u; tone = 1; } // I
        case 2: { ch = 79u; tone = 1; } // O
        case 3: { ch = 78u; tone = 1; } // N
        case 4: { ch = 69u; tone = 1; } // E
        case 5: { ch = 69u; tone = 1; } // E
        case 6: { ch = 82u; tone = 1; } // R
        case 7: { ch = 32u; }
        case 8: { ch = 183u; tone = 2; } // ·
        case 9: { ch = 32u; }
        case 10: { ch = 65u; tone = 2; } // A
        case 11: { ch = 85u; tone = 2; } // U
        case 12: { ch = 84u; tone = 2; } // T
        case 13: { ch = 79u; tone = 2; } // O
        case 14: { ch = 45u; tone = 2; } // -
        case 15: { ch = 69u; tone = 2; } // E
        case 16: { ch = 81u; tone = 2; } // Q
        case 17: { ch = 32u; }
        case 18: { ch = 183u; tone = 2; } // ·
        case 19: { ch = 32u; }
        case 20: { ch = 49u; tone = 1; } // 1
        case 21: { ch = 51u; tone = 1; } // 3
        case 22: { ch = 45u; tone = 1; } // -
        case 23: { ch = 66u; tone = 1; } // B
        case 24: { ch = 65u; tone = 1; } // A
        case 25: { ch = 78u; tone = 1; } // N
        case 26: { ch = 68u; tone = 1; } // D
        case 27: { ch = 32u; }
        case 28: { ch = 68u; tone = 2; } // D
        case 29: { ch = 83u; tone = 2; } // S
        case 30: { ch = 80u; tone = 2; } // P
        default: {}
    }
    return select(0, tone, read_dot3x5(ch, cx, ry));
}

fn draw_badge_asl(ox: i32, oy: i32) -> bool {
    let rel_x = ox - 180;
    let ry = oy - 5;
    if (rel_x < 0 || rel_x >= 12 || ry < 0 || ry > 4) { return false; }
    let ci = rel_x / 4;
    let cx = rel_x % 4;
    if (cx == 3) { return false; }
    var ch = 32u;
    switch (ci) {
        case 0: { ch = 65u; }
        case 1: { ch = 83u; }
        case 2: { ch = 76u; }
        default: {}
    }
    return read_dot3x5(ch, cx, ry);
}

fn draw_badge_sfeq(ox: i32, oy: i32) -> bool {
    let rel_x = ox - 210;
    let ry = oy - 5;
    if (rel_x < 0 || rel_x >= 16 || ry < 0 || ry > 4) { return false; }
    let ci = rel_x / 4;
    let cx = rel_x % 4;
    if (cx == 3) { return false; }
    var ch = 32u;
    switch (ci) {
        case 0: { ch = 83u; }
        case 1: { ch = 70u; }
        case 2: { ch = 69u; }
        case 3: { ch = 81u; }
        default: {}
    }
    return read_dot3x5(ch, cx, ry);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    // Exact 4x4 texels per logical OEL pixel -> razor-sharp 256x64 matrix with 1px dark gutter
    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 256.0, _fh / 64.0);
    let fx_oel = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 128.0;
    let fy_oel = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 32.0;
    if (fx_oel < 0.0 || fx_oel >= 256.0 || fy_oel < 0.0 || fy_oel >= 64.0) {
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.0012, 0.0020, 0.0034), 1.0));
        return;
    }
    let _oel_d = length((fract(vec2<f32>(fx_oel, fy_oel)) - vec2<f32>(0.5)) * _u_sc) - _u_sc * 0.37;
    let oel = vec2<i32>(i32(floor(fx_oel)), i32(floor(fy_oel)));
    let ox = oel.x;
    let oy = oel.y;
    let gutter = mix(0.04, 1.0, 1.0 - smoothstep(-0.60, 0.60, _oel_d));

    let bg = vec3<f32>(0.0010, 0.0018, 0.0030);
    let cyan = vec3<f32>(0.196, 0.922, 1.000);  // #32ebff
    let gold = vec3<f32>(1.000, 0.706, 0.157);  // #ffb428
    let ice = vec3<f32>(0.580, 0.960, 1.000);

    var col = bg;

    // Header border rule
    if (oy == 12 && ox >= 4 && ox <= 251) {
        col = cyan * 0.48;
    }

    let hdr_tone = draw_p9400_header(ox, oy);
    if (hdr_tone == 1) {
        col = cyan * 2.15;
    } else if (hdr_tone == 2) {
        col = gold * 2.25;
    }

    // Framed ASL & SFEQ pixel badges on top-right rail (shifted clear of top bezel lip)
    let asl_on = u_w6.status_a.x > 0.5;
    let sfeq_on = u_w6.status_a.z > 0.5;
    if (oy >= 4 && oy <= 10 && ox >= 177 && ox <= 194) {
        let on_b = oy == 4 || oy == 10 || ox == 177 || ox == 194;
        if (on_b) {
            col = select(gold * 0.30, gold * 1.95, asl_on);
        }
        if (draw_badge_asl(ox, oy)) {
            col = select(gold * 0.35, gold * 2.55, asl_on);
        }
    }
    if (oy >= 4 && oy <= 10 && ox >= 207 && ox <= 228) {
        let on_b = oy == 4 || oy == 10 || ox == 207 || ox == 228;
        if (on_b) {
            col = select(cyan * 0.30, cyan * 1.95, sfeq_on);
        }
        if (draw_badge_sfeq(ox, oy)) {
            col = select(cyan * 0.35, ice * 2.55, sfeq_on);
        }
    }

    // 19-band bi-color cyan & warm-gold OEL dot-matrix spectrum analyzer (ox in [6..158], oy in [16..55])
    let spec_x0 = 6;
    let pitch_x = 8;
    let bar_w = 6;
    let top_y = 16;
    let bot_y = 55;
    let rows = bot_y - top_y + 1; // 40 integer OEL rows

    if (ox >= spec_x0 && ox < spec_x0 + 19 * pitch_x && oy >= top_y && oy <= bot_y) {
        let rel_x = ox - spec_x0;
        let b = rel_x / pitch_x;
        let bx = rel_x % pitch_x;
        if (bx < bar_w) {
            let lv = clamp(read32(u_w6.levels_32, b), 0.0, 1.0);
            let pk = clamp(read32(u_w6.peaks_32, b), 0.0, 1.0);
            let lit_rows = select(0, i32(round(lv * f32(rows))), lv > 0.004);
            let pk_row = select(-1, clamp(bot_y - i32(round(pk * f32(rows))) + 1, top_y, bot_y), pk > 0.004);
            let row_from_bot = bot_y - oy;
            let brick_on = (row_from_bot % 2) == 0;
            let is_gold_zone = row_from_bot >= 28;
            if (pk_row >= 0 && oy == pk_row) {
                col = gold * 3.05;
            } else if (row_from_bot < lit_rows && brick_on) {
                col = select(cyan * 2.25, gold * 2.65, is_gold_zone);
            } else if (brick_on) {
                col = select(cyan, gold, is_gold_zone) * 0.075;
            }
        }
    }

    // Live AUTO-EQ / 13-BAND DSP frequency spline window (ox in [164..250], oy in [14..55])
    let eq_x0 = 164;
    let eq_x1 = 250;
    let eq_mid = 34;
    let on_eq_h = (oy == top_y || oy == bot_y) && ox >= eq_x0 && ox <= eq_x1;
    let on_eq_v = (ox == eq_x0 || ox == eq_x1) && oy >= top_y && oy <= bot_y;
    if (on_eq_h || on_eq_v) {
        col = gold * 1.45;
    }
    if (ox > eq_x0 && ox < eq_x1 && oy > top_y && oy < bot_y) {
        if (oy == eq_mid && (ox % 2) == 0) {
            col = cyan * 0.42;
        }
        let u_e = f32(ox - eq_x0) / f32(eq_x1 - eq_x0);
        let cf = u_e * 31.0;
        let ci0 = i32(floor(cf));
        let ci1 = min(ci0 + 1, 31);
        let eq_v = mix(read32(u_w6.eq_curve_32, ci0), read32(u_w6.eq_curve_32, ci1), fract(cf));
        let spline_y = clamp(eq_mid - i32(round(eq_v * 16.0)), top_y + 1, bot_y - 1);
        if (oy == spline_y) {
            col = cyan * 2.55;
        } else if (abs(oy - spline_y) == 1) {
            col = max(col, cyan * 0.72);
        }
        // 13 warm-gold DSP band markers locked to integer OEL cells
        let rel_e = ox - (eq_x0 + 6);
        if (rel_e >= 0 && rel_e < 13 * 6 && (rel_e % 6) < 2) {
            let k = rel_e / 6;
            let ky = clamp(eq_mid - i32(round(read16(u_w6.eq_nodes_16, k) * 16.0)), top_y + 1, bot_y - 1);
            if (oy == ky) {
                col = gold * 2.95;
            }
        }
    }

    // Bottom integer-OEL stereo peak meter bar (oy in [59..62])
    if (oy >= 59 && oy <= 62 && ox >= 6 && ox <= 250) {
        let u_m = f32(ox - 6) / 244.0;
        let dot_on = (ox % 2) == 0;
        let l_lv = clamp(u_w6.status_b.z, 0.0, 1.0);
        let r_lv = clamp(u_w6.status_b.w, 0.0, 1.0);
        if (dot_on && oy == 59) {
            col = select(cyan * 0.07, select(cyan, gold, u_m > 0.76) * 2.20, l_lv > 0.004 && u_m <= l_lv);
        }
        if (dot_on && oy == 61) {
            col = select(cyan * 0.07, select(cyan, gold, u_m > 0.76) * 2.20, r_lv > 0.004 && u_m <= r_lv);
        }
    }

    col *= gutter;
    col = apply_cohort_b_optics(col, gid, dims, u_w6.tuning, true, 0);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
