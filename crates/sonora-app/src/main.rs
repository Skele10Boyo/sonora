#![cfg_attr(all(target_os = "windows", not(debug_assertions)), windows_subsystem = "windows")]

use std::path::Path;
use std::sync::Arc;
use std::time::Instant;

use sonora_app::SonoraApp;
use sonora_audio::{SonoraAudioRuntime, SynthSignalMode};
use sonora_core::{
    default_studio_config_path, AcousticDvrRing, DspChainState, EqChannel, GhostReferenceMode,
    GhostReferenceState, KeyEvent as CoreKeyEvent, PresetMetadata, PresetParamValue,
    StudioConfigStore, StudioSceneSlot, StudioVisualConfig, TripodOrbitCamera,
    SEQ_7_TO_ISO_10_IDX, STUDIO_SCENE_SLOT_COUNT,
};
use sonora_presets::{find_preset_by_id, PRESET_CATALOG};
use sonora_render::{
    apply_magnetic_center_detent, classify_control_widget_kind, control_default_norm,
    control_is_bipolar, format_control_callout, project_control_anchor_offset,
    project_watchmaker_tier_anchors, ray_intersect_controls_offset, ControlAction,
    ControlKinematicsKind, ControlSpringReset, ControlWidgetKind, FrameCapMode, SonoraRenderer,
};
use sonora_ui::{
    compute_studio_layout, dsp_bypass_button_rect, dsp_eq_band_rect, dsp_ref_chip_rect,
    dsp_venue_pill_rect, dvr_scrub_norm_at, filter_vault_presets_with_favorites,
    tuning_param_slider_rect, vault_row_rect, vault_row_star_rect, vault_scene_slot_rect,
    vault_visible_row_count, DiegeticCalloutState, StudioUiOverlay, StudioUiState,
    VaultTechFilter, WatchmakerTierCallout, DSP_DRAWER_VENUES,
};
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
    active_eq_band_drag: Option<usize>,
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
        if let Some(scene) = self.renderer.active_scene.as_mut() {
            scene.apply_custom_params_kinematics(&self.renderer.queue, arr, immediate);
        }
    }

    fn sync_ui_from_studio_config(&mut self) {
        self.ui_state.favorites = self.studio_config.favorites.iter().cloned().collect();
        self.ui_state.scene_slots = self.studio_config.scenes.clone();
    }

    fn save_studio_visual_config(&mut self) {
        let cur_id = PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()]
            .id
            .to_string();
        self.studio_config.last_preset_id = cur_id.clone();
        self.studio_config.last_plinth_kind = self.renderer.studio_plinth();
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
        self.active_control = None;
        self.hovered_control_idx = None;
        self.pressed_button_idx = None;
        self.active_spring_reset = None;
        self.ui_state.preset_id = p.id.into();
        self.ui_state.preset_index = self.preset_index;
        self.ui_state.preset_title = p.title.into();
        self.ui_state.preset_realm = p.realm;
        self.ui_state.tuning_params = format_window_params(p, &self.active_param_values);
        self.ui_state.callout = None;
        self.ui_state.control_hovered_or_dragged = false;
        self.ui_state.trigger_preset_dissolve();
        let _ = self.renderer.load_preset(p);
        if let Some(&saved) = self.studio_config.per_preset_params.get(p.id) {
            self.apply_window_custom_params(saved, true);
        } else {
            self.renderer.apply_preset_params(&self.active_param_values);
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
            let track = tuning_param_slider_rect(tr, slider_idx);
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

        let studio_store = default_studio_config_path()
            .map(StudioConfigStore::open_path)
            .unwrap_or_else(StudioConfigStore::new_in_memory);
        let studio_config = studio_store.config().clone();
        let initial_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == studio_config.last_preset_id)
            .unwrap_or(0);
        let p0 = &PRESET_CATALOG[initial_idx];
        let _ = renderer.load_preset(p0);
        renderer.set_studio_plinth(studio_config.last_plinth_kind, true);
        renderer.start_power_on_ceremony();
        let ui = StudioUiOverlay::new(&renderer.device, &renderer.queue, fmt);
        // Hard cold-boot invariant: audio always starts strictly in SOURCE DIRECT (DRY).
        let dry = DspChainState::cold_boot_from_session(None);
        let audio = SonoraAudioRuntime::start_synthetic_background(48_000, SynthSignalMode::ReferenceMasterMix);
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
            if let Some(scene) = renderer.active_scene.as_mut() {
                scene.apply_custom_params_kinematics(&renderer.queue, saved, true);
            }
        }
        let ui_state = StudioUiState {
            preset_id: p0.id.into(),
            preset_index: initial_idx,
            preset_title: p0.title.into(),
            preset_realm: p0.realm,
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
            preset_index: initial_idx,
            active_param_values,
            active_param_slider: None,
            active_eq_band_drag: None,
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

                let cur_layout = compute_studio_layout(
                    st.surface_cfg.width,
                    st.surface_cfg.height,
                    &st.ui_state,
                );
                st.ui_state.dvr.hover_datum_zone = ny <= 14.0
                    || ny >= st.surface_cfg.height as f32 - 44.0
                    || cur_layout.dvr_track_rect.is_some_and(|r| r.contains(nx, ny));

                if st.dvr_dragging {
                    let dvr_r = cur_layout
                        .dvr_track_rect
                        .unwrap_or_else(|| sonora_ui::UiRect::new(0.0, 0.0, st.surface_cfg.width as f32, sonora_ui::DVR_TRACK_HEIGHT_PX));
                    let norm = dvr_scrub_norm_at(dvr_r, st.surface_cfg.width as f32, nx);
                    st.dvr.scrub_to_norm_01(norm);
                } else if let Some(s_idx) = st.active_param_slider {
                    st.update_slider_at(s_idx, nx);
                } else if let Some(band) = st.active_eq_band_drag {
                    st.update_eq_band_at(band, ny);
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
                } else if st.right_or_mid_down {
                    st.camera.pan_pixels(dx, dy, st.surface_cfg.height as f32);
                } else if st.left_down {
                    st.camera.orbit_pixels(dx, dy);
                } else if !st.ui_state.is_vault_open() {
                    let over_ui = (st.ui_state.bar_opacity > 0.05 && cur_layout.top_bar_bounds.contains(nx, ny))
                        || cur_layout.dvr_track_rect.is_some_and(|r| r.contains(nx, ny))
                        || cur_layout.tuning_drawer_rect.is_some_and(|r| r.contains(nx, ny));
                    let explode_t = st.renderer.explode_t();
                    let hovered = if over_ui {
                        None
                    } else {
                        st.renderer.active_scene.as_ref().and_then(|scene| {
                            let ctrl_off = scene.explode_axis * (scene.tier_offsets_m[2] * explode_t);
                            ray_intersect_controls_offset(
                                &scene.controls,
                                st.cursor_pos,
                                (st.surface_cfg.width as f32, st.surface_cfg.height as f32),
                                &st.camera,
                                ctrl_off,
                            )
                            .map(|h| (h.control_index, scene.controls[h.control_index].normalized_value))
                        })
                    };
                    if let Some((idx, val)) = hovered {
                        st.hovered_control_idx = Some(idx);
                        st.ui_state.control_hovered_or_dragged = true;
                        st.update_callout_for_control(idx, val, true);
                    } else if st.hovered_control_idx.is_some() {
                        st.hovered_control_idx = None;
                        st.ui_state.control_hovered_or_dragged = false;
                        if let Some(ref mut co) = st.ui_state.callout {
                            co.engaged = false;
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

                            // 0. 12 px DVR Timeline Rule scrub click/drag
                            if let Some(dvr_r) = layout.dvr_track_rect {
                                if dvr_r.contains(px, py) {
                                    consumed_ui = true;
                                    st.dvr_dragging = true;
                                    let norm = dvr_scrub_norm_at(dvr_r, st.surface_cfg.width as f32, px);
                                    st.dvr.scrub_to_norm_01(norm);
                                }
                            }

                            // 1. Swiss Telemetry Strip click targets
                            if !consumed_ui && st.ui_state.bar_opacity > 0.05 && layout.top_bar_bounds.contains(px, py) {
                                consumed_ui = true;
                                if layout.dsp_safety_badge_rect.contains(px, py) {
                                    let cmd = st.audio.dsp_command();
                                    if cmd.is_dsp_bypassed() {
                                        cmd.set_dsp_bypass(false);
                                    } else {
                                        st.audio.trigger_panic_bypass();
                                    }
                                    st.ui_state.dsp_bypass = cmd.is_dsp_bypassed();
                                } else if layout.dvr_badge_rect.is_some_and(|r| r.contains(px, py)) {
                                    st.dvr.toggle_freeze();
                                } else if layout.ghost_ref_badge_rect.is_some_and(|r| r.contains(px, py)) {
                                    st.ghost_ref.cycle_mode(Some(st.dvr.active_snapshot()));
                                    st.ui_state.ghost_ref = st.ghost_ref.evaluate(st.dvr.active_snapshot());
                                } else if layout.vault_btn_rect.contains(px, py)
                                    || layout.preset_selector_rect.contains(px, py)
                                {
                                    if st.ui_state.is_vault_open() {
                                        st.ui_state.vault_open = false;
                                        st.ui_state.atlas_open = false;
                                    } else {
                                        st.ui_state.open_vault();
                                    }
                                    st.sync_drawer_camera_dolly();
                                } else if layout.tune_btn_rect.contains(px, py) {
                                    let next = !st.ui_state.tuning_open;
                                    st.ui_state.tuning_open = next;
                                    if next {
                                        st.ui_state.dsp_drawer_open = false;
                                    }
                                    st.sync_drawer_camera_dolly();
                                } else if layout.dsp_btn_rect.is_some_and(|r| r.contains(px, py)) {
                                    let next = !st.ui_state.dsp_drawer_open;
                                    st.ui_state.dsp_drawer_open = next;
                                    if next {
                                        st.ui_state.tuning_open = false;
                                    }
                                    st.sync_drawer_camera_dolly();
                                } else if layout.plinth_cell_rect.is_some_and(|r| r.contains(px, py)) {
                                    let next = st.renderer.cycle_studio_plinth();
                                    st.ui_state.studio_plinth = next;
                                    st.save_studio_visual_config();
                                    st.window.set_title(&format!(
                                        "Sonora Native — Mastering DSP & 3D Studio [{}]",
                                        next.label()
                                    ));
                                }
                            }

                            // 2. Centered Ctrl+K Preset Vault clicks (tabs, 8-slot Scene Strip, star glyphs, rows)
                            if !consumed_ui && st.ui_state.is_vault_open() {
                                if let Some(vr) = layout.atlas_drawer_rect {
                                    if vr.contains(px, py) {
                                        consumed_ui = true;
                                        let mut handled_inner = false;
                                        for (ti, tr_tab) in layout.realm_tabs.iter().enumerate() {
                                            if tr_tab.contains(px, py) {
                                                st.ui_state.vault_filter = VaultTechFilter::ALL[ti];
                                                st.ui_state.vault_selected_row = 0;
                                                st.ui_state.vault_scroll_offset = 0;
                                                handled_inner = true;
                                                break;
                                            }
                                        }
                                        if !handled_inner {
                                            for si in 0..STUDIO_SCENE_SLOT_COUNT {
                                                if vault_scene_slot_rect(vr, si).contains(px, py) {
                                                    if st.modifiers.shift_key()
                                                        || st.studio_config.scenes[si].is_none()
                                                    {
                                                        st.save_window_scene_slot(si);
                                                    } else {
                                                        st.recall_window_scene_slot(si);
                                                        st.ui_state.vault_open = false;
                                                        st.ui_state.atlas_open = false;
                                                        st.sync_drawer_camera_dolly();
                                                    }
                                                    handled_inner = true;
                                                    break;
                                                }
                                            }
                                        }
                                        if !handled_inner {
                                            let matches = filter_vault_presets_with_favorites(
                                                &st.ui_state.vault_query,
                                                st.ui_state.vault_filter,
                                                &st.ui_state.favorites,
                                            );
                                            let max_rows = vault_visible_row_count(vr);
                                            let sel = st.ui_state.vault_selected_row.min(matches.len().saturating_sub(1));
                                            let scroll = if sel >= st.ui_state.vault_scroll_offset + max_rows {
                                                sel + 1 - max_rows
                                            } else if sel < st.ui_state.vault_scroll_offset {
                                                sel
                                            } else {
                                                st.ui_state.vault_scroll_offset
                                            };
                                            for vis_i in 0..max_rows {
                                                let rr = vault_row_rect(vr, vis_i);
                                                if rr.contains(px, py) {
                                                    if let Some(&cat_idx) = matches.get(scroll + vis_i) {
                                                        if vault_row_star_rect(rr).contains(px, py) {
                                                            let pid = PRESET_CATALOG[cat_idx].id;
                                                            st.toggle_favorite_by_id(pid);
                                                        } else {
                                                            st.switch_preset(cat_idx);
                                                            st.ui_state.vault_open = false;
                                                            st.ui_state.atlas_open = false;
                                                            st.sync_drawer_camera_dolly();
                                                        }
                                                    }
                                                    break;
                                                }
                                            }
                                        }
                                    } else {
                                        st.ui_state.vault_open = false;
                                        st.ui_state.atlas_open = false;
                                        st.sync_drawer_camera_dolly();
                                        consumed_ui = true;
                                    }
                                }
                            }

                            // 3. Bottom-Third Glass Deck clicks (Shift+A Tune or E DSP)
                            if !consumed_ui {
                                if let Some(tr) = layout.tuning_drawer_rect {
                                    if tr.contains(px, py) {
                                        consumed_ui = true;
                                        if st.ui_state.dsp_drawer_open {
                                            let br = dsp_bypass_button_rect(tr);
                                            if br.contains(px, py) {
                                                let cmd = st.audio.dsp_command();
                                                if cmd.is_dsp_bypassed() {
                                                    cmd.set_dsp_bypass(false);
                                                } else {
                                                    st.audio.trigger_panic_bypass();
                                                }
                                                st.ui_state.dsp_bypass = cmd.is_dsp_bypassed();
                                            } else {
                                                let mut hit_pill = false;
                                                for (ci, mode) in GhostReferenceMode::ALL.iter().enumerate() {
                                                    if dsp_ref_chip_rect(tr, ci).contains(px, py) {
                                                        st.ghost_ref.set_mode(*mode, Some(st.dvr.active_snapshot()));
                                                        st.ui_state.ghost_ref = st.ghost_ref.evaluate(st.dvr.active_snapshot());
                                                        hit_pill = true;
                                                        break;
                                                    }
                                                }
                                                if !hit_pill {
                                                    for (vi, venue) in DSP_DRAWER_VENUES.iter().enumerate() {
                                                        if dsp_venue_pill_rect(tr, vi).is_some_and(|r| r.contains(px, py)) {
                                                            let cmd = st.audio.dsp_command();
                                                            cmd.set_soundfield(venue.default_params());
                                                            if *venue != sonora_core::SoundfieldVenue::Bypass {
                                                                cmd.set_reverb_wet(0.28);
                                                                cmd.set_dsp_bypass(false);
                                                            }
                                                            st.ui_state.dsp_bypass = cmd.is_dsp_bypassed();
                                                            hit_pill = true;
                                                            break;
                                                        }
                                                    }
                                                }
                                                if !hit_pill {
                                                    for b in 0..10 {
                                                        if dsp_eq_band_rect(tr, b).contains(px, py) {
                                                            st.active_eq_band_drag = Some(b);
                                                            st.update_eq_band_at(b, py);
                                                            break;
                                                        }
                                                    }
                                                }
                                            }
                                        } else {
                                            for s_idx in 0..st.ui_state.tuning_params.len() {
                                                let track = tuning_param_slider_rect(tr, s_idx);
                                                let hit_pad = sonora_ui::UiRect::new(
                                                    track.x,
                                                    track.y - 8.0,
                                                    track.w,
                                                    track.h + 16.0,
                                                );
                                                if hit_pad.contains(px, py) {
                                                    st.active_param_slider = Some(s_idx);
                                                    st.update_slider_at(s_idx, px);
                                                    break;
                                                }
                                            }
                                        }
                                    }
                                }
                            }

                            // 4. 3D Stage Picking, Double-Click Spring Reset & Empty-Stage Tripod Reset
                            if !consumed_ui {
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
                            st.dvr_dragging = false;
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
                if st.ui_state.is_vault_open() {
                    st.ui_state.vault_move_selection(if lines > 0.0 { -1 } else { 1 });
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
                            KeyCode::Space if !ctrl && !alt && !meta => st.dvr.toggle_freeze(),
                            KeyCode::Home if !ctrl && !alt && !meta => st.dvr.resume_live(),
                            KeyCode::KeyF if !ctrl && !alt && !meta && !shift => {
                                let pid = PRESET_CATALOG[st.preset_index % PRESET_CATALOG.len()].id;
                                st.toggle_favorite_by_id(pid);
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
                let dsp_state = st.audio.dsp_command().snapshot_state();
                st.renderer.sync_dsp_state(&dsp_state);
                st.ui_state.dsp_bypass = dsp_state.dsp_bypass;
                st.ui_state.dsp_venue = dsp_state.soundfield.venue;
                st.ui_state.dsp_dbfb_enabled = dsp_state.dbfb_enabled;
                st.ui_state.dsp_graphic_eq_db = dsp_state.graphic_eq_db;
                st.ui_state.studio_plinth = st.renderer.studio_plinth();
                st.renderer.set_backdrop_blur_active(st.ui_state.has_open_drawer());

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
