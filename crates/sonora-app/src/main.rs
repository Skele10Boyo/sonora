#![cfg_attr(all(target_os = "windows", not(debug_assertions)), windows_subsystem = "windows")]

mod app_state;
mod audio_bridge;
mod input_routing;
mod keyboard_routing;

use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use sonora_app::{default_preset_presentation_mode, GsmtcMetadataReader, SonoraApp};
use sonora_audio::{AudioCaptureSource, SonoraAudioRuntime, SynthSignalMode};
use sonora_core::{
    default_studio_config_path, AcousticDvrRing, DspChainState, EqChannel,
    GhostReferenceState, StudioConfigStore, TestSignalMode,
    TripodOrbitCamera,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{
    FrameCapMode, SonoraRenderer,
};
use sonora_ui::{
    db_to_gain_norm, StudioUiOverlay,
    StudioUiState,
};
use winit::application::ApplicationHandler;
use winit::event::{ElementState, WindowEvent};
use winit::event_loop::{ActiveEventLoop, EventLoop};
use winit::keyboard::ModifiersState;
use winit::window::{Icon, WindowAttributes, WindowId};

use app_state::{default_window_params, format_window_params, WindowedState};

const APP_ICON_64_RGBA: &[u8] = include_bytes!("../../../assets/icon/sonora_64.rgba");


struct SonoraWinitApp {
    state: Option<WindowedState>,
}

impl ApplicationHandler for SonoraWinitApp {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.state.is_some() {
            return;
        }
        let app_icon = Icon::from_rgba(APP_ICON_64_RGBA.to_vec(), 64, 64).ok();
        #[allow(unused_mut)]
        let mut attrs = WindowAttributes::default()
            .with_title("Sonora — Precision Audio Visualizer & Mastering Studio")
            .with_inner_size(winit::dpi::LogicalSize::new(1600.0, 900.0))
            .with_window_icon(app_icon.clone());
        #[cfg(target_os = "windows")]
        {
            use winit::platform::windows::WindowAttributesExtWindows;
            attrs = attrs.with_taskbar_icon(app_icon);
        }
        let Ok(window) = event_loop.create_window(attrs).map(Arc::new) else {
            event_loop.exit();
            return;
        };
        let size = window.inner_size();
        let instance = wgpu::Instance::default();
        let Ok(surface) = instance.create_surface(Arc::clone(&window)) else {
            event_loop.exit();
            return;
        };
        let Ok(adapter) = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
            apply_limit_buckets: false,
        })) else {
            event_loop.exit();
            return;
        };
        let caps = surface.get_capabilities(&adapter);
        #[cfg(target_os = "windows")]
        let target_hmon = {
            use winit::platform::windows::MonitorHandleExtWindows;
            window
                .current_monitor()
                .or_else(|| window.primary_monitor())
                .map(|m| m.hmonitor())
        };
        #[cfg(not(target_os = "windows"))]
        let target_hmon: Option<isize> = None;
        let hdr_active =
            sonora_app::is_windows_hdr_display_active_for_monitor(target_hmon);
        let fmt = sonora_app::select_swapchain_surface_format(&caps.formats, hdr_active);
        let surface_cfg = wgpu::SurfaceConfiguration {
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            format: fmt,
            color_space: wgpu::SurfaceColorSpace::Auto,
            width: size.width.max(1),
            height: size.height.max(1),
            desired_maximum_frame_latency: 2,
            present_mode: FrameCapMode::Vsync60.present_mode(),
            alpha_mode: caps.alpha_modes[0],
            view_formats: vec![],
        };
        let hdr = Path::new("assets/hdr/studio_softbox_1k.hdr");
        let Ok(mut renderer) = SonoraRenderer::from_adapter(&adapter, fmt, hdr.exists().then_some(hdr)) else {
            event_loop.exit();
            return;
        };
        let (init_w, init_h) = renderer.clamp_physical_dimensions(size.width, size.height);
        let mut surface_cfg = surface_cfg;
        surface_cfg.width = init_w;
        surface_cfg.height = init_h;
        surface.configure(&renderer.device, &surface_cfg);

        let cfg_path_opt = default_studio_config_path();
        let config_existed = cfg_path_opt.as_ref().is_some_and(|p| p.exists());
        let studio_store = cfg_path_opt
            .map(StudioConfigStore::open_path)
            .unwrap_or_else(StudioConfigStore::new_in_memory);
        let studio_config = studio_store.config().clone();
        let initial_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == studio_config.last_preset_id)
            .unwrap_or(0);
        let p0 = &PRESET_CATALOG[initial_idx];
        let initial_mode = if !config_existed && p0.has_bespoke_faceplate {
            default_preset_presentation_mode(p0)
        } else {
            studio_config.presentation_mode
        };
        let _ = renderer.load_preset(p0);
        renderer.set_studio_plinth(studio_config.last_plinth_kind, true);
        renderer.presentation_mode = initial_mode;
        renderer.input_gain_norm = db_to_gain_norm(studio_config.input_gain_db);
        renderer.start_power_on_ceremony();
        let ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, fmt);
        // Hard cold-boot invariant: audio always starts strictly in SOURCE DIRECT (DRY)
        // with TestSignalMode::Off (live captured audio only, zero fake demo injection).
        let dry = DspChainState::cold_boot_from_session(None);
        let audio = SonoraAudioRuntime::start_live_capture(
            AudioCaptureSource::default_for_platform(),
            studio_config.input_gain_db,
        );
        let gsmtc_reader = audio.now_playing_slot().map(GsmtcMetadataReader::spawn);
        let mut active_param_values = default_window_params(p0);
        if let Some(&saved) = studio_config.per_preset_params.get(p0.id) {
            for (i, &norm) in saved.iter().enumerate() {
                if let Some(desc) = p0.params.get(i) {
                    let val = desc.kind.from_normalized(norm.clamp(0.0, 1.0));
                    if let Some(slot) = active_param_values.iter_mut().find(|(k, _)| *k == desc.id) {
                        slot.1 = val;
                    }
                }
            }
            renderer.apply_preset_params(&active_param_values);
            renderer.custom_param_norms = saved;
            if let Some(scene) = renderer.active_scene.as_mut() {
                scene.apply_custom_params_kinematics(&renderer.queue, saved, true);
            }
        }
        let right_preset_configured = studio_config.right_preset_id.is_some();
        let right_target_id = studio_config
            .right_preset_id
            .as_deref()
            .unwrap_or_else(|| sonora_presets::default_companion_preset_id(p0.id));
        let right_preset_index = PRESET_CATALOG
            .iter()
            .position(|p| p.id == right_target_id)
            .unwrap_or(0);
        let rp0 = &PRESET_CATALOG[right_preset_index];
        let right_presentation_mode = studio_config
            .right_presentation_mode
            .unwrap_or_else(|| default_preset_presentation_mode(rp0));
        let mut right_param_values = default_window_params(rp0);
        let saved_right_arr = studio_config
            .right_custom_params
            .or_else(|| studio_config.per_preset_params.get(rp0.id).copied());
        if let Some(saved_r) = saved_right_arr {
            for (i, &norm) in saved_r.iter().enumerate() {
                if let Some(desc) = rp0.params.get(i) {
                    let val = desc.kind.from_normalized(norm.clamp(0.0, 1.0));
                    if let Some(slot) = right_param_values.iter_mut().find(|(k, _)| *k == desc.id) {
                        slot.1 = val;
                    }
                }
            }
        }
        let dual_bay_enabled = studio_config.dual_bay_enabled;
        if dual_bay_enabled {
            renderer.set_dual_bay_enabled(true);
            renderer.set_right_presentation_mode(right_presentation_mode);
            let _ = renderer.load_right_preset(rp0);
            renderer.apply_right_preset_params(&right_param_values);
            if let Some(saved_r) = saved_right_arr {
                renderer.set_right_custom_param_norms(saved_r);
            }
        }

        let dpi_scale = (window.scale_factor() as f32).clamp(1.0, 4.0);
        let ui_state = StudioUiState {
            preset_id: p0.id.into(),
            preset_index: initial_idx,
            preset_title: p0.title.into(),
            preset_realm: p0.realm,
            presentation_mode: initial_mode,
            has_physical_faceplate: p0.has_physical_faceplate,
            has_bespoke_faceplate: p0.has_bespoke_faceplate,
            dual_bay_enabled,
            active_bay_focus: sonora_core::BayFocus::Left,
            strip_mode_active: false,
            compact_strip_auto_hide: surface_cfg.height < 500,
            top_bar_pinned: if !config_existed {
                false
            } else {
                studio_config.top_bar_pinned
            },
            dpi_scale,
            input_gain_db: studio_config.input_gain_db,
            test_signal_mode: TestSignalMode::Off,
            studio_plinth: renderer.studio_plinth(),
            dsp_bypass: dry.dsp_bypass,
            favorites: studio_config.favorites.iter().cloned().collect(),
            scene_slots: studio_config.scenes.clone(),
            tuning_params: format_window_params(p0, &active_param_values),
            ..StudioUiState::default()
        };
        let mut camera = TripodOrbitCamera::new(p0.tripod, p0.bounds);
        camera.set_micro_presence_enabled(true);

        self.state = Some(WindowedState {
            window,
            surface,
            surface_cfg,
            renderer,
            ui,
            ui_state,
            camera,
            audio,
            gsmtc_reader,
            cached_capture_sources: vec![AudioCaptureSource::default_for_platform()],
            preset_index: initial_idx,
            left_presentation_mode: initial_mode,
            active_param_values,
            dual_bay_enabled,
            active_bay_focus: sonora_core::BayFocus::Left,
            right_preset_index,
            right_presentation_mode,
            right_param_values,
            right_preset_configured,
            dragging_faceplate_bay: None,
            active_param_slider: None,
            active_eq_band_drag: None,
            dragging_gain: false,
            active_fp2d_knob: None,
            master_volume_norm: 0.72,
            eq_cursor_band: 4,
            eq_cursor_channel: EqChannel::StereoLinked,
            modifiers: ModifiersState::empty(),
            cursor_pos: (0.0, 0.0),
            left_down: false,
            right_or_mid_down: false,
            active_control: None,
            hovered_control_idx: None,
            active_spring_reset: None,
            last_click: None,
            last_gain_click: None,
            last_fp_knob_click: None,
            last_frame: Instant::now(),
            dvr: AcousticDvrRing::new(),
            dvr_dragging: false,
            ghost_ref: GhostReferenceState::new(),
            studio_config,
            studio_store,
            pressed_button_idx: None,
            strip_mode: sonora_app::StripDockMode::Off,
            saved_normal_window: None,
            strip_click_through_locked: false,
        });
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        let Some(st) = self.state.as_mut() else {
            return;
        };
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::ModifiersChanged(m) => st.modifiers = m.state(),
            WindowEvent::ScaleFactorChanged { scale_factor, .. } => {
                st.ui_state.dpi_scale = (scale_factor as f32).clamp(1.0, 4.0);
                let new_size = st.window.inner_size();
                if new_size.width > 0 && new_size.height > 0 {
                    let (cw, ch) = st
                        .renderer
                        .clamp_physical_dimensions(new_size.width, new_size.height);
                    st.surface_cfg.width = cw;
                    st.surface_cfg.height = ch;
                    st.surface.configure(&st.renderer.device, &st.surface_cfg);
                }
            }
            WindowEvent::Resized(new_size) if new_size.width > 0 && new_size.height > 0 => {
                let (cw, ch) = st
                    .renderer
                    .clamp_physical_dimensions(new_size.width, new_size.height);
                st.surface_cfg.width = cw;
                st.surface_cfg.height = ch;
                st.surface.configure(&st.renderer.device, &st.surface_cfg);
            }
            WindowEvent::CursorMoved { position, .. } => {
                input_routing::handle_cursor_moved(st, position.x as f32, position.y as f32);
            }
            WindowEvent::MouseInput { state, button, .. } => {
                input_routing::handle_mouse_input(st, state, button);
            }
            WindowEvent::MouseWheel { delta, .. } => {
                input_routing::handle_mouse_wheel(st, delta);
            }
            WindowEvent::KeyboardInput { event, .. } if event.state == ElementState::Pressed => {
                keyboard_routing::handle_keyboard_pressed(st, event_loop, event);
            }
            WindowEvent::RedrawRequested => {
                keyboard_routing::handle_redraw(st);
            }
            _ => {}
        }
    }
}

fn main() {
    if std::env::args().any(|a| a == "--headless-smoke") {
        let mut app = SonoraApp::new_headless(48_000, SynthSignalMode::ReferenceMasterMix, None, true);
        let mut buf = [[0.0_f32; 2]; 2048];
        app.audio.pump_headless_synth(&mut buf);
        let (frame_seq, finite) = {
            let snap = app.tick_frame();
            (snap.frame_seq, snap.all_floats_finite())
        };
        println!(
            "Sonora Native boot: {} | seq={} | finite={}",
            app.operating_label(),
            frame_seq,
            finite
        );
        return;
    }

    let Ok(event_loop) = EventLoop::new() else {
        eprintln!("Failed to initialize winit EventLoop");
        return;
    };
    let mut app = SonoraWinitApp { state: None };
    let _ = event_loop.run_app(&mut app);
}
