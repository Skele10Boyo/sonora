use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

use sonora_audio::{AudioAnalyzer, DspChain, EqBandCommand};
use sonora_core::{triple_buffer, AudioFrameSnapshot, BiquadFilterType, EqChannel, SoundfieldVenue};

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
fn audio_thread_hot_paths_perform_zero_heap_allocations() {
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut dsp = DspChain::new(48_000);
    let cmd = dsp.command_handle();
    let mut analyzer = AudioAnalyzer::new(48_000, tx);

    dsp.configure_venue_immediate(SoundfieldVenue::Hall1.default_params());
    cmd.set_reverb_wet(0.35);
    cmd.set_dbfb(true, 6.0);

    let mut block = [[0.0_f32; 2]; 512];
    for (i, f) in block.iter_mut().enumerate() {
        let s = (2.0 * std::f32::consts::PI * 220.0 * i as f32 / 48_000.0).sin() * 0.2;
        *f = [s, -s * 0.5];
    }

    // Warm up outside tracking window.
    dsp.process_stereo_in_place(&mut block);
    analyzer.process_stereo_frames(&block);

    ALLOC_COUNT.store(0, Ordering::SeqCst);
    TRACKING.store(true, Ordering::SeqCst);

    // Steady-state wet DSP + EQ command slewing + analysis + Shift+B panic bypass
    for step in 0..20 {
        if step == 5 {
            cmd.apply_eq_command(EqBandCommand::SetGraphicBand {
                band: 3,
                gain_db: 4.5,
            });
            cmd.apply_eq_command(EqBandCommand::SetParametricBand {
                channel: EqChannel::StereoLinked,
                band: 1,
                freq_hz: 320.0,
                gain_db: -3.0,
                q: 1.2,
                filter_type: BiquadFilterType::Peaking,
            });
            cmd.apply_eq_command(EqBandCommand::SetMidSideMode(true));
        }
        if step == 12 {
            dsp.trigger_panic_bypass();
        }
        dsp.process_stereo_in_place(&mut block);
        analyzer.process_stereo_frames(&block);
        let _ = rx.read();
    }

    TRACKING.store(false, Ordering::SeqCst);
    let allocs = ALLOC_COUNT.load(Ordering::SeqCst);
    assert_eq!(allocs, 0, "expected 0 audio-thread heap allocations, observed {allocs}");
}
