use std::collections::HashMap;
use std::sync::Arc;

use sonora_core::{
    AudioFrameSnapshot, DspChainState, GhostTonalComparison, HardwareDisplayKind,
    PresetParamValue,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::glb_scene::GlbScene;

/// Shared bezel safety margin (pixels) preventing raised 3D inner bezels from clipping edge Hz/dB text.
pub const BEZEL_SAFE_INSET_PX: f32 = 24.0;

/// Instantaneous diegetic light spill emitted from active hardware displays/sculptures onto nearby metal & troughs.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct DiegeticBounceLight {
    /// World-space line-emitter anchor `[x, y, z, falloff_radius_m]`.
    pub pos_radius: [f32; 4],
    /// Linear HDR bounce tint and scalar intensity `[r, g, b, power]`.
    pub color_power: [f32; 4],
}

/// Object-safe lifecycle controller for modular preset display/sculpture compute + articulation backends.
pub trait DisplayController: Send {
    /// Called immediately after the preset's `.glb` `GlbScene` has been mounted.
    fn mount(&mut self, _device: &wgpu::Device, _queue: &wgpu::Queue, _scene: Option<&mut GlbScene>) {}

    /// Called before GPU resources are dropped on preset switch or shutdown.
    fn unmount(&mut self) {}

    /// Updates physics/ballistics, stages 3D sculpture node articulation (if any), and dispatches compute work.
    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    );

    /// Output `Rgba16Float` display/palette texture bound to `t_display` in `pbr.wgsl`.
    fn display_view(&self) -> &wgpu::TextureView;

    /// Exact active GPU VRAM footprint of this controller's textures & buffers.
    fn active_vram_bytes(&self) -> u64;

    /// Receives live `Shift+A` `PresetParamDescriptor` slider/toggle/choice mutations.
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]);

    /// Optional inline mastering DSP state sync (bypass, DBFB, soundfield, EQ).
    fn sync_dsp_state(&mut self, _state: &DspChainState) {}

    /// Optional loudness-matched Ghost Reference DNA overlay sync (`Ctrl+R` / `Shift+R`).
    fn sync_ghost_reference(&mut self, _ghost: &GhostTonalComparison) {}

    /// Optional master volume / attenuator normalization (`[0..1]`).
    fn set_master_volume_norm(&mut self, _norm: f32) {}

    /// Instantaneous colored light spill cast onto adjacent hardware chamfers and troughs.
    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight::default()
    }

    /// Read-only snapshot of live parameter values for diagnostics and automated bench audits.
    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        Vec::new()
    }
}

/// Factory provider registered with `DisplayControllerRegistry` for one or more `HardwareDisplayKind`s.
pub trait DisplayProvider: Send + Sync {
    fn supports(&self, kind: HardwareDisplayKind) -> bool;

    fn create_controller(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        audio_group0: &AudioGroup0Resources,
        kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController>;
}

/// Trait-driven registry routing Wave 11+ (and future waves) display/sculpture controllers
/// without adding bespoke per-wave runtime fields to `SonoraRenderer`.
#[derive(Default)]
pub struct DisplayControllerRegistry {
    providers: Vec<Arc<dyn DisplayProvider>>,
    route_cache: HashMap<HardwareDisplayKind, usize>,
    last_ghost_ref: GhostTonalComparison,
}

impl DisplayControllerRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_ghost_reference(&mut self, ghost: GhostTonalComparison) {
        self.last_ghost_ref = ghost;
    }

    pub fn register<P: DisplayProvider + 'static>(&mut self, provider: P) {
        self.providers.push(Arc::new(provider));
        self.route_cache.clear();
    }

    pub fn supports(&self, kind: HardwareDisplayKind) -> bool {
        if self.route_cache.contains_key(&kind) {
            return true;
        }
        self.providers.iter().any(|p| p.supports(kind))
    }

    pub fn create(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        audio_group0: &AudioGroup0Resources,
        kind: HardwareDisplayKind,
    ) -> Option<Box<dyn DisplayController>> {
        let provider_idx = if let Some(&idx) = self.route_cache.get(&kind) {
            idx
        } else {
            let found = self.providers.iter().position(|p| p.supports(kind))?;
            self.route_cache.insert(kind, found);
            found
        };
        let provider = self.providers.get(provider_idx)?;
        let mut ctrl = provider.create_controller(device, queue, audio_group0, kind);
        ctrl.sync_ghost_reference(&self.last_ghost_ref);
        Some(ctrl)
    }
}
