use sonora_core::{fin0, GhostReferenceMode, SoundfieldVenue};

use crate::dock::StudioLayout;
use crate::primitives::{UiRect, AUDIO_MENU_MAX_ROWS, AUDIO_MENU_ROW_H};

/// Returns `true` when an audio source label belongs in `System Output Loopback`.
pub fn is_loopback_audio_source(label: &str) -> bool {
    let lo = label.to_ascii_lowercase();
    !(lo.contains("[input]") || lo.contains("microphone") || lo.contains("line in") || lo.contains("mic "))
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum AudioMenuEntry {
    GroupHeader { rect: UiRect, title: &'static str },
    DeviceRow { rect: UiRect, source_idx: usize },
}

/// Builds grouped `System Output Loopback` + `Audio Input` rows for the Audio Source popover.
pub fn audio_popover_entries(
    menu: UiRect,
    sources: &[String],
    scroll: usize,
    dpi: f32,
) -> Vec<AudioMenuEntry> {
    let d = dpi.clamp(1.0, 4.0);
    let vis = audio_dropdown_visible_rows(sources.len());
    let max_scroll = sources.len().saturating_sub(vis);
    let start = scroll.min(max_scroll);

    let mut loopback_idxs = Vec::new();
    let mut input_idxs = Vec::new();
    for (idx, s) in sources.iter().enumerate().skip(start).take(vis) {
        if is_loopback_audio_source(s) {
            loopback_idxs.push(idx);
        } else {
            input_idxs.push(idx);
        }
    }

    let hdr_h = (22.0 * d).round();
    let row_pitch = (AUDIO_MENU_ROW_H * d).round();
    let row_h = (row_pitch - (2.0 * d).round()).max(24.0);
    let pad_x = (8.0 * d).round();
    let inner_w = (menu.w - pad_x * 2.0).max(40.0);
    let mut y = menu.y + (34.0 * d).round();
    let max_y = menu.bottom() - (46.0 * d).round();

    let mut entries = Vec::with_capacity(loopback_idxs.len() + input_idxs.len() + 2);
    if !loopback_idxs.is_empty() && y + hdr_h <= max_y {
        entries.push(AudioMenuEntry::GroupHeader {
            rect: UiRect::new(menu.x + pad_x, y, inner_w, hdr_h),
            title: "System Output Loopback",
        });
        y += hdr_h;
        for idx in loopback_idxs {
            if y + row_h > max_y {
                break;
            }
            entries.push(AudioMenuEntry::DeviceRow {
                rect: UiRect::new(menu.x + pad_x, y, inner_w, row_h),
                source_idx: idx,
            });
            y += row_pitch;
        }
    }
    if !input_idxs.is_empty() && y + hdr_h <= max_y {
        if !entries.is_empty() {
            y += (4.0 * d).round();
        }
        entries.push(AudioMenuEntry::GroupHeader {
            rect: UiRect::new(menu.x + pad_x, y, inner_w, hdr_h),
            title: "Audio Input",
        });
        y += hdr_h;
        for idx in input_idxs {
            if y + row_h > max_y {
                break;
            }
            entries.push(AudioMenuEntry::DeviceRow {
                rect: UiRect::new(menu.x + pad_x, y, inner_w, row_h),
                source_idx: idx,
            });
            y += row_pitch;
        }
    }
    entries
}

/// Live 3D-anchored diegetic control callout state (`12 mm` elbow leader + Swiss micro-tag).
#[derive(Clone, Debug)]
pub struct DiegeticCalloutState {
    pub control_name: String,
    pub label: String,
    pub value_text: String,
    pub normalized_value: f32,
    pub is_rotary: bool,
    pub is_bipolar: bool,
    pub anchor_px: (f32, f32),
    pub knob_radius_px: f32,
    pub step_12mm_px: f32,
    pub engaged: bool,
    pub fade_elapsed_sec: f32,
    pub opacity: f32,
}

impl DiegeticCalloutState {
    pub fn engaged_now(
        control_name: String,
        label: String,
        value_text: String,
        normalized_value: f32,
        is_rotary: bool,
        is_bipolar: bool,
        anchor_px: (f32, f32),
        knob_radius_px: f32,
        step_12mm_px: f32,
    ) -> Self {
        Self {
            control_name,
            label,
            value_text,
            normalized_value: fin0(normalized_value).clamp(0.0, 1.0),
            is_rotary,
            is_bipolar,
            anchor_px,
            knob_radius_px: knob_radius_px.clamp(8.0, 88.0),
            step_12mm_px: step_12mm_px.clamp(14.0, 46.0),
            engaged: true,
            fade_elapsed_sec: 0.0,
            opacity: 1.0,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct DiegeticCalloutLayout {
    pub tag_rect: UiRect,
    pub anchor_start_px: (f32, f32),
    pub elbow_px: (f32, f32),
    pub tag_attach_px: (f32, f32),
    pub knob_center_px: (f32, f32),
    pub arc_radius_px: f32,
}

/// Computes a viewport-clamped `12 mm` elbow leader that avoids the Floating Command Dock,
/// top-right `Tune ▾` popover, and bottom `E` Mastering DSP Drawer.
pub fn compute_diegetic_callout_layout(
    width: u32,
    height: u32,
    studio_layout: &StudioLayout,
    bar_opacity: f32,
    callout: &DiegeticCalloutState,
) -> DiegeticCalloutLayout {
    let w = width.max(320) as f32;
    let h = height.max(320) as f32;
    let margin = 12.0_f32;
    let safe_top = if bar_opacity > 0.01 {
        studio_layout.top_bar_bounds.bottom() + 8.0
    } else {
        margin
    };
    let bottom_drawer = studio_layout.tuning_drawer_rect.filter(|tr| tr.y > h * 0.55);
    let top_popover = studio_layout.tuning_drawer_rect.filter(|tr| tr.y <= h * 0.55);
    let safe_bottom = bottom_drawer
        .map(|tr| tr.y - 10.0)
        .unwrap_or(h - margin)
        .max(safe_top + 40.0);

    let full_text_len = callout.label.chars().count() + 3 + callout.value_text.chars().count();
    let tag_w = (full_text_len as f32 * 7.6 + 26.0).clamp(112.0, (w - margin * 2.0).min(280.0));
    let tag_h = 26.0_f32;

    let ax = fin0(callout.anchor_px.0).clamp(margin, w - margin);
    let ay = fin0(callout.anchor_px.1).clamp(safe_top + 2.0, safe_bottom - 2.0);
    let arc_r = (callout.knob_radius_px + 6.0).clamp(14.0, 94.0);
    let step = callout.step_12mm_px.clamp(16.0, 42.0);

    let horiz_need = step * 0.85 + 14.0 + tag_w;
    let go_right = ax + horiz_need <= w - margin || (ax - horiz_need < margin && ax <= w * 0.5);
    let dx_dir = if go_right { 1.0_f32 } else { -1.0_f32 };

    let vert_need = step * 0.72 + tag_h * 0.5;
    let go_up = ay - vert_need >= safe_top;
    let dy_dir = if go_up { -1.0_f32 } else { 1.0_f32 };

    let start_offset = if callout.is_rotary { arc_r + 1.5 } else { 6.0 };
    let anchor_start = (
        (ax + dx_dir * start_offset * 0.72).clamp(margin, w - margin),
        (ay + dy_dir * start_offset * 0.69).clamp(safe_top, safe_bottom),
    );
    let elbow_x = (anchor_start.0 + dx_dir * step * 0.72).clamp(margin + 6.0, w - margin - 6.0);
    let elbow_y = (anchor_start.1 + dy_dir * step * 0.68)
        .clamp(safe_top + tag_h * 0.5, safe_bottom - tag_h * 0.5);

    let shelf_len = 14.0_f32;
    let raw_tag_x = if go_right {
        elbow_x + shelf_len
    } else {
        elbow_x - shelf_len - tag_w
    };
    let mut tag_x = raw_tag_x.clamp(margin, (w - margin - tag_w).max(margin));
    let mut tag_y = (elbow_y - tag_h * 0.5).clamp(safe_top, (safe_bottom - tag_h).max(safe_top));

    if let Some(pop) = top_popover {
        let cand = UiRect::new(tag_x, tag_y, tag_w, tag_h);
        if cand.intersects(pop) {
            if pop.x - 10.0 - tag_w >= margin {
                tag_x = pop.x - 10.0 - tag_w;
            } else if pop.bottom() + 10.0 + tag_h <= safe_bottom {
                tag_y = pop.bottom() + 10.0;
            } else {
                tag_x = (pop.x - 10.0 - tag_w).max(margin);
            }
        }
    }

    let tag_rect = UiRect::new(tag_x, tag_y, tag_w, tag_h);
    let attach_x = if go_right { tag_rect.x } else { tag_rect.right() };
    let attach_y = tag_rect.y + tag_rect.h * 0.5;

    DiegeticCalloutLayout {
        tag_rect,
        anchor_start_px: anchor_start,
        elbow_px: (elbow_x, attach_y),
        tag_attach_px: (attach_x, attach_y),
        knob_center_px: (ax, ay),
        arc_radius_px: arc_r,
    }
}

#[derive(Clone, Debug, PartialEq)]
pub struct WatchmakerTierCallout {
    pub tier_label: String,
    pub detail_text: String,
    pub anchor_px: (f32, f32),
}

#[derive(Clone, Copy, Debug)]
pub struct WatchmakerCalloutLayout {
    pub tag_rect: UiRect,
    pub anchor_start_px: (f32, f32),
    pub elbow_px: (f32, f32),
    pub tag_attach_px: (f32, f32),
}

pub fn audio_dropdown_visible_rows(source_count: usize) -> usize {
    source_count.clamp(1, AUDIO_MENU_MAX_ROWS)
}

/// Returns the non-overlapping row slot geometry inside the Audio Source popover.
pub fn audio_dropdown_row_rect(menu: UiRect, vis_idx: usize) -> UiRect {
    let dpi = (menu.w / 360.0).clamp(1.0, 2.5);
    let pitch = (AUDIO_MENU_ROW_H * dpi).round();
    UiRect::new(
        menu.x + (8.0 * dpi).round(),
        menu.y + (34.0 * dpi).round() + vis_idx as f32 * pitch,
        (menu.w - (16.0 * dpi).round()).max(40.0),
        (pitch - (2.0 * dpi).round()).max(24.0),
    )
}

pub fn test_dropdown_row_rect(menu: UiRect, idx: usize) -> UiRect {
    let dpi = (menu.w / 240.0).clamp(1.0, 2.5);
    let pitch = (AUDIO_MENU_ROW_H * dpi).round();
    UiRect::new(
        menu.x + (6.0 * dpi).round(),
        menu.y + (32.0 * dpi).round() + idx as f32 * pitch,
        (menu.w - (12.0 * dpi).round()).max(40.0),
        (pitch - (2.0 * dpi).round()).max(24.0),
    )
}

pub fn tuning_param_slider_rect_dpi(drawer: UiRect, index: usize, dpi: f32) -> UiRect {
    let d = dpi.clamp(1.0, 4.0);
    let pad_x = (18.0 * d).round();
    let y = drawer.y + ((102.0 + index as f32 * 50.0) * d).round();
    UiRect::new(
        drawer.x + pad_x,
        y,
        (drawer.w - pad_x * 2.0).max(40.0),
        (6.0 * d).round().max(6.0),
    )
}

pub fn tuning_param_slider_rect(drawer: UiRect, index: usize) -> UiRect {
    let dpi = if drawer.w > 400.0 && drawer.h > 420.0 {
        (drawer.w / 340.0).clamp(1.0, 4.0)
    } else {
        1.0
    };
    tuning_param_slider_rect_dpi(drawer, index, dpi)
}

pub fn dsp_bypass_button_rect(drawer: UiRect) -> UiRect {
    if drawer.w >= 680.0 {
        UiRect::new(drawer.x + 18.0, drawer.y + 42.0, 148.0, 24.0)
    } else {
        UiRect::new(drawer.x + 14.0, drawer.y + 38.0, 150.0_f32.min(drawer.w - 28.0), 22.0)
    }
}

pub const DSP_DRAWER_VENUES: [SoundfieldVenue; 6] = [
    SoundfieldVenue::Bypass,
    SoundfieldVenue::Hall1,
    SoundfieldVenue::OperaHouse,
    SoundfieldVenue::JazzClub,
    SoundfieldVenue::Church,
    SoundfieldVenue::Studio,
];

#[inline]
fn dsp_split_x(drawer: UiRect) -> f32 {
    drawer.x + drawer.w * 0.49
}

pub fn dsp_venue_pill_rect(drawer: UiRect, idx: usize) -> Option<UiRect> {
    if drawer.w < 680.0 || idx >= DSP_DRAWER_VENUES.len() {
        return None;
    }
    let start_x = drawer.x + 174.0;
    let end_x = dsp_split_x(drawer) - 10.0;
    let gap = 4.0_f32;
    let avail = (end_x - start_x).max(0.0);
    let pill_w = ((avail - gap * 5.0) / 6.0).max(36.0);
    Some(UiRect::new(
        start_x + idx as f32 * (pill_w + gap),
        drawer.y + 42.0,
        pill_w,
        24.0,
    ))
}

pub fn dsp_ref_chip_rect(drawer: UiRect, idx: usize) -> UiRect {
    let i = idx.min(GhostReferenceMode::ALL.len() - 1);
    let gap = 4.0_f32;
    if drawer.w >= 680.0 {
        let start_x = dsp_split_x(drawer) + 12.0;
        let avail = (drawer.right() - 18.0 - start_x).max(100.0);
        let cw = (avail - gap * 4.0) / 5.0;
        UiRect::new(start_x + i as f32 * (cw + gap), drawer.y + 42.0, cw, 24.0)
    } else {
        let start_x = drawer.x + 14.0;
        let avail = (drawer.w - 28.0).max(100.0);
        let cw = (avail - gap * 4.0) / 5.0;
        UiRect::new(start_x + i as f32 * (cw + gap), drawer.y + 66.0, cw, 20.0)
    }
}

pub fn dsp_eq_band_rect(drawer: UiRect, band: usize) -> UiRect {
    let gap = 6.0_f32;
    if drawer.w >= 680.0 {
        let start_x = drawer.x + 18.0;
        let end_x = dsp_split_x(drawer) - 10.0;
        let usable_w = (end_x - start_x - gap * 9.0).max(100.0);
        let bw = usable_w / 10.0;
        let top_y = drawer.y + 78.0;
        let h = (drawer.bottom() - 26.0 - top_y).max(40.0);
        UiRect::new(start_x + band.min(9) as f32 * (bw + gap), top_y, bw, h)
    } else {
        let pad_x = 14.0_f32;
        let usable_w = (drawer.w - pad_x * 2.0 - gap * 9.0).max(100.0);
        let bw = usable_w / 10.0;
        let top_y = drawer.y + 92.0;
        let h = 42.0_f32;
        UiRect::new(drawer.x + pad_x + band.min(9) as f32 * (bw + gap), top_y, bw, h)
    }
}

pub fn dsp_ghost_graph_rect(drawer: UiRect) -> UiRect {
    if drawer.w >= 680.0 {
        let x = dsp_split_x(drawer) + 12.0;
        let w = (drawer.right() - 18.0 - x).max(120.0);
        let y = drawer.y + 78.0;
        let h = (drawer.bottom() - 16.0 - y).max(60.0);
        UiRect::new(x, y, w, h)
    } else {
        let x = drawer.x + 14.0;
        let w = (drawer.w - 28.0).max(100.0);
        let y = drawer.y + 150.0;
        let h = (drawer.bottom() - 10.0 - y).max(36.0);
        UiRect::new(x, y, w, h)
    }
}

pub fn compute_watchmaker_callouts_layout(
    width: u32,
    height: u32,
    studio_layout: &StudioLayout,
    bar_opacity: f32,
    active_knob_callout: Option<&DiegeticCalloutLayout>,
    tiers: &[WatchmakerTierCallout; 3],
) -> [WatchmakerCalloutLayout; 3] {
    let w = width.max(320) as f32;
    let h = height.max(320) as f32;
    let margin = 12.0_f32;
    let safe_top = if bar_opacity > 0.01 || studio_layout.dvr_track_rect.is_some() {
        studio_layout.top_bar_bounds.bottom() + 10.0
    } else {
        margin
    };
    let bottom_drawer = studio_layout.tuning_drawer_rect.filter(|tr| tr.y > h * 0.55);
    let safe_bottom = bottom_drawer
        .map(|tr| tr.y - 10.0)
        .unwrap_or(h - margin)
        .max(safe_top + 86.0);

    let mut placed: Vec<UiRect> = Vec::with_capacity(4);
    if let Some(kc) = active_knob_callout {
        placed.push(kc.tag_rect);
    }

    let mut results = [WatchmakerCalloutLayout {
        tag_rect: UiRect::default(),
        anchor_start_px: (0.0, 0.0),
        elbow_px: (0.0, 0.0),
        tag_attach_px: (0.0, 0.0),
    }; 3];

    let gap_buf = 6.0_f32;
    for (i, tier) in tiers.iter().enumerate() {
        let char_len = tier.tier_label.chars().count() + 3 + tier.detail_text.chars().count();
        let tag_w = (char_len as f32 * 6.55 + 22.0).clamp(168.0, (w - margin * 2.0).min(278.0));
        let tag_h = 24.0_f32;

        let ax = fin0(tier.anchor_px.0).clamp(margin, w - margin);
        let ay = fin0(tier.anchor_px.1).clamp(safe_top + 4.0, safe_bottom - 4.0);

        let prefer_left = i == 0;
        let go_right = if prefer_left {
            ax - (tag_w + 68.0) < margin
        } else {
            ax + (tag_w + 60.0) <= w - margin
        };
        let dx_dir = if go_right { 1.0_f32 } else { -1.0_f32 };
        let y_bias = if h >= 720.0 {
            match i {
                0 => -68.0_f32,
                1 => 96.0_f32,
                _ => -136.0_f32,
            }
        } else {
            match i {
                0 => -50.0_f32,
                1 => 68.0_f32,
                _ => -88.0_f32,
            }
        };
        let x_gap = match i {
            0 => 64.0_f32,
            1 => 60.0_f32,
            _ => 24.0_f32,
        };

        let raw_x = if go_right {
            (ax + x_gap).clamp(margin, (w - margin - tag_w).max(margin))
        } else {
            (ax - x_gap - tag_w).clamp(margin, (w - margin - tag_w).max(margin))
        };
        let mut tag_y = (ay + y_bias - tag_h * 0.5).clamp(safe_top, (safe_bottom - tag_h).max(safe_top));

        for _ in 0..12 {
            let cand = UiRect::new(raw_x, tag_y, tag_w, tag_h);
            let mut hit: Option<UiRect> = None;
            for &prev in &placed {
                let padded = UiRect::new(
                    prev.x - gap_buf,
                    prev.y - gap_buf,
                    prev.w + gap_buf * 2.0,
                    prev.h + gap_buf * 2.0,
                );
                if cand.intersects(padded) {
                    hit = Some(prev);
                    break;
                }
            }
            let Some(prev) = hit else {
                break;
            };
            let push_down = prev.bottom() + gap_buf;
            let push_up = prev.y - gap_buf - tag_h;
            if push_down + tag_h <= safe_bottom {
                tag_y = push_down;
            } else if push_up >= safe_top {
                tag_y = push_up;
            } else {
                break;
            }
        }

        let tag_rect = UiRect::new(raw_x, tag_y, tag_w, tag_h);
        placed.push(tag_rect);
        let attach_x = if go_right { tag_rect.x } else { tag_rect.right() };
        let attach_y = tag_rect.y + tag_rect.h * 0.5;
        let elbow_x = (attach_x - dx_dir * 16.0).clamp(margin + 2.0, w - margin - 2.0);
        results[i] = WatchmakerCalloutLayout {
            tag_rect,
            anchor_start_px: (ax, ay),
            elbow_px: (elbow_x, attach_y),
            tag_attach_px: (attach_x, attach_y),
        };
    }

    results
}

