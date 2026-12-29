// Wave 20: Schott Coherent Fused Fiber-Optic Taper & Quad EM84 Magic-Eye Bridge (1536x512 Rgba16Float)
// Multi-zone UV layout matching forge_optics_fiber_magiceye.py:
//   - Tube 0 (LOW):    u in [0.008 .. 0.102]
//   - Tube 1 (LO-MID): u in [0.114 .. 0.208]
//   - Center Taper:    u in [0.220 .. 0.780] (coherent hex fiber honeycomb, ZnO cyan-mint + coral peaks)
//   - Tube 2 (HI-MID): u in [0.792 .. 0.886]
//   - Tube 3 (AIR):    u in [0.898 .. 0.992]

const BEZEL_SAFE_INSET_PX: f32 = 24.0;
const PLOT_HEADROOM_CAP: f32 = 0.84;
const RTA_BANDS: i32 = 32;

struct Wave20Uniform {
    params_a: vec4<f32>, // [fiber_pitch, persistence_ms, heater_glow, ghost_active]
    params_b: vec4<f32>, // [time_sec, dt_sec, fast_transient, hf_tremor]
    aux_a: vec4<f32>,    // [em84_low, em84_lomid, em84_himid, em84_air]
    aux_b: vec4<f32>,    // [em84_peak_0, em84_peak_1, em84_peak_2, em84_peak_3]
};

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_w20: Wave20Uniform;
@group(1) @binding(2) var<storage, read> band_buf: array<vec4<f32>>;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

// Returns (normalized radial dist [0..~1], snapped cell center uv) on a hexagonal fiber lattice
fn hex_fiber_dist(uv: vec2<f32>, cells_x: f32, aspect: f32) -> vec3<f32> {
    let sc = vec2<f32>(cells_x, cells_x / aspect * 1.1547005);
    let q = uv * sc;
    let r = vec2<f32>(1.0, 1.7320508);
    let h = r * 0.5;
    let a = q - r * floor(q / r + 0.5);
    let b = (q - h) - r * floor((q - h) / r + 0.5);
    let g_off = select(b, a, dot(a, a) < dot(b, b));
    let center = (q - g_off) / sc;
    let d_norm = length(g_off) * 2.0; // ~0 at core center, ~1 at cladding wall
    return vec3<f32>(d_norm, center.x, center.y);
}

fn render_em84_tube(local_u: f32, local_v: f32, energy_in: f32, peak_in: f32, heater_glow: f32, t_sec: f32) -> vec3<f32> {
    let energy = clamp(energy_in, 0.0, 1.0);
    let peak_e = clamp(peak_in, 0.0, 1.0);
    let heater = clamp(heater_glow, 0.20, 1.50);

    // Cylindrical glass envelope shading (dark evacuated tube interior)
    let cyl_x = (local_u - 0.5) * 2.0;
    let cyl_z = sqrt(max(1.0 - cyl_x * cyl_x, 0.02));
    var col = vec3<f32>(0.006, 0.012, 0.010);

    // Warm 6.3V 2200K tungsten cathode heater filament glow behind base getter cap
    let fil_y = local_v - 0.075;
    let fil_g = smoothstep(0.002, 0.025, energy);
    let fil_glow = exp(-pow(fil_y * 14.0, 2.0)) * exp(-pow(cyl_x * 2.1, 2.0)) * (0.94 + 0.06 * sin(t_sec * 12.0) * fil_g);
    let cap_mask = smoothstep(0.055, 0.092, local_v);
    col += vec3<f32>(1.18, 0.34, 0.04) * fil_glow * heater * 0.92;

    // P31 emerald-green opposing phosphor ribbon target window (v in [0.14 .. 0.84])
    let p31 = vec3<f32>(0.08, 1.24, 0.34);
    let target_w = 1.0 - smoothstep(0.58, 0.78, abs(cyl_x));
    let in_win = smoothstep(0.12, 0.15, local_v) * (1.0 - smoothstep(PLOT_HEADROOM_CAP - 0.01, PLOT_HEADROOM_CAP + 0.02, local_v));

    // Faint unlit phosphor anode strip & fine horizontal accelerator mesh
    let mesh_line = 0.88 + 0.12 * sin(local_v * 180.0);
    col += vec3<f32>(0.014, 0.042, 0.020) * target_w * in_win * cap_mask;

    // Opposing green curtains close inward from top (0.83) and bottom (0.14) toward center (0.485)
    let center_v = 0.485;
    let half_span = 0.345;
    let closure = clamp(energy * (0.72 + 0.28 * heater), 0.0, 1.0);
    let gap_half = half_span * (1.0 - closure);
    let d_from_center = abs(local_v - center_v);

    // Feathered electron-beam edge penumbra at shadow-bar boundaries
    let curtain_m = smoothstep(gap_half - 0.032, gap_half + 0.016, d_from_center) * target_w * in_win;
    let peak_gap = half_span * (1.0 - clamp(peak_e * (0.72 + 0.28 * heater), 0.08, 1.0));
    let overlap_line = exp(-pow((d_from_center - peak_gap) * 55.0, 2.0)) * target_w * in_win;
    let full_close_flash = exp(-pow(d_from_center * 38.0, 2.0)) * smoothstep(0.72, 0.99, closure) * target_w * in_win;

    let ribbon_rad = (p31 * (0.82 + 0.65 * energy) * curtain_m
                    + vec3<f32>(0.24, 1.48, 0.56) * overlap_line * 0.52
                    + vec3<f32>(0.55, 1.65, 0.72) * full_close_flash * 0.85) * mesh_line * (0.65 + 0.35 * cyl_z);
    col += ribbon_rad;

    // Subtle cylindrical glass envelope grazing rim reflection
    let glass_rim = pow(1.0 - cyl_z, 3.2);
    col += vec3<f32>(0.16, 0.26, 0.22) * glass_rim * 0.36;
    return col;
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let fw = f32(dims.x);
    let fh = f32(dims.y);
    let u = (f32(gid.x) + 0.5) / fw;
    let v = (f32(gid.y) + 0.5) / fh;
    let uy = 1.0 - v; // 0 bottom, 1 top

    let pitch_scale = clamp(safe_fin(u_w20.params_a.x), 0.35, 1.65);
    let heater_glow = clamp(safe_fin(u_w20.params_a.z), 0.20, 1.50);
    let ghost_on = safe_fin(u_w20.params_a.w) > 0.5;
    let t_sec = safe_fin(u_w20.params_b.x);

    var col = vec3<f32>(0.006, 0.010, 0.012);

    // Quad EM84 Magic-Eye flanking zones matching forge_optics_fiber_magiceye.py UVs
    if (u >= 0.008 && u <= 0.102) {
        col = render_em84_tube((u - 0.008) / 0.094, uy, safe_fin(u_w20.aux_a.x), safe_fin(u_w20.aux_b.x), heater_glow, t_sec);
    } else if (u >= 0.114 && u <= 0.208) {
        col = render_em84_tube((u - 0.114) / 0.094, uy, safe_fin(u_w20.aux_a.y), safe_fin(u_w20.aux_b.y), heater_glow, t_sec);
    } else if (u >= 0.792 && u <= 0.886) {
        col = render_em84_tube((u - 0.792) / 0.094, uy, safe_fin(u_w20.aux_a.z), safe_fin(u_w20.aux_b.z), heater_glow, t_sec);
    } else if (u >= 0.898 && u <= 0.992) {
        col = render_em84_tube((u - 0.898) / 0.094, uy, safe_fin(u_w20.aux_a.w), safe_fin(u_w20.aux_b.w), heater_glow, t_sec);
    } else if (u >= 0.220 && u <= 0.780) {
        // Center Schott Coherent Fused Hexagonal Fiber-Optic Taper (24k virtual clad fibers scaled by Fiber Pitch)
        let fx = (u - 0.220) / 0.560;
        let fy = uy;
        let safe_px = BEZEL_SAFE_INSET_PX / (fw * 0.560);
        let safe_py = BEZEL_SAFE_INSET_PX / fh;
        let inner_x = (fx - safe_px) / max(1.0 - 2.0 * safe_px, 0.01);
        let inner_y = (fy - safe_py) / max(1.0 - 2.0 * safe_py, 0.01);

        // Coherent hexagonal fiber cladding lattice (~210 x 105 = ~22,000+ fibers at 1.0x pitch)
        let cells_x = 190.0 / pitch_scale;
        let aspect_center = (0.560 * fw) / fh;
        let hx = hex_fiber_dist(vec2<f32>(fx, fy), cells_x, aspect_center);
        let r_hex = hx.x;
        let core_u = (hx.y - safe_px) / max(1.0 - 2.0 * safe_px, 0.01);
        let core_v = (hx.z - safe_py) / max(1.0 - 2.0 * safe_py, 0.01);

        // Crisp dark borosilicate cladding honeycomb & NA Fresnel core falloff
        let core_mask = smoothstep(0.92, 0.68, r_hex);
        let na_falloff = 1.0 - 0.34 * r_hex * r_hex;
        let cladding_tint = vec3<f32>(0.010, 0.014, 0.018);

        let zno_mint = vec3<f32>(0.08, 1.18, 0.74);  // #38f2c8 linear HDR
        let coral_pk = vec3<f32>(1.32, 0.20, 0.09);  // #ff5e42 linear HDR
        var fiber_signal = vec3<f32>(0.010, 0.022, 0.020);

        if (core_u >= 0.0 && core_u <= 1.0 && core_v >= 0.0 && core_v <= 1.0) {
            let b_pos = clamp(core_u * f32(RTA_BANDS), 0.0, f32(RTA_BANDS) - 0.001);
            let bi = i32(floor(b_pos));
            let bx = fract(b_pos);
            let st = band_buf[bi];
            let live_h = clamp(safe_fin(st.x), 0.0, 1.0) * PLOT_HEADROOM_CAP;
            let peak_h = clamp(safe_fin(st.y), 0.0, 1.0) * PLOT_HEADROOM_CAP;

            let bar_x = smoothstep(0.08, 0.16, bx) * (1.0 - smoothstep(0.84, 0.92, bx));

            // Signal-excited graticule strictly clamped to uy in [0.08 .. PLOT_HEADROOM_CAP]
            if (core_v >= 0.08 && core_v <= PLOT_HEADROOM_CAP) {
                let h_g = abs(fract(core_v * 5.0) - 0.5) < 0.016;
                let v_g = abs(fract(core_u * 8.0) - 0.5) < 0.012;
                if (h_g || v_g) {
                    let exc = exp(-abs(core_v - live_h) * 5.5) * (0.28 + 0.72 * live_h);
                    fiber_signal += zno_mint * mix(0.03, 0.18, exc);
                }
            }

            // Segmented zero-parallax ZnO cyan-mint phosphor RTA piped to fiber face
            let seg_y = smoothstep(0.10, 0.24, fract(core_v * 28.0)) * (1.0 - smoothstep(0.76, 0.90, fract(core_v * 28.0)));
            if (core_v >= 0.04 && core_v <= live_h) {
                let grad = 0.78 + 0.42 * (core_v / PLOT_HEADROOM_CAP);
                fiber_signal += zno_mint * grad * bar_x * (0.65 + 0.35 * seg_y);
            }
            // Subtle optical crosstalk bloom between adjacent fused fibers
            if (core_v >= 0.02 && core_v <= live_h + 0.08) {
                fiber_signal += zno_mint * exp(-max(core_v - live_h, 0.0) * 26.0) * bar_x * 0.14;
            }
            // Coral-vermilion peak-hold segment
            if (peak_h > 0.04 && abs(core_v - peak_h) < 0.020) {
                fiber_signal += coral_pk * bar_x * 1.25;
            }
            // Ghost Reference faint amber-mint target pip
            if (ghost_on) {
                let ref_h = clamp(safe_fin(st.w), 0.0, 1.0) * PLOT_HEADROOM_CAP;
                if (abs(core_v - ref_h) < 0.014) {
                    fiber_signal += vec3<f32>(1.05, 0.74, 0.26) * 0.52;
                }
            }
        }

        // Jewel-like chamfered optical perimeter frame glow on the Schott taper edges
        let edge_frame = max(1.0 - smoothstep(0.0, 0.045, min(inner_x, 1.0 - inner_x)),
                             1.0 - smoothstep(0.0, 0.075, min(inner_y, 1.0 - inner_y)));
        col = mix(cladding_tint, fiber_signal * na_falloff, core_mask);
        col += zno_mint * edge_frame * 0.14;
    }

    // Incandescent HDR core desaturation capped at 0.34
    let peak_c = max(col.r, max(col.g, col.b));
    let desat = min(smoothstep(1.90, 3.80, peak_c) * 0.34, 0.34);
    col = mix(col, vec3<f32>(0.94, 1.00, 0.96) * peak_c, desat);
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(5.5));
    textureStore(t_out, vec2<i32>(i32(gid.x), i32(gid.y)), vec4<f32>(col, 1.0));
}
