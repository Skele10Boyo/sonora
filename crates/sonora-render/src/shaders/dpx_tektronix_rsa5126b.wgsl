// Tektronix RSA5126B Real-Time DPX RF Spectrum Analyzer (1280x512 Rgba16Float)
// Persistent 512x256 hit-count density grid with 0.91 exponential frame decay.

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
    params_a: vec4<f32>, // [center_shift, span_zoom, ref_dbm, peak_mode]
    params_b: vec4<f32>, // [time_sec, dsp_bypass, transient_env, hold_enabled]
    aux_a: vec4<f32>,    // [mkr_freq_norm, mkr_dbm, mkr_freq_mhz, frame_seq]
    aux_b: vec4<f32>,
    aux_c: vec4<f32>,
    label_a: vec4<u32>,  // MKR1 freq string (8 ASCII chars, 2 per u32)
    label_b: vec4<u32>,  // MKR1 dBm string
    label_c: vec4<u32>,  // REF / SPAN string,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w9: Wave09Uniform;
@group(1) @binding(2) var<storage, read_write> dpx_grid: array<f32>;   // 512 * 256 persistent density
@group(1) @binding(3) var<storage, read> trace_buf: array<vec4<f32>>;  // 512: [cur, max_hold, avg, burst]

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


const DPX_W: u32 = 512u;
const DPX_H: u32 = 256u;

fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 1000.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn safe_pos(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 1000.0) { return 0.0; }
    return max(x, 0.0);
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
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 47u: { return vec2<u32>(0x04020101u, 0x101008u); } // /
        case 58u: { return vec2<u32>(0x000C0C00u, 0x000C0Cu); } // :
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
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A0Au); } // V
        case 87u: { return vec2<u32>(0x15111111u, 0x0A1B15u); } // W
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 98u: { return vec2<u32>(0x1E101010u, 0x1E1111u); } // b
        case 100u: { return vec2<u32>(0x0F010101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x12141010u, 0x121418u); } // k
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

fn draw_text_4(px: f32, py: f32, ox: f32, oy: f32, sc: f32, c0: u32, c1: u32, c2: u32, c3: u32) -> f32 {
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

// Tektronix DPX Rainbow Persistence Palette (linear HDR tuned for ACES + sRGB)
// 0.0 -> void, rare -> deep cobalt -> cyan -> emerald -> yellow -> blazing crimson core
fn dpx_rainbow(density: f32) -> vec3<f32> {
    let d = clamp(density, 0.0, 1.0);
    if (d <= 0.008) { return vec3<f32>(0.0, 0.0, 0.0); }
    let c_void = vec3<f32>(0.008, 0.014, 0.036);
    let c_cobalt = vec3<f32>(0.030, 0.110, 0.860);
    let c_cyan = vec3<f32>(0.025, 0.780, 0.980);
    let c_emerald = vec3<f32>(0.045, 0.940, 0.360);
    let c_yellow = vec3<f32>(0.980, 0.820, 0.035);
    let c_crimson = vec3<f32>(1.050, 0.018, 0.015);
    let c_hot = vec3<f32>(1.320, 0.032, 0.020);

    if (d < 0.16) { return mix(c_void, c_cobalt, d / 0.16); }
    if (d < 0.34) { return mix(c_cobalt, c_cyan, (d - 0.16) / 0.18); }
    if (d < 0.52) { return mix(c_cyan, c_emerald, (d - 0.34) / 0.18); }
    if (d < 0.68) { return mix(c_emerald, c_yellow, (d - 0.52) / 0.16); }
    if (d < 0.86) { return mix(c_yellow, c_crimson, (d - 0.68) / 0.18); }
    return mix(c_crimson, c_hot, (d - 0.86) / 0.14);
}

// Compute pass 1: update persistent 512x256 hit-count density grid (0.91 exponential decay)
@compute @workgroup_size(16, 16)
fn dpx_accumulate(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= DPX_W || gid.y >= DPX_H) { return; }
    let idx = gid.y * DPX_W + gid.x;
    let u = f32(gid.x) / f32(DPX_W - 1u);
    let y_amp = 1.0 - (f32(gid.y) / f32(DPX_H - 1u)); // 1.0 top (0 dBm), 0.0 bottom (-100 dBm)

    let center_shift = clamp(u_w9.params_a.x, -0.35, 0.35);
    let span_zoom = clamp(u_w9.params_a.y, 1.0, 3.0);
    let ref_offset = (u_w9.params_a.z) * 0.008;
    let src_u = clamp(0.5 + (u - 0.5) / span_zoom + center_shift, 0.0, 1.0);
    let bin_x = i32(round(src_u * 511.0));

    let s_tex = textureLoad(t_audio_data, vec2<i32>(bin_x, 0), 0);
    let mid_v = safe01(s_tex.b);
    let side_v = safe01(s_tex.a);
    let t_sec = u_w9.params_b.x;
    let tr = safe01(u_w9.params_b.z);

    // Live audio gate: at digital silence, zero carrier/noise-floor/burst injection and fast phosphor decay.
    let tr_env = safe01(u_audio.ballistics.x);
    let sig_e = max(max(mid_v, side_v), max(tr, tr_env));
    let sig_gate = smoothstep(0.002, 0.025, sig_e);
    let decay_k = mix(0.70, 0.91, sig_gate);
    var prev = safe_pos(dpx_grid[idx]) * decay_k;
    if (prev < 0.0005) { prev = 0.0; }

    // Core continuous carrier trace + sideband modulation
    let carrier = clamp(mid_v * 0.92 - ref_offset * sig_gate, 0.0, 0.95);
    let noise_floor = (0.040 * side_v + 0.018 * sin(u * 67.0 + t_sec * 17.0)) * sig_gate;

    // Transient-driven RF burst plumes gated strictly by live audio energy
    let hop_a = fract(sin(floor(t_sec * 3.8) * 19.31 + 1.7) * 43758.5453);
    let hop_b = fract(sin(floor(t_sec * 2.1 + 3.0) * 41.73 + 0.4) * 28471.3311);
    let d_hop_a = abs(u - (0.18 + hop_a * 0.64));
    let d_hop_b = abs(u - (0.12 + hop_b * 0.76));
    let burst_a = exp(-d_hop_a * d_hop_a * 1100.0) * (0.90 * max(tr, tr_env)) * sig_gate;
    let burst_b = exp(-d_hop_b * d_hop_b * 620.0) * (0.70 * max(tr, tr_env)) * sig_gate;

    let dist_carrier = abs(y_amp - carrier);
    let hit_carrier = exp(-dist_carrier * dist_carrier * 280.0) * 1.48 * smoothstep(0.002, 0.020, mid_v);
    let dist_side = abs(y_amp - clamp(carrier + side_v * 0.32, 0.0, 0.96));
    let hit_side = exp(-dist_side * dist_side * 150.0) * 0.48 * smoothstep(0.002, 0.020, side_v);
    let floor_band = exp(-pow(y_amp - noise_floor, 2.0) * 520.0) * 0.42 * sig_gate;

    let burst_top = clamp(max(carrier, max(burst_a, burst_b)), 0.0, 0.97);
    let hit_burst_a = exp(-pow(y_amp - burst_top, 2.0) * 290.0) * smoothstep(0.08, 0.45, burst_a) * 0.60;
    let hit_burst_plume = select(0.0, 0.24, y_amp <= burst_top && y_amp >= noise_floor) * smoothstep(0.18, 0.55, max(burst_a, burst_b));

    let boost = select(1.0, 1.18, u_w9.params_a.w > 0.5);
    let delta = 0.095 * (hit_carrier + hit_side + floor_band + hit_burst_a + hit_burst_plume) * boost * sig_gate;
    dpx_grid[idx] = clamp(prev + delta, 0.0, 1.25);
}

fn sample_dpx(u: f32, v: f32) -> f32 {
    let fx = clamp(u, 0.0, 1.0) * f32(DPX_W - 1u);
    let fy = clamp(v, 0.0, 1.0) * f32(DPX_H - 1u);
    let x0 = u32(floor(fx));
    let y0 = u32(floor(fy));
    let x1 = min(x0 + 1u, DPX_W - 1u);
    let y1 = min(y0 + 1u, DPX_H - 1u);
    let tx = fx - f32(x0);
    let ty = fy - f32(y0);
    let a = safe_pos(dpx_grid[y0 * DPX_W + x0]);
    let b = safe_pos(dpx_grid[y0 * DPX_W + x1]);
    let c = safe_pos(dpx_grid[y1 * DPX_W + x0]);
    let d = safe_pos(dpx_grid[y1 * DPX_W + x1]);
    return mix(mix(a, b, tx), mix(c, d, tx), ty);
}

// Compute pass 2: composite 1280x512 Tektronix RSA5126B AR instrument UI
@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let _fw = max(f32(dims.x), 1.0);
    let _fh = max(f32(dims.y), 1.0);
    let _u_sc = min(_fw / 1280.0, _fh / 512.0);
    let px = (f32(gid.x) + 0.5 - 0.5 * _fw) / _u_sc + 640.0;
    let py = (f32(gid.y) + 0.5 - 0.5 * _fh) / _u_sc + 256.0;
    if (px < 0.0 || px >= 1280.0 || py < 0.0 || py >= 512.0) {
        let _mg = select(1.0, 0.92, ((gid.x + (gid.y & 2u)) & 3u) == 0u || (gid.y & 3u) == 0u);
        textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(vec3<f32>(0.003, 0.006, 0.009) * _mg, 1.0));
        return;
    }

    // Plot window inside 1280x512
    let p_x0 = 76.0;
    let p_x1 = 1236.0;
    let p_y0 = 60.0;
    let p_y1 = 446.0;
    let p_w = p_x1 - p_x0;
    let p_h = p_y1 - p_y0;

    let bg = vec3<f32>(0.012, 0.016, 0.025);
    let chrome_bar = vec3<f32>(0.024, 0.036, 0.056);
    let cyan = vec3<f32>(0.18, 0.86, 1.00);
    let yellow = vec3<f32>(1.00, 0.90, 0.16);
    let ink = vec3<f32>(0.84, 0.90, 0.96);
    let grid_c = vec3<f32>(0.09, 0.15, 0.22);

    var col = bg;

    // Header & footer telemetry bars
    if (py < p_y0 || py >= p_y1) {
        col = chrome_bar;
    }
    if (abs(py - p_y0) < 1.5 || abs(py - p_y1) < 1.5) {
        col = cyan * 0.65;
    }

    // Header legends: "TEK" / "RSA5126B" / "DPX" / "LIVE" + "MKR1" packed readouts
    var hdr = 0.0;
    hdr = max(hdr, draw_text_4(px, py, 24.0, 22.0, 2.2, 84u, 69u, 75u, 32u));  // TEK
    hdr = max(hdr, draw_text_4(px, py, 82.0, 22.0, 2.2, 68u, 80u, 88u, 32u));  // DPX
    hdr = max(hdr, draw_text_4(px, py, 148.0, 22.0, 2.2, 76u, 73u, 86u, 69u)); // LIVE
    hdr = max(hdr, draw_text_4(px, py, 214.0, 22.0, 2.2, 82u, 70u, 32u, 32u)); // RF
    col = mix(col, cyan * 1.15, hdr);

    let mkr_lbl = draw_text_4(px, py, 640.0, 22.0, 2.2, 77u, 75u, 82u, 49u); // MKR1
    col = mix(col, yellow * 1.15, mkr_lbl);
    let mkr_f = draw_packed8(px, py, 712.0, 22.0, 2.2, u_w9.label_a);
    let mkr_d = draw_packed8(px, py, 848.0, 22.0, 2.2, u_w9.label_b);
    col = mix(col, vec3<f32>(1.05, 0.96, 0.42), max(mkr_f, mkr_d));

    // Top-right REF & RBW readouts
    let ref_lbl = draw_text_4(px, py, 1020.0, 22.0, 2.2, 82u, 69u, 70u, 58u); // REF:
    let ref_val = draw_packed8(px, py, 1084.0, 22.0, 2.2, u_w9.label_c);
    col = mix(col, ink, max(ref_lbl, ref_val));

    // Footer status labels
    let f_rbw = draw_text_4(px, py, 28.0, 470.0, 2.2, 82u, 66u, 87u, 58u); // RBW:
    let f_10k = draw_text_4(px, py, 92.0, 470.0, 2.2, 49u, 48u, 107u, 72u); // 10kH
    let f_hz = draw_char(px, py, 145.0, 470.0, 2.2, 122u); // z
    col = mix(col, ink * 0.9, max(f_rbw, max(f_10k, f_hz)));

    let f_dpx = draw_text_4(px, py, 260.0, 470.0, 2.2, 68u, 69u, 67u, 58u); // DEC:
    let f_91 = draw_text_4(px, py, 322.0, 470.0, 2.2, 48u, 46u, 57u, 49u);  // 0.91
    col = mix(col, cyan, max(f_dpx, f_91));

    let f_span = draw_text_4(px, py, 1010.0, 470.0, 2.2, 83u, 80u, 65u, 78u); // SPAN
    let f_ghz = draw_text_4(px, py, 1118.0, 470.0, 2.2, 50u, 54u, 71u, 72u);  // 26GH
    col = mix(col, ink, max(f_span, f_ghz));

    // Main DPX Plot Area
    if (px >= p_x0 && px < p_x1 && py >= p_y0 && py < p_y1) {
        let u = (px - p_x0) / p_w;
        let v = (py - p_y0) / p_h;
        let y_amp = 1.0 - v;

        col = vec3<f32>(0.008, 0.012, 0.024);

        // Etched 10x10 dBm / Hz graticule
        let gx = abs(fract(u * 10.0) - 0.5);
        let gy = abs(fract(v * 10.0) - 0.5);
        let on_line = (gx > 0.486) || (gy > 0.480);
        if (on_line) {
            col += grid_c;
        }
        // Dashed center reticle
        if (abs(u - 0.5) < 0.0014 || abs(v - 0.5) < 0.0024) {
            col += vec3<f32>(0.10, 0.22, 0.30);
        }

        // Bilinear DPX Rainbow persistence bitmap
        let dens = clamp(sample_dpx(u, v) * 1.05, 0.0, 1.0);
        let mapped = dpx_rainbow(dens);
        col = mix(col, mapped * 1.08, smoothstep(0.01, 0.08, dens));

        // Live spectrum trace (subtle so crimson persistence shines through) & crisp yellow Max-Hold
        let ti = i32(clamp(round(u * 511.0), 0.0, 511.0));
        let trc = trace_buf[ti];
        let max_y = safe01(trc.y);
        let cur_y = safe01(trc.x);
        let hold_on = u_w9.params_b.w > 0.5;

        let d_cur = abs(y_amp - cur_y);
        if (d_cur < 0.0038) {
            col = mix(col, vec3<f32>(0.90, 0.98, 1.12), smoothstep(0.0038, 0.0010, d_cur) * 0.38);
        }
        if (hold_on) {
            let d_max = abs(y_amp - max_y);
            if (d_max < 0.0068) {
                col = mix(col, yellow * 1.18, smoothstep(0.0068, 0.0015, d_max));
            }
        }

        // Diamond Marker MKR1 at live peak
        let m_u = clamp(u_w9.aux_a.x, 0.02, 0.98);
        let m_y = clamp((u_w9.aux_a.y + 100.0) / 100.0, 0.08, 0.96);
        let dx_m = abs(px - (p_x0 + m_u * p_w));
        let dy_m = abs(py - (p_y1 - m_y * p_h));
        let dm = dx_m + dy_m;
        if (dm < 11.0 && dm > 6.5) {
            col = yellow * 1.35;
        }
        if (dm <= 3.0) {
            col = vec3<f32>(1.25, 1.20, 0.95);
        }
    }

    // Left vertical dBm scale ticks
    if (px < p_x0 && py >= p_y0 - 4.0 && py <= p_y1 + 4.0) {
        let div_f = (py - p_y0) / (p_h / 5.0);
        let idx = i32(round(div_f));
        let off = py - (p_y0 + f32(idx) * (p_h / 5.0));
        if (idx >= 0 && idx <= 5 && abs(off) < 10.0) {
            let oy = clamp(p_y0 + f32(idx) * (p_h / 5.0) - 6.0, p_y0 + 10.0, p_y1 - 24.0);
            var ch0 = 48u;
            var ch1 = 32u;
            var ch2 = 32u;
            switch (idx) {
                case 0: { ch0 = 32u; ch1 = 48u; ch2 = 32u; }   //  0
                case 1: { ch0 = 45u; ch1 = 50u; ch2 = 48u; }   // -20
                case 2: { ch0 = 45u; ch1 = 52u; ch2 = 48u; }   // -40
                case 3: { ch0 = 45u; ch1 = 54u; ch2 = 48u; }   // -60
                case 4: { ch0 = 45u; ch1 = 56u; ch2 = 48u; }   // -80
                default: { ch0 = 45u; ch1 = 57u; ch2 = 57u; }  // -99
            }
            let d_lbl = draw_text_4(px, py, 20.0, oy, 2.0, ch0, ch1, ch2, 32u);
            col = mix(col, ink * 0.85, d_lbl);
        }
    }

    // Outer frame border
    if (px < 2.0 || px >= f32(dims.x) - 2.0 || py < 2.0 || py >= f32(dims.y) - 2.0) {
        col = vec3<f32>(0.16, 0.24, 0.34);
    }

    col = apply_cohort_b_optics(col, gid, dims, u_w9.tuning, true, 0);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
