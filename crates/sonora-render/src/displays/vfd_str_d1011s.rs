use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue,
    SoundfieldVenue, NOW_PLAYING_CAP,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "vfd_str_d1011s_dsp.rs"]
mod dsp;

pub use self::dsp::{
    d1011s_eval_shelf_db, d1011s_gain_norm_to_db, d1011s_pro_logic_spk_mask, StrD1011SAudioState,
    VfdStrD1011SGeometry, VfdStrD1011SUniform, STR_D1011S_AM_PRESETS_KHZ, STR_D1011S_BANDS_9_HZ,
    STR_D1011S_BAND_LABELS, STR_D1011S_FM_PRESETS_MHZ, STR_D1011S_INPUT_LABELS,
    STR_D1011S_INPUT_SHORT, STR_D1011S_NUM_BANDS, STR_D1011S_NUM_SEGS,
    STR_D1011S_PRO_LOGIC_LABELS, STR_D1011S_PRO_LOGIC_SHORT,
};
use self::dsp::{create_r8_tex, fnv1a_stream, pack_zone2_digits, InkCacheKey};

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdStrD1011S`.
pub struct VfdStrD1011SProvider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdStrD1011SProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_str_d1011s_bgl"),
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
            include_str!("../shaders/vfd_str_d1011s.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_str_d1011s_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL vfd_str_d1011s] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for vfd_str_d1011s: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_str_d1011s_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdStrD1011SProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VfdStrD1011S
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VfdStrD1011SController::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel 3-plane 9-band Pro-Logic VFD controller for `hw-sony-str-d1011s`.
pub struct VfdStrD1011SController {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    uniform_buf: wgpu::Buffer,
    _tex: wgpu::Texture,
    view: wgpu::TextureView,
    out_w: u32,
    out_h: u32,
    out_bytes: u64,
    ink_tex: wgpu::Texture,
    ink_view: wgpu::TextureView,
    ink_w: u32,
    ink_h: u32,
    ink_cpu: Vec<u8>,
    ink_bytes: u64,
    ink_dirty: bool,
    ink_key: Option<InkCacheKey>,
    bg: wgpu::BindGroup,
    geom: VfdStrD1011SGeometry,
    pub audio: StrD1011SAudioState,
    input_idx: u8,
    pro_logic_mode: u8,
    dbfb_mode: u8,
    dbfb_level: f32,
    vfd_dimmer: f32,
    muted: bool,
    volume_norm: f32,
    speakers_a: bool,
    speakers_b: bool,
    bass_db: f32,
    treble_db: f32,
    delay_ms: u8,
    rear_level_db: i8,
    test_tone: bool,
    tuner_is_am: bool,
    tuner_preset_idx: u8,
    tuner_freq_khz: u32,
    memory_armed: bool,
    panel_synced: bool,
    is_bare: bool,
    stream_sr_hz: u32,
    stream_bits: u8,
    stream_is_float: bool,
    now_playing_utf8: [u8; NOW_PLAYING_CAP],
    now_playing_len: u8,
}

impl VfdStrD1011SController {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_str_d1011s_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(out_v) },
                wgpu::BindGroupEntry { binding: 1, resource: ubo.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(ink_v) },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (684, 200);
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_vfd_str_d1011s_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_str_d1011s_uniform"),
            size: std::mem::size_of::<VfdStrD1011SUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = VfdStrD1011SGeometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) =
            create_r8_tex(device, "sonora_vfd_str_d1011s_ink_r8", geom.total_w, geom.total_h);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &ink_view);
        Self {
            bgl,
            pipeline,
            uniform_buf,
            _tex: tex,
            view,
            out_w: init_w,
            out_h: init_h,
            out_bytes,
            ink_tex,
            ink_view,
            ink_w: geom.total_w,
            ink_h: geom.total_h,
            ink_cpu: Vec::new(),
            ink_bytes,
            ink_dirty: false,
            ink_key: None,
            bg,
            geom,
            audio: StrD1011SAudioState::default(),
            input_idx: 3,
            pro_logic_mode: 1,
            dbfb_mode: 1,
            dbfb_level: 0.50,
            vfd_dimmer: 0.92,
            muted: false,
            volume_norm: 0.50,
            speakers_a: true,
            speakers_b: false,
            bass_db: 0.0,
            treble_db: 0.0,
            delay_ms: 20,
            rear_level_db: 0,
            test_tone: false,
            tuner_is_am: false,
            tuner_preset_idx: 2,
            tuner_freq_khz: 98_700,
            memory_armed: false,
            panel_synced: false,
            is_bare: false,
            stream_sr_hz: 48_000,
            stream_bits: 24,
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
            input_idx: self.input_idx,
            pro_logic_mode: self.pro_logic_mode,
            dbfb_mode: self.dbfb_mode,
            muted: self.muted,
            speakers_a: self.speakers_a,
            speakers_b: self.speakers_b,
            bass_q: (self.bass_db * 2.0).round() as i16,
            treble_q: (self.treble_db * 2.0).round() as i16,
            vol_db_q: d1011s_gain_norm_to_db(self.volume_norm, self.muted).round() as i16,
            delay_ms: self.delay_ms,
            rear_level_db: self.rear_level_db,
            test_tone: self.test_tone,
            tuner_is_am: self.tuner_is_am,
            tuner_preset_idx: self.tuner_preset_idx,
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
        let top_cy = ((top_h - 2.0) * 0.5).round();
        let bot_cy = (th - bot_h * 0.48).round();
        // Generous upper font clamps (38..46 px) so 5K BareSpectrum legends scale crisply.
        let fs_top = (top_h * 0.35).clamp(6.5, 42.0);
        let fs_bot = (bot_h * 0.36).clamp(6.0, 38.0);
        let mut c = DeckSilkscreenCanvas::new(&mut self.ink_cpu, iw as usize, ih as usize, shared_sans_bold());

        // Top ribbon headers.
        c.draw_text(
            "9-BAND GRAPHIC SPECTRUM ANALYZER",
            g.z1_rect[0],
            top_cy,
            fs_top * 0.82,
            0.09,
            SilkAlign::Left,
            Some(g.z1_rect[2] * 0.78),
        );
        let spk = match (self.speakers_a, self.speakers_b) {
            (true, true) => "SPK A+B",
            (true, false) => "SPK A",
            (false, true) => "SPK B",
            (false, false) => "SPK OFF",
        };
        c.draw_text(
            spk,
            g.z1_rect[0] + g.z1_rect[2],
            top_cy,
            fs_top * 0.74,
            0.06,
            SilkAlign::Right,
            Some(g.z1_rect[2] * 0.22),
        );

        let src_hdr = if self.input_idx == 6 {
            "QUARTZ LOCK  \u{00b7}  STEREO"
        } else {
            STR_D1011S_INPUT_SHORT[self.input_idx.min(7) as usize]
        };
        c.draw_text(
            src_hdr,
            g.z2_rect[0],
            top_cy,
            fs_top * 0.80,
            0.08,
            SilkAlign::Left,
            Some(g.z2_rect[2] * 0.60),
        );

        let vol_db = d1011s_gain_norm_to_db(self.volume_norm, self.muted);
        let vol_hdr = if self.muted {
            "MUTING -20dB".to_string()
        } else {
            format!("VOL {:+.0} dB", vol_db)
        };
        c.draw_text(
            &vol_hdr,
            g.z2_rect[0] + g.z2_rect[2],
            top_cy,
            fs_top * 0.82,
            0.07,
            SilkAlign::Right,
            Some(g.z2_rect[2] * 0.38),
        );

        // Speaker topology box letters [L, C, R, S] positioned cleanly above lower meter bars.
        const SPK_GLYPHS: [&str; 4] = ["L", "C", "R", "S"];
        for (i, sb) in g.spk_boxes.iter().enumerate() {
            let (bw, bh) = ((sb[2] - sb[0]).max(8.0), (sb[3] - sb[1]).max(8.0));
            let fs_spk = (bh * 0.34).clamp(5.5, 42.0);
            c.draw_text(
                SPK_GLYPHS[i],
                (sb[0] + sb[2]) * 0.5,
                sb[1] + bh * 0.34,
                fs_spk,
                0.04,
                SilkAlign::Center,
                Some((bw - 4.0).max(8.0)),
            );
        }

        // Zone 2 telemetry line (Quartz tuner or WASAPI/GSMTC stream readout).
        let sr = if self.stream_sr_hz >= 8_000 { self.stream_sr_hz } else { 48_000 };
        let bits = if self.stream_bits > 0 && !self.stream_is_float && self.stream_bits <= 24 {
            self.stream_bits
        } else {
            24
        };
        let n_t = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        let np_opt = std::str::from_utf8(&self.now_playing_utf8[..n_t])
            .ok()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let tele_txt = if self.input_idx == 6 {
            let band = if self.tuner_is_am {
                format!("AM {} kHz", self.tuner_freq_khz)
            } else {
                format!("FM {:.1} MHz", self.tuner_freq_khz as f64 / 1000.0)
            };
            format!("{band} \u{00b7} CH {:02}", self.tuner_preset_idx + 1)
        } else if let Some(s) = np_opt {
            format!("{:.1}k {bits}B \u{00b7} {}", sr as f64 / 1000.0, s.chars().take(15).collect::<String>())
        } else {
            format!("WASAPI {:.1}kHz {bits}B \u{00b7} DLY {}ms", sr as f64 / 1000.0, self.delay_ms)
        };
        let fs_tele = (g.z2_rect[3] * 0.088).clamp(6.0, 40.0);
        c.draw_text(
            &tele_txt,
            g.z2_digit_rect[0] + g.z2_digit_rect[2] * 0.5,
            g.z2_tele_cy,
            fs_tele,
            0.06,
            SilkAlign::Center,
            Some((g.z2_digit_rect[2] - 4.0).max(24.0)),
        );

        // Stencil badges: [0]=DOLBY SURROUND PRO LOGIC, [1]=DBFB.
        let dbfb_lbl = match self.dbfb_mode {
            1 => "DBFB LOW",
            2 => "DBFB HIGH",
            _ => "DBFB",
        };
        let stencil_labels = ["DOLBY SURROUND PRO LOGIC", dbfb_lbl];
        for (i, sb) in g.stencil_boxes.iter().enumerate() {
            let (sw, sh) = ((sb[2] - sb[0]).max(8.0), (sb[3] - sb[1]).max(8.0));
            let fs_st = (sh * 0.44).clamp(5.5, 46.0);
            c.draw_text(
                stencil_labels[i],
                (sb[0] + sb[2]) * 0.5,
                (sb[1] + sb[3]) * 0.5 + 0.5,
                fs_st,
                0.05,
                SilkAlign::Center,
                Some((sw - 4.0).max(8.0)),
            );
        }

        // Bottom ribbon: exact 9 ISO frequency labels + Pro-Logic mode / tone summary.
        let bw = g.z1_rect[2] / STR_D1011S_NUM_BANDS as f32;
        for (i, lbl) in STR_D1011S_BAND_LABELS.iter().enumerate() {
            c.draw_text(
                lbl,
                g.z1_rect[0] + (i as f32 + 0.5) * bw,
                bot_cy,
                fs_bot * 0.88,
                0.04,
                SilkAlign::Center,
                Some((bw - 2.0).max(10.0)),
            );
        }
        let z2_bot = format!(
            "{}  \u{00b7}  B{:+.0} T{:+.0}  \u{00b7}  R{:+}dB",
            STR_D1011S_PRO_LOGIC_SHORT[self.pro_logic_mode.min(6) as usize],
            self.bass_db,
            self.treble_db,
            self.rear_level_db
        );
        c.draw_text(
            &z2_bot,
            g.z2_rect[0] + g.z2_rect[2] * 0.5,
            bot_cy,
            fs_bot * 0.78,
            0.05,
            SilkAlign::Center,
            Some((g.z2_rect[2] - 6.0).max(20.0)),
        );

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (iw, ih) = (g.total_w.max(1), g.total_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.ink_w != iw || self.ink_h != ih {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_str_d1011s_ink_r8", iw, ih);
            self.ink_tex = t;
            self.ink_view = v;
            self.ink_w = iw;
            self.ink_h = ih;
            self.ink_bytes = b;
        }
        self.rasterize_ink_cpu();
        self.ink_bytes as i64 - old_b
    }

    fn pack_9(v: &[f32; STR_D1011S_NUM_BANDS]) -> [[f32; 4]; 3] {
        [
            [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
            [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
            [fin0(v[8]), 0.0, 0.0, 0.0],
        ]
    }
}

impl DisplayController for VfdStrD1011SController {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdStrD1011SUniform>() as u64
    }

    fn set_master_volume_norm(&mut self, norm: f32) {
        if !self.panel_synced {
            self.volume_norm = fin0(norm).clamp(0.0, 1.0);
        }
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("d1011s_pro_logic", PresetParamValue::Choice(i)) => {
                    self.pro_logic_mode = (i as u8).min(6);
                }
                ("d1011s_dbfb_level", PresetParamValue::Float(v)) => {
                    self.dbfb_level = fin0(v).clamp(0.0, 1.0);
                }
                ("d1011s_vfd_dimmer", PresetParamValue::Float(v)) => {
                    self.vfd_dimmer = fin0(v).clamp(0.25, 1.0);
                }
                _ => {}
            }
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("d1011s_pro_logic".into(), self.pro_logic_mode as f32),
            ("d1011s_dbfb_level".into(), self.dbfb_level),
            ("d1011s_vfd_dimmer".into(), self.vfd_dimmer),
        ]
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        if !self.panel_synced {
            self.dbfb_mode = if state.dbfb_enabled {
                if state.dbfb_gain_db > 6.0 { 2 } else { 1 }
            } else {
                0
            };
            self.dbfb_level = (fin0(state.dbfb_gain_db) / 12.0).clamp(0.35, 1.0);
            if state.soundfield.venue != SoundfieldVenue::Bypass {
                self.pro_logic_mode = match state.soundfield.venue {
                    SoundfieldVenue::Hall1 | SoundfieldVenue::OperaHouse => 5,
                    SoundfieldVenue::Stadium => 6,
                    SoundfieldVenue::JazzClub => 2,
                    _ => 1,
                };
            }
        }
    }

    fn sync_str_d1011s_panel(
        &mut self,
        input_idx: u8,
        pro_logic_mode: u8,
        dbfb_mode: u8,
        dbfb_level: f32,
        vfd_dimmer: f32,
        muted: bool,
        volume_norm: f32,
        speakers_a: bool,
        speakers_b: bool,
        bass_db: f32,
        treble_db: f32,
        delay_ms: u8,
        rear_level_db: i8,
        test_tone: bool,
        tuner_is_am: bool,
        tuner_preset_idx: u8,
        tuner_freq_khz: u32,
        memory_armed: bool,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.input_idx = input_idx.min(7);
        self.pro_logic_mode = pro_logic_mode.min(6);
        self.dbfb_mode = dbfb_mode.min(2);
        self.dbfb_level = fin0(dbfb_level).clamp(0.0, 1.0);
        self.vfd_dimmer = fin0(vfd_dimmer).clamp(0.25, 1.0);
        self.muted = muted;
        self.volume_norm = fin0(volume_norm).clamp(0.0, 1.0);
        self.speakers_a = speakers_a;
        self.speakers_b = speakers_b;
        self.bass_db = fin0(bass_db).clamp(-10.0, 10.0);
        self.treble_db = fin0(treble_db).clamp(-10.0, 10.0);
        self.delay_ms = delay_ms.clamp(15, 30);
        self.rear_level_db = rear_level_db.clamp(-10, 10);
        self.test_tone = test_tone;
        self.tuner_is_am = tuner_is_am;
        self.tuner_preset_idx = tuner_preset_idx.min(9);
        self.tuner_freq_khz = tuner_freq_khz;
        self.memory_armed = memory_armed;
        if self.is_bare != is_bare_viewport {
            self.is_bare = is_bare_viewport;
            self.ink_key = None;
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.06, 0.16, 0.56],
            color_power: [
                0.200,
                0.957,
                0.824,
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
                controller::create_display_target(device, "sonora_vfd_str_d1011s_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = VfdStrD1011SGeometry::compute(self.out_w, self.out_h, self.is_bare);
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
        let spk_mask = d1011s_pro_logic_spk_mask(self.pro_logic_mode);
        let mut shelf = [0.0_f32; STR_D1011S_NUM_BANDS];
        for (i, &hz) in STR_D1011S_BANDS_9_HZ.iter().enumerate() {
            shelf[i] = (d1011s_eval_shelf_db(
                hz,
                self.bass_db,
                self.treble_db,
                self.dbfb_mode,
                self.dbfb_level,
            ) / 12.0)
                .clamp(-1.0, 1.0);
        }
        let (da, db, dots) = pack_zone2_digits(
            self.input_idx,
            self.tuner_is_am,
            self.tuner_freq_khz,
            self.stream_sr_hz,
            self.muted,
            self.test_tone,
        );
        let u = VfdStrD1011SUniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.top_strip_h as f32, g.bot_strip_h as f32],
            z1_rect: g.z1_rect,
            z2_rect: g.z2_rect,
            z2_digit_rect: g.z2_digit_rect,
            optics: [self.vfd_dimmer, self.dbfb_level, self.audio.silent_gate, self.audio.punch],
            panel_a: [
                self.input_idx as f32,
                self.pro_logic_mode as f32,
                self.dbfb_mode as f32,
                f32::from(self.muted),
            ],
            panel_b: [
                self.volume_norm.clamp(0.0, 1.0),
                self.bass_db,
                self.treble_db,
                f32::from(self.test_tone),
            ],
            tuner_info: [
                f32::from(self.tuner_is_am),
                self.tuner_preset_idx as f32,
                dots as f32,
                f32::from(self.memory_armed),
            ],
            spk_flags: [
                f32::from(spk_mask[0]),
                f32::from(spk_mask[1]),
                f32::from(spk_mask[2]),
                f32::from(spk_mask[3]),
            ],
            spk_levels: self.audio.spk_levels,
            digits_a: da,
            digits_b: db,
            spk_boxes: g.spk_boxes,
            stencil_boxes: g.stencil_boxes,
            levels_9: Self::pack_9(&self.audio.levels),
            peaks_9: Self::pack_9(&self.audio.peaks),
            shelf_9: Self::pack_9(&shelf),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_str_d1011s_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}
