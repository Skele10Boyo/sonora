use std::path::{Path, PathBuf};

/// CPU-resident linear premultiplied-alpha mipmap pyramid ready for upload into `Rgba8UnormSrgb`.
#[derive(Clone, Debug)]
pub struct DecalCpuMipChain {
    pub width: u32,
    pub height: u32,
    /// `(mip_w, mip_h, srgb_premultiplied_rgba8)` for levels `0..mip_level_count` down to `1x1`.
    pub levels: Vec<(u32, u32, Vec<u8>)>,
}

#[inline]
fn srgb_u8_to_linear(v: u8) -> f32 {
    let x = v as f32 / 255.0;
    if x <= 0.04045 {
        x / 12.92
    } else {
        ((x + 0.055) / 1.055).powf(2.4)
    }
}

#[inline]
fn linear_to_srgb_u8(v: f32) -> u8 {
    let c = v.clamp(0.0, 1.0);
    let s = if c <= 0.003_130_8 {
        c * 12.92
    } else {
        1.055 * c.powf(1.0 / 2.4) - 0.055
    };
    (s.clamp(0.0, 1.0) * 255.0).round() as u8
}

impl DecalCpuMipChain {
    pub fn mip_level_count(&self) -> u32 {
        self.levels.len() as u32
    }

    pub fn from_png_path(path: &Path) -> Result<Self, String> {
        let img = image::open(path)
            .map_err(|e| format!("failed to decode decal PNG {}: {e}", path.display()))?
            .to_rgba8();
        Ok(Self::from_rgba8(img.width(), img.height(), img.as_raw()))
    }

    /// Converts straight `RGBA8` (`sRGB` color + linear alpha) to linear premultiplied space
    /// and generates a complete area-weighted polyphase box-filtered mip chain down to `1x1`.
    pub fn from_rgba8(width: u32, height: u32, straight_rgba: &[u8]) -> Self {
        let w0 = width.max(1);
        let h0 = height.max(1);
        assert_eq!(
            straight_rgba.len(),
            (w0 as usize) * (h0 as usize) * 4,
            "straight_rgba buffer size mismatch for {w0}x{h0}"
        );

        let mut cur_w = w0;
        let mut cur_h = h0;
        let mut cur_pm = vec![[0.0_f32; 4]; (w0 as usize) * (h0 as usize)];
        for (i, px) in straight_rgba.chunks_exact(4).enumerate() {
            let a = px[3] as f32 / 255.0;
            if a > 0.0 {
                cur_pm[i] = [
                    srgb_u8_to_linear(px[0]) * a,
                    srgb_u8_to_linear(px[1]) * a,
                    srgb_u8_to_linear(px[2]) * a,
                    a,
                ];
            }
        }

        let mip_count = (32 - w0.max(h0).leading_zeros()).max(1);
        let mut levels = Vec::with_capacity(mip_count as usize);

        loop {
            let mut encoded = Vec::with_capacity((cur_w as usize) * (cur_h as usize) * 4);
            for p in &cur_pm {
                let a_u8 = (p[3].clamp(0.0, 1.0) * 255.0).round() as u8;
                if a_u8 == 0 {
                    encoded.extend_from_slice(&[0, 0, 0, 0]);
                } else {
                    encoded.push(linear_to_srgb_u8(p[0]));
                    encoded.push(linear_to_srgb_u8(p[1]));
                    encoded.push(linear_to_srgb_u8(p[2]));
                    encoded.push(a_u8);
                }
            }
            levels.push((cur_w, cur_h, encoded));

            if cur_w == 1 && cur_h == 1 {
                break;
            }
            let next_w = (cur_w / 2).max(1);
            let next_h = (cur_h / 2).max(1);
            let mut next_pm = vec![[0.0_f32; 4]; (next_w as usize) * (next_h as usize)];

            // Area-weighted polyphase box filter keeps odd widths (1537, 667, 967, 1313) centered
            // and energy-conserving with zero dark fringes or sub-texel shift.
            let sx = cur_w as f32 / next_w as f32;
            let sy = cur_h as f32 / next_h as f32;

            for dy in 0..next_h {
                let y_lo = dy as f32 * sy;
                let y_hi = (dy + 1) as f32 * sy;
                let iy0 = y_lo.floor() as u32;
                let iy1 = (y_hi.ceil() as u32).min(cur_h);

                for dx in 0..next_w {
                    let x_lo = dx as f32 * sx;
                    let x_hi = (dx + 1) as f32 * sx;
                    let ix0 = x_lo.floor() as u32;
                    let ix1 = (x_hi.ceil() as u32).min(cur_w);

                    let mut acc = [0.0_f32; 4];
                    let mut w_sum = 0.0_f32;

                    for sy_i in iy0..iy1 {
                        let oy = ((sy_i + 1) as f32).min(y_hi) - (sy_i as f32).max(y_lo);
                        if oy <= 0.0 {
                            continue;
                        }
                        let row_off = (sy_i * cur_w) as usize;
                        for sx_i in ix0..ix1 {
                            let ox = ((sx_i + 1) as f32).min(x_hi) - (sx_i as f32).max(x_lo);
                            if ox <= 0.0 {
                                continue;
                            }
                            let wt = ox * oy;
                            let sp = cur_pm[row_off + sx_i as usize];
                            acc[0] += sp[0] * wt;
                            acc[1] += sp[1] * wt;
                            acc[2] += sp[2] * wt;
                            acc[3] += sp[3] * wt;
                            w_sum += wt;
                        }
                    }

                    if w_sum > 0.0 {
                        let inv = 1.0 / w_sum;
                        next_pm[(dy * next_w + dx) as usize] = [
                            acc[0] * inv,
                            acc[1] * inv,
                            acc[2] * inv,
                            acc[3] * inv,
                        ];
                    }
                }
            }

            cur_w = next_w;
            cur_h = next_h;
            cur_pm = next_pm;
        }

        Self {
            width: w0,
            height: h0,
            levels,
        }
    }
}

/// GPU-resident premultiplied-alpha mipmapped brand decal (`Rgba8UnormSrgb`).
pub struct DecalTexture {
    pub texture: wgpu::Texture,
    pub view: wgpu::TextureView,
    pub width: u32,
    pub height: u32,
    pub mip_level_count: u32,
}

impl DecalTexture {
    #[inline]
    pub fn aspect_ratio(&self) -> f32 {
        self.width as f32 / self.height.max(1) as f32
    }

    pub fn resolve_branding_path(filename: &str) -> PathBuf {
        let rel = Path::new("assets").join("branding").join(filename);
        if rel.exists() {
            return rel;
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                let beside = dir.join("assets").join("branding").join(filename);
                if beside.exists() {
                    return beside;
                }
            }
        }
        let manifest_rel = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../assets/branding")
            .join(filename);
        if manifest_rel.exists() {
            return manifest_rel;
        }
        rel
    }

    pub fn from_branding_file(device: &wgpu::Device, queue: &wgpu::Queue, filename: &str) -> Self {
        let path = Self::resolve_branding_path(filename);
        let chain = match DecalCpuMipChain::from_png_path(&path) {
            Ok(c) => c,
            Err(err) => {
                eprintln!("[sonora-render] decal fallback for {filename}: {err}");
                DecalCpuMipChain::from_rgba8(1, 1, &[0, 0, 0, 0])
            }
        };
        Self::upload(device, queue, filename, &chain)
    }

    pub fn upload(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        label: &str,
        chain: &DecalCpuMipChain,
    ) -> Self {
        let mip_level_count = chain.mip_level_count().max(1);
        let texture = device.create_texture(&wgpu::TextureDescriptor {
            label: Some(label),
            size: wgpu::Extent3d {
                width: chain.width,
                height: chain.height,
                depth_or_array_layers: 1,
            },
            mip_level_count,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });

        for (mip_idx, (mw, mh, bytes)) in chain.levels.iter().enumerate() {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &texture,
                    mip_level: mip_idx as u32,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                bytes,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(*mw * 4),
                    rows_per_image: Some(*mh),
                },
                wgpu::Extent3d {
                    width: *mw,
                    height: *mh,
                    depth_or_array_layers: 1,
                },
            );
        }

        let view = texture.create_view(&wgpu::TextureViewDescriptor::default());
        Self {
            texture,
            view,
            width: chain.width,
            height: chain.height,
            mip_level_count,
        }
    }
}

/// Dedicated trilinear `ClampToEdge` sampler for high-DPI metallic brand decals.
pub fn create_decal_trilinear_sampler(device: &wgpu::Device) -> wgpu::Sampler {
    device.create_sampler(&wgpu::SamplerDescriptor {
        label: Some("sonora_decal_trilinear_sampler"),
        mag_filter: wgpu::FilterMode::Linear,
        min_filter: wgpu::FilterMode::Linear,
        mipmap_filter: wgpu::MipmapFilterMode::Linear,
        address_mode_u: wgpu::AddressMode::ClampToEdge,
        address_mode_v: wgpu::AddressMode::ClampToEdge,
        address_mode_w: wgpu::AddressMode::ClampToEdge,
        anisotropy_clamp: 4,
        ..Default::default()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_ten_branding_decals_decode_cleanly() {
        let expected: [(&str, u32, u32); 10] = [
            ("sony_wordmark_chrome.png", 1537, 304),
            ("sony_es_gold_ingot.png", 667, 418),
            ("sony_series2000_reference.png", 967, 159),
            ("sony_ta_e2000esd_model_silk.png", 1313, 139),
            ("technics_wordmark_metal.png", 791, 166),
            ("sansui_emblem_gold.png", 447, 380),
            ("pioneer_tuningfork_metal.png", 796, 157),
            ("alpine_five_stripe_metal.png", 795, 142),
            ("kenwood_red_triangle_metal.png", 748, 146),
            ("klark_teknik_nameplate.png", 788, 240),
        ];

        for (file, exp_w, exp_h) in expected {
            let path = DecalTexture::resolve_branding_path(file);
            assert!(path.exists(), "missing branding decal {}", path.display());
            let chain = DecalCpuMipChain::from_png_path(&path).expect("decode PNG");
            assert_eq!((chain.width, chain.height), (exp_w, exp_h), "{file}");
            let (last_w, last_h, _) = chain.levels.last().expect("at least 1x1 mip");
            assert_eq!((*last_w, *last_h), (1, 1), "{file} must terminate at 1x1 mip");
            if file == "sony_wordmark_chrome.png" {
                assert_eq!(chain.mip_level_count(), 11);
            }
            for (mip_i, (_mw, _mh, bytes)) in chain.levels.iter().enumerate() {
                for px in bytes.chunks_exact(4) {
                    if px[3] == 0 {
                        assert_eq!(
                            &px[0..3],
                            &[0, 0, 0],
                            "{file} mip {mip_i} leaked non-zero RGB into transparent pixel"
                        );
                    }
                }
            }
        }
    }

    #[test]
    fn premultiplied_mipchain_kills_transparent_halo_rgb() {
        // White opaque pixel adjacent to bright-red transparent pixel: mip RGB must stay pure white.
        let src = [
            255u8, 255, 255, 255,
            255, 0, 0, 0,
            255, 0, 0, 0,
            255, 0, 0, 0,
        ];
        let chain = DecalCpuMipChain::from_rgba8(2, 2, &src);
        assert_eq!(chain.mip_level_count(), 2);
        let (lw, lh, l1) = &chain.levels[1];
        assert_eq!((*lw, *lh), (1, 1));
        assert_eq!(l1[0], l1[1]);
        assert_eq!(l1[1], l1[2]);
        assert_eq!(l1[3], 64);
    }
}
