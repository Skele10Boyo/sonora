use std::time::Instant;
use sonora_core::{
    AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetMetadata, SceneEngineKind,
    TripodOrbitCamera,
};
use crate::dual_bay::compute_dual_bay_split;
use crate::faceplate_2d::{
    family_to_id, finish_to_id, Faceplate2dCompositor, Faceplate2dLayout, Faceplate2dUniform,
};
use crate::faceplates::FaceplatePrepareCtx;
use crate::glb_scene::CameraUniform;
use crate::renderer::{FrameTelemetry, SonoraRenderer};

#[allow(clippy::too_many_arguments)]
pub(crate) fn build_faceplate_2d_uniform(
    queue: &wgpu::Queue,
    faceplate_2d: &mut Faceplate2dCompositor,
    meta: Option<&PresetMetadata>,
    fp_layout: &Faceplate2dLayout,
    custom_param_norms: [f32; 3],
    input_gain_norm: f32,
    macro_envelope: f32,
    dsp: &DspChainState,
    hovered_fp_knob: i32,
    hovered_fp_btn: i32,
) -> Faceplate2dUniform {
    let (family, finish, accent) = match meta {
        Some(m) => m.faceplate_profile(),
        None => (
            sonora_core::FaceplateFamily::HiFiRack,
            sonora_core::FaceplateFinish::DarkAnodizedTitanium,
            [0.14, 0.94, 0.72],
        ),
    };
    let title_str = meta.map(|m| m.title).unwrap_or("SONORA STUDIO");
    let knob_strs: [&str; 4] = [
        meta.and_then(|m| m.params.first())
            .map(|d| d.label)
            .unwrap_or("PARAM"),
        meta.and_then(|m| m.params.get(1))
            .map(|d| d.label)
            .unwrap_or("PARAM"),
        meta.and_then(|m| m.params.get(2))
            .map(|d| d.label)
            .unwrap_or("PARAM"),
        "INPUT GAIN",
    ];
    let btn_strs: [&str; 4] = ["BARE VIEW", "DBFB BASS", "DIRECT DRY", "RESET TUNE"];
    let header_px = (fp_layout.fp_rect[2] * 0.0095).clamp(13.0, 44.0).round();
    let silk_dims =
        faceplate_2d.prepare_silkscreen(queue, title_str, knob_strs, btn_strs, header_px);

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
    knobs[0][3] = custom_param_norms[0].clamp(0.0, 1.0);
    knobs[1][3] = custom_param_norms[1].clamp(0.0, 1.0);
    knobs[2][3] = custom_param_norms[2].clamp(0.0, 1.0);
    knobs[3][3] = input_gain_norm.clamp(0.0, 1.0);

    Faceplate2dUniform {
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
            macro_envelope.clamp(0.0, 1.0),
            hovered_fp_knob as f32,
        ],
        knobs,
        buttons: fp_layout.buttons,
        btn_states: [
            if !fp_layout.is_faceplate_2d { 1.0 } else { 0.0 },
            if dsp.dbfb_enabled { 1.0 } else { 0.0 },
            if dsp.dsp_bypass { 1.0 } else { 0.0 },
            hovered_fp_btn as f32,
        ],
        accent: [
            accent[0],
            accent[1],
            accent[2],
            if family == sonora_core::FaceplateFamily::ExposedPcb {
                1.0
            } else {
                0.0
            },
        ],
        header_label_rect,
        knob_label_rects,
        btn_label_rects,
    }
}

impl SonoraRenderer {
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
        let dual_split = is_2d_mode
            .then(|| self.secondary_bay.as_ref().map(|_| compute_dual_bay_split(iw)))
            .flatten();
        let left_bay_w = dual_split.map_or(iw, |s| s.left_w);
        let eff_mode = self.effective_presentation_mode();
        let fp_layout = self.current_faceplate_layout(left_bay_w, ih);
        let (disp_w, disp_h) = self.current_display_target_size(left_bay_w, ih);
        let cavity_radiance = self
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
        if is_2d_mode {
            if let Some(ref mut fp) = self.active_faceplate {
                let mut prep_ctx = FaceplatePrepareCtx {
                    device: &self.device,
                    queue: &self.queue,
                    vp_w: left_bay_w,
                    vp_h: ih,
                    top_inset_px: self.top_bar_inset_px,
                    mode: eff_mode,
                    dt_sec: dt,
                    snap,
                    cavity_radiance,
                    controller: self.active_controller.as_deref_mut(),
                };
                let sd = fp.sync_and_prepare(&mut prep_ctx);
                self.vram.active_preset_bytes =
                    (self.vram.active_preset_bytes as i64 + sd).max(0) as u64;
            }
            if let Some(ref mut ctrl) = self.active_controller {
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
        } else if let Some(ref mut fp) = self.active_faceplate {
            let sd = fp.release_residency(&self.device);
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
            if is_2d_mode && self.active_faceplate.is_none() {
                let d = ctrl.prepare_direct_view(
                    &self.device,
                    &self.queue,
                    left_bay_w,
                    ih,
                    self.top_bar_inset_px,
                );
                self.vram.active_preset_bytes =
                    (self.vram.active_preset_bytes as i64 + d).max(0) as u64;
            }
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
                            if let Some((src_code, air_hx)) = self
                                .active_faceplate
                                .as_ref()
                                .and_then(|fp| fp.legacy_wave01_vfd_state())
                            {
                                wv_rt.e2000_source_code = src_code;
                                if wv_rt.e2000_air_hx != air_hx {
                                    wv_rt.e2000_air_hx = air_hx;
                                    wv_rt.sync_dsp_state(&self.last_dsp_state);
                                }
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

        let (draw_calls, triangles) = self.encode_scene_or_2d_and_post(
            &mut enc,
            crate::renderer_composite::FrameCompositeArgs {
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
                fp_layout: &fp_layout,
                cavity_radiance,
                dt,
                snap,
            },
            overlay_pass,
        );

        self.queue.submit(Some(enc.finish()));
        self.recompute_vram_budget();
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
}
