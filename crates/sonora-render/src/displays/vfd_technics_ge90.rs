use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, HardwareDisplayKind, PresetParamValue, NOW_PLAYING_CAP,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "vfd_technics_ge90_dsp.rs"]
mod dsp;

pub use self::dsp::{
    Ge90AudioState, VfdTechnicsGe90Geometry, VfdTechnicsGe90Uniform, GE90_BANDS_24_HZ,
    GE90_BAND_LABELS, GE90_DIMMER_GAINS, GE90_DSP_PILLS, GE90_EQ_PILLS, GE90_FIXED_EQ_PEQ_DB,
    GE90_NUM_BANDS, GE90_NUM_SEGS,
};
use self::dsp::{create_r8_tex, eval_host_peq_3, fnv1a_stream, InkCacheKey};

/// Modular `DisplayProvider` for `HardwareDisplayKind::VfdTechnicsGe90`.
pub struct VfdTechnicsGe90Provider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl VfdTechnicsGe90Provider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let tex_ro = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: vis,
            count: None,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: false },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_vfd_ge90_bgl"),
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
                tex_ro(2),
                tex_ro(3),
            ],
        });
        let full_src = format!(
            "{GROUP0_WGSL_HEADER}\n{}",
            include_str!("../shaders/vfd_technics_ge90.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("vfd_technics_ge90_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!("[WGSL vfd_technics_ge90] {:?} at {:?}: {}", m.message_type, m.location, m.message);
            }
            panic!("WGSL validation failed for vfd_technics_ge90: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("vfd_technics_ge90_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for VfdTechnicsGe90Provider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::VfdTechnicsGe90
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(VfdTechnicsGe90Controller::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` physical-pixel 24-band cyan/amber VFD controller for `technics-vfd` (`SH-GE90`).
pub struct VfdTechnicsGe90Controller {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    uniform_buf: wgpu::Buffer,
    _tex: wgpu::Texture,
    view: wgpu::TextureView,
    out_w: u32,
    out_h: u32,
    out_bytes: u64,
    top_bot_tex: wgpu::Texture,
    top_bot_view: wgpu::TextureView,
    top_bot_w: u32,
    top_bot_h: u32,
    top_bot_cpu: Vec<u8>,
    scale_tex: wgpu::Texture,
    scale_view: wgpu::TextureView,
    scale_w: u32,
    scale_h: u32,
    scale_cpu: Vec<u8>,
    ink_bytes: u64,
    ink_dirty: bool,
    ink_key: Option<InkCacheKey>,
    bg: wgpu::BindGroup,
    geom: VfdTechnicsGe90Geometry,
    pill_boxes: [[f32; 4]; 4],
    dsp_mode: u8,
    eq_preset: u8,
    user_slot: i8,
    eq_on: bool,
    spectrum_mode: u8,
    selected_band: u8,
    peq_band_idx: [u8; 3],
    peq_gains_db: [f32; 3],
    dsp_peq_db: [f32; 3],
    dsp_active: bool,
    q_narrow: bool,
    jog_freq_mode: bool,
    dimmer_idx: u8,
    phosphor_gain: f32,
    panel_synced: bool,
    is_bare: bool,
    stream_sr_hz: u32,
    stream_bits: u8,
    stream_is_float: bool,
    now_playing_utf8: [u8; NOW_PLAYING_CAP],
    now_playing_len: u8,
    pub audio: Ge90AudioState,
}

impl VfdTechnicsGe90Controller {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        tb_v: &wgpu::TextureView,
        sc_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_vfd_ge90_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: wgpu::BindingResource::TextureView(out_v) },
                wgpu::BindGroupEntry { binding: 1, resource: ubo.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::TextureView(tb_v) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(sc_v) },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (704, 200);
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_vfd_ge90_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_vfd_ge90_uniform"),
            size: std::mem::size_of::<VfdTechnicsGe90Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let (top_bot_tex, top_bot_view, tb_b) =
            create_r8_tex(device, "sonora_vfd_ge90_top_bot_ink", 1, 1);
        let (scale_tex, scale_view, sc_b) =
            create_r8_tex(device, "sonora_vfd_ge90_scale_ink", 1, 1);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &top_bot_view, &scale_view);
        Self {
            bgl,
            pipeline,
            uniform_buf,
            _tex: tex,
            view,
            out_w: init_w,
            out_h: init_h,
            out_bytes,
            top_bot_tex,
            top_bot_view,
            top_bot_w: 1,
            top_bot_h: 1,
            top_bot_cpu: Vec::new(),
            scale_tex,
            scale_view,
            scale_w: 1,
            scale_h: 1,
            scale_cpu: Vec::new(),
            ink_bytes: tb_b + sc_b,
            ink_dirty: false,
            ink_key: None,
            bg,
            geom: VfdTechnicsGe90Geometry::compute(init_w, init_h, false),
            pill_boxes: [[0.0; 4]; 4],
            dsp_mode: 1,
            eq_preset: 1,
            user_slot: -1,
            eq_on: true,
            spectrum_mode: 0,
            selected_band: 1,
            peq_band_idx: [3, 13, 21],
            peq_gains_db: GE90_FIXED_EQ_PEQ_DB[1],
            dsp_peq_db: [0.0; 3],
            dsp_active: false,
            q_narrow: false,
            jog_freq_mode: false,
            dimmer_idx: 0,
            phosphor_gain: 1.00,
            panel_synced: false,
            is_bare: false,
            stream_sr_hz: 48_000,
            stream_bits: 24,
            stream_is_float: false,
            now_playing_utf8: [0; NOW_PLAYING_CAP],
            now_playing_len: 0,
            audio: Ge90AudioState::default(),
        }
    }

    fn current_ink_key(&self) -> InkCacheKey {
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        InkCacheKey {
            out_w: self.out_w,
            out_h: self.out_h,
            is_bare: self.is_bare,
            dsp_mode: self.dsp_mode,
            eq_preset: self.eq_preset,
            user_slot: self.user_slot,
            eq_on: self.eq_on,
            q_narrow: self.q_narrow,
            jog_freq_mode: self.jog_freq_mode,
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
        let (tb_w, tb_h) = (self.top_bot_w, self.top_bot_h);
        let (sc_w, sc_h) = (self.scale_w, self.scale_h);
        if tb_w != g.total_w.max(1) || tb_h != (g.top_strip_h + g.bot_strip_h).max(1) {
            return;
        }
        self.top_bot_cpu.resize((tb_w * tb_h) as usize, 0);
        self.top_bot_cpu.fill(0);
        self.scale_cpu.resize((sc_w * sc_h) as usize, 0);
        self.scale_cpu.fill(0);

        let font = shared_sans_bold();
        let (top_h_f, bot_h_f) = (g.top_strip_h as f32, g.bot_strip_h as f32);
        let top_cy = ((top_h_f - 4.0) * 0.5).round();
        let bot_cy = top_h_f + (bot_h_f * 0.50).round();
        let fs_top = (top_h_f * 0.34).clamp(7.0, 22.0);
        let fs_bot = (bot_h_f * 0.34).clamp(6.0, 18.0);

        let mut c = DeckSilkscreenCanvas::new(&mut self.top_bot_cpu, tb_w as usize, tb_h as usize, font);
        let dsp_lbl = format!("DSP: {}", GE90_DSP_PILLS[self.dsp_mode.min(6) as usize]);
        let eq_lbl = if !self.eq_on {
            "EQ: FLAT".to_string()
        } else if self.user_slot >= 0 {
            format!("USER {}", self.user_slot + 1)
        } else {
            format!("EQ: {}", GE90_EQ_PILLS[self.eq_preset.min(5) as usize])
        };
        let q_lbl = if self.q_narrow { "Q: NARROW" } else { "Q: WIDE" };
        let jog_lbl = if self.jog_freq_mode { "JOG: FREQ" } else { "JOG: LVL" };

        let x0 = g.scale_x0 as f32;
        let right_end = (g.grid_x0 + g.grid_w) as f32;
        let pad_pill_x = (fs_top * 0.55).round().max(5.0);
        let gap = (fs_top * 0.55).round().max(5.0);
        let py0 = (top_cy - fs_top * 0.88).round().max(2.0);
        let py1 = (top_cy + fs_top * 0.88).round().min(top_h_f - 6.0);

        let mut cur_x = x0;
        let mut draw_pill = |idx: usize, txt: &str, max_frac: f32| {
            let max_w = ((right_end - x0) * max_frac).max(32.0);
            let tw = c.measure_text(txt, fs_top * 0.90, 0.12).min(max_w);
            let bx0 = cur_x.round();
            let bx1 = (bx0 + tw + pad_pill_x * 2.0).round().min(right_end);
            if bx1 > bx0 + 8.0 {
                c.draw_text(txt, (bx0 + bx1) * 0.5, top_cy, fs_top * 0.90, 0.12, SilkAlign::Center, Some((bx1 - bx0 - 4.0).max(8.0)));
            }
            self.pill_boxes[idx] = [bx0, py0, bx1, py1];
            cur_x = bx1 + gap;
        };
        draw_pill(0, &dsp_lbl, 0.24);
        draw_pill(1, &eq_lbl, 0.20);
        draw_pill(2, q_lbl, 0.17);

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
        let stream_txt = match np_opt {
            Some(s) => format!(
                "{jog_lbl} \u{00b7} {:.1}kHz {bits}B \u{00b7} {}",
                sr as f64 / 1000.0,
                s.chars().take(16).collect::<String>()
            ),
            None => format!("{jog_lbl} \u{00b7} WASAPI {:.1}kHz {bits}BIT", sr as f64 / 1000.0),
        };
        let avail_r = (right_end - cur_x - 4.0).max(20.0);
        if avail_r > 48.0 {
            let sw = c.measure_text(&stream_txt, fs_top * 0.80, 0.10).min(avail_r);
            c.draw_text(&stream_txt, right_end, top_cy, fs_top * 0.80, 0.10, SilkAlign::Right, Some(avail_r));
            self.pill_boxes[3] = [(right_end - sw - 2.0).max(cur_x), py0, right_end, py1];
        } else {
            self.pill_boxes[3] = [right_end, py0, right_end, py1];
        }

        let band_w = g.grid_w as f32 / GE90_NUM_BANDS as f32;
        let stride = if band_w < 22.0 { 3 } else if band_w < 34.0 { 2 } else { 1 };
        let max_lw = (band_w * stride as f32 - 3.0).max(12.0);
        for (i, lbl) in GE90_BAND_LABELS.iter().enumerate() {
            if i % stride == 0 || i == GE90_NUM_BANDS - 1 {
                c.draw_text(
                    lbl,
                    g.grid_x0 as f32 + (i as f32 + 0.5) * band_w,
                    bot_cy,
                    fs_bot,
                    0.06,
                    SilkAlign::Center,
                    Some(max_lw),
                );
            }
        }
        c.draw_text(
            "Hz",
            g.scale_x0 as f32 + g.scale_w as f32 * 0.5,
            bot_cy,
            (fs_bot * 0.90).max(6.0),
            0.08,
            SilkAlign::Center,
            Some((g.scale_w as f32 - 4.0).max(10.0)),
        );

        let mut sc = DeckSilkscreenCanvas::new(&mut self.scale_cpu, sc_w as usize, sc_h as usize, font);
        let gh_f = g.grid_h as f32;
        let fs_db = (gh_f / 14.0).clamp(6.5, 19.0).min(g.scale_w as f32 * 0.36);
        let (max_sc_w, rx_sc) = ((g.scale_w as f32 - 6.0).max(12.0), g.scale_w as f32 - 4.0);
        for (frac, lbl) in [(0.08, "+12"), (0.29, "+6"), (0.50, "0"), (0.71, "-6"), (0.92, "-12")] {
            sc.draw_text(lbl, rx_sc, (gh_f * frac).clamp(fs_db * 0.55, gh_f - fs_db * 0.55), fs_db, 0.06, SilkAlign::Right, Some(max_sc_w));
        }

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (tb_w, tb_h) = (g.total_w.max(1), (g.top_strip_h + g.bot_strip_h).max(1));
        let (sc_w, sc_h) = (g.scale_w.max(1), g.grid_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.top_bot_w != tb_w || self.top_bot_h != tb_h {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_ge90_top_bot_ink", tb_w, tb_h);
            self.top_bot_tex = t;
            self.top_bot_view = v;
            self.top_bot_w = tb_w;
            self.top_bot_h = tb_h;
            self.ink_bytes = b + (self.scale_w as u64) * (self.scale_h as u64);
        }
        if self.scale_w != sc_w || self.scale_h != sc_h {
            let (t, v, b) = create_r8_tex(device, "sonora_vfd_ge90_scale_ink", sc_w, sc_h);
            self.scale_tex = t;
            self.scale_view = v;
            self.scale_w = sc_w;
            self.scale_h = sc_h;
            self.ink_bytes = (self.top_bot_w as u64) * (self.top_bot_h as u64) + b;
        }
        self.rasterize_ink_cpu();
        self.ink_bytes as i64 - old_b
    }

    fn pack24(v: &[f32; GE90_NUM_BANDS]) -> [[f32; 4]; 6] {
        let mut out = [[0.0_f32; 4]; 6];
        for i in 0..6 {
            let b = i * 4;
            out[i] = [fin0(v[b]), fin0(v[b + 1]), fin0(v[b + 2]), fin0(v[b + 3])];
        }
        out
    }
}

impl DisplayController for VfdTechnicsGe90Controller {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes + self.ink_bytes + std::mem::size_of::<VfdTechnicsGe90Uniform>() as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("ge90_dsp_mode", PresetParamValue::Choice(i)) => self.dsp_mode = (i as u8).min(6),
                ("ge90_eq_preset", PresetParamValue::Choice(i)) => {
                    self.eq_preset = (i as u8).min(5);
                    if !self.panel_synced {
                        self.peq_gains_db = GE90_FIXED_EQ_PEQ_DB[self.eq_preset as usize];
                    }
                }
                ("ge90_spectrum_mode", PresetParamValue::Choice(i)) => {
                    self.spectrum_mode = (i as u8).min(2);
                }
                _ => {}
            }
        }
    }

    fn sync_dsp_state(&mut self, state: &DspChainState) {
        self.dsp_active = !state.dsp_bypass;
        if !state.dsp_bypass {
            self.dsp_peq_db = eval_host_peq_3(state, self.peq_band_idx);
        }
    }

    fn sync_ge90_panel(
        &mut self,
        dsp_mode: u8,
        eq_preset: u8,
        user_slot: i8,
        eq_on: bool,
        spectrum_mode: u8,
        selected_band: u8,
        peq_band_idx: [u8; 3],
        peq_gains_db: [f32; 3],
        q_narrow: bool,
        jog_freq_mode: bool,
        dimmer_gain: f32,
        is_bare_viewport: bool,
    ) {
        self.panel_synced = true;
        self.dsp_mode = dsp_mode.min(6);
        self.eq_preset = eq_preset.min(5);
        self.user_slot = user_slot.clamp(-1, 1);
        self.eq_on = eq_on;
        self.spectrum_mode = spectrum_mode.min(2);
        self.selected_band = selected_band.min(2);
        self.peq_band_idx = peq_band_idx.map(|b| b.min(23));
        self.peq_gains_db = peq_gains_db.map(|g| fin0(g).clamp(-12.0, 12.0));
        self.q_narrow = q_narrow;
        self.jog_freq_mode = jog_freq_mode;
        self.dimmer_idx = if dimmer_gain < 0.60 { 2 } else if dimmer_gain < 0.85 { 1 } else { 0 };
        self.is_bare = is_bare_viewport;
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let dim = GE90_DIMMER_GAINS[self.dimmer_idx.min(2) as usize];
        DiegeticBounceLight {
            pos_radius: [0.0, 0.04, 0.14, 0.56],
            color_power: [0.267, 0.949, 0.847, (0.04 + 0.58 * self.audio.bounce_energy) * dim],
        }
    }

    fn ensure_resolution(&mut self, device: &wgpu::Device, width: u32, height: u32) -> i64 {
        let w = width.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let h = height.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let key = InkCacheKey { out_w: w, out_h: h, ..self.current_ink_key() };
        if self.out_w == w && self.out_h == h && self.ink_key == Some(key) {
            return 0;
        }
        let mut delta = 0i64;
        if self.out_w != w || self.out_h != h {
            let old_b = self.out_bytes as i64;
            let (tex, view, new_b) =
                controller::create_display_target(device, "sonora_vfd_ge90_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_b;
            delta += new_b as i64 - old_b;
        }
        self.geom = VfdTechnicsGe90Geometry::compute(w, h, self.is_bare);
        delta += self.rebuild_ink(device);
        self.bg = Self::make_bg(
            device,
            &self.bgl,
            &self.view,
            &self.uniform_buf,
            &self.top_bot_view,
            &self.scale_view,
        );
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
        self.now_playing_utf8 = snap.now_playing_utf8;
        self.now_playing_len = snap.now_playing_len;
        if self.ink_key != Some(self.current_ink_key()) {
            self.rasterize_ink_cpu();
        }
        if self.ink_dirty {
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.top_bot_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &self.top_bot_cpu,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(self.top_bot_w),
                    rows_per_image: Some(self.top_bot_h),
                },
                wgpu::Extent3d {
                    width: self.top_bot_w,
                    height: self.top_bot_h,
                    depth_or_array_layers: 1,
                },
            );
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.scale_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &self.scale_cpu,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(self.scale_w),
                    rows_per_image: Some(self.scale_h),
                },
                wgpu::Extent3d {
                    width: self.scale_w,
                    height: self.scale_h,
                    depth_or_array_layers: 1,
                },
            );
            self.ink_dirty = false;
        }
        self.audio.step_audio(snap, dt_sec);
        let eff_peq = if !self.eq_on {
            [0.0; 3]
        } else if self.is_bare && self.dsp_active && self.peq_gains_db.iter().all(|v| v.abs() < 0.05) {
            self.dsp_peq_db
        } else {
            self.peq_gains_db
        };
        let g = self.geom;
        let dim_g = GE90_DIMMER_GAINS[self.dimmer_idx.min(2) as usize];
        let q_val = if self.q_narrow { 2.8 } else { 0.9 };
        let u = VfdTechnicsGe90Uniform {
            canvas: [g.total_w as f32, g.total_h as f32, g.top_strip_h as f32, g.bot_strip_h as f32],
            grid: [g.grid_x0 as f32, g.grid_w as f32, g.grid_y0 as f32, g.grid_h as f32],
            scale_box: [g.scale_x0 as f32, g.scale_w as f32, g.header_rule_y as f32, f32::from(g.is_bare)],
            state_a: [
                self.spectrum_mode as f32,
                self.dsp_mode as f32,
                f32::from(self.eq_on),
                f32::from(self.q_narrow),
            ],
            state_b: [dim_g, self.phosphor_gain, self.audio.silent_gate, self.audio.punch],
            peq_bands: [
                self.peq_band_idx[0] as f32,
                self.peq_band_idx[1] as f32,
                self.peq_band_idx[2] as f32,
                self.selected_band as f32,
            ],
            peq_gains_q: [eff_peq[0], eff_peq[1], eff_peq[2], q_val],
            pill_boxes: self.pill_boxes,
            levels_24: Self::pack24(&self.audio.levels),
            peaks_24: Self::pack24(&self.audio.peaks),
            trails_24: Self::pack24(&self.audio.aurora_trails),
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_vfd_ge90_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("ge90_dsp_mode".into(), self.dsp_mode as f32),
            ("ge90_eq_preset".into(), self.eq_preset as f32),
            ("ge90_spectrum_mode".into(), self.spectrum_mode as f32),
        ]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ge90_geometry_vram_and_silence_lock_hold() {
        let g = VfdTechnicsGe90Geometry::compute(1408, 300, false);
        assert_eq!(g.grid_w % 24, 0);
        assert_eq!(g.scale_x0 + g.scale_w, g.grid_x0);
        assert_eq!(std::mem::size_of::<VfdTechnicsGe90Uniform>() % 16, 0);
        let gb = VfdTechnicsGe90Geometry::compute(5120, 1440, true);
        let total = 5120_u64 * 1440 * 8
            + 5120_u64 * (gb.top_strip_h + gb.bot_strip_h) as u64
            + (gb.scale_w as u64) * (gb.grid_h as u64)
            + std::mem::size_of::<VfdTechnicsGe90Uniform>() as u64;
        assert!(total <= crate::quality::MAX_PRESET_VRAM_BYTES, "5K Bare VRAM {total} > 64 MiB");

        let mut st = Ge90AudioState::default();
        let mut loud = AudioFrameSnapshot::default();
        for i in 0..512 {
            loud.pcm_lr[i] = [0.62, 0.58];
        }
        for b in 0..31 {
            loud.iso31_mid[b] = 0.72;
            loud.percussive_energy_31[b] = 0.45;
        }
        for c in 0..84 {
            loud.cqt_84[c] = 0.65;
        }
        loud.transient_punch = 0.78;
        for _ in 0..24 {
            st.step_audio(&loud, 1.0 / 60.0);
        }
        assert!(st.levels.iter().all(|&v| v > 0.15), "all 24 bands should excite cleanly");
        assert!(st.silent_gate > 0.99);

        let silent = AudioFrameSnapshot::default();
        for _ in 0..35 {
            st.step_audio(&silent, 1.0 / 60.0);
        }
        assert!(st.levels.iter().all(|&v| v == 0.0));
        assert!(st.peaks.iter().all(|&v| v == 0.0));
        assert!(st.aurora_trails.iter().all(|&v| v == 0.0));
        assert_eq!((st.silent_gate, st.bounce_energy), (0.0, 0.0));
    }
}
