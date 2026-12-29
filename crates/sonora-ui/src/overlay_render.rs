use bytemuck::{Pod, Zeroable};
use sonora_core::{
    format_dvr_badge_tabular, format_tonal_delta_db_tabular, AudioFrameSnapshot, EqOverlayMode,
    GhostReferenceMode, PresentationMode, SoundfieldVenue, TestSignalMode, DVR_CAPACITY_FRAMES,
    GHOST_REF_BANDS, SOURCE_DIRECT_LABEL,
};
use sonora_presets::PRESET_CATALOG;

use crate::glyph_atlas::{is_tabular_slot_char, GlyphAtlas, ATLAS_SIZE};
use crate::layout::{
    audio_dropdown_row_rect, audio_dropdown_visible_rows, classify_preset_display_tech,
    compute_diegetic_callout_layout, compute_studio_layout, compute_watchmaker_callouts_layout,
    db_to_gain_norm, dsp_bypass_button_rect, dsp_eq_band_rect, dsp_ghost_graph_rect,
    dsp_ref_chip_rect, dsp_venue_pill_rect, dvr_track_span, filter_vault_presets_with_favorites,
    preset_wave_tag, test_dropdown_row_rect, tuning_param_slider_rect, vault_row_rect,
    vault_row_star_rect, vault_scene_slot_rect, vault_search_rect, vault_visible_row_count,
    StudioUiHitTarget, StudioUiState, TallyState, UiRect, VaultTechFilter, DSP_DRAWER_VENUES,
    PRESET_DISSOLVE_DURATION_SEC,
};

const MAX_UI_VERTS: usize = 65_536;
const MAX_UI_INDICES: usize = 98_304;

const ISO_BAND_LABELS: [&str; 10] = [
    "31", "63", "125", "250", "500", "1K", "2K", "4K", "8K", "16K",
];

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
struct UiVertex {
    pos: [f32; 2],
    uv: [f32; 2],
    color: [f32; 4],
    /// `x = mode` (0=glyph/tex, 1=rounded rect, 2=kawase glass, 3=tally jewel, 4=radial arc, 5=aa line)
    params: [f32; 4],
}

const UI_WGSL: &str = r#"
struct ScreenUniform {
    size: vec2<f32>,
    _pad: vec2<f32>,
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

    if (mode == 0) {
        let cov = textureSample(t_atlas, s_atlas, in.uv).r;
        return vec4<f32>(in.color.rgb, in.color.a * cov);
    }

    if (mode == 1) {
        // SDF rounded filled panel (`uv = local px`, `params = (1, w, h, radius)`)
        let half_sz = in.params.yz * 0.5;
        let r = min(in.params.w, min(half_sz.x, half_sz.y));
        let d = sdf_round_box(in.uv - half_sz, half_sz, r);
        let alpha = 1.0 - smoothstep(-0.75, 0.75, d);
        return vec4<f32>(in.color.rgb, in.color.a * alpha);
    }

    if (mode == 2) {
        // Live Dual-Kawase Frosted-Glass Smoked Obsidian Acrylic (`params = (2, w, h, radius)`)
        let half_sz = in.params.yz * 0.5;
        let r = min(in.params.w, min(half_sz.x, half_sz.y));
        let p = in.uv - half_sz;
        let d = sdf_round_box(p, half_sz, r);
        let mask = 1.0 - smoothstep(-0.75, 0.75, d);
        if (mask <= 0.002) {
            discard;
        }
        let screen_uv = clamp(in.clip.xy / max(u_screen.size, vec2<f32>(1.0)), vec2<f32>(0.0), vec2<f32>(1.0));
        let bokeh = textureSampleLevel(t_backdrop, s_atlas, screen_uv, 0.0).rgb;
        // Smoked obsidian tint (`~76%` dark density) letting bokeh VFD glow breathe underneath
        let density = clamp(in.color.a, 0.0, 1.0);
        let v_frac = clamp(in.uv.y / max(in.params.z, 1.0), 0.0, 1.0);
        let glass_rgb = mix(bokeh * 1.18, in.color.rgb, density)
            + vec3<f32>(0.018 * (1.0 - smoothstep(0.0, 0.45, v_frac)));
        // Crisp 1 px specular acrylic rim highlight (stronger along top bevel)
        let rim_outer = 1.0 - smoothstep(-0.5, 0.85, d);
        let rim_inner = 1.0 - smoothstep(-1.75, -0.45, d);
        let rim = clamp(rim_outer - rim_inner, 0.0, 1.0);
        let top_bias = mix(0.20, 0.065, v_frac);
        let final_rgb = glass_rgb + vec3<f32>(rim * top_bias);
        // Pure optical bokeh inside the panel footprint (1.0 opacity masks sharp pixels cleanly)
        let out_a = mask;
        return vec4<f32>(clamp(final_rgb, vec3<f32>(0.0), vec3<f32>(1.0)), out_a);
    }

    if (mode == 3) {
        // Single Semantic Tally Jewel (`uv = local [-1..1]`, `params = (3, core_frac, alpha_mult, 0)`)
        let dist = length(in.uv);
        let core_r = max(in.params.y, 0.05);
        let core = 1.0 - smoothstep(core_r - 0.10, core_r + 0.08, dist);
        let halo = exp(-dist * dist * 5.2) * 0.46;
        let alpha = clamp((core + halo) * in.color.a, 0.0, 1.0);
        let bright = in.color.rgb * (1.0 + core * 0.25);
        return vec4<f32>(bright, alpha);
    }

    if (mode == 4) {
        // Diegetic Partial Radial Arc Gauge (`uv = local px centered at knob`, `params = (4, radius, norm_01, is_bipolar)`)
        let r_target = in.params.y;
        let norm_v = clamp(in.params.z, 0.0, 1.0);
        let is_bi = in.params.w > 0.5;
        let dist = length(in.uv);
        let ring = 1.0 - smoothstep(0.65, 1.55, abs(dist - r_target));
        // Screen-space angle: 0 at 12 o'clock (-Y), positive clockwise
        let ang = atan2(in.uv.x, -in.uv.y);
        let min_a = -2.3561945; // -135 deg
        let max_a =  2.3561945; // +135 deg
        if (ang < min_a - 0.05 || ang > max_a + 0.05) {
            discard;
        }
        let in_sweep = (1.0 - smoothstep(max_a, max_a + 0.05, ang)) * smoothstep(min_a - 0.05, min_a, ang);
        let cur_a = mix(min_a, max_a, norm_v);
        let lo_a = select(min_a, min(0.0, cur_a), is_bi);
        let hi_a = select(cur_a, max(0.0, cur_a), is_bi);
        let in_val = select(0.0, 1.0, ang >= lo_a && ang <= hi_a) * in_sweep;
        // Center detent tick at 12 o'clock for bipolar knobs
        let detent_tick = select(0.0, 1.0 - smoothstep(0.03, 0.06, abs(ang)), is_bi)
            * (1.0 - smoothstep(1.2, 2.2, abs(dist - (r_target + 3.0))));
        // Crisp glowing tip dot at current knob angle
        let tip = vec2<f32>(sin(cur_a) * r_target, -cos(cur_a) * r_target);
        let tip_d = length(in.uv - tip);
        let tip_dot = 1.0 - smoothstep(1.4, 2.6, tip_d);

        let track_a = ring * in_sweep * 0.22 * in.color.a;
        let active_a = ring * in_val * 0.88 * in.color.a;
        let detent_a = detent_tick * 0.55 * in.color.a;
        let tip_a = tip_dot * 0.98 * in.color.a;
        let out_a = clamp(max(max(track_a, active_a), max(detent_a, tip_a)), 0.0, 1.0);
        return vec4<f32>(in.color.rgb, out_a);
    }

    // mode == 5: Anti-aliased line segment (`uv.y = signed perpendicular coord [-1..+1]`, `params.y = half_width_px`)
    let hw = max(in.params.y, 0.5);
    let d_px = abs(in.uv.y) * (hw + 1.0);
    let cov = 1.0 - smoothstep(max(hw - 0.55, 0.0), hw + 0.55, d_px);
    return vec4<f32>(in.color.rgb, in.color.a * cov);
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

/// Converts calibrated sRGB colors into the pipeline's working color space so exact hex hues
/// (`#090a0e`, `#e2e7f0`, `#9aa4b6`, `#22e58a`, `#ff5738`) match visually on sRGB targets.
#[inline]
fn ui_rgba(is_srgb_target: bool, r: u8, g: u8, b: u8, a: f32) -> [f32; 4] {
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

/// Zero-conflict native `wgpu 31.0.1` Precision Noir `94 / 5 / 1` Swiss UI & Dual-Kawase
/// frosted-glass overlay renderer using a single batched draw call (`0` per-frame allocations).
pub struct StudioUiOverlay {
    atlas: GlyphAtlas,
    atlas_view: wgpu::TextureView,
    sampler: wgpu::Sampler,
    fallback_backdrop_view: wgpu::TextureView,
    screen_buf: wgpu::Buffer,
    vert_buf: wgpu::Buffer,
    idx_buf: wgpu::Buffer,
    bgl: wgpu::BindGroupLayout,
    fallback_bg: wgpu::BindGroup,
    cached_backdrop_gen: Option<u64>,
    cached_backdrop_bg: Option<wgpu::BindGroup>,
    pipeline: wgpu::RenderPipeline,
    is_srgb_target: bool,
    verts: Vec<UiVertex>,
    indices: Vec<u32>,
}

impl StudioUiOverlay {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, target_format: wgpu::TextureFormat) -> Self {
        let atlas = GlyphAtlas::build(24.0);
        let atlas_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_ui_glyph_atlas"),
            size: wgpu::Extent3d {
                width: ATLAS_SIZE as u32,
                height: ATLAS_SIZE as u32,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::R8Unorm,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &atlas_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &atlas.pixels,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(ATLAS_SIZE as u32),
                rows_per_image: Some(ATLAS_SIZE as u32),
            },
            wgpu::Extent3d {
                width: ATLAS_SIZE as u32,
                height: ATLAS_SIZE as u32,
                depth_or_array_layers: 1,
            },
        );
        let atlas_view = atlas_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let fallback_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_ui_backdrop_fallback"),
            size: wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: target_format,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &fallback_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &[9u8, 10u8, 14u8, 255u8],
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(4),
                rows_per_image: Some(1),
            },
            wgpu::Extent3d {
                width: 1,
                height: 1,
                depth_or_array_layers: 1,
            },
        );
        let fallback_backdrop_view = fallback_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_ui_sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        let screen_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_ui_screen_uniform"),
            size: 16,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let vert_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_ui_vb"),
            size: (MAX_UI_VERTS * std::mem::size_of::<UiVertex>()) as u64,
            usage: wgpu::BufferUsages::VERTEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let idx_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_ui_ib"),
            size: (MAX_UI_INDICES * std::mem::size_of::<u32>()) as u64,
            usage: wgpu::BufferUsages::INDEX | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_ui_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::VERTEX | wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });
        let fallback_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_ui_bg_fallback"),
            layout: &bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: screen_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(&atlas_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&fallback_backdrop_view),
                },
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_ui_wgsl"),
            source: wgpu::ShaderSource::Wgsl(UI_WGSL.into()),
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_ui_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_ui_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                compilation_options: Default::default(),
                buffers: &[Some(wgpu::VertexBufferLayout {
                    array_stride: std::mem::size_of::<UiVertex>() as u64,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &wgpu::vertex_attr_array![
                        0 => Float32x2,
                        1 => Float32x2,
                        2 => Float32x4,
                        3 => Float32x4
                    ],
                })],
            },
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState {
                    format: target_format,
                    blend: Some(wgpu::BlendState::ALPHA_BLENDING),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
            }),
            multiview_mask: None,
            cache: None,
        });

        Self {
            atlas,
            atlas_view,
            sampler,
            fallback_backdrop_view,
            screen_buf,
            vert_buf,
            idx_buf,
            bgl,
            fallback_bg,
            cached_backdrop_gen: None,
            cached_backdrop_bg: None,
            pipeline,
            is_srgb_target: matches!(
                target_format,
                wgpu::TextureFormat::Rgba8UnormSrgb | wgpu::TextureFormat::Bgra8UnormSrgb
            ),
            verts: Vec::with_capacity(8192),
            indices: Vec::with_capacity(12288),
        }
    }

    pub fn atlas(&self) -> &GlyphAtlas {
        &self.atlas
    }

    #[inline]
    fn col(&self, r: u8, g: u8, b: u8, a: f32) -> [f32; 4] {
        ui_rgba(self.is_srgb_target, r, g, b, a)
    }

    #[inline]
    fn push_quad(&mut self, r: UiRect, uv0: [f32; 2], uv1: [f32; 2], color: [f32; 4], params: [f32; 4]) {
        if self.verts.len() + 4 > MAX_UI_VERTS || self.indices.len() + 6 > MAX_UI_INDICES {
            return;
        }
        let base = self.verts.len() as u32;
        self.verts.push(UiVertex { pos: [r.x, r.y], uv: [uv0[0], uv0[1]], color, params });
        self.verts.push(UiVertex { pos: [r.right(), r.y], uv: [uv1[0], uv0[1]], color, params });
        self.verts.push(UiVertex { pos: [r.right(), r.bottom()], uv: [uv1[0], uv1[1]], color, params });
        self.verts.push(UiVertex { pos: [r.x, r.bottom()], uv: [uv0[0], uv1[1]], color, params });
        self.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }

    fn push_rect(&mut self, r: UiRect, color: [f32; 4]) {
        let uv = [self.atlas.white_uv.0, self.atlas.white_uv.1];
        self.push_quad(r, uv, uv, color, [0.0, 0.0, 0.0, 0.0]);
    }

    fn push_rounded_rect(&mut self, r: UiRect, radius: f32, color: [f32; 4]) {
        self.push_quad(r, [0.0, 0.0], [r.w, r.h], color, [1.0, r.w, r.h, radius]);
    }

    fn push_bordered_rounded(&mut self, r: UiRect, radius: f32, fill: [f32; 4], border: [f32; 4]) {
        self.push_rounded_rect(r, radius, border);
        let inner = UiRect::new(r.x + 1.0, r.y + 1.0, (r.w - 2.0).max(0.0), (r.h - 2.0).max(0.0));
        self.push_rounded_rect(inner, (radius - 1.0).max(0.0), fill);
    }

    fn push_kawase_glass(&mut self, r: UiRect, radius: f32, density: f32) {
        let obsidian = self.col(0x09, 0x0a, 0x0e, density);
        self.push_quad(r, [0.0, 0.0], [r.w, r.h], obsidian, [2.0, r.w, r.h, radius]);
    }

    fn push_tally_jewel(&mut self, cx: f32, cy: f32, halo_r: f32, core_frac: f32, rgb_hex: [u8; 3], a: f32) {
        let r = UiRect::new(cx - halo_r, cy - halo_r, halo_r * 2.0, halo_r * 2.0);
        let c = self.col(rgb_hex[0], rgb_hex[1], rgb_hex[2], a);
        self.push_quad(r, [-1.0, -1.0], [1.0, 1.0], c, [3.0, core_frac, a, 0.0]);
    }

    fn push_radial_arc_gauge(&mut self, cx: f32, cy: f32, arc_r: f32, norm_v: f32, is_bipolar: bool, a: f32) {
        let pad = arc_r + 8.0;
        let r = UiRect::new(cx - pad, cy - pad, pad * 2.0, pad * 2.0);
        let c = self.col(0xe2, 0xe7, 0xf0, a);
        self.push_quad(
            r,
            [-pad, -pad],
            [pad, pad],
            c,
            [4.0, arc_r, norm_v.clamp(0.0, 1.0), if is_bipolar { 1.0 } else { 0.0 }],
        );
    }

    fn push_aa_line(&mut self, p0: (f32, f32), p1: (f32, f32), width_px: f32, color: [f32; 4]) {
        let dx = p1.0 - p0.0;
        let dy = p1.1 - p0.1;
        let len = dx.hypot(dy);
        if len < 0.25 || self.verts.len() + 4 > MAX_UI_VERTS || self.indices.len() + 6 > MAX_UI_INDICES {
            return;
        }
        let hw = width_px * 0.5;
        let pad_hw = hw + 1.0;
        let nx = -dy / len * pad_hw;
        let ny = dx / len * pad_hw;
        let base = self.verts.len() as u32;
        let params = [5.0, hw, 0.0, 0.0];
        self.verts.push(UiVertex { pos: [p0.0 + nx, p0.1 + ny], uv: [0.0, 1.0], color, params });
        self.verts.push(UiVertex { pos: [p1.0 + nx, p1.1 + ny], uv: [1.0, 1.0], color, params });
        self.verts.push(UiVertex { pos: [p1.0 - nx, p1.1 - ny], uv: [1.0, -1.0], color, params });
        self.verts.push(UiVertex { pos: [p0.0 - nx, p0.1 - ny], uv: [0.0, -1.0], color, params });
        self.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }

    fn push_text_at(
        &mut self,
        start_x: f32,
        center_y: f32,
        clip_r: f32,
        text: &str,
        target_px: f32,
        tracking_px: f32,
        color: [f32; 4],
        tabular_nums: bool,
    ) -> f32 {
        let scale = target_px / self.atlas.px_size.max(1.0);
        let baseline_y = center_y + target_px * 0.36;
        let mut x = start_x;
        for ch in text.chars() {
            let slot_adv = self.atlas.advance_for(ch, tabular_nums) * scale;
            if x + slot_adv > clip_r {
                break;
            }
            if let Some(g) = self.atlas.glyphs.get(&ch) {
                let gw = g.w * scale;
                let gh = g.h * scale;
                if gw > 0.0 && gh > 0.0 {
                    // Center tabular glyphs inside their invariant fixed-advance slot for 0.0 px jitter
                    let gx = if tabular_nums && is_tabular_slot_char(ch) {
                        x + (slot_adv - g.advance * scale) * 0.5 + g.xmin * scale
                    } else {
                        x + g.xmin * scale
                    };
                    let gy = baseline_y - g.ymin * scale - gh;
                    self.push_quad(
                        UiRect::new(gx, gy, gw, gh),
                        [g.u0, g.v0],
                        [g.u1, g.v1],
                        color,
                        [0.0, 0.0, 0.0, 0.0],
                    );
                }
            }
            x += slot_adv + tracking_px;
        }
        x
    }

    fn push_text_centered(
        &mut self,
        r: UiRect,
        text: &str,
        target_px: f32,
        tracking_px: f32,
        color: [f32; 4],
        tabular_nums: bool,
    ) {
        let w = self.atlas.measure_text_tracked(text, target_px, tracking_px, tabular_nums);
        let sx = (r.x + (r.w - w) * 0.5).max(r.x + 4.0);
        self.push_text_at(sx, r.y + r.h * 0.5, r.right() - 4.0, text, target_px, tracking_px, color, tabular_nums);
    }

    fn push_eq_overlay(&mut self, w: f32, h: f32, mode: EqOverlayMode, snap: &AudioFrameSnapshot) {
        if mode == EqOverlayMode::Off {
            return;
        }
        let ti = self.col(0xe2, 0xe7, 0xf0, 0.42);
        let hi = self.col(0xe2, 0xe7, 0xf0, 0.72);
        let base_y = h - 24.0;
        let max_h = (h * 0.18).min(168.0);
        let n = 64usize;
        let bar_w = (w * 0.68) / n as f32;
        let start_x = (w - bar_w * n as f32) * 0.5;
        for i in 0..n {
            let v = snap.bands_64_mid[i].clamp(0.0, 1.0);
            if v <= 0.002 {
                continue;
            }
            let bh = v * max_h;
            let x = start_x + i as f32 * bar_w;
            let col = if v > 0.78 { hi } else { ti };
            match mode {
                EqOverlayMode::Bars | EqOverlayMode::Multiband => {
                    self.push_rect(UiRect::new(x + 1.0, base_y - bh, (bar_w - 2.0).max(1.0), bh), col);
                }
                EqOverlayMode::Mirror => {
                    let cy = h * 0.5;
                    self.push_rect(UiRect::new(x + 1.0, cy - bh * 0.5, (bar_w - 2.0).max(1.0), bh), col);
                }
                _ => {
                    self.push_rect(UiRect::new(x, base_y - bh, bar_w.max(2.0), 2.0), col);
                }
            }
        }
    }

    /// Legacy convenience entrypoint preserving compatibility with existing headless suites.
    pub fn render(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        width: u32,
        height: u32,
        state: &StudioUiState,
        snap: &AudioFrameSnapshot,
    ) {
        self.render_with_backdrop(
            device,
            queue,
            encoder,
            target_view,
            None,
            width,
            height,
            state,
            snap,
        );
    }

    /// Full Wave 18B render entrypoint accepting the live Dual-Kawase half-res optical bokeh
    /// backdrop (`Some((view, generation))`) with `0` per-frame GPU object allocations.
    pub fn render_with_backdrop(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        backdrop: Option<(&wgpu::TextureView, u64)>,
        width: u32,
        height: u32,
        state: &StudioUiState,
        snap: &AudioFrameSnapshot,
    ) {
        self.verts.clear();
        self.indices.clear();

        let layout = compute_studio_layout(width, height, state);
        let w = width as f32;
        let h = height as f32;

        // 0. Optional monochrome Swiss EQ line overlay (achromatic, keeps 94/5/1 law)
        self.push_eq_overlay(w, h, state.eq_overlay, snap);

        // 0B. Precision Noir 12 px Smoked-Obsidian DVR Timeline Rule (docked flush above Swiss Strip)
        let a = state.bar_opacity.clamp(0.0, 1.0);
        if let Some(dvr_r) = layout.dvr_track_rect {
            let rule_a = if !state.dvr.is_live { 1.0 } else { a };
            self.push_rect(dvr_r, self.col(0x07, 0x08, 0x0c, 0.94 * rule_a));
            self.push_rect(
                UiRect::new(0.0, (dvr_r.bottom() - 1.0).max(0.0), w, 1.0),
                self.col(0xff, 0xff, 0xff, 0.12 * rule_a),
            );
            let (tx0, tx1) = dvr_track_span(dvr_r, w);
            let t_len = (tx1 - tx0).max(1.0);
            let cy = dvr_r.y + dvr_r.h * 0.5;
            // Track labels `-60.0s` / `LIVE`
            self.push_text_at(
                (tx0 - 42.0).max(4.0),
                cy,
                tx0 - 4.0,
                "-60.0s",
                8.2,
                0.15,
                self.col(0xc0, 0xca, 0xdb, 0.92 * rule_a),
                true,
            );
            let live_lbl_col = if state.dvr.is_live {
                self.col(0x22, 0xe5, 0x8a, 0.98 * rule_a)
            } else {
                self.col(0xc0, 0xca, 0xdb, 0.84 * rule_a)
            };
            self.push_text_at(tx1 + 6.0, cy, w - 4.0, "LIVE", 8.2, 0.45, live_lbl_col, false);

            // Base hairline + active progress hairline
            self.push_rect(
                UiRect::new(tx0, cy - 0.5, t_len, 1.5),
                self.col(0xff, 0xff, 0xff, 0.18 * rule_a),
            );
            let play_u = state.dvr.playhead_norm_01();
            let play_x = tx0 + play_u * t_len;
            let prog_col = if state.dvr.is_live {
                self.col(0xe2, 0xe7, 0xf0, 0.62 * rule_a)
            } else {
                self.col(0xff, 0x57, 0x38, 0.84 * rule_a)
            };
            self.push_rect(
                UiRect::new(tx0, cy - 0.75, (play_x - tx0).max(1.0), 1.5),
                prog_col,
            );

            // 2 px Warm Vermilion (#ff5738) historical peak-clip tick markers (dBTP >= -0.3)
            let max_back = state.dvr.len.min(DVR_CAPACITY_FRAMES);
            let denom = (DVR_CAPACITY_FRAMES - 1) as f32;
            let mut last_tick_x = f32::NEG_INFINITY;
            let vermilion = self.col(0xff, 0x57, 0x38, 0.95 * rule_a);
            for back in (0..max_back).rev() {
                if state.dvr.clip_at_frames_back(back) {
                    let u = 1.0 - back as f32 / denom;
                    let mx = tx0 + u * t_len;
                    if mx - last_tick_x >= 1.5 {
                        self.push_rect(
                            UiRect::new(mx - 1.0, dvr_r.y + 1.0, 2.0, (dvr_r.h - 2.5).max(4.0)),
                            vermilion,
                        );
                        last_tick_x = mx;
                    }
                }
            }

            // Crisp draggable scrub playhead capsule
            let head_col = if state.dvr.is_live {
                self.col(0xe2, 0xe7, 0xf0, rule_a)
            } else {
                self.col(0xff, 0xff, 0xff, rule_a)
            };
            if !state.dvr.is_live {
                self.push_rounded_rect(
                    UiRect::new(play_x - 3.0, dvr_r.y + 0.5, 6.0, (dvr_r.h - 1.5).max(6.0)),
                    2.0,
                    self.col(0xff, 0x57, 0x38, 0.85 * rule_a),
                );
            }
            self.push_rounded_rect(
                UiRect::new(play_x - 1.5, dvr_r.y + 1.0, 3.0, (dvr_r.h - 2.5).max(5.0)),
                1.5,
                head_col,
            );
        }

        // 1. Mouse-First 44 px Top Studio Control Bar (#0a0c10 translucent obsidian)
        if a > 0.01 {
            let strip = layout.top_bar_bounds;
            self.push_rect(strip, self.col(0x0a, 0x0c, 0x10, 0.92 * a));
            self.push_rect(
                UiRect::new(0.0, (strip.bottom() - 1.0).max(0.0), w, 1.0),
                self.col(0xff, 0xff, 0xff, 0.11 * a),
            );

            let txt_hi = self.col(0xe6, 0xeb, 0xf4, a);
            let txt_mu = self.col(0x9a, 0xa5, 0xb8, a);
            let emerald = self.col(0x22, 0xe5, 0x8a, a);
            let amber = self.col(0xf2, 0xa9, 0x3b, a);
            let coral = self.col(0xff, 0x57, 0x38, a);
            let gold = self.col(0xf4, 0xd2, 0x82, a);
            let is_narrow = w < 960.0;

            let pill_colors = |this: &Self, target: StudioUiHitTarget, active: bool, accent_gold: bool, accent_amber: bool| -> ([f32; 4], [f32; 4]) {
                let hovered = state.hovered_target == Some(target);
                if accent_amber {
                    let fill = if hovered { this.col(0x30, 0x22, 0x0d, 0.96 * a) } else { this.col(0x24, 0x1a, 0x0a, 0.92 * a) };
                    let bdr = this.col(0xf2, 0xa9, 0x3b, 0.72 * a);
                    (fill, bdr)
                } else if active && accent_gold {
                    let fill = if hovered { this.col(0x2c, 0x23, 0x10, 0.96 * a) } else { this.col(0x22, 0x1b, 0x0c, 0.92 * a) };
                    let bdr = this.col(0xee, 0xc1, 0x63, 0.68 * a);
                    (fill, bdr)
                } else if active {
                    let fill = if hovered { this.col(0x21, 0x28, 0x36, 0.96 * a) } else { this.col(0x19, 0x1f, 0x2a, 0.94 * a) };
                    let bdr = this.col(0x22, 0xe5, 0x8a, 0.56 * a);
                    (fill, bdr)
                } else if hovered {
                    (this.col(0x1f, 0x26, 0x34, 0.96 * a), this.col(0xff, 0xff, 0xff, 0.28 * a))
                } else {
                    (this.col(0x14, 0x18, 0x21, 0.88 * a), this.col(0xff, 0xff, 0xff, 0.12 * a))
                }
            };

            let draw_chevron_down = |this: &mut Self, cx: f32, cy: f32, color: [f32; 4]| {
                this.push_aa_line((cx - 3.5, cy - 1.8), (cx, cy + 2.0), 1.35, color);
                this.push_aa_line((cx, cy + 2.0), (cx + 3.5, cy - 1.8), 1.35, color);
            };

            // [ < ] Prev preset
            let r_prev = layout.prev_btn_rect;
            let (pf, pb) = pill_colors(self, StudioUiHitTarget::PrevPreset, false, false, false);
            self.push_bordered_rounded(r_prev, 5.0, pf, pb);
            self.push_aa_line((r_prev.x + r_prev.w * 0.58, r_prev.y + r_prev.h * 0.32), (r_prev.x + r_prev.w * 0.40, r_prev.y + r_prev.h * 0.50), 1.5, txt_hi);
            self.push_aa_line((r_prev.x + r_prev.w * 0.40, r_prev.y + r_prev.h * 0.50), (r_prev.x + r_prev.w * 0.58, r_prev.y + r_prev.h * 0.68), 1.5, txt_hi);

            // [ Preset Title (idx/90) v ]
            let rp = layout.preset_selector_rect;
            let (prf, prb) = pill_colors(self, StudioUiHitTarget::PresetPicker, state.is_vault_open(), false, false);
            self.push_bordered_rounded(rp, 5.0, prf, prb);
            let idx_str = format!("({}/{})", state.preset_index + 1, PRESET_CATALOG.len());
            let mut right_edge = rp.right() - 20.0;
            draw_chevron_down(self, rp.right() - 11.0, rp.y + rp.h * 0.5, txt_mu);
            if let Some((ref flash_msg, flash_rem)) = state.status_flash {
                if !is_narrow {
                    let fa = (flash_rem / 0.14).clamp(0.0, 1.0) * a;
                    let msg_u = flash_msg.to_ascii_uppercase();
                    let mw = self.atlas.measure_text_tracked(&msg_u, 8.8, 0.45, false);
                    let pill_w = (mw + 14.0).min((rp.w * 0.46).max(52.0)).max(52.0);
                    let pill = UiRect::new(right_edge - pill_w - 4.0, rp.y + 4.0, pill_w, (rp.h - 8.0).max(14.0));
                    self.push_bordered_rounded(
                        pill,
                        3.5,
                        self.col(0x1e, 0x19, 0x0c, 0.96 * fa),
                        self.col(0xee, 0xc1, 0x63, 0.78 * fa),
                    );
                    self.push_text_centered(pill, &msg_u, 8.8, 0.4, self.col(0xf4, 0xd2, 0x82, fa), false);
                    right_edge = (pill.x - 6.0).max(rp.x + 28.0);
                }
            }
            let idx_w = self.atlas.measure_text_tracked(&idx_str, 9.8, 0.0, true);
            if rp.w >= 165.0 && right_edge - idx_w > rp.x + 60.0 {
                self.push_text_at(right_edge - idx_w, rp.y + rp.h * 0.5, right_edge + 2.0, &idx_str, 9.8, 0.0, txt_mu, true);
                right_edge -= idx_w + 8.0;
            }
            let title_fs = if is_narrow { 9.5 } else { 11.2 };
            self.push_text_at(rp.x + 10.0, rp.y + rp.h * 0.5, right_edge, &state.preset_title, title_fs, 0.12, txt_hi, false);

            // [ * ] Favorite toggle (vector 5-point star)
            let rf = layout.fav_btn_rect;
            let is_cur_fav = state.favorites.contains(&state.preset_id);
            let (ff, fb) = pill_colors(self, StudioUiHitTarget::FavoriteToggle, is_cur_fav, true, false);
            self.push_bordered_rounded(rf, 5.0, ff, fb);
            let scx = rf.x + rf.w * 0.5;
            let scy = rf.y + rf.h * 0.5;
            let star_col = if is_cur_fav { gold } else { txt_mu };
            let mut spts = [(0.0_f32, 0.0_f32); 10];
            for k in 0..10 {
                let ang = -std::f32::consts::FRAC_PI_2 + k as f32 * (std::f32::consts::PI / 5.0);
                let rad = if k % 2 == 0 { 6.2 } else { 2.6 };
                spts[k] = (scx + rad * ang.cos(), scy + rad * ang.sin());
            }
            for k in 0..10 {
                self.push_aa_line(spts[k], spts[(k + 1) % 10], if is_cur_fav { 1.4 } else { 1.05 }, star_col);
                if is_cur_fav && k % 2 == 0 {
                    self.push_aa_line((scx, scy), spts[k], 1.5, star_col);
                }
            }

            // [ > ] Next preset
            let r_next = layout.next_btn_rect;
            let (nf, nb) = pill_colors(self, StudioUiHitTarget::NextPreset, false, false, false);
            self.push_bordered_rounded(r_next, 5.0, nf, nb);
            self.push_aa_line((r_next.x + r_next.w * 0.42, r_next.y + r_next.h * 0.32), (r_next.x + r_next.w * 0.60, r_next.y + r_next.h * 0.50), 1.5, txt_hi);
            self.push_aa_line((r_next.x + r_next.w * 0.60, r_next.y + r_next.h * 0.50), (r_next.x + r_next.w * 0.42, r_next.y + r_next.h * 0.68), 1.5, txt_hi);

            // Optional DVR / Ghost Reference pills
            if let Some(rdvr) = layout.dvr_badge_rect {
                self.push_bordered_rounded(
                    rdvr,
                    5.0,
                    self.col(0x1f, 0x0d, 0x0b, 0.96 * a),
                    self.col(0xff, 0x57, 0x38, 0.72 * a),
                );
                let dvr_lbl = format_dvr_badge_tabular(state.dvr.offset_seconds());
                self.push_text_centered(rdvr, &dvr_lbl, 9.0, 0.0, self.col(0xff, 0x9b, 0x84, a), true);
            }
            if let Some(rref) = layout.ghost_ref_badge_rect {
                self.push_bordered_rounded(
                    rref,
                    5.0,
                    self.col(0x1e, 0x19, 0x0c, 0.96 * a),
                    self.col(0xee, 0xc1, 0x63, 0.68 * a),
                );
                self.push_text_centered(rref, state.ghost_ref.mode.strip_tag(), 8.8, 0.3, gold, false);
            }

            // [ 2D Faceplate ] / [ Bare Spectrum ] view mode pill
            let rv = layout.view_mode_btn_rect;
            let eff_fp = state.has_physical_faceplate && state.presentation_mode == PresentationMode::FrontFaceplate2D;
            let (vf, vb) = pill_colors(self, StudioUiHitTarget::ViewModeToggle, eff_fp, false, false);
            self.push_bordered_rounded(rv, 5.0, vf, vb);
            let v_lbl = if is_narrow {
                if eff_fp { "2D PANEL" } else { "BARE VIEW" }
            } else if eff_fp {
                "2D Faceplate"
            } else {
                "Bare Spectrum"
            };
            let v_fg = if state.has_physical_faceplate { txt_hi } else { txt_mu };
            self.push_text_centered(rv, v_lbl, if is_narrow { 8.6 } else { 10.0 }, 0.25, v_fg, false);

            // [ Audio: <Source> === -14.2dB v ] selector + inline live level meter
            let ra = layout.audio_menu_btn_rect;
            let (af, ab) = pill_colors(self, StudioUiHitTarget::AudioMenuToggle, state.audio_menu_open, false, false);
            self.push_bordered_rounded(ra, 5.0, af, ab);
            let dot_hex = if state.audio_live_level_01 > 0.93 || snap.true_peak_dbfs >= -0.3 {
                [0xff, 0x57, 0x38]
            } else if state.audio_stream_active || state.test_signal_mode != TestSignalMode::Off {
                [0x22, 0xe5, 0x8a]
            } else {
                [0x66, 0x72, 0x85]
            };
            self.push_tally_jewel(ra.x + 11.0, ra.y + ra.h * 0.5, 6.2, 0.42, dot_hex, a);
            draw_chevron_down(self, ra.right() - 10.0, ra.y + ra.h * 0.5, txt_mu);

            if is_narrow {
                self.push_text_at(ra.x + 21.0, ra.y + ra.h * 0.5, ra.right() - 18.0, "AUDIO", 8.8, 0.25, txt_hi, false);
            } else {
                let db_txt = if state.audio_live_dbfs <= -90.0 {
                    " SILENT".to_string()
                } else {
                    format!("{:+5.1}dB", state.audio_live_dbfs.clamp(-90.0, 12.0))
                };
                let db_w = 46.0_f32;
                let meter_w = if ra.w >= 260.0 { 52.0 } else { 36.0 };
                let db_x = ra.right() - 18.0 - db_w;
                let meter_x = db_x - 8.0 - meter_w;
                let lbl_clip = (meter_x - 8.0).max(ra.x + 40.0);

                // Truncate source label smoothly for pill display
                let short_src = state
                    .audio_device_label
                    .replace("System Audio (Windows Default Output)", "System Audio")
                    .replace("System Audio (Default Output)", "System Audio")
                    .replace("[Loopback] ", "")
                    .replace("[Input] ", "In: ");
                self.push_text_at(ra.x + 21.0, ra.y + ra.h * 0.5, lbl_clip, &short_src, 9.8, 0.1, txt_hi, false);

                // Horizontal live level meter bar (#22e58a -> #f2a93b -> #ff5738)
                let mh = 7.0_f32;
                let my = ra.y + (ra.h - mh) * 0.5;
                self.push_rounded_rect(UiRect::new(meter_x, my, meter_w, mh), 3.0, self.col(0x07, 0x09, 0x0d, 0.96 * a));
                let lv = state.audio_live_level_01.clamp(0.0, 1.0);
                if lv > 0.01 {
                    let fw = (meter_w * lv).max(2.0);
                    let m_col = if lv >= 0.93 {
                        coral
                    } else if lv >= 0.78 {
                        amber
                    } else {
                        emerald
                    };
                    self.push_rounded_rect(UiRect::new(meter_x, my, fw, mh), 3.0, m_col);
                }
                let db_col = if state.audio_live_dbfs <= -90.0 { txt_mu } else { txt_hi };
                self.push_text_at(db_x, ra.y + ra.h * 0.5, ra.right() - 16.0, &db_txt, 9.2, 0.0, db_col, true);
            }

            // [ Test: Off v ] dropdown trigger
            let rt = layout.test_menu_btn_rect;
            let test_on = state.test_signal_mode != TestSignalMode::Off;
            let (tf, tb) = pill_colors(self, StudioUiHitTarget::TestMenuToggle, state.test_menu_open, false, test_on);
            self.push_bordered_rounded(rt, 5.0, tf, tb);
            draw_chevron_down(self, rt.right() - 10.0, rt.y + rt.h * 0.5, if test_on { amber } else { txt_mu });
            let t_lbl = if is_narrow {
                if test_on { "TEST ON" } else { "TEST" }
            } else {
                match state.test_signal_mode {
                    TestSignalMode::Off => "Test: Off",
                    TestSignalMode::PinkNoise => "Test: Pink",
                    TestSignalMode::MusicPulse => "Test: Pulse",
                    TestSignalMode::LogSweep => "Test: Sweep",
                    TestSignalMode::Tone1kHz => "Test: 1 kHz",
                }
            };
            self.push_text_at(rt.x + 9.0, rt.y + rt.h * 0.5, rt.right() - 17.0, t_lbl, if is_narrow { 8.6 } else { 9.8 }, 0.15, if test_on { amber } else { txt_hi }, false);

            // Draggable Gain slider (-12 dB .. +24 dB)
            if let Some(rg) = layout.gain_slider_rect {
                let (gf, gb) = pill_colors(self, StudioUiHitTarget::GainSlider, false, false, false);
                self.push_bordered_rounded(rg, 5.0, gf, gb);
                self.push_text_at(rg.x + 8.0, rg.y + rg.h * 0.5, rg.x + 36.0, "GAIN", 8.8, 0.25, txt_mu, false);
                let track_x = rg.x + 36.0;
                let track_w = (rg.w - 44.0).max(16.0);
                let ty = rg.y + rg.h * 0.5 - 2.0;
                self.push_rounded_rect(UiRect::new(track_x, ty, track_w, 4.0), 2.0, self.col(0xff, 0xff, 0xff, 0.14 * a));
                let zero_x = track_x + track_w * (12.0 / 36.0);
                self.push_rect(UiRect::new(zero_x - 0.5, ty - 3.0, 1.0, 10.0), self.col(0xff, 0xff, 0xff, 0.34 * a));
                let gn = db_to_gain_norm(state.input_gain_db);
                let fill_w = track_w * gn;
                if fill_w > 1.0 {
                    self.push_rounded_rect(UiRect::new(track_x, ty, fill_w, 4.0), 2.0, emerald);
                }
                let thumb_x = (track_x + fill_w - 3.5).clamp(track_x - 1.0, track_x + track_w - 6.0);
                self.push_rounded_rect(UiRect::new(thumb_x, ty - 4.0, 7.0, 12.0), 3.0, txt_hi);
            }

            // [ Tune v ] popover trigger
            let rtu = layout.tune_btn_rect;
            let (tuf, tub) = pill_colors(self, StudioUiHitTarget::TuneToggle, state.tuning_open, false, false);
            self.push_bordered_rounded(rtu, 5.0, tuf, tub);
            if !is_narrow {
                draw_chevron_down(self, rtu.right() - 10.0, rtu.y + rtu.h * 0.5, txt_mu);
                self.push_text_at(rtu.x + 11.0, rtu.y + rtu.h * 0.5, rtu.right() - 17.0, "Tune", 10.0, 0.2, txt_hi, false);
            } else {
                self.push_text_centered(rtu, "TUNE", 8.6, 0.25, txt_hi, false);
            }

            // [ DSP ] button (>= 1260 px)
            if let Some(rdsp) = layout.dsp_btn_rect {
                let (df, db) = pill_colors(self, StudioUiHitTarget::TuneDspToggle, state.dsp_drawer_open, false, !state.dsp_bypass);
                self.push_bordered_rounded(rdsp, 5.0, df, db);
                self.push_text_centered(rdsp, "DSP", 9.8, 0.35, if !state.dsp_bypass { amber } else { txt_hi }, false);
            }

            // [ Pin ] / [ Auto ] bar pin toggle
            let rpin = layout.pin_btn_rect;
            let (pinf, pinb) = pill_colors(self, StudioUiHitTarget::PinToggle, state.top_bar_pinned, false, false);
            self.push_bordered_rounded(rpin, 5.0, pinf, pinb);
            let pin_lbl = if state.top_bar_pinned { "PIN" } else { "AUTO" };
            self.push_text_centered(rpin, pin_lbl, if is_narrow { 8.4 } else { 9.2 }, 0.35, if state.top_bar_pinned { emerald } else { txt_mu }, false);
        }

        // 2. Centered Dual-Kawase Frosted-Glass `Ctrl+K` Preset Vault
        if let Some(vr) = layout.atlas_drawer_rect {
            self.push_kawase_glass(vr, 10.0, 0.76);
            let txt_hi = self.col(0xe2, 0xe7, 0xf0, 1.0);
            let txt_mu = self.col(0x9a, 0xa4, 0xb6, 1.0);
            let gold_hi = self.col(0xf4, 0xd2, 0x82, 1.0);
            let hairline = self.col(0xff, 0xff, 0xff, 0.09);

            let matches = filter_vault_presets_with_favorites(
                &state.vault_query,
                state.vault_filter,
                &state.favorites,
            );
            self.push_text_at(vr.x + 20.0, vr.y + 22.0, vr.right() - 180.0, "PRESET VAULT", 11.0, 1.0, txt_hi, false);
            let count_txt = format!("{:2} / {}  PRESETS  ·  ESC CLOSE", matches.len(), PRESET_CATALOG.len());
            let cw = self.atlas.measure_text_tracked(&count_txt, 10.0, 0.35, true);
            self.push_text_at(vr.right() - 20.0 - cw, vr.y + 22.0, vr.right() - 16.0, &count_txt, 10.0, 0.35, txt_mu, true);

            // Search input box
            let sr = vault_search_rect(vr);
            self.push_bordered_rounded(sr, 6.0, self.col(0x09, 0x0a, 0x0e, 0.65), self.col(0xff, 0xff, 0xff, 0.14));
            let s_label = if state.vault_query.is_empty() {
                "Search ID, title, wave, or display tech  (e.g. e2000, vfd, thermal, crt)..."
            } else {
                &state.vault_query
            };
            let s_col = if state.vault_query.is_empty() { txt_mu } else { txt_hi };
            let end_x = self.push_text_at(sr.x + 12.0, sr.y + sr.h * 0.5, sr.right() - 14.0, s_label, 12.0, 0.15, s_col, false);
            if !state.vault_query.is_empty() {
                self.push_rect(UiRect::new(end_x + 2.0, sr.y + 7.0, 1.5, sr.h - 14.0), txt_hi);
            }

            // 8 Achromatic Tech Filter Pills (+ warm gold highlight for FAV *)
            for (i, tf) in VaultTechFilter::ALL.iter().enumerate() {
                let pr = layout.realm_tabs[i];
                let selected = state.vault_filter == *tf;
                let is_fav = *tf == VaultTechFilter::Favorites;
                let (fill, border, fg) = if selected && is_fav {
                    (self.col(0x28, 0x20, 0x0e, 0.90), self.col(0xee, 0xc1, 0x63, 0.72), gold_hi)
                } else if selected {
                    (self.col(0xff, 0xff, 0xff, 0.14), self.col(0xff, 0xff, 0xff, 0.34), txt_hi)
                } else if is_fav && !state.favorites.is_empty() {
                    (self.col(0x1b, 0x16, 0x0b, 0.55), self.col(0xee, 0xc1, 0x63, 0.34), gold_hi)
                } else {
                    (self.col(0xff, 0xff, 0xff, 0.03), hairline, txt_mu)
                };
                self.push_bordered_rounded(pr, 4.0, fill, border);
                let tab_fs = if pr.w < 54.0 { 7.8 } else { 9.6 };
                self.push_text_centered(pr, tf.label(), tab_fs, 0.45, fg, false);
            }

            // 8-Slot Studio Scene Strip (Ctrl+1..8 Save / Alt+1..8 Recall)
            for si in 0..state.scene_slots.len() {
                let slot_r = vault_scene_slot_rect(vr, si);
                let slot_opt = &state.scene_slots[si];
                if let Some(slot) = slot_opt {
                    self.push_bordered_rounded(
                        slot_r,
                        3.5,
                        self.col(0x1d, 0x18, 0x0d, 0.88),
                        self.col(0xee, 0xc1, 0x63, 0.58),
                    );
                    let short_id = slot.preset_id.split('-').last().unwrap_or(&slot.preset_id);
                    let lbl = if slot_r.w >= 82.0 {
                        format!("S{} · {}", si + 1, short_id.to_ascii_uppercase())
                    } else {
                        format!("S{}*", si + 1)
                    };
                    self.push_text_centered(slot_r, &lbl, 8.2, 0.2, gold_hi, true);
                } else {
                    self.push_bordered_rounded(
                        slot_r,
                        3.5,
                        self.col(0xff, 0xff, 0xff, 0.02),
                        self.col(0xff, 0xff, 0xff, 0.09),
                    );
                    let lbl = if slot_r.w >= 64.0 {
                        format!("S{} —", si + 1)
                    } else {
                        format!("S{}", si + 1)
                    };
                    self.push_text_centered(slot_r, &lbl, 8.2, 0.2, self.col(0x9a, 0xa4, 0xb6, 0.55), true);
                }
            }

            // Divider rule
            self.push_rect(UiRect::new(vr.x + 20.0, vr.y + 142.0, (vr.w - 40.0).max(0.0), 1.0), hairline);

            let max_rows = vault_visible_row_count(vr);
            let sel = state.vault_selected_row.min(matches.len().saturating_sub(1));
            let scroll = if sel >= state.vault_scroll_offset + max_rows {
                sel + 1 - max_rows
            } else if sel < state.vault_scroll_offset {
                sel
            } else {
                state.vault_scroll_offset
            };

            if matches.is_empty() {
                let empty_msg = if state.vault_filter == VaultTechFilter::Favorites {
                    "No favorite presets yet. Press F on stage or click any star glyph."
                } else {
                    "No presets match the current query."
                };
                self.push_text_at(vr.x + 24.0, vr.y + 174.0, vr.right() - 24.0, empty_msg, 11.5, 0.15, txt_mu, false);
            } else {
                for vis_i in 0..max_rows {
                    let list_i = scroll + vis_i;
                    let Some(&cat_idx) = matches.get(list_i) else {
                        break;
                    };
                    let p = &PRESET_CATALOG[cat_idx];
                    let rr = vault_row_rect(vr, vis_i);
                    let is_sel = list_i == sel;
                    let is_cur = cat_idx == state.preset_index;
                    let is_fav = state.favorites.contains(p.id);
                    if is_sel {
                        self.push_rounded_rect(rr, 4.0, self.col(0xff, 0xff, 0xff, 0.11));
                        self.push_rect(UiRect::new(rr.x, rr.y + 4.0, 2.0, rr.h - 8.0), txt_hi);
                    } else if is_cur {
                        self.push_rounded_rect(rr, 4.0, self.col(0xff, 0xff, 0xff, 0.04));
                    }

                    // Minimalist etched vector 5-point favorite star glyph (font-independent)
                    let star_r = vault_row_star_rect(rr);
                    let scx = star_r.x + star_r.w * 0.5;
                    let scy = star_r.y + star_r.h * 0.5;
                    let star_col = if is_fav {
                        gold_hi
                    } else {
                        self.col(0x9a, 0xa4, 0xb6, 0.55)
                    };
                    let mut pts = [(0.0_f32, 0.0_f32); 10];
                    for k in 0..10 {
                        let ang = -std::f32::consts::FRAC_PI_2 + k as f32 * (std::f32::consts::PI / 5.0);
                        let rad = if k % 2 == 0 { 6.0 } else { 2.5 };
                        pts[k] = (scx + rad * ang.cos(), scy + rad * ang.sin());
                    }
                    for k in 0..10 {
                        let p0 = pts[k];
                        let p1 = pts[(k + 1) % 10];
                        self.push_aa_line(p0, p1, if is_fav { 1.35 } else { 1.0 }, star_col);
                        if is_fav && k % 2 == 0 {
                            self.push_aa_line((scx, scy), p0, 1.35, star_col);
                        }
                    }

                    let wave = preset_wave_tag(cat_idx);
                    let tech = classify_preset_display_tech(p).label();
                    self.push_text_at(rr.x + 30.0, rr.y + rr.h * 0.5, rr.x + 68.0, wave, 10.0, 0.45, txt_mu, true);
                    let id_col = if is_sel { txt_hi } else { txt_mu };
                    self.push_text_at(rr.x + 70.0, rr.y + rr.h * 0.5, rr.x + 250.0, p.id, 11.0, 0.15, id_col, false);
                    let right_meta_x = (rr.right() - 122.0).max(rr.x + 258.0);
                    if vr.w >= 540.0 {
                        self.push_text_at(rr.x + 256.0, rr.y + rr.h * 0.5, right_meta_x - 10.0, p.title, 12.0, 0.1, txt_hi, false);
                        self.push_text_at(right_meta_x, rr.y + rr.h * 0.5, rr.right() - 56.0, tech, 9.5, 0.65, txt_mu, false);
                        self.push_text_at(rr.right() - 48.0, rr.y + rr.h * 0.5, rr.right() - 10.0, p.realm.short_code(), 9.5, 0.65, txt_mu, false);
                    }
                }
            }

            // Footer hint with subtle smoked scrim so text stays legible over bright bokeh bars
            self.push_rect(
                UiRect::new(vr.x + 1.0, vr.bottom() - 28.0, (vr.w - 2.0).max(0.0), 27.0),
                self.col(0x09, 0x0a, 0x0e, 0.72),
            );
            self.push_rect(UiRect::new(vr.x + 20.0, vr.bottom() - 28.0, (vr.w - 40.0).max(0.0), 1.0), hairline);
            let hint = "UP/DOWN SELECT · TAB FILTER · SHIFT+F STAR · S1-S8 SCENES · ENTER LOAD · ESC";
            self.push_text_at(vr.x + 20.0, vr.bottom() - 14.0, vr.right() - 20.0, hint, 9.2, 0.45, self.col(0xc0, 0xca, 0xdb, 0.94), false);
        }

        // 3. Bottom-Third Dual-Kawase Frosted-Glass Deck (`Shift+A` Parameter Strip or `E` Mastering DSP Drawer)
        if let Some(tr) = layout.tuning_drawer_rect {
            self.push_kawase_glass(tr, 10.0, 0.76);
            let txt_hi = self.col(0xe2, 0xe7, 0xf0, 1.0);
            let txt_mu = self.col(0x9a, 0xa4, 0xb6, 1.0);
            let hairline = self.col(0xff, 0xff, 0xff, 0.09);

            if state.dsp_drawer_open {
                let split_x = tr.x + tr.w * 0.49;
                let left_clip_r = if tr.w >= 680.0 { split_x - 10.0 } else { tr.right() - 16.0 };
                self.push_text_at(tr.x + 20.0, tr.y + 21.0, left_clip_r, "MASTERING DSP ENGINE", 10.5, 0.9, txt_hi, false);
                if tr.w >= 680.0 {
                    // Subtle vertical split hairline between DSP/EQ and Ghost Reference DNA
                    self.push_rect(UiRect::new(split_x, tr.y + 12.0, 1.0, (tr.h - 24.0).max(20.0)), hairline);
                    self.push_text_at(split_x + 12.0, tr.y + 21.0, tr.right() - 170.0, "GHOST REFERENCE DNA", 10.5, 0.9, txt_hi, false);
                    let ref_hint = "CTRL+R CYCLE · SHIFT+R CAP";
                    let rhw = self.atlas.measure_text_tracked(ref_hint, 8.8, 0.35, false);
                    let hint_right = if state.ghost_ref.mode.is_active() {
                        let pill_r = UiRect::new(tr.right() - 64.0, tr.y + 11.0, 46.0, 18.0);
                        self.push_bordered_rounded(
                            pill_r,
                            3.0,
                            self.col(0x21, 0x1b, 0x0d, 0.96),
                            self.col(0xee, 0xc1, 0x63, 0.72),
                        );
                        self.push_text_centered(pill_r, "REF", 8.8, 0.6, self.col(0xf4, 0xd2, 0x82, 1.0), false);
                        pill_r.x - 8.0
                    } else {
                        tr.right() - 18.0
                    };
                    if hint_right - (split_x + 178.0) > rhw {
                        self.push_text_at(hint_right - rhw, tr.y + 21.0, hint_right, ref_hint, 8.8, 0.35, txt_mu, false);
                    }
                }

                // Clear SOURCE DIRECT bypass toggle button with single semantic jewel
                let br = dsp_bypass_button_rect(tr);
                let tally = TallyState::evaluate(state.dsp_bypass, snap.true_peak_dbfs);
                self.push_bordered_rounded(br, 5.0, self.col(0x16, 0x18, 0x1f, 0.94), self.col(0xff, 0xff, 0xff, 0.22));
                self.push_tally_jewel(br.x + 14.0, br.y + br.h * 0.5, 7.5, 0.36, tally.srgb_hex(), 1.0);
                let blbl = if state.dsp_bypass { SOURCE_DIRECT_LABEL } else { "DSP ACTIVE" };
                let short_blbl = if br.w < 175.0 && state.dsp_bypass { "SOURCE DIRECT" } else { blbl };
                self.push_text_at(br.x + 26.0, br.y + br.h * 0.5, br.right() - 6.0, short_blbl, 10.0, 0.55, txt_hi, false);

                // Acoustic venue pills
                for (vi, venue) in DSP_DRAWER_VENUES.iter().enumerate() {
                    if let Some(vr_p) = dsp_venue_pill_rect(tr, vi) {
                        let active = state.dsp_venue == *venue && !state.dsp_bypass;
                        let is_byp = *venue == SoundfieldVenue::Bypass && state.dsp_bypass;
                        let (fill, border, fg) = if active || is_byp {
                            (self.col(0x1e, 0x22, 0x2b, 0.95), self.col(0xff, 0xff, 0xff, 0.42), txt_hi)
                        } else {
                            (self.col(0x0c, 0x0e, 0x13, 0.88), self.col(0xff, 0xff, 0xff, 0.14), txt_mu)
                        };
                        self.push_bordered_rounded(vr_p, 4.0, fill, border);
                        let lbl = match venue {
                            SoundfieldVenue::Bypass => "BYPASS",
                            SoundfieldVenue::Hall1 => "HALL 1",
                            SoundfieldVenue::OperaHouse => "OPERA",
                            SoundfieldVenue::JazzClub => "JAZZ",
                            SoundfieldVenue::Church => "CHURCH",
                            SoundfieldVenue::Studio => "STUDIO",
                            _ => "VENUE",
                        };
                        self.push_text_centered(vr_p, lbl, 9.0, 0.45, fg, false);
                    }
                }

                // 5 clickable Ghost Reference profile chips
                let gold = self.col(0xf4, 0xd2, 0x82, 1.0);
                let live_cyan = self.col(0x82, 0xdc, 0xff, 0.95);
                for (ci, mode) in GhostReferenceMode::ALL.iter().enumerate() {
                    let cr = dsp_ref_chip_rect(tr, ci);
                    let selected = state.ghost_ref.mode == *mode;
                    let (fill, border, fg) = if selected && mode.is_active() {
                        (self.col(0x24, 0x1d, 0x0e, 0.96), self.col(0xee, 0xc1, 0x63, 0.78), gold)
                    } else if selected {
                        (self.col(0x1e, 0x22, 0x2b, 0.95), self.col(0xff, 0xff, 0xff, 0.42), txt_hi)
                    } else {
                        (self.col(0x0c, 0x0e, 0x13, 0.88), self.col(0xff, 0xff, 0xff, 0.14), txt_mu)
                    };
                    self.push_bordered_rounded(cr, 4.0, fill, border);
                    self.push_text_centered(cr, mode.chip_label(), 8.8, 0.45, fg, false);
                }

                // 10-band ISO graphic EQ fader bank
                for band in 0..10 {
                    let br_eq = dsp_eq_band_rect(tr, band);
                    let cx = br_eq.x + br_eq.w * 0.5;
                    let cy = br_eq.y + br_eq.h * 0.5;
                    // Track rail + 0 dB center detent tick
                    self.push_rect(UiRect::new(cx - 1.0, br_eq.y + 4.0, 2.0, (br_eq.h - 8.0).max(8.0)), self.col(0xff, 0xff, 0xff, 0.14));
                    self.push_rect(UiRect::new(cx - 8.0, cy - 0.5, 16.0, 1.0), self.col(0xff, 0xff, 0xff, 0.22));
                    let db = state.dsp_graphic_eq_db[band].clamp(-12.0, 12.0);
                    let norm = (db / 24.0 + 0.5).clamp(0.0, 1.0);
                    let travel = (br_eq.h - 14.0).max(8.0);
                    let cap_y = br_eq.bottom() - 7.0 - norm * travel;
                    // Active bar from center 0 dB line
                    let fill_top = cap_y.min(cy);
                    let fill_h = (cap_y - cy).abs();
                    if fill_h > 1.0 {
                        self.push_rect(UiRect::new(cx - 2.0, fill_top, 4.0, fill_h), self.col(0xe2, 0xe7, 0xf0, 0.65));
                    }
                    self.push_rounded_rect(UiRect::new(cx - 10.0, cap_y - 3.5, 20.0, 7.0), 2.0, txt_hi);
                    let lbl_r = UiRect::new(br_eq.x, br_eq.bottom() + 2.0, br_eq.w, 16.0);
                    self.push_text_centered(lbl_r, ISO_BAND_LABELS[band], 8.6, 0.25, txt_mu, true);
                }

                // 64-Band Live vs. Ghost Reference Tonal Balance Graph + 3-Zone Tabular Delta
                let gr = dsp_ghost_graph_rect(tr);
                self.push_bordered_rounded(
                    gr,
                    5.0,
                    self.col(0x05, 0x06, 0x0a, 0.72),
                    self.col(0xff, 0xff, 0xff, 0.11),
                );
                let hdr_h = if gr.h >= 68.0 { 20.0 } else { 0.0 };
                if hdr_h > 0.0 {
                    let zone_w = (gr.w - 16.0) / 3.0;
                    let zones = [
                        ("LOW Δ", state.ghost_ref.low_delta_db),
                        ("MID Δ", state.ghost_ref.mid_delta_db),
                        ("AIR Δ", state.ghost_ref.air_delta_db),
                    ];
                    for (zi, (lbl, delta)) in zones.iter().enumerate() {
                        let zx = gr.x + 8.0 + zi as f32 * zone_w;
                        let zy = gr.y + hdr_h * 0.5 + 1.0;
                        let l_end = self.push_text_at(zx, zy, zx + zone_w, lbl, 8.6, 0.35, txt_mu, false);
                        let val_str = if state.ghost_ref.mode.is_active() {
                            format_tonal_delta_db_tabular(*delta)
                        } else {
                            "   --- dB".to_string()
                        };
                        let val_col = if !state.ghost_ref.mode.is_active() {
                            txt_mu
                        } else if delta.abs() <= 1.2 {
                            self.col(0x22, 0xe5, 0x8a, 0.96)
                        } else if *delta > 0.0 {
                            live_cyan
                        } else {
                            gold
                        };
                        self.push_text_at(l_end + 4.0, zy, zx + zone_w - 2.0, &val_str, 9.2, 0.0, val_col, true);
                    }
                    self.push_rect(UiRect::new(gr.x + 6.0, gr.y + hdr_h, (gr.w - 12.0).max(4.0), 1.0), self.col(0xff, 0xff, 0xff, 0.07));
                }

                let plot_x = gr.x + 8.0;
                let plot_y = gr.y + hdr_h + 6.0;
                let plot_w = (gr.w - 16.0).max(20.0);
                let plot_h = (gr.h - hdr_h - 16.0).max(16.0);
                let db_min = -24.0_f32;
                let db_max = 12.0_f32;
                let map_y = |db: f32| -> f32 {
                    let t = ((db.clamp(db_min, db_max) - db_min) / (db_max - db_min)).clamp(0.0, 1.0);
                    plot_y + (1.0 - t) * plot_h
                };

                // Horizontal dB datum grid (-12 / 0 / +6)
                for &grid_db in &[-12.0_f32, 0.0_f32, 6.0_f32] {
                    let gy = map_y(grid_db);
                    let ga = if grid_db == 0.0 { 0.16 } else { 0.06 };
                    self.push_rect(UiRect::new(plot_x, gy, plot_w, 1.0), self.col(0xff, 0xff, 0xff, ga));
                }
                // Log-decade frequency ticks (`100 Hz`, `1 kHz`, `10 kHz` in [20 Hz .. 20 kHz])
                for &(freq_hz, f_lbl) in &[(100.0_f32, "100"), (1_000.0_f32, "1K"), (10_000.0_f32, "10K")] {
                    let fx_t = (freq_hz / 20.0).log10() / 3.0;
                    let fx = plot_x + fx_t * plot_w;
                    self.push_rect(UiRect::new(fx, plot_y, 1.0, plot_h), self.col(0xff, 0xff, 0xff, 0.06));
                    if plot_h >= 24.0 {
                        self.push_text_at(fx - 8.0, gr.bottom() - 6.0, gr.right() - 4.0, f_lbl, 7.6, 0.25, self.col(0x9a, 0xa4, 0xb6, 0.55), true);
                    }
                }

                let step_x = plot_w / (GHOST_REF_BANDS - 1) as f32;
                let has_ref = state.ghost_ref.mode.is_active();
                if has_ref {
                    // Shaded +dB / -dB delta corridor between live and reference contours
                    for b in 0..GHOST_REF_BANDS {
                        let cx = plot_x + b as f32 * step_x;
                        let live_y = map_y(state.ghost_ref.live_rel_db_64[b]);
                        let ref_y = map_y(state.ghost_ref.ref_rel_db_64[b]);
                        let top_y = live_y.min(ref_y);
                        let dh = (live_y - ref_y).abs();
                        if dh > 0.5 {
                            let fill = if live_y < ref_y {
                                self.col(0x82, 0xdc, 0xff, 0.22)
                            } else {
                                self.col(0xff, 0x57, 0x38, 0.20)
                            };
                            self.push_rect(
                                UiRect::new(cx - step_x * 0.45, top_y, (step_x * 0.90).max(1.0), dh),
                                fill,
                            );
                        }
                    }
                    // Translucent champagne-gold 64-band Ghost Reference DNA contour
                    for b in 0..(GHOST_REF_BANDS - 1) {
                        let p0 = (plot_x + b as f32 * step_x, map_y(state.ghost_ref.ref_rel_db_64[b]));
                        let p1 = (plot_x + (b + 1) as f32 * step_x, map_y(state.ghost_ref.ref_rel_db_64[b + 1]));
                        self.push_aa_line(p0, p1, 1.8, self.col(0xee, 0xc1, 0x63, 0.90));
                    }
                }
                // Live loudness-matched titanium/cyan 64-band spectrum contour
                for b in 0..(GHOST_REF_BANDS - 1) {
                    let p0 = (plot_x + b as f32 * step_x, map_y(state.ghost_ref.live_rel_db_64[b]));
                    let p1 = (plot_x + (b + 1) as f32 * step_x, map_y(state.ghost_ref.live_rel_db_64[b + 1]));
                    self.push_aa_line(p0, p1, 1.5, live_cyan);
                }
                if !has_ref && plot_w >= 180.0 && plot_h >= 24.0 {
                    let msg = "SELECT PROFILE OR CTRL+R";
                    self.push_text_centered(
                        UiRect::new(plot_x, plot_y, plot_w, plot_h),
                        msg,
                        8.8,
                        0.5,
                        self.col(0x9a, 0xa4, 0xb6, 0.65),
                        false,
                    );
                }
            } else {
                // `Shift+A` Console Parameter Glass Strip (3-column Swiss grid)
                let hdr_title = format!("CONSOLE PARAMETERS  ·  {}", state.preset_title.to_ascii_uppercase());
                let title_clip_r = layout
                    .tune_dsp_btn_rect
                    .map(|r| r.x - 10.0)
                    .unwrap_or(tr.right() - 20.0);
                self.push_text_at(tr.x + 20.0, tr.y + 20.0, title_clip_r, &hdr_title, 10.5, 0.8, txt_hi, false);
                if let Some(dr_btn) = layout.tune_dsp_btn_rect {
                    let hov = state.hovered_target == Some(StudioUiHitTarget::TuneDspToggle);
                    let fill = if hov { self.col(0x21, 0x28, 0x36, 0.96) } else { self.col(0x14, 0x18, 0x21, 0.92) };
                    let bdr = if hov { self.col(0xff, 0xff, 0xff, 0.30) } else { self.col(0xff, 0xff, 0xff, 0.16) };
                    self.push_bordered_rounded(dr_btn, 4.0, fill, bdr);
                    self.push_text_centered(dr_btn, "DSP / EQ", 9.0, 0.35, txt_hi, false);
                }
                if let Some(rr_btn) = layout.tune_reset_rect {
                    let hov = state.hovered_target == Some(StudioUiHitTarget::TuneReset);
                    let fill = if hov { self.col(0x2b, 0x21, 0x18, 0.96) } else { self.col(0x14, 0x18, 0x21, 0.92) };
                    let bdr = if hov { self.col(0xee, 0xc1, 0x63, 0.65) } else { self.col(0xff, 0xff, 0xff, 0.16) };
                    self.push_bordered_rounded(rr_btn, 4.0, fill, bdr);
                    self.push_text_centered(rr_btn, "RESET", 9.0, 0.35, txt_hi, false);
                }
                self.push_rect(UiRect::new(tr.x + 20.0, tr.y + 38.0, (tr.w - 40.0).max(0.0), 1.0), hairline);

                for (i, (label, val_txt, norm)) in state.tuning_params.iter().enumerate() {
                    let track = tuning_param_slider_rect(tr, i);
                    if track.bottom() > tr.bottom() - 12.0 {
                        break;
                    }
                    let lbl_u = label.to_ascii_uppercase();
                    self.push_text_at(track.x, track.y - 16.0, track.x + track.w * 0.62, &lbl_u, 10.0, 0.7, txt_mu, false);
                    let vw = self.atlas.measure_text_tracked(val_txt, 12.0, 0.0, true);
                    self.push_text_at(track.right() - vw, track.y - 16.0, track.right() + 2.0, val_txt, 12.0, 0.0, txt_hi, true);

                    // Sleek precision slider rail + titanium fill + needle thumb
                    self.push_rounded_rect(track, 3.0, self.col(0xff, 0xff, 0xff, 0.11));
                    let fill_w = (track.w * norm.clamp(0.0, 1.0)).max(0.0);
                    if fill_w > 1.0 {
                        self.push_rounded_rect(UiRect::new(track.x, track.y, fill_w, track.h), 3.0, self.col(0xe2, 0xe7, 0xf0, 0.85));
                    }
                    let thumb_x = (track.x + fill_w - 2.0).clamp(track.x, track.right() - 4.0);
                    self.push_rounded_rect(UiRect::new(thumb_x, track.y - 4.0, 4.0, track.h + 8.0), 1.5, txt_hi);

                    if tr.w >= 680.0 {
                        let foot = format!("{:.0}%", norm.clamp(0.0, 1.0) * 100.0);
                        self.push_text_at(track.x, track.bottom() + 14.0, track.right(), "MIN", 9.0, 0.45, self.col(0x9a, 0xa4, 0xb6, 0.55), false);
                        let fw = self.atlas.measure_text_tracked(&foot, 9.0, 0.0, true);
                        self.push_text_at(track.x + (track.w - fw) * 0.5, track.bottom() + 14.0, track.right(), &foot, 9.0, 0.0, self.col(0x9a, 0xa4, 0xb6, 0.55), true);
                        let mw = self.atlas.measure_text_tracked("MAX", 9.0, 0.45, false);
                        self.push_text_at(track.right() - mw, track.bottom() + 14.0, track.right() + 2.0, "MAX", 9.0, 0.45, self.col(0x9a, 0xa4, 0xb6, 0.55), false);
                    }
                }
            }
        }

        // 4. Diegetic `12 mm` 3D Spatial Control Callout + Partial Radial Arc Gauge
        if let Some(ref co) = state.callout {
            let ca = co.opacity.clamp(0.0, 1.0);
            if ca > 0.01 && !state.is_vault_open() {
                let cl = compute_diegetic_callout_layout(width, height, &layout, a, co);
                if co.is_rotary {
                    self.push_radial_arc_gauge(
                        cl.knob_center_px.0,
                        cl.knob_center_px.1,
                        cl.arc_radius_px,
                        co.normalized_value,
                        co.is_bipolar,
                        ca,
                    );
                }
                let line_col = self.col(0xe2, 0xe7, 0xf0, 0.72 * ca);
                // Crisp 1.1 px architectural elbow leader
                self.push_aa_line(cl.anchor_start_px, cl.elbow_px, 1.1, line_col);
                self.push_aa_line(cl.elbow_px, cl.tag_attach_px, 1.1, line_col);
                // Tiny precision dot at anchor crown origin
                self.push_rounded_rect(
                    UiRect::new(cl.anchor_start_px.0 - 2.0, cl.anchor_start_px.1 - 2.0, 4.0, 4.0),
                    2.0,
                    self.col(0xe2, 0xe7, 0xf0, 0.90 * ca),
                );
                // Smoked-glass micro-callout tag (`CONTROL LABEL · LIVE VALUE`)
                if backdrop.is_some() {
                    self.push_kawase_glass(cl.tag_rect, 4.0, 0.86);
                } else {
                    self.push_bordered_rounded(
                        cl.tag_rect,
                        4.0,
                        self.col(0x09, 0x0a, 0x0e, 0.94 * ca),
                        self.col(0xff, 0xff, 0xff, 0.26 * ca),
                    );
                }
                let tr_tag = cl.tag_rect;
                let cy = tr_tag.y + tr_tag.h * 0.5;
                let end_lbl = self.push_text_at(
                    tr_tag.x + 10.0,
                    cy,
                    tr_tag.right() - 8.0,
                    &co.label,
                    10.0,
                    0.65,
                    self.col(0xc0, 0xca, 0xdb, ca),
                    false,
                );
                let end_dot = self.push_text_at(
                    end_lbl + 4.0,
                    cy,
                    tr_tag.right() - 6.0,
                    "·",
                    11.0,
                    0.0,
                    self.col(0x9a, 0xa4, 0xb6, 0.85 * ca),
                    false,
                );
                self.push_text_at(
                    end_dot + 5.0,
                    cy,
                    tr_tag.right() - 8.0,
                    &co.value_text,
                    11.5,
                    0.0,
                    self.col(0xe2, 0xe7, 0xf0, ca),
                    true,
                );
            }
        }

        // 4B. Watchmaker Exploded CAD Tier Leaders (`TIER 03..01`, clamped & non-overlapping)
        if state.explode_t > 0.35 && !state.is_vault_open() {
            if let Some(ref tiers) = state.watchmaker_tiers {
                let wa = ((state.explode_t - 0.35) / 0.30).clamp(0.0, 1.0);
                let active_knob_layout = state
                    .callout
                    .as_ref()
                    .filter(|co| co.opacity > 0.01)
                    .map(|co| compute_diegetic_callout_layout(width, height, &layout, a, co));
                let tier_layouts = compute_watchmaker_callouts_layout(
                    width,
                    height,
                    &layout,
                    a,
                    active_knob_layout.as_ref(),
                    tiers,
                );
                for (i, (tier, tl)) in tiers.iter().zip(tier_layouts.iter()).enumerate() {
                    let accent_rgb = match i {
                        0 => [0x82, 0xdc, 0xff], // AR MgF2 cyan-titanium
                        1 => [0xe2, 0xe7, 0xf0], // CNC brushed titanium
                        _ => [0xee, 0xc1, 0x63], // RGBA16F HDR display champagne-gold
                    };
                    let line_col = self.col(accent_rgb[0], accent_rgb[1], accent_rgb[2], 0.72 * wa);
                    self.push_aa_line(tl.anchor_start_px, tl.elbow_px, 1.1, line_col);
                    self.push_aa_line(tl.elbow_px, tl.tag_attach_px, 1.1, line_col);
                    self.push_rounded_rect(
                        UiRect::new(tl.anchor_start_px.0 - 2.0, tl.anchor_start_px.1 - 2.0, 4.0, 4.0),
                        2.0,
                        self.col(accent_rgb[0], accent_rgb[1], accent_rgb[2], 0.94 * wa),
                    );
                    if backdrop.is_some() {
                        self.push_kawase_glass(tl.tag_rect, 4.0, 0.86);
                    } else {
                        self.push_bordered_rounded(
                            tl.tag_rect,
                            4.0,
                            self.col(0x09, 0x0a, 0x0e, 0.92 * wa),
                            self.col(accent_rgb[0], accent_rgb[1], accent_rgb[2], 0.34 * wa),
                        );
                    }
                    let tr_tag = tl.tag_rect;
                    let cy = tr_tag.y + tr_tag.h * 0.5;
                    self.push_rounded_rect(
                        UiRect::new(tr_tag.x + 1.0, tr_tag.y + 4.0, 2.0, (tr_tag.h - 8.0).max(4.0)),
                        1.0,
                        self.col(accent_rgb[0], accent_rgb[1], accent_rgb[2], 0.88 * wa),
                    );
                    let end_lbl = self.push_text_at(
                        tr_tag.x + 9.0,
                        cy,
                        tr_tag.right() - 6.0,
                        &tier.tier_label,
                        9.0,
                        0.6,
                        self.col(accent_rgb[0], accent_rgb[1], accent_rgb[2], wa),
                        false,
                    );
                    let end_dot = self.push_text_at(
                        end_lbl + 3.0,
                        cy,
                        tr_tag.right() - 6.0,
                        "·",
                        10.0,
                        0.0,
                        self.col(0x9a, 0xa4, 0xb6, 0.85 * wa),
                        false,
                    );
                    self.push_text_at(
                        end_dot + 3.0,
                        cy,
                        tr_tag.right() - 6.0,
                        &tier.detail_text,
                        9.2,
                        0.3,
                        self.col(0xe2, 0xe7, 0xf0, wa),
                        true,
                    );
                }
            }
        }

        // 4C. Floating Audio Source Dropdown (rendered above decks/vault)
        if state.audio_menu_open {
            if let Some(ar) = layout.audio_dropdown_rect {
                let txt_hi = self.col(0xe6, 0xeb, 0xf4, 1.0);
                let txt_mu = self.col(0x9a, 0xa5, 0xb8, 1.0);
                let emerald = self.col(0x22, 0xe5, 0x8a, 1.0);
                let hairline = self.col(0xff, 0xff, 0xff, 0.11);
                self.push_bordered_rounded(
                    ar,
                    8.0,
                    self.col(0x0b, 0x0e, 0x14, 0.97),
                    self.col(0xff, 0xff, 0xff, 0.22),
                );
                self.push_text_at(ar.x + 12.0, ar.y + 15.0, ar.right() - 12.0, "AUDIO CAPTURE SOURCE", 9.0, 0.7, txt_mu, false);
                self.push_rect(UiRect::new(ar.x + 8.0, ar.y + 26.0, (ar.w - 16.0).max(0.0), 1.0), hairline);

                let vis = audio_dropdown_visible_rows(state.audio_sources.len());
                let max_scroll = state.audio_sources.len().saturating_sub(vis);
                let scroll = state.audio_menu_scroll.min(max_scroll);
                for vi in 0..vis {
                    let idx = scroll + vi;
                    let row_r = audio_dropdown_row_rect(ar, vi);
                    let Some(label) = state.audio_sources.get(idx) else {
                        self.push_text_at(row_r.x + 10.0, row_r.y + row_r.h * 0.5, row_r.right() - 8.0, "No audio devices detected", 9.8, 0.1, txt_mu, false);
                        break;
                    };
                    let active = idx == state.audio_active_source_idx;
                    let hov = state.hovered_target == Some(StudioUiHitTarget::AudioSourceItem(idx));
                    if active {
                        self.push_bordered_rounded(
                            row_r,
                            5.0,
                            self.col(0x13, 0x26, 0x1e, 0.95),
                            self.col(0x22, 0xe5, 0x8a, 0.45),
                        );
                    } else if hov {
                        self.push_rounded_rect(row_r, 5.0, self.col(0x1e, 0x25, 0x33, 0.96));
                    }
                    let dot_rgb = if active { [0x22, 0xe5, 0x8a] } else { [0x50, 0x5c, 0x70] };
                    self.push_tally_jewel(row_r.x + 11.0, row_r.y + row_r.h * 0.5, 5.0, 0.45, dot_rgb, 1.0);
                    let fg = if active { emerald } else { txt_hi };
                    self.push_text_at(row_r.x + 22.0, row_r.y + row_r.h * 0.5, row_r.right() - 8.0, label, 9.8, 0.1, fg, false);
                }

                if let Some(rr) = layout.audio_refresh_rect {
                    self.push_rect(UiRect::new(ar.x + 8.0, rr.y - 5.0, (ar.w - 16.0).max(0.0), 1.0), hairline);
                    let hov = state.hovered_target == Some(StudioUiHitTarget::AudioRefreshDevices);
                    let fill = if hov { self.col(0x21, 0x29, 0x38, 0.98) } else { self.col(0x15, 0x1a, 0x24, 0.95) };
                    let bdr = if hov { self.col(0xff, 0xff, 0xff, 0.30) } else { self.col(0xff, 0xff, 0xff, 0.14) };
                    self.push_bordered_rounded(rr, 5.0, fill, bdr);
                    self.push_text_centered(rr, "REFRESH DEVICES", 9.4, 0.45, txt_hi, false);
                }
            }
        }

        // 4D. Floating Test Signal Dropdown
        if state.test_menu_open {
            if let Some(tm) = layout.test_dropdown_rect {
                let txt_hi = self.col(0xe6, 0xeb, 0xf4, 1.0);
                let txt_mu = self.col(0x9a, 0xa5, 0xb8, 1.0);
                let amber = self.col(0xf2, 0xa9, 0x3b, 1.0);
                let hairline = self.col(0xff, 0xff, 0xff, 0.11);
                self.push_bordered_rounded(
                    tm,
                    8.0,
                    self.col(0x0b, 0x0e, 0x14, 0.97),
                    self.col(0xff, 0xff, 0xff, 0.22),
                );
                self.push_text_at(tm.x + 12.0, tm.y + 15.0, tm.right() - 12.0, "REFERENCE TEST SIGNAL", 9.0, 0.7, txt_mu, false);
                self.push_rect(UiRect::new(tm.x + 8.0, tm.y + 26.0, (tm.w - 16.0).max(0.0), 1.0), hairline);

                for (i, mode) in TestSignalMode::ALL.iter().enumerate() {
                    let row_r = test_dropdown_row_rect(tm, i);
                    let active = state.test_signal_mode == *mode;
                    let hov = state.hovered_target == Some(StudioUiHitTarget::TestSignalItem(i));
                    if active {
                        let (fill, bdr) = if *mode == TestSignalMode::Off {
                            (self.col(0x13, 0x26, 0x1e, 0.95), self.col(0x22, 0xe5, 0x8a, 0.45))
                        } else {
                            (self.col(0x29, 0x1e, 0x0c, 0.95), self.col(0xf2, 0xa9, 0x3b, 0.58))
                        };
                        self.push_bordered_rounded(row_r, 5.0, fill, bdr);
                    } else if hov {
                        self.push_rounded_rect(row_r, 5.0, self.col(0x1e, 0x25, 0x33, 0.96));
                    }
                    let dot_rgb = if active && *mode != TestSignalMode::Off {
                        [0xf2, 0xa9, 0x3b]
                    } else if active {
                        [0x22, 0xe5, 0x8a]
                    } else {
                        [0x50, 0x5c, 0x70]
                    };
                    self.push_tally_jewel(row_r.x + 11.0, row_r.y + row_r.h * 0.5, 5.0, 0.45, dot_rgb, 1.0);
                    let fg = if active && *mode != TestSignalMode::Off { amber } else { txt_hi };
                    self.push_text_at(row_r.x + 22.0, row_r.y + row_r.h * 0.5, row_r.right() - 8.0, mode.menu_label(), 9.8, 0.1, fg, false);
                }
            }
        }

        // 5. Silky `120 ms` Optical Cross-Dissolve veil on preset switch
        if state.preset_dissolve_rem_sec > 0.0 {
            let t = (state.preset_dissolve_rem_sec / PRESET_DISSOLVE_DURATION_SEC).clamp(0.0, 1.0);
            self.push_rect(UiRect::new(0.0, 0.0, w, h), self.col(0x09, 0x0a, 0x0e, t * 0.58));
        }

        if self.indices.is_empty() {
            return;
        }

        // Update cached backdrop bind group ONLY when target generation changes (0 per-frame allocs)
        let active_bg = if let Some((view, gen)) = backdrop {
            if self.cached_backdrop_gen != Some(gen) {
                self.cached_backdrop_bg = Some(device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("sonora_ui_bg_kawase"),
                    layout: &self.bgl,
                    entries: &[
                        wgpu::BindGroupEntry {
                            binding: 0,
                            resource: self.screen_buf.as_entire_binding(),
                        },
                        wgpu::BindGroupEntry {
                            binding: 1,
                            resource: wgpu::BindingResource::TextureView(&self.atlas_view),
                        },
                        wgpu::BindGroupEntry {
                            binding: 2,
                            resource: wgpu::BindingResource::Sampler(&self.sampler),
                        },
                        wgpu::BindGroupEntry {
                            binding: 3,
                            resource: wgpu::BindingResource::TextureView(view),
                        },
                    ],
                }));
                self.cached_backdrop_gen = Some(gen);
            }
            self.cached_backdrop_bg.as_ref().unwrap_or(&self.fallback_bg)
        } else {
            &self.fallback_bg
        };

        let _ = &self.fallback_backdrop_view;
        let screen_u = [width as f32, height as f32, 0.0, 0.0];
        queue.write_buffer(&self.screen_buf, 0, bytemuck::cast_slice(&screen_u));
        queue.write_buffer(&self.vert_buf, 0, bytemuck::cast_slice(&self.verts));
        queue.write_buffer(&self.idx_buf, 0, bytemuck::cast_slice(&self.indices));

        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_ui_overlay_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, active_bg, &[]);
        pass.set_vertex_buffer(0, self.vert_buf.slice(..));
        pass.set_index_buffer(self.idx_buf.slice(..), wgpu::IndexFormat::Uint32);
        pass.draw_indexed(0..self.indices.len() as u32, 0, 0..1);
    }
}
