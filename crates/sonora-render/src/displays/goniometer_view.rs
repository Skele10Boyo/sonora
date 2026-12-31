use bytemuck::{Pod, Zeroable};

use crate::faceplates::silkscreen::{shared_sans_bold, DeckSilkscreenBuffer, DeckSilkscreenCanvas, SilkAlign};

pub const DYN_STRIP_W: u32 = 256;
pub const DYN_STRIP_H: u32 = 32;
pub const DYN_STRIP_BYTES: u64 = (DYN_STRIP_W * DYN_STRIP_H) as u64;

pub const PHOSPHOR_MODE_NAMES: [&str; 4] = [
    "SPECTRAL CHROMATIC",
    "TEKTRONIX P31 EMERALD",
    "BROADCAST ICE-CYAN",
    "MOJAVE P3 AMBER",
];

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct GoniometerViewUniform {
    pub viewport: [f32; 4],   // [vp_w, vp_h, top_inset_px, wings_enabled]
    pub scope: [f32; 4],      // [scope_cx, scope_cy, scope_r, show_azimuth]
    pub left_wing: [f32; 4],  // [x, y, w, h]
    pub right_wing: [f32; 4], // [x, y, w, h]
    pub dyn_strip: [f32; 4],  // [x, y, w, h]
    pub state: [f32; 4],      // [silence_flag, phosphor_mode_f, auto_gain_db, balance_lr]
    pub corr_4: [f32; 4],     // [broadband, low, mid, high]
    pub meter_lvl: [f32; 4],  // [l, r, mid, side]
    pub meter_peak: [f32; 4], // [l, r, mid, side]
    pub az_rms: [[f32; 4]; 16],
    pub az_peak: [[f32; 4]; 16],
}

impl Default for GoniometerViewUniform {
    fn default() -> Self {
        Self {
            viewport: [1920.0, 1080.0, 0.0, 1.0],
            scope: [960.0, 540.0, 340.0, 1.0],
            left_wing: [0.0; 4],
            right_wing: [0.0; 4],
            dyn_strip: [0.0; 4],
            state: [1.0, 0.0, 0.0, 0.0],
            corr_4: [0.0; 4],
            meter_lvl: [0.0; 4],
            meter_peak: [0.0; 4],
            az_rms: [[0.0; 4]; 16],
            az_peak: [[0.0; 4]; 16],
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct GoniometerLayout {
    pub vp_w: u32,
    pub vp_h: u32,
    pub top_inset_px: f32,
    pub wings_enabled: bool,
    pub scope_cx: f32,
    pub scope_cy: f32,
    pub scope_r: f32,
    pub left_wing: [f32; 4],
    pub right_wing: [f32; 4],
    pub dyn_strip: [f32; 4],
}

impl GoniometerLayout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32) -> Self {
        let fw = vp_w.max(64) as f32;
        let fh = vp_h.max(64) as f32;
        let top = top_inset_px.clamp(0.0, fh * 0.28);
        let avail_h = (fh - top).max(64.0);
        let is_strip = avail_h < 520.0;
        let dock_pad = if is_strip {
            (avail_h * 0.06).clamp(10.0, 22.0)
        } else {
            (avail_h * 0.065).clamp(28.0, 86.0)
        };
        let usable_h = (avail_h - dock_pad).max(64.0);
        let aspect = fw / avail_h;
        let wings_enabled = aspect >= 1.35 && fw >= 640.0;

        let label_halo = if is_strip { 28.0 } else { (usable_h * 0.055).clamp(32.0, 62.0) };
        let scope_r = if wings_enabled {
            let max_r_h = (usable_h * 0.5) - label_halo;
            let max_r_w = fw * 0.28;
            max_r_h.min(max_r_w).clamp(48.0, 560.0).floor()
        } else {
            (usable_h.min(fw) * 0.42 - 18.0).clamp(48.0, 420.0).floor()
        };

        let scope_cx = (fw * 0.5).floor();
        let scope_cy = (top + usable_h * 0.5 + if is_strip { 4.0 } else { 0.0 }).floor();

        let (left_wing, right_wing, dyn_strip) = if wings_enabled {
            let outer_margin = (fw * 0.025).clamp(20.0, 96.0).floor();
            let inner_gutter = if is_strip {
                44.0
            } else {
                (label_halo + 26.0).clamp(56.0, 120.0).floor()
            };
            let max_side_w = (scope_cx - scope_r - inner_gutter - outer_margin).max(0.0);
            let wing_w = max_side_w.min(if is_strip { 760.0 } else { (scope_r * 1.38).clamp(240.0, 760.0) }).floor();
            let wing_h = if is_strip {
                (usable_h * 0.86).clamp(160.0, 320.0).floor()
            } else {
                (scope_r * 1.46).min(usable_h - 32.0).clamp(220.0, 740.0).floor()
            };
            let wy = (scope_cy - wing_h * 0.5).floor();
            if wing_w >= 140.0 {
                let lx = (scope_cx - scope_r - inner_gutter - wing_w).floor();
                let rx = (scope_cx + scope_r + inner_gutter).floor();
                let pad_x = (wing_w * 0.10).clamp(14.0, 36.0).floor();
                let header_h = (wing_h * 0.20).clamp(44.0, 96.0).floor();
                let strip_w = (wing_w - pad_x * 2.0).clamp(64.0, DYN_STRIP_W as f32).floor();
                let strip_h = (header_h * 0.34).clamp(14.0, DYN_STRIP_H as f32).floor();
                let strip_x = (rx + pad_x).floor();
                let strip_y = (wy + header_h - strip_h - 6.0).floor();
                (
                    [lx, wy, wing_w, wing_h],
                    [rx, wy, wing_w, wing_h],
                    [strip_x, strip_y, strip_w, strip_h],
                )
            } else {
                ([0.0; 4], [0.0; 4], [0.0; 4])
            }
        } else {
            ([0.0; 4], [0.0; 4], [0.0; 4])
        };

        let show_wings = left_wing[2] >= 140.0;
        Self {
            vp_w,
            vp_h,
            top_inset_px: top,
            wings_enabled: show_wings,
            scope_cx,
            scope_cy,
            scope_r,
            left_wing,
            right_wing,
            dyn_strip,
        }
    }

    pub fn silkscreen_key(&self, phosphor_mode: u8) -> u64 {
        let mut h = 0xcbf2_9ce4_8422_2325_u64;
        for v in [
            self.vp_w,
            self.vp_h,
            self.top_inset_px.round() as u32,
            self.scope_r.round() as u32,
            self.left_wing[0].round() as u32,
            self.right_wing[0].round() as u32,
            phosphor_mode as u32,
        ] {
            h ^= v as u64;
            h = h.wrapping_mul(0x100_0000_01b3);
        }
        h
    }
}

/// Draw `1:1` physical-pixel mastering labels onto the static `DeckSilkscreenCanvas`.
pub fn draw_goniometer_silkscreen(canvas: &mut DeckSilkscreenCanvas<'_>, l: &GoniometerLayout, mode: u8) {
    let r = l.scope_r;
    let cx = l.scope_cx;
    let cy = l.scope_cy;
    let is_strip = l.vp_h < 520;
    let label_off = r + if is_strip { 17.0 } else { (r * 0.068).clamp(20.0, 34.0) };
    let deg_px = if is_strip {
        10.5
    } else {
        (r * 0.036).clamp(11.0, 17.5).round()
    };

    // Protractor degree legends around the CRT scope ring
    let ticks: &[(f32, &str)] = &[
        (-90.0, "-S"),
        (-60.0, "-60\u{00b0}"),
        (-45.0, "L -45\u{00b0}"),
        (-30.0, "-30\u{00b0}"),
        (0.0, "0\u{00b0} M"),
        (30.0, "+30\u{00b0}"),
        (45.0, "R +45\u{00b0}"),
        (60.0, "+60\u{00b0}"),
        (90.0, "+S"),
    ];
    for &(deg, txt) in ticks {
        if is_strip && (deg.abs() == 30.0 || deg.abs() == 60.0 || deg == 0.0) {
            continue;
        }
        let rad = deg.to_radians();
        let tx = cx + rad.sin() * label_off;
        let ty = cy - rad.cos() * label_off;
        let align = if deg < -5.0 {
            SilkAlign::Right
        } else if deg > 5.0 {
            SilkAlign::Left
        } else {
            SilkAlign::Center
        };
        let extra_x = if deg < -5.0 { -4.0 } else if deg > 5.0 { 4.0 } else { 0.0 };
        canvas.draw_text(txt, tx + extra_x, ty, deg_px, 0.4, align, Some(120.0));
    }

    // Concentric linear dBFS ring markers along the lower vertical axis
    if !is_strip && r >= 180.0 {
        let ring_px = (r * 0.025).clamp(9.5, 13.0).round();
        for &(frac, lbl) in &[(0.501_f32, "-6"), (0.251, "-12"), (0.126, "-18"), (0.063, "-24")] {
            if frac == 0.063 && r < 260.0 {
                continue;
            }
            let ry = cy + frac * r - 7.0;
            canvas.draw_text(lbl, cx + 6.0, ry, ring_px, 0.2, SilkAlign::Left, None);
        }
    }

    if !l.wings_enabled {
        return;
    }

    // Left Wing: 4-Band Phase Correlometer
    let [lx, ly, lw, lh] = l.left_wing;
    let l_pad = (lw * 0.08).clamp(14.0, 34.0);
    let l_bar_x = lx + l_pad;
    let l_bar_w = (lw - l_pad * 2.0).max(20.0);
    let l_hdr_h = (lh * 0.18).clamp(32.0, 68.0);
    let l_body_y = ly + l_hdr_h;
    let l_body_h = (lh - l_hdr_h - (lh * 0.10).clamp(18.0, 36.0)).max(32.0);
    let row_h = l_body_h * 0.25;
    let bar_h = (row_h * 0.24).clamp(6.0, 16.0);
    let hdr_px = (lw * 0.036).clamp(10.5, 17.0).round();
    let sub_px = (lw * 0.026).clamp(8.5, 12.5).round();

    canvas.draw_text(
        "PHASE CORRELOMETER",
        l_bar_x,
        ly + l_hdr_h * 0.42,
        hdr_px,
        0.9,
        SilkAlign::Left,
        Some(l_bar_w),
    );
    if !is_strip {
        canvas.draw_text(
            "4-BAND PEARSON COHERENCE",
            l_bar_x,
            ly + l_hdr_h * 0.78,
            sub_px,
            0.7,
            SilkAlign::Left,
            Some(l_bar_w),
        );
    }

    let bands: [&str; 4] = ["BROADBAND", "LOW <200Hz", "MID 200-2.5k", "HIGH >2.5k"];
    for (b, label) in bands.iter().enumerate() {
        let row_cy = (l_body_y + (b as f32 + 0.58) * row_h).floor();
        let y0 = row_cy - (bar_h * 0.5).floor();
        let lbl_y = y0 - if is_strip { 9.0 } else { (row_h * 0.14).clamp(11.0, 18.0) };
        canvas.draw_text(label, l_bar_x, lbl_y, sub_px, 0.5, SilkAlign::Left, Some(l_bar_w));

        if !is_strip && b == 3 {
            let scale_y = y0 + bar_h + 15.0;
            for &(u, slbl) in &[(0.0_f32, "-1"), (0.25, "-0.5"), (0.5, "0"), (0.75, "+0.5"), (1.0, "+1")] {
                let align = if u <= 0.01 {
                    SilkAlign::Left
                } else if u >= 0.99 {
                    SilkAlign::Right
                } else {
                    SilkAlign::Center
                };
                canvas.draw_text(slbl, l_bar_x + u * l_bar_w, scale_y, 9.5, 0.2, align, None);
            }
        }
    }

    // Right Wing: Quad L / R / MID / SIDE Level Meters & AUTO-GAIN Telemetry
    let [rx, ry, rw, rh] = l.right_wing;
    let r_pad = (rw * 0.10).clamp(14.0, 36.0);
    let r_hdr_h = (rh * 0.20).clamp(44.0, 96.0);
    let r_ftr_h = (rh * 0.14).clamp(34.0, 68.0);
    let m_top = ry + r_hdr_h;
    let m_bot = ry + rh - r_ftr_h;
    let m_h = (m_bot - m_top).max(24.0);
    let area_x = rx + r_pad;
    let area_w = (rw - r_pad * 2.0).max(24.0);
    let col_step = area_w * 0.25;
    let mode_lbl = PHOSPHOR_MODE_NAMES[(mode as usize).min(3)];

    canvas.draw_text(
        "65,536-PT CATMULL-ROM XY",
        area_x,
        ry + r_hdr_h * 0.28,
        (rw * 0.033).clamp(10.0, 15.5).round(),
        0.7,
        SilkAlign::Left,
        Some(area_w),
    );
    if !is_strip {
        canvas.draw_text(
            mode_lbl,
            area_x,
            ry + r_hdr_h * 0.54,
            (rw * 0.025).clamp(8.5, 12.0).round(),
            0.5,
            SilkAlign::Left,
            Some(area_w),
        );
    }

    for (ch, name) in ["L", "R", "M", "S"].iter().enumerate() {
        let m_cx = (area_x + (ch as f32 + 0.5) * col_step).floor();
        canvas.draw_centered(
            name,
            m_cx,
            m_bot + if is_strip { 9.0 } else { 14.0 },
            (rw * 0.030).clamp(9.5, 13.5).round(),
            0.4,
            Some(col_step),
        );
    }

    if !is_strip && m_h >= 120.0 {
        for &(frac, dlbl) in &[
            (1.00_f32, "0"),
            (0.90, "-6"),
            (0.80, "-12"),
            (0.70, "-18"),
            (0.60, "-24"),
            (0.40, "-36"),
            (0.20, "-48"),
            (0.00, "-60"),
        ] {
            let gy = (m_bot - frac * m_h).floor();
            canvas.draw_text(dlbl, area_x - 5.0, gy, 9.0, 0.1, SilkAlign::Right, None);
        }
    }

    if !is_strip {
        let bal_y = (m_bot + r_ftr_h * 0.46 + 17.0).floor();
        canvas.draw_text("L", area_x, bal_y, 9.5, 0.2, SilkAlign::Left, None);
        canvas.draw_centered("BAL", area_x + area_w * 0.5, bal_y, 9.0, 0.5, None);
        canvas.draw_text("R", area_x + area_w, bal_y, 9.5, 0.2, SilkAlign::Right, None);
    }
}

/// GPU rendering resources for the direct HDR mastering goniometer view (`dc = 1, tris = 2`).
pub struct GoniometerViewResources {
    pub pipeline: wgpu::RenderPipeline,
    pub uniform_buf: wgpu::Buffer,
    pub bind_group: wgpu::BindGroup,
    pub sampler: wgpu::Sampler,
    pub silk: DeckSilkscreenBuffer,
    pub dyn_strip_tex: wgpu::Texture,
    pub dyn_strip_view: wgpu::TextureView,
    dyn_strip_pixels: Vec<u8>,
    dyn_strip_key: Option<(bool, i32, u8)>,
    pub last_layout: GoniometerLayout,
    pub uniform_state: GoniometerViewUniform,
}

impl GoniometerViewResources {
    pub fn new(
        device: &wgpu::Device,
        phosphor_view: &wgpu::TextureView,
    ) -> Self {
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_goniometer_linear_sampler"),
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            address_mode_w: wgpu::AddressMode::ClampToEdge,
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            ..Default::default()
        });

        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_goniometer_view_uniform"),
            size: std::mem::size_of::<GoniometerViewUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });

        let silk = DeckSilkscreenBuffer::new(device, "sonora_goniometer_silk_r8");

        let dyn_strip_tex = device.create_texture(&wgpu::TextureDescriptor {
            label: Some("sonora_goniometer_dyn_strip_r8"),
            size: wgpu::Extent3d {
                width: DYN_STRIP_W,
                height: DYN_STRIP_H,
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
        let dyn_strip_view = dyn_strip_tex.create_view(&wgpu::TextureViewDescriptor::default());

        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_goniometer_view_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("sonora_goniometer_view_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/goniometer_view.wgsl").into()),
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_goniometer_view_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_goniometer_view_pipeline"),
            layout: Some(&pl),
            vertex: wgpu::VertexState {
                module: &shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &shader,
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

        let bind_group = Self::make_bind_group(
            device,
            &bgl,
            &uniform_buf,
            phosphor_view,
            silk.view(),
            &dyn_strip_view,
            &sampler,
        );

        Self {
            pipeline,
            uniform_buf,
            bind_group,
            sampler,
            silk,
            dyn_strip_tex,
            dyn_strip_view,
            dyn_strip_pixels: vec![0_u8; DYN_STRIP_BYTES as usize],
            dyn_strip_key: None,
            last_layout: GoniometerLayout::compute(1920, 1080, 0.0),
            uniform_state: GoniometerViewUniform::default(),
        }
    }

    fn make_bind_group(
        device: &wgpu::Device,
        bgl: &wgpu::BindGroupLayout,
        uniform_buf: &wgpu::Buffer,
        phosphor_view: &wgpu::TextureView,
        silk_view: &wgpu::TextureView,
        dyn_strip_view: &wgpu::TextureView,
        sampler: &wgpu::Sampler,
    ) -> wgpu::BindGroup {
        device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_goniometer_view_bg"),
            layout: bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(phosphor_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(silk_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(dyn_strip_view),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::Sampler(sampler),
                },
            ],
        })
    }

    /// Ensures the `1:1` silkscreen matches `(vp_w, vp_h, top_inset_px, mode)` and refreshes
    /// the tiny `8 KB` dynamic `AUTO-GAIN` readout strip only on quantized `0.1 dB` changes.
    #[allow(clippy::too_many_arguments)]
    pub fn prepare(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        phosphor_view: &wgpu::TextureView,
        vp_w: u32,
        vp_h: u32,
        top_inset_px: f32,
        phosphor_mode: u8,
        auto_gain_on: bool,
        auto_gain_db: f32,
    ) -> i64 {
        let layout = GoniometerLayout::compute(vp_w, vp_h, top_inset_px);
        self.last_layout = layout;
        let skey = layout.silkscreen_key(phosphor_mode);
        let old_silk_bytes = self.silk.vram_bytes();
        let delta = self.silk.ensure_size(
            device,
            queue,
            true,
            vp_w as f32,
            vp_h as f32,
            skey,
            |canvas| draw_goniometer_silkscreen(canvas, &layout, phosphor_mode),
        );
        if delta != 0 || self.silk.vram_bytes() != old_silk_bytes {
            let bgl = self.pipeline.get_bind_group_layout(0);
            self.bind_group = Self::make_bind_group(
                device,
                &bgl,
                &self.uniform_buf,
                phosphor_view,
                self.silk.view(),
                &self.dyn_strip_view,
                &self.sampler,
            );
        }

        let tenths = if auto_gain_on {
            (auto_gain_db.clamp(0.0, 24.0) * 10.0).round() as i32
        } else {
            0
        };
        let dkey = (auto_gain_on, tenths, phosphor_mode);
        if self.dyn_strip_key != Some(dkey) {
            self.dyn_strip_key = Some(dkey);
            self.dyn_strip_pixels.fill(0);
            let font = shared_sans_bold();
            let mut canvas = DeckSilkscreenCanvas::new(
                &mut self.dyn_strip_pixels,
                DYN_STRIP_W as usize,
                DYN_STRIP_H as usize,
                font,
            );
            let mut buf = [0_u8; 32];
            let text = if auto_gain_on {
                let whole = tenths / 10;
                let frac = tenths % 10;
                format_gain_label(&mut buf, whole, frac)
            } else {
                "0.0 dB FIXED"
            };
            canvas.draw_text(
                text,
                0.0,
                DYN_STRIP_H as f32 * 0.5,
                16.0,
                0.6,
                SilkAlign::Left,
                Some(DYN_STRIP_W as f32 - 4.0),
            );
            queue.write_texture(
                wgpu::TexelCopyTextureInfo {
                    texture: &self.dyn_strip_tex,
                    mip_level: 0,
                    origin: wgpu::Origin3d::ZERO,
                    aspect: wgpu::TextureAspect::All,
                },
                &self.dyn_strip_pixels,
                wgpu::TexelCopyBufferLayout {
                    offset: 0,
                    bytes_per_row: Some(DYN_STRIP_W),
                    rows_per_image: Some(DYN_STRIP_H),
                },
                wgpu::Extent3d {
                    width: DYN_STRIP_W,
                    height: DYN_STRIP_H,
                    depth_or_array_layers: 1,
                },
            );
        }
        delta
    }

    pub fn draw(&self, queue: &wgpu::Queue, encoder: &mut wgpu::CommandEncoder, target: &wgpu::TextureView) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&self.uniform_state));
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_goniometer_hdr_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color::BLACK),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &self.bind_group, &[]);
        pass.draw(0..6, 0..1);
    }

    pub fn vram_bytes(&self) -> u64 {
        self.silk.vram_bytes()
            + DYN_STRIP_BYTES
            + std::mem::size_of::<GoniometerViewUniform>() as u64
    }
}

fn format_gain_label<'a>(buf: &'a mut [u8; 32], whole: i32, frac: i32) -> &'a str {
    use std::io::Write;
    let mut cur = std::io::Cursor::new(&mut buf[..]);
    let _ = write!(cur, "AUTO-GAIN +{whole}.{frac} dB");
    let len = cur.position() as usize;
    std::str::from_utf8(&buf[..len]).unwrap_or("AUTO-GAIN +0.0 dB")
}
