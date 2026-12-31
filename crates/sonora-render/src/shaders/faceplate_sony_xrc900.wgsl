// Bespoke Photorealistic 2.5D Dual-DIN Shader: Sony Mobile ES XR-C900 + XDP-4000X
// Outer electrolytic copper-plated shield collar (#B86234, chamfer #EA9D6C, groove #5C2A12),
// two stacked warm titanium-gunmetal (#23262C) brushed aluminum 1-DIN faceplates separated by a 4px shadow seam,
// stepped rotary encoder with Amber/Emerald halo, Laser-Amorphous cassette bay (CPU silence-locked reels),
// UniLink optical dot-matrix sub-readout, 4 tactile keys, lower-left 3-plane VFD with 4-zone cavity radiosity,
// and 10 sculpted 2.5D interactive faders with Amber/Emerald LED light-pipe center slits.

struct SonyXrC900Uniform {
    canvas_and_mode: vec4<f32>,  // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    deck_rect: vec4<f32>,        // [dx, dy, dw, dh]
    upper_fascia: vec4<f32>,     // [x, y, w, h]
    lower_fascia: vec4<f32>,     // [x, y, w, h]
    sony_badge_rect: vec4<f32>,  // [x, y, w, h]
    mobile_es_rect: vec4<f32>,   // [x, y, w, h]
    win_bezel_rect: vec4<f32>,   // [x, y, w, h]
    tape_rect: vec4<f32>,        // [x, y, w, h]
    unilink_rect: vec4<f32>,     // [x, y, w, h]
    vfd_bezel_rect: vec4<f32>,   // [x, y, w, h]
    vfd_rect: vec4<f32>,         // [x, y, w, h]
    fader_bank_rect: vec4<f32>,  // [x, y, w, h]
    knob_vol: vec4<f32>,         // [cx, cy, r, vol_norm]
    optics: vec4<f32>,           // [unit_s, reel_phase_rad, audio_energy, split_y]
    state_a: vec4<f32>,          // [illum_mode, dsp_mode, direct_vol_01, preset_code]
    interact: vec4<f32>,         // [hover_btn, hover_knob, hover_fader, drag_fader]
    fader_geom: vec4<f32>,       // [y_top, y_bot, cap_w, cap_h]
    fader_x: array<vec4<f32>, 3>,
    fader_db: array<vec4<f32>, 3>,
    buttons: array<vec4<f32>, 4>,
    btn_states: array<vec4<f32>, 4>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SonyXrC900Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_sony: texture_2d<f32>;
@group(0) @binding(6) var t_decal_es: texture_2d<f32>;
@group(0) @binding(7) var s_mat: sampler;
@group(0) @binding(8) var t_mat_al_silver: texture_2d<f32>;
@group(0) @binding(9) var t_mat_al_black: texture_2d<f32>;

struct VsOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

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
const COPPER_CAP: f32 = 0.90;
const GUNMETAL_CAP: f32 = 0.42;

fn sq(x: f32) -> f32 { return x * x; }

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

fn aces_inv_ch(y_in: f32, cap: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.88);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    let disc = max(b * b - 4.0 * a * c, 0.0);
    return clamp((-b + sqrt(disc)) / max(2.0 * a, 1.0e-5), 0.0, cap);
}

fn srgb_to_hdr_cap(c_srgb: vec3<f32>, cap: f32) -> vec3<f32> {
    let lin = vec3<f32>(srgb_ch_to_lin(c_srgb.r), srgb_ch_to_lin(c_srgb.g), srgb_ch_to_lin(c_srgb.b));
    return min(vec3<f32>(aces_inv_ch(lin.r, cap), aces_inv_ch(lin.g, cap), aces_inv_ch(lin.b, cap)), vec3<f32>(cap));
}

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn ggx_spec(n: vec3<f32>, v: vec3<f32>, l: vec3<f32>, rough: f32) -> f32 {
    let h = normalize(v + l);
    let ndh = max(dot(n, h), 0.0);
    let ndl = max(dot(n, l), 0.0);
    let a = rough * rough;
    let a2 = a * a;
    let d = ndh * ndh * (a2 - 1.0) + 1.0;
    return (a2 / max(PI * d * d, 1.0e-5)) * ndl;
}

fn read10(arr: array<vec4<f32>, 3>, i: i32) -> f32 {
    let idx = clamp(i, 0, 9);
    let g = arr[idx / 4];
    let s = idx % 4;
    if (s == 0) { return g.x; }
    if (s == 1) { return g.y; }
    if (s == 2) { return g.z; }
    return g.w;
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
    return max(textureSampleLevel(t_disp, s_lin, vec2<f32>(clamp(lx / rw, 0.0, 1.0), clamp(ly / rh, 0.0, 1.0)), 0.0).rgb, vec3<f32>(0.0));
}

fn sample_deck_silk(px: f32, py: f32, deck: vec4<f32>) -> f32 {
    let dims = textureDimensions(t_silk);
    let ix = i32(floor(px - deck.x));
    let iy = i32(floor(py - deck.y));
    if (ix < 0 || ix >= i32(dims.x) || iy < 0 || iy >= i32(dims.y)) { return 0.0; }
    return clamp(textureLoad(t_silk, vec2<i32>(ix, iy), 0).r, 0.0, 1.0);
}

fn snap_decal_rect(rect: vec4<f32>, tex: texture_2d<f32>) -> vec4<f32> {
    if (rect.z <= 1.0 || rect.w <= 1.0) { return vec4<f32>(0.0); }
    let dims = textureDimensions(tex);
    let ar = f32(dims.x) / max(f32(dims.y), 1.0);
    let dh = max(round(rect.w), 1.0);
    return vec4<f32>(round(rect.x), round(rect.y), max(dh * ar, 1.0), dh);
}

fn decal_uv(px: f32, py: f32, srect: vec4<f32>) -> vec2<f32> {
    return vec2<f32>((px - srect.x) / max(srect.z, 1.0), (py - srect.y) / max(srect.w, 1.0));
}

fn blend_decal(base_col: vec3<f32>, px: f32, py: f32, srect: vec4<f32>, s_pm: vec4<f32>, sh_a: f32) -> vec3<f32> {
    var col = base_col;
    let su = (px - srect.x) / max(srect.z, 1.0);
    let sv = (py - 1.5 - srect.y) / max(srect.w, 1.0);
    if (su >= 0.0 && su <= 1.0 && sv >= 0.0 && sv <= 1.0) {
        col *= (1.0 - clamp(sh_a * 0.50, 0.0, 0.62));
    }
    let u = (px - srect.x) / max(srect.z, 1.0);
    let v = (py - srect.y) / max(srect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4), vec3<f32>(0.0), vec3<f32>(0.86));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_rgb.r, 0.92), aces_inv_ch(lin_rgb.g, 0.92), aces_inv_ch(lin_rgb.b, 0.92));
        col = col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return min(col, vec3<f32>(0.94));
}

fn sample_cavity_radiance(u_norm: f32) -> vec3<f32> {
    let z = clamp(u_norm, 0.0, 1.0) * 3.0;
    let i0 = u32(floor(z));
    let i1 = min(i0 + 1u, 3u);
    let f = fract(z);
    let c0 = u_fp.cavity_radiance[i0];
    let c1 = u_fp.cavity_radiance[i1];
    return mix(c0.rgb * c0.w, c1.rgb * c1.w, f);
}

// Electrolytic copper-plated outer reference shield collar (#B86234, highlight #EA9D6C, groove #5C2A12).
fn shade_copper_collar(px: f32, py: f32, deck: vec4<f32>, s: f32, al_tex: vec4<f32>, al_grad: vec2<f32>) -> vec3<f32> {
    let u = clamp((px - deck.x) / max(deck.z, 1.0), 0.0, 1.0);
    let v = clamp((py - deck.y) / max(deck.w, 1.0), 0.0, 1.0);
    let c_groove = srgb_to_hdr_cap(vec3<f32>(0.361, 0.165, 0.071), COPPER_CAP); // #5C2A12
    let c_base = srgb_to_hdr_cap(vec3<f32>(0.722, 0.384, 0.204), COPPER_CAP);   // #B86234
    let c_hi = srgb_to_hdr_cap(vec3<f32>(0.918, 0.616, 0.424), COPPER_CAP);     // #EA9D6C
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let al_ratio = clamp(al_lum / 0.0162, 0.72, 1.28);
    let grain = (al_ratio - 1.0) * 0.28 + (al_tex.a - 0.5) * 0.10;
    let sheen = 0.62 + 0.32 * exp(-sq((v - 0.14) * 2.1)) + 0.20 * exp(-sq((u - 0.24) * 2.4)) - 0.22 * pow(v, 1.5);
    var col = mix(c_groove, c_base, clamp(sheen, 0.0, 1.0));
    col = mix(col, c_hi, clamp((sheen - 0.78) * 1.9, 0.0, 1.0)) * (1.0 + grain);
    let n_cu = normalize(vec3<f32>(-al_grad.x * 0.25, -al_grad.y * 1.8, 1.0));
    col += c_hi * (pow(max(dot(n_cu, normalize(vec3<f32>(-0.24, -0.58, 1.78))), 0.0), 20.0) * 0.06);
    let top_hi = exp(-sq((py - deck.y - 1.2) / max(0.9 * s * 0.6, 0.8)));
    let left_hi = exp(-sq((px - deck.x - 1.2) / max(0.9 * s * 0.6, 0.8)));
    let bot_ao = smoothstep(4.0 * s, 0.0, (deck.y + deck.w) - py);
    let right_ao = smoothstep(4.0 * s, 0.0, (deck.x + deck.z) - px);
    col += c_hi * (top_hi * 0.36 + left_hi * 0.22);
    col *= (1.0 - 0.40 * max(bot_ao, right_ao));
    return clamp(col, vec3<f32>(0.0), vec3<f32>(COPPER_CAP));
}

// Warm titanium-gunmetal brushed aluminum (#23262C) with bounded micro-groove shading (zero white speckles).
fn shade_gunmetal_fascia(px: f32, py: f32, rect: vec4<f32>, s: f32, al_tex: vec4<f32>, al_grad: vec2<f32>) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let base = srgb_to_hdr_cap(vec3<f32>(0.137, 0.149, 0.173), GUNMETAL_CAP); // #23262C
    let al_lum = dot(al_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let al_ratio = clamp(al_lum / 0.0162, 0.70, 1.32);
    let grain = (al_ratio - 1.0) * 0.34 + (al_tex.a - 0.5) * 0.10;
    let sheen = 0.018 * exp(-sq((u * 0.65 + v * 0.45 - 0.38) * 2.8)) + 0.014 * exp(-sq((v - 0.10) * 4.0));
    var col = base * (1.0 + grain) + vec3<f32>(0.80, 0.76, 0.70) * sheen;
    let n_al = normalize(vec3<f32>(-al_grad.x * 0.28, -al_grad.y * 1.9, 1.0));
    col += vec3<f32>(0.014, 0.015, 0.018) * clamp(pow(max(dot(n_al, normalize(vec3<f32>(-0.22, -0.58, 1.78))), 0.0), 22.0), 0.0, 0.45);
    let top_hi = exp(-sq((py - rect.y - 1.0) / max(0.8 * s * 0.6, 0.7)));
    let bot_ao = smoothstep(3.5 * s, 0.0, (rect.y + rect.w) - py);
    col += vec3<f32>(0.10, 0.095, 0.090) * top_hi * 0.28;
    col *= (1.0 - 0.28 * bot_ao);
    return clamp(col, vec3<f32>(0.0), vec3<f32>(GUNMETAL_CAP));
}

fn shade_cassette_bay(px: f32, py: f32, tr: vec4<f32>, s: f32, reel_phase: f32, accent: vec3<f32>) -> vec3<f32> {
    var col = srgb_to_hdr_cap(vec3<f32>(0.024, 0.028, 0.039), 0.08); // #06070A smoked glass
    let r_cy = tr.y + tr.w * 0.43;
    let l_cx = tr.x + tr.z * 0.28;
    let r_cx = tr.x + tr.z * 0.72;
    let pack_r = min(tr.w * 0.34, tr.z * 0.19);
    let hub_r = pack_r * 0.46;

    // Subtle dark oxide tape bridge ribbon
    if (py > r_cy - pack_r * 0.18 && py < r_cy + pack_r * 0.18 && px > l_cx && px < r_cx) {
        col = mix(col, vec3<f32>(0.015, 0.012, 0.010), 0.65);
    }

    // Twin precision 6-spline machined brass/gunmetal cassette reel hubs (CPU silence-locked phase!)
    for (var ri = 0; ri < 2; ri = ri + 1) {
        let rc = vec2<f32>(select(l_cx, r_cx, ri == 1), r_cy);
        let rp = vec2<f32>(px, py) - rc;
        let d = length(rp);
        let pack_outer = pack_r * select(1.06, 0.90, ri == 1);
        if (d < pack_outer + 2.0) {
            let pm = 1.0 - smoothstep(-0.5, 0.5, d - pack_outer);
            let rings = 0.85 + 0.15 * sin(d * 2.1);
            let oxide = vec3<f32>(0.032, 0.022, 0.016) * rings;
            col = mix(col, oxide, pm);
        }
        if (d < hub_r + 1.5) {
            let hm = 1.0 - smoothstep(-0.5, 0.5, d - hub_r);
            let ang = atan2(rp.y, rp.x) - reel_phase;
            let spline = smoothstep(0.32, 0.55, cos(ang * 6.0));
            let inner_ring = 1.0 - smoothstep(hub_r * 0.62, hub_r * 0.72, d);
            let rim = 1.0 - smoothstep(hub_r * 0.80, hub_r * 0.96, d);
            let brass = srgb_to_hdr_cap(vec3<f32>(0.68, 0.50, 0.30), 0.72);
            let gun = srgb_to_hdr_cap(vec3<f32>(0.24, 0.25, 0.28), 0.45);
            var h_col = mix(gun, brass, (1.0 - inner_ring) * 0.72 + rim * 0.45);
            if (d > hub_r * 0.34 && d < hub_r * 0.76) {
                h_col = mix(h_col, brass * 1.15, spline * 0.85);
            }
            if (d < hub_r * 0.30) {
                h_col = vec3<f32>(0.008, 0.009, 0.012);
            }
            col = mix(col, h_col, hm);
        }
    }

    // Brushed copper head-shield bridge at bottom center
    let hb = vec4<f32>(tr.x + tr.z * 0.24, tr.y + tr.w * 0.67, tr.z * 0.52, tr.w * 0.14);
    let d_hb = sd_round_box(vec2<f32>(px, py) - (hb.xy + hb.zw * 0.5), hb.zw * 0.5, 2.0 * s);
    if (d_hb < 1.0) {
        let hbm = 1.0 - smoothstep(-0.5, 0.5, d_hb);
        let cu = srgb_to_hdr_cap(vec3<f32>(0.72, 0.39, 0.22), COPPER_CAP);
        let sheen = 0.72 + 0.28 * exp(-sq(((py - hb.y) / max(hb.w, 1.0) - 0.28) * 3.0));
        col = mix(col, cu * sheen * 0.65, hbm);
        let slit = 1.0 - smoothstep(0.4, 1.2, abs(py - (hb.y + hb.w * 0.5)));
        if (abs(px - (hb.x + hb.z * 0.5)) < hb.z * 0.22) {
            col += accent * 0.35 * slit;
        }
    }
    return col;
}

fn shade_volume_encoder(base_col: vec3<f32>, px: f32, py: f32, k: vec4<f32>, s: f32, accent: vec3<f32>, is_hov: bool) -> vec3<f32> {
    var col = base_col;
    let p = vec2<f32>(px - k.x, py - k.y);
    let d = length(p);
    let r = k.z;
    if (r < 4.0 || d > r + 13.0 * s) { return col; }
    // Recessed well + translucent Amber/Emerald illumination halo ring
    let well_r = r + 7.5 * s;
    if (d < well_r + 2.0 * s) {
        col = mix(col, vec3<f32>(0.004, 0.005, 0.007), smoothstep(well_r + 1.5 * s, well_r - 0.6 * s, d) * 0.90);
    }
    let halo_mid = r + 3.6 * s;
    let halo_dist = abs(d - halo_mid);
    let halo_core = 1.0 - smoothstep(1.4 * s, 2.5 * s, halo_dist);
    let halo_spill = exp(-max(halo_dist - 1.6 * s, 0.0) / max(3.4 * s, 1.5)) * 0.24;
    col += accent * (halo_core * select(1.15, 1.38, is_hov) + halo_spill);

    let body_m = 1.0 - smoothstep(-0.5, 0.5, d - r);
    if (body_m > 0.001) {
        let ang = atan2(p.y, p.x);
        let l_key = normalize(vec3<f32>(-0.34, -0.58, 0.74));
        let face_r = r * 0.76;
        let knurl = 0.5 + 0.5 * cos(ang * 48.0);
        let base_g = srgb_to_hdr_cap(vec3<f32>(0.21, 0.23, 0.26), GUNMETAL_CAP);
        var kc = base_g;
        if (d >= face_r) {
            let rad_d = normalize(select(vec2<f32>(1.0, 0.0), p, d > 1.0e-3));
            let n = normalize(vec3<f32>(rad_d * 0.76, 0.65));
            let diff = 0.34 + 0.66 * max(dot(n, l_key), 0.0);
            let spec = ggx_spec(n, vec3<f32>(0.0, 0.0, 1.0), l_key, 0.22) * 0.26;
            kc = base_g * diff * (0.78 + 0.32 * knurl) + vec3<f32>(spec * 0.55);
        } else {
            let step_ring = 0.90 + 0.10 * sin(d * 2.4);
            let conic = 0.76 + 0.24 * cos(ang * 2.0 + 0.8);
            kc = srgb_to_hdr_cap(vec3<f32>(0.26, 0.28, 0.32), GUNMETAL_CAP) * conic * step_ring;
            // Illuminated indicator notch tracking volume_norm (-135..+135 deg)
            let ind_ang = (-0.75 + clamp(k.w, 0.0, 1.0) * 1.50) * PI;
            let ind_dir = vec2<f32>(sin(ind_ang), -cos(ind_ang));
            let ind_p = ind_dir * (face_r * 0.62);
            let idist = length(p - ind_p);
            if (idist < 3.0 * s) {
                kc = mix(kc, accent * 1.35, 1.0 - smoothstep(1.2 * s, 2.2 * s, idist));
            }
        }
        col = mix(col, min(kc, vec3<f32>(0.55)), body_m);
    }
    return col;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = u_fp.canvas_and_mode.x;
    let vp_h = u_fp.canvas_and_mode.y;
    let px = in.uv.x * vp_w;
    let py = in.uv.y * vp_h;
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let deck = u_fp.deck_rect;
    let uf = u_fp.upper_fascia;
    let lf = u_fp.lower_fascia;
    let win_b = u_fp.win_bezel_rect;
    let tr = u_fp.tape_rect;
    let ul = u_fp.unilink_rect;
    let vfd_b = u_fp.vfd_bezel_rect;
    let vfd = u_fp.vfd_rect;
    let fb = u_fp.fader_bank_rect;
    let s = max(u_fp.optics.x, 0.35);
    let reel_phase = u_fp.optics.y;
    let audio_e = clamp(u_fp.optics.z, 0.0, 1.0);
    let split_y = u_fp.optics.w;
    let is_emerald = u_fp.state_a.x > 0.5;
    let direct_vol = u_fp.state_a.z > 0.5;
    let hov_btn = i32(round(u_fp.interact.x));
    let hov_knob = i32(round(u_fp.interact.y));
    let hov_fader = i32(round(u_fp.interact.z));
    let drag_fader = i32(round(u_fp.interact.w));
    let accent = select(vec3<f32>(1.00, 0.44, 0.06), vec3<f32>(0.09, 0.88, 0.34), is_emerald);
    let cyan = vec3<f32>(0.08, 0.86, 1.00);

    // Uniform control flow: sample optical tiles + both decals with -0.45 mip bias
    let mat_uv = vec2<f32>(px, py) / (300.0 * max(s, 0.75));
    let al_tex = textureSampleBias(t_mat_al_black, s_mat, mat_uv, -0.25);
    let al_grad = vec2<f32>(dpdx(al_tex.a), dpdy(al_tex.a));
    let sil_tex = textureSampleBias(t_mat_al_silver, s_mat, mat_uv, -0.25);
    let srect_s = snap_decal_rect(u_fp.sony_badge_rect, t_decal_sony);
    let s_pm = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py, srect_s), -0.45);
    let s_sh = textureSampleBias(t_decal_sony, s_decal, decal_uv(px, py - 1.5, srect_s), -0.45).a;
    let srect_e = snap_decal_rect(u_fp.mobile_es_rect, t_decal_es);
    let e_pm = textureSampleBias(t_decal_es, s_decal, decal_uv(px, py, srect_e), -0.45);
    let e_sh = textureSampleBias(t_decal_es, s_decal, decal_uv(px, py - 1.5, srect_e), -0.45).a;

    if (!is_fp) {
        return vec4<f32>(sample_display_crisp(px, py, vfd), 1.0);
    }

    // Studio backdrop
    let bu = (in.uv.x - 0.5) * 1.9;
    let bv = (in.uv.y - 0.45) * 1.8;
    var col = mix(vec3<f32>(0.0020, 0.0024, 0.0032), vec3<f32>(0.0110, 0.0105, 0.0125), exp(-(bu * bu * 0.65 + bv * bv * 0.85)));
    let d_deck = sd_round_box(vec2<f32>(px, py) - (deck.xy + deck.zw * 0.5), deck.zw * 0.5, 5.0 * s);
    if (d_deck > 0.0) {
        let drop_sh = exp(-max(d_deck - 8.0 * s, 0.0) / max(32.0 * s, 6.0));
        col *= (1.0 - 0.70 * clamp(drop_sh, 0.0, 1.0));
        if (py > deck.y + deck.w) {
            let ft = exp(-((py - (deck.y + deck.w)) / max(26.0 * s, 6.0)));
            let xs = smoothstep(deck.x - 36.0 * s, deck.x + 56.0 * s, px) * smoothstep(deck.x + deck.z + 36.0 * s, deck.x + deck.z - 56.0 * s, px);
            col += vec3<f32>(0.044, 0.020, 0.010) * ft * xs;
        }
        return vec4<f32>(col, 1.0);
    }

    // 1. Electrolytic Copper Outer Reference Shield Collar + Stacked 1-DIN Gunmetal Fascia Bays
    var chassis = shade_copper_collar(px, py, deck, s, al_tex, al_grad);
    let d_uf = sd_round_box(vec2<f32>(px, py) - (uf.xy + uf.zw * 0.5), uf.zw * 0.5, 3.0 * s);
    let d_lf = sd_round_box(vec2<f32>(px, py) - (lf.xy + lf.zw * 0.5), lf.zw * 0.5, 3.0 * s);
    if (d_uf < 0.75) {
        var uc = shade_gunmetal_fascia(px, py, uf, s, al_tex, al_grad);
        uc = blend_decal(uc, px, py, srect_s, s_pm, s_sh);
        uc = blend_decal(uc, px, py, srect_e, e_pm, e_sh);
        // Upper silkscreen (model legend + encoder sub-legend)
        if (px > deck.x + 360.0 * s && py < deck.y + 44.0 * s) {
            uc = mix(uc, srgb_to_hdr_cap(vec3<f32>(0.84, 0.80, 0.72), 0.78), sample_deck_silk(px, py, deck) * 0.90);
        }
        if (px < deck.x + 150.0 * s && py > deck.y + 156.0 * s) {
            uc = mix(uc, srgb_to_hdr_cap(vec3<f32>(0.82, 0.84, 0.88), 0.72), sample_deck_silk(px, py, deck) * 0.88);
        }
        // Center Smoked Mineral-Glass Cassette + UniLink Window
        let d_wb = sd_round_box(vec2<f32>(px, py) - (win_b.xy + win_b.zw * 0.5), win_b.zw * 0.5, 4.0 * s);
        if (d_wb < 1.5) {
            uc = mix(uc, vec3<f32>(0.008, 0.009, 0.012), 1.0 - smoothstep(-0.5, 0.5, d_wb));
        }
        if (px >= tr.x && px < tr.x + tr.z && py >= tr.y && py < tr.y + tr.w) {
            uc = shade_cassette_bay(px, py, tr, s, reel_phase, accent);
            if (py > tr.y + tr.w * 0.84) {
                uc = mix(uc, cyan * 0.72, sample_deck_silk(px, py, deck) * 0.92);
            }
        }
        if (px >= ul.x && px < ul.x + ul.z && py >= ul.y && py < ul.y + ul.w) {
            var ucol = srgb_to_hdr_cap(vec3<f32>(0.024, 0.028, 0.039), 0.08);
            let pill = vec4<f32>(ul.x + 10.0 * s, ul.y + 9.0 * s, 128.0 * s, 18.0 * s);
            let dp = sd_round_box(vec2<f32>(px, py) - (pill.xy + pill.zw * 0.5), pill.zw * 0.5, 2.5 * s);
            if (dp < 1.2) {
                ucol += accent * 0.82 * (1.0 - smoothstep(0.2, 1.0, abs(dp)));
                ucol = mix(ucol, accent * 0.14, 1.0 - smoothstep(-0.5, 0.5, dp));
            }
            let s_cov = sample_deck_silk(px, py, deck);
            let in_pill = px >= pill.x && px <= pill.x + pill.z && py >= pill.y && py <= pill.y + pill.w;
            ucol = mix(ucol, select(cyan * 1.02, accent * 1.22, in_pill), s_cov * 0.96);
            // Audio-reactive 24-segment optical signal meter (strictly 0 lit segments in silence!)
            let bar_y = ul.y + ul.w - 10.0 * s;
            if (py > bar_y - 2.0 * s && py < bar_y + 2.0 * s && px > ul.x + 10.0 * s && px < ul.x + ul.z - 10.0 * s) {
                let bx = (px - (ul.x + 10.0 * s)) / max(ul.z - 20.0 * s, 1.0);
                if (fract(bx * 24.0) < 0.72) {
                    let fill = select(0.0, clamp(sqrt(audio_e) * 1.35, 0.0, 1.0), audio_e > 0.002);
                    ucol = select(vec3<f32>(0.014, 0.024, 0.034), ucol + select(cyan, accent, bx > 0.72) * 1.05, audio_e > 0.002 && bx < fill);
                }
            }
            uc = ucol;
        }
        if (abs(px - (tr.x + tr.z + 2.0 * s)) < 1.2 && py >= tr.y && py <= tr.y + tr.w) {
            uc = mix(uc, vec3<f32>(0.02, 0.022, 0.028), 0.9);
        }
        // Volume encoder + 4 tactile Mobile ES control keys
        uc = shade_volume_encoder(uc, px, py, u_fp.knob_vol, s, accent, hov_knob == 0);
        for (var bi = 0; bi < 4; bi = bi + 1) {
            let b = u_fp.buttons[bi];
            let bc = 0.5 * (b.xy + b.zw);
            let bh = 0.5 * (b.zw - b.xy);
            let d_b = sd_round_box(vec2<f32>(px, py) - bc, bh, 2.8 * s);
            if (d_b < 1.2) {
                let bm = 1.0 - smoothstep(-0.5, 0.5, d_b);
                let is_hov = hov_btn == bi;
                let st_on = u_fp.btn_states[bi].x > 0.5;
                var kc = mix(srgb_to_hdr_cap(vec3<f32>(0.17, 0.18, 0.21), 0.30), srgb_to_hdr_cap(vec3<f32>(0.09, 0.10, 0.12), 0.20), (py - b.y) / max(b.w - b.y, 1.0));
                if (is_hov) { kc += vec3<f32>(0.04, 0.04, 0.05); }
                let d_slit = sd_round_box(vec2<f32>(px - bc.x, py - (b.y + 7.5 * s)), vec2<f32>(10.0 * s, 1.0 * s), 0.5);
                if (d_slit < 0.8) {
                    kc = mix(kc, accent * select(0.28, 1.45, st_on || is_hov), 1.0 - smoothstep(-0.4, 0.5, d_slit));
                }
                let s_cov = sample_deck_silk(px, py, deck);
                kc = mix(kc, select(vec3<f32>(0.84, 0.86, 0.90), accent * 1.18, st_on && bi == 2), s_cov * 0.96);
                uc = mix(uc, kc, bm);
            }
        }
        chassis = mix(chassis, uc, 1.0 - smoothstep(-0.5, 0.5, d_uf));
    }

    // Crisp 4 px recessed inter-DIN horizontal shadow seam + hairline copper shield reveal
    if (abs(py - split_y) < 3.0) {
        let seam_c = select(vec3<f32>(0.008, 0.006, 0.005), srgb_to_hdr_cap(vec3<f32>(0.76, 0.42, 0.22), COPPER_CAP), abs(py - split_y) < 0.75);
        chassis = mix(chassis, seam_c, 1.0 - smoothstep(1.2, 3.0, abs(py - split_y)));
    }

    if (d_lf < 0.75) {
        var lc = shade_gunmetal_fascia(px, py, lf, s, al_tex, al_grad);
        if (py < deck.y + 224.0 * s) {
            lc = mix(lc, srgb_to_hdr_cap(vec3<f32>(0.84, 0.80, 0.72), 0.78), sample_deck_silk(px, py, deck) * 0.90);
        }
        // Lower-left VFD Bezel + 4-Zone Cavity Bounce Radiosity + 1:1 Live VFD
        let d_vb = sd_round_box(vec2<f32>(px, py) - (vfd_b.xy + vfd_b.zw * 0.5), vfd_b.zw * 0.5, 4.0 * s);
        let cav = sample_cavity_radiance((px - vfd.x) / max(vfd.z, 1.0));
        if (d_vb > 0.0 && d_vb < 24.0 * s) {
            lc += min(cav * (0.030 * exp(-d_vb / max(9.0 * s, 1.0))), vec3<f32>(0.035));
        }
        if (d_vb < 1.5) {
            let rim = vec3<f32>(0.012, 0.014, 0.019) + min(cav * 0.16, vec3<f32>(0.18));
            lc = mix(lc, rim, 1.0 - smoothstep(-0.5, 0.5, d_vb));
        }
        if (px >= vfd.x && px < vfd.x + vfd.z && py >= vfd.y && py < vfd.y + vfd.w) {
            lc = sample_display_crisp(px, py, vfd);
        }
        // Lower-right 10-Band Interactive Fader Bank
        let d_fb = sd_round_box(vec2<f32>(px, py) - (fb.xy + fb.zw * 0.5), fb.zw * 0.5, 3.0 * s);
        if (d_fb < 0.75) {
            let sil_l = clamp(dot(sil_tex.rgb, vec3<f32>(0.2126, 0.7152, 0.0722)) / 0.4958, 0.85, 1.15);
            var fc = srgb_to_hdr_cap(vec3<f32>(0.098, 0.108, 0.128), 0.22) * sil_l;
            let yt = u_fp.fader_geom.x;
            let yb = u_fp.fader_geom.y;
            let cw = u_fp.fader_geom.z;
            let ch = u_fp.fader_geom.w;
            // Scale & frequency silkscreen labels
            fc = mix(fc, srgb_to_hdr_cap(vec3<f32>(0.78, 0.82, 0.88), 0.76), sample_deck_silk(px, py, deck) * 0.90);
            for (var fi = 0; fi < 10; fi = fi + 1) {
                let fx = read10(u_fp.fader_x, fi);
                if (abs(px - fx) < cw * 0.85) {
                    // Horizontal tick marks (+12, +6, wider 0, -6, -12)
                    for (var ti = 0; ti < 5; ti = ti + 1) {
                        let ty = yt + (f32(ti) / 4.0) * (yb - yt);
                        let tw = select(5.5 * s, 9.0 * s, ti == 2);
                        if (abs(py - ty) < 0.65 && abs(px - fx) > 2.4 * s && abs(px - fx) < tw) {
                            fc = mix(fc, vec3<f32>(0.34, 0.36, 0.40), 0.72);
                        }
                    }
                    // Recessed 2.5 px vertical dark slot
                    let d_slot = sd_round_box(vec2<f32>(px - fx, py - 0.5 * (yt + yb)), vec2<f32>(1.25 * max(s, 0.8), 0.5 * (yb - yt)), 1.0);
                    if (d_slot < 0.6) {
                        fc = mix(fc, vec3<f32>(0.004, 0.005, 0.008), 1.0 - smoothstep(-0.4, 0.4, d_slot));
                    }
                    // Sculpted 2.5D satin-gunmetal fader cap + AO shadow + glowing 1.5 px LED light-pipe
                    let db = clamp(read10(u_fp.fader_db, fi), -12.0, 12.0);
                    let cy = yt + ((12.0 - db) / 24.0) * (yb - yt);
                    let d_sh = sd_round_box(vec2<f32>(px - (fx + 1.0), py - (cy + 3.0 * s)), vec2<f32>(cw * 0.5, ch * 0.5), 2.0 * s);
                    if (d_sh < 3.0 * s) {
                        fc *= (1.0 - 0.58 * exp(-max(d_sh, 0.0) / max(2.2 * s, 1.0)));
                    }
                    let d_cap = sd_round_box(vec2<f32>(px - fx, py - cy), vec2<f32>(cw * 0.5, ch * 0.5), 2.0 * s);
                    if (d_cap < 0.75) {
                        let is_act = (hov_fader == fi) || (drag_fader == fi);
                        let cv = (py - (cy - ch * 0.5)) / max(ch, 1.0);
                        var cap = mix(srgb_to_hdr_cap(vec3<f32>(0.34, 0.36, 0.40), 0.46), srgb_to_hdr_cap(vec3<f32>(0.15, 0.16, 0.19), 0.28), cv);
                        if (cv < 0.18) { cap += vec3<f32>(0.08, 0.085, 0.095); }
                        // Fine horizontal grip grooves
                        if (abs(cv - 0.28) < 0.04 || abs(cv - 0.72) < 0.04) { cap *= 0.65; }
                        // Glowing 1.5 px Amber/Emerald LED light-pipe slit (dims slightly when D.VOL bypass active)
                        if (abs(py - cy) < 0.95 * max(s * 0.85, 0.75) && abs(px - fx) < cw * 0.38) {
                            let led_g = select(select(1.05, 1.48, is_act), 0.38, direct_vol);
                            cap = mix(cap, accent * led_g, 0.96);
                        }
                        fc = mix(fc, cap, 1.0 - smoothstep(-0.4, 0.5, d_cap));
                    }
                }
            }
            lc = mix(lc, fc, 1.0 - smoothstep(-0.5, 0.5, d_fb));
        }
        chassis = mix(chassis, lc, 1.0 - smoothstep(-0.5, 0.5, d_lf));
    }

    col = mix(col, chassis, 1.0 - smoothstep(-0.5, 0.5, d_deck));
    return vec4<f32>(col, 1.0);
}
