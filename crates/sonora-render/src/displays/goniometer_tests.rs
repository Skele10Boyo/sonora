use std::f32::consts::TAU;
use std::sync::Arc;

use sonora_core::{AudioFrameSnapshot, PresetParamValue, STEREO_PCM_1024};

use crate::audio_gpu::HeadlessRenderContext;
use crate::displays::controller::DisplayController;
use crate::displays::goniometer_compute::{GoniometerController, GoniometerPipelines, PHOSPHOR_DIM};

fn make_tone_snap(l_amp: f32, r_amp: f32, r_phase_rad: f32) -> AudioFrameSnapshot {
    let mut s = AudioFrameSnapshot::default();
    for i in 0..STEREO_PCM_1024 {
        let ph = TAU * 440.0 * (i as f32 / 48_000.0);
        let l = l_amp * ph.sin();
        let r = r_amp * (ph + r_phase_rad).sin();
        s.stereo_pcm_1024[i] = [l, r];
        s.peak_l = s.peak_l.max(l.abs());
        s.peak_r = s.peak_r.max(r.abs());
    }
    s.rms_l = l_amp * 0.7071;
    s.rms_r = r_amp * 0.7071;
    s.rms_mid = 0.5 * (l_amp + r_amp) * 0.7071;
    s.peak_mid = 0.5 * (l_amp + r_amp);
    s.macro_envelope = l_amp.max(r_amp) * 0.6;
    s.spectral_centroid_hz = 440.0;
    s
}

fn read_phosphor_rgba16f(
    ctrl: &GoniometerController,
    device: &wgpu::Device,
    queue: &wgpu::Queue,
) -> Vec<[f32; 4]> {
    let bytes_per_row = PHOSPHOR_DIM * 8;
    let buf_size = (bytes_per_row as u64) * (PHOSPHOR_DIM as u64);
    let read_buf = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("gon_readback"),
        size: buf_size,
        usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });
    let mut enc = device.create_command_encoder(&wgpu::CommandEncoderDescriptor {
        label: Some("gon_readback_enc"),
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
                rows_per_image: Some(PHOSPHOR_DIM),
            },
        },
        wgpu::Extent3d {
            width: PHOSPHOR_DIM,
            height: PHOSPHOR_DIM,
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
    let mut out = Vec::with_capacity((PHOSPHOR_DIM * PHOSPHOR_DIM) as usize);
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

fn run_and_measure_axes(
    ctx: &mut HeadlessRenderContext,
    ctrl: &mut GoniometerController,
    snap: &AudioFrameSnapshot,
) -> (usize, f32, f32, f32, f32) {
    let mut enc = ctx
        .device
        .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
    ctrl.dispatch_compute(&ctx.queue, &mut enc, &ctx.audio_group0, None, snap, 1.0 / 60.0);
    ctx.queue.submit(Some(enc.finish()));
    let px = read_phosphor_rgba16f(ctrl, &ctx.device, &ctx.queue);
    let mut lit = 0usize;
    let mut e_m = 0.0_f32;
    let mut e_s = 0.0_f32;
    let mut e_l = 0.0_f32;
    let mut e_r = 0.0_f32;
    for y in 0..PHOSPHOR_DIM {
        let dy = 511.5 - y as f32; // +dy = UP (M)
        for x in 0..PHOSPHOR_DIM {
            let dx = x as f32 - 511.5; // +dx = RIGHT (+S)
            let p = px[(y * PHOSPHOR_DIM + x) as usize];
            assert!(p[0].is_finite() && p[1].is_finite() && p[2].is_finite());
            let lum = p[0].max(p[1]).max(p[2]);
            if lum <= 0.02 {
                continue;
            }
            let r = (dx * dx + dy * dy).sqrt();
            if r < 24.0 {
                continue;
            }
            lit += 1;
            let ang = dx.atan2(dy).abs().to_degrees();
            if ang < 12.0 || ang > 168.0 {
                e_m += lum;
            } else if (ang - 90.0).abs() < 12.0 {
                e_s += lum;
            } else if (dx * dy) < 0.0 && ((dx.abs() - dy.abs()).abs() / r) < 0.18 {
                e_l += lum;
            } else if (dx * dy) > 0.0 && ((dx.abs() - dy.abs()).abs() / r) < 0.18 {
                e_r += lum;
            }
        }
    }
    (lit, e_m, e_s, e_l, e_r)
}

#[test]
fn goniometer_directional_axes_and_silence_quench() {
    let mut ctx = HeadlessRenderContext::new_headless().expect("headless adapter");
    let pipes = Arc::new(GoniometerPipelines::new(&ctx.device, &ctx.audio_group0));
    let silent = AudioFrameSnapshot::default();

    let cases = [
        ("pure_left", make_tone_snap(0.65, 0.0, 0.0)),
        ("pure_right", make_tone_snap(0.0, 0.65, 0.0)),
        ("pure_mono", make_tone_snap(0.55, 0.55, 0.0)),
        ("out_of_phase", make_tone_snap(0.55, 0.55, std::f32::consts::PI)),
    ];

    for (label, snap) in cases {
        let mut ctrl = GoniometerController::new(&ctx.device, Arc::clone(&pipes));
        ctrl.apply_preset_params(&[("auto_gain", PresetParamValue::Bool(false))]);
        let (lit, e_m, e_s, e_l, e_r) = run_and_measure_axes(&mut ctx, &mut ctrl, &snap);
        assert!(lit > 400, "{label}: expected > 400 lit phosphor px, got {lit}");
        match label {
            "pure_left" => {
                assert!(e_l > (e_r + e_m + e_s) * 4.0, "{label}: L={e_l} R={e_r} M={e_m} S={e_s}")
            }
            "pure_right" => {
                assert!(e_r > (e_l + e_m + e_s) * 4.0, "{label}: L={e_l} R={e_r} M={e_m} S={e_s}")
            }
            "pure_mono" => {
                assert!(e_m > (e_l + e_r + e_s) * 4.0, "{label}: L={e_l} R={e_r} M={e_m} S={e_s}")
            }
            "out_of_phase" => {
                assert!(e_s > (e_l + e_r + e_m) * 4.0, "{label}: L={e_l} R={e_r} M={e_m} S={e_s}")
            }
            _ => {}
        }
        // Verify strict exact-0.0 silence quench within 18 frames
        for _ in 0..18 {
            let mut enc = ctx
                .device
                .create_command_encoder(&wgpu::CommandEncoderDescriptor::default());
            ctrl.dispatch_compute(&ctx.queue, &mut enc, &ctx.audio_group0, None, &silent, 1.0 / 60.0);
            ctx.queue.submit(Some(enc.finish()));
        }
        let quenched = read_phosphor_rgba16f(&ctrl, &ctx.device, &ctx.queue);
        let max_res = quenched
            .iter()
            .flat_map(|p| p.iter().copied())
            .fold(0.0_f32, f32::max);
        assert_eq!(
            max_res, 0.0,
            "{label}: phosphor did not reach exact 0.0 in 18 silent frames (max={max_res})"
        );
    }
}
