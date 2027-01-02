use sonora_core::{AudioFrameSnapshot, HardwareDisplayKind};

use crate::renderer::SonoraRenderer;

impl SonoraRenderer {
    pub(crate) fn ensure_active_display_or_wave_resolution(&mut self, disp_w: u32, disp_h: u32) {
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
    }

    pub(crate) fn dispatch_legacy_wave_and_sanctuary_compute(
        &mut self,
        enc: &mut wgpu::CommandEncoder,
        snap: &AudioFrameSnapshot,
        dt: f32,
    ) {
        if self.active_controller.is_none() {
            match self.active_display {
                HardwareDisplayKind::None
                | HardwareDisplayKind::VfdStrD2020
                | HardwareDisplayKind::VfdStrAv850
                | HardwareDisplayKind::VfdStrD1011S
                | HardwareDisplayKind::VfdMhc99Es
                | HardwareDisplayKind::VfdCarSonyXe744
                | HardwareDisplayKind::VfdCarSonyXe90Mk2
                | HardwareDisplayKind::VfdCarAlpine3331
                | HardwareDisplayKind::VfdCarPioneerCarrozzeria
                | HardwareDisplayKind::OelCarPioneerDehP8600 => {}
                HardwareDisplayKind::VfdTaE2000Esd => {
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
                            enc,
                            &self.audio_group0,
                            wv_rt,
                            snap,
                            dt,
                        );
                    }
                }
                HardwareDisplayKind::VfdCarSonyBlackPanel
                | HardwareDisplayKind::VfdCarSonyXrC900 => {
                    if let Some(ref mut wv4_rt) = self.wave04_car_rt {
                        self.wave04_car_pipes.update_and_dispatch(
                            &self.queue,
                            enc,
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
                            enc,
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
                            enc,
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
                            enc,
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
                            enc,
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
                            enc,
                            &self.audio_group0,
                            wv9_rt,
                            snap,
                            dt,
                        );
                    }
                }
                HardwareDisplayKind::MasteringMultibandCorrelometer
                | HardwareDisplayKind::HarmonicEulerTonnetz => {
                    if let Some(ref mut wv10_rt) = self.wave10_mastering_rt {
                        self.wave10_mastering_pipes.update_and_dispatch(
                            &self.queue,
                            enc,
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
                            enc,
                            &self.audio_group0,
                            mm_rt,
                            snap,
                            dt,
                        );
                    }
                }
                _ => {
                    self.displays
                        .dispatch(enc, &self.audio_group0, self.active_display);
                }
            }
        }
        if let Some(ref mut s_rt) = self.sanctuary_rt {
            self.sanctuary_pipe.update_and_dispatch_compute(
                &self.queue,
                enc,
                &self.audio_group0,
                s_rt,
                snap,
                dt,
            );
        }
    }
}
