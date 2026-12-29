#![cfg_attr(all(target_os = "windows", not(debug_assertions)), windows_subsystem = "windows")]

use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use sonora_app::SonoraApp;
use sonora_audio::{SonoraAudioRuntime, SynthSignalMode};
use sonora_core::{
    DspChainState, EqChannel, KeyEvent as CoreKeyEvent, PresetMetadata, PresetParamValue,
    TripodOrbitCamera, SEQ_7_TO_ISO_10_IDX,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{ray_intersect_controls, ControlAction, FrameCapMode, SonoraRenderer};
use sonora_ui::{compute_studio_layout, tuning_param_slider_rect, StudioUiOverlay, StudioUiState};
use winit::application::ApplicationHandler;
use winit::event::{ElementState, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, EventLoop};
use winit::keyboard::{KeyCode, ModifiersState, PhysicalKey};
use winit::window::{Window, WindowAttributes, WindowId};

fn default_window_params(preset: &PresetMetadata) -> Vec<(&'static str, PresetParamValue)> {
    preset.params.iter().map(|d| (d.id, d.kind.default_value())).collect()
}

fn format_window_params(
    preset: &PresetMetadata,
    vals: &[(&'static str, PresetParamValue)],
) -> Vec<(String, String, f32)> {
    preset
        .params
        .iter()
        .map(|d| {
            let v = vals
                .iter()
                .find(|(k, _)| *k == d.id)
                .map(|(_, v)| *v)
                .unwrap_or_else(|| d.kind.default_value());
            (d.label.to_string(), d.kind.format_value(v), d.kind.to_normalized(v))
        })
        .collect()
}

struct WindowedState {
    window: Arc<Window>,
    surface: wgpu::Surface<'static>,
    surface_cfg: wgpu::SurfaceConfiguration,
    renderer: SonoraRenderer,
    ui: StudioUiOverlay,
    ui_state: StudioUiState,
    camera: TripodOrbitCamera,
    audio: SonoraAudioRuntime,
    preset_index: usize,
    active_param_values: Vec<(&'static str, PresetParamValue)>,
    active_param_slider: Option<usize>,
    master_volume_norm: f32,
    eq_cursor_band: usize,
    eq_cursor_channel: EqChannel,
    modifiers: ModifiersState,
    cursor_pos: (f32, f32),
    left_down: bool,
    right_or_mid_down: bool,
    active_control: Option<(usize, ControlAction, f32)>,
    last_click: Option<Instant>,
    last_frame: Instant,
}

impl WindowedState {
    fn switch_preset(&mut self, next_idx: usize) {
        self.preset_index = next_idx % PRESET_CATALOG.len();
        let p = &PRESET_CATALOG[self.preset_index];
        self.camera.set_home(p.tripod, p.bounds, true);
        self.active_param_values = default_window_params(p);
        self.active_param_slider = None;
        self.ui_state.preset_title = p.title.into();
        self.ui_state.preset_realm = p.realm;
        self.ui_state.tuning_params = format_window_params(p, &self.active_param_values);
        let _ = self.renderer.load_preset(p);
        self.renderer.apply_preset_params(&self.active_param_values);
    }

    fn update_slider_at(&mut self, slider_idx: usize, cursor_x: f32) {
        let p = &PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()];
        let layout = compute_studio_layout(self.surface_cfg.width, self.surface_cfg.height, &self.ui_state);
        if let Some(tr) = layout.tuning_drawer_rect {
            let track = tuning_param_slider_rect(tr, slider_idx);
            let norm = ((cursor_x - track.x) / track.w.max(1.0)).clamp(0.0, 1.0);
            if let Some(desc) = p.params.get(slider_idx) {
                let val = desc.kind.from_normalized(norm);
                if let Some(slot) = self.active_param_values.iter_mut().find(|(k, _)| *k == desc.id) {
                    slot.1 = val;
                }
                self.ui_state.tuning_params = format_window_params(p, &self.active_param_values);
                self.renderer.apply_preset_params(&self.active_param_values);
            }
        }
    }

    fn apply_control(&mut self, action: ControlAction, norm: f32) {
        let cmd = self.audio.dsp_command();
        let v = norm.clamp(0.0, 1.0);
        match action {
            ControlAction::Volume => {
                self.master_volume_norm = v;
                cmd.set_reverb_wet(v * 0.65);
                self.renderer.set_master_volume_norm(v);
            }
            ControlAction::Balance => {
                let tilt_db = (v - 0.5) * 9.0;
                cmd.apply_eq_command(sonora_audio::EqBandCommand::SetParametricBand {
                    channel: sonora_core::EqChannel::LeftOrMid,
                    band: 3,
                    freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[3],
                    gain_db: -tilt_db,
                    q: 0.85,
                    filter_type: sonora_core::BiquadFilterType::Peaking,
                });
                cmd.apply_eq_command(sonora_audio::EqBandCommand::SetParametricBand {
                    channel: sonora_core::EqChannel::RightOrSide,
                    band: 3,
                    freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[3],
                    gain_db: tilt_db,
                    q: 0.85,
                    filter_type: sonora_core::BiquadFilterType::Peaking,
                });
            }
            ControlAction::BassEq => cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBand {
                band: 1,
                gain_db: (v - 0.5) * 24.0,
            }),
            ControlAction::TrebleEq => cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBand {
                band: 8,
                gain_db: (v - 0.5) * 24.0,
            }),
            ControlAction::GraphicEqBand(b) => cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBand {
                band: b,
                gain_db: (v - 0.5) * 24.0,
            }),
            ControlAction::GraphicFader { channel, band } => {
                let iso = if band < 7 {
                    SEQ_7_TO_ISO_10_IDX[band]
                } else {
                    band.min(9)
                };
                cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBandChannel {
                    channel,
                    band: iso,
                    gain_db: (v - 0.5) * 24.0,
                });
            }
            ControlAction::StepGraphicEq { band, up } => {
                let iso = SEQ_7_TO_ISO_10_IDX[band.min(6)];
                let delta = if up { 2.0 } else { -2.0 };
                let next_g = (cmd.graphic_band_db(iso) + delta).clamp(-12.0, 12.0);
                cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBandChannel {
                    channel: EqChannel::StereoLinked,
                    band: iso,
                    gain_db: next_g,
                });
            }
            ControlAction::CursorFreqPrev => {
                self.eq_cursor_band = self.eq_cursor_band.checked_sub(1).unwrap_or(9);
            }
            ControlAction::CursorFreqNext => {
                self.eq_cursor_band = (self.eq_cursor_band + 1) % 10;
            }
            ControlAction::CursorLevelUp | ControlAction::CursorLevelDown => {
                let delta = if matches!(action, ControlAction::CursorLevelUp) {
                    2.0
                } else {
                    -2.0
                };
                let b = self.eq_cursor_band.min(9);
                let next_g =
                    (cmd.graphic_band_channel_db(self.eq_cursor_channel, b) + delta).clamp(-12.0, 12.0);
                cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBandChannel {
                    channel: self.eq_cursor_channel,
                    band: b,
                    gain_db: next_g,
                });
            }
            ControlAction::CursorRule => {
                let freq_hz = 20.0 * 1000.0_f32.powf(v);
                cmd.apply_eq_command(sonora_audio::EqBandCommand::SetParametricBand {
                    channel: EqChannel::StereoLinked,
                    band: 2,
                    freq_hz,
                    gain_db: 3.0,
                    q: 2.2,
                    filter_type: sonora_core::BiquadFilterType::Peaking,
                });
            }
            ControlAction::SelectEqChannel(ch) => {
                self.eq_cursor_channel = ch;
            }
            ControlAction::EqFlat => {
                for b in 0..10 {
                    cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBandChannel {
                        channel: EqChannel::StereoLinked,
                        band: b,
                        gain_db: 0.0,
                    });
                }
                for b in 0..5 {
                    let ft = match b {
                        0 => sonora_core::BiquadFilterType::LowShelf,
                        4 => sonora_core::BiquadFilterType::HighShelf,
                        _ => sonora_core::BiquadFilterType::Peaking,
                    };
                    cmd.apply_eq_command(sonora_audio::EqBandCommand::SetParametricBand {
                        channel: EqChannel::StereoLinked,
                        band: b,
                        freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[b],
                        gain_db: 0.0,
                        q: 0.70710677,
                        filter_type: ft,
                    });
                }
                cmd.set_dsp_bypass(false);
                if let Some(sc) = self.renderer.active_scene.as_mut() {
                    sc.clear_control_manual("Cursor_Rule");
                }
            }
            ControlAction::EqReverse => {
                for b in 0..10 {
                    let gl = cmd.graphic_band_channel_db(EqChannel::LeftOrMid, b);
                    let gr = cmd.graphic_band_channel_db(EqChannel::RightOrSide, b);
                    cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBandChannel {
                        channel: EqChannel::LeftOrMid,
                        band: b,
                        gain_db: (-gl).clamp(-12.0, 12.0),
                    });
                    cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBandChannel {
                        channel: EqChannel::RightOrSide,
                        band: b,
                        gain_db: (-gr).clamp(-12.0, 12.0),
                    });
                }
            }
            ControlAction::RecallEqPreset(slot) => {
                let curve: [f32; 10] = match slot {
                    0 => [5.0, 4.0, 1.5, -1.5, -2.5, -1.0, 1.5, 3.5, 4.5, 5.0],
                    1 => [3.5, 2.5, 1.0, 0.0, -0.5, 0.5, 1.5, 2.5, 3.0, 2.0],
                    2 => [6.0, 4.5, 2.0, -2.0, -3.5, -2.0, 0.5, 2.5, 4.0, 4.5],
                    3 => [-1.0, 0.5, 1.5, 2.5, 3.0, 2.5, 2.0, 1.0, 0.0, -1.0],
                    4 => [-3.0, -2.0, -0.5, 1.5, 4.0, 4.5, 3.5, 1.5, 0.0, -1.0],
                    5 => [-1.5, -1.0, 0.0, 1.0, 2.0, 3.5, 5.0, 5.5, 4.0, 2.5],
                    _ => {
                        cmd.set_dbfb(true, 9.0);
                        [7.0, 5.5, 2.5, -1.0, -2.5, -1.5, 1.5, 3.5, 5.0, 5.5]
                    }
                };
                for (b, &g) in curve.iter().enumerate() {
                    cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBandChannel {
                        channel: EqChannel::StereoLinked,
                        band: b,
                        gain_db: g,
                    });
                }
            }
            ControlAction::JogShuttle => {
                for i in 0..10 {
                    let g = ((v - 0.5) * 16.0 * ((i as f32 / 4.5) - 1.0)).clamp(-12.0, 12.0);
                    cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBandChannel {
                        channel: EqChannel::StereoLinked,
                        band: i,
                        gain_db: g,
                    });
                }
            }
            ControlAction::ParametricEqBand(b) => {
                let idx = b.min(4);
                let ft = match idx {
                    0 => sonora_core::BiquadFilterType::LowShelf,
                    4 => sonora_core::BiquadFilterType::HighShelf,
                    _ => sonora_core::BiquadFilterType::Peaking,
                };
                cmd.apply_eq_command(sonora_audio::EqBandCommand::SetParametricBand {
                    channel: sonora_core::EqChannel::StereoLinked,
                    band: idx,
                    freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[idx],
                    gain_db: (v - 0.5) * 24.0,
                    q: 0.85,
                    filter_type: ft,
                });
            }
            ControlAction::StepVolumeUp | ControlAction::StepVolumeDown => {
                let delta = if matches!(action, ControlAction::StepVolumeUp) {
                    0.08
                } else {
                    -0.08
                };
                self.master_volume_norm = (self.master_volume_norm + delta).clamp(0.0, 1.0);
                cmd.set_reverb_wet(self.master_volume_norm * 0.55);
                self.renderer.set_master_volume_norm(self.master_volume_norm);
            }
            ControlAction::StepBassUp | ControlAction::StepBassDown => {
                let delta = if matches!(action, ControlAction::StepBassUp) {
                    2.5
                } else {
                    -2.5
                };
                let next_g = (cmd.graphic_band_db(1) + delta).clamp(-12.0, 12.0);
                cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBand {
                    band: 1,
                    gain_db: next_g,
                });
                let next_p = (cmd.parametric_band_l(0).gain_db + delta).clamp(-12.0, 12.0);
                cmd.apply_eq_command(sonora_audio::EqBandCommand::SetParametricBand {
                    channel: sonora_core::EqChannel::StereoLinked,
                    band: 0,
                    freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[0],
                    gain_db: next_p,
                    q: 0.85,
                    filter_type: sonora_core::BiquadFilterType::LowShelf,
                });
            }
            ControlAction::StepTrebleUp | ControlAction::StepTrebleDown => {
                let delta = if matches!(action, ControlAction::StepTrebleUp) {
                    2.5
                } else {
                    -2.5
                };
                let next_g = (cmd.graphic_band_db(8) + delta).clamp(-12.0, 12.0);
                cmd.apply_eq_command(sonora_audio::EqBandCommand::SetGraphicBand {
                    band: 8,
                    gain_db: next_g,
                });
                let next_p = (cmd.parametric_band_l(4).gain_db + delta).clamp(-12.0, 12.0);
                cmd.apply_eq_command(sonora_audio::EqBandCommand::SetParametricBand {
                    channel: sonora_core::EqChannel::StereoLinked,
                    band: 4,
                    freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[4],
                    gain_db: next_p,
                    q: 0.85,
                    filter_type: sonora_core::BiquadFilterType::HighShelf,
                });
            }
            ControlAction::StepParametricEq { band, up } => {
                let idx = band.min(4);
                let delta = if up { 2.5 } else { -2.5 };
                let ft = match idx {
                    0 => sonora_core::BiquadFilterType::LowShelf,
                    4 => sonora_core::BiquadFilterType::HighShelf,
                    _ => sonora_core::BiquadFilterType::Peaking,
                };
                let next_p = (cmd.parametric_band_l(idx).gain_db + delta).clamp(-12.0, 12.0);
                cmd.apply_eq_command(sonora_audio::EqBandCommand::SetParametricBand {
                    channel: sonora_core::EqChannel::StereoLinked,
                    band: idx,
                    freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[idx],
                    gain_db: next_p,
                    q: 0.85,
                    filter_type: ft,
                });
            }
            ControlAction::ToggleBypass => {
                if cmd.is_dsp_bypassed() {
                    cmd.set_dsp_bypass(false);
                } else {
                    self.audio.trigger_panic_bypass();
                }
            }
            ControlAction::SelectVenue(v_kind) => {
                cmd.set_soundfield(v_kind.default_params());
                cmd.set_reverb_wet(0.28);
            }
            ControlAction::ToggleDbfb => {
                let next = !cmd.is_dbfb_enabled();
                cmd.set_dbfb(next, if next { 6.5 } else { 0.0 });
            }
            ControlAction::ToggleSurround => {
                let next_on = cmd.soundfield_venue() == sonora_core::SoundfieldVenue::Bypass;
                let venue = if next_on {
                    sonora_core::SoundfieldVenue::Hall1
                } else {
                    sonora_core::SoundfieldVenue::Bypass
                };
                cmd.set_soundfield(venue.default_params());
                cmd.set_reverb_wet(if next_on { 0.30 } else { 0.0 });
            }
        }
        self.ui_state.dsp_bypass = cmd.is_dsp_bypassed();
    }
}

struct SonoraWinitApp {
    state: Option<WindowedState>,
}

impl ApplicationHandler for SonoraWinitApp {
    fn resumed(&mut self, event_loop: &ActiveEventLoop) {
        if self.state.is_some() {
            return;
        }
        let attrs = WindowAttributes::default()
            .with_title("Sonora Native — Mastering DSP & 3D Studio")
            .with_inner_size(winit::dpi::LogicalSize::new(1600.0, 900.0));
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
        let fmt = caps
            .formats
            .iter()
            .copied()
            .find(|f| {
                matches!(
                    f,
                    wgpu::TextureFormat::Bgra8UnormSrgb | wgpu::TextureFormat::Rgba8UnormSrgb
                )
            })
            .or_else(|| caps.formats.first().copied())
            .unwrap_or(wgpu::TextureFormat::Bgra8UnormSrgb);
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
        surface.configure(&renderer.device, &surface_cfg);

        let p0 = &PRESET_CATALOG[0];
        let _ = renderer.load_preset(p0);
        renderer.start_power_on_ceremony();
        let ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, fmt);
        let dry = DspChainState::cold_boot_from_session(None);
        let audio = SonoraAudioRuntime::start_synthetic_background(48_000, SynthSignalMode::ReferenceMasterMix);
        let active_param_values = default_window_params(p0);
        let ui_state = StudioUiState {
            preset_title: p0.title.into(),
            preset_realm: p0.realm,
            dsp_bypass: dry.dsp_bypass,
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
            preset_index: 0,
            active_param_values,
            active_param_slider: None,
            master_volume_norm: 0.72,
            eq_cursor_band: 4,
            eq_cursor_channel: EqChannel::StereoLinked,
            modifiers: ModifiersState::empty(),
            cursor_pos: (0.0, 0.0),
            left_down: false,
            right_or_mid_down: false,
            active_control: None,
            last_click: None,
            last_frame: Instant::now(),
        });
    }

    fn window_event(&mut self, event_loop: &ActiveEventLoop, _id: WindowId, event: WindowEvent) {
        let Some(st) = self.state.as_mut() else {
            return;
        };
        match event {
            WindowEvent::CloseRequested => event_loop.exit(),
            WindowEvent::ModifiersChanged(m) => st.modifiers = m.state(),
            WindowEvent::Resized(new_size) if new_size.width > 0 && new_size.height > 0 => {
                st.surface_cfg.width = new_size.width;
                st.surface_cfg.height = new_size.height;
                st.surface.configure(&st.renderer.device, &st.surface_cfg);
            }
            WindowEvent::CursorMoved { position, .. } => {
                let (nx, ny) = (position.x as f32, position.y as f32);
                let dx = nx - st.cursor_pos.0;
                let dy = ny - st.cursor_pos.1;
                st.cursor_pos = (nx, ny);
                let norm_x = (nx / st.surface_cfg.width.max(1) as f32) * 2.0 - 1.0;
                let norm_y = (ny / st.surface_cfg.height.max(1) as f32) * 2.0 - 1.0;
                st.camera.notify_cursor_activity(norm_x, norm_y);
                st.ui_state.notify_pointer_activity();

                if let Some(s_idx) = st.active_param_slider {
                    st.update_slider_at(s_idx, nx);
                } else if let Some((idx, action, base_val)) = st.active_control {
                    let next_v = if action == ControlAction::CursorRule {
                        (base_val + dx * 0.0045 - dy * 0.002).clamp(0.0, 1.0)
                    } else {
                        (base_val - dy * 0.008).clamp(0.0, 1.0)
                    };
                    st.active_control = Some((idx, action, next_v));
                    if let Some(scene) = st.renderer.active_scene.as_mut() {
                        scene.set_control_visual(&st.renderer.queue, idx, next_v, true);
                    }
                    st.apply_control(action, next_v);
                } else if st.right_or_mid_down {
                    st.camera.pan_pixels(dx, dy, st.surface_cfg.height as f32);
                } else if st.left_down {
                    st.camera.orbit_pixels(dx, dy);
                }
            }
            WindowEvent::MouseInput { state, button, .. } => {
                let pressed = state == ElementState::Pressed;
                st.ui_state.notify_pointer_activity();
                match button {
                    MouseButton::Left => {
                        st.left_down = pressed;
                        if pressed {
                            let mut hit_slider = false;
                            if st.ui_state.tuning_open {
                                let layout = compute_studio_layout(
                                    st.surface_cfg.width,
                                    st.surface_cfg.height,
                                    &st.ui_state,
                                );
                                if let Some(tr) = layout.tuning_drawer_rect {
                                    for s_idx in 0..st.ui_state.tuning_params.len() {
                                        let track = tuning_param_slider_rect(tr, s_idx);
                                        let hit_pad = sonora_ui::UiRect::new(
                                            track.x,
                                            track.y - 6.0,
                                            track.w,
                                            track.h + 12.0,
                                        );
                                        if hit_pad.contains(st.cursor_pos.0, st.cursor_pos.1) {
                                            st.active_param_slider = Some(s_idx);
                                            st.update_slider_at(s_idx, st.cursor_pos.0);
                                            hit_slider = true;
                                            break;
                                        }
                                    }
                                }
                            }
                            if !hit_slider {
                                let now = Instant::now();
                                if st.last_click.is_some_and(|prev| now.duration_since(prev).as_millis() < 280) {
                                    st.camera.reset_to_tripod();
                                }
                                st.last_click = Some(now);
                                if let Some(scene) = &st.renderer.active_scene {
                                    if let Some(hit) = ray_intersect_controls(
                                        &scene.controls,
                                        st.cursor_pos,
                                        (st.surface_cfg.width as f32, st.surface_cfg.height as f32),
                                        &st.camera,
                                    ) {
                                        let val = scene.controls[hit.control_index].normalized_value;
                                        match hit.action {
                                            ControlAction::ToggleBypass
                                            | ControlAction::SelectVenue(_)
                                            | ControlAction::ToggleDbfb
                                            | ControlAction::ToggleSurround
                                            | ControlAction::StepVolumeUp
                                            | ControlAction::StepVolumeDown
                                            | ControlAction::StepBassUp
                                            | ControlAction::StepBassDown
                                            | ControlAction::StepTrebleUp
                                            | ControlAction::StepTrebleDown
                                            | ControlAction::StepParametricEq { .. }
                                            | ControlAction::StepGraphicEq { .. }
                                            | ControlAction::CursorFreqPrev
                                            | ControlAction::CursorFreqNext
                                            | ControlAction::CursorLevelUp
                                            | ControlAction::CursorLevelDown
                                            | ControlAction::SelectEqChannel(_)
                                            | ControlAction::EqFlat
                                            | ControlAction::EqReverse
                                            | ControlAction::RecallEqPreset(_) => {
                                                st.apply_control(hit.action, 1.0);
                                            }
                                            _ => {
                                                st.active_control = Some((hit.control_index, hit.action, val));
                                            }
                                        }
                                    }
                                }
                            }
                        } else {
                            st.active_param_slider = None;
                            st.active_control = None;
                        }
                    }
                    MouseButton::Right | MouseButton::Middle => st.right_or_mid_down = pressed,
                    _ => {}
                }
                st.camera.set_interacting(st.left_down || st.right_or_mid_down);
            }
            WindowEvent::MouseWheel { delta, .. } => {
                let lines = match delta {
                    MouseScrollDelta::LineDelta(_, y) => y,
                    MouseScrollDelta::PixelDelta(p) => p.y as f32 / 60.0,
                };
                st.camera.zoom_wheel(lines);
                st.ui_state.notify_pointer_activity();
            }
            WindowEvent::KeyboardInput { event, .. } if event.state == ElementState::Pressed => {
                st.ui_state.notify_pointer_activity();
                let shift = st.modifiers.shift_key();
                if let PhysicalKey::Code(code) = event.physical_key {
                    if shift && code == KeyCode::KeyB {
                        let _ = sonora_core::GlobalShortcutRouter::classify(CoreKeyEvent::shift_b());
                        st.audio.trigger_panic_bypass();
                        st.ui_state.dsp_bypass = true;
                    } else if shift && code == KeyCode::KeyL {
                        let _ = sonora_core::GlobalShortcutRouter::classify(CoreKeyEvent::shift_l());
                        let next = st.renderer.cycle_studio_plinth();
                        st.window.set_title(&format!(
                            "Sonora Native — Mastering DSP & 3D Studio [{}]",
                            next.label()
                        ));
                    } else if shift && code == KeyCode::KeyA {
                        st.ui_state.tuning_open = !st.ui_state.tuning_open;
                    } else {
                        match code {
                            KeyCode::KeyR => st.camera.reset_to_tripod(),
                            KeyCode::KeyV => st.ui_state.atlas_open = !st.ui_state.atlas_open,
                            KeyCode::KeyE => st.ui_state.eq_overlay = st.ui_state.eq_overlay.cycle_next(),
                            KeyCode::BracketRight => st.switch_preset(st.preset_index + 1),
                            KeyCode::BracketLeft => {
                                let next = st.preset_index.checked_sub(1).unwrap_or(PRESET_CATALOG.len() - 1);
                                st.switch_preset(next);
                            }
                            _ => {}
                        }
                    }
                }
            }
            WindowEvent::RedrawRequested => {
                let now = Instant::now();
                let dt = now.duration_since(st.last_frame).as_secs_f32().min(0.1);
                st.last_frame = now;
                let snap = st.audio.read_snapshot().clone();
                let audio_active = snap.momentary_lufs > -58.0
                    || snap.bands_64_mid.iter().any(|&v| v > 0.01);
                st.camera.tick_with_audio(dt, audio_active);
                st.ui_state.tick_auto_hide(dt);
                let dsp_state = st.audio.dsp_command().snapshot_state();
                st.renderer.sync_dsp_state(&dsp_state);
                st.ui_state.dsp_bypass = dsp_state.dsp_bypass;

                let frame = match st.surface.get_current_texture() {
                    wgpu::CurrentSurfaceTexture::Success(t)
                    | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
                    _ => return,
                };
                let view = frame.texture.create_view(&wgpu::TextureViewDescriptor::default());
                let tel = st.renderer.render_to_view(
                    &view,
                    st.surface_cfg.width,
                    st.surface_cfg.height,
                    &st.camera,
                    &snap,
                    |dev, queue, enc, target, w, h| {
                        st.ui.render(dev, queue, enc, target, w, h, &st.ui_state, &snap);
                    },
                );
                st.ui_state.fps = tel.fps;
                st.ui_state.frame_ms = tel.frame_ms;
                st.ui_state.draw_calls = tel.draw_calls;
                st.renderer.queue.present(frame);
                st.window.request_redraw();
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
