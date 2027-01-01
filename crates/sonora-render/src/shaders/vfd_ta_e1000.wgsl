// Bespoke 3-Plane 3-Zone VFD Compute Shader: 1989 Sony ES TA-E1000ESD
// Compiled with GROUP0_WGSL_HEADER prepended (sonora_iso31_lrhp & sonora_transient_punch).
//   Zone 1 (Left ~27%): D.R.C. (-60..0 dB) soft-knee curve + traveling aqua bead + 16-seg GR/EXP bar
//   Zone 2 (Center ~35%): Switchable 3-Band PEQ (Mode 0), Early Reflections (Mode 1), Composite (Mode 2)
//   Zone 3 (Right ~38%): 10-Band (31.5 Hz .. 16 kHz) x 22-seg Golden-Amber/Vermilion/Ice-Aqua RTA

struct VfdTaE1000Uniform {
    canvas: vec4<f32>,       // [tw, th, top_h, bot_h]
    z1_rect: vec4<f32>,
    drc_box_rect: vec4<f32>,
    gr_bar_rect: vec4<f32>,
    z2_rect: vec4<f32>,
    z3_rect: vec4<f32>,
    optics: vec4<f32>,       // [dimmer_gain, phosphor_gain, silent_gate, punch]
    state_a: vec4<f32>,      // [peq_on, drc_on, surr_on, vfd_center_mode]
    state_b: vec4<f32>,      // [drc_step, sf_prog, selected_band, muted]
    audio_a: vec4<f32>,      // [u_in_active, gr_exp_delta, refl_energy, wave_phase]
    peq_gains: vec4<f32>,    // [low_db, mid_db, high_db, mirror_host_eq]
    peq_qs: vec4<f32>,       // [q_low, q_mid, q_high, 0]
    levels_10: array<vec4<f32>, 3>,
    peaks_10: array<vec4<f32>, 3>,
    host_eq_16: array<vec4<f32>, 4>,
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: VfdTaE1000Uniform;
@group(1) @binding(2) var t_ink: texture_2d<f32>;

const PI: f32 = 3.14159265;
const NUM_BANDS: i32 = 10;
const NUM_SEGS: i32 = 22;
const GR_SEGS: i32 = 16;

fn sq(x: f32) -> f32 { return x * x; }

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.96);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    return max((-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / max(2.0 * a, 1.0e-5), 0.0);
}

fn srgb_to_hdr(c: vec3<f32>) -> vec3<f32> {
    let l = vec3<f32>(srgb_ch_to_lin(c.r), srgb_ch_to_lin(c.g), srgb_ch_to_lin(c.b));
    return vec3<f32>(aces_inv_ch(l.r), aces_inv_ch(l.g), aces_inv_ch(l.b));
}

fn phosphor_hdr(c: vec3<f32>, gain: f32) -> vec3<f32> {
    return vec3<f32>(srgb_ch_to_lin(c.r), srgb_ch_to_lin(c.g), srgb_ch_to_lin(c.b)) * gain;
}

fn hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(127.1, 311.7));
    p += dot(p, p + vec2<f32>(34.23, 34.23));
    return fract(p.x * p.y);
}

fn zno_grain(px: f32, py: f32) -> f32 {
    return 0.94 + 0.12 * hash21(floor(vec2<f32>(px, py)) * 0.73 + vec2<f32>(13.7, 29.1));
}

fn hex_mesh_edge_dist(p_in: vec2<f32>) -> f32 {
    let r = vec2<f32>(1.0, 1.7320508);
    let h = r * 0.5;
    let a = (p_in - r * floor(p_in / r)) - h;
    let p_b = p_in - h;
    let b = (p_b - r * floor(p_b / r)) - h;
    let g = select(b, a, dot(a, a) < dot(b, b));
    return 0.5 - max(dot(abs(g), normalize(vec2<f32>(1.0, 1.7320508))), abs(g.x));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn read10(arr: array<vec4<f32>, 3>, i: i32) -> f32 {
    let idx = clamp(i, 0, 9);
    let g = arr[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn read_host_eq(i: i32) -> f32 {
    let idx = clamp(i, 0, 15);
    let g = u_vfd.host_eq_16[idx / 4];
    let lane = idx % 4;
    if (lane == 0) { return safe_fin(g.x); }
    if (lane == 1) { return safe_fin(g.y); }
    if (lane == 2) { return safe_fin(g.z); }
    return safe_fin(g.w);
}

fn load_ink(px: f32, py: f32, top_h: f32, bot_h: f32, th: f32) -> f32 {
    let d = textureDimensions(t_ink);
    let ix = clamp(i32(floor(px)), 0, i32(d.x) - 1);
    if (py < top_h) {
        let iy = clamp(i32(floor(py)), 0, max(i32(top_h) - 1, 0));
        return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
    } else if (py >= th - bot_h) {
        let iy = clamp(i32(floor(top_h + (py - (th - bot_h)))), 0, i32(d.y) - 1);
        return clamp(textureLoad(t_ink, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
    }
    return 0.0;
}

fn iso31_to_01(lin_in: f32) -> f32 {
    let a = max(safe_fin(lin_in), 0.0);
    if (a <= 1.0e-5) { return 0.0; }
    return clamp((20.0 * log(a) / log(10.0) + 64.0) / 58.0, 0.0, 1.0);
}

// Identical transfer function to drc_transfer_u() in vfd_ta_e1000.rs.
fn drc_transfer(u_in: f32, slope_step: f32) -> f32 {
    let u = clamp(u_in, 0.0, 1.0);
    let s = clamp(slope_step, -9.0, 9.0) / 9.0;
    if (abs(s) < 1.0e-4) { return u; }
    if (s > 0.0) {
        let dx = u - 0.48;
        let excess = 0.5 * (dx + sqrt(dx * dx + 0.0064));
        return clamp(u + 0.16 * s * (1.0 - u) * sqrt(u) - 0.72 * s * excess, 0.0, 1.0);
    }
    let e = -s;
    let thr = 0.60;
    if (u >= thr) { return u; }
    return clamp(thr * pow(clamp(u / thr, 0.0, 1.0), 1.0 + 1.55 * e), 0.0, 1.0);
}

fn peaking_db(freq_hz: f32, fc_hz: f32, gain_db: f32, q: f32) -> f32 {
    if (abs(gain_db) < 0.02) { return 0.0; }
    let oct = (log(max(freq_hz, 20.0) / max(fc_hz, 20.0)) / log(2.0));
    let bw = clamp(1.4 / max(q, 0.35), 0.18, 2.2);
    return gain_db * exp(-sq(oct / bw) * 1.45);
}

fn eval_peq_db(u_f: f32) -> f32 {
    if (u_vfd.state_a.x < 0.5) { return 0.0; }
    if (u_vfd.peq_gains.w > 0.5) {
        let fp = clamp(u_f, 0.0, 1.0) * 15.0;
        let i0 = i32(floor(fp));
        return mix(read_host_eq(i0), read_host_eq(min(i0 + 1, 15)), fract(fp));
    }
    let hz = 20.0 * pow(1000.0, clamp(u_f, 0.0, 1.0));
    return clamp(
        peaking_db(hz, 80.0, u_vfd.peq_gains.x, u_vfd.peq_qs.x)
        + peaking_db(hz, 1000.0, u_vfd.peq_gains.y, u_vfd.peq_qs.y)
        + peaking_db(hz, 8000.0, u_vfd.peq_gains.z, u_vfd.peq_qs.z),
        -12.0, 12.0,
    );
}

// Zone 1: D.R.C. (-60..0 dB) soft-knee transfer curve, traveling aqua bead & 16-seg GR/EXP bar.
fn eval_zone1_drc(px: f32, py: f32, gate: f32, phos_g: f32) -> vec3<f32> {
    let br = u_vfd.drc_box_rect;
    let gr = u_vfd.gr_bar_rect;
    var emit = vec3<f32>(0.0);
    let dim_grid = srgb_to_hdr(vec3<f32>(0.24, 0.17, 0.08));
    let amber_dim = srgb_to_hdr(vec3<f32>(0.44, 0.28, 0.10)); // silent-safe
    let amber_hot = phosphor_hdr(vec3<f32>(1.00, 0.643, 0.220), 1.65 * phos_g);
    let aqua = phosphor_hdr(vec3<f32>(0.329, 0.949, 0.863), 1.85 * phos_g);
    let verm = phosphor_hdr(vec3<f32>(1.00, 0.333, 0.220), 1.75 * phos_g);
    let eff_slope = select(0.0, u_vfd.state_b.x, u_vfd.state_a.y > 0.5);

    let lx = px - br.x; let ly = py - br.y;
    if (lx >= -2.0 && lx <= br.z + 2.0 && ly >= -2.0 && ly <= br.w + 2.0) {
        let u = clamp(lx / max(br.z, 1.0), 0.0, 1.0);
        let v_bot = clamp(1.0 - ly / max(br.w, 1.0), 0.0, 1.0);
        let box_d = abs(sd_round_box(vec2<f32>(lx - br.z * 0.5, ly - br.w * 0.5), br.zw * 0.5, 2.0));
        emit += dim_grid * (1.0 - smoothstep(0.0, 1.1, box_d)) * 0.68;
        // 4x4 internal -60..-45..-30..-15..0 dB grid.
        for (var gi = 1; gi < 4; gi = gi + 1) {
            let f = f32(gi) * 0.25;
            let gx = 1.0 - smoothstep(0.0, 0.85, abs(lx - br.z * f));
            let gy = 1.0 - smoothstep(0.0, 0.85, abs(ly - br.w * f));
            emit += dim_grid * max(gx, gy) * 0.28;
        }
        // Dashed 1:1 linear diagonal reference line.
        let diag_d = abs(v_bot - u) * br.w * 0.707;
        let dash = step(0.45, fract((u + v_bot) * 10.0));
        emit += dim_grid * (1.0 - smoothstep(0.0, 1.1, diag_d)) * dash * 0.48;
        // Live D.R.C. soft-knee transfer curve.
        let y_curve = drc_transfer(u, eff_slope);
        let c_d = abs(v_bot - y_curve) * br.w;
        let c_col = mix(amber_dim, amber_hot, clamp(gate * 0.88, 0.0, 1.0));
        emit += c_col * (exp(-sq(c_d / 1.35)) * 0.88 + exp(-sq(c_d / 4.2)) * 0.22 * gate);
        // Active traveling ice-aqua operating-point bead (strictly 0 px in silence!).
        let u_op = clamp(u_vfd.audio_a.x, 0.0, 1.0);
        if (gate > 1.0e-4 && u_op > 0.01) {
            let pt = vec2<f32>(u_op * br.z, (1.0 - drc_transfer(u_op, eff_slope)) * br.w);
            let bd = length(vec2<f32>(lx, ly) - pt);
            let br_px = clamp(min(br.z, br.w) * 0.024, 2.6, 8.0);
            emit += aqua * ((1.0 - smoothstep(br_px * 0.5, br_px * 1.1, bd)) * 1.35 + exp(-sq(bd / (br_px * 1.9))) * 0.36) * gate;
        }
    }

    // 16-segment vertical GR / EXP dynamic gain-delta bar on right edge of Zone 1.
    let gx = px - gr.x; let gy = py - gr.y;
    if (gx >= 0.0 && gx <= gr.z && gy >= 0.0 && gy <= gr.w) {
        let seg_h = gr.w / f32(GR_SEGS);
        let py_b = gr.w - gy;
        let si = clamp(i32(floor(py_b / max(seg_h, 1.0))), 0, GR_SEGS - 1);
        let vs = fract(py_b / max(seg_h, 1.0));
        let ug = gx / max(gr.z, 1.0);
        let pad_y = clamp(1.2 / max(seg_h, 1.0), 0.14, 0.26);
        let cell = smoothstep(0.10, 0.16, ug) * (1.0 - smoothstep(0.84, 0.90, ug))
            * smoothstep(pad_y - 0.04, pad_y + 0.04, vs) * (1.0 - smoothstep(1.0 - pad_y - 0.04, 1.0 - pad_y + 0.04, vs));
        if (cell > 0.01) {
            emit += srgb_to_hdr(vec3<f32>(0.055, 0.042, 0.022)) * cell * 0.22;
            let delta = safe_fin(u_vfd.audio_a.y) * gate;
            let mid = GR_SEGS / 2;
            if (gate > 1.0e-4 && abs(delta) > 0.006) {
                let mag_segs = i32(ceil(clamp(abs(delta) * 2.6, 0.0, 1.0) * f32(mid)));
                let is_lit = (delta < 0.0 && si < mid && si >= mid - mag_segs)
                    || (delta > 0.0 && si >= mid && si < mid + mag_segs);
                if (is_lit) {
                    let bc = select(select(amber_hot, verm, si <= 1), aqua, delta > 0.0);
                    emit += bc * cell * (0.95 + 0.40 * gate);
                }
            }
        }
    }
    return emit;
}

fn eval_peq_sub(lx: f32, ly: f32, w: f32, h: f32, gate: f32, phos_g: f32) -> vec3<f32> {
    var emit = vec3<f32>(0.0);
    let dim_grid = srgb_to_hdr(vec3<f32>(0.24, 0.17, 0.08));
    let amber_dim = srgb_to_hdr(vec3<f32>(0.42, 0.27, 0.10));
    let amber_hot = phosphor_hdr(vec3<f32>(1.00, 0.643, 0.220), 1.65 * phos_g);
    let coral_dim = srgb_to_hdr(vec3<f32>(0.45, 0.21, 0.13));
    let coral_hot = phosphor_hdr(vec3<f32>(1.00, 0.353, 0.220), 1.85 * phos_g);
    let aqua = phosphor_hdr(vec3<f32>(0.329, 0.949, 0.863), 1.50 * phos_g);
    let mid_y = h * 0.50;

    for (var gi = 0; gi < 5; gi = gi + 1) {
        let gy = h * (0.08 + f32(gi) * 0.21);
        let dash = select(1.0, step(0.42, fract(lx / 7.0)), gi == 2);
        emit += dim_grid * (1.0 - smoothstep(0.0, 0.9, abs(ly - gy))) * select(0.28, 0.58, gi == 2) * dash;
    }
    for (var vi = 1; vi < 5; vi = vi + 1) {
        let gx = w * (f32(vi) / 5.0);
        emit += dim_grid * (1.0 - smoothstep(0.0, 0.9, abs(lx - gx))) * 0.24;
    }

    // Dimmed 31-band golden-amber IEC 61260 RTA floor (strictly 0 in silence!).
    if (gate > 1.0e-4) {
        let bw = w / 31.0;
        let bi = clamp(i32(floor(lx / max(bw, 1.0))), 0, 30);
        let ub = fract(lx / max(bw, 1.0));
        let bm = smoothstep(0.16, 0.26, ub) * (1.0 - smoothstep(0.74, 0.84, ub));
        let iso = sonora_iso31_lrhp(bi);
        let rv = iso31_to_01(max(iso.x, iso.y)) * gate;
        let py_b = h - ly;
        if (bm > 0.01 && py_b <= rv * h * 0.86 && rv > 0.02) {
            emit += amber_hot * bm * smoothstep(0.18, 0.30, fract(py_b / 4.0)) * 0.26;
        }
    }

    // Compute anchor-node occlusion mask so curve and [L]/[M]/[H] nodes never additively stack.
    let show_nodes = u_vfd.peq_gains.w < 0.5 && u_vfd.state_a.x > 0.5;
    let r_n = max(h * 0.028, 2.5);
    var node_mask = 0.0;
    if (show_nodes) {
        for (var ni = 0; ni < 3; ni = ni + 1) {
            let nu = select(select(0.201, 0.566, ni == 1), 0.867, ni == 2);
            let ng = select(select(u_vfd.peq_gains.x, u_vfd.peq_gains.y, ni == 1), u_vfd.peq_gains.z, ni == 2);
            let ny = mid_y - (ng / 12.0) * (h * 0.40);
            let nd = length(vec2<f32>(lx, ly) - vec2<f32>(nu * w, ny));
            node_mask = max(node_mask, 1.0 - smoothstep(r_n * 0.65, r_n * 1.15, nd));
        }
    }

    let u_f = clamp(lx / max(w, 1.0), 0.0, 1.0);
    let cy = mid_y - (eval_peq_db(u_f) / 12.0) * (h * 0.40);
    let cd = abs(ly - cy);
    let c_col = mix(amber_dim, amber_hot, clamp(gate * 0.90, 0.0, 1.0));
    emit += c_col * (exp(-sq(cd / 1.4)) * 0.92 + exp(-sq(cd / 4.5)) * 0.22 * gate) * (1.0 - node_mask);

    // Coral-vermilion [L], [M], [H] parametric anchor nodes + Q-bandwidth whiskers.
    if (show_nodes) {
        let sel = i32(round(u_vfd.state_b.z));
        for (var ni = 0; ni < 3; ni = ni + 1) {
            let nu = select(select(0.201, 0.566, ni == 1), 0.867, ni == 2);
            let ng = select(select(u_vfd.peq_gains.x, u_vfd.peq_gains.y, ni == 1), u_vfd.peq_gains.z, ni == 2);
            let nq = select(select(u_vfd.peq_qs.x, u_vfd.peq_qs.y, ni == 1), u_vfd.peq_qs.z, ni == 2);
            let ny = mid_y - (ng / 12.0) * (h * 0.40);
            let np = vec2<f32>(nu * w, ny);
            let nd = length(vec2<f32>(lx, ly) - np);
            let nc = mix(coral_dim, coral_hot, clamp(gate * 0.92, 0.0, 1.0));
            emit += nc * (1.0 - smoothstep(r_n * 0.65, r_n * 1.15, nd)) * 0.90;
            if (sel == ni) {
                let ring = exp(-sq((nd - (r_n + 2.8)) / 0.85));
                emit += mix(dim_grid, aqua, gate) * ring * 0.85;
                let span_px = w * clamp(0.11 / sqrt(max(nq, 0.5)), 0.02, 0.14);
                let wh = (1.0 - smoothstep(0.0, 0.9, abs(ly - ny))) * step(abs(lx - np.x), span_px) * step(r_n + 1.5, abs(lx - np.x));
                emit += mix(dim_grid, aqua, gate) * wh * 0.55;
            }
        }
    }
    return emit;
}

fn eval_reflections_sub(lx: f32, ly: f32, w: f32, h: f32, gate: f32, phos_g: f32) -> vec3<f32> {
    var emit = vec3<f32>(0.0);
    let dim_grid = srgb_to_hdr(vec3<f32>(0.24, 0.17, 0.08));
    let amber_dim = srgb_to_hdr(vec3<f32>(0.42, 0.27, 0.10));
    let amber_hot = phosphor_hdr(vec3<f32>(1.00, 0.643, 0.220), 1.65 * phos_g);
    let aqua = phosphor_hdr(vec3<f32>(0.329, 0.949, 0.863), 1.75 * phos_g);
    let sf = i32(round(u_vfd.state_b.y));
    let refl_e = safe_fin(u_vfd.audio_a.z) * gate;
    let base_y = h * 0.90;
    let max_pin = h * 0.78;
    emit += dim_grid * (1.0 - smoothstep(0.0, 1.0, abs(ly - base_y))) * 0.65;
    for (var vi = 1; vi < 4; vi = vi + 1) {
        emit += dim_grid * (1.0 - smoothstep(0.0, 0.85, abs(lx - w * f32(vi) * 0.25))) * 0.22;
    }

    // Reverberation decay envelope across 0..180 ms (venue-scaled spread).
    let spread = select(select(select(0.45, 0.82, sf == 1), 1.00, sf == 2), 0.66, sf == 3);
    let decay_k = select(select(6.5, 2.8, sf == 1 || sf == 2), 4.0, sf >= 3);
    let u_t = clamp(lx / max(w, 1.0), 0.0, 1.0);
    let env_y = base_y - max_pin * 0.68 * exp(-u_t * decay_k) * spread;
    if (gate > 1.0e-4 && refl_e > 0.02) {
        emit += aqua * exp(-sq((ly - env_y) / 1.4)) * refl_e * 0.52;
    }
    // DIRECT 0 ms spike + 10 early wall reflection pins.
    for (var pi = 0; pi < 11; pi = pi + 1) {
        let t_norm = select(clamp((0.08 + f32(pi - 1) * 0.086 + 0.018 * sin(f32(pi) * 2.1 + f32(sf))) * (0.55 + 0.45 * spread), 0.05, 0.96), 0.035, pi == 0);
        let amp = select(clamp((0.78 * exp(-t_norm * decay_k * 0.55)) * (0.72 + 0.28 * cos(f32(pi) * 1.9 + f32(sf) * 0.7)), 0.10, 0.85), 1.0, pi == 0);
        let px_pin = t_norm * w;
        let pin_top = base_y - amp * max_pin;
        let in_pin = (1.0 - smoothstep(0.0, 1.4, abs(lx - px_pin))) * step(pin_top, ly) * step(ly, base_y);
        let p_col = mix(amber_dim, select(aqua, amber_hot, (pi % 2) == 0), gate);
        emit += p_col * in_pin * (0.78 + 0.55 * refl_e);
        if (gate > 1.0e-4 && refl_e > 0.02) {
            let cap_d = length(vec2<f32>(lx - px_pin, ly - pin_top));
            emit += select(aqua, amber_hot, pi == 0) * exp(-sq(cap_d / 3.8)) * refl_e * 0.75;
        }
    }
    return emit;
}

// Zone 2: Switchable 3-Band PEQ, Early Reflection Impulse Train, or Composite split.
fn eval_zone2_center(px: f32, py: f32, gate: f32, phos_g: f32) -> vec3<f32> {
    let zr = u_vfd.z2_rect;
    let lx = px - zr.x; let ly = py - zr.y;
    if (lx < 0.0 || lx > zr.z || ly < 0.0 || ly > zr.w) { return vec3<f32>(0.0); }
    let mode_c = i32(round(u_vfd.state_a.w));
    if (mode_c == 1) { return eval_reflections_sub(lx, ly, zr.z, zr.w, gate, phos_g); }
    if (mode_c == 2) {
        let half_h = zr.w * 0.5 - 2.0;
        if (ly < half_h) { return eval_peq_sub(lx, ly, zr.z, half_h, gate, phos_g); }
        if (ly > half_h + 4.0) { return eval_reflections_sub(lx, ly - (half_h + 4.0), zr.z, half_h, gate, phos_g); }
        return srgb_to_hdr(vec3<f32>(0.24, 0.17, 0.08)) * 0.55;
    }
    return eval_peq_sub(lx, ly, zr.z, zr.w, gate, phos_g);
}

// Zone 3: 10-Band (31.5 Hz .. 16 kHz) x 22-seg Golden-Amber / Vermilion / Ice-Aqua RTA.
fn eval_zone3_rta(px: f32, py: f32, gate: f32, phos_g: f32, punch: f32) -> vec3<f32> {
    let zr = u_vfd.z3_rect;
    let lx = px - zr.x; let ly = py - zr.y;
    if (lx < 0.0 || lx > zr.z || ly < 0.0 || ly > zr.w) { return vec3<f32>(0.0); }
    let amber = phosphor_hdr(vec3<f32>(1.00, 0.53, 0.13), 1.36 * phos_g);
    let cream = phosphor_hdr(vec3<f32>(1.00, 0.69, 0.26), 1.50 * phos_g);
    let verm = phosphor_hdr(vec3<f32>(1.00, 0.24, 0.11), 1.72 * phos_g);
    let aqua = phosphor_hdr(vec3<f32>(0.31, 0.95, 0.86), 1.62 * phos_g);

    let col_w = zr.z / f32(NUM_BANDS);
    let bi = clamp(i32(floor(lx / max(col_w, 1.0))), 0, NUM_BANDS - 1);
    let uc = fract(lx / max(col_w, 1.0));
    let pad_x = clamp(2.0 / max(col_w, 1.0), 0.11, 0.20);
    let in_col = smoothstep(pad_x - 0.02, pad_x + 0.02, uc) * (1.0 - smoothstep(1.0 - pad_x - 0.02, 1.0 - pad_x + 0.02, uc));
    let seg_h = zr.w / f32(NUM_SEGS);
    let py_b = zr.w - ly;
    let si = clamp(i32(floor(py_b / max(seg_h, 1.0))), 0, NUM_SEGS - 1);
    let vs = fract(py_b / max(seg_h, 1.0));
    let pad_y = clamp(1.2 / max(seg_h, 1.0), 0.14, 0.26);
    let cell = in_col * smoothstep(pad_y - 0.04, pad_y + 0.04, vs) * (1.0 - smoothstep(1.0 - pad_y - 0.04, 1.0 - pad_y + 0.04, vs));
    var emit = vec3<f32>(0.0);
    if (cell > 0.01) { emit += srgb_to_hdr(vec3<f32>(0.055, 0.042, 0.022)) * cell * 0.22; }
    if (cell > 0.01 && gate > 1.0e-4) {
        let lvl = read10(u_vfd.levels_10, bi) * gate;
        let pk = read10(u_vfd.peaks_10, bi) * gate;
        let lit = i32(floor(lvl * f32(NUM_SEGS) + 0.05));
        let pk_s = i32(floor(pk * f32(NUM_SEGS))) - 1;
        if (si < lit && lvl > (0.5 / f32(NUM_SEGS))) {
            let core_m = exp(-sq((uc - 0.5) * 3.0)) * exp(-sq((vs - 0.5) * 2.6));
            let bc = select(select(amber, cream, si >= 15), verm, si >= 18);
            emit += bc * cell * (0.94 + 0.36 * core_m + 0.28 * punch * f32(si == lit - 1));
        } else if (pk > (1.0 / f32(NUM_SEGS)) && si == clamp(pk_s, 0, NUM_SEGS - 1) && si >= lit) {
            emit += aqua * cell * (1.25 + 0.42 * punch);
        }
    }
    return emit;
}

@compute @workgroup_size(16, 16, 1)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }
    let tw = u_vfd.canvas.x; let th = u_vfd.canvas.y;
    let top_h = u_vfd.canvas.z; let bot_h = u_vfd.canvas.w;
    let px = f32(gid.x) + 0.5; let py = f32(gid.y) + 0.5;
    let dim_g = clamp(safe_fin(u_vfd.optics.x), 0.25, 1.25);
    let phos_g = clamp(safe_fin(u_vfd.optics.y), 0.45, 1.65);
    let gate = clamp(safe_fin(u_vfd.optics.z), 0.0, 1.0);
    let punch = clamp(safe_fin(u_vfd.optics.w), 0.0, 1.0) * gate;
    let is_muted = u_vfd.state_b.w > 0.5;

    // 1. Deep smoked obsidian-amber mineral glass substrate (#050403).
    var emit = srgb_to_hdr(vec3<f32>(0.020, 0.016, 0.010));
    // 2. Five subtle 680 nm horizontal cathode heater filaments.
    var fil_m = 0.0;
    for (var fi = 0; fi < 5; fi = fi + 1) {
        fil_m = max(fil_m, exp(-sq((py - th * (0.14 + f32(fi) * 0.18)) / 0.85)));
    }
    emit += srgb_to_hdr(vec3<f32>(0.18, 0.042, 0.014)) * fil_m * 0.22;
    // 3. Static ribbon & inter-zone separator hairlines.
    let rule_c = srgb_to_hdr(vec3<f32>(0.24, 0.17, 0.08));
    let h_top = 1.0 - smoothstep(0.0, 0.9, abs(py - top_h));
    let h_bot = 1.0 - smoothstep(0.0, 0.9, abs(py - (th - bot_h)));
    let v12 = (1.0 - smoothstep(0.0, 0.9, abs(px - (u_vfd.z2_rect.x - 4.0)))) * step(top_h, py) * step(py, th - bot_h);
    let v23 = (1.0 - smoothstep(0.0, 0.9, abs(px - (u_vfd.z3_rect.x - 4.0)))) * step(top_h, py) * step(py, th - bot_h);
    emit += rule_c * max(max(h_top, h_bot), max(v12, v23)) * 0.55;

    // 4. Three primary VFD zones.
    let phos = eval_zone1_drc(px, py, gate, phos_g)
        + eval_zone2_center(px, py, gate, phos_g)
        + eval_zone3_rta(px, py, gate, phos_g, punch);

    // 5. 1:1 native-DPI dot-matrix typography ink overlay.
    let ink = load_ink(px, py, top_h, bot_h, th);
    var ink_emit = vec3<f32>(0.0);
    if (ink > 0.01) {
        let is_top = py < top_h;
        var ic = srgb_to_hdr(vec3<f32>(0.96, 0.72, 0.34));
        if (is_top && px < tw * 0.28) { ic = srgb_to_hdr(vec3<f32>(0.36, 0.95, 0.86)); }
        else if (is_top && px > tw * 0.82 && is_muted) { ic = srgb_to_hdr(vec3<f32>(1.00, 0.35, 0.22)); }
        ink_emit = ic * ink * select(0.92, 1.15, is_top);
    }

    // 6. 3-plane optical depth: 1.5 px mineral-glass ghost reflection + hex anode mesh + ZnO grain.
    let ghost_ink = load_ink(px - 1.5, py + 1.5, top_h, bot_h, th);
    let ghost_rta = eval_zone3_rta(px - 1.5, py + 1.5, gate, phos_g, punch) * gate;
    let mesh = mix(0.84, 1.00, smoothstep(0.03, 0.14, hex_mesh_edge_dist(vec2<f32>(px, py) * 0.28)));
    emit += ((phos + ink_emit) * mesh * zno_grain(px, py) + (ghost_rta + srgb_to_hdr(vec3<f32>(0.92, 0.70, 0.34)) * ghost_ink) * 0.055) * dim_g;

    let vx = (px / max(tw, 1.0)) * 2.0 - 1.0;
    let vy = (py / max(th, 1.0)) * 2.0 - 1.0;
    emit *= (1.0 - 0.14 * clamp(vx * vx * 0.65 + vy * vy * 0.85, 0.0, 1.0));
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(max(emit, vec3<f32>(0.0)), 1.0));
}
