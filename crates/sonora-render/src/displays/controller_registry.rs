use std::collections::HashMap;
use std::sync::Arc;

use sonora_core::{GhostTonalComparison, HardwareDisplayKind};

use super::controller::DisplayController;
use crate::audio_gpu::AudioGroup0Resources;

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
    pub(super) providers: Vec<Arc<dyn DisplayProvider>>,
    pub(super) route_cache: HashMap<HardwareDisplayKind, usize>,
    pub(super) last_ghost_ref: GhostTonalComparison,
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

#[path = "controller_registry_init.rs"]
mod registry_init;

pub(crate) use self::registry_init::build_default_controller_registry;
