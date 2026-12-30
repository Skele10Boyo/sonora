use std::path::Path;
use std::time::Instant;

use half::f16;
use sonora_core::{
    AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetMetadata, PresetParamValue,
    PresentationMode, SceneEngineKind, TripodOrbitCamera,
};

use crate::audio_gpu::{AudioGroup0Resources, AUDIO_TEX_TEXELS};
use crate::displays::{
    CarOelWave04Pipelines, CarOelWave04Runtime, CarVfdWave03Pipelines, CarVfdWave03Runtime,
    CarVfdWave05Pipelines, CarVfdWave05Runtime, CarVfdWave06Pipelines, CarVfdWave06Runtime,
    CarVfdWave07Pipelines, CarVfdWave07Runtime, CarVfdWave08Pipelines, CarVfdWave08Runtime,
    DiegeticBounceLight, DisplayController, DisplayControllerRegistry, HardwareDisplayCompute,
    MasteringWave09Pipelines, MasteringWave09Runtime, MasteringWave10Pipelines,
    MasteringWave10Runtime, NdspWave15Provider, RtaWave11Provider, RtaWave12Provider,
    ScopesWave13Provider, ScopesWave14Provider, SonyVfdWave01Pipelines, SonyVfdWave01Runtime,
    SonyVfdWave02Pipelines, SonyVfdWave02Runtime, BioliteAlpineCda9887Provider, LedKlarkDn60Provider,
    OelPioneerP99RsProvider,
    VfdSe9Provider, VfdSeq711Provider, VfdSh8066Provider, VuTaN77EsProvider, Wave16FlagshipProvider,
};
use crate::faceplate_2d::{
    family_to_id, finish_to_id, Faceplate2dCompositor, Faceplate2dLayout, Faceplate2dUniform,
};
use crate::faceplates::{
    alpine_cda_9887::{AlpineCda9887Faceplate, AlpineCda9887Layout, AlpineCda9887State},
    klark_dn60::{KlarkDn60Faceplate, KlarkDn60Layout, KlarkDn60State},
    pioneer_p99rs::{PioneerP99RsFaceplate, PioneerP99RsLayout, PioneerP99RsState},
    sansui_se_9::{SansuiSe9Faceplate, SansuiSe9Layout, SansuiSe9State},
    sony_seq_711::{SonySeq711Faceplate, SonySeq711Layout, SonySeq711State},
    sony_ta_e2000::{SonyTaE2000Faceplate, SonyTaE2000Layout, SonyTaE2000State},
    sony_ta_n77es::{SonyTaN77EsFaceplate, SonyTaN77EsLayout, SonyTaN77EsState},
    technics_sh_8066::{TechnicsSh8066Faceplate, TechnicsSh8066Layout, TechnicsSh8066State},
    FaceplateButtonCommand, SonySharedBrandDecals,
};
use crate::glb_scene::{CameraUniform, GlbScene, PbrSharedPipeline};
use crate::ibl::StudioIblResources;
use crate::minimeters::{MiniMetersPipeline, MiniMetersRuntime};
use crate::post::{PostChain, PostTargets};
use crate::quality::{FrameCapMode, QualityProfile, VramResidencyBudget};
use crate::sanctuary::{SanctuaryPipeline, SanctuaryRuntime};
use crate::wangan::{WanganPipeline, WanganRuntime};

#[derive(Clone, Copy, Debug, Default)]
pub struct FrameTelemetry {
    pub fps: f32,
    pub frame_ms: f32,
    pub draw_calls: u32,
    pub triangles: u32,
    pub resident_vram_bytes: u64,
    pub internal_res: (u32, u32),
    pub output_res: (u32, u32),
}

/// Unified Nominal-GPU native-DPI 2D compositor (`BareSpectrum` + `FrontFaceplate2D`)
/// supporting both windowed `winit`/`wgpu::Surface` (`PresentMode::Fifo`) and headless PNG export.
pub struct SonoraRenderer {
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
    pub adapter_name: String,
    pub audio_group0: AudioGroup0Resources,
    pub ibl: StudioIblResources,
    pub displays: HardwareDisplayCompute,
    pub wave01_vfd_pipes: SonyVfdWave01Pipelines,
    pub wave02_vfd_pipes: SonyVfdWave02Pipelines,
    pub wave03_car_pipes: CarVfdWave03Pipelines,
    pub wave04_car_pipes: CarOelWave04Pipelines,
    pub wave05_car_pipes: CarVfdWave05Pipelines,
    pub wave06_car_pipes: CarVfdWave06Pipelines,
    pub wave07_car_pipes: CarVfdWave07Pipelines,
    pub wave08_car_pipes: CarVfdWave08Pipelines,
    pub wave09_mastering_pipes: MasteringWave09Pipelines,
    pub wave10_mastering_pipes: MasteringWave10Pipelines,
    pub controller_registry: DisplayControllerRegistry,
    pub active_controller: Option<Box<dyn DisplayController>>,
    pub faceplate_2d: Faceplate2dCompositor,
    pub sony_ta_e2000_fp: SonyTaE2000Faceplate,
    pub ta_e2000_state: SonyTaE2000State,
    pub sony_ta_n77_fp: SonyTaN77EsFaceplate,
    pub ta_n77_state: SonyTaN77EsState,
    pub sony_seq_711_fp: SonySeq711Faceplate,
    pub seq_711_state: SonySeq711State,
    pub technics_sh_8066_fp: TechnicsSh8066Faceplate,
    pub sh_8066_state: TechnicsSh8066State,
    pub hovered_fp_touch: bool,
    pub sansui_se_9_fp: SansuiSe9Faceplate,
    pub se_9_state: SansuiSe9State,
    pub hovered_fp_fader: i32,
    pub klark_dn60_fp: KlarkDn60Faceplate,
    pub klark_dn60_state: KlarkDn60State,
    pub pioneer_p99rs_fp: PioneerP99RsFaceplate,
    pub pioneer_p99rs_state: PioneerP99RsState,
    pub alpine_cda9887_fp: AlpineCda9887Faceplate,
    pub alpine_cda9887_state: AlpineCda9887State,
    pub active_preset_meta: Option<PresetMetadata>,
    pub presentation_mode: PresentationMode,
    pub top_bar_inset_px: f32,
    pub custom_param_norms: [f32; 3],
    pub input_gain_norm: f32,
    pub hovered_fp_knob: i32,
    pub hovered_fp_btn: i32,
    pub pbr: PbrSharedPipeline,
    pub sanctuary_pipe: SanctuaryPipeline,
    pub wangan_pipe: WanganPipeline,
    pub minimeters_pipe: MiniMetersPipeline,
    pub post: PostChain,
    pub quality: QualityProfile,
    pub frame_cap: FrameCapMode,
    targets: Option<PostTargets>,
    pub active_scene: Option<GlbScene>,
    pub sanctuary_rt: Option<SanctuaryRuntime>,
    pub wangan_rt: Option<WanganRuntime>,
    pub minimeters_rt: Option<MiniMetersRuntime>,
    pub wave01_vfd_rt: Option<SonyVfdWave01Runtime>,
    pub wave02_vfd_rt: Option<SonyVfdWave02Runtime>,
    pub wave03_car_rt: Option<CarVfdWave03Runtime>,
    pub wave04_car_rt: Option<CarOelWave04Runtime>,
    pub wave05_car_rt: Option<CarVfdWave05Runtime>,
    pub wave06_car_rt: Option<CarVfdWave06Runtime>,
    pub wave07_car_rt: Option<CarVfdWave07Runtime>,
    pub wave08_car_rt: Option<CarVfdWave08Runtime>,
    pub wave09_mastering_rt: Option<MasteringWave09Runtime>,
    pub wave10_mastering_rt: Option<MasteringWave10Runtime>,
    pub active_engine: SceneEngineKind,
    pub active_display: HardwareDisplayKind,
    pub vram: VramResidencyBudget,
    pub last_telemetry: FrameTelemetry,
    last_dsp_state: DspChainState,
    master_volume_norm: f32,
    start_instant: Instant,
    last_frame_instant: Instant,
    pub fixed_dt_override: Option<f32>,
}

impl SonoraRenderer {
    pub fn new_headless(output_format: wgpu::TextureFormat, hdr_path: Option<&Path>) -> Result<Self, String> {
        let instance = wgpu::Instance::default();
        let adapter = pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: None,
            force_fallback_adapter: false,
            apply_limit_buckets: false,
        }))
        .or_else(|_| {
            pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions {
                power_preference: wgpu::PowerPreference::LowPower,
                compatible_surface: None,
                force_fallback_adapter: true,
                apply_limit_buckets: false,
            }))
        })
        .map_err(|e| format!("no wgpu adapter available: {e}"))?;

        Self::from_adapter(&adapter, output_format, hdr_path)
    }

    pub fn from_adapter(
        adapter: &wgpu::Adapter,
        output_format: wgpu::TextureFormat,
        hdr_path: Option<&Path>,
    ) -> Result<Self, String> {
        let adapter_name = adapter.get_info().name;
        let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
            label: Some("sonora_renderer_device"),
            required_limits: crate::audio_gpu::requested_device_limits(adapter),
            ..Default::default()
        }))
        .map_err(|e| format!("request_device failed: {e}"))?;

        let audio_group0 = AudioGroup0Resources::new(&device);
        let ibl = StudioIblResources::load_or_fallback(&device, &queue, hdr_path);
        let displays = HardwareDisplayCompute::new(&device, &audio_group0);
        let wave01_vfd_pipes = SonyVfdWave01Pipelines::new(&device, &audio_group0);
        let wave02_vfd_pipes = SonyVfdWave02Pipelines::new(&device, &audio_group0);
        let wave03_car_pipes = CarVfdWave03Pipelines::new(&device, &audio_group0);
        let wave04_car_pipes = CarOelWave04Pipelines::new(&device, &audio_group0);
        let wave05_car_pipes = CarVfdWave05Pipelines::new(&device, &audio_group0);
        let wave06_car_pipes = CarVfdWave06Pipelines::new(&device, &audio_group0);
        let wave07_car_pipes = CarVfdWave07Pipelines::new(&device, &audio_group0);
        let wave08_car_pipes = CarVfdWave08Pipelines::new(&device, &audio_group0);
        let wave09_mastering_pipes = MasteringWave09Pipelines::new(&device, &audio_group0);
        let wave10_mastering_pipes = MasteringWave10Pipelines::new(&device, &audio_group0);
        let mut controller_registry = DisplayControllerRegistry::new();
        controller_registry.register(RtaWave11Provider::new(&device, &audio_group0));
        controller_registry.register(RtaWave12Provider::new(&device, &audio_group0));
        controller_registry.register(ScopesWave13Provider::new(&device, &audio_group0));
        controller_registry.register(ScopesWave14Provider::new(&device, &audio_group0));
        controller_registry.register(NdspWave15Provider::new(&device, &audio_group0));
        controller_registry.register(Wave16FlagshipProvider::new(&device, &audio_group0));
        controller_registry.register(crate::controllers::Wave20PhysicalOpticsProvider::new(
            &device,
            &audio_group0,
        ));
        controller_registry.register(crate::controllers::Wave21VoxelPcbProvider::new(
            &device,
            &audio_group0,
        ));
        controller_registry.register(crate::controllers::Wave22CausticNatureProvider::new(
            &device,
            &audio_group0,
        ));
        controller_registry.register(VuTaN77EsProvider::new(&device, &audio_group0));
        controller_registry.register(VfdSeq711Provider::new(&device, &audio_group0));
        controller_registry.register(VfdSh8066Provider::new(&device, &audio_group0));
        controller_registry.register(VfdSe9Provider::new(&device, &audio_group0));
        controller_registry.register(LedKlarkDn60Provider::new(&device, &audio_group0));
        controller_registry.register(OelPioneerP99RsProvider::new(&device, &audio_group0));
        controller_registry.register(BioliteAlpineCda9887Provider::new(&device, &audio_group0));
        let faceplate_2d = Faceplate2dCompositor::new(&device, &audio_group0);
        let shared_sony_decals = SonySharedBrandDecals::new(&device, &queue);
        let sony_ta_e2000_fp =
            SonyTaE2000Faceplate::new_with_shared(&device, &queue, shared_sony_decals.clone());
        let sony_ta_n77_fp =
            SonyTaN77EsFaceplate::new_with_shared(&device, &queue, shared_sony_decals.clone());
        let sony_seq_711_fp =
            SonySeq711Faceplate::new_with_shared(&device, &queue, shared_sony_decals);
        let technics_sh_8066_fp = TechnicsSh8066Faceplate::new(&device, &queue);
        let sansui_se_9_fp = SansuiSe9Faceplate::new(&device, &queue);
        let klark_dn60_fp = KlarkDn60Faceplate::new(&device, &queue);
        let pioneer_p99rs_fp = PioneerP99RsFaceplate::new(&device, &queue);
        let alpine_cda9887_fp = AlpineCda9887Faceplate::new(&device, &queue);
        let pbr = PbrSharedPipeline::new(&device, &audio_group0, &ibl);
        let sanctuary_pipe = SanctuaryPipeline::new(&device, &audio_group0, &pbr);
        let wangan_pipe = WanganPipeline::new(&device, &audio_group0, &pbr);
        let minimeters_pipe = MiniMetersPipeline::new(&device, &audio_group0);
        let post = PostChain::new(&device, output_format);
        let shared_bytes = ibl.vram_bytes + displays.vram_bytes + (AUDIO_TEX_TEXELS as u64 * 8);
        let now = Instant::now();

        Ok(Self {
            device,
            queue,
            adapter_name,
            audio_group0,
            ibl,
            displays,
            wave01_vfd_pipes,
            wave02_vfd_pipes,
            wave03_car_pipes,
            wave04_car_pipes,
            wave05_car_pipes,
            wave06_car_pipes,
            wave07_car_pipes,
            wave08_car_pipes,
            wave09_mastering_pipes,
            wave10_mastering_pipes,
            controller_registry,
            active_controller: None,
            faceplate_2d,
            sony_ta_e2000_fp,
            ta_e2000_state: SonyTaE2000State::default(),
            sony_ta_n77_fp,
            ta_n77_state: SonyTaN77EsState::default(),
            sony_seq_711_fp,
            seq_711_state: SonySeq711State::default(),
            technics_sh_8066_fp,
            sh_8066_state: TechnicsSh8066State::default(),
            hovered_fp_touch: false,
            sansui_se_9_fp,
            se_9_state: SansuiSe9State::default(),
            hovered_fp_fader: -1,
            klark_dn60_fp,
            klark_dn60_state: KlarkDn60State::default(),
            pioneer_p99rs_fp,
            pioneer_p99rs_state: PioneerP99RsState::default(),
            alpine_cda9887_fp,
            alpine_cda9887_state: AlpineCda9887State::default(),
            active_preset_meta: None,
            presentation_mode: PresentationMode::BareSpectrum,
            top_bar_inset_px: 0.0,
            custom_param_norms: [0.5; 3],
            input_gain_norm: 12.0 / 36.0,
            hovered_fp_knob: -1,
            hovered_fp_btn: -1,
            pbr,
            sanctuary_pipe,
            wangan_pipe,
            minimeters_pipe,
            post,
            quality: QualityProfile::default(),
            frame_cap: FrameCapMode::default(),
            targets: None,
            active_scene: None,
            sanctuary_rt: None,
            wangan_rt: None,
            minimeters_rt: None,
            wave01_vfd_rt: None,
            wave02_vfd_rt: None,
            wave03_car_rt: None,
            wave04_car_rt: None,
            wave05_car_rt: None,
            wave06_car_rt: None,
            wave07_car_rt: None,
            wave08_car_rt: None,
            wave09_mastering_rt: None,
            wave10_mastering_rt: None,
            active_engine: SceneEngineKind::GlbHardwareDeck,
            active_display: HardwareDisplayKind::VfdCyanCoral,
            vram: VramResidencyBudget {
                shared_bytes,
                active_preset_bytes: 0,
                post_target_bytes: 0,
            },
            last_telemetry: FrameTelemetry::default(),
            last_dsp_state: DspChainState::default(),
            master_volume_norm: 0.72,
            start_instant: now,
            last_frame_instant: now,
            fixed_dt_override: None,
        })
    }

    pub fn output_format(&self) -> wgpu::TextureFormat {
        self.post.output_format()
    }

    pub fn effective_presentation_mode(&self) -> PresentationMode {
        match self.active_preset_meta.as_ref() {
            Some(meta) => meta.effective_presentation_mode(self.presentation_mode),
            None => self.presentation_mode,
        }
    }

    pub fn current_faceplate_layout(&self, w: u32, h: u32) -> Faceplate2dLayout {
        Faceplate2dLayout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
    }

    pub fn is_active_ta_e2000(&self) -> bool {
        self.active_preset_meta
            .as_ref()
            .is_some_and(|m| m.id == "hw-ta-e2000")
            || self.active_display == HardwareDisplayKind::VfdTaE2000Esd
    }

    pub fn is_active_ta_n77(&self) -> bool {
        self.active_preset_meta
            .as_ref()
            .is_some_and(|m| m.id == "hw-ta-n77")
            || self.active_display == HardwareDisplayKind::VuTaN77Es
    }

    pub fn is_active_seq_711(&self) -> bool {
        self.active_preset_meta
            .as_ref()
            .is_some_and(|m| m.id == "hw-seq-711")
            || self.active_display == HardwareDisplayKind::VfdSeq711
    }

    pub fn is_active_sh_8066(&self) -> bool {
        self.active_preset_meta
            .as_ref()
            .is_some_and(|m| m.id == "technics-sh8066-touch")
            || self.active_display == HardwareDisplayKind::TechnicsSh8066Touch
    }

    pub fn is_active_se_9(&self) -> bool {
        self.active_preset_meta
            .as_ref()
            .is_some_and(|m| m.id == "sansui-se9-servo")
            || self.active_display == HardwareDisplayKind::SansuiSe9Servo
    }

    pub fn is_active_klark_dn60(&self) -> bool {
        self.active_preset_meta
            .as_ref()
            .is_some_and(|m| m.id == "klark-dn60-rt60")
            || self.active_display == HardwareDisplayKind::KlarkDn60Rt60
    }

    pub fn is_active_pioneer_p99rs(&self) -> bool {
        self.active_preset_meta
            .as_ref()
            .is_some_and(|m| m.id == "car-pioneer-p99rs")
            || self.active_display == HardwareDisplayKind::OelCarPioneerP99Rs
    }

    pub fn is_active_alpine_cda9887(&self) -> bool {
        self.active_preset_meta
            .as_ref()
            .is_some_and(|m| m.id == "car-alpine-cda9887")
            || self.active_display == HardwareDisplayKind::OelCarAlpineCda9887
    }

    pub fn current_display_target_size(&self, w: u32, h: u32) -> (u32, u32) {
        if self.is_active_ta_n77() {
            SonyTaN77EsLayout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .display_target_size()
        } else if self.is_active_seq_711() {
            SonySeq711Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .display_target_size()
        } else if self.is_active_sh_8066() {
            TechnicsSh8066Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .display_target_size()
        } else if self.is_active_se_9() {
            SansuiSe9Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .display_target_size()
        } else if self.is_active_klark_dn60() {
            KlarkDn60Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .display_target_size()
        } else if self.is_active_pioneer_p99rs() {
            PioneerP99RsLayout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .display_target_size()
        } else if self.is_active_alpine_cda9887() {
            AlpineCda9887Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .display_target_size()
        } else if self.is_active_ta_e2000() {
            SonyTaE2000Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .display_target_size()
        } else {
            self.current_faceplate_layout(w, h).display_target_size()
        }
    }

    pub fn hit_test_faceplate_knob(&self, w: u32, h: u32, px: f32, py: f32) -> Option<usize> {
        if self.is_active_ta_n77() {
            SonyTaN77EsLayout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_knob(px, py)
        } else if self.is_active_seq_711() {
            SonySeq711Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_knob(px, py)
        } else if self.is_active_sh_8066() {
            TechnicsSh8066Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_knob(px, py)
        } else if self.is_active_se_9() {
            SansuiSe9Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_knob(px, py)
        } else if self.is_active_klark_dn60() {
            KlarkDn60Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_knob(px, py)
        } else if self.is_active_pioneer_p99rs() {
            PioneerP99RsLayout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_knob(px, py)
        } else if self.is_active_alpine_cda9887() {
            AlpineCda9887Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_knob(px, py)
        } else if self.is_active_ta_e2000() {
            SonyTaE2000Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_knob(px, py)
        } else {
            self.current_faceplate_layout(w, h).hit_test_knob(px, py)
        }
    }

    pub fn hit_test_faceplate_fader(
        &self,
        w: u32,
        h: u32,
        px: f32,
        py: f32,
        clamped_fader: Option<usize>,
    ) -> Option<(usize, f32)> {
        if !self.is_active_se_9() {
            return None;
        }
        SansuiSe9Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
            .hit_test_fader(px, py, clamped_fader)
    }

    pub fn hit_test_faceplate_touch_eq(
        &self,
        w: u32,
        h: u32,
        px: f32,
        py: f32,
        clamped_drag: bool,
    ) -> Option<(usize, i8)> {
        if !self.is_active_sh_8066() {
            return None;
        }
        let layout = TechnicsSh8066Layout::compute(
            w,
            h,
            self.top_bar_inset_px,
            self.effective_presentation_mode(),
        );
        if clamped_drag {
            layout.trace_touch_clamped(px, py)
        } else {
            layout.hit_test_touch_matrix(px, py)
        }
    }

    pub fn hit_test_faceplate_button(
        &self,
        w: u32,
        h: u32,
        px: f32,
        py: f32,
    ) -> Option<(usize, FaceplateButtonCommand)> {
        if self.is_active_ta_n77() {
            SonyTaN77EsLayout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_button(px, py)
        } else if self.is_active_seq_711() {
            SonySeq711Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_button(px, py)
        } else if self.is_active_sh_8066() {
            TechnicsSh8066Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_button(px, py)
        } else if self.is_active_se_9() {
            SansuiSe9Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_button(px, py)
        } else if self.is_active_klark_dn60() {
            KlarkDn60Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_button(px, py)
        } else if self.is_active_pioneer_p99rs() {
            PioneerP99RsLayout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_button(px, py)
        } else if self.is_active_alpine_cda9887() {
            AlpineCda9887Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_button(px, py)
        } else if self.is_active_ta_e2000() {
            SonyTaE2000Layout::compute(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
                .hit_test_button(px, py)
        } else {
            self.current_faceplate_layout(w, h)
                .hit_test_button(px, py)
                .and_then(|idx| {
                    let cmd = match idx {
                        0 => FaceplateButtonCommand::SwitchBareSpectrum,
                        1 => FaceplateButtonCommand::ToggleDbfb,
                        2 => FaceplateButtonCommand::ToggleBypass,
                        3 => FaceplateButtonCommand::ResetParams,
                        _ => return None,
                    };
                    Some((idx, cmd))
                })
        }
    }

    pub fn studio_plinth(&self) -> sonora_core::StudioPlinthProfile {
        self.pbr.stage_optics.studio_plinth()
    }

    pub fn set_studio_plinth(&mut self, profile: sonora_core::StudioPlinthProfile, immediate: bool) {
        self.pbr.stage_optics.set_studio_plinth(profile, immediate);
    }

    pub fn cycle_studio_plinth(&mut self) -> sonora_core::StudioPlinthProfile {
        self.pbr.stage_optics.cycle_studio_plinth()
    }

    pub fn tick_stage_optics(&mut self, dt_sec: f32) {
        self.pbr.stage_optics.tick(dt_sec);
    }

    pub fn start_power_on_ceremony(&mut self) {
        self.pbr.stage_optics.start_power_on_ceremony();
    }

    pub fn set_power_on_ceremony_time(&mut self, elapsed_sec: f32) {
        self.pbr.stage_optics.set_power_on_ceremony_time(elapsed_sec);
    }

    pub fn ceremony_progress(&self) -> f32 {
        self.pbr.stage_optics.ceremony_sample().progress_01
    }

    pub fn is_exploded(&self) -> bool {
        self.pbr.stage_optics.is_exploded()
    }

    pub fn explode_t(&self) -> f32 {
        self.pbr.stage_optics.explode_t()
    }

    pub fn set_exploded(&mut self, exploded: bool, immediate: bool) {
        self.pbr.stage_optics.set_exploded(exploded, immediate);
    }

    pub fn toggle_exploded(&mut self) -> bool {
        self.pbr.stage_optics.toggle_exploded()
    }

    /// Snaps an interactive 3D control immediately via `GlbScene::set_control_value_immediate` (0 new `SonoraRenderer` fields).
    pub fn set_control_value_immediate(&mut self, control_idx: usize, norm_val: f32, active: bool) {
        if let Some(ref mut scene) = self.active_scene {
            scene.set_control_value_immediate(&self.queue, control_idx, norm_val, active);
        }
    }

    /// Snaps a named interactive 3D control immediately for deterministic headless verification.
    pub fn set_control_by_name_immediate(&mut self, name: &str, norm_val: f32, active: bool) -> bool {
        if let Some(ref mut scene) = self.active_scene {
            scene.set_control_by_name_immediate(&self.queue, name, norm_val, active)
        } else {
            false
        }
    }

    /// Advances all live `ControlKinematics` critically-damped springs (`zeta = 0.88`, `omega = 34.0`).
    pub fn tick_control_kinematics(&mut self, dt_sec: f32) -> bool {
        if let Some(ref mut scene) = self.active_scene {
            scene.tick_control_kinematics(&self.queue, dt_sec)
        } else {
            false
        }
    }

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
        if preset.id == "hw-ta-e2000" {
            self.ta_e2000_state = SonyTaE2000State::default();
        } else if preset.id == "hw-ta-n77" {
            self.ta_n77_state = SonyTaN77EsState::default();
        } else if preset.id == "hw-seq-711" {
            self.seq_711_state = SonySeq711State::default();
        } else if preset.id == "technics-sh8066-touch" {
            self.sh_8066_state = TechnicsSh8066State::default();
            self.hovered_fp_touch = false;
        } else if preset.id == "sansui-se9-servo" {
            self.se_9_state = SansuiSe9State::default();
            self.hovered_fp_fader = -1;
        } else if preset.id == "klark-dn60-rt60" {
            self.klark_dn60_state = KlarkDn60State::default();
        } else if preset.id == "car-pioneer-p99rs" {
            self.pioneer_p99rs_state = PioneerP99RsState::default();
        } else if preset.id == "car-alpine-cda9887" {
            self.alpine_cda9887_state = AlpineCda9887State::default();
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
        Ok(())
    }

    pub fn unload_preset(&mut self) {
        if let Some(mut ctrl) = self.active_controller.take() {
            ctrl.unmount();
        }
        let _ = self.faceplate_2d.release_sanctuary_target();
        let _ = self.sony_ta_e2000_fp.release_silkscreen(&self.device);
        let _ = self.sony_ta_n77_fp.release_silkscreen(&self.device);
        let _ = self.sony_seq_711_fp.release_silkscreen(&self.device);
        let _ = self.technics_sh_8066_fp.release_silkscreen(&self.device);
        self.hovered_fp_touch = false;
        let _ = self.sansui_se_9_fp.release_silkscreen(&self.device);
        self.hovered_fp_fader = -1;
        let _ = self.klark_dn60_fp.release_silkscreen(&self.device);
        let _ = self.pioneer_p99rs_fp.release_silkscreen(&self.device);
        let _ = self.alpine_cda9887_fp.release_silkscreen(&self.device);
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
    }

    pub fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        if let Some(meta) = self.active_preset_meta.as_ref() {
            for &(id, val) in params {
                if let Some((idx, desc)) = meta.params.iter().take(3).enumerate().find(|(_, d)| d.id == id) {
                    self.custom_param_norms[idx] = desc.kind.to_normalized(val).clamp(0.0, 1.0);
                }
            }
        }
        if self.is_active_se_9() {
            for &(id, val) in params {
                if let ("se9_curve_mode", PresetParamValue::Choice(idx)) = (id, val) {
                    self.se_9_state.apply_tune_curve_choice(idx);
                }
            }
        }
        if self.is_active_klark_dn60() {
            self.klark_dn60_state.apply_tune_params(params);
        }
        if self.is_active_pioneer_p99rs() {
            self.pioneer_p99rs_state.apply_tune_params(params);
        }
        if self.is_active_alpine_cda9887() {
            self.alpine_cda9887_state.apply_tune_params(params);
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
    }

    pub fn sync_ghost_reference(&mut self, ghost: &sonora_core::GhostTonalComparison) {
        self.controller_registry.set_ghost_reference(*ghost);
        if let Some(ref mut ctrl) = self.active_controller {
            ctrl.sync_ghost_reference(ghost);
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
            self.vram.post_target_bytes = 0;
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

    fn ensure_targets(&mut self, output_w: u32, output_h: u32) -> (u32, u32) {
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
            self.vram.post_target_bytes = targets.vram_bytes;
            self.targets = Some(targets);
        }
        (iw, ih)
    }

    pub fn set_backdrop_blur_active(&mut self, active: bool) {
        self.post.set_kawase_active(active);
    }

    pub fn backdrop_blur_active(&self) -> bool {
        self.post.kawase_active()
    }

    /// Encodes one full frame (audio upload -> display/sanctuary `@compute` -> `.glb` PBR ->
    /// sanctuary water/beams/dust -> HDR sanitize -> bloom -> ACES tone-map -> optional UI overlay)
    /// into `output_view`.
    pub fn render_to_view<F>(
        &mut self,
        output_view: &wgpu::TextureView,
        output_w: u32,
        output_h: u32,
        camera: &TripodOrbitCamera,
        snap: &AudioFrameSnapshot,
        overlay_pass: F,
    ) -> FrameTelemetry
    where
        F: FnOnce(&wgpu::Device, &wgpu::Queue, &mut wgpu::CommandEncoder, &wgpu::TextureView, u32, u32),
    {
        self.render_to_view_with_backdrop(
            output_view,
            output_w,
            output_h,
            camera,
            snap,
            |dev, queue, enc, target, _backdrop, w, h| {
                overlay_pass(dev, queue, enc, target, w, h);
            },
        )
    }

    /// Encodes one full frame and passes the live Dual-Kawase half-res optical bokeh view
    /// (`Some((view, target_generation))`) to `overlay_pass` when `backdrop_blur_active()` is true.
    pub fn render_to_view_with_backdrop<F>(
        &mut self,
        output_view: &wgpu::TextureView,
        output_w: u32,
        output_h: u32,
        camera: &TripodOrbitCamera,
        snap: &AudioFrameSnapshot,
        overlay_pass: F,
    ) -> FrameTelemetry
    where
        F: FnOnce(
            &wgpu::Device,
            &wgpu::Queue,
            &mut wgpu::CommandEncoder,
            &wgpu::TextureView,
            Option<(&wgpu::TextureView, u64)>,
            u32,
            u32,
        ),
    {
        let t0 = Instant::now();
        let dt = self
            .fixed_dt_override
            .unwrap_or_else(|| self.last_frame_instant.elapsed().as_secs_f32())
            .clamp(0.001, 0.05);
        self.last_frame_instant = t0;
        let (iw, ih) = self.ensure_targets(output_w, output_h);

        self.audio_group0.upload(&self.queue, snap);
        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("sonora_frame_encoder"),
            });

        // 0. Native-DPI 2D layout & dynamic display target sizing
        let is_2d_mode = self.active_scene.is_none();
        let is_bare_vp = self.effective_presentation_mode() == PresentationMode::BareSpectrum;
        let is_ta_n77 = self.is_active_ta_n77();
        let is_seq_711 = self.is_active_seq_711();
        let is_sh_8066 = self.is_active_sh_8066();
        let is_se_9 = self.is_active_se_9();
        let is_klark_dn60 = self.is_active_klark_dn60();
        let is_p99rs = self.is_active_pioneer_p99rs();
        let is_cda9887 = self.is_active_alpine_cda9887();
        if is_2d_mode && is_se_9 {
            let _ = self.se_9_state.step_servo(dt);
        }
        let n77_lamp_on = self.ta_n77_state.meter_lamp_on;
        let n77_dim_gain = self.ta_n77_state.lamp_dim_gain();
        let n77_range_x01 = self.ta_n77_state.range_x01;
        let n77_peak_hold = self.ta_n77_state.peak_hold_on;
        let seq_eq_db = self.seq_711_state.active_curve_db();
        let seq_active_mem = self.seq_711_state.active_memory;
        let seq_sel_band = self.seq_711_state.selected_band;
        let seq_cursor_hl = self.seq_711_state.cursor_adjusted;
        let seq_disp_mode = self.seq_711_state.display_mode.as_u8();
        let seq_eq_on = self.seq_711_state.eq_on;
        let seq_peak_hold = self.seq_711_state.peak_hold_on;
        let seq_dim_gain = self.seq_711_state.dimmer_gain();
        let sh_eq_l_db = self.sh_8066_state.live_l_db;
        let sh_eq_r_db = self.sh_8066_state.live_r_db;
        let sh_active_mem = self.sh_8066_state.active_memory;
        let sh_ch_mode = self.sh_8066_state.channel_mode.as_u8();
        let sh_disp_mode = self.sh_8066_state.display_mode.as_u8();
        let sh_eq_on = self.sh_8066_state.eq_on;
        let sh_locked = self.sh_8066_state.locked;
        let se9_eq_l_db = self.se_9_state.current_l_db;
        let se9_eq_r_db = self.se_9_state.current_r_db;
        let se9_active_mem = self.se_9_state.active_memory_i32();
        let se9_ch_mode = self.se_9_state.channel_mode.as_u8();
        let se9_eq_on = self.se_9_state.eq_on;
        let dn_input_mic = self.klark_dn60_state.input_mode == crate::Dn60InputMode::Mic;
        let dn_a_wtg = self.klark_dn60_state.a_weighting;
        let dn_res_2db = self.klark_dn60_state.res_2db;
        let dn_resp_mode = self.klark_dn60_state.resp_mode.as_u8();
        let dn_peak_det = self.klark_dn60_state.detector_mode == crate::Dn60DetectorMode::Peak;
        let dn_max_hold = self.klark_dn60_state.max_hold_on;
        let dn_clear_epoch = self.klark_dn60_state.clear_peaks_epoch;
        let dn_active_mem = self.klark_dn60_state.active_memory_i32();
        let dn_mem_curve = self.klark_dn60_state.active_memory_curve();
        let dn_ref_off_db = self.klark_dn60_state.ref_offset_db();
        let dn_intensity_gain = self.klark_dn60_state.intensity_gain();
        let p99_oel_mode = self.pioneer_p99rs_state.disp_mode.as_u8();
        let p99_xover_on = self.pioneer_p99rs_state.xover_on;
        let p99_xover_focus = self.pioneer_p99rs_state.xover_focus.as_u8();
        let p99_auto_ta_on = self.pioneer_p99rs_state.auto_ta_on;
        let p99_oel_gain = self.pioneer_p99rs_state.dimmer.oel_gain();
        let p99_vol_step = self.pioneer_p99rs_state.vol_step();
        let p99_source_idx = self.pioneer_p99rs_state.source.as_u8();
        let cda_view_mode = self.alpine_cda9887_state.view_mode.as_u8();
        let cda_illum_idx = self.alpine_cda9887_state.illum.as_u8();
        let cda_imprint_on = self.alpine_cda9887_state.imprint_on;
        let cda_mx_pro_on = self.alpine_cda9887_state.mx_pro_on;
        let cda_preset_idx = self.alpine_cda9887_state.preset_idx;
        let cda_biolite_gain = self.alpine_cda9887_state.dimmer.biolite_gain();
        let cda_vol_step = self.alpine_cda9887_state.vol_step();
        let cda_source_idx = self.alpine_cda9887_state.source.as_u8();
        let fp_layout = self.current_faceplate_layout(iw, ih);
        let (disp_w, disp_h) = self.current_display_target_size(iw, ih);
        if is_2d_mode {
            if let Some(ref mut ctrl) = self.active_controller {
                if is_ta_n77 {
                    ctrl.sync_ta_n77es_panel(
                        n77_lamp_on,
                        n77_dim_gain,
                        n77_range_x01,
                        n77_peak_hold,
                        is_bare_vp,
                    );
                } else if is_seq_711 {
                    ctrl.sync_seq_711_panel(
                        seq_eq_db,
                        seq_active_mem,
                        seq_sel_band,
                        seq_cursor_hl,
                        seq_disp_mode,
                        seq_eq_on,
                        seq_peak_hold,
                        seq_dim_gain,
                        is_bare_vp,
                    );
                } else if is_sh_8066 {
                    ctrl.sync_sh_8066_panel(
                        sh_eq_l_db,
                        sh_eq_r_db,
                        sh_active_mem,
                        sh_ch_mode,
                        sh_disp_mode,
                        sh_eq_on,
                        sh_locked,
                        is_bare_vp,
                    );
                } else if is_se_9 {
                    ctrl.sync_se_9_panel(
                        se9_eq_l_db,
                        se9_eq_r_db,
                        se9_active_mem,
                        se9_ch_mode,
                        se9_eq_on,
                        is_bare_vp,
                    );
                } else if is_klark_dn60 {
                    ctrl.sync_klark_dn60_panel(
                        dn_input_mic,
                        dn_a_wtg,
                        dn_res_2db,
                        dn_resp_mode,
                        dn_peak_det,
                        dn_max_hold,
                        dn_clear_epoch,
                        dn_active_mem,
                        dn_mem_curve,
                        dn_ref_off_db,
                        dn_intensity_gain,
                        is_bare_vp,
                    );
                } else if is_p99rs {
                    ctrl.sync_pioneer_p99rs_panel(
                        p99_oel_mode,
                        p99_xover_on,
                        p99_xover_focus,
                        p99_auto_ta_on,
                        p99_oel_gain,
                        p99_vol_step,
                        p99_source_idx,
                        is_bare_vp,
                    );
                } else if is_cda9887 {
                    ctrl.sync_alpine_cda9887_panel(
                        cda_view_mode,
                        cda_illum_idx,
                        cda_imprint_on,
                        cda_mx_pro_on,
                        cda_preset_idx,
                        cda_biolite_gain,
                        cda_vol_step,
                        cda_source_idx,
                        is_bare_vp,
                    );
                }
                let d = ctrl.ensure_resolution(&self.device, disp_w, disp_h);
                self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            } else if let Some(ref mut mm_rt) = self.minimeters_rt {
                let d = self.minimeters_pipe.resize_runtime(&self.device, mm_rt, disp_w, disp_h);
                self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            } else if let Some(ref mut wv_rt) = self.wave01_vfd_rt {
                let d = self.wave01_vfd_pipes.resize_runtime(&self.device, wv_rt, disp_w, disp_h);
                self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            } else if let Some(ref mut wv2_rt) = self.wave02_vfd_rt {
                let d = self.wave02_vfd_pipes.resize_runtime(&self.device, wv2_rt, disp_w, disp_h);
                self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            } else if let Some(ref mut wv3_rt) = self.wave03_car_rt {
                let d = self.wave03_car_pipes.resize_runtime(&self.device, wv3_rt, disp_w, disp_h);
                self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            } else if let Some(ref mut wv4_rt) = self.wave04_car_rt {
                let d = self.wave04_car_pipes.resize_runtime(&self.device, wv4_rt, disp_w, disp_h);
                self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            } else if let Some(ref mut wv5_rt) = self.wave05_car_rt {
                let d = self.wave05_car_pipes.resize_runtime(&self.device, wv5_rt, disp_w, disp_h);
                self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            } else if let Some(ref mut wv6_rt) = self.wave06_car_rt {
                let d = self.wave06_car_pipes.resize_runtime(&self.device, wv6_rt, disp_w, disp_h);
                self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            } else if let Some(ref mut wv7_rt) = self.wave07_car_rt {
                let d = self.wave07_car_pipes.resize_runtime(&self.device, wv7_rt, disp_w, disp_h);
                self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            } else if let Some(ref mut wv8_rt) = self.wave08_car_rt {
                let d = self.wave08_car_pipes.resize_runtime(&self.device, wv8_rt, disp_w, disp_h);
                self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            } else if let Some(ref mut wv9_rt) = self.wave09_mastering_rt {
                let d = self.wave09_mastering_pipes.resize_runtime(&self.device, wv9_rt, disp_w, disp_h);
                self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            } else if let Some(ref mut wv10_rt) = self.wave10_mastering_rt {
                let d = self.wave10_mastering_pipes.resize_runtime(&self.device, wv10_rt, disp_w, disp_h);
                self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            } else if self.active_display != HardwareDisplayKind::None {
                let d = self.displays.ensure_resolution_for_kind(&self.device, self.active_display, disp_w, disp_h);
                self.vram.shared_bytes = (self.vram.shared_bytes as i64 + d).max(0) as u64;
            }
        }
        if is_2d_mode && self.is_active_ta_e2000() {
            let ta_layout = SonyTaE2000Layout::compute(
                iw,
                ih,
                self.top_bar_inset_px,
                self.effective_presentation_mode(),
            );
            let sd = self
                .sony_ta_e2000_fp
                .ensure_deck_silkscreen(&self.device, &self.queue, &ta_layout);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        } else {
            let sd = self.sony_ta_e2000_fp.release_silkscreen(&self.device);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        }
        if is_2d_mode && is_ta_n77 {
            let n77_layout = SonyTaN77EsLayout::compute(
                iw,
                ih,
                self.top_bar_inset_px,
                self.effective_presentation_mode(),
            );
            let sd = self
                .sony_ta_n77_fp
                .ensure_deck_silkscreen(&self.device, &self.queue, &n77_layout);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        } else {
            let sd = self.sony_ta_n77_fp.release_silkscreen(&self.device);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        }
        if is_2d_mode && is_seq_711 {
            let seq_layout = SonySeq711Layout::compute(
                iw,
                ih,
                self.top_bar_inset_px,
                self.effective_presentation_mode(),
            );
            let sd = self
                .sony_seq_711_fp
                .ensure_deck_silkscreen(&self.device, &self.queue, &seq_layout);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        } else {
            let sd = self.sony_seq_711_fp.release_silkscreen(&self.device);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        }
        if is_2d_mode && is_sh_8066 {
            let sh_layout = TechnicsSh8066Layout::compute(
                iw,
                ih,
                self.top_bar_inset_px,
                self.effective_presentation_mode(),
            );
            let sd = self
                .technics_sh_8066_fp
                .ensure_deck_silkscreen(&self.device, &self.queue, &sh_layout);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        } else {
            let sd = self.technics_sh_8066_fp.release_silkscreen(&self.device);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        }
        if is_2d_mode && is_se_9 {
            let se9_layout = SansuiSe9Layout::compute(
                iw,
                ih,
                self.top_bar_inset_px,
                self.effective_presentation_mode(),
            );
            let sd = self
                .sansui_se_9_fp
                .ensure_deck_silkscreen(&self.device, &self.queue, &se9_layout);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        } else {
            let sd = self.sansui_se_9_fp.release_silkscreen(&self.device);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        }
        if is_2d_mode && is_klark_dn60 {
            let dn_layout = KlarkDn60Layout::compute(
                iw,
                ih,
                self.top_bar_inset_px,
                self.effective_presentation_mode(),
            );
            let sd = self
                .klark_dn60_fp
                .ensure_deck_silkscreen(&self.device, &self.queue, &dn_layout);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        } else {
            let sd = self.klark_dn60_fp.release_silkscreen(&self.device);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        }
        if is_2d_mode && is_p99rs {
            let p99_layout = PioneerP99RsLayout::compute(
                iw,
                ih,
                self.top_bar_inset_px,
                self.effective_presentation_mode(),
            );
            let sd = self
                .pioneer_p99rs_fp
                .ensure_deck_silkscreen(&self.device, &self.queue, &p99_layout);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        } else {
            let sd = self.pioneer_p99rs_fp.release_silkscreen(&self.device);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        }
        if is_2d_mode && is_cda9887 {
            let cda_layout = AlpineCda9887Layout::compute(
                iw,
                ih,
                self.top_bar_inset_px,
                self.effective_presentation_mode(),
            );
            let sd = self
                .alpine_cda9887_fp
                .ensure_deck_silkscreen(&self.device, &self.queue, &cda_layout);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        } else {
            let sd = self.alpine_cda9887_fp.release_silkscreen(&self.device);
            self.vram.active_preset_bytes =
                (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
        }

        // 1a. Modular Wave 11+ DisplayController dispatch (stages 3D articulation + bounce spill)
        if let Some(ref mut ctrl) = self.active_controller {
            ctrl.dispatch_compute(
                &self.queue,
                &mut enc,
                &self.audio_group0,
                self.active_scene.as_mut(),
                snap,
                dt,
            );
        }

        // 1b. Legacy Waves 01-10 hardware display & sanctuary compute kernels
        if self.active_controller.is_none() {
            match self.active_display {
                HardwareDisplayKind::None => {}
                HardwareDisplayKind::VfdStrD2020 => {
                    self.displays.update_vfd_str_uniform(&self.queue, snap, dt);
                    self.displays
                        .dispatch(&mut enc, &self.audio_group0, self.active_display);
                }
                HardwareDisplayKind::VfdTaE1000Esd
                | HardwareDisplayKind::VfdTaE2000Esd
                | HardwareDisplayKind::VfdStrD1011S
                | HardwareDisplayKind::VfdStrAv850 => {
                    if let Some(ref mut wv_rt) = self.wave01_vfd_rt {
                        if wv_rt.kind == HardwareDisplayKind::VfdTaE2000Esd {
                            wv_rt.e2000_source_code = self.ta_e2000_state.vfd_source_code();
                            if wv_rt.e2000_air_hx != self.ta_e2000_state.air_hx_enabled {
                                wv_rt.e2000_air_hx = self.ta_e2000_state.air_hx_enabled;
                                wv_rt.sync_dsp_state(&self.last_dsp_state);
                            }
                        }
                        self.wave01_vfd_pipes.update_and_dispatch(
                            &self.queue,
                            &mut enc,
                            &self.audio_group0,
                            wv_rt,
                            snap,
                            dt,
                        );
                    }
                }
                HardwareDisplayKind::VfdSeq333Es
                | HardwareDisplayKind::VfdSeq711
                | HardwareDisplayKind::VfdSeq411
                | HardwareDisplayKind::VfdMhc99Es
                | HardwareDisplayKind::VfdTechnicsGe90 => {
                    if let Some(ref mut wv2_rt) = self.wave02_vfd_rt {
                        self.wave02_vfd_pipes.update_and_dispatch(
                            &self.queue,
                            &mut enc,
                            &self.audio_group0,
                            wv2_rt,
                            snap,
                            dt,
                        );
                    }
                }
                HardwareDisplayKind::VfdCarSonyXe744
                | HardwareDisplayKind::VfdCarSonyXe90Mk2
                | HardwareDisplayKind::VfdCarAlpine3331
                | HardwareDisplayKind::VfdCarPioneerCarrozzeria => {
                    if let Some(ref mut wv3_rt) = self.wave03_car_rt {
                        self.wave03_car_pipes.update_and_dispatch(
                            &self.queue,
                            &mut enc,
                            &self.audio_group0,
                            wv3_rt,
                            snap,
                            dt,
                        );
                    }
                }
                HardwareDisplayKind::OelCarPioneerDehP8600
                | HardwareDisplayKind::VfdCarSonyBlackPanel
                | HardwareDisplayKind::VfdCarSonyXrC900 => {
                    if let Some(ref mut wv4_rt) = self.wave04_car_rt {
                        self.wave04_car_pipes.update_and_dispatch(
                            &self.queue,
                            &mut enc,
                            &self.audio_group0,
                            wv4_rt,
                            snap,
                            dt,
                        );
                    }
                }
                HardwareDisplayKind::VfdCarAlpine7909Stack
                | HardwareDisplayKind::VfdCarSonyCdxM8800
                | HardwareDisplayKind::OledCarSonyXav9500Es => {
                    if let Some(ref mut wv5_rt) = self.wave05_car_rt {
                        self.wave05_car_pipes.update_and_dispatch(
                            &self.queue,
                            &mut enc,
                            &self.audio_group0,
                            wv5_rt,
                            snap,
                            dt,
                        );
                    }
                }
                HardwareDisplayKind::VfdCarSonyXe8Mk2
                | HardwareDisplayKind::VfdCarSonyXplodM630
                | HardwareDisplayKind::VfdCarAlpineCda7930
                | HardwareDisplayKind::OelCarPioneerDehP9400Mp => {
                    if let Some(ref mut wv6_rt) = self.wave06_car_rt {
                        self.wave06_car_pipes.update_and_dispatch(
                            &self.queue,
                            &mut enc,
                            &self.audio_group0,
                            wv6_rt,
                            snap,
                            dt,
                        );
                    }
                }
                HardwareDisplayKind::PictCarJvcKameleon
                | HardwareDisplayKind::FlCarKenwoodKdcX969
                | HardwareDisplayKind::VfdCarEclipseCd8455
                | HardwareDisplayKind::LedCarAudioControlEqs => {
                    if let Some(ref mut wv7_rt) = self.wave07_car_rt {
                        self.wave07_car_pipes.update_and_dispatch(
                            &self.queue,
                            &mut enc,
                            &self.audio_group0,
                            wv7_rt,
                            snap,
                            dt,
                        );
                    }
                }
                HardwareDisplayKind::VfdCarJdmTower
                | HardwareDisplayKind::TftAuto8R34Mfd
                | HardwareDisplayKind::VfdWanganCockpit2Din => {
                    if let Some(ref mut wv8_rt) = self.wave08_car_rt {
                        self.wave08_car_pipes.update_and_dispatch(
                            &self.queue,
                            &mut enc,
                            &self.audio_group0,
                            wv8_rt,
                            snap,
                            dt,
                        );
                    }
                }
                HardwareDisplayKind::DpxTektronixRsa5126B
                | HardwareDisplayKind::RgbPioneerClubDeck
                | HardwareDisplayKind::SdrPanadapterWaterfall
                | HardwareDisplayKind::OpticHarmonicSpiral
                | HardwareDisplayKind::MasteringTonalBalance => {
                    if let Some(ref mut wv9_rt) = self.wave09_mastering_rt {
                        self.wave09_mastering_pipes.update_and_dispatch(
                            &self.queue,
                            &mut enc,
                            &self.audio_group0,
                            wv9_rt,
                            snap,
                            dt,
                        );
                    }
                }
                HardwareDisplayKind::MasteringLoudnessRadar
                | HardwareDisplayKind::MasteringLogSpectrogram
                | HardwareDisplayKind::MasteringMsVectorscope
                | HardwareDisplayKind::MasteringMultibandCorrelometer
                | HardwareDisplayKind::HarmonicEulerTonnetz => {
                    if let Some(ref mut wv10_rt) = self.wave10_mastering_rt {
                        self.wave10_mastering_pipes.update_and_dispatch(
                            &self.queue,
                            &mut enc,
                            &self.audio_group0,
                            wv10_rt,
                            snap,
                            dt,
                        );
                    }
                }
                HardwareDisplayKind::MiniMetersQuad => {
                    if let Some(ref mut mm_rt) = self.minimeters_rt {
                        self.minimeters_pipe.update_and_dispatch(
                            &self.queue,
                            &mut enc,
                            &self.audio_group0,
                            mm_rt,
                            snap,
                            dt,
                        );
                    }
                }
                _ => {
                    self.displays
                        .dispatch(&mut enc, &self.audio_group0, self.active_display);
                }
            }
        }
        if let Some(ref mut s_rt) = self.sanctuary_rt {
            self.sanctuary_pipe.update_and_dispatch_compute(
                &self.queue,
                &mut enc,
                &self.audio_group0,
                s_rt,
                snap,
                dt,
            );
        }

        let eye = camera.eye_position();
        let vp = camera.view_proj_matrix(output_w.max(1) as f32 / output_h.max(1) as f32);
        let is_sanctuary = self.sanctuary_rt.is_some();
        let is_wangan = self.wangan_rt.is_some();
        let quality_y = if let Some(ref rt) = self.sanctuary_rt {
            2.0 + rt.warmth_01.clamp(0.0, 1.0)
        } else if let Some(ref mut w_rt) = self.wangan_rt {
            self.wangan_pipe.update_uniform(&self.queue, w_rt, dt);
            4.0 + w_rt.sodium_phase_01()
        } else {
            1.0
        };
        let exposure = if let Some(ref rt) = self.sanctuary_rt {
            rt.exposure_ev
        } else if let Some(ref w_rt) = self.wangan_rt {
            w_rt.exposure_ev
        } else {
            1.08
        };

        self.pbr.stage_optics.tick(dt);
        if let Some(ref mut scene) = self.active_scene {
            scene.tick_control_kinematics(&self.queue, dt);
        }
        let ceremony = self.pbr.stage_optics.ceremony_sample();

        let explode_t = self.pbr.stage_optics.explode_t();
        let (explode_axis, tier1_disp_m) = if let Some(ref scene) = self.active_scene {
            (scene.explode_axis, scene.tier_offsets_m[1] * explode_t)
        } else {
            (glam::Vec3::Z, 0.0)
        };
        let disp_bounce_shift = explode_axis * tier1_disp_m;

        let mut bounce = self.active_diegetic_bounce();
        bounce.color_power[3] *= ceremony.display_anode_gain;

        let (bounce_rect, chassis_foot) = if let Some(ref scene) = self.active_scene {
            let (cmin, cmax) = scene.chassis_world_aabb;
            let foot = [
                0.5 * (cmin.x + cmax.x),
                0.5 * (cmin.z + cmax.z),
                (0.5 * (cmax.x - cmin.x)).max(0.05),
                (0.5 * (cmax.z - cmin.z)).max(0.03),
            ];
            let rect = if let Some((dmin, dmax)) = scene.display_world_aabb {
                bounce.pos_radius[0] = 0.5 * (dmin.x + dmax.x) + disp_bounce_shift.x;
                bounce.pos_radius[1] = 0.5 * (dmin.y + dmax.y) + disp_bounce_shift.y;
                bounce.pos_radius[2] = dmax.z + disp_bounce_shift.z;
                [
                    (0.5 * (dmax.x - dmin.x)).max(0.04),
                    (0.5 * (dmax.y - dmin.y)).max(0.02),
                    dmax.z + disp_bounce_shift.z,
                    cmin.y,
                ]
            } else {
                bounce.pos_radius[0] += disp_bounce_shift.x;
                bounce.pos_radius[1] += disp_bounce_shift.y;
                bounce.pos_radius[2] += disp_bounce_shift.z;
                [0.14, 0.045, bounce.pos_radius[2], cmin.y]
            };
            (rect, foot)
        } else {
            ([0.14, 0.045, bounce.pos_radius[2], -0.075], [0.0, 0.0, 0.22, 0.14])
        };

        let cam_u = CameraUniform {
            view_proj: vp.to_cols_array_2d(),
            eye_pos: [eye.x, eye.y, eye.z, 1.0],
            quality: [
                exposure,
                quality_y,
                self.start_instant.elapsed().as_secs_f32(),
                self.quality.msaa_samples() as f32,
            ],
            bounce_pos: bounce.pos_radius,
            bounce_color: bounce.color_power,
            bounce_rect,
            chassis_foot,
            plinth_albedo: self.pbr.stage_optics.plinth_albedo_vec(),
            stage_key: self.pbr.stage_optics.stage_key_vec(),
            stage_rim: self.pbr.stage_optics.stage_rim_vec(),
            stage_fill_ibl: self.pbr.stage_optics.stage_fill_ibl_vec(),
            stage_ibl_tint: self.pbr.stage_optics.stage_ibl_tint_vec(),
            stage_fx: self.pbr.stage_optics.stage_fx_vec(),
            explode_vec: [explode_axis.x, explode_axis.y, explode_axis.z, explode_t],
        };
        self.pbr.update_camera(&self.queue, &cam_u);


        let mut is_sanctuary_2d = false;
        if is_2d_mode && self.active_engine == SceneEngineKind::BrutalistSanctuary3d && self.active_display == HardwareDisplayKind::None {
            let d = self.faceplate_2d.ensure_and_dispatch_sanctuary_2d(
                &self.device,
                &self.queue,
                &mut enc,
                &self.audio_group0,
                disp_w,
                disp_h,
                1.10,
                0.55,
                0.65,
            );
            self.vram.active_preset_bytes = (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            is_sanctuary_2d = true;
        }

        let targets = self.targets.as_ref().unwrap();
        let mut draw_calls = 0u32;
        let mut triangles = 0u32;

        // 2. Native-DPI 2D Faceplate/BareSpectrum pass (no 3D tables/boxes!) or legacy PBR pass
        if is_2d_mode {
            if self.is_active_ta_e2000() {
                let ta_disp_view = if let Some(ref wv) = self.wave01_vfd_rt {
                    &wv.view
                } else if self.active_display != HardwareDisplayKind::None {
                    self.displays.active_view(self.active_display)
                } else {
                    self.faceplate_2d.fallback_view()
                };
                let ta_layout = SonyTaE2000Layout::compute(
                    iw,
                    ih,
                    self.top_bar_inset_px,
                    self.effective_presentation_mode(),
                );
                let bounce_energy = self
                    .wave01_vfd_rt
                    .as_ref()
                    .map(|rt| rt.bounce_energy)
                    .unwrap_or(0.0);
                let ta_u = self.sony_ta_e2000_fp.build_uniform(
                    &ta_layout,
                    &self.ta_e2000_state,
                    &self.last_dsp_state,
                    self.custom_param_norms,
                    self.input_gain_norm,
                    snap.macro_envelope,
                    bounce_energy,
                    self.hovered_fp_knob,
                    self.hovered_fp_btn,
                );
                self.sony_ta_e2000_fp.draw(
                    &self.device,
                    &self.queue,
                    &mut enc,
                    &targets.hdr_raw_view,
                    ta_disp_view,
                    &ta_u,
                );
            } else if self.is_active_ta_n77() {
                let n77_disp_view = self
                    .active_controller
                    .as_ref()
                    .map(|c| c.display_view())
                    .unwrap_or_else(|| self.faceplate_2d.fallback_view());
                let n77_layout = SonyTaN77EsLayout::compute(
                    iw,
                    ih,
                    self.top_bar_inset_px,
                    self.effective_presentation_mode(),
                );
                let n77_u = self.sony_ta_n77_fp.build_uniform(
                    &n77_layout,
                    &self.ta_n77_state,
                    self.custom_param_norms,
                    snap.macro_envelope,
                    self.hovered_fp_knob,
                    self.hovered_fp_btn,
                );
                self.sony_ta_n77_fp.draw(
                    &self.device,
                    &self.queue,
                    &mut enc,
                    &targets.hdr_raw_view,
                    n77_disp_view,
                    &n77_u,
                );
            } else if self.is_active_seq_711() {
                let seq_disp_view = self
                    .active_controller
                    .as_ref()
                    .map(|c| c.display_view())
                    .unwrap_or_else(|| self.faceplate_2d.fallback_view());
                let seq_layout = SonySeq711Layout::compute(
                    iw,
                    ih,
                    self.top_bar_inset_px,
                    self.effective_presentation_mode(),
                );
                let seq_u = self.sony_seq_711_fp.build_uniform(
                    &seq_layout,
                    &self.seq_711_state,
                    snap.macro_envelope,
                    self.hovered_fp_btn,
                );
                self.sony_seq_711_fp.draw(
                    &self.device,
                    &self.queue,
                    &mut enc,
                    &targets.hdr_raw_view,
                    seq_disp_view,
                    &seq_u,
                );
            } else if self.is_active_sh_8066() {
                let sh_disp_view = self
                    .active_controller
                    .as_ref()
                    .map(|c| c.display_view())
                    .unwrap_or_else(|| self.faceplate_2d.fallback_view());
                let sh_layout = TechnicsSh8066Layout::compute(
                    iw,
                    ih,
                    self.top_bar_inset_px,
                    self.effective_presentation_mode(),
                );
                let sh_u = self.technics_sh_8066_fp.build_uniform(
                    &sh_layout,
                    &self.sh_8066_state,
                    snap.macro_envelope,
                    self.hovered_fp_btn,
                    self.hovered_fp_touch,
                );
                self.technics_sh_8066_fp.draw(
                    &self.device,
                    &self.queue,
                    &mut enc,
                    &targets.hdr_raw_view,
                    sh_disp_view,
                    &sh_u,
                );
            } else if self.is_active_se_9() {
                let se9_disp_view = self
                    .active_controller
                    .as_ref()
                    .map(|c| c.display_view())
                    .unwrap_or_else(|| self.faceplate_2d.fallback_view());
                let se9_layout = SansuiSe9Layout::compute(
                    iw,
                    ih,
                    self.top_bar_inset_px,
                    self.effective_presentation_mode(),
                );
                let se9_u = self.sansui_se_9_fp.build_uniform(
                    &se9_layout,
                    &self.se_9_state,
                    snap.macro_envelope,
                    self.hovered_fp_btn,
                    self.hovered_fp_knob,
                    self.hovered_fp_fader,
                );
                self.sansui_se_9_fp.draw(
                    &self.device,
                    &self.queue,
                    &mut enc,
                    &targets.hdr_raw_view,
                    se9_disp_view,
                    &se9_u,
                );
            } else if self.is_active_klark_dn60() {
                let dn_disp_view = self
                    .active_controller
                    .as_ref()
                    .map(|c| c.display_view())
                    .unwrap_or_else(|| self.faceplate_2d.fallback_view());
                let dn_layout = KlarkDn60Layout::compute(
                    iw,
                    ih,
                    self.top_bar_inset_px,
                    self.effective_presentation_mode(),
                );
                let dn_u = self.klark_dn60_fp.build_uniform(
                    &dn_layout,
                    &self.klark_dn60_state,
                    snap.macro_envelope,
                    self.hovered_fp_btn,
                    self.hovered_fp_knob,
                );
                self.klark_dn60_fp.draw(
                    &self.device,
                    &self.queue,
                    &mut enc,
                    &targets.hdr_raw_view,
                    dn_disp_view,
                    &dn_u,
                );
            } else if self.is_active_pioneer_p99rs() {
                let p99_disp_view = self
                    .active_controller
                    .as_ref()
                    .map(|c| c.display_view())
                    .unwrap_or_else(|| self.faceplate_2d.fallback_view());
                let p99_layout = PioneerP99RsLayout::compute(
                    iw,
                    ih,
                    self.top_bar_inset_px,
                    self.effective_presentation_mode(),
                );
                let p99_u = self.pioneer_p99rs_fp.build_uniform(
                    &p99_layout,
                    &self.pioneer_p99rs_state,
                    snap.macro_envelope,
                    self.hovered_fp_btn,
                    self.hovered_fp_knob,
                );
                self.pioneer_p99rs_fp.draw(
                    &self.device,
                    &self.queue,
                    &mut enc,
                    &targets.hdr_raw_view,
                    p99_disp_view,
                    &p99_u,
                );
            } else if self.is_active_alpine_cda9887() {
                let cda_disp_view = self
                    .active_controller
                    .as_ref()
                    .map(|c| c.display_view())
                    .unwrap_or_else(|| self.faceplate_2d.fallback_view());
                let cda_layout = AlpineCda9887Layout::compute(
                    iw,
                    ih,
                    self.top_bar_inset_px,
                    self.effective_presentation_mode(),
                );
                let cda_u = self.alpine_cda9887_fp.build_uniform(
                    &cda_layout,
                    &self.alpine_cda9887_state,
                    snap.macro_envelope,
                    self.hovered_fp_btn,
                    self.hovered_fp_knob,
                );
                self.alpine_cda9887_fp.draw(
                    &self.device,
                    &self.queue,
                    &mut enc,
                    &targets.hdr_raw_view,
                    cda_disp_view,
                    &cda_u,
                );
            } else {
                let (family, finish, accent) = match self.active_preset_meta.as_ref() {
                    Some(meta) => meta.faceplate_profile(),
                    None => (
                        sonora_core::FaceplateFamily::HiFiRack,
                        sonora_core::FaceplateFinish::DarkAnodizedTitanium,
                        [0.14, 0.94, 0.72],
                    ),
                };
                let title_str = self
                    .active_preset_meta
                    .as_ref()
                    .map(|m| m.title)
                    .unwrap_or("SONORA STUDIO");
                let knob_strs: [&str; 4] = [
                    self.active_preset_meta
                        .as_ref()
                        .and_then(|m| m.params.first())
                        .map(|d| d.label)
                        .unwrap_or("PARAM"),
                    self.active_preset_meta
                        .as_ref()
                        .and_then(|m| m.params.get(1))
                        .map(|d| d.label)
                        .unwrap_or("PARAM"),
                    self.active_preset_meta
                        .as_ref()
                        .and_then(|m| m.params.get(2))
                        .map(|d| d.label)
                        .unwrap_or("PARAM"),
                    "INPUT GAIN",
                ];
                let btn_strs: [&str; 4] = ["BARE VIEW", "DBFB BASS", "DIRECT DRY", "RESET TUNE"];
                let header_px = (fp_layout.fp_rect[2] * 0.0095).clamp(13.0, 44.0).round();
                let silk_dims = self.faceplate_2d.prepare_silkscreen(
                    &self.queue,
                    title_str,
                    knob_strs,
                    btn_strs,
                    header_px,
                );

                let (w0, h0) = silk_dims[0];
                let header_label_rect = [
                    (fp_layout.ap_rect[0] + 2.0).round(),
                    (fp_layout.fp_rect[1] + (fp_layout.ap_rect[1] - fp_layout.fp_rect[1] - h0) * 0.50).round(),
                    w0,
                    h0,
                ];
                let mut knob_label_rects = [[0.0_f32; 4]; 4];
                let mut btn_label_rects = [[0.0_f32; 4]; 4];
                for i in 0..4 {
                    let k = fp_layout.knobs[i];
                    let (wk, hk) = silk_dims[1 + i];
                    knob_label_rects[i] = [
                        (k[0] - wk * 0.5).round(),
                        (k[1] + k[2] + 9.0).round(),
                        wk,
                        hk,
                    ];
                    let b = fp_layout.buttons[i];
                    let (wb, hb) = silk_dims[5 + i];
                    let left_pad = if i == 1 || i == 2 { 10.0 } else { 0.0 };
                    btn_label_rects[i] = [
                        ((b[0] + b[2] + left_pad - wb) * 0.5).round(),
                        ((b[1] + b[3] - hb) * 0.5).round(),
                        wb,
                        hb,
                    ];
                }

                let mut knobs = fp_layout.knobs;
                knobs[0][3] = self.custom_param_norms[0].clamp(0.0, 1.0);
                knobs[1][3] = self.custom_param_norms[1].clamp(0.0, 1.0);
                knobs[2][3] = self.custom_param_norms[2].clamp(0.0, 1.0);
                knobs[3][3] = self.input_gain_norm.clamp(0.0, 1.0);

                let fp_u = Faceplate2dUniform {
                    canvas_and_mode: [
                        fp_layout.vp_w,
                        fp_layout.vp_h,
                        fp_layout.top_inset_px,
                        if fp_layout.is_faceplate_2d { 1.0 } else { 0.0 },
                    ],
                    fp_rect: fp_layout.fp_rect,
                    ap_rect: fp_layout.ap_rect,
                    style: [
                        family_to_id(family),
                        finish_to_id(finish),
                        snap.macro_envelope.clamp(0.0, 1.0),
                        self.hovered_fp_knob as f32,
                    ],
                    knobs,
                    buttons: fp_layout.buttons,
                    btn_states: [
                        if !fp_layout.is_faceplate_2d { 1.0 } else { 0.0 },
                        if self.last_dsp_state.dbfb_enabled { 1.0 } else { 0.0 },
                        if self.last_dsp_state.dsp_bypass { 1.0 } else { 0.0 },
                        self.hovered_fp_btn as f32,
                    ],
                    accent: [
                        accent[0],
                        accent[1],
                        accent[2],
                        if family == sonora_core::FaceplateFamily::ExposedPcb { 1.0 } else { 0.0 },
                    ],
                    header_label_rect,
                    knob_label_rects,
                    btn_label_rects,
                };

                let disp_view = if is_sanctuary_2d {
                    self.faceplate_2d
                        .sanctuary_view()
                        .unwrap_or_else(|| self.faceplate_2d.fallback_view())
                } else if let Some(ref ctrl) = self.active_controller {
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
                } else if self.active_display != HardwareDisplayKind::None {
                    self.displays.active_view(self.active_display)
                } else {
                    self.faceplate_2d.fallback_view()
                };

                self.faceplate_2d.draw(
                    &self.device,
                    &self.queue,
                    &mut enc,
                    &targets.hdr_raw_view,
                    disp_view,
                    &fp_u,
                );
            }
            draw_calls = 1;
            triangles = 2;
        } else {
            let (color_view, resolve_target) = match &targets.hdr_msaa_view {
                Some(msaa_v) => (msaa_v, Some(&targets.hdr_raw_view)),
                None => (&targets.hdr_raw_view, None),
            };
            let clear_col = if is_sanctuary {
                wgpu::Color {
                    r: 0.018,
                    g: 0.022,
                    b: 0.030,
                    a: 1.0,
                }
            } else if is_wangan {
                wgpu::Color {
                    r: 0.010,
                    g: 0.009,
                    b: 0.011,
                    a: 1.0,
                }
            } else {
                self.pbr.stage_optics.clear_color()
            };
            let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("sonora_hdr_pbr_pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: color_view,
                    depth_slice: None,
                    resolve_target,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(clear_col),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &targets.depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });

            if let Some(scene) = &self.active_scene {
                let opaque = if targets.msaa_samples > 1 {
                    self.pbr.opaque_pipe_4x.as_ref().unwrap_or(&self.pbr.opaque_pipe_1x)
                } else {
                    &self.pbr.opaque_pipe_1x
                };
                let blend = if targets.msaa_samples > 1 {
                    self.pbr.blend_pipe_4x.as_ref().unwrap_or(&self.pbr.blend_pipe_1x)
                } else {
                    &self.pbr.blend_pipe_1x
                };

                pass.set_bind_group(0, &self.audio_group0.bind_group, &[]);
                pass.set_bind_group(1, &self.pbr.cam_bind_group, &[]);

                for pass_transparent in [false, true] {
                    pass.set_pipeline(if pass_transparent { blend } else { opaque });
                    for batch in &scene.batches {
                        if batch.is_transparent != pass_transparent {
                            continue;
                        }
                        pass.set_bind_group(2, &batch.material_bind_group, &[]);
                        pass.set_vertex_buffer(0, batch.vertex_buf.slice(..));
                        pass.set_vertex_buffer(1, batch.instance_buf.slice(..));
                        pass.set_index_buffer(batch.index_buf.slice(..), wgpu::IndexFormat::Uint32);
                        let inst_count = batch.instances.len() as u32;
                        pass.draw_indexed(0..batch.index_count, 0, 0..inst_count);
                        draw_calls += 1;
                        triangles = triangles.saturating_add(batch.triangle_count * inst_count);
                    }
                }
            }

            if let Some(ref s_rt) = self.sanctuary_rt {
                let (s_dc, s_tris) = self.sanctuary_pipe.draw_into_pass(
                    &mut pass,
                    &self.audio_group0,
                    &self.pbr,
                    s_rt,
                    targets.msaa_samples,
                );
                draw_calls += s_dc;
                triangles = triangles.saturating_add(s_tris);
            }
            if let Some(ref w_rt) = self.wangan_rt {
                let (w_dc, w_tris) = self.wangan_pipe.draw_into_pass(
                    &mut pass,
                    &self.audio_group0,
                    &self.pbr,
                    w_rt,
                    targets.msaa_samples,
                );
                draw_calls += w_dc;
                triangles = triangles.saturating_add(w_tris);
            }
        }

        // 3. HDR Sanitize -> Selective Bloom -> ACES Filmic Tonemap + Dither (+ optional Dual-Kawase)
        self.post.update_output_dims(&self.queue, output_w, output_h);
        self.post.dispatch_post(&mut enc, targets, output_view);

        // 4. Native-resolution UI overlay pass (receives half-res Kawase bokeh view when active)
        let backdrop = self
            .post
            .kawase_active()
            .then_some((&targets.kawase_half_view, targets.generation));
        overlay_pass(
            &self.device,
            &self.queue,
            &mut enc,
            output_view,
            backdrop,
            output_w,
            output_h,
        );

        self.queue.submit(Some(enc.finish()));
        let frame_ms = (t0.elapsed().as_secs_f64() * 1000.0) as f32;
        let fps = if frame_ms > 0.001 {
            (1000.0 / frame_ms).min(1000.0)
        } else {
            0.0
        };

        let tel = FrameTelemetry {
            fps,
            frame_ms,
            draw_calls,
            triangles,
            resident_vram_bytes: self.vram.total_bytes(),
            internal_res: (iw, ih),
            output_res: (output_w, output_h),
        };
        self.last_telemetry = tel;
        tel
    }

    /// Reads back the sanitized `Rgba16Float` HDR scene buffer (`hdr_clean_tex`) and counts
    /// pixels containing any non-finite (`NaN`/`Inf`) `f16` channel.
    pub fn count_non_finite_hdr_clean_pixels(&mut self) -> Result<usize, String> {
        let Some(targets) = self.targets.as_ref() else {
            return Ok(0);
        };
        let w = targets.width;
        let h = targets.height;
        let unpadded_row = w * 8; // Rgba16Float = 8 bytes/pixel
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let padded_row = unpadded_row.div_ceil(align) * align;
        let read_size = (padded_row * h) as u64;
        let read_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_hdr_clean_readback"),
            size: read_size,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("sonora_hdr_clean_readback_enc"),
            });
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &targets.hdr_clean_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &read_buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded_row),
                    rows_per_image: Some(h),
                },
            },
            wgpu::Extent3d {
                width: w,
                height: h,
                depth_or_array_layers: 1,
            },
        );
        self.queue.submit(Some(enc.finish()));

        let slice = read_buf.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
        rx.recv()
            .map_err(|e| format!("hdr readback recv failed: {e}"))?
            .map_err(|e| format!("hdr readback map failed: {e:?}"))?;

        let mapped = slice
            .get_mapped_range()
            .map_err(|e| format!("hdr get_mapped_range failed: {e:?}"))?;
        let mut bad = 0usize;
        for y in 0..h {
            let start = (y * padded_row) as usize;
            let row = &mapped[start..start + unpadded_row as usize];
            for px in row.chunks_exact(8) {
                let mut ok = true;
                for c in 0..4 {
                    let bits = u16::from_le_bytes([px[c * 2], px[c * 2 + 1]]);
                    if !f16::from_bits(bits).is_finite() {
                        ok = false;
                        break;
                    }
                }
                if !ok {
                    bad += 1;
                }
            }
        }
        drop(mapped);
        read_buf.unmap();
        Ok(bad)
    }

    /// Reads back the half-res Dual-Kawase optical bokeh texture (`kawase_half_tex`) as tightly packed RGBA8 bytes.
    pub fn readback_kawase_half_rgba(&mut self) -> Result<(u32, u32, Vec<u8>), String> {
        let targets = self
            .targets
            .as_ref()
            .ok_or_else(|| "no render targets allocated yet".to_string())?;
        let kw = (targets.width / 2).max(8);
        let kh = (targets.height / 2).max(8);
        let unpadded_row = kw * 4;
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let padded_row = unpadded_row.div_ceil(align) * align;
        let read_size = (padded_row * kh) as u64;
        let read_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_kawase_half_readback"),
            size: read_size,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("sonora_kawase_readback_enc"),
            });
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &targets.kawase_half_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &read_buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded_row),
                    rows_per_image: Some(kh),
                },
            },
            wgpu::Extent3d {
                width: kw,
                height: kh,
                depth_or_array_layers: 1,
            },
        );
        self.queue.submit(Some(enc.finish()));

        let slice = read_buf.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
        rx.recv()
            .map_err(|e| format!("kawase readback recv failed: {e}"))?
            .map_err(|e| format!("kawase readback map failed: {e:?}"))?;

        let mapped = slice
            .get_mapped_range()
            .map_err(|e| format!("kawase get_mapped_range failed: {e:?}"))?;
        let mut pixels = Vec::with_capacity((unpadded_row * kh) as usize);
        for y in 0..kh {
            let start = (y * padded_row) as usize;
            pixels.extend_from_slice(&mapped[start..start + unpadded_row as usize]);
        }
        drop(mapped);
        read_buf.unmap();
        Ok((kw, kh, pixels))
    }

    /// Renders headlessly to an offscreen `Rgba8UnormSrgb` texture, reads back RGBA bytes,
    /// and returns `(rgba_pixels, telemetry)`.
    pub fn render_offscreen_rgba<F>(
        &mut self,
        output_w: u32,
        output_h: u32,
        camera: &TripodOrbitCamera,
        snap: &AudioFrameSnapshot,
        overlay_pass: F,
    ) -> Result<(Vec<u8>, FrameTelemetry), String>
    where
        F: FnOnce(&wgpu::Device, &wgpu::Queue, &mut wgpu::CommandEncoder, &wgpu::TextureView, u32, u32),
    {
        self.render_offscreen_rgba_with_backdrop(
            output_w,
            output_h,
            camera,
            snap,
            |dev, queue, enc, target, _backdrop, w, h| {
                overlay_pass(dev, queue, enc, target, w, h);
            },
        )
    }

    /// Renders headlessly to an offscreen texture while passing the live Dual-Kawase bokeh backdrop
    /// view (when `backdrop_blur_active()` is true) to `overlay_pass`.
    pub fn render_offscreen_rgba_with_backdrop<F>(
        &mut self,
        output_w: u32,
        output_h: u32,
        camera: &TripodOrbitCamera,
        snap: &AudioFrameSnapshot,
        overlay_pass: F,
    ) -> Result<(Vec<u8>, FrameTelemetry), String>
    where
        F: FnOnce(
            &wgpu::Device,
            &wgpu::Queue,
            &mut wgpu::CommandEncoder,
            &wgpu::TextureView,
            Option<(&wgpu::TextureView, u64)>,
            u32,
            u32,
        ),
    {
        let out_tex = self.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_offscreen_out"),
            size: wgpu::Extent3d {
                width: output_w,
                height: output_h,
                depth_or_array_layers: 1,
            },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: self.output_format(),
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let out_view = out_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let tel = self.render_to_view_with_backdrop(
            &out_view,
            output_w,
            output_h,
            camera,
            snap,
            overlay_pass,
        );

        let unpadded_row = output_w * 4;
        let align = wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
        let padded_row = unpadded_row.div_ceil(align) * align;
        let read_size = (padded_row * output_h) as u64;
        let read_buf = self.device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_offscreen_readback"),
            size: read_size,
            usage: wgpu::BufferUsages::MAP_READ | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let mut enc = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("sonora_readback_enc"),
            });
        enc.copy_texture_to_buffer(
            wgpu::TexelCopyTextureInfo {
                texture: &out_tex,
                mip_level: 0,
                origin: wgpu::Origin3d::ZERO,
                aspect: wgpu::TextureAspect::All,
            },
            wgpu::TexelCopyBufferInfo {
                buffer: &read_buf,
                layout: wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(padded_row),
                    rows_per_image: Some(output_h),
                },
            },
            wgpu::Extent3d {
                width: output_w,
                height: output_h,
                depth_or_array_layers: 1,
            },
        );
        self.queue.submit(Some(enc.finish()));

        let slice = read_buf.slice(..);
        let (tx, rx) = std::sync::mpsc::channel();
        slice.map_async(wgpu::MapMode::Read, move |r| {
            let _ = tx.send(r);
        });
        let _ = self.device.poll(wgpu::PollType::wait_indefinitely());
        rx.recv()
            .map_err(|e| format!("readback recv failed: {e}"))?
            .map_err(|e| format!("readback map failed: {e:?}"))?;

        let mapped = slice
            .get_mapped_range()
            .map_err(|e| format!("get_mapped_range failed: {e:?}"))?;
        let mut pixels = Vec::with_capacity((unpadded_row * output_h) as usize);
        for y in 0..output_h {
            let start = (y * padded_row) as usize;
            pixels.extend_from_slice(&mapped[start..start + unpadded_row as usize]);
        }
        drop(mapped);
        read_buf.unmap();
        Ok((pixels, tel))
    }

    pub fn save_rgba_png(path: &Path, width: u32, height: u32, rgba: &[u8]) -> Result<(), String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| format!("create_dir_all {}: {e}", parent.display()))?;
        }
        image::save_buffer(path, rgba, width, height, image::ColorType::Rgba8)
            .map_err(|e| format!("save PNG {}: {e}", path.display()))
    }

    /// Captures a 100% chrome-free, HUD-free tone-mapped PNG frame of the live 3D stage
    /// at the requested swapchain resolution (preserving Studio Plinth, frozen DVR snapshot,
    /// Ghost Reference 3D display overlay, live `ControlKinematics`, and Watchmaker `X` tier).
    /// Handles `Bgra8*` swapchain swizzling automatically so saved PNG hues are exact on every OS.
    pub fn capture_clean_gallery_png(
        &mut self,
        output_w: u32,
        output_h: u32,
        camera: &TripodOrbitCamera,
        snap: &AudioFrameSnapshot,
        preset_id: &str,
        override_dir: Option<&Path>,
    ) -> Result<(std::path::PathBuf, Vec<u8>, FrameTelemetry), String> {
        let prev_blur = self.post.kawase_active();
        let prev_inset = self.top_bar_inset_px;
        self.set_backdrop_blur_active(false);
        self.top_bar_inset_px = 0.0;
        let res = self.render_offscreen_rgba(
            output_w,
            output_h,
            camera,
            snap,
            |_dev, _queue, _enc, _target, _w, _h| {},
        );
        self.top_bar_inset_px = prev_inset;
        self.set_backdrop_blur_active(prev_blur);
        let (mut pixels, tel) = res?;

        if matches!(
            self.output_format(),
            wgpu::TextureFormat::Bgra8Unorm | wgpu::TextureFormat::Bgra8UnormSrgb
        ) {
            for px in pixels.chunks_exact_mut(4) {
                px.swap(0, 2);
            }
        }

        let dir = resolve_gallery_capture_dir(override_dir);
        let safe_id: String = preset_id
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '_' })
            .collect();
        let ts = format_utc_compact_timestamp(std::time::SystemTime::now());
        let mut path = dir.join(format!("sonora_{safe_id}_{ts}.png"));
        if path.exists() {
            let ms = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .subsec_millis();
            path = dir.join(format!("sonora_{safe_id}_{ts}_{ms:03}.png"));
        }
        Self::save_rgba_png(&path, output_w, output_h, &pixels)?;
        Ok((path, pixels, tel))
    }
}

/// Resolves the `F12` clean gallery capture directory (`Pictures/Sonora/` with `./captures/` fallback).
pub fn resolve_gallery_capture_dir(override_dir: Option<&Path>) -> std::path::PathBuf {
    if let Some(p) = override_dir {
        return p.to_path_buf();
    }
    let home = if cfg!(windows) {
        std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME"))
    } else {
        std::env::var_os("HOME")
    };
    if let Some(h) = home.filter(|v| !v.is_empty()) {
        let pictures = std::path::PathBuf::from(h).join("Pictures");
        if pictures.is_dir() {
            return pictures.join("Sonora");
        }
    }
    std::path::PathBuf::from("captures")
}

/// Formats `SystemTime` as UTC compact ISO-8601 (`YYYYMMDDTHHMMSSZ`) using integer civil-from-days math.
pub fn format_utc_compact_timestamp(time: std::time::SystemTime) -> String {
    let secs = time
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs() as i64;
    let days = secs.div_euclid(86_400);
    let sec_of_day = secs.rem_euclid(86_400);
    let hour = sec_of_day / 3_600;
    let min = (sec_of_day % 3_600) / 60;
    let sec = sec_of_day % 60;

    // Howard Hinnant's civil_from_days algorithm (Gregorian proleptic calendar).
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097; // [0, 146096]
    let yoe = (doe - doe / 1_460 + doe / 36_524 - doe / 146_096) / 365; // [0, 399]
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100); // [0, 365]
    let mp = (5 * doy + 2) / 153; // [0, 11]
    let d = doy - (153 * mp + 2) / 5 + 1; // [1, 31]
    let m = if mp < 10 { mp + 3 } else { mp - 9 }; // [1, 12]
    let year = if m <= 2 { y + 1 } else { y };
    format!("{year:04}{m:02}{d:02}T{hour:02}{min:02}{sec:02}Z")
}

#[cfg(test)]
mod gallery_capture_tests {
    use super::*;

    #[test]
    fn utc_compact_timestamp_matches_known_epochs() {
        assert_eq!(
            format_utc_compact_timestamp(std::time::UNIX_EPOCH),
            "19700101T000000Z"
        );
        // 2026-12-29T16:35:42Z
        let t = std::time::UNIX_EPOCH + std::time::Duration::from_secs(1_798_562_142);
        assert_eq!(format_utc_compact_timestamp(t), "20261229T163542Z");
    }
}
