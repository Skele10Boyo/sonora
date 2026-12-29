use std::collections::HashMap;

use fontdue::{Font, FontSettings};

pub const ATLAS_SIZE: usize = 1024;

#[derive(Clone, Copy, Debug)]
pub struct GlyphInfo {
    pub u0: f32,
    pub v0: f32,
    pub u1: f32,
    pub v1: f32,
    pub w: f32,
    pub h: f32,
    pub xmin: f32,
    pub ymin: f32,
    pub advance: f32,
}

const EXTRA_CHARS: &[char] = &['·', '•', '—', '–', '±', '°', 'Δ'];

/// Pre-baked `1024x1024` `R8Unorm` font glyph atlas supporting strict fixed-advance
/// tabular-numeral slots (`0..=9`, `+`, `-`, `' '`) so live `LUFS-S`, `dBTP`, and
/// telemetry readouts exhibit strictly `0.0 px` horizontal jitter.
pub struct GlyphAtlas {
    pub pixels: Vec<u8>,
    pub glyphs: HashMap<char, GlyphInfo>,
    pub white_uv: (f32, f32),
    pub px_size: f32,
    pub tabular_digit_adv: f32,
    pub line_height: f32,
}

impl GlyphAtlas {
    pub fn build(px_size: f32) -> Self {
        let mut pixels = vec![0u8; ATLAS_SIZE * ATLAS_SIZE];
        // Reserve top-left 6x6 block as solid white (255) for untextured SDF quads/lines.
        for y in 0..6 {
            for x in 0..6 {
                pixels[y * ATLAS_SIZE + x] = 255;
            }
        }
        let white_uv = (3.0 / ATLAS_SIZE as f32, 3.0 / ATLAS_SIZE as f32);

        let font = load_system_font();
        let mut glyphs = HashMap::new();
        let mut cur_x = 12usize;
        let mut cur_y = 4usize;
        let mut row_h = 0usize;
        let mut max_tab_adv = px_size * 0.56;

        let mut chars: Vec<char> = (32u8..=126u8).map(|b| b as char).collect();
        chars.extend_from_slice(EXTRA_CHARS);

        if let Some(ref f) = font {
            for &ch in &chars {
                let (metrics, bitmap) = f.rasterize(ch, px_size);
                let pad = 3usize;
                if metrics.width + pad * 2 + cur_x >= ATLAS_SIZE {
                    cur_x = 4;
                    cur_y += row_h + pad;
                    row_h = 0;
                }
                if cur_y + metrics.height + pad >= ATLAS_SIZE {
                    break;
                }
                for gy in 0..metrics.height {
                    let dst_off = (cur_y + gy) * ATLAS_SIZE + cur_x;
                    let src_off = gy * metrics.width;
                    pixels[dst_off..dst_off + metrics.width]
                        .copy_from_slice(&bitmap[src_off..src_off + metrics.width]);
                }
                let info = GlyphInfo {
                    u0: cur_x as f32 / ATLAS_SIZE as f32,
                    v0: cur_y as f32 / ATLAS_SIZE as f32,
                    u1: (cur_x + metrics.width) as f32 / ATLAS_SIZE as f32,
                    v1: (cur_y + metrics.height) as f32 / ATLAS_SIZE as f32,
                    w: metrics.width as f32,
                    h: metrics.height as f32,
                    xmin: metrics.xmin as f32,
                    ymin: metrics.ymin as f32,
                    advance: metrics.advance_width,
                };
                if is_tabular_slot_char(ch) && info.advance > max_tab_adv {
                    max_tab_adv = info.advance;
                }
                glyphs.insert(ch, info);
                cur_x += metrics.width + pad * 2;
                row_h = row_h.max(metrics.height);
            }
        } else {
            // Crisp fallback monospace cell blocks if no system TTF exists
            let cell_w = (px_size * 0.58).round().max(8.0) as usize;
            let cell_h = (px_size * 0.90).round().max(12.0) as usize;
            for &ch in &chars {
                if cur_x + cell_w + 4 >= ATLAS_SIZE {
                    cur_x = 4;
                    cur_y += cell_h + 4;
                }
                if cur_y + cell_h + 4 >= ATLAS_SIZE {
                    break;
                }
                for gy in 1..cell_h.saturating_sub(1) {
                    for gx in 1..cell_w.saturating_sub(1) {
                        let fill = match ch {
                            ' ' => false,
                            '·' | '•' => {
                                let dx = gx as i32 - (cell_w / 2) as i32;
                                let dy = gy as i32 - (cell_h / 2) as i32;
                                dx * dx + dy * dy <= 4
                            }
                            '—' | '–' | '-' => gy == cell_h / 2,
                            'Δ' => {
                                let yf = gy as f32 / cell_h.max(1) as f32;
                                let xf = (gx as f32 / cell_w.max(1) as f32 - 0.5).abs();
                                let edge = (yf * 0.42).max(0.05);
                                gy + 2 == cell_h || (xf - edge).abs() < 0.12
                            }
                            _ => {
                                gx == 1
                                    || gx + 2 == cell_w
                                    || gy == 1
                                    || gy == cell_h / 2
                                    || gy + 2 == cell_h
                            }
                        };
                        if fill {
                            pixels[(cur_y + gy) * ATLAS_SIZE + cur_x + gx] = 225;
                        }
                    }
                }
                glyphs.insert(
                    ch,
                    GlyphInfo {
                        u0: cur_x as f32 / ATLAS_SIZE as f32,
                        v0: cur_y as f32 / ATLAS_SIZE as f32,
                        u1: (cur_x + cell_w) as f32 / ATLAS_SIZE as f32,
                        v1: (cur_y + cell_h) as f32 / ATLAS_SIZE as f32,
                        w: cell_w as f32,
                        h: cell_h as f32,
                        xmin: 0.0,
                        ymin: 0.0,
                        advance: px_size * 0.58,
                    },
                );
                cur_x += cell_w + 4;
            }
        }

        Self {
            pixels,
            glyphs,
            white_uv,
            px_size,
            tabular_digit_adv: max_tab_adv,
            line_height: px_size * 1.25,
        }
    }

    #[inline]
    pub fn advance_for(&self, ch: char, tabular_nums: bool) -> f32 {
        if tabular_nums && is_tabular_slot_char(ch) {
            return self.tabular_digit_adv;
        }
        self.glyphs
            .get(&ch)
            .map(|g| g.advance)
            .unwrap_or(self.px_size * 0.5)
    }

    #[inline]
    pub fn advance_for_scaled(&self, ch: char, target_px: f32, tabular_nums: bool) -> f32 {
        let scale = target_px / self.px_size.max(1.0);
        self.advance_for(ch, tabular_nums) * scale
    }

    pub fn measure_text(&self, text: &str, tabular_nums: bool) -> f32 {
        text.chars().map(|c| self.advance_for(c, tabular_nums)).sum()
    }

    pub fn measure_text_scaled(&self, text: &str, target_px: f32, tabular_nums: bool) -> f32 {
        let scale = target_px / self.px_size.max(1.0);
        self.measure_text(text, tabular_nums) * scale
    }

    pub fn measure_text_tracked(&self, text: &str, target_px: f32, tracking_px: f32, tabular_nums: bool) -> f32 {
        let count = text.chars().count();
        if count == 0 {
            return 0.0;
        }
        self.measure_text_scaled(text, target_px, tabular_nums)
            + tracking_px * (count.saturating_sub(1) as f32)
    }
}

#[inline]
pub fn is_tabular_slot_char(ch: char) -> bool {
    ch.is_ascii_digit() || matches!(ch, '+' | '-' | ' ')
}

fn load_system_font() -> Option<Font> {
    let candidates = [
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
        "C:\\Windows\\Fonts\\segoeui.ttf",
        "C:\\Windows\\Fonts\\arial.ttf",
    ];
    for p in candidates {
        if let Ok(bytes) = std::fs::read(p) {
            if let Ok(f) = Font::from_bytes(bytes, FontSettings::default()) {
                return Some(f);
            }
        }
    }
    None
}
