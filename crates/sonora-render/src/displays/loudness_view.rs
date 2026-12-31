use bytemuck::{Pod, Zeroable};

use crate::displays::loudness_compute::LOUDNESS_STANDARDS;
use crate::faceplates::silkscreen::{shared_sans_bold, DeckSilkscreenBuffer, DeckSilkscreenCanvas, SilkAlign};

pub const LOUD_DECK_STD_W: u32 = 512;
pub const LOUD_DECK_STD_H: u32 = 768;

pub const LOUD_PALETTE_NAMES: [&str; 4] = [
    "MASTERING EMERALD",
    "BROADCAST ICE",
    "AMBER PHOSPHOR",
    "MONOCHROME STUDIO",
];

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct LoudnessViewUniform {
    pub viewport: [f32; 4],    // [vp_w, vp_h, top_inset_px, all_cold_flag]
    pub tp_rect: [f32; 4],     // [x, y, w, h]
    pub lu_rect: [f32; 4],     // [x, y, w, h]
    pub dist_rect: [f32; 4],   // [x, y, w, h]
    pub bar_rect: [f32; 4],    // [x, y, w, h]
    pub deck_rect: [f32; 4],   // [x, y, w, h]
    pub params: [f32; 4],      // [head_pos_f, history_cols_f, palette_mode_f, relative_scale_f]
    pub target_cfg: [f32; 4],  // [tgt_lufs, ceil_dbtp, history_window_sec, is_silent_f]
    pub alerts: [f32; 4],      // [isp_warn_01, isp_clip_01, lra_lu, plr_lu]
}

impl Default for LoudnessViewUniform {
    fn default() -> Self {
        Self {
            viewport: [1920.0, 1080.0, 0.0, 1.0],
            tp_rect: [84.0, 84.0, 1140.0, 210.0],
            lu_rect: [84.0, 306.0, 1140.0, 700.0],
            dist_rect: [1236.0, 306.0, 96.0, 700.0],
            bar_rect: [1346.0, 84.0, 220.0, 922.0],
            deck_rect: [1580.0, 84.0, 310.0, 922.0],
            params: [0.0, 1024.0, 0.0, 0.0],
            target_cfg: [-14.0, -1.0, 30.0, 1.0],
            alerts: [0.0; 4],
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct LoudnessLayout {
    pub vp_w: u32,
    pub vp_h: u32,
    pub top_inset_px: f32,
    pub is_strip: bool,
    pub is_portrait: bool,
    pub header_rect: [f32; 4],
    pub tp_rect: [f32; 4],
    pub lu_rect: [f32; 4],
    pub dist_rect: [f32; 4],
    pub bar_rect: [f32; 4],
    pub deck_rect: [f32; 4],
}

impl LoudnessLayout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32) -> Self {
        let fw = vp_w.max(64) as f32;
        let fh = vp_h.max(64) as f32;
        let top = top_inset_px.clamp(0.0, fh * 0.28);
        let avail_h = (fh - top).max(64.0);
        let is_strip = avail_h < 500.0 && fw >= 900.0;
        let is_portrait = fw < 720.0 && !is_strip;

        let pad_x = (fw * 0.015).clamp(12.0, 48.0).floor();
        let gutter = if is_portrait { 34.0 } else { (fw * 0.020).clamp(44.0, 62.0).floor() };
        let header_h = if is_strip {
            (avail_h * 0.11).clamp(22.0, 36.0).floor()
        } else {
            (avail_h * 0.046).clamp(30.0, 56.0).floor()
        };
        let gap = if is_strip { 8.0 } else { 12.0 };
        let time_axis_h = if is_strip { 14.0 } else { 24.0 };
        let bottom_pad = if is_strip { 8.0 } else { (avail_h * 0.018).clamp(12.0, 24.0).floor() };

        let x0 = (pad_x + gutter).floor();
        let total_w = (fw - x0 - pad_x).max(80.0).floor();
        let body_y = (top + header_h + 6.0).floor();

        if is_strip {
            let deck_h = (avail_h * 0.20).clamp(58.0, 92.0).floor();
            let body_h = (avail_h - header_h - deck_h - time_axis_h - bottom_pad - 12.0).max(64.0).floor();
            let dist_w = (total_w * 0.045).clamp(48.0, 180.0).floor();
            let bar_w = (total_w * 0.095).clamp(110.0, 340.0).floor();
            let timeline_w = (total_w - dist_w - bar_w - gap * 2.0).max(160.0).floor();
            let tp_h = (body_h * 0.26).clamp(32.0, 86.0).floor();
            let lu_h = (body_h - tp_h - gap).max(32.0).floor();
            let lu_y = body_y + tp_h + gap;
            let deck_y = lu_y + lu_h + time_axis_h;
            return Self {
                vp_w,
                vp_h,
                top_inset_px: top,
                is_strip,
                is_portrait,
                header_rect: [x0, top, total_w, header_h],
                tp_rect: [x0, body_y, timeline_w, tp_h],
                lu_rect: [x0, lu_y, timeline_w, lu_h],
                dist_rect: [x0 + timeline_w + gap, lu_y, dist_w, lu_h],
                bar_rect: [x0 + timeline_w + gap + dist_w + gap, body_y, bar_w, body_h],
                deck_rect: [x0, deck_y, total_w, deck_h],
            };
        }

        if is_portrait {
            let deck_h = (avail_h * 0.22).clamp(110.0, 190.0).floor();
            let body_h = (avail_h - header_h - deck_h - time_axis_h - bottom_pad - 14.0).max(120.0).floor();
            let bar_w = (total_w * 0.28).clamp(80.0, 150.0).floor();
            let dist_w = (total_w * 0.09).clamp(24.0, 46.0).floor();
            let timeline_w = (total_w - dist_w - bar_w - gap * 2.0).max(80.0).floor();
            let tp_h = (body_h * 0.24).clamp(44.0, 140.0).floor();
            let lu_h = (body_h - tp_h - gap).max(60.0).floor();
            let lu_y = body_y + tp_h + gap;
            return Self {
                vp_w,
                vp_h,
                top_inset_px: top,
                is_strip,
                is_portrait,
                header_rect: [x0, top, total_w, header_h],
                tp_rect: [x0, body_y, timeline_w, tp_h],
                lu_rect: [x0, lu_y, timeline_w, lu_h],
                dist_rect: [x0 + timeline_w + gap, lu_y, dist_w, lu_h],
                bar_rect: [x0 + timeline_w + gap + dist_w + gap, body_y, bar_w, body_h],
                deck_rect: [x0, lu_y + lu_h + time_axis_h, total_w, deck_h],
            };
        }

        let body_h = (avail_h - header_h - time_axis_h - bottom_pad - 8.0).max(120.0).floor();
        let deck_w = (total_w * 0.19).clamp(210.0, 680.0).floor();
        let bar_w = (total_w * 0.125).clamp(132.0, 420.0).floor();
        let dist_w = (total_w * 0.055).clamp(56.0, 210.0).floor();
        let timeline_w = (total_w - dist_w - bar_w - deck_w - gap * 3.0).max(160.0).floor();
        let tp_h = (body_h * 0.24).clamp(80.0, 290.0).floor();
        let lu_h = (body_h - tp_h - gap).max(80.0).floor();
        let lu_y = body_y + tp_h + gap;
        let dist_x = x0 + timeline_w + gap;
        let bar_x = dist_x + dist_w + gap;
        let deck_x = bar_x + bar_w + gap;

        Self {
            vp_w,
            vp_h,
            top_inset_px: top,
            is_strip,
            is_portrait,
            header_rect: [x0, top, total_w, header_h],
            tp_rect: [x0, body_y, timeline_w, tp_h],
            lu_rect: [x0, lu_y, timeline_w, lu_h],
            dist_rect: [dist_x, lu_y, dist_w, lu_h],
            bar_rect: [bar_x, body_y, bar_w, body_h],
            deck_rect: [deck_x, body_y, deck_w, body_h],
        }
    }

    pub fn silkscreen_key(&self, palette_mode: u8, target_idx: u8, rel_scale: bool, win_sec: f32) -> u64 {
        let mut h = 0xcbf2_9ce4_8422_2325_u64;
        for v in [
            self.vp_w,
            self.vp_h,
            self.top_inset_px.round() as u32,
            self.lu_rect[2].round() as u32,
            palette_mode as u32,
            target_idx as u32,
            if rel_scale { 1 } else { 0 },
            (win_sec * 10.0).round() as u32,
        ] {
            h ^= v as u64;
            h = h.wrapping_mul(0x100_0000_01b3);
        }
        h
    }
}

pub fn draw_loudness_silkscreen(
    canvas: &mut DeckSilkscreenCanvas<'_>,
    l: &LoudnessLayout,
    palette_mode: u8,
    target_idx: u8,
    rel_scale: bool,
    win_sec: f32,
) {
    let std = LOUDNESS_STANDARDS[(target_idx as usize).min(3)];
    let [hx, hy, hw, hh] = l.header_rect;
    let [tx, ty, _tw, th] = l.tp_rect;
    let [lx, ly, lw, lh] = l.lu_rect;
    let [dx, _dy, dw, _dh] = l.dist_rect;
    let [bx, by, bw, bh] = l.bar_rect;

    let title_px = if l.is_strip { 12.0 } else { (hh * 0.36).clamp(11.0, 22.0).round() };
    let tick_px = if l.is_strip { 9.0 } else { (lh * 0.017).clamp(9.0, 14.0).round() };

    canvas.draw_text("BS.1770-4 LOUDNESS & 4X TRUE-PEAK", hx, hy + hh * 0.50, title_px, 0.8, SilkAlign::Left, Some(hw * 0.55));
    if hw > 640.0 {
        let mut tbuf = [0_u8; 64];
        let badge = format_std_badge(&mut tbuf, std.label, std.ceiling_dbtp, LOUD_PALETTE_NAMES[(palette_mode as usize).min(3)]);
        canvas.draw_text(badge, hx + hw, hy + hh * 0.50, (title_px * 0.68).max(9.0), 0.5, SilkAlign::Right, Some(hw * 0.42));
    }

    // Upper True-Peak dBTP scale ticks
    for db in [0, -6, -12, -18] {
        let v = ((db as f32 + 24.0) / 28.0).clamp(0.0, 1.0);
        let gy = (ty + (1.0 - v) * th).floor();
        let mut dbuf = [0_u8; 16];
        canvas.draw_text(format_signed_int(&mut dbuf, db, ""), tx - 7.0, gy, tick_px * 0.9, 0.2, SilkAlign::Right, None);
    }
    canvas.draw_text("dBTP", tx + 8.0, ty + 11.0, tick_px * 0.85, 0.4, SilkAlign::Left, None);

    // Lower LUFS / LU scale ticks
    let (lo, hi) = if rel_scale { (std.target_lufs - 36.0, std.target_lufs + 15.0) } else { (-60.0, 3.0) };
    let span = (hi - lo).max(1.0);
    let mut g = (lo / 6.0).ceil() * 6.0;
    while g <= hi {
        if !l.is_strip || ((g as i32) % 12 == 0) {
            let v = ((g - lo) / span).clamp(0.0, 1.0);
            let gy = (ly + (1.0 - v) * lh).floor();
            let disp = if rel_scale { (g - std.target_lufs).round() as i32 } else { g.round() as i32 };
            let mut lbuf = [0_u8; 16];
            canvas.draw_text(format_signed_int(&mut lbuf, disp, ""), lx - 7.0, gy, tick_px * 0.9, 0.2, SilkAlign::Right, None);
        }
        g += 6.0;
    }
    canvas.draw_text(if rel_scale { "LU REL" } else { "LUFS" }, lx + 8.0, ly + 11.0, tick_px * 0.85, 0.4, SilkAlign::Left, None);

    // Timeline bottom axis ticks
    let axis_y = (ly + lh + if l.is_strip { 7.0 } else { 12.0 }).floor();
    let mut wbuf1 = [0_u8; 24];
    let mut wbuf2 = [0_u8; 24];
    canvas.draw_text(format_sec_tick(&mut wbuf1, win_sec), lx, axis_y, tick_px * 0.9, 0.2, SilkAlign::Left, None);
    canvas.draw_centered(format_sec_tick(&mut wbuf2, win_sec * 0.5), lx + lw * 0.5, axis_y, tick_px * 0.9, 0.2, None);
    canvas.draw_text("NOW", lx + lw, axis_y, tick_px * 0.9, 0.4, SilkAlign::Right, None);
    canvas.draw_centered("DIST", dx + dw * 0.5, axis_y, tick_px * 0.85, 0.3, Some(dw));

    // Bargraph labels beneath M / S / TP L / TP R
    let pad_x = (bw * 0.08).max(8.0);
    let inner_w = (bw - pad_x * 2.0).max(24.0);
    let gap = (inner_w * 0.075).max(4.0);
    let col_w = (inner_w - gap * 3.0) * 0.25;
    let lbl_y = (by + bh - (bh * 0.03).clamp(8.0, 15.0)).floor();
    for (idx, lbl) in ["M", "S", "TP L", "TP R"].iter().enumerate() {
        let cx = bx + pad_x + (idx as f32) * (col_w + gap) + col_w * 0.5;
        canvas.draw_centered(lbl, cx, lbl_y, (tick_px * 0.92).max(8.5), 0.3, Some(col_w + 4.0));
    }
    if !l.is_strip {
        canvas.draw_centered("ISP", bx + pad_x + (col_w + gap) * 2.5 + col_w * 0.5 - gap * 0.5, by + 11.0, 8.5, 0.5, None);
    }
}

/// GPU rendering resources for the direct single-draw HDR loudness console (`dc = 1, tris = 2`).
pub struct LoudnessViewResources {
    pub pipeline: wgpu::RenderPipeline,
    pub uniform_buf: wgpu::Buffer,
    pub bind_group: wgpu::BindGroup,
    pub sampler: wgpu::Sampler,
    pub silk: DeckSilkscreenBuffer,
    deck_tex: wgpu::Texture,
    deck_view: wgpu::TextureView,
    deck_w: u32,
    deck_h: u32,
    deck_pixels: Vec<u8>,
    deck_key: Option<(bool, bool, i32, i32, i32, i32, i32, i32, i32, u32, bool, bool)>,
    pub last_layout: LoudnessLayout,
    pub uniform_state: LoudnessViewUniform,
}

impl LoudnessViewResources {
    pub fn new(device: &wgpu::Device, history_view: &wgpu::TextureView, dist_view: &wgpu::TextureView) -> Self {
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_loudness_linear_sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_loudness_view_u"),
            size: std::mem::size_of::<LoudnessViewUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let silk = DeckSilkscreenBuffer::new(device, "sonora_loudness_silk_r8");
        let (deck_tex, deck_view) = create_deck_tex(device, LOUD_DECK_STD_W, LOUD_DECK_STD_H);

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
            label: Some("sonora_loudness_view_bgl"),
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
            label: Some("sonora_loudness_view_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/loudness_view.wgsl").into()),
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_loudness_view_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_loudness_view_pipe"),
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
            dist_view,
            silk.view(),
            &deck_view,
            &sampler,
        );

        Self {
            pipeline,
            uniform_buf,
            bind_group,
            sampler,
            silk,
            deck_tex,
            deck_view,
            deck_w: LOUD_DECK_STD_W,
            deck_h: LOUD_DECK_STD_H,
            deck_pixels: vec![0_u8; (LOUD_DECK_STD_W * LOUD_DECK_STD_H) as usize],
            deck_key: None,
            last_layout: LoudnessLayout::compute(1920, 1080, 0.0),
            uniform_state: LoudnessViewUniform::default(),
        }
    }

    #[allow(clippy::too_many_arguments)]
    fn make_bind_group(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        uniform_buf: &wgpu::Buffer,
        history_view: &wgpu::TextureView,
        dist_view: &wgpu::TextureView,
        silk_view: &wgpu::TextureView,
        deck_view: &wgpu::TextureView,
        sampler: &wgpu::Sampler,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_loudness_view_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(history_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(dist_view) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(silk_view) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::TextureView(deck_view) },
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
        dist_view: &wgpu::TextureView,
        vp_w: u32,
        vp_h: u32,
        top_inset_px: f32,
        palette_mode: u8,
        target_idx: u8,
        _target_lufs: f32,
        _ceiling_dbtp: f32,
        win_sec: f32,
        rel_scale: bool,
        all_cold: bool,
        integrated_lufs: f32,
        short_term_lufs: f32,
        momentary_lufs: f32,
        lra_lu: f32,
        tp_l_dbtp: f32,
        tp_r_dbtp: f32,
        plr_lu: f32,
        isp_warn: bool,
        isp_clip: bool,
        isp_over_count: u32,
    ) -> i64 {
        let layout = LoudnessLayout::compute(vp_w, vp_h, top_inset_px);
        self.last_layout = layout;
        let skey = layout.silkscreen_key(palette_mode, target_idx, rel_scale, win_sec);
        let old_silk_bytes = self.silk.vram_bytes();
        let mut delta = self.silk.ensure_size(
            device,
            queue,
            true,
            vp_w as f32,
            vp_h as f32,
            skey,
            |canvas| draw_loudness_silkscreen(canvas, &layout, palette_mode, target_idx, rel_scale, win_sec),
        );

        let horizontal_deck = layout.is_strip || layout.is_portrait;
        let want_w = (layout.deck_rect[2].round() as u32).clamp(32, crate::quality::MAX_RENDER_WIDTH_PX);
        let want_h = (layout.deck_rect[3].round() as u32).clamp(16, crate::quality::MAX_RENDER_HEIGHT_PX);
        let mut deck_rebuilt = false;
        if self.deck_w != want_w || self.deck_h != want_h {
            let old_bytes = (self.deck_w as u64) * (self.deck_h as u64);
            let new_bytes = (want_w as u64) * (want_h as u64);
            let (tex, view) = create_deck_tex(device, want_w, want_h);
            self.deck_tex = tex;
            self.deck_view = view;
            self.deck_w = want_w;
            self.deck_h = want_h;
            self.deck_pixels.resize((want_w * want_h) as usize, 0);
            self.deck_key = None;
            delta += new_bytes as i64 - old_bytes as i64;
            deck_rebuilt = true;
        }

        if delta != 0 || deck_rebuilt || self.silk.vram_bytes() != old_silk_bytes {
            let bgl = self.pipeline.get_bind_group_layout(0);
            self.bind_group = Self::make_bind_group(
                device,
                &bgl,
                &self.uniform_buf,
                history_view,
                dist_view,
                self.silk.view(),
                &self.deck_view,
                &self.sampler,
            );
        }

        let to_10 = |v: f32| (v.clamp(-120.0, 60.0) * 10.0).round() as i32;
        let dkey = (
            all_cold,
            horizontal_deck,
            to_10(integrated_lufs),
            to_10(short_term_lufs),
            to_10(momentary_lufs),
            to_10(lra_lu),
            to_10(tp_l_dbtp),
            to_10(tp_r_dbtp),
            to_10(plr_lu),
            isp_over_count,
            isp_warn,
            isp_clip,
        );
        if self.deck_key != Some(dkey) {
            self.deck_key = Some(dkey);
            self.rasterize_deck(dkey);
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.deck_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &self.deck_pixels,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(self.deck_w),
                    rows_per_image: Some(self.deck_h),
                },
                wgpu::Extent3d {
                    width: self.deck_w,
                    height: self.deck_h,
                    depth_or_array_layers: 1,
                },
            );
        }
        delta
    }

    fn rasterize_deck(&mut self, k: (bool, bool, i32, i32, i32, i32, i32, i32, i32, u32, bool, bool)) {
        let (all_cold, horizontal, i_10, s_10, m_10, lra_10, tpl_10, tpr_10, plr_10, isp_cnt, isp_warn, isp_clip) = k;
        self.deck_pixels.fill(0);
        let font = shared_sans_bold();
        let mut canvas = DeckSilkscreenCanvas::new(&mut self.deck_pixels, self.deck_w as usize, self.deck_h as usize, font);

        let mut b0 = [0_u8; 64];
        let mut b1 = [0_u8; 64];
        let mut b2 = [0_u8; 64];
        let mut b3 = [0_u8; 64];
        let mut b4 = [0_u8; 64];
        let mut b5 = [0_u8; 64];

        let s_i = if all_cold { "--.- LUFS" } else { format_tenths(&mut b0, i_10, " LUFS", true) };
        let s_s = if all_cold { "--.- LUFS" } else { format_tenths(&mut b1, s_10, " LUFS", true) };
        let s_m = if all_cold { "--.- LUFS" } else { format_tenths(&mut b2, m_10, " LUFS", true) };
        let s_lra = if all_cold { "--.- LU" } else { format_tenths(&mut b3, lra_10, " LU", false) };
        let s_tp = if all_cold {
            "--.- / --.- dBTP"
        } else {
            format_tp_pair(&mut b4, tpl_10, tpr_10, isp_cnt, isp_warn, isp_clip)
        };
        let s_plr = if all_cold { "--.- LU" } else { format_tenths(&mut b5, plr_10, " LU", false) };

        let labels = ["INTEGRATED", "SHORT-TERM", "MOMENTARY", "LRA", "TRUE PEAK L/R", "PLR"];
        let values = [s_i, s_s, s_m, s_lra, s_tp, s_plr];

        if horizontal {
            let dh = self.deck_h as f32;
            let cell_w = self.deck_w as f32 / 6.0;
            let lbl_px = (dh * 0.17).clamp(9.0, 15.0).round();
            let val_px = (dh * 0.30).clamp(11.0, 26.0).round();
            let tp_px = (val_px * 0.76).max(9.0).round();
            for idx in 0..6 {
                let cx = (idx as f32 + 0.5) * cell_w;
                canvas.draw_centered(labels[idx], cx, (dh * 0.28).round(), lbl_px, 0.5, Some((cell_w - 8.0).max(16.0)));
                canvas.draw_centered(
                    values[idx],
                    cx,
                    (dh * 0.68).round(),
                    if idx == 4 { tp_px } else { val_px },
                    0.3,
                    Some((cell_w - 6.0).max(16.0)),
                );
            }
        } else {
            let dw = self.deck_w as f32;
            let row_h = self.deck_h as f32 / 6.0;
            let pad_x = (dw * 0.06).clamp(12.0, 26.0).round();
            let max_w = (dw - pad_x * 2.0).max(32.0);
            let lbl_px = (row_h * 0.115).min(dw * 0.045).clamp(10.0, 20.0).round();
            let val_px = (row_h * 0.27).min(dw * 0.112).clamp(16.0, 48.0).round();
            let tp_px = (val_px * 0.70).max(12.0).round();
            for idx in 0..6 {
                let y_top = idx as f32 * row_h;
                canvas.draw_text(labels[idx], pad_x, (y_top + row_h * 0.28).round(), lbl_px, 0.6, SilkAlign::Left, Some(max_w));
                canvas.draw_text(
                    values[idx],
                    pad_x,
                    (y_top + row_h * 0.67).round(),
                    if idx == 4 { tp_px } else { val_px },
                    0.3,
                    SilkAlign::Left,
                    Some(max_w),
                );
            }
        }
    }

    pub fn draw(&self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, target: &wgpu::TextureView) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&self.uniform_state));
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_loudness_hdr_pass"),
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
            + (self.deck_w as u64) * (self.deck_h as u64)
            + std::mem::size_of::<LoudnessViewUniform>() as u64
    }
}

fn create_deck_tex(device: &wgpu::Device, w: u32, h: u32) -> (wgpu::Texture, wgpu::TextureView) {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("sonora_loudness_deck_r8"),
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

fn format_std_badge<'a>(buf: &'a mut [u8; 64], lbl: &str, ceil: f32, pal: &str) -> &'a str {
    use std::io::Write;
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    let _ = write!(cur, "{lbl}  ·  {ceil:.1} dBTP  ·  {pal}");
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("STREAMING -14")
}

fn format_signed_int<'a>(buf: &'a mut [u8; 16], v: i32, suffix: &str) -> &'a str {
    use std::io::Write;
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    if v > 0 {
        let _ = write!(cur, "+{v}{suffix}");
    } else {
        let _ = write!(cur, "{v}{suffix}");
    }
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("0")
}

fn format_sec_tick<'a>(buf: &'a mut [u8; 24], sec: f32) -> &'a str {
    use std::io::Write;
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    let _ = write!(cur, "-{sec:.0}s");
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("-30s")
}

fn format_tenths<'a>(buf: &'a mut [u8; 64], v10: i32, unit: &str, show_plus: bool) -> &'a str {
    use std::io::Write;
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    let abs = v10.abs();
    let sign = if v10 < 0 { "-" } else if show_plus && v10 > 0 { "+" } else { "" };
    let _ = write!(cur, "{sign}{}.{}{unit}", abs / 10, abs % 10);
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("--.-")
}

fn format_tp_pair<'a>(
    buf: &'a mut [u8; 64],
    l10: i32,
    r10: i32,
    isp_cnt: u32,
    isp_warn: bool,
    isp_clip: bool,
) -> &'a str {
    use std::io::Write;
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    let ls = if l10 < 0 { "-" } else if l10 > 0 { "+" } else { "" };
    let rs = if r10 < 0 { "-" } else if r10 > 0 { "+" } else { "" };
    let la = l10.abs();
    let ra = r10.abs();
    if isp_clip || isp_cnt > 0 {
        let _ = write!(cur, "{ls}{}.{} / {rs}{}.{} ISP:{isp_cnt}", la / 10, la % 10, ra / 10, ra % 10);
    } else if isp_warn {
        let _ = write!(cur, "{ls}{}.{} / {rs}{}.{} WARN", la / 10, la % 10, ra / 10, ra % 10);
    } else {
        let _ = write!(cur, "{ls}{}.{} / {rs}{}.{} dBTP", la / 10, la % 10, ra / 10, ra % 10);
    }
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("--.-")
}
