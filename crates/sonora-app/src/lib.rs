use sonora_audio::{DspCommandHandle, EqBandCommand, SonoraAudioRuntime, SynthSignalMode};
use sonora_core::{
    AcousticDvrRing, AudioFrameSnapshot, DspChainState, EqChannel, GhostReferenceState,
    GlobalCommand, GlobalShortcutRouter, KeyEvent, PresetMetadata, PresetParamValue,
    SoundfieldVenue, StudioPlinthProfile, TripodOrbitCamera, SEQ_7_TO_ISO_10_IDX,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{ControlAction, HeadlessRenderContext, SonoraRenderer};
use sonora_ui::StudioUiState;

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
/// - `StudioUiState` (`Shift+A` tuning console, `V` 7-Realm Atlas, `E` 7-mode EQ overlay)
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
    pub active_param_values: Vec<(&'static str, PresetParamValue)>,
    pub dvr: AcousticDvrRing,
    pub ghost_ref: GhostReferenceState,
    pub exploded_view: bool,
    last_snapshot: AudioFrameSnapshot,
    dbfb_toggle: bool,
}

impl SonoraApp {
    /// Always boots in `SOURCE DIRECT (DRY)` even when `persisted_session` is wet.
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
        let ui_state = StudioUiState {
            preset_id: preset.id.into(),
            preset_index: 0,
            preset_title: preset.title.into(),
            preset_realm: preset.realm,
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
        let live_snap = self.audio.read_snapshot().clone();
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
mod tests {
    use super::*;
    use sonora_core::{GhostReferenceMode, SoundfieldVenue, SOURCE_DIRECT_LABEL};

    #[test]
    fn app_cold_boots_dry_even_with_wet_persisted_session() {
        let mut wet = DspChainState::default();
        wet.dsp_bypass = false;
        wet.reverb_wet = 0.5;
        wet.dbfb_enabled = true;
        wet.dbfb_gain_db = 8.0;
        wet.graphic_eq_db = [6.0; 10];
        wet.soundfield = SoundfieldVenue::Hall1.default_params();

        let app = SonoraApp::new_headless(48_000, SynthSignalMode::ReferenceMasterMix, Some(&wet), false);
        assert!(app.state.is_source_direct_dry());
        assert_eq!(app.operating_label(), SOURCE_DIRECT_LABEL);
        assert!(app.dsp_command().is_dsp_bypassed());
    }

    #[test]
    fn app_shift_b_latches_dry_and_uploads_group0() {
        let mut app = SonoraApp::new_headless(48_000, SynthSignalMode::ReferenceMasterMix, None, false);
        app.dsp_command().set_soundfield(SoundfieldVenue::Hall1.default_params());
        app.dsp_command().set_reverb_wet(0.45);
        app.dsp_command().set_dbfb(true, 6.0);
        app.dsp_command().apply_eq_command(EqBandCommand::SetGraphicBand {
            band: 0,
            gain_db: 9.0,
        });

        let mut buf = [[0.0_f32; 2]; 2048];
        app.audio.pump_headless_synth(&mut buf);
        let wet_snap = app.tick_frame().clone();
        assert!(!wet_snap.dsp_bypass);
        assert!(wet_snap.all_floats_finite());

        assert_eq!(
            app.handle_key_event(KeyEvent::shift_b()),
            Some(GlobalCommand::PanicBypassSourceDirect)
        );
        assert!(app.state.is_source_direct_dry());
        assert!(app.dsp_command().is_dsp_bypassed());

        let mut tail = [[0.0_f32; 2]; 512];
        app.audio.pump_headless_buffer(&mut tail);
        assert_eq!(tail[511], [0.0, 0.0]);
        let dry_snap = app.tick_frame();
        assert!(dry_snap.dsp_bypass);
        assert!(dry_snap.all_floats_finite());
    }

    #[test]
    fn app_shift_l_cycles_four_plinths_without_altering_dry_audio() {
        let mut app = SonoraApp::new_headless(48_000, SynthSignalMode::ReferenceMasterMix, None, false);
        assert_eq!(app.studio_plinth, StudioPlinthProfile::ObsidianSlate);
        assert!(app.state.is_source_direct_dry());

        let expected = [
            StudioPlinthProfile::KissatenWalnut,
            StudioPlinthProfile::CleanroomTitanium,
            StudioPlinthProfile::OledMidnightVoid,
            StudioPlinthProfile::ObsidianSlate,
        ];
        for exp in expected {
            assert_eq!(
                app.handle_key_event(KeyEvent::shift_l()),
                Some(GlobalCommand::CycleStudioPlinth)
            );
            assert_eq!(app.studio_plinth, exp);
            assert!(app.state.is_source_direct_dry());
            assert!(app.dsp_command().is_dsp_bypassed());
        }
    }

    #[test]
    fn app_wave19_dvr_ghost_ref_and_explode_preserve_source_direct() {
        let mut app = SonoraApp::new_headless(48_000, SynthSignalMode::ReferenceMasterMix, None, false);
        let mut buf = [[0.0_f32; 2]; 1024];
        for _ in 0..5 {
            app.audio.pump_headless_synth(&mut buf);
            let _ = app.tick_frame();
        }
        assert_eq!(app.dvr.len(), 5);
        assert!(app.dvr.is_live());

        app.toggle_dvr_freeze();
        assert!(!app.dvr.is_live());
        app.step_dvr(-2);
        assert_eq!(app.dvr.cursor_frames_back(), 2);
        let frozen_seq = app.tick_frame().frame_seq;
        // Pushing while frozen must not advance displayed historical frame
        app.audio.pump_headless_synth(&mut buf);
        assert_eq!(app.tick_frame().frame_seq, frozen_seq);
        app.resume_dvr_live();
        assert!(app.dvr.is_live());

        assert_eq!(
            app.handle_key_event(KeyEvent::ctrl_r()),
            Some(GlobalCommand::CycleGhostReference)
        );
        assert_eq!(app.ghost_ref.mode(), GhostReferenceMode::HarmanNeutralMaster);
        assert_eq!(
            app.handle_key_event(KeyEvent::shift_r()),
            Some(GlobalCommand::CaptureGhostReference)
        );
        assert_eq!(app.ghost_ref.mode(), GhostReferenceMode::CapturedLiveTrack);
        assert!(app.ghost_ref.has_captured());
        assert!(app.toggle_exploded_view());
        assert_eq!(app.ui_state.explode_t, 1.0);
        assert!(app.state.is_source_direct_dry());
        assert!(app.dsp_command().is_dsp_bypassed());
    }
}
