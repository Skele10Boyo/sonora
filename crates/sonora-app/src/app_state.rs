use std::sync::Arc;
use std::time::Instant;

use sonora_app::{default_preset_presentation_mode, GsmtcMetadataReader};
use sonora_audio::{AudioCaptureSource, SonoraAudioRuntime};
use sonora_core::{
    AcousticDvrRing, EqChannel,
    GhostReferenceState, PresentationMode, PresetMetadata,
    PresetParamValue, StudioConfigStore, StudioSceneSlot, StudioVisualConfig,
    TripodOrbitCamera, STUDIO_SCENE_SLOT_COUNT,
};
use sonora_presets::{find_preset_by_id, PRESET_CATALOG};
use sonora_render::{
    classify_control_widget_kind,
    control_is_bipolar, format_control_callout,
    project_control_anchor_offset,
    ControlAction, ControlSpringReset, ControlWidgetKind, FaceplateHostEffect, SonoraRenderer,
};
use sonora_ui::{
    db_to_gain_norm, gain_norm_to_db, DiegeticCalloutState, StudioUiOverlay,
    StudioUiState,
};
use winit::keyboard::ModifiersState;
use winit::window::Window;

pub(crate) fn default_window_params(preset: &PresetMetadata) -> Vec<(&'static str, PresetParamValue)> {
    preset.params.iter().map(|d| (d.id, d.kind.default_value())).collect()
}

pub(crate) fn format_window_params(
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

pub(crate) struct WindowedState {
    pub(crate) window: Arc<Window>,
    pub(crate) surface: wgpu::Surface<'static>,
    pub(crate) surface_cfg: wgpu::SurfaceConfiguration,
    pub(crate) renderer: SonoraRenderer,
    pub(crate) ui: StudioUiOverlay,
    pub(crate) ui_state: StudioUiState,
    pub(crate) camera: TripodOrbitCamera,
    pub(crate) audio: SonoraAudioRuntime,
    #[allow(dead_code)]
    pub(crate) gsmtc_reader: Option<GsmtcMetadataReader>,
    pub(crate) cached_capture_sources: Vec<AudioCaptureSource>,
    pub(crate) preset_index: usize,
    pub(crate) active_param_values: Vec<(&'static str, PresetParamValue)>,
    pub(crate) active_param_slider: Option<usize>,
    pub(crate) active_eq_band_drag: Option<usize>,
    pub(crate) dragging_gain: bool,
    pub(crate) active_fp2d_knob: Option<(usize, f32)>,
    pub(crate) master_volume_norm: f32,
    pub(crate) eq_cursor_band: usize,
    pub(crate) eq_cursor_channel: EqChannel,
    pub(crate) modifiers: ModifiersState,
    pub(crate) cursor_pos: (f32, f32),
    pub(crate) left_down: bool,
    pub(crate) right_or_mid_down: bool,
    pub(crate) active_control: Option<(usize, ControlAction, f32)>,
    pub(crate) hovered_control_idx: Option<usize>,
    pub(crate) active_spring_reset: Option<ControlSpringReset>,
    pub(crate) last_click: Option<(Instant, Option<usize>)>,
    pub(crate) last_gain_click: Option<Instant>,
    pub(crate) last_fp_knob_click: Option<(Instant, usize)>,
    pub(crate) last_frame: Instant,
    pub(crate) dvr: AcousticDvrRing,
    pub(crate) dvr_dragging: bool,
    pub(crate) ghost_ref: GhostReferenceState,
    pub(crate) studio_config: StudioVisualConfig,
    pub(crate) studio_store: StudioConfigStore,
    pub(crate) pressed_button_idx: Option<usize>,
}


impl WindowedState {
    pub(crate) fn sync_drawer_camera_dolly(&mut self) {
        self.camera.set_drawer_open(self.ui_state.has_open_drawer());
    }

    pub(crate) fn current_window_custom_params(&self) -> [f32; 3] {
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

    pub(crate) fn apply_window_custom_params(&mut self, arr: [f32; 3], immediate: bool) {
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

    pub(crate) fn reset_active_preset_params(&mut self) {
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

    pub(crate) fn set_input_gain_db_live(&mut self, gain_db: f32) {
        let clamped = gain_db.clamp(-24.0, 24.0);
        let clean = if clamped.abs() < 0.08 { 0.0 } else { clamped };
        self.ui_state.input_gain_db = clean;
        self.audio.set_input_gain_db(clean.clamp(-12.0, 24.0));
        self.renderer.input_gain_norm = db_to_gain_norm(clean);
    }

    pub(crate) fn toggle_presentation_mode(&mut self) {
        let p = &PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()];
        if !p.has_bespoke_faceplate {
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

    pub(crate) fn apply_faceplate_effects(&mut self, effects: Vec<FaceplateHostEffect>) {
        for effect in effects {
            match effect {
                FaceplateHostEffect::ToggleBareSpectrum => {
                    self.toggle_presentation_mode();
                }
                FaceplateHostEffect::ToggleDbfb => {
                    self.apply_control(ControlAction::ToggleDbfb, 1.0);
                }
                FaceplateHostEffect::ToggleBypass => {
                    self.apply_control(ControlAction::ToggleBypass, 1.0);
                }
                FaceplateHostEffect::ResetParams => {
                    self.reset_active_preset_params();
                }
                FaceplateHostEffect::FlatSourceDirect => {
                    self.apply_control(ControlAction::EqFlat, 1.0);
                    self.audio.trigger_panic_bypass();
                    self.ui_state.dsp_bypass = true;
                    self.ui_state.trigger_status_flash("SOURCE DIRECT", 0.9);
                }
                FaceplateHostEffect::SelectVenue(v) => {
                    let cmd = self.audio.dsp_command();
                    if cmd.soundfield_venue() == v && !cmd.is_dsp_bypassed() {
                        cmd.set_soundfield(sonora_core::SoundfieldVenue::Bypass.default_params());
                        cmd.set_reverb_wet(0.0);
                    } else {
                        cmd.set_soundfield(v.default_params());
                        cmd.set_reverb_wet(0.28);
                        cmd.set_dsp_bypass(false);
                    }
                    self.ui_state.dsp_bypass = cmd.is_dsp_bypassed();
                }
                FaceplateHostEffect::SetAirHxEq(on) => {
                    let cmd = self.audio.dsp_command();
                    cmd.apply_eq_command(sonora_audio::EqBandCommand::SetParametricBand {
                        channel: EqChannel::StereoLinked,
                        band: 4,
                        freq_hz: 9500.0,
                        gain_db: if on { 3.5 } else { 0.0 },
                        q: 0.75,
                        filter_type: sonora_core::BiquadFilterType::HighShelf,
                    });
                    self.ui_state.dsp_bypass = cmd.is_dsp_bypassed();
                }
                FaceplateHostEffect::SetCustomParam { index, norm } => {
                    if index < 3 {
                        let mut arr = self.current_window_custom_params();
                        arr[index] = norm.clamp(0.0, 1.0);
                        self.apply_window_custom_params(arr, true);
                    }
                }
                FaceplateHostEffect::SetInputGainNorm(norm) => {
                    self.set_input_gain_db_live(gain_norm_to_db(norm.clamp(0.0, 1.0)));
                }
                FaceplateHostEffect::ResetCustomParam(index) => {
                    if index < 3 {
                        let p = &PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()];
                        if let Some(desc) = p.params.get(index) {
                            let def_n = desc.kind.to_normalized(desc.kind.default_value());
                            let mut arr = self.current_window_custom_params();
                            arr[index] = def_n;
                            self.apply_window_custom_params(arr, true);
                        }
                    }
                }
                FaceplateHostEffect::ResetInputGain => {
                    self.set_input_gain_db_live(0.0);
                }
                FaceplateHostEffect::SyncChoiceParam {
                    param_id,
                    choice_idx,
                } => {
                    let p = &PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()];
                    if let Some(desc) = p.params.iter().find(|d| d.id == param_id) {
                        let clean = desc
                            .kind
                            .sanitize_value(PresetParamValue::Choice(choice_idx));
                        if let Some(slot) = self
                            .active_param_values
                            .iter_mut()
                            .find(|(k, _)| *k == param_id)
                        {
                            slot.1 = clean;
                        } else {
                            self.active_param_values.push((desc.id, clean));
                        }
                        self.ui_state.tuning_params =
                            format_window_params(p, &self.active_param_values);
                        self.renderer.custom_param_norms = self.current_window_custom_params();
                    }
                }
                FaceplateHostEffect::StatusFlash {
                    message,
                    duration_sec,
                } => {
                    self.ui_state.trigger_status_flash(message, duration_sec);
                }
                FaceplateHostEffect::SaveConfig => {
                    self.save_studio_visual_config();
                }
            }
        }
    }

    pub(crate) fn sync_ui_from_studio_config(&mut self) {
        self.ui_state.favorites = self.studio_config.favorites.iter().cloned().collect();
        self.ui_state.scene_slots = self.studio_config.scenes.clone();
        self.ui_state.presentation_mode = self.studio_config.presentation_mode;
        self.ui_state.top_bar_pinned = self.studio_config.top_bar_pinned;
        self.ui_state.input_gain_db = self.studio_config.input_gain_db;
    }

    pub(crate) fn save_studio_visual_config(&mut self) {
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

    pub(crate) fn toggle_favorite_by_id(&mut self, preset_id: &str) {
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

    pub(crate) fn save_window_scene_slot(&mut self, slot_idx: usize) {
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

    pub(crate) fn recall_window_scene_slot(&mut self, slot_idx: usize) {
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

    pub(crate) fn trigger_f12_capture(&mut self) {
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

    pub(crate) fn switch_preset(&mut self, next_idx: usize) {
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
        self.renderer.on_faceplate_pointer_up();
        self.renderer.clear_faceplate_hover();
        self.active_control = None;
        self.hovered_control_idx = None;
        self.pressed_button_idx = None;
        self.active_spring_reset = None;
        self.ui_state.preset_id = p.id.into();
        self.ui_state.preset_index = self.preset_index;
        self.ui_state.preset_title = p.title.into();
        self.ui_state.preset_realm = p.realm;
        self.ui_state.has_physical_faceplate = p.has_physical_faceplate;
        self.ui_state.has_bespoke_faceplate = p.has_bespoke_faceplate;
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

    pub(crate) fn update_callout_for_control(&mut self, control_idx: usize, norm_val: f32, engaged: bool) {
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

}
