use sonora_core::{EqOverlayMode, VisualRealm};
use sonora_render::QualityProfile;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct UiRect {
    pub x: f32,
    pub y: f32,
    pub w: f32,
    pub h: f32,
}

impl UiRect {
    pub const fn new(x: f32, y: f32, w: f32, h: f32) -> Self {
        Self { x, y, w, h }
    }

    pub fn right(self) -> f32 {
        self.x + self.w
    }

    pub fn bottom(self) -> f32 {
        self.y + self.h
    }

    pub fn contains(self, px: f32, py: f32) -> bool {
        px >= self.x && px <= self.right() && py >= self.y && py <= self.bottom()
    }

    pub fn intersects(self, other: UiRect) -> bool {
        self.x < other.right() - 0.01
            && self.right() > other.x + 0.01
            && self.y < other.bottom() - 0.01
            && self.bottom() > other.y + 0.01
    }
}

/// Complete Studio UI overlay state.
#[derive(Clone, Debug)]
pub struct StudioUiState {
    pub preset_title: String,
    pub preset_realm: VisualRealm,
    pub audio_device_label: String,
    pub dsp_bypass: bool,
    pub eq_overlay: EqOverlayMode,
    pub quality: QualityProfile,
    pub atlas_open: bool,
    pub atlas_filter: Option<VisualRealm>,
    pub tuning_open: bool,
    pub tuning_params: Vec<(String, String, f32)>,
    pub pointer_idle_sec: f32,
    pub bar_opacity: f32,
    pub fps: f32,
    pub frame_ms: f32,
    pub draw_calls: u32,
}

impl Default for StudioUiState {
    fn default() -> Self {
        Self {
            preset_title: "F3 Diagnostic ES Showcase".into(),
            preset_realm: VisualRealm::SonyEsHeritage,
            audio_device_label: "Synthetic Mastering Mix".into(),
            dsp_bypass: true,
            eq_overlay: EqOverlayMode::Off,
            quality: QualityProfile::NominalDesktop,
            atlas_open: false,
            atlas_filter: None,
            tuning_open: false,
            tuning_params: Vec::new(),
            pointer_idle_sec: 0.0,
            bar_opacity: 1.0,
            fps: 60.0,
            frame_ms: 16.6,
            draw_calls: 0,
        }
    }
}

impl StudioUiState {
    pub fn tick_auto_hide(&mut self, dt_sec: f32) {
        if self.atlas_open || self.tuning_open {
            self.pointer_idle_sec = 0.0;
            self.bar_opacity = 1.0;
            return;
        }
        self.pointer_idle_sec += dt_sec.max(0.0);
        let target = if self.pointer_idle_sec > 3.0 { 0.0 } else { 1.0 };
        let alpha = 1.0 - (-dt_sec * 8.0).exp();
        self.bar_opacity += (target - self.bar_opacity) * alpha;
    }

    pub fn notify_pointer_activity(&mut self) {
        self.pointer_idle_sec = 0.0;
        self.bar_opacity = 1.0;
    }
}

/// Non-overlapping computed geometry for Top Studio Bar, Atlas, and `Shift+A` Tuning Console.
#[derive(Clone, Debug)]
pub struct StudioLayout {
    pub top_bar_bounds: UiRect,
    pub preset_selector_rect: UiRect,
    pub audio_io_rect: UiRect,
    pub dsp_safety_badge_rect: UiRect,
    pub eq_overlay_btn_rect: UiRect,
    pub quality_selector_rect: UiRect,
    pub reset_tripod_rect: UiRect,
    pub telemetry_readout_rect: UiRect,
    pub atlas_drawer_rect: Option<UiRect>,
    pub tuning_drawer_rect: Option<UiRect>,
    pub realm_tabs: [UiRect; 7],
}

impl StudioLayout {
    pub fn top_bar_controls(&self) -> [UiRect; 7] {
        [
            self.preset_selector_rect,
            self.audio_io_rect,
            self.dsp_safety_badge_rect,
            self.eq_overlay_btn_rect,
            self.quality_selector_rect,
            self.reset_tripod_rect,
            self.telemetry_readout_rect,
        ]
    }
}

/// Responsive layout solver guaranteeing strictly `0` overlapping controls from
/// `390x844` mobile portrait up to `5120x1440` 32:9 ultrawide.
pub fn compute_studio_layout(width: u32, height: u32, state: &StudioUiState) -> StudioLayout {
    let w = width.max(320) as f32;
    let h = height.max(320) as f32;
    let pad = 8.0_f32;
    let gap = 6.0_f32;

    let (
        top_bar_bounds,
        preset_selector_rect,
        audio_io_rect,
        dsp_safety_badge_rect,
        eq_overlay_btn_rect,
        quality_selector_rect,
        reset_tripod_rect,
        telemetry_readout_rect,
    ) = if w < 1080.0 {
        // Compact 3-row mobile/narrow layout (zero horizontal clipping or overlaps)
        let inner_w = (w - pad * 2.0).max(200.0);
        let row_h = 28.0_f32;
        let y0 = pad;
        let y1 = y0 + row_h + gap;
        let y2 = y1 + row_h + gap;

        let preset_w = (inner_w - gap) * 0.56;
        let audio_w = inner_w - gap - preset_w;
        let r0_a = UiRect::new(pad, y0, preset_w, row_h);
        let r0_b = UiRect::new(r0_a.right() + gap, y0, audio_w, row_h);

        let badge_w = (inner_w - gap) * 0.58;
        let eq_w = inner_w - gap - badge_w;
        let r1_a = UiRect::new(pad, y1, badge_w, row_h);
        let r1_b = UiRect::new(r1_a.right() + gap, y1, eq_w, row_h);

        let qual_w = (inner_w - gap * 2.0) * 0.36;
        let reset_w = (inner_w - gap * 2.0) * 0.28;
        let tel_w = inner_w - gap * 2.0 - qual_w - reset_w;
        let r2_a = UiRect::new(pad, y2, qual_w, row_h);
        let r2_b = UiRect::new(r2_a.right() + gap, y2, reset_w, row_h);
        let r2_c = UiRect::new(r2_b.right() + gap, y2, tel_w, row_h);

        let bar_h = (y2 + row_h + pad) - 0.0;
        (
            UiRect::new(0.0, 0.0, w, bar_h),
            r0_a,
            r0_b,
            r1_a,
            r1_b,
            r2_a,
            r2_b,
            r2_c,
        )
    } else {
        // Wide single-row anodized dark-glass studio bar (1920 / 2560 / 5120)
        let bar_h = 46.0_f32;
        let row_h = 30.0_f32;
        let y = (bar_h - row_h) * 0.5;
        let inner_w = w - pad * 2.0 - gap * 6.0;

        // Weighted allocation keeping crisp legibility while capping extreme 5120px stretch
        let usable = inner_w.min(2600.0);
        let start_x = ((w - (usable + gap * 6.0)) * 0.5).max(pad);

        let w_preset = (usable * 0.22).max(150.0);
        let w_audio = (usable * 0.16).max(120.0);
        let w_badge = (usable * 0.18).max(145.0);
        let w_eq = (usable * 0.10).max(88.0);
        let w_qual = (usable * 0.12).max(108.0);
        let w_reset = (usable * 0.09).max(88.0);
        let w_tel = (usable - (w_preset + w_audio + w_badge + w_eq + w_qual + w_reset)).max(110.0);

        let mut x = start_x;
        let r_preset = UiRect::new(x, y, w_preset, row_h);
        x = r_preset.right() + gap;
        let r_audio = UiRect::new(x, y, w_audio, row_h);
        x = r_audio.right() + gap;
        let r_badge = UiRect::new(x, y, w_badge, row_h);
        x = r_badge.right() + gap;
        let r_eq = UiRect::new(x, y, w_eq, row_h);
        x = r_eq.right() + gap;
        let r_qual = UiRect::new(x, y, w_qual, row_h);
        x = r_qual.right() + gap;
        let r_reset = UiRect::new(x, y, w_reset, row_h);
        x = r_reset.right() + gap;
        let r_tel = UiRect::new(x, y, w_tel, row_h);

        (
            UiRect::new(0.0, 0.0, w, bar_h),
            r_preset,
            r_audio,
            r_badge,
            r_eq,
            r_qual,
            r_reset,
            r_tel,
        )
    };

    let drawer_top = top_bar_bounds.bottom() + gap;
    let max_drawer_h = (h - drawer_top - pad).max(60.0);

    let (atlas_drawer_rect, tuning_drawer_rect) = match (state.atlas_open, state.tuning_open) {
        (true, true) if w >= 1080.0 => {
            let aw = (w * 0.52).min(780.0);
            let tw = (w * 0.34).min(460.0);
            let dh = max_drawer_h.min(540.0);
            (
                Some(UiRect::new(pad, drawer_top, aw, dh)),
                Some(UiRect::new(w - pad - tw, drawer_top, tw, dh)),
            )
        }
        (true, true) => {
            let dw = (w - pad * 2.0).max(200.0);
            let half_h = ((max_drawer_h - gap) * 0.5).max(40.0);
            (
                Some(UiRect::new(pad, drawer_top, dw, half_h)),
                Some(UiRect::new(pad, drawer_top + half_h + gap, dw, half_h)),
            )
        }
        (true, false) => {
            let dw = (w - pad * 2.0).min(860.0);
            let dh = max_drawer_h.min(480.0);
            (Some(UiRect::new(pad, drawer_top, dw, dh)), None)
        }
        (false, true) => {
            let dw = (w - pad * 2.0).min(440.0);
            let dh = max_drawer_h.min(540.0);
            (None, Some(UiRect::new(w - pad - dw, drawer_top, dw, dh)))
        }
        (false, false) => (None, None),
    };

    let realm_tabs = if let Some(ar) = atlas_drawer_rect {
        let tab_gap = 4.0_f32;
        let tab_w = ((ar.w - pad * 2.0 - tab_gap * 6.0) / 7.0).max(24.0);
        let tab_y = ar.y + 34.0;
        std::array::from_fn(|i| {
            UiRect::new(ar.x + pad + i as f32 * (tab_w + tab_gap), tab_y, tab_w, 24.0)
        })
    } else {
        [UiRect::new(0.0, 0.0, 0.0, 0.0); 7]
    };

    StudioLayout {
        top_bar_bounds,
        preset_selector_rect,
        audio_io_rect,
        dsp_safety_badge_rect,
        eq_overlay_btn_rect,
        quality_selector_rect,
        reset_tripod_rect,
        telemetry_readout_rect,
        atlas_drawer_rect,
        tuning_drawer_rect,
        realm_tabs,
    }
}

/// Computes the non-overlapping track rectangle for `Shift+A` preset parameter slider `index`.
pub fn tuning_param_slider_rect(drawer: UiRect, index: usize) -> UiRect {
    let pad_x = 12.0_f32;
    let y = drawer.y + 128.0 + index as f32 * 44.0;
    UiRect::new(drawer.x + pad_x, y, (drawer.w - pad_x * 2.0).max(40.0), 14.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn studio_layout_has_zero_overlaps_across_all_resolutions() {
        let viewports = [(390, 844), (1920, 1080), (2560, 1440), (5120, 1440)];
        let states = [
            (false, false),
            (true, false),
            (false, true),
            (true, true),
        ];

        for (w, h) in viewports {
            for (atlas_open, tuning_open) in states {
                let st = StudioUiState {
                    atlas_open,
                    tuning_open,
                    ..StudioUiState::default()
                };
                let layout = compute_studio_layout(w, h, &st);
                let ctrls = layout.top_bar_controls();
                for (i, a) in ctrls.iter().enumerate() {
                    assert!(
                        a.x >= 0.0 && a.y >= 0.0 && a.right() <= w as f32 + 0.01 && a.bottom() <= h as f32 + 0.01,
                        "control {i} out of bounds at {w}x{h}: {a:?}"
                    );
                    assert!(
                        a.w >= 24.0 && a.h >= 20.0,
                        "control {i} too small at {w}x{h}: {a:?}"
                    );
                    for (j, b) in ctrls.iter().enumerate().skip(i + 1) {
                        assert!(
                            !a.intersects(*b),
                            "controls {i} and {j} overlap at {w}x{h}: {a:?} vs {b:?}"
                        );
                    }
                }
                if let (Some(ar), Some(tr)) = (layout.atlas_drawer_rect, layout.tuning_drawer_rect) {
                    assert!(!ar.intersects(tr), "drawers overlap at {w}x{h}: {ar:?} vs {tr:?}");
                    assert!(!ar.intersects(layout.top_bar_bounds), "atlas overlaps top bar at {w}x{h}");
                    assert!(!tr.intersects(layout.top_bar_bounds), "tuning overlaps top bar at {w}x{h}");
                }
            }
        }
    }
}
