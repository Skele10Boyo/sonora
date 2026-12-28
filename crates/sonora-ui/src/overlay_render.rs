use bytemuck::{Pod, Zeroable};
use sonora_core::{
    AudioFrameSnapshot, EqOverlayMode, VisualRealm, SOURCE_DIRECT_LABEL,
};
use sonora_render::QualityProfile;

use crate::glyph_atlas::{GlyphAtlas, ATLAS_SIZE};
use crate::layout::{compute_studio_layout, StudioUiState, UiRect};

const MAX_UI_VERTS: usize = 32_768;
const MAX_UI_INDICES: usize = 49_152;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
struct UiVertex {
    pos: [f32; 2],
    uv: [f32; 2],
    color: [f32; 4],
}

const UI_WGSL: &str = r#"
struct ScreenUniform {
    size: vec2<f32>,
    _pad: vec2<f32>,
};
@group(0) @binding(0) var<uniform> u_screen: ScreenUniform;
@group(0) @binding(1) var t_atlas: texture_2d<f32>;
@group(0) @binding(2) var s_atlas: sampler;

struct VsIn {
    @location(0) pos: vec2<f32>,
    @location(1) uv: vec2<f32>,
    @location(2) color: vec4<f32>,
};
struct VsOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) uv: vec2<f32>,
    @location(1) color: vec4<f32>,
};

@vertex
fn vs_main(in: VsIn) -> VsOut {
    var out: VsOut;
    let ndc_x = (in.pos.x / max(u_screen.size.x, 1.0)) * 2.0 - 1.0;
    let ndc_y = 1.0 - (in.pos.y / max(u_screen.size.y, 1.0)) * 2.0;
    out.clip = vec4<f32>(ndc_x, ndc_y, 0.0, 1.0);
    out.uv = in.uv;
    out.color = in.color;
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let cov = textureSample(t_atlas, s_atlas, in.uv).r;
    return vec4<f32>(in.color.rgb, in.color.a * cov);
}
"#;

/// Zero-conflict native `wgpu 31.0.1` dark-glass studio overlay renderer using a single
/// batched draw call with `fontdue` glyph atlas and optional 7-mode EQ curve overlay.
pub struct StudioUiOverlay {
    atlas: GlyphAtlas,
    screen_buf: wgpu::Buffer,
    vert_buf: wgpu::Buffer,
    idx_buf: wgpu::Buffer,
    bind_group: wgpu::BindGroup,
    pipeline: wgpu::RenderPipeline,
    verts: Vec<UiVertex>,
    indices: Vec<u32>,
}

impl StudioUiOverlay {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue, target_format: wgpu::TextureFormat) -> Self {
        let atlas = GlyphAtlas::build(13.0);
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
                    visibility: wgpu::ShaderStages::VERTEX,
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
            ],
        });
        let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_ui_bg"),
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
                    attributes: &wgpu::vertex_attr_array![0 => Float32x2, 1 => Float32x2, 2 => Float32x4],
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
            screen_buf,
            vert_buf,
            idx_buf,
            bind_group,
            pipeline,
            verts: Vec::with_capacity(4096),
            indices: Vec::with_capacity(6144),
        }
    }

    fn push_rect(&mut self, r: UiRect, color: [f32; 4]) {
        if self.verts.len() + 4 > MAX_UI_VERTS || self.indices.len() + 6 > MAX_UI_INDICES {
            return;
        }
        let base = self.verts.len() as u32;
        let uv = [self.atlas.white_uv.0, self.atlas.white_uv.1];
        self.verts.push(UiVertex { pos: [r.x, r.y], uv, color });
        self.verts.push(UiVertex { pos: [r.right(), r.y], uv, color });
        self.verts.push(UiVertex { pos: [r.right(), r.bottom()], uv, color });
        self.verts.push(UiVertex { pos: [r.x, r.bottom()], uv, color });
        self.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }

    fn push_bordered_rect(&mut self, r: UiRect, fill: [f32; 4], border: [f32; 4]) {
        self.push_rect(r, border);
        let inner = UiRect::new(r.x + 1.0, r.y + 1.0, (r.w - 2.0).max(0.0), (r.h - 2.0).max(0.0));
        self.push_rect(inner, fill);
    }

    fn push_text(&mut self, r: UiRect, text: &str, color: [f32; 4], tabular_nums: bool) {
        let mut x = r.x + 10.0;
        let baseline_y = r.y + (r.h + self.atlas.px_size * 0.72) * 0.5;
        let clip_r = r.right() - 6.0;
        for ch in text.chars() {
            let adv = self.atlas.advance_for(ch, tabular_nums);
            if x + adv > clip_r {
                break;
            }
            if let Some(g) = self.atlas.glyphs.get(&ch) {
                if g.w > 0.0 && g.h > 0.0 && self.verts.len() + 4 <= MAX_UI_VERTS && self.indices.len() + 6 <= MAX_UI_INDICES {
                    let gx = x + g.xmin;
                    let gy = baseline_y - g.ymin - g.h;
                    let base = self.verts.len() as u32;
                    self.verts.push(UiVertex { pos: [gx, gy], uv: [g.u0, g.v0], color });
                    self.verts.push(UiVertex { pos: [gx + g.w, gy], uv: [g.u1, g.v0], color });
                    self.verts.push(UiVertex { pos: [gx + g.w, gy + g.h], uv: [g.u1, g.v1], color });
                    self.verts.push(UiVertex { pos: [gx, gy + g.h], uv: [g.u0, g.v1], color });
                    self.indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
                }
            }
            x += adv;
        }
    }

    fn push_eq_overlay(&mut self, w: f32, h: f32, mode: EqOverlayMode, snap: &AudioFrameSnapshot) {
        if mode == EqOverlayMode::Off {
            return;
        }
        let cyan = [0.212, 0.961, 0.784, 0.85];
        let coral = [1.0, 0.298, 0.149, 0.78];
        let base_y = h - 22.0;
        let max_h = (h * 0.20).min(180.0);
        let n = 64usize;
        let bar_w = (w * 0.72) / n as f32;
        let start_x = (w - bar_w * n as f32) * 0.5;
        for i in 0..n {
            let v = snap.bands_64_mid[i].clamp(0.0, 1.0);
            let bh = (v * max_h).max(2.0);
            let x = start_x + i as f32 * bar_w;
            let col = if v > 0.76 { coral } else { cyan };
            match mode {
                EqOverlayMode::Bars | EqOverlayMode::Multiband => {
                    self.push_rect(UiRect::new(x + 1.0, base_y - bh, (bar_w - 2.0).max(1.0), bh), [col[0], col[1], col[2], 0.55]);
                }
                EqOverlayMode::Mirror => {
                    let cy = h * 0.5;
                    self.push_rect(UiRect::new(x + 1.0, cy - bh * 0.5, (bar_w - 2.0).max(1.0), bh), [col[0], col[1], col[2], 0.35]);
                }
                _ => {
                    self.push_rect(UiRect::new(x, base_y - bh, bar_w.max(2.0), 2.5), col);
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
        let _ = device;
        self.verts.clear();
        self.indices.clear();

        let layout = compute_studio_layout(width, height, state);
        self.push_eq_overlay(width as f32, height as f32, state.eq_overlay, snap);

        let a = state.bar_opacity.clamp(0.0, 1.0);
        if a > 0.02 {
            // Anodized dark-glass Top Studio Bar (zero backdrop blur readbacks)
            self.push_bordered_rect(
                layout.top_bar_bounds,
                [0.055, 0.062, 0.075, 0.90 * a],
                [0.18, 0.22, 0.27, 0.72 * a],
            );

            let pill_bg = [0.095, 0.11, 0.135, 0.94 * a];
            let pill_bd = [0.24, 0.29, 0.36, 0.85 * a];
            let txt_hi = [0.92, 0.95, 0.98, a];

            // 1. Preset Title / Realm Selector
            self.push_bordered_rect(layout.preset_selector_rect, pill_bg, pill_bd);
            let p_label = format!("[{}] {}", state.preset_realm.short_code(), state.preset_title);
            self.push_text(layout.preset_selector_rect, &p_label, txt_hi, false);

            // 2. Audio I/O Device Selector
            self.push_bordered_rect(layout.audio_io_rect, pill_bg, pill_bd);
            self.push_text(layout.audio_io_rect, &state.audio_device_label, txt_hi, false);

            // 3. SOURCE DIRECT (DRY) / DSP ACTIVE (Shift+B) Badge
            let (badge_bg, badge_bd, badge_txt, badge_fg) = if state.dsp_bypass {
                (
                    [0.19, 0.08, 0.05, 0.96 * a],
                    [1.0, 0.298, 0.149, 0.95 * a],
                    format!("{SOURCE_DIRECT_LABEL}"),
                    [1.0, 0.45, 0.30, a],
                )
            } else {
                (
                    [0.05, 0.16, 0.14, 0.96 * a],
                    [0.212, 0.961, 0.784, 0.95 * a],
                    "DSP ACTIVE (Shift+B)".into(),
                    [0.32, 0.98, 0.84, a],
                )
            };
            self.push_bordered_rect(layout.dsp_safety_badge_rect, badge_bg, badge_bd);
            self.push_text(layout.dsp_safety_badge_rect, &badge_txt, badge_fg, false);

            // 4. Unified 7-Mode #btnEqLine Optional EQ Overlay
            self.push_bordered_rect(layout.eq_overlay_btn_rect, pill_bg, pill_bd);
            self.push_text(layout.eq_overlay_btn_rect, state.eq_overlay.label(), txt_hi, false);

            // 5. Eco | Nominal | Ultra Quality Selector
            self.push_bordered_rect(layout.quality_selector_rect, pill_bg, pill_bd);
            let q_txt = match state.quality {
                QualityProfile::EcoLaptop => "[Eco] | Nom | Ult",
                QualityProfile::NominalDesktop => "Eco | [Nom] | Ult",
                QualityProfile::UltraStudio => "Eco | Nom | [Ult]",
            };
            self.push_text(layout.quality_selector_rect, q_txt, txt_hi, false);

            // 6. Reset Tripod (R)
            self.push_bordered_rect(layout.reset_tripod_rect, pill_bg, pill_bd);
            self.push_text(layout.reset_tripod_rect, "Reset (R)", txt_hi, false);

            // 7. FPS / ms / Draw Calls (tabular-nums)
            self.push_bordered_rect(layout.telemetry_readout_rect, pill_bg, pill_bd);
            let tel_txt = format!(
                "{:4.0} FPS / {:4.1} ms / {} DC",
                state.fps, state.frame_ms, state.draw_calls
            );
            self.push_text(layout.telemetry_readout_rect, &tel_txt, [0.58, 0.92, 0.84, a], true);
        }

        // Optional 7-Realm Visuals Atlas drawer
        if let Some(ar) = layout.atlas_drawer_rect {
            self.push_bordered_rect(ar, [0.045, 0.052, 0.064, 0.94], [0.22, 0.27, 0.34, 0.90]);
            self.push_text(UiRect::new(ar.x, ar.y + 4.0, ar.w, 26.0), "VISUALS ATLAS — 7 REALMS (V)", [0.92, 0.95, 0.98, 1.0], false);
            for (i, realm) in VisualRealm::ALL.iter().enumerate() {
                let selected = state.atlas_filter == Some(*realm);
                let fill = if selected {
                    [0.10, 0.28, 0.25, 0.96]
                } else {
                    [0.09, 0.11, 0.14, 0.92]
                };
                self.push_bordered_rect(layout.realm_tabs[i], fill, [0.28, 0.35, 0.44, 0.85]);
                self.push_text(layout.realm_tabs[i], realm.short_code(), [0.9, 0.95, 0.98, 1.0], false);
            }
        }

        // Optional Shift+A Preset & DSP Tuning Console
        if let Some(tr) = layout.tuning_drawer_rect {
            self.push_bordered_rect(tr, [0.045, 0.052, 0.064, 0.94], [0.22, 0.27, 0.34, 0.90]);
            self.push_text(UiRect::new(tr.x, tr.y + 4.0, tr.w, 26.0), "DSP & PRESET TUNING CONSOLE (Shift+A)", [0.92, 0.95, 0.98, 1.0], false);
            self.push_text(UiRect::new(tr.x, tr.y + 34.0, tr.w, 22.0), "Soundfield: BYPASS / HALL / OPERA / JAZZ / CHURCH", [0.70, 0.79, 0.86, 1.0], false);
            self.push_text(UiRect::new(tr.x, tr.y + 58.0, tr.w, 22.0), "DBFB Dynamic Bass + 10-Band ISO / 5-Band Parametric EQ", [0.70, 0.79, 0.86, 1.0], false);
            if !state.tuning_params.is_empty() {
                self.push_rect(UiRect::new(tr.x + 10.0, tr.y + 84.0, (tr.w - 20.0).max(0.0), 1.0), [0.24, 0.31, 0.40, 0.75]);
                self.push_text(UiRect::new(tr.x, tr.y + 86.0, tr.w, 18.0), "PRESET PARAMETERS", [0.36, 0.92, 0.82, 1.0], false);
                for (i, (label, val_txt, norm)) in state.tuning_params.iter().enumerate() {
                    let track = crate::layout::tuning_param_slider_rect(tr, i);
                    if track.bottom() > tr.bottom() - 8.0 {
                        break;
                    }
                    let lbl_rect = UiRect::new(tr.x, track.y - 20.0, tr.w * 0.60, 18.0);
                    let val_rect = UiRect::new(tr.x + tr.w * 0.60, track.y - 20.0, tr.w * 0.38, 18.0);
                    self.push_text(lbl_rect, label, [0.90, 0.94, 0.98, 1.0], false);
                    self.push_text(val_rect, val_txt, [0.46, 0.96, 0.84, 1.0], true);
                    self.push_bordered_rect(track, [0.08, 0.10, 0.13, 0.96], [0.28, 0.35, 0.44, 0.90]);
                    let fill_w = ((track.w - 4.0).max(0.0)) * norm.clamp(0.0, 1.0);
                    if fill_w > 1.0 {
                        self.push_rect(
                            UiRect::new(track.x + 2.0, track.y + 2.0, fill_w, (track.h - 4.0).max(0.0)),
                            [0.18, 0.82, 0.72, 0.95],
                        );
                    }
                    let knob_x = track.x + 2.0 + fill_w - 3.0;
                    self.push_rect(
                        UiRect::new(knob_x.clamp(track.x, track.right() - 6.0), track.y - 2.0, 6.0, track.h + 4.0),
                        [0.92, 0.98, 1.0, 1.0],
                    );
                }
            }
        }

        if self.indices.is_empty() {
            return;
        }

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
        pass.set_bind_group(0, &self.bind_group, &[]);
        pass.set_vertex_buffer(0, self.vert_buf.slice(..));
        pass.set_index_buffer(self.idx_buf.slice(..), wgpu::IndexFormat::Uint32);
        pass.draw_indexed(0..self.indices.len() as u32, 0, 0..1);
    }
}
