use bytemuck::{Pod, Zeroable};
use sonora_core::{
    DspChainState, GhostTonalComparison, HardwareDisplayKind, PresetMetadata, PresetParamValue,
    PresentationMode, SceneEngineKind,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::displays::{
    CarOelWave04Runtime, CarVfdWave03Runtime, CarVfdWave05Runtime, CarVfdWave06Runtime,
    CarVfdWave07Runtime, CarVfdWave08Runtime, DisplayController, HardwareDisplayCompute,
    MasteringWave09Runtime, MasteringWave10Runtime, SonyVfdWave01Runtime, SonyVfdWave02Runtime,
};
use crate::faceplate_2d::{Faceplate2dCompositor, Faceplate2dLayout};
use crate::faceplates::BespokeFaceplate;
use crate::minimeters::MiniMetersRuntime;

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
struct MullionUniform {
    left_w: f32,
    _pad0: f32,
    _pad1: f32,
    _pad2: f32,
}

const MULLION_WGSL: &str = r#"
struct MullionUniform {
    left_w: f32,
    _pad0: f32,
    _pad1: f32,
    _pad2: f32,
};

@group(0) @binding(0) var<uniform> u_mullion: MullionUniform;

@vertex
fn vs_main(@builtin(vertex_index) vid: u32) -> @builtin(position) vec4<f32> {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>( 3.0, -1.0),
        vec2<f32>(-1.0,  3.0),
    );
    return vec4<f32>(positions[vid], 0.0, 1.0);
}

@fragment
fn fs_main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
    let col_idx = i32(floor(pos.x)) - i32(round(u_mullion.left_w));
    if (col_idx <= 0) {
        return vec4<f32>(0.0170, 0.0205, 0.0285, 1.0);
    }
    return vec4<f32>(0.0355, 0.0430, 0.0570, 1.0);
}
"#;

/// Exact integer horizontal partition for `Dual-Bay` side-by-side rendering.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct DualBaySplit {
    pub left_w: u32,
    pub divider_x: u32,
    pub divider_w: u32,
    pub right_x0: u32,
    pub right_w: u32,
}

#[inline]
pub fn compute_dual_bay_split(vp_w: u32) -> DualBaySplit {
    let divider_w = 2_u32;
    let left_w = (vp_w.saturating_sub(divider_w) / 2).max(64);
    let divider_x = left_w;
    let right_x0 = left_w.saturating_add(divider_w);
    let right_w = vp_w.saturating_sub(right_x0).max(64);
    DualBaySplit {
        left_w,
        divider_x,
        divider_w,
        right_x0,
        right_w,
    }
}

/// Polymorphic display runtime owned by `SecondaryRenderBay` (supports all 91 presets).
pub enum SecondaryDisplayRuntime {
    None,
    Controller(Box<dyn DisplayController>),
    MiniMeters(MiniMetersRuntime),
    Wave01(SonyVfdWave01Runtime),
    Wave02(SonyVfdWave02Runtime),
    Wave03(CarVfdWave03Runtime),
    Wave04(CarOelWave04Runtime),
    Wave05(CarVfdWave05Runtime),
    Wave06(CarVfdWave06Runtime),
    Wave07(CarVfdWave07Runtime),
    Wave08(CarVfdWave08Runtime),
    Wave09(MasteringWave09Runtime),
    Wave10(MasteringWave10Runtime),
    LegacyDisplay(Box<HardwareDisplayCompute>),
}

impl SecondaryDisplayRuntime {
    pub fn vram_bytes(&self) -> u64 {
        match self {
            Self::None => 0,
            Self::Controller(c) => c.active_vram_bytes(),
            Self::MiniMeters(rt) => rt.vram_bytes,
            Self::Wave01(rt) => rt.vram_bytes,
            Self::Wave02(rt) => rt.vram_bytes,
            Self::Wave03(rt) => rt.vram_bytes,
            Self::Wave04(rt) => rt.vram_bytes,
            Self::Wave05(rt) => rt.vram_bytes,
            Self::Wave06(rt) => rt.vram_bytes,
            Self::Wave07(rt) => rt.vram_bytes,
            Self::Wave08(rt) => rt.vram_bytes,
            Self::Wave09(rt) => rt.vram_bytes,
            Self::Wave10(rt) => rt.vram_bytes,
            Self::LegacyDisplay(d) => d.vram_bytes,
        }
    }

    pub fn display_view(&self, kind: HardwareDisplayKind) -> Option<&wgpu::TextureView> {
        match self {
            Self::None => None,
            Self::Controller(c) => Some(c.display_view()),
            Self::MiniMeters(rt) => Some(&rt.view),
            Self::Wave01(rt) => Some(&rt.view),
            Self::Wave02(rt) => Some(&rt.view),
            Self::Wave03(rt) => Some(&rt.view),
            Self::Wave04(rt) => Some(&rt.view),
            Self::Wave05(rt) => Some(&rt.view),
            Self::Wave06(rt) => Some(&rt.view),
            Self::Wave07(rt) => Some(&rt.view),
            Self::Wave08(rt) => Some(&rt.view),
            Self::Wave09(rt) => Some(&rt.view),
            Self::Wave10(rt) => Some(&rt.view),
            Self::LegacyDisplay(d) => Some(d.active_view(kind)),
        }
    }

    pub fn sync_dsp_state(&mut self, state: &DspChainState) {
        match self {
            Self::None => {}
            Self::Controller(c) => c.sync_dsp_state(state),
            Self::MiniMeters(rt) => rt.sync_dsp_state(state),
            Self::Wave01(rt) => rt.sync_dsp_state(state),
            Self::Wave02(rt) => rt.sync_dsp_state(state),
            Self::Wave03(rt) => rt.sync_dsp_state(state),
            Self::Wave04(rt) => rt.sync_dsp_state(state),
            Self::Wave05(rt) => rt.sync_dsp_state(state),
            Self::Wave06(rt) => rt.sync_dsp_state(state),
            Self::Wave07(rt) => rt.sync_dsp_state(state),
            Self::Wave08(rt) => rt.sync_dsp_state(state),
            Self::Wave09(rt) => rt.sync_dsp_state(state),
            Self::Wave10(rt) => rt.sync_dsp_state(state),
            Self::LegacyDisplay(d) => d.sync_dsp_state(state),
        }
    }

    pub fn set_master_volume_norm(&mut self, norm: f32) {
        let clamped = norm.clamp(0.0, 1.0);
        match self {
            Self::None | Self::MiniMeters(_) => {}
            Self::Controller(c) => c.set_master_volume_norm(clamped),
            Self::Wave01(rt) => rt.master_volume_norm = clamped,
            Self::Wave02(rt) => rt.master_volume_norm = clamped,
            Self::Wave03(rt) => rt.master_volume_norm = clamped,
            Self::Wave04(rt) => rt.master_volume_norm = clamped,
            Self::Wave05(rt) => rt.master_volume_norm = clamped,
            Self::Wave06(rt) => rt.master_volume_norm = clamped,
            Self::Wave07(rt) => rt.master_volume_norm = clamped,
            Self::Wave08(rt) => rt.master_volume_norm = clamped,
            Self::Wave09(rt) => rt.set_master_volume_norm(clamped),
            Self::Wave10(rt) => rt.set_master_volume_norm(clamped),
            Self::LegacyDisplay(d) => d.master_volume_norm = clamped,
        }
    }

    pub fn sync_ghost_reference(&mut self, ghost: &GhostTonalComparison) {
        if let Self::Controller(c) = self {
            c.sync_ghost_reference(ghost);
        }
    }

    pub fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        match self {
            Self::None => {}
            Self::Controller(c) => c.apply_preset_params(params),
            Self::MiniMeters(rt) => rt.apply_preset_params(params),
            Self::Wave01(rt) => rt.apply_preset_params(params),
            Self::Wave02(rt) => rt.apply_preset_params(params),
            Self::Wave03(rt) => rt.apply_preset_params(params),
            Self::Wave04(rt) => rt.apply_preset_params(params),
            Self::Wave05(rt) => rt.apply_preset_params(params),
            Self::Wave06(rt) => rt.apply_preset_params(params),
            Self::Wave07(rt) => rt.apply_preset_params(params),
            Self::Wave08(rt) => rt.apply_preset_params(params),
            Self::Wave09(rt) => rt.apply_preset_params(params),
            Self::Wave10(rt) => rt.apply_preset_params(params),
            Self::LegacyDisplay(d) => d.apply_preset_params(params),
        }
    }

    pub fn unmount(&mut self) {
        if let Self::Controller(c) = self {
            c.unmount();
        }
    }
}

/// On-demand offscreen bay runtime allocated ONLY while `dual_bay_enabled == true`.
/// Dropping `SecondaryRenderBay` releases 100% of secondary-bay GPU buffers back to `0 bytes`.
pub struct SecondaryRenderBay {
    pub active_preset_meta: Option<PresetMetadata>,
    pub active_engine: SceneEngineKind,
    pub active_display: HardwareDisplayKind,
    pub presentation_mode: PresentationMode,
    pub custom_param_norms: [f32; 3],
    pub hovered_fp_knob: i32,
    pub hovered_fp_btn: i32,
    pub active_faceplate: Option<Box<dyn BespokeFaceplate>>,
    pub display_rt: SecondaryDisplayRuntime,
    pub faceplate_2d: Option<Faceplate2dCompositor>,
    pub(crate) scratch_left: Option<(wgpu::Texture, wgpu::TextureView, u32, u32)>,
    pub(crate) scratch_right: Option<(wgpu::Texture, wgpu::TextureView, u32, u32)>,
    mullion_pipe: wgpu::RenderPipeline,
    mullion_buf: wgpu::Buffer,
    mullion_bg: wgpu::BindGroup,
}

impl SecondaryRenderBay {
    pub fn new(device: &wgpu::Device) -> Self {
        let mullion_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_dual_mullion_bgl"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let mullion_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_dual_mullion_wgsl"),
            source: wgpu::ShaderSource::Wgsl(MULLION_WGSL.into()),
        });
        let mullion_pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_dual_mullion_pl"),
            bind_group_layouts: &[Some(&mullion_bgl)],
            immediate_size: 0,
        });
        let mullion_pipe = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_dual_mullion_pipe"),
            layout: Some(&mullion_pl),
            vertex: wgpu::VertexState {
                module: &mullion_shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &mullion_shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Rgba16Float,
                    blend: None,
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None,
            multisample: wgpu::MultisampleState::default(),
            multiview_mask: None,
            cache: None,
        });
        let mullion_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_dual_mullion_uniform"),
            size: std::mem::size_of::<MullionUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let mullion_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_dual_mullion_bg"),
            layout: &mullion_bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: mullion_buf.as_entire_binding(),
            }],
        });

        Self {
            active_preset_meta: None,
            active_engine: SceneEngineKind::GlbHardwareDeck,
            active_display: HardwareDisplayKind::None,
            presentation_mode: PresentationMode::BareSpectrum,
            custom_param_norms: [0.5; 3],
            hovered_fp_knob: -1,
            hovered_fp_btn: -1,
            active_faceplate: None,
            display_rt: SecondaryDisplayRuntime::None,
            faceplate_2d: None,
            scratch_left: None,
            scratch_right: None,
            mullion_pipe,
            mullion_buf,
            mullion_bg,
        }
    }

    pub fn effective_presentation_mode(&self) -> PresentationMode {
        match self.active_preset_meta.as_ref() {
            Some(meta) => meta.effective_presentation_mode(self.presentation_mode),
            None => self.presentation_mode,
        }
    }

    pub fn current_faceplate_layout(&self, bay_w: u32, vp_h: u32, top_inset_px: f32) -> Faceplate2dLayout {
        Faceplate2dLayout::compute(bay_w, vp_h, top_inset_px, self.effective_presentation_mode())
    }

    pub fn current_display_target_size(&self, bay_w: u32, vp_h: u32, top_inset_px: f32) -> (u32, u32) {
        if let Some(ref fp) = self.active_faceplate {
            fp.display_target_size(bay_w, vp_h, top_inset_px, self.effective_presentation_mode())
        } else {
            self.current_faceplate_layout(bay_w, vp_h, top_inset_px)
                .display_target_size()
        }
    }

    pub fn unload(&mut self, device: &wgpu::Device) {
        self.display_rt.unmount();
        self.display_rt = SecondaryDisplayRuntime::None;
        if let Some(mut fp) = self.active_faceplate.take() {
            let _ = fp.release_residency(device);
        }
        if let Some(ref mut f2d) = self.faceplate_2d {
            let _ = f2d.release_sanctuary_target();
        }
        self.active_preset_meta = None;
        self.active_display = HardwareDisplayKind::None;
        self.hovered_fp_knob = -1;
        self.hovered_fp_btn = -1;
    }

    pub fn ensure_faceplate_2d(
        &mut self,
        device: &wgpu::Device,
        audio_group0: &AudioGroup0Resources,
    ) -> &mut Faceplate2dCompositor {
        self.faceplate_2d
            .get_or_insert_with(|| Faceplate2dCompositor::new(device, audio_group0))
    }

    pub fn ensure_scratch_targets(&mut self, device: &wgpu::Device, split: DualBaySplit, h: u32) {
        let lw = split.left_w.max(16);
        let rw = split.right_w.max(16);
        let sh = h.max(16);
        let make_scratch = |label: &str, w: u32, hh: u32| {
            let tex = device.create_texture(&wgpu::TextureDescriptor {
                label: Some(label),
                size: wgpu::Extent3d {
                    width: w,
                    height: hh,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba16Float,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
                view_formats: &[],
                texture_binding_view_dimension: None,
            });
            let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
            (tex, view, w, hh)
        };

        let need_left = self
            .scratch_left
            .as_ref()
            .is_none_or(|(_, _, w, hh)| *w != lw || *hh != sh);
        if need_left {
            self.scratch_left = Some(make_scratch("sonora_dual_scratch_left", lw, sh));
        }

        if rw == lw {
            self.scratch_right = None;
        } else {
            let need_right = self
                .scratch_right
                .as_ref()
                .is_none_or(|(_, _, w, hh)| *w != rw || *hh != sh);
            if need_right {
                self.scratch_right = Some(make_scratch("sonora_dual_scratch_right", rw, sh));
            }
        }
    }

    pub fn scratch_vram_bytes(&self) -> u64 {
        let lb = self
            .scratch_left
            .as_ref()
            .map_or(0, |(_, _, w, h)| (*w as u64) * (*h as u64) * 8);
        let rb = self
            .scratch_right
            .as_ref()
            .map_or(0, |(_, _, w, h)| (*w as u64) * (*h as u64) * 8);
        lb.saturating_add(rb)
    }

    pub fn preset_vram_bytes_no_decals(&self) -> u64 {
        let fp_bytes = self
            .active_faceplate
            .as_ref()
            .map_or(0, |fp| fp.silk_vram_bytes());
        let rt_bytes = self.display_rt.vram_bytes();
        let f2d_bytes = self
            .faceplate_2d
            .as_ref()
            .map_or(0, |f| f.static_vram_bytes().saturating_add(f.sanctuary_vram_bytes));
        let mullion_bytes = std::mem::size_of::<MullionUniform>() as u64;
        fp_bytes
            .saturating_add(rt_bytes)
            .saturating_add(f2d_bytes)
            .saturating_add(mullion_bytes)
    }

    pub fn draw_mullion(
        &self,
        queue: &wgpu::Queue,
        enc: &mut wgpu::CommandEncoder,
        hdr_raw_view: &wgpu::TextureView,
        split: DualBaySplit,
        iw: u32,
        ih: u32,
    ) {
        let div_w = iw.saturating_sub(split.divider_x).min(split.divider_w);
        if div_w == 0 || ih == 0 {
            return;
        }
        queue.write_buffer(
            &self.mullion_buf,
            0,
            bytemuck::bytes_of(&MullionUniform {
                left_w: split.divider_x as f32,
                _pad0: 0.0,
                _pad1: 0.0,
                _pad2: 0.0,
            }),
        );
        let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_dual_mullion_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: hdr_raw_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Load,
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_scissor_rect(split.divider_x, 0, div_w, ih);
        pass.set_pipeline(&self.mullion_pipe);
        pass.set_bind_group(0, &self.mullion_bg, &[]);
        pass.draw(0..3, 0..1);
    }

    pub fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.display_rt.sync_dsp_state(state);
    }

    pub fn set_master_volume_norm(&mut self, norm: f32) {
        self.display_rt.set_master_volume_norm(norm);
    }

    pub fn sync_ghost_reference(&mut self, ghost: &GhostTonalComparison) {
        self.display_rt.sync_ghost_reference(ghost);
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
        self.display_rt.apply_preset_params(params);
    }
}

impl crate::renderer::SonoraRenderer {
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
    ) -> Option<&mut (dyn BespokeFaceplate + 'static)> {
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

        if let Some(fp) = crate::faceplates::create_bespoke_faceplate(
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
            SecondaryDisplayRuntime::LegacyDisplay(legacy)
        } else {
            SecondaryDisplayRuntime::None
        };

        self.secondary_bay = Some(sb);
        self.recompute_vram_budget();
        Ok(())
    }
}

#[cfg(test)]
#[path = "dual_bay_tests.rs"]
mod tests;
#[cfg(test)]
#[path = "dual_bay_wave_g_tests.rs"]
mod wave_g_tests;
#[cfg(test)]
#[path = "dual_bay_wave_h_tests.rs"]
mod wave_h_tests;
#[cfg(test)]
#[path = "dual_bay_wave_i_tests.rs"]
mod wave_i_tests;
