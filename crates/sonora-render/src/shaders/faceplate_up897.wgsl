// Bespoke Photorealistic 2.5D Medical Fascia: Sony UP-897MD Video Graphic Printer
// Two-tone warm pearl off-white ABS housing (#EAE8E1) + recessed dark slate-charcoal (#242932),
// translucent acrylic serrated paper-cutter tear bar, backlit ice-green LCD telemetry window,
// knurled JOG menu encoder, CONTR/BRIGHT trim controls, and tactile medical action keys.

struct SonyUp897Uniform {
    canvas_and_mode: vec4<f32>,
    deck_rect: vec4<f32>,
    header_rect: vec4<f32>,
    sony_badge_rect: vec4<f32>,
    model_silk_rect: vec4<f32>,
    disp_bezel_rect: vec4<f32>,
    disp_rect: vec4<f32>,
    tear_bar_rect: vec4<f32>,
    control_bay_rect: vec4<f32>,
    lcd_rect: vec4<f32>,
    ready_led: vec4<f32>,
    alarm_led: vec4<f32>,
    scale_and_hover: vec4<f32>, // [unit_s, hovered_btn, hovered_knob, power_on]
    flags: vec4<f32>,           // [polarity_film, freeze_copy, print_pulse, jog_mode]
    knobs: array<vec4<f32>, 3>,
    buttons: array<vec4<f32>, 6>,
    cavity_radiance: array<vec4<f32>, 4>,
};

@group(0) @binding(0) var<uniform> u_fp: SonyUp897Uniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_lin: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;
@group(0) @binding(4) var s_decal: sampler;
@group(0) @binding(5) var t_decal_sony: texture_2d<f32>;
@group(0) @binding(6) var t_decal_model: texture_2d<f32>;
@group(0) @binding(7) var s_mat: sampler;
@group(0) @binding(8) var t_mat_slate: texture_2d<f32>;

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

fn blend_decal(base_col: vec3<f32>, px: f32, py: f32, rect: vec4<f32>, s_pm: vec4<f32>) -> vec3<f32> {
    let u = (px - rect.x) / max(rect.z, 1.0);
    let v = (py - rect.y) / max(rect.w, 1.0);
    if (u >= 0.0 && u <= 1.0 && v >= 0.0 && v <= 1.0 && s_pm.a > 1.0e-3) {
        let lin_rgb = clamp(s_pm.rgb / max(s_pm.a, 1.0e-4) * 1.12, vec3<f32>(0.0), vec3<f32>(0.92));
        let hdr_rgb = vec3<f32>(aces_inv_ch(lin_rgb.r, 1.4), aces_inv_ch(lin_rgb.g, 1.4), aces_inv_ch(lin_rgb.b, 1.4));
        return base_col * (1.0 - s_pm.a) + hdr_rgb * s_pm.a;
    }
    return base_col;
}

fn pebble_noise(px: f32, py: f32) -> f32 {
    let p = vec2<f32>(floor(px * 0.65), floor(py * 0.65));
    let n = sin(dot(p, vec2<f32>(12.9898, 78.233))) * 43758.5453;
    return fract(n) - 0.5;
}

fn sample_cavity_radiance(u_norm: f32) -> vec3<f32> {
    let z = clamp(u_norm, 0.0, 1.0) * 3.0;
    let i0 = u32(floor(z));
    let i1 = min(i0 + 1u, 3u);
    let c0 = u_fp.cavity_radiance[i0];
    let c1 = u_fp.cavity_radiance[i1];
    return mix(c0.rgb * c0.w, c1.rgb * c1.w, fract(z));
}

fn shade_slate_bay(px: f32, py: f32, rect: vec4<f32>, mat_tx: vec4<f32>) -> vec3<f32> {
    let u = clamp((px - rect.x) / max(rect.z, 1.0), 0.0, 1.0);
    let v = clamp((py - rect.y) / max(rect.w, 1.0), 0.0, 1.0);
    let lum = dot(mat_tx.rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
    let brush = (clamp(lum / 0.28, 0.84, 1.16) - 1.0) * 0.22;
    let sheen = 0.92 + 0.14 * exp(-sq((v - 0.18) * 2.8)) + 0.06 * exp(-sq((u - 0.42) * 2.2));
    let srgb = clamp(vec3<f32>(0.142, 0.162, 0.196) * sheen * (1.0 + brush), vec3<f32>(0.08, 0.10, 0.12), vec3<f32>(0.28, 0.31, 0.35));
    return srgb_to_hdr(srgb, 0.65);
}

fn shade_dial(base_col: vec3<f32>, px: f32, py: f32, knob: vec4<f32>, s: f32, is_jog: bool, is_hover: bool) -> vec3<f32> {
    let p = vec2<f32>(px - knob.x, py - knob.y);
    let r = knob.z;
    let dist = length(p);
    if (dist > r + 9.0 * s) { return base_col; }
    var col = base_col;
    let sh_d = length(vec2<f32>(p.x - 1.6 * s, p.y - 3.6 * s));
    col *= (1.0 - 0.46 * (1.0 - smoothstep(r * 0.84, r + 8.5 * s, sh_d)));
    if (dist <= r) {
        let ang = atan2(p.y, p.x);
        let knurl_n = select(36.0, 56.0, is_jog);
        let knurl = 0.5 + 0.5 * cos(ang * knurl_n);
        let rim = smoothstep(r * 0.80, r * 0.96, dist);
        let cap_srgb = select(vec3<f32>(0.22, 0.25, 0.29), vec3<f32>(0.26, 0.29, 0.33), is_jog);
        let grad = 0.82 + 0.28 * (-(p.y / r) * 0.65 - (p.x / r) * 0.30);
        let face_srgb = cap_srgb * grad * (1.0 - rim * 0.22 * (1.0 - knurl));
        col = srgb_to_hdr(face_srgb, 0.72);
        // Subtle medical dial recessed center dish on JOG wheel.
        if (is_jog && dist < r * 0.60) {
            let dish_ring = smoothstep(r * 0.52, r * 0.60, dist);
            col = mix(srgb_to_hdr(vec3<f32>(0.18, 0.21, 0.25), 0.55), col, dish_ring);
        }
        // Machined silver edge highlight & hover ring.
        let edge_hi = smoothstep(r - 1.8 * s, r - 0.5 * s, dist) * (0.45 + 0.45 * select(0.0, 1.0, is_hover));
        col = mix(col, srgb_to_hdr(vec3<f32>(0.72, 0.78, 0.84), 0.95), edge_hi * 0.42);
        // Position tick indicator.
        let p_ang = -2.35 + knob.w * 4.70;
        let dir = vec2<f32>(cos(p_ang), sin(p_ang));
        let proj = dot(p, dir);
        let perp = abs(p.x * (-dir.y) + p.y * dir.x);
        if (proj > r * 0.22 && proj < r * 0.88 && perp < max(1.3 * s, 0.8)) {
            col = srgb_to_hdr(select(vec3<f32>(0.88, 0.92, 0.96), vec3<f32>(0.36, 0.94, 0.76), is_jog), 1.15);
        }
    }
    return col;
}

@fragment
fn fs_main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let px = pos.x;
    let py = pos.y;
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    if (!is_fp) {
        let disp = sample_display_crisp(px, py, u_fp.disp_rect);
        return vec4<f32>(disp, 1.0);
    }

    let deck = u_fp.deck_rect;
    let s = max(u_fp.scale_and_hover.x, 0.25);
    let hover_b = i32(round(u_fp.scale_and_hover.y));
    let hover_k = i32(round(u_fp.scale_and_hover.z));
    let power_on = u_fp.scale_and_hover.w > 0.5;
    let print_p = clamp(u_fp.flags.z, 0.0, 1.0);
    let freeze_on = u_fp.flags.y > 0.5;
    let film_on = u_fp.flags.x > 0.5;

    // Sample decal textures in uniform control flow for WGSL derivative compliance.
    let s_uv = vec2<f32>((px - u_fp.sony_badge_rect.x) / max(u_fp.sony_badge_rect.z, 1.0), (py - u_fp.sony_badge_rect.y) / max(u_fp.sony_badge_rect.w, 1.0));
    let m_uv = vec2<f32>((px - u_fp.model_silk_rect.x) / max(u_fp.model_silk_rect.z, 1.0), (py - u_fp.model_silk_rect.y) / max(u_fp.model_silk_rect.w, 1.0));
    let s_pm = textureSample(t_decal_sony, s_decal, clamp(s_uv, vec2<f32>(0.0), vec2<f32>(1.0)));
    let m_pm = textureSample(t_decal_model, s_decal, clamp(m_uv, vec2<f32>(0.0), vec2<f32>(1.0)));
    let mat_tx = textureSample(t_mat_slate, s_mat, vec2<f32>(px / (280.0 * s), py / (280.0 * s)));
    let silk = sample_deck_silk(px, py, deck);

    // Clinical dark studio plinth backdrop behind the medical ABS cart chassis.
    let bg_v = clamp(py / max(u_fp.canvas_and_mode.y, 1.0), 0.0, 1.0);
    var col = srgb_to_hdr(mix(vec3<f32>(0.085, 0.098, 0.118), vec3<f32>(0.036, 0.042, 0.052), bg_v), 0.45);

    // Ground contact shadow + medical rubber feet.
    let d_cx = deck.x + deck.z * 0.5;
    let d_cy = deck.y + deck.w * 0.5;
    let sd_chassis = sd_round_box(vec2<f32>(px - d_cx, py - d_cy), deck.zw * 0.5, 16.0 * s);
    let sd_sh = sd_round_box(vec2<f32>(px - d_cx, py - (d_cy + 14.0 * s)), deck.zw * 0.505, 18.0 * s);
    col *= (1.0 - 0.62 * (1.0 - smoothstep(-2.0 * s, 26.0 * s, sd_sh)));
    for (var fi: i32 = 0; fi < 2; fi = fi + 1) {
        let fx = deck.x + select(deck.z * 0.11, deck.z * 0.89, fi == 1);
        let fy = deck.y + deck.w + 4.0 * s;
        if (abs(px - fx) < 34.0 * s && py >= deck.y + deck.w - 2.0 * s && py <= fy + 6.0 * s) {
            col = srgb_to_hdr(vec3<f32>(0.10, 0.11, 0.13), 0.25);
        }
    }

    if (sd_chassis <= 0.0) {
        // Molded warm pearl off-white medical ABS outer housing (#EAE8E1).
        let u = clamp((px - deck.x) / max(deck.z, 1.0), 0.0, 1.0);
        let v = clamp((py - deck.y) / max(deck.w, 1.0), 0.0, 1.0);
        let p_n = pebble_noise(px, py) * 0.016;
        let abs_sheen = 0.90 + 0.12 * exp(-sq((v - 0.14) * 2.8)) + 0.05 * exp(-sq((u - 0.36) * 2.1)) - 0.08 * pow(v, 1.4);
        let bevel_hi = smoothstep(14.0 * s, 0.0, -sd_chassis) * (0.14 - 0.22 * v);
        let abs_srgb = clamp(vec3<f32>(0.918, 0.910, 0.882) * abs_sheen + p_n + bevel_hi, vec3<f32>(0.68, 0.67, 0.64), vec3<f32>(0.975, 0.968, 0.945));
        col = srgb_to_hdr(abs_srgb, 1.40);

        // Recessed upper dark slate-charcoal header bar (#242932) + Sony chrome & UP-897MD silkscreen decals.
        let hdr = u_fp.header_rect;
        let sd_hdr = sd_round_box(vec2<f32>(px - (hdr.x + hdr.z * 0.5), py - (hdr.y + hdr.w * 0.5)), hdr.zw * 0.5, 6.0 * s);
        if (sd_hdr <= 0.0) {
            col = shade_slate_bay(px, py, hdr, mat_tx);
            let inner_rim = smoothstep(3.0 * s, 0.0, -sd_hdr);
            col = mix(col, srgb_to_hdr(vec3<f32>(0.08, 0.09, 0.11), 0.30), inner_rim * 0.55);
            col = blend_decal(col, px, py, u_fp.sony_badge_rect, s_pm);
            col = blend_decal(col, px, py, u_fp.model_silk_rect, m_pm);
        }

        // Left dark slate bezel framing the thermal sonogram + 64-band clinical RTA cutout.
        let bez = u_fp.disp_bezel_rect;
        let sd_bez = sd_round_box(vec2<f32>(px - (bez.x + bez.z * 0.5), py - (bez.y + bez.w * 0.5)), bez.zw * 0.5, 8.0 * s);
        if (sd_bez <= 0.0) {
            col = shade_slate_bay(px, py, bez, mat_tx);
            // Subtle 4-zone cavity radiosity spill onto inner bezel chamfer.
            let dr = u_fp.disp_rect;
            let rad_u = clamp((px - dr.x) / max(dr.z, 1.0), 0.0, 1.0);
            let edge_d = min(min(abs(px - dr.x), abs(px - (dr.x + dr.z))), min(abs(py - dr.y), abs(py - (dr.y + dr.w))));
            let rad_mask = exp(-edge_d / max(12.0 * s, 2.0));
            col += sample_cavity_radiance(rad_u) * rad_mask * 0.16 * select(0.0, 1.0, power_on);

            // Live 1:1 native-DPI thermal paper / film + 64-band RTA display cutout.
            if (px >= dr.x && px <= dr.x + dr.z && py >= dr.y && py <= dr.y + dr.w) {
                col = sample_display_crisp(px, py, dr);
            }

            // Translucent acrylic serrated paper-cutter tear bar strictly below disp_rect (left 66%).
            let tb = u_fp.tear_bar_rect;
            if (px >= tb.x && px <= tb.x + tb.z && py >= tb.y && py <= tb.y + tb.w) {
                let tu = (px - tb.x) / max(tb.z, 1.0);
                let tv = (py - tb.y) / max(tb.w, 1.0);
                let tooth = abs(fract((px - tb.x) / max(6.5 * s, 2.5)) - 0.5) * 2.0;
                let serrate_edge = smoothstep(0.08, 0.24, tv - tooth * 0.18);
                let glass_srgb = mix(vec3<f32>(0.58, 0.68, 0.72), vec3<f32>(0.84, 0.91, 0.93), 0.35 + 0.50 * exp(-sq((tv - 0.32) * 3.0)) + 0.18 * exp(-sq((tu - 0.35) * 2.6)));
                let lip_col = srgb_to_hdr(select(vec3<f32>(0.18, 0.21, 0.25), glass_srgb, serrate_edge > 0.5), 1.05);
                col = mix(col, lip_col, 0.80);
                col = mix(col, srgb_to_hdr(vec3<f32>(0.10, 0.14, 0.17), 0.35), silk * 0.72);
            }
        }

        // Right dark slate-charcoal medical control module.
        let cb = u_fp.control_bay_rect;
        let sd_cb = sd_round_box(vec2<f32>(px - (cb.x + cb.z * 0.5), py - (cb.y + cb.w * 0.5)), cb.zw * 0.5, 8.0 * s);
        if (sd_cb <= 0.0) {
            col = shade_slate_bay(px, py, cb, mat_tx);
            col = mix(col, srgb_to_hdr(vec3<f32>(0.82, 0.86, 0.90), 0.95), silk * 0.88);

            // Emerald READY & Amber ALARM status LED pips.
            let rl = u_fp.ready_led;
            let rd = length(vec2<f32>(px - rl.x, py - rl.y));
            if (rd < rl.z + 6.0 * s) {
                if (rd <= rl.z) {
                    let pip = mix(vec3<f32>(0.08, 0.18, 0.12), vec3<f32>(0.18, 0.96, 0.54), rl.w);
                    col = srgb_to_hdr(pip, 1.35);
                } else if (rl.w > 0.05) {
                    col += vec3<f32>(0.08, 0.62, 0.32) * exp(-sq((rd - rl.z) / max(3.0 * s, 1.2))) * rl.w * 0.45;
                }
            }
            let al = u_fp.alarm_led;
            let ad = length(vec2<f32>(px - al.x, py - al.y));
            if (ad < al.z + 6.0 * s) {
                if (ad <= al.z) {
                    let pip = mix(vec3<f32>(0.19, 0.13, 0.07), vec3<f32>(1.00, 0.68, 0.16), al.w);
                    col = srgb_to_hdr(pip, 1.35);
                } else if (al.w > 0.05) {
                    col += vec3<f32>(0.78, 0.44, 0.08) * exp(-sq((ad - al.z) / max(3.0 * s, 1.2))) * al.w * 0.55;
                }
            }

            // Backlit clinical ice-green LCD character status window (#8CE8B8).
            let lr = u_fp.lcd_rect;
            let sd_lcd = sd_round_box(vec2<f32>(px - (lr.x + lr.z * 0.5), py - (lr.y + lr.w * 0.5)), lr.zw * 0.5, 4.0 * s);
            if (sd_lcd <= 0.0) {
                let lcd_bg = select(vec3<f32>(0.12, 0.16, 0.14), vec3<f32>(0.54, 0.89, 0.71), power_on);
                let lcd_v = clamp((py - lr.y) / max(lr.w, 1.0), 0.0, 1.0);
                let lcd_g = lcd_bg * (0.90 + 0.16 * exp(-sq((lcd_v - 0.35) * 2.5)));
                let ink_lcd = select(vec3<f32>(0.16, 0.22, 0.19), vec3<f32>(0.08, 0.20, 0.15), power_on);
                col = srgb_to_hdr(mix(lcd_g, ink_lcd, silk * 0.94), 1.20);
                if (sd_lcd > -2.2 * s) {
                    col *= 0.68;
                }
            }

            // Sculpted tactile medical keys (0=POWER, 1=OPEN, 2=FEED, 3=COPY, 4=PRINT, 5=MODE).
            for (var bi: i32 = 0; bi < 6; bi = bi + 1) {
                let b = u_fp.buttons[bi];
                let bc = vec2<f32>((b.x + b.z) * 0.5, (b.y + b.w) * 0.5);
                let bh = vec2<f32>((b.z - b.x) * 0.5, (b.w - b.y) * 0.5);
                let sd_k = sd_round_box(vec2<f32>(px, py) - bc, bh, 4.0 * s);
                if (sd_k <= 0.0) {
                    let is_h = hover_b == bi;
                    let is_stone = bi == 1 || bi == 2 || bi == 3;
                    var key_srgb = vec3<f32>(0.78, 0.79, 0.76);
                    var key_ink = vec3<f32>(0.12, 0.14, 0.17);
                    if (bi == 0) {
                        key_srgb = select(vec3<f32>(0.24, 0.28, 0.30), vec3<f32>(0.18, 0.46, 0.34), power_on);
                        key_ink = vec3<f32>(0.90, 0.96, 0.92);
                    } else if (bi == 4) {
                        key_srgb = mix(vec3<f32>(0.13, 0.44, 0.42), vec3<f32>(0.18, 0.76, 0.64), print_p);
                        key_ink = vec3<f32>(0.95, 0.98, 0.97);
                    } else if (bi == 5) {
                        key_srgb = vec3<f32>(0.24, 0.28, 0.33);
                        key_ink = vec3<f32>(0.88, 0.92, 0.95);
                    } else if (bi == 1 && film_on) {
                        key_srgb = vec3<f32>(0.68, 0.80, 0.86);
                    } else if (bi == 3 && freeze_on) {
                        key_srgb = vec3<f32>(0.90, 0.78, 0.56);
                    }
                    let top_lit = 1.04 - 0.14 * clamp((py - b.y) / max(b.w - b.y, 1.0), 0.0, 1.0);
                    let hov_add = select(0.0, 0.08, is_h);
                    let edge_sh = select(1.0, 0.72, sd_k > -1.8 * s);
                    let final_k = clamp(key_srgb * top_lit * edge_sh + hov_add, vec3<f32>(0.0), vec3<f32>(0.98));
                    let ink_w = select(0.95, 0.92, is_stone);
                    col = srgb_to_hdr(mix(final_k, key_ink, silk * ink_w), 1.25);
                }
            }

            // CONTR, BRIGHT, and JOG / MENU knurled rotary dials.
            for (var ki: i32 = 0; ki < 3; ki = ki + 1) {
                col = shade_dial(col, px, py, u_fp.knobs[ki], s, ki == 2, hover_k == ki);
            }
        }
    }

    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(4.5)), 1.0);
}
