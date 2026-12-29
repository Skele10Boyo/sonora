// AudioControl SA-3055 30x10 Solid-State LED RTA Matrix + The Epicenter Sub-Bass Logo Badge
// Target: 1024x256 Rgba16Float
// Upper UV Region (y in [8..164]): 30 ISO 1/3-octave columns x 10 vertical discrete epoxy LEDs
//   mapped 1:1 to 300 individual physical 3D flat-top LED blocks in car-audiocontrol-eqs.glb.
// Lower UV Region (y in [176..248]): Backlit glowing crimson "THE EPICENTER" logo badge pulsing
//   directly in HDR brightness with <80 Hz sub-bass harmonic restoration energy.

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct CarWave07VfdUniform {
    levels_32: array<vec4<f32>, 8>,
    peaks_32: array<vec4<f32>, 8>,
    eq_curve_32: array<vec4<f32>, 8>,
    eq_nodes_16: array<vec4<f32>, 4>,
    status_a: vec4<f32>, // [epicenter_on, dbfb_gain_norm, concert_on, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, l_meter, r_meter]
    anim: vec4<f32>,     // [anim_time_sec, beat_phase, transient_env, stereo_width]
    stage_ta: vec4<f32>, // [g_vec_x, g_vec_y, ta_focus_norm, epicenter_sub_pulse],
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w7: CarWave07VfdUniform;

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


fn read32(arr: array<vec4<f32>, 8>, idx_in: i32) -> f32 {
    let idx = clamp(idx_in, 0, 31);
    let v = arr[idx / 4];
    switch (idx % 4) {
        case 0: { return v.x; }
        case 1: { return v.y; }
        case 2: { return v.z; }
        default: { return v.w; }
    }
}

fn glyph5x7_bits(code: u32) -> u32 {
    // Compact 3x5 uppercase glyph set scaled up inside the backlit Epicenter badge
    switch (code) {
        case 67u: { return 0x7927u; } // C
        case 69u: { return 0x79A7u; } // E
        case 72u: { return 0x5BEDu; } // H
        case 73u: { return 0x7497u; } // I
        case 78u: { return 0x6B6Du; } // N
        case 80u: { return 0x6BA4u; } // P
        case 82u: { return 0x6BADu; } // R
        case 84u: { return 0x7492u; } // T
        default: { return 0u; }
    }
}

fn draw_big_glyph(px: i32, py: i32, x0: i32, y0: i32, sx: i32, sy: i32, code: u32) -> bool {
    let rx = px - x0;
    let ry = py - y0;
    if (rx < 0 || ry < 0 || rx >= sx * 3 || ry >= sy * 5) { return false; }
    let ci = rx / sx;
    let ri = ry / sy;
    let shift = u32((4 - ri) * 3 + (2 - ci));
    return ((glyph5x7_bits(code) >> shift) & 1u) == 1u;
}

// Draw "THE EPICENTER" boldly centered across Lower UV Zone B (y in [196..226])
fn in_epicenter_text(px: i32, py: i32) -> bool {
    // "THE" small centered left-above
    if (draw_big_glyph(px, py, 130, 193, 7, 5, 84u)) { return true; } // T
    if (draw_big_glyph(px, py, 158, 193, 7, 5, 72u)) { return true; } // H
    if (draw_big_glyph(px, py, 186, 193, 7, 5, 69u)) { return true; } // E
    // "EPICENTER" spanning x in [252..806], y in [187..221]
    let base_x = 252;
    let step_x = 62;
    let gw = 14;
    let gh = 7;
    let gy = 187;
    if (draw_big_glyph(px, py, base_x + 0 * step_x, gy, gw, gh, 69u)) { return true; } // E
    if (draw_big_glyph(px, py, base_x + 1 * step_x, gy, gw, gh, 80u)) { return true; } // P
    if (draw_big_glyph(px, py, base_x + 2 * step_x, gy, gw, gh, 73u)) { return true; } // I
    if (draw_big_glyph(px, py, base_x + 3 * step_x, gy, gw, gh, 67u)) { return true; } // C
    if (draw_big_glyph(px, py, base_x + 4 * step_x, gy, gw, gh, 69u)) { return true; } // E
    if (draw_big_glyph(px, py, base_x + 5 * step_x, gy, gw, gh, 78u)) { return true; } // N
    if (draw_big_glyph(px, py, base_x + 6 * step_x, gy, gw, gh, 84u)) { return true; } // T
    if (draw_big_glyph(px, py, base_x + 7 * step_x, gy, gw, gh, 69u)) { return true; } // E
    if (draw_big_glyph(px, py, base_x + 8 * step_x, gy, gw, gh, 82u)) { return true; } // R
    return false;
}

@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1024.0, _fh / 256.0);
    let _fx_log = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 512.0;
    let _fy_log = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 128.0;
    if (_fx_log < 0.0 || _fx_log >= 1024.0 || _fy_log < 0.0 || _fy_log >= 256.0) {
        let _mg = select(1.0, 0.90, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.004, 0.008, 0.014) * _mg, 1.0));
        return;
    }
    let px = i32(floor(_fx_log));
    let py = i32(floor(_fy_log));

    var col = vec3<f32>(0.008, 0.005, 0.006);

    // =========================================================================
    // Upper UV Region (y in [8..164]): 30 x 10 Discrete Solid-State LED Matrix
    // =========================================================================
    if (py < 168) {
        let x_start = 22.0;
        let x_span = 980.0;
        let cell_w = x_span / 30.0; // 32.6667 px per column
        let y_top = 14.0;
        let y_span = 144.0;
        let cell_h = y_span / 10.0; // 14.4 px per row

        let fx = (f32(px) - x_start) / cell_w;
        let fy = (f32(py) - y_top) / cell_h;

        if (fx >= 0.0 && fx < 30.0 && fy >= 0.0 && fy < 10.0) {
            let col_i = clamp(i32(floor(fx)), 0, 29);
            let row_top = clamp(i32(floor(fy)), 0, 9);
            let row_i = 9 - row_top; // 0 = bottom (25 Hz .. +dB base), 9 = top crest
            let lx = fract(fx) - 0.5;
            let ly = fract(fy) - 0.5;

            let lv = clamp(read32(u_w7.levels_32, col_i), 0.0, 1.0);
            let pk = clamp(read32(u_w7.peaks_32, col_i), lv, 1.0);
            let thr = (f32(row_i) + 0.55) / 10.0;
            let pk_row = clamp(i32(floor(pk * 9.99)), 0, 9);
            let is_peak = (row_i == pk_row) && (lv < thr) && (pk > 0.12);
            let is_lit = (lv >= thr) || is_peak;

            // Flat-top diffused solid-state epoxy LED hot-spot profile
            let d_edge = max(abs(lx), abs(ly));
            let epoxy_prof = 1.22 - 0.42 * smoothstep(0.10, 0.46, d_edge);

            if (is_lit) {
                var led_col = vec3<f32>(0.08, 0.96, 0.34); // rows 0..5: solid-state emerald
                if (row_i >= 8 || is_peak) {
                    led_col = vec3<f32>(1.14, 0.10, 0.12); // rows 8..9 & peak hold: competition crimson
                } else if (row_i >= 6) {
                    led_col = vec3<f32>(1.04, 0.68, 0.10); // rows 6..7: amber
                }
                col = led_col * epoxy_prof * select(1.08, 1.26, is_peak);
            } else {
                // Dark unlit tinted epoxy body with subtle physical lens reflection
                col = vec3<f32>(0.028, 0.014, 0.016) * (0.85 + 0.30 * (1.0 - d_edge));
            }
        }
    } else if (py >= 174 && py <= 250) {
        // =====================================================================
        // Lower UV Region (y in [176..248]): AudioControl "THE EPICENTER" Badge
        // =====================================================================
        let epi_on = u_w7.status_a.x;
        let epi_gain = clamp(u_w7.status_a.y, 0.0, 1.0);
        let sub_pulse = clamp(u_w7.stage_ta.w, 0.0, 1.0);
        let badge_pulse = 0.40 + 2.45 * sub_pulse * (0.55 + 0.45 * epi_on) + 0.35 * epi_gain;

        // Smoked-ruby recessed acrylic diffuser backing
        let ux = (f32(px) - 512.0) / 480.0;
        let uy = (f32(py) - 212.0) / 36.0;
        let r_ell = length(vec2<f32>(ux * 0.85, uy));
        let bg_bloom = exp(-r_ell * r_ell * 1.45);
        col = vec3<f32>(0.035, 0.005, 0.007) + vec3<f32>(0.36, 0.025, 0.030) * bg_bloom * badge_pulse * 0.52;

        // Crimson outer glowing bezel frame
        if (px >= 32 && px <= 992 && py >= 178 && py <= 246) {
            if (px <= 39 || px >= 985 || py <= 183 || py >= 241) {
                col += vec3<f32>(0.98, 0.08, 0.10) * badge_pulse * 0.82;
            }
        }

        // Iconic concentric seismic bass-restoration wave arcs on left & right of logo
        let lx_arc = length(vec2<f32>(f32(px) - 86.0, f32(py) - 212.0));
        let rx_arc = length(vec2<f32>(f32(px) - 938.0, f32(py) - 212.0));
        if (abs(lx_arc - 12.0) < 2.2 || abs(lx_arc - 22.0) < 2.2 || abs(lx_arc - 32.0) < 2.0) {
            col += vec3<f32>(1.04, 0.10, 0.12) * badge_pulse * 0.90;
        }
        if (abs(rx_arc - 12.0) < 2.2 || abs(rx_arc - 22.0) < 2.2 || abs(rx_arc - 32.0) < 2.0) {
            col += vec3<f32>(1.04, 0.10, 0.12) * badge_pulse * 0.90;
        }

        // Glowing dual seismic mountain-peak waveform underline cleanly below "THE EPICENTER"
        let peak_x = abs(ux);
        let wave_h = exp(-pow((peak_x - 0.18) * 6.0, 2.0)) * 5.0
            + exp(-pow(peak_x * 9.0, 2.0)) * 7.5 * sub_pulse;
        let wy = 236.5 - wave_h;
        if (px >= 120 && px <= 904 && abs(f32(py) - wy) < 2.0) {
            col += vec3<f32>(1.10, 0.14, 0.15) * badge_pulse * 0.92;
        }

        // Backlit crimson-scarlet "THE EPICENTER" logo text
        if (in_epicenter_text(px, py)) {
            col = vec3<f32>(1.12, 0.12, 0.14) * max(badge_pulse * 1.15, 0.72)
                + vec3<f32>(0.24, 0.08, 0.04) * sub_pulse;
        }
    }

    let safe_col = clamp(max(col, vec3<f32>(0.0)), vec3<f32>(0.0), vec3<f32>(4.0));
    let opt_col = apply_cohort_b_optics(safe_col, gid, textureDimensions(t_out), u_w7.tuning, true, 0);
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(opt_col, 1.0));
}
