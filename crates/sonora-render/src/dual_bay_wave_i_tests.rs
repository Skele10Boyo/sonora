use sonora_core::{AudioFrameSnapshot, PresentationMode, TripodOrbitCamera};
use sonora_presets::find_preset_by_id;

use crate::quality::{MAX_PRESET_VRAM_BYTES, MAX_RESIDENT_VRAM_BYTES};
use crate::renderer::SonoraRenderer;

#[test]
fn dual_bay_car_sony_xe744_and_xrc900_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("car-sony-xe744"),
        "car-sony-xr-c900"
    );
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let xe744 = find_preset_by_id("car-sony-xe744").expect("car-sony-xe744");
    let xrc900 = find_preset_by_id("car-sony-xr-c900").expect("car-sony-xr-c900");
    let cam = TripodOrbitCamera::new(xe744.tripod, xe744.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_xe744_5k_test_out"),
        size: wgpu::Extent3d {
            width: 5120,
            height: 1440,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = 48.0;
    renderer.load_preset(xe744).expect("load car-sony-xe744");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);
    // XE-744 loads sony_wordmark_chrome.png + sony_xe744_model_silk.png = 2 decals.
    assert_eq!(renderer.decal_cache.live_count(), 2);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(xrc900).expect("load car-sony-xr-c900 right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(
        tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
        "dual VRAM {} > max {} (single={}, shared={}, preset={}, post={}, decal_live={})",
        tel_dual.resident_vram_bytes,
        MAX_RESIDENT_VRAM_BYTES,
        single_vram,
        renderer.vram.shared_bytes,
        renderer.vram.active_preset_bytes,
        renderer.vram.post_target_bytes,
        renderer.decal_cache.live_count(),
    );
    // Shared sony_wordmark_chrome.png + sony_xe744_model_silk.png + sony_mobile_es_gold_badge.png = 3 live.
    assert_eq!(renderer.decal_cache.live_count(), 3);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay car-sony-xe744|car-sony-xr-c900 leaked VRAM"
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
    assert_eq!(renderer.decal_cache.live_count(), 2);
}

#[test]
fn dual_bay_car_sony_xe90mk2_and_xe744_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("car-sony-xe90mk2"),
        "car-sony-xe744"
    );
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let xe90 = find_preset_by_id("car-sony-xe90mk2").expect("car-sony-xe90mk2");
    let xe744 = find_preset_by_id("car-sony-xe744").expect("car-sony-xe744");
    let cam = TripodOrbitCamera::new(xe90.tripod, xe90.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_xe90mk2_5k_test_out"),
        size: wgpu::Extent3d {
            width: 5120,
            height: 1440,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = 48.0;
    renderer.load_preset(xe90).expect("load car-sony-xe90mk2");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);
    // XE-90MkII loads sony_wordmark_chrome.png + sony_xe90mk2_model_silk.png = 2 decals.
    assert_eq!(renderer.decal_cache.live_count(), 2);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(xe744).expect("load car-sony-xe744 right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(
        tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
        "dual VRAM {} > max {} (single={}, shared={}, preset={}, post={}, decal_live={})",
        tel_dual.resident_vram_bytes,
        MAX_RESIDENT_VRAM_BYTES,
        single_vram,
        renderer.vram.shared_bytes,
        renderer.vram.active_preset_bytes,
        renderer.vram.post_target_bytes,
        renderer.decal_cache.live_count(),
    );
    // Shared sony_wordmark_chrome.png + sony_xe90mk2_model_silk.png + sony_xe744_model_silk.png = 3 live.
    assert_eq!(renderer.decal_cache.live_count(), 3);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay car-sony-xe90mk2|car-sony-xe744 leaked VRAM"
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
    assert_eq!(renderer.decal_cache.live_count(), 2);
}

#[test]
fn dual_bay_car_alpine_3331_and_cda9887_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("car-alpine-3331"),
        "car-alpine-cda9887"
    );
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let a3331 = find_preset_by_id("car-alpine-3331").expect("car-alpine-3331");
    let cda = find_preset_by_id("car-alpine-cda9887").expect("car-alpine-cda9887");
    let cam = TripodOrbitCamera::new(a3331.tripod, a3331.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_alpine_3331_5k_test_out"),
        size: wgpu::Extent3d {
            width: 5120,
            height: 1440,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = 48.0;
    renderer.load_preset(a3331).expect("load car-alpine-3331");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);
    // Alpine 3331 loads alpine_five_stripe_metal.png + alpine_3331_model_silk.png = 2 decals.
    assert_eq!(renderer.decal_cache.live_count(), 2);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(cda).expect("load car-alpine-cda9887 right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(
        tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
        "dual VRAM {} > max {} (single={}, shared={}, preset={}, post={}, decal_live={})",
        tel_dual.resident_vram_bytes,
        MAX_RESIDENT_VRAM_BYTES,
        single_vram,
        renderer.vram.shared_bytes,
        renderer.vram.active_preset_bytes,
        renderer.vram.post_target_bytes,
        renderer.decal_cache.live_count(),
    );
    // Shared alpine_five_stripe_metal.png + alpine_3331_model_silk.png + alpine_cda_9887_biolite_silk.png = 3 live.
    assert_eq!(renderer.decal_cache.live_count(), 3);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay car-alpine-3331|car-alpine-cda9887 leaked VRAM"
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
    assert_eq!(renderer.decal_cache.live_count(), 2);
}

#[test]
fn dual_bay_car_pioneer_carrozzeria_and_p99rs_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("car-pioneer-carrozzeria"),
        "car-pioneer-p99rs"
    );
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let fhp = find_preset_by_id("car-pioneer-carrozzeria").expect("car-pioneer-carrozzeria");
    let p99 = find_preset_by_id("car-pioneer-p99rs").expect("car-pioneer-p99rs");
    let cam = TripodOrbitCamera::new(fhp.tripod, fhp.bounds);
    let snap = AudioFrameSnapshot::default();
    let make_out = |dev: &wgpu::Device, w: u32, h: u32| {
        let tex = dev.create_texture(&wgpu::TextureDescriptor {
            label: Some("dual_bay_fhp999_test_out"),
            size: wgpu::Extent3d { width: w, height: h, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
        (tex, view)
    };
    let (_tex_5k, view_5k) = make_out(&renderer.device, 5120, 1440);
    let (_tex_1080, view_1080) = make_out(&renderer.device, 1920, 1080);

    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = 48.0;
    renderer.load_preset(fhp).expect("load car-pioneer-carrozzeria");
    let tel_single = renderer.render_to_view(&view_5k, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);
    // FH-P999MDR loads pioneer_tuningfork_metal.png + carrozzeria_fhp999mdr_silk.png = 2 decals.
    assert_eq!(renderer.decal_cache.live_count(), 2);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(p99).expect("load car-pioneer-p99rs right");
    let tel_dual_5k = renderer.render_to_view(&view_5k, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(
        tel_dual_5k.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
        "dual VRAM {} > max {} (single={}, shared={}, preset={}, post={}, decal_live={})",
        tel_dual_5k.resident_vram_bytes,
        MAX_RESIDENT_VRAM_BYTES,
        single_vram,
        renderer.vram.shared_bytes,
        renderer.vram.active_preset_bytes,
        renderer.vram.post_target_bytes,
        renderer.decal_cache.live_count(),
    );
    // Shared pioneer_tuningfork_metal.png + carrozzeria_fhp999mdr_silk.png + pioneer_p99rs_silk.png = 3 live.
    assert_eq!(renderer.decal_cache.live_count(), 3);

    // Resize cycle under Dual-Bay: 5120x1440 -> 1920x1080 -> 5120x1440.
    let _ = renderer.render_to_view(&view_1080, 1920, 1080, &cam, &snap, |_, _, _, _, _, _| {});
    let tel_dual_after_resize =
        renderer.render_to_view(&view_5k, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_dual_after_resize.resident_vram_bytes, tel_dual_5k.resident_vram_bytes,
        "Dual-Bay fhp999|p99rs resize cycle leaked VRAM"
    );

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&view_5k, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay car-pioneer-carrozzeria|car-pioneer-p99rs leaked VRAM"
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
    assert_eq!(renderer.decal_cache.live_count(), 2);
}

