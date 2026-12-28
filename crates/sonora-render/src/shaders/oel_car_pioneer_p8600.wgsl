// Integer-Locked 256x64 Dual-Color OEL Dot-Matrix Compute Shader
// Target: 1024x256 Rgba16Float (exact 4x4 texels per OEL pixel with 1px dark inter-pixel gutters)
// Unit: Pioneer Premier DEH-P8600MP

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CarWave04OelUniform {
    levels_32: array<vec4<f32>, 8>,
    peaks_32: array<vec4<f32>, 8>,
    eq_curve_32: array<vec4<f32>, 8>,
    peq_12: array<vec4<f32>, 3>,
    status_a: vec4<f32>, // [dbfb_on, dbfb_gain_norm, surround_on, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_meter, r_meter]
    anim: vec4<f32>,     // [anim_time_sec, beat_phase, transient_env, stereo_width]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_oel: CarWave04OelUniform;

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

// Crisp 3x5 bitmap packed row-major: row 0 bits [14..12], row 4 bits [2..0]
fn glyph3x5(code: u32) -> u32 {
    switch (code) {
        case 45u:  { return 0x01C0u; } // -
        case 66u:  { return 0x6BAEu; } // B
        case 69u:  { return 0x79A7u; } // E
        case 73u:  { return 0x7497u; } // I
        case 77u:  { return 0x5FEDu; } // M
        case 80u:  { return 0x6BA4u; } // P
        case 81u:  { return 0x7B79u; } // Q
        case 82u:  { return 0x6BADu; } // R
        case 88u:  { return 0x5AADu; } // X
        case 183u: { return 0x0080u; } // ·
        default:   { return 0u; }
    }
}

fn read_dot3x5(code: u32, col_i: i32, row_i: i32) -> bool {
    if (col_i < 0 || col_i > 2 || row_i < 0 || row_i > 4) { return false; }
    let bits = glyph3x5(code);
    let shift = u32((4 - row_i) * 3 + (2 - col_i));
    return ((bits >> shift) & 1u) == 1u;
}

// Centered badge string: "PREMIER · BBE · EQ-EX" (21 chars -> 21*4 - 1 = 83 OEL px wide)
fn draw_p8600_badge(ox: i32, oy: i32) -> i32 {
    // Returns 0 = none, 1 = cyan text/pill, 2 = amber text/pill, 3 = dim badge text
    if (oy < 2 || oy > 6) { return 0; }
    let start_x = 86;
    let rel_x = ox - start_x;
    if (rel_x < 0 || rel_x >= 84) { return 0; }
    let ci = rel_x / 4;
    let cx = rel_x % 4;
    if (cx == 3) { return 0; }
    let ry = oy - 2;
    var ch = 32u;
    var tone = 1;
    let bbe_on = u_oel.status_a.x > 0.5;
    let eqex_on = u_oel.status_a.z > 0.5 || u_oel.status_b.y < 0.5;
    switch (ci) {
        case 0:  { ch = 80u; tone = 1; } // P
        case 1:  { ch = 82u; tone = 1; } // R
        case 2:  { ch = 69u; tone = 1; } // E
        case 3:  { ch = 77u; tone = 1; } // M
        case 4:  { ch = 73u; tone = 1; } // I
        case 5:  { ch = 69u; tone = 1; } // E
        case 6:  { ch = 82u; tone = 1; } // R
        case 7:  { ch = 32u; }
        case 8:  { ch = 183u; tone = 2; } // ·
        case 9:  { ch = 32u; }
        case 10: { ch = 66u; tone = select(3, 2, bbe_on); } // B
        case 11: { ch = 66u; tone = select(3, 2, bbe_on); } // B
        case 12: { ch = 69u; tone = select(3, 2, bbe_on); } // E
        case 13: { ch = 32u; }
        case 14: { ch = 183u; tone = 2; } // ·
        case 15: { ch = 32u; }
        case 16: { ch = 69u; tone = select(3, 1, eqex_on); } // E
        case 17: { ch = 81u; tone = select(3, 1, eqex_on); } // Q
        case 18: { ch = 45u; tone = select(3, 1, eqex_on); } // -
        case 19: { ch = 69u; tone = select(3, 1, eqex_on); } // E
        case 20: { ch = 88u; tone = select(3, 1, eqex_on); } // X
        default: {}
    }
    if (read_dot3x5(ch, cx, ry)) {
        return tone;
    }
    return 0;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    // Exact 4x4 texels per logical OEL pixel -> razor-sharp 256x64 matrix with 1px dark gutter
    let sub = gid.xy % vec2<u32>(4u, 4u);
    let oel = vec2<i32>(gid.xy / vec2<u32>(4u, 4u));
    let ox = oel.x;
    let oy = oel.y;
    let gutter = select(0.03, 1.0, sub.x < 3u && sub.y < 3u);

    // Optical pitch-black OEL glass substrate
    let bg = vec3<f32>(0.0012, 0.0020, 0.0034);
    let oel_cyan = vec3<f32>(0.100, 0.900, 1.000);
    let oel_ice = vec3<f32>(0.480, 0.980, 1.000);
    let oel_amber = vec3<f32>(1.000, 0.600, 0.100);
    let oel_hot = vec3<f32>(1.000, 0.780, 0.240);

    var col = bg;

    // Animated OEL perspective horizon grid & harmonic wave ribbons (driven by beat phase & CQT)
    let anim_t = u_oel.anim.x;
    let beat_p = u_audio.tempo_and_pulse.y;
    let horizon_y = 24;
    if (oy >= 11 && oy <= 39) {
        if (oy == horizon_y) {
            col = oel_cyan * 0.52;
        } else if (oy > horizon_y) {
            let dy = f32(oy - horizon_y);
            let depth_phase = fract(28.0 / (dy + 2.0) - anim_t * 1.15 - beat_p * 0.5);
            let rung = depth_phase < 0.16;
            let cx_f = f32(ox - 128);
            let persp_x = abs(fract((cx_f / (dy + 6.0)) * 0.85 + 0.5) - 0.5);
            let ray = persp_x < 0.055;
            if (rung || ray) {
                let grid_gain = 0.24 + 0.16 * (dy / 16.0);
                col = oel_cyan * grid_gain;
            }
        } else {
            // Subtle upper starfield dots locked to integer OEL cells
            let h = (ox * 73 + oy * 199) % 137;
            if (h == 0 && (ox < 82 || ox > 174)) {
                col = oel_ice * 0.22;
            }
        }

        // Dual procedural harmonic wave ribbons quantized to integer OEL rows
        let cqt_idx = 192 + clamp((ox * 84) / 256, 0, 83);
        let cqt_v = textureLoad(t_audio_data, vec2<i32>(cqt_idx, 1), 0).r;
        let w_idx = clamp(ox * 2, 0, 511);
        let wave_v = textureLoad(t_audio_data, vec2<i32>(w_idx, 2), 0).r;

        let ribbon_a_y = 20 - i32(round(sin(f32(ox) * 0.068 + anim_t * 2.1 + beat_p * 6.283) * 4.5 + cqt_v * 6.5));
        let ribbon_b_y = 24 - i32(round(cos(f32(ox) * 0.052 - anim_t * 1.7) * 3.5 + wave_v * 8.0));
        if (oy == ribbon_a_y) {
            col = oel_cyan * 1.45;
        }
        if (oy == ribbon_b_y) {
            col = oel_amber * 1.55;
        }
    }

    // Top centered OEL pixel badges: "PREMIER · BBE · EQ-EX"
    if (oy >= 1 && oy <= 7) {
        if (ox >= 82 && ox <= 173 && (oy == 1 || oy == 7)) {
            col = oel_cyan * 0.42;
        }
        if ((ox == 82 || ox == 173) && oy >= 1 && oy <= 7) {
            col = oel_cyan * 0.42;
        }
        // Highlight pill frames for BBE & EQ-EX
        let bbe_on = u_oel.status_a.x > 0.5;
        let eqex_on = u_oel.status_a.z > 0.5 || u_oel.status_b.y < 0.5;
        if (ox == 124 || ox == 139) {
            col = select(oel_amber * 0.25, oel_amber * 1.65, bbe_on);
        }
        if (ox == 148 || ox == 171) {
            col = select(oel_cyan * 0.25, oel_cyan * 1.55, eqex_on);
        }
        let b_tone = draw_p8600_badge(ox, oy);
        if (b_tone == 1) {
            col = oel_ice * 2.35;
        } else if (b_tone == 2) {
            col = oel_amber * 2.55;
        } else if (b_tone == 3) {
            col = oel_cyan * 0.45;
        }
    }

    // Subtle hairline separator under badge header
    if (oy == 9 && ox >= 4 && ox <= 251) {
        col = oel_cyan * select(0.18, 0.55, (ox % 8) < 4);
    }

    // Foreground 16-band lower cyan-amber OEL spectrum analyzer (exact integer cell lock)
    // 16 columns x 16 OEL px pitch (13 wide + 3 gap) inside ox in [0..255]
    if (oy >= 20 && oy <= 61) {
        let band = ox / 16;
        let col_x = ox % 16;
        if (band >= 0 && band < 16 && col_x >= 1 && col_x <= 13) {
            let lv = clamp(read32(u_oel.levels_32, band), 0.05, 1.0);
            let pk = clamp(max(read32(u_oel.peaks_32, band), lv), lv, 1.0);
            let row_up = 61 - oy; // 0..41
            let max_rows = 41;
            let bar_rows = clamp(i32(round(lv * f32(max_rows))), 2, max_rows);
            let peak_row = clamp(i32(round(pk * f32(max_rows))), bar_rows, max_rows);

            // Crisp 2-row segmented OEL brick (lit on row_up % 3 != 2)
            let is_brick_row = (row_up % 3) != 2;
            let h_frac = f32(row_up) / f32(max_rows);
            let bar_col = select(oel_cyan * 2.40, oel_amber * 2.75, h_frac > 0.62);
            let bar_edge = select(oel_ice * 2.65, oel_hot * 2.95, h_frac > 0.62);

            if (row_up == peak_row) {
                // Floating 1-OEL-pixel amber peak-hold bar
                col = oel_amber * 3.10;
            } else if (row_up <= bar_rows && is_brick_row) {
                let is_top_edge = (row_up % 3) == 1;
                col = select(bar_col, bar_edge, is_top_edge);
            } else if (row_up > bar_rows && is_brick_row && oy >= 34) {
                // Very subtle unlit OEL anode shadow for authentic depth
                col = max(col, bg + oel_cyan * 0.022);
            }
        }
    }

    // Crisp bottom baseline ticks under each of the 16 bands
    if (oy == 62 && ox >= 1 && ox <= 253) {
        let col_x = ox % 16;
        if (col_x >= 1 && col_x <= 13) {
            col = oel_cyan * 0.90;
        }
    }

    // Outer 1-OEL-pixel framing brackets
    if ((ox == 0 || ox == 255) && (oy <= 6 || oy >= 57)) {
        col = oel_cyan * 0.85;
    }

    let final_col = clamp(col * gutter, vec3<f32>(0.0), vec3<f32>(16.0));
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(final_col, 1.0));
}
