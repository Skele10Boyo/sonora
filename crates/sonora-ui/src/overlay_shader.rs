use bytemuck::{Pod, Zeroable};

pub(crate) const MAX_UI_VERTS: usize = 65_536;
pub(crate) const MAX_UI_INDICES: usize = 98_304;

pub(crate) const ISO_BAND_LABELS: [&str; 10] = [
    "31", "63", "125", "250", "500", "1K", "2K", "4K", "8K", "16K",
];

pub(crate) const TEST_PILL_LABELS: [&str; 5] = ["Off", "Pink", "Pulse", "Sweep", "1kHz"];

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub(crate) struct UiVertex {
    pub(crate) pos: [f32; 2],
    pub(crate) uv: [f32; 2],
    pub(crate) color: [f32; 4],
    pub(crate) params: [f32; 4],
}

pub(crate) const UI_WGSL: &str = r#"
struct ScreenUniform {
    size: vec2<f32>,
    hdr_scale: f32,
    _pad: f32,
};
@group(0) @binding(0) var<uniform> u_screen: ScreenUniform;
@group(0) @binding(1) var t_atlas: texture_2d<f32>;
@group(0) @binding(2) var s_atlas: sampler;
@group(0) @binding(3) var t_backdrop: texture_2d<f32>;

struct VsIn {
    @location(0) pos: vec2<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) color: vec4<f32>,
    @location(3) params: vec4<f32>,
};
struct VsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) color: vec4<f32>,
    @location(2) params: vec4<f32>,
};

@vertex
fn vs_main(in: VsIn) -> VsOut {
    var out: VsOut;
    let ndc_x = (in.pos.x / max(u_screen.size.x, 1.0)) * 2.0 - 1.0;
    let ndc_y = 1.0 - (in.pos.y / max(u_screen.size.y, 1.0)) * 2.0;
    out.clip = vec4<f32>(ndc_x, ndc_y, 0.0, 1.0);
    out.uv = in.uv;
    out.color = in.color;
    out.params = in.params;
    return out;
}

fn sdf_round_box(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r);
    return min(max(q.x, q.y), 0.0) + length(max(q, vec2<f32>(0.0))) - r;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let mode = i32(in.params.x + 0.5);
    let hs = max(u_screen.hdr_scale, 1.0);
    let hi_cap = select(1.0, 1.15 * hs, hs > 1.01);

    if (mode == 0) {
        let cov = textureSample(t_atlas, s_atlas, in.uv).r;
        // Subtle perceptual stem gamma lift keeps light sans text razor-sharp on dark smoked glass.
        let aa = pow(clamp(cov, 0.0, 1.0), 0.80);
        return vec4<f32>(in.color.rgb * hs, in.color.a * aa);
    }

    if (mode == 1) {
        let half_sz = in.params.yz * 0.5;
        let r = min(in.params.w, min(half_sz.x, half_sz.y));
        let d = sdf_round_box(in.uv - half_sz, half_sz, r);
        let alpha = 1.0 - smoothstep(-0.70, 0.70, d);
        return vec4<f32>(in.color.rgb * hs, in.color.a * alpha);
    }

    if (mode == 2) {
        let half_sz = in.params.yz * 0.5;
        let r = min(in.params.w, min(half_sz.x, half_sz.y));
        let d = sdf_round_box(in.uv - half_sz, half_sz, r);
        let mask = 1.0 - smoothstep(-0.70, 0.70, d);
        if (mask <= 0.002) { discard; }
        let screen_uv = clamp(in.clip.xy / max(u_screen.size, vec2<f32>(1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
        let bokeh = textureSampleLevel(t_backdrop, s_atlas, screen_uv, 0.0).rgb;
        let density = clamp(in.color.a, 0.0, 1.0);
        let v_frac = clamp(in.uv.y / max(in.params.z, 1.0), 0.0, 1.0);
        let glass_rgb = mix(bokeh * 1.10, in.color.rgb * hs, density);
        let outer_bdr = clamp((1.0 - smoothstep(-0.5, 0.7, d)) - (1.0 - smoothstep(-1.6, -0.5, d)), 0.0, 1.0);
        let top_hi = outer_bdr * mix(0.22, 0.10, smoothstep(0.0, 0.30, v_frac)) * hs;
        return vec4<f32>(clamp(glass_rgb + vec3<f32>(top_hi), vec3<f32>(0.0), vec3<f32>(hi_cap)), mask);
    }

    if (mode == 3) {
        let dist = length(in.uv);
        let core_r = max(in.params.y, 0.05);
        let core = 1.0 - smoothstep(core_r - 0.10, core_r + 0.08, dist);
        let halo = exp(-dist * dist * 5.2) * 0.42;
        let alpha = clamp((core + halo) * in.color.a, 0.0, 1.0);
        let bright = in.color.rgb * (1.0 + core * 0.22) * hs;
        return vec4<f32>(bright, alpha);
    }

    if (mode == 4) {
        let r_target = in.params.y;
        let norm_v = clamp(in.params.z, 0.0, 1.0);
        let is_bi = in.params.w > 0.5;
        let dist = length(in.uv);
        let ring = 1.0 - smoothstep(0.65, 1.55, abs(dist - r_target));
        let ang = atan2(in.uv.x, -in.uv.y);
        let min_a = -2.3561945;
        let max_a =  2.3561945;
        if (ang < min_a - 0.05 || ang > max_a + 0.05) { discard; }
        let in_sweep = (1.0 - smoothstep(max_a, max_a + 0.05, ang)) * smoothstep(min_a - 0.05, min_a, ang);
        let cur_a = mix(min_a, max_a, norm_v);
        let lo_a = select(min_a, min(0.0, cur_a), is_bi);
        let hi_a = select(cur_a, max(0.0, cur_a), is_bi);
        let in_val = select(0.0, 1.0, ang >= lo_a && ang <= hi_a) * in_sweep;
        let detent_tick = select(0.0, 1.0 - smoothstep(0.03, 0.06, abs(ang)), is_bi)
            * (1.0 - smoothstep(1.2, 2.2, abs(dist - (r_target + 3.0))));
        let tip = vec2<f32>(sin(cur_a) * r_target, -cos(cur_a) * r_target);
        let tip_d = length(in.uv - tip);
        let tip_dot = 1.0 - smoothstep(1.4, 2.6, tip_d);
        let track_a = ring * in_sweep * 0.22 * in.color.a;
        let active_a = ring * in_val * 0.88 * in.color.a;
        let detent_a = detent_tick * 0.55 * in.color.a;
        let tip_a = tip_dot * 0.98 * in.color.a;
        return vec4<f32>(in.color.rgb * hs, clamp(max(max(track_a, active_a), max(detent_a, tip_a)), 0.0, 1.0));
    }

    if (mode == 6) {
        // Multi-pixel soft SDF drop shadow (`uv = centered px`, `params = (6, half_w, half_h, radius_plus_blur)`)
        let half_sz = in.params.yz;
        let blur = max(in.params.w, 1.0);
        let d = sdf_round_box(in.uv, half_sz, min(blur * 0.55, min(half_sz.x, half_sz.y)));
        let soft = exp(-max(d, 0.0) * max(d, 0.0) / max(blur * blur * 0.36, 1.0));
        let alpha = in.color.a * soft * smoothstep(blur * 1.4, -1.0, d);
        return vec4<f32>(in.color.rgb * hs, alpha);
    }

    if (mode == 7) {
        // Floating smoked-obsidian glass capsule (`uv = local px`, `params = (7, w, h, radius)`)
        let half_sz = in.params.yz * 0.5;
        let r = min(in.params.w, min(half_sz.x, half_sz.y));
        let p = in.uv - half_sz;
        let d = sdf_round_box(p, half_sz, r);
        let mask = 1.0 - smoothstep(-0.70, 0.70, d);
        if (mask <= 0.002) { discard; }
        let screen_uv = clamp(in.clip.xy / max(u_screen.size, vec2<f32>(1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
        let bokeh = textureSampleLevel(t_backdrop, s_atlas, screen_uv, 0.0).rgb;
        let density = clamp(in.color.a, 0.0, 1.0);
        let rgb_fill = mix(bokeh * 0.90, in.color.rgb * hs, density);
        // Subtle 1 px outer hairline border (#ffffff1c ~ 0.11 alpha)
        let outer_bdr = clamp((1.0 - smoothstep(-0.35, 0.70, d)) - (1.0 - smoothstep(-1.45, -0.35, d)), 0.0, 1.0);
        // Top-edge inner specular highlight (#ffffff26 ~ 0.15 alpha)
        let is_top = smoothstep(2.2, 0.0, in.uv.y) * smoothstep(-3.0, -0.5, d);
        let top_spec = is_top * 0.15;
        let sheen = 0.015 * (1.0 - smoothstep(0.0, half_sz.y * 1.1, in.uv.y));
        let final_rgb = rgb_fill + vec3<f32>(outer_bdr * 0.11 + top_spec + sheen) * hs;
        return vec4<f32>(clamp(final_rgb, vec3<f32>(0.0), vec3<f32>(hi_cap)), mask * clamp(density + 0.08, 0.0, 1.0));
    }

    if (mode == 8) {
        let half_sz = in.params.yz * 0.5;
        let r = min(in.params.w, min(half_sz.x, half_sz.y));
        let d = sdf_round_box(in.uv - half_sz, half_sz, r);
        let outer_a = 1.0 - smoothstep(-0.55, 0.55, d);
        let inner_a = 1.0 - smoothstep(-1.60, -0.50, d);
        let ring = clamp(outer_a - inner_a, 0.0, 1.0);
        return vec4<f32>(in.color.rgb * hs, in.color.a * ring);
    }

    // mode == 5: Anti-aliased line segment
    let hw = max(in.params.y, 0.5);
    let d_px = abs(in.uv.y) * (hw + 1.0);
    let cov = 1.0 - smoothstep(max(hw - 0.55, 0.0), hw + 0.55, d_px);
    return vec4<f32>(in.color.rgb * hs, in.color.a * cov);
}
"#;

#[inline]
fn srgb_chan_to_linear(c: f32) -> f32 {
    let x = c.clamp(0.0, 1.0);
    if x <= 0.04045 {
        x / 12.92
    } else {
        ((x + 0.055) / 1.055).powf(2.4)
    }
}

#[inline]
pub(crate) fn ui_rgba(is_srgb_target: bool, r: u8, g: u8, b: u8, a: f32) -> [f32; 4] {
    let rf = r as f32 / 255.0;
    let gf = g as f32 / 255.0;
    let bf = b as f32 / 255.0;
    if is_srgb_target {
        [
            srgb_chan_to_linear(rf),
            srgb_chan_to_linear(gf),
            srgb_chan_to_linear(bf),
            a.clamp(0.0, 1.0),
        ]
    } else {
        [rf, gf, bf, a.clamp(0.0, 1.0)]
    }
}

