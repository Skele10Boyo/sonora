use super::*;
use crate::quality::{MAX_PRESET_VRAM_BYTES, MAX_RESIDENT_VRAM_BYTES};
use crate::renderer::SonoraRenderer;
use sonora_core::{AudioFrameSnapshot, TripodOrbitCamera};
use sonora_presets::find_preset_by_id;

#[test]
fn dual_bay_split_math_is_exact_and_centered() {
    let s5k = compute_dual_bay_split(5120);
    assert_eq!(s5k.left_w, 2559);
    assert_eq!(s5k.divider_x, 2559);
    assert_eq!(s5k.divider_w, 2);
    assert_eq!(s5k.right_x0, 2561);
    assert_eq!(s5k.right_w, 2559);
    assert_eq!(s5k.left_w + s5k.divider_w + s5k.right_w, 5120);

    let s_odd = compute_dual_bay_split(1921);
    assert_eq!(s_odd.left_w + s_odd.divider_w + s_odd.right_w, 1921);
    assert_ne!(s_odd.left_w, s_odd.right_w);
}

#[test]
fn dual_bay_toggle_on_and_off_has_zero_vram_leak() {
    let mut renderer =
        SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
            .expect("headless renderer");
    let e2000 = find_preset_by_id("hw-ta-e2000").expect("hw-ta-e2000");
    let n77 = find_preset_by_id("hw-ta-n77").expect("hw-ta-n77");
    let p99rs = find_preset_by_id("car-pioneer-p99rs").expect("car-pioneer-p99rs");
    let se9 = find_preset_by_id("sansui-se9-servo").expect("sansui-se9-servo");
    let waterfall = find_preset_by_id("ndsp-waterfall").expect("ndsp-waterfall");
    let cam = TripodOrbitCamera::new(e2000.tripod, e2000.bounds);
    let snap = AudioFrameSnapshot::default();

    let make_target = |dev: &wgpu::Device| {
        let tex = dev.create_texture(&wgpu::TextureDescriptor {
            label: Some("dual_bay_test_out"),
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
        tex.create_view(&wgpu::TextureViewDescriptor::default())
    };
    let out_view = make_target(&renderer.device);

    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.load_preset(e2000).expect("load e2000");
    let tel_single =
        renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(n77).expect("load n77 right");
    let tel_dual =
        renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(tel_dual.resident_vram_bytes > single_vram);
    assert!(
        tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
        "Dual-Bay 5K VRAM {} exceeded budget {}",
        tel_dual.resident_vram_bytes,
        MAX_RESIDENT_VRAM_BYTES
    );
    // TA-E2000 (4 decals) + TA-N77ES (5 decals) share SONY wordmark & ES ingot -> exactly 7 live!
    assert_eq!(renderer.decal_cache.live_count(), 7);

    for right_p in [p99rs, se9, waterfall] {
        let mode = right_p.default_presentation_mode();
        renderer.set_right_presentation_mode(mode);
        renderer
            .load_right_preset(right_p)
            .expect("switch right preset");
        let tel_sw =
            renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        assert!(
            tel_sw.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
            "Dual-Bay {} 5K VRAM {} exceeded budget {}",
            right_p.id,
            tel_sw.resident_vram_bytes,
            MAX_RESIDENT_VRAM_BYTES
        );
    }

    renderer.set_dual_bay_enabled(false);
    let tel_after =
        renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "toggling Dual-Bay off leaked VRAM: before={single_vram}, after={}",
        tel_after.resident_vram_bytes
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_xrc900_p99rs_showdown_has_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("car-sony-xr-c900"),
        "car-pioneer-p99rs"
    );
    let mut renderer =
        SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
            .expect("headless renderer");
    let xrc900 = find_preset_by_id("car-sony-xr-c900").expect("car-sony-xr-c900");
    let p99rs = find_preset_by_id("car-pioneer-p99rs").expect("car-pioneer-p99rs");
    let cam = TripodOrbitCamera::new(xrc900.tripod, xrc900.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_xrc900_test_out"),
        size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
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
    renderer.load_preset(xrc900).expect("load xrc900");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(p99rs).expect("load p99rs right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(tel_after.resident_vram_bytes, single_vram);
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_kenwood_kdc_and_alpine_align_and_zero_vram_leak() {
    let mut renderer =
        SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
            .expect("headless renderer");
    let kdc = find_preset_by_id("car-kenwood-kdc").expect("car-kenwood-kdc");
    let cda = find_preset_by_id("car-alpine-cda9887").expect("car-alpine-cda9887");
    let cam = TripodOrbitCamera::new(kdc.tripod, kdc.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_kdc_test_out"),
        size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.load_preset(kdc).expect("load kdc");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(cda).expect("load alpine right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES);
    let split = compute_dual_bay_split(5120);
    let l_rect = renderer.active_faceplate.as_ref().unwrap().deck_rect(split.left_w, 1440, renderer.top_bar_inset_px, PresentationMode::FrontFaceplate2D);
    let r_rect = renderer.secondary_bay.as_ref().unwrap().active_faceplate.as_ref().unwrap().deck_rect(split.right_w, 1440, renderer.top_bar_inset_px, PresentationMode::FrontFaceplate2D);
    assert_eq!(l_rect, r_rect, "Single-DIN Dual-Bay parity mismatch");

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(tel_after.resident_vram_bytes, single_vram);
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_ta_e2000_and_vectorscope_5k_zero_vram_leak() {
    let mut renderer =
        SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
            .expect("headless renderer");
    let e2000 = find_preset_by_id("hw-ta-e2000").expect("hw-ta-e2000");
    let vec_p = find_preset_by_id("vectorscope").expect("vectorscope");
    let cam = TripodOrbitCamera::new(e2000.tripod, e2000.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_vec_test_out"),
        size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.load_preset(e2000).expect("load e2000");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::BareSpectrum);
    renderer.load_right_preset(vec_p).expect("load vectorscope right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(
        tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
        "Dual-Bay vectorscope 5K VRAM {} exceeded budget {}",
        tel_dual.resident_vram_bytes,
        MAX_RESIDENT_VRAM_BYTES
    );
    assert_eq!(tel_dual.draw_calls, 3);
    assert_eq!(tel_dual.triangles, 6);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(tel_after.resident_vram_bytes, single_vram);
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_vectorscope_and_spectrogram_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("vectorscope"),
        "phosphor-scope"
    );
    assert_eq!(
        sonora_presets::default_companion_preset_id("phosphor-scope"),
        "vectorscope"
    );
    let mut renderer =
        SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
            .expect("headless renderer");
    let vec_p = find_preset_by_id("vectorscope").expect("vectorscope");
    let spec_p = find_preset_by_id("spectrogram").expect("spectrogram");
    let e2000 = find_preset_by_id("hw-ta-e2000").expect("hw-ta-e2000");
    let cam = TripodOrbitCamera::new(spec_p.tripod, spec_p.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_spec_test_out"),
        size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    // Single-bay spectrogram 5K check
    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(spec_p).expect("load spectrogram");
    let tel_spec = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(renderer.active_scene.is_none());
    assert_eq!(tel_spec.draw_calls, 1);
    assert_eq!(tel_spec.triangles, 2);
    assert!(
        renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES,
        "spectrogram 5K active_preset_bytes {} > {}",
        renderer.vram.active_preset_bytes,
        MAX_PRESET_VRAM_BYTES
    );

    // Single-bay vectorscope baseline
    renderer.load_preset(vec_p).expect("load vectorscope");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    // Dual-Bay vectorscope | spectrogram
    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::BareSpectrum);
    renderer.load_right_preset(spec_p).expect("load spectrogram right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(
        tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
        "Dual-Bay vectorscope|spectrogram 5K VRAM {} exceeded budget {}",
        tel_dual.resident_vram_bytes,
        MAX_RESIDENT_VRAM_BYTES
    );
    assert_eq!(tel_dual.draw_calls, 3);
    assert_eq!(tel_dual.triangles, 6);

    // Dual-Bay hw-ta-e2000 | spectrogram
    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.load_preset(e2000).expect("load e2000 left");
    let tel_e2000 = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(
        tel_e2000.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
        "Dual-Bay hw-ta-e2000|spectrogram 5K VRAM {} exceeded budget {}",
        tel_e2000.resident_vram_bytes,
        MAX_RESIDENT_VRAM_BYTES
    );

    // Restore vectorscope left, toggle Dual-Bay off, assert exact 0-byte delta
    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(vec_p).expect("restore vectorscope left");
    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay vectorscope|spectrogram toggle-off leaked VRAM: before={single_vram}, after={}",
        tel_after.resident_vram_bytes
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_vectorscope_and_phosphor_scope_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("vectorscope"),
        "phosphor-scope"
    );
    assert_eq!(
        sonora_presets::default_companion_preset_id("phosphor-scope"),
        "vectorscope"
    );
    let mut renderer =
        SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
            .expect("headless renderer");
    let vec_p = find_preset_by_id("vectorscope").expect("vectorscope");
    let scope_p = find_preset_by_id("phosphor-scope").expect("phosphor-scope");
    let cam = TripodOrbitCamera::new(scope_p.tripod, scope_p.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_scope_test_out"),
        size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(scope_p).expect("load phosphor-scope");
    let tel_scope = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(renderer.active_scene.is_none());
    assert_eq!(tel_scope.draw_calls, 1);
    assert_eq!(tel_scope.triangles, 2);
    assert!(
        renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES,
        "phosphor-scope 5K active_preset_bytes {} > {}",
        renderer.vram.active_preset_bytes,
        MAX_PRESET_VRAM_BYTES
    );

    renderer.load_preset(vec_p).expect("load vectorscope");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::BareSpectrum);
    renderer.load_right_preset(scope_p).expect("load phosphor-scope right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(
        tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
        "Dual-Bay vectorscope|phosphor-scope 5K VRAM {} exceeded budget {}",
        tel_dual.resident_vram_bytes,
        MAX_RESIDENT_VRAM_BYTES
    );
    assert_eq!(tel_dual.draw_calls, 3);
    assert_eq!(tel_dual.triangles, 6);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay vectorscope|phosphor-scope toggle-off leaked VRAM: before={single_vram}, after={}",
        tel_after.resident_vram_bytes
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_spectrogram_and_loudness_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("spectrogram"),
        "loudness-radar"
    );
    assert_eq!(
        sonora_presets::default_companion_preset_id("loudness-radar"),
        "spectrogram"
    );
    let mut renderer =
        SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
            .expect("headless renderer");
    let spec_p = find_preset_by_id("spectrogram").expect("spectrogram");
    let vec_p = find_preset_by_id("vectorscope").expect("vectorscope");
    let loud_p = find_preset_by_id("loudness-radar").expect("loudness-radar");
    let cam = TripodOrbitCamera::new(loud_p.tripod, loud_p.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_loud_test_out"),
        size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    // Single-bay loudness-radar 5K check (dc=1, tris=2, <= 64 MB)
    renderer.presentation_mode = PresentationMode::BareSpectrum;
    renderer.load_preset(loud_p).expect("load loudness-radar");
    let tel_loud = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(renderer.active_scene.is_none());
    assert_eq!(tel_loud.draw_calls, 1);
    assert_eq!(tel_loud.triangles, 2);
    assert!(
        renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES,
        "loudness-radar 5K active_preset_bytes {} > {}",
        renderer.vram.active_preset_bytes,
        MAX_PRESET_VRAM_BYTES
    );

    // Single-bay spectrogram baseline
    renderer.load_preset(spec_p).expect("load spectrogram");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    // Dual-Bay spectrogram | loudness-radar
    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::BareSpectrum);
    renderer.load_right_preset(loud_p).expect("load loudness-radar right");
    let tel_dual_sl = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(
        tel_dual_sl.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
        "Dual-Bay spectrogram|loudness-radar 5K VRAM {} exceeded budget {}",
        tel_dual_sl.resident_vram_bytes,
        MAX_RESIDENT_VRAM_BYTES
    );
    assert_eq!(tel_dual_sl.draw_calls, 3);
    assert_eq!(tel_dual_sl.triangles, 6);

    // Dual-Bay vectorscope | loudness-radar
    renderer.load_preset(vec_p).expect("load vectorscope left");
    let tel_dual_vl = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(
        tel_dual_vl.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
        "Dual-Bay vectorscope|loudness-radar 5K VRAM {} exceeded budget {}",
        tel_dual_vl.resident_vram_bytes,
        MAX_RESIDENT_VRAM_BYTES
    );
    assert_eq!(tel_dual_vl.draw_calls, 3);
    assert_eq!(tel_dual_vl.triangles, 6);

    // Restore spectrogram left, toggle Dual-Bay off, assert exact 0-byte delta
    renderer.load_preset(spec_p).expect("restore spectrogram left");
    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay spectrogram|loudness-radar toggle-off leaked VRAM: before={single_vram}, after={}",
        tel_after.resident_vram_bytes
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_ta_e9000_and_ta_e2000_match_aspect_and_release_zero_leak() {
    assert_eq!(sonora_presets::default_companion_preset_id("hw-ta-e9000"), "hw-ta-e2000");
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let e9_p = find_preset_by_id("hw-ta-e9000").expect("hw-ta-e9000");
    let e2_p = find_preset_by_id("hw-ta-e2000").expect("hw-ta-e2000");
    let cam = TripodOrbitCamera::new(e9_p.tripod, e9_p.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_e9000_test_out"),
        size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = 48.0;
    renderer.load_preset(e9_p).expect("load hw-ta-e9000");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(e2_p).expect("load hw-ta-e2000 right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES);
    let split = compute_dual_bay_split(5120);
    let l_rect = renderer.active_faceplate.as_ref().unwrap().deck_rect(split.left_w, 1440, 48.0, PresentationMode::FrontFaceplate2D);
    let r_rect = renderer.secondary_bay.as_ref().unwrap().active_faceplate.as_ref().unwrap().deck_rect(split.right_w, 1440, 48.0, PresentationMode::FrontFaceplate2D);
    assert_eq!(l_rect[3], r_rect[3], "ES preamp showdown deck heights must match 1:1");
    assert!((l_rect[2] / l_rect[3] - r_rect[2] / r_rect[3]).abs() < 0.01);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(tel_after.resident_vram_bytes, single_vram, "Dual-Bay e9000|e2000 leaked VRAM");
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_seq333_and_tan77es_5k_zero_vram_leak() {
    assert_eq!(sonora_presets::default_companion_preset_id("hw-seq-333"), "hw-ta-n77");
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let s333 = find_preset_by_id("hw-seq-333").expect("hw-seq-333");
    let n77 = find_preset_by_id("hw-ta-n77").expect("hw-ta-n77");
    let cam = TripodOrbitCamera::new(s333.tripod, s333.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_seq333_test_out"),
        size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = 48.0;
    renderer.load_preset(s333).expect("load hw-seq-333");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(n77).expect("load hw-ta-n77 right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES);
    // SEQ-333ES (3 decals) + TA-N77ES (5 decals) share SONY wordmark & ES ingot -> exactly 6 live!
    assert_eq!(renderer.decal_cache.live_count(), 6);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(tel_after.resident_vram_bytes, single_vram, "Dual-Bay seq333|n77 leaked VRAM");
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_ta_e1000_and_seq333_5k_zero_vram_leak() {
    assert_eq!(sonora_presets::default_companion_preset_id("hw-ta-e1000"), "hw-seq-333");
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let e1k = find_preset_by_id("hw-ta-e1000").expect("hw-ta-e1000");
    let s333 = find_preset_by_id("hw-seq-333").expect("hw-seq-333");
    let cam = TripodOrbitCamera::new(e1k.tripod, e1k.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_e1000_test_out"),
        size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = 48.0;
    renderer.load_preset(e1k).expect("load hw-ta-e1000");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(s333).expect("load hw-seq-333 right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES);
    // TA-E1000ESD (3 decals) + SEQ-333ES (3 decals) share SONY wordmark & ES ingot -> exactly 4 live!
    assert_eq!(renderer.decal_cache.live_count(), 4);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(tel_after.resident_vram_bytes, single_vram, "Dual-Bay ta_e1000|seq333 leaked VRAM");
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_str_d2020_and_seq711_5k_zero_vram_leak() {
    assert_eq!(sonora_presets::default_companion_preset_id("hw-str-d2020"), "hw-seq-711");
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let d2k = find_preset_by_id("hw-str-d2020").expect("hw-str-d2020");
    let s711 = find_preset_by_id("hw-seq-711").expect("hw-seq-711");
    let cam = TripodOrbitCamera::new(d2k.tripod, d2k.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_d2020_test_out"),
        size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = 48.0;
    renderer.load_preset(d2k).expect("load hw-str-d2020");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(s711).expect("load hw-seq-711 right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES);
    // STR-D2020 (2 decals) + SEQ-711 (2 decals) share SONY chrome wordmark -> exactly 3 live!
    assert_eq!(renderer.decal_cache.live_count(), 3);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(tel_after.resident_vram_bytes, single_vram, "Dual-Bay str_d2020|seq711 leaked VRAM");
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}

#[test]
fn dual_bay_seq_411_and_str_d2020_5k_zero_vram_leak() {
    assert_eq!(sonora_presets::default_companion_preset_id("hw-seq-411"), "hw-str-d2020");
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let s411 = find_preset_by_id("hw-seq-411").expect("hw-seq-411");
    let d2k = find_preset_by_id("hw-str-d2020").expect("hw-str-d2020");
    let cam = TripodOrbitCamera::new(s411.tripod, s411.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_seq411_test_out"),
        size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
        mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba8UnormSrgb,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[], texture_binding_view_dimension: None,
    });
    let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

    renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
    renderer.top_bar_inset_px = 48.0;
    renderer.load_preset(s411).expect("load hw-seq-411");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(d2k).expect("load hw-str-d2020 right");
    let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert!(tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES);
    // SEQ-411 (2 decals) + STR-D2020 (2 decals) share SONY chrome wordmark -> exactly 3 live!
    assert_eq!(renderer.decal_cache.live_count(), 3);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(tel_after.resident_vram_bytes, single_vram, "Dual-Bay seq_411|str_d2020 leaked VRAM");
    assert_eq!(renderer.vram.total_bytes(), single_vram);
}


