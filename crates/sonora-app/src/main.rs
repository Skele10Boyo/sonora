#![cfg_attr(all(target_os = "windows", not(debug_assertions)), windows_subsystem = "windows")]

use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use sonora_app::{default_preset_presentation_mode, SonoraApp};
use sonora_audio::{AudioCaptureSource, SonoraAudioRuntime, SynthSignalMode};
use sonora_core::{
    default_studio_config_path, AcousticDvrRing, DspChainState, EqChannel, GhostReferenceMode,
    GhostReferenceState, KeyEvent as CoreKeyEvent, PresentationMode, PresetMetadata,
    PresetParamValue, StudioConfigStore, StudioSceneSlot, StudioVisualConfig, TestSignalMode,
    TripodOrbitCamera, SEQ_7_TO_ISO_10_IDX, STUDIO_SCENE_SLOT_COUNT,
};
use sonora_presets::{find_preset_by_id, PRESET_CATALOG};
use sonora_render::{
    apply_magnetic_center_detent, classify_control_widget_kind, control_default_norm,
    control_is_bipolar, format_control_callout, has_bespoke_faceplate_2d,
    project_control_anchor_offset, project_watchmaker_tier_anchors, ray_intersect_controls_offset,
    ControlAction, ControlKinematicsKind, ControlSpringReset, ControlWidgetKind,
    FaceplateButtonCommand, FrameCapMode, SonoraRenderer, E2000_SOURCES,
};
use sonora_ui::{
    audio_dropdown_visible_rows, compute_studio_layout, db_to_gain_norm, dock_faceplate_offset_px,
    dsp_eq_band_rect, dvr_scrub_norm_at, gain_norm_at, gain_norm_to_db, hit_test_studio_ui,
    tuning_param_slider_rect_dpi, DiegeticCalloutState, StudioUiHitTarget, StudioUiOverlay,
    StudioUiState, VaultTechFilter, WatchmakerTierCallout, DSP_DRAWER_VENUES,
};
use winit::application::ApplicationHandler;
use winit::event::{ElementState, MouseButton, MouseScrollDelta, WindowEvent};
use winit::event_loop::{ActiveEventLoop, EventLoop};
use winit::keyboard::{KeyCode, ModifiersState, PhysicalKey};
use winit::window::{CursorIcon, Icon, Window, WindowAttributes, WindowId};

const APP_ICON_64_RGBA: &[u8] = include_bytes!("../../../assets/icon/sonora_64.rgba");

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
    cached_capture_sources: Vec<AudioCaptureSource>,
    preset_index: usize,
    active_param_values: Vec<(&'static str, PresetParamValue)>,
    active_param_slider: Option<usize>,
    active_eq_band_drag: Option<usize>,
    dragging_gain: bool,
    active_fp2d_knob: Option<(usize, f32)>,
    dragging_sh8066_touch: bool,
    dragging_se9_fader: Option<usize>,
    master_volume_norm: f32,
    eq_cursor_band: usize,
    eq_cursor_channel: EqChannel,
    modifiers: ModifiersState,
    cursor_pos: (f32, f32),
    left_down: bool,
    right_or_mid_down: bool,
    active_control: Option<(usize, ControlAction, f32)>,
    hovered_control_idx: Option<usize>,
    active_spring_reset: Option<ControlSpringReset>,
    last_click: Option<(Instant, Option<usize>)>,
    last_gain_click: Option<Instant>,
    last_fp_knob_click: Option<(Instant, usize)>,
    last_frame: Instant,
    dvr: AcousticDvrRing,
    dvr_dragging: bool,
    ghost_ref: GhostReferenceState,
    studio_config: StudioVisualConfig,
    studio_store: StudioConfigStore,
    pressed_button_idx: Option<usize>,
}

impl WindowedState {
    fn sync_drawer_camera_dolly(&mut self) {
        self.camera.set_drawer_open(self.ui_state.has_open_drawer());
    }

    fn current_window_custom_params(&self) -> [f32; 3] {
        let p = &PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()];
        let mut out = [0.5_f32; 3];
        for (i, desc) in p.params.iter().take(3).enumerate() {
            let v = self
                .active_param_values
                .iter()
                .find(|(k, _)| *k == desc.id)
                .map(|(_, v)| *v)
                .unwrap_or_else(|| desc.kind.default_value());
            out[i] = desc.kind.to_normalized(v).clamp(0.0, 1.0);
        }
        out
    }

    fn apply_window_custom_params(&mut self, arr: [f32; 3], immediate: bool) {
        let p = &PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()];
        for (i, &norm) in arr.iter().enumerate() {
            if let Some(desc) = p.params.get(i) {
                let val = desc.kind.from_normalized(norm.clamp(0.0, 1.0));
                if let Some(slot) = self
                    .active_param_values
                    .iter_mut()
                    .find(|(k, _)| *k == desc.id)
                {
                    slot.1 = val;
                } else {
                    self.active_param_values.push((desc.id, val));
                }
            }
        }
        self.ui_state.tuning_params = format_window_params(p, &self.active_param_values);
        self.renderer.apply_preset_params(&self.active_param_values);
        self.renderer.custom_param_norms = arr;
        if let Some(scene) = self.renderer.active_scene.as_mut() {
            scene.apply_custom_params_kinematics(&self.renderer.queue, arr, immediate);
        }
    }

    fn reset_active_preset_params(&mut self) {
        let p = &PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()];
        self.active_param_values = default_window_params(p);
        let arr = self.current_window_custom_params();
        self.ui_state.tuning_params = format_window_params(p, &self.active_param_values);
        self.renderer.apply_preset_params(&self.active_param_values);
        self.renderer.custom_param_norms = arr;
        self.set_input_gain_db_live(0.0);
        self.ui_state.trigger_status_flash("TUNE RESET", 1.0);
        self.save_studio_visual_config();
    }

    fn set_input_gain_db_live(&mut self, gain_db: f32) {
        let clamped = gain_db.clamp(-24.0, 24.0);
        let clean = if clamped.abs() < 0.08 { 0.0 } else { clamped };
        self.ui_state.input_gain_db = clean;
        self.audio.set_input_gain_db(clean.clamp(-12.0, 24.0));
        self.renderer.input_gain_norm = db_to_gain_norm(clean);
    }

    fn toggle_presentation_mode(&mut self) {
        let p = &PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()];
        if !has_bespoke_faceplate_2d(p.id) {
            self.ui_state.presentation_mode = PresentationMode::BareSpectrum;
            self.renderer.presentation_mode = PresentationMode::BareSpectrum;
            self.ui_state.trigger_status_flash("BARE VIEW ONLY", 1.0);
            return;
        }
        let next = match self.ui_state.presentation_mode {
            PresentationMode::FrontFaceplate2D => PresentationMode::BareSpectrum,
            PresentationMode::BareSpectrum => PresentationMode::FrontFaceplate2D,
        };
        self.ui_state.presentation_mode = next;
        self.renderer.presentation_mode = next;
        self.ui_state.trigger_status_flash(
            match next {
                PresentationMode::FrontFaceplate2D => "FACEPLATE",
                PresentationMode::BareSpectrum => "BARE VIEW",
            },
            1.0,
        );
        self.save_studio_visual_config();
    }

    fn sync_ui_from_studio_config(&mut self) {
        self.ui_state.favorites = self.studio_config.favorites.iter().cloned().collect();
        self.ui_state.scene_slots = self.studio_config.scenes.clone();
        self.ui_state.presentation_mode = self.studio_config.presentation_mode;
        self.ui_state.top_bar_pinned = self.studio_config.top_bar_pinned;
        self.ui_state.input_gain_db = self.studio_config.input_gain_db;
    }

    fn save_studio_visual_config(&mut self) {
        let cur_id = PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()]
            .id
            .to_string();
        self.studio_config.last_preset_id = cur_id.clone();
        self.studio_config.last_plinth_kind = self.renderer.studio_plinth();
        self.studio_config.presentation_mode = self.ui_state.presentation_mode;
        self.studio_config.top_bar_pinned = self.ui_state.top_bar_pinned;
        self.studio_config.input_gain_db = self.ui_state.input_gain_db;
        self.studio_config
            .per_preset_params
            .insert(cur_id, self.current_window_custom_params());
        *self.studio_store.config_mut() = self.studio_config.clone();
        let _ = self.studio_store.persist();
    }

    fn toggle_favorite_by_id(&mut self, preset_id: &str) {
        let added = self.studio_config.toggle_favorite(preset_id);
        self.sync_ui_from_studio_config();
        self.ui_state.trigger_status_flash(
            if added {
                "FAVORITE ADDED"
            } else {
                "FAVORITE REMOVED"
            },
            1.1,
        );
        self.save_studio_visual_config();
    }

    fn save_window_scene_slot(&mut self, slot_idx: usize) {
        if slot_idx >= STUDIO_SCENE_SLOT_COUNT {
            return;
        }
        let cur_id = PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()]
            .id
            .to_string();
        let slot = StudioSceneSlot {
            name: format!("SCENE {:02}", slot_idx + 1),
            preset_id: cur_id,
            plinth_kind: self.renderer.studio_plinth(),
            custom_params: self.current_window_custom_params(),
            camera_yaw_rad: self.camera.yaw_rad,
            camera_pitch_rad: self.camera.pitch_rad,
            camera_distance: self.camera.distance,
            ghost_ref_mode: self.ghost_ref.mode(),
        };
        self.studio_config.scenes[slot_idx] = Some(slot);
        self.sync_ui_from_studio_config();
        self.ui_state
            .trigger_status_flash(format!("SCENE {:02} SAVED", slot_idx + 1), 1.4);
        self.save_studio_visual_config();
    }

    fn recall_window_scene_slot(&mut self, slot_idx: usize) {
        let Some(slot) = self
            .studio_config
            .scenes
            .get(slot_idx)
            .and_then(|s| s.clone())
        else {
            return;
        };
        let Some(preset) = find_preset_by_id(&slot.preset_id) else {
            return;
        };
        let target_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == preset.id)
            .unwrap_or(self.preset_index);
        if target_idx != self.preset_index {
            self.switch_preset(target_idx);
        }
        self.renderer.set_studio_plinth(slot.plinth_kind, false);
        self.ui_state.studio_plinth = slot.plinth_kind;
        self.apply_window_custom_params(slot.custom_params, false);
        self.ghost_ref
            .set_mode(slot.ghost_ref_mode, Some(self.dvr.active_snapshot()));
        self.ui_state.ghost_ref = self.ghost_ref.evaluate(self.dvr.active_snapshot());
        self.renderer.sync_ghost_reference(&self.ui_state.ghost_ref);
        self.camera
            .glide_to_pose(slot.camera_yaw_rad, slot.camera_pitch_rad, slot.camera_distance);
        self.ui_state
            .trigger_status_flash(format!("SCENE {:02} RECALLED", slot_idx + 1), 1.2);
    }

    fn trigger_f12_capture(&mut self) {
        let preset_id = PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()].id;
        let snap = self.dvr.active_snapshot().clone();
        match self.renderer.capture_clean_gallery_png(
            self.surface_cfg.width,
            self.surface_cfg.height,
            &self.camera,
            &snap,
            preset_id,
            None,
        ) {
            Ok((path, _pixels, _tel)) => {
                eprintln!("[F12] Saved clean gallery frame: {}", path.display());
                self.ui_state.trigger_status_flash("FRAME CAPTURED", 0.320);
            }
            Err(err) => {
                eprintln!("[F12] Capture failed: {err}");
                self.ui_state.trigger_status_flash("CAPTURE FAILED", 1.2);
            }
        }
    }

    fn switch_preset(&mut self, next_idx: usize) {
        let prev_id = PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()]
            .id
            .to_string();
        let prev_params = self.current_window_custom_params();
        self.studio_config
            .per_preset_params
            .insert(prev_id, prev_params);

        self.preset_index = next_idx % PRESET_CATALOG.len();
        let p = &PRESET_CATALOG[self.preset_index];
        self.camera.set_home(p.tripod, p.bounds, true);
        self.active_param_values = default_window_params(p);
        self.active_param_slider = None;
        self.active_eq_band_drag = None;
        self.dragging_gain = false;
        self.active_fp2d_knob = None;
        self.dragging_sh8066_touch = false;
        self.renderer.sh_8066_state.last_touch_band = None;
        self.dragging_se9_fader = None;
        self.renderer.hovered_fp_fader = -1;
        self.active_control = None;
        self.hovered_control_idx = None;
        self.pressed_button_idx = None;
        self.active_spring_reset = None;
        self.ui_state.preset_id = p.id.into();
        self.ui_state.preset_index = self.preset_index;
        self.ui_state.preset_title = p.title.into();
        self.ui_state.preset_realm = p.realm;
        self.ui_state.has_physical_faceplate = p.has_physical_faceplate;
        self.ui_state.has_bespoke_faceplate = has_bespoke_faceplate_2d(p.id);
        let def_mode = default_preset_presentation_mode(p);
        self.ui_state.presentation_mode = def_mode;
        self.renderer.presentation_mode = def_mode;
        self.ui_state.tuning_params = format_window_params(p, &self.active_param_values);
        self.ui_state.callout = None;
        self.ui_state.control_hovered_or_dragged = false;
        self.ui_state.trigger_preset_dissolve();
        let _ = self.renderer.load_preset(p);
        if let Some(&saved) = self.studio_config.per_preset_params.get(p.id) {
            self.apply_window_custom_params(saved, true);
        } else {
            self.renderer.apply_preset_params(&self.active_param_values);
            self.renderer.custom_param_norms = self.current_window_custom_params();
        }
        self.save_studio_visual_config();
    }

    fn update_callout_for_control(&mut self, control_idx: usize, norm_val: f32, engaged: bool) {
        let Some(scene) = &self.renderer.active_scene else {
            return;
        };
        let Some(ctrl) = scene.controls.get(control_idx) else {
            return;
        };
        let ctrl_off = scene.explode_axis * (scene.tier_offsets_m[2] * self.renderer.explode_t());
        let Some((cx, cy, knob_r, step_12mm)) = project_control_anchor_offset(
            ctrl,
            &self.camera,
            self.surface_cfg.width as f32,
            self.surface_cfg.height as f32,
            ctrl_off,
        ) else {
            return;
        };
        let (label, value_text) = format_control_callout(&ctrl.name, ctrl.action, norm_val);
        let is_rotary = classify_control_widget_kind(&ctrl.name) == ControlWidgetKind::RotaryKnob;
        let is_bipolar = control_is_bipolar(&ctrl.name, ctrl.action);
        let mut co = DiegeticCalloutState::engaged_now(
            ctrl.name.clone(),
            label,
            value_text,
            norm_val,
            is_rotary,
            is_bipolar,
            (cx, cy),
            knob_r,
            step_12mm,
        );
        co.engaged = engaged;
        if let Some(prev) = &self.ui_state.callout {
            if prev.control_name == ctrl.name && !engaged {
                co.fade_elapsed_sec = prev.fade_elapsed_sec;
                co.opacity = prev.opacity;
            }
        }
        self.ui_state.callout = Some(co);
    }

    fn update_eq_band_at(&mut self, band: usize, cursor_y: f32) {
        let layout = compute_studio_layout(self.surface_cfg.width, self.surface_cfg.height, &self.ui_state);
        if let Some(tr) = layout.tuning_drawer_rect {
            let br = dsp_eq_band_rect(tr, band);
            let raw = 1.0 - ((cursor_y - (br.y + 7.0)) / (br.h - 14.0).max(1.0));
            let (snapped, _) = apply_magnetic_center_detent(raw, true);
            let gain_db = (snapped - 0.5) * 24.0;
            self.audio.dsp_command().apply_eq_command(
                sonora_audio::EqBandCommand::SetGraphicBandChannel {
                    channel: EqChannel::StereoLinked,
                    band: band.min(9),
                    gain_db,
                },
            );
            self.ui_state.dsp_bypass = self.audio.dsp_command().is_dsp_bypassed();
        }
    }

    fn update_slider_at(&mut self, slider_idx: usize, cursor_x: f32) {
        let p = &PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()];
        let layout = compute_studio_layout(self.surface_cfg.width, self.surface_cfg.height, &self.ui_state);
        if let Some(tr) = layout.tuning_drawer_rect {
            let track = tuning_param_slider_rect_dpi(tr, slider_idx, self.ui_state.eff_dpi());
            let norm = ((cursor_x - track.x) / track.w.max(1.0)).clamp(0.0, 1.0);
            if let Some(desc) = p.params.get(slider_idx) {
                let val = desc.kind.from_normalized(norm);
                if let Some(slot) = self.active_param_values.iter_mut().find(|(k, _)| *k == desc.id) {
                    slot.1 = val;
                }
                self.ui_state.tuning_params = format_window_params(p, &self.active_param_values);
                self.renderer.apply_preset_params(&self.active_param_values);
                let arr = self.current_window_custom_params();
                if let Some(scene) = self.renderer.active_scene.as_mut() {
                    scene.apply_custom_params_kinematics(&self.renderer.queue, arr, false);
                }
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
        let initial_mode = if !config_existed && has_bespoke_faceplate_2d(p0.id) {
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
        let dpi_scale = (window.scale_factor() as f32).clamp(1.0, 4.0);
        let ui_state = StudioUiState {
            preset_id: p0.id.into(),
            preset_index: initial_idx,
            preset_title: p0.title.into(),
            preset_realm: p0.realm,
            presentation_mode: initial_mode,
            has_physical_faceplate: p0.has_physical_faceplate,
            has_bespoke_faceplate: has_bespoke_faceplate_2d(p0.id),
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
            cached_capture_sources: vec![AudioCaptureSource::default_for_platform()],
            preset_index: initial_idx,
            active_param_values,
            active_param_slider: None,
            active_eq_band_drag: None,
            dragging_gain: false,
            active_fp2d_knob: None,
            dragging_sh8066_touch: false,
            dragging_se9_fader: None,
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
                let (nx, ny) = (position.x as f32, position.y as f32);
                let dx = nx - st.cursor_pos.0;
                let dy = ny - st.cursor_pos.1;
                st.cursor_pos = (nx, ny);
                let norm_x = (nx / st.surface_cfg.width.max(1) as f32) * 2.0 - 1.0;
                let norm_y = (ny / st.surface_cfg.height.max(1) as f32) * 2.0 - 1.0;
                st.camera.notify_cursor_activity(norm_x, norm_y);
                st.ui_state.notify_pointer_activity();

                let cur_layout = compute_studio_layout(
                    st.surface_cfg.width,
                    st.surface_cfg.height,
                    &st.ui_state,
                );
                let dpi = st.ui_state.eff_dpi();
                st.ui_state.dvr.hover_datum_zone = ny <= 14.0 * dpi
                    || ny >= st.surface_cfg.height as f32 - 44.0 * dpi
                    || cur_layout.dvr_track_rect.is_some_and(|r| r.contains(nx, ny));

                if st.dvr_dragging {
                    let dvr_r = cur_layout
                        .dvr_track_rect
                        .unwrap_or_else(|| sonora_ui::UiRect::new(0.0, 0.0, st.surface_cfg.width as f32, sonora_ui::DVR_TRACK_HEIGHT_PX));
                    let norm = dvr_scrub_norm_at(dvr_r, st.surface_cfg.width as f32, nx);
                    st.dvr.scrub_to_norm_01(norm);
                    st.window.set_cursor(CursorIcon::Pointer);
                } else if st.dragging_gain {
                    if let Some(gr) = cur_layout.gain_slider_rect {
                        let gn = gain_norm_at(gr, nx);
                        st.set_input_gain_db_live(gain_norm_to_db(gn));
                    }
                    st.window.set_cursor(CursorIcon::Pointer);
                } else if let Some(s_idx) = st.active_param_slider {
                    st.update_slider_at(s_idx, nx);
                    st.window.set_cursor(CursorIcon::Pointer);
                } else if let Some(band) = st.active_eq_band_drag {
                    st.update_eq_band_at(band, ny);
                    st.window.set_cursor(CursorIcon::Pointer);
                } else if let Some((k_idx, raw_val)) = st.active_fp2d_knob {
                    let next_v = (raw_val - dy * 0.006 + dx * 0.002).clamp(0.0, 1.0);
                    st.active_fp2d_knob = Some((k_idx, next_v));
                    if st.renderer.is_active_se_9() {
                        if k_idx == 0 {
                            st.renderer.se_9_state.output_level_norm = next_v;
                        } else if k_idx == 1 {
                            st.renderer.se_9_state.pink_noise_norm = next_v;
                        }
                    } else if st.renderer.is_active_klark_dn60() {
                        if k_idx == 0 {
                            st.renderer.klark_dn60_state.ref_level_norm = next_v;
                            let dbu = st.renderer.klark_dn60_state.ref_level_dbu();
                            st.ui_state.trigger_status_flash(
                                format!("DN60 REF LEVEL {dbu:+.1} dBu"),
                                0.65,
                            );
                        }
                    } else if st.renderer.is_active_pioneer_p99rs() {
                        if k_idx == 0 {
                            st.renderer.pioneer_p99rs_state.set_vol_norm(next_v);
                            st.ui_state.trigger_status_flash(
                                st.renderer.pioneer_p99rs_state.format_vol_readout(),
                                0.65,
                            );
                        } else if k_idx == 1 {
                            st.renderer.pioneer_p99rs_state.multi_norm = next_v;
                            let focus = match (next_v * 5.0).floor() as usize {
                                0 => sonora_render::P99RsXoverFocus::Sub,
                                1 => sonora_render::P99RsXoverFocus::Low,
                                2 => sonora_render::P99RsXoverFocus::All4Way,
                                3 => sonora_render::P99RsXoverFocus::Mid,
                                _ => sonora_render::P99RsXoverFocus::High,
                            };
                            st.renderer.pioneer_p99rs_state.xover_focus = focus;
                            st.ui_state.trigger_status_flash(
                                format!("MULTI: {}", focus.label()),
                                0.65,
                            );
                        }
                    } else if st.renderer.is_active_alpine_cda9887() {
                        if k_idx == 0 {
                            st.renderer.alpine_cda9887_state.set_vol_norm(next_v);
                            st.ui_state.trigger_status_flash(
                                st.renderer.alpine_cda9887_state.format_vol_readout(),
                                0.65,
                            );
                        }
                    } else if k_idx < 3 {
                        let mut arr = st.current_window_custom_params();
                        arr[k_idx] = next_v;
                        st.apply_window_custom_params(arr, true);
                    } else {
                        st.set_input_gain_db_live(gain_norm_to_db(next_v));
                    }
                    st.window.set_cursor(CursorIcon::Pointer);
                } else if let Some(fi) = st.dragging_se9_fader {
                    if let Some((f_idx, db)) = st.renderer.hit_test_faceplate_fader(
                        st.surface_cfg.width,
                        st.surface_cfg.height,
                        nx,
                        ny,
                        Some(fi),
                    ) {
                        st.renderer.se_9_state.set_fader_manual_db(f_idx, db);
                        let ch_lbl = if f_idx < 8 { "L" } else { "R" };
                        let b_lbl = sonora_render::faceplates::sansui_se_9::SE9_BAND_LABELS
                            .get(f_idx % 8)
                            .copied()
                            .unwrap_or("1k");
                        st.ui_state.trigger_status_flash(
                            format!("SE-9 {ch_lbl} {b_lbl}Hz {db:+.1}dB"),
                            0.65,
                        );
                    }
                    st.window.set_cursor(CursorIcon::Pointer);
                } else if st.dragging_sh8066_touch {
                    if let Some((band, db)) = st.renderer.hit_test_faceplate_touch_eq(
                        st.surface_cfg.width,
                        st.surface_cfg.height,
                        nx,
                        ny,
                        true,
                    ) {
                        if st.renderer.sh_8066_state.apply_touch_stroke(band, db) {
                            let b_lbl = sonora_render::faceplates::technics_sh_8066::SH8066_BAND_LABELS
                                .get(band)
                                .copied()
                                .unwrap_or("1k");
                            let ch_lbl = st.renderer.sh_8066_state.channel_mode.label();
                            let mem = st.renderer.sh_8066_state.active_memory + 1;
                            st.ui_state.trigger_status_flash(
                                format!("TOUCH M{mem} {ch_lbl} {b_lbl}Hz {db:+}dB"),
                                0.65,
                            );
                        }
                    }
                    st.window.set_cursor(CursorIcon::Pointer);
                } else if let Some((idx, action, raw_val)) = st.active_control {
                    let next_raw = if action == ControlAction::CursorRule {
                        (raw_val + dx * 0.0045 - dy * 0.002).clamp(0.0, 1.0)
                    } else {
                        (raw_val - dy * 0.008).clamp(0.0, 1.0)
                    };
                    let is_bi = st
                        .renderer
                        .active_scene
                        .as_ref()
                        .and_then(|s| s.controls.get(idx))
                        .is_some_and(|c| control_is_bipolar(&c.name, action));
                    let (snapped_v, _) = apply_magnetic_center_detent(next_raw, is_bi);
                    st.active_control = Some((idx, action, next_raw));
                    st.active_spring_reset = None;
                    st.ui_state.control_hovered_or_dragged = true;
                    if let Some(scene) = st.renderer.active_scene.as_mut() {
                        scene.set_control_target(idx, snapped_v, true);
                    }
                    st.apply_control(action, snapped_v);
                    st.update_callout_for_control(idx, snapped_v, true);
                } else if st.right_or_mid_down && st.renderer.active_scene.is_some() {
                    st.camera.pan_pixels(dx, dy, st.surface_cfg.height as f32);
                } else if st.left_down && st.renderer.active_scene.is_some() {
                    st.camera.orbit_pixels(dx, dy);
                } else {
                    let ui_hit = hit_test_studio_ui(
                        st.surface_cfg.width,
                        st.surface_cfg.height,
                        &st.ui_state,
                        nx,
                        ny,
                    );
                    st.ui_state.hovered_target = ui_hit;

                    let (fp_knob, fp_btn, fp_touch, fp_fader) = if ui_hit.is_none() && !st.ui_state.has_open_drawer() {
                        (
                            st.renderer
                                .hit_test_faceplate_knob(st.surface_cfg.width, st.surface_cfg.height, nx, ny),
                            st.renderer
                                .hit_test_faceplate_button(st.surface_cfg.width, st.surface_cfg.height, nx, ny)
                                .map(|(idx, _)| idx),
                            st.renderer
                                .hit_test_faceplate_touch_eq(st.surface_cfg.width, st.surface_cfg.height, nx, ny, false)
                                .is_some(),
                            st.renderer
                                .hit_test_faceplate_fader(st.surface_cfg.width, st.surface_cfg.height, nx, ny, None)
                                .map(|(fi, _)| fi),
                        )
                    } else {
                        (None, None, false, None)
                    };
                    st.renderer.hovered_fp_knob = fp_knob.map(|i| i as i32).unwrap_or(-1);
                    st.renderer.hovered_fp_btn = fp_btn.map(|i| i as i32).unwrap_or(-1);
                    st.renderer.hovered_fp_touch = fp_touch;
                    st.renderer.hovered_fp_fader = fp_fader.map(|i| i as i32).unwrap_or(-1);

                    let over_interactive = ui_hit.is_some()
                        || fp_knob.is_some()
                        || fp_btn.is_some()
                        || fp_touch
                        || fp_fader.is_some();
                    st.ui_state.control_hovered_or_dragged = over_interactive;
                    st.window.set_cursor(if over_interactive {
                        CursorIcon::Pointer
                    } else {
                        CursorIcon::Default
                    });

                    if !st.ui_state.has_open_drawer() && st.renderer.active_scene.is_some() && ui_hit.is_none() {
                        let explode_t = st.renderer.explode_t();
                        let hovered = st.renderer.active_scene.as_ref().and_then(|scene| {
                            let ctrl_off = scene.explode_axis * (scene.tier_offsets_m[2] * explode_t);
                            ray_intersect_controls_offset(
                                &scene.controls,
                                st.cursor_pos,
                                (st.surface_cfg.width as f32, st.surface_cfg.height as f32),
                                &st.camera,
                                ctrl_off,
                            )
                            .map(|h| (h.control_index, scene.controls[h.control_index].normalized_value))
                        });
                        if let Some((idx, val)) = hovered {
                            st.hovered_control_idx = Some(idx);
                            st.ui_state.control_hovered_or_dragged = true;
                            st.update_callout_for_control(idx, val, true);
                        } else if st.hovered_control_idx.is_some() {
                            st.hovered_control_idx = None;
                            if let Some(ref mut co) = st.ui_state.callout {
                                co.engaged = false;
                            }
                        }
                    }
                }
            }
            WindowEvent::MouseInput { state, button, .. } => {
                let pressed = state == ElementState::Pressed;
                st.ui_state.notify_pointer_activity();
                match button {
                    MouseButton::Left => {
                        st.left_down = pressed;
                        if pressed {
                            let (px, py) = st.cursor_pos;
                            let layout = compute_studio_layout(
                                st.surface_cfg.width,
                                st.surface_cfg.height,
                                &st.ui_state,
                            );
                            let mut consumed_ui = false;
                            let ui_hit = hit_test_studio_ui(
                                st.surface_cfg.width,
                                st.surface_cfg.height,
                                &st.ui_state,
                                px,
                                py,
                            );

                            if let Some(target) = ui_hit {
                                consumed_ui = true;
                                match target {
                                    StudioUiHitTarget::DvrTrack => {
                                        if let Some(dvr_r) = layout.dvr_track_rect {
                                            st.dvr_dragging = true;
                                            let norm = dvr_scrub_norm_at(dvr_r, st.surface_cfg.width as f32, px);
                                            st.dvr.scrub_to_norm_01(norm);
                                        }
                                    }
                                    StudioUiHitTarget::PrevPreset => {
                                        let next = st
                                            .preset_index
                                            .checked_sub(1)
                                            .unwrap_or(PRESET_CATALOG.len() - 1);
                                        st.switch_preset(next);
                                    }
                                    StudioUiHitTarget::NextPreset => {
                                        st.switch_preset(st.preset_index + 1);
                                    }
                                    StudioUiHitTarget::PresetPicker => {
                                        if st.ui_state.is_vault_open() {
                                            st.ui_state.vault_open = false;
                                            st.ui_state.atlas_open = false;
                                        } else {
                                            st.ui_state.open_vault();
                                        }
                                        st.sync_drawer_camera_dolly();
                                    }
                                    StudioUiHitTarget::FavoriteToggle => {
                                        let pid = PRESET_CATALOG[st.preset_index % PRESET_CATALOG.len()].id;
                                        st.toggle_favorite_by_id(pid);
                                    }
                                    StudioUiHitTarget::ViewModeToggle => {
                                        st.toggle_presentation_mode();
                                    }
                                    StudioUiHitTarget::ViewFaceplate => {
                                        if st.ui_state.has_bespoke_faceplate {
                                            st.ui_state.presentation_mode =
                                                PresentationMode::FrontFaceplate2D;
                                            st.renderer.presentation_mode =
                                                PresentationMode::FrontFaceplate2D;
                                            st.ui_state.trigger_status_flash("FACEPLATE", 0.9);
                                            st.save_studio_visual_config();
                                        }
                                    }
                                    StudioUiHitTarget::ViewBare => {
                                        st.ui_state.presentation_mode =
                                            PresentationMode::BareSpectrum;
                                        st.renderer.presentation_mode =
                                            PresentationMode::BareSpectrum;
                                        st.ui_state.trigger_status_flash("BARE VIEW", 0.9);
                                        st.save_studio_visual_config();
                                    }
                                    StudioUiHitTarget::AudioMenuToggle => {
                                        let next = !st.ui_state.audio_menu_open;
                                        st.ui_state.audio_menu_open = next;
                                        if next {
                                            st.ui_state.test_menu_open = false;
                                            st.ui_state.tuning_open = false;
                                            st.ui_state.vault_open = false;
                                            st.ui_state.atlas_open = false;
                                            st.audio.request_refresh_sources();
                                        }
                                    }
                                    StudioUiHitTarget::TestMenuToggle => {
                                        let next = !st.ui_state.test_menu_open;
                                        st.ui_state.test_menu_open = next;
                                        if next {
                                            st.ui_state.audio_menu_open = false;
                                            st.ui_state.vault_open = false;
                                            st.ui_state.atlas_open = false;
                                        }
                                    }
                                    StudioUiHitTarget::GainSlider => {
                                        let now = Instant::now();
                                        let is_double = st
                                            .last_gain_click
                                            .is_some_and(|prev| now.duration_since(prev).as_millis() < 300);
                                        st.last_gain_click = Some(now);
                                        if is_double {
                                            st.set_input_gain_db_live(0.0);
                                            st.save_studio_visual_config();
                                            st.ui_state.trigger_status_flash("GAIN 0.0 DB", 0.9);
                                        } else if let Some(gr) = layout.gain_slider_rect {
                                            st.dragging_gain = true;
                                            let gn = gain_norm_at(gr, px);
                                            st.set_input_gain_db_live(gain_norm_to_db(gn));
                                        }
                                    }
                                    StudioUiHitTarget::TuneToggle => {
                                        let next = !st.ui_state.tuning_open;
                                        st.ui_state.tuning_open = next;
                                        if next {
                                            st.ui_state.dsp_drawer_open = false;
                                            st.ui_state.audio_menu_open = false;
                                            st.ui_state.test_menu_open = false;
                                            st.ui_state.vault_open = false;
                                            st.ui_state.atlas_open = false;
                                        }
                                        st.sync_drawer_camera_dolly();
                                    }
                                    StudioUiHitTarget::PinToggle => {
                                        st.ui_state.top_bar_pinned = !st.ui_state.top_bar_pinned;
                                        if st.ui_state.top_bar_pinned {
                                            st.ui_state.bar_opacity = 1.0;
                                        }
                                        st.save_studio_visual_config();
                                    }
                                    StudioUiHitTarget::AudioSourceItem(idx) => {
                                        if let Some(src) = st.cached_capture_sources.get(idx).cloned() {
                                            let label = src.short_label();
                                            st.audio.request_switch_source(src);
                                            st.ui_state.audio_active_source_idx = idx;
                                            st.ui_state.audio_device_label = label.clone();
                                            st.ui_state.trigger_status_flash(label, 1.1);
                                        }
                                        st.ui_state.audio_menu_open = false;
                                    }
                                    StudioUiHitTarget::AudioRefreshDevices => {
                                        st.audio.request_refresh_sources();
                                        st.ui_state.trigger_status_flash("AUDIO DEVICES REFRESHED", 1.1);
                                    }
                                    StudioUiHitTarget::TestSignalItem(idx) => {
                                        if let Some(&mode) = TestSignalMode::ALL.get(idx) {
                                            st.audio.set_test_signal_mode(mode);
                                            st.ui_state.test_signal_mode = mode;
                                            st.ui_state.trigger_status_flash(mode.menu_label(), 1.0);
                                        }
                                        st.ui_state.test_menu_open = false;
                                    }
                                    StudioUiHitTarget::TuneReset => {
                                        st.reset_active_preset_params();
                                    }
                                    StudioUiHitTarget::TuneDspToggle => {
                                        let next = !st.ui_state.dsp_drawer_open;
                                        st.ui_state.dsp_drawer_open = next;
                                        if next {
                                            st.ui_state.tuning_open = false;
                                            st.ui_state.audio_menu_open = false;
                                            st.ui_state.test_menu_open = false;
                                        }
                                        st.sync_drawer_camera_dolly();
                                    }
                                    StudioUiHitTarget::TuneSlider(s_idx) => {
                                        st.active_param_slider = Some(s_idx);
                                        st.update_slider_at(s_idx, px);
                                    }
                                    StudioUiHitTarget::VaultTab(ti) => {
                                        st.ui_state.vault_filter = VaultTechFilter::ALL[ti];
                                        st.ui_state.vault_selected_row = 0;
                                        st.ui_state.vault_scroll_offset = 0;
                                    }
                                    StudioUiHitTarget::VaultSceneSlot(si) => {
                                        if st.modifiers.shift_key() || st.studio_config.scenes[si].is_none() {
                                            st.save_window_scene_slot(si);
                                        } else {
                                            st.recall_window_scene_slot(si);
                                            st.ui_state.vault_open = false;
                                            st.ui_state.atlas_open = false;
                                            st.sync_drawer_camera_dolly();
                                        }
                                    }
                                    StudioUiHitTarget::VaultRowStar(cat_idx) => {
                                        let pid = PRESET_CATALOG[cat_idx].id;
                                        st.toggle_favorite_by_id(pid);
                                    }
                                    StudioUiHitTarget::VaultRow(cat_idx) => {
                                        st.switch_preset(cat_idx);
                                        st.ui_state.vault_open = false;
                                        st.ui_state.atlas_open = false;
                                        st.sync_drawer_camera_dolly();
                                    }
                                    StudioUiHitTarget::DspBypassButton => {
                                        let cmd = st.audio.dsp_command();
                                        if cmd.is_dsp_bypassed() {
                                            cmd.set_dsp_bypass(false);
                                        } else {
                                            st.audio.trigger_panic_bypass();
                                        }
                                        st.ui_state.dsp_bypass = cmd.is_dsp_bypassed();
                                    }
                                    StudioUiHitTarget::DspVenuePill(vi) => {
                                        if let Some(venue) = DSP_DRAWER_VENUES.get(vi) {
                                            let cmd = st.audio.dsp_command();
                                            cmd.set_soundfield(venue.default_params());
                                            if *venue != sonora_core::SoundfieldVenue::Bypass {
                                                cmd.set_reverb_wet(0.28);
                                                cmd.set_dsp_bypass(false);
                                            }
                                            st.ui_state.dsp_bypass = cmd.is_dsp_bypassed();
                                        }
                                    }
                                    StudioUiHitTarget::DspRefChip(ci) => {
                                        if let Some(mode) = GhostReferenceMode::ALL.get(ci) {
                                            st.ghost_ref.set_mode(*mode, Some(st.dvr.active_snapshot()));
                                            st.ui_state.ghost_ref = st.ghost_ref.evaluate(st.dvr.active_snapshot());
                                        }
                                    }
                                    StudioUiHitTarget::DspEqBand(b) => {
                                        st.active_eq_band_drag = Some(b);
                                        st.update_eq_band_at(b, py);
                                    }
                                }
                            }

                            // Click outside open dropdowns / Vault / Tune popover closes them cleanly
                            if !consumed_ui
                                && (st.ui_state.audio_menu_open
                                    || st.ui_state.test_menu_open
                                    || st.ui_state.tuning_open)
                            {
                                st.ui_state.audio_menu_open = false;
                                st.ui_state.test_menu_open = false;
                                st.ui_state.tuning_open = false;
                                st.sync_drawer_camera_dolly();
                                consumed_ui = true;
                            }
                            if !consumed_ui && st.ui_state.is_vault_open() {
                                if let Some(vr) = layout.atlas_drawer_rect {
                                    if vr.contains(px, py) {
                                        consumed_ui = true;
                                    } else {
                                        st.ui_state.vault_open = false;
                                        st.ui_state.atlas_open = false;
                                        st.sync_drawer_camera_dolly();
                                        consumed_ui = true;
                                    }
                                }
                            }
                            if !consumed_ui {
                                if let Some(tr) = layout.tuning_drawer_rect {
                                    if tr.contains(px, py) {
                                        consumed_ui = true;
                                    }
                                }
                            }
                            if !consumed_ui && (st.ui_state.top_bar_pinned || st.ui_state.bar_opacity > 0.05) {
                                if layout.top_bar_bounds.contains(px, py) {
                                    consumed_ui = true;
                                }
                            }

                            // 2D Front Faceplate rotary knobs & tactile buttons
                            if !consumed_ui {
                                if let Some(k_idx) = st.renderer.hit_test_faceplate_knob(
                                    st.surface_cfg.width,
                                    st.surface_cfg.height,
                                    px,
                                    py,
                                ) {
                                    consumed_ui = true;
                                    let now = Instant::now();
                                    let is_double = st.last_fp_knob_click.is_some_and(|(prev, pk)| {
                                        pk == k_idx && now.duration_since(prev).as_millis() < 300
                                    });
                                    st.last_fp_knob_click = Some((now, k_idx));
                                    if is_double {
                                        if st.renderer.is_active_se_9() {
                                            if k_idx == 0 {
                                                st.renderer.se_9_state.output_level_norm = 0.75;
                                            } else if k_idx == 1 {
                                                st.renderer.se_9_state.pink_noise_norm = 0.35;
                                            }
                                        } else if st.renderer.is_active_klark_dn60() {
                                            if k_idx == 0 {
                                                st.renderer.klark_dn60_state.ref_level_norm = 0.75;
                                                st.ui_state.trigger_status_flash(
                                                    "DN60 REF LEVEL 0.0 dBu",
                                                    0.8,
                                                );
                                            }
                                        } else if st.renderer.is_active_pioneer_p99rs() {
                                            if k_idx == 0 {
                                                st.renderer.pioneer_p99rs_state.set_vol_norm(50.0 / 62.0);
                                                st.ui_state.trigger_status_flash(
                                                    st.renderer.pioneer_p99rs_state.format_vol_readout(),
                                                    0.8,
                                                );
                                            } else if k_idx == 1 {
                                                st.renderer.pioneer_p99rs_state.xover_focus =
                                                    sonora_render::P99RsXoverFocus::All4Way;
                                                st.renderer.pioneer_p99rs_state.multi_norm = 0.50;
                                                st.ui_state.trigger_status_flash(
                                                    "MULTI: 4-WAY ALL",
                                                    0.8,
                                                );
                                            }
                                        } else if st.renderer.is_active_alpine_cda9887() {
                                            if k_idx == 0 {
                                                st.renderer.alpine_cda9887_state.set_vol_norm(24.0 / 35.0);
                                                st.ui_state.trigger_status_flash(
                                                    st.renderer.alpine_cda9887_state.format_vol_readout(),
                                                    0.8,
                                                );
                                            }
                                        } else if k_idx < 3 {
                                            let p = &PRESET_CATALOG[st.preset_index % PRESET_CATALOG.len()];
                                            if let Some(desc) = p.params.get(k_idx) {
                                                let def_n = desc.kind.to_normalized(desc.kind.default_value());
                                                let mut arr = st.current_window_custom_params();
                                                arr[k_idx] = def_n;
                                                st.apply_window_custom_params(arr, true);
                                            }
                                        } else {
                                            st.set_input_gain_db_live(0.0);
                                        }
                                        st.save_studio_visual_config();
                                    } else {
                                        let cur_v = if st.renderer.is_active_se_9() {
                                            if k_idx == 0 {
                                                st.renderer.se_9_state.output_level_norm
                                            } else {
                                                st.renderer.se_9_state.pink_noise_norm
                                            }
                                        } else if st.renderer.is_active_klark_dn60() {
                                            st.renderer.klark_dn60_state.ref_level_norm
                                        } else if st.renderer.is_active_pioneer_p99rs() {
                                            if k_idx == 0 {
                                                st.renderer.pioneer_p99rs_state.vol_norm
                                            } else {
                                                let focus = st.renderer.pioneer_p99rs_state.cycle_xover_focus();
                                                st.ui_state.trigger_status_flash(
                                                    format!("MULTI: {}", focus.label()),
                                                    0.8,
                                                );
                                                st.renderer.pioneer_p99rs_state.multi_norm
                                            }
                                        } else if st.renderer.is_active_alpine_cda9887() {
                                            st.renderer.alpine_cda9887_state.vol_norm
                                        } else if k_idx < 3 {
                                            st.current_window_custom_params()[k_idx]
                                        } else {
                                            db_to_gain_norm(st.ui_state.input_gain_db)
                                        };
                                        st.active_fp2d_knob = Some((k_idx, cur_v));
                                    }
                                } else if let Some((_b_idx, btn_cmd)) = st.renderer.hit_test_faceplate_button(
                                    st.surface_cfg.width,
                                    st.surface_cfg.height,
                                    px,
                                    py,
                                ) {
                                    consumed_ui = true;
                                    match btn_cmd {
                                        FaceplateButtonCommand::SwitchBareSpectrum => {
                                            st.toggle_presentation_mode();
                                        }
                                        FaceplateButtonCommand::ToggleDbfb => {
                                            st.apply_control(ControlAction::ToggleDbfb, 1.0);
                                        }
                                        FaceplateButtonCommand::ToggleBypass => {
                                            st.apply_control(ControlAction::ToggleBypass, 1.0);
                                        }
                                        FaceplateButtonCommand::FlatSourceDirect => {
                                            st.apply_control(ControlAction::EqFlat, 1.0);
                                            st.audio.trigger_panic_bypass();
                                            st.renderer.ta_e2000_state.air_hx_enabled = false;
                                            st.ui_state.dsp_bypass = true;
                                            st.ui_state.trigger_status_flash("SOURCE DIRECT", 0.9);
                                        }
                                        FaceplateButtonCommand::ResetParams => {
                                            st.reset_active_preset_params();
                                        }
                                        FaceplateButtonCommand::SelectVenue(v) => {
                                            let cmd = st.audio.dsp_command();
                                            if cmd.soundfield_venue() == v && !cmd.is_dsp_bypassed() {
                                                cmd.set_soundfield(sonora_core::SoundfieldVenue::Bypass.default_params());
                                                cmd.set_reverb_wet(0.0);
                                            } else {
                                                cmd.set_soundfield(v.default_params());
                                                cmd.set_reverb_wet(0.28);
                                                cmd.set_dsp_bypass(false);
                                            }
                                            st.ui_state.dsp_bypass = cmd.is_dsp_bypassed();
                                        }
                                        FaceplateButtonCommand::SelectSource(src) => {
                                            st.renderer.ta_e2000_state.select_source(src);
                                            let name = E2000_SOURCES.get(src as usize).copied().unwrap_or("INPUT");
                                            st.ui_state.trigger_status_flash(format!("INPUT: {name}"), 0.9);
                                        }
                                        FaceplateButtonCommand::ToggleAirHx => {
                                            let next = !st.renderer.ta_e2000_state.air_hx_enabled;
                                            st.renderer.ta_e2000_state.air_hx_enabled = next;
                                            let cmd = st.audio.dsp_command();
                                            cmd.apply_eq_command(sonora_audio::EqBandCommand::SetParametricBand {
                                                channel: EqChannel::StereoLinked,
                                                band: 4,
                                                freq_hz: 9500.0,
                                                gain_db: if next { 3.5 } else { 0.0 },
                                                q: 0.75,
                                                filter_type: sonora_core::BiquadFilterType::HighShelf,
                                            });
                                            st.ui_state.dsp_bypass = cmd.is_dsp_bypassed();
                                            st.ui_state.trigger_status_flash(
                                                if next { "AIR HX ON" } else { "AIR HX OFF" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::CycleVfdDimmer => {
                                            let idx = st.renderer.ta_e2000_state.cycle_dimmer();
                                            let pct = match idx {
                                                1 => "76%",
                                                2 => "54%",
                                                _ => "100%",
                                            };
                                            st.ui_state.trigger_status_flash(format!("VFD DIMMER {pct}"), 0.9);
                                        }
                                        FaceplateButtonCommand::N77PowerStatus => {
                                            st.ui_state.trigger_status_flash("TA-N77ES POWER ON", 0.9);
                                        }
                                        FaceplateButtonCommand::ToggleN77MeterLamp => {
                                            let next = !st.renderer.ta_n77_state.meter_lamp_on;
                                            st.renderer.ta_n77_state.meter_lamp_on = next;
                                            st.ui_state.trigger_status_flash(
                                                if next { "METER LAMP ON" } else { "METER LAMP OFF" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::CycleN77LampDim => {
                                            let idx = st.renderer.ta_n77_state.cycle_lamp_dim();
                                            let lbl = match idx {
                                                1 => "LAMP DIM: MID (68%)",
                                                2 => "LAMP DIM: NIGHT (40%)",
                                                _ => "LAMP DIM: FULL (100%)",
                                            };
                                            st.ui_state.trigger_status_flash(lbl, 0.9);
                                        }
                                        FaceplateButtonCommand::ToggleN77RangeX01 => {
                                            let next = !st.renderer.ta_n77_state.range_x01;
                                            st.renderer.ta_n77_state.range_x01 = next;
                                            st.ui_state.trigger_status_flash(
                                                if next { "RANGE ×0.1 (27W)" } else { "RANGE ×1 (270W)" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::ToggleN77PeakHold => {
                                            let next = !st.renderer.ta_n77_state.peak_hold_on;
                                            st.renderer.ta_n77_state.peak_hold_on = next;
                                            st.ui_state.trigger_status_flash(
                                                if next { "PEAK HOLD ON" } else { "PEAK HOLD OFF" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::Seq711PowerStatus => {
                                            st.ui_state.trigger_status_flash("SEQ-711 POWER ON", 0.9);
                                        }
                                        FaceplateButtonCommand::ToggleSeq711EqOn => {
                                            let next = !st.renderer.seq_711_state.eq_on;
                                            st.renderer.seq_711_state.eq_on = next;
                                            st.ui_state.trigger_status_flash(
                                                if next { "EQ OVERLAY ON" } else { "EQ OVERLAY OFF" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::SelectSeq711Line => {
                                            st.renderer.seq_711_state.tape_monitor = false;
                                            st.ui_state.trigger_status_flash("INPUT: LINE", 0.9);
                                        }
                                        FaceplateButtonCommand::ToggleSeq711Tape => {
                                            let next = !st.renderer.seq_711_state.tape_monitor;
                                            st.renderer.seq_711_state.tape_monitor = next;
                                            st.ui_state.trigger_status_flash(
                                                if next { "TAPE MONITOR ON" } else { "INPUT: LINE" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::CycleSeq711Dimmer => {
                                            let idx = st.renderer.seq_711_state.cycle_dimmer();
                                            let lbl = match idx {
                                                1 => "VFD DIMMER: MID (70%)",
                                                2 => "VFD DIMMER: NIGHT (44%)",
                                                _ => "VFD DIMMER: FULL (100%)",
                                            };
                                            st.ui_state.trigger_status_flash(lbl, 0.9);
                                        }
                                        FaceplateButtonCommand::Seq711CursorGainUp => {
                                            let db = st.renderer.seq_711_state.step_gain_db(2);
                                            let band = st.renderer.seq_711_state.selected_band as usize;
                                            let b_lbl = sonora_render::faceplates::sony_seq_711::SEQ711_BAND_LABELS
                                                .get(band)
                                                .copied()
                                                .unwrap_or("1k");
                                            st.ui_state.trigger_status_flash(format!("{b_lbl} Hz: {db:+} dB"), 0.9);
                                        }
                                        FaceplateButtonCommand::Seq711CursorGainDown => {
                                            let db = st.renderer.seq_711_state.step_gain_db(-2);
                                            let band = st.renderer.seq_711_state.selected_band as usize;
                                            let b_lbl = sonora_render::faceplates::sony_seq_711::SEQ711_BAND_LABELS
                                                .get(band)
                                                .copied()
                                                .unwrap_or("1k");
                                            st.ui_state.trigger_status_flash(format!("{b_lbl} Hz: {db:+} dB"), 0.9);
                                        }
                                        FaceplateButtonCommand::Seq711CursorBandPrev => {
                                            let band = st.renderer.seq_711_state.step_band_prev() as usize;
                                            let b_lbl = sonora_render::faceplates::sony_seq_711::SEQ711_BAND_LABELS
                                                .get(band)
                                                .copied()
                                                .unwrap_or("1k");
                                            st.ui_state.trigger_status_flash(format!("BAND: {b_lbl} Hz"), 0.9);
                                        }
                                        FaceplateButtonCommand::Seq711CursorBandNext => {
                                            let band = st.renderer.seq_711_state.step_band_next() as usize;
                                            let b_lbl = sonora_render::faceplates::sony_seq_711::SEQ711_BAND_LABELS
                                                .get(band)
                                                .copied()
                                                .unwrap_or("1k");
                                            st.ui_state.trigger_status_flash(format!("BAND: {b_lbl} Hz"), 0.9);
                                        }
                                        FaceplateButtonCommand::SelectSeq711Memory(slot) => {
                                            let m = st.renderer.seq_711_state.select_memory(slot);
                                            st.ui_state.trigger_status_flash(format!("MEMORY M{}", m + 1), 0.9);
                                        }
                                        FaceplateButtonCommand::ToggleSeq711Character => {
                                            let next = !st.renderer.seq_711_state.peak_hold_on;
                                            st.renderer.seq_711_state.peak_hold_on = next;
                                            st.ui_state.trigger_status_flash(
                                                if next { "PEAK HOLD ON" } else { "PEAK HOLD OFF" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::FlatSeq711Curve => {
                                            st.renderer.seq_711_state.flatten_active_curve();
                                            let m = st.renderer.seq_711_state.active_memory;
                                            st.ui_state.trigger_status_flash(format!("M{} FLAT (0 dB)", m + 1), 0.9);
                                        }
                                        FaceplateButtonCommand::CycleSeq711Display => {
                                            let mode = st.renderer.seq_711_state.cycle_display_mode();
                                            st.ui_state.trigger_status_flash(
                                                format!("DISPLAY: {}", mode.short_label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::Sh8066PowerStatus => {
                                            st.ui_state.trigger_status_flash("SH-8066 POWER ON", 0.9);
                                        }
                                        FaceplateButtonCommand::SelectSh8066Channel(ch) => {
                                            let mode = sonora_render::Sh8066ChannelMode::from_u8(ch);
                                            st.renderer.sh_8066_state.select_channel(mode);
                                            st.ui_state.trigger_status_flash(
                                                format!("CHANNEL: {}", mode.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::SelectSh8066SpectrumMode => {
                                            let cur = st.renderer.sh_8066_state.display_mode;
                                            let next = if cur == sonora_render::Sh8066DisplayMode::SpectrumPlusEq {
                                                sonora_render::Sh8066DisplayMode::SpectrumOnly
                                            } else {
                                                sonora_render::Sh8066DisplayMode::SpectrumPlusEq
                                            };
                                            st.renderer.sh_8066_state.display_mode = next;
                                            st.ui_state.trigger_status_flash(
                                                format!("MODE: {}", next.short_label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::SelectSh8066EqLevelMode => {
                                            st.renderer.sh_8066_state.display_mode =
                                                sonora_render::Sh8066DisplayMode::EqLevelOnly;
                                            st.ui_state.trigger_status_flash("MODE: EQ LEVEL", 0.9);
                                        }
                                        FaceplateButtonCommand::ToggleSh8066EqOn => {
                                            let next = !st.renderer.sh_8066_state.eq_on;
                                            st.renderer.sh_8066_state.eq_on = next;
                                            st.ui_state.trigger_status_flash(
                                                if next { "EQ OVERLAY ON" } else { "EQ OVERLAY OFF" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::ToggleSh8066Lock => {
                                            let next = !st.renderer.sh_8066_state.locked;
                                            st.renderer.sh_8066_state.locked = next;
                                            st.dragging_sh8066_touch = false;
                                            st.ui_state.trigger_status_flash(
                                                if next { "DIRECT TOUCH LOCKED" } else { "DIRECT TOUCH UNLOCKED" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::SelectSh8066Memory(slot) => {
                                            let m = st.renderer.sh_8066_state.select_memory(slot);
                                            let kind = if m < 3 { "PRESET" } else { "USER" };
                                            st.ui_state.trigger_status_flash(
                                                format!("MEMORY {} ({kind})", m + 1),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::FlatSh8066Curve => {
                                            if st.renderer.sh_8066_state.flatten_active_curve() {
                                                let m = st.renderer.sh_8066_state.active_memory + 1;
                                                st.ui_state.trigger_status_flash(
                                                    format!("M{m} FLAT (0 dB)"),
                                                    0.9,
                                                );
                                            } else {
                                                st.ui_state.trigger_status_flash(
                                                    "DIRECT TOUCH LOCKED",
                                                    0.9,
                                                );
                                            }
                                        }
                                        FaceplateButtonCommand::Se9PowerStatus => {
                                            st.ui_state.trigger_status_flash("SE-9 POWER ON", 0.9);
                                        }
                                        FaceplateButtonCommand::SelectSe9Memory(slot) => {
                                            let m = st.renderer.se_9_state.select_memory(slot);
                                            st.ui_state.trigger_status_flash(
                                                format!("MEMORY {} (SERVO GLIDE)", m + 1),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::FlatSe9Curve => {
                                            st.renderer.se_9_state.trigger_flat();
                                            st.ui_state.trigger_status_flash("FLAT 0 dB (SERVO GLIDE)", 0.9);
                                        }
                                        FaceplateButtonCommand::ToggleSe9DisplayLeft => {
                                            let mode = st.renderer.se_9_state.toggle_display_left();
                                            st.ui_state.trigger_status_flash(
                                                format!("DISPLAY: {}", mode.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::ToggleSe9DisplayRight => {
                                            let mode = st.renderer.se_9_state.toggle_display_right();
                                            st.ui_state.trigger_status_flash(
                                                format!("DISPLAY: {}", mode.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::SetSe9EqOn(on) => {
                                            st.renderer.se_9_state.eq_on = on;
                                            st.ui_state.trigger_status_flash(
                                                if on { "EQUALIZER ON" } else { "EQUALIZER DEFEAT" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::SelectSe9Monitor(src) => {
                                            let mon = sonora_render::Se9MonitorSource::from_u8(src);
                                            st.renderer.se_9_state.monitor_source = mon;
                                            st.ui_state.trigger_status_flash(
                                                format!("MONITOR: {}", mon.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::Dn60PowerStatus => {
                                            st.ui_state.trigger_status_flash("DN60 POWER ON", 0.9);
                                        }
                                        FaceplateButtonCommand::ToggleDn60InputMic => {
                                            let m = st.renderer.klark_dn60_state.toggle_input_mode();
                                            st.ui_state.trigger_status_flash(
                                                format!("INPUT: {}", m.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::ToggleDn60AWeight => {
                                            let on = st.renderer.klark_dn60_state.toggle_a_weighting();
                                            st.ui_state.trigger_status_flash(
                                                if on { "WEIGHTING: A-WTG" } else { "WEIGHTING: FLAT" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::ToggleDn60Resln => {
                                            let two_db = st.renderer.klark_dn60_state.toggle_resln();
                                            st.ui_state.trigger_status_flash(
                                                if two_db { "RESLN: 2 dB/DIV" } else { "RESLN: 1 dB/DIV" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::CycleDn60Resp => {
                                            let r = st.renderer.klark_dn60_state.cycle_resp();
                                            st.ui_state.trigger_status_flash(
                                                format!("RESPONSE: {}", r.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::ToggleDn60DetectorPeak => {
                                            let d = st.renderer.klark_dn60_state.toggle_detector();
                                            st.ui_state.trigger_status_flash(
                                                format!("DETECTOR: {}", d.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::ToggleDn60MaxHold => {
                                            let on = st.renderer.klark_dn60_state.toggle_max_hold();
                                            st.ui_state.trigger_status_flash(
                                                if on { "MAX HOLD ON" } else { "MAX HOLD OFF" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::ClearDn60Peaks => {
                                            st.renderer.klark_dn60_state.trigger_clear_peaks();
                                            st.ui_state.trigger_status_flash("PEAKS CLEARED", 0.9);
                                        }
                                        FaceplateButtonCommand::SelectDn60Memory(slot) => {
                                            let live_31 = st
                                                .renderer
                                                .active_controller
                                                .as_ref()
                                                .and_then(|c| c.dn60_live_levels())
                                                .unwrap_or([0.0; 31]);
                                            let outcome = st
                                                .renderer
                                                .klark_dn60_state
                                                .press_memory_slot(slot, &live_31);
                                            let msg = match outcome {
                                                sonora_render::Dn60MemoryOutcome::Stored(m) => {
                                                    format!("STORED MEM {}", m + 1)
                                                }
                                                sonora_render::Dn60MemoryOutcome::Recalled(m) => {
                                                    format!("OVERLAY MEM {}", m + 1)
                                                }
                                                sonora_render::Dn60MemoryOutcome::Cleared(m) => {
                                                    format!("MEM {} OFF", m + 1)
                                                }
                                            };
                                            st.ui_state.trigger_status_flash(msg, 0.9);
                                        }
                                        FaceplateButtonCommand::ToggleDn60Store => {
                                            let armed = st.renderer.klark_dn60_state.toggle_store_armed();
                                            st.ui_state.trigger_status_flash(
                                                if armed {
                                                    "STORE ARMED — PRESS MEM 1..3"
                                                } else {
                                                    "STORE CANCELLED"
                                                },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::CycleDn60Intensity => {
                                            st.renderer.klark_dn60_state.cycle_intensity();
                                            let pct = st.renderer.klark_dn60_state.intensity_percent();
                                            st.ui_state.trigger_status_flash(
                                                format!("LED INTENSITY {pct}%"),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::CycleP99RsSource => {
                                            let src = st.renderer.pioneer_p99rs_state.cycle_source();
                                            st.ui_state.trigger_status_flash(
                                                format!("SOURCE: {}", src.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::CycleP99RsDispMode => {
                                            let m = st.renderer.pioneer_p99rs_state.cycle_disp_mode();
                                            let idx = m.as_u8() as usize;
                                            let p = &PRESET_CATALOG[st.preset_index % PRESET_CATALOG.len()];
                                            if let Some(slot) = st
                                                .active_param_values
                                                .iter_mut()
                                                .find(|(k, _)| *k == "p99rs_oel_mode")
                                            {
                                                slot.1 = sonora_core::PresetParamValue::Choice(idx);
                                            }
                                            st.ui_state.tuning_params =
                                                format_window_params(p, &st.active_param_values);
                                            st.ui_state.trigger_status_flash(
                                                format!("OEL: {}", m.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::CycleP99RsDimmer => {
                                            let d = st.renderer.pioneer_p99rs_state.cycle_dimmer();
                                            st.ui_state.trigger_status_flash(
                                                format!("DIMMER: {}", d.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::ToggleP99RsXover => {
                                            let on = st.renderer.pioneer_p99rs_state.toggle_xover();
                                            let idx = usize::from(on);
                                            let p = &PRESET_CATALOG[st.preset_index % PRESET_CATALOG.len()];
                                            if let Some(slot) = st
                                                .active_param_values
                                                .iter_mut()
                                                .find(|(k, _)| *k == "p99rs_xover")
                                            {
                                                slot.1 = sonora_core::PresetParamValue::Choice(idx);
                                            }
                                            st.ui_state.tuning_params =
                                                format_window_params(p, &st.active_param_values);
                                            st.ui_state.trigger_status_flash(
                                                if on { "4-WAY X-OVER ON" } else { "4-WAY X-OVER OFF" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::ToggleP99RsAutoTa => {
                                            let on = st.renderer.pioneer_p99rs_state.toggle_auto_ta();
                                            st.ui_state.trigger_status_flash(
                                                if on { "AUTO TA ON" } else { "AUTO TA OFF" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::PressP99RsBandEsc => {
                                            st.renderer.pioneer_p99rs_state.press_band_esc();
                                            let p = &PRESET_CATALOG[st.preset_index % PRESET_CATALOG.len()];
                                            if let Some(slot) = st
                                                .active_param_values
                                                .iter_mut()
                                                .find(|(k, _)| *k == "p99rs_oel_mode")
                                            {
                                                slot.1 = sonora_core::PresetParamValue::Choice(0);
                                            }
                                            st.ui_state.tuning_params =
                                                format_window_params(p, &st.active_param_values);
                                            st.ui_state.trigger_status_flash("BAND / ESC: 31-BAND RTA", 0.9);
                                        }
                                        FaceplateButtonCommand::PressP99RsEject => {
                                            st.ui_state.trigger_status_flash(
                                                "EJECT — NO DISC (LPCM REFERENCE)",
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::CycleCda9887Source => {
                                            let src = st.renderer.alpine_cda9887_state.cycle_source();
                                            st.ui_state.trigger_status_flash(
                                                format!("SOURCE: {}", src.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::PressCda9887Band => {
                                            st.renderer.alpine_cda9887_state.press_band();
                                            let p = &PRESET_CATALOG[st.preset_index % PRESET_CATALOG.len()];
                                            if let Some(slot) = st
                                                .active_param_values
                                                .iter_mut()
                                                .find(|(k, _)| *k == "cda9887_view")
                                            {
                                                slot.1 = sonora_core::PresetParamValue::Choice(0);
                                            }
                                            st.ui_state.tuning_params =
                                                format_window_params(p, &st.active_param_values);
                                            st.ui_state.trigger_status_flash(
                                                "BAND: 24-BAND RTA + CABIN",
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::ToggleCda9887Imprint => {
                                            let on = st.renderer.alpine_cda9887_state.toggle_imprint();
                                            st.ui_state.trigger_status_flash(
                                                if on { "IMPRINT MultEQ ON" } else { "IMPRINT MultEQ OFF" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::CycleCda9887Illum => {
                                            let pal = st.renderer.alpine_cda9887_state.cycle_illum();
                                            let idx = pal.as_u8() as usize;
                                            let p = &PRESET_CATALOG[st.preset_index % PRESET_CATALOG.len()];
                                            if let Some(slot) = st
                                                .active_param_values
                                                .iter_mut()
                                                .find(|(k, _)| *k == "cda9887_illum")
                                            {
                                                slot.1 = sonora_core::PresetParamValue::Choice(idx);
                                            }
                                            st.ui_state.tuning_params =
                                                format_window_params(p, &st.active_param_values);
                                            st.ui_state.trigger_status_flash(
                                                format!("ILLUM: {}", pal.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::SelectCda9887Preset(pi) => {
                                            let sel = st.renderer.alpine_cda9887_state.select_preset(pi);
                                            let name = sonora_render::faceplates::alpine_cda_9887::CDA9887_PRESET_NAMES
                                                [sel.min(5) as usize];
                                            st.ui_state.trigger_status_flash(
                                                format!("PEQ {}: {} (VISUAL CURVE)", sel + 1, name),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::CycleCda9887View => {
                                            let vm = st.renderer.alpine_cda9887_state.cycle_view();
                                            let idx = vm.as_u8() as usize;
                                            let p = &PRESET_CATALOG[st.preset_index % PRESET_CATALOG.len()];
                                            if let Some(slot) = st
                                                .active_param_values
                                                .iter_mut()
                                                .find(|(k, _)| *k == "cda9887_view")
                                            {
                                                slot.1 = sonora_core::PresetParamValue::Choice(idx);
                                            }
                                            st.ui_state.tuning_params =
                                                format_window_params(p, &st.active_param_values);
                                            st.ui_state.trigger_status_flash(
                                                format!("BIOLITE: {}", vm.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::ToggleCda9887Mx => {
                                            let on = st.renderer.alpine_cda9887_state.toggle_mx_pro();
                                            st.ui_state.trigger_status_flash(
                                                if on { "MX PRO ON" } else { "MX PRO OFF" },
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::CycleCda9887Dimmer => {
                                            let d = st.renderer.alpine_cda9887_state.cycle_dimmer();
                                            st.ui_state.trigger_status_flash(
                                                format!("DIMMER: {}", d.label()),
                                                0.9,
                                            );
                                        }
                                        FaceplateButtonCommand::PressCda9887Eject => {
                                            st.ui_state.trigger_status_flash(
                                                "EJECT — NO DISC (24-BIT DAC DRY)",
                                                0.9,
                                            );
                                        }
                                    }
                                } else if let Some((f_idx, db)) = st.renderer.hit_test_faceplate_fader(
                                    st.surface_cfg.width,
                                    st.surface_cfg.height,
                                    px,
                                    py,
                                    None,
                                ) {
                                    consumed_ui = true;
                                    st.dragging_se9_fader = Some(f_idx);
                                    st.renderer.se_9_state.set_fader_manual_db(f_idx, db);
                                    let ch_lbl = if f_idx < 8 { "L" } else { "R" };
                                    let b_lbl = sonora_render::faceplates::sansui_se_9::SE9_BAND_LABELS
                                        .get(f_idx % 8)
                                        .copied()
                                        .unwrap_or("1k");
                                    st.ui_state.trigger_status_flash(
                                        format!("SE-9 {ch_lbl} {b_lbl}Hz {db:+.1}dB"),
                                        0.8,
                                    );
                                } else if let Some((band, db)) = st.renderer.hit_test_faceplate_touch_eq(
                                    st.surface_cfg.width,
                                    st.surface_cfg.height,
                                    px,
                                    py,
                                    false,
                                ) {
                                    consumed_ui = true;
                                    if st.renderer.sh_8066_state.locked {
                                        st.ui_state.trigger_status_flash("DIRECT TOUCH LOCKED", 0.9);
                                    } else {
                                        st.dragging_sh8066_touch = true;
                                        st.renderer.sh_8066_state.last_touch_band = None;
                                        if st.renderer.sh_8066_state.apply_touch_stroke(band, db) {
                                            let b_lbl = sonora_render::faceplates::technics_sh_8066::SH8066_BAND_LABELS
                                                .get(band)
                                                .copied()
                                                .unwrap_or("1k");
                                            let ch_lbl = st.renderer.sh_8066_state.channel_mode.label();
                                            let mem = st.renderer.sh_8066_state.active_memory + 1;
                                            st.ui_state.trigger_status_flash(
                                                format!("TOUCH M{mem} {ch_lbl} {b_lbl}Hz {db:+}dB"),
                                                0.8,
                                            );
                                        }
                                    }
                                }
                            }

                            // Legacy 3D Stage Picking (only active when a 3D scene is explicitly loaded)
                            if !consumed_ui && st.renderer.active_scene.is_some() {
                                let explode_t = st.renderer.explode_t();
                                let hit = st.renderer.active_scene.as_ref().and_then(|scene| {
                                    let ctrl_off = scene.explode_axis * (scene.tier_offsets_m[2] * explode_t);
                                    ray_intersect_controls_offset(
                                        &scene.controls,
                                        st.cursor_pos,
                                        (st.surface_cfg.width as f32, st.surface_cfg.height as f32),
                                        &st.camera,
                                        ctrl_off,
                                    )
                                });
                                let now = Instant::now();
                                let hit_idx = hit.map(|h| h.control_index);
                                let is_double = st.last_click.is_some_and(|(prev, prev_idx)| {
                                    now.duration_since(prev).as_millis() < 300 && prev_idx == hit_idx
                                });
                                st.last_click = Some((now, hit_idx));

                                if let Some(hit) = hit {
                                    let (ctrl_name, val) = {
                                        let c = &st.renderer.active_scene.as_ref().unwrap().controls[hit.control_index];
                                        (c.name.clone(), c.normalized_value)
                                    };
                                    if is_double {
                                        let target = control_default_norm(&ctrl_name, hit.action);
                                        st.active_spring_reset = Some(ControlSpringReset::new(
                                            hit.control_index,
                                            hit.action,
                                            val,
                                            target,
                                        ));
                                        st.ui_state.control_hovered_or_dragged = true;
                                        st.update_callout_for_control(hit.control_index, val, true);
                                    } else {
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
                                                let mut next_norm = 1.0_f32;
                                                if let Some(scene) = st.renderer.active_scene.as_mut() {
                                                    let is_momentary = scene
                                                        .kinematics
                                                        .iter()
                                                        .find(|k| k.control_index == hit.control_index)
                                                        .is_some_and(|k| k.kind == ControlKinematicsKind::PushButton);
                                                    if is_momentary {
                                                        st.pressed_button_idx = Some(hit.control_index);
                                                        next_norm = 1.0;
                                                    } else {
                                                        next_norm = if val > 0.5 { 0.0 } else { 1.0 };
                                                    }
                                                    scene.set_control_target(hit.control_index, next_norm, true);
                                                }
                                                st.apply_control(hit.action, next_norm);
                                                st.update_callout_for_control(hit.control_index, next_norm, true);
                                            }
                                            _ => {
                                                st.active_control = Some((hit.control_index, hit.action, val));
                                                st.ui_state.control_hovered_or_dragged = true;
                                                st.update_callout_for_control(hit.control_index, val, true);
                                            }
                                        }
                                    }
                                } else if is_double {
                                    st.camera.reset_to_tripod();
                                }
                            }
                        } else {
                            if st.dragging_gain || st.active_fp2d_knob.is_some() {
                                st.save_studio_visual_config();
                            }
                            st.dvr_dragging = false;
                            st.dragging_gain = false;
                            st.active_fp2d_knob = None;
                            st.dragging_sh8066_touch = false;
                            st.renderer.sh_8066_state.last_touch_band = None;
                            st.dragging_se9_fader = None;
                            st.active_param_slider = None;
                            st.active_eq_band_drag = None;
                            if let Some(btn_idx) = st.pressed_button_idx.take() {
                                if let Some(scene) = st.renderer.active_scene.as_mut() {
                                    scene.set_control_target(btn_idx, 0.0, false);
                                }
                            }
                            if st.active_control.take().is_some() && st.hovered_control_idx.is_none() {
                                st.ui_state.control_hovered_or_dragged = false;
                                if let Some(ref mut co) = st.ui_state.callout {
                                    co.engaged = false;
                                }
                            }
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
                if st.ui_state.audio_menu_open {
                    let vis = audio_dropdown_visible_rows(st.ui_state.audio_sources.len());
                    let max_scroll = st.ui_state.audio_sources.len().saturating_sub(vis);
                    if lines > 0.0 {
                        st.ui_state.audio_menu_scroll = st.ui_state.audio_menu_scroll.saturating_sub(1);
                    } else if lines < 0.0 {
                        st.ui_state.audio_menu_scroll = (st.ui_state.audio_menu_scroll + 1).min(max_scroll);
                    }
                } else if st.ui_state.is_vault_open() {
                    let step = if lines > 0.0 { -3 } else { 3 };
                    st.ui_state.vault_move_selection(step);
                } else {
                    st.camera.zoom_wheel(lines);
                }
                st.ui_state.notify_pointer_activity();
            }
            WindowEvent::KeyboardInput { event, .. } if event.state == ElementState::Pressed => {
                st.ui_state.notify_pointer_activity();
                let shift = st.modifiers.shift_key();
                let ctrl = st.modifiers.control_key();
                let alt = st.modifiers.alt_key();
                let meta = st.modifiers.super_key();

                if let PhysicalKey::Code(code) = event.physical_key {
                    // F12 chrome-free Gallery Frame Capture fires everywhere (even inside Vault/drawer)
                    if code == KeyCode::F12 {
                        st.trigger_f12_capture();
                        return;
                    }
                    // Global panic bypass fires everywhere, even inside the Vault search field
                    if shift && !ctrl && !alt && !meta && code == KeyCode::KeyB {
                        let _ = sonora_core::GlobalShortcutRouter::classify(CoreKeyEvent::shift_b());
                        st.audio.trigger_panic_bypass();
                        st.ui_state.dsp_bypass = true;
                        return;
                    }
                    // Ctrl+1..8 saves Studio Scene Slot; Alt+1..8 recalls (visual-only, zero audio change)
                    let digit_slot = match code {
                        KeyCode::Digit1 => Some(0),
                        KeyCode::Digit2 => Some(1),
                        KeyCode::Digit3 => Some(2),
                        KeyCode::Digit4 => Some(3),
                        KeyCode::Digit5 => Some(4),
                        KeyCode::Digit6 => Some(5),
                        KeyCode::Digit7 => Some(6),
                        KeyCode::Digit8 => Some(7),
                        _ => None,
                    };
                    if let Some(slot_idx) = digit_slot {
                        if ctrl && !alt && !shift && !meta {
                            st.save_window_scene_slot(slot_idx);
                            return;
                        } else if alt && !ctrl && !shift && !meta {
                            st.recall_window_scene_slot(slot_idx);
                            return;
                        }
                    }
                    // Ctrl+K toggles Preset Vault everywhere
                    if ctrl && code == KeyCode::KeyK {
                        if st.ui_state.is_vault_open() {
                            st.ui_state.vault_open = false;
                            st.ui_state.atlas_open = false;
                        } else {
                            st.ui_state.open_vault();
                        }
                        st.sync_drawer_camera_dolly();
                        return;
                    }

                    // Ctrl+R cycles Ghost Reference DNA globally (without altering audio DSP)
                    if ctrl && !shift && !alt && !meta && code == KeyCode::KeyR {
                        let _ = sonora_core::GlobalShortcutRouter::classify(CoreKeyEvent::ctrl_r());
                        st.ghost_ref.cycle_mode(Some(st.dvr.active_snapshot()));
                        st.ui_state.ghost_ref = st.ghost_ref.evaluate(st.dvr.active_snapshot());
                        return;
                    }

                    if st.ui_state.is_vault_open() {
                        // Ctrl+F / Alt+F / Shift+F toggles favorite on highlighted Vault row
                        // (keeping unmodified lowercase 'f' free for fuzzy typing e.g. "fluid")
                        if code == KeyCode::KeyF && (ctrl || alt || shift) && !meta {
                            if let Some(cat_idx) = st.ui_state.vault_confirm_preset_index() {
                                let pid = PRESET_CATALOG[cat_idx].id;
                                st.toggle_favorite_by_id(pid);
                            }
                            return;
                        }
                        match code {
                            KeyCode::Escape => {
                                st.ui_state.close_all_drawers();
                                st.sync_drawer_camera_dolly();
                            }
                            KeyCode::ArrowDown => st.ui_state.vault_move_selection(1),
                            KeyCode::ArrowUp => st.ui_state.vault_move_selection(-1),
                            KeyCode::Tab => {
                                st.ui_state.vault_filter = st.ui_state.vault_filter.cycle_next();
                                st.ui_state.vault_selected_row = 0;
                                st.ui_state.vault_scroll_offset = 0;
                            }
                            KeyCode::Enter => {
                                if let Some(idx) = st.ui_state.vault_confirm_preset_index() {
                                    st.switch_preset(idx);
                                }
                                st.ui_state.vault_open = false;
                                st.ui_state.atlas_open = false;
                                st.sync_drawer_camera_dolly();
                            }
                            KeyCode::Backspace => st.ui_state.vault_backspace(),
                            _ => {
                                if !ctrl && !alt && !meta {
                                    if let Some(txt) = event.text.as_deref() {
                                        for ch in txt.chars() {
                                            if ch.is_ascii_graphic() || ch == ' ' {
                                                st.ui_state.vault_push_char(ch);
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        return;
                    }

                    if shift && !ctrl && !alt && !meta && code == KeyCode::KeyL {
                        let _ = sonora_core::GlobalShortcutRouter::classify(CoreKeyEvent::shift_l());
                        let next = st.renderer.cycle_studio_plinth();
                        st.ui_state.studio_plinth = next;
                        st.save_studio_visual_config();
                        st.window.set_title(&format!(
                            "Sonora Native — Mastering DSP & 3D Studio [{}]",
                            next.label()
                        ));
                    } else if shift && !ctrl && !alt && !meta && code == KeyCode::KeyR {
                        let _ = sonora_core::GlobalShortcutRouter::classify(CoreKeyEvent::shift_r());
                        let _ = st.ghost_ref.capture_rolling_or_snapshot(st.dvr.active_snapshot());
                        st.ui_state.ghost_ref = st.ghost_ref.evaluate(st.dvr.active_snapshot());
                    } else if shift && !ctrl && !alt && !meta && code == KeyCode::KeyA {
                        let next = !st.ui_state.tuning_open;
                        st.ui_state.tuning_open = next;
                        if next {
                            st.ui_state.dsp_drawer_open = false;
                            st.ui_state.vault_open = false;
                            st.ui_state.atlas_open = false;
                        }
                        st.sync_drawer_camera_dolly();
                    } else if shift && !ctrl && !alt && !meta && code == KeyCode::KeyE {
                        st.ui_state.eq_overlay = st.ui_state.eq_overlay.cycle_next();
                    } else if !ctrl && !alt && !meta && code == KeyCode::ArrowLeft {
                        let step = if shift { -60 } else { -1 };
                        st.dvr.step_chronological(step);
                    } else if !ctrl && !alt && !meta && code == KeyCode::ArrowRight {
                        let step = if shift { 60 } else { 1 };
                        st.dvr.step_chronological(step);
                    } else {
                        match code {
                            KeyCode::Tab if !ctrl && !alt && !meta && !shift => {
                                st.ui_state.top_bar_pinned = !st.ui_state.top_bar_pinned;
                                st.ui_state.bar_opacity = 1.0;
                                st.ui_state.pointer_idle_sec = 0.0;
                                st.ui_state.trigger_status_flash(
                                    if st.ui_state.top_bar_pinned {
                                        "DOCK PINNED"
                                    } else {
                                        "DOCK AUTO"
                                    },
                                    0.9,
                                );
                                st.save_studio_visual_config();
                            }
                            KeyCode::Space if !ctrl && !alt && !meta => st.dvr.toggle_freeze(),
                            KeyCode::Home if !ctrl && !alt && !meta => st.dvr.resume_live(),
                            KeyCode::KeyF if !ctrl && !alt && !meta && !shift => {
                                let pid = PRESET_CATALOG[st.preset_index % PRESET_CATALOG.len()].id;
                                st.toggle_favorite_by_id(pid);
                            }
                            KeyCode::KeyB if !ctrl && !alt && !meta && !shift => {
                                st.toggle_presentation_mode();
                            }
                            KeyCode::KeyP if !ctrl && !alt && !meta && !shift => {
                                st.ui_state.open_vault();
                                st.sync_drawer_camera_dolly();
                            }
                            KeyCode::KeyX if !ctrl && !alt && !meta => {
                                let _ = st.renderer.toggle_exploded();
                            }
                            KeyCode::Slash => {
                                st.ui_state.open_vault();
                                st.sync_drawer_camera_dolly();
                            }
                            KeyCode::Escape => {
                                if st.ui_state.has_open_drawer() {
                                    st.ui_state.close_all_drawers();
                                    st.sync_drawer_camera_dolly();
                                } else if !st.dvr.is_live() {
                                    st.dvr.resume_live();
                                }
                            }
                            KeyCode::KeyR => st.camera.reset_to_tripod(),
                            KeyCode::KeyV => {
                                st.ui_state.open_vault();
                                st.sync_drawer_camera_dolly();
                            }
                            KeyCode::KeyE => {
                                let next = !st.ui_state.dsp_drawer_open;
                                st.ui_state.dsp_drawer_open = next;
                                if next {
                                    st.ui_state.tuning_open = false;
                                }
                                st.sync_drawer_camera_dolly();
                            }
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
                let raw_snap = st.audio.read_snapshot().clone();
                if st.dvr.is_live() {
                    st.ghost_ref.ingest_live_snapshot(&raw_snap);
                }
                let active_snap = st.dvr.ingest_frame(&raw_snap).clone();
                let audio_active = active_snap.momentary_lufs > -58.0
                    || active_snap.bands_64_mid.iter().any(|&v| v > 0.01);
                st.camera.set_explode_t(st.renderer.explode_t());
                st.camera.tick_with_audio(dt, audio_active);

                // Step smooth double-click control spring reset
                if let Some(mut reset) = st.active_spring_reset.take() {
                    let (v, done) = reset.step(dt);
                    if let Some(scene) = st.renderer.active_scene.as_mut() {
                        scene.set_control_target(reset.control_index, v, !done);
                    }
                    st.apply_control(reset.action, v);
                    st.update_callout_for_control(reset.control_index, v, !done);
                    if !done {
                        st.active_spring_reset = Some(reset);
                    } else if st.hovered_control_idx.is_none() && st.active_control.is_none() {
                        st.ui_state.control_hovered_or_dragged = false;
                    }
                }

                // Re-project active/fading 3D callout anchor so it stays locked across dolly & X-explode
                let explode_t = st.renderer.explode_t();
                if let Some(ref co_name) = st.ui_state.callout.as_ref().map(|c| c.control_name.clone()) {
                    let anchor_upd = st.renderer.active_scene.as_ref().and_then(|scene| {
                        let ctrl_off = scene.explode_axis * (scene.tier_offsets_m[2] * explode_t);
                        scene.controls.iter().find(|c| c.name == *co_name).and_then(|ctrl| {
                            project_control_anchor_offset(
                                ctrl,
                                &st.camera,
                                st.surface_cfg.width as f32,
                                st.surface_cfg.height as f32,
                                ctrl_off,
                            )
                        })
                    });
                    if let (Some(co), Some((cx, cy, kr, s12))) = (st.ui_state.callout.as_mut(), anchor_upd) {
                        co.anchor_px = (cx, cy);
                        co.knob_radius_px = kr;
                        co.step_12mm_px = s12;
                    }
                }

                st.ui_state.explode_t = explode_t;
                st.ui_state.watchmaker_tiers = if explode_t > 0.35 {
                    st.renderer.active_scene.as_ref().and_then(|scene| {
                        project_watchmaker_tier_anchors(
                            scene,
                            &st.camera,
                            st.surface_cfg.width as f32,
                            st.surface_cfg.height as f32,
                            explode_t,
                        )
                        .map(|arr| {
                            arr.map(|(tier_label, detail_text, anchor_px)| WatchmakerTierCallout {
                                tier_label,
                                detail_text,
                                anchor_px,
                            })
                        })
                    })
                } else {
                    None
                };
                st.ui_state.dvr = st.dvr.timeline_view(st.ui_state.dvr.hover_datum_zone);
                st.ui_state.ghost_ref = st.ghost_ref.evaluate(&active_snap);
                st.renderer.sync_ghost_reference(&st.ui_state.ghost_ref);

                st.ui_state.tick_ui(dt);

                // Sync live Windows WASAPI / input capture telemetry and dropdown list
                if let Some(tel) = st.audio.capture_telemetry() {
                    st.ui_state.audio_stream_active = tel.stream_active && !tel.callback_stalled;
                    st.ui_state.audio_device_label = tel.active_source.short_label();
                    let active_idx = tel
                        .available_sources
                        .iter()
                        .position(|s| *s == tel.active_source)
                        .unwrap_or(0);
                    st.ui_state.audio_active_source_idx = active_idx;
                    if tel.available_sources != st.cached_capture_sources {
                        st.ui_state.audio_sources =
                            tel.available_sources.iter().map(|s| s.display_label()).collect();
                        st.cached_capture_sources = tel.available_sources;
                    }
                }
                let live_dbfs = raw_snap.true_peak_dbfs.clamp(-120.0, 12.0);
                let live_level_01 = if live_dbfs <= -72.0 {
                    0.0
                } else {
                    ((live_dbfs + 60.0) / 60.0).clamp(0.0, 1.0)
                };
                let peak_l = raw_snap
                    .waveform_512_l
                    .iter()
                    .fold(0.0_f32, |acc, &v| acc.max(v.abs()));
                let peak_r = raw_snap
                    .waveform_512_r
                    .iter()
                    .fold(0.0_f32, |acc, &v| acc.max(v.abs()));
                st.ui_state.audio_live_dbfs_l = if peak_l < 1.0e-5 && live_dbfs <= -90.0 {
                    -120.0
                } else {
                    (20.0 * peak_l.max(1.0e-6).log10()).clamp(-120.0, 12.0)
                };
                st.ui_state.audio_live_dbfs_r = if peak_r < 1.0e-5 && live_dbfs <= -90.0 {
                    -120.0
                } else {
                    (20.0 * peak_r.max(1.0e-6).log10()).clamp(-120.0, 12.0)
                };
                st.ui_state.audio_live_dbfs = live_dbfs;
                st.ui_state.audio_live_level_01 = live_level_01;

                st.renderer.top_bar_inset_px =
                    if st.ui_state.presentation_mode == PresentationMode::FrontFaceplate2D
                        && st.ui_state.has_bespoke_faceplate
                    {
                        let op = if st.ui_state.top_bar_pinned {
                            1.0
                        } else {
                            st.ui_state.bar_opacity
                        };
                        dock_faceplate_offset_px(st.ui_state.eff_dpi(), op)
                    } else {
                        0.0
                    };
                st.renderer.custom_param_norms = st.current_window_custom_params();
                st.renderer.input_gain_norm = db_to_gain_norm(st.ui_state.input_gain_db);
                st.renderer.presentation_mode = st.ui_state.presentation_mode;

                let dsp_state = st.audio.dsp_command().snapshot_state();
                st.renderer.sync_dsp_state(&dsp_state);
                st.ui_state.dsp_bypass = dsp_state.dsp_bypass;
                st.ui_state.dsp_venue = dsp_state.soundfield.venue;
                st.ui_state.dsp_dbfb_enabled = dsp_state.dbfb_enabled;
                st.ui_state.dsp_graphic_eq_db = dsp_state.graphic_eq_db;
                st.ui_state.studio_plinth = st.renderer.studio_plinth();
                st.renderer.set_backdrop_blur_active(
                    st.ui_state.has_open_drawer() || st.ui_state.bar_opacity > 0.02,
                );

                let frame = match st.surface.get_current_texture() {
                    wgpu::CurrentSurfaceTexture::Success(t)
                    | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
                    _ => return,
                };
                let view = frame.texture.create_view(&wgpu::TextureViewDescriptor::default());
                let tel = st.renderer.render_to_view_with_backdrop(
                    &view,
                    st.surface_cfg.width,
                    st.surface_cfg.height,
                    &st.camera,
                    &active_snap,
                    |dev, queue, enc, target, backdrop, w, h| {
                        st.ui.render_with_backdrop(
                            dev,
                            queue,
                            enc,
                            target,
                            backdrop,
                            w,
                            h,
                            &st.ui_state,
                            &active_snap,
                        );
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
