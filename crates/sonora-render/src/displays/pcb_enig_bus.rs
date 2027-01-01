use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, GhostReferenceMode, GhostTonalComparison,
    HardwareDisplayKind, PresetParamValue, NOW_PLAYING_CAP,
};

use crate::audio_gpu::{AudioGroup0Resources, GROUP0_WGSL_HEADER};
use crate::displays::controller::{self, DiegeticBounceLight, DisplayController, DisplayProvider};
use crate::faceplates::{shared_sans_bold, DeckSilkscreenCanvas, SilkAlign};
use crate::glb_scene::GlbScene;

#[path = "pcb_enig_bus_dsp.rs"]
mod dsp;

pub use self::dsp::{
    PcbEnigAudioState, PcbEnigBusGeometry, PcbEnigBusUniform, ENIG_COLS, ENIG_DATA_VEC4, ENIG_ROWS,
};
use self::dsp::{create_r8_tex, fnv1a_stream, PcbEnigInkKey};

/// Modular `DisplayProvider` for bespoke unit #22 `HardwareDisplayKind::PcbEnigBusRta`.
pub struct PcbEnigBusProvider {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
}

impl PcbEnigBusProvider {
    pub fn new(device: &wgpu::Device, audio_group0: &AudioGroup0Resources) -> Self {
        let vis = wgpu::ShaderStages::COMPUTE;
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_pcb_enig_bus_bgl"),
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
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Storage { read_only: true },
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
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
            include_str!("../shaders/pcb_enig_bus_rta.wgsl")
        );
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let module = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("pcb_enig_bus_rta_wgsl"),
            source: wgpu::ShaderSource::Wgsl(full_src.into()),
        });
        let info = pollster::block_on(module.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages {
                eprintln!(
                    "[WGSL pcb_enig_bus_rta] {:?} at {:?}: {}",
                    m.message_type, m.location, m.message
                );
            }
            panic!("WGSL validation failed for pcb_enig_bus_rta: {err}");
        }
        let layout = audio_group0.create_preset_pipeline_layout(device, &[&bgl]);
        let pipeline = device.create_compute_pipeline(&wgpu::ComputePipelineDescriptor {
            label: Some("sonora_pcb_enig_bus_compute"),
            layout: Some(&layout),
            module: &module,
            entry_point: Some("main"),
            compilation_options: Default::default(),
            cache: None,
        });
        Self { bgl, pipeline }
    }
}

impl DisplayProvider for PcbEnigBusProvider {
    fn supports(&self, kind: HardwareDisplayKind) -> bool {
        kind == HardwareDisplayKind::PcbEnigBusRta
    }

    fn create_controller(
        &self,
        device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _audio_group0: &AudioGroup0Resources,
        _kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController> {
        Box::new(PcbEnigBusController::new(
            device,
            self.bgl.clone(),
            self.pipeline.clone(),
        ))
    }
}

/// Active `1:1` native-DPI serpentine 24k gold bus & `32 x 22` `0402` SMD LED RTA controller.
pub struct PcbEnigBusController {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::ComputePipeline,
    uniform_buf: wgpu::Buffer,
    data_buf: wgpu::Buffer,
    gpu_buf: Box<[[f32; 4]; ENIG_DATA_VEC4]>,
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
    ink_key: Option<PcbEnigInkKey>,
    bg: wgpu::BindGroup,
    geom: PcbEnigBusGeometry,
    pub audio: PcbEnigAudioState,
    ghost_ref: GhostTonalComparison,
    power_on: bool,
    dip_peak_hold: bool,
    dip_trace_pulse: bool,
    dip_ghost_ref: bool,
    dip_pad_10db: bool,
    bypass_on: bool,
    clear_peaks_epoch: u32,
    trace_pulse: f32,
    enig_specular: f32,
    via_halo: f32,
    is_bare: bool,
    stream_sr_hz: u32,
    stream_bits: u8,
    stream_is_float: bool,
    now_playing_utf8: [u8; NOW_PLAYING_CAP],
    now_playing_len: u8,
}

impl PcbEnigBusController {
    fn make_bg(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        out_v: &wgpu::TextureView,
        ubo: &wgpu::Buffer,
        data_buf: &wgpu::Buffer,
        ink_v: &wgpu::TextureView,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_pcb_enig_bus_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: wgpu::BindingResource::TextureView(out_v),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: ubo.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: data_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(ink_v),
                },
            ],
        })
    }

    fn new(device: &wgpu::Device, bgl: wgpu::BindGroupLayout, pipeline: wgpu::ComputePipeline) -> Self {
        let (init_w, init_h) = (640, 280);
        let (tex, view, out_bytes) =
            controller::create_display_target(device, "sonora_pcb_enig_bus_out", init_w, init_h);
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_pcb_enig_bus_uniform"),
            size: std::mem::size_of::<PcbEnigBusUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let data_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_pcb_enig_bus_data"),
            size: (ENIG_DATA_VEC4 * 16) as u64,
            usage: wgpu::BufferUsages::STORAGE | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let geom = PcbEnigBusGeometry::compute(init_w, init_h, false);
        let (ink_tex, ink_view, ink_bytes) =
            create_r8_tex(device, "sonora_pcb_enig_ink_r8", geom.total_w, geom.total_h);
        let bg = Self::make_bg(device, &bgl, &view, &uniform_buf, &data_buf, &ink_view);
        Self {
            bgl,
            pipeline,
            uniform_buf,
            data_buf,
            gpu_buf: Box::new([[0.0; 4]; ENIG_DATA_VEC4]),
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
            audio: PcbEnigAudioState::default(),
            ghost_ref: GhostTonalComparison {
                mode: GhostReferenceMode::Off,
                ..GhostTonalComparison::default()
            },
            power_on: true,
            dip_peak_hold: true,
            dip_trace_pulse: true,
            dip_ghost_ref: false,
            dip_pad_10db: false,
            bypass_on: false,
            clear_peaks_epoch: 0,
            trace_pulse: 1.10,
            enig_specular: 1.05,
            via_halo: 0.85,
            is_bare: false,
            stream_sr_hz: 48_000,
            stream_bits: 24,
            stream_is_float: false,
            now_playing_utf8: [0; NOW_PLAYING_CAP],
            now_playing_len: 0,
        }
    }

    fn current_ink_key(&self) -> PcbEnigInkKey {
        let n = (self.now_playing_len as usize).min(self.now_playing_utf8.len());
        let dip_mask = u8::from(self.dip_peak_hold)
            | (u8::from(self.dip_trace_pulse) << 1)
            | (u8::from(self.dip_ghost_ref) << 2)
            | (u8::from(self.dip_pad_10db) << 3);
        PcbEnigInkKey {
            out_w: self.out_w,
            out_h: self.out_h,
            is_bare: self.is_bare,
            power_on: self.power_on,
            dip_mask,
            bypass_on: self.bypass_on,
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

        // Generous 38..46 px upper font clamps keep 5K BareSpectrum PCB silkscreen razor crisp.
        let fs_hdr = (g.hdr_rect[3] * 0.48).clamp(6.8, 46.0);
        let col_w = (g.matrix_rect[2] / ENIG_COLS as f32).max(4.0);
        let fs_desig = (col_w * 0.34).min(g.desig_rect[3] * 0.56).clamp(5.6, 38.0);
        let fs_db = (g.db_rail_rect[3] * 0.048).clamp(5.8, 38.0);
        let fs_ftr = (g.ftr_rect[3] * 0.44).clamp(5.8, 40.0);

        let mut c = DeckSilkscreenCanvas::new(
            &mut self.ink_cpu,
            iw as usize,
            ih as usize,
            shared_sans_bold(),
        );

        let hdr_cy = (g.hdr_rect[1] + g.hdr_rect[3] * 0.50).round();
        let mut hdr_left = String::from("ENIG-32 \u{00b7} AU-24K 50\u{03a9} BUS");
        if self.dip_pad_10db {
            hdr_left.push_str("  [-10dB]");
        }
        if self.dip_ghost_ref {
            hdr_left.push_str("  [REF]");
        }
        if self.bypass_on {
            hdr_left.push_str("  [BYP]");
        }
        c.draw_text(
            &hdr_left,
            g.hdr_rect[0],
            hdr_cy,
            fs_hdr,
            0.04,
            SilkAlign::Left,
            Some((g.hdr_rect[2] * 0.54).max(40.0)),
        );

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
        let hdr_right = if !self.power_on {
            "RAIL STANDBY".to_string()
        } else if let Some(s) = np_opt {
            s.chars().take(26).collect::<String>()
        } else {
            format!("WASAPI {:.1}kHz/{bits}-BIT \u{00b7} OCXO", sr as f64 / 1000.0)
        };
        c.draw_text(
            &hdr_right,
            g.hdr_rect[0] + g.hdr_rect[2],
            hdr_cy,
            fs_hdr * 0.88,
            0.03,
            SilkAlign::Right,
            Some((g.hdr_rect[2] * 0.44).max(40.0)),
        );

        // D01..D32 PCB silkscreen designators centered above each SMD column.
        let step = if col_w >= 17.5 { 1 } else if col_w >= 10.0 { 2 } else { 4 };
        let desig_cy = (g.desig_rect[1] + g.desig_rect[3] * 0.52).round();
        for ci in (0..ENIG_COLS).step_by(step) {
            let cx = g.matrix_rect[0] + (ci as f32 + 0.5) * col_w;
            let lbl = format!("D{:02}", ci + 1);
            c.draw_text(
                &lbl,
                cx,
                desig_cy,
                fs_desig,
                0.02,
                SilkAlign::Center,
                Some((col_w * step as f32 * 0.94).max(12.0)),
            );
        }

        // Calibrated 0 .. -48 dBFS axis ticks left of matrix_rect.
        let db_x = g.db_rail_rect[0] + g.db_rail_rect[2] - (g.db_rail_rect[2] * 0.14).max(4.0);
        for (gi, lbl) in ["0dB", "-12", "-24", "-36", "-48"].iter().enumerate() {
            let frac = 1.0 - gi as f32 * 0.25;
            let gy = g.matrix_rect[1] + g.matrix_rect[3] * (1.0 - frac);
            c.draw_text(
                lbl,
                db_x,
                gy.clamp(g.matrix_rect[1] + fs_db * 0.4, g.matrix_rect[1] + g.matrix_rect[3] - fs_db * 0.4),
                fs_db,
                0.02,
                SilkAlign::Right,
                Some((g.db_rail_rect[2] - 4.0).max(16.0)),
            );
        }

        // Bottom ISO 25 Hz .. 20 kHz bus lane legends below feeder_rect.
        let ftr_cy = (g.ftr_rect[1] + g.ftr_rect[3] * 0.50).round();
        const ISO_TICKS: [(usize, &str); 9] = [
            (0, "25Hz"),
            (4, "63"),
            (8, "160"),
            (12, "400"),
            (16, "1k"),
            (20, "2.5k"),
            (24, "6.3k"),
            (28, "12.5k"),
            (31, "20kHz"),
        ];
        for (ci, lbl) in ISO_TICKS {
            let cx = g.matrix_rect[0] + (ci as f32 + 0.5) * col_w;
            let align = if ci == 0 {
                SilkAlign::Left
            } else if ci == 31 {
                SilkAlign::Right
            } else {
                SilkAlign::Center
            };
            let px_x = if ci == 0 {
                g.matrix_rect[0]
            } else if ci == 31 {
                g.matrix_rect[0] + g.matrix_rect[2]
            } else {
                cx
            };
            c.draw_text(
                lbl,
                px_x,
                ftr_cy,
                fs_ftr,
                0.02,
                align,
                Some((col_w * 3.8).max(24.0)),
            );
        }

        self.ink_dirty = true;
        self.ink_key = Some(self.current_ink_key());
    }

    fn rebuild_ink(&mut self, device: &wgpu::Device) -> i64 {
        let g = self.geom;
        let (iw, ih) = (g.total_w.max(1), g.total_h.max(1));
        let old_b = self.ink_bytes as i64;
        if self.ink_w != iw || self.ink_h != ih {
            let (t, v, b) = create_r8_tex(device, "sonora_pcb_enig_ink_r8", iw, ih);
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

impl DisplayController for PcbEnigBusController {
    fn display_view(&self) -> &wgpu::TextureView {
        &self.view
    }

    fn active_vram_bytes(&self) -> u64 {
        self.out_bytes
            + self.ink_bytes
            + std::mem::size_of::<PcbEnigBusUniform>() as u64
            + (ENIG_DATA_VEC4 * 16) as u64
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            if let PresetParamValue::Float(v) = val {
                let fv = fin0(v);
                match id {
                    "trace_pulse" => self.trace_pulse = fv.clamp(0.15, 1.85),
                    "enig_specular" => self.enig_specular = fv.clamp(0.25, 1.80),
                    "via_halo" => self.via_halo = fv.clamp(0.10, 1.60),
                    _ => {}
                }
            }
        }
    }

    fn sync_dsp_state(&mut self, _state: &DspChainState) {}

    fn sync_ghost_reference(&mut self, ghost: &GhostTonalComparison) {
        self.ghost_ref = *ghost;
    }

    fn sync_pcb_enig_panel(
        &mut self,
        power_on: bool,
        dip_peak_hold: bool,
        dip_trace_pulse: bool,
        dip_ghost_ref: bool,
        dip_pad_10db: bool,
        bypass_on: bool,
        clear_peaks_epoch: u32,
        trace_pulse: f32,
        enig_specular: f32,
        via_halo: f32,
        is_bare_viewport: bool,
    ) {
        self.power_on = power_on;
        self.dip_peak_hold = dip_peak_hold;
        self.dip_trace_pulse = dip_trace_pulse;
        self.dip_ghost_ref = dip_ghost_ref;
        self.dip_pad_10db = dip_pad_10db;
        self.bypass_on = bypass_on;
        self.clear_peaks_epoch = clear_peaks_epoch;
        self.trace_pulse = fin0(trace_pulse).clamp(0.15, 1.85);
        self.enig_specular = fin0(enig_specular).clamp(0.25, 1.80);
        self.via_halo = fin0(via_halo).clamp(0.10, 1.60);
        if self.is_bare != is_bare_viewport {
            self.is_bare = is_bare_viewport;
            self.ink_key = None;
        }
    }

    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        let gate = if self.power_on { self.audio.silent_gate } else { 0.0 };
        DiegeticBounceLight {
            pos_radius: [0.0, 0.02, 0.14, 0.58],
            color_power: [
                0.30,
                0.92,
                0.50,
                (0.05 + 0.62 * self.audio.bounce_energy.clamp(0.0, 1.0)) * gate,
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
                controller::create_display_target(device, "sonora_pcb_enig_bus_out", w, h);
            self._tex = tex;
            self.view = view;
            self.out_w = w;
            self.out_h = h;
            self.out_bytes = new_out;
            delta += new_out as i64 - old_out;
        }
        let next_g = PcbEnigBusGeometry::compute(self.out_w, self.out_h, self.is_bare);
        let need_ink = self.geom != next_g || self.ink_key != Some(self.current_ink_key());
        self.geom = next_g;
        if need_ink {
            delta += self.rebuild_ink(device);
            self.bg = Self::make_bg(
                device,
                &self.bgl,
                &self.view,
                &self.uniform_buf,
                &self.data_buf,
                &self.ink_view,
            );
        } else if delta != 0 {
            self.bg = Self::make_bg(
                device,
                &self.bgl,
                &self.view,
                &self.uniform_buf,
                &self.data_buf,
                &self.ink_view,
            );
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

        self.audio.step_audio(
            snap,
            &self.ghost_ref,
            dt_sec,
            self.power_on,
            self.dip_peak_hold,
            self.dip_ghost_ref,
            self.dip_pad_10db,
            self.clear_peaks_epoch,
        );
        self.audio.pack_gpu_buf(&mut self.gpu_buf);

        let g = self.geom;
        let ghost_on = self.ghost_ref.mode.is_active() || self.dip_ghost_ref;
        let u = PcbEnigBusUniform {
            canvas: [g.total_w as f32, g.total_h as f32, f32::from(self.is_bare), f32::from(self.power_on)],
            board_rect: g.board_rect,
            hdr_rect: g.hdr_rect,
            matrix_rect: g.matrix_rect,
            feeder_rect: g.feeder_rect,
            params_a: [self.trace_pulse, self.enig_specular, self.via_halo, f32::from(ghost_on)],
            state_a: [
                self.audio.time_sec,
                fin0(snap.fast_transient).clamp(0.0, 1.0) * self.audio.silent_gate,
                self.audio.silent_gate,
                self.audio.avg_energy,
            ],
            flags_a: [
                f32::from(self.dip_peak_hold),
                f32::from(self.dip_trace_pulse),
                f32::from(self.dip_pad_10db),
                f32::from(self.bypass_on),
            ],
        };
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        queue.write_buffer(&self.data_buf, 0, bytemuck::cast_slice(&self.gpu_buf[..]));

        let mut pass = encoder.begin_compute_pass(&wgpu::ComputePassDescriptor {
            label: Some("sonora_pcb_enig_bus_pass"),
            timestamp_writes: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &audio_group0.bind_group, &[]);
        pass.set_bind_group(1, &self.bg, &[]);
        pass.dispatch_workgroups(self.out_w.div_ceil(16), self.out_h.div_ceil(16), 1);
    }

    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        vec![
            ("trace_pulse".into(), self.trace_pulse),
            ("enig_specular".into(), self.enig_specular),
            ("via_halo".into(), self.via_halo),
            ("ghost_on".into(), f32::from(self.ghost_ref.mode.is_active() || self.dip_ghost_ref)),
        ]
    }
}
