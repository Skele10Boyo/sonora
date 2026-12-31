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

    // Also verify zero allocations across multi-format/channel conversion, decimation,
    // TestSignalGenerator, and AudioWorkerCore::tick_worker.
    let (tx2, mut rx2) = triple_buffer(AudioFrameSnapshot::default());
    let ring = std::sync::Arc::new(sonora_audio::SpscStereoRingBuffer::with_capacity_pow2(4096));
    let last_cb = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(100));
    let (mut core, _cmd2) = sonora_audio::AudioWorkerCore::new(96_000, std::sync::Arc::clone(&ring), std::sync::Arc::clone(&last_cb), tx2);
    let i32_8ch = [100_000_i32; 8 * 64];
    let mut conv_out = [[0.0_f32; 2]; 64];
    let mut dec = sonora_audio::StereoDecimator::new(96_000);
    let mut dec_out = [[0.0_f32; 2]; 64];
    let mut tgen = sonora_audio::TestSignalGenerator::new(48_000, sonora_core::TestSignalMode::MusicPulse);
    let mut tbuf = [[0.0_f32; 2]; 256];

    // Warm up outside tracking window.
    core.tick_worker(1_000, 1.0 / 60.0, sonora_core::TestSignalMode::MusicPulse, 0.0);

    ALLOC_COUNT.store(0, Ordering::SeqCst);
    TRACKING.store(true, Ordering::SeqCst);
    for step in 0..20_u64 {
        let n = sonora_audio::convert_interleaved_chunk_to_stereo(&i32_8ch, 8, 1.0, &mut conv_out);
        let _ = dec.process(&conv_out[..n], &mut dec_out);
        tgen.fill_stereo(&mut tbuf);
        ring.push_frames(&conv_out[..n]);
        last_cb.store(1_000 + step * 10_000_000, Ordering::Release);
        core.tick_worker(
            1_000 + step * 10_000_000,
            1.0 / 60.0,
            if step < 10 {
                sonora_core::TestSignalMode::Off
            } else {
                sonora_core::TestSignalMode::MusicPulse
            },
            3.0,
        );
        let _ = rx2.read();
    }
    TRACKING.store(false, Ordering::SeqCst);
    let allocs2 = ALLOC_COUNT.load(Ordering::SeqCst);
    assert_eq!(allocs2, 0, "expected 0 capture-worker heap allocations, observed {allocs2}");

    // Explicitly verify standalone MultirateIec61260Bank + HPSS + sample-rate-adaptive path
    let mut iec = sonora_audio::MultirateIec61260Bank::new(48_000);
    iec.process_block(&block);
    iec.commit_hpss_frame();
    ALLOC_COUNT.store(0, Ordering::SeqCst);
    TRACKING.store(true, Ordering::SeqCst);
    for _ in 0..16 {
        iec.process_block(&block);
        iec.commit_hpss_frame();
    }
    iec.ensure_sample_rate(96_000);
    iec.process_block(&block);
    iec.commit_hpss_frame();
    TRACKING.store(false, Ordering::SeqCst);
    let allocs3 = ALLOC_COUNT.load(Ordering::SeqCst);
    assert_eq!(allocs3, 0, "expected 0 IEC 61260 / HPSS heap allocations, observed {allocs3}");

    // Explicitly verify standalone LoudnessMasteringMeter + sample-rate-adaptive path
    let mut loud = sonora_audio::LoudnessMasteringMeter::new(48_000);
    for &[l, r] in &block {
        loud.step_sample(l as f64, r as f64);
    }
    let _ = loud.commit_hop(0, block.len());
    ALLOC_COUNT.store(0, Ordering::SeqCst);
    TRACKING.store(true, Ordering::SeqCst);
    for _ in 0..16 {
        for &[l, r] in &block {
            loud.step_sample(l as f64, r as f64);
        }
        let _ = loud.commit_hop(0, block.len());
    }
    loud.ensure_sample_rate(96_000);
    for &[l, r] in &block {
        loud.step_sample(l as f64, r as f64);
    }
    let _ = loud.commit_hop(0, block.len());
    TRACKING.store(false, Ordering::SeqCst);
    let allocs4 = ALLOC_COUNT.load(Ordering::SeqCst);
    assert_eq!(allocs4, 0, "expected 0 LoudnessMasteringMeter heap allocations, observed {allocs4}");

    // Explicitly verify standalone ScopeTriggerEngine + sample-rate-adaptive path
    let mut scope = sonora_audio::ScopeTriggerEngine::new(48_000);
    let mut scope_snap = AudioFrameSnapshot::default();
    for &[l, r] in &block {
        scope.step_sample(l, r);
    }
    scope.commit_hop_into(0, &mut scope_snap);
    ALLOC_COUNT.store(0, Ordering::SeqCst);
    TRACKING.store(true, Ordering::SeqCst);
    for _ in 0..16 {
        for &[l, r] in &block {
            scope.step_sample(l, r);
        }
        scope.commit_hop_into(0, &mut scope_snap);
    }
    scope.ensure_sample_rate(96_000);
    for &[l, r] in &block {
        scope.step_sample(l, r);
    }
    scope.commit_hop_into(0, &mut scope_snap);
    TRACKING.store(false, Ordering::SeqCst);
    let allocs5 = ALLOC_COUNT.load(Ordering::SeqCst);
    assert_eq!(allocs5, 0, "expected 0 ScopeTriggerEngine heap allocations, observed {allocs5}");
}
