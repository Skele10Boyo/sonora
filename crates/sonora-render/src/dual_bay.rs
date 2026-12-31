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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::quality::MAX_RESIDENT_VRAM_BYTES;
    use crate::renderer::SonoraRenderer;
    use sonora_core::{AudioFrameSnapshot, TripodOrbitCamera};
    use sonora_presets::find_preset_by_id;

    #[test]
    fn dual_bay_split_math_is_exact_and_centered() {
        let s5k = compute_dual_bay_split(5120);
        assert_eq!(s5k.left_w, 2559);
        assert_eq!(s5k.divider_x, 2559);
        assert_eq!(s5k.divider_w, 2);
        assert_eq!(s5k.right_x0, 2561);
        assert_eq!(s5k.right_w, 2559);
        assert_eq!(s5k.left_w + s5k.divider_w + s5k.right_w, 5120);

        let s_odd = compute_dual_bay_split(1921);
        assert_eq!(s_odd.left_w + s_odd.divider_w + s_odd.right_w, 1921);
        assert_ne!(s_odd.left_w, s_odd.right_w);
    }

    #[test]
    fn dual_bay_toggle_on_and_off_has_zero_vram_leak() {
        let mut renderer =
            SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
                .expect("headless renderer");
        let e2000 = find_preset_by_id("hw-ta-e2000").expect("hw-ta-e2000");
        let n77 = find_preset_by_id("hw-ta-n77").expect("hw-ta-n77");
        let p99rs = find_preset_by_id("car-pioneer-p99rs").expect("car-pioneer-p99rs");
        let se9 = find_preset_by_id("sansui-se9-servo").expect("sansui-se9-servo");
        let waterfall = find_preset_by_id("ndsp-waterfall").expect("ndsp-waterfall");
        let cam = TripodOrbitCamera::new(e2000.tripod, e2000.bounds);
        let snap = AudioFrameSnapshot::default();

        let make_target = |dev: &wgpu::Device| {
            let tex = dev.create_texture(&wgpu::TextureDescriptor {
                label: Some("dual_bay_test_out"),
                size: wgpu::Extent3d {
                    width: 5120,
                    height: 1440,
                    depth_or_array_layers: 1,
                },
                mip_level_count: 1,
                sample_count: 1,
                dimension: wgpu::TextureDimension::D2,
                format: wgpu::TextureFormat::Rgba8UnormSrgb,
                usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
                view_formats: &[],
                texture_binding_view_dimension: None,
            });
            tex.create_view(&wgpu::TextureViewDescriptor::default())
        };
        let out_view = make_target(&renderer.device);

        renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
        renderer.load_preset(e2000).expect("load e2000");
        let tel_single =
            renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        let single_vram = tel_single.resident_vram_bytes;
        assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

        renderer.set_dual_bay_enabled(true);
        renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
        renderer.load_right_preset(n77).expect("load n77 right");
        let tel_dual =
            renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        assert!(tel_dual.resident_vram_bytes > single_vram);
        assert!(
            tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
            "Dual-Bay 5K VRAM {} exceeded budget {}",
            tel_dual.resident_vram_bytes,
            MAX_RESIDENT_VRAM_BYTES
        );
        // TA-E2000 (4 decals) + TA-N77ES (5 decals) share SONY wordmark & ES ingot -> exactly 7 live!
        assert_eq!(renderer.decal_cache.live_count(), 7);

        for right_p in [p99rs, se9, waterfall] {
            let mode = right_p.default_presentation_mode();
            renderer.set_right_presentation_mode(mode);
            renderer
                .load_right_preset(right_p)
                .expect("switch right preset");
            let tel_sw =
                renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
            assert!(
                tel_sw.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
                "Dual-Bay {} 5K VRAM {} exceeded budget {}",
                right_p.id,
                tel_sw.resident_vram_bytes,
                MAX_RESIDENT_VRAM_BYTES
            );
        }

        renderer.set_dual_bay_enabled(false);
        let tel_after =
            renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        assert_eq!(
            tel_after.resident_vram_bytes, single_vram,
            "toggling Dual-Bay off leaked VRAM: before={single_vram}, after={}",
            tel_after.resident_vram_bytes
        );
        assert_eq!(renderer.vram.total_bytes(), single_vram);
    }

    #[test]
    fn dual_bay_xrc900_p99rs_showdown_has_zero_vram_leak() {
        assert_eq!(
            sonora_presets::default_companion_preset_id("car-sony-xr-c900"),
            "car-pioneer-p99rs"
        );
        let mut renderer =
            SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
                .expect("headless renderer");
        let xrc900 = find_preset_by_id("car-sony-xr-c900").expect("car-sony-xr-c900");
        let p99rs = find_preset_by_id("car-pioneer-p99rs").expect("car-pioneer-p99rs");
        let cam = TripodOrbitCamera::new(xrc900.tripod, xrc900.bounds);
        let snap = AudioFrameSnapshot::default();
        let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("dual_bay_xrc900_test_out"),
            size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
            mip_level_count: 1,
            sample_count: 1,
            dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[],
            texture_binding_view_dimension: None,
        });
        let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
        renderer.load_preset(xrc900).expect("load xrc900");
        let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        let single_vram = tel_single.resident_vram_bytes;
        assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

        renderer.set_dual_bay_enabled(true);
        renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
        renderer.load_right_preset(p99rs).expect("load p99rs right");
        let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        assert!(tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES);

        renderer.set_dual_bay_enabled(false);
        let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        assert_eq!(tel_after.resident_vram_bytes, single_vram);
        assert_eq!(renderer.vram.total_bytes(), single_vram);
    }

    #[test]
    fn dual_bay_kenwood_kdc_and_alpine_align_and_zero_vram_leak() {
        let mut renderer =
            SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
                .expect("headless renderer");
        let kdc = find_preset_by_id("car-kenwood-kdc").expect("car-kenwood-kdc");
        let cda = find_preset_by_id("car-alpine-cda9887").expect("car-alpine-cda9887");
        let cam = TripodOrbitCamera::new(kdc.tripod, kdc.bounds);
        let snap = AudioFrameSnapshot::default();
        let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("dual_bay_kdc_test_out"),
            size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
            mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[], texture_binding_view_dimension: None,
        });
        let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
        renderer.load_preset(kdc).expect("load kdc");
        let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        let single_vram = tel_single.resident_vram_bytes;
        assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

        renderer.set_dual_bay_enabled(true);
        renderer.set_right_presentation_mode(PresentationMode::FrontFaceplate2D);
        renderer.load_right_preset(cda).expect("load alpine right");
        let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        assert!(tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES);
        let split = compute_dual_bay_split(5120);
        let l_rect = renderer.active_faceplate.as_ref().unwrap().deck_rect(split.left_w, 1440, renderer.top_bar_inset_px, PresentationMode::FrontFaceplate2D);
        let r_rect = renderer.secondary_bay.as_ref().unwrap().active_faceplate.as_ref().unwrap().deck_rect(split.right_w, 1440, renderer.top_bar_inset_px, PresentationMode::FrontFaceplate2D);
        assert_eq!(l_rect, r_rect, "Single-DIN Dual-Bay parity mismatch");

        renderer.set_dual_bay_enabled(false);
        let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        assert_eq!(tel_after.resident_vram_bytes, single_vram);
        assert_eq!(renderer.vram.total_bytes(), single_vram);
    }

    #[test]
    fn dual_bay_ta_e2000_and_vectorscope_5k_zero_vram_leak() {
        let mut renderer =
            SonoraRenderer::new_headless(wgpu::TextureFormat::Rgba8UnormSrgb, None)
                .expect("headless renderer");
        let e2000 = find_preset_by_id("hw-ta-e2000").expect("hw-ta-e2000");
        let vec_p = find_preset_by_id("vectorscope").expect("vectorscope");
        let cam = TripodOrbitCamera::new(e2000.tripod, e2000.bounds);
        let snap = AudioFrameSnapshot::default();
        let tex = renderer.device.create_texture(&wgpu::TextureDescriptor {
            label: Some("dual_bay_vec_test_out"),
            size: wgpu::Extent3d { width: 5120, height: 1440, depth_or_array_layers: 1 },
            mip_level_count: 1, sample_count: 1, dimension: wgpu::TextureDimension::D2,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
            view_formats: &[], texture_binding_view_dimension: None,
        });
        let out_view = tex.create_view(&wgpu::TextureViewDescriptor::default());

        renderer.presentation_mode = PresentationMode::FrontFaceplate2D;
        renderer.load_preset(e2000).expect("load e2000");
        let tel_single = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        let single_vram = tel_single.resident_vram_bytes;
        assert!(single_vram <= MAX_RESIDENT_VRAM_BYTES);

        renderer.set_dual_bay_enabled(true);
        renderer.set_right_presentation_mode(PresentationMode::BareSpectrum);
        renderer.load_right_preset(vec_p).expect("load vectorscope right");
        let tel_dual = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        assert!(
            tel_dual.resident_vram_bytes <= MAX_RESIDENT_VRAM_BYTES,
            "Dual-Bay vectorscope 5K VRAM {} exceeded budget {}",
            tel_dual.resident_vram_bytes,
            MAX_RESIDENT_VRAM_BYTES
        );
        assert_eq!(tel_dual.draw_calls, 3);
        assert_eq!(tel_dual.triangles, 6);

        renderer.set_dual_bay_enabled(false);
        let tel_after = renderer.render_to_view(&out_view, 5120, 1440, &cam, &snap, |_, _, _, _, _, _| {});
        assert_eq!(tel_after.resident_vram_bytes, single_vram);
        assert_eq!(renderer.vram.total_bytes(), single_vram);
    }
}
