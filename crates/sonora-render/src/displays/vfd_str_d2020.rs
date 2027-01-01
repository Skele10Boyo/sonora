use sonora_core::{fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
pub use crate::displays::vfd_str_d2020_dsp::{
    d2020_volume_norm_to_db, eval_dbfb_boost_db, StrD2020AudioState, VfdStrD2020Geometry,
    VfdStrD2020Uniform, STR_D2020_AM_PRESETS_KHZ, STR_D2020_BANDS_11_HZ, STR_D2020_BAND_SHORT,
    STR_D2020_DIMMER_GAINS, STR_D2020_FM_PRESETS_MHZ, STR_D2020_INPUT_LABELS,
    STR_D2020_MODE_LABELS, STR_D2020_NUM_BANDS, STR_D2020_NUM_SEGS, STR_D2020_SURR_LABELS,
    STR_D2020_TONE_LABELS,
};
use crate::displays::vfd_str_d2020_dsp::{eval_host_eq_db, fnv1a_stream};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
struct InkCacheKey {
    out_w: u32,
    out_h: u32,
    is_bare: bool,
    vfd_mode: u8,
    input_idx: u8,
    tuner_is_am: bool,
    tuner_preset_idx: u8,
    tuner_freq_khz: u32,
    dbfb_on: bool,
    peq_on: bool,
    surr_mode: u8,
    muted: bool,
    vol_db_tenths: i32,
    stream_hash: u64,
}

fn create_r8_tex(
    device: &wgpu::Device,
    label: &str,
    w: u32,
    h: u32,
) -> (wgpu::Texture, wgpu::TextureView, u64) {
    let (tw, th) = (w.max(1), h.max(1));
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: tw,
            height: th,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::R8Unorm,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    (tex, view, (tw as u64) * (th as u64))
}

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdStrD2020`.
pub struct VfdStrD2020Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdStrD2020Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_str_d2020_bgl"),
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
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let full_src = format!("{GROUP0_WGSL_HEADER}\n{}", include_str!("../shaders/vfd_str_d2020.wgsl"));
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_str_d2020_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!("[WGSL vfd_str_d2020] {:?} at {:?}: {}", m.message_type, m.location, m.message);
            }
            panic!("WGSL validation failed for vfd_str_d2020: {err}");
        }
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_vfd_str_d2020_pipeline"),
            layout: Some(&layout),
            module: &shader,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdStrD2020Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VfdStrD2020
    }
    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VfdStrD2020Controller::new(device, self.bgl.clone(), self.pipeline.clone()))
    }
}

/// Active-only 3-Plane Dual-Zone VFD Controller for `hw-str-d2020` (`Sony STR-D2020`).
pub struct VfdStrD2020Controller {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    uniform_buf: wgpu::Buffer,
    _tex: wgpu::Texture,
    view: wgpu::TextureView,
    bg: wgpu::BindGroup,
    out_w: u32,
    out_h: u32,
    out_bytes: u64,
    ink_tex: wgpu::Texture,
    ink_view: wgpu::TextureView,
    ink_w: u32,
    ink_h: u32,
    ink_cpu: Vec<u8>,
    ink_bytes: u64,
    ink_key: Option<InkCacheKey>,
    ink_dirty: bool,
    geom: VfdStrD2020Geometry,
    pub audio: StrD2020AudioState,
    vfd_mode: u8,
    input_idx: u8,
    tuner_is_am: bool,
    tuner_preset_idx: u8,
    tuner_freq_khz: u32,
    dbfb_on: bool,
    dbfb_contour_db: f32,
    peq_on: bool,
    tone_gains_db: [f32; 3],
    surr_mode: u8,
    speakers_a: bool,
    speakers_b: bool,
    dimmer_gain: f32,
    phosphor_gain: f32,
    muted: bool,
    volume_norm: f32,
    is_bare: bool,
    host_eq_16: [f32; 16],
    host_eq_active: bool,
    stream_sr_hz: u32,
    stream_bits: u8,
    stream_is_float: bool,
    now_playing_utf8: [u8; 64],
    now_playing_len: u8,
}

impl VfdStrD2020Controller {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_str_d2020_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(out_v) },
                wgpu::BindGroupEntry { binding: 1, resource: ubo.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(ink_v) },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (640, 260);
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_vfd_str_d2020_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_str_d2020_uniform"),
            size: std::mem::size_of::<VfdStrD2020Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = VfdStrD2020Geometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) = create_r8_tex(
            device,
            "sonora_vfd_str_d2020_ink_r8",
            geom.total_w,
            geom.top_strip_h + geom.bot_strip_h,
        );
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &ink_view);
        Self {
            bgl,
            pipeline,
            uniform_buf,
            _tex: tex,
            view,
            bg,
            out_w: init_w,
            out_h: init_h,
            out_bytes,
            ink_tex,
            ink_view,
            ink_w: geom.total_w,
            ink_h: geom.top_strip_h + geom.bot_strip_h,
            ink_cpu: Vec::new(),
            ink_bytes,
            ink_key: None,
            ink_dirty: false,
            geom,
            audio: StrD2020AudioState::default(),
            vfd_mode: 0,
            input_idx: 0,
            tuner_is_am: false,
            tuner_preset_idx: 2,
            tuner_freq_khz: 98_700,
            dbfb_on: false,
            dbfb_contour_db: 6.0,
            peq_on: true,
            tone_gains_db: [0.0; 3],
            surr_mode: 0,
            speakers_a: true,
            speakers_b: false,
            dimmer_gain: 1.0,
            phosphor_gain: 1.0,
            muted: false,
            volume_norm: 0.76,
            is_bare: false,
            host_eq_16: [0.0; 16],
            host_eq_active: false,
            stream_sr_hz: 48_000,
            stream_bits: 24,
            stream_is_float: false,
            now_playing_utf8: [0; 64],
            now_playing_len: 0,
        }
    }

    fn current_ink_key(&self) -> InkCacheKey {
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        InkCacheKey {
            out_w: self.out_w,
            out_h: self.out_h,
            is_bare: self.is_bare,
            vfd_mode: self.vfd_mode,
            input_idx: self.input_idx,
            tuner_is_am: self.tuner_is_am,
            tuner_preset_idx: self.tuner_preset_idx,
            tuner_freq_khz: self.tuner_freq_khz,
            dbfb_on: self.dbfb_on,
            peq_on: self.peq_on,
            surr_mode: self.surr_mode,
            muted: self.muted,
            vol_db_tenths: (d2020_volume_norm_to_db(self.volume_norm) * 10.0).round() as i32,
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
        if iw != g.total_w || ih != g.top_strip_h + g.bot_strip_h {
            return;
        }
        self.ink_cpu.resize((iw * ih) as usize, 0);
        self.ink_cpu.fill(0);
        let mut c = DeckSilkscreenCanvas::new(&mut self.ink_cpu, iw as usize, ih as usize, shared_sans_bold());
        let (wf, top_h, bot_h) = (g.total_w as f32, g.top_strip_h as f32, g.bot_strip_h as f32);
        let (top_cy, bot_cy) = ((top_h * 0.48).round(), top_h + (bot_h * 0.50).round());
        let (fs_top, fs_bot) = ((top_h * 0.34).clamp(6.8, 25.0), (bot_h * 0.36).clamp(6.4, 20.0));
        let pad_x = g.m0_left_rect[0];

        if self.input_idx == 3 {
            let freq_txt = if self.tuner_is_am {
                format!("[AM  {} kHz  \u{00b7}  QUARTZ LOCK  \u{00b7}  CH {:02}]", self.tuner_freq_khz, self.tuner_preset_idx + 1)
            } else {
                format!("[FM STEREO  {:.2} MHz  \u{00b7}  QUARTZ LOCK  \u{00b7}  CH {:02}]", self.tuner_freq_khz as f64 / 1000.0, self.tuner_preset_idx + 1)
            };
            c.draw_text(&freq_txt, pad_x, top_cy, fs_top * 0.90, 0.12, SilkAlign::Left, Some(wf * 0.60));
        } else {
            let sr = if self.stream_sr_hz >= 8_000 { self.stream_sr_hz } else { 48_000 };
            let bits = if self.stream_bits > 0 && !self.stream_is_float && self.stream_bits <= 24 { self.stream_bits } else { 24 };
            let in_lbl = STR_D2020_INPUT_LABELS[self.input_idx.min(6) as usize];
            let left_badge = format!("[{in_lbl} \u{00b7} {:.1}kHz {bits}BIT PULSE D/A]", sr as f64 / 1000.0);
            c.draw_text(&left_badge, pad_x, top_cy, fs_top * 0.84, 0.10, SilkAlign::Left, Some(wf * 0.39));
            let n_t = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
            let surr_lbl = STR_D2020_SURR_LABELS[self.surr_mode.min(4) as usize];
            let mid_base = format!("{} [{surr_lbl}]", if self.peq_on { "[PEQ]" } else { "PEQ" });
            let mid_txt = std::str::from_utf8(&self.now_playing_utf8[..n_t]).ok().map(str::trim)
                .filter(|s| !s.is_empty())
                .map(|s| format!("{mid_base} \u{00b7} {}", s.chars().take(18).collect::<String>()))
                .unwrap_or(mid_base);
            c.draw_text(&mid_txt, wf * 0.578, top_cy, fs_top * 0.78, 0.08, SilkAlign::Center, Some(wf * 0.25));
        }

        let dbfb_cx = (g.dbfb_badge_x01[0] + g.dbfb_badge_x01[1]) * 0.5;
        c.draw_text("[DBFB]", dbfb_cx, top_cy, fs_top * 0.82, 0.10, SilkAlign::Center, Some(g.dbfb_badge_x01[1] - g.dbfb_badge_x01[0]));
        let vol_txt = if self.muted { "[MUTING]".to_string() } else { format!("{:.1} dB", d2020_volume_norm_to_db(self.volume_norm)) };
        c.draw_text(&vol_txt, wf - pad_x, top_cy, fs_top * 0.90, 0.10, SilkAlign::Right, Some(wf * 0.16));

        let draw_bands = |cv: &mut DeckSilkscreenCanvas<'_>, rect: [f32; 4]| {
            let bw = rect[2] / STR_D2020_NUM_BANDS as f32;
            for (i, lbl) in STR_D2020_BAND_SHORT.iter().enumerate() {
                cv.draw_text(lbl, rect[0] + (i as f32 + 0.5) * bw, bot_cy, fs_bot * 0.78, 0.03, SilkAlign::Center, Some((bw - 1.5).max(10.0)));
            }
        };
        match self.vfd_mode {
            1 => {
                draw_bands(&mut c, g.m1_rta_rect);
                c.draw_text("L  130W  R", g.m1_lr_rect[0] + g.m1_lr_rect[2] * 0.5, bot_cy, fs_bot * 0.80, 0.08, SilkAlign::Center, Some(g.m1_lr_rect[2]));
            }
            2 => {
                c.draw_text("15ms \u{00b7} REAR DELAY \u{00b7} 30ms", g.m2_stage_rect[0] + g.m2_stage_rect[2] * 0.5, bot_cy, fs_bot * 0.80, 0.08, SilkAlign::Center, Some(g.m2_stage_rect[2]));
                draw_bands(&mut c, g.m2_rta_rect);
            }
            _ => {
                for (u, lbl) in [(0.035, "20"), (0.233, "100"), (0.566, "1k"), (0.880, "10k"), (0.970, "20k")] {
                    c.draw_text(lbl, g.m0_left_rect[0] + g.m0_left_rect[2] * u, bot_cy, fs_bot * 0.80, 0.05, SilkAlign::Center, None);
                }
                draw_bands(&mut c, g.m0_right_rect);
            }
        }
        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (iw, ih) = (g.total_w.max(1), (g.top_strip_h + g.bot_strip_h).max(1));
        let old_b = self.ink_bytes as i64;
        if self.ink_w != iw || self.ink_h != ih {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_str_d2020_ink_r8", iw, ih);
            self.ink_tex = t;
            self.ink_view = v;
            self.ink_w = iw;
            self.ink_h = ih;
            self.ink_bytes = b;
        }
        self.rasterize_ink_cpu();
        self.ink_bytes as i64 - old_b
    }

    fn pack_11(v: &[f32; STR_D2020_NUM_BANDS]) -> [[f32; 4]; 3] {
        [
            [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
            [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
            [fin0(v[8]), fin0(v[9]), fin0(v[10]), 0.0],
        ]
    }
}

impl DisplayController for VfdStrD2020Controller {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }
    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdStrD2020Uniform>() as u64
    }
    fn set_master_volume_norm(&mut self, norm: f32) {
        self.volume_norm = fin0(norm).clamp(0.0, 1.0);
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("d2020_phosphor_gain", PresetParamValue::Float(v)) => {
                    self.phosphor_gain = fin0(v).clamp(0.45, 1.65);
                }
                ("d2020_dbfb_contour", PresetParamValue::Float(v)) => {
                    self.dbfb_contour_db = fin0(v).clamp(0.0, 12.0);
                }
                ("d2020_dimmer", PresetParamValue::Choice(i)) => {
                    self.dimmer_gain = STR_D2020_DIMMER_GAINS[i.min(2)];
                }
                _ => {}
            }
        }
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("d2020_phosphor_gain".into(), self.phosphor_gain),
            ("d2020_dbfb_contour".into(), self.dbfb_contour_db),
            ("d2020_dimmer".into(), self.dimmer_gain),
        ]
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        let any_eq = state.parametric_eq_l.iter().any(|b| b.gain_db.abs() > 0.05)
            || state.graphic_eq_db.iter().any(|&g| g.abs() > 0.05);
        self.host_eq_active = !state.dsp_bypass && any_eq;
        for i in 0..16 {
            let hz = 20.0 * 1000.0_f32.powf(i as f32 / 15.0);
            self.host_eq_16[i] = eval_host_eq_db(state, hz);
        }
    }

    fn sync_str_d2020_panel(
        &mut self, vfd_mode: u8, input_idx: u8, tuner_is_am: bool, tuner_preset_idx: u8,
        tuner_freq_khz: u32, dbfb_on: bool, dbfb_contour_db: f32, peq_on: bool,
        tone_gains_db: [f32; 3], surr_mode: u8, speakers_a: bool, speakers_b: bool,
        dimmer_gain: f32, phosphor_gain: f32, muted: bool, volume_norm: f32, is_bare_viewport: bool,
    ) {
        self.vfd_mode = vfd_mode.min(2);
        self.input_idx = input_idx.min(6);
        self.tuner_is_am = tuner_is_am;
        self.tuner_preset_idx = tuner_preset_idx.min(9);
        self.tuner_freq_khz = tuner_freq_khz;
        self.dbfb_on = dbfb_on;
        self.dbfb_contour_db = fin0(dbfb_contour_db).clamp(0.0, 12.0);
        self.peq_on = peq_on;
        self.tone_gains_db = tone_gains_db.map(|v| fin0(v).clamp(-12.0, 12.0));
        self.surr_mode = surr_mode.min(4);
        self.speakers_a = speakers_a;
        self.speakers_b = speakers_b;
        self.dimmer_gain = fin0(dimmer_gain).clamp(0.25, 1.25);
        self.phosphor_gain = fin0(phosphor_gain).clamp(0.45, 1.65);
        self.muted = muted;
        self.volume_norm = fin0(volume_norm).clamp(0.0, 1.0);
        self.is_bare = is_bare_viewport;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.16, 0.54],
            color_power: [
                0.306,
                0.949,
                0.894,
                (0.04 + 0.56 * self.audio.bounce_energy.clamp(0.0, 1.0)) * self.dimmer_gain,
            ],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let tw = width.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = height.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let ng = VfdStrD2020Geometry::compute(tw, th, self.is_bare);
        if self.out_w == tw && self.out_h == th && self.geom == ng {
            return 0;
        }
        let mut delta = 0i64;
        if self.out_w != tw || self.out_h != th {
            let old_b = self.out_bytes as i64;
            let (tex, view, bytes) =
                controller::create_display_target(device, "sonora_vfd_str_d2020_out", tw, th);
            self._tex = tex;
            self.view = view;
            self.out_w = tw;
            self.out_h = th;
            self.out_bytes = bytes;
            delta += bytes as i64 - old_b;
        }
        self.geom = ng;
        delta += self.rebuild_ink(device);
        self.bg = Self::make_bg(device, &self.bgl, &self.view, &self.uniform_buf, &self.ink_view);
        delta
    }

    fn dispatch_compute(
        &mut self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources, _scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot, dt_sec: f32,
    ) {
        self.stream_sr_hz = snap.stream_sample_rate_hz;
        self.stream_bits = snap.stream_bits_per_sample;
        self.stream_is_float = snap.stream_is_float;
        self.now_playing_utf8 = snap.now_playing_utf8;
        self.now_playing_len = snap.now_playing_len;
        if self.ink_key != Some(self.current_ink_key()) {
            self.rasterize_ink_cpu();
        }
        if self.ink_dirty {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo { texture: &self.ink_tex, mip_level: 0, origin: wgpu::Origin3d::ZERO, aspect: wgpu::TextureAspect::All },
                &self.ink_cpu,
                wgpu::TexelCopyBufferLayout { offset: 0, bytes_per_row: Some(self.ink_w), rows_per_image: Some(self.ink_h) },
                wgpu::Extent3d { width: self.ink_w, height: self.ink_h, depth_or_array_layers: 1 },
            );
            self.ink_dirty = false;
        }
        self.audio.step_audio(snap, dt_sec);
        let g = self.geom;
        let (left_rect, right_rect) = match self.vfd_mode {
            1 => (g.m1_rta_rect, g.m1_lr_rect),
            2 => (g.m2_stage_rect, g.m2_rta_rect),
            _ => (g.m0_left_rect, g.m0_right_rect),
        };
        let local_flat = self.tone_gains_db.iter().all(|&v| v.abs() < 0.05) && !self.dbfb_on;
        let mirror_host = self.is_bare && local_flat && self.host_eq_active && self.peq_on;
        let mut h_eq = [[0.0_f32; 4]; 4];
        for i in 0..4 {
            h_eq[i] = [self.host_eq_16[i * 4], self.host_eq_16[i * 4 + 1], self.host_eq_16[i * 4 + 2], self.host_eq_16[i * 4 + 3]];
        }
        let u = VfdStrD2020Uniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.top_strip_h as f32, g.bot_strip_h as f32],
            left_rect,
            right_rect,
            optics: [self.dimmer_gain, self.phosphor_gain, self.audio.silent_gate, self.audio.punch],
            state_a: [self.vfd_mode as f32, f32::from(self.dbfb_on), f32::from(self.peq_on), self.surr_mode as f32],
            state_b: [self.input_idx as f32, f32::from(self.muted), self.dbfb_contour_db, f32::from(mirror_host)],
            badge_info: [g.dbfb_badge_x01[0], g.dbfb_badge_x01[1], f32::from(self.speakers_a), f32::from(self.speakers_b)],
            audio_a: [self.audio.lr_levels[0], self.audio.lr_levels[1], self.audio.lr_peaks[0], self.audio.lr_peaks[1]],
            tone_gains: [self.tone_gains_db[0], self.tone_gains_db[1], self.tone_gains_db[2], self.audio.wave_phase],
            levels_11: Self::pack_11(&self.audio.levels_11),
            peaks_11: Self::pack_11(&self.audio.peaks_11),
            host_eq_16: h_eq,
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor { label: Some("sonora_vfd_str_d2020_pass"), timestamp_writes: None });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn str_d2020_vfd_5k_vram_dbfb_and_silence_zero_stop() {
        assert_eq!(std::mem::size_of::<VfdStrD2020Uniform>() % 16, 0);
        assert!(eval_dbfb_boost_db(55.0, true, 6.0) > 5.9);
        assert_eq!(eval_dbfb_boost_db(55.0, false, 6.0), 0.0);
        assert!((d2020_volume_norm_to_db(0.76) + 18.0).abs() < 1e-4);

        let g5k = VfdStrD2020Geometry::compute(5120, 1440, true);
        let total = (5120u64 * 1440 * 8)
            + (g5k.total_w as u64 * (g5k.top_strip_h + g5k.bot_strip_h) as u64)
            + std::mem::size_of::<VfdStrD2020Uniform>() as u64;
        assert!(total <= crate::quality::MAX_PRESET_VRAM_BYTES, "5K Bare VRAM {total} > 64 MiB");

        let mut st = StrD2020AudioState::default();
        let mut hot = AudioFrameSnapshot::default();
        for b in 0..31 {
            hot.iso31_mid[b] = 0.65;
            hot.iso31_l[b] = 0.72;
            hot.iso31_r[b] = 0.58;
        }
        for _ in 0..20 {
            st.step_audio(&hot, 1.0 / 60.0);
        }
        assert!(st.silent_gate > 0.5 && st.lr_levels[0] > 0.3 && st.levels_11[4] > 0.2);

        let silent = AudioFrameSnapshot::default();
        for _ in 0..90 {
            st.step_audio(&silent, 1.0 / 60.0);
        }
        assert_eq!(st.silent_gate, 0.0);
        assert_eq!(st.levels_11, [0.0; STR_D2020_NUM_BANDS]);
        assert_eq!(st.peaks_11, [0.0; STR_D2020_NUM_BANDS]);
        assert_eq!(st.lr_levels, [0.0; 2]);
        assert_eq!(st.lr_peaks, [0.0; 2]);
        assert_eq!(st.refl_energy, 0.0);
    }
}
