use std::path::Path;

use sonora_core::{
    DspChainState, HardwareDisplayKind, PresetMetadata, PresetParamValue, PresentationMode,
    SceneEngineKind,
};

use crate::displays::{DiegeticBounceLight, HardwareDisplayCompute};
use crate::dual_bay::{SecondaryDisplayRuntime, SecondaryRenderBay};
use crate::faceplates::create_bespoke_faceplate;
use crate::quality::QualityProfile;

use crate::renderer::SonoraRenderer;

impl SonoraRenderer {
    /// Loads any `PresetMetadata`, releasing the outgoing preset's GPU buffers & textures first
    /// to enforce strict active-only VRAM residency (`<= 35 MB` per preset, `0` byte leak).
    pub fn load_preset(&mut self, preset: &PresetMetadata) -> Result<(), String> {
        self.unload_preset();
        self.active_preset_meta = Some(*preset);
        self.active_engine = preset.engine;
        self.active_display = preset.display_kind;
        self.custom_param_norms = [0.5; 3];
        for (i, desc) in preset.params.iter().take(3).enumerate() {
            self.custom_param_norms[i] = desc.kind.to_normalized(desc.kind.default_value()).clamp(0.0, 1.0);
        }

        let mut preset_bytes = 0u64;
        if preset.display_kind == HardwareDisplayKind::VfdStrD2020 {
            self.displays.reset_vfd_str_params();
        }
        if let Some(fp) = create_bespoke_faceplate(
            preset.id,
            &self.device,
            &self.queue,
            &mut self.decal_cache,
            &self.materials,
        ) {
            preset_bytes = preset_bytes.saturating_add(self.decal_cache.live_vram_bytes());
            self.active_faceplate = Some(fp);
        }
        if preset.display_kind == HardwareDisplayKind::MiniMetersQuad {
            let mut mm = self.minimeters_pipe.create_runtime(&self.device);
            mm.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(mm.vram_bytes);
            self.minimeters_rt = Some(mm);
        } else if preset.display_kind.is_sony_wave01() {
            let mut rt = self
                .wave01_vfd_pipes
                .create_runtime(&self.device, preset.display_kind);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave01_vfd_rt = Some(rt);
        } else if preset.display_kind.is_wave02_vfd() {
            let mut rt = self
                .wave02_vfd_pipes
                .create_runtime(&self.device, preset.display_kind);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave02_vfd_rt = Some(rt);
        } else if preset.display_kind.is_wave03_car_vfd() {
            let mut rt = self
                .wave03_car_pipes
                .create_runtime(&self.device, preset.display_kind);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave03_car_rt = Some(rt);
        } else if preset.display_kind.is_wave04_car_oel() {
            let mut rt = self
                .wave04_car_pipes
                .create_runtime(&self.device, preset.display_kind);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave04_car_rt = Some(rt);
        } else if preset.display_kind.is_wave05_car_vfd() {
            let mut rt = self
                .wave05_car_pipes
                .create_runtime(&self.device, preset.display_kind);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave05_car_rt = Some(rt);
        } else if preset.display_kind.is_wave06_car_vfd() {
            let mut rt = self
                .wave06_car_pipes
                .create_runtime(&self.device, preset.display_kind);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave06_car_rt = Some(rt);
        } else if preset.display_kind.is_wave07_car_vfd() {
            let mut rt = self
                .wave07_car_pipes
                .create_runtime(&self.device, preset.display_kind);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave07_car_rt = Some(rt);
        } else if preset.display_kind.is_wave08_car_display() {
            let mut rt = self
                .wave08_car_pipes
                .create_runtime(&self.device, preset.display_kind);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave08_car_rt = Some(rt);
        } else if preset.display_kind.is_wave09_mastering_display() {
            let mut rt = self
                .wave09_mastering_pipes
                .create_runtime(&self.device, preset.display_kind);
            rt.set_master_volume_norm(self.master_volume_norm);
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave09_mastering_rt = Some(rt);
        } else if preset.display_kind.is_wave10_mastering_display() {
            let mut rt = self.wave10_mastering_pipes.create_runtime(
                &self.device,
                &self.queue,
                preset.display_kind,
            );
            rt.set_master_volume_norm(self.master_volume_norm);
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave10_mastering_rt = Some(rt);
        } else if let Some(mut ctrl) = self.controller_registry.create(
            &self.device,
            &self.queue,
            &self.audio_group0,
            preset.display_kind,
        ) {
            ctrl.set_master_volume_norm(self.master_volume_norm);
            ctrl.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(ctrl.active_vram_bytes());
            self.active_controller = Some(ctrl);
        }

        if let Some(ref mut ctrl) = self.active_controller {
            ctrl.mount(&self.device, &self.queue, None);
        }

        self.vram.active_preset_bytes = preset_bytes;
        self.recompute_vram_budget();
        Ok(())
    }

    /// Loads a preset `.glb`, immediately dropping any outgoing preset's GPU buffers & textures
    /// to enforce active-only VRAM residency (`< 250 MB`).
    pub fn load_preset_glb(&mut self, glb_path: &Path, display: HardwareDisplayKind) -> Result<(), String> {
        self.unload_preset();
        self.active_engine = SceneEngineKind::GlbHardwareDeck;
        self.active_display = display;

        let mut preset_bytes = 0u64;
        if display == HardwareDisplayKind::MiniMetersQuad {
            let mm = self.minimeters_pipe.create_runtime(&self.device);
            preset_bytes = preset_bytes.saturating_add(mm.vram_bytes);
            self.minimeters_rt = Some(mm);
        } else if display.is_sony_wave01() {
            let mut rt = self.wave01_vfd_pipes.create_runtime(&self.device, display);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave01_vfd_rt = Some(rt);
        } else if display.is_wave02_vfd() {
            let mut rt = self.wave02_vfd_pipes.create_runtime(&self.device, display);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave02_vfd_rt = Some(rt);
        } else if display.is_wave03_car_vfd() {
            let mut rt = self.wave03_car_pipes.create_runtime(&self.device, display);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave03_car_rt = Some(rt);
        } else if display.is_wave04_car_oel() {
            let mut rt = self.wave04_car_pipes.create_runtime(&self.device, display);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave04_car_rt = Some(rt);
        } else if display.is_wave05_car_vfd() {
            let mut rt = self.wave05_car_pipes.create_runtime(&self.device, display);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave05_car_rt = Some(rt);
        } else if display.is_wave06_car_vfd() {
            let mut rt = self.wave06_car_pipes.create_runtime(&self.device, display);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave06_car_rt = Some(rt);
        } else if display.is_wave07_car_vfd() {
            let mut rt = self.wave07_car_pipes.create_runtime(&self.device, display);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave07_car_rt = Some(rt);
        } else if display.is_wave08_car_display() {
            let mut rt = self.wave08_car_pipes.create_runtime(&self.device, display);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave08_car_rt = Some(rt);
        } else if display.is_wave09_mastering_display() {
            let mut rt = self.wave09_mastering_pipes.create_runtime(&self.device, display);
            rt.set_master_volume_norm(self.master_volume_norm);
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave09_mastering_rt = Some(rt);
        } else if display.is_wave10_mastering_display() {
            let mut rt = self
                .wave10_mastering_pipes
                .create_runtime(&self.device, &self.queue, display);
            rt.set_master_volume_norm(self.master_volume_norm);
            rt.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(rt.vram_bytes);
            self.wave10_mastering_rt = Some(rt);
        } else if let Some(mut ctrl) =
            self.controller_registry
                .create(&self.device, &self.queue, &self.audio_group0, display)
        {
            ctrl.set_master_volume_norm(self.master_volume_norm);
            ctrl.sync_dsp_state(&self.last_dsp_state);
            preset_bytes = preset_bytes.saturating_add(ctrl.active_vram_bytes());
            self.active_controller = Some(ctrl);
        }

        let disp_view = if let Some(ref ctrl) = self.active_controller {
            ctrl.display_view()
        } else if let Some(ref mm) = self.minimeters_rt {
            &mm.view
        } else if let Some(ref wv) = self.wave01_vfd_rt {
            &wv.view
        } else if let Some(ref wv2) = self.wave02_vfd_rt {
            &wv2.view
        } else if let Some(ref wv3) = self.wave03_car_rt {
            &wv3.view
        } else if let Some(ref wv4) = self.wave04_car_rt {
            &wv4.view
        } else if let Some(ref wv5) = self.wave05_car_rt {
            &wv5.view
        } else if let Some(ref wv6) = self.wave06_car_rt {
            &wv6.view
        } else if let Some(ref wv7) = self.wave07_car_rt {
            &wv7.view
        } else if let Some(ref wv8) = self.wave08_car_rt {
            &wv8.view
        } else if let Some(ref wv9) = self.wave09_mastering_rt {
            &wv9.view
        } else if let Some(ref wv10) = self.wave10_mastering_rt {
            &wv10.view
        } else {
            self.displays.active_view(display)
        };
        let mut scene = self
            .pbr
            .load_glb_scene(&self.device, &self.queue, glb_path, disp_view)?;
        if let Some(ref mut ctrl) = self.active_controller {
            ctrl.mount(&self.device, &self.queue, Some(&mut scene));
        }
        preset_bytes = preset_bytes.saturating_add(scene.vram_bytes);
        self.vram.active_preset_bytes = preset_bytes;
        self.active_scene = Some(scene);
        self.recompute_vram_budget();
        Ok(())
    }

    pub fn unload_preset(&mut self) {
        if let Some(mut ctrl) = self.active_controller.take() {
            ctrl.unmount();
        }
        let _ = self.faceplate_2d.release_sanctuary_target();
        if let Some(mut fp) = self.active_faceplate.take() {
            let _ = fp.release_residency(&self.device);
        }
        self.decal_cache.prune_dead();
        self.displays.reset_state();
        let disp_delta = self.displays.reset_default_resolutions(&self.device);
        self.vram.shared_bytes = (self.vram.shared_bytes as i64 + disp_delta).max(0) as u64;
        self.active_preset_meta = None;
        self.active_scene = None;
        self.sanctuary_rt = None;
        self.wangan_rt = None;
        self.minimeters_rt = None;
        self.wave01_vfd_rt = None;
        self.wave02_vfd_rt = None;
        self.wave03_car_rt = None;
        self.wave04_car_rt = None;
        self.wave05_car_rt = None;
        self.wave06_car_rt = None;
        self.wave07_car_rt = None;
        self.wave08_car_rt = None;
        self.wave09_mastering_rt = None;
        self.wave10_mastering_rt = None;
        self.vram.active_preset_bytes = 0;
        self.recompute_vram_budget();
    }

    pub fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        if let Some(meta) = self.active_preset_meta.as_ref() {
            for &(id, val) in params {
                if let Some((idx, desc)) = meta.params.iter().take(3).enumerate().find(|(_, d)| d.id == id) {
                    self.custom_param_norms[idx] = desc.kind.to_normalized(val).clamp(0.0, 1.0);
                }
            }
        }
        if let Some(ref mut fp) = self.active_faceplate {
            fp.apply_preset_params(params);
        }
        if let Some(ref mut ctrl) = self.active_controller {
            ctrl.apply_preset_params(params);
            return;
        }
        if let Some(ref mut w_rt) = self.wangan_rt {
            w_rt.apply_preset_params(params);
        }
        if let Some(ref mut s_rt) = self.sanctuary_rt {
            s_rt.apply_preset_params(params);
        } else if let Some(ref mut mm_rt) = self.minimeters_rt {
            mm_rt.apply_preset_params(params);
        } else if let Some(ref mut rt) = self.wave01_vfd_rt {
            rt.apply_preset_params(params);
        } else if let Some(ref mut rt) = self.wave02_vfd_rt {
            rt.apply_preset_params(params);
        } else if let Some(ref mut rt) = self.wave03_car_rt {
            rt.apply_preset_params(params);
        } else if let Some(ref mut rt) = self.wave04_car_rt {
            rt.apply_preset_params(params);
        } else if let Some(ref mut rt) = self.wave05_car_rt {
            rt.apply_preset_params(params);
        } else if let Some(ref mut rt) = self.wave06_car_rt {
            rt.apply_preset_params(params);
        } else if let Some(ref mut rt) = self.wave07_car_rt {
            rt.apply_preset_params(params);
        } else if let Some(ref mut rt) = self.wave08_car_rt {
            rt.apply_preset_params(params);
        } else if let Some(ref mut rt) = self.wave09_mastering_rt {
            rt.apply_preset_params(params);
        } else if let Some(ref mut rt) = self.wave10_mastering_rt {
            rt.apply_preset_params(params);
        } else if self.active_display == HardwareDisplayKind::VfdStrD2020 {
            self.displays.apply_preset_params(params);
        }
    }

    pub fn active_diegetic_bounce(&self) -> DiegeticBounceLight {
        if let Some(ref ctrl) = self.active_controller {
            return ctrl.diegetic_bounce();
        }
        if let Some(ref s_rt) = self.sanctuary_rt {
            s_rt.diegetic_bounce()
        } else if let Some(ref mm_rt) = self.minimeters_rt {
            mm_rt.diegetic_bounce()
        } else if let Some(ref rt) = self.wave01_vfd_rt {
            rt.diegetic_bounce()
        } else if let Some(ref rt) = self.wave02_vfd_rt {
            rt.diegetic_bounce()
        } else if let Some(ref rt) = self.wave03_car_rt {
            rt.diegetic_bounce()
        } else if let Some(ref rt) = self.wave04_car_rt {
            rt.diegetic_bounce()
        } else if let Some(ref rt) = self.wave05_car_rt {
            rt.diegetic_bounce()
        } else if let Some(ref rt) = self.wave06_car_rt {
            rt.diegetic_bounce()
        } else if let Some(ref rt) = self.wave07_car_rt {
            rt.diegetic_bounce()
        } else if let Some(ref rt) = self.wave08_car_rt {
            rt.diegetic_bounce()
        } else if let Some(ref rt) = self.wave09_mastering_rt {
            rt.diegetic_bounce()
        } else if let Some(ref rt) = self.wave10_mastering_rt {
            rt.diegetic_bounce()
        } else if self.active_display == HardwareDisplayKind::VfdStrD2020 {
            self.displays.diegetic_bounce()
        } else {
            DiegeticBounceLight::default()
        }
    }

    pub fn active_controller_params(&self) -> Vec<(String, f32)> {
        if let Some(ref ctrl) = self.active_controller {
            return ctrl.debug_param_summary();
        }
        if let Some(ref s_rt) = self.sanctuary_rt {
            s_rt.debug_param_summary()
        } else if let Some(ref mm_rt) = self.minimeters_rt {
            mm_rt.debug_param_summary()
        } else if let Some(ref rt) = self.wave01_vfd_rt {
            rt.debug_param_summary()
        } else if let Some(ref rt) = self.wave02_vfd_rt {
            rt.debug_param_summary()
        } else if let Some(ref rt) = self.wave03_car_rt {
            rt.debug_param_summary()
        } else if let Some(ref rt) = self.wave04_car_rt {
            rt.debug_param_summary()
        } else if let Some(ref rt) = self.wave05_car_rt {
            rt.debug_param_summary()
        } else if let Some(ref rt) = self.wave06_car_rt {
            rt.debug_param_summary()
        } else if let Some(ref rt) = self.wave07_car_rt {
            rt.debug_param_summary()
        } else if let Some(ref rt) = self.wave08_car_rt {
            rt.debug_param_summary()
        } else if let Some(ref rt) = self.wave09_mastering_rt {
            rt.debug_param_summary()
        } else if let Some(ref rt) = self.wave10_mastering_rt {
            rt.debug_param_summary()
        } else if self.active_display == HardwareDisplayKind::VfdStrD2020 {
            self.displays.debug_param_summary()
        } else {
            Vec::new()
        }
    }

    pub fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.last_dsp_state = state.clone();
        self.displays.sync_dsp_state(state);
        if let Some(ref mut mm_rt) = self.minimeters_rt {
            mm_rt.sync_dsp_state(state);
        }
        if let Some(ref mut rt) = self.wave01_vfd_rt {
            rt.sync_dsp_state(state);
        }
        if let Some(ref mut rt2) = self.wave02_vfd_rt {
            rt2.sync_dsp_state(state);
        }
        if let Some(ref mut rt3) = self.wave03_car_rt {
            rt3.sync_dsp_state(state);
        }
        if let Some(ref mut rt4) = self.wave04_car_rt {
            rt4.sync_dsp_state(state);
        }
        if let Some(ref mut rt5) = self.wave05_car_rt {
            rt5.sync_dsp_state(state);
        }
        if let Some(ref mut rt6) = self.wave06_car_rt {
            rt6.sync_dsp_state(state);
        }
        if let Some(ref mut rt7) = self.wave07_car_rt {
            rt7.sync_dsp_state(state);
        }
        if let Some(ref mut rt8) = self.wave08_car_rt {
            rt8.sync_dsp_state(state);
        }
        if let Some(ref mut rt9) = self.wave09_mastering_rt {
            rt9.sync_dsp_state(state);
        }
        if let Some(ref mut rt10) = self.wave10_mastering_rt {
            rt10.sync_dsp_state(state);
        }
        if let Some(ref mut ctrl) = self.active_controller {
            ctrl.sync_dsp_state(state);
        }
        if let Some(ref mut sb) = self.secondary_bay {
            sb.sync_dsp_state(state);
        }
    }

    pub fn sync_ghost_reference(&mut self, ghost: &sonora_core::GhostTonalComparison) {
        self.controller_registry.set_ghost_reference(*ghost);
        if let Some(ref mut ctrl) = self.active_controller {
            ctrl.sync_ghost_reference(ghost);
        }
        if let Some(ref mut sb) = self.secondary_bay {
            sb.sync_ghost_reference(ghost);
        }
    }

    pub fn set_master_volume_norm(&mut self, norm: f32) {
        let clamped = norm.clamp(0.0, 1.0);
        self.master_volume_norm = clamped;
        self.displays.master_volume_norm = clamped;
        if let Some(ref mut rt) = self.wave01_vfd_rt {
            rt.master_volume_norm = clamped;
        }
        if let Some(ref mut rt2) = self.wave02_vfd_rt {
            rt2.master_volume_norm = clamped;
        }
        if let Some(ref mut rt3) = self.wave03_car_rt {
            rt3.master_volume_norm = clamped;
        }
        if let Some(ref mut rt4) = self.wave04_car_rt {
            rt4.master_volume_norm = clamped;
        }
        if let Some(ref mut rt5) = self.wave05_car_rt {
            rt5.master_volume_norm = clamped;
        }
        if let Some(ref mut rt6) = self.wave06_car_rt {
            rt6.master_volume_norm = clamped;
        }
        if let Some(ref mut rt7) = self.wave07_car_rt {
            rt7.master_volume_norm = clamped;
        }
        if let Some(ref mut rt8) = self.wave08_car_rt {
            rt8.master_volume_norm = clamped;
        }
        if let Some(ref mut rt9) = self.wave09_mastering_rt {
            rt9.set_master_volume_norm(clamped);
        }
        if let Some(ref mut rt10) = self.wave10_mastering_rt {
            rt10.set_master_volume_norm(clamped);
        }
        if let Some(ref mut ctrl) = self.active_controller {
            ctrl.set_master_volume_norm(clamped);
        }
        if let Some(ref mut sb) = self.secondary_bay {
            sb.set_master_volume_norm(clamped);
        }
    }

    pub fn is_dual_bay_enabled(&self) -> bool {
        self.secondary_bay.is_some()
    }

    pub fn set_dual_bay_enabled(&mut self, enabled: bool) {
        if enabled {
            if self.secondary_bay.is_none() {
                self.secondary_bay = Some(Box::new(SecondaryRenderBay::new(&self.device)));
            }
        } else if let Some(mut sb) = self.secondary_bay.take() {
            sb.unload(&self.device);
            drop(sb);
            self.decal_cache.prune_dead();
        }
        self.recompute_vram_budget();
    }

    pub fn right_presentation_mode(&self) -> PresentationMode {
        self.secondary_bay
            .as_ref()
            .map(|sb| sb.presentation_mode)
            .unwrap_or(PresentationMode::BareSpectrum)
    }

    pub fn set_right_presentation_mode(&mut self, mode: PresentationMode) {
        if let Some(ref mut sb) = self.secondary_bay {
            sb.presentation_mode = mode;
        }
    }

    pub fn set_right_custom_param_norms(&mut self, norms: [f32; 3]) {
        if let Some(ref mut sb) = self.secondary_bay {
            sb.custom_param_norms = norms.map(|v| v.clamp(0.0, 1.0));
        }
    }

    pub fn apply_right_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        if let Some(ref mut sb) = self.secondary_bay {
            sb.apply_preset_params(params);
        }
    }

    pub fn right_faceplate_mut(
        &mut self,
    ) -> Option<&mut (dyn crate::faceplates::BespokeFaceplate + 'static)> {
        self.secondary_bay
            .as_mut()
            .and_then(|sb| sb.active_faceplate.as_deref_mut())
    }

    pub fn load_right_preset(&mut self, preset: &PresetMetadata) -> Result<(), String> {
        if self.secondary_bay.is_none() {
            self.secondary_bay = Some(Box::new(SecondaryRenderBay::new(&self.device)));
        }
        let mut sb = self.secondary_bay.take().unwrap();
        sb.unload(&self.device);
        self.decal_cache.prune_dead();

        sb.active_preset_meta = Some(*preset);
        sb.active_engine = preset.engine;
        sb.active_display = preset.display_kind;
        sb.custom_param_norms = [0.5; 3];
        for (i, desc) in preset.params.iter().take(3).enumerate() {
            sb.custom_param_norms[i] = desc
                .kind
                .to_normalized(desc.kind.default_value())
                .clamp(0.0, 1.0);
        }

        if let Some(fp) = create_bespoke_faceplate(
            preset.id,
            &self.device,
            &self.queue,
            &mut self.decal_cache,
            &self.materials,
        ) {
            sb.active_faceplate = Some(fp);
            sb.faceplate_2d = None;
        } else {
            sb.ensure_faceplate_2d(&self.device, &self.audio_group0);
        }

        let dk = preset.display_kind;
        sb.display_rt = if dk == HardwareDisplayKind::MiniMetersQuad {
            let mut mm = self.minimeters_pipe.create_runtime(&self.device);
            mm.sync_dsp_state(&self.last_dsp_state);
            SecondaryDisplayRuntime::MiniMeters(mm)
        } else if dk.is_sony_wave01() {
            let mut rt = self.wave01_vfd_pipes.create_runtime(&self.device, dk);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            SecondaryDisplayRuntime::Wave01(rt)
        } else if dk.is_wave02_vfd() {
            let mut rt = self.wave02_vfd_pipes.create_runtime(&self.device, dk);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            SecondaryDisplayRuntime::Wave02(rt)
        } else if dk.is_wave03_car_vfd() {
            let mut rt = self.wave03_car_pipes.create_runtime(&self.device, dk);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            SecondaryDisplayRuntime::Wave03(rt)
        } else if dk.is_wave04_car_oel() {
            let mut rt = self.wave04_car_pipes.create_runtime(&self.device, dk);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            SecondaryDisplayRuntime::Wave04(rt)
        } else if dk.is_wave05_car_vfd() {
            let mut rt = self.wave05_car_pipes.create_runtime(&self.device, dk);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            SecondaryDisplayRuntime::Wave05(rt)
        } else if dk.is_wave06_car_vfd() {
            let mut rt = self.wave06_car_pipes.create_runtime(&self.device, dk);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            SecondaryDisplayRuntime::Wave06(rt)
        } else if dk.is_wave07_car_vfd() {
            let mut rt = self.wave07_car_pipes.create_runtime(&self.device, dk);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            SecondaryDisplayRuntime::Wave07(rt)
        } else if dk.is_wave08_car_display() {
            let mut rt = self.wave08_car_pipes.create_runtime(&self.device, dk);
            rt.master_volume_norm = self.master_volume_norm;
            rt.sync_dsp_state(&self.last_dsp_state);
            SecondaryDisplayRuntime::Wave08(rt)
        } else if dk.is_wave09_mastering_display() {
            let mut rt = self.wave09_mastering_pipes.create_runtime(&self.device, dk);
            rt.set_master_volume_norm(self.master_volume_norm);
            rt.sync_dsp_state(&self.last_dsp_state);
            SecondaryDisplayRuntime::Wave09(rt)
        } else if dk.is_wave10_mastering_display() {
            let mut rt = self
                .wave10_mastering_pipes
                .create_runtime(&self.device, &self.queue, dk);
            rt.set_master_volume_norm(self.master_volume_norm);
            rt.sync_dsp_state(&self.last_dsp_state);
            SecondaryDisplayRuntime::Wave10(rt)
        } else if let Some(mut ctrl) =
            self.controller_registry
                .create(&self.device, &self.queue, &self.audio_group0, dk)
        {
            ctrl.set_master_volume_norm(self.master_volume_norm);
            ctrl.sync_dsp_state(&self.last_dsp_state);
            ctrl.mount(&self.device, &self.queue, None);
            SecondaryDisplayRuntime::Controller(ctrl)
        } else if dk != HardwareDisplayKind::None {
            let mut legacy = Box::new(HardwareDisplayCompute::new(&self.device, &self.audio_group0));
            legacy.master_volume_norm = self.master_volume_norm;
            legacy.sync_dsp_state(&self.last_dsp_state);
            if dk == HardwareDisplayKind::VfdStrD2020 {
                legacy.reset_vfd_str_params();
            }
            SecondaryDisplayRuntime::LegacyDisplay(legacy)
        } else {
            SecondaryDisplayRuntime::None
        };

        self.secondary_bay = Some(sb);
        self.recompute_vram_budget();
        Ok(())
    }

    pub(crate) fn recompute_vram_budget(&mut self) {
        let mut left_non_decal = 0u64;
        if let Some(ref fp) = self.active_faceplate {
            left_non_decal = left_non_decal.saturating_add(fp.silk_vram_bytes());
        }
        left_non_decal = left_non_decal.saturating_add(self.faceplate_2d.sanctuary_vram_bytes);
        if let Some(ref scene) = self.active_scene {
            left_non_decal = left_non_decal.saturating_add(scene.vram_bytes);
        }
        if let Some(ref ctrl) = self.active_controller {
            left_non_decal = left_non_decal.saturating_add(ctrl.active_vram_bytes());
        }
        if let Some(ref rt) = self.minimeters_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }
        if let Some(ref rt) = self.wave01_vfd_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }
        if let Some(ref rt) = self.wave02_vfd_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }
        if let Some(ref rt) = self.wave03_car_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }
        if let Some(ref rt) = self.wave04_car_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }
        if let Some(ref rt) = self.wave05_car_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }
        if let Some(ref rt) = self.wave06_car_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }
        if let Some(ref rt) = self.wave07_car_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }
        if let Some(ref rt) = self.wave08_car_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }
        if let Some(ref rt) = self.wave09_mastering_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }
        if let Some(ref rt) = self.wave10_mastering_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }
        if let Some(ref rt) = self.sanctuary_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }
        if let Some(ref rt) = self.wangan_rt {
            left_non_decal = left_non_decal.saturating_add(rt.vram_bytes);
        }

        let right_non_decal = self
            .secondary_bay
            .as_ref()
            .map_or(0, |sb| sb.preset_vram_bytes_no_decals());

        self.vram.active_preset_bytes = left_non_decal
            .saturating_add(right_non_decal)
            .saturating_add(self.decal_cache.live_vram_bytes());

        let base_post = self.targets.as_ref().map_or(0, |t| t.vram_bytes);
        let scratch = self
            .secondary_bay
            .as_ref()
            .map_or(0, |sb| sb.scratch_vram_bytes());
        self.vram.post_target_bytes = base_post.saturating_add(scratch);
    }

    pub fn set_quality(&mut self, quality: QualityProfile) {
        if self.quality != quality {
            self.quality = quality;
            if quality.msaa_samples() > 1 {
                self.pbr.ensure_4x_pipelines(&self.device, &self.audio_group0);
                self.sanctuary_pipe.ensure_4x_pipelines(&self.device);
                self.wangan_pipe.ensure_4x_pipelines(&self.device);
            }
            self.targets = None;
            self.recompute_vram_budget();
        }
    }

    pub fn clamp_physical_dimensions(&self, width: u32, height: u32) -> (u32, u32) {
        let max_2d = self
            .device
            .limits()
            .max_texture_dimension_2d
            .min(crate::quality::MAX_RENDER_WIDTH_PX);
        let max_h = max_2d.min(crate::quality::MAX_RENDER_HEIGHT_PX);
        (width.clamp(1, max_2d), height.clamp(1, max_h))
    }

    pub(crate) fn ensure_targets(&mut self, output_w: u32, output_h: u32) -> (u32, u32) {
        let (ow, oh) = self.clamp_physical_dimensions(output_w, output_h);
        let need_depth = self.active_scene.is_some();
        let (iw, ih, msaa) = if !need_depth {
            (ow.max(2), oh.max(2), 1)
        } else {
            let (w, h) = self.quality.internal_render_resolution(ow, oh);
            (w, h, self.quality.msaa_samples())
        };
        let needs_new = match &self.targets {
            Some(t) => {
                t.width != iw || t.height != ih || t.msaa_samples != msaa || t.need_depth != need_depth
            }
            None => true,
        };
        if needs_new {
            if msaa > 1 {
                self.pbr.ensure_4x_pipelines(&self.device, &self.audio_group0);
                self.sanctuary_pipe.ensure_4x_pipelines(&self.device);
                self.wangan_pipe.ensure_4x_pipelines(&self.device);
            }
            let targets = self.post.create_targets_with_depth(
                &self.device,
                iw,
                ih,
                msaa,
                self.quality.bloom_mip_count(),
                need_depth,
            );
            self.targets = Some(targets);
            self.recompute_vram_budget();
        }
        (iw, ih)
    }

    pub fn set_backdrop_blur_active(&mut self, active: bool) {
        self.post.set_kawase_active(active);
    }

    pub fn backdrop_blur_active(&self) -> bool {
        self.post.kawase_active()
    }

}
