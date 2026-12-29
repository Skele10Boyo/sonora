// Hooded Studio M/S Lissajous Vectorscope & 24-Band M/S Spectrum (1024x1024 Rgba16Float + 512x512 Ping-Pong Phosphor)

struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct Wave10Uniform {
    params_a: vec4<f32>, // [scope_gain, persist_decay (0.91 default), ms_mode_flag, hold_flag]
    params_b: vec4<f32>, // [time_sec, phase_corr_avg, momentary_lufs, bypass_flag]
    aux_a: vec4<f32>,    // [haas_az, side_ratio, transient, 0.0]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // correlation readout
    label_b: vec4<u32>,  // mode readout (M/S or XY)
    label_c: vec4<u32>,  // decay readout
    label_d: vec4<u32>,  // reserved,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w10: Wave10Uniform;
@group(1) @binding(2) var t_phosphor_prev: texture_2d<f32>;
@group(1) @binding(3) var t_phosphor_next: texture_storage_2d<rgba16float, write>;
@group(1) @binding(4) var<storage, read_write> phosphor_accum: array<atomic<u32>>; // 512x512 fixed-point hit grid
@group(1) @binding(5) var<storage, read> ms_rta_24: array<vec4<f32>>; // 24 bands: [mid, side, mid_pk, side_pk]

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


const PH_DIM: i32 = 512;
const FP_SCALE: f32 = 1024.0;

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
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 47u: { return vec2<u32>(0x04020101u, 0x101008u); } // /
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x151B1111u, 0x111111u); } // M
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Fu, 0x1E1101u); } // S
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 89u: { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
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

fn draw_label2(px: f32, py: f32, ox: f32, oy: f32, sc: f32, c0: u32, c1: u32) -> f32 {
    let pitch = 6.0 * sc;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < 0.0 || ly < 0.0 || ly >= 7.0 * sc) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= 2) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx >= 5.0 * sc) { return 0.0; }
    let code = select(c1, c0, ci == 0);
    return sample_glyph_px(code, i32(floor(cx / sc)), i32(floor(ly / sc)));
}

// Pass 1: decay previous 512x512 Rgba16Float phosphor texture into fixed-point accum grid
@compute @workgroup_size(16, 16)
fn vec_decay(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= u32(PH_DIM) || gid.y >= u32(PH_DIM)) { return; }
    let prev = textureLoad(t_phosphor_prev, vec2<i32>(gid.xy), 0).r;
    let decay = clamp(u_w10.params_a.y, 0.0, 0.96);
    var decayed = clamp(safe01(prev) * decay, 0.0, 4.0);
    if (decayed < 0.0005) { decayed = 0.0; }
    let idx = gid.y * u32(PH_DIM) + gid.x;
    atomicStore(&phosphor_accum[idx], u32(round(decayed * FP_SCALE)));
}

fn splat_dot(fx: f32, fy: f32, weight: f32) {
    let cx = i32(round(fx));
    let cy = i32(round(fy));
    for (var dy: i32 = -1; dy <= 1; dy = dy + 1) {
        for (var dx: i32 = -1; dx <= 1; dx = dx + 1) {
            let xx = cx + dx;
            let yy = cy + dy;
            if (xx >= 0 && xx < PH_DIM && yy >= 0 && yy < PH_DIM) {
                let d2 = f32(dx * dx + dy * dy);
                let g = exp(-d2 * 1.15) * weight;
                let inc = u32(round(clamp(g, 0.0, 0.40) * FP_SCALE));
                if (inc > 0u) {
                    let idx = u32(yy * PH_DIM + xx);
                    atomicAdd(&phosphor_accum[idx], inc);
                }
            }
        }
    }
}

// Pass 2: splat 512 stereo M/S-rotated (or X/Y) waveform trajectories into 512x512 phosphor accum grid
@compute @workgroup_size(64)
fn vec_splat(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= 512u) { return; }
    let gain = clamp(u_w10.params_a.x, 0.5, 2.5);
    let xy_mode = u_w10.params_a.z > 0.5;
    let i0 = i32(gid.x);
    let i1 = min(i0 + 1, 511);

    let s0 = textureLoad(t_audio_data, vec2<i32>(i0, 2), 0);
    let s1 = textureLoad(t_audio_data, vec2<i32>(i1, 2), 0);
    let l0 = clamp(s0.r, -2.0, 2.0);
    let r0 = clamp(s0.g, -2.0, 2.0);
    let l1 = clamp(s1.r, -2.0, 2.0);
    let r1 = clamp(s1.g, -2.0, 2.0);
    if (abs(l0) + abs(r0) + abs(l1) + abs(r1) <= 1.0e-5) { return; }

    // M/S rotation: x = (L - R) * 0.7071 (Side ±S), y = (L + R) * 0.7071 (Mid +M); or direct X/Y
    let x0 = select((l0 - r0) * 0.7071, l0, xy_mode) * gain;
    let y0 = select((l0 + r0) * 0.7071, r0, xy_mode) * gain;
    let x1 = select((l1 - r1) * 0.7071, l1, xy_mode) * gain;
    let y1 = select((l1 + r1) * 0.7071, r1, xy_mode) * gain;

    for (var k: i32 = 0; k < 8; k = k + 1) {
        let t = f32(k) * 0.125;
        let px = (mix(x0, x1, t) * 0.44 + 0.5) * f32(PH_DIM - 1);
        let py = (0.5 - mix(y0, y1, t) * 0.44) * f32(PH_DIM - 1);
        splat_dot(px, py, 0.075);
    }
}

// Pass 3: commit updated phosphor density into persistent 512x512 Rgba16Float ping-pong texture
@compute @workgroup_size(16, 16)
fn vec_commit(@builtin(global_invocation_id) gid: vec3<u32>) {
    if (gid.x >= u32(PH_DIM) || gid.y >= u32(PH_DIM)) { return; }
    let idx = gid.y * u32(PH_DIM) + gid.x;
    let raw = f32(atomicLoad(&phosphor_accum[idx])) / FP_SCALE;
    let density = clamp(raw, 0.0, 2.5);
    textureStore(t_phosphor_next, vec2<i32>(gid.xy), vec4<f32>(density, clamp(density * 0.85, 0.0, 1.0), 0.0, 1.0));
}

fn p31_luminance(density: f32) -> vec3<f32> {
    let d = clamp(density, 0.0, 1.4);
    let deep = vec3<f32>(0.02, 0.22, 0.16);
    let emerald = vec3<f32>(0.10, 0.96, 0.56);
    let cyan = vec3<f32>(0.24, 1.00, 0.88);
    let core = vec3<f32>(1.18, 1.28, 1.20);
    if (d < 0.25) { return mix(vec3<f32>(0.0), deep, d / 0.25); }
    if (d < 0.62) { return mix(deep, emerald, (d - 0.25) / 0.37); }
    if (d < 1.00) { return mix(emerald, cyan * 1.12, (d - 0.62) / 0.38); }
    return mix(cyan * 1.12, core, (d - 1.00) / 0.40);
}

// Pass 4: composite 1024x1024 Goniometer + Correlation Bar + 24-Band M/S RTA Strip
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
    let w = 1024.0;
    let h = 1024.0;

    let emerald = vec3<f32>(0.12, 0.94, 0.58);
    let cyan = vec3<f32>(0.22, 0.96, 0.88);
    let amber = vec3<f32>(1.00, 0.68, 0.18);
    let ruby = vec3<f32>(1.00, 0.22, 0.26);
    let ink = vec3<f32>(0.80, 0.92, 0.86);

    var col = vec3<f32>(0.008, 0.016, 0.014);

    // Top 80% [y: 0..816]: Square Polar +L / +R / M / ±S Diamond Graticule & P31 Phosphor Cloud
    let split_y = 816.0;
    if (py < split_y) {
        let cx = 512.0;
        let cy = 412.0;
        let r_max = 356.0;
        let rel = vec2<f32>(px - cx, py - cy);
        let rn = length(rel) / r_max;

        // Subtle CRT phosphor substrate vignette
        col = vec3<f32>(0.008, 0.020, 0.016) + vec3<f32>(0.006, 0.018, 0.014) * (1.0 - smoothstep(0.0, 1.05, rn));

        // Etched circular rings + diamond +L / +R / M / ±S axes
        if (abs(rn - 1.0) < 0.006 || abs(rn - 0.66) < 0.004 || abs(rn - 0.33) < 0.004) {
            col += vec3<f32>(0.09, 0.24, 0.18);
        }
        let d_diam = abs(abs(rel.x) + abs(rel.y) - r_max * 0.96);
        if (d_diam < 2.2) {
            col += vec3<f32>(0.11, 0.30, 0.22);
        }
        if ((abs(rel.x) < 1.3 || abs(rel.y) < 1.3) && rn <= 1.0) {
            col += vec3<f32>(0.08, 0.22, 0.16);
        }
        if ((abs(rel.x - rel.y) < 1.7 || abs(rel.x + rel.y) < 1.7) && rn <= 1.0) {
            col += vec3<f32>(0.11, 0.28, 0.20);
        }

        // Bilinear lookup into committed 512x512 P31 phosphor cloud
        let pu = clamp((rel.x / (r_max * 2.08)) + 0.5, 0.0, 1.0) * f32(PH_DIM - 1);
        let pv = clamp((rel.y / (r_max * 2.08)) + 0.5, 0.0, 1.0) * f32(PH_DIM - 1);
        let x0 = i32(floor(pu));
        let y0 = i32(floor(pv));
        let x1 = min(x0 + 1, PH_DIM - 1);
        let y1 = min(y0 + 1, PH_DIM - 1);
        let tx = pu - f32(x0);
        let ty = pv - f32(y0);
        let d00 = safe01(textureLoad(t_phosphor_prev, vec2<i32>(x0, y0), 0).r);
        let d10 = safe01(textureLoad(t_phosphor_prev, vec2<i32>(x1, y0), 0).r);
        let d01 = safe01(textureLoad(t_phosphor_prev, vec2<i32>(x0, y1), 0).r);
        let d11 = safe01(textureLoad(t_phosphor_prev, vec2<i32>(x1, y1), 0).r);
        let dens = mix(mix(d00, d10, tx), mix(d01, d11, tx), ty);
        col += p31_luminance(dens * 2.25);

        // Etched axis labels: M, +L, +R, -S, +S
        col = mix(col, cyan * 1.1, draw_label2(px, py, 500.0, 26.0, 3.0, 43u, 77u));   // +M
        col = mix(col, emerald * 1.1, draw_label2(px, py, 200.0, 134.0, 2.8, 43u, 76u));// +L
        col = mix(col, emerald * 1.1, draw_label2(px, py, 782.0, 134.0, 2.8, 43u, 82u));// +R
        col = mix(col, amber * 1.05, draw_label2(px, py, 86.0, 400.0, 2.8, 45u, 83u));  // -S
        col = mix(col, amber * 1.05, draw_label2(px, py, 898.0, 400.0, 2.8, 43u, 83u)); // +S

        // Top corner status tags
        col = mix(col, ink * 0.9, draw_packed8(px, py, 28.0, 24.0, 2.5, u_w10.label_b));
        col = mix(col, cyan * 0.95, draw_packed8(px, py, 824.0, 24.0, 2.5, u_w10.label_c));
    } else {
        // Bottom 20% [y: 816..1024]: Bipolar -1..0..+1 Phase Correlation Bar + 24-Band M/S RTA Strip
        col = vec3<f32>(0.012, 0.020, 0.018);
        if (py < 820.0) { col = emerald * 0.55; }

        // Bipolar Phase Correlation Bar [x: 92..932, y: 834..874]
        let cx_lo = 92.0;
        let cx_hi = 932.0;
        let corr = clamp(u_w10.params_b.y, -1.0, 1.0);
        col = mix(col, ruby, draw_label2(px, py, 32.0, 844.0, 2.4, 45u, 49u));   // -1
        col = mix(col, emerald, draw_label2(px, py, 948.0, 844.0, 2.4, 43u, 49u));// +1
        if (px >= cx_lo && px < cx_hi && py >= 836.0 && py < 872.0) {
            let cu = ((px - cx_lo) / (cx_hi - cx_lo)) * 2.0 - 1.0;
            col = vec3<f32>(0.03, 0.05, 0.045);
            if ((corr >= 0.0 && cu >= 0.0 && cu <= corr) || (corr < 0.0 && cu <= 0.0 && cu >= corr)) {
                col = select(ruby * 1.25, mix(emerald, cyan, abs(cu)), corr >= 0.0);
            }
            if (abs(cu) < 0.008) {
                col = vec3<f32>(0.92, 0.98, 0.94);
            }
        }

        // 24-Band Stereo Mid (emerald) vs Side (amber) Spectrum Strip [x: 44..980, y: 890..1004]
        let sx0 = 44.0;
        let sx1 = 980.0;
        let sy0 = 890.0;
        let sy1 = 1000.0;
        if (px >= sx0 && px < sx1 && py >= sy0 && py < sy1) {
            let u = (px - sx0) / (sx1 - sx0);
            let y_n = 1.0 - (py - sy0) / (sy1 - sy0);
            let b_idx = i32(clamp(floor(u * 24.0), 0.0, 23.0));
            let slot = fract(u * 24.0);
            let ms = ms_rta_24[b_idx];
            if (slot > 0.10 && slot < 0.46) {
                // Left half: Mid (emerald)
                if (y_n <= safe01(ms.x)) {
                    col = emerald * 1.12;
                } else {
                    col = vec3<f32>(0.025, 0.048, 0.038);
                }
                if (abs(y_n - safe01(ms.z)) < 0.03 && ms.z > 0.05) { col = cyan * 1.25; }
            } else if (slot > 0.54 && slot < 0.90) {
                // Right half: Side (amber)
                if (y_n <= safe01(ms.y)) {
                    col = amber * 1.12;
                } else {
                    col = vec3<f32>(0.048, 0.038, 0.022);
                }
                if (abs(y_n - safe01(ms.w)) < 0.03 && ms.w > 0.05) { col = vec3<f32>(1.2, 1.0, 0.55); }
            }
        }
    }

    col = apply_cohort_b_optics(col, gid, dims, u_w10.tuning, true, 1);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
