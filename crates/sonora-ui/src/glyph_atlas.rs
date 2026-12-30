use std::collections::HashMap;

use fontdue::{Font, FontSettings};

pub const ATLAS_SIZE: usize = 2048;

/// Explicit semantic typography tiers rasterized directly at `(logical_px * dpi_scale).round()`
/// so glyph quads map `1:1` to physical monitor pixels with zero fractional scaling blur.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum UiFontRole {
    ModalTitle = 0,
    Primary = 1,
    Body = 2,
    Numeric = 3,
}

impl UiFontRole {
    pub const ALL: [Self; 4] = [Self::ModalTitle, Self::Primary, Self::Body, Self::Numeric];

    #[inline]
    pub const fn logical_px(self) -> f32 {
        match self {
            Self::ModalTitle => 18.0,
            Self::Primary => 15.5,
            Self::Body => 14.0,
            Self::Numeric => 13.0,
        }
    }

    #[inline]
    pub const fn is_semibold(self) -> bool {
        matches!(self, Self::ModalTitle | Self::Primary | Self::Numeric)
    }

    #[inline]
    pub fn physical_px(self, dpi_scale: f32) -> f32 {
        let d = dpi_scale.clamp(1.0, 3.0);
        (self.logical_px() * d).round().max(9.0)
    }
}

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

/// Cached Regular + SemiBold system font faces (Windows 11 `Segoe UI` with Linux `DejaVu Sans` /
/// `Liberation Sans` fallbacks).
pub struct UiFontFaces {
    pub regular: Option<Font>,
    pub semibold: Option<Font>,
}

impl UiFontFaces {
    pub fn load_system() -> Self {
        let regular = load_first_font(&[
            "C:\\Windows\\Fonts\\segoeui.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
            "/usr/share/fonts/truetype/freefont/FreeSans.ttf",
            "C:\\Windows\\Fonts\\arial.ttf",
        ]);
        let semibold = load_first_font(&[
            "C:\\Windows\\Fonts\\seguisb.ttf",
            "C:\\Windows\\Fonts\\segoeuib.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
            "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
            "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
            "C:\\Windows\\Fonts\\arialbd.ttf",
        ]);
        Self { regular, semibold }
    }

    #[inline]
    pub fn font_for(&self, role: UiFontRole) -> Option<&Font> {
        if role.is_semibold() {
            self.semibold.as_ref().or(self.regular.as_ref())
        } else {
            self.regular.as_ref().or(self.semibold.as_ref())
        }
    }
}

const EXTRA_CHARS: &[char] = &[
    '·', '•', '—', '–', '±', '°', 'Δ', '‹', '›', '▾', '★', '✓', '…', '↑', '↓', '×', 'Ω', '∞',
];

#[derive(Clone, Debug)]
pub struct TierAtlas {
    pub px_size: f32,
    pub ascent: f32,
    pub descent: f32,
    pub cap_height: f32,
    pub line_height: f32,
    pub tabular_digit_adv: f32,
    pub glyphs: HashMap<char, GlyphInfo>,
}

impl TierAtlas {
    #[inline]
    pub fn advance_for(&self, ch: char, tabular_nums: bool) -> f32 {
        if tabular_nums && is_tabular_slot_char(ch) {
            return self.tabular_digit_adv;
        }
        let adv = self
            .glyphs
            .get(&ch)
            .map(|g| g.advance)
            .unwrap_or(self.px_size * 0.50);
        if tabular_nums && is_tabular_fixed_punct(ch) {
            adv.ceil()
        } else {
            adv
        }
    }
}

/// Pre-baked `2048x2048` `R8Unorm` physical-DPI multi-tier font atlas with strict fixed-advance
/// tabular-numeral slots (`0..=9`, `+`, `-`, `' '`) and integer-advance units (`'.'`, `'%'`, `'d'`, `'B'`)
/// so live `LUFS-S`, `dBTP`, `Input Gain`, and percentage readouts exhibit `0.0 px` horizontal jitter.
pub struct GlyphAtlas {
    pub pixels: Vec<u8>,
    pub dpi_scale: f32,
    pub tiers: [TierAtlas; 4],
    pub white_uv: (f32, f32),
    /// Convenience mirror of `UiFontRole::Body` for legacy helpers.
    pub px_size: f32,
    pub tabular_digit_adv: f32,
    pub line_height: f32,
}

impl GlyphAtlas {
    /// Backwards-compatible builder mapping a target pixel size to an approximate DPI scale.
    pub fn build(px_size: f32) -> Self {
        let faces = UiFontFaces::load_system();
        let dpi = (px_size / 14.0).clamp(1.0, 3.0);
        Self::build_for_dpi(&faces, dpi)
    }

    pub fn build_for_dpi(faces: &UiFontFaces, dpi_scale: f32) -> Self {
        let dpi = dpi_scale.clamp(1.0, 3.0);
        let mut pixels = vec![0u8; ATLAS_SIZE * ATLAS_SIZE];
        // Reserve top-left 8x8 solid white block for flat rectangles/untextured primitives.
        for y in 0..8 {
            for x in 0..8 {
                pixels[y * ATLAS_SIZE + x] = 255;
            }
        }
        let white_uv = (4.0 / ATLAS_SIZE as f32, 4.0 / ATLAS_SIZE as f32);

        let mut chars: Vec<char> = (32u8..=126u8).map(|b| b as char).collect();
        chars.extend_from_slice(EXTRA_CHARS);

        let mut cur_x = 16usize;
        let mut cur_y = 4usize;
        let mut row_h = 0usize;
        let pad = 4usize;

        let build_tier = |role: UiFontRole,
                          pixels: &mut [u8],
                          cur_x: &mut usize,
                          cur_y: &mut usize,
                          row_h: &mut usize|
         -> TierAtlas {
            let px_size = role.physical_px(dpi);
            let font = faces.font_for(role);
            let mut glyphs = HashMap::with_capacity(chars.len());
            let mut max_tab_adv = (px_size * 0.56).ceil();
            let (ascent, descent) = font
                .and_then(|f| f.horizontal_line_metrics(px_size))
                .map(|m| (m.ascent, m.descent))
                .unwrap_or((px_size * 0.78, -px_size * 0.22));
            let mut cap_height = (ascent * 0.74).round().max(6.0);

            for &ch in &chars {
                let (gw, gh, xmin, ymin, advance, bitmap) =
                    rasterize_glyph_with_symbol_fallback(font, ch, px_size);
                if gw + pad * 2 + *cur_x >= ATLAS_SIZE {
                    *cur_x = 4;
                    *cur_y += *row_h + pad;
                    *row_h = 0;
                }
                if *cur_y + gh + pad >= ATLAS_SIZE {
                    break;
                }
                for gy in 0..gh {
                    let dst_off = (*cur_y + gy) * ATLAS_SIZE + *cur_x;
                    let src_off = gy * gw;
                    pixels[dst_off..dst_off + gw].copy_from_slice(&bitmap[src_off..src_off + gw]);
                }
                let info = GlyphInfo {
                    u0: *cur_x as f32 / ATLAS_SIZE as f32,
                    v0: *cur_y as f32 / ATLAS_SIZE as f32,
                    u1: (*cur_x + gw) as f32 / ATLAS_SIZE as f32,
                    v1: (*cur_y + gh) as f32 / ATLAS_SIZE as f32,
                    w: gw as f32,
                    h: gh as f32,
                    xmin,
                    ymin,
                    advance,
                };
                if ch == 'H' && gh > 0 {
                    cap_height = gh as f32;
                }
                if is_tabular_slot_char(ch) && info.advance > max_tab_adv {
                    max_tab_adv = info.advance.ceil();
                }
                glyphs.insert(ch, info);
                *cur_x += gw + pad * 2;
                *row_h = (*row_h).max(gh);
            }

            TierAtlas {
                px_size,
                ascent,
                descent,
                cap_height,
                line_height: (ascent - descent).max(px_size * 1.20),
                tabular_digit_adv: max_tab_adv.ceil(),
                glyphs,
            }
        };

        let t0 = build_tier(UiFontRole::ModalTitle, &mut pixels, &mut cur_x, &mut cur_y, &mut row_h);
        let t1 = build_tier(UiFontRole::Primary, &mut pixels, &mut cur_x, &mut cur_y, &mut row_h);
        let t2 = build_tier(UiFontRole::Body, &mut pixels, &mut cur_x, &mut cur_y, &mut row_h);
        let t3 = build_tier(UiFontRole::Numeric, &mut pixels, &mut cur_x, &mut cur_y, &mut row_h);

        let body_px = t2.px_size;
        let body_line_h = t2.line_height;
        let num_tab = t3.tabular_digit_adv;

        Self {
            pixels,
            dpi_scale: dpi,
            tiers: [t0, t1, t2, t3],
            white_uv,
            px_size: body_px,
            tabular_digit_adv: num_tab,
            line_height: body_line_h,
        }
    }

    #[inline]
    pub fn tier(&self, role: UiFontRole) -> &TierAtlas {
        &self.tiers[role as usize]
    }

    #[inline]
    pub fn kern_px(
        &self,
        faces: Option<&UiFontFaces>,
        role: UiFontRole,
        prev: char,
        curr: char,
        tabular_nums: bool,
    ) -> f32 {
        if tabular_nums && (is_tabular_slot_char(prev) || is_tabular_slot_char(curr)) {
            return 0.0;
        }
        faces
            .and_then(|fs| fs.font_for(role))
            .and_then(|f| f.horizontal_kern(prev, curr, self.tier(role).px_size))
            .unwrap_or(0.0)
    }

    pub fn measure_role(
        &self,
        faces: Option<&UiFontFaces>,
        role: UiFontRole,
        text: &str,
        tracking_px: f32,
        tabular_nums: bool,
    ) -> f32 {
        let tier = self.tier(role);
        let mut pen = 0.0_f32;
        let mut prev: Option<char> = None;
        for ch in text.chars() {
            if let Some(p) = prev {
                pen += tracking_px + self.kern_px(faces, role, p, ch, tabular_nums);
            }
            pen += tier.advance_for(ch, tabular_nums);
            prev = Some(ch);
        }
        pen
    }

    pub fn truncate_to_width(
        &self,
        faces: Option<&UiFontFaces>,
        role: UiFontRole,
        text: &str,
        max_w: f32,
        tracking_px: f32,
    ) -> String {
        if max_w <= 4.0 {
            return String::new();
        }
        if self.measure_role(faces, role, text, tracking_px, false) <= max_w {
            return text.to_string();
        }
        let ell = '…';
        let ell_w = self.tier(role).advance_for(ell, false);
        let limit = (max_w - ell_w).max(0.0);
        let mut out = String::with_capacity(text.len());
        let mut pen = 0.0_f32;
        let mut prev: Option<char> = None;
        for ch in text.chars() {
            let kern = prev
                .map(|p| tracking_px + self.kern_px(faces, role, p, ch, false))
                .unwrap_or(0.0);
            let adv = self.tier(role).advance_for(ch, false);
            if pen + kern + adv > limit {
                break;
            }
            pen += kern + adv;
            out.push(ch);
            prev = Some(ch);
        }
        while out.ends_with(' ') {
            out.pop();
        }
        out.push(ell);
        out
    }

    #[inline]
    pub fn advance_for(&self, ch: char, tabular_nums: bool) -> f32 {
        self.tier(UiFontRole::Numeric).advance_for(ch, tabular_nums)
    }

    #[inline]
    pub fn advance_for_scaled(&self, ch: char, target_px: f32, tabular_nums: bool) -> f32 {
        let num = self.tier(UiFontRole::Numeric);
        let scale = target_px / num.px_size.max(1.0);
        num.advance_for(ch, tabular_nums) * scale
    }

    pub fn measure_text(&self, text: &str, tabular_nums: bool) -> f32 {
        self.measure_role(None, UiFontRole::Numeric, text, 0.0, tabular_nums)
    }

    pub fn measure_text_scaled(&self, text: &str, target_px: f32, tabular_nums: bool) -> f32 {
        let num = self.tier(UiFontRole::Numeric);
        let scale = target_px / num.px_size.max(1.0);
        self.measure_text(text, tabular_nums) * scale
    }

    pub fn measure_text_tracked(
        &self,
        text: &str,
        target_px: f32,
        tracking_px: f32,
        tabular_nums: bool,
    ) -> f32 {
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

#[inline]
pub fn is_tabular_fixed_punct(ch: char) -> bool {
    matches!(ch, '.' | '%' | 'd' | 'B')
}

fn load_first_font(candidates: &[&str]) -> Option<Font> {
    for p in candidates {
        if let Ok(bytes) = std::fs::read(p) {
            if let Ok(f) = Font::from_bytes(bytes, FontSettings::default()) {
                return Some(f);
            }
        }
    }
    None
}

fn rasterize_glyph_with_symbol_fallback(
    font: Option<&Font>,
    ch: char,
    px_size: f32,
) -> (usize, usize, f32, f32, f32, Vec<u8>) {
    if let Some(f) = font {
        if ch == ' ' || f.lookup_glyph_index(ch) != 0 {
            let (m, bmp) = f.rasterize(ch, px_size);
            return (m.width, m.height, m.xmin as f32, m.ymin as f32, m.advance_width, bmp);
        }
    }

    // Crisp analytical bitmap fallback for UI glyphs absent from a system font.
    if let Some(sym) = rasterize_analytical_ui_symbol(ch, px_size) {
        return sym;
    }

    if let Some(f) = font {
        let (m, bmp) = f.rasterize(ch, px_size);
        return (m.width, m.height, m.xmin as f32, m.ymin as f32, m.advance_width, bmp);
    }

    // Minimal outline fallback if no system fonts are installed at all.
    let w = (px_size * 0.56).round().max(6.0) as usize;
    let h = (px_size * 0.78).round().max(8.0) as usize;
    let mut bmp = vec![0u8; w * h];
    if ch != ' ' {
        for y in 0..h {
            for x in 0..w {
                if x == 0 || x + 1 == w || y == 0 || y + 1 == h {
                    bmp[y * w + x] = 220;
                }
            }
        }
    }
    (w, h, 0.0, 0.0, (w as f32) + 2.0, bmp)
}

fn sd_segment(px: f32, py: f32, ax: f32, ay: f32, bx: f32, by: f32) -> f32 {
    let pax = px - ax;
    let pay = py - ay;
    let bax = bx - ax;
    let bay = by - ay;
    let denom = (bax * bax + bay * bay).max(1.0e-6);
    let h = ((pax * bax + pay * bay) / denom).clamp(0.0, 1.0);
    let dx = pax - bax * h;
    let dy = pay - bay * h;
    (dx * dx + dy * dy).sqrt()
}

fn rasterize_analytical_ui_symbol(
    ch: char,
    px_size: f32,
) -> Option<(usize, usize, f32, f32, f32, Vec<u8>)> {
    let s = px_size.max(8.0);
    match ch {
        '‹' | '›' => {
            let w = (s * 0.42).ceil().max(6.0) as usize;
            let h = (s * 0.72).ceil().max(10.0) as usize;
            let mut bmp = vec![0u8; w * h];
            let lw = (s * 0.095).max(1.1);
            let x_mid = w as f32 * 0.5;
            let x_tip = if ch == '‹' { w as f32 * 0.24 } else { w as f32 * 0.76 };
            let x_end = if ch == '‹' { w as f32 * 0.76 } else { w as f32 * 0.24 };
            let y0 = h as f32 * 0.16;
            let ym = h as f32 * 0.50;
            let y1 = h as f32 * 0.84;
            let _ = x_mid;
            for y in 0..h {
                for x in 0..w {
                    let fx = x as f32 + 0.5;
                    let fy = y as f32 + 0.5;
                    let d = sd_segment(fx, fy, x_end, y0, x_tip, ym)
                        .min(sd_segment(fx, fy, x_tip, ym, x_end, y1))
                        - lw * 0.5;
                    let cov = (1.0 - (d + 0.55).clamp(0.0, 1.0)).clamp(0.0, 1.0);
                    bmp[y * w + x] = (cov * 255.0).round() as u8;
                }
            }
            Some((w, h, 0.0, 0.0, w as f32 + 2.0, bmp))
        }
        '▾' => {
            let w = (s * 0.56).ceil().max(7.0) as usize;
            let h = (s * 0.44).ceil().max(5.0) as usize;
            let mut bmp = vec![0u8; w * h];
            let lw = (s * 0.09).max(1.0);
            for y in 0..h {
                for x in 0..w {
                    let fx = x as f32 + 0.5;
                    let fy = y as f32 + 0.5;
                    let d = sd_segment(fx, fy, 1.0, 1.2, w as f32 * 0.5, h as f32 - 1.2)
                        .min(sd_segment(fx, fy, w as f32 * 0.5, h as f32 - 1.2, w as f32 - 1.0, 1.2))
                        - lw * 0.5;
                    let cov = (1.0 - (d + 0.55).clamp(0.0, 1.0)).clamp(0.0, 1.0);
                    bmp[y * w + x] = (cov * 255.0).round() as u8;
                }
            }
            Some((w, h, 0.0, s * 0.14, w as f32 + 1.0, bmp))
        }
        '✓' => {
            let w = (s * 0.72).ceil().max(9.0) as usize;
            let h = (s * 0.70).ceil().max(9.0) as usize;
            let mut bmp = vec![0u8; w * h];
            let lw = (s * 0.11).max(1.2);
            for y in 0..h {
                for x in 0..w {
                    let fx = x as f32 + 0.5;
                    let fy = y as f32 + 0.5;
                    let d = sd_segment(
                        fx,
                        fy,
                        w as f32 * 0.16,
                        h as f32 * 0.52,
                        w as f32 * 0.40,
                        h as f32 * 0.78,
                    )
                    .min(sd_segment(
                        fx,
                        fy,
                        w as f32 * 0.40,
                        h as f32 * 0.78,
                        w as f32 * 0.86,
                        h as f32 * 0.22,
                    )) - lw * 0.5;
                    let cov = (1.0 - (d + 0.55).clamp(0.0, 1.0)).clamp(0.0, 1.0);
                    bmp[y * w + x] = (cov * 255.0).round() as u8;
                }
            }
            Some((w, h, 0.0, 0.0, w as f32 + 1.0, bmp))
        }
        '↑' | '↓' => {
            let up = ch == '↑';
            let w = (s * 0.56).ceil().max(7.0) as usize;
            let h = (s * 0.72).ceil().max(9.0) as usize;
            let mut bmp = vec![0u8; w * h];
            let lw = (s * 0.085).max(1.0);
            let cx = w as f32 * 0.5;
            let y_top = 1.4_f32;
            let y_bot = h as f32 - 1.4;
            let head_y = if up { y_top + (y_bot - y_top) * 0.36 } else { y_bot - (y_bot - y_top) * 0.36 };
            let tip_y = if up { y_top } else { y_bot };
            let half_wing = w as f32 * 0.32;
            for y in 0..h {
                for x in 0..w {
                    let fx = x as f32 + 0.5;
                    let fy = y as f32 + 0.5;
                    let d = sd_segment(fx, fy, cx, y_top + 0.3, cx, y_bot - 0.3)
                        .min(sd_segment(fx, fy, cx, tip_y, cx - half_wing, head_y))
                        .min(sd_segment(fx, fy, cx, tip_y, cx + half_wing, head_y))
                        - lw * 0.5;
                    let cov = (1.0 - (d + 0.55).clamp(0.0, 1.0)).clamp(0.0, 1.0);
                    bmp[y * w + x] = (cov * 255.0).round() as u8;
                }
            }
            Some((w, h, 0.0, 0.0, w as f32 + 1.0, bmp))
        }
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dpi_tiers_rasterize_exact_physical_sizes_and_zero_tabular_jitter() {
        let faces = UiFontFaces::load_system();
        let a1 = GlyphAtlas::build_for_dpi(&faces, 1.0);
        assert_eq!(a1.tier(UiFontRole::ModalTitle).px_size, 18.0);
        assert_eq!(a1.tier(UiFontRole::Primary).px_size, 16.0);
        assert_eq!(a1.tier(UiFontRole::Body).px_size, 14.0);
        assert_eq!(a1.tier(UiFontRole::Numeric).px_size, 13.0);

        let a15 = GlyphAtlas::build_for_dpi(&faces, 1.5);
        assert_eq!(a15.tier(UiFontRole::ModalTitle).px_size, 27.0);
        assert_eq!(a15.tier(UiFontRole::Primary).px_size, 23.0);
        assert_eq!(a15.tier(UiFontRole::Body).px_size, 21.0);
        assert_eq!(a15.tier(UiFontRole::Numeric).px_size, 20.0);

        // Zero horizontal jitter across varying sign/digit readouts at 1.0x and 1.5x DPI.
        for atlas in [&a1, &a15] {
            let ref_w = atlas.measure_role(Some(&faces), UiFontRole::Numeric, "+12.3 dB", 0.0, true);
            for sample in ["-24.0 dB", " -0.5 dB", " +0.0 dB", "+24.0 dB", " 99.9 dB"] {
                let w = atlas.measure_role(Some(&faces), UiFontRole::Numeric, sample, 0.0, true);
                assert!(
                    (w - ref_w).abs() < 1.0e-4,
                    "tabular jitter for {sample:?} at dpi={}: {w} vs {ref_w}",
                    atlas.dpi_scale
                );
            }
            let pct_ref = atlas.measure_role(Some(&faces), UiFontRole::Numeric, "100%", 0.0, true);
            for pct in ["  0%", " 42%", " 99%"] {
                let w = atlas.measure_role(Some(&faces), UiFontRole::Numeric, pct, 0.0, true);
                assert!(
                    (w - pct_ref).abs() < 1.0e-4,
                    "percent tabular jitter for {pct:?}: {w} vs {pct_ref}"
                );
            }
        }
    }
}
