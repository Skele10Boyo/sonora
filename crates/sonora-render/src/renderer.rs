use std::path::Path;
use std::time::Instant;

use sonora_core::{
    BayFocus, DspChainState, HardwareDisplayKind, PresetMetadata,
    PresentationMode, SceneEngineKind,
};

use crate::audio_gpu::{AudioGroup0Resources, AUDIO_TEX_TEXELS};
use crate::dual_bay::{compute_dual_bay_split, SecondaryRenderBay};
use crate::displays::{
    CarOelWave04Pipelines, CarOelWave04Runtime, CarVfdWave03Pipelines, CarVfdWave03Runtime,
    CarVfdWave05Pipelines, CarVfdWave05Runtime, CarVfdWave06Pipelines, CarVfdWave06Runtime,
    CarVfdWave07Pipelines, CarVfdWave07Runtime, CarVfdWave08Pipelines, CarVfdWave08Runtime, DisplayController, DisplayControllerRegistry, HardwareDisplayCompute,
    MasteringWave09Pipelines, MasteringWave09Runtime, MasteringWave10Pipelines,
    MasteringWave10Runtime, NdspWave15Provider, RtaWave11Provider, RtaWave12Provider,
    ScopesWave13Provider, ScopesWave14Provider, SonyVfdWave01Pipelines, SonyVfdWave01Runtime,
    SonyVfdWave02Pipelines, SonyVfdWave02Runtime, BioliteAlpineCda9887Provider, LedKlarkDn60Provider,
    OelPioneerP99RsProvider,
    VfdKenwoodKdcProvider, VfdSe9Provider, VfdSeq711Provider, VfdSh8066Provider,
    VfdSonyXrC900Provider, VfdTaE9000Provider, VuTaN77EsProvider, Wave16FlagshipProvider,
};
use crate::faceplate_2d::{
    Faceplate2dCompositor, Faceplate2dLayout,
};
use crate::faceplates::{
    BespokeFaceplate, BrandDecalCache, FaceplateButtonCommand, FaceplateHitCtx,
    FaceplateInputOutcome, OpticalMaterialPack,
};
use crate::glb_scene::{GlbScene, PbrSharedPipeline};
use crate::ibl::StudioIblResources;
use crate::minimeters::{MiniMetersPipeline, MiniMetersRuntime};
use crate::post::{PostChain, PostTargets};
use crate::quality::{FrameCapMode, QualityProfile, VramResidencyBudget};
use crate::sanctuary::{SanctuaryPipeline, SanctuaryRuntime};
use crate::wangan::{WanganPipeline, WanganRuntime};


pub use crate::renderer_readback::{format_utc_compact_timestamp, resolve_gallery_capture_dir};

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
    pub decal_cache: BrandDecalCache,
    pub materials: std::sync::Arc<OpticalMaterialPack>,
    pub active_faceplate: Option<Box<dyn BespokeFaceplate>>,
    pub secondary_bay: Option<Box<SecondaryRenderBay>>,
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
    pub(crate) targets: Option<PostTargets>,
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
    pub(crate) last_dsp_state: DspChainState,
    pub(crate) master_volume_norm: f32,
    pub(crate) start_instant: Instant,
    pub(crate) last_frame_instant: Instant,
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
        let materials = std::sync::Arc::new(OpticalMaterialPack::load(&device, &queue));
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
        controller_registry.register(VuTaN77EsProvider::new(&device, &audio_group0, &materials));
        controller_registry.register(VfdSeq711Provider::new(&device, &audio_group0));
        controller_registry.register(VfdSh8066Provider::new(&device, &audio_group0));
        controller_registry.register(VfdSe9Provider::new(&device, &audio_group0));
        controller_registry.register(LedKlarkDn60Provider::new(&device, &audio_group0));
        controller_registry.register(OelPioneerP99RsProvider::new(&device, &audio_group0));
        controller_registry.register(BioliteAlpineCda9887Provider::new(&device, &audio_group0));
        controller_registry.register(VfdSonyXrC900Provider::new(&device, &audio_group0));
        controller_registry.register(VfdKenwoodKdcProvider::new(&device, &audio_group0));
        controller_registry.register(VfdTaE9000Provider::new(&device, &audio_group0));
        controller_registry.register(crate::displays::GoniometerProvider::new(&device, &audio_group0));
        controller_registry.register(crate::displays::SpectrogramProvider::new(&device, &audio_group0));
        controller_registry.register(crate::displays::LoudnessProvider::new(&device, &audio_group0));
        controller_registry.register(crate::displays::ScopeProvider::new(&device, &audio_group0));
        let faceplate_2d = Faceplate2dCompositor::new(&device, &audio_group0);
        let decal_cache = BrandDecalCache::new(&device);
        let pbr = PbrSharedPipeline::new(&device, &audio_group0, &ibl);
        let sanctuary_pipe = SanctuaryPipeline::new(&device, &audio_group0, &pbr);
        let wangan_pipe = WanganPipeline::new(&device, &audio_group0, &pbr);
        let minimeters_pipe = MiniMetersPipeline::new(&device, &audio_group0);
        let post = PostChain::new(&device, output_format);
        let shared_bytes = ibl.vram_bytes
            + displays.vram_bytes
            + materials.vram_bytes
            + (AUDIO_TEX_TEXELS as u64 * 8);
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
            decal_cache,
            materials,
            active_faceplate: None,
            secondary_bay: None,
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

    pub fn current_display_target_size(&self, w: u32, h: u32) -> (u32, u32) {
        if let Some(ref fp) = self.active_faceplate {
            fp.display_target_size(w, h, self.top_bar_inset_px, self.effective_presentation_mode())
        } else {
            self.current_faceplate_layout(w, h).display_target_size()
        }
    }

    pub fn resolve_pointer_bay(&self, vp_w: u32, px: f32) -> Option<(BayFocus, f32, u32)> {
        if self.secondary_bay.is_none() {
            return Some((BayFocus::Left, px, vp_w));
        }
        let split = compute_dual_bay_split(vp_w);
        if px < split.left_w as f32 {
            Some((BayFocus::Left, px, split.left_w))
        } else if px >= split.right_x0 as f32 {
            Some((BayFocus::Right, px - split.right_x0 as f32, split.right_w))
        } else {
            None
        }
    }

    pub fn bay_viewport_and_local_x(&self, bay: BayFocus, vp_w: u32, px: f32) -> (f32, u32) {
        if self.secondary_bay.is_none() {
            return (px, vp_w);
        }
        let split = compute_dual_bay_split(vp_w);
        match bay {
            BayFocus::Left => (px, split.left_w),
            BayFocus::Right => (px - split.right_x0 as f32, split.right_w),
        }
    }

    pub fn bay_has_active_faceplate(&self, bay: BayFocus) -> bool {
        match bay {
            BayFocus::Left => self.active_faceplate.is_some(),
            BayFocus::Right => self
                .secondary_bay
                .as_ref()
                .is_some_and(|b| b.active_faceplate.is_some()),
        }
    }

    pub fn faceplate_hit_ctx(&self, w: u32, h: u32) -> FaceplateHitCtx {
        FaceplateHitCtx {
            vp_w: w,
            vp_h: h,
            top_inset_px: self.top_bar_inset_px,
            mode: self.effective_presentation_mode(),
            custom_param_norms: self.custom_param_norms,
            input_gain_norm: self.input_gain_norm,
            dn60_live_levels: self.active_controller.as_ref().and_then(|c| c.dn60_live_levels()),
        }
    }

    pub fn right_faceplate_hit_ctx(&self, bay_w: u32, h: u32) -> Option<FaceplateHitCtx> {
        let bay = self.secondary_bay.as_ref()?;
        Some(FaceplateHitCtx {
            vp_w: bay_w,
            vp_h: h,
            top_inset_px: self.top_bar_inset_px,
            mode: bay.effective_presentation_mode(),
            custom_param_norms: bay.custom_param_norms,
            input_gain_norm: self.input_gain_norm,
            dn60_live_levels: match &bay.display_rt {
                crate::dual_bay::SecondaryDisplayRuntime::Controller(c) => c.dn60_live_levels(),
                _ => None,
            },
        })
    }

    pub fn on_faceplate_hover(&mut self, w: u32, h: u32, px: f32, py: f32) -> bool {
        let Some((bay, local_x, bay_w)) = self.resolve_pointer_bay(w, px) else {
            self.clear_faceplate_hover();
            return false;
        };
        match bay {
            BayFocus::Left => {
                if let Some(ref mut sb) = self.secondary_bay {
                    sb.hovered_fp_knob = -1;
                    sb.hovered_fp_btn = -1;
                    if let Some(ref mut fp) = sb.active_faceplate {
                        fp.clear_hover();
                    }
                }
                if self.active_faceplate.is_some() {
                    let ctx = self.faceplate_hit_ctx(bay_w, h);
                    self.hovered_fp_knob = -1;
                    self.hovered_fp_btn = -1;
                    self.active_faceplate
                        .as_mut()
                        .is_some_and(|fp| fp.on_pointer_hover(local_x, py, &ctx))
                } else {
                    let layout = self.current_faceplate_layout(bay_w, h);
                    let k = layout.hit_test_knob(local_x, py);
                    let b = layout.hit_test_button(local_x, py);
                    self.hovered_fp_knob = k.map(|i| i as i32).unwrap_or(-1);
                    self.hovered_fp_btn = b.map(|i| i as i32).unwrap_or(-1);
                    k.is_some() || b.is_some()
                }
            }
            BayFocus::Right => {
                self.hovered_fp_knob = -1;
                self.hovered_fp_btn = -1;
                if let Some(ref mut fp) = self.active_faceplate {
                    fp.clear_hover();
                }
                let Some(ctx) = self.right_faceplate_hit_ctx(bay_w, h) else {
                    return false;
                };
                let top_inset = self.top_bar_inset_px;
                let Some(ref mut sb) = self.secondary_bay else {
                    return false;
                };
                if sb.active_faceplate.is_some() {
                    sb.hovered_fp_knob = -1;
                    sb.hovered_fp_btn = -1;
                    sb.active_faceplate
                        .as_mut()
                        .is_some_and(|fp| fp.on_pointer_hover(local_x, py, &ctx))
                } else {
                    let layout = sb.current_faceplate_layout(bay_w, h, top_inset);
                    let k = layout.hit_test_knob(local_x, py);
                    let b = layout.hit_test_button(local_x, py);
                    sb.hovered_fp_knob = k.map(|i| i as i32).unwrap_or(-1);
                    sb.hovered_fp_btn = b.map(|i| i as i32).unwrap_or(-1);
                    k.is_some() || b.is_some()
                }
            }
        }
    }

    pub fn clear_faceplate_hover(&mut self) {
        self.hovered_fp_knob = -1;
        self.hovered_fp_btn = -1;
        if let Some(ref mut fp) = self.active_faceplate {
            fp.clear_hover();
        }
        if let Some(ref mut sb) = self.secondary_bay {
            sb.hovered_fp_knob = -1;
            sb.hovered_fp_btn = -1;
            if let Some(ref mut fp) = sb.active_faceplate {
                fp.clear_hover();
            }
        }
    }

    pub fn is_faceplate_dragging(&self) -> bool {
        self.is_bay_faceplate_dragging(BayFocus::Left)
            || self.is_bay_faceplate_dragging(BayFocus::Right)
    }

    pub fn is_bay_faceplate_dragging(&self, bay: BayFocus) -> bool {
        match bay {
            BayFocus::Left => self
                .active_faceplate
                .as_ref()
                .is_some_and(|fp| fp.is_dragging()),
            BayFocus::Right => self
                .secondary_bay
                .as_ref()
                .and_then(|sb| sb.active_faceplate.as_ref())
                .is_some_and(|fp| fp.is_dragging()),
        }
    }

    pub fn on_faceplate_pointer_down(
        &mut self,
        w: u32,
        h: u32,
        px: f32,
        py: f32,
    ) -> FaceplateInputOutcome {
        let Some((bay, local_x, bay_w)) = self.resolve_pointer_bay(w, px) else {
            return FaceplateInputOutcome::default();
        };
        self.on_bay_faceplate_pointer_down(bay, bay_w, h, local_x, py)
    }

    pub fn on_bay_faceplate_pointer_down(
        &mut self,
        bay: BayFocus,
        bay_w: u32,
        h: u32,
        local_x: f32,
        py: f32,
    ) -> FaceplateInputOutcome {
        match bay {
            BayFocus::Left => {
                let ctx = self.faceplate_hit_ctx(bay_w, h);
                if let Some(ref mut fp) = self.active_faceplate {
                    return fp.on_pointer_down(local_x, py, &ctx);
                }
            }
            BayFocus::Right => {
                let Some(ctx) = self.right_faceplate_hit_ctx(bay_w, h) else {
                    return FaceplateInputOutcome::default();
                };
                if let Some(ref mut fp) = self
                    .secondary_bay
                    .as_mut()
                    .and_then(|sb| sb.active_faceplate.as_mut())
                {
                    return fp.on_pointer_down(local_x, py, &ctx);
                }
            }
        }
        FaceplateInputOutcome::default()
    }

    pub fn on_faceplate_pointer_drag(
        &mut self,
        w: u32,
        h: u32,
        px: f32,
        py: f32,
        dx: f32,
        dy: f32,
    ) -> FaceplateInputOutcome {
        let bay = if self.is_bay_faceplate_dragging(BayFocus::Right) {
            BayFocus::Right
        } else {
            BayFocus::Left
        };
        let (local_x, bay_w) = self.bay_viewport_and_local_x(bay, w, px);
        self.on_bay_faceplate_pointer_drag(bay, bay_w, h, local_x, py, dx, dy)
    }

    #[allow(clippy::too_many_arguments)]
    pub fn on_bay_faceplate_pointer_drag(
        &mut self,
        bay: BayFocus,
        bay_w: u32,
        h: u32,
        local_x: f32,
        py: f32,
        dx: f32,
        dy: f32,
    ) -> FaceplateInputOutcome {
        match bay {
            BayFocus::Left => {
                let ctx = self.faceplate_hit_ctx(bay_w, h);
                if let Some(ref mut fp) = self.active_faceplate {
                    return fp.on_pointer_drag(local_x, py, dx, dy, &ctx);
                }
            }
            BayFocus::Right => {
                let Some(ctx) = self.right_faceplate_hit_ctx(bay_w, h) else {
                    return FaceplateInputOutcome::default();
                };
                if let Some(ref mut fp) = self
                    .secondary_bay
                    .as_mut()
                    .and_then(|sb| sb.active_faceplate.as_mut())
                {
                    return fp.on_pointer_drag(local_x, py, dx, dy, &ctx);
                }
            }
        }
        FaceplateInputOutcome::default()
    }

    pub fn on_faceplate_pointer_up(&mut self) {
        if let Some(ref mut fp) = self.active_faceplate {
            fp.on_pointer_up();
        }
        if let Some(ref mut fp) = self
            .secondary_bay
            .as_mut()
            .and_then(|sb| sb.active_faceplate.as_mut())
        {
            fp.on_pointer_up();
        }
    }

    /// Hit-tests generic `Faceplate2dCompositor` rotary knobs (returns `None` when a bespoke
    /// `BespokeFaceplate` handles pointer routing via `on_faceplate_pointer_down`).
    pub fn hit_test_faceplate_knob(&self, w: u32, h: u32, px: f32, py: f32) -> Option<usize> {
        let (bay, local_x, bay_w) = self.resolve_pointer_bay(w, px)?;
        self.hit_test_bay_faceplate_knob(bay, bay_w, h, local_x, py)
    }

    pub fn hit_test_bay_faceplate_knob(
        &self,
        bay: BayFocus,
        bay_w: u32,
        h: u32,
        local_x: f32,
        py: f32,
    ) -> Option<usize> {
        match bay {
            BayFocus::Left => {
                if self.active_faceplate.is_some() {
                    return None;
                }
                self.current_faceplate_layout(bay_w, h)
                    .hit_test_knob(local_x, py)
            }
            BayFocus::Right => {
                let sb = self.secondary_bay.as_ref()?;
                if sb.active_faceplate.is_some() {
                    return None;
                }
                sb.current_faceplate_layout(bay_w, h, self.top_bar_inset_px)
                    .hit_test_knob(local_x, py)
            }
        }
    }

    /// Hit-tests generic `Faceplate2dCompositor` tactile buttons (returns `None` when a bespoke
    /// `BespokeFaceplate` handles pointer routing via `on_faceplate_pointer_down`).
    pub fn hit_test_faceplate_button(
        &self,
        w: u32,
        h: u32,
        px: f32,
        py: f32,
    ) -> Option<(usize, FaceplateButtonCommand)> {
        let (bay, local_x, bay_w) = self.resolve_pointer_bay(w, px)?;
        self.hit_test_bay_faceplate_button(bay, bay_w, h, local_x, py)
    }

    pub fn hit_test_bay_faceplate_button(
        &self,
        bay: BayFocus,
        bay_w: u32,
        h: u32,
        local_x: f32,
        py: f32,
    ) -> Option<(usize, FaceplateButtonCommand)> {
        let layout = match bay {
            BayFocus::Left => {
                if self.active_faceplate.is_some() {
                    return None;
                }
                self.current_faceplate_layout(bay_w, h)
            }
            BayFocus::Right => {
                let sb = self.secondary_bay.as_ref()?;
                if sb.active_faceplate.is_some() {
                    return None;
                }
                sb.current_faceplate_layout(bay_w, h, self.top_bar_inset_px)
            }
        };
        layout.hit_test_button(local_x, py).and_then(|idx| {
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

}
