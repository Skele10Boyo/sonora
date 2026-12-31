use std::time::Instant;

use sonora_core::{
    GhostReferenceMode, PresentationMode, TestSignalMode,
};
use sonora_presets::PRESET_CATALOG;
use sonora_render::{
    apply_magnetic_center_detent, control_default_norm,
    control_is_bipolar, ray_intersect_controls_offset,
    ControlAction, ControlKinematicsKind, ControlSpringReset,
    FaceplateButtonCommand,
};
use sonora_ui::{
    audio_dropdown_visible_rows, compute_studio_layout, db_to_gain_norm, dvr_scrub_norm_at, gain_norm_at, gain_norm_to_db, hit_test_studio_ui, StudioUiHitTarget, VaultTechFilter, DSP_DRAWER_VENUES,
};
use winit::event::{ElementState, MouseButton, MouseScrollDelta};
use winit::window::CursorIcon;

use crate::app_state::WindowedState;

pub(crate) fn handle_cursor_moved(st: &mut WindowedState, nx: f32, ny: f32) {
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
                } else if let Some(bay) = st.dragging_faceplate_bay {
                    if st.renderer.is_bay_faceplate_dragging(bay) {
                        let (local_x, bay_w) = st.renderer.bay_viewport_and_local_x(
                            bay,
                            st.surface_cfg.width,
                            nx,
                        );
                        let out = st.renderer.on_bay_faceplate_pointer_drag(
                            bay,
                            bay_w,
                            st.surface_cfg.height,
                            local_x,
                            ny,
                            dx,
                            dy,
                        );
                        st.apply_faceplate_effects_for_bay(bay, out.effects);
                        st.window.set_cursor(CursorIcon::Pointer);
                    } else {
                        st.dragging_faceplate_bay = None;
                    }
                } else if let Some((bay, k_idx, raw_val)) = st.active_fp2d_knob {
                    let next_v = (raw_val - dy * 0.006 + dx * 0.002).clamp(0.0, 1.0);
                    st.active_fp2d_knob = Some((bay, k_idx, next_v));
                    if k_idx < 3 {
                        let mut arr = st.current_window_custom_params_for_bay(bay);
                        arr[k_idx] = next_v;
                        st.apply_window_custom_params_for_bay(bay, arr, true);
                    } else {
                        st.set_input_gain_db_live(gain_norm_to_db(next_v));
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

                    let over_interactive = if ui_hit.is_some() {
                        st.renderer.clear_faceplate_hover();
                        st.renderer.hovered_fp_knob = -1;
                        st.renderer.hovered_fp_btn = -1;
                        if let Some(ref mut sb) = st.renderer.secondary_bay {
                            sb.hovered_fp_knob = -1;
                            sb.hovered_fp_btn = -1;
                        }
                        true
                    } else if !st.ui_state.has_open_drawer() {
                        if let Some((bay, local_x, bay_w)) =
                            st.renderer.resolve_pointer_bay(st.surface_cfg.width, nx)
                        {
                            if st.renderer.bay_has_active_faceplate(bay) {
                                st.renderer.hovered_fp_knob = -1;
                                st.renderer.hovered_fp_btn = -1;
                                if let Some(ref mut sb) = st.renderer.secondary_bay {
                                    sb.hovered_fp_knob = -1;
                                    sb.hovered_fp_btn = -1;
                                }
                                st.renderer.on_faceplate_hover(
                                    st.surface_cfg.width,
                                    st.surface_cfg.height,
                                    nx,
                                    ny,
                                )
                            } else {
                                let fp_knob = st.renderer.hit_test_bay_faceplate_knob(
                                    bay,
                                    bay_w,
                                    st.surface_cfg.height,
                                    local_x,
                                    ny,
                                );
                                let fp_btn = st
                                    .renderer
                                    .hit_test_bay_faceplate_button(
                                        bay,
                                        bay_w,
                                        st.surface_cfg.height,
                                        local_x,
                                        ny,
                                    )
                                    .map(|(idx, _)| idx);
                                match bay {
                                    sonora_core::BayFocus::Left => {
                                        st.renderer.hovered_fp_knob =
                                            fp_knob.map(|i| i as i32).unwrap_or(-1);
                                        st.renderer.hovered_fp_btn =
                                            fp_btn.map(|i| i as i32).unwrap_or(-1);
                                        if let Some(ref mut sb) = st.renderer.secondary_bay {
                                            sb.hovered_fp_knob = -1;
                                            sb.hovered_fp_btn = -1;
                                        }
                                    }
                                    sonora_core::BayFocus::Right => {
                                        st.renderer.hovered_fp_knob = -1;
                                        st.renderer.hovered_fp_btn = -1;
                                        if let Some(ref mut sb) = st.renderer.secondary_bay {
                                            sb.hovered_fp_knob =
                                                fp_knob.map(|i| i as i32).unwrap_or(-1);
                                            sb.hovered_fp_btn =
                                                fp_btn.map(|i| i as i32).unwrap_or(-1);
                                        }
                                    }
                                }
                                fp_knob.is_some() || fp_btn.is_some()
                            }
                        } else {
                            st.renderer.clear_faceplate_hover();
                            st.renderer.hovered_fp_knob = -1;
                            st.renderer.hovered_fp_btn = -1;
                            if let Some(ref mut sb) = st.renderer.secondary_bay {
                                sb.hovered_fp_knob = -1;
                                sb.hovered_fp_btn = -1;
                            }
                            false
                        }
                    } else {
                        st.renderer.clear_faceplate_hover();
                        st.renderer.hovered_fp_knob = -1;
                        st.renderer.hovered_fp_btn = -1;
                        if let Some(ref mut sb) = st.renderer.secondary_bay {
                            sb.hovered_fp_knob = -1;
                            sb.hovered_fp_btn = -1;
                        }
                        false
                    };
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

pub(crate) fn handle_mouse_input(
    st: &mut WindowedState,
    state: ElementState,
    button: MouseButton,
) {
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
                                        let cur = st.focused_preset_index();
                                        let next = cur
                                            .checked_sub(1)
                                            .unwrap_or(PRESET_CATALOG.len() - 1);
                                        st.switch_preset(next);
                                    }
                                    StudioUiHitTarget::NextPreset => {
                                        st.switch_preset(st.focused_preset_index() + 1);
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
                                        let pid = PRESET_CATALOG[st.focused_preset_index()].id;
                                        st.toggle_favorite_by_id(pid);
                                    }
                                    StudioUiHitTarget::BayFocusLeft => {
                                        st.set_bay_focus(sonora_core::BayFocus::Left);
                                    }
                                    StudioUiHitTarget::BayFocusRight => {
                                        st.set_bay_focus(sonora_core::BayFocus::Right);
                                    }
                                    StudioUiHitTarget::DualBayToggle => {
                                        st.toggle_dual_bay();
                                    }
                                    StudioUiHitTarget::StripModeToggle => {
                                        st.toggle_strip_mode();
                                    }
                                    StudioUiHitTarget::ViewModeToggle => {
                                        st.toggle_presentation_mode();
                                    }
                                    StudioUiHitTarget::ViewFaceplate => {
                                        st.set_presentation_mode_for_bay(
                                            st.effective_bay_focus(),
                                            PresentationMode::FrontFaceplate2D,
                                        );
                                    }
                                    StudioUiHitTarget::ViewBare => {
                                        st.set_presentation_mode_for_bay(
                                            st.effective_bay_focus(),
                                            PresentationMode::BareSpectrum,
                                        );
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

                            // 2D Front Faceplate rotary knobs & tactile buttons (simultaneous Left & Right bays)
                            if !consumed_ui {
                                if let Some((bay, local_x, bay_w)) =
                                    st.renderer.resolve_pointer_bay(st.surface_cfg.width, px)
                                {
                                    if st.dual_bay_enabled && st.renderer.active_scene.is_none() {
                                        st.set_bay_focus(bay);
                                    }
                                    if st.renderer.bay_has_active_faceplate(bay) {
                                        let out = st.renderer.on_bay_faceplate_pointer_down(
                                            bay,
                                            bay_w,
                                            st.surface_cfg.height,
                                            local_x,
                                            py,
                                        );
                                        if out.consumed {
                                            consumed_ui = true;
                                            st.dragging_faceplate_bay = st
                                                .renderer
                                                .is_bay_faceplate_dragging(bay)
                                                .then_some(bay);
                                            st.apply_faceplate_effects_for_bay(bay, out.effects);
                                        }
                                    } else if let Some(k_idx) = st.renderer.hit_test_bay_faceplate_knob(
                                        bay,
                                        bay_w,
                                        st.surface_cfg.height,
                                        local_x,
                                        py,
                                    ) {
                                        consumed_ui = true;
                                        let now = Instant::now();
                                        let is_double =
                                            st.last_fp_knob_click.is_some_and(|(prev, pb, pk)| {
                                                pb == bay
                                                    && pk == k_idx
                                                    && now.duration_since(prev).as_millis() < 300
                                            });
                                        st.last_fp_knob_click = Some((now, bay, k_idx));
                                        if is_double {
                                            if k_idx < 3 {
                                                let p = &PRESET_CATALOG[st.preset_index_for_bay(bay)];
                                                if let Some(desc) = p.params.get(k_idx) {
                                                    let def_n = desc
                                                        .kind
                                                        .to_normalized(desc.kind.default_value());
                                                    let mut arr =
                                                        st.current_window_custom_params_for_bay(bay);
                                                    arr[k_idx] = def_n;
                                                    st.apply_window_custom_params_for_bay(
                                                        bay, arr, true,
                                                    );
                                                }
                                            } else {
                                                st.set_input_gain_db_live(0.0);
                                            }
                                            st.save_studio_visual_config();
                                        } else {
                                            let cur_v = if k_idx < 3 {
                                                st.current_window_custom_params_for_bay(bay)[k_idx]
                                            } else {
                                                db_to_gain_norm(st.ui_state.input_gain_db)
                                            };
                                            st.active_fp2d_knob = Some((bay, k_idx, cur_v));
                                        }
                                    } else if let Some((_b_idx, btn_cmd)) =
                                        st.renderer.hit_test_bay_faceplate_button(
                                            bay,
                                            bay_w,
                                            st.surface_cfg.height,
                                            local_x,
                                            py,
                                        )
                                    {
                                        consumed_ui = true;
                                        match btn_cmd {
                                            FaceplateButtonCommand::SwitchBareSpectrum => {
                                                st.toggle_presentation_mode_for_bay(bay);
                                            }
                                            FaceplateButtonCommand::ToggleDbfb => {
                                                st.apply_control(ControlAction::ToggleDbfb, 1.0);
                                            }
                                            FaceplateButtonCommand::ToggleBypass => {
                                                st.apply_control(ControlAction::ToggleBypass, 1.0);
                                            }
                                            FaceplateButtonCommand::ResetParams => {
                                                let prev_focus = st.active_bay_focus;
                                                st.active_bay_focus = bay;
                                                st.reset_active_preset_params();
                                                st.active_bay_focus = prev_focus;
                                                st.sync_focused_bay_to_ui_state();
                                            }
                                            _ => {}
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

                            // Effortless drag-to-move on any bare bezel/margin area in F10 Strip Mode
                            if !consumed_ui
                                && st.strip_mode != sonora_app::StripDockMode::Off
                                && st.active_control.is_none()
                                && st.active_spring_reset.is_none()
                            {
                                if st.window.drag_window().is_ok() {
                                    st.left_down = false;
                                }
                            }
                        } else {
                            let was_fp_drag = st.renderer.is_faceplate_dragging();
                            let was_bay_drag = st.dragging_faceplate_bay.take().is_some();
                            st.renderer.on_faceplate_pointer_up();
                            if st.dragging_gain
                                || st.active_fp2d_knob.is_some()
                                || was_fp_drag
                                || was_bay_drag
                            {
                                st.save_studio_visual_config();
                            }
                            st.dvr_dragging = false;
                            st.dragging_gain = false;
                            st.active_fp2d_knob = None;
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

pub(crate) fn handle_mouse_wheel(st: &mut WindowedState, delta: MouseScrollDelta) {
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
