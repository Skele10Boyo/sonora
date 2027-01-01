use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_seq_411::{SEQ411_BAND_LABELS, SEQ411_DIMMER_GAINS, SEQ411_NUM_BANDS};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome,
    FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign,
};

pub const SEQ411_DECK_REF_W: f32 = 1140.0;
pub const SEQ411_DECK_REF_H: f32 = 350.0;
pub const SEQ411_NUM_FADERS: usize = 14; // 0..7 Left, 7..14 Right
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_SEQ_411_SILK_AR: f32 = 901.0 / 219.0;

const VFD_MODE_LABELS: [&str; 3] = ["Split RTA + Pips", "Pure Split RTA", "Dual L/R EQ Curve"];

/// Interactive panel-local state for the 1991 `Sony SEQ-411` 14-Fader Graphic Equalizer.
#[derive(Clone, Copy, Debug)]
pub struct SonySeq411State {
    pub l_db: [f32; SEQ411_NUM_BANDS],
    pub r_db: [f32; SEQ411_NUM_BANDS],
    pub eq_on: bool,
    pub tape_monitor: bool,
    pub lr_linked: bool,
    pub vfd_mode: u8,
    pub dimmer_idx: u8,
    pub phosphor_gain: f32,
}

impl Default for SonySeq411State {
    fn default() -> Self {
        Self {
            // Cold-boot all 14 sliders strictly at 0.0 dB center detent.
            l_db: [0.0; SEQ411_NUM_BANDS], r_db: [0.0; SEQ411_NUM_BANDS],
            eq_on: true, tape_monitor: false, lr_linked: true,
            vfd_mode: 0, dimmer_idx: 0, phosphor_gain: 1.00,
        }
    }
}

impl SonySeq411State {
    pub fn dimmer_gain(&self) -> f32 { SEQ411_DIMMER_GAINS[self.dimmer_idx.min(1) as usize] }
    pub fn is_all_flat(&self) -> bool { self.l_db.iter().chain(self.r_db.iter()).all(|v| v.abs() < 0.05) }

    pub fn fader_db(&self, fader_idx: usize) -> f32 {
        if fader_idx < SEQ411_NUM_BANDS { self.l_db[fader_idx] }
        else if fader_idx < SEQ411_NUM_FADERS { self.r_db[fader_idx - SEQ411_NUM_BANDS] }
        else { 0.0 }
    }

    /// Adjusts slider `0..7` (Left) or `7..14` (Right) across `[-10.0, +10.0] dB`.
    /// When `lr_linked == true`, mirrors the opposite channel in unison.
    pub fn set_fader_db(&mut self, fader_idx: usize, db: f32) {
        let v = fin0(db).clamp(-10.0, 10.0);
        if fader_idx < SEQ411_NUM_BANDS {
            self.l_db[fader_idx] = v;
            if self.lr_linked { self.r_db[fader_idx] = v; }
        } else if fader_idx < SEQ411_NUM_FADERS {
            let r = fader_idx - SEQ411_NUM_BANDS;
            self.r_db[r] = v;
            if self.lr_linked { self.l_db[r] = v; }
        }
    }

    pub fn reset_fader_zero(&mut self, fader_idx: usize) { self.set_fader_db(fader_idx, 0.0); }
    pub fn reset_all_flat(&mut self) { self.l_db = [0.0; SEQ411_NUM_BANDS]; self.r_db = [0.0; SEQ411_NUM_BANDS]; }

    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("seq411_phosphor_gain", PresetParamValue::Float(v)) => self.phosphor_gain = fin0(v).clamp(0.45, 1.65),
                ("seq411_fader_pips", PresetParamValue::Choice(i)) => self.vfd_mode = (i as u8).min(2),
                ("seq411_dimmer", PresetParamValue::Choice(i)) => self.dimmer_idx = (i as u8).min(1),
                _ => {}
            }
        }
    }
}

/// Complete pixel-snapped `1140 : 350` (`430 x 90 mm`) symmetrical 14-fader layout for `hw-seq-411`.
#[derive(Clone, Copy, Debug)]
pub struct SonySeq411Layout {
    pub vp_w: f32, pub vp_h: f32, pub top_inset_px: f32, pub is_faceplate_2d: bool,
    pub scale: f32, pub unit_s: f32, pub header_rule_y: f32,
    pub deck_rect: [f32; 4], pub left_bay_rect: [f32; 4], pub right_bay_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4], pub vfd_rect: [f32; 4],
    pub sony_emblem_rect: [f32; 4], pub model_decal_rect: [f32; 4], pub power_led_xy: [f32; 2],
    pub fader_x_centers: [f32; SEQ411_NUM_FADERS],
    pub fader_y_top: f32, pub fader_y_bot: f32, pub fader_cap_w: f32, pub fader_cap_h: f32,
    /// `0=POWER, 1=EQUALIZATION, 2=TAPE/LINE, 3=L·R LINK, 4=DISPLAY, 5=FLAT`.
    pub buttons: [[f32; 4]; 6],
}

impl SonySeq411Layout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let avail_h = (h - inset).max(140.0);
        if mode == PresentationMode::BareSpectrum {
            return Self {
                vp_w: w, vp_h: h, top_inset_px: 0.0, is_faceplate_2d: false, scale: 1.0, unit_s: 1.0, header_rule_y: 0.0,
                deck_rect: [0.0, 0.0, w, h], left_bay_rect: [0.0; 4], right_bay_rect: [0.0; 4],
                vfd_bezel_rect: [0.0, 0.0, w, h], vfd_rect: [0.0, 0.0, w, h],
                sony_emblem_rect: [0.0; 4], model_decal_rect: [0.0; 4], power_led_xy: [0.0; 2],
                fader_x_centers: [0.0; SEQ411_NUM_FADERS], fader_y_top: 0.0, fader_y_bot: 0.0,
                fader_cap_w: 0.0, fader_cap_h: 0.0, buttons: [[0.0; 4]; 6],
            };
        }

        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.80).min(avail_h - 28.0).max(110.0);
        let scale = (max_w / SEQ411_DECK_REF_W).min(max_h / SEQ411_DECK_REF_H);
        let (deck_w, deck_h) = ((SEQ411_DECK_REF_W * scale).round(), (SEQ411_DECK_REF_H * scale).round());
        let (rx, ry) = (((w - deck_w) * 0.5).round(), (inset + (avail_h - deck_h) * 0.50).round().max(inset + 12.0));
        let s = deck_w / SEQ411_DECK_REF_W;
        let (header_cy, header_rule_y) = ((ry + 28.0 * s).round(), (ry + 56.0 * s).round());

        let btn = |x0: f32, y0: f32, bw: f32, bh: f32| {
            let (x, y) = ((rx + x0 * s).round(), (ry + y0 * s).round());
            [x, y, x + (bw * s).round().max(10.0), y + (bh * s).round().max(8.0)]
        };
        let mut buttons = [[0.0_f32; 4]; 6];
        buttons[0] = btn(22.0, 13.0, 38.0, 30.0); // POWER
        let power_led_xy = [(rx + 70.0 * s).round(), header_cy];
        let sony_h = (18.5 * s).round().max(6.0);
        let sony_w = sony_h * SONY_WORDMARK_AR;
        let mod_h = (30.0 * s).round().max(8.0);
        let mod_w = mod_h * SONY_SEQ_411_SILK_AR;

        // Symmetrical 3-zone lower fascia: 7 Left Sliders | Center FL Bridge + 5 Switches | 7 Right Sliders
        let left_bay_rect = [(rx + 22.0 * s).round(), (ry + 66.0 * s).round(), (354.0 * s).round(), (266.0 * s).round()];
        let right_bay_rect = [(rx + 764.0 * s).round(), (ry + 66.0 * s).round(), (354.0 * s).round(), (266.0 * s).round()];
        let (bx, by, bw, bh) = ((rx + 386.0 * s).round(), (ry + 66.0 * s).round(), (368.0 * s).round().max(120.0), (196.0 * s).round().max(72.0));
        let (pad_x, pad_y) = ((7.0 * s).round().max(3.0), (6.0 * s).round().max(3.0));
        let vfd_bezel_rect = [bx, by, bw, bh];
        let vfd_rect = [bx + pad_x, by + pad_y, (bw - 2.0 * pad_x).max(100.0), (bh - 2.0 * pad_y).max(60.0)];
        for k in 0..5 { buttons[1 + k] = btn(386.0 + k as f32 * 75.0, 276.0, 68.0, 28.0); }

        let mut fader_x_centers = [0.0_f32; SEQ411_NUM_FADERS];
        for i in 0..SEQ411_NUM_BANDS {
            fader_x_centers[i] = (rx + (76.0 + i as f32 * 45.0) * s).round();
            fader_x_centers[SEQ411_NUM_BANDS + i] = (rx + (794.0 + i as f32 * 45.0) * s).round();
        }
        Self {
            vp_w: w, vp_h: h, top_inset_px: inset, is_faceplate_2d: true, scale, unit_s: s, header_rule_y,
            deck_rect: [rx, ry, deck_w, deck_h], left_bay_rect, right_bay_rect, vfd_bezel_rect, vfd_rect,
            sony_emblem_rect: [(rx + 88.0 * s).round(), (header_cy - sony_h * 0.5).round(), sony_w, sony_h],
            model_decal_rect: [(rx + deck_w - 24.0 * s - mod_w).round(), (header_cy - mod_h * 0.5).round(), mod_w, mod_h],
            power_led_xy, fader_x_centers,
            fader_y_top: (ry + 102.0 * s).round(), fader_y_bot: (ry + 290.0 * s).round(),
            fader_cap_w: (22.0 * s).round().max(9.0), fader_cap_h: (24.0 * s).round().max(10.0), buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        ((self.vfd_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
         (self.vfd_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX))
    }

    pub fn y_to_db(&self, py: f32) -> f32 {
        let y_zero = 0.5 * (self.fader_y_top + self.fader_y_bot);
        (((y_zero - py) / (self.fader_y_bot - y_zero).max(1.0)) * 10.0).clamp(-10.0, 10.0)
    }

    pub fn hit_test_fader(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d || py < self.fader_y_top - self.fader_cap_h * 0.65 || py > self.fader_y_bot + self.fader_cap_h * 0.65 {
            return None;
        }
        let hw = self.fader_cap_w * 0.72;
        self.fader_x_centers.iter().position(|&fcx| (px - fcx).abs() <= hw)
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d { return None; }
        self.buttons.iter().position(|b| px >= b[0] - 1.5 && px <= b[2] + 1.5 && py >= b[1] - 2.0 && py <= b[3] + 2.0)
    }

    pub fn hit_test_vfd(&self, px: f32, py: f32) -> bool {
        let v = self.vfd_rect;
        self.is_faceplate_2d && px >= v[0] && px <= v[0] + v[2] && py >= v[1] && py <= v[1] + v[3]
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SonySeq411Uniform {
    pub canvas_and_mode: [f32; 4], pub deck_rect: [f32; 4], pub left_bay_rect: [f32; 4],
    pub right_bay_rect: [f32; 4], pub vfd_bezel_rect: [f32; 4], pub vfd_rect: [f32; 4],
    pub seams_and_scale: [f32; 4], // [header_rule_y, unit_s, power_led_x, power_led_y]
    pub sony_emblem_rect: [f32; 4], pub model_decal_rect: [f32; 4],
    pub fader_geom: [f32; 4],      // [y_top, y_bot, cap_w, cap_h]
    pub flags_and_hover: [f32; 4], // [eq_on_01, hover_fader, hover_btn, dimmer_gain]
    pub fader_x: [[f32; 4]; 4], pub fader_db: [[f32; 4]; 4],
    pub buttons: [[f32; 4]; 6], pub btn_states: [[f32; 4]; 6], pub cavity_radiance: [[f32; 4]; 4],
}
impl Default for SonySeq411Uniform { fn default() -> Self { Self::zeroed() } }

fn pack14(vals: &[f32; SEQ411_NUM_FADERS]) -> [[f32; 4]; 4] {
    [[vals[0], vals[1], vals[2], vals[3]], [vals[4], vals[5], vals[6], vals[7]], [vals[8], vals[9], vals[10], vals[11]], [vals[12], vals[13], 0.0, 0.0]]
}

/// Bespoke 2.5D monolithic charcoal-black 14-fader fascia for `hw-seq-411`.
pub struct SonySeq411Faceplate {
    bgl: wgpu::BindGroupLayout, pipeline: wgpu::RenderPipeline, uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler, decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>, decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>, silkscreen: DeckSilkscreenBuffer,
    pub state: SonySeq411State,
    hovered_btn: i32, hovered_fader: i32, drag_fader: Option<usize>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl SonySeq411Faceplate {
    pub fn new_with_cache(
        device: &wgpu::Device, queue: &wgpu::Queue,
        decal_cache: &mut BrandDecalCache, materials: &Arc<OpticalMaterialPack>,
    ) -> Self {
        let vis = wgpu::ShaderStages::FRAGMENT;
        let tex_e = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: vis, count: None,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
            },
        };
        let smp_e = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: vis, count: None, ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_seq_411_fp_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0, visibility: vis, count: None,
                    ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
                },
                tex_e(1), smp_e(2), tex_e(3), smp_e(4), tex_e(5), tex_e(6), smp_e(7), tex_e(8),
            ],
        });
        let scope = device.push_error_scope(wgpu::ErrorFilter::Validation);
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_seq_411_wgsl"), source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/faceplate_seq_411.wgsl").into()),
        });
        let info = pollster::block_on(shader.get_compilation_info());
        if let Some(err) = pollster::block_on(scope.pop()) {
            for m in &info.messages { eprintln!("[WGSL faceplate_seq_411] {:?} at {:?}: {}", m.message_type, m.location, m.message); }
            panic!("WGSL validation failed for faceplate_seq_411: {err}");
        }
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor { label: Some("sonora_seq_411_fp_pl"), bind_group_layouts: &[Some(&bgl)], immediate_size: 0 });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_seq_411_fp_pipeline"), layout: Some(&pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_main"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState {
                module: &shader, entry_point: Some("fs_main"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format: wgpu::TextureFormat::Rgba16Float, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            primitive: wgpu::PrimitiveState::default(), depth_stencil: None,
            multisample: wgpu::MultisampleState::default(), multiview_mask: None, cache: None,
        });
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_seq_411_fp_uniform"), size: std::mem::size_of::<SonySeq411Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_seq_411_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge, address_mode_v: wgpu::AddressMode::ClampToEdge, ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_seq_411_model_silk.png");
        Self {
            bgl, pipeline, uniform_buf, sampler, decal_sampler, decal_sony, decal_model,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_seq_411_silk_r8"),
            state: SonySeq411State::default(),
            hovered_btn: -1, hovered_fader: -1, drag_fader: None, last_click: None,
        }
    }

    pub fn ensure_deck_silkscreen(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, l: &SonySeq411Layout) -> i64 {
        let extra = pack_silk_key((l.vfd_rect[0] - l.deck_rect[0]).round() as i32, (l.fader_y_top - l.deck_rect[1]).round() as i32);
        self.silkscreen.ensure_size(device, queue, l.is_faceplate_2d, l.deck_rect[2], l.deck_rect[3], extra, |c| {
            let (dx, dy, s) = (l.deck_rect[0], l.deck_rect[1], l.unit_s);
            let btn_lbl = |cv: &mut crate::faceplates::DeckSilkscreenCanvas<'_>, i: usize, txt: &str, px: f32, y_off: f32| {
                let b = l.buttons[i];
                let mw = ((b[2] - b[0]) - 5.0 * s.max(1.0)).max(9.0);
                cv.draw_centered(txt, (b[0] + b[2]) * 0.5 - dx, (b[1] + b[3]) * 0.5 + y_off * s - dy, px * s, 0.16 * s, Some(mw));
            };
            btn_lbl(c, 0, "POWER", 5.8, 0.0);
            c.draw_centered("7+7 BAND ILLUMINATED SLIDERS  \u{00b7}  PEAK HOLD SPECTRUM ANALYZER", l.deck_rect[2] * 0.5, 28.0 * s, 6.0 * s, 0.42 * s, Some(520.0 * s));
            c.draw_centered("LEFT CHANNEL", l.left_bay_rect[0] + l.left_bay_rect[2] * 0.5 - dx, 78.0 * s, 6.2 * s, 0.52 * s, None);
            c.draw_centered("RIGHT CHANNEL", l.right_bay_rect[0] + l.right_bay_rect[2] * 0.5 - dx, 78.0 * s, 6.2 * s, 0.52 * s, None);
            for (i, lbl) in SEQ411_BAND_LABELS.iter().enumerate() {
                c.draw_centered(lbl, l.fader_x_centers[i] - dx, 320.0 * s, 6.2 * s, 0.14 * s, Some(38.0 * s));
                c.draw_centered(lbl, l.fader_x_centers[SEQ411_NUM_BANDS + i] - dx, 320.0 * s, 6.2 * s, 0.14 * s, Some(38.0 * s));
            }
            let y_zero = 0.5 * (l.fader_y_top + l.fader_y_bot);
            let half = l.fader_y_bot - y_zero;
            for (db, lbl) in [(10.0, "+10"), (5.0, "+5"), (0.0, "0"), (-5.0, "-5"), (-10.0, "-10")] {
                let ty = y_zero - (db / 10.0) * half - dy;
                c.draw_text(lbl, 55.0 * s, ty, 5.8 * s, 0.08 * s, SilkAlign::Right, Some(28.0 * s));
                c.draw_text(lbl, 1085.0 * s, ty, 5.8 * s, 0.08 * s, SilkAlign::Left, Some(28.0 * s));
            }
            // 5 Center tactile switch legends (+2.8*s clearance below top LED slits) + sub-legends
            btn_lbl(c, 1, "EQUALIZATION", 5.0, 2.8);
            btn_lbl(c, 2, "TAPE / LINE", 5.2, 2.8);
            btn_lbl(c, 3, "L\u{00b7}R LINK", 5.6, 2.8);
            btn_lbl(c, 4, "DISPLAY", 5.6, 2.8);
            btn_lbl(c, 5, "FLAT", 6.0, 2.8);
            for (i, sub) in ["ON / BYPASS", "MONITOR", "STEREO / INDEP", "MODE / DIM", "RESET 0 dB"].iter().enumerate() {
                let b = l.buttons[1 + i];
                c.draw_centered(sub, (b[0] + b[2]) * 0.5 - dx, 320.0 * s, 4.9 * s, 0.18 * s, Some(68.0 * s));
            }
        })
    }

    pub fn build_uniform(&self, l: &SonySeq411Layout, rad: CavityRadiance4) -> SonySeq411Uniform {
        let (ruby, amber, em, mint) = ([1.000, 0.231, 0.157], [1.000, 0.353, 0.149], [0.180, 0.961, 0.580], [0.239, 0.961, 0.808]);
        let st = &self.state;
        let bs = [
            [1.0, em[0], em[1], em[2]],
            [f32::from(st.eq_on), ruby[0], ruby[1], ruby[2]],
            [f32::from(st.tape_monitor), amber[0], amber[1], amber[2]],
            [f32::from(st.lr_linked), em[0], em[1], em[2]],
            [if st.vfd_mode != 0 { 0.95 } else { 0.45 }, mint[0], mint[1], mint[2]],
            [if st.is_all_flat() { 0.80 } else { 0.0 }, em[0], em[1], em[2]],
        ];
        let mut dbs = [0.0_f32; SEQ411_NUM_FADERS];
        for i in 0..SEQ411_NUM_BANDS { dbs[i] = st.l_db[i]; dbs[SEQ411_NUM_BANDS + i] = st.r_db[i]; }
        SonySeq411Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, f32::from(l.is_faceplate_2d)],
            deck_rect: l.deck_rect, left_bay_rect: l.left_bay_rect, right_bay_rect: l.right_bay_rect,
            vfd_bezel_rect: l.vfd_bezel_rect, vfd_rect: l.vfd_rect,
            seams_and_scale: [l.header_rule_y, l.unit_s, l.power_led_xy[0], l.power_led_xy[1]],
            sony_emblem_rect: l.sony_emblem_rect, model_decal_rect: l.model_decal_rect,
            fader_geom: [l.fader_y_top, l.fader_y_bot, l.fader_cap_w, l.fader_cap_h],
            flags_and_hover: [f32::from(st.eq_on), self.hovered_fader as f32, self.hovered_btn as f32, st.dimmer_gain()],
            fader_x: pack14(&l.fader_x_centers), fader_db: pack14(&dbs),
            buttons: l.buttons, btn_states: bs, cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for SonySeq411Faceplate {
    fn preset_id(&self) -> &'static str { "hw-seq-411" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] { SonySeq411Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] { SonySeq411Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) { SonySeq411Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size() }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) { (self.state.dimmer_gain(), None) }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) { self.state.apply_tune_params(params); }
    fn clear_hover(&mut self) { self.hovered_btn = -1; self.hovered_fader = -1; }
    fn is_dragging(&self) -> bool { self.drag_fader.is_some() }
    fn on_pointer_up(&mut self) { self.drag_fader = None; }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_seq_411_panel(
                self.state.l_db, self.state.r_db, self.state.eq_on, self.state.tape_monitor,
                self.state.lr_linked, self.state.vfd_mode, self.state.dimmer_gain(), self.state.phosphor_gain, is_bare,
            );
        }
        let l = SonySeq411Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "eq_on" => self.state.eq_on = value >= 0.5,
            "tape_monitor" => self.state.tape_monitor = value >= 0.5,
            "lr_linked" => self.state.lr_linked = value >= 0.5,
            "vfd_mode" => self.state.vfd_mode = value.round().clamp(0.0, 2.0) as u8,
            "dimmer_idx" => self.state.dimmer_idx = value.round().clamp(0.0, 1.0) as u8,
            "phosphor_gain" => self.state.phosphor_gain = fin0(value).clamp(0.45, 1.65),
            "flat" if value >= 0.5 => self.state.reset_all_flat(),
            k if k.starts_with('l') && k.len() == 2 => {
                if let Ok(bi) = k[1..].parse::<usize>() { if bi < SEQ411_NUM_BANDS { self.state.l_db[bi] = fin0(value).clamp(-10.0, 10.0); } }
            }
            k if k.starts_with('r') && k.len() == 2 => {
                if let Ok(bi) = k[1..].parse::<usize>() { if bi < SEQ411_NUM_BANDS { self.state.r_db[bi] = fin0(value).clamp(-10.0, 10.0); } }
            }
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = SonySeq411Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let (fd, bt) = (l.hit_test_fader(x_px, y_px), l.hit_test_button(x_px, y_px));
        self.hovered_fader = fd.map(|i| i as i32).unwrap_or(-1);
        self.hovered_btn = bt.map(|i| i as i32).unwrap_or(-1);
        fd.is_some() || bt.is_some() || l.hit_test_vfd(x_px, y_px)
    }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonySeq411Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(fi) = l.hit_test_fader(x_px, y_px) {
            let (ch, band) = (if fi < SEQ411_NUM_BANDS { "L" } else { "R" }, SEQ411_BAND_LABELS[fi % SEQ411_NUM_BANDS]);
            if track_knob_click(&mut self.last_click, fi) {
                self.state.reset_fader_zero(fi); self.drag_fader = None;
                return FaceplateInputOutcome::with_flash(format!("{ch} {band} Hz \u{00b7} 0.0 dB"), 1.2);
            }
            self.state.set_fader_db(fi, l.y_to_db(y_px)); self.drag_fader = Some(fi);
            return FaceplateInputOutcome::consumed();
        }
        if l.hit_test_vfd(x_px, y_px) {
            self.state.vfd_mode = (self.state.vfd_mode + 1) % 3;
            return FaceplateInputOutcome {
                consumed: true,
                effects: vec![
                    FaceplateHostEffect::SyncChoiceParam { param_id: "seq411_fader_pips", choice_idx: self.state.vfd_mode as usize },
                    FaceplateHostEffect::StatusFlash { message: format!("FL DISPLAY \u{00b7} {}", VFD_MODE_LABELS[self.state.vfd_mode as usize]), duration_sec: 1.3 },
                ],
            };
        }
        let Some(bi) = l.hit_test_button(x_px, y_px) else { return FaceplateInputOutcome::default(); };
        let mut effects = Vec::new();
        let msg = match bi {
            0 => "SONY SEQ-411 \u{00b7} POWER ON".to_string(),
            1 => { self.state.eq_on = !self.state.eq_on; format!("EQUALIZATION \u{00b7} {}", if self.state.eq_on { "ON" } else { "BYPASS" }) }
            2 => { self.state.tape_monitor = !self.state.tape_monitor; format!("MONITOR \u{00b7} {}", if self.state.tape_monitor { "TAPE" } else { "LINE" }) }
            3 => { self.state.lr_linked = !self.state.lr_linked; format!("SLIDERS \u{00b7} {}", if self.state.lr_linked { "L\u{00b7}R LINKED" } else { "INDEPENDENT" }) }
            4 => {
                if track_knob_click(&mut self.last_click, 104) {
                    self.state.dimmer_idx ^= 1;
                    effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "seq411_dimmer", choice_idx: self.state.dimmer_idx as usize });
                    format!("DIMMER \u{00b7} {}%", [100, 70][self.state.dimmer_idx as usize])
                } else {
                    self.state.vfd_mode = (self.state.vfd_mode + 1) % 3;
                    effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "seq411_fader_pips", choice_idx: self.state.vfd_mode as usize });
                    format!("FL DISPLAY \u{00b7} {}", VFD_MODE_LABELS[self.state.vfd_mode as usize])
                }
            }
            5 => { self.state.reset_all_flat(); "FLAT \u{00b7} ALL 14 SLIDERS RESET (0.0 dB)".to_string() }
            _ => return FaceplateInputOutcome::default(),
        };
        effects.push(FaceplateHostEffect::StatusFlash { message: msg, duration_sec: 1.4 });
        FaceplateInputOutcome { consumed: true, effects }
    }

    fn on_pointer_drag(&mut self, _x_px: f32, y_px: f32, _dx: f32, _dy: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let Some(fi) = self.drag_fader else { return FaceplateInputOutcome::default(); };
        let l = SonySeq411Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.state.set_fader_db(fi, l.y_to_db(y_px));
        FaceplateInputOutcome::consumed()
    }

    fn draw(&self, encoder: &mut wgpu::CommandEncoder, target_view: &wgpu::TextureView, display_view: &wgpu::TextureView, ctx: &FaceplateDrawCtx<'_>) {
        let l = SonySeq411Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        ctx.queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&self.build_uniform(&l, ctx.cavity_radiance)));
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_seq_411_fp_bg"), layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(display_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(self.silkscreen.view()) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&self.decal_sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.decal_sony.view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&self.decal_model.view) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::Sampler(&self.materials.sampler) },
                wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_seq_411_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target_view, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color { r: 0.002, g: 0.002, b: 0.003, a: 1.0 }), store: wgpu::StoreOp::Store },
            })],
            depth_stencil_attachment: None, timestamp_writes: None, occlusion_query_set: None, multiview_mask: None,
        });
        pass.set_pipeline(&self.pipeline);
        pass.set_bind_group(0, &bg, &[]);
        pass.draw(0..3, 0..1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn overlaps(a: [f32; 4], b: [f32; 4]) -> bool { a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1] }
    fn rect_aabb(r: [f32; 4]) -> [f32; 4] { [r[0], r[1], r[0] + r[2], r[1] + r[3]] }

    #[test]
    fn seq_411_layout_zero_overlap_and_exact_decal_ar() {
        for (vw, vh) in [(1920, 1080), (5120, 1440), (2559, 1440), (5120, 420)] {
            let l = SonySeq411Layout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            let (vfd_b, deck_b) = (rect_aabb(l.vfd_bezel_rect), rect_aabb(l.deck_rect));
            for i in 0..6 {
                let b = l.buttons[i];
                assert!(b[0] >= deck_b[0] && b[2] <= deck_b[2] && b[1] >= deck_b[1] && b[3] <= deck_b[3], "{vw}x{vh} btn {i} out");
                assert!(!overlaps(b, vfd_b), "{vw}x{vh} btn {i} hits VFD");
                for j in (i + 1)..6 { assert!(!overlaps(b, l.buttons[j]), "{vw}x{vh} btn {i} hits {j}"); }
            }
            for fi in 0..SEQ411_NUM_FADERS {
                let fcx = l.fader_x_centers[fi];
                let fb = [fcx - l.fader_cap_w * 0.5, l.fader_y_top - l.fader_cap_h * 0.5, fcx + l.fader_cap_w * 0.5, l.fader_y_bot + l.fader_cap_h * 0.5];
                assert!(!overlaps(fb, vfd_b), "{vw}x{vh} fader {fi} hits VFD");
                for bi in 0..6 { assert!(!overlaps(fb, l.buttons[bi]), "{vw}x{vh} fader {fi} hits btn {bi}"); }
            }
            assert!(((l.sony_emblem_rect[2] / l.sony_emblem_rect[3]) - SONY_WORDMARK_AR).abs() < 0.02);
            assert!(((l.model_decal_rect[2] / l.model_decal_rect[3]) - SONY_SEQ_411_SILK_AR).abs() < 0.02);
        }
        assert_eq!(std::mem::size_of::<SonySeq411Uniform>() % 16, 0);
    }

    #[test]
    fn seq_411_lr_link_independent_drag_double_click_flat_and_bypass() {
        let mut st = SonySeq411State::default();
        assert!(st.eq_on && st.lr_linked && !st.tape_monitor && st.is_all_flat());
        st.set_fader_db(1, 7.5); assert_eq!((st.l_db[1], st.r_db[1]), (7.5, 7.5));
        st.set_fader_db(10, -12.0); assert_eq!((st.l_db[3], st.r_db[3]), (-10.0, -10.0));
        st.lr_linked = false;
        st.set_fader_db(0, 6.0); st.set_fader_db(7, -4.5);
        assert_eq!((st.l_db[0], st.r_db[0]), (6.0, -4.5));
        st.reset_fader_zero(0); assert_eq!((st.l_db[0], st.r_db[0]), (0.0, -4.5));
        st.lr_linked = true; st.reset_fader_zero(1); assert_eq!((st.l_db[1], st.r_db[1]), (0.0, 0.0));
        st.reset_all_flat(); assert!(st.is_all_flat());
        st.set_fader_db(2, 5.0); st.eq_on = false; assert!(!st.eq_on && st.l_db[2] == 5.0);
    }
}
