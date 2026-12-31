use std::path::{Path, PathBuf};

use sonora_audio::{DspCommandHandle, EqBandCommand, SonoraAudioRuntime, SynthSignalMode};
use sonora_core::{
    AcousticDvrRing, AudioFrameSnapshot, DspChainState, EqChannel, GhostReferenceState,
    GlobalCommand, GlobalShortcutRouter, KeyEvent, PresentationMode, PresetMetadata,
    PresetParamValue, SoundfieldVenue, StudioConfigStore, StudioPlinthProfile, StudioSceneSlot,
    StudioVisualConfig, TripodOrbitCamera, SEQ_7_TO_ISO_10_IDX, STUDIO_SCENE_SLOT_COUNT,
};
use sonora_presets::{find_preset_by_id, PRESET_CATALOG};
use sonora_render::{ControlAction, HeadlessRenderContext, SonoraRenderer};
use sonora_ui::StudioUiState;

pub mod gsmtc;
pub mod hdr_display;
pub use gsmtc::GsmtcMetadataReader;
pub use hdr_display::{
    is_windows_hdr_display_active, is_windows_hdr_display_active_for_monitor,
    select_swapchain_surface_format,
};

pub fn default_preset_presentation_mode(preset: &PresetMetadata) -> PresentationMode {
    preset.default_presentation_mode()
}

/// Chromeless always-on-top desktop `"Hardware Strip"` docking edge (`F10` / `Shift+F10`).
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum StripDockMode {
    #[default]
    Off,
    BottomStrip,
    TopStrip,
}

/// Saved normal window geometry restored 1:1 upon exiting `F10` Hardware Strip Mode.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SavedWindowGeometry {
    pub outer_position: Option<(i32, i32)>,
    pub inner_size: (u32, u32),
    pub maximized: bool,
}

/// Computes `(outer_x, outer_y, inner_w, inner_h)` for `F10` chromeless Hardware Strip docking.
pub fn compute_strip_window_geometry(
    mon_pos: (i32, i32),
    mon_size: (u32, u32),
    dual_bay: bool,
    mode: StripDockMode,
) -> (i32, i32, u32, u32) {
    let mon_w = mon_size.0.max(640);
    let mon_h = mon_size.1.max(320);
    let strip_h = (mon_h as f32 * 0.27)
        .round()
        .clamp(320.0, 460.0)
        .min(mon_h as f32) as u32;
    let strip_w = if dual_bay {
        (mon_w as f32 * 0.88)
            .round()
            .clamp(2200.0, 4800.0)
            .min(mon_w as f32) as u32
    } else {
        (mon_w as f32 * 0.46)
            .round()
            .clamp(1120.0, 2360.0)
            .min(mon_w as f32) as u32
    };
    let x = mon_pos.0 + (mon_w.saturating_sub(strip_w) / 2) as i32;
    let y = match mode {
        StripDockMode::TopStrip => mon_pos.1 + 8,
        StripDockMode::BottomStrip | StripDockMode::Off => {
            (mon_pos.1 + mon_h as i32 - strip_h as i32 - 48).max(mon_pos.1)
        }
    };
    (x, y, strip_w, strip_h)
}

fn default_param_values(preset: &PresetMetadata) -> Vec<(&'static str, PresetParamValue)> {
    preset
        .params
        .iter()
        .map(|d| (d.id, d.kind.default_value()))
        .collect()
}

fn format_ui_params(
    preset: &PresetMetadata,
    vals: &[(&'static str, PresetParamValue)],
) -> Vec<(String, String, f32)> {
    preset
        .params
        .iter()
        .map(|d| {
            let v = vals
                .iter()
                .find(|(id, _)| *id == d.id)
                .map(|(_, v)| *v)
                .unwrap_or_else(|| d.kind.default_value());
            (
                d.label.to_string(),
                d.kind.format_value(v),
                d.kind.to_normalized(v),
            )
        })
        .collect()
}

/// Top-level Sonora Native application controller wiring:
/// - Cold-boot `SOURCE DIRECT (DRY)` invariant
/// - Global `Shift+B` 5ms hardware panic bypass routing
/// - `TripodOrbitCamera` (stationary default, damped orbit, 1:1 askew-angle view-plane pan)
/// - `StudioUiState` (`Shift+A` tuning console, `V`/`Ctrl+K` Preset Vault, `E` Mastering DSP Drawer)
/// - Visual-only `StudioVisualConfig` persistence, Favorites, and 8 Studio Scene Slots
/// - Wait-free `AudioFrameSnapshot` triple-buffer consumer & Group 0 upload
pub struct SonoraApp {
    pub state: DspChainState,
    pub audio: SonoraAudioRuntime,
    pub gpu: Option<HeadlessRenderContext>,
    pub camera: TripodOrbitCamera,
    pub ui_state: StudioUiState,
    pub preset_index: usize,
    pub master_volume_norm: f32,
    pub eq_cursor_band: usize,
    pub eq_cursor_channel: EqChannel,
    pub studio_plinth: StudioPlinthProfile,
    pub studio_config: StudioVisualConfig,
    pub studio_store: StudioConfigStore,
    pub active_param_values: Vec<(&'static str, PresetParamValue)>,
    pub dvr: AcousticDvrRing,
    pub ghost_ref: GhostReferenceState,
    pub exploded_view: bool,
    last_snapshot: AudioFrameSnapshot,
    dbfb_toggle: bool,
}

impl SonoraApp {
    /// Always boots in `SOURCE DIRECT (DRY)` even when `persisted_session` is wet.
    /// Never reads user config files on disk so headless tests stay deterministic.
    pub fn new_headless(
        sample_rate: u32,
        synth_mode: SynthSignalMode,
        persisted_session: Option<&DspChainState>,
        enable_gpu: bool,
    ) -> Self {
        let state = DspChainState::cold_boot_from_session(persisted_session);
        let audio = SonoraAudioRuntime::new_headless(sample_rate, synth_mode);
        let gpu = if enable_gpu {
            HeadlessRenderContext::new_headless().ok()
        } else {
            None
        };
        let preset = &PRESET_CATALOG[0];
        let camera = TripodOrbitCamera::new(preset.tripod, preset.bounds);
        let active_param_values = default_param_values(preset);
        let studio_config = StudioVisualConfig::default();
        let studio_store = StudioConfigStore::new_in_memory();
        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: 0,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
            presentation_mode: studio_config.presentation_mode,
            has_physical_faceplate: preset.has_physical_faceplate,
            has_bespoke_faceplate: preset.has_bespoke_faceplate,
            top_bar_pinned: studio_config.top_bar_pinned,
            input_gain_db: studio_config.input_gain_db,
            studio_plinth: sonora_core::StudioPlinthProfile::ObsidianSlate,
            dsp_bypass: state.dsp_bypass,
            tuning_params: format_ui_params(preset, &active_param_values),
            ..StudioUiState::default()
        };

        Self {
            state,
            audio,
            gpu,
            camera,
            ui_state,
            preset_index: 0,
            master_volume_norm: 0.72,
            eq_cursor_band: 4,
            eq_cursor_channel: EqChannel::StereoLinked,
            studio_plinth: StudioPlinthProfile::ObsidianSlate,
            studio_config,
            studio_store,
            active_param_values,
            dvr: AcousticDvrRing::new(),
            ghost_ref: GhostReferenceState::new(),
            exploded_view: false,
            last_snapshot: AudioFrameSnapshot::default(),
            dbfb_toggle: false,
        }
    }

    pub fn active_preset(&self) -> &'static PresetMetadata {
        &PRESET_CATALOG[self.preset_index % PRESET_CATALOG.len()]
    }

    pub fn select_preset(&mut self, idx: usize) -> &'static PresetMetadata {
        self.preset_index = idx % PRESET_CATALOG.len();
        let p = &PRESET_CATALOG[self.preset_index];
        self.camera.set_home(p.tripod, p.bounds, true);
        self.active_param_values = default_param_values(p);
        self.ui_state.preset_id = p.id.into();
        self.ui_state.preset_index = self.preset_index;
        self.ui_state.preset_title = p.title.into();
        self.ui_state.preset_realm = p.realm;
        self.ui_state.has_physical_faceplate = p.has_physical_faceplate;
        self.ui_state.has_bespoke_faceplate = p.has_bespoke_faceplate;
        self.ui_state.presentation_mode = default_preset_presentation_mode(p);
        self.ui_state.tuning_params = format_ui_params(p, &self.active_param_values);
        p
    }

    pub fn set_preset_param(&mut self, id: &str, value: PresetParamValue) -> bool {
        let p = self.active_preset();
        let Some(desc) = p.params.iter().find(|d| d.id == id) else {
            return false;
        };
        let clean = desc.kind.sanitize_value(value);
        if let Some(slot) = self.active_param_values.iter_mut().find(|(k, _)| *k == id) {
            slot.1 = clean;
        } else {
            self.active_param_values.push((desc.id, clean));
        }
        self.ui_state.tuning_params = format_ui_params(p, &self.active_param_values);
        true
    }

    pub fn set_preset_param_normalized(&mut self, index: usize, norm_01: f32) -> bool {
        let p = self.active_preset();
        let Some(desc) = p.params.get(index) else {
            return false;
        };
        let val = desc.kind.from_normalized(norm_01);
        self.set_preset_param(desc.id, val)
    }

    pub fn preset_param_value(&self, id: &str) -> Option<PresetParamValue> {
        self.active_param_values
            .iter()
            .find(|(k, _)| *k == id)
            .map(|(_, v)| *v)
    }

    pub fn current_custom_params_array(&self) -> [f32; 3] {
        let p = self.active_preset();
        let mut out = [0.5_f32; 3];
        for (i, desc) in p.params.iter().take(3).enumerate() {
            let v = self
                .preset_param_value(desc.id)
                .unwrap_or_else(|| desc.kind.default_value());
            out[i] = desc.kind.to_normalized(v).clamp(0.0, 1.0);
        }
        out
    }

    pub fn apply_custom_params_array(&mut self, arr: [f32; 3]) {
        for (i, &norm) in arr.iter().enumerate() {
            let _ = self.set_preset_param_normalized(i, norm.clamp(0.0, 1.0));
        }
    }

    pub fn sync_ui_from_studio_config(&mut self) {
        self.ui_state.favorites = self.studio_config.favorites.iter().cloned().collect();
        self.ui_state.scene_slots = self.studio_config.scenes.clone();
        self.ui_state.presentation_mode = self.studio_config.presentation_mode;
        self.ui_state.top_bar_pinned = self.studio_config.top_bar_pinned;
        self.ui_state.input_gain_db = self.studio_config.input_gain_db;
    }

    /// Loads visual-only studio preferences from `store`. Never enables wet DSP/EQ on cold boot.
    pub fn load_studio_config_from_store(&mut self, store: StudioConfigStore) -> Result<(), String> {
        let cfg = store.config().clone();
        self.studio_store = store;
        self.studio_config = cfg;
        if let Some(idx) = PRESET_CATALOG
            .iter()
            .position(|p| p.id == self.studio_config.last_preset_id)
        {
            self.select_preset(idx);
        }
        self.studio_plinth = self.studio_config.last_plinth_kind;
        self.ui_state.studio_plinth = self.studio_plinth;
        let cur_id = self.active_preset().id.to_string();
        if let Some(&saved_params) = self.studio_config.per_preset_params.get(&cur_id) {
            self.apply_custom_params_array(saved_params);
        }
        self.sync_ui_from_studio_config();
        // Guarantee: visual persistence must never touch audio DSP bypass state.
        Ok(())
    }

    pub fn persist_studio_config(&mut self) -> Result<(), String> {
        let cur_id = self.active_preset().id.to_string();
        self.studio_config.last_preset_id = cur_id.clone();
        self.studio_config.last_plinth_kind = self.studio_plinth;
        self.studio_config.presentation_mode = self.ui_state.presentation_mode;
        self.studio_config.top_bar_pinned = self.ui_state.top_bar_pinned;
        self.studio_config.input_gain_db = self.ui_state.input_gain_db;
        self.studio_config
            .per_preset_params
            .insert(cur_id, self.current_custom_params_array());
        *self.studio_store.config_mut() = self.studio_config.clone();
        self.studio_store.persist()
    }

    pub fn toggle_favorite_preset(&mut self, preset_id: &str) -> bool {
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
        let _ = self.persist_studio_config();
        added
    }

    pub fn save_scene_slot(&mut self, slot_idx: usize) -> Option<StudioSceneSlot> {
        if slot_idx >= STUDIO_SCENE_SLOT_COUNT {
            return None;
        }
        let slot = StudioSceneSlot {
            name: format!("SCENE {:02}", slot_idx + 1),
            preset_id: self.active_preset().id.to_string(),
            plinth_kind: self.studio_plinth,
            custom_params: self.current_custom_params_array(),
            camera_yaw_rad: self.camera.yaw_rad,
            camera_pitch_rad: self.camera.pitch_rad,
            camera_distance: self.camera.distance,
            ghost_ref_mode: self.ghost_ref.mode(),
        };
        self.studio_config.scenes[slot_idx] = Some(slot.clone());
        self.sync_ui_from_studio_config();
        self.ui_state
            .trigger_status_flash(format!("SCENE {:02} SAVED", slot_idx + 1), 1.4);
        let _ = self.persist_studio_config();
        Some(slot)
    }

    /// Recalls a saved visual Studio Scene Slot without modifying audio DSP bypass/EQ state.
    pub fn recall_scene_slot(
        &mut self,
        slot_idx: usize,
        mut renderer: Option<&mut SonoraRenderer>,
        immediate_kinematics: bool,
    ) -> bool {
        let Some(slot) = self
            .studio_config
            .scenes
            .get(slot_idx)
            .and_then(|s| s.clone())
        else {
            return false;
        };
        let Some(preset) = find_preset_by_id(&slot.preset_id) else {
            return false;
        };
        let target_idx = PRESET_CATALOG
            .iter()
            .position(|p| p.id == preset.id)
            .unwrap_or(self.preset_index);
        if target_idx != self.preset_index {
            self.select_preset(target_idx);
            if let Some(r) = renderer.as_deref_mut() {
                let _ = r.load_preset(preset);
            }
        }
        self.studio_plinth = slot.plinth_kind;
        self.ui_state.studio_plinth = slot.plinth_kind;
        self.apply_custom_params_array(slot.custom_params);
        self.ghost_ref
            .set_mode(slot.ghost_ref_mode, Some(&self.last_snapshot));
        self.ui_state.ghost_ref = self.ghost_ref.evaluate(&self.last_snapshot);
        if immediate_kinematics {
            self.camera
                .snap_to_pose(slot.camera_yaw_rad, slot.camera_pitch_rad, slot.camera_distance);
        } else {
            self.camera
                .glide_to_pose(slot.camera_yaw_rad, slot.camera_pitch_rad, slot.camera_distance);
        }
        if let Some(r) = renderer.as_deref_mut() {
            r.set_studio_plinth(slot.plinth_kind, immediate_kinematics);
            r.apply_preset_params(&self.active_param_values);
            r.sync_ghost_reference(&self.ui_state.ghost_ref);
            if let Some(scene) = r.active_scene.as_mut() {
                scene.apply_custom_params_kinematics(
                    &r.queue,
                    slot.custom_params,
                    immediate_kinematics,
                );
            }
        }
        self.ui_state
            .trigger_status_flash(format!("SCENE {:02} RECALLED", slot_idx + 1), 1.2);
        true
    }

    pub fn capture_f12_gallery_frame(
        &mut self,
        renderer: &mut SonoraRenderer,
        width: u32,
        height: u32,
        override_dir: Option<&Path>,
    ) -> Result<PathBuf, String> {
        let snap = if self.dvr.len() > 0 {
            self.dvr.active_snapshot().clone()
        } else {
            self.last_snapshot.clone()
        };
        let (out_path, _pixels, _tel) = renderer.capture_clean_gallery_png(
            width,
            height,
            &self.camera,
            &snap,
            self.active_preset().id,
            override_dir,
        )?;
        self.ui_state.trigger_status_flash("FRAME CAPTURED", 0.320);
        Ok(out_path)
    }

    pub fn sync_renderer_params(&self, renderer: &mut SonoraRenderer) {
        renderer.apply_preset_params(&self.active_param_values);
        renderer.sync_ghost_reference(&self.ui_state.ghost_ref);
    }

    pub fn dsp_command(&self) -> DspCommandHandle {
        self.audio.dsp_command()
    }

    pub fn operating_label(&self) -> &'static str {
        self.state.operating_label()
    }

    /// Global keyboard dispatch honored anywhere in the app.
    pub fn handle_key_event(&mut self, event: KeyEvent) -> Option<GlobalCommand> {
        let cmd = GlobalShortcutRouter::classify(event)?;
        match cmd {
            GlobalCommand::PanicBypassSourceDirect => {
                self.state.latch_panic_bypass();
                self.ui_state.dsp_bypass = true;
                self.dbfb_toggle = false;
                self.audio.trigger_panic_bypass();
            }
            GlobalCommand::CycleStudioPlinth => {
                self.studio_plinth = self.studio_plinth.cycle_next();
                self.ui_state.studio_plinth = self.studio_plinth;
            }
            GlobalCommand::CycleGhostReference => {
                self.ghost_ref.cycle_mode(Some(&self.last_snapshot));
                self.ui_state.ghost_ref = self.ghost_ref.evaluate(&self.last_snapshot);
            }
            GlobalCommand::CaptureGhostReference => {
                let _ = self.ghost_ref.capture_rolling_or_snapshot(&self.last_snapshot);
                self.ui_state.ghost_ref = self.ghost_ref.evaluate(&self.last_snapshot);
            }
        }
        Some(cmd)
    }

    pub fn toggle_dvr_freeze(&mut self) {
        self.dvr.toggle_freeze();
        self.ui_state.dvr = self.dvr.timeline_view(self.ui_state.dvr.hover_datum_zone);
    }

    pub fn step_dvr(&mut self, delta_frames: isize) {
        self.dvr.step_chronological(delta_frames);
        self.ui_state.dvr = self.dvr.timeline_view(self.ui_state.dvr.hover_datum_zone);
    }

    pub fn resume_dvr_live(&mut self) {
        self.dvr.resume_live();
        self.ui_state.dvr = self.dvr.timeline_view(self.ui_state.dvr.hover_datum_zone);
    }

    pub fn toggle_exploded_view(&mut self) -> bool {
        self.exploded_view = !self.exploded_view;
        self.ui_state.explode_t = if self.exploded_view { 1.0 } else { 0.0 };
        self.exploded_view
    }

    /// Applies an interactive 3D `.glb` control hit directly to `DspCommandHandle`.
    pub fn apply_control_action(&mut self, action: ControlAction, norm_val: f32) {
        let cmd = self.audio.dsp_command();
        let v = norm_val.clamp(0.0, 1.0);
        match action {
            ControlAction::Volume => {
                self.master_volume_norm = v;
                cmd.set_reverb_wet(v * 0.65);
            }
            ControlAction::Balance => {
                let tilt_db = (v - 0.5) * 9.0; // +/- 4.5 dB differential trim
                cmd.apply_eq_command(EqBandCommand::SetParametricBand {
                    channel: sonora_core::EqChannel::LeftOrMid,
                    band: 3,
                    freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[3],
                    gain_db: -tilt_db,
                    q: 0.85,
                    filter_type: sonora_core::BiquadFilterType::Peaking,
                });
                cmd.apply_eq_command(EqBandCommand::SetParametricBand {
                    channel: sonora_core::EqChannel::RightOrSide,
                    band: 3,
                    freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[3],
                    gain_db: tilt_db,
                    q: 0.85,
                    filter_type: sonora_core::BiquadFilterType::Peaking,
                });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::BassEq => {
                cmd.apply_eq_command(EqBandCommand::SetGraphicBand {
                    band: 1,
                    gain_db: (v - 0.5) * 24.0,
                });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::TrebleEq => {
                cmd.apply_eq_command(EqBandCommand::SetGraphicBand {
                    band: 8,
                    gain_db: (v - 0.5) * 24.0,
                });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::GraphicEqBand(band) => {
                cmd.apply_eq_command(EqBandCommand::SetGraphicBand {
                    band,
                    gain_db: (v - 0.5) * 24.0,
                });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::GraphicFader { channel, band } => {
                let iso = if band < 7 {
                    SEQ_7_TO_ISO_10_IDX[band]
                } else {
                    band.min(9)
                };
                cmd.apply_eq_command(EqBandCommand::SetGraphicBandChannel {
                    channel,
                    band: iso,
                    gain_db: (v - 0.5) * 24.0,
                });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::StepGraphicEq { band, up } => {
                let iso = SEQ_7_TO_ISO_10_IDX[band.min(6)];
                let delta = if up { 2.0 } else { -2.0 };
                let next_g = (cmd.graphic_band_db(iso) + delta).clamp(-12.0, 12.0);
                cmd.apply_eq_command(EqBandCommand::SetGraphicBandChannel {
                    channel: EqChannel::StereoLinked,
                    band: iso,
                    gain_db: next_g,
                });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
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
                cmd.apply_eq_command(EqBandCommand::SetGraphicBandChannel {
                    channel: self.eq_cursor_channel,
                    band: b,
                    gain_db: next_g,
                });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::CursorRule => {
                let freq_hz = 20.0 * 1000.0_f32.powf(v);
                cmd.apply_eq_command(EqBandCommand::SetParametricBand {
                    channel: EqChannel::StereoLinked,
                    band: 2,
                    freq_hz,
                    gain_db: 3.0,
                    q: 2.2,
                    filter_type: sonora_core::BiquadFilterType::Peaking,
                });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::SelectEqChannel(ch) => {
                self.eq_cursor_channel = ch;
            }
            ControlAction::EqFlat => {
                for b in 0..10 {
                    cmd.apply_eq_command(EqBandCommand::SetGraphicBandChannel {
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
                    cmd.apply_eq_command(EqBandCommand::SetParametricBand {
                        channel: EqChannel::StereoLinked,
                        band: b,
                        freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[b],
                        gain_db: 0.0,
                        q: 0.70710677,
                        filter_type: ft,
                    });
                }
                cmd.set_dsp_bypass(false);
                self.state.dsp_bypass = false;
            }
            ControlAction::EqReverse => {
                for b in 0..10 {
                    let gl = cmd.graphic_band_channel_db(EqChannel::LeftOrMid, b);
                    let gr = cmd.graphic_band_channel_db(EqChannel::RightOrSide, b);
                    cmd.apply_eq_command(EqBandCommand::SetGraphicBandChannel {
                        channel: EqChannel::LeftOrMid,
                        band: b,
                        gain_db: (-gl).clamp(-12.0, 12.0),
                    });
                    cmd.apply_eq_command(EqBandCommand::SetGraphicBandChannel {
                        channel: EqChannel::RightOrSide,
                        band: b,
                        gain_db: (-gr).clamp(-12.0, 12.0),
                    });
                }
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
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
                        self.dbfb_toggle = true;
                        [7.0, 5.5, 2.5, -1.0, -2.5, -1.5, 1.5, 3.5, 5.0, 5.5]
                    }
                };
                for (b, &g) in curve.iter().enumerate() {
                    cmd.apply_eq_command(EqBandCommand::SetGraphicBandChannel {
                        channel: EqChannel::StereoLinked,
                        band: b,
                        gain_db: g,
                    });
                }
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::JogShuttle => {
                for i in 0..10 {
                    let g = ((v - 0.5) * 16.0 * ((i as f32 / 4.5) - 1.0)).clamp(-12.0, 12.0);
                    cmd.apply_eq_command(EqBandCommand::SetGraphicBandChannel {
                        channel: EqChannel::StereoLinked,
                        band: i,
                        gain_db: g,
                    });
                }
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::ParametricEqBand(band) => {
                let idx = band.min(4);
                let ft = match idx {
                    0 => sonora_core::BiquadFilterType::LowShelf,
                    4 => sonora_core::BiquadFilterType::HighShelf,
                    _ => sonora_core::BiquadFilterType::Peaking,
                };
                cmd.apply_eq_command(EqBandCommand::SetParametricBand {
                    channel: sonora_core::EqChannel::StereoLinked,
                    band: idx,
                    freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[idx],
                    gain_db: (v - 0.5) * 24.0,
                    q: 0.85,
                    filter_type: ft,
                });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::StepVolumeUp | ControlAction::StepVolumeDown => {
                let delta = if matches!(action, ControlAction::StepVolumeUp) {
                    0.08
                } else {
                    -0.08
                };
                self.master_volume_norm = (self.master_volume_norm + delta).clamp(0.0, 1.0);
                cmd.set_reverb_wet(self.master_volume_norm * 0.55);
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::StepBassUp | ControlAction::StepBassDown => {
                let delta = if matches!(action, ControlAction::StepBassUp) {
                    2.5
                } else {
                    -2.5
                };
                let next_g = (cmd.graphic_band_db(1) + delta).clamp(-12.0, 12.0);
                cmd.apply_eq_command(EqBandCommand::SetGraphicBand {
                    band: 1,
                    gain_db: next_g,
                });
                let next_p = (cmd.parametric_band_l(0).gain_db + delta).clamp(-12.0, 12.0);
                cmd.apply_eq_command(EqBandCommand::SetParametricBand {
                    channel: sonora_core::EqChannel::StereoLinked,
                    band: 0,
                    freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[0],
                    gain_db: next_p,
                    q: 0.85,
                    filter_type: sonora_core::BiquadFilterType::LowShelf,
                });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::StepTrebleUp | ControlAction::StepTrebleDown => {
                let delta = if matches!(action, ControlAction::StepTrebleUp) {
                    2.5
                } else {
                    -2.5
                };
                let next_g = (cmd.graphic_band_db(8) + delta).clamp(-12.0, 12.0);
                cmd.apply_eq_command(EqBandCommand::SetGraphicBand {
                    band: 8,
                    gain_db: next_g,
                });
                let next_p = (cmd.parametric_band_l(4).gain_db + delta).clamp(-12.0, 12.0);
                cmd.apply_eq_command(EqBandCommand::SetParametricBand {
                    channel: sonora_core::EqChannel::StereoLinked,
                    band: 4,
                    freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[4],
                    gain_db: next_p,
                    q: 0.85,
                    filter_type: sonora_core::BiquadFilterType::HighShelf,
                });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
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
                cmd.apply_eq_command(EqBandCommand::SetParametricBand {
                    channel: sonora_core::EqChannel::StereoLinked,
                    band: idx,
                    freq_hz: sonora_core::DEFAULT_PARAMETRIC_5_FREQS_HZ[idx],
                    gain_db: next_p,
                    q: 0.85,
                    filter_type: ft,
                });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
            ControlAction::ToggleBypass => {
                if !self.state.dsp_bypass {
                    self.state.latch_panic_bypass();
                    self.audio.trigger_panic_bypass();
                } else {
                    self.state.dsp_bypass = false;
                    cmd.set_dsp_bypass(false);
                }
            }
            ControlAction::SelectVenue(venue) => {
                let params = venue.default_params();
                self.state.soundfield = params;
                self.state.dsp_bypass = venue == SoundfieldVenue::Bypass;
                cmd.set_soundfield(params);
                if venue != SoundfieldVenue::Bypass {
                    cmd.set_reverb_wet(0.28);
                }
            }
            ControlAction::ToggleDbfb => {
                self.dbfb_toggle = !self.dbfb_toggle;
                cmd.set_dbfb(self.dbfb_toggle, if self.dbfb_toggle { 6.5 } else { 0.0 });
                if self.dbfb_toggle {
                    self.state.dsp_bypass = false;
                }
            }
            ControlAction::ToggleSurround => {
                let next_on = cmd.soundfield_venue() == SoundfieldVenue::Bypass;
                let venue = if next_on {
                    SoundfieldVenue::Hall1
                } else {
                    SoundfieldVenue::Bypass
                };
                let params = venue.default_params();
                self.state.soundfield = params;
                cmd.set_soundfield(params);
                cmd.set_reverb_wet(if next_on { 0.30 } else { 0.0 });
                self.state.dsp_bypass = cmd.is_dsp_bypassed();
            }
        }
        self.ui_state.dsp_bypass = cmd.is_dsp_bypassed();
    }

    /// Pulls the latest wait-free `AudioFrameSnapshot`, routes it through the 60s DVR ring and
    /// Ghost Reference DNA comparator, and uploads the active (live or scrubbed) frame to GPU Group 0.
    pub fn tick_frame(&mut self) -> &AudioFrameSnapshot {
        let mut live_snap = self.audio.read_snapshot().clone();
        if live_snap.now_playing_len == 0 {
            if let Some(slot) = self.audio.now_playing_slot() {
                let (bytes, len) = slot.read();
                if len > 0 {
                    live_snap.set_now_playing_bytes(bytes, len);
                }
            }
        }
        if self.dvr.is_live() {
            self.ghost_ref.ingest_live_snapshot(&live_snap);
        }
        let active = self.dvr.ingest_frame(&live_snap).clone();
        self.last_snapshot = active;
        self.ui_state.dsp_bypass = self.dsp_command().is_dsp_bypassed();
        self.ui_state.dvr = self.dvr.timeline_view(self.ui_state.dvr.hover_datum_zone);
        self.ui_state.ghost_ref = self.ghost_ref.evaluate(&self.last_snapshot);
        self.ui_state.explode_t = if self.exploded_view { 1.0 } else { 0.0 };
        if let Some(gpu) = self.gpu.as_mut() {
            gpu.upload_snapshot(&self.last_snapshot);
        }
        &self.last_snapshot
    }
}


#[cfg(test)]
mod tests;
