use crate::math::{fin0, sanitize_signed_zero_eps};
use crate::snapshot::AudioFrameSnapshot;

pub const DVR_CAPACITY_FRAMES: usize = 3_600;
pub const DVR_FRAME_RATE_HZ: f32 = 60.0;
pub const DVR_CLIP_THRESHOLD_DBTP: f32 = -0.3;
pub const DVR_CLIP_WORDS: usize = (DVR_CAPACITY_FRAMES + 63) / 64;

/// Lightweight, allocation-free UI projection of `AcousticDvrRing` state.
/// Stores clip history as a compact bitset indexed chronologically back from newest (`0` = LIVE).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct DvrTimelineView {
    pub is_live: bool,
    pub hover_datum_zone: bool,
    pub len: usize,
    pub cursor_frames_back: usize,
    pub clip_bits_from_newest: [u64; DVR_CLIP_WORDS],
}

impl Default for DvrTimelineView {
    fn default() -> Self {
        Self {
            is_live: true,
            hover_datum_zone: false,
            len: 0,
            cursor_frames_back: 0,
            clip_bits_from_newest: [0; DVR_CLIP_WORDS],
        }
    }
}

impl DvrTimelineView {
    /// Visible when frozen/scrubbing, or when hovering the lower 44 px datum zone while UI is awake.
    #[inline]
    pub fn is_rule_visible(&self, bar_opacity: f32) -> bool {
        !self.is_live || (self.hover_datum_zone && bar_opacity > 0.05)
    }

    #[inline]
    pub fn clip_at_frames_back(&self, frames_back: usize) -> bool {
        if frames_back >= self.len || frames_back >= DVR_CAPACITY_FRAMES {
            return false;
        }
        let word = frames_back / 64;
        let bit = frames_back % 64;
        ((self.clip_bits_from_newest[word] >> bit) & 1) != 0
    }

    /// Normalized timeline position in `[0.0, 1.0]` (`0.0 = -60.0s`, `1.0 = LIVE`).
    #[inline]
    pub fn playhead_norm_01(&self) -> f32 {
        if self.is_live {
            1.0
        } else {
            (1.0 - self.cursor_frames_back as f32 / (DVR_CAPACITY_FRAMES - 1) as f32)
                .clamp(0.0, 1.0)
        }
    }

    #[inline]
    pub fn offset_seconds(&self) -> f32 {
        -(self.cursor_frames_back as f32 / DVR_FRAME_RATE_HZ)
    }

    pub fn clip_count(&self) -> usize {
        self.clip_bits_from_newest
            .iter()
            .map(|w| w.count_ones() as usize)
            .sum()
    }
}

/// Formats a DVR timeline offset into an invariant zero-jitter tabular badge:
/// `"[ DVR   0.0s ]"` .. `"[ DVR -14.2s ]"` .. `"[ DVR -60.0s ]"`.
pub fn format_dvr_badge_tabular(offset_sec: f32) -> String {
    let clamped = fin0(offset_sec).clamp(-60.0, 0.0);
    let clean = sanitize_signed_zero_eps(clamped, 0.05);
    format!("[ DVR {clean:5.1}s ]")
}

/// Pre-allocated `3,600`-frame (`60.0s @ 60 Hz`) circular telemetry history buffer.
/// Performs strictly zero heap allocations after construction.
pub struct AcousticDvrRing {
    slots: Box<[AudioFrameSnapshot]>,
    clip_flags: Box<[bool]>,
    write_head: usize,
    len: usize,
    is_live: bool,
    cursor_frames_back: usize,
    fallback_snapshot: AudioFrameSnapshot,
}

impl Default for AcousticDvrRing {
    fn default() -> Self {
        Self::new()
    }
}

impl AcousticDvrRing {
    pub fn new() -> Self {
        let mut slots = Vec::with_capacity(DVR_CAPACITY_FRAMES);
        for _ in 0..DVR_CAPACITY_FRAMES {
            slots.push(AudioFrameSnapshot::default());
        }
        let clip_flags = vec![false; DVR_CAPACITY_FRAMES].into_boxed_slice();
        Self {
            slots: slots.into_boxed_slice(),
            clip_flags,
            write_head: 0,
            len: 0,
            is_live: true,
            cursor_frames_back: 0,
            fallback_snapshot: AudioFrameSnapshot::default(),
        }
    }

    /// Total heap + struct memory footprint in bytes.
    pub fn footprint_bytes(&self) -> usize {
        std::mem::size_of::<Self>()
            + self.slots.len() * std::mem::size_of::<AudioFrameSnapshot>()
            + self.clip_flags.len() * std::mem::size_of::<bool>()
    }

    #[inline]
    pub fn capacity(&self) -> usize {
        DVR_CAPACITY_FRAMES
    }

    #[inline]
    pub fn len(&self) -> usize {
        self.len
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    #[inline]
    pub fn is_live(&self) -> bool {
        self.is_live
    }

    #[inline]
    pub fn cursor_frames_back(&self) -> usize {
        self.cursor_frames_back
    }

    #[inline]
    fn slot_index_for_frames_back(&self, frames_back: usize) -> Option<usize> {
        if self.len == 0 || frames_back >= self.len {
            return None;
        }
        let newest = (self.write_head + DVR_CAPACITY_FRAMES - 1) % DVR_CAPACITY_FRAMES;
        Some((newest + DVR_CAPACITY_FRAMES - frames_back) % DVR_CAPACITY_FRAMES)
    }

    /// Writes a live telemetry snapshot into the ring buffer with zero heap allocations.
    pub fn push_live_frame(&mut self, snap: &AudioFrameSnapshot) {
        let slot = &mut self.slots[self.write_head];
        slot.clone_from(snap);
        slot.sanitize_in_place();
        self.clip_flags[self.write_head] = slot.true_peak_dbfs >= DVR_CLIP_THRESHOLD_DBTP;
        self.write_head = (self.write_head + 1) % DVR_CAPACITY_FRAMES;
        if self.len < DVR_CAPACITY_FRAMES {
            self.len += 1;
        }
    }

    /// Standard per-frame entry point: appends incoming frame when `LIVE`, holds the frozen
    /// `3,600`-frame timeline stationary while scrubbing, and returns the frame to display.
    pub fn ingest_frame(&mut self, incoming: &AudioFrameSnapshot) -> &AudioFrameSnapshot {
        if self.is_live {
            self.push_live_frame(incoming);
            self.cursor_frames_back = 0;
        }
        self.active_snapshot()
    }

    pub fn active_snapshot(&self) -> &AudioFrameSnapshot {
        if self.len == 0 {
            return &self.fallback_snapshot;
        }
        let back = if self.is_live {
            0
        } else {
            self.cursor_frames_back.min(self.len - 1)
        };
        let idx = self
            .slot_index_for_frames_back(back)
            .expect("len > 0 guarantees valid slot");
        &self.slots[idx]
    }

    pub fn snapshot_at_frames_back(&self, frames_back: usize) -> Option<&AudioFrameSnapshot> {
        let idx = self.slot_index_for_frames_back(frames_back)?;
        Some(&self.slots[idx])
    }

    pub fn clip_at_frames_back(&self, frames_back: usize) -> bool {
        self.slot_index_for_frames_back(frames_back)
            .is_some_and(|idx| self.clip_flags[idx])
    }

    pub fn toggle_freeze(&mut self) {
        if self.is_live {
            self.is_live = false;
            self.cursor_frames_back = 0;
        } else {
            self.resume_live();
        }
    }

    pub fn freeze_at_frames_back(&mut self, frames_back: usize) {
        self.is_live = false;
        self.cursor_frames_back = frames_back.min(self.len.saturating_sub(1));
    }

    pub fn freeze_at_seconds_back(&mut self, seconds_back: f32) {
        let frames = (fin0(seconds_back).max(0.0) * DVR_FRAME_RATE_HZ).round() as usize;
        self.freeze_at_frames_back(frames);
    }

    pub fn scrub_to_norm_01(&mut self, u_01: f32) {
        let u = fin0(u_01).clamp(0.0, 1.0);
        let back = ((1.0 - u) * (DVR_CAPACITY_FRAMES - 1) as f32).round() as usize;
        self.freeze_at_frames_back(back);
    }

    /// Steps chronologically (`-1` = one frame back into the past, `+1` = one frame forward toward LIVE).
    pub fn step_chronological(&mut self, delta_frames: isize) {
        if self.is_live {
            self.is_live = false;
            self.cursor_frames_back = 0;
        }
        let max_back = self.len.saturating_sub(1);
        if delta_frames < 0 {
            let step = delta_frames.unsigned_abs();
            self.cursor_frames_back = self.cursor_frames_back.saturating_add(step).min(max_back);
        } else {
            self.cursor_frames_back = self
                .cursor_frames_back
                .saturating_sub(delta_frames as usize);
        }
    }

    pub fn resume_live(&mut self) {
        self.is_live = true;
        self.cursor_frames_back = 0;
    }

    /// Packs historical clip flags into a stack-allocated bitset (`0` heap allocations).
    pub fn timeline_view(&self, hover_datum_zone: bool) -> DvrTimelineView {
        let mut clip_bits = [0u64; DVR_CLIP_WORDS];
        if self.len > 0 {
            let newest = (self.write_head + DVR_CAPACITY_FRAMES - 1) % DVR_CAPACITY_FRAMES;
            for back in 0..self.len {
                let idx = (newest + DVR_CAPACITY_FRAMES - back) % DVR_CAPACITY_FRAMES;
                if self.clip_flags[idx] {
                    clip_bits[back / 64] |= 1u64 << (back % 64);
                }
            }
        }
        DvrTimelineView {
            is_live: self.is_live,
            hover_datum_zone,
            len: self.len,
            cursor_frames_back: if self.is_live {
                0
            } else {
                self.cursor_frames_back.min(self.len.saturating_sub(1))
            },
            clip_bits_from_newest: clip_bits,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dvr_ring_wraparound_clips_and_scrub_controls() {
        let mut ring = AcousticDvrRing::new();
        assert!(ring.is_empty());
        assert!(ring.is_live());

        let mut snap = AudioFrameSnapshot::default();
        for seq in 0..5_000u64 {
            snap.frame_seq = seq;
            snap.true_peak_dbfs = if seq == 4_148 || seq == 4_999 {
                -0.30
            } else if seq == 4_147 {
                -0.31
            } else {
                -6.0
            };
            ring.push_live_frame(&snap);
        }

        assert_eq!(ring.len(), DVR_CAPACITY_FRAMES);
        assert_eq!(ring.active_snapshot().frame_seq, 4_999);
        assert_eq!(ring.snapshot_at_frames_back(0).unwrap().frame_seq, 4_999);
        assert_eq!(
            ring.snapshot_at_frames_back(DVR_CAPACITY_FRAMES - 1)
                .unwrap()
                .frame_seq,
            5_000 - DVR_CAPACITY_FRAMES as u64
        );
        assert!(ring.snapshot_at_frames_back(DVR_CAPACITY_FRAMES).is_none());

        assert!(ring.clip_at_frames_back(0)); // seq 4999 == -0.30
        assert!(ring.clip_at_frames_back(851)); // seq 4148 == -0.30
        assert!(!ring.clip_at_frames_back(852)); // seq 4147 == -0.31

        let view = ring.timeline_view(false);
        assert_eq!(view.clip_count(), 2);
        assert!(view.clip_at_frames_back(851));
        assert!(!view.clip_at_frames_back(852));
        assert!(!view.is_rule_visible(1.0));

        // Freeze holds timeline stationary while new live frames arrive
        ring.freeze_at_seconds_back(14.2);
        let frozen_seq = ring.active_snapshot().frame_seq;
        assert_eq!(frozen_seq, 4_999 - 852);
        let mut later = AudioFrameSnapshot::default();
        later.frame_seq = 99_999;
        later.true_peak_dbfs = 0.2;
        assert_eq!(ring.ingest_frame(&later).frame_seq, frozen_seq);

        ring.step_chronological(1);
        assert_eq!(ring.active_snapshot().frame_seq, frozen_seq + 1);
        assert!(ring.clip_at_frames_back(ring.cursor_frames_back()));

        ring.step_chronological(-60);
        assert_eq!(ring.cursor_frames_back(), 851 + 60);

        ring.scrub_to_norm_01(0.0);
        assert_eq!(ring.cursor_frames_back(), DVR_CAPACITY_FRAMES - 1);
        ring.scrub_to_norm_01(1.0);
        assert_eq!(ring.cursor_frames_back(), 0);

        let frozen_view = ring.timeline_view(false);
        assert!(frozen_view.is_rule_visible(0.0));

        ring.resume_live();
        assert!(ring.is_live());
        assert_eq!(ring.ingest_frame(&later).frame_seq, 99_999);
    }

    #[test]
    fn dvr_badge_tabular_has_invariant_length_and_no_negative_zero() {
        for v in [0.0_f32, -0.0, -0.04, -4.2, -14.2, -59.99, -60.0, -120.0, f32::NAN] {
            let s = format_dvr_badge_tabular(v);
            assert_eq!(s.len(), 14, "unexpected badge len for {v}: {s:?}");
            assert!(!s.contains("-0.0"), "found -0.0 in {s:?}");
        }
        assert_eq!(format_dvr_badge_tabular(-14.2), "[ DVR -14.2s ]");
        assert_eq!(format_dvr_badge_tabular(-0.0), "[ DVR   0.0s ]");
        assert_eq!(format_dvr_badge_tabular(-60.0), "[ DVR -60.0s ]");
    }
}
