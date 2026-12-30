use sonora_core::{fin0, sanitize_signed_zero_eps, StudioPlinthProfile};

pub const TALLY_PEAK_CLIP_DBTP: f32 = -0.3;
pub const GALLERY_IDLE_HIDE_SEC: f32 = 4.0;
pub const CALLOUT_FADE_DURATION_SEC: f32 = 0.550;
pub const PRESET_DISSOLVE_DURATION_SEC: f32 = 0.120;
pub const DVR_TRACK_HEIGHT_PX: f32 = 12.0;
pub const TOP_BAR_HEIGHT_PX: f32 = 44.0;
pub const AUDIO_MENU_ROW_H: f32 = 36.0;
pub const AUDIO_MENU_MAX_ROWS: usize = 10;

/// Downward stage inset applied to `PresentationMode::FrontFaceplate2D` while the Floating
/// Smoked-Glass Command Dock is visible, shifting the chassis center down by `~28 * dpi` px.
#[inline]
pub fn dock_faceplate_offset_px(dpi_scale: f32, bar_opacity: f32) -> f32 {
    56.0 * dpi_scale.clamp(1.0, 4.0) * bar_opacity.clamp(0.0, 1.0)
}

/// Single semantic tally jewel state enforcing crisp status signaling.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TallyState {
    SourceDirectEmerald,
    DspOrClipVermilion,
}

impl TallyState {
    pub fn evaluate(dsp_bypass: bool, true_peak_dbfs: f32) -> Self {
        let peak = fin0(true_peak_dbfs);
        if dsp_bypass && peak < TALLY_PEAK_CLIP_DBTP {
            Self::SourceDirectEmerald
        } else {
            Self::DspOrClipVermilion
        }
    }

    pub const fn srgb_hex(self) -> [u8; 3] {
        match self {
            Self::SourceDirectEmerald => [0x2e, 0xe5, 0x85],
            Self::DspOrClipVermilion => [0xff, 0x4d, 0x4f],
        }
    }

    pub fn label(dsp_bypass: bool, true_peak_dbfs: f32) -> &'static str {
        let peak = fin0(true_peak_dbfs);
        if peak >= TALLY_PEAK_CLIP_DBTP {
            "PEAK CLIP"
        } else if dsp_bypass {
            "Source Direct"
        } else {
            "DSP Active"
        }
    }
}

pub const fn plinth_short_tag(profile: StudioPlinthProfile) -> &'static str {
    match profile {
        StudioPlinthProfile::ObsidianSlate => "SLATE",
        StudioPlinthProfile::KissatenWalnut => "WALNUT",
        StudioPlinthProfile::CleanroomTitanium => "TITANIUM",
        StudioPlinthProfile::OledMidnightVoid => "VOID",
    }
}

/// Formats `LUFS-S` into an invariant 6-character tabular slot (`"-120.0"` .. `" +36.0"`),
/// sanitized with `sanitize_signed_zero_eps` so `-0.0` never occurs.
pub fn format_lufs_short_tabular(lufs: f32) -> String {
    format_db_slot_6(lufs)
}

/// Formats `dBTP` True Peak into an invariant 6-character tabular slot (`"-120.0"` .. `" +36.0"`),
/// sanitized with `sanitize_signed_zero_eps` so `-0.0` never occurs.
pub fn format_dbtp_tabular(dbtp: f32) -> String {
    format_db_slot_6(dbtp)
}

fn format_db_slot_6(raw: f32) -> String {
    let clamped = fin0(raw).clamp(-120.0, 36.0);
    let clean = sanitize_signed_zero_eps(clamped, 0.05);
    if clean == 0.0 {
        "  +0.0".to_string()
    } else if clean > 0.0 {
        format!("{clean:+6.1}")
    } else {
        format!("{clean:6.1}")
    }
}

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
        if self.w <= 0.0 || self.h <= 0.0 || other.w <= 0.0 || other.h <= 0.0 {
            return false;
        }
        self.x < other.right() - 0.01
            && self.right() > other.x + 0.01
            && self.y < other.bottom() - 0.01
            && self.bottom() > other.y + 0.01
    }

    pub fn pad_y(self, py: f32) -> Self {
        Self::new(self.x, self.y - py, self.w, self.h + py * 2.0)
    }
}

/// Maps `Input Gain` dB (`-24.0 ..= +24.0`, `0.0 dB` dead center) to `[0.0, 1.0]`.
pub fn db_to_gain_norm(db: f32) -> f32 {
    ((fin0(db) + 24.0) / 48.0).clamp(0.0, 1.0)
}

/// Maps normalized `[0.0, 1.0]` back to `Input Gain` dB (`-24.0 ..= +24.0`).
pub fn gain_norm_to_db(norm: f32) -> f32 {
    (-24.0 + fin0(norm).clamp(0.0, 1.0) * 48.0).clamp(-24.0, 24.0)
}

/// Maps cursor X inside the `Input Gain` slider track to `[0.0, 1.0]` with `0.0 dB` center snap.
pub fn gain_norm_at(track: UiRect, px: f32) -> f32 {
    let raw = ((fin0(px) - track.x) / track.w.max(1.0)).clamp(0.0, 1.0);
    if (raw - 0.5).abs() < 0.028 {
        0.5
    } else {
        raw
    }
}

pub fn dvr_track_span(dvr_rect: UiRect, viewport_w: f32) -> (f32, f32) {
    if viewport_w >= 960.0 {
        let grid_w = (viewport_w - 28.0).min(2320.0);
        let sx = ((viewport_w - grid_w) * 0.5).max(14.0);
        (sx + 48.0, (sx + grid_w - 40.0).max(sx + 100.0))
    } else {
        (dvr_rect.x + 42.0, (dvr_rect.right() - 36.0).max(dvr_rect.x + 80.0))
    }
}

pub fn dvr_scrub_norm_at(dvr_rect: UiRect, viewport_w: f32, px: f32) -> f32 {
    let (x0, x1) = dvr_track_span(dvr_rect, viewport_w);
    ((fin0(px) - x0) / (x1 - x0).max(1.0)).clamp(0.0, 1.0)
}

