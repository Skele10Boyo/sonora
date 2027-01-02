use std::path::Path;

use half::f16;
use sonora_core::{
    AudioFrameSnapshot, TripodOrbitCamera,
};



use crate::renderer::{FrameTelemetry, SonoraRenderer};

impl SonoraRenderer {
    /// Reads back the sanitized `Rgba16Float` HDR scene buffer (`hdr_clean_tex`) and counts
    /// pixels containing any non-finite (`NaN`/`Inf`) `f16` channel.
    pub fn count_non_finite_hdr_clean_pixels(&mut self) -> Result<usize, String> {
        let Some(targets) = self.targets.as_ref() else {
            return Ok(0);
        };
        let w = targets.width;
        let h = targets.height;
        let unpadded_row = w * 8; // Rgba16Float = 8 bytes/pixel
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let padded_row = unpadded_row.div_ceil(align) * align;
        let read_size = (padded_row * h) as u64;
        let read_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_hdr_clean_readback"),
            size: read_size,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("sonora_hdr_clean_readback_enc"),
            });
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &targets.hdr_clean_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &read_buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded_row),
                    rows_per_image: Some(h),
                },
            },
            wgpu::Extent3d {
                width: w,
                height: h,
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
            .map_err(|e| format!("hdr readback recv failed: {e}"))?
            .map_err(|e| format!("hdr readback map failed: {e:?}"))?;

        let mapped = slice
            .get_mapped_range()
            .map_err(|e| format!("hdr get_mapped_range failed: {e:?}"))?;
        let mut bad = 0usize;
        for y in 0..h {
            let start = (y * padded_row) as usize;
            let row = &mapped[start..start + unpadded_row as usize];
            for px in row.chunks_exact(8) {
                let mut ok = true;
                for c in 0..4 {
                    let bits = u16::from_le_bytes([px[c * 2], px[c * 2 + 1]]);
                    if !f16::from_bits(bits).is_finite() {
                        ok = false;
                        break;
                    }
                }
                if !ok {
                    bad += 1;
                }
            }
        }
        drop(mapped);
        read_buf.unmap();
        Ok(bad)
    }

    /// Reads back the sanitized `Rgba16Float` HDR scene buffer (`hdr_clean_tex`) inside `rect`
    /// (`[x, y, w, h]` pixels) and returns the maximum finite RGB channel value.
    pub fn peak_hdr_clean_luminance_in_rect(&mut self, rect: [f32; 4]) -> Result<f32, String> {
        let Some(targets) = self.targets.as_ref() else {
            return Ok(0.0);
        };
        let (tw, th) = (targets.width, targets.height);
        let x0 = (rect[0].floor().max(0.0) as u32).min(tw);
        let y0 = (rect[1].floor().max(0.0) as u32).min(th);
        let x1 = ((rect[0] + rect[2]).ceil().max(0.0) as u32).min(tw);
        let y1 = ((rect[1] + rect[3]).ceil().max(0.0) as u32).min(th);
        if x1 <= x0 || y1 <= y0 {
            return Ok(0.0);
        }
        let (rw, rh) = (x1 - x0, y1 - y0);
        let unpadded_row = rw * 8;
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let padded_row = unpadded_row.div_ceil(align) * align;
        let read_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_hdr_clean_peak_readback"),
            size: (padded_row * rh) as u64,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("sonora_hdr_clean_peak_enc"),
            });
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &targets.hdr_clean_tex,
                mip_level: 0,
                origin: wgpu::Origin3d { x: x0, y: y0, z: 0 },
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &read_buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded_row),
                    rows_per_image: Some(rh),
                },
            },
            wgpu::Extent3d {
                width: rw,
                height: rh,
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
            .map_err(|e| format!("hdr peak readback recv failed: {e}"))?
            .map_err(|e| format!("hdr peak readback map failed: {e:?}"))?;
        let mapped = slice
            .get_mapped_range()
            .map_err(|e| format!("hdr peak get_mapped_range failed: {e:?}"))?;
        let mut peak = 0.0_f32;
        for y in 0..rh {
            let start = (y * padded_row) as usize;
            let row = &mapped[start..start + unpadded_row as usize];
            for px in row.chunks_exact(8) {
                for c in 0..3 {
                    let v = f16::from_bits(u16::from_le_bytes([px[c * 2], px[c * 2 + 1]])).to_f32();
                    if v.is_finite() && v > peak {
                        peak = v;
                    }
                }
            }
        }
        drop(mapped);
        read_buf.unmap();
        Ok(peak)
    }

    /// Reads back the half-res Dual-Kawase optical bokeh texture (`kawase_half_tex`) as tightly packed RGBA8 bytes.
    pub fn readback_kawase_half_rgba(&mut self) -> Result<(u32, u32, Vec<u8>), String> {
        let targets = self
            .targets
            .as_ref()
            .ok_or_else(|| "no render targets allocated yet".to_string())?;
        let kw = (targets.width / 2).max(8);
        let kh = (targets.height / 2).max(8);
        let unpadded_row = kw * 4;
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let padded_row = unpadded_row.div_ceil(align) * align;
        let read_size = (padded_row * kh) as u64;
        let read_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_kawase_half_readback"),
            size: read_size,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("sonora_kawase_readback_enc"),
            });
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &targets.kawase_half_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &read_buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded_row),
                    rows_per_image: Some(kh),
                },
            },
            wgpu::Extent3d {
                width: kw,
                height: kh,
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
            .map_err(|e| format!("kawase readback recv failed: {e}"))?
            .map_err(|e| format!("kawase readback map failed: {e:?}"))?;

        let mapped = slice
            .get_mapped_range()
            .map_err(|e| format!("kawase get_mapped_range failed: {e:?}"))?;
        let mut pixels = Vec::with_capacity((unpadded_row * kh) as usize);
        for y in 0..kh {
            let start = (y * padded_row) as usize;
            pixels.extend_from_slice(&mapped[start..start + unpadded_row as usize]);
        }
        drop(mapped);
        read_buf.unmap();
        Ok((kw, kh, pixels))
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
        self.render_offscreen_rgba_with_backdrop(
            output_w,
            output_h,
            camera,
            snap,
            |dev, queue, enc, target, _backdrop, w, h| {
                overlay_pass(dev, queue, enc, target, w, h);
            },
        )
    }

    /// Renders headlessly to an offscreen texture while passing the live Dual-Kawase bokeh backdrop
    /// view (when `backdrop_blur_active()` is true) to `overlay_pass`.
    pub fn render_offscreen_rgba_with_backdrop<F>(
        &mut self,
        output_w: u32,
        output_h: u32,
        camera: &TripodOrbitCamera,
        snap: &AudioFrameSnapshot,
        overlay_pass: F,
    ) -> Result<(Vec<u8>, FrameTelemetry), String>
    where
        F: FnOnce(
            &wgpu::Device,
            &wgpu::Queue,
            &mut wgpu::CommandEncoder,
            &wgpu::TextureView,
            Option<(&wgpu::TextureView, u64)>,
            u32,
            u32,
        ),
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

        let tel = self.render_to_view_with_backdrop(
            &out_view,
            output_w,
            output_h,
            camera,
            snap,
            overlay_pass,
        );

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

    /// Captures a 100% chrome-free, HUD-free tone-mapped PNG frame of the live 3D stage
    /// at the requested swapchain resolution (preserving Studio Plinth, frozen DVR snapshot,
    /// Ghost Reference 3D display overlay, live `ControlKinematics`, and Watchmaker `X` tier).
    /// Handles `Bgra8*` swapchain swizzling automatically so saved PNG hues are exact on every OS.
    pub fn capture_clean_gallery_png(
        &mut self,
        output_w: u32,
        output_h: u32,
        camera: &TripodOrbitCamera,
        snap: &AudioFrameSnapshot,
        preset_id: &str,
        override_dir: Option<&Path>,
    ) -> Result<(std::path::PathBuf, Vec<u8>, FrameTelemetry), String> {
        let prev_blur = self.post.kawase_active();
        let prev_inset = self.top_bar_inset_px;
        self.set_backdrop_blur_active(false);
        self.top_bar_inset_px = 0.0;
        let res = self.render_offscreen_rgba(
            output_w,
            output_h,
            camera,
            snap,
            |_dev, _queue, _enc, _target, _w, _h| {},
        );
        self.top_bar_inset_px = prev_inset;
        self.set_backdrop_blur_active(prev_blur);
        let (mut pixels, tel) = res?;

        if matches!(
            self.output_format(),
            wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Bgra8UnormSrgb
        ) {
            for px in pixels.chunks_exact_mut(4) {
                px.swap(0, 2);
            }
        }

        let dir = resolve_gallery_capture_dir(override_dir);
        let safe_id: String = preset_id
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
            .collect();
        let ts = format_utc_compact_timestamp(std::time::SystemTime::now());
        let mut path = dir.join(format!("sonora_{safe_id}_{ts}.png"));
        if path.exists() {
            let ms = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .subsec_millis();
            path = dir.join(format!("sonora_{safe_id}_{ts}_{ms:03}.png"));
        }
        Self::save_rgba_png(&path, output_w, output_h, &pixels)?;
        Ok((path, pixels, tel))
    }
}

/// Resolves the `F12` clean gallery capture directory (`Pictures/Sonora/` with `./captures/` fallback).
pub fn resolve_gallery_capture_dir(override_dir: Option<&Path>) -> std::path::PathBuf {
    if let Some(p) = override_dir {
        return p.to_path_buf();
    }
    let home = if cfg!(windows) {
        std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))
    } else {
        std::env::var_os("HOME")
    };
    if let Some(h) = home.filter(|v| !v.is_empty()) {
        let pictures = std::path::PathBuf::from(h).join("Pictures");
        if pictures.is_dir() {
            return pictures.join("Sonora");
        }
    }
    std::path::PathBuf::from("captures")
}

/// Formats `SystemTime` as UTC compact ISO-8601 (`YYYYMMDDTHHMMSSZ`) using integer civil-from-days math.
pub fn format_utc_compact_timestamp(time: std::time::SystemTime) -> String {
    let secs = time
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    let days = secs.div_euclid(86_400);
    let sec_of_day = secs.rem_euclid(86_400);
    let hour = sec_of_day / 3_600;
    let min = (sec_of_day % 3_600) / 60;
    let sec = sec_of_day % 60;

    // Howard Hinnant's civil_from_days algorithm (Gregorian proleptic calendar).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097; // [0, 146096]
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365; // [0, 399]
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); // [0, 365]
    let mp = (5 * doy + 2) / 153; // [0, 11]
    let d = doy - (153 * mp + 2) / 5 + 1; // [1, 31]
    let m = if mp < 10 { mp + 3 } else { mp - 9 }; // [1, 12]
    let year = if m <= 2 { y + 1 } else { y };
    format!("{year:04}{m:02}{d:02}T{hour:02}{min:02}{sec:02}Z")
}

#[cfg(test)]
mod gallery_capture_tests {
    use super::*;

    #[test]
    fn utc_compact_timestamp_matches_known_epochs() {
        assert_eq!(
            format_utc_compact_timestamp(std::time::UNIX_EPOCH),
            "19700101T000000Z"
        );
        // 2026-12-29T16:35:42Z
        let t = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_798_562_142);
        assert_eq!(format_utc_compact_timestamp(t), "20261229T163542Z");
    }
}
