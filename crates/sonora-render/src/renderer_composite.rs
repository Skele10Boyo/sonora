use sonora_core::{
    AudioFrameSnapshot, HardwareDisplayKind, PresentationMode, SceneEngineKind,
};

use crate::dual_bay::{DualBaySplit, SecondaryDisplayRuntime, SecondaryRenderBay};
use crate::faceplate_2d::Faceplate2dLayout;
use crate::faceplates::{FaceplateDrawCtx, FaceplatePrepareCtx};
use crate::renderer::SonoraRenderer;
use crate::renderer_frame::build_faceplate_2d_uniform;

pub(crate) struct FrameCompositeArgs<'a> {
    pub output_view: &'a wgpu::TextureView,
    pub output_w: u32,
    pub output_h: u32,
    pub iw: u32,
    pub ih: u32,
    pub left_bay_w: u32,
    pub is_2d_mode: bool,
    pub is_sanctuary: bool,
    pub is_wangan: bool,
    pub is_sanctuary_2d: bool,
    pub dual_split: Option<DualBaySplit>,
    pub eff_mode: PresentationMode,
    pub fp_layout: &'a Faceplate2dLayout,
    pub cavity_radiance: [[f32; 4]; 4],
    pub dt: f32,
    pub snap: &'a AudioFrameSnapshot,
}

fn is_direct_hdr_display(kind: HardwareDisplayKind) -> bool {
    matches!(
        kind,
        HardwareDisplayKind::MasteringMsVectorscope
            | HardwareDisplayKind::MasteringLogSpectrogram
            | HardwareDisplayKind::MasteringLoudnessRadar
            | HardwareDisplayKind::ScopePhosphorP31
    )
}

impl SonoraRenderer {
    pub(crate) fn encode_scene_or_2d_and_post<F>(
        &mut self,
        enc: &mut wgpu::CommandEncoder,
        args: FrameCompositeArgs<'_>,
        overlay_pass: F,
    ) -> (u32, u32)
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
        let FrameCompositeArgs {
            output_view,
            output_w,
            output_h,
            iw,
            ih,
            left_bay_w,
            is_2d_mode,
            is_sanctuary,
            is_wangan,
            is_sanctuary_2d,
            dual_split,
            eff_mode,
            fp_layout,
            cavity_radiance,
            dt,
            snap,
        } = args;

        // 2. Native-DPI 2D Faceplate/BareSpectrum pass (no 3D tables/boxes!) or legacy PBR pass
        let (draw_calls, triangles) = if is_2d_mode {
            let left_is_direct_hdr =
                self.active_faceplate.is_none() && is_direct_hdr_display(self.active_display);
            let left_f2d_uniform = if self.active_faceplate.is_none() && !left_is_direct_hdr {
                Some(build_faceplate_2d_uniform(
                    &self.queue,
                    &mut self.faceplate_2d,
                    self.active_preset_meta.as_ref(),
                    fp_layout,
                    self.custom_param_norms,
                    self.input_gain_norm,
                    snap.macro_envelope,
                    &self.last_dsp_state,
                    self.hovered_fp_knob,
                    self.hovered_fp_btn,
                ))
            } else {
                None
            };

            let left_disp_view = if self.active_faceplate.is_some() {
                if let Some(ref ctrl) = self.active_controller {
                    ctrl.display_view()
                } else if let Some(ref wv) = self.wave01_vfd_rt {
                    &wv.view
                } else if self.active_display != HardwareDisplayKind::None {
                    self.displays.active_view(self.active_display)
                } else {
                    self.faceplate_2d.fallback_view()
                }
            } else if is_sanctuary_2d {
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

            if let Some(split) = dual_split {
                let mut sb: Box<SecondaryRenderBay> = self.secondary_bay.take().unwrap();
                sb.ensure_scratch_targets(&self.device, split, ih);

                let right_bay_w = split.right_w;
                let right_eff_mode = sb.effective_presentation_mode();
                let right_layout =
                    sb.current_faceplate_layout(right_bay_w, ih, self.top_bar_inset_px);
                let (r_disp_w, r_disp_h) =
                    sb.current_display_target_size(right_bay_w, ih, self.top_bar_inset_px);
                let right_cavity_radiance = sb
                    .active_faceplate
                    .as_ref()
                    .map(|fp| {
                        let (dim_gain, accent_override) = fp.cavity_radiance_params();
                        crate::faceplates::compute_cavity_radiance_4zone(
                            fp.preset_id(),
                            snap,
                            dim_gain,
                            accent_override,
                        )
                    })
                    .unwrap_or([[0.0; 4]; 4]);

                // Prepare & resize Right Bay faceplate and display runtime
                if let Some(ref mut fp) = sb.active_faceplate {
                    let ctrl_opt = match sb.display_rt {
                        SecondaryDisplayRuntime::Controller(ref mut c) => Some(c.as_mut()),
                        _ => None,
                    };
                    let mut prep_ctx = FaceplatePrepareCtx {
                        device: &self.device,
                        queue: &self.queue,
                        vp_w: right_bay_w,
                        vp_h: ih,
                        top_inset_px: self.top_bar_inset_px,
                        mode: right_eff_mode,
                        dt_sec: dt,
                        snap,
                        cavity_radiance: right_cavity_radiance,
                        controller: ctrl_opt,
                    };
                    let _ = fp.sync_and_prepare(&mut prep_ctx);
                }

                self.dispatch_secondary_bay_display(&mut sb, enc, right_bay_w, ih, r_disp_w, r_disp_h, snap, dt);

                let right_is_sanctuary_2d = sb.active_engine == SceneEngineKind::BrutalistSanctuary3d
                    && sb.active_display == HardwareDisplayKind::None;
                if right_is_sanctuary_2d {
                    let f2d = sb.ensure_faceplate_2d(&self.device, &self.audio_group0);
                    let _ = f2d.ensure_and_dispatch_sanctuary_2d(
                        &self.device,
                        &self.queue,
                        enc,
                        &self.audio_group0,
                        r_disp_w,
                        r_disp_h,
                        1.10,
                        0.55,
                        0.65,
                    );
                }

                let targets = self.targets.as_ref().unwrap();
                let (scratch_left_tex, scratch_left_view, _, _) =
                    sb.scratch_left.as_ref().unwrap();

                // Draw Left Bay into zero-origin scratch_left (left_bay_w x ih)
                if let Some(ref fp) = self.active_faceplate {
                    let draw_ctx = FaceplateDrawCtx {
                        device: &self.device,
                        queue: &self.queue,
                        vp_w: left_bay_w,
                        vp_h: ih,
                        top_inset_px: self.top_bar_inset_px,
                        mode: eff_mode,
                        dsp: &self.last_dsp_state,
                        snap,
                        custom_param_norms: self.custom_param_norms,
                        input_gain_norm: self.input_gain_norm,
                        audio_energy: snap.macro_envelope,
                        vfd_bounce_energy: self
                            .wave01_vfd_rt
                            .as_ref()
                            .map(|rt| rt.bounce_energy)
                            .unwrap_or(0.0),
                        cavity_radiance,
                    };
                    fp.draw(enc, scratch_left_view, left_disp_view, &draw_ctx);
                } else if self
                    .active_controller
                    .as_ref()
                    .is_some_and(|c| c.draw_direct_hdr(&self.queue, enc, scratch_left_view))
                {
                } else if let Some(ref fp_u) = left_f2d_uniform {
                    self.faceplate_2d.draw(
                        &self.device,
                        &self.queue,
                        enc,
                        scratch_left_view,
                        left_disp_view,
                        fp_u,
                    );
                }

                let left_copy_w = split.left_w.min(iw);
                if left_copy_w > 0 && ih > 0 {
                    enc.copy_texture_to_texture(
                        wgpu::TexelCopyTextureInfo {
                            texture: scratch_left_tex,
                            mip_level: 0,
                            origin: wgpu::Origin3d::ZERO,
                            aspect: wgpu::TextureAspect::All,
                        },
                        wgpu::TexelCopyTextureInfo {
                            texture: &targets.hdr_raw_tex,
                            mip_level: 0,
                            origin: wgpu::Origin3d::ZERO,
                            aspect: wgpu::TextureAspect::All,
                        },
                        wgpu::Extent3d {
                            width: left_copy_w,
                            height: ih,
                            depth_or_array_layers: 1,
                        },
                    );
                }

                // Prepare Right Bay 2D uniform (if not bespoke and not direct-HDR controller)
                let right_is_direct_hdr =
                    sb.active_faceplate.is_none() && is_direct_hdr_display(sb.active_display);
                let right_f2d_uniform = if sb.active_faceplate.is_none() && !right_is_direct_hdr {
                    let meta_copy = sb.active_preset_meta;
                    let params = sb.custom_param_norms;
                    let h_knob = sb.hovered_fp_knob;
                    let h_btn = sb.hovered_fp_btn;
                    let f2d = sb.ensure_faceplate_2d(&self.device, &self.audio_group0);
                    Some(build_faceplate_2d_uniform(
                        &self.queue,
                        f2d,
                        meta_copy.as_ref(),
                        &right_layout,
                        params,
                        self.input_gain_norm,
                        snap.macro_envelope,
                        &self.last_dsp_state,
                        h_knob,
                        h_btn,
                    ))
                } else {
                    None
                };

                let (scratch_right_tex, scratch_right_view, _, _) = sb
                    .scratch_right
                    .as_ref()
                    .unwrap_or(sb.scratch_left.as_ref().unwrap());
                let right_fallback = sb.faceplate_2d.as_ref().map(|f| f.fallback_view());
                let right_disp_view = if sb.active_faceplate.is_some() {
                    sb.display_rt
                        .display_view(sb.active_display)
                        .or(right_fallback)
                        .unwrap_or_else(|| self.faceplate_2d.fallback_view())
                } else if right_is_sanctuary_2d {
                    sb.faceplate_2d
                        .as_ref()
                        .and_then(|f| f.sanctuary_view())
                        .or(right_fallback)
                        .unwrap_or_else(|| self.faceplate_2d.fallback_view())
                } else {
                    sb.display_rt
                        .display_view(sb.active_display)
                        .or(right_fallback)
                        .unwrap_or_else(|| self.faceplate_2d.fallback_view())
                };

                // Draw Right Bay into zero-origin scratch target (right_bay_w x ih)
                if let Some(ref fp) = sb.active_faceplate {
                    let r_vfd_bounce = match sb.display_rt {
                        SecondaryDisplayRuntime::Wave01(ref rt) => rt.bounce_energy,
                        _ => 0.0,
                    };
                    let r_draw_ctx = FaceplateDrawCtx {
                        device: &self.device,
                        queue: &self.queue,
                        vp_w: right_bay_w,
                        vp_h: ih,
                        top_inset_px: self.top_bar_inset_px,
                        mode: right_eff_mode,
                        dsp: &self.last_dsp_state,
                        snap,
                        custom_param_norms: sb.custom_param_norms,
                        input_gain_norm: self.input_gain_norm,
                        audio_energy: snap.macro_envelope,
                        vfd_bounce_energy: r_vfd_bounce,
                        cavity_radiance: right_cavity_radiance,
                    };
                    fp.draw(enc, scratch_right_view, right_disp_view, &r_draw_ctx);
                } else if matches!(
                    sb.display_rt,
                    SecondaryDisplayRuntime::Controller(ref c)
                        if c.draw_direct_hdr(&self.queue, enc, scratch_right_view)
                ) {
                } else if let (Some(ref f2d), Some(ref r_fp_u)) =
                    (sb.faceplate_2d.as_ref(), right_f2d_uniform.as_ref())
                {
                    f2d.draw(
                        &self.device,
                        &self.queue,
                        enc,
                        scratch_right_view,
                        right_disp_view,
                        r_fp_u,
                    );
                }

                let right_copy_w = split.right_w.min(iw.saturating_sub(split.right_x0));
                if right_copy_w > 0 && ih > 0 {
                    enc.copy_texture_to_texture(
                        wgpu::TexelCopyTextureInfo {
                            texture: scratch_right_tex,
                            mip_level: 0,
                            origin: wgpu::Origin3d::ZERO,
                            aspect: wgpu::TextureAspect::All,
                        },
                        wgpu::TexelCopyTextureInfo {
                            texture: &targets.hdr_raw_tex,
                            mip_level: 0,
                            origin: wgpu::Origin3d {
                                x: split.right_x0,
                                y: 0,
                                z: 0,
                            },
                            aspect: wgpu::TextureAspect::All,
                        },
                        wgpu::Extent3d {
                            width: right_copy_w,
                            height: ih,
                            depth_or_array_layers: 1,
                        },
                    );
                }

                sb.draw_mullion(&self.queue, enc, &targets.hdr_raw_view, split, iw, ih);
                self.secondary_bay = Some(sb);
                (3, 6)
            } else {
                let targets = self.targets.as_ref().unwrap();
                if let Some(ref fp) = self.active_faceplate {
                    let draw_ctx = FaceplateDrawCtx {
                        device: &self.device,
                        queue: &self.queue,
                        vp_w: iw,
                        vp_h: ih,
                        top_inset_px: self.top_bar_inset_px,
                        mode: eff_mode,
                        dsp: &self.last_dsp_state,
                        snap,
                        custom_param_norms: self.custom_param_norms,
                        input_gain_norm: self.input_gain_norm,
                        audio_energy: snap.macro_envelope,
                        vfd_bounce_energy: self
                            .wave01_vfd_rt
                            .as_ref()
                            .map(|rt| rt.bounce_energy)
                            .unwrap_or(0.0),
                        cavity_radiance,
                    };
                    fp.draw(enc, &targets.hdr_raw_view, left_disp_view, &draw_ctx);
                } else if self
                    .active_controller
                    .as_ref()
                    .is_some_and(|c| c.draw_direct_hdr(&self.queue, enc, &targets.hdr_raw_view))
                {
                } else if let Some(ref fp_u) = left_f2d_uniform {
                    self.faceplate_2d.draw(
                        &self.device,
                        &self.queue,
                        enc,
                        &targets.hdr_raw_view,
                        left_disp_view,
                        fp_u,
                    );
                }
                (1, 2)
            }
        } else {
            self.encode_pbr_3d_pass(enc, is_sanctuary, is_wangan)
        };

        // 3. HDR Sanitize -> Selective Bloom -> ACES Filmic Tonemap + Dither (+ optional Dual-Kawase)
        let targets = self.targets.as_ref().unwrap();
        self.post.update_output_dims(&self.queue, output_w, output_h);
        self.post.dispatch_post(enc, targets, output_view);

        // 4. Native-resolution UI overlay pass (receives half-res Kawase bokeh view when active)
        let backdrop = self
            .post
            .kawase_active()
            .then_some((&targets.kawase_half_view, targets.generation));
        overlay_pass(
            &self.device,
            &self.queue,
            enc,
            output_view,
            backdrop,
            output_w,
            output_h,
        );

        (draw_calls, triangles)
    }

    #[allow(clippy::too_many_arguments)]
    fn dispatch_secondary_bay_display(
        &self,
        sb: &mut SecondaryRenderBay,
        enc: &mut wgpu::CommandEncoder,
        right_bay_w: u32,
        ih: u32,
        r_disp_w: u32,
        r_disp_h: u32,
        snap: &AudioFrameSnapshot,
        dt: f32,
    ) {
        match sb.display_rt {
            SecondaryDisplayRuntime::None => {}
            SecondaryDisplayRuntime::Controller(ref mut ctrl) => {
                let _ = ctrl.ensure_resolution(&self.device, r_disp_w, r_disp_h);
                ctrl.dispatch_compute(&self.queue, enc, &self.audio_group0, None, snap, dt);
                if sb.active_faceplate.is_none() {
                    let _ = ctrl.prepare_direct_view(
                        &self.device,
                        &self.queue,
                        right_bay_w,
                        ih,
                        self.top_bar_inset_px,
                    );
                }
            }
            SecondaryDisplayRuntime::MiniMeters(ref mut rt) => {
                let _ = self.minimeters_pipe.resize_runtime(&self.device, rt, r_disp_w, r_disp_h);
                self.minimeters_pipe.update_and_dispatch(&self.queue, enc, &self.audio_group0, rt, snap, dt);
            }
            SecondaryDisplayRuntime::Wave01(ref mut rt) => {
                let _ = self.wave01_vfd_pipes.resize_runtime(&self.device, rt, r_disp_w, r_disp_h);
                if rt.kind == HardwareDisplayKind::VfdTaE2000Esd {
                    if let Some((src_code, air_hx)) = sb
                        .active_faceplate
                        .as_ref()
                        .and_then(|fp| fp.legacy_wave01_vfd_state())
                    {
                        rt.e2000_source_code = src_code;
                        if rt.e2000_air_hx != air_hx {
                            rt.e2000_air_hx = air_hx;
                            rt.sync_dsp_state(&self.last_dsp_state);
                        }
                    }
                }
                self.wave01_vfd_pipes.update_and_dispatch(&self.queue, enc, &self.audio_group0, rt, snap, dt);
            }
            SecondaryDisplayRuntime::Wave02(ref mut rt) => {
                let _ = self.wave02_vfd_pipes.resize_runtime(&self.device, rt, r_disp_w, r_disp_h);
                self.wave02_vfd_pipes.update_and_dispatch(&self.queue, enc, &self.audio_group0, rt, snap, dt);
            }
            SecondaryDisplayRuntime::Wave03(ref mut rt) => {
                let _ = self.wave03_car_pipes.resize_runtime(&self.device, rt, r_disp_w, r_disp_h);
                self.wave03_car_pipes.update_and_dispatch(&self.queue, enc, &self.audio_group0, rt, snap, dt);
            }
            SecondaryDisplayRuntime::Wave04(ref mut rt) => {
                let _ = self.wave04_car_pipes.resize_runtime(&self.device, rt, r_disp_w, r_disp_h);
                self.wave04_car_pipes.update_and_dispatch(&self.queue, enc, &self.audio_group0, rt, snap, dt);
            }
            SecondaryDisplayRuntime::Wave05(ref mut rt) => {
                let _ = self.wave05_car_pipes.resize_runtime(&self.device, rt, r_disp_w, r_disp_h);
                self.wave05_car_pipes.update_and_dispatch(&self.queue, enc, &self.audio_group0, rt, snap, dt);
            }
            SecondaryDisplayRuntime::Wave06(ref mut rt) => {
                let _ = self.wave06_car_pipes.resize_runtime(&self.device, rt, r_disp_w, r_disp_h);
                self.wave06_car_pipes.update_and_dispatch(&self.queue, enc, &self.audio_group0, rt, snap, dt);
            }
            SecondaryDisplayRuntime::Wave07(ref mut rt) => {
                let _ = self.wave07_car_pipes.resize_runtime(&self.device, rt, r_disp_w, r_disp_h);
                self.wave07_car_pipes.update_and_dispatch(&self.queue, enc, &self.audio_group0, rt, snap, dt);
            }
            SecondaryDisplayRuntime::Wave08(ref mut rt) => {
                let _ = self.wave08_car_pipes.resize_runtime(&self.device, rt, r_disp_w, r_disp_h);
                self.wave08_car_pipes.update_and_dispatch(&self.queue, enc, &self.audio_group0, rt, snap, dt);
            }
            SecondaryDisplayRuntime::Wave09(ref mut rt) => {
                let _ = self.wave09_mastering_pipes.resize_runtime(&self.device, rt, r_disp_w, r_disp_h);
                self.wave09_mastering_pipes.update_and_dispatch(&self.queue, enc, &self.audio_group0, rt, snap, dt);
            }
            SecondaryDisplayRuntime::Wave10(ref mut rt) => {
                let _ = self.wave10_mastering_pipes.resize_runtime(&self.device, rt, r_disp_w, r_disp_h);
                self.wave10_mastering_pipes.update_and_dispatch(&self.queue, enc, &self.audio_group0, rt, snap, dt);
            }
            SecondaryDisplayRuntime::LegacyDisplay(ref mut d) => {
                if sb.active_display != HardwareDisplayKind::None {
                    let _ = d.ensure_resolution_for_kind(&self.device, sb.active_display, r_disp_w, r_disp_h);
                    if sb.active_display == HardwareDisplayKind::VfdStrD2020 {
                        d.update_vfd_str_uniform(&self.queue, snap, dt);
                    }
                    d.dispatch(enc, &self.audio_group0, sb.active_display);
                }
            }
        }
    }

    fn encode_pbr_3d_pass(
        &self,
        enc: &mut wgpu::CommandEncoder,
        is_sanctuary: bool,
        is_wangan: bool,
    ) -> (u32, u32) {
        let mut draw_calls = 0u32;
        let mut triangles = 0u32;
        let targets = self.targets.as_ref().unwrap();
        let (color_view, resolve_target) = match &targets.hdr_msaa_view {
            Some(msaa_v) => (msaa_v, Some(&targets.hdr_raw_view)),
            None => (&targets.hdr_raw_view, None),
        };
        let clear_col = if is_sanctuary {
            wgpu::Color { r: 0.018, g: 0.022, b: 0.030, a: 1.0 }
        } else if is_wangan {
            wgpu::Color { r: 0.010, g: 0.009, b: 0.011, a: 1.0 }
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
        (draw_calls, triangles)
    }
}
