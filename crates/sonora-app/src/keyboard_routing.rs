use std::time::Instant;

use sonora_core::{
    KeyEvent as CoreKeyEvent, PresentationMode,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{
    project_control_anchor_offset, project_watchmaker_tier_anchors,
};
use sonora_ui::{
    db_to_gain_norm, dock_faceplate_offset_px, WatchmakerTierCallout,
};
use winit::event_loop::ActiveEventLoop;
use winit::keyboard::{KeyCode, PhysicalKey};

use crate::app_state::WindowedState;

pub(crate) fn handle_keyboard_pressed(
    st: &mut WindowedState,
    _event_loop: &ActiveEventLoop,
    event: winit::event::KeyEvent,
) {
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
                    // F10 / Shift+F10 / Ctrl+F10 chromeless always-on-top Hardware Strip Mode
                    if code == KeyCode::F10 {
                        if ctrl && !shift && !alt && !meta {
                            st.toggle_strip_click_through();
                        } else if shift && !ctrl && !alt && !meta {
                            st.flip_strip_edge();
                        } else if !ctrl && !shift && !alt && !meta {
                            st.toggle_strip_mode();
                        }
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
                                let pid = PRESET_CATALOG[st.focused_preset_index()].id;
                                st.toggle_favorite_by_id(pid);
                            }
                            KeyCode::KeyB if !ctrl && !alt && !meta && !shift => {
                                st.toggle_presentation_mode();
                            }
                            KeyCode::KeyS if !ctrl && !alt && !meta && !shift => {
                                st.toggle_dual_bay();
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
                            KeyCode::BracketRight => st.switch_preset(st.focused_preset_index() + 1),
                            KeyCode::BracketLeft => {
                                let cur = st.focused_preset_index();
                                let next = cur.checked_sub(1).unwrap_or(PRESET_CATALOG.len() - 1);
                                st.switch_preset(next);
                            }
                            _ => {}
                        }
                    }
                }
}

pub(crate) fn handle_redraw(st: &mut WindowedState) {
                let now = Instant::now();
                let dt = now.duration_since(st.last_frame).as_secs_f32().min(0.1);
                st.last_frame = now;
                let mut raw_snap = st.audio.read_snapshot().clone();
                if raw_snap.now_playing_len == 0 {
                    if let Some(slot) = st.audio.now_playing_slot() {
                        let (bytes, len) = slot.read();
                        if len > 0 {
                            raw_snap.set_now_playing_bytes(bytes, len);
                        }
                    }
                }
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

                let compact_strip =
                    st.strip_mode != sonora_app::StripDockMode::Off || st.surface_cfg.height < 500;
                st.ui_state.strip_mode_active = st.strip_mode != sonora_app::StripDockMode::Off;
                st.ui_state.compact_strip_auto_hide = compact_strip;
                st.ui_state.dual_bay_enabled = st.dual_bay_enabled;
                st.ui_state.active_bay_focus = st.effective_bay_focus();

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

                let left_bespoke_fp = st.left_presentation_mode == PresentationMode::FrontFaceplate2D
                    && PRESET_CATALOG[st.preset_index % PRESET_CATALOG.len()].has_bespoke_faceplate;
                let right_bespoke_fp = st.dual_bay_enabled
                    && st.right_presentation_mode == PresentationMode::FrontFaceplate2D
                    && PRESET_CATALOG[st.right_preset_index % PRESET_CATALOG.len()]
                        .has_bespoke_faceplate;
                st.renderer.top_bar_inset_px = if compact_strip {
                    0.0
                } else if left_bespoke_fp || right_bespoke_fp {
                    let op = if st.ui_state.top_bar_pinned {
                        1.0
                    } else {
                        st.ui_state.bar_opacity
                    };
                    dock_faceplate_offset_px(st.ui_state.eff_dpi(), op)
                } else {
                    0.0
                };
                st.renderer.custom_param_norms =
                    st.current_window_custom_params_for_bay(sonora_core::BayFocus::Left);
                st.renderer.input_gain_norm = db_to_gain_norm(st.ui_state.input_gain_db);
                st.renderer.presentation_mode = st.left_presentation_mode;
                if st.dual_bay_enabled {
                    st.renderer
                        .set_right_presentation_mode(st.right_presentation_mode);
                    st.renderer.set_right_custom_param_norms(
                        st.current_window_custom_params_for_bay(sonora_core::BayFocus::Right),
                    );
                }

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
