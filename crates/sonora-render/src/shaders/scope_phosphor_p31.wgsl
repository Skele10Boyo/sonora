// Phosphor Scope — Triggered Sample-Accurate Dual-Trace P31 Electron Beam + Lower 128-Band FFT
// + Switchable XY Stereo Lissajous Vector Mode (1024 x 768 Rgba16Float)
// Compiled with GROUP0_WGSL_HEADER prepended (uses sonora_pcm_lr & sonora_pcm_trigger_offset).

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const FFT_BANDS: u32 = 128u;
const PERSIST_SAMPLES: u32 = 256u;

struct ScopesWave13Uniform {
    params_a: vec4<f32>, // [time_div_scale, volts_div_gain, trig_level, xy_mode_flag]
    params_b: vec4<f32>, // [time_sec, trig_hold_flag, trig_offset_f, rms_avg]
    aux_a: vec4<f32>,    // [beam_dwell_scale, persist_fade, 0, 0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // time/div readout
    label_b: vec4<u32>,  // volts/div readout
    label_c: vec4<u32>,  // mode readout (YT+FFT / XY)
    label_d: vec4<u32>,  // trig status readout
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w13: ScopesWave13Uniform;
// [0..256): persistence ghost [prev_l, prev_r, 0, 0]
// [256..384): 128-band FFT [smooth, peak, raw, 0]
@group(1) @binding(2) var<storage, read> data_buf: array<vec4<f32>>;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn safe_s2(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, -2.0, 2.0);
}

fn capsule_dist(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let ab = b - a;
    let ap = p - a;
    let len2 = max(dot(ab, ab), 1.0e-5);
    let t = clamp(dot(ap, ab) / len2, 0.0, 1.0);
    return length(ap - ab * t);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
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
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0E1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); } // V
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 89u: { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); } // k
        case 109u: { return vec2<u32>(0x15150E00u, 0x111115u); } // m
        case 115u: { return vec2<u32>(0x0E100F00u, 0x1E0101u); } // s
        case 117u: { return vec2<u32>(0x11111100u, 0x0D1311u); } // u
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

fn draw_badge_bg(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, border_col: vec3<f32>, cur_col: vec3<f32>) -> vec3<f32> {
    if (px >= x0 && px <= x1 && py >= y0 && py <= y1) {
        let on_edge = abs(px - x0) < 1.1 || abs(px - x1) < 1.1 || abs(py - y0) < 1.1 || abs(py - y1) < 1.1;
        let plate = mix(cur_col * 0.25, vec3<f32>(0.006, 0.018, 0.010), 0.90);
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

    let time_scale = clamp(u_w13.params_a.x, 0.25, 2.5);
    let volts_gain = clamp(u_w13.params_a.y, 0.40, 2.4);
    let trig_lvl = clamp(u_w13.params_a.z, -0.80, 0.80);
    let xy_mode = u_w13.params_a.w > 0.5;

    // Authentic dark aluminized borosilicate P31 CRT glass base
    let c_norm = vec2<f32>((px - w * 0.5) / (w * 0.5), (py - h * 0.5) / (h * 0.5));
    let vig = clamp(1.0 - 0.36 * dot(c_norm, c_norm), 0.45, 1.0);
    var col = vec3<f32>(0.006, 0.020, 0.011) * vig;

    let p31_core = vec3<f32>(0.196, 1.000, 0.494);   // #32ff7e P31 emerald phosphor core
    let p31_hot = vec3<f32>(0.76, 1.00, 0.84);       // incandescent beam peak
    let p31_after = vec3<f32>(0.043, 0.431, 0.212);  // #0b6e36 persistence afterglow
    let p31_grid = vec3<f32>(0.08, 0.34, 0.18);

    // Safe CRT graticule bounds inside 24px bezel inset + header margin
    let gx0 = BEZEL_SAFE_INSET_PX + 10.0;
    let gx1 = w - BEZEL_SAFE_INSET_PX - 10.0;
    let gy0 = BEZEL_SAFE_INSET_PX + 42.0; // headroom for dark-framed telemetry bar
    let gy1 = h - BEZEL_SAFE_INSET_PX - 10.0;
    let gw = gx1 - gx0;
    let gh = gy1 - gy0;

    // Etched 10 x 8 graticule with central subdivision ticks
    if (px >= gx0 && px <= gx1 && py >= gy0 && py <= gy1) {
        let u_g = (px - gx0) / gw;
        let v_g = (py - gy0) / gh;
        let dx_line = abs(fract(u_g * 10.0 + 0.5) - 0.5) * (gw / 10.0);
        let dy_line = abs(fract(v_g * 8.0 + 0.5) - 0.5) * (gh / 8.0);
        let major = select(0.0, 0.55, dx_line < 0.85 || dy_line < 0.85);
        let border_g = select(0.0, 0.90, abs(px - gx0) < 1.2 || abs(px - gx1) < 1.2 || abs(py - gy0) < 1.2 || abs(py - gy1) < 1.2);
        let mid_x = abs(px - (gx0 + gw * 0.5));
        let mid_y = abs(py - (gy0 + gh * 0.5));
        let tick_x = select(0.0, 0.55, mid_y < 5.0 && abs(fract(u_g * 50.0 + 0.5) - 0.5) * (gw / 50.0) < 0.7);
        let tick_y = select(0.0, 0.55, mid_x < 5.0 && abs(fract(v_g * 40.0 + 0.5) - 0.5) * (gh / 40.0) < 0.7);
        col += p31_grid * max(max(major, border_g), max(tick_x, tick_y)) * 0.65;
    }

    let trig_off = i32(sonora_pcm_trigger_offset());

    if (xy_mode) {
        // XY Stereo Lissajous Vector Mode centered in graticule
        let c_xy = vec2<f32>(gx0 + gw * 0.5, gy0 + gh * 0.5);
        let rad_xy = min(gw, gh) * 0.41;
        let d_c = length(vec2<f32>(px, py) - c_xy);
        if (abs(d_c - rad_xy) < 1.0) {
            col += p31_grid * 0.85;
        }
        // Diagonal M/S axes
        let d_m = abs((px - c_xy.x) - (py - c_xy.y)) * 0.7071;
        let d_s = abs((px - c_xy.x) + (py - c_xy.y)) * 0.7071;
        if (d_c < rad_xy && (d_m < 0.8 || d_s < 0.8)) {
            col += p31_grid * 0.48;
        }

        let p_cur = vec2<f32>(px, py);
        var l_acc = 0.0;
        var a_acc = 0.0;
        for (var i = 0; i < 180; i = i + 1) {
            let s0 = sonora_pcm_lr(trig_off + i);
            let s1 = sonora_pcm_lr(trig_off + i + 1);
            // 45-deg classic stereo vectorscope rotation: X = (R - L)/sqrt(2), Y = (L + R)/sqrt(2)
            let p0 = c_xy + vec2<f32>((s0.y - s0.x) * 0.7071, -(s0.x + s0.y) * 0.7071) * (rad_xy * 0.78 * volts_gain);
            let p1 = c_xy + vec2<f32>((s1.y - s1.x) * 0.7071, -(s1.x + s1.y) * 0.7071) * (rad_xy * 0.78 * volts_gain);
            let d = capsule_dist(p_cur, p0, p1);
            let vel = max(length(p1 - p0) / 14.0, 0.28);
            let dwell = clamp(1.0 / vel, 0.55, 2.8);
            l_acc += exp(-d * d * 0.28) * dwell * 0.14;
            a_acc += exp(-d * 0.14) * 0.045;
        }
        col += p31_core * min(l_acc, 2.6) + p31_hot * max(l_acc - 1.2, 0.0) * 0.45 + p31_after * min(a_acc, 1.3);
    } else {
        // YT Dual-Trace Triggered Electron Beam (Upper 70%) + 128-Band P31 FFT (Lower 30%)
        let yt_bot = gy0 + gh * 0.70;
        let fft_top = yt_bot + 12.0;
        let fft_bot = gy1 - 4.0;
        let fft_h = max(fft_bot - fft_top, 1.0);

        if (px >= gx0 && px <= gx1 && abs(py - yt_bot) < 1.2) {
            col += p31_core * 0.55;
        }

        // Upper 70%: Sample-accurate rising-edge triggered dual-trace capsule SDF
        if (px >= gx0 && px <= gx1 && py >= gy0 && py <= yt_bot) {
            let yt_h = yt_bot - gy0;
            let ch1_cy = gy0 + yt_h * 0.34;
            let ch2_cy = gy0 + yt_h * 0.68;
            let amp_px = yt_h * 0.21 * 0.82 * volts_gain;

            // Trigger threshold hairline on CH1
            let trig_y = ch1_cy - trig_lvl * amp_px;
            if (abs(py - trig_y) < 0.85 && fract(px * 0.09) < 0.55) {
                col += vec3<f32>(0.68, 0.96, 0.42) * 0.36;
            }

            let u_x = (px - gx0) / gw;
            let visible_samples = clamp(256.0 / time_scale, 48.0, 256.0);
            let f_idx = u_x * (visible_samples - 1.0);
            let base_i = i32(floor(f_idx));
            let p_cur = vec2<f32>(px, py);

            var beam_l = 0.0;
            var beam_r = 0.0;
            var after_l = 0.0;
            var after_r = 0.0;

            // Integrate over local 5-segment neighborhood for crisp analytical capsule-SDF edges & dwell physics
            for (var k: i32 = -2; k <= 2; k = k + 1) {
                let si = base_i + k;
                if (si < 0 || si >= i32(visible_samples) - 1) { continue; }
                let x0 = gx0 + (f32(si) / (visible_samples - 1.0)) * gw;
                let x1 = gx0 + (f32(si + 1) / (visible_samples - 1.0)) * gw;
                let s0 = sonora_pcm_lr(trig_off + si);
                let s1 = sonora_pcm_lr(trig_off + si + 1);

                // Live CH1 L beam with physical inverse-velocity dwell luminance: L ~ 1 / max(|dy/dt|, v_min)
                let p0l = vec2<f32>(x0, ch1_cy - clamp(safe_s2(s0.x) * amp_px, -yt_h * 0.28, yt_h * 0.28));
                let p1l = vec2<f32>(x1, ch1_cy - clamp(safe_s2(s1.x) * amp_px, -yt_h * 0.28, yt_h * 0.28));
                let dl = capsule_dist(p_cur, p0l, p1l);
                let dydt_l = abs(p1l.y - p0l.y) / max(abs(x1 - x0), 1.0);
                let dwell_l = clamp(1.0 / max(dydt_l, 0.34), 0.55, 2.55);
                beam_l = max(beam_l, exp(-dl * dl * 0.34) * dwell_l);
                after_l = max(after_l, exp(-dl * 0.14) * 0.72);

                // Live CH2 R beam
                let p0r = vec2<f32>(x0, ch2_cy - clamp(safe_s2(s0.y) * amp_px, -yt_h * 0.28, yt_h * 0.28));
                let p1r = vec2<f32>(x1, ch2_cy - clamp(safe_s2(s1.y) * amp_px, -yt_h * 0.28, yt_h * 0.28));
                let dr = capsule_dist(p_cur, p0r, p1r);
                let dydt_r = abs(p1r.y - p0r.y) / max(abs(x1 - x0), 1.0);
                let dwell_r = clamp(1.0 / max(dydt_r, 0.34), 0.55, 2.55);
                beam_r = max(beam_r, exp(-dr * dr * 0.36) * dwell_r * 0.88);
                after_r = max(after_r, exp(-dr * 0.15) * 0.62);

                // Persistence phosphor afterglow ghost from CPU-decayed ring buffer
                let g0 = data_buf[u32(clamp(si, 0, i32(PERSIST_SAMPLES - 1u)))];
                let g1 = data_buf[u32(clamp(si + 1, 0, i32(PERSIST_SAMPLES - 1u)))];
                let gp0l = vec2<f32>(x0, ch1_cy - clamp(safe_s2(g0.x) * amp_px, -yt_h * 0.28, yt_h * 0.28));
                let gp1l = vec2<f32>(x1, ch1_cy - clamp(safe_s2(g1.x) * amp_px, -yt_h * 0.28, yt_h * 0.28));
                let dgl = capsule_dist(p_cur, gp0l, gp1l);
                after_l = max(after_l, exp(-dgl * dgl * 0.16) * 0.65);

                let gp0r = vec2<f32>(x0, ch2_cy - clamp(safe_s2(g0.y) * amp_px, -yt_h * 0.28, yt_h * 0.28));
                let gp1r = vec2<f32>(x1, ch2_cy - clamp(safe_s2(g1.y) * amp_px, -yt_h * 0.28, yt_h * 0.28));
                let dgr = capsule_dist(p_cur, gp0r, gp1r);
                after_r = max(after_r, exp(-dgr * dgr * 0.16) * 0.55);
            }

            col += p31_after * (after_l + after_r * 0.85)
                + p31_core * (beam_l * 1.15 + beam_r * 0.90)
                + p31_hot * (max(beam_l - 0.95, 0.0) * 0.62 + max(beam_r - 0.95, 0.0) * 0.40);
        }

        // Lower 30%: Crisp 128-band P31 green phosphor FFT spectrum trace (capped <= 0.82 height)
        if (px >= gx0 && px <= gx1 && py >= fft_top && py <= fft_bot) {
            let u_f = (px - gx0) / gw;
            let f_pos = u_f * f32(FFT_BANDS - 1u);
            let bi0 = u32(clamp(floor(f_pos), 0.0, f32(FFT_BANDS - 1u)));
            let bi1 = min(bi0 + 1u, FFT_BANDS - 1u);
            let frac = f_pos - floor(f_pos);

            let y_lv0 = fft_bot - safe01(data_buf[PERSIST_SAMPLES + bi0].x) * 0.82 * fft_h;
            let y_lv1 = fft_bot - safe01(data_buf[PERSIST_SAMPLES + bi1].x) * 0.82 * fft_h;
            let y_pk0 = fft_bot - safe01(data_buf[PERSIST_SAMPLES + bi0].y) * 0.82 * fft_h;
            let y_pk1 = fft_bot - safe01(data_buf[PERSIST_SAMPLES + bi1].y) * 0.82 * fft_h;

            let x_b0 = gx0 + (f32(bi0) / f32(FFT_BANDS - 1u)) * gw;
            let x_b1 = gx0 + (f32(bi1) / f32(FFT_BANDS - 1u)) * gw;
            let d_fft = capsule_dist(vec2<f32>(px, py), vec2<f32>(x_b0, y_lv0), vec2<f32>(x_b1, y_lv1));
            let d_pk = capsule_dist(vec2<f32>(px, py), vec2<f32>(x_b0, y_pk0), vec2<f32>(x_b1, y_pk1));
            let y_interp = mix(y_lv0, y_lv1, frac);

            if (py >= y_interp) {
                let fill_fade = clamp((py - y_interp) / max(fft_h * 0.65, 10.0), 0.0, 1.0);
                col += p31_after * (0.48 * (1.0 - 0.68 * fill_fade));
            }
            col += p31_core * (exp(-d_fft * d_fft * 0.45) * 1.45 + exp(-d_pk * d_pk * 0.65) * 0.55);
            col += p31_hot * exp(-d_fft * d_fft * 1.35) * 0.45;
        }
    }

    // Dark-framed top telemetry bar above graticule
    let bar_y0 = BEZEL_SAFE_INSET_PX + 6.0;
    let bar_y1 = bar_y0 + 28.0;
    col = draw_badge_bg(px, py, gx0, bar_y0, gx0 + 178.0, bar_y1, p31_core * 0.65, col);
    col = draw_badge_bg(px, py, gx0 + 190.0, bar_y0, gx0 + 368.0, bar_y1, p31_core * 0.65, col);
    col = draw_badge_bg(px, py, gx1 - 368.0, bar_y0, gx1 - 190.0, bar_y1, p31_core * 0.65, col);
    col = draw_badge_bg(px, py, gx1 - 178.0, bar_y0, gx1, bar_y1, vec3<f32>(0.96, 0.72, 0.22) * 0.70, col);

    var txt = 0.0;
    txt = max(txt, draw_packed8(px, py, gx0 + 14.0, bar_y0 + 7.0, 2.0, u_w13.label_a));       // TIME/DIV
    txt = max(txt, draw_packed8(px, py, gx0 + 204.0, bar_y0 + 7.0, 2.0, u_w13.label_b));      // VOLTS/DIV
    txt = max(txt, draw_packed8(px, py, gx1 - 354.0, bar_y0 + 7.0, 2.0, u_w13.label_c));      // YT+FFT / XY
    txt = max(txt, draw_packed8(px, py, gx1 - 164.0, bar_y0 + 7.0, 2.0, u_w13.label_d));      // TRIG status
    col = mix(col, p31_hot, txt * 0.95);

    let out_c = clamp(col, vec3<f32>(0.0), vec3<f32>(7.0));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(out_c, 1.0));
}
