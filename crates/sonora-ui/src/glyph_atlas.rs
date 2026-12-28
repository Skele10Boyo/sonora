use std::collections::HashMap;

use fontdue::{Font, FontSettings};

pub const ATLAS_SIZE: usize = 512;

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

/// Pre-baked `512x512` `R8Unorm` font glyph atlas supporting tabular-numeral digits
/// so live `FPS / ms / Draw Calls` readouts never jitter horizontally.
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
        // Reserve top-left 4x4 block as solid white (255) for untextured rounded quads/lines.
        for y in 0..4 {
            for x in 0..4 {
                pixels[y * ATLAS_SIZE + x] = 255;
            }
        }
        let white_uv = (2.0 / ATLAS_SIZE as f32, 2.0 / ATLAS_SIZE as f32);

        let font = load_system_font();
        let mut glyphs = HashMap::new();
        let mut cur_x = 8usize;
        let mut cur_y = 2usize;
        let mut row_h = 0usize;
        let mut max_digit_adv = px_size * 0.62;

        let chars: Vec<char> = (32u8..=126u8).map(|b| b as char).collect();

        if let Some(ref f) = font {
            for &ch in &chars {
                let (metrics, bitmap) = f.rasterize(ch, px_size);
                if metrics.width + 2 + cur_x >= ATLAS_SIZE {
                    cur_x = 2;
                    cur_y += row_h + 2;
                    row_h = 0;
                }
                if cur_y + metrics.height + 2 >= ATLAS_SIZE {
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
                if ch.is_ascii_digit() && info.advance > max_digit_adv {
                    max_digit_adv = info.advance;
                }
                glyphs.insert(ch, info);
                cur_x += metrics.width + 2;
                row_h = row_h.max(metrics.height);
            }
        } else {
            // Crisp fallback monospace cell blocks if no system TTF exists
            for &ch in &chars {
                if cur_x + 10 >= ATLAS_SIZE {
                    cur_x = 2;
                    cur_y += 14;
                }
                if cur_y + 14 >= ATLAS_SIZE {
                    break;
                }
                for gy in 2..11 {
                    for gx in 1..7 {
                        if ch != ' ' && (gx == 1 || gx == 6 || gy == 2 || gy == 6 || gy == 10) {
                            pixels[(cur_y + gy) * ATLAS_SIZE + cur_x + gx] = 220;
                        }
                    }
                }
                glyphs.insert(
                    ch,
                    GlyphInfo {
                        u0: cur_x as f32 / ATLAS_SIZE as f32,
                        v0: cur_y as f32 / ATLAS_SIZE as f32,
                        u1: (cur_x + 8) as f32 / ATLAS_SIZE as f32,
                        v1: (cur_y + 12) as f32 / ATLAS_SIZE as f32,
                        w: 8.0,
                        h: 12.0,
                        xmin: 0.0,
                        ymin: 0.0,
                        advance: px_size * 0.58,
                    },
                );
                cur_x += 10;
            }
        }

        Self {
            pixels,
            glyphs,
            white_uv,
            px_size,
            tabular_digit_adv: max_digit_adv,
            line_height: px_size * 1.25,
        }
    }

    pub fn advance_for(&self, ch: char, tabular_nums: bool) -> f32 {
        if tabular_nums && ch.is_ascii_digit() {
            return self.tabular_digit_adv;
        }
        self.glyphs
            .get(&ch)
            .map(|g| g.advance)
            .unwrap_or(self.px_size * 0.5)
    }

    pub fn measure_text(&self, text: &str, tabular_nums: bool) -> f32 {
        text.chars().map(|c| self.advance_for(c, tabular_nums)).sum()
    }
}

fn load_system_font() -> Option<Font> {
    let candidates = [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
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
