use std::path::Path;

use half::f16;
use image::codecs::hdr::HdrDecoder;
use sonora_core::clamp_f16_finite;

pub const IBL_WIDTH: u32 = 256;
pub const IBL_HEIGHT: u32 = 128;
pub const IBL_MIPS: u32 = 5;
pub const BRDF_LUT_SIZE: u32 = 128;

/// Prefiltered Studio Softbox equirectangular IBL + split-sum BRDF LUT (`Rgba16Float`).
pub struct StudioIblResources {
    pub env_texture: wgpu::Texture,
    pub env_view: wgpu::TextureView,
    pub brdf_texture: wgpu::Texture,
    pub brdf_view: wgpu::TextureView,
    pub sampler: wgpu::Sampler,
    pub vram_bytes: u64,
}

impl StudioIblResources {
    pub fn load_or_fallback(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        hdr_path: Option<&Path>,
    ) -> Self {
        let base_rgb = hdr_path
            .and_then(|p| load_hdr_downsampled(p, IBL_WIDTH, IBL_HEIGHT))
            .unwrap_or_else(|| generate_procedural_softbox(IBL_WIDTH, IBL_HEIGHT));

        let env_texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_studio_ibl_env"),
            size: wgpu::Extent3d {
                width: IBL_WIDTH,
                height: IBL_HEIGHT,
                depth_or_array_layers: 1,
            },
            mip_level_count: IBL_MIPS,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });

        let mut cur_w = IBL_WIDTH;
        let mut cur_h = IBL_HEIGHT;
        let mut cur = base_rgb;
        let mut total_bytes = 0u64;

        for mip in 0..IBL_MIPS {
            let mut f16_data = Vec::<u16>::with_capacity((cur_w * cur_h * 4) as usize);
            for p in &cur {
                f16_data.push(f16::from_f32(clamp_f16_finite(p[0])).to_bits());
                f16_data.push(f16::from_f32(clamp_f16_finite(p[1])).to_bits());
                f16_data.push(f16::from_f32(clamp_f16_finite(p[2])).to_bits());
                f16_data.push(f16::from_f32(1.0).to_bits());
            }
            let bytes: &[u8] = bytemuck::cast_slice(&f16_data);
            total_bytes += bytes.len() as u64;
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &env_texture,
                    mip_level: mip,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                bytes,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(cur_w * 8),
                    rows_per_image: Some(cur_h),
                },
                wgpu::Extent3d {
                    width: cur_w,
                    height: cur_h,
                    depth_or_array_layers: 1,
                },
            );

            if mip + 1 < IBL_MIPS {
                let nw = (cur_w / 2).max(1);
                let nh = (cur_h / 2).max(1);
                cur = downsample_box_blur_wrap(&cur, cur_w, cur_h, nw, nh);
                cur_w = nw;
                cur_h = nh;
            }
        }

        let brdf_data = build_brdf_lut(BRDF_LUT_SIZE);
        let brdf_texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_split_sum_brdf_lut"),
            size: wgpu::Extent3d {
                width: BRDF_LUT_SIZE,
                height: BRDF_LUT_SIZE,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba16Float,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let brdf_bytes: &[u8] = bytemuck::cast_slice(&brdf_data);
        total_bytes += brdf_bytes.len() as u64;
        queue.write_texture(
            wgpu::TexelCopyTextureInfo {
                texture: &brdf_texture,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            brdf_bytes,
            wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(BRDF_LUT_SIZE * 8),
                rows_per_image: Some(BRDF_LUT_SIZE),
            },
            wgpu::Extent3d {
                width: BRDF_LUT_SIZE,
                height: BRDF_LUT_SIZE,
                depth_or_array_layers: 1,
            },
        );

        let env_view = env_texture.create_view(&wgpu::TextureViewDescriptor::default());
        let brdf_view = brdf_texture.create_view(&wgpu::TextureViewDescriptor::default());
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_ibl_sampler"),
            address_mode_u: wgpu::AddressMode::Repeat,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Linear,
            ..Default::default()
        });

        Self {
            env_texture,
            env_view,
            brdf_texture,
            brdf_view,
            sampler,
            vram_bytes: total_bytes,
        }
    }
}

fn load_hdr_downsampled(path: &Path, dst_w: u32, dst_h: u32) -> Option<Vec<[f32; 3]>> {
    let file = std::fs::File::open(path).ok()?;
    let reader = std::io::BufReader::new(file);
    let decoder = HdrDecoder::new(reader).ok()?;
    let img = image::DynamicImage::from_decoder(decoder).ok()?.to_rgb32f();
    let (src_w, src_h) = img.dimensions();
    let mut out = Vec::with_capacity((dst_w * dst_h) as usize);
    for y in 0..dst_h {
        let sy = ((y as f32 + 0.5) * src_h as f32 / dst_h as f32).floor() as u32;
        let sy = sy.min(src_h.saturating_sub(1));
        for x in 0..dst_w {
            let sx = ((x as f32 + 0.5) * src_w as f32 / dst_w as f32).floor() as u32;
            let sx = sx.min(src_w.saturating_sub(1));
            let px = img.get_pixel(sx, sy);
            out.push([
                clamp_f16_finite(px[0]).max(0.0),
                clamp_f16_finite(px[1]).max(0.0),
                clamp_f16_finite(px[2]).max(0.0),
            ]);
        }
    }
    Some(out)
}

fn generate_procedural_softbox(w: u32, h: u32) -> Vec<[f32; 3]> {
    let mut out = Vec::with_capacity((w * h) as usize);
    for y in 0..h {
        let v = (y as f32 + 0.5) / h as f32;
        let theta = v * std::f32::consts::PI;
        let dy = theta.cos();
        let st = theta.sin();
        for x in 0..w {
            let u = (x as f32 + 0.5) / w as f32;
            let phi = u * std::f32::consts::TAU - std::f32::consts::PI;
            let dx = st * phi.sin();
            let dz = st * phi.cos();
            let horizon = (-dy.abs() * 5.0).exp();
            let mut r = 0.045 + 0.08 * horizon;
            let mut g = 0.050 + 0.09 * horizon;
            let mut b = 0.062 + 0.11 * horizon;
            let top = ((dy - 0.52) / 0.16).clamp(0.0, 1.0) * (-(dx * dx) / 0.34 - (dz * dz) / 0.42).exp();
            r += top * 6.5;
            g += top * 6.2;
            b += top * 5.9;
            let key_d = (dx * 0.74 + dy * 0.36 + dz * 0.56).max(0.0);
            let key = key_d.powf(14.0) * 5.0;
            r += key * 1.08;
            g += key * 0.96;
            b += key * 0.84;
            let rim_d = (dx * -0.82 + dy * 0.24 - dz * 0.52).max(0.0);
            let rim = rim_d.powf(18.0) * 3.8;
            r += rim * 0.62;
            g += rim * 0.86;
            b += rim * 1.15;
            out.push([r, g, b]);
        }
    }
    out
}

fn downsample_box_blur_wrap(
    src: &[[f32; 3]],
    sw: u32,
    sh: u32,
    dw: u32,
    dh: u32,
) -> Vec<[f32; 3]> {
    let mut dst = vec![[0.0_f32; 3]; (dw * dh) as usize];
    for y in 0..dh {
        let sy0 = ((y as f32 * sh as f32) / dh as f32).floor() as i32;
        for x in 0..dw {
            let sx0 = ((x as f32 * sw as f32) / dw as f32).floor() as i32;
            let mut acc = [0.0_f32; 3];
            let mut cnt = 0.0_f32;
            for ky in -1..=2 {
                let sy = (sy0 + ky).clamp(0, sh as i32 - 1) as u32;
                for kx in -1..=2 {
                    let sx = (sx0 + kx).rem_euclid(sw as i32) as u32;
                    let p = src[(sy * sw + sx) as usize];
                    acc[0] += p[0];
                    acc[1] += p[1];
                    acc[2] += p[2];
                    cnt += 1.0;
                }
            }
            dst[(y * dw + x) as usize] = [acc[0] / cnt, acc[1] / cnt, acc[2] / cnt];
        }
    }
    dst
}

fn build_brdf_lut(size: u32) -> Vec<u16> {
    // Analytic Karis split-sum DFG approximation (fast, exact to ~0.008 across studio roughness range).
    let mut out = Vec::with_capacity((size * size * 4) as usize);
    for y in 0..size {
        let roughness = ((y as f32 + 0.5) / size as f32).clamp(0.02, 1.0);
        for x in 0..size {
            let ndotv = ((x as f32 + 0.5) / size as f32).clamp(0.001, 1.0);
            let c0 = [-1.0_f32, -0.0275, -0.572, 0.022];
            let c1 = [1.0_f32, 0.0425, 1.04, -0.04];
            let r = [
                roughness * c0[0] + c1[0],
                roughness * c0[1] + c1[1],
                roughness * c0[2] + c1[2],
                roughness * c0[3] + c1[3],
            ];
            let a004 = (r[0] * r[0]).min((-9.28 * ndotv).exp2()) * r[0] + r[1];
            let scale = (-1.04 * a004 + r[2]).clamp(0.0, 1.0);
            let bias = (1.04 * a004 + r[3]).clamp(0.0, 1.0);
            out.push(f16::from_f32(scale).to_bits());
            out.push(f16::from_f32(bias).to_bits());
            out.push(f16::from_f32(0.0).to_bits());
            out.push(f16::from_f32(1.0).to_bits());
        }
    }
    out
}
