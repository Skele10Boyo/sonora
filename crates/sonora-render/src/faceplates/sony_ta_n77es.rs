use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{PresetParamValue, PresentationMode};

use crate::displays::vu_ta_n77es::compute_meter_pair_geometry;
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateButtonCommand, FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect,
    FaceplateInputOutcome, FaceplatePrepareCtx, OpticalMaterialPack,
};

pub const N77_DECK_REF_W: f32 = 1120.0;
pub const N77_DECK_REF_H: f32 = 486.0;

// Native pixel aspect ratios of the 5 Nano-Banana 2K transparent RGBA decals.
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_ES_INGOT_AR: f32 = 667.0 / 418.0;
pub const SONY_SPONTANEOUS_TD_AR: f32 = 1156.0 / 182.0;
pub const SONY_TA_N77ES_SILK_AR: f32 = 941.0 / 158.0;
pub const SONY_GIBRALTAR_PLAQUE_AR: f32 = 1160.0 / 322.0;

pub const N77_BTN_LABELS: [&str; 5] = ["POWER", "METER", "LAMP DIM", "RANGE ×0.1", "PEAK HOLD"];

/// Interactive panel-local state for the bespoke `Sony ES TA-N77ES` power amplifier.
#[derive(Clone, Copy, Debug)]
pub struct SonyTaN77EsState {
    pub meter_lamp_on: bool,
    /// `0` = FULL (`1.0`), `1` = MID (`0.68`), `2` = NIGHT (`0.40`).
    pub lamp_dim_idx: u8,
    pub range_x01: bool,
    pub peak_hold_on: bool,
}

impl Default for SonyTaN77EsState {
    fn default() -> Self {
        Self {
            meter_lamp_on: true,
            lamp_dim_idx: 0,
            range_x01: false,
            peak_hold_on: true,
        }
    }
}

impl SonyTaN77EsState {
    pub fn cycle_lamp_dim(&mut self) -> u8 {
        self.lamp_dim_idx = (self.lamp_dim_idx + 1) % 3;
        self.lamp_dim_idx
    }

    pub fn lamp_dim_gain(&self) -> f32 {
        match self.lamp_dim_idx {
            1 => 0.68,
            2 => 0.40,
            _ => 1.0,
        }
    }
}

/// Complete pixel-snapped `1120 : 486` orthographic layout for `hw-ta-n77`.
#[derive(Clone, Copy, Debug)]
pub struct SonyTaN77EsLayout {
    pub vp_w: f32,
    pub vp_h: f32,
    pub top_inset_px: f32,
    pub is_faceplate_2d: bool,
    pub scale: f32,
    pub unit_s: f32,
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub cheek_w: f32,
    pub seam_w: f32,
    pub header_rule_y: f32,
    pub meters_rect: [f32; 4],
    pub left_meter_rect: [f32; 4],
    pub right_meter_rect: [f32; 4],
    pub sony_emblem_rect: [f32; 4],
    pub es_badge_rect: [f32; 4],
    pub spontaneous_td_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub gibraltar_plaque_rect: [f32; 4],
    /// `[0] = ATTENUATOR L`, `[1] = ATTENUATOR R`
    pub knobs: [[f32; 4]; 2],
    /// `0 = POWER`, `1 = METER`, `2 = LAMP DIM`, `3 = RANGE ×0.1`, `4 = PEAK HOLD`
    pub buttons: [[f32; 4]; 5],
}

impl SonyTaN77EsLayout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let avail_h = (h - inset).max(160.0);

        if mode == PresentationMode::BareSpectrum {
            let geom = compute_meter_pair_geometry(w as u32, h as u32, true);
            return Self {
                vp_w: w,
                vp_h: h,
                top_inset_px: 0.0,
                is_faceplate_2d: false,
                scale: 1.0,
                unit_s: 1.0,
                deck_rect: [0.0, 0.0, w, h],
                fascia_rect: [0.0, 0.0, w, h],
                cheek_w: 0.0,
                seam_w: 0.0,
                header_rule_y: 0.0,
                meters_rect: [0.0, 0.0, w, h],
                left_meter_rect: geom.left_win,
                right_meter_rect: geom.right_win,
                sony_emblem_rect: [0.0; 4],
                es_badge_rect: [0.0; 4],
                spontaneous_td_rect: [0.0; 4],
                model_decal_rect: [0.0; 4],
                gibraltar_plaque_rect: [0.0; 4],
                knobs: [[0.0; 4]; 2],
                buttons: [[0.0; 4]; 5],
            };
        }

        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.90).min(avail_h - 28.0).max(120.0);
        let scale = (max_w / N77_DECK_REF_W).min(max_h / N77_DECK_REF_H);
        let deck_w = (N77_DECK_REF_W * scale).round();
        let deck_h = (N77_DECK_REF_H * scale).round();
        let deck_x = ((w - deck_w) * 0.5).round();
        let deck_y = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 14.0);

        let cheek_w = (deck_w * 0.026).round().max(6.0);
        let seam_w = (2.0 * scale.clamp(0.75, 2.5)).round().max(2.0);
        let rx = (deck_x + cheek_w + seam_w).round();
        let rw = (deck_w - 2.0 * (cheek_w + seam_w)).max(200.0).round();
        let proud_y = (1.5 * scale).round().max(1.0);
        let ry = (deck_y + proud_y).round();
        let rh = (deck_h - 2.0 * proud_y).max(100.0).round();

        let s = rw / 1060.0;
        let header_cy = (ry + 0.050 * rh).round();
        let header_rule_y = (ry + 0.095 * rh).round();

        // Massive twin panoramic incandescent wattmeter window
        let mx = (rx + 0.028 * rw).round();
        let my = (ry + 0.118 * rh).round();
        let mw = (0.944 * rw).round();
        let mh = (0.615 * rh).round();
        let mgeom = compute_meter_pair_geometry(mw as u32, mh as u32, false);
        let left_meter_rect = [
            mx + mgeom.left_win[0],
            my + mgeom.left_win[1],
            mgeom.left_win[2],
            mgeom.left_win[3],
        ];
        let right_meter_rect = [
            mx + mgeom.right_win[0],
            my + mgeom.right_win[1],
            mgeom.right_win[2],
            mgeom.right_win[3],
        ];

        // Upper-left header branding decals (exact native AR, integer-snapped origin/height)
        let sony_h = (19.5 * s).round().max(6.0);
        let sony_w = sony_h * SONY_WORDMARK_AR;
        let sony_x = (mx - sony_w * (12.0 / 1537.0)).round();
        let sony_y = (header_cy - sony_h * 0.5).round();

        let es_h = (22.5 * s).round().max(7.0);
        let es_w = es_h * SONY_ES_INGOT_AR;
        let es_x = (sony_x + sony_w + 10.5 * s).round();
        let es_y = (header_cy - es_h * 0.5).round();

        let std_h = (18.5 * s).round().max(6.0);
        let std_w = std_h * SONY_SPONTANEOUS_TD_AR;
        let std_x = (es_x + es_w + 12.0 * s).round();
        let std_y = (header_cy - std_h * 0.5).round();

        // Upper-right two-line model silkscreen
        let mod_h = (23.0 * s).round().max(7.0);
        let mod_w = mod_h * SONY_TA_N77ES_SILK_AR;
        let mod_x = (mx + mw - mod_w * (1.0 - 10.0 / 941.0)).round();
        let mod_y = (header_cy - mod_h * 0.5).round();

        // Lower fascia band hosting left switch bank, center Gibraltar plaque, right twin attenuators
        let band_y = (my + mh + 0.028 * rh).round();
        let band_h = ((ry + rh - 0.022 * rh) - band_y).round().max(36.0);
        let band_cy = (band_y + band_h * 0.52).round();

        let pwr_h = (28.0 * s).clamp(11.0, band_h * 0.42).round();
        let pwr_w = (54.0 * s).round().max(24.0);
        let pwr_x0 = (mx + 6.0 * s).round();
        let pwr_y0 = (band_cy - pwr_h * 0.5 + 3.0 * s).round();

        let btn_h = (24.0 * s).clamp(10.0, band_h * 0.36).round();
        let btn_w = (58.0 * s).round().max(24.0);
        let btn_gap = (7.0 * s).round().max(2.0);
        let btn_y0 = (band_cy - btn_h * 0.5 + 3.0 * s).round();
        let bank_x0 = (pwr_x0 + pwr_w + 18.0 * s).round();

        let mut buttons = [[0.0_f32; 4]; 5];
        buttons[0] = [pwr_x0, pwr_y0, pwr_x0 + pwr_w, pwr_y0 + pwr_h];
        for i in 0..4 {
            let x0 = bank_x0 + i as f32 * (btn_w + btn_gap);
            buttons[1 + i] = [x0, btn_y0, x0 + btn_w, btn_y0 + btn_h];
        }
        let bank_end_x = buttons[4][2];

        // Right twin machined spun-aluminum input attenuator knobs
        let knob_r = (26.0 * s).clamp(10.0, band_h * 0.34).round();
        let knob_cy = (band_cy - 5.0 * s).round();
        let knob_r_cx = (mx + mw - 56.0 * s).round();
        let knob_l_cx = (knob_r_cx - 118.0 * s).round();
        let knobs = [
            [knob_l_cx, knob_cy, knob_r, 0.86],
            [knob_r_cx, knob_cy, knob_r, 0.86],
        ];
        let att_left_edge = knob_l_cx - knob_r - 18.0 * s;

        // Lower-center cast 24k brushed-gold & bronze GIBRALTAR CHASSIS plaque
        let gib_h = (64.0 * s).clamp(20.0, band_h * 0.74).round();
        let gib_w = gib_h * SONY_GIBRALTAR_PLAQUE_AR;
        let center_x = ((bank_end_x + att_left_edge) * 0.5).round();
        let gib_x = (center_x - gib_w * 0.5).round();
        let gib_y = (band_y + (band_h - gib_h) * 0.5).round();

        Self {
            vp_w: w,
            vp_h: h,
            top_inset_px: inset,
            is_faceplate_2d: true,
            scale,
            unit_s: s,
            deck_rect: [deck_x, deck_y, deck_w, deck_h],
            fascia_rect: [rx, ry, rw, rh],
            cheek_w,
            seam_w,
            header_rule_y,
            meters_rect: [mx, my, mw, mh],
            left_meter_rect,
            right_meter_rect,
            sony_emblem_rect: [sony_x, sony_y, sony_w, sony_h],
            es_badge_rect: [es_x, es_y, es_w, es_h],
            spontaneous_td_rect: [std_x, std_y, std_w, std_h],
            model_decal_rect: [mod_x, mod_y, mod_w, mod_h],
            gibraltar_plaque_rect: [gib_x, gib_y, gib_w, gib_h],
            knobs,
            buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.meters_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.meters_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    /// Maps knob hit-test index to `sonora-app` custom parameter slots:
    /// `0` = ATTENUATOR L (`params[0]`), `1` = ATTENUATOR R (`params[1]`).
    pub fn hit_test_knob(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d {
            return None;
        }
        for (i, k) in self.knobs.iter().enumerate() {
            let dx = px - k[0];
            let dy = py - k[1];
            let hit_r = k[2] + 9.0 * self.unit_s.max(0.7);
            if dx * dx + dy * dy <= hit_r * hit_r {
                return Some(i);
            }
        }
        None
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<(usize, FaceplateButtonCommand)> {
        if !self.is_faceplate_2d {
            return None;
        }
        for (i, b) in self.buttons.iter().enumerate() {
            if px >= b[0] && px <= b[2] && py >= b[1] - 10.0 * self.unit_s && py <= b[3] + 3.0 {
                let cmd = match i {
                    0 => FaceplateButtonCommand::N77PowerStatus,
                    1 => FaceplateButtonCommand::ToggleN77MeterLamp,
                    2 => FaceplateButtonCommand::CycleN77LampDim,
                    3 => FaceplateButtonCommand::ToggleN77RangeX01,
                    4 => FaceplateButtonCommand::ToggleN77PeakHold,
                    _ => return None,
                };
                return Some((i, cmd));
            }
        }
        None
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SonyTaN77EsUniform {
    pub canvas_and_mode: [f32; 4],
    pub deck_rect: [f32; 4],
    pub fascia_rect: [f32; 4],
    pub meters_rect: [f32; 4],
    pub cheek_and_scale: [f32; 4],
    pub sony_emblem_rect: [f32; 4],
    pub es_badge_rect: [f32; 4],
    pub spontaneous_td_rect: [f32; 4],
    pub model_decal_rect: [f32; 4],
    pub gibraltar_plaque_rect: [f32; 4],
    pub optics_and_hover: [f32; 4],
    pub hover_btn_and_audio: [f32; 4],
    pub knobs: [[f32; 4]; 2],
    pub buttons: [[f32; 4]; 5],
    pub btn_states: [[f32; 4]; 5],
    pub cavity_radiance: [[f32; 4]; 4],
}

impl Default for SonyTaN77EsUniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

/// Dedicated static GPU compositor for `hw-ta-n77` (`Sony ES TA-N77ES`).
/// Reuses shared `SONY` and `ES` GPU decal textures via `BrandDecalCache` and seamless optical materials.
pub struct SonyTaN77EsFaceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>,
    decal_es: Arc<DecalTexture>,
    decal_std: Arc<DecalTexture>,
    decal_model: Arc<DecalTexture>,
    decal_gibraltar: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: SonyTaN77EsState,
    hovered_btn: i32,
    hovered_knob: i32,
    active_drag_knob: Option<(usize, f32)>,
    last_knob_click: Option<(std::time::Instant, usize)>,
}

impl SonyTaN77EsFaceplate {
    pub fn new(device: &wgpu::Device, queue: &wgpu::Queue) -> Self {
        let mut cache = BrandDecalCache::new(device);
        let materials = Arc::new(OpticalMaterialPack::load(device, queue));
        Self::new_with_cache(device, queue, &mut cache, &materials)
    }

    pub fn new_with_cache(
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        decal_cache: &mut BrandDecalCache,
        materials: &Arc<OpticalMaterialPack>,
    ) -> Self {
        let tex_entry = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2,
                multisampled: false,
            },
            count: None,
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_ta_n77es_fp_bgl"),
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
                tex_entry(1), // t_disp (live twin incandescent wattmeters)
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(3), // t_silk (1:1 deck-space control silkscreen)
                wgpu::BindGroupLayoutEntry {
                    binding: 4,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(5), // t_decal_sony (shared)
                tex_entry(6), // t_decal_es (shared)
                tex_entry(7), // t_decal_std (SPONTANEOUS TWIN DRIVE)
                tex_entry(8), // t_decal_model (TA-N77ES)
                tex_entry(9), // t_decal_gibraltar (GIBRALTAR CHASSIS plaque)
                wgpu::BindGroupLayoutEntry {
                    binding: 10,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                tex_entry(11), // t_mat_wood
                tex_entry(12), // t_mat_al_black
            ],
        });

        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_sony_ta_n77es_wgsl"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../shaders/faceplate_sony_ta_n77es.wgsl").into(),
            ),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_ta_n77es_fp_pl"),
            bind_group_layouts: &[Some(&bgl)],
            immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_ta_n77es_fp_pipeline"),
            layout: Some(&layout),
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

        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_ta_n77es_fp_uniform"),
            size: std::mem::size_of::<SonyTaN77EsUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
            mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_ta_n77es_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge,
            address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);

        // Reuse shared SONY/ES textures; load only the 3 TA-N77ES-specific decals via BrandDecalCache.
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_es = decal_cache.get_or_load(device, queue, "sony_es_gold_ingot.png");
        let decal_std =
            decal_cache.get_or_load(device, queue, "sony_spontaneous_twin_drive.png");
        let decal_model =
            decal_cache.get_or_load(device, queue, "sony_ta_n77es_model_silk.png");
        let decal_gibraltar =
            decal_cache.get_or_load(device, queue, "sony_gibraltar_chassis_plaque.png");

        Self {
            bgl,
            pipeline,
            uniform_buf,
            sampler,
            decal_sampler,
            decal_sony,
            decal_es,
            decal_std,
            decal_model,
            decal_gibraltar,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_ta_n77es_silk"),
            state: SonyTaN77EsState::default(),
            hovered_btn: -1,
            hovered_knob: -1,
            active_drag_knob: None,
            last_knob_click: None,
        }
    }

    pub fn silk_dimensions(&self) -> (u32, u32) {
        self.silkscreen.dimensions()
    }

    pub fn release_silkscreen(&mut self, device: &wgpu::Device) -> i64 {
        self.silkscreen.release(device)
    }

    pub fn ensure_deck_silkscreen(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        layout: &SonyTaN77EsLayout,
    ) -> i64 {
        let extra = pack_silk_key(
            (layout.fascia_rect[0] - layout.deck_rect[0]).round() as i32,
            (layout.fascia_rect[1] - layout.deck_rect[1]).round() as i32,
        );
        self.silkscreen.ensure_size(
            device,
            queue,
            layout.is_faceplate_2d,
            layout.deck_rect[2],
            layout.deck_rect[3],
            extra,
            |canvas| {
                let dx = layout.deck_rect[0];
                let dy = layout.deck_rect[1];
                let s = layout.unit_s;

                // 5 Tactile Switch labels centered inside caps
                for (i, label) in N77_BTN_LABELS.iter().enumerate() {
                    let b = layout.buttons[i];
                    let max_bw = ((b[2] - b[0]) - 5.0 * s.max(1.0)).max(12.0);
                    let px_sz = if i == 0 { 8.0 * s } else { 7.4 * s };
                    canvas.draw_centered(
                        label,
                        (b[0] + b[2]) * 0.5 - dx,
                        (b[1] + b[3]) * 0.5 - dy,
                        px_sz,
                        0.28 * s,
                        Some(max_bw),
                    );
                }

                // Twin INPUT LEVEL / ATTENUATOR L & R labels + -∞ / 0dB skirt markings
                let kl = layout.knobs[0];
                let kr = layout.knobs[1];
                let mid_k_x = (kl[0] + kr[0]) * 0.5;
                canvas.draw_centered(
                    "INPUT LEVEL",
                    mid_k_x - dx,
                    kl[1] - kl[2] - 11.5 * s - dy,
                    7.8 * s,
                    0.65 * s,
                    None,
                );
                let start_a = -1.25 * std::f32::consts::PI;
                let end_a = 0.25 * std::f32::consts::PI;
                for (ki, lbl) in ["ATTENUATOR L", "ATTENUATOR R"].iter().enumerate() {
                    let k = layout.knobs[ki];
                    canvas.draw_centered(
                        lbl,
                        k[0] - dx,
                        k[1] + k[2] + 14.5 * s - dy,
                        7.6 * s,
                        0.40 * s,
                        None,
                    );
                    let mark_r = k[2] + 13.5 * s;
                    canvas.draw_centered(
                        "-∞",
                        k[0] + start_a.cos() * mark_r - dx,
                        k[1] + start_a.sin() * mark_r + 1.0 * s - dy,
                        8.2 * s,
                        0.2 * s,
                        None,
                    );
                    canvas.draw_centered(
                        "0dB",
                        k[0] + end_a.cos() * (mark_r + 2.0 * s) - dx,
                        k[1] + end_a.sin() * (mark_r + 2.0 * s) + 1.0 * s - dy,
                        7.2 * s,
                        0.15 * s,
                        None,
                    );
                }
            },
        )
    }

    #[allow(clippy::too_many_arguments)]
    pub fn build_uniform(
        &self,
        layout: &SonyTaN77EsLayout,
        state: &SonyTaN77EsState,
        custom_params: [f32; 3],
        audio_energy: f32,
        hovered_knob: i32,
        hovered_btn: i32,
        cavity_radiance: CavityRadiance4,
    ) -> SonyTaN77EsUniform {
        let emerald = [0.220, 0.949, 0.596];
        let amber = [1.00, 0.62, 0.20];

        let dim_g = state.lamp_dim_gain();
        let lamp_trim = custom_params[2].clamp(0.45, 1.12);
        let btn_states = [
            [1.0, emerald[0], emerald[1], emerald[2]],
            [if state.meter_lamp_on { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]],
            [dim_g, amber[0], amber[1], amber[2]],
            [if state.range_x01 { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]],
            [if state.peak_hold_on { 1.0 } else { 0.0 }, amber[0], amber[1], amber[2]],
        ];

        let mut knobs = layout.knobs;
        knobs[0][3] = custom_params[0].clamp(0.0, 1.0);
        knobs[1][3] = custom_params[1].clamp(0.0, 1.0);

        let lamp_spill = if state.meter_lamp_on {
            audio_energy.clamp(0.0, 1.0) * dim_g * lamp_trim
        } else {
            0.0
        };

        SonyTaN77EsUniform {
            canvas_and_mode: [
                layout.vp_w,
                layout.vp_h,
                layout.top_inset_px,
                if layout.is_faceplate_2d { 1.0 } else { 0.0 },
            ],
            deck_rect: layout.deck_rect,
            fascia_rect: layout.fascia_rect,
            meters_rect: layout.meters_rect,
            cheek_and_scale: [layout.cheek_w, layout.seam_w, layout.unit_s, layout.header_rule_y],
            sony_emblem_rect: layout.sony_emblem_rect,
            es_badge_rect: layout.es_badge_rect,
            spontaneous_td_rect: layout.spontaneous_td_rect,
            model_decal_rect: layout.model_decal_rect,
            gibraltar_plaque_rect: layout.gibraltar_plaque_rect,
            optics_and_hover: [
                lamp_spill,
                if state.meter_lamp_on { 1.0 } else { 0.0 },
                dim_g,
                hovered_knob as f32,
            ],
            hover_btn_and_audio: [
                hovered_btn as f32,
                audio_energy.clamp(0.0, 1.0),
                if state.range_x01 { 1.0 } else { 0.0 },
                if state.peak_hold_on { 1.0 } else { 0.0 },
            ],
            knobs,
            buttons: layout.buttons,
            btn_states,
            cavity_radiance,
        }
    }

    pub fn draw(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        enc: &mut wgpu::CommandEncoder,
        hdr_target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        uniform: &SonyTaN77EsUniform,
    ) {
        queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(uniform));
        let bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_ta_n77es_fp_bg"),
            layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: self.uniform_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::TextureView(display_view),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::Sampler(&self.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(self.silkscreen.view()),
                },
                wgpu::BindGroupEntry {
                    binding: 4,
                    resource: wgpu::BindingResource::Sampler(&self.decal_sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 5,
                    resource: wgpu::BindingResource::TextureView(&self.decal_sony.view),
                },
                wgpu::BindGroupEntry {
                    binding: 6,
                    resource: wgpu::BindingResource::TextureView(&self.decal_es.view),
                },
                wgpu::BindGroupEntry {
                    binding: 7,
                    resource: wgpu::BindingResource::TextureView(&self.decal_std.view),
                },
                wgpu::BindGroupEntry {
                    binding: 8,
                    resource: wgpu::BindingResource::TextureView(&self.decal_model.view),
                },
                wgpu::BindGroupEntry {
                    binding: 9,
                    resource: wgpu::BindingResource::TextureView(&self.decal_gibraltar.view),
                },
                wgpu::BindGroupEntry {
                    binding: 10,
                    resource: wgpu::BindingResource::Sampler(&self.materials.sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 11,
                    resource: wgpu::BindingResource::TextureView(&self.materials.santos_rosewood.view),
                },
                wgpu::BindGroupEntry {
                    binding: 12,
                    resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view),
                },
            ],
        });
        let mut pass = enc.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_ta_n77es_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: hdr_target_view,
                depth_slice: None,
                resolve_target: None,
                ops: wgpu::Operations {
                    load: wgpu::LoadOp::Clear(wgpu::Color {
                        r: 0.002,
                        g: 0.002,
                        b: 0.003,
                        a: 1.0,
                    }),
                    store: wgpu::StoreOp::Store,
                },
            })],
            depth_stencil_attachment: None,
            timestamp_writes: None,
            occlusion_query_set: None,
            multiview_mask: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &bg, &[]);
        pass.draw(0..3, 0..1);
    }
}

impl BespokeFaceplate for SonyTaN77EsFaceplate {
    fn preset_id(&self) -> &'static str {
        "hw-ta-n77"
    }

    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonyTaN77EsLayout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }

    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonyTaN77EsLayout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D)
            .meters_rect
    }

    fn display_target_size(
        &self,
        vp_w: u32,
        vp_h: u32,
        top_inset_px: f32,
        mode: PresentationMode,
    ) -> (u32, u32) {
        SonyTaN77EsLayout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }

    fn silk_dimensions(&self) -> (u32, u32) {
        self.silkscreen.dimensions()
    }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare_vp = ctx.mode == PresentationMode::BareSpectrum;
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_ta_n77es_panel(
                self.state.meter_lamp_on,
                self.state.lamp_dim_gain(),
                self.state.range_x01,
                self.state.peak_hold_on,
                is_bare_vp,
            );
        }
        let layout = SonyTaN77EsLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &layout)
    }

    fn release_residency(&mut self, device: &wgpu::Device) -> i64 {
        self.release_silkscreen(device)
    }

    fn apply_preset_params(&mut self, _params: &[(&str, PresetParamValue)]) {}

    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) {
        (if self.state.meter_lamp_on { self.state.lamp_dim_gain() } else { 0.0 }, None)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "range_x01" => self.state.range_x01 = value >= 0.5,
            "meter_lamp_on" => self.state.meter_lamp_on = value >= 0.5,
            "peak_hold_on" => self.state.peak_hold_on = value >= 0.5,
            "lamp_dim_idx" => self.state.lamp_dim_idx = value.round().clamp(0.0, 2.0) as u8,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let layout = SonyTaN77EsLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let knob = layout.hit_test_knob(x_px, y_px);
        let btn = layout.hit_test_button(x_px, y_px).map(|(i, _)| i);
        self.hovered_knob = knob.map(|i| i as i32).unwrap_or(-1);
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        knob.is_some() || btn.is_some()
    }

    fn clear_hover(&mut self) {
        self.hovered_knob = -1;
        self.hovered_btn = -1;
    }

    fn is_dragging(&self) -> bool {
        self.active_drag_knob.is_some()
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let layout = SonyTaN77EsLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(k_idx) = layout.hit_test_knob(x_px, y_px) {
            let is_double = track_knob_click(&mut self.last_knob_click, k_idx);
            let mut effects = Vec::new();
            if is_double {
                effects.push(FaceplateHostEffect::ResetCustomParam(k_idx));
                effects.push(FaceplateHostEffect::SaveConfig);
            } else {
                self.active_drag_knob = Some((k_idx, ctx.custom_param_norms[k_idx]));
            }
            return FaceplateInputOutcome {
                consumed: true,
                effects,
            };
        }

        let Some((_, cmd)) = layout.hit_test_button(x_px, y_px) else {
            return FaceplateInputOutcome::default();
        };
        let flash = match cmd {
            FaceplateButtonCommand::N77PowerStatus => "TA-N77ES POWER ON",
            FaceplateButtonCommand::ToggleN77MeterLamp => {
                let next = !self.state.meter_lamp_on;
                self.state.meter_lamp_on = next;
                if next { "METER LAMP ON" } else { "METER LAMP OFF" }
            }
            FaceplateButtonCommand::CycleN77LampDim => match self.state.cycle_lamp_dim() {
                1 => "LAMP DIM: MID (68%)",
                2 => "LAMP DIM: NIGHT (40%)",
                _ => "LAMP DIM: FULL (100%)",
            },
            FaceplateButtonCommand::ToggleN77RangeX01 => {
                let next = !self.state.range_x01;
                self.state.range_x01 = next;
                if next { "RANGE ×0.1 (27W)" } else { "RANGE ×1 (270W)" }
            }
            FaceplateButtonCommand::ToggleN77PeakHold => {
                let next = !self.state.peak_hold_on;
                self.state.peak_hold_on = next;
                if next { "PEAK HOLD ON" } else { "PEAK HOLD OFF" }
            }
            _ => return FaceplateInputOutcome::default(),
        };
        FaceplateInputOutcome::with_flash(flash, 0.9)
    }

    fn on_pointer_drag(
        &mut self,
        _x_px: f32,
        _y_px: f32,
        dx: f32,
        dy: f32,
        _ctx: &FaceplateHitCtx,
    ) -> FaceplateInputOutcome {
        let Some((k_idx, raw_val)) = self.active_drag_knob else {
            return FaceplateInputOutcome::default();
        };
        let next_v = (raw_val - dy * 0.006 + dx * 0.002).clamp(0.0, 1.0);
        self.active_drag_knob = Some((k_idx, next_v));
        FaceplateInputOutcome {
            consumed: true,
            effects: vec![FaceplateHostEffect::SetCustomParam {
                index: k_idx,
                norm: next_v,
            }],
        }
    }

    fn on_pointer_up(&mut self) {
        self.active_drag_knob = None;
    }

    fn draw(
        &self,
        encoder: &mut wgpu::CommandEncoder,
        target_view: &wgpu::TextureView,
        display_view: &wgpu::TextureView,
        ctx: &FaceplateDrawCtx<'_>,
    ) {
        let layout = SonyTaN77EsLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let u = self.build_uniform(
            &layout,
            &self.state,
            ctx.custom_param_norms,
            ctx.audio_energy,
            self.hovered_knob,
            self.hovered_btn,
            ctx.cavity_radiance,
        );
        self.draw(ctx.device, ctx.queue, encoder, target_view, display_view, &u);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ta_n77es_layout_respects_ratio_all_5_decals_and_hit_tests() {
        let l1080 = SonyTaN77EsLayout::compute(1920, 1080, 56.0, PresentationMode::FrontFaceplate2D);
        let ratio = l1080.deck_rect[2] / l1080.deck_rect[3];
        assert!((ratio - (N77_DECK_REF_W / N77_DECK_REF_H)).abs() < 0.02, "unexpected ratio {ratio}");
        assert!(l1080.deck_rect[2] <= 1920.0 * 0.93);
        assert!(l1080.deck_rect[1] >= 56.0);

        let check_ar = |r: [f32; 4], expected_ar: f32, name: &str| {
            let got = r[2] / r[3];
            assert!(
                (got - expected_ar).abs() < 1.0e-4,
                "{name} aspect mismatch: got={got:.6} expected={expected_ar:.6}"
            );
        };
        check_ar(l1080.sony_emblem_rect, SONY_WORDMARK_AR, "sony");
        check_ar(l1080.es_badge_rect, SONY_ES_INGOT_AR, "es");
        check_ar(l1080.spontaneous_td_rect, SONY_SPONTANEOUS_TD_AR, "spontaneous");
        check_ar(l1080.model_decal_rect, SONY_TA_N77ES_SILK_AR, "model");
        check_ar(l1080.gibraltar_plaque_rect, SONY_GIBRALTAR_PLAQUE_AR, "gibraltar");

        // Header separation
        assert!(
            l1080.spontaneous_td_rect[0] + l1080.spontaneous_td_rect[2] + 64.0
                < l1080.model_decal_rect[0]
        );
        // Lower fascia separation: buttons < gibraltar plaque < attenuator knobs
        assert!(l1080.buttons[4][2] + 24.0 < l1080.gibraltar_plaque_rect[0]);
        assert!(
            l1080.gibraltar_plaque_rect[0] + l1080.gibraltar_plaque_rect[2] + 24.0
                < l1080.knobs[0][0] - l1080.knobs[0][2]
        );

        // Hit-tests
        assert_eq!(l1080.hit_test_knob(l1080.knobs[0][0], l1080.knobs[0][1]), Some(0));
        assert_eq!(l1080.hit_test_knob(l1080.knobs[1][0], l1080.knobs[1][1]), Some(1));
        for (i, expected_cmd) in [
            FaceplateButtonCommand::N77PowerStatus,
            FaceplateButtonCommand::ToggleN77MeterLamp,
            FaceplateButtonCommand::CycleN77LampDim,
            FaceplateButtonCommand::ToggleN77RangeX01,
            FaceplateButtonCommand::ToggleN77PeakHold,
        ]
        .iter()
        .enumerate()
        {
            let b = l1080.buttons[i];
            assert_eq!(
                l1080.hit_test_button((b[0] + b[2]) * 0.5, (b[1] + b[3]) * 0.5),
                Some((i, *expected_cmd))
            );
        }

        // BareSpectrum spans full viewport
        let lbare = SonyTaN77EsLayout::compute(5120, 1440, 56.0, PresentationMode::BareSpectrum);
        assert_eq!(lbare.display_target_size(), (5120, 1440));
    }
}
