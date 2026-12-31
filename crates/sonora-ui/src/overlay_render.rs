use bytemuck;
use sonora_core::{AudioFrameSnapshot, EqOverlayMode};

use crate::glyph_atlas::{is_tabular_slot_char, GlyphAtlas, UiFontFaces, UiFontRole, ATLAS_SIZE};
use crate::layout::{compute_studio_layout, StudioUiState, UiRect, PRESET_DISSOLVE_DURATION_SEC};
use crate::overlay_shader::{ui_rgba, UiVertex, MAX_UI_INDICES, MAX_UI_VERTS, UI_WGSL};

/// Physical-DPI, single-draw-call smoked-glass UI overlay renderer (`0` per-frame GPU allocs).
pub struct StudioUiOverlay {
    pub(crate) fonts: UiFontFaces,
    pub(crate) atlas: GlyphAtlas,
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
    hdr_white_scale: f32,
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
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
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
                wgpu::TextureFormat::Rgba8UnormSrgb
                    | wgpu::TextureFormat::Bgra8UnormSrgb
                    | wgpu::TextureFormat::Rgba16Float
            ),
            hdr_white_scale: if target_format == wgpu::TextureFormat::Rgba16Float {
                2.5
            } else {
                1.0
            },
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
    pub(crate) fn col(&self, r: u8, g: u8, b: u8, a: f32) -> [f32; 4] {
        ui_rgba(self.is_srgb_target, r, g, b, a)
    }

    #[inline]
    pub(crate) fn push_quad(&mut self, r: UiRect, uv0: [f32; 2], uv1: [f32; 2], color: [f32; 4], params: [f32; 4]) {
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

    pub(crate) fn push_rect(&mut self, r: UiRect, color: [f32; 4]) {
        let uv = [self.atlas.white_uv.0, self.atlas.white_uv.1];
        self.push_quad(r, uv, uv, color, [0.0, 0.0, 0.0, 0.0]);
    }

    pub(crate) fn push_rounded_rect(&mut self, r: UiRect, radius: f32, color: [f32; 4]) {
        self.push_quad(r, [0.0, 0.0], [r.w, r.h], color, [1.0, r.w, r.h, radius]);
    }

    pub(crate) fn push_bordered_rounded(&mut self, r: UiRect, radius: f32, fill: [f32; 4], border: [f32; 4]) {
        if fill[3] > 0.001 {
            self.push_rounded_rect(r, radius, fill);
        }
        if border[3] > 0.001 {
            self.push_quad(r, [0.0, 0.0], [r.w, r.h], border, [8.0, r.w, r.h, radius]);
        }
    }

    pub(crate) fn push_drop_shadow(&mut self, r: UiRect, blur_px: f32, off_y: f32, alpha: f32) {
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

    pub(crate) fn push_smoked_glass(&mut self, r: UiRect, radius: f32, rgb: [u8; 3], density: f32, dpi: f32) {
        self.push_drop_shadow(r, 18.0 * dpi, 6.0 * dpi, 0.55 * density);
        let fill = self.col(rgb[0], rgb[1], rgb[2], density);
        self.push_quad(r, [0.0, 0.0], [r.w, r.h], fill, [7.0, r.w, r.h, radius]);
    }

    pub(crate) fn push_kawase_glass(&mut self, r: UiRect, radius: f32, density: f32, dpi: f32) {
        self.push_drop_shadow(r, 20.0 * dpi, 8.0 * dpi, 0.55);
        let obsidian = self.col(20, 24, 31, density);
        self.push_quad(r, [0.0, 0.0], [r.w, r.h], obsidian, [2.0, r.w, r.h, radius]);
    }

    pub(crate) fn push_tally_jewel(&mut self, cx: f32, cy: f32, halo_r: f32, core_frac: f32, rgb_hex: [u8; 3], a: f32) {
        let r = UiRect::new(cx - halo_r, cy - halo_r, halo_r * 2.0, halo_r * 2.0);
        let c = self.col(rgb_hex[0], rgb_hex[1], rgb_hex[2], a);
        self.push_quad(r, [-1.0, -1.0], [1.0, 1.0], c, [3.0, core_frac, a, 0.0]);
    }

    pub(crate) fn push_radial_arc_gauge(&mut self, cx: f32, cy: f32, arc_r: f32, norm_v: f32, is_bipolar: bool, a: f32) {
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

    pub(crate) fn push_aa_line(&mut self, p0: (f32, f32), p1: (f32, f32), width_px: f32, color: [f32; 4]) {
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
    pub(crate) fn push_role_text(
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

    pub(crate) fn push_role_text_centered(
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

    pub(crate) fn draw_star(&mut self, cx: f32, cy: f32, outer_r: f32, filled: bool, color: [f32; 4]) {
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

    pub(crate) fn draw_stereo_micro_meter(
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

    pub(crate) fn draw_tactile_slider(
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


        let a = state.bar_opacity.clamp(0.0, 1.0);
        self.push_dvr_and_dock(width, height, w, dpi, a, &layout, state, snap);
        self.push_vault_modal(w, h, dpi, a, &layout, state);
        self.push_tune_and_dsp(width, height, dpi, a, &layout, state, snap);
        self.push_callouts_and_menus(width, height, w, h, dpi, a, &layout, state);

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
        let screen_u = [width as f32, height as f32, self.hdr_white_scale, 0.0];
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
