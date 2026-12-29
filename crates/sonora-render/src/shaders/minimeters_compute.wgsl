struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct MiniMetersUniform {
    loudness: vec4<f32>,      // [short_term_lufs, integrated_lufs, lra_lu, true_peak_dbfs]
    misc: vec4<f32>,          // [phase_corr, centroid_norm, wave_head_idx, dsp_bypass]
    text_st: vec4<u32>,       // 4 ascii codes in .xyzw + 2 in .x of ext (max 6 chars padded)
    text_int: vec4<u32>,
    text_lra: vec4<u32>,
    text_tp: vec4<u32>,
    text_ext: vec4<u32>,      // [st_tail, int_tail, lra_tail, tp_tail]
    tuning: vec4<f32>,        // [rta_tilt_db, peak_hold_sec, trace_gain, 0.0]
};

const BEZEL_SAFE_INSET_PX: f32 = 24.0;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn emit_incandescent(base_chroma: vec3<f32>, drive: f32, core_w: f32, core_ctrl: f32) -> vec3<f32> {
    let desat = clamp(core_ctrl * drive * core_w, 0.0, 0.48);
    let hot_white = vec3<f32>(1.00, 0.98, 0.95);
    return mix(base_chroma, hot_white * max(base_chroma.r, max(base_chroma.g, base_chroma.b)), desat);
}

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_mm: MiniMetersUniform;
@group(1) @binding(2) var<storage, read> lissajous_grid: array<f32>; // 128x128
@group(1) @binding(3) var<storage, read> wave_ring: array<vec4<f32>>;  // 392 cols: [peak_l, rms, peak_r, centroid_norm]
@group(1) @binding(4) var<storage, read> rta_data: array<vec2<f32>>;   // 60 bands: [level_01, peak_01]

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
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 47u: { return vec2<u32>(0x04020101u, 0x101008u); } // /
        case 65u: { return vec2<u32>(0x1F110A04u, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15191111u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A0Au); } // V
        case 87u: { return vec2<u32>(0x15111111u, 0x0A1B15u); } // W
        case 107u: { return vec2<u32>(0x12141010u, 0x121418u); } // k
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn sample_glyph_px(code: u32, col: i32, row: i32) -> f32 {
    if (col < 0 || col > 4 || row < 0 || row > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let byte = select((bits.y >> (u32(row - 4) * 8u)) & 0xFFu, (bits.x >> (u32(row) * 8u)) & 0xFFu, row < 4);
    return select(0.0, 1.0, ((byte >> u32(4 - col)) & 1u) == 1u);
}

fn draw_num6(px: f32, py: f32, ox: f32, oy: f32, scale: f32, base4: vec4<u32>, tail2: u32) -> f32 {
    let pitch = 6.0 * scale;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * scale) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 6) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * scale) { return 0.0; }
    var code = 32u;
    if (ci < 4) { code = base4[ci]; }
    else if (ci == 4) { code = tail2 & 0xFFFFu; }
    else { code = (tail2 >> 16u) & 0xFFFFu; }
    return sample_glyph_px(code, i32(floor(cx / scale)), i32(floor(ly / scale)));
}

fn draw_label4(px: f32, py: f32, ox: f32, oy: f32, scale: f32, c0: u32, c1: u32, c2: u32, c3: u32) -> f32 {
    let pitch = 6.0 * scale;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * scale) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 4) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * scale) { return 0.0; }
    var code = c0;
    if (ci == 1) { code = c1; }
    else if (ci == 2) { code = c2; }
    else if (ci == 3) { code = c3; }
    return sample_glyph_px(code, i32(floor(cx / scale)), i32(floor(ly / scale)));
}

fn centroid_palette(c_norm: f32) -> vec3<f32> {
    let bass = vec3<f32>(0.14, 0.72, 1.00);
    let mid = vec3<f32>(0.21, 0.96, 0.78);
    let high = vec3<f32>(1.00, 0.42, 0.19);
    if (c_norm < 0.5) {
        return mix(bass, mid, c_norm * 2.0);
    }
    return mix(mid, high, (c_norm - 0.5) * 2.0);
}

fn sample_lissajous(u: f32, v: f32) -> f32 {
    let fx = clamp(u, 0.0, 1.0) * 127.0;
    let fy = clamp(v, 0.0, 1.0) * 127.0;
    let x0 = i32(floor(fx));
    let y0 = i32(floor(fy));
    let x1 = min(x0 + 1, 127);
    let y1 = min(y0 + 1, 127);
    let tx = fx - f32(x0);
    let ty = fy - f32(y0);
    let a = lissajous_grid[y0 * 128 + x0];
    let b = lissajous_grid[y0 * 128 + x1];
    let c = lissajous_grid[y1 * 128 + x0];
    let d = lissajous_grid[y1 * 128 + x1];
    return mix(mix(a, b, tx), mix(c, d, tx), ty);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1536.0, _fh / 384.0);
    let px = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 768.0;
    let py = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 192.0;
    if (px < 0.0 || px >= 1536.0 || py < 0.0 || py >= 384.0) {
        let _mg = select(1.0, 0.92, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.003, 0.006, 0.009) * _mg, 1.0));
        return;
    }
    let bg = vec3<f32>(0.012, 0.015, 0.020);
    let panel_bg = vec3<f32>(0.020, 0.025, 0.032);
    let border_c = vec3<f32>(0.10, 0.14, 0.18);
    let cyan = vec3<f32>(0.212, 0.961, 0.784);
    let coral = vec3<f32>(1.000, 0.298, 0.149);
    let ink = vec3<f32>(0.78, 0.85, 0.92);
    let grid_tint = vec3<f32>(0.55, 0.88, 0.82);
    let t_gain = clamp(safe_fin(u_mm.tuning.z), 0.40, 2.00);
    let core_ctrl = clamp(0.28 + 0.18 * (t_gain - 0.40), 0.22, 0.62);

    var col = bg;

    // 4 crisp horizontal mastering modules inside 1536x384 with BEZEL_SAFE_INSET_PX = 24
    // M1: [24..348]  M2: [360..752]  M3: [764..1196]  M4: [1208..1512]
    let in_y = py >= BEZEL_SAFE_INSET_PX && py < f32(dims.y) - BEZEL_SAFE_INSET_PX;

    // ------------------------------------------------------------------------
    // Module 1: 45-deg M/S Lissajous Stereometer + Phase Correlation Bar
    // ------------------------------------------------------------------------
    if (in_y && px >= BEZEL_SAFE_INSET_PX && px < 348.0) {
        col = panel_bg;
        if (px < BEZEL_SAFE_INSET_PX + 2.0 || px >= 346.0 || py < BEZEL_SAFE_INSET_PX + 2.0 || py >= 358.0) { col = border_c; }
        let lbl = draw_label4(px, py, 34.0, 32.0, 2.0, 77u, 47u, 83u, 32u); // "M/S "
        col = mix(col, ink * 0.95, lbl);

        // Centered 244x244 square scope region
        let cx = 186.0;
        let cy = 184.0;
        let hs = 118.0;
        let lx = (px - cx) / hs;
        let ly = (cy - py) / hs;
        if (abs(lx) <= 1.0 && abs(ly) <= 1.0) {
            let gu = lx * 0.5 + 0.5;
            let gv = 0.5 - ly * 0.5;
            let density = clamp(safe_fin(sample_lissajous(gu, gv)), 0.0, 2.5);
            // Signal-excited etched-glass graticule: 6% resting -> 26% active
            let grid_e = mix(0.06, 0.26, clamp(density * 1.15, 0.0, 1.0));
            let dm = abs(lx) + abs(ly);
            if (abs(dm - 1.0) < 0.018 || abs(lx) < 0.010 || abs(ly) < 0.010) {
                col += grid_tint * grid_e;
            }
            if (abs(lx - ly) < 0.010 || abs(lx + ly) < 0.010) {
                col += grid_tint * (grid_e * 0.65);
            }
            let tint = mix(cyan, vec3<f32>(0.42, 0.92, 1.0), clamp(abs(lx) * 0.9, 0.0, 1.0));
            let emit_c = emit_incandescent(tint, clamp(density, 0.0, 1.0), smoothstep(0.35, 1.05, density), core_ctrl);
            col += emit_c * density * 2.10;
        }

        // Bottom horizontal -1 .. 0 .. +1 Phase Correlation bar
        if (px >= 40.0 && px <= 332.0 && py >= 322.0 && py <= 344.0) {
            col = vec3<f32>(0.010, 0.014, 0.018);
            let pc = clamp(safe_fin(u_mm.misc.x), -1.0, 1.0);
            let u_p = (px - 40.0) / 292.0 * 2.0 - 1.0;
            if (abs(u_p) < 0.012) { col = ink * 0.45; }
            let bar_hit = (pc >= 0.0 && u_p >= 0.0 && u_p <= pc) || (pc < 0.0 && u_p <= 0.0 && u_p >= pc);
            if (bar_hit && py >= 326.0 && py <= 340.0) {
                let pc_c = select(coral * 1.55, select(vec3<f32>(1.0, 0.72, 0.16) * 1.35, cyan * 1.55, pc > 0.35), pc >= 0.0);
                col = emit_incandescent(pc_c, abs(pc), 0.75, core_ctrl * 0.7);
            }
            if (px < 42.0 || px > 330.0 || py < 324.0 || py > 342.0) { col = border_c; }
        }
    }

    // ------------------------------------------------------------------------
    // Module 2: Spectral-Centroid-Tinted 60fps Scrolling Stereo Waveform
    // ------------------------------------------------------------------------
    if (in_y && px >= 360.0 && px < 752.0) {
        col = panel_bg;
        if (px < 362.0 || px >= 750.0 || py < BEZEL_SAFE_INSET_PX + 2.0 || py >= 358.0) { col = border_c; }
        let lbl = draw_label4(px, py, 372.0, 32.0, 2.0, 87u, 65u, 86u, 69u); // "WAVE"
        col = mix(col, ink * 0.95, lbl);

        let wy0 = 60.0;
        let wy1 = 342.0;
        if (py >= wy0 && py <= wy1) {
            let cy = 0.5 * (wy0 + wy1);
            let hh = 0.5 * (wy1 - wy0);
            let ny = (py - cy) / hh; // -1 top (L), +1 bottom (R)
            let x_col = i32(clamp(px - 360.0, 0.0, 391.0));
            let head = i32(clamp(safe_fin(u_mm.misc.z), 0.0, 391.0));
            let ring_idx = (head + 1 + x_col) % 392;
            let w_frame = wave_ring[ring_idx];
            let peak_l = clamp(safe_fin(w_frame.x), 0.0, 0.84);
            let rms_v = clamp(safe_fin(w_frame.y), 0.0, 0.80);
            let peak_r = clamp(safe_fin(w_frame.z), 0.0, 0.84);
            let w_col = centroid_palette(clamp(safe_fin(w_frame.w), 0.0, 1.0));

            let grid_e = mix(0.06, 0.25, clamp(max(peak_l, peak_r), 0.0, 1.0));
            if (abs(ny) < 0.008 || abs(abs(ny) - 0.5) < 0.005) {
                col += grid_tint * grid_e;
            }
            if (ny < 0.0 && -ny <= peak_l) {
                let core = smoothstep(peak_l, peak_l * 0.25, -ny);
                let c_w = emit_incandescent(w_col, peak_l, core, core_ctrl);
                col += c_w * (0.48 + 0.95 * core);
                if (-ny <= rms_v) { col += vec3<f32>(0.22, 0.30, 0.32); }
            }
            if (ny >= 0.0 && ny <= peak_r) {
                let core = smoothstep(peak_r, peak_r * 0.25, ny);
                let c_w = emit_incandescent(w_col, peak_r, core, core_ctrl);
                col += c_w * (0.48 + 0.95 * core);
                if (ny <= rms_v) { col += vec3<f32>(0.22, 0.30, 0.32); }
            }
        }
    }

    // ------------------------------------------------------------------------
    // Module 3: Pink-Tilted 1/6-Oct Mastering RTA + Peak-Hold Line (<= 0.84 headroom)
    // ------------------------------------------------------------------------
    if (in_y && px >= 764.0 && px < 1196.0) {
        col = panel_bg;
        if (px < 766.0 || px >= 1194.0 || py < BEZEL_SAFE_INSET_PX + 2.0 || py >= 358.0) { col = border_c; }
        let lbl = draw_label4(px, py, 776.0, 32.0, 2.0, 82u, 84u, 65u, 43u); // "RTA+"
        col = mix(col, ink * 0.95, lbl);

        let rx0 = 782.0;
        let rw = 396.0;
        let ry0 = 60.0;
        let ry1 = 336.0;
        if (px >= rx0 && px < rx0 + rw && py >= ry0 && py <= ry1) {
            let ux = (px - rx0) / rw;
            let uy = (ry1 - py) / (ry1 - ry0); // 0 bottom -> 1 top

            let bf = clamp(ux * 59.0, 0.0, 59.0);
            let b0 = i32(floor(bf));
            let b1 = min(b0 + 1, 59);
            let t = bf - f32(b0);
            let cur = clamp(safe_fin(mix(rta_data[b0].x, rta_data[b1].x, t)), 0.0, 1.0) * 0.84;
            let pk = clamp(safe_fin(mix(rta_data[b0].y, rta_data[b1].y, t)), 0.0, 1.0) * 0.84;

            // Etched-glass graticule resting at 6% and brightening locally to 26% near energy
            let gy_f = fract(uy * 6.0);
            let gx_f = fract(ux * 6.0);
            if (gy_f < 0.025 || gx_f < 0.015) {
                let near_e = exp(-abs(uy - cur) * 6.5) * cur;
                col += grid_tint * mix(0.06, 0.26, clamp(near_e * 1.4, 0.0, 1.0));
            }

            if (uy <= cur) {
                let fill_c = mix(vec3<f32>(0.08, 0.42, 0.48), cyan, uy * 0.85 + 0.15);
                let fill_hi = emit_incandescent(fill_c, cur, uy / max(cur, 0.02), core_ctrl);
                col += fill_hi * (0.42 + 0.55 * (uy / max(cur, 0.02)));
            }
            if (abs(uy - cur) < 0.014) {
                col = emit_incandescent(cyan * 1.95, cur, 0.85, core_ctrl);
            }
            if (abs(uy - pk) < 0.011) {
                let pk_c = mix(vec3<f32>(0.95, 0.98, 1.0), coral, smoothstep(0.55, 0.80, pk)) * 1.85;
                col = emit_incandescent(pk_c, pk, 0.80, core_ctrl * 0.7);
            }
        }
    }

    // ------------------------------------------------------------------------
    // Module 4: BS.1770-4 ST / INT / LRA / TP Columns in tabular-nums
    // ------------------------------------------------------------------------
    if (in_y && px >= 1208.0 && px < f32(dims.x) - BEZEL_SAFE_INSET_PX) {
        col = panel_bg;
        if (px < 1210.0 || px >= f32(dims.x) - BEZEL_SAFE_INSET_PX - 2.0 || py < BEZEL_SAFE_INSET_PX + 2.0 || py >= 358.0) { col = border_c; }
        let lbl = draw_label4(px, py, 1220.0, 32.0, 2.0, 76u, 85u, 70u, 83u); // "LUFS"
        col = mix(col, ink * 0.95, lbl);

        let st_n = clamp((safe_fin(u_mm.loudness.x) + 36.0) / 36.0, 0.0, 1.0) * 0.84;
        let int_n = clamp((safe_fin(u_mm.loudness.y) + 36.0) / 36.0, 0.0, 1.0) * 0.84;
        let lra_n = clamp(safe_fin(u_mm.loudness.z) / 20.0, 0.0, 1.0) * 0.84;
        let tp_n = clamp((safe_fin(u_mm.loudness.w) + 36.0) / 36.0, 0.0, 1.0) * 0.84;

        let by0 = 60.0;
        let by1 = 282.0;
        let col_w = 65.0;
        let start_x = 1222.0;

        // Horizontal -14 LUFS target line & -1 dBTP warning line across columns
        let target14_y = by1 - ((22.0 / 36.0) * 0.84 * (by1 - by0));
        let warn_tp_y = by1 - ((35.0 / 36.0) * 0.84 * (by1 - by0));
        if (px >= start_x - 4.0 && px <= start_x + 4.0 * col_w + 16.0) {
            if (abs(py - target14_y) < 1.0) { col += cyan * 0.25; }
            if (abs(py - warn_tp_y) < 1.0) { col += coral * 0.45; }
        }

        for (var ci = 0; ci < 4; ci = ci + 1) {
            let x0 = start_x + f32(ci) * (col_w + 5.0);
            let x1 = x0 + col_w - 8.0;
            var val_n = st_n;
            var bar_c = cyan * 1.45;
            if (ci == 1) { val_n = int_n; bar_c = vec3<f32>(0.28, 0.88, 1.0) * 1.40; }
            else if (ci == 2) { val_n = lra_n; bar_c = vec3<f32>(0.96, 0.72, 0.20) * 1.35; }
            else if (ci == 3) { val_n = tp_n; bar_c = select(cyan * 1.35, coral * 1.85, safe_fin(u_mm.loudness.w) > -1.0); }

            // Vertical segmented bargraph
            if (px >= x0 && px <= x1 && py >= by0 && py <= by1) {
                col = vec3<f32>(0.012, 0.016, 0.022);
                let uy = (by1 - py) / (by1 - by0);
                let seg_y = fract(uy * 24.0);
                if (seg_y > 0.16 && seg_y < 0.88 && uy <= val_n) {
                    let bc = select(bar_c, coral * 1.95, ci == 3 && uy > 0.79);
                    let core_w = 1.0 - abs(seg_y - 0.52) / 0.36;
                    col = emit_incandescent(bc, val_n, core_w, core_ctrl * 0.75);
                }
            }

            // Column short title + crisp tabular-nums numeric value below bar
            if (ci == 0) {
                let tl = draw_label4(px, py, x0 + 16.0, 294.0, 2.0, 83u, 84u, 32u, 32u); // ST
                let tv = draw_num6(px, py, x0 - 4.0, 320.0, 1.7, u_mm.text_st, u_mm.text_ext.x);
                col = mix(col, ink, tl * 0.9 + tv);
            } else if (ci == 1) {
                let tl = draw_label4(px, py, x0 + 10.0, 294.0, 2.0, 73u, 78u, 84u, 32u); // INT
                let tv = draw_num6(px, py, x0 - 4.0, 320.0, 1.7, u_mm.text_int, u_mm.text_ext.y);
                col = mix(col, ink, tl * 0.9 + tv);
            } else if (ci == 2) {
                let tl = draw_label4(px, py, x0 + 10.0, 294.0, 2.0, 76u, 82u, 65u, 32u); // LRA
                let tv = draw_num6(px, py, x0 - 4.0, 320.0, 1.7, u_mm.text_lra, u_mm.text_ext.z);
                col = mix(col, ink, tl * 0.9 + tv);
            } else {
                let tl = draw_label4(px, py, x0 + 16.0, 294.0, 2.0, 84u, 80u, 32u, 32u); // TP
                let tv = draw_num6(px, py, x0 - 4.0, 320.0, 1.7, u_mm.text_tp, u_mm.text_ext.w);
                col = mix(col, select(ink, coral * 1.45, safe_fin(u_mm.loudness.w) > -1.0), tl * 0.9 + tv);
            }
        }
    }

    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0));
}
