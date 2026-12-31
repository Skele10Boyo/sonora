use bytemuck::{Pod, Zeroable};

use crate::faceplates::silkscreen::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};

const NOTE_NAMES: [&str; 12] = [
    "C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B",
];

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct ScopeViewUniform {
    /// `[vp_w, vp_h, top_inset_px, all_cold_flag]`
    pub viewport: [f32; 4],
    /// `[x, y, w, h]` active `10 x 8 DIV` CRT aperture in physical pixels
    pub crt_rect: [f32; 4],
    /// `[x, y, w, h]` `1:1` native-DPI readout texture frame wrapping top margin + CRT + bottom margin
    pub deck_rect: [f32; 4],
    /// `[trace_mode_f, trig_locked_f, is_silent_f, unpitched_active_f]`
    pub state: [f32; 4],
    /// `[top_margin_h, bot_margin_h, trig_badge_x0, trig_badge_x1]`
    pub margins: [f32; 4],
}

impl Default for ScopeViewUniform {
    fn default() -> Self {
        let l = ScopeLayout::compute(1920, 1080, 0.0);
        Self {
            viewport: [1920.0, 1080.0, 0.0, 1.0],
            crt_rect: l.crt_rect,
            deck_rect: l.deck_rect,
            state: [0.0, 0.0, 1.0, 0.0],
            margins: [l.top_margin_h, l.bot_margin_h, l.trig_badge_x0, l.trig_badge_x1],
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct ScopeLayout {
    pub vp_w: u32,
    pub vp_h: u32,
    pub top_inset_px: f32,
    pub is_strip: bool,
    pub crt_rect: [f32; 4],
    pub deck_rect: [f32; 4],
    pub top_margin_h: f32,
    pub bot_margin_h: f32,
    pub trig_badge_x0: f32,
    pub trig_badge_x1: f32,
}

impl ScopeLayout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32) -> Self {
        let fw = vp_w.max(64) as f32;
        let fh = vp_h.max(64) as f32;
        let raw_top = if top_inset_px > 0.0 {
            top_inset_px.max(74.0)
        } else {
            0.0
        };
        let top = raw_top.clamp(0.0, fh * 0.28);
        let avail_h = (fh - top).max(64.0);
        let is_strip = avail_h < 500.0 && fw >= 900.0;

        let side_pad = if is_strip {
            (fw * 0.012).clamp(16.0, 48.0).floor()
        } else {
            (fw * 0.018).clamp(16.0, 56.0).floor()
        };
        let top_margin_h = if is_strip {
            (avail_h * 0.088).clamp(22.0, 34.0).floor()
        } else {
            (avail_h * 0.040).clamp(28.0, 52.0).floor()
        };
        let bot_margin_h = if is_strip {
            (avail_h * 0.092).clamp(24.0, 36.0).floor()
        } else {
            (avail_h * 0.042).clamp(30.0, 56.0).floor()
        };
        let outer_pad_y = if is_strip { 6.0 } else { (avail_h * 0.016).clamp(12.0, 26.0).floor() };
        let bezel_pad_x = 14.0;

        let max_crt_w = (fw - side_pad * 2.0 - bezel_pad_x * 2.0).max(80.0).floor();
        let max_crt_h = (avail_h - top_margin_h - bot_margin_h - outer_pad_y * 2.0)
            .max(64.0)
            .floor();

        let (crt_w, crt_h) = if is_strip {
            (max_crt_w, max_crt_h)
        } else {
            // Keep widescreen panoramic DPO7000 proportion (~1.25:1 .. 2.85:1) crisp across 1080p, Dual-Bay, and 5K.
            let w_cap = (max_crt_h * 2.85).floor();
            let h_cap = (max_crt_w / 1.25).floor();
            (max_crt_w.min(w_cap), max_crt_h.min(h_cap))
        };

        let crt_x = ((fw - crt_w) * 0.5).floor();
        let total_deck_h = top_margin_h + crt_h + bot_margin_h;
        let deck_y = (top + (avail_h - total_deck_h) * 0.5).floor().max(top);
        let crt_y = (deck_y + top_margin_h).floor();
        let deck_x = (crt_x - bezel_pad_x).floor().max(0.0);
        let deck_w = (crt_w + bezel_pad_x * 2.0).min(fw - deck_x).max(32.0).floor();
        let deck_h = total_deck_h.min(fh - deck_y).max(24.0).floor();

        let trig_badge_x0 = (deck_x + deck_w * 0.36).floor();
        let trig_badge_x1 = (deck_x + deck_w * 0.68).floor();

        Self {
            vp_w,
            vp_h,
            top_inset_px: top,
            is_strip,
            crt_rect: [crt_x, crt_y, crt_w, crt_h],
            deck_rect: [deck_x, deck_y, deck_w, deck_h],
            top_margin_h,
            bot_margin_h,
            trig_badge_x0,
            trig_badge_x1,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct DeckCacheKey {
    trace_mode: u8,
    timebase_mode: u8,
    all_cold: bool,
    trig_locked: bool,
    tb_pitch_locked: bool,
    span_x10: u32,
    sr_hz: u32,
    f0_centi_hz: u32,
    t0_usec: u32,
    crest_l_10: i32,
    crest_r_10: i32,
    delay_usec: i32,
}

/// GPU rendering resources for the direct single-draw HDR oscilloscope (`dc = 1, tris = 2`).
pub struct ScopeViewResources {
    pub pipeline: wgpu::RenderPipeline,
    pub uniform_buf: wgpu::Buffer,
    pub bind_group: wgpu::BindGroup,
    pub sampler: wgpu::Sampler,
    deck_tex: wgpu::Texture,
    deck_view: wgpu::TextureView,
    deck_w: u32,
    deck_h: u32,
    deck_pixels: Vec<u8>,
    deck_key: Option<DeckCacheKey>,
    pub last_layout: ScopeLayout,
    pub uniform_state: ScopeViewUniform,
}

impl ScopeViewResources {
    pub fn new(device: &wgpu::Device, phosphor_view: &wgpu::TextureView) -> Self {
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_scope_linear_sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_scope_view_u"),
            size: std::mem::size_of::<ScopeViewUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let init_layout = ScopeLayout::compute(1920, 1080, 0.0);
        let init_w = (init_layout.deck_rect[2].round() as u32).max(32);
        let init_h = (init_layout.deck_rect[3].round() as u32).max(24);
        let (deck_tex, deck_view) = create_deck_tex(device, init_w, init_h);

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
            label: Some("sonora_scope_view_bgl"),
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
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_scope_view_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/scope_view.wgsl").into()),
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_scope_view_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_scope_view_pipe"),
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

        let bind_group = Self::make_bind_group(device, &bgl, &uniform_buf, phosphor_view, &deck_view, &sampler);
        Self {
            pipeline,
            uniform_buf,
            bind_group,
            sampler,
            deck_tex,
            deck_view,
            deck_w: init_w,
            deck_h: init_h,
            deck_pixels: vec![0_u8; (init_w * init_h) as usize],
            deck_key: None,
            last_layout: init_layout,
            uniform_state: ScopeViewUniform::default(),
        }
    }

    fn make_bind_group(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        uniform_buf: &wgpu::Buffer,
        phosphor_view: &wgpu::TextureView,
        deck_view: &wgpu::TextureView,
        sampler: &wgpu::Sampler,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_scope_view_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(phosphor_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(deck_view) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::Sampler(sampler) },
            ],
        })
    }

    #[allow(clippy::too_many_arguments)]
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        phosphor_view: &wgpu::TextureView,
        vp_w: u32,
        vp_h: u32,
        top_inset_px: f32,
        trace_mode: u8,
        timebase_mode: u8,
        span_samples: f32,
        sample_rate_hz: f32,
        tb_pitch_locked: bool,
        all_cold: bool,
        trig_locked: bool,
        f0_hz: f32,
        period_samples: f32,
        crest_l_db: f32,
        crest_r_db: f32,
        lr_delay_samples: f32,
    ) -> i64 {
        let layout = ScopeLayout::compute(vp_w, vp_h, top_inset_px);
        self.last_layout = layout;

        let want_w = (layout.deck_rect[2].round() as u32).clamp(32, crate::quality::MAX_RENDER_WIDTH_PX);
        let want_h = (layout.deck_rect[3].round() as u32).clamp(24, crate::quality::MAX_RENDER_HEIGHT_PX);
        let mut delta = 0_i64;
        if self.deck_w != want_w || self.deck_h != want_h {
            let old_bytes = (self.deck_w as u64) * (self.deck_h as u64);
            let new_bytes = (want_w as u64) * (want_h as u64);
            let (tex, view) = create_deck_tex(device, want_w, want_h);
            self.deck_tex = tex;
            self.deck_view = view;
            self.deck_w = want_w;
            self.deck_h = want_h;
            self.deck_pixels.resize((want_w * want_h) as usize, 0);
            self.deck_pixels.fill(0);
            self.deck_key = None;
            delta = new_bytes as i64 - old_bytes as i64;
            let bgl = self.pipeline.get_bind_group_layout(0);
            self.bind_group = Self::make_bind_group(
                device,
                &bgl,
                &self.uniform_buf,
                phosphor_view,
                &self.deck_view,
                &self.sampler,
            );
        }

        let sr = sample_rate_hz.max(8_000.0);
        let key = DeckCacheKey {
            trace_mode,
            timebase_mode,
            all_cold,
            trig_locked: !all_cold && trig_locked,
            tb_pitch_locked: !all_cold && tb_pitch_locked,
            span_x10: (span_samples.max(0.0) * 10.0).round() as u32,
            sr_hz: sr.round() as u32,
            f0_centi_hz: if all_cold || !trig_locked { 0 } else { (f0_hz.max(0.0) * 100.0).round() as u32 },
            t0_usec: if all_cold || !trig_locked || period_samples <= 0.0 {
                0
            } else {
                ((period_samples / sr) * 1_000_000.0).round() as u32
            },
            crest_l_10: if all_cold { 0 } else { (crest_l_db * 10.0).round() as i32 },
            crest_r_10: if all_cold { 0 } else { (crest_r_db * 10.0).round() as i32 },
            delay_usec: if all_cold {
                0
            } else {
                ((lr_delay_samples / sr) * 1_000_000.0).round() as i32
            },
        };

        if self.deck_key != Some(key) {
            self.deck_key = Some(key);
            self.rasterize_and_upload_strips(queue, &layout, key);
        }

        let unpitched_active = !all_cold && !trig_locked;
        self.uniform_state = ScopeViewUniform {
            viewport: [vp_w as f32, vp_h as f32, layout.top_inset_px, if all_cold { 1.0 } else { 0.0 }],
            crt_rect: layout.crt_rect,
            deck_rect: layout.deck_rect,
            state: [
                trace_mode as f32,
                if !all_cold && trig_locked { 1.0 } else { 0.0 },
                if all_cold { 1.0 } else { 0.0 },
                if unpitched_active { 1.0 } else { 0.0 },
            ],
            margins: [
                layout.top_margin_h,
                layout.bot_margin_h,
                layout.trig_badge_x0,
                layout.trig_badge_x1,
            ],
        };
        delta
    }

    fn rasterize_and_upload_strips(&mut self, queue: &wgpu::Queue, l: &ScopeLayout, k: DeckCacheKey) {
        let w = self.deck_w as usize;
        let h = self.deck_h as usize;
        let top_rows = (l.top_margin_h.ceil() as usize + 2).min(h);
        let bot_rows = (l.bot_margin_h.ceil() as usize + 2).min(h);
        let bot_y0 = h.saturating_sub(bot_rows);

        self.deck_pixels[..top_rows * w].fill(0);
        self.deck_pixels[bot_y0 * w..].fill(0);

        let font = shared_sans_bold();
        let mut canvas = DeckSilkscreenCanvas::new(&mut self.deck_pixels, w, h, font);
        let dw = w as f32;
        let pad_x = 16.0_f32;
        let top_cy = (l.top_margin_h * 0.48).round();
        let bot_cy = (h as f32 - l.bot_margin_h * 0.48).round();
        let px_top = if l.is_strip { 11.0 } else { (l.top_margin_h * 0.36).clamp(11.0, 20.0).round() };
        let px_bot = if l.is_strip { 11.0 } else { (l.bot_margin_h * 0.36).clamp(11.0, 20.0).round() };

        // Top CRT margin: CH1/CH2 scale · trigger status badge · timebase
        let ch_str = match k.trace_mode {
            1 => "CH1 L 0.50 FS/DIV  ·  CH2 R 0.50 FS/DIV [SPLIT]",
            2 => "CH1 MID 0.50 FS/DIV  ·  CH2 SIDE 0.50 FS/DIV",
            3 => "CH1 L P31  ·  CH2 R P31 [2465B SPLIT]",
            _ => "CH1 L 0.50 FS/DIV  ·  CH2 R 0.50 FS/DIV",
        };
        canvas.draw_text(ch_str, pad_x, top_cy, px_top, 0.3, SilkAlign::Left, Some(dw * 0.35));

        let trig_str = if k.all_cold {
            "TRIG: AUTO-BLANK"
        } else if k.trig_locked {
            "TRIG: Ø+ NSDF LOCK"
        } else {
            "TRIG: FREE"
        };
        canvas.draw_centered(trig_str, dw * 0.52, top_cy, px_top, 0.5, Some(dw * 0.28));

        let mut tb_buf = [0_u8; 64];
        let tb_str = format_timebase(&mut tb_buf, k);
        canvas.draw_text(tb_str, dw - pad_x, top_cy, px_top, 0.3, SilkAlign::Right, Some(dw * 0.28));

        // Bottom CRT margin: f0 / note / cents / T0 · L/R crest · Haas Δt L/R
        let mut f0_buf = [0_u8; 96];
        let f0_str = format_pitch_readout(&mut f0_buf, k);
        canvas.draw_text(f0_str, pad_x, bot_cy, px_bot, 0.3, SilkAlign::Left, Some(dw * 0.44));

        let mut cr_buf = [0_u8; 64];
        let cr_str = format_crest_readout(&mut cr_buf, k);
        canvas.draw_centered(cr_str, dw * 0.62, bot_cy, px_bot, 0.3, Some(dw * 0.26));

        let mut dt_buf = [0_u8; 64];
        let dt_str = format_haas_readout(&mut dt_buf, k);
        canvas.draw_text(dt_str, dw - pad_x, bot_cy, px_bot, 0.3, SilkAlign::Right, Some(dw * 0.22));

        // Upload only the dirty top and bottom margin strips (sub-0.1 ms even at 5K).
        upload_strip(queue, &self.deck_tex, &self.deck_pixels, self.deck_w, 0, top_rows as u32);
        if bot_y0 >= top_rows {
            upload_strip(queue, &self.deck_tex, &self.deck_pixels, self.deck_w, bot_y0 as u32, bot_rows as u32);
        }
    }

    pub fn draw(&self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, target: &wgpu::TextureView) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&self.uniform_state));
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_scope_hdr_pass"),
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
        (self.deck_w as u64) * (self.deck_h as u64) + std::mem::size_of::<ScopeViewUniform>() as u64
    }
}

fn create_deck_tex(device: &wgpu::Device, w: u32, h: u32) -> (wgpu::Texture, wgpu::TextureView) {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("sonora_scope_deck_r8"),
        size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::R8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view)
}

fn upload_strip(queue: &wgpu::Queue, tex: &wgpu::Texture, pixels: &[u8], w: u32, y0: u32, rows: u32) {
    if rows == 0 {
        return;
    }
    let off = (y0 as usize) * (w as usize);
    let len = (rows as usize) * (w as usize);
    queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: tex,
            mip_level: 0,
            origin: wgpu::Origin3d { x: 0, y: y0, z: 0 },
            aspect: wgpu::TextureAspect::All,
        },
        &pixels[off..off + len],
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(w),
            rows_per_image: Some(rows),
        },
        wgpu::Extent3d { width: w, height: rows, depth_or_array_layers: 1 },
    );
}

fn format_timebase<'a>(buf: &'a mut [u8; 64], k: DeckCacheKey) -> &'a str {
    use std::io::Write;
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    if k.tb_pitch_locked {
        let cyc = match k.timebase_mode {
            0 => "1.0",
            2 => "4.0",
            _ => "2.0",
        };
        let _ = write!(cur, "TB: {cyc} CYC LOCK");
    } else {
        let ms_per_div = ((k.span_x10 as f32 / 10.0) / k.sr_hz.max(8_000) as f32) * 100.0;
        let _ = write!(cur, "TB: {ms_per_div:.2} ms/DIV");
    }
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("TB: 2.0 CYC")
}

fn format_pitch_readout<'a>(buf: &'a mut [u8; 96], k: DeckCacheKey) -> &'a str {
    use std::io::Write;
    if k.all_cold || !k.trig_locked || k.f0_centi_hz == 0 {
        return "f0: ---.-- Hz  ·  ---  ·  T0: --.--- ms";
    }
    let f0 = k.f0_centi_hz as f32 * 0.01;
    let midi_f = 69.0 + 12.0 * (f0 / 440.0).log2();
    let midi_r = midi_f.round() as i32;
    let note = NOTE_NAMES[midi_r.rem_euclid(12) as usize];
    let oct = midi_r.div_euclid(12) - 1;
    let cents = (midi_f - midi_r as f32) * 100.0;
    let t0_ms = k.t0_usec as f32 * 0.001;
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    let _ = write!(cur, "f0: {f0:6.2} Hz  ·  {note}{oct} {cents:+.1} ct  ·  T0: {t0_ms:.3} ms");
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("f0: ---.-- Hz")
}

fn format_crest_readout<'a>(buf: &'a mut [u8; 64], k: DeckCacheKey) -> &'a str {
    use std::io::Write;
    if k.all_cold {
        return "CREST L/R: --.- / --.- dB";
    }
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    let cl = k.crest_l_10 as f32 * 0.1;
    let cr = k.crest_r_10 as f32 * 0.1;
    let _ = write!(cur, "CREST L/R: {cl:.1} / {cr:.1} dB");
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("CREST L/R: --.- / --.- dB")
}

fn format_haas_readout<'a>(buf: &'a mut [u8; 64], k: DeckCacheKey) -> &'a str {
    use std::io::Write;
    if k.all_cold {
        return "Δt L/R: --.-- ms";
    }
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    let dt_ms = k.delay_usec as f32 * 0.001;
    let _ = write!(cur, "Δt L/R: {dt_ms:+.2} ms");
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("Δt L/R: +0.00 ms")
}
