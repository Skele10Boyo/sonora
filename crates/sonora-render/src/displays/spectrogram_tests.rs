use std::f32::consts::TAU;
use std::sync::Arc;

use sonora_audio::AudioAnalyzer;
use sonora_core::{freq_to_reassigned_bin_f32, triple_buffer, AudioFrameSnapshot, PresetParamValue};

use crate::audio_gpu::HeadlessRenderContext;
use crate::displays::controller::DisplayController;
use crate::displays::spectrogram_compute::{
    SpectrogramController, SpectrogramPipelines, SPEC_FREQ_BINS, SPEC_HISTORY_COLS,
};

const SR: u32 = 48_000;

fn synthesize_sine_snapshot(
    freq_hz: f32,
    l_gain: f32,
    r_gain: f32,
    blocks: usize,
) -> AudioFrameSnapshot {
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SR, tx);
    let mut buf = [[0.0_f32; 2]; 1024];
    let mut phase_i = 0_u64;
    for _ in 0..blocks {
        for s in buf.iter_mut() {
            let v = (TAU * freq_hz * (phase_i as f32 / SR as f32)).sin();
            s[0] = v * l_gain;
            s[1] = v * r_gain;
            phase_i += 1;
        }
        analyzer.process_stereo_frames(&buf);
    }
    rx.read().clone()
}

fn read_history_rgba16f(
    ctrl: &SpectrogramController,
    device: &wgpu::Device,
    queue: &wgpu::Queue,
) -> Vec<[f32; 4]> {
    let bytes_per_row = SPEC_HISTORY_COLS * 8;
    let buf_size = (bytes_per_row as u64) * (SPEC_FREQ_BINS as u64);
    let read_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("spec_readback"),
        size: buf_size,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("spec_readback_enc"),
    });
    enc.copy_texture_to_buffer(
        wgpu::TexelCopyTextureInfo {
            texture: &ctrl.history_tex,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        wgpu::TexelCopyBufferInfo {
            buffer: &read_buf,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(bytes_per_row),
                rows_per_image: Some(SPEC_FREQ_BINS),
            },
        },
        wgpu::Extent3d {
            width: SPEC_HISTORY_COLS,
            height: SPEC_FREQ_BINS,
            depth_or_array_layers: 1,
        },
    );
    queue.submit(Some(enc.finish()));
    let slice = read_buf.slice(..);
    let (tx, rx) = std::sync::mpsc::channel();
    slice.map_async(wgpu::MapMode::Read, move |res| {
        let _ = tx.send(res);
    });
    let _ = device.poll(wgpu::PollType::wait_indefinitely());
    rx.recv().unwrap().unwrap();
    let data = slice.get_mapped_range().unwrap();
    let words: &[u16] = bytemuck::cast_slice(&data);
    let mut out = Vec::with_capacity((SPEC_HISTORY_COLS * SPEC_FREQ_BINS) as usize);
    for c in words.chunks_exact(4) {
        out.push([
            half::f16::from_bits(c[0]).to_f32(),
            half::f16::from_bits(c[1]).to_f32(),
            half::f16::from_bits(c[2]).to_f32(),
            half::f16::from_bits(c[3]).to_f32(),
        ]);
    }
    drop(data);
    read_buf.unmap();
    out
}

fn dispatch_once(
    ctx: &mut HeadlessRenderContext,
    ctrl: &mut SpectrogramController,
    snap: &AudioFrameSnapshot,
) {
    ctx.upload_snapshot(snap);
    let mut enc = ctx
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
    ctrl.dispatch_compute(&ctx.queue, &mut enc, &ctx.audio_group0, None, snap, 1.0 / 60.0);
    ctx.queue.submit(Some(enc.finish()));
}

#[test]
fn spectrogram_frequency_axis_and_silence_quench() {
    let mut ctx = HeadlessRenderContext::new_headless().expect("headless adapter");
    let pipes = Arc::new(SpectrogramPipelines::new(&ctx.device, &ctx.audio_group0));
    let silent = AudioFrameSnapshot::default();

    // 1. Verify log-frequency axis calibration & sharp sidelobe suppression for 100, 1000, 10000 Hz
    for freq in [100.0_f32, 1000.0, 10_000.0] {
        let mut ctrl = SpectrogramController::new(&ctx.device, Arc::clone(&pipes));
        let snap = synthesize_sine_snapshot(freq, 0.5, 0.5, 10);
        dispatch_once(&mut ctx, &mut ctrl, &snap);
        let px = read_history_rgba16f(&ctrl, &ctx.device, &ctx.queue);
        assert!(
            px.iter().all(|p| p.iter().all(|v| v.is_finite())),
            "{freq} Hz: non-finite float in history_tex"
        );
        let col = ctrl.head_col as usize;
        let mut peak_row = 0usize;
        let mut peak_lum = 0.0_f32;
        for row in 0..SPEC_FREQ_BINS as usize {
            let p = px[row * SPEC_HISTORY_COLS as usize + col];
            let lum = p[0].max(p[1]).max(p[2]);
            if lum > peak_lum {
                peak_lum = lum;
                peak_row = row;
            }
        }
        let expected_row = freq_to_reassigned_bin_f32(freq);
        assert!(
            peak_lum > 0.5,
            "{freq} Hz: expected bright HDR peak (>0.5), got {peak_lum:.3}"
        );
        assert!(
            (peak_row as f32 - expected_row).abs() <= 1.5,
            "{freq} Hz: peak row {peak_row} vs expected {expected_row:.2}"
        );
        let (max_sl_row, max_sidelobe) = (0..SPEC_FREQ_BINS as usize)
            .filter(|&row| (row as isize - peak_row as isize).abs() > 8)
            .map(|row| {
                let p = px[row * SPEC_HISTORY_COLS as usize + col];
                (row, p[0].max(p[1]).max(p[2]))
            })
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .unwrap();
        assert!(
            max_sidelobe < peak_lum * 0.08,
            "{freq} Hz: sidelobe {max_sidelobe:.3} at row {max_sl_row} (db={:.2}) vs peak {peak_lum:.3} at row {peak_row} (db={:.2}), raw_sl={:.2}",
            snap.spec_reassigned_dbfs[max_sl_row],
            snap.spec_reassigned_dbfs[peak_row],
            snap.spec_raw_dbfs[max_sl_row],
        );
    }

    // 2. Verify Mid vs Side hue separation in Palette 3 (M/S Stereo Differential)
    let mut ctrl = SpectrogramController::new(&ctx.device, Arc::clone(&pipes));
    ctrl.apply_preset_params(&[("spec_palette", PresetParamValue::Choice(3))]);
    let mid_snap = synthesize_sine_snapshot(1000.0, 0.5, 0.5, 10);
    dispatch_once(&mut ctx, &mut ctrl, &mid_snap);
    let mid_px = read_history_rgba16f(&ctrl, &ctx.device, &ctx.queue);
    let mid_col = ctrl.head_col as usize;
    let pk_row = freq_to_reassigned_bin_f32(1000.0).round() as usize;
    let mid_c = mid_px[pk_row * SPEC_HISTORY_COLS as usize + mid_col];
    assert!(
        mid_c[1] > mid_c[0] * 2.0,
        "M/S Mid expected emerald-cyan (g > 2*r), got {mid_c:?}"
    );

    let side_snap = synthesize_sine_snapshot(1000.0, 0.5, -0.5, 10);
    dispatch_once(&mut ctx, &mut ctrl, &side_snap);
    let side_px = read_history_rgba16f(&ctrl, &ctx.device, &ctx.queue);
    let side_col = ctrl.head_col as usize;
    let side_c = side_px[pk_row * SPEC_HISTORY_COLS as usize + side_col];
    assert!(
        side_c[0] > side_c[1] * 2.0,
        "M/S Side expected magenta-coral (r > 2*g), got {side_c:?}"
    );

    // 3. Verify strict exact-0.0 silence quench within 18 frames
    for _ in 0..18 {
        dispatch_once(&mut ctx, &mut ctrl, &silent);
    }
    let quenched = read_history_rgba16f(&ctrl, &ctx.device, &ctx.queue);
    let max_res = quenched
        .iter()
        .flat_map(|p| p.iter().copied())
        .fold(0.0_f32, f32::max);
    assert_eq!(
        max_res, 0.0,
        "history_tex did not quench to exact 0.0 in 18 silent frames (max={max_res})"
    );
}
