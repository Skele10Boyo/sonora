use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use sonora_core::{AcousticDvrRing, AudioFrameSnapshot, DVR_CAPACITY_FRAMES};

struct CountingAllocator;

static TRACKING: AtomicBool = AtomicBool::new(false);
static ALLOC_COUNT: AtomicUsize = AtomicUsize::new(0);

unsafe impl GlobalAlloc for CountingAllocator {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        if TRACKING.load(Ordering::Relaxed) {
            ALLOC_COUNT.fetch_add(1, Ordering::Relaxed);
        }
        System.alloc(layout)
    }

    unsafe fn dealloc(&self, ptr: *mut u8, layout: Layout) {
        System.dealloc(ptr, layout)
    }

    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        if TRACKING.load(Ordering::Relaxed) {
            ALLOC_COUNT.fetch_add(1, Ordering::Relaxed);
        }
        System.alloc_zeroed(layout)
    }

    unsafe fn realloc(&self, ptr: *mut u8, layout: Layout, new_size: usize) -> *mut u8 {
        if TRACKING.load(Ordering::Relaxed) {
            ALLOC_COUNT.fetch_add(1, Ordering::Relaxed);
        }
        System.realloc(ptr, layout, new_size)
    }
}

#[global_allocator]
static GLOBAL: CountingAllocator = CountingAllocator;

#[test]
fn dvr_ring_steady_state_performs_zero_heap_allocations() {
    let mut ring = AcousticDvrRing::new();
    let mut snap = AudioFrameSnapshot::default();
    snap.short_term_lufs = -14.0;
    snap.true_peak_dbfs = -1.2;

    // Warm up outside tracking window.
    ring.ingest_frame(&snap);
    let _ = ring.timeline_view(false);

    ALLOC_COUNT.store(0, Ordering::SeqCst);
    TRACKING.store(true, Ordering::SeqCst);

    for seq in 0..(DVR_CAPACITY_FRAMES as u64 * 2 + 300) {
        snap.frame_seq = seq;
        snap.true_peak_dbfs = if seq % 500 == 0 { -0.1 } else { -2.4 };
        let _ = ring.ingest_frame(&snap);
        if seq == 4_200 {
            ring.toggle_freeze();
            ring.step_chronological(-60);
            ring.step_chronological(1);
            ring.scrub_to_norm_01(0.65);
            let _ = ring.timeline_view(true);
            ring.resume_live();
        }
    }
    let final_view = ring.timeline_view(false);

    TRACKING.store(false, Ordering::SeqCst);
    let allocs = ALLOC_COUNT.load(Ordering::SeqCst);
    assert_eq!(allocs, 0, "expected 0 DVR steady-state allocations, saw {allocs}");
    assert_eq!(final_view.len, DVR_CAPACITY_FRAMES);
    assert!(final_view.clip_count() > 0);
}
