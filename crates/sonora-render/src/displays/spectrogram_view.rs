use bytemuck::{Pod, Zeroable};

use crate::faceplates::silkscreen::{shared_sans_bold, DeckSilkscreenBuffer, DeckSilkscreenCanvas, SilkAlign};

pub const SPEC_DYN_STRIP_W: u32 = 768;
pub const SPEC_DYN_STRIP_H: u32 = 32;
pub const SPEC_DYN_STRIP_BYTES: u64 = (SPEC_DYN_STRIP_W * SPEC_DYN_STRIP_H) as u64;

pub const SPEC_PALETTE_NAMES: [&str; 4] = [
    "MAGMA HDR",
    "AMBER PHOSPHOR",
    "MONOCHROME ICE",
    "M/S STEREO DIFF",
];

const NOTE_NAMES: [&str; 12] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const ISO_GRATICULE_LABELS: &[(f32, &str)] = &[
    (20.0, "20"),
    (31.5, "31.5"),
    (63.0, "63"),
    (125.0, "125"),
    (250.0, "250"),
    (500.0, "500"),
    (1000.0, "1k"),
    (2000.0, "2k"),
    (4000.0, "4k"),
    (8000.0, "8k"),
    (16_000.0, "16k"),
    (20_000.0, "20k"),
];

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SpectrogramViewUniform {
    pub viewport: [f32; 4],    // [vp_w, vp_h, top_inset_px, all_cold_flag]
    pub wf_rect: [f32; 4],     // [x, y, w, h]
    pub rta_rect: [f32; 4],    // [x, y, w, h]
    pub footer_rect: [f32; 4], // [x, y, w, h]
    pub dyn_strip: [f32; 4],   // [x, y, w, h]
    pub params: [f32; 4],      // [head_pos_f, history_cols_f, palette_mode_f, floor_db]
    pub flags: [f32; 4],       // [peak_hold_on_f, ridge_sharpening, time_window_sec, is_silent_f]
    pub metrics: [f32; 4],     // [peak_freq_norm, centroid_freq_norm, crest_norm, ms_width]
}

impl Default for SpectrogramViewUniform {
    fn default() -> Self {
        Self {
            viewport: [1920.0, 1080.0, 0.0, 1.0],
            wf_rect: [96.0, 84.0, 1440.0, 860.0],
            rta_rect: [1548.0, 84.0, 320.0, 860.0],
            footer_rect: [96.0, 968.0, 1772.0, 64.0],
            dyn_strip: [640.0, 42.0, 768.0, 32.0],
            params: [0.0, 1024.0, 0.0, -96.0],
            flags: [1.0, 1.0, 4.0, 1.0],
            metrics: [0.0; 4],
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct SpectrogramLayout {
    pub vp_w: u32,
    pub vp_h: u32,
    pub top_inset_px: f32,
    pub is_strip: bool,
    pub header_rect: [f32; 4],
    pub wf_rect: [f32; 4],
    pub rta_rect: [f32; 4],
    pub footer_rect: [f32; 4],
    pub dyn_strip: [f32; 4],
}

impl SpectrogramLayout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32) -> Self {
        let fw = vp_w.max(64) as f32;
        let fh = vp_h.max(64) as f32;
        let top = top_inset_px.clamp(0.0, fh * 0.28);
        let avail_h = (fh - top).max(64.0);
        let is_strip = avail_h < 520.0;

        let pad_x = (fw * 0.018).clamp(16.0, 56.0).floor();
        let freq_gutter = if fw < 720.0 { 38.0 } else { (fw * 0.025).clamp(44.0, 64.0).floor() };
        let header_h = if is_strip {
            (avail_h * 0.11).clamp(24.0, 40.0).floor()
        } else {
            (avail_h * 0.048).clamp(32.0, 58.0).floor()
        };
        let footer_h = if is_strip {
            (avail_h * 0.12).clamp(22.0, 44.0).floor()
        } else {
            (avail_h * 0.062).clamp(38.0, 74.0).floor()
        };
        let time_axis_h = if is_strip { 14.0 } else { 22.0 };
        let bottom_pad = if is_strip { 10.0 } else { (avail_h * 0.020).clamp(14.0, 28.0).floor() };

        let x0 = (pad_x + freq_gutter).floor();
        let total_w = (fw - x0 - pad_x).max(80.0).floor();
        let seam_gap = if is_strip { 8.0 } else { 14.0 };
        let rta_w = (total_w * 0.175).clamp(72.0, 460.0).floor();
        let wf_w = (total_w - rta_w - seam_gap).max(64.0).floor();
        let wf_y = (top + header_h + 6.0).floor();
        let wf_h = (avail_h - header_h - footer_h - time_axis_h - bottom_pad - 12.0)
            .max(48.0)
            .floor();

        let footer_y = (wf_y + wf_h + time_axis_h).floor();
        let dyn_w = (total_w * 0.54).clamp(160.0, SPEC_DYN_STRIP_W as f32).floor();
        let dyn_h = (header_h * 0.72).clamp(16.0, SPEC_DYN_STRIP_H as f32).floor();
        let dyn_x = (x0 + total_w - dyn_w).floor();
        let dyn_y = (top + (header_h - dyn_h) * 0.5).floor();

        Self {
            vp_w,
            vp_h,
            top_inset_px: top,
            is_strip,
            header_rect: [x0, top, total_w, header_h],
            wf_rect: [x0, wf_y, wf_w, wf_h],
            rta_rect: [x0 + wf_w + seam_gap, wf_y, rta_w, wf_h],
            footer_rect: [x0, footer_y, total_w, footer_h],
            dyn_strip: [dyn_x, dyn_y, dyn_w, dyn_h],
        }
    }

    pub fn silkscreen_key(&self, palette_mode: u8, floor_db: f32, time_window_sec: f32) -> u64 {
        let mut h = 0xcbf2_9ce4_8422_2325_u64;
        for v in [
            self.vp_w,
            self.vp_h,
            self.top_inset_px.round() as u32,
            self.wf_rect[0].round() as u32,
            self.wf_rect[2].round() as u32,
            palette_mode as u32,
            (floor_db.round() as i32 + 200) as u32,
            (time_window_sec * 10.0).round() as u32,
        ] {
            h ^= v as u64;
            h = h.wrapping_mul(0x100_0000_01b3);
        }
        h
    }
}

pub fn draw_spectrogram_silkscreen(
    canvas: &mut DeckSilkscreenCanvas<'_>,
    l: &SpectrogramLayout,
    palette_mode: u8,
    floor_db: f32,
    time_window_sec: f32,
) {
    let [hx, hy, hw, hh] = l.header_rect;
    let [wx, wy, ww, wh] = l.wf_rect;
    let [rx, _ry, rw, _rh] = l.rta_rect;
    let [fx, fy, fw, fh] = l.footer_rect;

    let title_px = if l.is_strip { 12.5 } else { (hh * 0.34).clamp(11.0, 20.0).round() };
    let tick_px = if l.is_strip { 9.5 } else { (wh * 0.015).clamp(9.5, 14.0).round() };

    let pal_name = SPEC_PALETTE_NAMES[(palette_mode as usize).min(3)];
    canvas.draw_text(
        "REASSIGNED SPECTROGRAM",
        hx,
        hy + hh * 0.50,
        title_px,
        0.9,
        SilkAlign::Left,
        Some(hw * 0.44),
    );
    if !l.is_strip && hw > 900.0 {
        canvas.draw_text(
            pal_name,
            hx + (hw * 0.25).clamp(240.0, 380.0),
            hy + hh * 0.52,
            (title_px * 0.68).max(9.5),
            0.7,
            SilkAlign::Left,
            Some(hw * 0.20),
        );
    }

    // ISO frequency axis ticks along left gutter of waterfall
    let log_span = 1000.0_f32.ln();
    for &(hz, lbl) in ISO_GRATICULE_LABELS {
        if l.is_strip && (hz == 31.5 || hz == 125.0 || hz == 500.0 || hz == 2000.0 || hz == 8000.0) {
            continue;
        }
        let u = ((hz / 20.0).ln() / log_span).clamp(0.0, 1.0);
        let gy = (wy + (1.0 - u) * wh).floor();
        canvas.draw_text(lbl, wx - 8.0, gy, tick_px, 0.2, SilkAlign::Right, None);
    }

    // Time offset labels beneath waterfall
    let t_y = (wy + wh + if l.is_strip { 8.0 } else { 12.0 }).floor();
    let mut tbuf = [0_u8; 24];
    let t_full = format_time_tick(&mut tbuf, time_window_sec);
    canvas.draw_text(t_full, wx, t_y, tick_px * 0.92, 0.2, SilkAlign::Left, None);
    let mut tbuf2 = [0_u8; 24];
    let t_half = format_time_tick(&mut tbuf2, time_window_sec * 0.5);
    canvas.draw_centered(t_half, wx + ww * 0.5, t_y, tick_px * 0.92, 0.2, None);
    canvas.draw_text("NOW", wx + ww, t_y, tick_px * 0.92, 0.4, SilkAlign::Right, None);

    // Right-edge RTA dBFS scale
    let mut dbuf = [0_u8; 16];
    let floor_lbl = format_db_tick(&mut dbuf, floor_db.round() as i32);
    canvas.draw_text(floor_lbl, rx, t_y, tick_px * 0.90, 0.2, SilkAlign::Left, None);
    canvas.draw_centered("RTA + HOLD", rx + rw * 0.5, t_y, tick_px * 0.85, 0.4, Some(rw * 0.65));
    canvas.draw_text("0 dB", rx + rw, t_y, tick_px * 0.90, 0.2, SilkAlign::Right, None);

    // Footer metrology bar legends
    if fh >= 20.0 {
        let lbl_y = (fy + fh * 0.20).floor();
        let f_px = (fh * 0.20).clamp(8.5, 11.5).round();
        let cb_x0 = (fx + fw * 0.03).floor();
        let cb_w = (fw * 0.34).floor();
        canvas.draw_text(
            if palette_mode == 3 { "MID  ·  CENTER  ·  SIDE" } else { "DYNAMIC RANGE (dBFS)" },
            cb_x0,
            lbl_y,
            f_px,
            0.6,
            SilkAlign::Left,
            Some(cb_w),
        );
        let cr_x0 = (fx + fw * 0.45).floor();
        canvas.draw_text("SPECTRAL CREST", cr_x0, lbl_y, f_px, 0.6, SilkAlign::Left, Some(fw * 0.22));
        let ms_x0 = (fx + fw * 0.75).floor();
        canvas.draw_text("M/S SPECTRAL WIDTH", ms_x0, lbl_y, f_px, 0.6, SilkAlign::Left, Some(fw * 0.22));
        if !l.is_strip {
            let bot_y = (fy + fh * 0.80).floor();
            canvas.draw_text(floor_lbl, cb_x0, bot_y, f_px * 0.90, 0.2, SilkAlign::Left, None);
            canvas.draw_text("0 dBFS", cb_x0 + cb_w, bot_y, f_px * 0.90, 0.2, SilkAlign::Right, None);
            canvas.draw_text("0 dB", cr_x0, bot_y, f_px * 0.90, 0.2, SilkAlign::Left, None);
            canvas.draw_text("48 dB", cr_x0 + (fw * 0.22).floor(), bot_y, f_px * 0.90, 0.2, SilkAlign::Right, None);
            canvas.draw_text("MONO", ms_x0, bot_y, f_px * 0.90, 0.2, SilkAlign::Left, None);
            canvas.draw_text("WIDE", ms_x0 + (fw * 0.22).floor(), bot_y, f_px * 0.90, 0.2, SilkAlign::Right, None);
        }
    }
}

/// GPU rendering resources for the direct HDR mastering spectrogram console (`dc = 1, tris = 2`).
pub struct SpectrogramViewResources {
    pub pipeline: wgpu::RenderPipeline,
    pub uniform_buf: wgpu::Buffer,
    pub bind_group: wgpu::BindGroup,
    pub sampler: wgpu::Sampler,
    pub silk: DeckSilkscreenBuffer,
    pub dyn_strip_tex: wgpu::Texture,
    pub dyn_strip_view: wgpu::TextureView,
    dyn_strip_pixels: Vec<u8>,
    dyn_strip_key: Option<(bool, i32, i32, i32, i32, u8)>,
    pub last_layout: SpectrogramLayout,
    pub uniform_state: SpectrogramViewUniform,
}

impl SpectrogramViewResources {
    pub fn new(
        device: &wgpu::Device,
        history_view: &wgpu::TextureView,
        trace_view: &wgpu::TextureView,
    ) -> Self {
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_spectrogram_linear_sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_spectrogram_view_u"),
            size: std::mem::size_of::<SpectrogramViewUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let silk = DeckSilkscreenBuffer::new(device, "sonora_spectrogram_silk_r8");
        let dyn_strip_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_spectrogram_dyn_strip_r8"),
            size: wgpu::Extent3d {
                width: SPEC_DYN_STRIP_W,
                height: SPEC_DYN_STRIP_H,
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
        let dyn_strip_view = dyn_strip_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let tex_entry = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_spectrogram_view_bgl"),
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
                tex_entry(1),
                tex_entry(2),
                tex_entry(3),
                tex_entry(4),
                wgpu::BindGroupLayoutEntry {
                    binding: 5,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_spectrogram_view_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/spectrogram_view.wgsl").into()),
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_spectrogram_view_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_spectrogram_view_pipe"),
            layout: Some(&pl),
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

        let bind_group = Self::make_bind_group(
            device,
            &bgl,
            &uniform_buf,
            history_view,
            trace_view,
            silk.view(),
            &dyn_strip_view,
            &sampler,
        );

        Self {
            pipeline,
            uniform_buf,
            bind_group,
            sampler,
            silk,
            dyn_strip_tex,
            dyn_strip_view,
            dyn_strip_pixels: vec![0_u8; SPEC_DYN_STRIP_BYTES as usize],
            dyn_strip_key: None,
            last_layout: SpectrogramLayout::compute(1920, 1080, 0.0),
            uniform_state: SpectrogramViewUniform::default(),
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn make_bind_group(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        uniform_buf: &wgpu::Buffer,
        history_view: &wgpu::TextureView,
        trace_view: &wgpu::TextureView,
        silk_view: &wgpu::TextureView,
        dyn_strip_view: &wgpu::TextureView,
        sampler: &wgpu::Sampler,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_spectrogram_view_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(history_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(trace_view) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(silk_view) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(dyn_strip_view) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::Sampler(sampler) },
            ],
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        history_view: &wgpu::TextureView,
        trace_view: &wgpu::TextureView,
        vp_w: u32,
        vp_h: u32,
        top_inset_px: f32,
        palette_mode: u8,
        floor_db: f32,
        time_window_sec: f32,
        all_cold: bool,
        peak_hz: f32,
        centroid_hz: f32,
        crest_db: f32,
        ms_width: f32,
    ) -> i64 {
        let layout = SpectrogramLayout::compute(vp_w, vp_h, top_inset_px);
        self.last_layout = layout;
        let skey = layout.silkscreen_key(palette_mode, floor_db, time_window_sec);
        let old_silk_bytes = self.silk.vram_bytes();
        let delta = self.silk.ensure_size(
            device,
            queue,
            true,
            vp_w as f32,
            vp_h as f32,
            skey,
            |canvas| draw_spectrogram_silkscreen(canvas, &layout, palette_mode, floor_db, time_window_sec),
        );
        if delta != 0 || self.silk.vram_bytes() != old_silk_bytes {
            let bgl = self.pipeline.get_bind_group_layout(0);
            self.bind_group = Self::make_bind_group(
                device,
                &bgl,
                &self.uniform_buf,
                history_view,
                trace_view,
                self.silk.view(),
                &self.dyn_strip_view,
                &self.sampler,
            );
        }

        let pk_i = if all_cold { 0 } else { peak_hz.round() as i32 };
        let ct_i = if all_cold { 0 } else { centroid_hz.round() as i32 };
        let cr_10 = if all_cold { 0 } else { (crest_db.clamp(0.0, 60.0) * 10.0).round() as i32 };
        let width_pct = if all_cold { 0 } else { (ms_width.clamp(0.0, 1.0) * 100.0).round() as i32 };
        let dkey = (all_cold, pk_i, ct_i, cr_10, width_pct, palette_mode);
        if self.dyn_strip_key != Some(dkey) {
            self.dyn_strip_key = Some(dkey);
            self.dyn_strip_pixels.fill(0);
            let mut buf = [0_u8; 96];
            let text = format_readout_line(&mut buf, all_cold, pk_i, ct_i, cr_10, width_pct);
            let font = shared_sans_bold();
            let mut canvas = DeckSilkscreenCanvas::new(
                &mut self.dyn_strip_pixels,
                SPEC_DYN_STRIP_W as usize,
                SPEC_DYN_STRIP_H as usize,
                font,
            );
            canvas.draw_text(
                text,
                SPEC_DYN_STRIP_W as f32 - 4.0,
                SPEC_DYN_STRIP_H as f32 * 0.5,
                15.0,
                0.4,
                SilkAlign::Right,
                Some(SPEC_DYN_STRIP_W as f32 - 8.0),
            );
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.dyn_strip_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &self.dyn_strip_pixels,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(SPEC_DYN_STRIP_W),
                    rows_per_image: Some(SPEC_DYN_STRIP_H),
                },
                wgpu::Extent3d {
                    width: SPEC_DYN_STRIP_W,
                    height: SPEC_DYN_STRIP_H,
                    depth_or_array_layers: 1,
                },
            );
        }
        delta
    }

    pub fn draw(&self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, target: &wgpu::TextureView) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&self.uniform_state));
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_spectrogram_hdr_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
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
        pass.draw(0..6, 0..1);
    }

    pub fn vram_bytes(&self) -> u64 {
        self.silk.vram_bytes()
            + SPEC_DYN_STRIP_BYTES
            + std::mem::size_of::<SpectrogramViewUniform>() as u64
    }
}

fn format_time_tick<'a>(buf: &'a mut [u8; 24], sec: f32) -> &'a str {
    use std::io::Write;
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    let _ = write!(cur, "-{sec:.1}s");
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("-4.0s")
}

fn format_db_tick<'a>(buf: &'a mut [u8; 16], db_i: i32) -> &'a str {
    use std::io::Write;
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    let _ = write!(cur, "{db_i} dB");
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("-96 dB")
}

fn format_readout_line<'a>(
    buf: &'a mut [u8; 96],
    all_cold: bool,
    pk_hz: i32,
    ct_hz: i32,
    cr_10: i32,
    width_pct: i32,
) -> &'a str {
    use std::io::Write;
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    if all_cold || pk_hz <= 0 {
        let _ = write!(cur, "PEAK --- Hz (---)  ·  CENTROID --- Hz  ·  CREST 0.0 dB  ·  M/S 0%");
    } else {
        let midi = (69.0 + 12.0 * (pk_hz as f32 / 440.0).log2()).round() as i32;
        let note = NOTE_NAMES[midi.rem_euclid(12) as usize];
        let oct = midi.div_euclid(12) - 1;
        let _ = write!(
            cur,
            "PEAK {pk_hz} Hz ({note}{oct})  ·  CENTROID {ct_hz} Hz  ·  CREST {}.{} dB  ·  M/S {width_pct}%",
            cr_10 / 10,
            cr_10 % 10,
        );
    }
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("PEAK --- Hz")
}
