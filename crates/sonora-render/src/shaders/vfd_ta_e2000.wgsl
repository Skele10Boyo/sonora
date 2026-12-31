struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

struct SonyWave01VfdUniform {
    band_levels_12: array<vec4<f32>, 3>,
    peak_holds_12: array<vec4<f32>, 3>,
    eq_band_markers_12: array<vec4<f32>, 3>, // [0] = [level_12, peak_12, source_code, air_hx_on]
    eq_curve_32: array<vec4<f32>, 8>,
    status_a: vec4<f32>, // [dbfb_active, dbfb_gain_norm, surround_active, venue_code]
    status_b: vec4<f32>, // [master_volume_norm, dsp_bypass, bass_norm, treble_norm]
    para_nodes_3: array<vec4<f32>, 3>,
    tuning: vec4<f32>,   // [phosphor_core, graticule_exc, anode_mesh, 0.0]
    stream_meta: vec4<u32>,
    rate_packed: vec4<u32>,
    footer_packed: array<vec4<u32>, 3>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;
@group(1) @binding(1) var<uniform> u_vfd: SonyWave01VfdUniform;

fn safe_fin(v: f32) -> f32 {
    if (!(v == v) || abs(v) > 1.0e4) { return 0.0; }
    return v;
}

fn srgb_ch_to_lin(c: f32) -> f32 {
    let v = clamp(c, 0.0, 1.0);
    return select(pow((v + 0.055) / 1.055, 2.4), v / 12.92, v <= 0.04045);
}

// Closed-form inverse of tonemap.wgsl aces_filmic(x) so target sRGB albedos
// (#050302 vacuum cavity, #130d08 unlit ghost pads) survive ACES toe slope accurately.
fn aces_inv_ch(y_in: f32) -> f32 {
    let y = clamp(y_in, 0.0, 0.96);
    let a = 2.51 - 2.43 * y;
    let b = 0.03 - 0.59 * y;
    let c = -0.14 * y;
    let disc = max(b * b - 4.0 * a * c, 0.0);
    return max((-b + sqrt(disc)) / max(2.0 * a, 1.0e-5), 0.0);
}

fn srgb_to_aces_hdr(c_srgb: vec3<f32>) -> vec3<f32> {
    let lin = vec3<f32>(
        srgb_ch_to_lin(c_srgb.r),
        srgb_ch_to_lin(c_srgb.g),
        srgb_ch_to_lin(c_srgb.b),
    );
    return vec3<f32>(aces_inv_ch(lin.r), aces_inv_ch(lin.g), aces_inv_ch(lin.b));
}

fn read13_level(i: i32) -> f32 {
    if (i < 0) { return 0.0; }
    if (i >= 12) { return clamp(safe_fin(u_vfd.eq_band_markers_12[0].x), 0.0, 1.0); }
    return clamp(safe_fin(u_vfd.band_levels_12[i / 4][i % 4]), 0.0, 1.0);
}

fn read13_peak(i: i32) -> f32 {
    if (i < 0) { return 0.0; }
    if (i >= 12) { return clamp(safe_fin(u_vfd.eq_band_markers_12[0].y), 0.0, 1.0); }
    return clamp(safe_fin(u_vfd.peak_holds_12[i / 4][i % 4]), 0.0, 1.0);
}

fn read32(arr: array<vec4<f32>, 8>, i: i32) -> f32 {
    let idx = clamp(i, 0, 31);
    return safe_fin(arr[idx / 4][idx % 4]);
}

fn catmull_eq(u: f32) -> f32 {
    let f = clamp(u, 0.0, 1.0) * 31.0;
    let i1 = i32(floor(f));
    let t = fract(f);
    let p0 = read32(u_vfd.eq_curve_32, max(i1 - 1, 0));
    let p1 = read32(u_vfd.eq_curve_32, i1);
    let p2 = read32(u_vfd.eq_curve_32, min(i1 + 1, 31));
    let p3 = read32(u_vfd.eq_curve_32, min(i1 + 2, 31));
    let t2 = t * t;
    let t3 = t2 * t;
    return 0.5 * (
        (2.0 * p1)
        + (-p0 + p2) * t
        + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * t2
        + (-p0 + 3.0 * p1 - 3.0 * p2 + p3) * t3
    );
}

fn sd_round_box_2d(p: vec2<f32>, b: vec2<f32>, r: f32) -> f32 {
    let q = abs(p) - b + vec2<f32>(r, r);
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

// Analytical 2D hexagonal wire anode mesh distance (0 on wire edge, 0.5 at cell center).
fn hex_mesh_edge_dist(p: vec2<f32>) -> f32 {
    let r = vec2<f32>(1.0, 1.7320508);
    let h = r * 0.5;
    let a = p - r * floor(p / r + vec2<f32>(0.5));
    let b = (p - h) - r * floor((p - h) / r + vec2<f32>(0.5));
    let gv = select(b, a, dot(a, a) < dot(b, b));
    let ag = abs(gv);
    return 0.5 - max(dot(ag, normalize(r)), ag.x);
}

fn vfd_hash21(p_in: vec2<f32>) -> f32 {
    var p = fract(p_in * vec2<f32>(127.1, 311.7));
    p += dot(p, p + vec2<f32>(34.23, 34.23));
    return fract(p.x * p.y);
}

// Plane 3: Static micro-crystalline ZnO ceramic phosphor grain inside lit anodes only.
fn zno_phosphor_grain(px: f32, py: f32) -> f32 {
    let p = floor(vec2<f32>(px, py));
    let h1 = vfd_hash21(p * 0.73 + vec2<f32>(11.3, 47.7));
    let h2 = vfd_hash21(floor(p * 0.5) * 1.19 + vec2<f32>(5.1, 29.3));
    return 0.94 + 0.12 * (0.65 * h1 + 0.35 * h2);
}

// Crisp 5x7 dot-matrix vacuum fluorescent glyph table (row 0..3 in .x bytes, row 4..6 in .y bytes).
fn glyph_bits(code: u32) -> vec2<u32> {
    switch (code) {
        case 33u: { return vec2<u32>(0x04040404u, 0x040004u); } // !
        case 34u: { return vec2<u32>(0x000A0A0Au, 0x000000u); } // "
        case 38u: { return vec2<u32>(0x0814120Cu, 0x0D1215u); } // &
        case 39u: { return vec2<u32>(0x00080404u, 0x000000u); } // '
        case 40u: { return vec2<u32>(0x08080402u, 0x020408u); } // (
        case 41u: { return vec2<u32>(0x02020408u, 0x080402u); } // )
        case 43u: { return vec2<u32>(0x1F040400u, 0x000404u); } // +
        case 44u: { return vec2<u32>(0x00000000u, 0x080404u); } // ,
        case 45u: { return vec2<u32>(0x1F000000u, 0x000000u); } // -
        case 46u: { return vec2<u32>(0x00000000u, 0x0C0C00u); } // .
        case 47u: { return vec2<u32>(0x04020201u, 0x100808u); } // /
        case 48u: { return vec2<u32>(0x1513110Eu, 0x0E1119u); } // 0
        case 49u: { return vec2<u32>(0x04040C04u, 0x0E0404u); } // 1
        case 50u: { return vec2<u32>(0x0601110Eu, 0x1F1008u); } // 2
        case 51u: { return vec2<u32>(0x0601110Eu, 0x0E1101u); } // 3
        case 52u: { return vec2<u32>(0x120A0602u, 0x02021Fu); } // 4
        case 53u: { return vec2<u32>(0x011E101Fu, 0x0E1101u); } // 5
        case 54u: { return vec2<u32>(0x1E100806u, 0x0E1111u); } // 6
        case 55u: { return vec2<u32>(0x0402011Fu, 0x080808u); } // 7
        case 56u: { return vec2<u32>(0x0E11110Eu, 0x0E1111u); } // 8
        case 57u: { return vec2<u32>(0x0F11110Eu, 0x0C0201u); } // 9
        case 58u: { return vec2<u32>(0x000C0000u, 0x000C00u); } // :
        case 65u: { return vec2<u32>(0x1F11110Eu, 0x111111u); } // A
        case 66u: { return vec2<u32>(0x1E11111Eu, 0x1E1111u); } // B
        case 67u: { return vec2<u32>(0x1010110Eu, 0x0E1110u); } // C
        case 68u: { return vec2<u32>(0x1111121Cu, 0x1C1211u); } // D
        case 69u: { return vec2<u32>(0x1E10101Fu, 0x1F1010u); } // E
        case 70u: { return vec2<u32>(0x1E10101Fu, 0x101010u); } // F
        case 71u: { return vec2<u32>(0x1710110Eu, 0x0F1111u); } // G
        case 72u: { return vec2<u32>(0x1F111111u, 0x111111u); } // H
        case 73u: { return vec2<u32>(0x0404040Eu, 0x0E0404u); } // I
        case 74u: { return vec2<u32>(0x02020207u, 0x0C1212u); } // J
        case 75u: { return vec2<u32>(0x18141211u, 0x111214u); } // K
        case 76u: { return vec2<u32>(0x10101010u, 0x1F1010u); } // L
        case 77u: { return vec2<u32>(0x15151B11u, 0x111111u); } // M
        case 78u: { return vec2<u32>(0x15151911u, 0x111113u); } // N
        case 79u: { return vec2<u32>(0x1111110Eu, 0x0E1111u); } // O
        case 80u: { return vec2<u32>(0x1E11111Eu, 0x101010u); } // P
        case 81u: { return vec2<u32>(0x1111110Eu, 0x0D1215u); } // Q
        case 82u: { return vec2<u32>(0x1E11111Eu, 0x111214u); } // R
        case 83u: { return vec2<u32>(0x0E10110Eu, 0x0E1101u); } // S
        case 84u: { return vec2<u32>(0x0404041Fu, 0x040404u); } // T
        case 85u: { return vec2<u32>(0x11111111u, 0x0E1111u); } // U
        case 86u: { return vec2<u32>(0x11111111u, 0x040A11u); } // V
        case 87u: { return vec2<u32>(0x15111111u, 0x111B15u); } // W
        case 88u: { return vec2<u32>(0x040A1111u, 0x11110Au); } // X
        case 89u: { return vec2<u32>(0x040A1111u, 0x040404u); } // Y
        case 90u: { return vec2<u32>(0x0402011Fu, 0x1F1008u); } // Z
        case 91u: { return vec2<u32>(0x0808080Eu, 0x0E0808u); } // [
        case 93u: { return vec2<u32>(0x0202020Eu, 0x0E0202u); } // ]
        case 95u: { return vec2<u32>(0x00000000u, 0x1F0000u); } // _
        case 100u: { return vec2<u32>(0x110F0101u, 0x0F1111u); } // d
        case 107u: { return vec2<u32>(0x14121010u, 0x121418u); } // k
        case 122u: { return vec2<u32>(0x021F0000u, 0x1F0804u); } // z
        case 177u: { return vec2<u32>(0x041F0404u, 0x1F0004u); } // ±
        case 183u: { return vec2<u32>(0x0C0C0000u, 0x000000u); } // ·
        default: { return vec2<u32>(0u, 0u); }
    }
}

fn dot_bit(code: u32, col_i: i32, row_i: i32) -> f32 {
    if (col_i < 0 || col_i > 4 || row_i < 0 || row_i > 6) { return 0.0; }
    let bits = glyph_bits(code);
    let b = select(
        (bits.y >> (u32(row_i - 4) * 8u)) & 0xFFu,
        (bits.x >> (u32(row_i) * 8u)) & 0xFFu,
        row_i < 4,
    );
    return select(0.0, 1.0, ((b >> u32(4 - col_i)) & 1u) == 1u);
}

fn src_name_len(src_code: i32) -> i32 {
    switch (src_code) {
        case 1: { return 7; } // VIDEO 1
        case 2: { return 7; } // VIDEO 2
        case 4: { return 7; } // COAXIAL
        case 5: { return 5; } // TUNER
        case 6: { return 5; } // PHONO
        case 7: { return 2; } // CD
        case 8: { return 3; } // DAT
        case 9: { return 4; } // TAPE
        default: { return 9; } // OPTICAL 1
    }
}

fn src_name_char(src_code: i32, i: i32) -> u32 {
    switch (src_code) {
        case 1: { // VIDEO 1
            switch (i) { case 0: { return 86u; } case 1: { return 73u; } case 2: { return 68u; } case 3: { return 69u; } case 4: { return 79u; } case 5: { return 32u; } case 6: { return 49u; } default: { return 32u; } }
        }
        case 2: { // VIDEO 2
            switch (i) { case 0: { return 86u; } case 1: { return 73u; } case 2: { return 68u; } case 3: { return 69u; } case 4: { return 79u; } case 5: { return 32u; } case 6: { return 50u; } default: { return 32u; } }
        }
        case 4: { // COAXIAL
            switch (i) { case 0: { return 67u; } case 1: { return 79u; } case 2: { return 65u; } case 3: { return 88u; } case 4: { return 73u; } case 5: { return 65u; } case 6: { return 76u; } default: { return 32u; } }
        }
        case 5: { // TUNER
            switch (i) { case 0: { return 84u; } case 1: { return 85u; } case 2: { return 78u; } case 3: { return 69u; } case 4: { return 82u; } default: { return 32u; } }
        }
        case 6: { // PHONO
            switch (i) { case 0: { return 80u; } case 1: { return 72u; } case 2: { return 79u; } case 3: { return 78u; } case 4: { return 79u; } default: { return 32u; } }
        }
        case 7: { // CD
            switch (i) { case 0: { return 67u; } case 1: { return 68u; } default: { return 32u; } }
        }
        case 8: { // DAT
            switch (i) { case 0: { return 68u; } case 1: { return 65u; } case 2: { return 84u; } default: { return 32u; } }
        }
        case 9: { // TAPE
            switch (i) { case 0: { return 84u; } case 1: { return 65u; } case 2: { return 80u; } case 3: { return 69u; } default: { return 32u; } }
        }
        default: { // OPTICAL 1
            switch (i) { case 0: { return 79u; } case 1: { return 80u; } case 2: { return 84u; } case 3: { return 73u; } case 4: { return 67u; } case 5: { return 65u; } case 6: { return 76u; } case 7: { return 32u; } case 8: { return 49u; } default: { return 32u; } }
        }
    }
}

fn venue_len(venue_code: i32) -> i32 {
    switch (venue_code) {
        case 1: { return 12; } // CONCERT HALL
        case 2: { return 11; } // OPERA HOUSE
        case 3: { return 9; }  // JAZZ CLUB
        case 4: { return 9; }  // CATHEDRAL
        case 5: { return 7; }  // STADIUM
        case 6: { return 12; } // STUDIO PLATE
        default: { return 6; } // DIRECT
    }
}

fn venue_char(venue_code: i32, i: i32) -> u32 {
    switch (venue_code) {
        case 1: { // CONCERT HALL
            switch (i) { case 0: { return 67u; } case 1: { return 79u; } case 2: { return 78u; } case 3: { return 67u; } case 4: { return 69u; } case 5: { return 82u; } case 6: { return 84u; } case 7: { return 32u; } case 8: { return 72u; } case 9: { return 65u; } case 10: { return 76u; } case 11: { return 76u; } default: { return 32u; } }
        }
        case 2: { // OPERA HOUSE
            switch (i) { case 0: { return 79u; } case 1: { return 80u; } case 2: { return 69u; } case 3: { return 82u; } case 4: { return 65u; } case 5: { return 32u; } case 6: { return 72u; } case 7: { return 79u; } case 8: { return 85u; } case 9: { return 83u; } case 10: { return 69u; } default: { return 32u; } }
        }
        case 3: { // JAZZ CLUB
            switch (i) { case 0: { return 74u; } case 1: { return 65u; } case 2: { return 90u; } case 3: { return 90u; } case 4: { return 32u; } case 5: { return 67u; } case 6: { return 76u; } case 7: { return 85u; } case 8: { return 66u; } default: { return 32u; } }
        }
        case 4: { // CATHEDRAL
            switch (i) { case 0: { return 67u; } case 1: { return 65u; } case 2: { return 84u; } case 3: { return 72u; } case 4: { return 69u; } case 5: { return 68u; } case 6: { return 82u; } case 7: { return 65u; } case 8: { return 76u; } default: { return 32u; } }
        }
        case 5: { // STADIUM
            switch (i) { case 0: { return 83u; } case 1: { return 84u; } case 2: { return 65u; } case 3: { return 68u; } case 4: { return 73u; } case 5: { return 85u; } case 6: { return 77u; } default: { return 32u; } }
        }
        case 6: { // STUDIO PLATE
            switch (i) { case 0: { return 83u; } case 1: { return 84u; } case 2: { return 85u; } case 3: { return 68u; } case 4: { return 73u; } case 5: { return 79u; } case 6: { return 32u; } case 7: { return 80u; } case 8: { return 76u; } case 9: { return 65u; } case 10: { return 84u; } case 11: { return 69u; } default: { return 32u; } }
        }
        default: { // DIRECT
            switch (i) { case 0: { return 68u; } case 1: { return 73u; } case 2: { return 82u; } case 3: { return 69u; } case 4: { return 67u; } case 5: { return 84u; } default: { return 32u; } }
        }
    }
}

fn unpack_rate_char(idx: i32) -> u32 {
    if (idx < 0 || idx >= 16) { return 32u; }
    let w = u_vfd.rate_packed[idx >> 2];
    return (w >> (u32(idx & 3) * 8u)) & 0xFFu;
}

fn unpack_footer_char(idx: i32) -> u32 {
    if (idx < 0 || idx >= 48) { return 32u; }
    let w = u_vfd.footer_packed[idx >> 4][(idx >> 2) & 3];
    return (w >> (u32(idx & 3) * 8u)) & 0xFFu;
}

fn mid_telemetry_len() -> i32 {
    let r_len = clamp(i32(u_vfd.stream_meta.y), 4, 16);
    return 13 + r_len;
}

fn mid_telemetry_char(i: i32) -> u32 {
    // " · " (3) + rate (r_len) + " · SPACE: " (10)
    let r_len = clamp(i32(u_vfd.stream_meta.y), 4, 16);
    if (i == 0 || i == 2) { return 32u; }
    if (i == 1) { return 183u; }
    if (i < 3 + r_len) { return unpack_rate_char(i - 3); }
    let s = i - (3 + r_len);
    switch (s) {
        case 0: { return 32u; } case 1: { return 183u; } case 2: { return 32u; }
        case 3: { return 83u; } case 4: { return 80u; } case 5: { return 65u; } case 6: { return 67u; } case 7: { return 69u; } case 8: { return 58u; } case 9: { return 32u; }
        default: { return 32u; }
    }
}

fn top_left_len(src_code: i32, venue_code: i32) -> i32 {
    return src_name_len(src_code) + mid_telemetry_len() + venue_len(venue_code);
}

fn top_left_char(src_code: i32, venue_code: i32, i: i32) -> u32 {
    let sl = src_name_len(src_code);
    if (i < sl) { return src_name_char(src_code, i); }
    let m = i - sl;
    let ml = mid_telemetry_len();
    if (m < ml) { return mid_telemetry_char(m); }
    return venue_char(venue_code, m - ml);
}

fn top_right_len(contour_on: bool, air_hx: bool) -> i32 {
    if (contour_on && air_hx) { return 19; } // "CONTOUR ON · AIR HX"
    if (contour_on) { return 23; }           // "CONTOUR ON · XX-BIT DSP"
    if (air_hx) { return 19; }               // "LINEAR · AIR HX DSP"
    return 19;                               // "LINEAR · XX-BIT DSP"
}

fn top_right_char(contour_on: bool, air_hx: bool, i: i32) -> u32 {
    let bits = clamp(u_vfd.stream_meta.x, 8u, 64u);
    let b0 = 48u + (bits / 10u);
    let b1 = 48u + (bits % 10u);
    if (contour_on && air_hx) {
        // "CONTOUR ON · AIR HX" (19)
        switch (i) {
            case 0: { return 67u; } case 1: { return 79u; } case 2: { return 78u; } case 3: { return 84u; } case 4: { return 79u; } case 5: { return 85u; } case 6: { return 82u; } case 7: { return 32u; }
            case 8: { return 79u; } case 9: { return 78u; } case 10: { return 32u; } case 11: { return 183u; } case 12: { return 32u; }
            case 13: { return 65u; } case 14: { return 73u; } case 15: { return 82u; } case 16: { return 32u; } case 17: { return 72u; } case 18: { return 88u; }
            default: { return 32u; }
        }
    } else if (contour_on) {
        // "CONTOUR ON · XX-BIT DSP" (23)
        switch (i) {
            case 0: { return 67u; } case 1: { return 79u; } case 2: { return 78u; } case 3: { return 84u; } case 4: { return 79u; } case 5: { return 85u; } case 6: { return 82u; } case 7: { return 32u; }
            case 8: { return 79u; } case 9: { return 78u; } case 10: { return 32u; } case 11: { return 183u; } case 12: { return 32u; }
            case 13: { return b0; } case 14: { return b1; } case 15: { return 45u; } case 16: { return 66u; } case 17: { return 73u; } case 18: { return 84u; } case 19: { return 32u; } case 20: { return 68u; } case 21: { return 83u; } case 22: { return 80u; }
            default: { return 32u; }
        }
    } else if (air_hx) {
        // "LINEAR · AIR HX DSP" (19)
        switch (i) {
            case 0: { return 76u; } case 1: { return 73u; } case 2: { return 78u; } case 3: { return 69u; } case 4: { return 65u; } case 5: { return 82u; } case 6: { return 32u; } case 7: { return 183u; } case 8: { return 32u; }
            case 9: { return 65u; } case 10: { return 73u; } case 11: { return 82u; } case 12: { return 32u; } case 13: { return 72u; } case 14: { return 88u; } case 15: { return 32u; } case 16: { return 68u; } case 17: { return 83u; } case 18: { return 80u; }
            default: { return 32u; }
        }
    }
    // "LINEAR · XX-BIT DSP" (19)
    switch (i) {
        case 0: { return 76u; } case 1: { return 73u; } case 2: { return 78u; } case 3: { return 69u; } case 4: { return 65u; } case 5: { return 82u; } case 6: { return 32u; } case 7: { return 183u; } case 8: { return 32u; }
        case 9: { return b0; } case 10: { return b1; } case 11: { return 45u; } case 12: { return 66u; } case 13: { return 73u; } case 14: { return 84u; } case 15: { return 32u; } case 16: { return 68u; } case 17: { return 83u; } case 18: { return 80u; }
        default: { return 32u; }
    }
}

fn eq_footer_char(i: i32) -> u32 {
    // "5-BAND PARAMETRIC RESPONSE (±12 dB)" (35)
    switch (i) {
        case 0: { return 53u; } case 1: { return 45u; } case 2: { return 66u; } case 3: { return 65u; } case 4: { return 78u; } case 5: { return 68u; } case 6: { return 32u; }
        case 7: { return 80u; } case 8: { return 65u; } case 9: { return 82u; } case 10: { return 65u; } case 11: { return 77u; } case 12: { return 69u; } case 13: { return 84u; } case 14: { return 82u; } case 15: { return 73u; } case 16: { return 67u; } case 17: { return 32u; }
        case 18: { return 82u; } case 19: { return 69u; } case 20: { return 83u; } case 21: { return 80u; } case 22: { return 79u; } case 23: { return 78u; } case 24: { return 83u; } case 25: { return 69u; } case 26: { return 32u; }
        case 27: { return 40u; } case 28: { return 177u; } case 29: { return 49u; } case 30: { return 50u; } case 31: { return 32u; } case 32: { return 100u; } case 33: { return 66u; } case 34: { return 41u; }
        default: { return 32u; }
    }
}

fn studio_monitor_char(i: i32) -> u32 {
    // "STUDIO MONITOR" (14)
    switch (i) {
        case 0: { return 83u; } case 1: { return 84u; } case 2: { return 85u; } case 3: { return 68u; } case 4: { return 73u; } case 5: { return 79u; } case 6: { return 32u; }
        case 7: { return 77u; } case 8: { return 79u; } case 9: { return 78u; } case 10: { return 73u; } case 11: { return 84u; } case 12: { return 79u; } case 13: { return 82u; }
        default: { return 32u; }
    }
}

fn eq_db_tick_len(row: i32) -> i32 {
    switch (row) {
        case 0: { return 3; } // +12
        case 1: { return 2; } // +6
        case 2: { return 1; } // 0
        case 3: { return 2; } // -6
        default: { return 3; } // -12
    }
}

fn eq_db_tick_char(row: i32, i: i32) -> u32 {
    switch (row) {
        case 0: { if (i == 0) { return 43u; } if (i == 1) { return 49u; } return 50u; }
        case 1: { if (i == 0) { return 43u; } return 54u; }
        case 2: { return 48u; }
        case 3: { if (i == 0) { return 45u; } return 54u; }
        default: { if (i == 0) { return 45u; } if (i == 1) { return 49u; } return 50u; }
    }
}

fn sp_db_tick_len(row: i32) -> i32 {
    if (row == 0) { return 1; } // 0
    if (row == 1) { return 2; } // -6
    return 3;                   // -12, -24, -40
}

fn sp_db_tick_char(row: i32, i: i32) -> u32 {
    switch (row) {
        case 0: { return 48u; }
        case 1: { if (i == 0) { return 45u; } return 54u; }
        case 2: { if (i == 0) { return 45u; } if (i == 1) { return 49u; } return 50u; }
        case 3: { if (i == 0) { return 45u; } if (i == 1) { return 50u; } return 52u; }
        default: { if (i == 0) { return 45u; } if (i == 1) { return 52u; } return 48u; }
    }
}

fn band13_len(b: i32) -> i32 {
    switch (b) {
        case 2: { return 3; } // 100
        case 3: { return 3; } // 160
        case 4: { return 3; } // 250
        case 5: { return 3; } // 400
        case 6: { return 3; } // 630
        case 8: { return 4; } // 1.6k
        case 9: { return 4; } // 2.5k
        case 12: { return 3; } // 16k
        default: { return 2; } // 40, 63, 1k, 4k, 8k
    }
}

fn band13_char(b: i32, i: i32) -> u32 {
    switch (b) {
        case 0: { if (i == 0) { return 52u; } return 48u; } // 40
        case 1: { if (i == 0) { return 54u; } return 51u; } // 63
        case 2: { if (i == 0) { return 49u; } return 48u; } // 100
        case 3: { if (i == 0) { return 49u; } if (i == 1) { return 54u; } return 48u; } // 160
        case 4: { if (i == 0) { return 50u; } if (i == 1) { return 53u; } return 48u; } // 250
        case 5: { if (i == 0) { return 52u; } return 48u; } // 400
        case 6: { if (i == 0) { return 54u; } if (i == 1) { return 51u; } return 48u; } // 630
        case 7: { if (i == 0) { return 49u; } return 107u; } // 1k
        case 8: { if (i == 0) { return 49u; } if (i == 1) { return 46u; } if (i == 2) { return 54u; } return 107u; } // 1.6k
        case 9: { if (i == 0) { return 50u; } if (i == 1) { return 46u; } if (i == 2) { return 53u; } return 107u; } // 2.5k
        case 10: { if (i == 0) { return 52u; } return 107u; } // 4k
        case 11: { if (i == 0) { return 56u; } return 107u; } // 8k
        default: { if (i == 0) { return 49u; } if (i == 1) { return 54u; } return 107u; } // 16k
    }
}

fn eval_text_cov(
    px: f32,
    py: f32,
    ox_in: f32,
    oy_in: f32,
    cell: f32,
    gap: f32,
    count: i32,
    kind: i32,
    arg_a: i32,
    arg_b: i32,
) -> f32 {
    let ox = round(ox_in);
    let oy = round(oy_in);
    let pitch = cell * 5.0 + gap;
    let lx = px - ox;
    let ly = py - oy;
    if (lx < -1.0 || ly < -1.0 || ly >= cell * 7.0 + 1.0) { return 0.0; }
    let ci = i32(floor(lx / pitch));
    if (ci < 0 || ci >= count) { return 0.0; }
    let cx = lx - f32(ci) * pitch;
    if (cx < -0.6 || cx >= cell * 5.0 + 0.6) { return 0.0; }
    let col_i = i32(floor(cx / cell));
    let row_i = i32(floor(ly / cell));
    if (col_i < 0 || col_i > 4 || row_i < 0 || row_i > 6) { return 0.0; }

    var ch = 32u;
    if (kind == 0) { ch = top_left_char(arg_a, arg_b, ci); }
    else if (kind == 1) { ch = top_right_char(arg_a != 0, arg_b != 0, ci); }
    else if (kind == 2) { ch = eq_footer_char(ci); }
    else if (kind == 3) { ch = unpack_footer_char(ci); }
    else if (kind == 4) { ch = eq_db_tick_char(arg_a, ci); }
    else if (kind == 5) { ch = sp_db_tick_char(arg_a, ci); }
    else { ch = band13_char(arg_a, ci); }

    let lit = dot_bit(ch, col_i, row_i);
    if (lit < 0.5) { return 0.0; }

    let cell_px = vec2<f32>(cx - (f32(col_i) + 0.5) * cell, ly - (f32(row_i) + 0.5) * cell);
    let r_px = cell * 0.44;
    var dist_px = length(cell_px) - r_px;

    let half_w = cell * 0.52;
    let bridge_t = cell * 0.28;
    if (dot_bit(ch, col_i - 1, row_i) > 0.5 && cell_px.x < 0.0) {
        let d_bar = max(abs(cell_px.x + half_w * 0.5) - half_w * 0.5, abs(cell_px.y) - bridge_t);
        dist_px = min(dist_px, d_bar);
    }
    if (dot_bit(ch, col_i + 1, row_i) > 0.5 && cell_px.x > 0.0) {
        let d_bar = max(abs(cell_px.x - half_w * 0.5) - half_w * 0.5, abs(cell_px.y) - bridge_t);
        dist_px = min(dist_px, d_bar);
    }
    if (dot_bit(ch, col_i, row_i - 1) > 0.5 && cell_px.y < 0.0) {
        let d_bar = max(abs(cell_px.x) - bridge_t, abs(cell_px.y + half_w * 0.5) - half_w * 0.5);
        dist_px = min(dist_px, d_bar);
    }
    if (dot_bit(ch, col_i, row_i + 1) > 0.5 && cell_px.y > 0.0) {
        let d_bar = max(abs(cell_px.x) - bridge_t, abs(cell_px.y - half_w * 0.5) - half_w * 0.5);
        dist_px = min(dist_px, d_bar);
    }

    // Strict 1.0 physical-pixel AA ramp across all resolutions up to 8192x4320.
    return 1.0 - smoothstep(-0.5, 0.5, dist_px);
}

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let fw = max(f32(dims.x), 1.0);
    let fh = max(f32(dims.y), 1.0);
    let px = f32(gid.x) + 0.5;
    let py = f32(gid.y) + 0.5;
    let uv = vec2<f32>(px / fw, py / fh);

    // Uniform scale factor scales cleanly up to 8192x4320 with zero virtual-grid clamping.
    let u_sc = clamp(min(fw / 1000.0, fh / 340.0), 0.58, 9.0);
    let core_ctrl = clamp(safe_fin(u_vfd.tuning.x), 0.0, 1.0);
    let grid_ctrl = clamp(safe_fin(u_vfd.tuning.y), 0.0, 1.0);
    let mesh_ctrl = clamp(safe_fin(u_vfd.tuning.z), 0.0, 1.0);

    // ACES-calibrated smoked vacuum cavity (#050302) & unlit ghost phosphor pads (#130d08)
    let bg_base = srgb_to_aces_hdr(vec3<f32>(0.0196, 0.0118, 0.0078));
    let ghost_pad = srgb_to_aces_hdr(vec3<f32>(0.0745, 0.0510, 0.0314));
    let amber_hdr = vec3<f32>(1.42, 0.45, 0.028);          // self-emissive VFD amber > 1.15
    let amber_core = vec3<f32>(2.02, 0.92, 0.15);
    let vermilion_hdr = vec3<f32>(1.78, 0.095, 0.020);     // #ff4e32 hot red
    let vermilion_core = vec3<f32>(2.32, 0.28, 0.070);
    let cyan_hdr = vec3<f32>(0.07, 1.50, 1.18);            // #58f2dc peak/telemetry
    let cyan_core = vec3<f32>(0.36, 2.08, 1.72);
    let reticle_amber = srgb_to_aces_hdr(vec3<f32>(1.000, 0.635, 0.220) * 0.34);

    // Physical-pixel hexagonal VFD wire anode mesh (~0.9 px wire at every resolution)
    let hex_pitch = clamp(5.2 * u_sc, 4.0, 44.0);
    let hd_px = hex_mesh_edge_dist(vec2<f32>(px, py) / hex_pitch) * hex_pitch;
    let hex_wire = 1.0 - smoothstep(-0.5, 0.5, hd_px - 0.45);
    let mesh_mul = 1.0 - hex_wire * (0.10 + 0.04 * mesh_ctrl);

    var col = bg_base;
    // Ultra-subtle ambient wire anode & 5 static 680 nm tungsten cathode filament hairlines (time-invariant)
    col += srgb_to_aces_hdr(vec3<f32>(0.055, 0.038, 0.025)) * hex_wire * (0.14 + 0.18 * mesh_ctrl);
    var fil_sum = 0.0;
    for (var fk = 0; fk < 5; fk = fk + 1) {
        let fy = fh * (f32(fk) + 1.0) / 6.0;
        let fd = (py - fy) / 0.95;
        fil_sum += exp(-fd * fd);
    }
    col += min(vec3<f32>(0.012, 0.002, 0.001) * fil_sum, vec3<f32>(0.012, 0.002, 0.001));

    // Subtle interior smoked-glass edge vignette
    let inner_vig = 1.0 - 0.22 * pow(length((uv - vec2<f32>(0.5, 0.52)) * vec2<f32>(1.1, 1.3)), 2.0);
    col *= clamp(inner_vig, 0.72, 1.0);

    // Layout coordinates scaled natively across 640x360 .. 8192x4320
    let pad_x = round(clamp(fw * 0.022, 14.0, 180.0));
    let pad_t = round(clamp(fh * 0.032, 10.0, 130.0));
    let pad_b = round(clamp(fh * 0.028, 8.0, 110.0));
    let inner_x0 = pad_x;
    let inner_x1 = fw - pad_x;
    let inner_w = max(inner_x1 - inner_x0, 200.0);

    let top_h = round(clamp(24.0 * u_sc, 16.0, fh * 0.12));
    let top_rule_y = floor(pad_t + top_h) + 0.5;
    let footer_h = round(clamp(18.0 * u_sc, 12.0, fh * 0.085));
    let footer_y = round(fh - pad_b - footer_h);

    let body_y0 = round(top_rule_y + clamp(10.0 * u_sc, 6.0, 90.0));
    let body_y1 = round(footer_y - clamp(6.0 * u_sc, 4.0, 60.0));
    let body_h = max(body_y1 - body_y0, 80.0);

    let split_x = floor(inner_x0 + inner_w * 0.46) + 0.5;

    // Decode live DSP/input state from uniform
    let src_code = i32(round(safe_fin(u_vfd.eq_band_markers_12[0].z)));
    let air_hx = u_vfd.eq_band_markers_12[0].w > 0.5;
    let dbfb_on = u_vfd.status_a.x > 0.5;
    let dsp_bypass = u_vfd.status_b.y > 0.5;
    let raw_venue = i32(round(safe_fin(u_vfd.status_a.w)));
    let venue_code = select(raw_venue, 0, dsp_bypass);
    let force_flat = dsp_bypass && !dbfb_on;

    // -------------------------------------------------------------------------
    // 1. Top Telemetry Row
    // -------------------------------------------------------------------------
    let tl_count = top_left_len(src_code, venue_code);
    let tr_count = top_right_len(dbfb_on, air_hx);
    let hdr_gap_r = 0.65;
    let tl_max_w = inner_w * 0.60;
    let tr_max_w = inner_w * 0.36;
    let tl_cell = min(2.05 * u_sc, tl_max_w / max(f32(tl_count) * (5.0 + hdr_gap_r), 1.0));
    let tr_cell = min(2.05 * u_sc, tr_max_w / max(f32(tr_count) * (5.0 + hdr_gap_r), 1.0));
    let hdr_cell = clamp(min(tl_cell, tr_cell), 0.85, 16.0);
    let hdr_gap = hdr_cell * hdr_gap_r;
    let hdr_pitch = hdr_cell * 5.0 + hdr_gap;
    let hdr_y = round(pad_t + (top_h - hdr_cell * 7.0) * 0.42);

    if (py >= pad_t - 4.0 && py <= top_rule_y + 4.0) {
        let tl_cov = eval_text_cov(px, py, inner_x0, hdr_y, hdr_cell, hdr_gap, tl_count, 0, src_code, venue_code);
        if (tl_cov > 0.001) {
            let tint = select(amber_hdr, vec3<f32>(1.65, 0.72, 0.14), dsp_bypass && venue_code == 0);
            col = mix(col, bg_base + tint * mesh_mul, tl_cov);
        }
        let tr_w = f32(tr_count) * hdr_pitch - hdr_gap;
        let tr_x = round(inner_x1 - tr_w);
        let tr_cov = eval_text_cov(px, py, tr_x, hdr_y, hdr_cell, hdr_gap, tr_count, 1, select(0, 1, dbfb_on), select(0, 1, air_hx));
        if (tr_cov > 0.001) {
            col = mix(col, bg_base + cyan_hdr * mesh_mul, tr_cov);
        }
    }

    // Crisp 1.0 px physical amber hairline rule beneath telemetry header
    let d_hdr_rule = abs(py - top_rule_y);
    if (d_hdr_rule <= 1.0 && px >= inner_x0 && px <= inner_x1) {
        let rm = 1.0 - smoothstep(-0.5, 0.5, d_hdr_rule - 0.5);
        col += reticle_amber * (0.85 + 0.35 * grid_ctrl) * rm;
    }

    // Crisp 1.0 px physical vertical amber zone divider (Parametric EQ 46% | Spectrum 54%)
    let d_split = abs(px - split_x);
    if (d_split <= 1.0 && py >= body_y0 - 4.0 && py <= body_y1 + 2.0) {
        let sm = 1.0 - smoothstep(-0.5, 0.5, d_split - 0.5);
        col += reticle_amber * (1.25 + 0.35 * grid_ctrl) * sm;
    }

    // -------------------------------------------------------------------------
    // 2. Left Zone (46%): 5-Band Parametric Response (±12 dB), 46 discrete dot columns
    // -------------------------------------------------------------------------
    let eq_lbl_w = round(clamp(32.0 * u_sc, 20.0, 260.0));
    let eq_x0 = round(inner_x0 + eq_lbl_w);
    let eq_x1 = round(split_x - clamp(16.0 * u_sc, 10.0, 140.0));
    let eq_w = max(eq_x1 - eq_x0, 80.0);
    let eq_y0 = round(body_y0 + clamp(6.0 * u_sc, 4.0, 52.0));
    let eq_y1 = round(body_y1 - clamp(18.0 * u_sc, 12.0, 150.0));
    let eq_h = max(eq_y1 - eq_y0, 48.0);

    // Left dB tick labels (+12, +6, 0, -6, -12)
    let tick_cell = clamp(1.38 * u_sc, 0.72, 11.0);
    let tick_gap = tick_cell * 0.65;
    let tick_pitch = tick_cell * 5.0 + tick_gap;
    if (px >= inner_x0 - 2.0 && px <= eq_x0 + 2.0 && py >= eq_y0 - 12.0 * u_sc && py <= eq_y1 + 12.0 * u_sc) {
        for (var r = 0; r < 5; r = r + 1) {
            let gy = floor(eq_y0 + (f32(r) / 4.0) * eq_h) + 0.5;
            let cnt = eq_db_tick_len(r);
            let tw = f32(cnt) * tick_pitch - tick_gap;
            let tx = round(eq_x0 - tw - clamp(8.5 * u_sc, 5.0, 64.0));
            let ty = round(gy - tick_cell * 3.5);
            let tc = eval_text_cov(px, py, tx, ty, tick_cell, tick_gap, cnt, 4, r, 0);
            if (tc > 0.001) {
                col = mix(col, bg_base + amber_hdr * 0.66 * mesh_mul, tc);
            }
        }
    }

    if (px >= eq_x0 - 12.0 * u_sc && px <= eq_x1 + 12.0 * u_sc && py >= eq_y0 - 12.0 * u_sc && py <= eq_y1 + 12.0 * u_sc) {
        // Strict 1.0 px physical warm-amber hairline reticle (+12, +6, 0, -6, -12 horizontal + 5 log vertical)
        if (px >= eq_x0 && px <= eq_x1 && py >= eq_y0 - 1.0 && py <= eq_y1 + 1.0) {
            for (var r = 0; r < 5; r = r + 1) {
                let gy = floor(eq_y0 + (f32(r) / 4.0) * eq_h) + 0.5;
                let dy = abs(py - gy);
                if (dy <= 1.0) {
                    let lm = 1.0 - smoothstep(-0.5, 0.5, dy - 0.5);
                    let boost = select(0.58, 1.20, r == 2);
                    col += reticle_amber * boost * (0.7 + 0.5 * grid_ctrl) * lm;
                }
            }
            for (var v = 0; v <= 5; v = v + 1) {
                let gx = floor(eq_x0 + (f32(v) / 5.0) * eq_w) + 0.5;
                let dx = abs(px - gx);
                if (dx <= 1.0 && py >= eq_y0 && py <= eq_y1) {
                    let lm = 1.0 - smoothstep(-0.5, 0.5, dx - 0.5);
                    col += reticle_amber * 0.45 * (0.7 + 0.5 * grid_ctrl) * lm;
                }
            }
        }

        // Physical 46 x 17 discrete VFD dot matrix (unlit ghost pads + active amber dot-curve)
        let n_cols = 46;
        let n_rows = 17;
        let col_step = eq_w / f32(n_cols);
        let row_step = eq_h / f32(n_rows - 1);
        let dot_rx = clamp(col_step * 0.34, 1.2, 26.0);
        let dot_ry = clamp(min(row_step * 0.28, col_step * 0.34), 1.1, 20.0);
        let dot_rad = min(dot_rx, dot_ry) * 0.65;

        let ci = i32(floor((px - eq_x0) / col_step));
        if (ci >= 0 && ci < n_cols) {
            let col_cx = floor(eq_x0 + (f32(ci) + 0.5) * col_step) + 0.5;
            let hz = 25.0 * pow(720.0, f32(ci) / 45.0);
            let u_eq = clamp(log(hz / 20.0) / log(1000.0), 0.0, 1.0);
            let eq_norm = select(clamp(catmull_eq(u_eq), -1.0, 1.0), 0.0, force_flat);
            let zero_r = 8; // exact 0 dB center row in 0..16
            let active_r = clamp(i32(round(f32(zero_r) - eq_norm * 8.0)), 0, n_rows - 1);
            let active_cy = floor(eq_y0 + f32(active_r) * row_step) + 0.5;

            // Localized soft glass halation behind the active dot column
            let d_glow = length(vec2<f32>((px - col_cx) / max(dot_rx * 2.0, 1.0), (py - active_cy) / max(dot_ry * 2.4, 1.0)));
            let halo = exp(-d_glow * d_glow * 1.65) * 0.055;
            col += amber_hdr * halo;

            let ri = i32(round((py - eq_y0) / row_step));
            if (ri >= 0 && ri < n_rows) {
                let row_cy = floor(eq_y0 + f32(ri) * row_step) + 0.5;
                let d_pad = sd_round_box_2d(
                    vec2<f32>(px - col_cx, py - row_cy),
                    vec2<f32>(dot_rx, dot_ry),
                    dot_rad,
                );
                let pad_cov = 1.0 - smoothstep(-0.5, 0.5, d_pad);
                if (pad_cov > 0.001) {
                    let is_curve = ri == active_r;
                    let is_stem = !is_curve && (abs(active_r - zero_r) > 0)
                        && ((ri >= zero_r && ri <= active_r) || (ri >= active_r && ri <= zero_r));
                    if (is_curve) {
                        let d_core = sd_round_box_2d(
                            vec2<f32>(px - col_cx, py - row_cy),
                            vec2<f32>(dot_rx * 0.52, dot_ry * 0.42),
                            dot_rad * 0.45,
                        );
                        let core_m = (1.0 - smoothstep(-0.5, 0.5, d_core)) * (0.45 + 0.55 * core_ctrl);
                        let zno = zno_phosphor_grain(px, py);
                        let dot_col = mix(amber_hdr * 1.18, amber_core, core_m * 0.72) * zno;
                        col = mix(col, bg_base + dot_col * mesh_mul, pad_cov);
                    } else if (is_stem) {
                        col = mix(col, bg_base + amber_hdr * 0.24 * mesh_mul, pad_cov);
                    } else {
                        col = mix(col, ghost_pad * (1.0 - 0.10 * hex_wire), pad_cov * 0.90);
                    }
                }
            }
            // Plane 1: 1.5 px downward 4.5% internal mineral-glass double reflection of active EQ dot
            let py_g = py - 1.5;
            if (py_g >= eq_y0 - row_step) {
                let ri_g = i32(round((py_g - eq_y0) / row_step));
                if (ri_g == active_r) {
                    let row_cy_g = floor(eq_y0 + f32(ri_g) * row_step) + 0.5;
                    let d_pad_g = sd_round_box_2d(
                        vec2<f32>(px - col_cx, py_g - row_cy_g),
                        vec2<f32>(dot_rx, dot_ry),
                        dot_rad,
                    );
                    let cov_g = 1.0 - smoothstep(-0.5, 0.5, d_pad_g);
                    col += 0.045 * amber_hdr * 1.18 * cov_g;
                }
            }
        }

        // Crisp 1.0 px AA SDF Diamond Parametric EQ Anchor Nodes (time-invariant: 0.000 silence jitter)
        let d_outer_r = clamp(5.8 * u_sc, 4.0, 26.0);
        let d_ring_t = clamp(1.35 * u_sc, 1.1, 4.2);
        for (var ni = 0; ni < 3; ni = ni + 1) {
            let node = u_vfd.para_nodes_3[ni];
            let node_active = node.w > 0.5;
            if (!node_active) { continue; }
            let nu = clamp(safe_fin(node.x), 0.0, 1.0);
            let ng = select(clamp(safe_fin(node.y), -1.0, 1.0), 0.0, force_flat);
            let nx = floor(eq_x0 + nu * eq_w) + 0.5;
            let ny = floor(eq_y0 + (0.5 - 0.5 * ng) * eq_h) + 0.5;
            let nd_px = (abs(px - nx) + abs(py - ny)) * 0.70710678 - d_outer_r;
            if (nd_px < 2.0) {
                let outer_m = 1.0 - smoothstep(-0.5, 0.5, nd_px);
                let inner_m = 1.0 - smoothstep(-0.5, 0.5, nd_px + d_ring_t);
                let ring_m = clamp(outer_m - inner_m, 0.0, 1.0);
                let core_m = 1.0 - smoothstep(-0.5, 0.5, nd_px + d_outer_r * 0.62);
                if (inner_m > 0.001) {
                    col = mix(col, bg_base * 0.85, inner_m * 0.78);
                }
                if (ring_m > 0.001) {
                    col = mix(col, bg_base + cyan_hdr * 1.15 * mesh_mul, ring_m);
                }
                if (core_m > 0.001) {
                    col = mix(col, bg_base + cyan_core * mesh_mul, core_m);
                }
            }
        }
    }

    // Bottom-left footer label: "5-BAND PARAMETRIC RESPONSE (±12 dB)"
    let foot_cell = clamp(1.48 * u_sc, 0.78, 11.5);
    let eq_foot_max = (split_x - inner_x0 - 16.0 * u_sc) / (35.0 * (5.0 + 0.68));
    let eq_foot_c = clamp(min(foot_cell, eq_foot_max), 0.70, 11.5);
    let eq_foot_g = eq_foot_c * 0.68;
    let foot_y = round(footer_y + (footer_h - eq_foot_c * 7.0) * 0.45);
    if (py >= footer_y - 3.0 && py <= fh && px <= split_x) {
        let fc = eval_text_cov(px, py, inner_x0, foot_y, eq_foot_c, eq_foot_g, 35, 2, 0, 0);
        if (fc > 0.001) {
            col = mix(col, bg_base + amber_hdr * 0.78 * mesh_mul, fc);
        }
    }

    // -------------------------------------------------------------------------
    // 3. Right Zone (54%): 13-Band x 22-Row Sony ES VFD Spectrum Analyzer
    // -------------------------------------------------------------------------
    let sp_lbl_w = round(clamp(30.0 * u_sc, 20.0, 240.0));
    let sp_x0 = round(split_x + clamp(14.0 * u_sc, 8.0, 120.0) + sp_lbl_w);
    let sp_x1 = round(inner_x1 - clamp(4.0 * u_sc, 2.0, 40.0));
    let sp_w = max(sp_x1 - sp_x0, 120.0);
    let sp_y0 = eq_y0;
    let sp_y1 = eq_y1;
    let sp_h = max(sp_y1 - sp_y0, 48.0);

    // Spectrum dB scale ticks (0, -6, -12, -24, -40)
    let sp_tick_x1 = round(sp_x0 - clamp(6.0 * u_sc, 4.0, 48.0));
    if (px >= split_x && px <= sp_x1 && py >= sp_y0 - 12.0 * u_sc && py <= sp_y1 + 12.0 * u_sc) {
        var marks = array<f32, 5>(0.04, 0.25, 0.48, 0.72, 0.95);
        for (var m = 0; m < 5; m = m + 1) {
            let my = floor(sp_y0 + marks[m] * sp_h) + 0.5;
            if (px <= sp_x0 + 2.0) {
                let cnt = sp_db_tick_len(m);
                let tw = f32(cnt) * tick_pitch - tick_gap;
                let tc = eval_text_cov(px, py, sp_tick_x1 - tw, my - tick_cell * 3.5, tick_cell, tick_gap, cnt, 5, m, 0);
                if (tc > 0.001) {
                    col = mix(col, bg_base + amber_hdr * 0.62 * mesh_mul, tc);
                }
            }
            let dy = abs(py - my);
            if (px >= sp_x0 && px <= sp_x1 && dy <= 1.0) {
                let gm = 1.0 - smoothstep(-0.5, 0.5, dy - 0.5);
                col += reticle_amber * 0.36 * (0.65 + 0.5 * grid_ctrl) * gm;
            }
        }
    }

    // 13 columns x 22 discrete phosphor segments (rows 0..17 amber, 18..21 vermilion-red, floating cyan peak cap)
    let n_bands = 13;
    let n_rows_sp = 22;
    let col_w = sp_w / f32(n_bands);
    let bar_w = max(floor(col_w * 0.70), 5.0);
    let row_step_sp = sp_h / f32(n_rows_sp);
    let gap_y = max(2.0, round(row_step_sp * 0.24));
    let seg_h = max(row_step_sp - gap_y, 1.4);
    let seg_rad = min(seg_h * 0.16, max(1.2, 0.9 * u_sc));

    if (px >= sp_x0 - 12.0 && px <= sp_x1 + 12.0 && py >= sp_y0 - 10.0 && py <= sp_y1 + 10.0) {
        let bi = i32(floor((px - sp_x0) / col_w));
        if (bi >= 0 && bi < n_bands) {
            let b_cx = floor(sp_x0 + (f32(bi) + 0.5) * col_w) + 0.5;
            let level = read13_level(bi);
            let peak = max(read13_peak(bi), level);

            // True-Zero Silence Lock: strictly 0 lit segments and 0 peak caps at digital silence
            let lit_rows = select(0, clamp(i32(round(level * f32(n_rows_sp))), 1, n_rows_sp), level >= 0.022);
            let peak_row = select(-1, clamp(i32(round(peak * f32(n_rows_sp))) - 1, 0, n_rows_sp - 1), peak >= 0.042);

            // Soft localized glass halation around active column segments (0.0 at silence)
            if (lit_rows > 0 || peak_row >= 0) {
                let top_lit_y = sp_y1 - f32(lit_rows) * row_step_sp;
                let dx_g = (px - b_cx) / max(bar_w * 0.68, 1.0);
                if (lit_rows > 0) {
                    let dy_bar = max(top_lit_y - py, max(py - sp_y1, 0.0)) / max(row_step_sp * 1.5, 1.0);
                    let bar_halo = exp(-(dx_g * dx_g * 1.45 + dy_bar * dy_bar * 1.75)) * (0.020 + 0.016 * level);
                    let is_hot_zone = py < sp_y1 - 17.5 * row_step_sp;
                    let halo_c = select(amber_hdr, vermilion_hdr, is_hot_zone);
                    col += halo_c * bar_halo;
                }
                if (peak_row >= 0) {
                    let pk_cy = floor(sp_y1 - (f32(peak_row) + 0.5) * row_step_sp) + 0.5;
                    let dx_p = (px - b_cx) / max(bar_w * 0.62, 1.0);
                    let dy_pk = (py - pk_cy) / max(row_step_sp * 1.2, 1.0);
                    col += cyan_hdr * exp(-(dx_p * dx_p * 1.3 + dy_pk * dy_pk * 1.9)) * 0.055;
                }
            }

            // Discrete segment SDF (rows 0..21 bottom-to-top) with 1.0 px physical AA & dark vacuum gaps
            let from_bot = sp_y1 - py;
            if (from_bot >= -0.5 && from_bot <= sp_h + 0.5) {
                let r_idx = i32(floor(clamp(from_bot, 0.0, sp_h - 0.001) / row_step_sp));
                let seg_cy = floor(sp_y1 - (f32(r_idx) + 0.5) * row_step_sp) + 0.5;
                let d_seg = sd_round_box_2d(
                    vec2<f32>(px - b_cx, py - seg_cy),
                    vec2<f32>(bar_w * 0.5, seg_h * 0.5),
                    seg_rad,
                );
                let seg_cov = 1.0 - smoothstep(-0.5, 0.5, d_seg);
                if (seg_cov > 0.001) {
                    // Crisp physical split-anode center hairline on wider bars
                    let split_atten = select(
                        1.0,
                        1.0 - 0.45 * (1.0 - smoothstep(-0.5, 0.5, abs(px - b_cx) - 0.5)),
                        bar_w >= 14.0,
                    );

                    let is_peak_cap = (r_idx == peak_row)
                        && (peak_row >= lit_rows || (peak_row == lit_rows - 1 && peak > level + 0.012));
                    let is_lit = r_idx < lit_rows;

                    let d_core = sd_round_box_2d(
                        vec2<f32>(px - b_cx, py - seg_cy),
                        vec2<f32>(bar_w * 0.36, seg_h * 0.24),
                        seg_rad * 0.5,
                    );
                    let core_m = (1.0 - smoothstep(-0.5, 0.5, d_core)) * (0.40 + 0.60 * core_ctrl);

                    let zno = zno_phosphor_grain(px, py);
                    var seg_col = ghost_pad;
                    if (is_peak_cap) {
                        seg_col = mix(cyan_hdr * 1.12, cyan_core, core_m * 0.56) * split_atten * zno;
                    } else if (is_lit) {
                        let r_frac = f32(r_idx) / f32(n_rows_sp - 1);
                        if (r_idx >= 18) {
                            // Rows 19..22 (1-indexed): Sony ES hot vermilion-red (#ff4e32)
                            let hot_gain = 1.00 + 0.22 * (f32(r_idx - 18) / 3.0);
                            seg_col = mix(vermilion_hdr * hot_gain, vermilion_core, core_m * 0.48) * split_atten * zno;
                        } else {
                            // Rows 1..18 (1-indexed): Sony ES warm amber (#ffa238)
                            let row_gain = 0.92 + 0.26 * r_frac;
                            seg_col = mix(amber_hdr * row_gain, amber_core, core_m * 0.44) * split_atten * zno;
                        }
                    } else {
                        seg_col = ghost_pad * (1.0 - 0.14 * hex_wire);
                    }
                    col = mix(col, bg_base + seg_col * mesh_mul, seg_cov);
                }
            }
            // Plane 1: 1.5 px downward 4.5% internal mineral-glass double reflection of lit spectrum segments (0.0 in silence)
            if (lit_rows > 0 || peak_row >= 0) {
                let from_bot_g = sp_y1 - (py - 1.5);
                if (from_bot_g >= -0.5 && from_bot_g <= sp_h + 0.5) {
                    let r_idx_g = i32(floor(clamp(from_bot_g, 0.0, sp_h - 0.001) / row_step_sp));
                    let seg_cy_g = floor(sp_y1 - (f32(r_idx_g) + 0.5) * row_step_sp) + 0.5;
                    let d_seg_g = sd_round_box_2d(
                        vec2<f32>(px - b_cx, (py - 1.5) - seg_cy_g),
                        vec2<f32>(bar_w * 0.5, seg_h * 0.5),
                        seg_rad,
                    );
                    let cov_g = 1.0 - smoothstep(-0.5, 0.5, d_seg_g);
                    if (cov_g > 0.001) {
                        let is_pk_g = (r_idx_g == peak_row)
                            && (peak_row >= lit_rows || (peak_row == lit_rows - 1 && peak > level + 0.012));
                        if (is_pk_g) {
                            col += 0.045 * cyan_hdr * 1.12 * cov_g;
                        } else if (r_idx_g < lit_rows) {
                            let r_frac_g = f32(r_idx_g) / f32(n_rows_sp - 1);
                            let g_col = select(
                                amber_hdr * (0.92 + 0.26 * r_frac_g),
                                vermilion_hdr * (1.00 + 0.22 * (f32(r_idx_g - 18) / 3.0)),
                                r_idx_g >= 18,
                            );
                            col += 0.045 * g_col * cov_g;
                        }
                    }
                }
            }
        }
    }

    // Dedicated frequency legend row beneath the 13 spectrum columns (40 .. 16k)
    let fl_cell = clamp(min(1.42 * u_sc, (col_w - 4.0) / 23.0), 0.72, 10.5);
    let fl_gap = fl_cell * 0.60;
    let fl_pitch = fl_cell * 5.0 + fl_gap;
    let fl_y = round(sp_y1 + clamp(6.0 * u_sc, 4.0, 52.0));
    if (py >= sp_y1 + 1.0 && py <= footer_y + 1.0 && px >= sp_x0 - 12.0 && px <= sp_x1 + 12.0) {
        let bi = i32(floor((px - sp_x0) / col_w));
        if (bi >= 0 && bi < n_bands) {
            let cnt = band13_len(bi);
            let tw = f32(cnt) * fl_pitch - fl_gap;
            let bx = round(sp_x0 + (f32(bi) + 0.5) * col_w - tw * 0.5);
            let cov = eval_text_cov(px, py, bx, fl_y, fl_cell, fl_gap, cnt, 6, bi, 0);
            if (cov > 0.001) {
                col = mix(col, bg_base + amber_hdr * 0.78 * mesh_mul, cov);
            }
        }
    }

    // Dedicated bottom-right cyan-mint footer: live now-playing label or default "SOURCE DIRECT · STUDIO MONITOR"
    let sm_cnt = clamp(i32(u_vfd.stream_meta.z), 1, 48);
    let sm_max_w = max(inner_x1 - split_x - 16.0 * u_sc, 80.0);
    let sm_cell = clamp(min(1.52 * u_sc, sm_max_w / max(f32(sm_cnt) * 5.70, 1.0)), 0.65, 11.5);
    let sm_gap = sm_cell * 0.70;
    let sm_pitch = sm_cell * 5.0 + sm_gap;
    let sm_w = f32(sm_cnt) * sm_pitch - sm_gap;
    let sm_x = max(round(inner_x1 - sm_w), round(split_x + 12.0 * u_sc));
    let sm_y = round(footer_y + (footer_h - sm_cell * 7.0) * 0.45);
    if (py >= footer_y - 3.0 && py <= fh && px >= split_x + 8.0 * u_sc) {
        let smc = eval_text_cov(px, py, sm_x, sm_y, sm_cell, sm_gap, sm_cnt, 3, 0, 0);
        if (smc > 0.001) {
            col = mix(col, bg_base + cyan_hdr * 0.88 * mesh_mul, smc);
        }
    }

    // Gentle anti-halation outer glass safety clamp
    col = clamp(col, vec3<f32>(0.0), vec3<f32>(8.0));
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(col, 1.0));
}
