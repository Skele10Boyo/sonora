// Illuminated Glass Euler Tonnetz Harmonic Lattice & 84-Bin CQT Ribbon (1280x512 Rgba16Float)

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
    params_a: vec4<f32>, // [decay_gain, sens_gain, triad_lock_flag, fifths_grid_flag]
    params_b: vec4<f32>, // [time_sec, key_root, key_minor, chord_root]
    aux_a: vec4<f32>,    // [chord_quality (0..4), chord_conf, key_conf, peak_hz]
    aux_b: vec4<f32>,
    label_a: vec4<u32>,  // detected KEY string
    label_b: vec4<u32>,  // detected CHORD string
    label_c: vec4<u32>,  // peak Hz readout
    label_d: vec4<u32>,  // reserved,
    tuning: vec4<f32>, // [phosphor_core, graticule_exc, anode_mesh_or_rta_tilt, 0.0]
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w10: Wave10Uniform;
@group(1) @binding(2) var<storage, read> chroma_buf: array<vec2<f32>>; // 12 pitch classes: [smooth, peak]
@group(1) @binding(3) var<storage, read> cqt_84: array<vec2<f32>>;     // 84 CQT bins: [smooth, peak]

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


fn safe01(x: f32) -> f32 {
    if (!(x == x) || abs(x) > 100.0) { return 0.0; }
    return clamp(x, 0.0, 1.0);
}

fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 35u: { return vec2<u32>(0x0A1F0A0Au, 0x0A0A1Fu); } // #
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
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 89u: { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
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

fn draw_label4(px: f32, py: f32, ox: f32, oy: f32, sc: f32, c0: u32, c1: u32, c2: u32, c3: u32) -> f32 {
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

fn pitch_char(idx: i32, slot: i32) -> u32 {
    var n = 67u;
    var sh = 32u;
    switch (idx) {
        case 0: { n = 67u; sh = 32u; }
        case 1: { n = 67u; sh = 35u; }
        case 2: { n = 68u; sh = 32u; }
        case 3: { n = 68u; sh = 35u; }
        case 4: { n = 69u; sh = 32u; }
        case 5: { n = 70u; sh = 32u; }
        case 6: { n = 70u; sh = 35u; }
        case 7: { n = 71u; sh = 32u; }
        case 8: { n = 71u; sh = 35u; }
        case 9: { n = 65u; sh = 32u; }
        case 10: { n = 65u; sh = 35u; }
        default: { n = 66u; sh = 32u; }
    }
    return select(sh, n, slot == 0);
}

fn dist_seg(p: vec2<f32>, a: vec2<f32>, b: vec2<f32>) -> f32 {
    let pa = p - a;
    let ba = b - a;
    let h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-6), 0.0, 1.0);
    return length(pa - ba * h);
}

fn lattice_pitch(ix: i32, iy: i32) -> i32 {
    // Horizontal (+x) = Perfect Fifth (+7), up-right (+0.5, -1) = Major Third (+4), down-right (+0.5, +1) = Minor Third (+3)
    // Wait: using screen Y downward: row iy decreases going UP.
    // So going UP-RIGHT (dx=+0.5, dy=-1) adds +4 -> so iy increasing (+y down) subtracts 4 -> -4 * iy? Check:
    // Let p = 7*ix + 4*(-iy) -> up-right step (ix+=0, iy-=1 with +0.5 offset):Wait with skew coordinates:
    // Let node(col, row): x = col + 0.5*row, y = row -> pitch = (7*col - 3*row) mod 12?
    // Verify:
    //   horizontal (+1, 0): dx=+1, dy=0 -> dp = +7 (Perfect Fifth!)
    //   up-right (+1, -1): dx=+0.5, dy=-1 -> dp = 7 - (-3) = +10? No, let pitch = 7*col + 3*row!
    //   Verify pitch = 7*col + 3*row:
    //     horizontal (+1, 0): dx=+1, dy=0 -> dp = +7 (P5!)
    //     down-right (0, +1): dx=+0.5, dy=+1 -> dp = +3 (m3!)
    //     up-right (+1, -1): dx=+0.5, dy=-1 -> dp = 7 - 3 = +4 (M3!)
    let raw = (7 * ix + 3 * iy) % 12;
    return (raw + 12) % 12;
}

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
    let w = 1280.0;
    let h = 512.0;

    let sapphire = vec3<f32>(0.16, 0.54, 1.00);
    let cyan = vec3<f32>(0.24, 0.90, 1.00);
    let gold = vec3<f32>(1.00, 0.80, 0.34);
    let white_gold = vec3<f32>(1.18, 1.12, 0.90);
    let ink = vec3<f32>(0.84, 0.88, 0.94);

    var col = vec3<f32>(0.010, 0.015, 0.032);

    let sens = clamp(u_w10.params_a.y, 0.5, 2.2);
    let fifths_on = u_w10.params_a.w > 0.5;
    let chord_root = i32(round(u_w10.params_b.w)) % 12;
    let chord_q = i32(round(u_w10.aux_a.x)); // 1=Major, 2=Minor

    // Top chrome strip [0..46]
    let top_h = 46.0;
    let lat_bot = 368.0;
    if (py < top_h) {
        col = vec3<f32>(0.018, 0.024, 0.048);
        col = mix(col, ink * 0.85, draw_label4(px, py, 28.0, 14.0, 2.2, 75u, 69u, 89u, 32u));  // KEY
        col = mix(col, sapphire * 1.35, draw_packed8(px, py, 94.0, 14.0, 2.3, u_w10.label_a));
        col = mix(col, ink * 0.85, draw_label4(px, py, 440.0, 14.0, 2.2, 67u, 72u, 82u, 68u));// CHRD
        col = mix(col, gold * 1.18, draw_packed8(px, py, 514.0, 14.0, 2.3, u_w10.label_b));
        col = mix(col, cyan * 0.95, draw_packed8(px, py, 1080.0, 14.0, 2.2, u_w10.label_c));
    }
    if (abs(py - top_h) < 1.5 || abs(py - lat_bot) < 1.5) {
        col = vec3<f32>(0.36, 0.32, 0.20);
    }

    // Main Isometric Triangular Euler Tonnetz Lattice [y: 46..368]
    if (py >= top_h && py < lat_bot) {
        let sx = 128.0; // Horizontal spacing for Perfect Fifth (+7)
        let sy = 90.0;  // Vertical row spacing for M3/m3 equilateral feel
        let p = vec2<f32>(px - 640.0, py - 208.0);

        // Convert to fractional skewed lattice coordinates: x = (ix + 0.5*iy)*sx, y = iy*sy
        let fy = p.y / sy;
        let fx = p.x / sx - 0.5 * fy;
        let ix0 = i32(floor(fx));
        let iy0 = i32(floor(fy));
        let ux = fx - f32(ix0);
        let uy = fy - f32(iy0);

        // Sub-grid triangles inside each parallelogram cell:
        // Triangle A (ux + uy <= 1): (ix0, iy0), (ix0+1, iy0), (ix0, iy0+1) -> intervals +7, +3 (MINOR triad downward!)
        // Triangle B (ux + uy >  1): (ix0+1, iy0), (ix0, iy0+1), (ix0+1, iy0+1) -> pitches (p0+7, p0+3, p0+10) = root p0+3, +4 (p0+7), +7 (p0+10) -> MAJOR triad upward!
        var p_a = lattice_pitch(ix0, iy0);
        var p_b = lattice_pitch(ix0 + 1, iy0);
        var p_c = lattice_pitch(ix0, iy0 + 1);
        var is_major_tri = false;
        if (ux + uy > 1.0) {
            p_a = lattice_pitch(ix0, iy0 + 1);     // root r
            p_b = lattice_pitch(ix0 + 1, iy0);     // r + 4 (M3)
            p_c = lattice_pitch(ix0 + 1, iy0 + 1); // r + 7 (P5)
            is_major_tri = true;
        }
        let e_a = clamp(safe01(chroma_buf[p_a].x) * sens, 0.0, 1.0);
        let e_b = clamp(safe01(chroma_buf[p_b].x) * sens, 0.0, 1.0);
        let e_c = clamp(safe01(chroma_buf[p_c].x) * sens, 0.0, 1.0);
        let tri_e = min(e_a, min(e_b, e_c));
        let chord_match = select(
            (chord_q == 2) && (p_a == chord_root),
            (chord_q == 1) && (p_a == chord_root),
            is_major_tri
        );
        let tri_glow = clamp(tri_e * 0.72 + select(0.0, 0.36, chord_match), 0.0, 1.0);
        if (tri_glow > 0.06) {
            let tc = select(mix(sapphire, cyan, 0.55), gold, is_major_tri);
            col += tc * tri_glow * 0.42;
        }

        // Draw crisp lattice edges & active nodes within nearest cell neighborhood
        let base_ix = ix0;
        let base_iy = iy0;
        for (var dy: i32 = 0; dy <= 1; dy = dy + 1) {
            for (var dx: i32 = 0; dx <= 1; dx = dx + 1) {
                let nix = base_ix + dx;
                let niy = base_iy + dy;
                let np = vec2<f32>((f32(nix) + 0.5 * f32(niy)) * sx, f32(niy) * sy);
                let pc = lattice_pitch(nix, niy);
                let ne = clamp(safe01(chroma_buf[pc].x) * sens, 0.0, 1.0);

                // Edges: horizontal (+7), up-right (+4), down-right (+3)
                if (fifths_on || ne > 0.14) {
                    let nb_p5 = vec2<f32>((f32(nix + 1) + 0.5 * f32(niy)) * sx, f32(niy) * sy);
                    let e_p5 = clamp(safe01(chroma_buf[lattice_pitch(nix + 1, niy)].x) * sens, 0.0, 1.0);
                    let d5 = dist_seg(p, np, nb_p5);
                    if (d5 < 3.4) {
                        let w5 = smoothstep(3.4, 0.6, d5);
                        col += mix(vec3<f32>(0.08, 0.14, 0.24), gold * 1.15, clamp(min(ne, e_p5) * 1.4, 0.0, 1.0)) * w5;
                    }
                    let nb_m3 = vec2<f32>((f32(nix) + 0.5 * f32(niy + 1)) * sx, f32(niy + 1) * sy);
                    let e_m3 = clamp(safe01(chroma_buf[lattice_pitch(nix, niy + 1)].x) * sens, 0.0, 1.0);
                    let d3 = dist_seg(p, np, nb_m3);
                    if (d3 < 3.2) {
                        let w3 = smoothstep(3.2, 0.6, d3);
                        col += mix(vec3<f32>(0.07, 0.13, 0.24), cyan * 1.15, clamp(min(ne, e_m3) * 1.4, 0.0, 1.0)) * w3;
                    }
                    let nb_M3 = vec2<f32>((f32(nix + 1) + 0.5 * f32(niy - 1)) * sx, f32(niy - 1) * sy);
                    let e_M3 = clamp(safe01(chroma_buf[lattice_pitch(nix + 1, niy - 1)].x) * sens, 0.0, 1.0);
                    let d4 = dist_seg(p, np, nb_M3);
                    if (d4 < 3.2) {
                        let w4 = smoothstep(3.2, 0.6, d4);
                        col += mix(vec3<f32>(0.07, 0.13, 0.24), sapphire * 1.35, clamp(min(ne, e_M3) * 1.4, 0.0, 1.0)) * w4;
                    }
                }

                // Pitch-class circular crystal node + bloom + crisp pitch label
                let nd = length(p - np);
                let halo_r = 22.0 + 18.0 * ne;
                if (nd < halo_r) {
                    let h_glow = exp(-(nd * nd) / (halo_r * halo_r * 0.24));
                    col += mix(sapphire, gold, ne * 0.72) * h_glow * (0.14 + 0.65 * ne);
                }
                if (nd < 17.5) {
                    col = mix(vec3<f32>(0.020, 0.032, 0.068), mix(sapphire, white_gold, ne * 0.68), 0.35 + 0.55 * ne);
                }
                if (abs(nd - 17.5) < 1.8) {
                    col = mix(vec3<f32>(0.34, 0.42, 0.58), gold * 1.25, ne);
                }
                let node_px = np.x + 640.0;
                let node_py = np.y + 208.0;
                let c0 = draw_char(px, py, node_px - 9.0, node_py - 7.0, 2.0, pitch_char(pc, 0));
                let c1 = draw_char(px, py, node_px + 2.0, node_py - 7.0, 2.0, pitch_char(pc, 1));
                col = mix(col, select(ink, vec3<f32>(0.04, 0.05, 0.09), ne > 0.65), max(c0, c1));
            }
        }
    } else if (py >= lat_bot) {
        // Lower Margin [y: 368..512]: Live 84-Bin Constant-Q (C1..B7) Fine Spectrum Ribbon
        col = vec3<f32>(0.012, 0.017, 0.030);
        col = mix(col, ink * 0.80, draw_label4(px, py, 24.0, 382.0, 1.8, 67u, 81u, 84u, 32u));  // CQT
        col = mix(col, gold, draw_label4(px, py, 24.0, 404.0, 1.7, 56u, 52u, 66u, 32u));        // 84B
        let rx0 = 96.0;
        let rx1 = 1252.0;
        let ry0 = 382.0;
        let ry1 = 492.0;
        if (px >= rx0 && px < rx1 && py >= ry0 && py < ry1) {
            let u = (px - rx0) / (rx1 - rx0);
            let y_n = 1.0 - (py - ry0) / (ry1 - ry0);
            let b_pos = u * 83.99;
            let b_idx = i32(clamp(floor(b_pos), 0.0, 83.0));
            let slot = fract(b_pos);
            let is_oct = (b_idx % 12) == 0;
            if (is_oct && slot < 0.14) {
                col += vec3<f32>(0.10, 0.12, 0.18);
            }
            if (slot > 0.14 && slot < 0.86) {
                let d = cqt_84[b_idx];
                let lv = safe01(d.x);
                let pk = safe01(d.y);
                if (y_n <= lv) {
                    col = mix(sapphire, gold, y_n * 0.78) * 1.12;
                } else {
                    col += vec3<f32>(0.015, 0.022, 0.038);
                }
                if (abs(y_n - pk) < 0.032 && pk > 0.05) {
                    col = white_gold * 1.25;
                }
            }
        }
    }

    if (px < 2.0 || px >= w - 2.0 || py < 2.0 || py >= h - 2.0) {
        col = vec3<f32>(0.42, 0.36, 0.22);
    }

    col = apply_cohort_b_optics(col, gid, dims, u_w10.tuning, true, 2);
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
