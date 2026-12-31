use crate::app_state::format_window_params;

use sonora_core::{
    EqChannel, SEQ_7_TO_ISO_10_IDX,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{
    apply_magnetic_center_detent,
    ControlAction,
};
use sonora_ui::{
    compute_studio_layout,
    dsp_eq_band_rect,
    tuning_param_slider_rect_dpi,
};

use crate::app_state::WindowedState;

impl WindowedState {
    pub(crate) fn update_eq_band_at(&mut self, band: usize, cursor_y: f32) {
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

    pub(crate) fn update_slider_at(&mut self, slider_idx: usize, cursor_x: f32) {
        let bay = self.effective_bay_focus();
        let p = &PRESET_CATALOG[self.preset_index_for_bay(bay)];
        let layout = compute_studio_layout(self.surface_cfg.width, self.surface_cfg.height, &self.ui_state);
        if let Some(tr) = layout.tuning_drawer_rect {
            let track = tuning_param_slider_rect_dpi(tr, slider_idx, self.ui_state.eff_dpi());
            let norm = ((cursor_x - track.x) / track.w.max(1.0)).clamp(0.0, 1.0);
            if p.params.get(slider_idx).is_some() {
                let mut arr = self.current_window_custom_params_for_bay(bay);
                if slider_idx < 3 {
                    arr[slider_idx] = norm;
                    self.apply_window_custom_params_for_bay(bay, arr, false);
                } else {
                    let desc = &p.params[slider_idx];
                    let val = desc.kind.from_normalized(norm);
                    let vals = match bay {
                        sonora_core::BayFocus::Left => &mut self.active_param_values,
                        sonora_core::BayFocus::Right => &mut self.right_param_values,
                    };
                    if let Some(slot) = vals.iter_mut().find(|(k, _)| *k == desc.id) {
                        slot.1 = val;
                    }
                    self.ui_state.tuning_params = format_window_params(p, vals);
                }
            }
        }
    }

    pub(crate) fn apply_control(&mut self, action: ControlAction, norm: f32) {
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
