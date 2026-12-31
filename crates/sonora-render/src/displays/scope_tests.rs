use std::f32::consts::TAU;
use std::sync::Arc;

use sonora_core::{AudioFrameSnapshot, PresetParamValue, SCOPE_PCM_2048};

use crate::audio_gpu::HeadlessRenderContext;
use crate::displays::controller::DisplayController;
use crate::displays::scope_compute::{ScopeController, ScopePipelines, SCOPE_H, SCOPE_W};

fn make_stereo_tone_snap(freq_hz: f32) -> AudioFrameSnapshot {
    let mut s = AudioFrameSnapshot::default();
    let sr = 48_000.0_f32;
    let period = sr / freq_hz;
    for i in 0..SCOPE_PCM_2048 {
        let ph = TAU * freq_hz * (i as f32 / sr);
        let l = 0.55 * ph.sin() + 0.18 * (2.0 * ph).sin();
        let r = 0.52 * (ph + 0.45).sin() + 0.14 * (3.0 * ph).sin();
        s.scope_pcm_2048[i] = [l, r];
    }
    s.sample_rate = 48_000;
    s.scope_f0_hz = freq_hz;
    s.scope_period_samples = period;
    s.scope_pitch_conf = 0.96;
    s.scope_frac_trig = 0.25;
    s.scope_trig_locked = true;
    s.scope_crest_l_db = 4.2;
    s.scope_crest_r_db = 4.5;
    s.scope_lr_delay_samples = 12.0;
    s
}

fn read_phosphor_rgba16f(
    ctrl: &ScopeController,
    device: &wgpu::Device,
    queue: &wgpu::Queue,
) -> Vec<[f32; 4]> {
    let bytes_per_row = SCOPE_W * 8;
    let buf_size = (bytes_per_row as u64) * (SCOPE_H as u64);
    let read_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("scope_readback"),
        size: buf_size,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("scope_readback_enc"),
    });
    enc.copy_texture_to_buffer(
        wgpu::TexelCopyTextureInfo {
            texture: &ctrl.phosphor_tex,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        wgpu::TexelCopyBufferInfo {
            buffer: &read_buf,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(bytes_per_row),
                rows_per_image: Some(SCOPE_H),
            },
        },
        wgpu::Extent3d {
            width: SCOPE_W,
            height: SCOPE_H,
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
    let mut out = Vec::with_capacity((SCOPE_W * SCOPE_H) as usize);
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
    ctx: &HeadlessRenderContext,
    ctrl: &mut ScopeController,
    snap: &AudioFrameSnapshot,
) {
    let mut enc = ctx
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
    ctrl.dispatch_compute(&ctx.queue, &mut enc, &ctx.audio_group0, None, snap, 1.0 / 60.0);
    ctx.queue.submit(Some(enc.finish()));
}

#[test]
fn scope_modes_illuminate_and_quench_to_exact_zero() {
    let ctx = HeadlessRenderContext::new_headless().expect("headless adapter");
    let pipes = Arc::new(ScopePipelines::new(&ctx.device, &ctx.audio_group0));
    let mut ctrl = ScopeController::new(&ctx.device, Arc::clone(&pipes));
    let snap = make_stereo_tone_snap(110.0);
    let silent = AudioFrameSnapshot::default();

    for trace_mode in 0..4 {
        ctrl.apply_preset_params(&[
            ("trace_mode", PresetParamValue::Choice(trace_mode)),
            ("timebase_mode", PresetParamValue::Choice(trace_mode % 6)),
            ("persistence", PresetParamValue::Float(0.085)),
        ]);
        dispatch_once(&ctx, &mut ctrl, &snap);
        let px = read_phosphor_rgba16f(&ctrl, &ctx.device, &ctx.queue);
        let mut lit = 0usize;
        for p in &px {
            assert!(p.iter().all(|v| v.is_finite()), "non-finite texel in trace_mode={trace_mode}");
            if p[0].max(p[1]).max(p[2]) > 0.02 {
                lit += 1;
            }
        }
        assert!(lit > 1_000, "trace_mode={trace_mode}: expected > 1000 lit px, got {lit}");
    }

    // Exercise remaining fixed timebase modes 4 and 5
    for tb in 4..6 {
        ctrl.apply_preset_params(&[("timebase_mode", PresetParamValue::Choice(tb))]);
        dispatch_once(&ctx, &mut ctrl, &snap);
    }

    // Verify exact 0.0 quench across all 1,179,648 texels within 12 silent frames
    for _ in 0..12 {
        dispatch_once(&ctx, &mut ctrl, &silent);
    }
    assert!(ctrl.lattice_all_zero, "expected lattice_all_zero after 12 silent frames");
    let quenched = read_phosphor_rgba16f(&ctrl, &ctx.device, &ctx.queue);
    let max_res = quenched
        .iter()
        .flat_map(|p| p.iter().copied())
        .fold(0.0_f32, f32::max);
    assert_eq!(
        max_res, 0.0,
        "scope phosphor_tex did not reach exact 0.0 in 12 silent frames (max={max_res})"
    );

    // Render direct HDR target cold vs post-quench and verify diff_px_vs_cold == 0
    let target_tex = ctx.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("scope_test_hdr"),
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
    let render_bytes = |c: &mut ScopeController| -> Vec<u16> {
        let _ = c.prepare_direct_view(&ctx.device, &ctx.queue, 640, 360, 0.0);
        let mut enc = ctx
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
        assert!(c.draw_direct_hdr(&ctx.queue, &mut enc, &target_view));
        let bpr = 640 * 8;
        let rb = ctx.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("scope_view_rb"),
            size: (bpr * 360) as u64,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo { texture: &target_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
            wgpu::TexelCopyBufferInfo { buffer: &rb, layout: wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(bpr), rows_per_image: Some(360) } },
            wgpu::Extent3d { width: 640, height: 360, depth_or_array_layers: 1 },
        );
        ctx.queue.submit(Some(enc.finish()));
        let sl = rb.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        sl.map_async(wgpu::MapMode::Read, move |r| { let _ = tx.send(r); });
        let _ = ctx.device.poll(wgpu::PollType::wait_indefinitely());
        rx.recv().unwrap().unwrap();
        let out = bytemuck::cast_slice(&sl.get_mapped_range().unwrap()).to_vec();
        rb.unmap();
        out
    };

    let mut cold = ScopeController::new(&ctx.device, Arc::clone(&pipes));
    cold.apply_preset_params(&[
        ("trace_mode", PresetParamValue::Choice(3)),
        ("timebase_mode", PresetParamValue::Choice(5)),
    ]);
    let cold_px = render_bytes(&mut cold);
    let quenched_px = render_bytes(&mut ctrl);
    let diff_px = cold_px
        .chunks_exact(4)
        .zip(quenched_px.chunks_exact(4))
        .filter(|(a, b)| a != b)
        .count();
    assert_eq!(diff_px, 0, "expected 0 diff pixels vs cold baseline after silence quench, got {diff_px}");
}
