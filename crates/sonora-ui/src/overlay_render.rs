use bytemuck::{Pod, Zeroable};
use sonora_core::{
    format_dvr_badge_tabular, format_tonal_delta_db_tabular, AudioFrameSnapshot, EqOverlayMode,
    GhostReferenceMode, PresentationMode, SoundfieldVenue, TestSignalMode, DVR_CAPACITY_FRAMES,
    GHOST_REF_BANDS, SOURCE_DIRECT_LABEL,
};
use sonora_presets::PRESET_CATALOG;

use crate::glyph_atlas::{is_tabular_slot_char, GlyphAtlas, UiFontFaces, UiFontRole, ATLAS_SIZE};
use crate::layout::{
    audio_popover_entries, classify_preset_display_tech, compute_diegetic_callout_layout,
    compute_studio_layout, compute_watchmaker_callouts_layout, db_to_gain_norm,
    dsp_bypass_button_rect, dsp_eq_band_rect, dsp_ghost_graph_rect, dsp_ref_chip_rect,
    dsp_venue_pill_rect, dvr_track_span, filter_vault_presets_with_favorites, preset_wave_tag,
    test_dropdown_row_rect, tuning_param_slider_rect_dpi, vault_row_rect_dpi, vault_row_star_rect,
    vault_scene_slot_rect_dpi, vault_search_rect_dpi, vault_visible_row_count_dpi, AudioMenuEntry,
    StudioUiHitTarget, StudioUiState, TallyState, UiRect, VaultTechFilter, DSP_DRAWER_VENUES,
    PRESET_DISSOLVE_DURATION_SEC,
};

const MAX_UI_VERTS: usize = 65_536;
const MAX_UI_INDICES: usize = 98_304;

const ISO_BAND_LABELS: [&str; 10] = [
    "31", "63", "125", "250", "500", "1K", "2K", "4K", "8K", "16K",
];

const TEST_PILL_LABELS: [&str; 5] = ["Off", "Pink", "Pulse", "Sweep", "1kHz"];

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
struct UiVertex {
    pos: [f32; 2],
    uv: [f32; 2],
    color: [f32; 4],
    /// `x = mode` (0=glyph/tex, 1=rounded rect, 2=kawase glass, 3=tally jewel,
    ///             4=radial arc, 5=aa line, 6=sdf drop shadow, 7=smoked-glass capsule)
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
        // Subtle perceptual stem gamma lift keeps light sans text razor-sharp on dark smoked glass.
        let aa = pow(clamp(cov, 0.0, 1.0), 0.80);
        return vec4<f32>(in.color.rgb, in.color.a * aa);
    }

    if (mode == 1) {
        let half_sz = in.params.yz * 0.5;
        let r = min(in.params.w, min(half_sz.x, half_sz.y));
        let d = sdf_round_box(in.uv - half_sz, half_sz, r);
        let alpha = 1.0 - smoothstep(-0.70, 0.70, d);
        return vec4<f32>(in.color.rgb, in.color.a * alpha);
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
        let glass_rgb = mix(bokeh * 1.10, in.color.rgb, density);
        let outer_bdr = clamp((1.0 - smoothstep(-0.5, 0.7, d)) - (1.0 - smoothstep(-1.6, -0.5, d)), 0.0, 1.0);
        let top_hi = outer_bdr * mix(0.22, 0.10, smoothstep(0.0, 0.30, v_frac));
        return vec4<f32>(clamp(glass_rgb + vec3<f32>(top_hi), vec3<f32>(0.0), vec3<f32>(1.0)), mask);
    }

    if (mode == 3) {
        let dist = length(in.uv);
        let core_r = max(in.params.y, 0.05);
        let core = 1.0 - smoothstep(core_r - 0.10, core_r + 0.08, dist);
        let halo = exp(-dist * dist * 5.2) * 0.42;
        let alpha = clamp((core + halo) * in.color.a, 0.0, 1.0);
        let bright = in.color.rgb * (1.0 + core * 0.22);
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
        return vec4<f32>(in.color.rgb, clamp(max(max(track_a, active_a), max(detent_a, tip_a)), 0.0, 1.0));
    }

    if (mode == 6) {
        // Multi-pixel soft SDF drop shadow (`uv = centered px`, `params = (6, half_w, half_h, radius_plus_blur)`)
        let half_sz = in.params.yz;
        let blur = max(in.params.w, 1.0);
        let d = sdf_round_box(in.uv, half_sz, min(blur * 0.55, min(half_sz.x, half_sz.y)));
        let soft = exp(-max(d, 0.0) * max(d, 0.0) / max(blur * blur * 0.36, 1.0));
        let alpha = in.color.a * soft * smoothstep(blur * 1.4, -1.0, d);
        return vec4<f32>(in.color.rgb, alpha);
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
        let rgb_fill = mix(bokeh * 0.90, in.color.rgb, density);
        // Subtle 1 px outer hairline border (#ffffff1c ~ 0.11 alpha)
        let outer_bdr = clamp((1.0 - smoothstep(-0.35, 0.70, d)) - (1.0 - smoothstep(-1.45, -0.35, d)), 0.0, 1.0);
        // Top-edge inner specular highlight (#ffffff26 ~ 0.15 alpha)
        let is_top = smoothstep(2.2, 0.0, in.uv.y) * smoothstep(-3.0, -0.5, d);
        let top_spec = is_top * 0.15;
        let sheen = 0.015 * (1.0 - smoothstep(0.0, half_sz.y * 1.1, in.uv.y));
        let final_rgb = rgb_fill + vec3<f32>(outer_bdr * 0.11 + top_spec + sheen);
        return vec4<f32>(clamp(final_rgb, vec3<f32>(0.0), vec3<f32>(1.0)), mask * clamp(density + 0.08, 0.0, 1.0));
    }

    if (mode == 8) {
        let half_sz = in.params.yz * 0.5;
        let r = min(in.params.w, min(half_sz.x, half_sz.y));
        let d = sdf_round_box(in.uv - half_sz, half_sz, r);
        let outer_a = 1.0 - smoothstep(-0.55, 0.55, d);
        let inner_a = 1.0 - smoothstep(-1.60, -0.50, d);
        let ring = clamp(outer_a - inner_a, 0.0, 1.0);
        return vec4<f32>(in.color.rgb, in.color.a * ring);
    }

    // mode == 5: Anti-aliased line segment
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

/// Physical-DPI, single-draw-call smoked-glass UI overlay renderer (`0` per-frame GPU allocs).
pub struct StudioUiOverlay {
    fonts: UiFontFaces,
    atlas: GlyphAtlas,
    atlas_tex: wgpu::Texture,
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
        let fonts = UiFontFaces::load_system();
        let atlas = GlyphAtlas::build_for_dpi(&fonts, 1.0);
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
        Self::upload_atlas(&atlas_tex, queue, &atlas.pixels);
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
            &[14u8, 16u8, 22u8, 255u8],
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
            fonts,
            atlas,
            atlas_tex,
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

    fn upload_atlas(tex: &wgpu::Texture, queue: &wgpu::Queue, pixels: &[u8]) {
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            pixels,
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
    }

    fn ensure_dpi_atlas(&mut self, queue: &wgpu::Queue, dpi_scale: f32) {
        let target = dpi_scale.clamp(1.0, 4.0);
        if (target - self.atlas.dpi_scale).abs() > 0.01 {
            self.atlas = GlyphAtlas::build_for_dpi(&self.fonts, target);
            Self::upload_atlas(&self.atlas_tex, queue, &self.atlas.pixels);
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
        if fill[3] > 0.001 {
            self.push_rounded_rect(r, radius, fill);
        }
        if border[3] > 0.001 {
            self.push_quad(r, [0.0, 0.0], [r.w, r.h], border, [8.0, r.w, r.h, radius]);
        }
    }

    fn push_drop_shadow(&mut self, r: UiRect, blur_px: f32, off_y: f32, alpha: f32) {
        let pad = blur_px * 1.45;
        let sr = UiRect::new(r.x - pad, r.y - pad + off_y, r.w + pad * 2.0, r.h + pad * 2.0);
        let hw = r.w * 0.5;
        let hh = r.h * 0.5;
        self.push_quad(
            sr,
            [-(hw + pad), -(hh + pad)],
            [hw + pad, hh + pad],
            self.col(0, 0, 0, alpha),
            [6.0, hw, hh, blur_px],
        );
    }

    fn push_smoked_glass(&mut self, r: UiRect, radius: f32, rgb: [u8; 3], density: f32, dpi: f32) {
        self.push_drop_shadow(r, 18.0 * dpi, 6.0 * dpi, 0.55 * density);
        let fill = self.col(rgb[0], rgb[1], rgb[2], density);
        self.push_quad(r, [0.0, 0.0], [r.w, r.h], fill, [7.0, r.w, r.h, radius]);
    }

    fn push_kawase_glass(&mut self, r: UiRect, radius: f32, density: f32, dpi: f32) {
        self.push_drop_shadow(r, 20.0 * dpi, 8.0 * dpi, 0.55);
        let obsidian = self.col(20, 24, 31, density);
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
        let c = self.col(0xf5, 0xf7, 0xfa, a);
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

    /// Strict anti-blur `1:1` physical-pixel text renderer: NEVER scales rasterized glyphs!
    /// Every glyph quad uses exact integer `(g.w, g.h)` snapped to `(x.round(), y.round())`.
    fn push_role_text(
        &mut self,
        role: UiFontRole,
        start_x: f32,
        center_y: f32,
        clip_r: f32,
        text: &str,
        tracking_px: f32,
        color: [f32; 4],
        tabular_nums: bool,
    ) -> f32 {
        let tier = self.atlas.tier(role);
        let baseline_y = (center_y + tier.cap_height * 0.5).round();
        let mut pen_x = start_x;
        let mut prev: Option<char> = None;

        for ch in text.chars() {
            if let Some(p) = prev {
                pen_x += tracking_px + self.atlas.kern_px(Some(&self.fonts), role, p, ch, tabular_nums);
            }
            let slot_adv = tier.advance_for(ch, tabular_nums);
            if pen_x + slot_adv > clip_r + 1.0 {
                break;
            }
            if let Some(g) = tier.glyphs.get(&ch) {
                if g.w > 0.0 && g.h > 0.0
                    && self.verts.len() + 4 <= MAX_UI_VERTS
                    && self.indices.len() + 6 <= MAX_UI_INDICES
                {
                    let slot_off = if tabular_nums && is_tabular_slot_char(ch) {
                        (slot_adv - g.advance) * 0.5
                    } else {
                        0.0
                    };
                    let gx = (pen_x + slot_off + g.xmin).round();
                    let gy = (baseline_y - g.ymin - g.h).round();
                    let base = self.verts.len() as u32;
                    let params = [0.0, 0.0, 0.0, 0.0];
                    self.verts.push(UiVertex { pos: [gx, gy], uv: [g.u0, g.v0], color, params });
                    self.verts.push(UiVertex { pos: [gx + g.w, gy], uv: [g.u1, g.v0], color, params });
                    self.verts.push(UiVertex { pos: [gx + g.w, gy + g.h], uv: [g.u1, g.v1], color, params });
                    self.verts.push(UiVertex { pos: [gx, gy + g.h], uv: [g.u0, g.v1], color, params });
                    self.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
                }
            }
            pen_x += slot_adv;
            prev = Some(ch);
        }
        pen_x
    }

    fn push_role_text_centered(
        &mut self,
        role: UiFontRole,
        r: UiRect,
        text: &str,
        tracking_px: f32,
        color: [f32; 4],
        tabular_nums: bool,
    ) {
        let w = self.atlas.measure_role(Some(&self.fonts), role, text, tracking_px, tabular_nums);
        let sx = (r.x + (r.w - w) * 0.5).round().max(r.x + 2.0);
        self.push_role_text(
            role,
            sx,
            r.y + r.h * 0.5,
            r.right() - 2.0,
            text,
            tracking_px,
            color,
            tabular_nums,
        );
    }

    fn draw_star(&mut self, cx: f32, cy: f32, outer_r: f32, filled: bool, color: [f32; 4]) {
        let inner_r = outer_r * 0.42;
        let mut pts = [(0.0_f32, 0.0_f32); 10];
        for k in 0..10 {
            let ang = -std::f32::consts::FRAC_PI_2 + k as f32 * (std::f32::consts::PI / 5.0);
            let rad = if k % 2 == 0 { outer_r } else { inner_r };
            pts[k] = (cx + rad * ang.cos(), cy + rad * ang.sin());
        }
        let lw = if filled { 1.6 } else { 1.25 };
        for k in 0..10 {
            self.push_aa_line(pts[k], pts[(k + 1) % 10], lw, color);
            if filled && k % 2 == 0 {
                self.push_aa_line((cx, cy), pts[k], 1.75, color);
            }
        }
    }

    fn draw_stereo_micro_meter(
        &mut self,
        r: UiRect,
        dbfs_l: f32,
        dbfs_r: f32,
        dpi: f32,
        alpha: f32,
    ) {
        const SEGS: usize = 18;
        let gap_x = (2.0 * dpi).round().max(1.0);
        let row_gap = (2.5 * dpi).round().max(2.0);
        let seg_h = ((r.h - row_gap) * 0.5).floor().max(3.0);
        let seg_w = ((r.w - gap_x * (SEGS - 1) as f32) / SEGS as f32).floor().max(1.5);
        let rad = (seg_h * 0.35).min(2.0 * dpi);
        let unlit = self.col(0x23, 0x28, 0x32, 0.92 * alpha);
        let emerald = self.col(0x2e, 0xe5, 0x85, alpha);
        let amber = self.col(0xf5, 0xa6, 0x23, alpha);
        let coral = self.col(0xff, 0x4d, 0x4f, alpha);

        let total_w = seg_w * SEGS as f32 + gap_x * (SEGS - 1) as f32;
        let x0 = (r.x + (r.w - total_w) * 0.5).round();
        let y_rows = [r.y.round(), (r.y + seg_h + row_gap).round()];
        let levels = [dbfs_l, dbfs_r];

        for ch in 0..2 {
            let db = levels[ch];
            for i in 0..SEGS {
                let seg_db = -48.0 + (i as f32 + 0.5) * (48.0 / SEGS as f32);
                let lit = db > -48.0 && db >= seg_db;
                let color = if !lit {
                    unlit
                } else if seg_db >= -3.0 {
                    coral
                } else if seg_db >= -12.0 {
                    amber
                } else {
                    emerald
                };
                let sx = x0 + i as f32 * (seg_w + gap_x);
                self.push_rounded_rect(UiRect::new(sx, y_rows[ch], seg_w, seg_h), rad, color);
            }
        }
    }

    fn draw_tactile_slider(
        &mut self,
        track: UiRect,
        norm: f32,
        bipolar_center: bool,
        accent_rgb: [u8; 3],
        dpi: f32,
    ) {
        let n = norm.clamp(0.0, 1.0);
        let r_tr = (track.h * 0.5).max(3.0);
        self.push_rounded_rect(track, r_tr, self.col(0x0c, 0x0f, 0x15, 0.92));
        self.push_bordered_rounded(
            track,
            r_tr,
            self.col(0x1f, 0x24, 0x2e, 0.96),
            self.col(0xff, 0xff, 0xff, 0.08),
        );

        let accent = self.col(accent_rgb[0], accent_rgb[1], accent_rgb[2], 0.96);
        if bipolar_center {
            let cx = track.x + track.w * 0.5;
            self.push_rect(
                UiRect::new((cx - 0.5).round(), track.y - (3.0 * dpi).round(), 1.5, track.h + (6.0 * dpi).round()),
                self.col(0xff, 0xff, 0xff, 0.34),
            );
            let vx = track.x + track.w * n;
            let fx = vx.min(cx);
            let fw = (vx - cx).abs();
            if fw > 1.0 {
                self.push_rounded_rect(UiRect::new(fx, track.y, fw, track.h), r_tr, accent);
            }
        } else {
            let fw = (track.w * n).max(0.0);
            if fw > 1.0 {
                self.push_rounded_rect(UiRect::new(track.x, track.y, fw, track.h), r_tr, accent);
            }
        }

        // Tactile circular thumb knob (16 * dpi diameter) with subtle shadow & inner core
        let thumb_d = (16.0 * dpi).round();
        let tx = (track.x + track.w * n).clamp(track.x + thumb_d * 0.25, track.right() - thumb_d * 0.25);
        let ty = track.y + track.h * 0.5;
        let thumb_r = UiRect::new((tx - thumb_d * 0.5).round(), (ty - thumb_d * 0.5).round(), thumb_d, thumb_d);
        self.push_drop_shadow(thumb_r, 5.0 * dpi, 1.5 * dpi, 0.45);
        self.push_bordered_rounded(
            thumb_r,
            thumb_d * 0.5,
            self.col(0xf5, 0xf7, 0xfa, 1.0),
            self.col(0x14, 0x18, 0x20, 0.85),
        );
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
            if v <= 0.002 { continue; }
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
        self.render_with_backdrop(device, queue, encoder, target_view, None, width, height, state, snap);
    }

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
        let dpi = state.eff_dpi();
        self.ensure_dpi_atlas(queue, dpi);
        self.verts.clear();
        self.indices.clear();

        let layout = compute_studio_layout(width, height, state);
        let w = width as f32;
        let h = height as f32;

        self.push_eq_overlay(w, h, state.eq_overlay, snap);

        // 0. Optional DVR Timeline Rule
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
            self.push_rect(UiRect::new(tx0, cy - 0.5, t_len, 1.5), self.col(0xff, 0xff, 0xff, 0.18 * rule_a));
            let play_u = state.dvr.playhead_norm_01();
            let play_x = tx0 + play_u * t_len;
            let prog_col = if state.dvr.is_live {
                self.col(0xe2, 0xe7, 0xf0, 0.62 * rule_a)
            } else {
                self.col(0xff, 0x4d, 0x4f, 0.88 * rule_a)
            };
            self.push_rect(UiRect::new(tx0, cy - 0.75, (play_x - tx0).max(1.0), 1.5), prog_col);
            let max_back = state.dvr.len.min(DVR_CAPACITY_FRAMES);
            let denom = (DVR_CAPACITY_FRAMES - 1) as f32;
            let mut last_tick_x = f32::NEG_INFINITY;
            let vermilion = self.col(0xff, 0x4d, 0x4f, 0.95 * rule_a);
            for back in (0..max_back).rev() {
                if state.dvr.clip_at_frames_back(back) {
                    let u = 1.0 - back as f32 / denom;
                    let mx = tx0 + u * t_len;
                    if mx - last_tick_x >= 1.5 {
                        self.push_rect(UiRect::new(mx - 1.0, dvr_r.y + 1.0, 2.0, (dvr_r.h - 2.5).max(4.0)), vermilion);
                        last_tick_x = mx;
                    }
                }
            }
            self.push_rounded_rect(
                UiRect::new(play_x - 1.5, dvr_r.y + 1.0, 3.0, (dvr_r.h - 2.5).max(5.0)),
                1.5,
                self.col(0xf5, 0xf7, 0xfa, rule_a),
            );
        }

        // 1. Floating Smoked-Glass Command Dock
        if a > 0.01 {
            let dock = layout.top_bar_bounds;
            self.push_smoked_glass(dock, (14.0 * dpi).round(), [18, 21, 27], 0.88 * a, dpi);

            let txt_pri = self.col(0xf5, 0xf7, 0xfa, a);
            let txt_sec = self.col(0xb8, 0xc0, 0xcc, a);
            let txt_mut = self.col(0x7e, 0x87, 0x96, a);
            let gold = self.col(0xf2, 0xc1, 0x4e, a);
            let emerald = self.col(0x2e, 0xe5, 0x85, a);
            let amber = self.col(0xf5, 0xa6, 0x23, a);
            let coral = self.col(0xff, 0x4d, 0x4f, a);

            let btn_style = |this: &Self, target: StudioUiHitTarget, active: bool| -> ([f32; 4], [f32; 4]) {
                let hov = state.hovered_target == Some(target);
                if active {
                    (this.col(0x2e, 0x35, 0x42, 0.96 * a), this.col(0xff, 0xff, 0xff, 0.22 * a))
                } else if hov {
                    (this.col(0x24, 0x2a, 0x35, 0.92 * a), this.col(0xff, 0xff, 0xff, 0.18 * a))
                } else {
                    (this.col(0x18, 0x1d, 0x26, 0.78 * a), this.col(0xff, 0xff, 0xff, 0.09 * a))
                }
            };

            let r_btn = (8.0 * dpi).round();
            let r_pill = (9.0 * dpi).round();

            // Left Zone: [ ‹ ] [ Preset Title ] [ ★ ] [ › ]
            let (pf, pb) = btn_style(self, StudioUiHitTarget::PrevPreset, false);
            self.push_bordered_rounded(layout.prev_btn_rect, r_btn, pf, pb);
            self.push_role_text_centered(UiFontRole::Primary, layout.prev_btn_rect, "‹", 0.0, txt_pri, false);

            let rp = layout.preset_selector_rect;
            let (prf, prb) = btn_style(self, StudioUiHitTarget::PresetPicker, state.is_vault_open());
            self.push_bordered_rounded(rp, r_pill, prf, prb);
            let chev_x = rp.right() - (16.0 * dpi).round();
            self.push_role_text(
                UiFontRole::Body,
                chev_x,
                rp.y + rp.h * 0.5,
                rp.right() - 2.0,
                "▾",
                0.0,
                txt_sec,
                false,
            );
            let title_max_w = (chev_x - (rp.x + (12.0 * dpi).round()) - (6.0 * dpi).round()).max(20.0);
            let disp_title = self.atlas.truncate_to_width(
                Some(&self.fonts),
                UiFontRole::Primary,
                &state.preset_title,
                title_max_w,
                0.0,
            );
            self.push_role_text(
                UiFontRole::Primary,
                rp.x + (12.0 * dpi).round(),
                rp.y + rp.h * 0.5,
                chev_x - (4.0 * dpi).round(),
                &disp_title,
                0.0,
                txt_pri,
                false,
            );

            let is_fav = state.favorites.contains(&state.preset_id);
            let (ff, fb) = if is_fav {
                (self.col(0x2c, 0x24, 0x12, 0.90 * a), self.col(0xf2, 0xc1, 0x4e, 0.55 * a))
            } else {
                btn_style(self, StudioUiHitTarget::FavoriteToggle, false)
            };
            self.push_bordered_rounded(layout.fav_btn_rect, r_btn, ff, fb);
            self.draw_star(
                layout.fav_btn_rect.x + layout.fav_btn_rect.w * 0.5,
                layout.fav_btn_rect.y + layout.fav_btn_rect.h * 0.5,
                (7.2 * dpi).round(),
                is_fav,
                if is_fav { gold } else { txt_sec },
            );

            let (nf, nb) = btn_style(self, StudioUiHitTarget::NextPreset, false);
            self.push_bordered_rounded(layout.next_btn_rect, r_btn, nf, nb);
            self.push_role_text_centered(UiFontRole::Primary, layout.next_btn_rect, "›", 0.0, txt_pri, false);

            // Optional DVR / Ghost Reference pills
            if let Some(rdvr) = layout.dvr_badge_rect {
                self.push_bordered_rounded(rdvr, r_btn, self.col(0x24, 0x11, 0x11, 0.95 * a), self.col(0xff, 0x4d, 0x4f, 0.65 * a));
                let dvr_lbl = format_dvr_badge_tabular(state.dvr.offset_seconds());
                self.push_role_text_centered(UiFontRole::Numeric, rdvr, &dvr_lbl, 0.0, coral, true);
            }
            if let Some(rref) = layout.ghost_ref_badge_rect {
                self.push_bordered_rounded(rref, r_btn, self.col(0x24, 0x1d, 0x0e, 0.95 * a), self.col(0xf2, 0xc1, 0x4e, 0.60 * a));
                self.push_role_text_centered(UiFontRole::Numeric, rref, state.ghost_ref.mode.strip_tag(), 0.0, gold, false);
            }

            // Center Zone: Recessed Audio Capsule + Dual-Row 18-Segment Stereo L/R Micro-Meter
            let ra = layout.audio_menu_btn_rect;
            let audio_bdr = if state.audio_menu_open {
                self.col(0x2e, 0xe5, 0x85, 0.50 * a)
            } else if state.hovered_target == Some(StudioUiHitTarget::AudioMenuToggle) {
                self.col(0xff, 0xff, 0xff, 0.18 * a)
            } else {
                self.col(0xff, 0xff, 0xff, 0.08 * a)
            };
            self.push_bordered_rounded(ra, r_pill, self.col(10, 12, 16, 0.72 * a), audio_bdr);

            let dot_hex = if state.audio_live_dbfs_l.max(state.audio_live_dbfs_r) >= -3.0 {
                [0xff, 0x4d, 0x4f]
            } else if state.test_signal_mode != TestSignalMode::Off {
                [0xf5, 0xa6, 0x23]
            } else if state.audio_stream_active {
                [0x2e, 0xe5, 0x85]
            } else {
                [0x56, 0x60, 0x70]
            };
            self.push_tally_jewel(
                ra.x + (13.0 * dpi).round(),
                ra.y + ra.h * 0.5,
                (5.2 * dpi).round(),
                0.45,
                dot_hex,
                a,
            );

            self.draw_stereo_micro_meter(
                layout.audio_meter_rect,
                state.audio_live_dbfs_l,
                state.audio_live_dbfs_r,
                dpi,
                a,
            );

            let short_dev = state
                .audio_device_label
                .replace("System Audio (Windows Default Output)", "System Loopback")
                .replace("System Audio (Default Output)", "System Loopback")
                .replace("[Loopback] ", "")
                .replace("[Input] ", "");
            let audio_txt_raw = if ra.w < 210.0 * dpi {
                short_dev
            } else {
                format!("Audio: {short_dev}")
            };
            let audio_lbl_x = ra.x + (24.0 * dpi).round();
            let audio_chev_w = (12.0 * dpi).round();
            let audio_max_w = (layout.audio_meter_rect.x - audio_lbl_x - audio_chev_w - (8.0 * dpi).round()).max(20.0);
            let audio_txt = self.atlas.truncate_to_width(
                Some(&self.fonts),
                UiFontRole::Body,
                &audio_txt_raw,
                audio_max_w,
                0.0,
            );
            let end_ax = self.push_role_text(
                UiFontRole::Body,
                audio_lbl_x,
                ra.y + ra.h * 0.5,
                layout.audio_meter_rect.x - audio_chev_w - (4.0 * dpi).round(),
                &audio_txt,
                0.0,
                txt_pri,
                false,
            );
            self.push_role_text(
                UiFontRole::Body,
                (end_ax + (4.0 * dpi).round()).min(layout.audio_meter_rect.x - audio_chev_w),
                ra.y + ra.h * 0.5,
                layout.audio_meter_rect.x - 2.0,
                "▾",
                0.0,
                txt_sec,
                false,
            );

            // Right Zone: Segmented [ Faceplate | Bare ] + [ Tune ▾ ]
            let rv = layout.view_mode_btn_rect;
            self.push_bordered_rounded(rv, r_pill, self.col(10, 12, 16, 0.72 * a), self.col(0xff, 0xff, 0xff, 0.09 * a));
            let fp_allowed = state.has_bespoke_faceplate
                && sonora_render::has_bespoke_faceplate_2d(&state.preset_id);
            let eff_fp = fp_allowed && state.presentation_mode == PresentationMode::FrontFaceplate2D;
            let inner_r = (r_pill - (2.5 * dpi).round()).max(4.0);
            if eff_fp {
                self.push_rounded_rect(layout.view_faceplate_rect, inner_r, self.col(0x2e, 0x35, 0x42, a));
            } else {
                self.push_rounded_rect(layout.view_bare_rect, inner_r, self.col(0x2e, 0x35, 0x42, a));
            }
            let fp_fg = if !fp_allowed {
                txt_mut
            } else if eff_fp {
                txt_pri
            } else {
                txt_sec
            };
            let bare_fg = if !eff_fp { txt_pri } else { txt_sec };
            let fp_lbl = if layout.view_faceplate_rect.w < 68.0 { "Panel" } else { "Faceplate" };
            let fp_role = if eff_fp { UiFontRole::Primary } else { UiFontRole::Body };
            let bare_role = if !eff_fp { UiFontRole::Primary } else { UiFontRole::Body };
            self.push_role_text_centered(fp_role, layout.view_faceplate_rect, fp_lbl, 0.0, fp_fg, false);
            self.push_role_text_centered(bare_role, layout.view_bare_rect, "Bare", 0.0, bare_fg, false);

            let rt = layout.tune_btn_rect;
            let (tf, tb) = btn_style(self, StudioUiHitTarget::TuneToggle, state.tuning_open);
            let test_on = state.test_signal_mode != TestSignalMode::Off;
            let tb_final = if test_on { self.col(0xf5, 0xa6, 0x23, 0.58 * a) } else { tb };
            self.push_bordered_rounded(rt, r_pill, tf, tb_final);
            self.push_role_text_centered(
                if state.tuning_open { UiFontRole::Primary } else { UiFontRole::Body },
                rt,
                "Tune ▾",
                0.0,
                if test_on { amber } else { txt_pri },
                false,
            );
            let _ = emerald;
        }

        // 2. Centered Spacious Preset Command Palette Modal
        if let Some(vr) = layout.atlas_drawer_rect {
            self.push_smoked_glass(vr, (16.0 * dpi).round(), [18, 21, 27], 0.94, dpi);
            let txt_pri = self.col(0xf5, 0xf7, 0xfa, 1.0);
            let txt_sec = self.col(0xb8, 0xc0, 0xcc, 1.0);
            let txt_mut = self.col(0x7e, 0x87, 0x96, 1.0);
            let gold = self.col(0xf2, 0xc1, 0x4e, 1.0);
            let hairline = self.col(0xff, 0xff, 0xff, 0.10);
            let pad_x = (20.0 * dpi).round().min(vr.w * 0.05);

            let matches = filter_vault_presets_with_favorites(
                &state.vault_query,
                state.vault_filter,
                &state.favorites,
            );
            self.push_role_text(
                UiFontRole::ModalTitle,
                vr.x + pad_x,
                vr.y + (24.0 * dpi).round(),
                vr.right() - (160.0 * dpi).round(),
                "Preset Browser",
                0.0,
                txt_pri,
                false,
            );
            let count_txt = format!("{} / {}  ·  Esc to close", matches.len(), PRESET_CATALOG.len());
            let cw = self.atlas.measure_role(Some(&self.fonts), UiFontRole::Body, &count_txt, 0.0, false);
            self.push_role_text(
                UiFontRole::Body,
                vr.right() - pad_x - cw,
                vr.y + (24.0 * dpi).round(),
                vr.right() - pad_x + 2.0,
                &count_txt,
                0.0,
                txt_sec,
                false,
            );

            // Search box
            let sr = vault_search_rect_dpi(vr, dpi);
            self.push_bordered_rounded(
                sr,
                (8.0 * dpi).round(),
                self.col(10, 12, 16, 0.85),
                self.col(0xff, 0xff, 0xff, 0.14),
            );
            let s_label = if state.vault_query.is_empty() {
                "Search presets by name, ID, or hardware (e.g. ta-e2000, sony, scope)…"
            } else {
                &state.vault_query
            };
            let s_col = if state.vault_query.is_empty() { txt_mut } else { txt_pri };
            let end_x = self.push_role_text(
                UiFontRole::Body,
                sr.x + (14.0 * dpi).round(),
                sr.y + sr.h * 0.5,
                sr.right() - (14.0 * dpi).round(),
                s_label,
                0.0,
                s_col,
                false,
            );
            if !state.vault_query.is_empty() {
                self.push_rect(
                    UiRect::new(end_x + 2.0, sr.y + (8.0 * dpi).round(), 1.5, sr.h - (16.0 * dpi).round()),
                    txt_pri,
                );
            }

            // 6 Category Filter Pills (All, Favorites ★, Hardware, Spectrum, 3D/Optical, Mastering)
            for (i, tf) in VaultTechFilter::ALL.iter().enumerate() {
                let pr = layout.realm_tabs[i];
                let selected = state.vault_filter == *tf;
                let is_fav = *tf == VaultTechFilter::Favorites;
                let (fill, border, fg) = if selected && is_fav {
                    (self.col(0x2c, 0x24, 0x12, 0.96), self.col(0xf2, 0xc1, 0x4e, 0.65), gold)
                } else if selected {
                    (self.col(0x2e, 0x35, 0x42, 0.98), self.col(0xff, 0xff, 0xff, 0.28), txt_pri)
                } else if is_fav && !state.favorites.is_empty() {
                    (self.col(0x20, 0x1b, 0x10, 0.65), self.col(0xf2, 0xc1, 0x4e, 0.32), gold)
                } else {
                    (self.col(0x10, 0x13, 0x19, 0.82), hairline, txt_sec)
                };
                self.push_bordered_rounded(pr, (7.0 * dpi).round(), fill, border);
                let role = if selected { UiFontRole::Primary } else { UiFontRole::Body };
                self.push_role_text_centered(role, pr, tf.label(), 0.0, fg, false);
            }

            // 8 Scene Slot Pills
            for si in 0..state.scene_slots.len() {
                let slot_r = vault_scene_slot_rect_dpi(vr, si, dpi);
                if let Some(slot) = &state.scene_slots[si] {
                    self.push_bordered_rounded(
                        slot_r,
                        (6.0 * dpi).round(),
                        self.col(0x24, 0x1e, 0x10, 0.92),
                        self.col(0xf2, 0xc1, 0x4e, 0.55),
                    );
                    let short_id = slot.preset_id.split('-').last().unwrap_or(&slot.preset_id);
                    let lbl = if slot_r.w >= 96.0 * dpi {
                        format!("S{} · {}", si + 1, short_id)
                    } else {
                        format!("S{}★", si + 1)
                    };
                    self.push_role_text_centered(UiFontRole::Numeric, slot_r, &lbl, 0.0, gold, false);
                } else {
                    self.push_bordered_rounded(
                        slot_r,
                        (6.0 * dpi).round(),
                        self.col(0x0d, 0x10, 0x16, 0.74),
                        self.col(0xff, 0xff, 0xff, 0.09),
                    );
                    let lbl = format!("{}", si + 1);
                    self.push_role_text_centered(UiFontRole::Numeric, slot_r, &lbl, 0.0, txt_mut, true);
                }
            }

            self.push_rect(
                UiRect::new(vr.x + pad_x, vr.y + (161.0 * dpi).round(), (vr.w - pad_x * 2.0).max(0.0), 1.0),
                hairline,
            );

            let max_rows = vault_visible_row_count_dpi(vr, dpi);
            let sel = state.vault_selected_row.min(matches.len().saturating_sub(1));
            let scroll = if sel >= state.vault_scroll_offset + max_rows {
                sel + 1 - max_rows
            } else if sel < state.vault_scroll_offset {
                sel
            } else {
                state.vault_scroll_offset
            };

            if matches.is_empty() {
                let msg = if state.vault_filter == VaultTechFilter::Favorites {
                    "No favorite presets yet. Click a star on any row or in the dock."
                } else {
                    "No presets match your search query."
                };
                self.push_role_text(
                    UiFontRole::Body,
                    vr.x + pad_x,
                    vr.y + (192.0 * dpi).round(),
                    vr.right() - pad_x,
                    msg,
                    0.0,
                    txt_sec,
                    false,
                );
            } else {
                for vis_i in 0..max_rows {
                    let list_i = scroll + vis_i;
                    let Some(&cat_idx) = matches.get(list_i) else { break; };
                    let p = &PRESET_CATALOG[cat_idx];
                    let rr = vault_row_rect_dpi(vr, vis_i, dpi);
                    let is_sel = list_i == sel;
                    let is_cur = cat_idx == state.preset_index;
                    let is_fav = state.favorites.contains(p.id);
                    let hov = state.hovered_target == Some(StudioUiHitTarget::VaultRow(cat_idx));
                    if is_sel || hov {
                        self.push_rounded_rect(rr, (7.0 * dpi).round(), self.col(0x2e, 0x35, 0x42, 0.85));
                        self.push_rect(
                            UiRect::new(rr.x, rr.y + (7.0 * dpi).round(), (2.5 * dpi).round(), rr.h - (14.0 * dpi).round()),
                            self.col(0x2e, 0xe5, 0x85, 1.0),
                        );
                    } else if is_cur {
                        self.push_rounded_rect(rr, (7.0 * dpi).round(), self.col(0x1e, 0x24, 0x30, 0.75));
                    }

                    let star_r = vault_row_star_rect(rr);
                    self.draw_star(
                        star_r.x + star_r.w * 0.5,
                        star_r.y + star_r.h * 0.5,
                        (6.8 * dpi).round(),
                        is_fav,
                        if is_fav { gold } else { txt_mut },
                    );

                    let right_tag_w = (96.0 * dpi).round();
                    let wave_x = rr.x + star_r.w + (12.0 * dpi).round();
                    let title_x = wave_x + (44.0 * dpi).round();
                    self.push_role_text(
                        UiFontRole::Numeric,
                        wave_x,
                        rr.y + rr.h * 0.5,
                        title_x - 4.0,
                        preset_wave_tag(cat_idx),
                        0.0,
                        txt_mut,
                        true,
                    );
                    let title_clip = (rr.right() - right_tag_w - (12.0 * dpi).round()).max(title_x + 40.0);
                    let title_str = self.atlas.truncate_to_width(
                        Some(&self.fonts),
                        UiFontRole::Primary,
                        p.title,
                        title_clip - title_x,
                        0.0,
                    );
                    self.push_role_text(
                        UiFontRole::Primary,
                        title_x,
                        rr.y + rr.h * 0.5,
                        title_clip,
                        &title_str,
                        0.0,
                        txt_pri,
                        false,
                    );
                    let cat_lbl = classify_preset_display_tech(p).label();
                    let cw_lbl = self.atlas.measure_role(Some(&self.fonts), UiFontRole::Body, cat_lbl, 0.0, false);
                    self.push_role_text(
                        UiFontRole::Body,
                        (rr.right() - (12.0 * dpi).round() - cw_lbl).max(title_clip + 6.0),
                        rr.y + rr.h * 0.5,
                        rr.right() - (10.0 * dpi).round(),
                        cat_lbl,
                        0.0,
                        txt_sec,
                        false,
                    );
                }
            }

            let foot_h = (34.0 * dpi).round();
            self.push_rect(
                UiRect::new(vr.x + pad_x, vr.bottom() - foot_h, (vr.w - pad_x * 2.0).max(0.0), 1.0),
                hairline,
            );
            self.push_role_text(
                UiFontRole::Body,
                vr.x + pad_x,
                vr.bottom() - foot_h * 0.5,
                vr.right() - pad_x,
                "Click to load  ·  Scroll wheel to browse  ·  ↑/↓ & Enter  ·  Tab switches filter",
                0.0,
                txt_sec,
                false,
            );
        }

        // 3. Frosted `Tune ▾` Popover OR Bottom-Third `E` Mastering DSP Drawer
        if let Some(tr) = layout.tuning_drawer_rect {
            let txt_pri = self.col(0xf5, 0xf7, 0xfa, 1.0);
            let txt_sec = self.col(0xb8, 0xc0, 0xcc, 1.0);
            let txt_mut = self.col(0x7e, 0x87, 0x96, 1.0);
            let emerald = self.col(0x2e, 0xe5, 0x85, 1.0);
            let amber = self.col(0xf5, 0xa6, 0x23, 1.0);
            let hairline = self.col(0xff, 0xff, 0xff, 0.10);

            if state.dsp_drawer_open {
                self.push_kawase_glass(tr, (14.0 * dpi).round(), 0.88, dpi);
                let split_x = tr.x + tr.w * 0.49;
                let left_clip_r = if tr.w >= 680.0 { split_x - 10.0 } else { tr.right() - 16.0 };
                self.push_role_text(UiFontRole::Body, tr.x + 20.0, tr.y + 21.0, left_clip_r, "MASTERING DSP ENGINE", 0.4, txt_pri, false);
                if tr.w >= 680.0 {
                    self.push_rect(UiRect::new(split_x, tr.y + 12.0, 1.0, (tr.h - 24.0).max(20.0)), hairline);
                    self.push_role_text(UiFontRole::Body, split_x + 12.0, tr.y + 21.0, tr.right() - 100.0, "GHOST REFERENCE DNA", 0.4, txt_pri, false);
                }

                let br = dsp_bypass_button_rect(tr);
                let tally = TallyState::evaluate(state.dsp_bypass, snap.true_peak_dbfs);
                self.push_bordered_rounded(br, 5.0, self.col(0x16, 0x18, 0x1f, 0.94), self.col(0xff, 0xff, 0xff, 0.22));
                self.push_tally_jewel(br.x + 14.0, br.y + br.h * 0.5, 6.5, 0.40, tally.srgb_hex(), 1.0);
                let blbl = if state.dsp_bypass { SOURCE_DIRECT_LABEL } else { "DSP ACTIVE" };
                self.push_role_text(UiFontRole::Numeric, br.x + 26.0, br.y + br.h * 0.5, br.right() - 6.0, blbl, 0.0, txt_pri, false);

                for (vi, venue) in DSP_DRAWER_VENUES.iter().enumerate() {
                    if let Some(vr_p) = dsp_venue_pill_rect(tr, vi) {
                        let active = state.dsp_venue == *venue && !state.dsp_bypass;
                        let is_byp = *venue == SoundfieldVenue::Bypass && state.dsp_bypass;
                        let (fill, border, fg) = if active || is_byp {
                            (self.col(0x2e, 0x35, 0x42, 0.95), self.col(0xff, 0xff, 0xff, 0.36), txt_pri)
                        } else {
                            (self.col(0x0c, 0x0e, 0x13, 0.88), self.col(0xff, 0xff, 0xff, 0.14), txt_sec)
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
                        self.push_role_text_centered(UiFontRole::Numeric, vr_p, lbl, 0.0, fg, false);
                    }
                }

                let gold = self.col(0xf2, 0xc1, 0x4e, 1.0);
                let live_cyan = self.col(0x82, 0xdc, 0xff, 0.95);
                for (ci, mode) in GhostReferenceMode::ALL.iter().enumerate() {
                    let cr = dsp_ref_chip_rect(tr, ci);
                    let selected = state.ghost_ref.mode == *mode;
                    let (fill, border, fg) = if selected && mode.is_active() {
                        (self.col(0x24, 0x1d, 0x0e, 0.96), self.col(0xf2, 0xc1, 0x4e, 0.78), gold)
                    } else if selected {
                        (self.col(0x2e, 0x35, 0x42, 0.95), self.col(0xff, 0xff, 0xff, 0.36), txt_pri)
                    } else {
                        (self.col(0x0c, 0x0e, 0x13, 0.88), self.col(0xff, 0xff, 0xff, 0.14), txt_sec)
                    };
                    self.push_bordered_rounded(cr, 4.0, fill, border);
                    self.push_role_text_centered(UiFontRole::Numeric, cr, mode.chip_label(), 0.0, fg, false);
                }

                for band in 0..10 {
                    let br_eq = dsp_eq_band_rect(tr, band);
                    let cx = br_eq.x + br_eq.w * 0.5;
                    let cy = br_eq.y + br_eq.h * 0.5;
                    self.push_rect(UiRect::new(cx - 1.0, br_eq.y + 4.0, 2.0, (br_eq.h - 8.0).max(8.0)), self.col(0xff, 0xff, 0xff, 0.14));
                    self.push_rect(UiRect::new(cx - 8.0, cy - 0.5, 16.0, 1.0), self.col(0xff, 0xff, 0xff, 0.22));
                    let db = state.dsp_graphic_eq_db[band].clamp(-12.0, 12.0);
                    let norm = (db / 24.0 + 0.5).clamp(0.0, 1.0);
                    let travel = (br_eq.h - 14.0).max(8.0);
                    let cap_y = br_eq.bottom() - 7.0 - norm * travel;
                    let fill_top = cap_y.min(cy);
                    let fill_h = (cap_y - cy).abs();
                    if fill_h > 1.0 {
                        self.push_rect(UiRect::new(cx - 2.0, fill_top, 4.0, fill_h), self.col(0xf5, 0xf7, 0xfa, 0.72));
                    }
                    self.push_rounded_rect(UiRect::new(cx - 10.0, cap_y - 3.5, 20.0, 7.0), 2.0, txt_pri);
                    let lbl_r = UiRect::new(br_eq.x, br_eq.bottom() + 2.0, br_eq.w, 16.0);
                    self.push_role_text_centered(UiFontRole::Numeric, lbl_r, ISO_BAND_LABELS[band], 0.0, txt_mut, true);
                }

                let gr = dsp_ghost_graph_rect(tr);
                self.push_bordered_rounded(gr, 5.0, self.col(0x05, 0x06, 0x0a, 0.72), self.col(0xff, 0xff, 0xff, 0.11));
                let hdr_h = if gr.h >= 68.0 { 22.0 } else { 0.0 };
                if hdr_h > 0.0 {
                    let zone_w = (gr.w - 16.0) / 3.0;
                    for (zi, (lbl, delta)) in [
                        ("LOW Δ", state.ghost_ref.low_delta_db),
                        ("MID Δ", state.ghost_ref.mid_delta_db),
                        ("AIR Δ", state.ghost_ref.air_delta_db),
                    ].iter().enumerate() {
                        let zx = gr.x + 8.0 + zi as f32 * zone_w;
                        let zy = gr.y + hdr_h * 0.5;
                        let l_end = self.push_role_text(UiFontRole::Numeric, zx, zy, zx + zone_w, lbl, 0.0, txt_sec, false);
                        let val_str = if state.ghost_ref.mode.is_active() {
                            format_tonal_delta_db_tabular(*delta)
                        } else {
                            "   --- dB".to_string()
                        };
                        self.push_role_text(UiFontRole::Numeric, l_end + 4.0, zy, zx + zone_w - 2.0, &val_str, 0.0, txt_pri, true);
                    }
                    self.push_rect(UiRect::new(gr.x + 6.0, gr.y + hdr_h, (gr.w - 12.0).max(4.0), 1.0), self.col(0xff, 0xff, 0xff, 0.07));
                }
                let plot_x = gr.x + 8.0;
                let plot_y = gr.y + hdr_h + 6.0;
                let plot_w = (gr.w - 16.0).max(20.0);
                let plot_h = (gr.h - hdr_h - 14.0).max(16.0);
                let map_y = |db: f32| -> f32 {
                    let t = ((db.clamp(-24.0, 12.0) + 24.0) / 36.0).clamp(0.0, 1.0);
                    plot_y + (1.0 - t) * plot_h
                };
                let step_x = plot_w / (GHOST_REF_BANDS - 1) as f32;
                if state.ghost_ref.mode.is_active() {
                    for b in 0..(GHOST_REF_BANDS - 1) {
                        self.push_aa_line(
                            (plot_x + b as f32 * step_x, map_y(state.ghost_ref.ref_rel_db_64[b])),
                            (plot_x + (b + 1) as f32 * step_x, map_y(state.ghost_ref.ref_rel_db_64[b + 1])),
                            1.8,
                            gold,
                        );
                    }
                }
                for b in 0..(GHOST_REF_BANDS - 1) {
                    self.push_aa_line(
                        (plot_x + b as f32 * step_x, map_y(state.ghost_ref.live_rel_db_64[b])),
                        (plot_x + (b + 1) as f32 * step_x, map_y(state.ghost_ref.live_rel_db_64[b + 1])),
                        1.5,
                        live_cyan,
                    );
                }
            } else {
                // Right-Aligned Frosted `Tune ▾` Popover (340 * dpi wide, 18 * dpi internal padding)
                self.push_smoked_glass(tr, (14.0 * dpi).round(), [20, 24, 31], 0.95, dpi);
                let pad = (18.0 * dpi).round();
                let ix = tr.x + pad;
                let iw = (tr.w - pad * 2.0).max(80.0);

                // 1. Input Gain slider (-24.0 dB .. +24.0 dB, 0.0 dB center tick)
                if let Some(gr) = layout.gain_slider_rect {
                    self.push_role_text(UiFontRole::Body, ix, tr.y + (24.0 * dpi).round(), tr.right() - (100.0 * dpi).round(), "Input Gain", 0.0, txt_pri, false);
                    let clean_db = if state.input_gain_db.abs() < 0.05 { 0.0 } else { state.input_gain_db.clamp(-24.0, 24.0) };
                    let val_txt = format!("{clean_db:+5.1}");
                    let unit_txt = "dB";
                    let unit_w = self.atlas.measure_role(Some(&self.fonts), UiFontRole::Numeric, unit_txt, 0.0, false);
                    let val_w = self.atlas.measure_role(Some(&self.fonts), UiFontRole::Numeric, &val_txt, 0.0, true);
                    let unit_x = tr.right() - pad - unit_w;
                    let val_x = unit_x - (4.0 * dpi).round() - val_w;
                    self.push_role_text(UiFontRole::Numeric, val_x, tr.y + (24.0 * dpi).round(), unit_x, &val_txt, 0.0, txt_pri, true);
                    self.push_role_text(UiFontRole::Numeric, unit_x, tr.y + (24.0 * dpi).round(), tr.right() - pad + 2.0, unit_txt, 0.0, txt_pri, false);
                    self.draw_tactile_slider(gr, db_to_gain_norm(clean_db), true, [0x2e, 0xe5, 0x85], dpi);
                }

                // 2. Active Preset Parameter Sliders (up to 3)
                for i in 0..3 {
                    let track = tuning_param_slider_rect_dpi(tr, i, dpi);
                    if track.bottom() > tr.y + (222.0 * dpi).round() {
                        break;
                    }
                    let (label, norm) = if let Some((l, _, n)) = state.tuning_params.get(i) {
                        (l.as_str(), n.clamp(0.0, 1.0))
                    } else {
                        ("—", 0.5)
                    };
                    let lbl_y = track.y - (16.0 * dpi).round();
                    self.push_role_text(UiFontRole::Body, ix, lbl_y, tr.right() - (82.0 * dpi).round(), label, 0.0, txt_sec, false);
                    let pct = format!("{:3.0}%", norm * 100.0);
                    let pw = self.atlas.measure_role(Some(&self.fonts), UiFontRole::Numeric, &pct, 0.0, true);
                    self.push_role_text(UiFontRole::Numeric, tr.right() - pad - pw, lbl_y, tr.right() - pad + 2.0, &pct, 0.0, txt_pri, true);
                    self.draw_tactile_slider(track, norm, false, [0xf5, 0xf7, 0xfa], dpi);
                }

                self.push_rect(UiRect::new(ix, tr.y + (226.0 * dpi).round(), iw, 1.0), hairline);

                // 3. Test Signal 5-Way Segmented Pill Row ([ Off | Pink | Pulse | Sweep | 1kHz ])
                self.push_role_text(UiFontRole::Body, ix, tr.y + (246.0 * dpi).round(), tr.right() - pad, "Test Signal", 0.0, txt_sec, false);
                let seg_bg = UiRect::new(
                    ix,
                    layout.tune_test_pills[0].y,
                    iw,
                    layout.tune_test_pills[0].h,
                );
                self.push_bordered_rounded(
                    seg_bg,
                    (8.0 * dpi).round(),
                    self.col(10, 12, 16, 0.78),
                    self.col(0xff, 0xff, 0xff, 0.08),
                );
                for (i, mode) in TestSignalMode::ALL.iter().enumerate() {
                    let pr = layout.tune_test_pills[i];
                    let active = state.test_signal_mode == *mode;
                    let hov = state.hovered_target == Some(StudioUiHitTarget::TestSignalItem(i));
                    if active {
                        let (fill, fg) = if *mode == TestSignalMode::Off {
                            (self.col(0x2e, 0x35, 0x42, 1.0), txt_pri)
                        } else {
                            (self.col(0x3a, 0x2b, 0x10, 0.98), amber)
                        };
                        self.push_rounded_rect(pr, (6.0 * dpi).round(), fill);
                        self.push_role_text_centered(UiFontRole::Numeric, pr, TEST_PILL_LABELS[i], 0.0, fg, false);
                    } else {
                        if hov {
                            self.push_rounded_rect(pr, (6.0 * dpi).round(), self.col(0x22, 0x27, 0x32, 0.85));
                        }
                        self.push_role_text_centered(UiFontRole::Numeric, pr, TEST_PILL_LABELS[i], 0.0, txt_sec, false);
                    }
                }

                // 4. Footer: Source Direct indicator left + Reset Tune pill right
                let div_y = tr.bottom() - (54.0 * dpi).round();
                self.push_rect(UiRect::new(ix, div_y, iw, 1.0), hairline);
                if let Some(dr) = layout.tune_dsp_btn_rect {
                    let dot_rgb = if state.dsp_bypass { [0x2e, 0xe5, 0x85] } else { [0xf5, 0xa6, 0x23] };
                    self.push_tally_jewel(dr.x + (8.0 * dpi).round(), dr.y + dr.h * 0.5, (5.2 * dpi).round(), 0.45, dot_rgb, 1.0);
                    let lbl = if state.dsp_bypass { "Source Direct" } else { "DSP Active" };
                    let fg = if state.dsp_bypass { emerald } else { amber };
                    self.push_role_text(UiFontRole::Body, dr.x + (18.0 * dpi).round(), dr.y + dr.h * 0.5, dr.right(), lbl, 0.0, fg, false);
                }
                if let Some(rr) = layout.tune_reset_rect {
                    let hov = state.hovered_target == Some(StudioUiHitTarget::TuneReset);
                    let fill = if hov { self.col(0x2e, 0x35, 0x42, 0.98) } else { self.col(0x20, 0x25, 0x30, 0.92) };
                    let bdr = if hov { self.col(0xff, 0xff, 0xff, 0.24) } else { self.col(0xff, 0xff, 0xff, 0.12) };
                    self.push_bordered_rounded(rr, (7.0 * dpi).round(), fill, bdr);
                    self.push_role_text_centered(UiFontRole::Numeric, rr, "Reset Tune", 0.0, txt_pri, false);
                }
            }
        }

        // 4. Diegetic 3D Callouts & Watchmaker Leaders
        if let Some(ref co) = state.callout {
            let ca = co.opacity.clamp(0.0, 1.0);
            if ca > 0.01 && !state.is_vault_open() {
                let cl = compute_diegetic_callout_layout(width, height, &layout, a, co);
                if co.is_rotary {
                    self.push_radial_arc_gauge(cl.knob_center_px.0, cl.knob_center_px.1, cl.arc_radius_px, co.normalized_value, co.is_bipolar, ca);
                }
                let line_col = self.col(0xe2, 0xe7, 0xf0, 0.72 * ca);
                self.push_aa_line(cl.anchor_start_px, cl.elbow_px, 1.1, line_col);
                self.push_aa_line(cl.elbow_px, cl.tag_attach_px, 1.1, line_col);
                self.push_bordered_rounded(cl.tag_rect, 5.0, self.col(18, 21, 27, 0.92 * ca), self.col(0xff, 0xff, 0xff, 0.20 * ca));
                let tr_tag = cl.tag_rect;
                let cy = tr_tag.y + tr_tag.h * 0.5;
                let end_lbl = self.push_role_text(UiFontRole::Numeric, tr_tag.x + 10.0, cy, tr_tag.right() - 8.0, &co.label, 0.0, self.col(0xb8, 0xc0, 0xcc, ca), false);
                let end_dot = self.push_role_text(UiFontRole::Numeric, end_lbl + 4.0, cy, tr_tag.right() - 6.0, "·", 0.0, self.col(0x7e, 0x87, 0x96, ca), false);
                self.push_role_text(UiFontRole::Numeric, end_dot + 5.0, cy, tr_tag.right() - 8.0, &co.value_text, 0.0, self.col(0xf5, 0xf7, 0xfa, ca), true);
            }
        }

        if state.explode_t > 0.35 && !state.is_vault_open() {
            if let Some(ref tiers) = state.watchmaker_tiers {
                let wa = ((state.explode_t - 0.35) / 0.30).clamp(0.0, 1.0);
                let active_kc = state.callout.as_ref().filter(|co| co.opacity > 0.01).map(|co| compute_diegetic_callout_layout(width, height, &layout, a, co));
                let tier_layouts = compute_watchmaker_callouts_layout(width, height, &layout, a, active_kc.as_ref(), tiers);
                for (i, (tier, tl)) in tiers.iter().zip(tier_layouts.iter()).enumerate() {
                    let accent_rgb = match i { 0 => [0x82, 0xdc, 0xff], 1 => [0xf5, 0xf7, 0xfa], _ => [0xf2, 0xc1, 0x4e] };
                    let lc = self.col(accent_rgb[0], accent_rgb[1], accent_rgb[2], 0.75 * wa);
                    self.push_aa_line(tl.anchor_start_px, tl.elbow_px, 1.1, lc);
                    self.push_aa_line(tl.elbow_px, tl.tag_attach_px, 1.1, lc);
                    self.push_bordered_rounded(tl.tag_rect, 4.0, self.col(18, 21, 27, 0.92 * wa), self.col(accent_rgb[0], accent_rgb[1], accent_rgb[2], 0.34 * wa));
                    let tr_tag = tl.tag_rect;
                    let cy = tr_tag.y + tr_tag.h * 0.5;
                    let end_lbl = self.push_role_text(UiFontRole::Numeric, tr_tag.x + 8.0, cy, tr_tag.right() - 6.0, &tier.tier_label, 0.0, self.col(accent_rgb[0], accent_rgb[1], accent_rgb[2], wa), false);
                    self.push_role_text(UiFontRole::Numeric, end_lbl + 6.0, cy, tr_tag.right() - 6.0, &tier.detail_text, 0.0, self.col(0xf5, 0xf7, 0xfa, wa), true);
                }
            }
        }

        // 5. Grouped Audio Source Popover (360 * dpi wide, 36 * dpi rows)
        if state.audio_menu_open {
            if let Some(ar) = layout.audio_dropdown_rect {
                let txt_pri = self.col(0xf5, 0xf7, 0xfa, 1.0);
                let txt_sec = self.col(0xb8, 0xc0, 0xcc, 1.0);
                let txt_mut = self.col(0x7e, 0x87, 0x96, 1.0);
                let emerald = self.col(0x2e, 0xe5, 0x85, 1.0);
                let hairline = self.col(0xff, 0xff, 0xff, 0.10);

                self.push_smoked_glass(ar, (14.0 * dpi).round(), [20, 24, 31], 0.95, dpi);
                self.push_role_text(
                    UiFontRole::Primary,
                    ar.x + (14.0 * dpi).round(),
                    ar.y + (18.0 * dpi).round(),
                    ar.right() - (14.0 * dpi).round(),
                    "Audio Source",
                    0.0,
                    txt_pri,
                    false,
                );
                self.push_rect(
                    UiRect::new(ar.x + (10.0 * dpi).round(), ar.y + (32.0 * dpi).round(), (ar.w - (20.0 * dpi).round()).max(0.0), 1.0),
                    hairline,
                );

                for entry in audio_popover_entries(ar, &state.audio_sources, state.audio_menu_scroll, dpi) {
                    match entry {
                        AudioMenuEntry::GroupHeader { rect, title } => {
                            self.push_role_text(
                                UiFontRole::Numeric,
                                rect.x + (8.0 * dpi).round(),
                                rect.y + rect.h * 0.5,
                                rect.right() - (8.0 * dpi).round(),
                                title,
                                0.0,
                                txt_mut,
                                false,
                            );
                        }
                        AudioMenuEntry::DeviceRow { rect, source_idx } => {
                            let Some(raw_label) = state.audio_sources.get(source_idx) else { continue; };
                            let active = source_idx == state.audio_active_source_idx;
                            let hov = state.hovered_target == Some(StudioUiHitTarget::AudioSourceItem(source_idx));
                            if active {
                                self.push_bordered_rounded(
                                    rect,
                                    (8.0 * dpi).round(),
                                    self.col(0x16, 0x2b, 0x22, 0.96),
                                    self.col(0x2e, 0xe5, 0x85, 0.42),
                                );
                            } else if hov {
                                self.push_rounded_rect(rect, (8.0 * dpi).round(), self.col(0x28, 0x2f, 0x3b, 0.95));
                            }
                            let dot_rgb = if active { [0x2e, 0xe5, 0x85] } else { [0x52, 0x5c, 0x6b] };
                            self.push_tally_jewel(
                                rect.x + (13.0 * dpi).round(),
                                rect.y + rect.h * 0.5,
                                (4.6 * dpi).round(),
                                0.46,
                                dot_rgb,
                                1.0,
                            );
                            let clean_lbl = raw_label
                                .replace("[Loopback] ", "")
                                .replace("[Input] ", "");
                            let right_reserve = if active { (26.0 * dpi).round() } else { (10.0 * dpi).round() };
                            let text_x = rect.x + (26.0 * dpi).round();
                            let disp = self.atlas.truncate_to_width(
                                Some(&self.fonts),
                                UiFontRole::Body,
                                &clean_lbl,
                                (rect.right() - right_reserve - text_x).max(20.0),
                                0.0,
                            );
                            self.push_role_text(
                                UiFontRole::Body,
                                text_x,
                                rect.y + rect.h * 0.5,
                                rect.right() - right_reserve,
                                &disp,
                                0.0,
                                if active { txt_pri } else { txt_sec },
                                false,
                            );
                            if active {
                                self.push_role_text(
                                    UiFontRole::Primary,
                                    rect.right() - (22.0 * dpi).round(),
                                    rect.y + rect.h * 0.5,
                                    rect.right() - (4.0 * dpi).round(),
                                    "✓",
                                    0.0,
                                    emerald,
                                    false,
                                );
                            }
                        }
                    }
                }

                if let Some(rr) = layout.audio_refresh_rect {
                    self.push_rect(
                        UiRect::new(ar.x + (10.0 * dpi).round(), rr.y - (6.0 * dpi).round(), (ar.w - (20.0 * dpi).round()).max(0.0), 1.0),
                        hairline,
                    );
                    let hov = state.hovered_target == Some(StudioUiHitTarget::AudioRefreshDevices);
                    let fill = if hov { self.col(0x2e, 0x35, 0x42, 0.98) } else { self.col(0x1f, 0x24, 0x2e, 0.92) };
                    let bdr = if hov { self.col(0xff, 0xff, 0xff, 0.24) } else { self.col(0xff, 0xff, 0xff, 0.12) };
                    self.push_bordered_rounded(rr, (8.0 * dpi).round(), fill, bdr);
                    self.push_role_text_centered(UiFontRole::Body, rr, "Refresh Devices", 0.0, txt_pri, false);
                }
            }
        }

        // 6. Standalone Test Signal Dropdown
        if state.test_menu_open {
            if let Some(tm) = layout.test_dropdown_rect {
                let txt_pri = self.col(0xf5, 0xf7, 0xfa, 1.0);
                let txt_sec = self.col(0xb8, 0xc0, 0xcc, 1.0);
                let amber = self.col(0xf5, 0xa6, 0x23, 1.0);
                self.push_smoked_glass(tm, (14.0 * dpi).round(), [20, 24, 31], 0.95, dpi);
                self.push_role_text(UiFontRole::Primary, tm.x + (12.0 * dpi).round(), tm.y + (16.0 * dpi).round(), tm.right() - (12.0 * dpi).round(), "Test Signal", 0.0, txt_pri, false);
                for (i, mode) in TestSignalMode::ALL.iter().enumerate() {
                    let row_r = test_dropdown_row_rect(tm, i);
                    let active = state.test_signal_mode == *mode;
                    if active {
                        self.push_rounded_rect(row_r, (7.0 * dpi).round(), self.col(0x2e, 0x35, 0x42, 0.96));
                    }
                    self.push_role_text(
                        UiFontRole::Body,
                        row_r.x + (12.0 * dpi).round(),
                        row_r.y + row_r.h * 0.5,
                        row_r.right() - (8.0 * dpi).round(),
                        mode.menu_label(),
                        0.0,
                        if active && *mode != TestSignalMode::Off { amber } else { txt_sec },
                        false,
                    );
                }
            }
        }

        // 7. Optical Cross-Dissolve Veil on preset switch
        if state.preset_dissolve_rem_sec > 0.0 {
            let t = (state.preset_dissolve_rem_sec / PRESET_DISSOLVE_DURATION_SEC).clamp(0.0, 1.0);
            self.push_rect(UiRect::new(0.0, 0.0, w, h), self.col(0x09, 0x0a, 0x0e, t * 0.58));
        }

        if self.indices.is_empty() {
            return;
        }

        let active_bg = if let Some((view, gen)) = backdrop {
            if self.cached_backdrop_gen != Some(gen) {
                self.cached_backdrop_bg = Some(device.create_bind_group(&wgpu::BindGroupDescriptor {
                    label: Some("sonora_ui_bg_kawase"),
                    layout: &self.bgl,
                    entries: &[
                        wgpu::BindGroupEntry { binding: 0, resource: self.screen_buf.as_entire_binding() },
                        wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(&self.atlas_view) },
                        wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                        wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(view) },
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
