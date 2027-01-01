use sonora_core::{AudioFrameSnapshot, PresentationMode, TripodOrbitCamera};
use sonora_presets::find_preset_by_id;

use crate::quality::{MAX_PRESET_VRAM_BYTES, MAX_RESIDENT_VRAM_BYTES};
use crate::renderer::SonoraRenderer;

#[test]
fn dual_bay_technics_ge90_and_sh8066_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("technics-vfd"),
        "technics-sh8066-touch"
    );
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let ge90 = find_preset_by_id("technics-vfd").expect("technics-vfd");
    let sh8066 = find_preset_by_id("technics-sh8066-touch").expect("technics-sh8066-touch");
    let cam = TripodOrbitCamera::new(ge90.tripod, ge90.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_ge90_5k_test_out"),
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
    renderer.load_preset(ge90).expect("load technics-vfd");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(sh8066).expect("load technics-sh8066-touch right");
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
    // SH-GE90 (2 decals) + SH-8066 (3 decals) share technics_wordmark_metal.png -> exactly 4 live!
    assert_eq!(renderer.decal_cache.live_count(), 4);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay technics-vfd|technics-sh8066-touch leaked VRAM"
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_sony_av850_and_seq411_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("hw-str-av850"),
        "hw-seq-411"
    );
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let av850 = find_preset_by_id("hw-str-av850").expect("hw-str-av850");
    let seq411 = find_preset_by_id("hw-seq-411").expect("hw-seq-411");
    let cam = TripodOrbitCamera::new(av850.tripod, av850.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_av850_5k_test_out"),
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
    renderer.load_preset(av850).expect("load hw-str-av850");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(seq411).expect("load hw-seq-411 right");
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
    // STR-AV850 (2 decals) + SEQ-411 (2 decals) share sony_wordmark_chrome.png -> 3 live.
    assert_eq!(renderer.decal_cache.live_count(), 3);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay hw-str-av850|hw-seq-411 leaked VRAM"
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_sony_d1011s_and_d2020_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("hw-sony-str-d1011s"),
        "hw-str-d2020"
    );
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let d1011s = find_preset_by_id("hw-sony-str-d1011s").expect("hw-sony-str-d1011s");
    let d2020 = find_preset_by_id("hw-str-d2020").expect("hw-str-d2020");
    let cam = TripodOrbitCamera::new(d1011s.tripod, d1011s.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_d1011s_5k_test_out"),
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
    renderer.load_preset(d1011s).expect("load hw-sony-str-d1011s");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(d2020).expect("load hw-str-d2020 right");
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
    // STR-D1011S (2 decals) + STR-D2020 (2 decals) share sony_wordmark_chrome.png -> 3 live.
    assert_eq!(renderer.decal_cache.live_count(), 3);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay hw-sony-str-d1011s|hw-str-d2020 leaked VRAM"
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_sony_mhc99es_and_ta_e9000_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("hw-sony-mhc-99es"),
        "hw-ta-e9000"
    );
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let mhc99 = find_preset_by_id("hw-sony-mhc-99es").expect("hw-sony-mhc-99es");
    let e9000 = find_preset_by_id("hw-ta-e9000").expect("hw-ta-e9000");
    let cam = TripodOrbitCamera::new(mhc99.tripod, mhc99.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_mhc99_5k_test_out"),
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
    renderer.load_preset(mhc99).expect("load hw-sony-mhc-99es");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(e9000).expect("load hw-ta-e9000 right");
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
    // MHC-99ES + TA-E9000ES share sony_es_gold_ingot.png & sony_wordmark_dark_bronze.png -> 4 live.
    assert_eq!(renderer.decal_cache.live_count(), 4);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay hw-sony-mhc-99es|hw-ta-e9000 leaked VRAM"
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}
