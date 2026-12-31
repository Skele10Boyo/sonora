use std::f32::consts::{FRAC_PI_4, SQRT_2, TAU};
use std::sync::Arc;

use sonora_audio::AudioAnalyzer;
use sonora_core::{triple_buffer, AudioFrameSnapshot, PresetParamValue};

use crate::audio_gpu::HeadlessRenderContext;
use crate::displays::controller::DisplayController;
use crate::displays::loudness_compute::{
    LoudnessController, LoudnessPipelines, LOUD_HISTORY_COLS, LOUD_HISTORY_ROWS,
};

const SR: u32 = 48_000;

fn synthesize_sine_snapshot(freq_hz: f32, amp: f32, blocks: usize) -> AudioFrameSnapshot {
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SR, tx);
    let mut buf = [[0.0_f32; 2]; 1024];
    let mut phase_i = 0_u64;
    for _ in 0..blocks {
        for s in buf.iter_mut() {
            let v = amp * (TAU * freq_hz * (phase_i as f32 / SR as f32)).sin();
            *s = [v, v];
            phase_i += 1;
        }
        analyzer.process_stereo_frames(&buf);
    }
    rx.read().clone()
}

fn synthesize_isp_clip_snapshot(blocks: usize) -> AudioFrameSnapshot {
    let (tx, mut rx) = triple_buffer(AudioFrameSnapshot::default());
    let mut analyzer = AudioAnalyzer::new(SR, tx);
    let mut buf = [[0.0_f32; 2]; 1024];
    let mut n = 0_usize;
    for _ in 0..blocks {
        for s in buf.iter_mut() {
            let raw = ((n as f32) * std::f32::consts::FRAC_PI_2 + FRAC_PI_4).cos() * SQRT_2;
            let v = raw.clamp(-1.0, 1.0);
            *s = [v, v];
            n += 1;
        }
        analyzer.process_stereo_frames(&buf);
    }
    rx.read().clone()
}

fn read_history_rgba16f(
    ctrl: &LoudnessController,
    device: &wgpu::Device,
    queue: &wgpu::Queue,
) -> Vec<[f32; 4]> {
    let bytes_per_row = LOUD_HISTORY_COLS * 8;
    let buf_size = (bytes_per_row as u64) * (LOUD_HISTORY_ROWS as u64);
    let read_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("loudness_readback"),
        size: buf_size,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("loudness_readback_enc"),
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
                rows_per_image: Some(LOUD_HISTORY_ROWS),
            },
        },
        wgpu::Extent3d {
            width: LOUD_HISTORY_COLS,
            height: LOUD_HISTORY_ROWS,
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
    let mut out = Vec::with_capacity((LOUD_HISTORY_COLS * LOUD_HISTORY_ROWS) as usize);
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
    ctrl: &mut LoudnessController,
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
fn loudness_target_calibration_and_silence_quench() {
    let mut ctx = HeadlessRenderContext::new_headless().expect("headless adapter");
    let pipes = Arc::new(LoudnessPipelines::new(&ctx.device, &ctx.audio_group0));
    let mut ctrl = LoudnessController::new(&ctx.device, Arc::clone(&pipes));
    let silent = AudioFrameSnapshot::default();

    // 1. Verify active program illuminates row 0 (M/S/I/PLR) and row 1 (TP L/R) cleanly below ceiling
    let clean_snap = synthesize_sine_snapshot(1000.0, 0.5, 24);
    assert!(clean_snap.true_peak_dbfs < -5.5, "clean_tp={}", clean_snap.true_peak_dbfs);
    dispatch_once(&mut ctx, &mut ctrl, &clean_snap);
    let px_clean = read_history_rgba16f(&ctrl, &ctx.device, &ctx.queue);
    assert!(px_clean.iter().all(|p| p.iter().all(|v| v.is_finite())));
    let col = ctrl.head_col as usize;
    let r0 = px_clean[col];
    let r1 = px_clean[LOUD_HISTORY_COLS as usize + col];
    let m_lufs = -70.0 + r0[0];
    assert!(m_lufs > -12.0 && m_lufs < -6.0, "unexpected clean M_lufs={m_lufs}");
    assert_eq!(r1[3], 0.0, "clean -6 dBTP stimulus must not set ISP flag");

    // 2. Verify +3 dBTP inter-sample peak lights ISP clip code (1.0) on history row 1
    let isp_snap = synthesize_isp_clip_snapshot(12);
    assert!(isp_snap.sample_peak_dbfs <= 0.01);
    assert!(isp_snap.true_peak_dbfs > 2.80);
    dispatch_once(&mut ctx, &mut ctrl, &isp_snap);
    let px_isp = read_history_rgba16f(&ctrl, &ctx.device, &ctx.queue);
    let isp_col = ctrl.head_col as usize;
    let isp_r1 = px_isp[LOUD_HISTORY_COLS as usize + isp_col];
    assert_eq!(isp_r1[3], 1.0, "expected ISP clip code 1.0 on +3 dBTP stimulus, got {:?}", isp_r1);

    // 3. Cycle all 4 target standards, scale/window modes, and palettes without error
    for std_i in 0..4 {
        ctrl.apply_preset_params(&[
            ("target_standard", PresetParamValue::Choice(std_i)),
            ("history_scale_mode", PresetParamValue::Choice((std_i * 2) as usize)),
            ("loudness_palette", PresetParamValue::Choice(std_i)),
        ]);
        dispatch_once(&mut ctx, &mut ctrl, &clean_snap);
        assert_eq!(ctrl.active_standard().index, std_i as u8);
    }
    ctrl.apply_preset_params(&[
        ("history_window_sec", PresetParamValue::Float(60.0)),
        ("scale_mode", PresetParamValue::Bool(true)),
        ("peak_hold_decay", PresetParamValue::Float(18.0)),
    ]);
    assert_eq!(ctrl.history_window_sec, 60.0);
    assert!(ctrl.relative_scale);

    // 4. Verify exact-0.0 silence quench within 12 frames (well inside Gate C)
    for _ in 0..12 {
        dispatch_once(&mut ctx, &mut ctrl, &silent);
    }
    assert!(ctrl.ring_all_zero, "expected ring_all_zero after 12 silent frames");
    let quenched = read_history_rgba16f(&ctrl, &ctx.device, &ctx.queue);
    let max_res = quenched.iter().flat_map(|p| p.iter().copied()).fold(0.0_f32, f32::max);
    assert_eq!(max_res, 0.0, "loudness history_tex did not quench to exact 0.0 (max={max_res})");

    // 5. Render direct HDR target cold vs post-quench and verify diff_px_vs_cold == 0
    let target_tex = ctx.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("loudness_test_hdr"),
        size: wgpu::Extent3d { width: 640, height: 360, depth_or_array_layers: 1 },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba16Float,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let target_view = target_tex.create_view(&wgpu::TextureViewDescriptor::default());
    let render_bytes = |c: &mut LoudnessController, dev: &wgpu::Device, q: &wgpu::Queue| -> Vec<u16> {
        let _ = c.prepare_direct_view(dev, q, 640, 360, 0.0);
        let mut enc = dev.create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
        assert!(c.draw_direct_hdr(q, &mut enc, &target_view));
        let bpr = 640 * 8;
        let rb = dev.create_buffer(&wgpu::BufferDescriptor {
            label: Some("loudness_view_rb"),
            size: (bpr * 360) as u64,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo { texture: &target_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            wgpu::TexelCopyBufferInfo { buffer: &rb, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(bpr), rows_per_image: Some(360) } },
            wgpu::Extent3d { width: 640, height: 360, depth_or_array_layers: 1 },
        );
        q.submit(Some(enc.finish()));
        let sl = rb.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        sl.map_async(wgpu::MapMode::Read, move |r| { let _ = tx.send(r); });
        let _ = dev.poll(wgpu::PollType::wait_indefinitely());
        rx.recv().unwrap().unwrap();
        let out = bytemuck::cast_slice(&sl.get_mapped_range().unwrap()).to_vec();
        rb.unmap();
        out
    };
    let mut cold = LoudnessController::new(&ctx.device, Arc::clone(&pipes));
    cold.apply_preset_params(&[
        ("target_standard", PresetParamValue::Choice(3)),
        ("history_scale_mode", PresetParamValue::Choice(6)),
        ("loudness_palette", PresetParamValue::Choice(3)),
        ("history_window_sec", PresetParamValue::Float(60.0)),
        ("scale_mode", PresetParamValue::Bool(true)),
    ]);
    let cold_px = render_bytes(&mut cold, &ctx.device, &ctx.queue);
    let quenched_px = render_bytes(&mut ctrl, &ctx.device, &ctx.queue);
    let diff_px = cold_px
        .chunks_exact(4)
        .zip(quenched_px.chunks_exact(4))
        .filter(|(a, b)| a != b)
        .count();
    assert_eq!(diff_px, 0, "expected 0 diff pixels vs cold baseline after silence quench, got {diff_px}");
}
