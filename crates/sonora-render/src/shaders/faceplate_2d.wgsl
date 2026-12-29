// Head-on Orthographic 2D Front-Elevation Faceplate & BareSpectrum Full-Viewport Compositor
// Outputs linear HDR RGBA16Float directly into post.targets.hdr_raw_tex (tonemapped by ACES + dither).
// Zero 3D tables, zero 3D tilted boxes, zero perspective warp, zero moire texture striping.

struct Faceplate2dUniform {
    canvas_and_mode: vec4<f32>, // [vp_w, vp_h, top_inset_px, is_faceplate_2d]
    fp_rect: vec4<f32>,         // [x0, y0, w, h]
    ap_rect: vec4<f32>,         // [x0, y0, w, h]
    style: vec4<f32>,           // [family_id, finish_id, audio_energy, hover_control_idx (-1 none)]
    knobs: array<vec4<f32>, 4>, // [cx, cy, r, norm_01]
    buttons: array<vec4<f32>, 4>, // [x0, y0, x1, y1]
    btn_states: vec4<f32>,      // [bare_btn_on, dbfb_on, dry_on, hover_btn_idx (-1 none)]
    accent: vec4<f32>,          // [r, g, b, is_pcb_mode]
    header_label_rect: vec4<f32>,         // [x0, y0, w, h] slot 0
    knob_label_rects: array<vec4<f32>, 4>, // [x0, y0, w, h] slots 1..4
    btn_label_rects: array<vec4<f32>, 4>,  // [x0, y0, w, h] slots 5..8
};

@group(0) @binding(0) var<uniform> u_fp: Faceplate2dUniform;
@group(0) @binding(1) var t_disp: texture_2d<f32>;
@group(0) @binding(2) var s_disp: sampler;
@group(0) @binding(3) var t_silk: texture_2d<f32>;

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

fn sd_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

fn finish_base_color(finish_id: i32, u: f32, v: f32) -> vec3<f32> {
    // Nyquist-safe ultra-subtle brushed metallic gradient (zero high-freq moire)
    let sheen = 0.90 + 0.14 * exp(-pow((v - 0.24) * 2.4, 2.0)) + 0.06 * exp(-pow((u - 0.35) * 2.2, 2.0));
    let macro_grain = 1.0 + 0.012 * sin(v * 38.0) * cos(u * 2.5);
    switch (finish_id) {
        case 1: {
            // Brushed Silver Aluminum
            return vec3<f32>(0.24, 0.255, 0.275) * sheen * macro_grain;
        }
        case 2: {
            // Sony ES Champagne Gold
            return vec3<f32>(0.22, 0.185, 0.125) * sheen * macro_grain;
        }
        case 3: {
            // Matte Obsidian Black / FR-4 Solder Mask
            return vec3<f32>(0.018, 0.020, 0.025) * (0.94 + 0.10 * exp(-pow((v - 0.18) * 2.8, 2.0)));
        }
        default: {
            // Dark Anodized Titanium
            return vec3<f32>(0.042, 0.047, 0.056) * sheen * macro_grain;
        }
    }
}

fn sample_display_crisp(px: f32, py: f32, rect: vec4<f32>) -> vec3<f32> {
    let dims = textureDimensions(t_disp);
    let dw = f32(dims.x);
    let dh = f32(dims.y);
    let lx = px - rect.x;
    let ly = py - rect.y;
    let rw = max(rect.z, 1.0);
    let rh = max(rect.w, 1.0);
    if (abs(rw - dw) < 1.5 && abs(rh - dh) < 1.5) {
        let tx = clamp(i32(floor(lx)), 0, i32(dims.x) - 1);
        let ty = clamp(i32(floor(ly)), 0, i32(dims.y) - 1);
        return max(textureLoad(t_disp, vec2<i32>(tx, ty), 0).rgb, vec3<f32>(0.0));
    }
    let u = clamp(lx / rw, 0.0, 1.0);
    let v = clamp(ly / rh, 0.0, 1.0);
    return max(textureSampleLevel(t_disp, s_disp, vec2<f32>(u, v), 0.0).rgb, vec3<f32>(0.0));
}

fn sample_silk_slot(px: f32, py: f32, rect: vec4<f32>, slot: i32) -> f32 {
    if (rect.z <= 0.5 || rect.w <= 0.5) { return 0.0; }
    let ix = i32(floor(px - rect.x));
    let iy = i32(floor(py - rect.y));
    let rw = i32(ceil(rect.z));
    let rh = i32(ceil(rect.w));
    if (ix < 0 || ix >= rw || iy < 0 || iy >= rh || ix >= 1024 || iy >= 28) {
        return 0.0;
    }
    return clamp(textureLoad(t_silk, vec2<i32>(ix, slot * 28 + iy), 0).r, 0.0, 1.0);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let vp_w = max(u_fp.canvas_and_mode.x, 1.0);
    let vp_h = max(u_fp.canvas_and_mode.y, 1.0);
    let top_inset = u_fp.canvas_and_mode.z;
    let is_fp = u_fp.canvas_and_mode.w > 0.5;
    let px = in.pos.x;
    let py = in.pos.y;

    // Clean deep obsidian studio backdrop (#040507 linear ~ 0.0018)
    let vig = 1.0 - 0.35 * length((in.uv - vec2<f32>(0.5, 0.52)) * vec2<f32>(1.15, 1.35));
    var col = vec3<f32>(0.0018, 0.0022, 0.0032) * max(vig, 0.35);

    if (!is_fp) {
        // BareSpectrum Mode: 100% full-canvas edge-to-edge native-DPI 2D visualizer
        let active_rect = vec4<f32>(0.0, top_inset, vp_w, max(vp_h - top_inset, 1.0));
        if (py >= active_rect.y) {
            col = sample_display_crisp(px, py, active_rect);
        } else {
            col = vec3<f32>(0.0015, 0.0018, 0.0025);
        }
        return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
    }

    let fp = u_fp.fp_rect;
    let ap = u_fp.ap_rect;
    let family_id = i32(round(u_fp.style.x));
    let finish_id = i32(round(u_fp.style.y));
    let hover_knob = i32(round(u_fp.style.w));
    let hover_btn = i32(round(u_fp.btn_states.w));
    let accent = u_fp.accent.rgb;

    let fp_center = vec2<f32>(fp.x + fp.z * 0.5, fp.y + fp.w * 0.5);
    let fp_half = vec2<f32>(fp.z * 0.5, fp.w * 0.5);
    let corner_r = select(12.0, select(8.0, 6.0, family_id == 3), family_id == 1);
    let d_fp = sd_round_box(vec2<f32>(px, py) - fp_center, fp_half, corner_r);

    // Subtle soft ambient drop halo behind the orthographic front panel
    let halo = exp(-max(d_fp, 0.0) * 0.045) * 0.25;
    col *= (1.0 - halo * 0.4);

    if (d_fp < 2.0) {
        let fp_mask = 1.0 - smoothstep(-0.75, 0.75, d_fp);
        let fu = clamp((px - fp.x) / max(fp.z, 1.0), 0.0, 1.0);
        let fv = clamp((py - fp.y) / max(fp.w, 1.0), 0.0, 1.0);
        var panel_col = finish_base_color(finish_id, fu, fv);

        // Clean diamond-chamfered 2px outer metallic bezel lip
        let edge_rim = exp(-pow((d_fp + 1.4) * 0.9, 2.0));
        let top_spec = smoothstep(0.6, 0.0, fv) * 1.15 + 0.35;
        let rim_tint = select(vec3<f32>(0.24, 0.26, 0.30), vec3<f32>(0.42, 0.34, 0.16), finish_id == 2 || family_id == 3);
        panel_col += rim_tint * edge_rim * top_spec * 0.45;

        // Family-specific architectural front-panel accents
        if (family_id == 0) {
            // HiFiRack: subtle horizontal machined groove above/below display + corner screws
            let g1 = exp(-pow((py - (fp.y + 42.0)) * 0.9, 2.0));
            let g2 = exp(-pow((py - (ap.y + ap.w + 18.0)) * 0.9, 2.0));
            panel_col *= (1.0 - 0.35 * (g1 + g2));
            panel_col += accent * g2 * 0.06;
        } else if (family_id == 1) {
            // Car1Din: side trim bevel seams + subtle illuminated perimeter pinstripe
            let left_seam = exp(-pow((px - (fp.x + 22.0)) * 0.8, 2.0));
            let right_seam = exp(-pow((px - (fp.x + fp.z - 22.0)) * 0.8, 2.0));
            panel_col *= (1.0 - 0.42 * (left_seam + right_seam));
        } else if (family_id == 2) {
            // MasteringBridge: left/right rack ear bolt slots
            let ear_w = 34.0;
            let in_ear = px < fp.x + ear_w || px > fp.x + fp.z - ear_w;
            if (in_ear) {
                panel_col *= 0.78;
                let lx = select(px - (fp.x + fp.z - ear_w * 0.5), px - (fp.x + ear_w * 0.5), px < fp.x + ear_w);
                let sy = select(py - (fp.y + fp.w - 34.0), py - (fp.y + 34.0), py < fp.y + fp.w * 0.5);
                let slot_d = sd_round_box(vec2<f32>(lx, sy), vec2<f32>(8.0, 4.5), 4.5);
                let slot_m = 1.0 - smoothstep(-0.6, 0.6, slot_d);
                panel_col = mix(panel_col, vec3<f32>(0.002, 0.0025, 0.0035), slot_m);
            }
        } else if (family_id == 3) {
            // ExposedPcb: crisp ENIG gold bus trace corridors + corner brass standoffs
            let gold = vec3<f32>(0.68, 0.48, 0.14);
            let trace_h = exp(-pow((abs(py - (fp.y + 20.0)) - 2.0) * 1.4, 2.0))
                + exp(-pow((abs(py - (fp.y + fp.w - 18.0)) - 2.0) * 1.4, 2.0));
            let in_trace_x = smoothstep(fp.x + 36.0, fp.x + 42.0, px) * (1.0 - smoothstep(fp.x + fp.z - 42.0, fp.x + fp.z - 36.0, px));
            panel_col += gold * trace_h * in_trace_x * 0.35;
        }

        // Corner mounting fasteners / standoffs (all families)
        let inset_s = select(18.0, 22.0, family_id == 3);
        let c0 = vec2<f32>(fp.x + inset_s, fp.y + inset_s);
        let c1 = vec2<f32>(fp.x + fp.z - inset_s, fp.y + inset_s);
        let c2 = vec2<f32>(fp.x + inset_s, fp.y + fp.w - inset_s);
        let c3 = vec2<f32>(fp.x + fp.z - inset_s, fp.y + fp.w - inset_s);
        let min_cd = min(min(length(vec2<f32>(px, py) - c0), length(vec2<f32>(px, py) - c1)),
                         min(length(vec2<f32>(px, py) - c2), length(vec2<f32>(px, py) - c3)));
        if (min_cd < 9.0 && family_id != 2) {
            let screw_m = 1.0 - smoothstep(5.0, 6.2, min_cd);
            let screw_rim = exp(-pow((min_cd - 6.0) * 1.5, 2.0));
            let screw_col = select(vec3<f32>(0.09, 0.095, 0.105), vec3<f32>(0.55, 0.40, 0.12), family_id == 3);
            panel_col = mix(panel_col, screw_col, screw_m * 0.85) + screw_col * screw_rim * 0.35;
            // Subtle inner hex socket
            let hex_m = 1.0 - smoothstep(2.0, 2.8, min_cd);
            panel_col = mix(panel_col, vec3<f32>(0.008, 0.009, 0.012), hex_m);
        }

        // Recessed dominant Display Aperture with 2 px diamond-chamfered bezel lip
        let ap_center = vec2<f32>(ap.x + ap.z * 0.5, ap.y + ap.w * 0.5);
        let ap_half = vec2<f32>(ap.z * 0.5, ap.w * 0.5);
        let d_ap = sd_round_box(vec2<f32>(px, py) - ap_center, ap_half, 6.0);

        if (d_ap < 12.0) {
            let bevel_mask = smoothstep(-0.75, 0.75, d_ap) * (1.0 - smoothstep(1.8, 3.2, d_ap));
            let bevel_outer = smoothstep(2.0, 3.5, d_ap) * (1.0 - smoothstep(6.0, 9.5, d_ap));
            let bevel_grad = clamp(0.45 + 0.55 * (py - ap_center.y) / max(ap_half.y, 1.0), 0.15, 1.0);
            panel_col = mix(panel_col, panel_col * 0.42, bevel_outer);
            panel_col += vec3<f32>(0.18, 0.20, 0.24) * bevel_mask * bevel_grad;

            if (d_ap < 0.75) {
                let disp_col = sample_display_crisp(px, py, ap);
                let ap_mask = 1.0 - smoothstep(-0.75, 0.75, d_ap);
                // Crisp subtle glass edge recession (only outermost 3 px)
                let inner_sh = smoothstep(-6.0, 0.0, d_ap);
                let framed_disp = disp_col * (1.0 - 0.18 * inner_sh);
                panel_col = mix(panel_col, framed_disp, ap_mask);
            }
        }

        // Interactive 2D SDF Rotary Knobs along control deck
        for (var ki: i32 = 0; ki < 4; ki = ki + 1) {
            let k = u_fp.knobs[ki];
            let kc = k.xy;
            let kr = k.z;
            if (kr < 4.0) { continue; }
            let kv = clamp(k.w, 0.0, 1.0);
            let p_k = vec2<f32>(px, py) - kc;
            let kd = length(p_k);
            if (kd > kr + 12.0) { continue; }

            let is_hov = (ki == hover_knob);
            // Outer recessed ring + angle value arc (-135 deg .. +135 deg around top)
            let ang = atan2(p_k.x, -p_k.y); // 0 at 12 o'clock, -pi/2 left, +pi/2 right
            let max_ang = 2.3561945; // 135 deg
            let val_ang = mix(-max_ang, max_ang, kv);
            let arc_r = kr + 6.0;
            let arc_d = abs(kd - arc_r);
            if (abs(ang) <= max_ang + 0.06 && arc_d < 3.0) {
                let track_m = 1.0 - smoothstep(1.2, 2.2, arc_d);
                let lit_m = smoothstep(val_ang + 0.06, val_ang - 0.04, ang) * select(0.0, 1.0, ang >= -max_ang - 0.05);
                let arc_col = mix(vec3<f32>(0.03, 0.035, 0.045), accent * select(0.95, 1.35, is_hov), lit_m);
                panel_col = mix(panel_col, arc_col, track_m * 0.92);
            }

            // Machined knurled rotary body
            if (kd < kr + 1.5) {
                let disc_m = 1.0 - smoothstep(kr - 0.75, kr + 0.75, kd);
                let ring_m = exp(-pow((kd - kr + 1.2) * 0.9, 2.0));
                let knob_rad = kd / max(kr, 1.0);
                let cap_shade = 0.72 + 0.34 * (1.0 - p_k.y / max(kr, 1.0)) * 0.5;
                var knob_c = vec3<f32>(0.055, 0.060, 0.072) * cap_shade;
                if (finish_id == 1) {
                    knob_c = vec3<f32>(0.22, 0.23, 0.25) * cap_shade;
                } else if (finish_id == 2) {
                    knob_c = vec3<f32>(0.18, 0.15, 0.10) * cap_shade;
                }
                knob_c += select(vec3<f32>(0.14, 0.16, 0.20), accent * 0.65, is_hov) * ring_m;
                knob_c *= (0.86 + 0.14 * smoothstep(0.92, 0.65, knob_rad));

                // Indicator tick line along val_ang
                let dir = vec2<f32>(sin(val_ang), -cos(val_ang));
                let perp = vec2<f32>(dir.y, -dir.x);
                let along = dot(p_k, dir);
                let side = abs(dot(p_k, perp));
                if (along >= kr * 0.22 && along <= kr * 0.86 && side < 2.4) {
                    let tick_m = 1.0 - smoothstep(1.0, 1.9, side);
                    knob_c = mix(knob_c, mix(accent, vec3<f32>(1.0), 0.35) * 1.4, tick_m);
                }
                panel_col = mix(panel_col, knob_c, disc_m);
            }
        }

        // Interactive 2D SDF Tactile Control Buttons
        for (var bi: i32 = 0; bi < 4; bi = bi + 1) {
            let b = u_fp.buttons[bi];
            if (b.z <= b.x) { continue; }
            let bc = vec2<f32>((b.x + b.z) * 0.5, (b.y + b.w) * 0.5);
            let bh = vec2<f32>((b.z - b.x) * 0.5, (b.w - b.y) * 0.5);
            let bd = sd_round_box(vec2<f32>(px, py) - bc, bh, 5.0);
            if (bd > 2.0) { continue; }
            let is_hov = (bi == hover_btn);
            let is_on = (bi == 0 && u_fp.btn_states.x > 0.5)
                || (bi == 1 && u_fp.btn_states.y > 0.5)
                || (bi == 2 && u_fp.btn_states.z > 0.5);
            let bm = 1.0 - smoothstep(-0.75, 0.75, bd);
            let br = exp(-pow((bd + 0.7) * 1.1, 2.0));
            var bc_col = vec3<f32>(0.025, 0.029, 0.036);
            if (is_on) {
                bc_col = mix(bc_col, accent * 0.22, 0.85);
            } else if (is_hov) {
                bc_col = vec3<f32>(0.048, 0.056, 0.070);
            }
            let rim_c = select(vec3<f32>(0.10, 0.12, 0.15), accent * 0.9, is_on || is_hov);
            bc_col += rim_c * br * 0.65;
            // Small top LED jewel dot inside active buttons
            if (bi == 1 || bi == 2) {
                let led_c = select(vec3<f32>(0.02, 0.02, 0.025), select(accent * 1.6, vec3<f32>(1.0, 0.68, 0.18) * 1.5, bi == 2), is_on);
                let led_d = sd_round_box(vec2<f32>(px - (b.x + 12.0), py - bc.y), vec2<f32>(3.0, 3.0), 1.5);
                let led_m = 1.0 - smoothstep(-0.6, 0.6, led_d);
                bc_col = mix(bc_col, led_c, led_m);
            }
            panel_col = mix(panel_col, bc_col, bm);
        }

        // Crisp 1:1 TrueType LiberationSans silkscreen typography on header, knobs, and tactile buttons
        let ink_col = select(
            vec3<f32>(0.76, 0.80, 0.86),
            vec3<f32>(0.025, 0.028, 0.036),
            finish_id == 1 || finish_id == 2,
        );
        let h_mask = sample_silk_slot(px, py, u_fp.header_label_rect, 0);
        panel_col = mix(panel_col, ink_col * select(0.95, 1.0, finish_id == 1 || finish_id == 2), h_mask * 0.92);

        for (var ki: i32 = 0; ki < 4; ki = ki + 1) {
            let k = u_fp.knobs[ki];
            if (k.z < 4.0) { continue; }
            let km = sample_silk_slot(px, py, u_fp.knob_label_rects[ki], 1 + ki);
            panel_col = mix(panel_col, ink_col, km * 0.86);
        }

        for (var bi: i32 = 0; bi < 4; bi = bi + 1) {
            let b = u_fp.buttons[bi];
            if (b.z <= b.x) { continue; }
            let b_ink = select(vec3<f32>(0.76, 0.80, 0.88), mix(accent, vec3<f32>(1.0), 0.35), bi == 0 && u_fp.btn_states.x > 0.5);
            let bm_txt = sample_silk_slot(px, py, u_fp.btn_label_rects[bi], 5 + bi);
            panel_col = mix(panel_col, b_ink, bm_txt * 0.94);
        }

        col = mix(col, panel_col, fp_mask);
    }

    return vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0);
}
