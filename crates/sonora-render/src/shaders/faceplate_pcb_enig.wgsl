// Bespoke Photorealistic 2.5D Hardware Fascia: ENIG-32 CNC ESD Metrology Bench Jig & FR-4 Carrier
// Obsidian-anodized brushed aluminum open-frame fixture, 4 gold M3 hex standoffs with star washers,
// 3 gold 50-OHM SMA bulkhead coax connectors, 6-layer matte-black (#07090D) FR-4 carrier PCB,
// pcb_enig32_fab_silk.png stencil header, QFP-64 SL-3200BRT gold-brazed lid ASIC,
// +5V/HV gold toggle switch, 4-pos gold piano DIP bank, 3 gold-dome tact switches, 3 cermet trimpots & brass encoder.

struct PcbEnigUniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    bulkhead_rect: vec4<f32>,
    pcb_rect: vec4<f32>,
    header_rect: vec4<f32>,
    fab_silk_rect: vec4<f32>,
    frontend_rect: vec4<f32>,
    asic_rect: vec4<f32>,
    dip_bank_rect: vec4<f32>,
    disp_bezel_rect: vec4<f32>,
    disp_rect: vec4<f32>,
    trim_bay_rect: vec4<f32>,
    rail_toggle_rect: vec4<f32>,
    pll_led: vec4<f32>,
    ocxo_led: vec4<f32>,
    scale_and_hover: vec4<f32>, // [unit_s, hovered_btn, hovered_knob, power_on]
    dip_states: vec4<f32>,      // [peak_hold, trace_pulse, ghost_ref, pad_10db]
    flags: vec4<f32>,           // [bypass_on, enig_spec, via_halo, 0.0]
    standoffs: array<vec4<f32>, 4>,
    sma_jacks: array<vec4<f32>, 3>,
    fiducials: array<vec4<f32>, 3>,
    dip_rects: array<vec4<f32>, 4>,
    tact_rects: array<vec4<f32>, 3>,
    knobs: array<vec4<f32>, 4>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: PcbEnigUniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_fab: texture_2d<f32>;
@group(0) @binding(6) var s_mat: sampler;
@group(0) @binding(7) var t_mat_al: texture_2d<f32>;

struct VsOut { @builtin(position) pos: vec4<f32>, @location(0) uv: vec2<f32>, };

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> VsOut {
    let x = f32((vid << 1u) & 2u);
    let y = f32(vid & 2u);
    var out: VsOut;
    out.pos = vec4<f32>(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
    out.uv = vec2<f32>(x, y);
    return out;
}

const PI: f32 = 3.14159265;
fn sq(x: f32) -> f32 { return x * x; }

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32, cap: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.90);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    return clamp((-b + sqrt(max(b * b - 4.0 * a * c, 0.0))) / max(2.0 * a, 1.0e-5), 0.0, cap);
}

fn srgb_to_hdr(cs: vec3<f32>, cap: f32) -> vec3<f32> {
    let lin = vec3<f32>(srgb_ch_to_lin(cs.r), srgb_ch_to_lin(cs.g), srgb_ch_to_lin(cs.b));
    return min(vec3<f32>(aces_inv_ch(lin.r, cap), aces_inv_ch(lin.g, cap), aces_inv_ch(lin.b, cap)), vec3<f32>(cap));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn sd_hex(p: vec2<f32>, r: f32) -> f32 {
    let k = vec3<f32>(-0.8660254, 0.5, 0.5773503);
    var q = abs(p);
    q -= 2.0 * min(dot(k.xy, q), 0.0) * k.xy;
    q -= vec2<f32>(clamp(q.x, -k.z * r, k.z * r), r);
    return length(q) * sign(q.y);
}

fn sample_display_crisp(px: f32, py: f32, rect: vec4<f32>) -> vec3<f32> {
    let dims = textureDimensions(t_disp);
    let lx = px - rect.x;
    let ly = py - rect.y;
    let rw = max(rect.z, 1.0);
    let rh = max(rect.w, 1.0);
    if (abs(rw - f32(dims.x)) < 1.5 && abs(rh - f32(dims.y)) < 1.5) {
        let tx = clamp(i32(floor(lx)), 0, i32(dims.x) - 1);
        let ty = clamp(i32(floor(ly)), 0, i32(dims.y) - 1);
        return max(textureLoad(t_disp, vec2<i32>(tx, ty), 0).rgb, vec3<f32>(0.0));
    }
    let uv_d = vec2<f32>(clamp(lx / rw, 0.0, 1.0), clamp(ly / rh, 0.0, 1.0));
    return max(textureSampleLevel(t_disp, s_lin, uv_d, 0.0).rgb, vec3<f32>(0.0));
}

fn sample_deck_silk(px: f32, py: f32, deck: vec4<f32>) -> f32 {
    let dims = textureDimensions(t_silk);
    let ix = i32(floor(px - deck.x));
    let iy = i32(floor(py - deck.y));
    if (ix < 0 || ix >= i32(dims.x) || iy < 0 || iy >= i32(dims.y)) { return 0.0; }
    return clamp(textureLoad(t_silk, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn blend_decal(base_col: vec3<f32>, px: f32, py: f32, rect: vec4<f32>, s_pm: vec4<f32>, boost: f32) -> vec3<f32> {
    let u = (px - rect.x) / max(rect.z, 1.0);
    let v = (py - rect.y) / max(rect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4) * boost, vec3<f32>(0.0), vec3<f32>(0.96));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_rgb.r, 1.45), aces_inv_ch(lin_rgb.g, 1.45), aces_inv_ch(lin_rgb.b, 1.45));
        return base_col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return base_col;
}

fn sample_cavity_radiance(u_norm: f32) -> vec3<f32> {
    let z = clamp(u_norm, 0.0, 1.0) * 3.0;
    let i0 = u32(floor(z));
    let i1 = min(i0 + 1u, 3u);
    let c0 = u_fp.cavity_radiance[i0];
    let c1 = u_fp.cavity_radiance[i1];
    return mix(c0.rgb * c0.w, c1.rgb * c1.w, fract(z));
}

fn in_box(px: f32, py: f32, b: vec4<f32>) -> bool {
    return px >= b.x && px <= b.z && py >= b.y && py <= b.w;
}

fn shade_gold_standoff(base_col: vec3<f32>, px: f32, py: f32, st: vec4<f32>, s: f32) -> vec3<f32> {
    let p = vec2<f32>(px - st.x, py - st.y);
    let r = st.z;
    let d = length(p);
    if (d > r + 4.5 * s) { return base_col; }
    var col = base_col;
    let ang = atan2(p.y, p.x);
    let star = 0.5 + 0.5 * cos(ang * 12.0);
    if (d <= r * 1.15 && d > r * 0.72) {
        let tooth = smoothstep(0.35, 0.65, star);
        col = mix(col, srgb_to_hdr(vec3<f32>(0.58, 0.46, 0.22), 0.75), tooth * 0.85);
    }
    let dh = sd_hex(p, r * 0.72);
    if (dh <= 0.0) {
        let sheen = 0.65 + 0.35 * (-(p.y / r) * 0.6 - (p.x / r) * 0.4);
        let gold_s = mix(vec3<f32>(0.68, 0.52, 0.20), vec3<f32>(0.98, 0.86, 0.48), sheen);
        col = srgb_to_hdr(gold_s, 1.15);
        if (d < r * 0.34) {
            col = srgb_to_hdr(vec3<f32>(0.16, 0.13, 0.08), 0.25);
        }
    }
    return col;
}

fn shade_sma_jack(base_col: vec3<f32>, px: f32, py: f32, jack: vec4<f32>, s: f32) -> vec3<f32> {
    let p = vec2<f32>(px - jack.x, py - jack.y);
    let r = jack.z;
    let d = length(p);
    if (d > r + 4.0 * s) { return base_col; }
    var col = base_col;
    let dh = sd_hex(p, r * 0.90);
    if (dh <= 0.0) {
        let sh = 0.55 + 0.45 * (-(p.y / r) * 0.55 - (p.x / r) * 0.45);
        col = srgb_to_hdr(mix(vec3<f32>(0.58, 0.44, 0.18), vec3<f32>(0.96, 0.83, 0.42), sh), 1.15);
    }
    if (d < r * 0.66) {
        let thread_ring = 0.86 + 0.14 * cos(d / max(0.8 * s, 0.4) * PI);
        col = srgb_to_hdr(vec3<f32>(0.84, 0.68, 0.30) * thread_ring, 1.05);
    }
    if (d < r * 0.46) {
        // White PTFE coax dielectric sleeve.
        col = srgb_to_hdr(vec3<f32>(0.84, 0.85, 0.83), 0.95);
    }
    if (d < r * 0.19) {
        // Center gold pin socket.
        col = select(srgb_to_hdr(vec3<f32>(0.96, 0.82, 0.38), 1.15), srgb_to_hdr(vec3<f32>(0.10, 0.08, 0.04), 0.2), d < r * 0.08);
    }
    return col;
}

fn shade_qfp64_asic(base_col: vec3<f32>, px: f32, py: f32, ar: vec4<f32>, s: f32, spec_g: f32) -> vec3<f32> {
    let lead_pad = 16.0 * s;
    if (px < ar.x - lead_pad || px > ar.x + ar.z + lead_pad || py < ar.y - lead_pad || py > ar.y + ar.w + lead_pad) {
        return base_col;
    }
    var col = base_col;
    let c_gold_lo = vec3<f32>(0.62, 0.49, 0.20);
    let c_gold_hi = vec3<f32>(0.98, 0.88, 0.50);
    let acx = ar.x + ar.z * 0.5;
    let acy = ar.y + ar.w * 0.5;

    // 64 radial 24k ENIG gull-wing leads (16 per side).
    let pitch_x = (ar.z - 16.0 * s) / 16.0;
    let pitch_y = (ar.w - 16.0 * s) / 16.0;
    let on_x_span = px >= ar.x + 8.0 * s && px <= ar.x + ar.z - 8.0 * s;
    let on_y_span = py >= ar.y + 8.0 * s && py <= ar.y + ar.w - 8.0 * s;
    let lead_x_f = abs(fract((px - (ar.x + 8.0 * s)) / max(pitch_x, 1.0)) - 0.5);
    let lead_y_f = abs(fract((py - (ar.y + 8.0 * s)) / max(pitch_y, 1.0)) - 0.5);

    if (on_x_span && (py >= ar.y - 12.0 * s && py <= ar.y || py >= ar.y + ar.w && py <= ar.y + ar.w + 12.0 * s)) {
        if (lead_x_f < 0.24) {
            let dist_o = select(py - (ar.y + ar.w), ar.y - py, py < ar.y) / max(12.0 * s, 1.0);
            let leg = mix(c_gold_lo, c_gold_hi, 0.35 + 0.65 * sin(clamp(dist_o, 0.0, 1.0) * PI));
            col = srgb_to_hdr(clamp(leg * (0.75 + 0.25 * spec_g), vec3<f32>(0.0), vec3<f32>(1.0)), 1.15);
        }
    }
    if (on_y_span && (px >= ar.x - 12.0 * s && px <= ar.x || px >= ar.x + ar.z && px <= ar.x + ar.z + 12.0 * s)) {
        if (lead_y_f < 0.24) {
            let dist_o = select(px - (ar.x + ar.z), ar.x - px, px < ar.x) / max(12.0 * s, 1.0);
            let leg = mix(c_gold_lo, c_gold_hi, 0.35 + 0.65 * sin(clamp(dist_o, 0.0, 1.0) * PI));
            col = srgb_to_hdr(clamp(leg * (0.75 + 0.25 * spec_g), vec3<f32>(0.0), vec3<f32>(1.0)), 1.15);
        }
    }

    // Dark alumina ceramic QFP-64 package body.
    let sd_body = sd_round_box(vec2<f32>(px - acx, py - acy), ar.zw * 0.5, 4.0 * s);
    if (sd_body <= 0.0) {
        col = srgb_to_hdr(vec3<f32>(0.085, 0.090, 0.105), 0.35);
        if (sd_body > -2.5 * s) {
            col = srgb_to_hdr(vec3<f32>(0.16, 0.17, 0.19), 0.45);
        }
        // Pin-1 gold dot chamfer.
        if (length(vec2<f32>(px - (ar.x + 12.0 * s), py - (ar.y + 12.0 * s))) < 3.4 * s) {
            col = srgb_to_hdr(c_gold_hi, 1.15);
        }
        // Central 24k gold-brazed Kovar hermetic cavity lid.
        let sd_lid = sd_round_box(vec2<f32>(px - acx, py - acy), ar.zw * 0.36, 3.0 * s);
        if (sd_lid <= 0.0) {
            let sheen = 0.65 + 0.35 * sin(((px - acx) * 0.7 + (py - acy) * 0.9) / max(ar.z * 0.45, 1.0));
            let lid_s = mix(vec3<f32>(0.68, 0.53, 0.22), vec3<f32>(0.97, 0.87, 0.49), sheen) * (0.82 + 0.18 * spec_g);
            col = srgb_to_hdr(clamp(lid_s, vec3<f32>(0.0), vec3<f32>(0.98)), 1.25);
        }
    }
    return col;
}

fn shade_trimpot_or_encoder(base_col: vec3<f32>, px: f32, py: f32, knob: vec4<f32>, s: f32, is_enc: bool, is_hov: bool) -> vec3<f32> {
    let p = vec2<f32>(px - knob.x, py - knob.y);
    let r = knob.z;
    if (abs(p.x) > r + 8.0 * s || abs(p.y) > r + 8.0 * s) { return base_col; }
    var col = base_col;
    if (!is_enc) {
        // Bourns royal-blue square multi-turn cermet trimpot housing.
        let sd_sq = sd_round_box(p, vec2<f32>(r * 1.12, r * 1.12), 3.0 * s);
        if (sd_sq <= 0.0) {
            let top_l = 0.92 + 0.16 * (-(p.y / r) * 0.55);
            let h_add = select(0.0, 0.07, is_hov);
            col = srgb_to_hdr(clamp(vec3<f32>(0.07, 0.24, 0.52) * top_l + h_add, vec3<f32>(0.0), vec3<f32>(0.8)), 0.72);
            if (sd_sq > -1.8 * s) { col *= 0.70; }
        }
        let d = length(p);
        if (d <= r * 0.76) {
            // Slotted 24k brass rotor screw rotating with knob.w.
            let ang = -2.35 + knob.w * 4.70;
            let dir = vec2<f32>(cos(ang), sin(ang));
            let perp = abs(p.x * (-dir.y) + p.y * dir.x);
            let grad = 0.70 + 0.30 * (-(p.y / r) * 0.6 - (p.x / r) * 0.3);
            col = srgb_to_hdr(mix(vec3<f32>(0.68, 0.52, 0.20), vec3<f32>(0.98, 0.87, 0.46), grad), 1.18);
            if (perp < max(2.2 * s, 1.0) && d < r * 0.66) {
                col = srgb_to_hdr(vec3<f32>(0.14, 0.10, 0.04), 0.20);
            }
            if (dot(p, dir) > r * 0.28 && dot(p, dir) < r * 0.72 && perp < max(1.8 * s, 0.9)) {
                col = srgb_to_hdr(vec3<f32>(1.00, 0.96, 0.76), 1.25);
            }
        }
    } else {
        // Larger diamond-knurled 24k brass/gold bench rotary encoder (INPUT LEVEL).
        let d = length(p);
        let sh_d = length(vec2<f32>(p.x - 1.5 * s, p.y - 3.2 * s));
        col *= (1.0 - 0.46 * (1.0 - smoothstep(r * 0.82, r + 7.0 * s, sh_d)));
        if (d <= r) {
            let ang = atan2(p.y, p.x);
            let knurl = 0.5 + 0.5 * cos(ang * 44.0);
            let rim = smoothstep(r * 0.74, r * 0.96, d);
            let grad = 0.72 + 0.28 * (-(p.y / r) * 0.62 - (p.x / r) * 0.32);
            let hov_add = select(0.0, 0.06, is_hov);
            let cap = mix(vec3<f32>(0.58, 0.45, 0.18), vec3<f32>(0.96, 0.84, 0.44), grad) * (1.0 - rim * 0.28 * (1.0 - knurl)) + hov_add;
            col = srgb_to_hdr(clamp(cap, vec3<f32>(0.0), vec3<f32>(0.98)), 1.22);
            let p_ang = -2.35 + knob.w * 4.70;
            let dir = vec2<f32>(cos(p_ang), sin(p_ang));
            let proj = dot(p, dir);
            let perp = abs(p.x * (-dir.y) + p.y * dir.x);
            if (proj > r * 0.18 && proj < r * 0.86 && perp < max(1.6 * s, 0.9)) {
                col = srgb_to_hdr(vec3<f32>(0.10, 0.08, 0.04), 0.18);
            }
        }
    }
    return col;
}

@fragment
fn fs_main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let px = pos.x;
    let py = pos.y;
    if (u_fp.canvas_and_mode.w < 0.5) {
        return vec4<f32>(sample_display_crisp(px, py, u_fp.disp_rect), 1.0);
    }

    let deck = u_fp.deck_rect;
    let s = max(u_fp.scale_and_hover.x, 0.22);
    let hover_b = i32(round(u_fp.scale_and_hover.y));
    let hover_k = i32(round(u_fp.scale_and_hover.z));
    let power_on = u_fp.scale_and_hover.w > 0.5;
    let bypass_on = u_fp.flags.x > 0.5;
    let enig_spec = clamp(u_fp.flags.y, 0.25, 1.80);

    // Uniform-control-flow texture fetches for strict WGSL derivative compliance.
    let f_uv = vec2<f32>((px - u_fp.fab_silk_rect.x) / max(u_fp.fab_silk_rect.z, 1.0), (py - u_fp.fab_silk_rect.y) / max(u_fp.fab_silk_rect.w, 1.0));
    let f_pm = textureSample(t_decal_fab, s_decal, clamp(f_uv, vec2<f32>(0.0), vec2<f32>(1.0)));
    let mat_al = textureSample(t_mat_al, s_mat, vec2<f32>(px / (260.0 * s), py / (260.0 * s)));
    let silk = sample_deck_silk(px, py, deck);

    // Dark ESD studio bench mat backdrop.
    let bg_v = clamp(py / max(u_fp.canvas_and_mode.y, 1.0), 0.0, 1.0);
    var col = srgb_to_hdr(mix(vec3<f32>(0.055, 0.064, 0.078), vec3<f32>(0.022, 0.026, 0.032), bg_v), 0.36);

    let d_cx = deck.x + deck.z * 0.5;
    let d_cy = deck.y + deck.w * 0.5;
    let sd_deck = sd_round_box(vec2<f32>(px - d_cx, py - d_cy), deck.zw * 0.5, 12.0 * s);
    let sd_sh = sd_round_box(vec2<f32>(px - d_cx, py - (d_cy + 13.0 * s)), deck.zw * 0.506, 14.0 * s);
    col *= (1.0 - 0.65 * (1.0 - smoothstep(-2.0 * s, 26.0 * s, sd_sh)));

    if (sd_deck <= 0.0) {
        // CNC-machined obsidian-anodized brushed aluminum ESD metrology jig.
        let lum = dot(mat_al.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
        let brush = (clamp(lum / 0.24, 0.80, 1.22) - 1.0) * 0.28;
        let bevel = smoothstep(8.0 * s, 0.0, -sd_deck) * 0.06;
        let rail_srgb = clamp(vec3<f32>(0.115, 0.126, 0.148) * (1.0 + brush) + bevel, vec3<f32>(0.06, 0.07, 0.08), vec3<f32>(0.26, 0.28, 0.32));
        col = srgb_to_hdr(rail_srgb, 0.55);

        // Left CNC bulkhead rail + 3 gold-machined 50-OHM SMA coax connectors.
        let bh = u_fp.bulkhead_rect;
        if (px >= bh.x && px <= bh.x + bh.z && py >= bh.y && py <= bh.y + bh.w) {
            col = srgb_to_hdr(vec3<f32>(0.14, 0.15, 0.175) * (1.0 + brush * 0.7), 0.52);
        }
        for (var ji: i32 = 0; ji < 3; ji = ji + 1) {
            col = shade_sma_jack(col, px, py, u_fp.sma_jacks[ji], s);
        }

        // Clamped 6-layer Ultra-Matte Black (#07090D) FR-4 carrier PCB.
        let pr = u_fp.pcb_rect;
        let sd_pcb = sd_round_box(vec2<f32>(px - (pr.x + pr.z * 0.5), py - (pr.y + pr.w * 0.5)), pr.zw * 0.5, 5.0 * s);
        if (sd_pcb <= 0.0) {
            let weave = 0.5 + 0.5 * sin(px / max(1.6 * s, 0.8)) * sin(py / max(1.6 * s, 0.8));
            col = srgb_to_hdr(vec3<f32>(0.028, 0.036, 0.052) * (0.85 + 0.30 * weave), 0.22);
            // Perimeter 24k ENIG RF guard border.
            if (sd_pcb > -3.0 * s) {
                col = srgb_to_hdr(vec3<f32>(0.76, 0.60, 0.26), 0.90);
            }
            // IPC optical fiducial targets.
            for (var fi: i32 = 0; fi < 3; fi = fi + 1) {
                let fd = length(vec2<f32>(px - u_fp.fiducials[fi].x, py - u_fp.fiducials[fi].y));
                let fr = u_fp.fiducials[fi].z;
                if (fd < fr * 1.45 && fd > fr * 0.62) {
                    col = srgb_to_hdr(vec3<f32>(0.015, 0.020, 0.028), 0.14);
                } else if (fd <= fr * 0.62) {
                    col = srgb_to_hdr(vec3<f32>(0.92, 0.78, 0.38), 1.05);
                }
            }

            // Fabrication header bar with pcb_enig32_fab_silk.png stencil.
            let hr = u_fp.header_rect;
            if (px >= hr.x && px <= hr.x + hr.z && py >= hr.y && py <= hr.y + hr.w) {
                col = srgb_to_hdr(vec3<f32>(0.022, 0.028, 0.042), 0.18);
                if (py >= hr.y + hr.w - max(1.5 * s, 0.8)) {
                    col = srgb_to_hdr(vec3<f32>(0.78, 0.63, 0.28), 0.85);
                }
                col = blend_decal(col, px, py, u_fp.fab_silk_rect, f_pm, 1.18);
            }

            // Left front-end analog/DSP carrier section.
            let fe = u_fp.frontend_rect;
            if (px >= fe.x && px <= fe.x + fe.z && py >= fe.y && py <= fe.y + fe.w) {
                // Matched 0603 decoupling capacitor banks flanking the QFP-64 ASIC.
                for (var ci: i32 = 0; ci < 5; ci = ci + 1) {
                    let cy_cap = u_fp.asic_rect.y + (12.0 + f32(ci) * 22.0) * s;
                    for (var side: i32 = 0; side < 2; side = side + 1) {
                        let cx_cap = select(fe.x + 17.0 * s, u_fp.asic_rect.x + u_fp.asic_rect.z + 24.0 * s, side == 1);
                        let dx_c = abs(px - cx_cap);
                        let dy_c = abs(py - cy_cap);
                        if (dx_c < 7.0 * s && dy_c < 4.2 * s) {
                            col = select(
                                srgb_to_hdr(vec3<f32>(0.48, 0.34, 0.20), 0.55),
                                srgb_to_hdr(vec3<f32>(0.88, 0.74, 0.38), 1.05),
                                dx_c > 4.2 * s,
                            );
                        }
                    }
                }
                // +5V / HV RAIL miniature gold toggle switch.
                let rt = u_fp.rail_toggle_rect;
                let rtc = vec2<f32>((rt.x + rt.z) * 0.5, (rt.y + rt.w) * 0.5);
                let rd_t = length(vec2<f32>(px - rtc.x, py - rtc.y));
                if (rd_t <= 14.0 * s) {
                    col = srgb_to_hdr(mix(vec3<f32>(0.58, 0.46, 0.20), vec3<f32>(0.94, 0.80, 0.42), 0.5), 1.05);
                }
                let bat_y = select(rtc.y + 8.0 * s, rtc.y - 8.0 * s, power_on);
                let d_bat = length(vec2<f32>((px - rtc.x) * 1.15, (py - bat_y) * 0.85));
                if (d_bat < 6.8 * s) {
                    let hov_b = select(0.0, 0.12, hover_b == 0);
                    col = srgb_to_hdr(vec3<f32>(0.98, 0.86, 0.48) + hov_b, 1.30);
                }

                // Emerald PLL LOCK & amber OCXO 0603 SMD LEDs.
                for (var li: i32 = 0; li < 2; li = li + 1) {
                    let lp = select(u_fp.ocxo_led, u_fp.pll_led, li == 0);
                    let d_l = length(vec2<f32>(px - lp.x, py - lp.y));
                    let on_c = select(vec3<f32>(1.00, 0.68, 0.16), vec3<f32>(0.12, 0.96, 0.50), li == 0);
                    let off_c = select(vec3<f32>(0.18, 0.12, 0.05), vec3<f32>(0.05, 0.16, 0.10), li == 0);
                    if (d_l <= lp.z) {
                        col = srgb_to_hdr(mix(off_c, on_c, lp.w), 1.35);
                    } else if (d_l < lp.z * 2.5 && lp.w > 0.05) {
                        col += on_c * exp(-(d_l - lp.z) / max(3.0 * s, 1.0)) * 0.35 * lp.w;
                    }
                }

                // QFP-64 DSP ASIC (SL-3200BRT) with gold-brazed lid.
                col = shade_qfp64_asic(col, px, py, u_fp.asic_rect, s, enig_spec);

                // 4-position gold piano DIP-switch bank (SW1).
                let db = u_fp.dip_bank_rect;
                if (px >= db.x && px <= db.x + db.z && py >= db.y && py <= db.y + db.w) {
                    col = srgb_to_hdr(vec3<f32>(0.10, 0.11, 0.13), 0.34);
                    if (px < db.x + 2.0 * s || px > db.x + db.z - 2.0 * s || py < db.y + 2.0 * s || py > db.y + db.w - 2.0 * s) {
                        col = srgb_to_hdr(vec3<f32>(0.80, 0.64, 0.26), 0.90);
                    }
                    for (var di: i32 = 0; di < 4; di = di + 1) {
                        let dr = u_fp.dip_rects[di];
                        let dcx = (dr.x + dr.z) * 0.5;
                        if (abs(px - dcx) < 8.5 * s && (py < db.y + 6.5 * s || py > db.y + db.w - 6.5 * s)) {
                            col = srgb_to_hdr(vec3<f32>(0.90, 0.74, 0.34), 1.02);
                        }
                        if (in_box(px, py, dr)) {
                            let is_on = u_fp.dip_states[di] > 0.5;
                            let hov_d = hover_b == (1 + di);
                            col = srgb_to_hdr(vec3<f32>(0.032, 0.036, 0.044), 0.16);
                            let mid_y = (dr.y + dr.w) * 0.5;
                            let y_rk0 = select(mid_y + 1.0 * s, dr.y + 4.0 * s, is_on);
                            let y_rk1 = select(dr.w - 4.0 * s, mid_y - 1.0 * s, is_on);
                            if (px >= dr.x + 9.0 * s && px <= dr.z - 9.0 * s && py >= y_rk0 && py <= y_rk1) {
                                let rk_u = clamp((py - y_rk0) / max(y_rk1 - y_rk0, 1.0), 0.0, 1.0);
                                let bevel = select(0.78 + 0.24 * (1.0 - rk_u), 0.84 + 0.20 * (1.0 - rk_u), is_on);
                                let ridge = select(1.0, 0.82, abs(rk_u - 0.5) < 0.09);
                                let base_rk = select(vec3<f32>(0.86, 0.88, 0.90), vec3<f32>(0.98, 0.95, 0.84), hov_d);
                                col = srgb_to_hdr(clamp(base_rk * bevel * ridge, vec3<f32>(0.0), vec3<f32>(0.98)), 1.12);
                            }
                        }
                    }
                }

                // 3 tactile gold-dome PCB micro-switches.
                for (var ti: i32 = 0; ti < 3; ti = ti + 1) {
                    let tr = u_fp.tact_rects[ti];
                    if (in_box(px, py, tr)) {
                        let tc = vec2<f32>((tr.x + tr.z) * 0.5, (tr.y + tr.w) * 0.5);
                        let is_h = hover_b == (5 + ti);
                        let base_sw = select(vec3<f32>(0.10, 0.11, 0.13), vec3<f32>(0.24, 0.19, 0.10), ti == 2 && bypass_on);
                        col = srgb_to_hdr(base_sw + select(0.0, 0.06, is_h), 0.45);
                        let dd = length(vec2<f32>(px - tc.x, py - tc.y));
                        let dr_dome = min(tr.z - tr.x, tr.w - tr.y) * 0.34;
                        if (dd <= dr_dome) {
                            let dome_g = 0.58 + 0.42 * (1.0 - dd / max(dr_dome, 1.0));
                            col = srgb_to_hdr(mix(vec3<f32>(0.68, 0.52, 0.20), vec3<f32>(1.00, 0.91, 0.52), dome_g), 1.25);
                        }
                    }
                }
            }

            // Right-center display cutout framed by 24k gold guard bezel + cavity radiosity.
            let bz = u_fp.disp_bezel_rect;
            let dr = u_fp.disp_rect;
            if (px >= bz.x && px <= bz.x + bz.z && py >= bz.y && py <= bz.y + bz.w) {
                col = srgb_to_hdr(vec3<f32>(0.04, 0.048, 0.062), 0.25);
                let edge_d = min(min(abs(px - dr.x), abs(px - (dr.x + dr.z))), min(abs(py - dr.y), abs(py - (dr.y + dr.w))));
                if (edge_d < 3.0 * s) {
                    col = srgb_to_hdr(vec3<f32>(0.84, 0.68, 0.30), 0.92);
                }
                let rad_u = clamp((px - dr.x) / max(dr.z, 1.0), 0.0, 1.0);
                col += sample_cavity_radiance(rad_u) * exp(-edge_d / max(10.0 * s, 2.0)) * 0.14 * select(0.0, 1.0, power_on);
                if (px >= dr.x && px <= dr.x + dr.z && py >= dr.y && py <= dr.y + dr.w) {
                    col = sample_display_crisp(px, py, dr);
                }
            }

            // Bottom trimpot & bench encoder bay.
            let tb = u_fp.trim_bay_rect;
            if (px >= tb.x && px <= tb.x + tb.z && py >= tb.y && py <= tb.y + tb.w) {
                col = srgb_to_hdr(vec3<f32>(0.025, 0.032, 0.045), 0.20);
                for (var ki: i32 = 0; ki < 4; ki = ki + 1) {
                    col = shade_trimpot_or_encoder(col, px, py, u_fp.knobs[ki], s, ki == 3, hover_k == ki);
                }
            }
        }

        // Overlay crisp silkscreen across entire fixture outside display cutout.
        // Use dark laser-etched ink on the bright gold QFP-64 cavity lid for crisp contrast.
        let dr_out = u_fp.disp_rect;
        if (!(px >= dr_out.x && px <= dr_out.x + dr_out.z && py >= dr_out.y && py <= dr_out.y + dr_out.w) && silk > 1.0e-3) {
            let ar = u_fp.asic_rect;
            let acx = ar.x + ar.z * 0.5;
            let acy = ar.y + ar.w * 0.5;
            let on_gold_lid = sd_round_box(vec2<f32>(px - acx, py - acy), ar.zw * 0.36, 3.0 * s) <= 0.0;
            let ink_srgb = select(vec3<f32>(0.92, 0.85, 0.62), vec3<f32>(0.12, 0.09, 0.04), on_gold_lid);
            col = mix(col, srgb_to_hdr(ink_srgb, 1.05), silk * 0.94);
        }

        // 4 corner gold-plated M3 hex standoffs with toothed star-ground washers.
        for (var si: i32 = 0; si < 4; si = si + 1) {
            col = shade_gold_standoff(col, px, py, u_fp.standoffs[si], s);
        }
    }

    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(4.5)), 1.0);
}
