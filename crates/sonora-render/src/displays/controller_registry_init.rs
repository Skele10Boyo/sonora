use std::sync::Arc;

use sonora_core::{GhostTonalComparison, HardwareDisplayKind};

use super::{DisplayController, DisplayControllerRegistry, DisplayProvider};
use crate::audio_gpu::AudioGroup0Resources;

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

/// Builds the default `DisplayControllerRegistry` with every modular display/sculpture provider
/// (including Wave H `Up897ThermalProvider` and `OelSonyRollyProvider`).
pub(crate) fn build_default_controller_registry(
    device: &wgpu::Device,
    audio_group0: &AudioGroup0Resources,
    materials: &Arc<crate::faceplates::OpticalMaterialPack>,
) -> DisplayControllerRegistry {
    use crate::displays::{
        BioliteAlpineCda9887Provider, GoniometerProvider, LedKlarkDn60Provider, LoudnessProvider,
        NdspWave15Provider, OelPioneerP8600Provider, OelPioneerP99RsProvider, OelSonyRollyProvider, PcbEnigBusProvider,
        PcbKaptonFlexProvider, RtaWave11Provider,
        RtaWave12Provider, ScopeProvider, ScopesWave13Provider, ScopesWave14Provider,
        SpectrogramProvider, Up897ThermalProvider, VfdCarAlpine3331Provider,
        VfdCarPioneerCarrozzeriaProvider, VfdCarSonyXe744Provider, VfdCarSonyXe90Mk2Provider,
        VfdKenwoodKdcProvider,
        VfdMhc99EsProvider,
        VfdSe9Provider, VfdSeq333Provider, VfdSeq411Provider, VfdSeq711Provider,
        VfdSh8066Provider, VfdSonyXrC900Provider, VfdStrAv850Provider, VfdStrD1011SProvider,
        VfdStrD2020Provider, VfdTaE1000Provider, VfdTaE9000Provider, VfdTechnicsGe90Provider,
        VuTaN77EsProvider, Wave16FlagshipProvider,
    };
    let mut reg = DisplayControllerRegistry::new();
    reg.register(RtaWave11Provider::new(device, audio_group0));
    reg.register(RtaWave12Provider::new(device, audio_group0));
    reg.register(ScopesWave13Provider::new(device, audio_group0));
    reg.register(ScopesWave14Provider::new(device, audio_group0));
    reg.register(NdspWave15Provider::new(device, audio_group0));
    reg.register(Wave16FlagshipProvider::new(device, audio_group0));
    reg.register(crate::controllers::Wave20PhysicalOpticsProvider::new(device, audio_group0));
    reg.register(crate::controllers::Wave21VoxelPcbProvider::new(device, audio_group0));
    reg.register(crate::controllers::Wave22CausticNatureProvider::new(device, audio_group0));
    reg.register(Up897ThermalProvider::new(device, audio_group0));
    reg.register(OelSonyRollyProvider::new(device, audio_group0));
    reg.register(PcbEnigBusProvider::new(device, audio_group0));
    reg.register(PcbKaptonFlexProvider::new(device, audio_group0));
    reg.register(VuTaN77EsProvider::new(device, audio_group0, materials));
    reg.register(VfdMhc99EsProvider::new(device, audio_group0));
    reg.register(VfdStrAv850Provider::new(device, audio_group0));
    reg.register(VfdStrD1011SProvider::new(device, audio_group0));
    reg.register(VfdStrD2020Provider::new(device, audio_group0));
    reg.register(VfdSeq333Provider::new(device, audio_group0));
    reg.register(VfdSeq411Provider::new(device, audio_group0));
    reg.register(VfdSeq711Provider::new(device, audio_group0));
    reg.register(VfdSh8066Provider::new(device, audio_group0));
    reg.register(VfdSe9Provider::new(device, audio_group0));
    reg.register(VfdTechnicsGe90Provider::new(device, audio_group0));
    reg.register(LedKlarkDn60Provider::new(device, audio_group0));
    reg.register(OelPioneerP8600Provider::new(device, audio_group0));
    reg.register(OelPioneerP99RsProvider::new(device, audio_group0));
    reg.register(BioliteAlpineCda9887Provider::new(device, audio_group0));
    reg.register(VfdCarSonyXe744Provider::new(device, audio_group0));
    reg.register(VfdCarSonyXe90Mk2Provider::new(device, audio_group0));
    reg.register(VfdCarAlpine3331Provider::new(device, audio_group0));
    reg.register(VfdCarPioneerCarrozzeriaProvider::new(device, audio_group0));
    reg.register(VfdSonyXrC900Provider::new(device, audio_group0));
    reg.register(VfdKenwoodKdcProvider::new(device, audio_group0));
    reg.register(VfdTaE1000Provider::new(device, audio_group0));
    reg.register(VfdTaE9000Provider::new(device, audio_group0));
    reg.register(GoniometerProvider::new(device, audio_group0));
    reg.register(SpectrogramProvider::new(device, audio_group0));
    reg.register(LoudnessProvider::new(device, audio_group0));
    reg.register(ScopeProvider::new(device, audio_group0));
    reg
}
