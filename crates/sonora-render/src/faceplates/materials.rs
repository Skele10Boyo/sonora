use std::path::{Path, PathBuf};

/// CPU-resident linear non-premultiplied RGBA mipmap pyramid ready for upload into `Rgba8UnormSrgb`.
///
/// Unlike [`super::DecalCpuMipChain`], optical material tiles store **surface albedo** in `RGB`
/// and **periodic micro-height relief** (`0.0..=1.0`, `0.5` / `128` neutral plane) in `Alpha`.
/// `RGB` is **never** premultiplied by `Alpha`, and every Lanczos-3 mip pass wraps toroidally
/// (`rem_euclid`) across texture boundaries so all mip levels tile seamlessly without seams.
#[derive(Clone, Debug)]
pub struct OpticalMaterialCpuMipChain {
    pub width: u32,
    pub height: u32,
    /// `(mip_w, mip_h, srgb_rgb_plus_linear_height_a)` for levels `0..mip_level_count` down to `1x1`.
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

#[inline]
fn sinc_pi(x: f32) -> f32 {
    if x.abs() < 1.0e-6 {
        1.0
    } else {
        let px = std::f32::consts::PI * x;
        px.sin() / px
    }
}

#[inline]
fn lanczos3_weight(x: f32) -> f32 {
    let ax = x.abs();
    if ax < 1.0e-6 {
        1.0
    } else if ax >= 3.0 {
        0.0
    } else {
        sinc_pi(ax) * sinc_pi(ax / 3.0)
    }
}

/// Separable 2-pass Lanczos-3 downsampler operating in linear non-premultiplied RGBA space
/// with periodic toroidal wrap (`rem_euclid`) boundary indexing.
/// Each channel (`R`, `G`, `B`, `A`) is clamped independently to `[0.0, 1.0]`.
fn downsample_lanczos3_periodic(
    src: &[[f32; 4]],
    src_w: u32,
    src_h: u32,
    dst_w: u32,
    dst_h: u32,
) -> Vec<[f32; 4]> {
    let sw = src_w as usize;
    let sh = src_h as usize;
    let dw = dst_w as usize;
    let dh = dst_h as usize;
    let sw_i = sw as isize;
    let sh_i = sh as isize;

    // Horizontal pass: `(src_w, src_h) -> (dst_w, src_h)` with periodic wrap.
    let scale_x = src_w as f32 / dst_w as f32;
    let support_x = scale_x.max(1.0);
    let radius_x = 3.0 * support_x;
    let mut temp = vec![[0.0_f32; 4]; dw * sh];

    for dx in 0..dw {
        let center = (dx as f32 + 0.5) * scale_x - 0.5;
        let x0 = (center - radius_x).floor() as isize;
        let x1 = (center + radius_x).ceil() as isize;
        let mut weights = Vec::with_capacity((x1 - x0 + 1).max(1) as usize);
        let mut w_sum = 0.0_f32;
        for sx_i in x0..=x1 {
            let wt = lanczos3_weight((sx_i as f32 - center) / support_x);
            if wt.abs() > 1.0e-6 {
                let wx = sx_i.rem_euclid(sw_i) as usize;
                weights.push((wx, wt));
                w_sum += wt;
            }
        }
        let inv_w = if w_sum.abs() > 1.0e-6 { 1.0 / w_sum } else { 0.0 };
        for sy in 0..sh {
            let row_off = sy * sw;
            let mut acc = [0.0_f32; 4];
            for &(wx, wt) in &weights {
                let p = src[row_off + wx];
                acc[0] += p[0] * wt;
                acc[1] += p[1] * wt;
                acc[2] += p[2] * wt;
                acc[3] += p[3] * wt;
            }
            temp[sy * dw + dx] = [
                (acc[0] * inv_w).clamp(0.0, 1.0),
                (acc[1] * inv_w).clamp(0.0, 1.0),
                (acc[2] * inv_w).clamp(0.0, 1.0),
                (acc[3] * inv_w).clamp(0.0, 1.0),
            ];
        }
    }

    // Vertical pass: `(dst_w, src_h) -> (dst_w, dst_h)` with periodic wrap.
    let scale_y = src_h as f32 / dst_h as f32;
    let support_y = scale_y.max(1.0);
    let radius_y = 3.0 * support_y;
    let mut dst = vec![[0.0_f32; 4]; dw * dh];

    for dy in 0..dh {
        let center = (dy as f32 + 0.5) * scale_y - 0.5;
        let y0 = (center - radius_y).floor() as isize;
        let y1 = (center + radius_y).ceil() as isize;
        let mut weights = Vec::with_capacity((y1 - y0 + 1).max(1) as usize);
        let mut w_sum = 0.0_f32;
        for sy_i in y0..=y1 {
            let wt = lanczos3_weight((sy_i as f32 - center) / support_y);
            if wt.abs() > 1.0e-6 {
                let wy = sy_i.rem_euclid(sh_i) as usize;
                weights.push((wy, wt));
                w_sum += wt;
            }
        }
        let inv_w = if w_sum.abs() > 1.0e-6 { 1.0 / w_sum } else { 0.0 };
        for dx in 0..dw {
            let mut acc = [0.0_f32; 4];
            for &(wy, wt) in &weights {
                let p = temp[wy * dw + dx];
                acc[0] += p[0] * wt;
                acc[1] += p[1] * wt;
                acc[2] += p[2] * wt;
                acc[3] += p[3] * wt;
            }
            dst[dy * dw + dx] = [
                (acc[0] * inv_w).clamp(0.0, 1.0),
                (acc[1] * inv_w).clamp(0.0, 1.0),
                (acc[2] * inv_w).clamp(0.0, 1.0),
                (acc[3] * inv_w).clamp(0.0, 1.0),
            ];
        }
    }

    dst
}

impl OpticalMaterialCpuMipChain {
    pub fn mip_level_count(&self) -> u32 {
        self.levels.len() as u32
    }

    pub fn from_png_path(path: &Path) -> Result<Self, String> {
        let img = image::open(path)
            .map_err(|e| format!("failed to decode optical material PNG {}: {e}", path.display()))?
            .to_rgba8();
        Ok(Self::from_rgba8(img.width(), img.height(), img.as_raw()))
    }

    pub fn from_png_bytes(bytes: &[u8]) -> Result<Self, String> {
        let img = image::load_from_memory(bytes)
            .map_err(|e| format!("failed to decode optical material PNG bytes: {e}"))?
            .to_rgba8();
        Ok(Self::from_rgba8(img.width(), img.height(), img.as_raw()))
    }

    /// Converts non-premultiplied `RGBA8` (`RGB` = sRGB albedo, `A` = linear micro-height `0..=1`)
    /// into linear space without alpha premultiplication and builds a periodic toroidal Lanczos-3
    /// mipmap pyramid down to `1x1`.
    pub fn from_rgba8(width: u32, height: u32, raw_rgba: &[u8]) -> Self {
        let w0 = width.max(1);
        let h0 = height.max(1);
        assert_eq!(
            raw_rgba.len(),
            (w0 as usize) * (h0 as usize) * 4,
            "raw_rgba buffer size mismatch for {w0}x{h0}"
        );

        let mut cur_w = w0;
        let mut cur_h = h0;
        let mut cur_lin = vec![[0.0_f32; 4]; (w0 as usize) * (h0 as usize)];
        for (i, px) in raw_rgba.chunks_exact(4).enumerate() {
            cur_lin[i] = [
                srgb_u8_to_linear(px[0]),
                srgb_u8_to_linear(px[1]),
                srgb_u8_to_linear(px[2]),
                px[3] as f32 / 255.0,
            ];
        }

        let mip_count = (32 - w0.max(h0).leading_zeros()).max(1);
        let mut levels = Vec::with_capacity(mip_count as usize);

        loop {
            let mut encoded = Vec::with_capacity((cur_w as usize) * (cur_h as usize) * 4);
            for p in &cur_lin {
                encoded.push(linear_to_srgb_u8(p[0]));
                encoded.push(linear_to_srgb_u8(p[1]));
                encoded.push(linear_to_srgb_u8(p[2]));
                encoded.push((p[3].clamp(0.0, 1.0) * 255.0).round() as u8);
            }
            levels.push((cur_w, cur_h, encoded));

            if cur_w == 1 && cur_h == 1 {
                break;
            }
            let next_w = (cur_w / 2).max(1);
            let next_h = (cur_h / 2).max(1);
            let next_lin = downsample_lanczos3_periodic(&cur_lin, cur_w, cur_h, next_w, next_h);
            cur_w = next_w;
            cur_h = next_h;
            cur_lin = next_lin;
        }

        Self {
            width: w0,
            height: h0,
            levels,
        }
    }
}

/// Shared periodic trilinear + `16x` anisotropic sampler for seamless optical material tiles.
pub fn create_material_periodic_sampler(device: &wgpu::Device) -> wgpu::Sampler {
    device.create_sampler(&wgpu::SamplerDescriptor {
        label: Some("sonora_optical_material_periodic_sampler"),
        address_mode_u: wgpu::AddressMode::Repeat,
        address_mode_v: wgpu::AddressMode::Repeat,
        address_mode_w: wgpu::AddressMode::Repeat,
        mag_filter: wgpu::FilterMode::Linear,
        min_filter: wgpu::FilterMode::Linear,
        mipmap_filter: wgpu::MipmapFilterMode::Linear,
        anisotropy_clamp: 16,
        ..Default::default()
    })
}

/// GPU-resident non-premultiplied periodic mipmapped optical material texture (`Rgba8UnormSrgb`).
pub struct OpticalMaterialTexture {
    pub texture: wgpu::Texture,
    pub view: wgpu::TextureView,
    pub width: u32,
    pub height: u32,
    pub mip_level_count: u32,
    pub vram_bytes: u64,
}

impl OpticalMaterialTexture {
    pub fn resolve_material_path(filename: &str) -> PathBuf {
        let rel = Path::new("assets").join("materials").join(filename);
        if rel.exists() {
            return rel;
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                let beside = dir.join("assets").join("materials").join(filename);
                if beside.exists() {
                    return beside;
                }
                let up2 = dir.join("../../assets/materials").join(filename);
                if up2.exists() {
                    return up2;
                }
            }
        }
        let manifest_rel = Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../assets/materials")
            .join(filename);
        if manifest_rel.exists() {
            return manifest_rel;
        }
        rel
    }

    pub fn from_material_file(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        filename: &str,
        fallback_rgb: [u8; 3],
    ) -> Self {
        let path = Self::resolve_material_path(filename);
        let chain = match OpticalMaterialCpuMipChain::from_png_path(&path) {
            Ok(c) => c,
            Err(err) => {
                eprintln!("[sonora-render] optical material fallback for {filename}: {err}");
                let px = [fallback_rgb[0], fallback_rgb[1], fallback_rgb[2], 128u8];
                let mut raw = Vec::with_capacity(64 * 64 * 4);
                for _ in 0..(64 * 64) {
                    raw.extend_from_slice(&px);
                }
                OpticalMaterialCpuMipChain::from_rgba8(64, 64, &raw)
            }
        };
        Self::upload(device, queue, filename, &chain)
    }

    pub fn upload(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        label: &str,
        chain: &OpticalMaterialCpuMipChain,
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

        let mut vram_bytes = 0u64;
        for (mip_idx, (mw, mh, bytes)) in chain.levels.iter().enumerate() {
            vram_bytes = vram_bytes.saturating_add((*mw as u64) * (*mh as u64) * 4);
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
            vram_bytes,
        }
    }
}

/// Shared resident pack of all 6 seamless `512x512` optical macro material tiles (`~8.00 MB` VRAM).
/// Allocated once on `SonoraRenderer` and accounted in `shared_bytes` so preset switches incur
/// `0` bytes of dynamic allocation or churn.
pub struct OpticalMaterialPack {
    pub sampler: wgpu::Sampler,
    pub santos_rosewood: OpticalMaterialTexture,
    pub anodized_black_al: OpticalMaterialTexture,
    pub clear_silver_al: OpticalMaterialTexture,
    pub warm_cotton_cardstock: OpticalMaterialTexture,
    pub satin_champagne_gold_al: OpticalMaterialTexture,
    pub sapphire_cerulean_meter_card: OpticalMaterialTexture,
    pub vram_bytes: u64,
}

impl OpticalMaterialPack {
    pub fn load(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
        let sampler = create_material_periodic_sampler(device);
        let santos_rosewood = OpticalMaterialTexture::from_material_file(
            device,
            queue,
            "santos_rosewood_lacquer.png",
            [82, 35, 20],
        );
        let anodized_black_al = OpticalMaterialTexture::from_material_file(
            device,
            queue,
            "anodized_black_brushed_al.png",
            [33, 33, 38],
        );
        let clear_silver_al = OpticalMaterialTexture::from_material_file(
            device,
            queue,
            "clear_silver_rack_al.png",
            [184, 187, 192],
        );
        let warm_cotton_cardstock = OpticalMaterialTexture::from_material_file(
            device,
            queue,
            "warm_cotton_vu_cardstock.png",
            [233, 220, 196],
        );
        let satin_champagne_gold_al = OpticalMaterialTexture::from_material_file(
            device,
            queue,
            "satin_champagne_gold_al.png",
            [207, 193, 168],
        );
        let sapphire_cerulean_meter_card = OpticalMaterialTexture::from_material_file(
            device,
            queue,
            "sapphire_cerulean_meter_card.png",
            [18, 106, 226],
        );
        let vram_bytes = santos_rosewood.vram_bytes
            + anodized_black_al.vram_bytes
            + clear_silver_al.vram_bytes
            + warm_cotton_cardstock.vram_bytes
            + satin_champagne_gold_al.vram_bytes
            + sapphire_cerulean_meter_card.vram_bytes;
        Self {
            sampler,
            santos_rosewood,
            anodized_black_al,
            clear_silver_al,
            warm_cotton_cardstock,
            satin_champagne_gold_al,
            sapphire_cerulean_meter_card,
            vram_bytes,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_six_optical_materials_decode_and_wrap_seamlessly() {
        // 1. Explicit non-premultiplied preservation check: RGB must NOT be scaled by Alpha.
        let mut synth = Vec::with_capacity(4 * 4 * 4);
        for _ in 0..16 {
            synth.extend_from_slice(&[220, 180, 140, 32]);
        }
        let synth_chain = OpticalMaterialCpuMipChain::from_rgba8(4, 4, &synth);
        assert_eq!(synth_chain.levels[0].2[0..4], [220, 180, 140, 32]);
        assert_eq!(synth_chain.levels.last().unwrap().0, 1);
        assert_eq!(synth_chain.levels.last().unwrap().1, 1);
        assert_eq!(synth_chain.levels.last().unwrap().2, vec![220, 180, 140, 32]);

        let files = [
            "santos_rosewood_lacquer.png",
            "anodized_black_brushed_al.png",
            "clear_silver_rack_al.png",
            "warm_cotton_vu_cardstock.png",
            "satin_champagne_gold_al.png",
            "sapphire_cerulean_meter_card.png",
        ];
        for fname in files {
            let path = OpticalMaterialTexture::resolve_material_path(fname);
            let bytes = std::fs::read(&path)
                .unwrap_or_else(|e| panic!("failed to read {}: {e}", path.display()));
            let img = image::load_from_memory(&bytes)
                .unwrap_or_else(|e| panic!("failed to decode {fname}: {e}"))
                .to_rgba8();
            assert_eq!(img.dimensions(), (512, 512), "{fname} must be 512x512");

            let raw = img.as_raw();
            let chain = OpticalMaterialCpuMipChain::from_png_bytes(&bytes)
                .unwrap_or_else(|e| panic!("chain failed for {fname}: {e}"));
            assert_eq!(chain.mip_level_count(), 10, "{fname} must have 10 mip levels");
            assert_eq!(chain.levels[9].0, 1);
            assert_eq!(chain.levels[9].1, 1);

            // Confirm Alpha encodes centered micro-height (~128) with non-trivial variance
            // and RGB is non-premultiplied (bright pixels exist even where A < 100).
            let mut a_sum = 0u64;
            let mut a_sq_sum = 0u64;
            let mut has_non_premult = false;
            let n = 512usize * 512usize;
            for px in chain.levels[0].2.chunks_exact(4) {
                let a = px[3] as u64;
                a_sum += a;
                a_sq_sum += a * a;
                if px[3] < 100 && px[0].max(px[1]).max(px[2]) > px[3] {
                    has_non_premult = true;
                }
            }
            let a_mean = a_sum as f64 / n as f64;
            let a_var = (a_sq_sum as f64 / n as f64) - a_mean * a_mean;
            assert!(
                (115.0..=141.0).contains(&a_mean),
                "{fname} alpha micro-height mean {a_mean:.2} not centered near 128"
            );
            assert!(
                a_var > 25.0,
                "{fname} alpha micro-height variance {a_var:.2} unexpectedly flat"
            );
            assert!(
                has_non_premult || fname == "anodized_black_brushed_al.png",
                "{fname} must preserve non-premultiplied RGB above low alpha"
            );

            // Periodic toroidal Lanczos-3 invariance check: roll base tile by (128, 128) and verify
            // every mip level 1..=6 matches the rolled reference within <= 1 LSB quantization.
            let shift_x = 128usize;
            let shift_y = 128usize;
            let mut rolled = vec![0u8; raw.len()];
            for y in 0..512usize {
                let sy = (y + shift_y) % 512;
                for x in 0..512usize {
                    let sx = (x + shift_x) % 512;
                    let src_off = (sy * 512 + sx) * 4;
                    let dst_off = (y * 512 + x) * 4;
                    rolled[dst_off..dst_off + 4].copy_from_slice(&raw[src_off..src_off + 4]);
                }
            }
            let rolled_chain = OpticalMaterialCpuMipChain::from_rgba8(512, 512, &rolled);
            for mip in 1..=6usize {
                let (mw, mh, ref_lvl) = &chain.levels[mip];
                let (rw, rh, rol_lvl) = &rolled_chain.levels[mip];
                assert_eq!((mw, mh), (rw, rh));
                let msx = shift_x >> mip;
                let msy = shift_y >> mip;
                let mw_u = *mw as usize;
                let mh_u = *mh as usize;
                let mut max_diff = 0u8;
                for y in 0..mh_u {
                    let sy = (y + msy) % mh_u;
                    for x in 0..mw_u {
                        let sx = (x + msx) % mw_u;
                        let r_off = (sy * mw_u + sx) * 4;
                        let o_off = (y * mw_u + x) * 4;
                        for c in 0..4 {
                            max_diff = max_diff.max(ref_lvl[r_off + c].abs_diff(rol_lvl[o_off + c]));
                        }
                    }
                }
                assert!(
                    max_diff <= 1,
                    "{fname} mip {mip} ({mw}x{mh}) broke periodic wrap invariance: max_diff={max_diff}"
                );
            }
        }
    }
}
