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

/// Separable 2-pass Lanczos-3 downsampler operating in linear premultiplied RGBA space.
/// Clamps `a` to `[0, 1]` and `rgb` strictly to `[0, a]` to prevent overshoot ringing halos.
fn downsample_lanczos3_pm(src: &[[f32; 4]], src_w: u32, src_h: u32, dst_w: u32, dst_h: u32) -> Vec<[f32; 4]> {
    let sw = src_w as usize;
    let sh = src_h as usize;
    let dw = dst_w as usize;
    let dh = dst_h as usize;

    // Horizontal pass: `(src_w, src_h) -> (dst_w, src_h)`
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
                let cx = sx_i.clamp(0, sw as isize - 1) as usize;
                weights.push((cx, wt));
                w_sum += wt;
            }
        }
        let inv_w = if w_sum.abs() > 1.0e-6 { 1.0 / w_sum } else { 0.0 };
        for sy in 0..sh {
            let row_off = sy * sw;
            let mut acc = [0.0_f32; 4];
            for &(cx, wt) in &weights {
                let p = src[row_off + cx];
                acc[0] += p[0] * wt;
                acc[1] += p[1] * wt;
                acc[2] += p[2] * wt;
                acc[3] += p[3] * wt;
            }
            let a = (acc[3] * inv_w).clamp(0.0, 1.0);
            temp[sy * dw + dx] = [
                (acc[0] * inv_w).clamp(0.0, a),
                (acc[1] * inv_w).clamp(0.0, a),
                (acc[2] * inv_w).clamp(0.0, a),
                a,
            ];
        }
    }

    // Vertical pass: `(dst_w, src_h) -> (dst_w, dst_h)`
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
                let cy = sy_i.clamp(0, sh as isize - 1) as usize;
                weights.push((cy, wt));
                w_sum += wt;
            }
        }
        let inv_w = if w_sum.abs() > 1.0e-6 { 1.0 / w_sum } else { 0.0 };
        for dx in 0..dw {
            let mut acc = [0.0_f32; 4];
            for &(cy, wt) in &weights {
                let p = temp[cy * dw + dx];
                acc[0] += p[0] * wt;
                acc[1] += p[1] * wt;
                acc[2] += p[2] * wt;
                acc[3] += p[3] * wt;
            }
            let a = (acc[3] * inv_w).clamp(0.0, 1.0);
            dst[dy * dw + dx] = [
                (acc[0] * inv_w).clamp(0.0, a),
                (acc[1] * inv_w).clamp(0.0, a),
                (acc[2] * inv_w).clamp(0.0, a),
                a,
            ];
        }
    }

    dst
}

/// Applies a subtle `amount` unsharp-mask pass in linear premultiplied space using a 3x3
/// `[1,2,1;2,4,2;1,2,1]/16` Gaussian kernel. Alpha stays untouched and RGB is strictly
/// clamped to `[0.0, premult_alpha]` so zero halo ringing can occur.
fn apply_unsharp_pm(buf: &mut [[f32; 4]], width: u32, height: u32, amount: f32) {
    let w = width as usize;
    let h = height as usize;
    if w <= 1 && h <= 1 {
        return;
    }
    let src = buf.to_vec();
    let max_x = w as isize - 1;
    let max_y = h as isize - 1;
    const K: [f32; 3] = [1.0 / 4.0, 2.0 / 4.0, 1.0 / 4.0];

    for y in 0..h {
        let yi = y as isize;
        for x in 0..w {
            let xi = x as isize;
            let mut blur = [0.0_f32; 3];
            for ky in -1..=1 {
                let cy = (yi + ky).clamp(0, max_y) as usize;
                let wy = K[(ky + 1) as usize];
                let row_off = cy * w;
                for kx in -1..=1 {
                    let cx = (xi + kx).clamp(0, max_x) as usize;
                    let wt = wy * K[(kx + 1) as usize];
                    let sp = src[row_off + cx];
                    blur[0] += sp[0] * wt;
                    blur[1] += sp[1] * wt;
                    blur[2] += sp[2] * wt;
                }
            }
            let p = src[y * w + x];
            let a_sharp = p[3].clamp(0.0, 1.0);
            buf[y * w + x] = [
                (p[0] + amount * (p[0] - blur[0])).clamp(0.0, a_sharp),
                (p[1] + amount * (p[1] - blur[1])).clamp(0.0, a_sharp),
                (p[2] + amount * (p[2] - blur[2])).clamp(0.0, a_sharp),
                a_sharp,
            ];
        }
    }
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
    /// and generates a Lanczos-3 mip chain down to `1x1`, with a clamped `0.22` unsharp-mask
    /// pass on mip levels `1..=3` for crisp metallic grain and fine silkscreen typography.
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
        let mut mip_idx: u32 = 0;

        loop {
            let mut encoded = Vec::with_capacity((cur_w as usize) * (cur_h as usize) * 4);
            for p in &cur_pm {
                let a = p[3].clamp(0.0, 1.0);
                let a_u8 = (a * 255.0).round() as u8;
                if a_u8 == 0 {
                    encoded.extend_from_slice(&[0, 0, 0, 0]);
                } else {
                    let a_quant = a_u8 as f32 / 255.0;
                    encoded.push(linear_to_srgb_u8(p[0].clamp(0.0, a_quant)));
                    encoded.push(linear_to_srgb_u8(p[1].clamp(0.0, a_quant)));
                    encoded.push(linear_to_srgb_u8(p[2].clamp(0.0, a_quant)));
                    encoded.push(a_u8);
                }
            }
            levels.push((cur_w, cur_h, encoded));

            if cur_w == 1 && cur_h == 1 {
                break;
            }
            let next_w = (cur_w / 2).max(1);
            let next_h = (cur_h / 2).max(1);
            let mut next_pm = downsample_lanczos3_pm(&cur_pm, cur_w, cur_h, next_w, next_h);
            mip_idx += 1;
            if (1..=3).contains(&mip_idx) && (next_w > 1 || next_h > 1) {
                apply_unsharp_pm(&mut next_pm, next_w, next_h, 0.22);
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
    pub vram_bytes: u64,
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

/// Lazy, `Weak`-refcounted GPU decal cache (`assets/branding/<filename>`).
///
/// Pre-staged decals on disk consume `0` bytes of VRAM until requested by an active faceplate.
/// Shared decals (e.g. `sony_wordmark_chrome.png`, `sony_es_gold_ingot.png`) deduplicate
/// automatically while strongly referenced; once the active faceplate drops, `Weak` entries
/// expire and `prune_dead()` drops map slots so Gate D maintains a strict `0-byte` leak.
pub struct BrandDecalCache {
    entries: std::collections::HashMap<String, std::sync::Weak<DecalTexture>>,
    sampler: wgpu::Sampler,
}

impl BrandDecalCache {
    pub fn new(device: &wgpu::Device) -> Self {
        Self {
            entries: std::collections::HashMap::new(),
            sampler: create_decal_trilinear_sampler(device),
        }
    }

    #[inline]
    pub fn sampler(&self) -> &wgpu::Sampler {
        &self.sampler
    }

    pub fn get_or_load(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        filename: &str,
    ) -> std::sync::Arc<DecalTexture> {
        if let Some(existing) = self.entries.get(filename).and_then(|w| w.upgrade()) {
            return existing;
        }
        let tex = std::sync::Arc::new(DecalTexture::from_branding_file(device, queue, filename));
        self.entries
            .insert(filename.to_owned(), std::sync::Arc::downgrade(&tex));
        tex
    }

    pub fn live_vram_bytes(&self) -> u64 {
        self.entries
            .values()
            .filter_map(|w| w.upgrade())
            .map(|arc| arc.vram_bytes)
            .sum()
    }

    pub fn live_count(&self) -> usize {
        self.entries.values().filter(|w| w.strong_count() > 0).count()
    }

    pub fn prune_dead(&mut self) {
        self.entries.retain(|_, w| w.strong_count() > 0);
    }
}

/// Shared GPU handles for Sony ES decals reused across multiple bespoke units (`TA-E2000ESD`, `TA-N77ES`, etc.).
#[derive(Clone)]
pub struct SonySharedBrandDecals {
    pub sony_wordmark: std::sync::Arc<DecalTexture>,
    pub es_ingot: std::sync::Arc<DecalTexture>,
}

impl SonySharedBrandDecals {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
        Self {
            sony_wordmark: std::sync::Arc::new(DecalTexture::from_branding_file(
                device,
                queue,
                "sony_wordmark_chrome.png",
            )),
            es_ingot: std::sync::Arc::new(DecalTexture::from_branding_file(
                device,
                queue,
                "sony_es_gold_ingot.png",
            )),
        }
    }

    pub fn from_cache(
        cache: &mut BrandDecalCache,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
    ) -> Self {
        Self {
            sony_wordmark: cache.get_or_load(device, queue, "sony_wordmark_chrome.png"),
            es_ingot: cache.get_or_load(device, queue, "sony_es_gold_ingot.png"),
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
        anisotropy_clamp: 16,
        ..Default::default()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn all_forty_nine_branding_decals_decode_cleanly() {
        let expected: [(&str, u32, u32); 49] = [
            ("sony_wordmark_chrome.png", 1537, 304), ("sony_es_gold_ingot.png", 667, 418),
            ("sony_series2000_reference.png", 967, 159), ("sony_ta_e2000esd_model_silk.png", 1313, 139),
            ("sony_spontaneous_twin_drive.png", 1156, 182), ("sony_ta_n77es_model_silk.png", 941, 158),
            ("sony_gibraltar_chassis_plaque.png", 1160, 322), ("sony_seq_711_model_silk.png", 1019, 167),
            ("technics_wordmark_metal.png", 791, 166), ("technics_sh8066_model_silk.png", 1125, 134),
            ("technics_direct_touch_badge.png", 1098, 167), ("sansui_emblem_gold.png", 447, 380),
            ("sansui_se9_model_silk.png", 1099, 150), ("pioneer_tuningfork_metal.png", 796, 157),
            ("pioneer_dex_p99rs_silk.png", 1139, 144), ("alpine_five_stripe_metal.png", 795, 142),
            ("alpine_cda_9887_biolite_silk.png", 847, 147), ("kenwood_red_triangle_metal.png", 748, 146),
            ("kenwood_excelon_dsp_badge.png", 1102, 308), ("sony_mobile_es_gold_badge.png", 815, 310),
            ("klark_teknik_nameplate.png", 788, 240), ("klark_dn60_model_plate.png", 1101, 185),
            ("sony_wordmark_dark_bronze.png", 1018, 205), ("sony_ta_e9000es_champagne_silk.png", 1927, 93),
            ("nagra_ivs_swiss_plate.png", 1032, 321), ("dorrough_40a_badge.png", 970, 293),
            ("mcintosh_gothic_emerald_logo.png", 929, 277), ("mcintosh_mpm4000_silk.png", 973, 183),
            ("sony_tc_k950es_model_silk.png", 746, 219), ("sony_seq_333es_model_silk.png", 810, 219),
            ("sony_ta_e1000esd_model_silk.png", 1217, 210), ("sony_str_d2020_model_silk.png", 927, 213),
            ("sony_seq_411_model_silk.png", 901, 219), ("technics_sh_ge90_model_silk.png", 976, 58),
            ("sony_str_av850_model_silk.png", 1077, 58), ("sony_str_d1011s_model_silk.png", 1080, 58),
            ("sony_mhc_99es_model_silk.png", 1017, 59), ("sony_up897md_model_silk.png", 826, 59),
            ("sony_rolly_sep10bt_silk.png", 1039, 59), ("pcb_enig32_fab_silk.png", 1045, 60),
            ("pcb_kapton_asic_silk.png", 825, 54), ("sony_xe744_model_silk.png", 1059, 65),
            ("sony_xe90mk2_model_silk.png", 1003, 65), ("alpine_3331_model_silk.png", 943, 66),
            ("carrozzeria_fhp999mdr_silk.png", 835, 72),
            ("pioneer_deh_p8600mp_silk.png", 958, 128), ("sony_cdx_m600_blackpanel_silk.png", 972, 87),
            ("alpine_7909j_3347_silk.png", 894, 104), ("sony_xplod_cdx_m8800_silk.png", 909, 133),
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
                    let max_srgb = linear_to_srgb_u8(px[3] as f32 / 255.0);
                    assert!(
                        px[0] <= max_srgb && px[1] <= max_srgb && px[2] <= max_srgb,
                        "{file} mip {mip_i} exceeded premultiplied alpha bound (max_srgb={max_srgb}): {px:?}"
                    );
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

    #[test]
    fn lanczos3_mip_pyramid_stays_in_premult_bounds_and_sharpens() {
        // Mid-band decal stroke/grain signal below mip-1 Nyquist (period = 6 src px -> 3 mip-1 px).
        let w = 24usize;
        let h = 16usize;
        let mut src = vec![0u8; w * h * 4];
        for y in 0..h {
            for x in 0..w {
                let lin = 0.50
                    + 0.35 * (2.0 * std::f32::consts::PI * (x as f32 + 0.5) / 6.0).cos();
                let v = linear_to_srgb_u8(lin);
                let off = (y * w + x) * 4;
                src[off] = v;
                src[off + 1] = v;
                src[off + 2] = v;
                src[off + 3] = 255;
            }
        }
        let chain = DecalCpuMipChain::from_rgba8(w as u32, h as u32, &src);
        assert!(chain.mip_level_count() >= 4);
        let (m1w, m1h, m1) = &chain.levels[1];
        assert_eq!((*m1w, *m1h), (12, 8));

        // Compare mip-1 horizontal contrast against plain 2x2 box averaging.
        let mut box_vals = Vec::with_capacity(12);
        for dx in 0..12 {
            let x0 = dx * 2;
            let avg_lin = 0.5
                * (srgb_u8_to_linear(src[x0 * 4]) + srgb_u8_to_linear(src[(x0 + 1) * 4]));
            box_vals.push(avg_lin);
        }
        let box_contrast = box_vals.iter().copied().fold(0.0_f32, f32::max)
            - box_vals.iter().copied().fold(1.0_f32, f32::min);
        let mut l3_min = 1.0_f32;
        let mut l3_max = 0.0_f32;
        for dx in 2..10 {
            let px = &m1[(4 * 12 + dx) * 4..(4 * 12 + dx) * 4 + 4];
            let v = srgb_u8_to_linear(px[0]);
            l3_min = l3_min.min(v);
            l3_max = l3_max.max(v);
        }
        let l3_contrast = l3_max - l3_min;
        assert!(
            l3_contrast > box_contrast,
            "Lanczos-3 + unsharp mip 1 contrast ({l3_contrast:.4}) should exceed box filter ({box_contrast:.4})"
        );
        // Zero overshoot beyond source `[0, premult_alpha]` in sRGB-encoded premult space across all levels.
        for (mip_i, (_mw, _mh, bytes)) in chain.levels.iter().enumerate() {
            for px in bytes.chunks_exact(4) {
                let max_srgb = linear_to_srgb_u8(px[3] as f32 / 255.0);
                assert!(
                    px[0] <= max_srgb && px[1] <= max_srgb && px[2] <= max_srgb,
                    "mip {mip_i} violated premultiplied alpha bound (max_srgb={max_srgb}): {px:?}"
                );
            }
        }
    }

    #[test]
    fn brand_decal_cache_deduplicates_and_releases_to_zero_bytes() {
        let instance = wgpu::Instance::default();
        let Some(adapter) = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::LowPower,
            force_fallback_adapter: false,
            compatible_surface: None,
            apply_limit_buckets: false,
        }))
        .ok() else {
            return;
        };
        let Ok((device, queue)) =
            pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor::default()))
        else {
            return;
        };

        let mut cache = BrandDecalCache::new(&device);
        assert_eq!(cache.live_count(), 0);
        assert_eq!(cache.live_vram_bytes(), 0);

        let a = cache.get_or_load(&device, &queue, "sony_wordmark_chrome.png");
        let b = cache.get_or_load(&device, &queue, "sony_wordmark_chrome.png");
        assert!(std::sync::Arc::ptr_eq(&a, &b));
        assert_eq!(cache.live_count(), 1);
        assert!(cache.live_vram_bytes() > 0);

        drop(a);
        assert_eq!(cache.live_count(), 1);
        drop(b);
        assert_eq!(cache.live_count(), 0);
        assert_eq!(cache.live_vram_bytes(), 0);
        cache.prune_dead();
        assert!(cache.entries.is_empty());
    }
}
