use bytemuck::{Pod, Zeroable};
use sonora_core::{FaceplateFamily, FaceplateFinish, PresentationMode};

/// Pixel-snapped orthographic 2D layout computed for a given viewport and presentation mode.
#[derive(Clone, Copy, Debug)]
pub struct Faceplate2dLayout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub fp_rect: [f32; 4],   // [x, y, w, h]
    pub ap_rect: [f32; 4],   // [x, y, w, h]
    pub knobs: [[f32; 4]; 4], // [cx, cy, r, _]
    pub buttons: [[f32; 4]; 4], // [x0, y0, x1, y1]
}

impl Faceplate2dLayout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let canvas_h = (h - inset).max(160.0);

        if mode == PresentationMode::BareSpectrum {
            return Self {
                vp_w: w,
                vp_h: h,
                top_inset_px: 0.0,
                is_faceplate_2d: false,
                fp_rect: [0.0, 0.0, w, h],
                ap_rect: [0.0, 0.0, w, h],
                knobs: [[0.0; 4]; 4],
                buttons: [[0.0; 4]; 4],
            };
        }

        // Dominant orthographic FrontFaceplate2D framing:
        // Aperture MUST be >= 74% of viewport width and >= 62% of faceplate height.
        let pad_x = (w * 0.030).clamp(12.0, 56.0).round();
        let fp_w = (w - 2.0 * pad_x).max(280.0).round();
        let max_fp_h = (canvas_h - 32.0).max(160.0);
        let fp_h = (max_fp_h.min(fp_w * 0.50)).max((canvas_h * 0.72).min(max_fp_h)).round();
        let fp_x = ((w - fp_w) * 0.5).floor();
        let fp_y = (inset + (canvas_h - fp_h) * 0.5).floor();

        let header_h = (fp_h * 0.068).clamp(24.0, 48.0).round();
        let deck_h = (fp_h * 0.205).clamp(72.0, 148.0).round();
        let side_m = (fp_w * 0.045).clamp(16.0, 76.0).round();
        let ap_w = (fp_w - 2.0 * side_m).max((w * 0.76).min(fp_w - 24.0)).round();
        let ap_h = (fp_h - header_h - deck_h).max((fp_h * 0.64).min(fp_h - 60.0)).round();
        let ap_x = (fp_x + (fp_w - ap_w) * 0.5).floor();
        let ap_y = (fp_y + header_h).floor();

        let deck_cy = (ap_y + ap_h + (fp_y + fp_h - (ap_y + ap_h)) * 0.50).round();
        let knob_r = (deck_h * 0.24).clamp(14.0, 30.0).round();

        // 4 rotary knobs on the left/center deck: [Param0, Param1, Param2, Gain]
        let knob_start_x = ap_x + knob_r * 2.2;
        let knob_span = (ap_w * 0.48).max(knob_r * 10.0).min(ap_w * 0.62);
        let mut knobs = [[0.0_f32; 4]; 4];
        for (i, k) in knobs.iter_mut().enumerate() {
            let cx = (knob_start_x + (i as f32 / 3.0) * knob_span).round();
            *k = [cx, deck_cy - 4.0, knob_r, 0.5];
        }

        // 4 tactile buttons on the right deck: [BARE, DBFB, DRY, RESET]
        let btn_area_x0 = (ap_x + ap_w * 0.66).round();
        let btn_area_w = (ap_x + ap_w - btn_area_x0).max(160.0);
        let gap = 10.0;
        let bw = ((btn_area_w - gap) * 0.5).floor().max(64.0);
        let bh = (deck_h * 0.28).clamp(22.0, 32.0).round();
        let row0_y = (deck_cy - bh - 5.0).round();
        let row1_y = (deck_cy + 5.0).round();
        let buttons = [
            [btn_area_x0, row0_y, btn_area_x0 + bw, row0_y + bh],
            [btn_area_x0 + bw + gap, row0_y, btn_area_x0 + 2.0 * bw + gap, row0_y + bh],
            [btn_area_x0, row1_y, btn_area_x0 + bw, row1_y + bh],
            [btn_area_x0 + bw + gap, row1_y, btn_area_x0 + 2.0 * bw + gap, row1_y + bh],
        ];

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            fp_rect: [fp_x, fp_y, fp_w, fp_h],
            ap_rect: [ap_x, ap_y, ap_w, ap_h],
            knobs,
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.ap_rect[2].round() as u32).max(320),
            (self.ap_rect[3].round() as u32).max(200),
        )
    }

    pub fn hit_test_knob(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        for (i, k) in self.knobs.iter().enumerate() {
            let dx = px - k[0];
            let dy = py - k[1];
            let hit_r = k[2] + 10.0;
            if dx * dx + dy * dy <= hit_r * hit_r {
                return Some(i);
            }
        }
        None
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        for (i, b) in self.buttons.iter().enumerate() {
            if px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3] {
                return Some(i);
            }
        }
        None
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct Faceplate2dUniform {
    pub canvas_and_mode: [f32; 4],
    pub fp_rect: [f32; 4],
    pub ap_rect: [f32; 4],
    pub style: [f32; 4],
    pub knobs: [[f32; 4]; 4],
    pub buttons: [[f32; 4]; 4],
    pub btn_states: [f32; 4],
    pub accent: [f32; 4],
    pub header_label_rect: [f32; 4],
    pub knob_label_rects: [[f32; 4]; 4],
    pub btn_label_rects: [[f32; 4]; 4],
}

pub const SILK_W: u32 = 2048;
pub const SILK_H: u32 = 512;
pub const SILK_SLOT_H: u32 = 56;
pub const SILK_SLOTS: usize = 9;

#[derive(Clone, Debug, PartialEq, Eq)]
struct SilkCacheKey {
    header: String,
    knobs: [String; 4],
    btns: [String; 4],
    header_px_tenths: u32,
}

fn load_silkscreen_font() -> Option<fontdue::Font> {
    let candidates = [
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
        "C:\\Windows\\Fonts\\segoeuib.ttf",
        "C:\\Windows\\Fonts\\segoeui.ttf",
        "C:\\Windows\\Fonts\\arialbd.ttf",
        "C:\\Windows\\Fonts\\arial.ttf",
    ];
    for p in candidates {
        if let Ok(bytes) = std::fs::read(p) {
            if let Ok(f) = fontdue::Font::from_bytes(bytes, fontdue::FontSettings::default()) {
                return Some(f);
            }
        }
    }
    None
}

fn rasterize_silk_slot(
    pixels: &mut [u8],
    slot: usize,
    text: &str,
    font: Option<&fontdue::Font>,
    px_size: f32,
    tracking_px: f32,
) -> (f32, f32) {
    let y_base_slot = slot * SILK_SLOT_H as usize;
    let w_stride = SILK_W as usize;
    for row in 0..SILK_SLOT_H as usize {
        let off = (y_base_slot + row) * w_stride;
        pixels[off..off + w_stride].fill(0);
    }

    let up = text.to_ascii_uppercase();
    if let Some(f) = font {
        let (ascent, descent) = f
            .horizontal_line_metrics(px_size)
            .map(|m| (m.ascent.ceil(), m.descent.floor()))
            .unwrap_or(((px_size * 0.80).ceil(), -(px_size * 0.18).ceil()));
        let slot_h = (ascent - descent).ceil().clamp(10.0, (SILK_SLOT_H - 2) as f32);
        let pad_top = ((SILK_SLOT_H as f32 - slot_h) * 0.5).floor().max(0.0);
        let baseline_y = pad_top + ascent;

        let mut pen_x = 1.0_f32;
        let max_x = (SILK_W - 2) as f32;
        for ch in up.chars() {
            let (metrics, bitmap) = f.rasterize(ch, px_size);
            let gx0 = (pen_x + metrics.xmin as f32).round() as i32;
            let gy0 = (baseline_y - metrics.ymin as f32 - metrics.height as f32).round() as i32;
            if gx0 + metrics.width as i32 > SILK_W as i32 - 1 {
                break;
            }
            for by in 0..metrics.height {
                let dst_y = gy0 + by as i32;
                if dst_y < 0 || dst_y >= SILK_SLOT_H as i32 {
                    continue;
                }
                let row_off = (y_base_slot + dst_y as usize) * w_stride;
                for bx in 0..metrics.width {
                    let dst_x = gx0 + bx as i32;
                    if dst_x < 0 || dst_x >= SILK_W as i32 {
                        continue;
                    }
                    let cov = bitmap[by * metrics.width + bx];
                    let idx = row_off + dst_x as usize;
                    if cov > pixels[idx] {
                        pixels[idx] = cov;
                    }
                }
            }
            pen_x += metrics.advance_width + tracking_px;
            if pen_x >= max_x {
                break;
            }
        }
        let text_w = (pen_x - tracking_px).ceil().clamp(1.0, SILK_W as f32);
        (text_w, SILK_SLOT_H as f32)
    } else {
        // Minimal anti-aliased horizontal block fallback when no system TTF is installed.
        let ch_w = (px_size * 0.58).round().max(6.0) as usize;
        let ch_h = (px_size * 0.80).round().max(8.0) as usize;
        let y0 = (SILK_SLOT_H as usize).saturating_sub(ch_h) / 2;
        let mut pen_x = 1usize;
        for ch in up.chars() {
            if pen_x + ch_w + 1 >= w_stride {
                break;
            }
            if ch != ' ' {
                for ry in 0..ch_h {
                    let row_off = (y_base_slot + y0 + ry) * w_stride;
                    for rx in 0..ch_w {
                        let edge = rx == 0 || rx + 1 == ch_w || ry == 0 || ry + 1 == ch_h || ry == ch_h / 2;
                        if edge {
                            pixels[row_off + pen_x + rx] = 220;
                        }
                    }
                }
            }
            pen_x += ch_w + 2;
        }
        (pen_x.clamp(1, w_stride) as f32, SILK_SLOT_H as f32)
    }
}

pub fn family_to_id(f: FaceplateFamily) -> f32 {
    match f {
        FaceplateFamily::HiFiRack => 0.0,
        FaceplateFamily::Car1Din => 1.0,
        FaceplateFamily::MasteringBridge => 2.0,
        FaceplateFamily::ExposedPcb => 3.0,
    }
}

pub fn finish_to_id(f: FaceplateFinish) -> f32 {
    match f {
        FaceplateFinish::DarkAnodizedTitanium => 0.0,
        FaceplateFinish::BrushedSilverAluminum => 1.0,
        FaceplateFinish::ChampagneGold => 2.0,
        FaceplateFinish::MatteObsidianBlack => 3.0,
    }
}

/// GPU compositor drawing either `BareSpectrum` (edge-to-edge native-DPI 2D) or
/// `FrontFaceplate2D` (head-on orthographic SDF front elevation + 1:1 display aperture +
/// crisp 1:1 TrueType `LiberationSans` silkscreen atlas) directly into the HDR scene texture.
pub struct Faceplate2dCompositor {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    fallback_tex: wgpu::Texture,
    fallback_view: wgpu::TextureView,
    silk_font: Option<fontdue::Font>,
    silk_tex: wgpu::Texture,
    silk_view: wgpu::TextureView,
    silk_pixels: Vec<u8>,
    silk_dims: [(f32, f32); SILK_SLOTS],
    silk_cache_key: Option<SilkCacheKey>,
    sanctuary_bgl: wgpu::BindGroupLayout,
    sanctuary_pipe: wgpu::ComputePipeline,
    sanctuary_uniform: wgpu::Buffer,
    sanctuary_tex: Option<(wgpu::Texture, wgpu::TextureView, wgpu::BindGroup, u32, u32)>,
    pub sanctuary_vram_bytes: u64,
}

impl Faceplate2dCompositor {
    pub fn new(device: &wgpu::Device, audio_group0: &crate::audio_gpu::AudioGroup0Resources) -> Self {
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_faceplate_2d_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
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

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_2d_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("shaders/faceplate_2d.wgsl").into()),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_faceplate_2d_layout"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_faceplate_2d_pipeline"),
            layout: Some(&layout),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Rgba16Float,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });

        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_faceplate_2d_uniform"),
            size: std::mem::size_of::<Faceplate2dUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_faceplate_2d_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let fallback_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_faceplate_2d_fallback"),
            size: wgpu::Extent3d {
                width: 4,
                height: 4,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let fallback_view = fallback_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let sanctuary_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_sanctuary_2d_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::COMPUTE,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
            ],
        });
        let s_src = format!(
            "{}\n{}",
            crate::audio_gpu::GROUP0_WGSL_HEADER,
            include_str!("shaders/sanctuary_2d.wgsl")
        );
        let s_mod = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sanctuary_2d_wgsl"),
            source: wgpu::ShaderSource::Wgsl(s_src.into()),
        });
        let s_layout = audio_group0.create_preset_pipeline_layout(device, &[&sanctuary_bgl]);
        let sanctuary_pipe = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_sanctuary_2d_pipe"),
            layout: Some(&s_layout),
            module: &s_mod,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        let sanctuary_uniform = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_sanctuary_2d_uniform"),
            size: 16,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let silk_font = load_silkscreen_font();
        let silk_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_faceplate_2d_silk_atlas"),
            size: wgpu::Extent3d {
                width: SILK_W,
                height: SILK_H,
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
        let silk_view = silk_tex.create_view(&wgpu::TextureViewDescriptor::default());
        let silk_pixels = vec![0u8; (SILK_W * SILK_H) as usize];

        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            fallback_tex,
            fallback_view,
            silk_font,
            silk_tex,
            silk_view,
            silk_pixels,
            silk_dims: [(1.0, SILK_SLOT_H as f32); SILK_SLOTS],
            silk_cache_key: None,
            sanctuary_bgl,
            sanctuary_pipe,
            sanctuary_uniform,
            sanctuary_tex: None,
            sanctuary_vram_bytes: 0,
        }
    }

    /// Re-rasterizes the 9-slot `LiberationSans` `R8Unorm` silkscreen atlas only when text or
    /// header pixel size changes (`0` allocations and `0` GPU uploads on steady-state frames).
    pub fn prepare_silkscreen(
        &mut self,
        queue: &wgpu::Queue,
        header: &str,
        knobs: [&str; 4],
        btns: [&str; 4],
        header_px: f32,
    ) -> [(f32, f32); SILK_SLOTS] {
        let clamped_hdr_px = header_px.clamp(13.0, 44.0).round();
        let hdr_tenths = (clamped_hdr_px * 10.0).round() as u32;
        let unchanged = self.silk_cache_key.as_ref().is_some_and(|k| {
            k.header_px_tenths == hdr_tenths
                && k.header == header
                && k.knobs[0] == knobs[0]
                && k.knobs[1] == knobs[1]
                && k.knobs[2] == knobs[2]
                && k.knobs[3] == knobs[3]
                && k.btns[0] == btns[0]
                && k.btns[1] == btns[1]
                && k.btns[2] == btns[2]
                && k.btns[3] == btns[3]
        });
        if unchanged {
            return self.silk_dims;
        }

        let font = self.silk_font.as_ref();
        let scale = (clamped_hdr_px / 16.0).clamp(1.0, 2.5);
        self.silk_dims[0] = rasterize_silk_slot(&mut self.silk_pixels, 0, header, font, clamped_hdr_px, (1.2 * scale).round());
        for i in 0..4 {
            self.silk_dims[1 + i] = rasterize_silk_slot(&mut self.silk_pixels, 1 + i, knobs[i], font, (11.5 * scale).round(), (0.7 * scale).max(0.7));
            self.silk_dims[5 + i] = rasterize_silk_slot(&mut self.silk_pixels, 5 + i, btns[i], font, (11.0 * scale).round(), (0.7 * scale).max(0.7));
        }
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.silk_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &self.silk_pixels,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(SILK_W),
                rows_per_image: Some(SILK_H),
            },
            wgpu::Extent3d {
                width: SILK_W,
                height: SILK_H,
                depth_or_array_layers: 1,
            },
        );
        self.silk_cache_key = Some(SilkCacheKey {
            header: header.to_string(),
            knobs: [
                knobs[0].to_string(),
                knobs[1].to_string(),
                knobs[2].to_string(),
                knobs[3].to_string(),
            ],
            btns: [
                btns[0].to_string(),
                btns[1].to_string(),
                btns[2].to_string(),
                btns[3].to_string(),
            ],
            header_px_tenths: hdr_tenths,
        });
        self.silk_dims
    }

    pub fn fallback_view(&self) -> &wgpu::TextureView {
        let _ = &self.fallback_tex;
        &self.fallback_view
    }

    pub fn static_vram_bytes(&self) -> u64 {
        (std::mem::size_of::<Faceplate2dUniform>() as u64)
            + (4 * 4 * 8)
            + 16
            + (SILK_W as u64 * SILK_H as u64)
    }

    pub fn release_sanctuary_target(&mut self) -> i64 {
        if self.sanctuary_tex.take().is_some() {
            let old = self.sanctuary_vram_bytes as i64;
            self.sanctuary_vram_bytes = 0;
            -old
        } else {
            0
        }
    }

    pub fn ensure_and_dispatch_sanctuary_2d(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        enc: &mut wgpu::CommandEncoder,
        audio_group0: &crate::audio_gpu::AudioGroup0Resources,
        width: u32,
        height: u32,
        exposure_ev: f32,
        warmth_01: f32,
        scatter: f32,
    ) -> i64 {
        let w = width.max(320);
        let h = height.max(200);
        let mut delta = 0i64;
        let needs_new = match self.sanctuary_tex.as_ref() {
            Some((_, _, _, tw, th)) => *tw != w || *th != h,
            None => true,
        };
        if needs_new {
            let old = self.sanctuary_vram_bytes as i64;
            let tex = device.create_texture(&wgpu::TextureDescriptor {
                label: Some("sonora_sanctuary_2d_tex"),
                size: wgpu::Extent3d {
                    width: w,
                    height: h,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba16Float,
                usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
                view_formats: &[],
                texture_binding_view_dimension: None,
            });
            let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
            let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
                label: Some("sonora_sanctuary_2d_bg"),
                layout: &self.sanctuary_bgl,
                entries: &[
                    wgpu::BindGroupEntry {
                        binding: 0,
                        resource: wgpu::BindingResource::TextureView(&view),
                    },
                    wgpu::BindGroupEntry {
                        binding: 1,
                        resource: self.sanctuary_uniform.as_entire_binding(),
                    },
                ],
            });
            let new_bytes = (w as u64) * (h as u64) * 8;
            self.sanctuary_vram_bytes = new_bytes;
            delta = new_bytes as i64 - old;
            self.sanctuary_tex = Some((tex, view, bg, w, h));
        }
        let u = [exposure_ev, warmth_01, scatter, 0.0_f32];
        queue.write_buffer(&self.sanctuary_uniform, 0, bytemuck::cast_slice(&u));
        if let Some((_, _, bg, tw, th)) = self.sanctuary_tex.as_ref() {
            let mut pass = enc.begin_compute_pass(&wgpu::ComputePassDescriptor {
                label: Some("sonora_sanctuary_2d_pass"),
                timestamp_writes: None,
            });
            pass.set_pipeline(&self.sanctuary_pipe);
            pass.set_bind_group(0, &audio_group0.bind_group, &[]);
            pass.set_bind_group(1, bg, &[]);
            pass.dispatch_workgroups(tw.div_ceil(16), th.div_ceil(16), 1);
        }
        delta
    }

    pub fn sanctuary_view(&self) -> Option<&wgpu::TextureView> {
        self.sanctuary_tex.as_ref().map(|(_, v, _, _, _)| v)
    }

    pub fn draw(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        enc: &mut wgpu::CommandEncoder,
        hdr_target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        uniform: &Faceplate2dUniform,
    ) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(uniform));
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_faceplate_2d_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(display_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&self.silk_view),
                },
            ],
        });
        let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_faceplate_2d_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: hdr_target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color {
                        r: 0.0018,
                        g: 0.0022,
                        b: 0.0032,
                        a: 1.0,
                    }),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &bg, &[]);
        pass.draw(0..3, 0..1);
    }
}
