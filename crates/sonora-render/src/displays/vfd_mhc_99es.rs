use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
    SoundfieldVenue, NOW_PLAYING_CAP,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "vfd_mhc_99es_dsp.rs"]
mod dsp;

pub use self::dsp::{
    mhc99_eval_eq_contour_15, mhc99_gain_norm_to_db, Mhc99EsAudioState, VfdMhc99EsGeometry,
    VfdMhc99EsUniform, MHC99_AM_PRESETS_KHZ, MHC99_BANDS_15_HZ, MHC99_BAND_LABELS,
    MHC99_FM_PRESETS_MHZ, MHC99_GROOVE_DBFB_LABELS, MHC99_GROOVE_DBFB_SHORT, MHC99_INPUT_LABELS,
    MHC99_INPUT_SHORT, MHC99_NUM_BANDS, MHC99_NUM_SEGS, MHC99_PFILE_CURVES_15, MHC99_PFILE_NAMES,
    MHC99_SURROUND_LABELS, MHC99_VFD_VIEW_LABELS, MHC99_VFD_VIEW_SHORT, MHC99_WATERFALL_SLICES,
};
use self::dsp::{create_r8_tex, fnv1a_stream, pack_hdr_digits, InkCacheKey};

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdMhc99Es`.
pub struct VfdMhc99EsProvider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdMhc99EsProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_mhc_99es_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: vis,
                    count: None,
                    ty: wgpu::BindingType::StorageTexture {
                        access: wgpu::StorageTextureAccess::WriteOnly,
                        format: wgpu::TextureFormat::Rgba16Float,
                        view_dimension: wgpu::TextureViewDimension::D2,
                    },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: vis,
                    count: None,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: vis,
                    count: None,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: false },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                },
            ],
        });
        let full_src = format!(
            "{GROUP0_WGSL_HEADER}\n{}",
            include_str!("../shaders/vfd_mhc_99es.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_mhc_99es_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL vfd_mhc_99es] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for vfd_mhc_99es: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_mhc_99es_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdMhc99EsProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VfdMhc99Es
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VfdMhc99EsController::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel 3-plane 15-band 3D waterfall VFD controller for `hw-sony-mhc-99es`.
pub struct VfdMhc99EsController {
    bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline, uniform_buf: wgpu::Buffer,
    _tex: wgpu::Texture, view: wgpu::TextureView, out_w: u32, out_h: u32, out_bytes: u64,
    ink_tex: wgpu::Texture, ink_view: wgpu::TextureView, ink_w: u32, ink_h: u32,
    ink_cpu: Vec<u8>, ink_bytes: u64, ink_dirty: bool, ink_key: Option<InkCacheKey>,
    bg: wgpu::BindGroup, geom: VfdMhc99EsGeometry, pub audio: Mhc99EsAudioState,
    vfd_view: u8, groove_dbfb_mode: u8, vfd_dimmer: f32, input_idx: u8, surround_mode: u8,
    geq_on: bool, geq_15_db: [f32; MHC99_NUM_BANDS], pfile_idx: u8, selected_band: u8,
    bass_db: f32, treble_db: f32, muted: bool, timer_on: bool, volume_norm: f32,
    tuner_is_am: bool, tuner_freq_khz: u32, panel_synced: bool, is_bare: bool,
    stream_sr_hz: u32, stream_bits: u8, stream_is_float: bool,
    now_playing_utf8: [u8; NOW_PLAYING_CAP], now_playing_len: u8,
}

impl VfdMhc99EsController {
    fn make_bg(
        device: &wgpu::Device, bgl: &wgpu::BindGroupLayout, out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer, ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_mhc_99es_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(out_v) },
                wgpu::BindGroupEntry { binding: 1, resource: ubo.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(ink_v) },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (640, 220);
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_vfd_mhc_99es_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_mhc_99es_uniform"),
            size: std::mem::size_of::<VfdMhc99EsUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = VfdMhc99EsGeometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) =
            create_r8_tex(device, "sonora_vfd_mhc_99es_ink_r8", geom.total_w, geom.total_h);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &ink_view);
        Self {
            bgl, pipeline, uniform_buf, _tex: tex, view, out_w: init_w, out_h: init_h, out_bytes,
            ink_tex, ink_view, ink_w: geom.total_w, ink_h: geom.total_h,
            ink_cpu: Vec::new(), ink_bytes, ink_dirty: false, ink_key: None, bg, geom,
            audio: Mhc99EsAudioState::default(),
            vfd_view: 0, groove_dbfb_mode: 1, vfd_dimmer: 0.92, input_idx: 0, surround_mode: 1,
            geq_on: true, geq_15_db: MHC99_PFILE_CURVES_15[0], pfile_idx: 0, selected_band: 5,
            bass_db: 0.0, treble_db: 0.0, muted: false, timer_on: false, volume_norm: 0.62,
            tuner_is_am: false, tuner_freq_khz: 98_700, panel_synced: false, is_bare: false,
            stream_sr_hz: 48_000, stream_bits: 24,
            stream_is_float: false,
            now_playing_utf8: [0; NOW_PLAYING_CAP],
            now_playing_len: 0,
        }
    }

    fn current_ink_key(&self) -> InkCacheKey {
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        InkCacheKey {
            out_w: self.out_w,
            out_h: self.out_h,
            is_bare: self.is_bare,
            vfd_view: self.vfd_view,
            input_idx: self.input_idx,
            groove_dbfb_mode: self.groove_dbfb_mode,
            surround_mode: self.surround_mode,
            pfile_idx: self.pfile_idx,
            geq_on: self.geq_on,
            muted: self.muted,
            timer_on: self.timer_on,
            vol_db_q: mhc99_gain_norm_to_db(self.volume_norm, self.muted).round() as i16,
            bass_q: (self.bass_db * 2.0).round() as i16,
            treble_q: (self.treble_db * 2.0).round() as i16,
            tuner_is_am: self.tuner_is_am,
            tuner_freq_khz: self.tuner_freq_khz,
            stream_hash: fnv1a_stream(
                self.stream_sr_hz,
                self.stream_bits,
                self.stream_is_float,
                &self.now_playing_utf8[..n],
            ),
        }
    }

    fn rasterize_ink_cpu(&mut self) {
        let g = self.geom;
        let (iw, ih) = (self.ink_w, self.ink_h);
        if iw != g.total_w.max(1) || ih != g.total_h.max(1) {
            return;
        }
        self.ink_cpu.resize((iw * ih) as usize, 0);
        self.ink_cpu.fill(0);

        let (top_h, bot_h, th) = (g.top_strip_h as f32, g.bot_strip_h as f32, g.total_h as f32);
        let top_cy = ((top_h - 1.0) * 0.5).round();
        let bot_cy = (th - bot_h * 0.48).round();
        // Upper clamps in 38.0..48.0 so 5K BareSpectrum legends render razor sharp.
        let fs_top = (top_h * 0.34).clamp(6.5, 46.0);
        let fs_bot = (bot_h * 0.36).clamp(6.0, 42.0);
        let mut c = DeckSilkscreenCanvas::new(
            &mut self.ink_cpu,
            iw as usize,
            ih as usize,
            shared_sans_bold(),
        );

        let left_max = (g.hdr_digit_rect[0] - g.main_rect[0] - 8.0).max(40.0);
        let n_t = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        let np_opt = std::str::from_utf8(&self.now_playing_utf8[..n_t])
            .ok()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let sr = if self.stream_sr_hz >= 8_000 { self.stream_sr_hz } else { 48_000 };
        let bits = if self.stream_bits > 0 && !self.stream_is_float && self.stream_bits <= 24 {
            self.stream_bits
        } else {
            24
        };
        let hdr_l = if let Some(s) = np_opt {
            s.chars().take(18).collect::<String>()
        } else {
            format!(
                "{} \u{00b7} {:.1}K/{bits}B",
                MHC99_VFD_VIEW_SHORT[self.vfd_view.min(2) as usize],
                sr as f64 / 1000.0
            )
        };
        c.draw_text(
            &hdr_l,
            g.main_rect[0],
            top_cy,
            fs_top * 0.78,
            0.06,
            SilkAlign::Left,
            Some(left_max),
        );

        let vol_db = mhc99_gain_norm_to_db(self.volume_norm, self.muted);
        let vol_str = if self.muted {
            "MUTING -20dB".to_string()
        } else {
            format!(
                "{} \u{00b7} {:+.0}dB",
                MHC99_PFILE_NAMES[self.pfile_idx.min(4) as usize],
                vol_db
            )
        };
        let right_x = g.side_rect[0] + g.side_rect[2];
        let right_max = (right_x - (g.hdr_digit_rect[0] + g.hdr_digit_rect[2]) - 8.0).max(40.0);
        c.draw_text(
            &vol_str,
            right_x,
            top_cy,
            fs_top * 0.78,
            0.05,
            SilkAlign::Right,
            Some(right_max),
        );

        // Bi-Amp power bar headers (`HIGH` and `LOW`).
        let fs_bar = (g.side_rect[3] * 0.072).clamp(6.0, 38.0);
        c.draw_text(
            "HIGH",
            (g.bi_amp_bars[0][0] + g.bi_amp_bars[0][2]) * 0.5,
            g.bi_amp_bars[0][1] - fs_bar * 0.85,
            fs_bar,
            0.04,
            SilkAlign::Center,
            Some((g.bi_amp_bars[0][2] - g.bi_amp_bars[0][0] + 10.0).max(16.0)),
        );
        c.draw_text(
            "LOW",
            (g.bi_amp_bars[1][0] + g.bi_amp_bars[1][2]) * 0.5,
            g.bi_amp_bars[1][1] - fs_bar * 0.85,
            fs_bar,
            0.04,
            SilkAlign::Center,
            Some((g.bi_amp_bars[1][2] - g.bi_amp_bars[1][0] + 10.0).max(16.0)),
        );

        // 3 illuminated side-bay stencil badges.
        let badge_labels = [
            "BI-AMP DRIVE",
            MHC99_GROOVE_DBFB_SHORT[self.groove_dbfb_mode.min(3) as usize],
            if self.surround_mode > 0 {
                MHC99_SURROUND_LABELS[self.surround_mode.min(3) as usize]
            } else {
                "SURROUND"
            },
        ];
        for (i, sb) in g.stencil_boxes.iter().enumerate() {
            let (sw, sh) = ((sb[2] - sb[0]).max(10.0), (sb[3] - sb[1]).max(8.0));
            let fs_st = (sh * 0.44).clamp(5.5, 44.0);
            c.draw_text(
                badge_labels[i],
                (sb[0] + sb[2]) * 0.5,
                (sb[1] + sb[3]) * 0.5 + 0.5,
                fs_st,
                0.04,
                SilkAlign::Center,
                Some((sw - 4.0).max(8.0)),
            );
        }

        // Bottom ribbon: exact 15 Sony center-frequency labels + side tone summary.
        let bw = g.main_rect[2] / MHC99_NUM_BANDS as f32;
        for (i, lbl) in MHC99_BAND_LABELS.iter().enumerate() {
            c.draw_text(
                lbl,
                g.main_rect[0] + (i as f32 + 0.5) * bw,
                bot_cy,
                fs_bot * 0.78,
                0.02,
                SilkAlign::Center,
                Some((bw - 1.5).max(8.0)),
            );
        }
        let side_bot = if self.timer_on {
            "SLEEP \u{00b7} 60M".to_string()
        } else {
            format!("B{:+.0} T{:+.0}", self.bass_db, self.treble_db)
        };
        c.draw_text(
            &side_bot,
            g.side_rect[0] + g.side_rect[2] * 0.5,
            bot_cy,
            fs_bot * 0.80,
            0.04,
            SilkAlign::Center,
            Some((g.side_rect[2] - 6.0).max(20.0)),
        );

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (iw, ih) = (g.total_w.max(1), g.total_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.ink_w != iw || self.ink_h != ih {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_mhc_99es_ink_r8", iw, ih);
            self.ink_tex = t;
            self.ink_view = v;
            self.ink_w = iw;
            self.ink_h = ih;
            self.ink_bytes = b;
        }
        self.rasterize_ink_cpu();
        self.ink_bytes as i64 - old_b
    }
}

impl DisplayController for VfdMhc99EsController {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdMhc99EsUniform>() as u64
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        if !self.panel_synced {
            self.volume_norm = fin0(norm).clamp(0.0, 1.0);
        }
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("mhc99_vfd_view", PresetParamValue::Choice(i)) => {
                    self.vfd_view = (i as u8).min(2);
                }
                ("mhc99_groove_dbfb", PresetParamValue::Choice(i)) => {
                    self.groove_dbfb_mode = (i as u8).min(3);
                }
                ("mhc99_vfd_dimmer", PresetParamValue::Float(v)) => {
                    self.vfd_dimmer = fin0(v).clamp(0.25, 1.0);
                }
                _ => {}
            }
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("mhc99_vfd_view".into(), self.vfd_view as f32),
            ("mhc99_groove_dbfb".into(), self.groove_dbfb_mode as f32),
            ("mhc99_vfd_dimmer".into(), self.vfd_dimmer),
        ]
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        if !self.panel_synced {
            if state.dbfb_enabled {
                self.groove_dbfb_mode = if state.dbfb_gain_db > 7.5 { 2 } else { 1 };
            }
            if state.soundfield.venue != SoundfieldVenue::Bypass {
                self.surround_mode = match state.soundfield.venue {
                    SoundfieldVenue::Hall1 | SoundfieldVenue::OperaHouse => 1,
                    SoundfieldVenue::JazzClub => 2,
                    _ => 3,
                };
            }
        }
    }

    fn sync_mhc_99es_panel(
        &mut self,
        vfd_view: u8,
        groove_dbfb_mode: u8,
        vfd_dimmer: f32,
        input_idx: u8,
        surround_mode: u8,
        geq_on: bool,
        geq_15_db: [f32; MHC99_NUM_BANDS],
        pfile_idx: u8,
        selected_band: u8,
        bass_db: f32,
        treble_db: f32,
        muted: bool,
        timer_on: bool,
        volume_norm: f32,
        tuner_is_am: bool,
        tuner_freq_khz: u32,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.vfd_view = vfd_view.min(2);
        self.groove_dbfb_mode = groove_dbfb_mode.min(3);
        self.vfd_dimmer = fin0(vfd_dimmer).clamp(0.25, 1.0);
        self.input_idx = input_idx.min(4);
        self.surround_mode = surround_mode.min(3);
        self.geq_on = geq_on;
        self.geq_15_db = geq_15_db;
        self.pfile_idx = pfile_idx.min(4);
        self.selected_band = selected_band.min((MHC99_NUM_BANDS - 1) as u8);
        self.bass_db = fin0(bass_db).clamp(-10.0, 10.0);
        self.treble_db = fin0(treble_db).clamp(-10.0, 10.0);
        self.muted = muted;
        self.timer_on = timer_on;
        self.volume_norm = fin0(volume_norm).clamp(0.0, 1.0);
        self.tuner_is_am = tuner_is_am;
        self.tuner_freq_khz = tuner_freq_khz;
        if self.is_bare != is_bare_viewport {
            self.is_bare = is_bare_viewport;
            self.ink_key = None;
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.06, 0.16, 0.56],
            color_power: [
                0.180,
                0.968,
                0.855,
                (0.04 + 0.56 * self.audio.bounce_energy.clamp(0.0, 1.0)) * self.vfd_dimmer,
            ],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = width.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let h = height.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let mut delta = 0i64;
        if self.out_w != w || self.out_h != h {
            let old_out = self.out_bytes as i64;
            let (tex, view, new_out) =
                controller::create_display_target(device, "sonora_vfd_mhc_99es_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = VfdMhc99EsGeometry::compute(self.out_w, self.out_h, self.is_bare);
        let need_ink = self.geom != next_g || self.ink_key != Some(self.current_ink_key());
        self.geom = next_g;
        if need_ink {
            delta += self.rebuild_ink(device);
            self.bg = Self::make_bg(device, &self.bgl, &self.view, &self.uniform_buf, &self.ink_view);
        } else if delta != 0 {
            self.bg = Self::make_bg(device, &self.bgl, &self.view, &self.uniform_buf, &self.ink_view);
        }
        delta
    }

    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    ) {
        self.stream_sr_hz = snap.stream_sample_rate_hz;
        self.stream_bits = snap.stream_bits_per_sample;
        self.stream_is_float = snap.stream_is_float;
        let n = (snap.now_playing_len as usize).min(NOW_PLAYING_CAP);
        self.now_playing_utf8[..n].copy_from_slice(&snap.now_playing_utf8[..n]);
        self.now_playing_len = n as u8;
        if self.ink_key != Some(self.current_ink_key()) {
            self.rasterize_ink_cpu();
        }
        if self.ink_dirty && !self.ink_cpu.is_empty() {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.ink_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &self.ink_cpu,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(self.ink_w),
                    rows_per_image: Some(self.ink_h),
                },
                wgpu::Extent3d {
                    width: self.ink_w,
                    height: self.ink_h,
                    depth_or_array_layers: 1,
                },
            );
            self.ink_dirty = false;
        }

        self.audio.step_audio(snap, dt_sec);
        let g = self.geom;
        let eq_15 = mhc99_eval_eq_contour_15(
            self.geq_on,
            &self.geq_15_db,
            self.bass_db,
            self.treble_db,
            self.groove_dbfb_mode,
        );
        let eq_active = eq_15.iter().any(|&v| v.abs() > 0.01);
        let (da, db, dots) = pack_hdr_digits(
            self.input_idx,
            self.tuner_is_am,
            self.tuner_freq_khz,
            self.stream_sr_hz,
            self.muted,
            self.groove_dbfb_mode,
        );
        let u = VfdMhc99EsUniform {
            canvas: [
                g.total_w as f32,
                g.total_h as f32,
                g.top_strip_h as f32,
                g.bot_strip_h as f32,
            ],
            main_rect: g.main_rect,
            side_rect: g.side_rect,
            hdr_digit_rect: g.hdr_digit_rect,
            optics: [
                self.vfd_dimmer,
                self.groove_dbfb_mode as f32,
                self.audio.silent_gate,
                self.audio.punch,
            ],
            panel_a: [
                self.vfd_view as f32,
                self.input_idx as f32,
                self.surround_mode as f32,
                f32::from(self.muted),
            ],
            panel_b: [
                self.volume_norm.clamp(0.0, 1.0),
                f32::from(self.geq_on),
                self.selected_band as f32,
                self.pfile_idx as f32,
            ],
            bi_amp: [
                self.audio.bi_amp_low,
                self.audio.bi_amp_high,
                self.audio.bi_amp_peak_low,
                self.audio.bi_amp_peak_high,
            ],
            tuner_info: [
                f32::from(self.tuner_is_am),
                dots as f32,
                f32::from(eq_active),
                f32::from(self.timer_on),
            ],
            digits_a: da,
            digits_b: db,
            bi_amp_bars: g.bi_amp_bars,
            stencil_boxes: g.stencil_boxes,
            levels_15: Mhc99EsAudioState::pack_15(&self.audio.levels),
            peaks_15: Mhc99EsAudioState::pack_15(&self.audio.peaks),
            eq_15: Mhc99EsAudioState::pack_15(&eq_15),
            waterfall_8x15: self.audio.pack_waterfall(),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_mhc_99es_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}
