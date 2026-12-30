use std::sync::OnceLock;

/// Candidate system sans-bold font paths for crisp physical-pixel deck silkscreens.
pub const SANS_BOLD_FONT_PATHS: &[&str] = &[
    "C:\\Windows\\Fonts\\seguisb.ttf",
    "C:\\Windows\\Fonts\\segoeuib.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
    "C:\\Windows\\Fonts\\arialbd.ttf",
    "C:\\Windows\\Fonts\\arial.ttf",
];

/// Loads and caches the shared sans-bold `fontdue::Font` once per process.
pub fn shared_sans_bold() -> Option<&'static fontdue::Font> {
    static FONT: OnceLock<Option<fontdue::Font>> = OnceLock::new();
    FONT.get_or_init(|| {
        for p in SANS_BOLD_FONT_PATHS {
            if let Ok(bytes) = std::fs::read(p) {
                if let Ok(f) = fontdue::Font::from_bytes(bytes, fontdue::FontSettings::default()) {
                    return Some(f);
                }
            }
        }
        None
    })
    .as_ref()
}

/// Snaps `[x, y, w, h]` to exact integer physical pixels while preserving positive dimensions.
#[inline]
pub fn snap_rect_px(rect: [f32; 4]) -> [f32; 4] {
    [
        rect[0].round(),
        rect[1].round(),
        rect[2].round().max(1.0),
        rect[3].round().max(1.0),
    ]
}

/// Fits `(ref_w, ref_h)` inside `(max_w, max_h)` preserving aspect ratio and returning
/// `(scale, snapped_w, snapped_h)`.
#[inline]
pub fn fit_aspect_snapped(
    max_w: f32,
    max_h: f32,
    ref_w: f32,
    ref_h: f32,
    min_w: f32,
    min_h: f32,
) -> (f32, f32, f32) {
    let scale = (max_w / ref_w.max(1.0)).min(max_h / ref_h.max(1.0));
    let w = (ref_w * scale).round().max(min_w);
    let h = (ref_h * scale).round().max(min_h);
    (scale, w, h)
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SilkAlign {
    Left,
    Center,
    Right,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SilkArrowDir {
    Up,
    Down,
    Left,
    Right,
}

/// Helper canvas over a deck-local `R8Unorm` coverage buffer for `1:1` physical-pixel legends.
pub struct DeckSilkscreenCanvas<'a> {
    pixels: &'a mut [u8],
    width: usize,
    height: usize,
    font: Option<&'a fontdue::Font>,
}

impl<'a> DeckSilkscreenCanvas<'a> {
    pub fn new(
        pixels: &'a mut [u8],
        width: usize,
        height: usize,
        font: Option<&'a fontdue::Font>,
    ) -> Self {
        Self {
            pixels,
            width,
            height,
            font,
        }
    }

    pub fn width(&self) -> usize {
        self.width
    }

    pub fn height(&self) -> usize {
        self.height
    }

    /// Analytical anti-aliased infinity symbol (`∞`) fallback when a TTF lacks `U+221E`.
    pub fn draw_infinity(&mut self, pen_x: f32, cy: f32, px_size: f32) -> f32 {
        let r = (px_size * 0.24).max(2.0);
        let sep = r * 1.02;
        let stroke = (px_size * 0.11).max(0.95);
        let w = (sep * 2.0 + r * 2.0 + stroke + 2.0).ceil();
        let cx = pen_x + w * 0.5;
        let x0 = (cx - w * 0.5 - 1.0).floor().max(0.0) as usize;
        let x1 = (cx + w * 0.5 + 1.0).ceil().min(self.width as f32) as usize;
        let y0 = (cy - r - stroke - 1.0).floor().max(0.0) as usize;
        let y1 = (cy + r + stroke + 1.0).ceil().min(self.height as f32) as usize;
        for ry in y0..y1 {
            let dy = ry as f32 + 0.5 - cy;
            let row = ry * self.width;
            for rx in x0..x1 {
                let fx = rx as f32 + 0.5 - cx;
                let d1 = ((fx + sep) * (fx + sep) + dy * dy).sqrt() - r;
                let d2 = ((fx - sep) * (fx - sep) + dy * dy).sqrt() - r;
                let d = d1.abs().min(d2.abs()) - stroke * 0.5;
                let cov = (1.0 - ((d + 0.5) / 1.0).clamp(0.0, 1.0)).clamp(0.0, 1.0);
                let u8c = (cov * 255.0).round() as u8;
                if u8c > self.pixels[row + rx] {
                    self.pixels[row + rx] = u8c;
                }
            }
        }
        w
    }

    pub fn measure_text(&self, text: &str, px_size: f32, tracking_px: f32) -> f32 {
        if let Some(f) = self.font {
            let mut w = 0.0_f32;
            for ch in text.chars() {
                if ch == '∞' && f.lookup_glyph_index(ch) == 0 {
                    let r = (px_size * 0.24).max(2.0);
                    let stroke = (px_size * 0.11).max(0.95);
                    w += (r * 4.04 + stroke + 2.0).ceil() + tracking_px;
                } else {
                    w += f.metrics(ch, px_size).advance_width + tracking_px;
                }
            }
            (w - tracking_px).max(0.0)
        } else {
            let ch_w = (px_size * 0.56).round().max(4.0);
            text.chars().count() as f32 * (ch_w + 2.0)
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn draw_text_ex(
        &mut self,
        text: &str,
        anchor_x: f32,
        cy_px: f32,
        px_size: f32,
        tracking_px: f32,
        align: SilkAlign,
        max_width_px: Option<f32>,
        min_size_px: f32,
        min_shrink: f32,
    ) {
        let mut size = px_size.round().max(min_size_px);
        let mut track = tracking_px;
        if let Some(max_w) = max_width_px {
            let measured = self.measure_text(text, size, track);
            if measured > max_w && measured > 1.0 {
                let shrink = (max_w / measured).clamp(min_shrink, 1.0);
                size = (size * shrink).floor().max((min_size_px - 0.5).max(5.5));
                track *= shrink;
            }
        }
        let total_w = self.measure_text(text, size, track);
        let start_x = match align {
            SilkAlign::Left => anchor_x.round(),
            SilkAlign::Right => (anchor_x - total_w).round(),
            SilkAlign::Center => (anchor_x - total_w * 0.5).round(),
        };

        if let Some(f) = self.font {
            let (ascent, descent) = f
                .horizontal_line_metrics(size)
                .map(|m| (m.ascent, m.descent))
                .unwrap_or((size * 0.78, -size * 0.22));
            let baseline_y = (cy_px + (ascent + descent) * 0.5).round();
            let mut pen_x = start_x;
            for ch_c in text.chars() {
                if ch_c == '∞' && f.lookup_glyph_index(ch_c) == 0 {
                    pen_x += self.draw_infinity(pen_x, cy_px.round(), size) + track;
                    continue;
                }
                let (metrics, bitmap) = f.rasterize(ch_c, size);
                let gx0 = (pen_x + metrics.xmin as f32).round() as i32;
                let gy0 = (baseline_y - metrics.ymin as f32 - metrics.height as f32).round() as i32;
                for by in 0..metrics.height {
                    let dy = gy0 + by as i32;
                    if dy < 0 || dy >= self.height as i32 {
                        continue;
                    }
                    let row_off = dy as usize * self.width;
                    for bx in 0..metrics.width {
                        let dx = gx0 + bx as i32;
                        if dx < 0 || dx >= self.width as i32 {
                            continue;
                        }
                        let cov = bitmap[by * metrics.width + bx];
                        let idx = row_off + dx as usize;
                        if cov > self.pixels[idx] {
                            self.pixels[idx] = cov;
                        }
                    }
                }
                pen_x += metrics.advance_width + track;
            }
        } else {
            let ch_w = (size * 0.56).round().max(4.0) as i32;
            let ch_h = (size * 0.78).round().max(6.0) as i32;
            let y0 = (cy_px - ch_h as f32 * 0.5).round() as i32;
            let mut pen_x = start_x.round() as i32;
            for ch_c in text.chars() {
                if ch_c != ' ' {
                    for ry in 0..ch_h {
                        let dy = y0 + ry;
                        if dy < 0 || dy >= self.height as i32 {
                            continue;
                        }
                        let row_off = dy as usize * self.width;
                        for rx in 0..ch_w {
                            let dx = pen_x + rx;
                            if dx < 0 || dx >= self.width as i32 {
                                continue;
                            }
                            let border = rx == 0 || rx == ch_w - 1 || ry == 0 || ry == ch_h - 1;
                            if border {
                                let idx = row_off + dx as usize;
                                if 210 > self.pixels[idx] {
                                    self.pixels[idx] = 210;
                                }
                            }
                        }
                    }
                }
                pen_x += ch_w + 2;
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn draw_text(
        &mut self,
        text: &str,
        anchor_x: f32,
        cy_px: f32,
        px_size: f32,
        tracking_px: f32,
        align: SilkAlign,
        max_width_px: Option<f32>,
    ) {
        self.draw_text_ex(
            text,
            anchor_x,
            cy_px,
            px_size,
            tracking_px,
            align,
            max_width_px,
            6.0,
            0.42,
        );
    }

    pub fn draw_centered(
        &mut self,
        text: &str,
        cx_px: f32,
        cy_px: f32,
        px_size: f32,
        tracking_px: f32,
        max_width_px: Option<f32>,
    ) {
        self.draw_text_ex(
            text,
            cx_px,
            cy_px,
            px_size,
            tracking_px,
            SilkAlign::Center,
            max_width_px,
            7.0,
            0.55,
        );
    }

    pub fn draw_arrow_triangle(&mut self, cx: f32, cy: f32, half_span: f32, dir: SilkArrowDir) {
        let (v0, v1, v2) = match dir {
            SilkArrowDir::Up => (
                (cx, cy - half_span * 0.78),
                (cx - half_span * 0.92, cy + half_span * 0.68),
                (cx + half_span * 0.92, cy + half_span * 0.68),
            ),
            SilkArrowDir::Down => (
                (cx, cy + half_span * 0.78),
                (cx - half_span * 0.92, cy - half_span * 0.68),
                (cx + half_span * 0.92, cy - half_span * 0.68),
            ),
            SilkArrowDir::Left => (
                (cx - half_span * 0.78, cy),
                (cx + half_span * 0.68, cy - half_span * 0.92),
                (cx + half_span * 0.68, cy + half_span * 0.92),
            ),
            SilkArrowDir::Right => (
                (cx + half_span * 0.78, cy),
                (cx - half_span * 0.68, cy - half_span * 0.92),
                (cx - half_span * 0.68, cy + half_span * 0.92),
            ),
        };

        let min_x = v0.0.min(v1.0).min(v2.0).floor().max(0.0) as usize;
        let max_x = v0.0.max(v1.0).max(v2.0).ceil().min(self.width as f32) as usize;
        let min_y = v0.1.min(v1.1).min(v2.1).floor().max(0.0) as usize;
        let max_y = v0.1.max(v1.1).max(v2.1).ceil().min(self.height as f32) as usize;

        let edge_signed_dist = |p: (f32, f32), a: (f32, f32), b: (f32, f32)| -> f32 {
            let ex = b.0 - a.0;
            let ey = b.1 - a.1;
            let len = (ex * ex + ey * ey).sqrt().max(1.0e-5);
            ((p.0 - a.0) * ey - (p.1 - a.1) * ex) / len
        };

        let area2 = (v1.0 - v0.0) * (v2.1 - v0.1) - (v2.0 - v0.0) * (v1.1 - v0.1);
        let (a, b, c) = if area2 >= 0.0 {
            (v0, v1, v2)
        } else {
            (v0, v2, v1)
        };

        for ry in min_y..max_y {
            let fy = ry as f32 + 0.5;
            let row = ry * self.width;
            for rx in min_x..max_x {
                let fx = rx as f32 + 0.5;
                let d0 = edge_signed_dist((fx, fy), a, b);
                let d1 = edge_signed_dist((fx, fy), b, c);
                let d2 = edge_signed_dist((fx, fy), c, a);
                let sd = d0.max(d1).max(d2);
                let cov = (1.0 - ((sd + 0.5) / 1.0).clamp(0.0, 1.0)).clamp(0.0, 1.0);
                let u8c = (cov * 255.0).round() as u8;
                if u8c > self.pixels[row + rx] {
                    self.pixels[row + rx] = u8c;
                }
            }
        }
    }

    #[allow(clippy::too_many_arguments)]
    pub fn draw_arrow_and_label(
        &mut self,
        label: &str,
        dir: SilkArrowDir,
        arrow_first: bool,
        cx_px: f32,
        cy_px: f32,
        px_size: f32,
        s: f32,
    ) {
        let size = px_size.round().max(6.5);
        let track = 0.22 * s;
        let txt_w = self.measure_text(label, size, track);
        let arrow_half = (size * 0.36).max(2.6);
        let arrow_w = arrow_half * 1.9;
        let gap = (4.2 * s).max(2.5);
        let total_w = arrow_w + gap + txt_w;
        let left_x = cx_px - total_w * 0.5;
        if arrow_first {
            self.draw_arrow_triangle(left_x + arrow_w * 0.5, cy_px, arrow_half, dir);
            self.draw_text_ex(
                label,
                left_x + arrow_w + gap + txt_w * 0.5,
                cy_px,
                size,
                track,
                SilkAlign::Center,
                None,
                6.5,
                0.55,
            );
        } else {
            self.draw_text_ex(
                label,
                left_x + txt_w * 0.5,
                cy_px,
                size,
                track,
                SilkAlign::Center,
                None,
                6.5,
                0.55,
            );
            self.draw_arrow_triangle(left_x + txt_w + gap + arrow_w * 0.5, cy_px, arrow_half, dir);
        }
    }
}

fn create_r8_silk_tex(
    device: &wgpu::Device,
    label: &str,
    w: u32,
    h: u32,
) -> (wgpu::Texture, wgpu::TextureView) {
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: w.max(1),
            height: h.max(1),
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
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view)
}

/// Shared dynamic `1:1` integer-snapped `R8Unorm` GPU silkscreen texture with exact VRAM delta tracking.
pub struct DeckSilkscreenBuffer {
    label: &'static str,
    tex: wgpu::Texture,
    view: wgpu::TextureView,
    width: u32,
    height: u32,
    pixels: Vec<u8>,
    cache_key: Option<(u32, u32, u64)>,
    vram_bytes: u64,
    font: Option<&'static fontdue::Font>,
}

impl DeckSilkscreenBuffer {
    pub fn new(device: &wgpu::Device, label: &'static str) -> Self {
        let (tex, view) = create_r8_silk_tex(device, label, 1, 1);
        Self {
            label,
            tex,
            view,
            width: 1,
            height: 1,
            pixels: Vec::new(),
            cache_key: None,
            vram_bytes: 0,
            font: shared_sans_bold(),
        }
    }

    #[inline]
    pub fn view(&self) -> &wgpu::TextureView {
        &self.view
    }

    #[inline]
    pub fn dimensions(&self) -> (u32, u32) {
        (self.width, self.height)
    }

    #[inline]
    pub fn vram_bytes(&self) -> u64 {
        self.vram_bytes
    }

    /// Releases the dynamic silkscreen back to a `1x1` sentinel and returns the signed VRAM byte delta.
    pub fn release(&mut self, device: &wgpu::Device) -> i64 {
        if self.width == 1 && self.height == 1 && self.vram_bytes == 0 {
            return 0;
        }
        let old = self.vram_bytes as i64;
        let (tex, view) = create_r8_silk_tex(device, self.label, 1, 1);
        self.tex = tex;
        self.view = view;
        self.width = 1;
        self.height = 1;
        self.pixels.clear();
        self.pixels.shrink_to_fit();
        self.cache_key = None;
        self.vram_bytes = 0;
        -old
    }

    /// Ensures the `R8Unorm` texture matches exact integer `(deck_w, deck_h)` physical pixels and
    /// invokes `draw` only when the size or `extra_key` changes. Returns exact signed VRAM byte delta.
    #[allow(clippy::too_many_arguments)]
    pub fn ensure_size<F>(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        is_faceplate_2d: bool,
        deck_w_px: f32,
        deck_h_px: f32,
        extra_key: u64,
        draw: F,
    ) -> i64
    where
        F: FnOnce(&mut DeckSilkscreenCanvas<'_>),
    {
        if !is_faceplate_2d {
            return self.release(device);
        }
        let dw = (deck_w_px.round() as u32).clamp(1, crate::quality::MAX_RENDER_WIDTH_PX);
        let dh = (deck_h_px.round() as u32).clamp(1, crate::quality::MAX_RENDER_HEIGHT_PX);
        let key = (dw, dh, extra_key);
        if self.cache_key == Some(key) {
            return 0;
        }

        let old_bytes = self.vram_bytes as i64;
        if self.width != dw || self.height != dh {
            let (tex, view) = create_r8_silk_tex(device, self.label, dw, dh);
            self.tex = tex;
            self.view = view;
            self.width = dw;
            self.height = dh;
        }
        let cw = dw as usize;
        let ch = dh as usize;
        self.pixels.resize(cw * ch, 0);
        self.pixels.fill(0);

        {
            let mut canvas = DeckSilkscreenCanvas::new(&mut self.pixels, cw, ch, self.font);
            draw(&mut canvas);
        }

        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &self.tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            &self.pixels,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(dw),
                rows_per_image: Some(dh),
            },
            wgpu::Extent3d {
                width: dw,
                height: dh,
                depth_or_array_layers: 1,
            },
        );

        self.cache_key = Some(key);
        let new_bytes = (cw as u64) * (ch as u64);
        self.vram_bytes = new_bytes;
        new_bytes as i64 - old_bytes
    }
}

/// Packs layout sub-coordinates into a compact `u64` cache key suffix.
#[inline]
pub fn pack_silk_key(a: i32, b: i32) -> u64 {
    ((a as u32 as u64) << 32) | (b as u32 as u64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snap_rect_and_aspect_fit_produce_exact_integer_dims() {
        assert_eq!(snap_rect_px([10.4, 20.6, 0.2, 100.8]), [10.0, 21.0, 1.0, 101.0]);
        let (scale, w, h) = fit_aspect_snapped(1000.0, 400.0, 1000.0, 250.0, 100.0, 50.0);
        assert!((scale - 1.0).abs() < 1e-6);
        assert_eq!((w, h), (1000.0, 250.0));
    }

    #[test]
    fn deck_silkscreen_canvas_rasterizes_text_infinity_and_arrows() {
        let font = shared_sans_bold();
        let mut buf = vec![0u8; 256 * 96];
        let mut canvas = DeckSilkscreenCanvas::new(&mut buf, 256, 96, font);
        canvas.draw_centered("VOLUME", 128.0, 24.0, 14.0, 0.5, Some(180.0));
        canvas.draw_text("-\u{221e}", 24.0, 56.0, 14.0, 0.2, SilkAlign::Left, None);
        canvas.draw_arrow_and_label("+dB", SilkArrowDir::Up, true, 160.0, 56.0, 12.0, 1.0);
        let lit = buf.iter().filter(|&&v| v > 0).count();
        assert!(lit > 120, "expected rasterized legend pixels, got {lit}");
    }
}
