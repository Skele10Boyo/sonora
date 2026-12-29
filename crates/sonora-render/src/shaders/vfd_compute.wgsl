struct SonoraAudioUniform {
    tempo_and_pulse: vec4<f32>,
    ballistics: vec4<f32>,
    spectral_energy: vec4<f32>,
    loudness_a: vec4<f32>,
    loudness_key: vec4<f32>,
    phase_corr_8: array<vec4<f32>, 2>,
    chroma_12: array<vec4<f32>, 3>,
};

@group(0) @binding(0) var<uniform> u_audio: SonoraAudioUniform;
@group(0) @binding(1) var t_audio_data: texture_2d<f32>;
@group(0) @binding(2) var s_audio_sampler: sampler;

@group(1) @binding(0) var t_out: texture_storage_2d<rgba16float, write>;

@compute @workgroup_size(16, 16)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
    let dims = textureDimensions(t_out);
    if (gid.x >= dims.x || gid.y >= dims.y) { return; }

    let uv = (vec2<f32>(gid.xy) + 0.5) / vec2<f32>(dims);
    let bg = vec3<f32>(0.010, 0.016, 0.018);

    // Subtle hexagonal anode micro-mesh + 3 horizontal tungsten filament wires
    let mesh_x = fract(f32(gid.x) * 0.25);
    let mesh_y = fract(f32(gid.y) * 0.25);
    let anode_mask = select(0.92, 1.0, mesh_x > 0.12 && mesh_y > 0.14);

    let wire0 = exp(-pow((uv.y - 0.22) * 140.0, 2.0));
    let wire1 = exp(-pow((uv.y - 0.50) * 140.0, 2.0));
    let wire2 = exp(-pow((uv.y - 0.78) * 140.0, 2.0));
    let filament = vec3<f32>(0.85, 0.34, 0.14) * (wire0 + wire1 + wire2) * 0.18;

    let cyan = vec3<f32>(0.212, 0.961, 0.784);  // #36f5c8
    let coral = vec3<f32>(1.000, 0.298, 0.149); // #ff4c26

    var col = bg;

    // 28-bar stereo VFD spectrum matrix (mapped cleanly across [0.06..0.94] X)
    let bar_x = (uv.x - 0.05) / 0.90;
    if (bar_x >= 0.0 && bar_x <= 1.0 && uv.y >= 0.16 && uv.y <= 0.86) {
        let num_bars = 28.0;
        let bi = floor(bar_x * num_bars);
        let bx = fract(bar_x * num_bars);
        let in_bar_x = bx > 0.14 && bx < 0.86;

        let band_tex_x = i32(clamp((bi / num_bars) * 127.0, 0.0, 127.0));
        let spec_mid = textureLoad(t_audio_data, vec2<i32>(band_tex_x, 1), 0).b;
        let cqt_bin = i32(clamp((bi / num_bars) * 83.0, 0.0, 83.0));
        let cqt_val = textureLoad(t_audio_data, vec2<i32>(192 + cqt_bin, 1), 0).r;
        let level = clamp(max(spec_mid * 0.82, cqt_val * 0.95) + 0.08 * u_audio.ballistics.x, 0.0, 1.0);

        let ny = (0.86 - uv.y) / 0.70; // 0 bottom -> 1 top
        let num_segs = 18.0;
        let seg_idx = floor(ny * num_segs);
        let seg_y = fract(ny * num_segs);
        let in_seg = in_bar_x && seg_y > 0.18 && seg_y < 0.86;
        if (in_seg) {
            let seg_thr = (seg_idx + 0.5) / num_segs;
            let lit = seg_thr <= level;
            let peak_cap = (level > 0.004) && abs(seg_thr - min(level + 0.055, 0.97)) < (0.55 / num_segs);
            let is_top = seg_thr > 0.78;
            let active_col = select(cyan * 1.45, coral * 1.85, is_top || peak_cap);
            // 6% unlit anode ghost phosphor + vivid active emission
            let ghost_col = select(cyan, coral, is_top) * 0.06;
            col = bg + select(ghost_col, active_col, lit || peak_cap) * anode_mask;
        }
    }

    // Top status indicator pips (SOURCE DIRECT dry coral vs DSP active cyan)
    if (uv.y < 0.11 && uv.y > 0.04) {
        let pip_pos = (uv.x - 0.06) / 0.14;
        if (pip_pos >= 0.0 && pip_pos <= 1.0) {
            let is_dry = u_audio.tempo_and_pulse.w > 0.5;
            let ind_col = select(cyan * 1.35, coral * 1.65, is_dry);
            col = ind_col * 0.90 + bg;
        }
    }

    // Thin bezel frame highlight
    let border = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
    if (border < 0.015) {
        col += cyan * 0.08;
    }

    col += filament;
    textureStore(t_out, vec2<i32>(gid.xy), vec4<f32>(clamp(col, vec3<f32>(0.0), vec3<f32>(16.0)), 1.0));
}
