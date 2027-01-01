use sonora_core::{AudioFrameSnapshot, PresentationMode, TripodOrbitCamera};
use sonora_presets::find_preset_by_id;

use crate::quality::{MAX_PRESET_VRAM_BYTES, MAX_RESIDENT_VRAM_BYTES};
use crate::renderer::SonoraRenderer;

#[test]
fn dual_bay_sony_up897_and_klark_dn60_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("sony-up897-thermal"),
        "klark-dn60-rt60"
    );
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let up897 = find_preset_by_id("sony-up897-thermal").expect("sony-up897-thermal");
    let dn60 = find_preset_by_id("klark-dn60-rt60").expect("klark-dn60-rt60");
    let cam = TripodOrbitCamera::new(up897.tripod, up897.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_up897_5k_test_out"),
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
    renderer.load_preset(up897).expect("load sony-up897-thermal");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);
    assert_eq!(renderer.decal_cache.live_count(), 2);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(dn60).expect("load klark-dn60-rt60 right");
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
    // UP-897MD (2 decals) + Klark DN60 (2 decals), disjoint -> exactly 4 live!
    assert_eq!(renderer.decal_cache.live_count(), 4);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay sony-up897-thermal|klark-dn60-rt60 leaked VRAM"
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
    assert_eq!(renderer.decal_cache.live_count(), 2);
}

#[test]
fn dual_bay_sony_rolly_and_mhc99es_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("sony-rolly-kinetic"),
        "hw-sony-mhc-99es"
    );
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let rolly = find_preset_by_id("sony-rolly-kinetic").expect("sony-rolly-kinetic");
    let mhc99 = find_preset_by_id("hw-sony-mhc-99es").expect("hw-sony-mhc-99es");
    let cam = TripodOrbitCamera::new(rolly.tripod, rolly.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_rolly_5k_test_out"),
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
    renderer.load_preset(rolly).expect("load sony-rolly-kinetic");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);
    assert_eq!(renderer.decal_cache.live_count(), 2);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(mhc99).expect("load hw-sony-mhc-99es right");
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
    // Rolly (2 decals: chrome + sep10bt_silk) + MHC-99ES (3 decals: es_gold + dark_bronze + mhc99_silk) = 5 live.
    assert_eq!(renderer.decal_cache.live_count(), 5);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay sony-rolly-kinetic|hw-sony-mhc-99es leaked VRAM"
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
    assert_eq!(renderer.decal_cache.live_count(), 2);
}

#[test]
fn dual_bay_pcb_enig_and_up897_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("pcb-enig-bus-rta"),
        "sony-up897-thermal"
    );
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let enig = find_preset_by_id("pcb-enig-bus-rta").expect("pcb-enig-bus-rta");
    let up897 = find_preset_by_id("sony-up897-thermal").expect("sony-up897-thermal");
    let cam = TripodOrbitCamera::new(enig.tripod, enig.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_enig_5k_test_out"),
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
    renderer.load_preset(enig).expect("load pcb-enig-bus-rta");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);
    assert_eq!(renderer.decal_cache.live_count(), 1);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(up897).expect("load sony-up897-thermal right");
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
    // ENIG-32 (1 decal: pcb_enig32_fab_silk.png) + UP-897MD (2 decals) = 3 live.
    assert_eq!(renderer.decal_cache.live_count(), 3);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay pcb-enig-bus-rta|sony-up897-thermal leaked VRAM"
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
    assert_eq!(renderer.decal_cache.live_count(), 1);
}

#[test]
fn dual_bay_pcb_kapton_and_pcb_enig_5k_zero_vram_leak() {
    assert_eq!(
        sonora_presets::default_companion_preset_id("pcb-kapton-flex-asic"),
        "pcb-enig-bus-rta"
    );
    let mut renderer = SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
        .expect("headless renderer");
    let kapton = find_preset_by_id("pcb-kapton-flex-asic").expect("pcb-kapton-flex-asic");
    let enig = find_preset_by_id("pcb-enig-bus-rta").expect("pcb-enig-bus-rta");
    let cam = TripodOrbitCamera::new(kapton.tripod, kapton.bounds);
    let snap = AudioFrameSnapshot::default();
    let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
        label: Some("dual_bay_kapton_5k_test_out"),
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
    renderer.load_preset(kapton).expect("load pcb-kapton-flex-asic");
    let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    let single_vram = tel_single.resident_vram_bytes;
    assert!(renderer.vram.active_preset_bytes <= MAX_PRESET_VRAM_BYTES);
    assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);
    assert_eq!(renderer.decal_cache.live_count(), 1);

    renderer.set_dual_bay_enabled(true);
    renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
    renderer.load_right_preset(enig).expect("load pcb-enig-bus-rta right");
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
    // Kapton (1 decal: pcb_kapton_asic_silk.png) + ENIG-32 (1 decal: pcb_enig32_fab_silk.png) = 2 live.
    assert_eq!(renderer.decal_cache.live_count(), 2);

    renderer.set_dual_bay_enabled(false);
    let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
    assert_eq!(
        tel_after.resident_vram_bytes, single_vram,
        "Dual-Bay pcb-kapton-flex-asic|pcb-enig-bus-rta leaked VRAM"
    );
    assert_eq!(renderer.vram.total_bytes(), single_vram);
    assert_eq!(renderer.decal_cache.live_count(), 1);
}
