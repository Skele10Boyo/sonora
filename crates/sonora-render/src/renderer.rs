use std::path::Path;
use std::time::Instant;

use sonora_core::{AudioFrameSnapshot, HardwareDisplayKind, TripodOrbitCamera};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::HardwareDisplayCompute;
use crate::glb_scene::{CameraUniform, GlbScene, PbrSharedPipeline};
use crate::ibl::StudioIblResources;
use crate::post::{PostChain, PostTargets};
use crate::quality::{FrameCapMode, QualityProfile, VramResidencyBudget};

#[derive(Clone, Copy, Debug, Default)]
pub struct FrameTelemetry {
    pub fps: f32,
    pub frame_ms: f32,
    pub draw_calls: u32,
    pub triangles: u32,
    pub resident_vram_bytes: u64,
    pub internal_res: (u32, u32),
    pub output_res: (u32, u32),
}

/// Unified Nominal-GPU `.glb` PBR renderer supporting both windowed `winit`/`wgpu::Surface`
/// (`PresentMode::Fifo` default) and headless offscreen PNG export.
pub struct SonoraRenderer {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub adapter_name: String,
    pub audio_group0: AudioGroup0Resources,
    pub ibl: StudioIblResources,
    pub displays: HardwareDisplayCompute,
    pub pbr: PbrSharedPipeline,
    pub post: PostChain,
    pub quality: QualityProfile,
    pub frame_cap: FrameCapMode,
    targets: Option<PostTargets>,
    pub active_scene: Option<GlbScene>,
    pub active_display: HardwareDisplayKind,
    pub vram: VramResidencyBudget,
    pub last_telemetry: FrameTelemetry,
    start_instant: Instant,
}

impl SonoraRenderer {
    pub fn new_headless(output_format: wgpu::TextureFormat, hdr_path: Option<&Path>) -> Result<Self, String> {
        let instance = wgpu::Instance::default();
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: None,
            force_fallback_adapter: false,
            apply_limit_buckets: false,
        }))
        .or_else(|_| {
            pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::LowPower,
                compatible_surface: None,
                force_fallback_adapter: true,
                apply_limit_buckets: false,
            }))
        })
        .map_err(|e| format!("no wgpu adapter available: {e}"))?;

        Self::from_adapter(&adapter, output_format, hdr_path)
    }

    pub fn from_adapter(
        adapter: &wgpu::Adapter,
        output_format: wgpu::TextureFormat,
        hdr_path: Option<&Path>,
    ) -> Result<Self, String> {
        let adapter_name = adapter.get_info().name;
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            label: Some("sonora_renderer_device"),
            ..Default::default()
        }))
        .map_err(|e| format!("request_device failed: {e}"))?;

        let audio_group0 = AudioGroup0Resources::new(&device);
        let ibl = StudioIblResources::load_or_fallback(&device, &queue, hdr_path);
        let displays = HardwareDisplayCompute::new(&device, &audio_group0);
        let pbr = PbrSharedPipeline::new(&device, &audio_group0, &ibl);
        let post = PostChain::new(&device, output_format);
        let shared_bytes = ibl.vram_bytes + displays.vram_bytes + (512 * 4 * 8);

        Ok(Self {
            device,
            queue,
            adapter_name,
            audio_group0,
            ibl,
            displays,
            pbr,
            post,
            quality: QualityProfile::default(),
            frame_cap: FrameCapMode::default(),
            targets: None,
            active_scene: None,
            active_display: HardwareDisplayKind::VfdCyanCoral,
            vram: VramResidencyBudget {
                shared_bytes,
                active_preset_bytes: 0,
                post_target_bytes: 0,
            },
            last_telemetry: FrameTelemetry::default(),
            start_instant: Instant::now(),
        })
    }

    pub fn output_format(&self) -> wgpu::TextureFormat {
        self.post.output_format()
    }

    /// Loads a preset `.glb`, immediately dropping any outgoing preset's GPU buffers & textures
    /// to enforce active-only VRAM residency (`< 250 MB`).
    pub fn load_preset_glb(&mut self, glb_path: &Path, display: HardwareDisplayKind) -> Result<(), String> {
        // Explicitly release outgoing preset residency before allocating incoming assets.
        self.active_scene = None;
        self.vram.active_preset_bytes = 0;
        self.active_display = display;

        let disp_view = self.displays.active_view(display);
        let scene = self
            .pbr
            .load_glb_scene(&self.device, &self.queue, glb_path, disp_view)?;
        self.vram.active_preset_bytes = scene.vram_bytes;
        self.active_scene = Some(scene);
        Ok(())
    }

    pub fn unload_preset(&mut self) {
        self.active_scene = None;
        self.vram.active_preset_bytes = 0;
    }

    pub fn set_quality(&mut self, quality: QualityProfile) {
        if self.quality != quality {
            self.quality = quality;
            if quality.msaa_samples() > 1 {
                self.pbr.ensure_4x_pipelines(&self.device, &self.audio_group0);
            }
            self.targets = None;
            self.vram.post_target_bytes = 0;
        }
    }

    fn ensure_targets(&mut self, output_w: u32, output_h: u32) -> (u32, u32) {
        let (iw, ih) = self.quality.internal_render_resolution(output_w, output_h);
        let msaa = self.quality.msaa_samples();
        let needs_new = match &self.targets {
            Some(t) => t.width != iw || t.height != ih || t.msaa_samples != msaa,
            None => true,
        };
        if needs_new {
            if msaa > 1 {
                self.pbr.ensure_4x_pipelines(&self.device, &self.audio_group0);
            }
            let targets =
                self.post
                    .create_targets(&self.device, iw, ih, msaa, self.quality.bloom_mip_count());
            self.vram.post_target_bytes = targets.vram_bytes;
            self.targets = Some(targets);
        }
        (iw, ih)
    }

    /// Encodes one full frame (audio upload -> display `@compute` -> `.glb` PBR -> HDR sanitize ->
    /// bloom -> ACES tone-map -> optional UI overlay) into `output_view`.
    pub fn render_to_view<F>(
        &mut self,
        output_view: &wgpu::TextureView,
        output_w: u32,
        output_h: u32,
        camera: &TripodOrbitCamera,
        snap: &AudioFrameSnapshot,
        overlay_pass: F,
    ) -> FrameTelemetry
    where
        F: FnOnce(&wgpu::Device, &wgpu::Queue, &mut wgpu::CommandEncoder, &wgpu::TextureView, u32, u32),
    {
        let t0 = Instant::now();
        let (iw, ih) = self.ensure_targets(output_w, output_h);

        self.audio_group0.upload(&self.queue, snap);
        let eye = camera.eye_position();
        let vp = camera.view_proj_matrix(output_w.max(1) as f32 / output_h.max(1) as f32);
        let cam_u = CameraUniform {
            view_proj: vp.to_cols_array_2d(),
            eye_pos: [eye.x, eye.y, eye.z, 1.0],
            quality: [
                1.05,
                1.0,
                self.start_instant.elapsed().as_secs_f32(),
                self.quality.msaa_samples() as f32,
            ],
        };
        self.pbr.update_camera(&self.queue, &cam_u);

        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("sonora_frame_encoder"),
            });

        // 1. Compact hardware display compute kernel (VFD / OEL / CRT)
        if self.active_display != HardwareDisplayKind::None {
            self.displays
                .dispatch(&mut enc, &self.audio_group0, self.active_display);
        }

        let targets = self.targets.as_ref().unwrap();
        let mut draw_calls = 0u32;
        let mut triangles = 0u32;

        // 2. Main HDR `.glb` instanced PBR render pass
        {
            let (color_view, resolve_target) = match &targets.hdr_msaa_view {
                Some(msaa_v) => (msaa_v, Some(&targets.hdr_raw_view)),
                None => (&targets.hdr_raw_view, None),
            };
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("sonora_hdr_pbr_pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: color_view,
                    depth_slice: None,
                    resolve_target,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: 0.015,
                            g: 0.018,
                            b: 0.024,
                            a: 1.0,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &targets.depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });

            if let Some(scene) = &self.active_scene {
                let opaque = if targets.msaa_samples > 1 {
                    self.pbr.opaque_pipe_4x.as_ref().unwrap_or(&self.pbr.opaque_pipe_1x)
                } else {
                    &self.pbr.opaque_pipe_1x
                };
                let blend = if targets.msaa_samples > 1 {
                    self.pbr.blend_pipe_4x.as_ref().unwrap_or(&self.pbr.blend_pipe_1x)
                } else {
                    &self.pbr.blend_pipe_1x
                };

                pass.set_bind_group(0, &self.audio_group0.bind_group, &[]);
                pass.set_bind_group(1, &self.pbr.cam_bind_group, &[]);

                for pass_transparent in [false, true] {
                    pass.set_pipeline(if pass_transparent { blend } else { opaque });
                    for batch in &scene.batches {
                        if batch.is_transparent != pass_transparent {
                            continue;
                        }
                        pass.set_bind_group(2, &batch.material_bind_group, &[]);
                        pass.set_vertex_buffer(0, batch.vertex_buf.slice(..));
                        pass.set_vertex_buffer(1, batch.instance_buf.slice(..));
                        pass.set_index_buffer(batch.index_buf.slice(..), wgpu::IndexFormat::Uint32);
                        let inst_count = batch.instances.len() as u32;
                        pass.draw_indexed(0..batch.index_count, 0, 0..inst_count);
                        draw_calls += 1;
                        triangles = triangles.saturating_add(batch.triangle_count * inst_count);
                    }
                }
            }
        }

        // 3. HDR Sanitize -> Selective Bloom -> ACES Filmic Tonemap + Dither
        self.post.dispatch_post(&mut enc, targets, output_view);

        // 4. Native-resolution UI overlay pass
        overlay_pass(&self.device, &self.queue, &mut enc, output_view, output_w, output_h);

        self.queue.submit(Some(enc.finish()));
        let frame_ms = (t0.elapsed().as_secs_f64() * 1000.0) as f32;
        let fps = if frame_ms > 0.001 {
            (1000.0 / frame_ms).min(1000.0)
        } else {
            0.0
        };

        let tel = FrameTelemetry {
            fps,
            frame_ms,
            draw_calls,
            triangles,
            resident_vram_bytes: self.vram.total_bytes(),
            internal_res: (iw, ih),
            output_res: (output_w, output_h),
        };
        self.last_telemetry = tel;
        tel
    }

    /// Renders headlessly to an offscreen `Rgba8UnormSrgb` texture, reads back RGBA bytes,
    /// and returns `(rgba_pixels, telemetry)`.
    pub fn render_offscreen_rgba<F>(
        &mut self,
        output_w: u32,
        output_h: u32,
        camera: &TripodOrbitCamera,
        snap: &AudioFrameSnapshot,
        overlay_pass: F,
    ) -> Result<(Vec<u8>, FrameTelemetry), String>
    where
        F: FnOnce(&wgpu::Device, &wgpu::Queue, &mut wgpu::CommandEncoder, &wgpu::TextureView, u32, u32),
    {
        let out_tex = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_offscreen_out"),
            size: wgpu::Extent3d {
                width: output_w,
                height: output_h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: self.output_format(),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let out_view = out_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let tel = self.render_to_view(&out_view, output_w, output_h, camera, snap, overlay_pass);

        let unpadded_row = output_w * 4;
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let padded_row = unpadded_row.div_ceil(align) * align;
        let read_size = (padded_row * output_h) as u64;
        let read_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_offscreen_readback"),
            size: read_size,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("sonora_readback_enc"),
            });
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &out_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &read_buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded_row),
                    rows_per_image: Some(output_h),
                },
            },
            wgpu::Extent3d {
                width: output_w,
                height: output_h,
                depth_or_array_layers: 1,
            },
        );
        self.queue.submit(Some(enc.finish()));

        let slice = read_buf.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
        rx.recv()
            .map_err(|e| format!("readback recv failed: {e}"))?
            .map_err(|e| format!("readback map failed: {e:?}"))?;

        let mapped = slice
            .get_mapped_range()
            .map_err(|e| format!("get_mapped_range failed: {e:?}"))?;
        let mut pixels = Vec::with_capacity((unpadded_row * output_h) as usize);
        for y in 0..output_h {
            let start = (y * padded_row) as usize;
            pixels.extend_from_slice(&mapped[start..start + unpadded_row as usize]);
        }
        drop(mapped);
        read_buf.unmap();
        Ok((pixels, tel))
    }

    pub fn save_rgba_png(path: &Path, width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("create_dir_all {}: {e}", parent.display()))?;
        }
        image::save_buffer(path, rgba, width, height, image::ColorType::Rgba8)
            .map_err(|e| format!("save PNG {}: {e}", path.display()))
    }
}
