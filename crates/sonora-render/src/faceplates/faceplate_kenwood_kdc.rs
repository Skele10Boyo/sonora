use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::materials::OpticalMaterialPack;
use crate::faceplates::{
    track_knob_click, BespokeFaceplate, DeckSilkscreenBuffer, FaceplateDrawCtx,
    FaceplateHitCtx, FaceplateHostEffect, FaceplateInputOutcome, FaceplatePrepareCtx, SilkAlign,
    SilkArrowDir,
};

/// Single-DIN (`944 : 282 ~ 3.35 : 1`) orthographic framing matched 1:1 with `Alpine CDA-9887`.
pub const KDCX969_DECK_REF_W: f32 = 944.0;
pub const KDCX969_DECK_REF_H: f32 = 282.0;
pub const KENWOOD_BADGE_AR: f32 = 748.0 / 146.0;
pub const EXCELON_BADGE_AR: f32 = 1102.0 / 308.0;

/// Authentic Kenwood System Q-EX 3-band EQ curves `[Bass 80Hz, Mid 1kHz, Treble 12.5kHz]` in dB.
pub const SYS_Q_PRESETS_DB: [[f32; 3]; 6] = [
    [0.0, 0.0, 0.0],
    [5.0, -1.0, 4.0],
    [3.0, 1.0, 3.0],
    [2.0, 0.0, 2.0],
    [6.0, 1.0, 5.0],
    [3.0, 2.0, 4.0],
];
pub const SYS_Q_LABELS: [&str; 6] = ["FLAT", "ROCK", "POPS", "EASY", "TOP 40", "JAZZ"];
pub const DISP_MODE_LABELS: [&str; 4] = [
    "3D WATERFALL", "G-ANALYZER TWIN", "64-COL SKYLINE", "SYS Q-EX / E's+",
];
pub const SRS_WOW_LABELS: [&str; 3] = ["OFF", "LOW", "HIGH"];
pub const BMS_LABELS: [&str; 4] = ["+0dB", "+6dB", "+12dB", "+18dB"];
pub const ES_XOVER_LABELS: [&str; 3] = ["THRU", "80Hz", "120Hz"];

/// Interactive panel-local state for `car-kenwood-kdc` (`Kenwood eXcelon KDC-X969`).
#[derive(Clone, Copy, Debug)]
pub struct KenwoodKdcState {
    pub volume_norm: f32,
    pub att_active: bool,
    pub illum_mode: u8,
    pub disp_mode: u8,
    pub dimmer_on: bool,
    pub sys_q_preset: u8,
    pub user_tone_db: [f32; 3],
    pub user_q_active: bool,
    pub srs_wow_mode: u8,
    pub bms_boost_step: u8,
    pub es_xover_mode: u8,
    last_tune_disp: usize,
    last_tune_illum: usize,
}

impl Default for KenwoodKdcState {
    fn default() -> Self {
        Self {
            volume_norm: 0.74, att_active: false, illum_mode: 0, disp_mode: 0, dimmer_on: false,
            sys_q_preset: 0, user_tone_db: [0.0; 3], user_q_active: false,
            srs_wow_mode: 0, bms_boost_step: 0, es_xover_mode: 0,
            last_tune_disp: 0, last_tune_illum: 0,
        }
    }
}

impl KenwoodKdcState {
    pub fn vol_step(&self) -> u8 { (fin0(self.volume_norm).clamp(0.0, 1.0) * 35.0).round() as u8 }
    pub fn fl_brightness(&self) -> f32 { if self.dimmer_on { 0.62 } else { 1.0 } }
    pub fn illum_rgb(&self) -> [f32; 3] {
        if self.illum_mode == 1 { [0.204, 0.827, 0.600] } else { [0.957, 0.247, 0.369] }
    }
    pub fn effective_tone_db(&self) -> [f32; 3] {
        let base = SYS_Q_PRESETS_DB[self.sys_q_preset.min(5) as usize];
        [
            (base[0] + self.user_tone_db[0]).clamp(-8.0, 8.0),
            (base[1] + self.user_tone_db[1]).clamp(-8.0, 8.0),
            (base[2] + self.user_tone_db[2]).clamp(-8.0, 8.0),
        ]
    }
    pub fn q_ex_label(&self) -> &'static str {
        if self.user_q_active { "USER" } else { SYS_Q_LABELS[self.sys_q_preset.min(5) as usize] }
    }
    pub fn reset_flat(&mut self) {
        self.sys_q_preset = 0;
        self.user_tone_db = [0.0; 3];
        self.user_q_active = false;
        self.srs_wow_mode = 0;
        self.bms_boost_step = 0;
        self.es_xover_mode = 0;
    }
    pub fn toggle_att(&mut self) -> bool { self.att_active = !self.att_active; self.att_active }
    pub fn toggle_illum(&mut self) -> u8 {
        self.illum_mode = if self.illum_mode == 0 { 1 } else { 0 };
        self.last_tune_illum = self.illum_mode as usize;
        self.illum_mode
    }
    pub fn toggle_dimmer(&mut self) -> bool { self.dimmer_on = !self.dimmer_on; self.dimmer_on }
    pub fn step_disp_mode(&mut self, forward: bool) -> u8 {
        self.disp_mode = if forward { (self.disp_mode + 1) % 4 } else { (self.disp_mode + 3) % 4 };
        self.last_tune_disp = self.disp_mode as usize;
        self.disp_mode
    }
    pub fn cycle_sys_q(&mut self) -> u8 {
        self.sys_q_preset = (self.sys_q_preset + 1) % 6;
        self.user_tone_db = [0.0; 3];
        self.user_q_active = false;
        self.sys_q_preset
    }
    pub fn cycle_srs_wow(&mut self) -> u8 { self.srs_wow_mode = (self.srs_wow_mode + 1) % 3; self.srs_wow_mode }
    pub fn cycle_bms(&mut self) -> u8 { self.bms_boost_step = (self.bms_boost_step + 1) % 4; self.bms_boost_step }
    pub fn cycle_es_xover(&mut self) -> u8 { self.es_xover_mode = (self.es_xover_mode + 1) % 3; self.es_xover_mode }
    pub fn nudge_treble_db(&mut self, delta: f32) -> f32 {
        let base_t = SYS_Q_PRESETS_DB[self.sys_q_preset.min(5) as usize][2];
        let next_eff = (base_t + self.user_tone_db[2] + fin0(delta)).clamp(-8.0, 8.0);
        self.user_tone_db[2] = (next_eff - base_t).clamp(-8.0, 8.0);
        self.user_q_active = true;
        next_eff
    }
    pub fn apply_tune_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("kdc_disp_mode", PresetParamValue::Choice(i)) if i.min(3) != self.last_tune_disp => {
                    self.last_tune_disp = i.min(3);
                    self.disp_mode = self.last_tune_disp as u8;
                }
                ("kdc_illum", PresetParamValue::Choice(i)) if i.min(1) != self.last_tune_illum => {
                    self.last_tune_illum = i.min(1);
                    self.illum_mode = self.last_tune_illum as u8;
                }
                _ => {}
            }
        }
    }
}

/// Exact integer-snapped Single-DIN (`944 : 282 ~ 3.35 : 1`) 3D MASK layout for `car-kenwood-kdc`.
#[derive(Clone, Copy, Debug)]
pub struct KenwoodKdcLayout {
    pub vp_w: f32, pub vp_h: f32, pub top_inset_px: f32, pub is_faceplate_2d: bool,
    pub unit_s: f32, pub hinge_y: f32,
    pub deck_rect: [f32; 4], pub upper_leaf: [f32; 4], pub lower_skirt: [f32; 4],
    pub crimson_wing: [f32; 4], pub kenwood_badge_rect: [f32; 4], pub excelon_badge_rect: [f32; 4],
    pub fl_bezel_rect: [f32; 4], pub fl_rect: [f32; 4],
    pub knob_vol: [f32; 4], pub rocker_circle: [f32; 4],
    /// `0=ATT`, `1=ILLUM`, `2..=7=Soft Keys 1..6`, `8=DISP`, `9=DIM`.
    pub buttons: [[f32; 4]; 10],
}

impl KenwoodKdcLayout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let avail_h = (h - inset).max(160.0);
        if mode == PresentationMode::BareSpectrum {
            return Self {
                vp_w: w, vp_h: h, top_inset_px: 0.0, is_faceplate_2d: false, unit_s: 1.0, hinge_y: 0.0,
                deck_rect: [0.0, 0.0, w, h], upper_leaf: [0.0, 0.0, w, h],
                lower_skirt: [0.0; 4], crimson_wing: [0.0; 4],
                kenwood_badge_rect: [0.0; 4], excelon_badge_rect: [0.0; 4],
                fl_bezel_rect: [0.0, 0.0, w, h], fl_rect: [0.0, 0.0, w, h],
                knob_vol: [0.0; 4], rocker_circle: [0.0; 4], buttons: [[0.0; 4]; 10],
            };
        }
        // Exact framing parity with AlpineCda9887Layout for 1:1 Dual-Bay alignment.
        let max_w = (w * 0.91).min((w - 32.0).max(240.0)).max(240.0);
        let h_frac = if w / avail_h > 2.6 { 0.392 } else { 0.455 };
        let max_h = (avail_h * h_frac).min((avail_h - 28.0).max(96.0)).max(96.0);
        let scale = (max_w / KDCX969_DECK_REF_W).min(max_h / KDCX969_DECK_REF_H);
        let dw = (KDCX969_DECK_REF_W * scale).round().max(120.0);
        let dh = (KDCX969_DECK_REF_H * scale).round().max(60.0);
        let dx = ((w - dw) * 0.5).round();
        let dy = (inset + (avail_h - dh) * 0.50).round().max(inset + 12.0);
        let s = dw / KDCX969_DECK_REF_W;
        let r = |x: f32, y: f32, rw: f32, rh: f32| [(dx + x * s).round(), (dy + y * s).round(), (rw * s).round(), (rh * s).round()];
        let mb = |x0: f32, y0: f32, x1: f32, y1: f32| [(dx + x0 * s).round(), (dy + y0 * s).round(), (dx + x1 * s).round(), (dy + y1 * s).round()];

        let kw_h = (19.0 * s).round().max(7.0);
        let kw_w = kw_h * KENWOOD_BADGE_AR;
        let kw_x = (dx + 24.0 * s).round();
        let ex_h = (23.0 * s).round().max(8.0);
        let ex_x = (kw_x + kw_w + 12.0 * s).round();
        Self {
            vp_w: w, vp_h: h, top_inset_px: inset, is_faceplate_2d: true, unit_s: s,
            hinge_y: (dy + 215.5 * s).round(),
            deck_rect: [dx, dy, dw, dh],
            upper_leaf: r(12.0, 10.0, 920.0, 204.0),
            lower_skirt: r(12.0, 217.0, 920.0, 55.0),
            crimson_wing: r(154.0, 48.0, 18.0, 156.0),
            kenwood_badge_rect: [kw_x, (dy + 18.0 * s).round(), kw_w, kw_h],
            excelon_badge_rect: [ex_x, (dy + 16.0 * s).round(), ex_h * EXCELON_BADGE_AR, ex_h],
            fl_bezel_rect: r(174.0, 48.0, 594.0, 156.0),
            fl_rect: [(dx + 183.0 * s).round(), (dy + 56.0 * s).round(), (576.0 * s).round().max(128.0), (140.0 * s).round().max(64.0)],
            knob_vol: [(dx + 84.0 * s).round(), (dy + 105.0 * s).round(), (36.0 * s).round().max(11.0), 0.74],
            rocker_circle: [(dx + 828.0 * s).round(), (dy + 130.0 * s).round(), (34.0 * s).round().max(11.0), 0.0],
            buttons: [
                mb(24.0, 168.0, 81.0, 202.0),   mb(87.0, 168.0, 144.0, 202.0),
                mb(232.0, 225.0, 312.0, 263.0), mb(321.0, 225.0, 401.0, 263.0),
                mb(410.0, 225.0, 490.0, 263.0), mb(499.0, 225.0, 579.0, 263.0),
                mb(588.0, 225.0, 668.0, 263.0), mb(677.0, 225.0, 757.0, 263.0),
                mb(858.0, 50.0, 920.0, 80.0),   mb(858.0, 180.0, 920.0, 210.0),
            ],
        }
    }
    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.fl_rect[2].round() as u32).clamp(128, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.fl_rect[3].round() as u32).clamp(64, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }
    pub fn hit_test_knob(&self, px: f32, py: f32) -> bool {
        if !self.is_faceplate_2d { return false; }
        let (dx, dy, r) = (px - self.knob_vol[0], py - self.knob_vol[1], self.knob_vol[2] + 6.0 * self.unit_s);
        dx * dx + dy * dy <= r * r
    }
    /// Rocker quadrant: `0=Up(+)`, `1=Down(-)`, `2=Left(|<<)`, `3=Right(>>|)`.
    pub fn hit_test_rocker(&self, px: f32, py: f32) -> Option<u8> {
        if !self.is_faceplate_2d { return None; }
        let (dx, dy, r) = (px - self.rocker_circle[0], py - self.rocker_circle[1], self.rocker_circle[2]);
        let dist = (dx * dx + dy * dy).sqrt();
        if dist < r * 0.28 || dist > r + 4.0 * self.unit_s { return None; }
        Some(if dy.abs() >= dx.abs() { u8::from(dy >= 0.0) } else { if dx < 0.0 { 2 } else { 3 } })
    }
    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d { return None; }
        self.buttons.iter().position(|b| px >= b[0] && px <= b[2] && py >= b[1] && py <= b[3])
    }
    pub fn hit_test_fl(&self, px: f32, py: f32) -> bool {
        let f = self.fl_bezel_rect;
        self.is_faceplate_2d && px >= f[0] && px <= f[0] + f[2] && py >= f[1] && py <= f[1] + f[3]
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Default, Pod, Zeroable)]
pub struct KenwoodKdcUniform {
    pub canvas_and_mode: [f32; 4], pub deck_rect: [f32; 4], pub upper_leaf: [f32; 4],
    pub lower_skirt: [f32; 4], pub crimson_wing: [f32; 4],
    pub kenwood_badge_rect: [f32; 4], pub excelon_badge_rect: [f32; 4],
    pub fl_bezel_rect: [f32; 4], pub fl_rect: [f32; 4],
    pub knob_vol: [f32; 4], pub rocker_circle: [f32; 4],
    pub optics: [f32; 4], pub state_a: [f32; 4], pub interact: [f32; 4],
    pub buttons: [[f32; 4]; 10], pub btn_active: [[f32; 4]; 3], pub cavity_radiance: [[f32; 4]; 4],
}

pub struct KenwoodKdcFaceplate {
    bgl: wgpu::BindGroupLayout,
    pipeline: wgpu::RenderPipeline,
    uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler,
    decal_sampler: wgpu::Sampler,
    decal_kenwood: Arc<DecalTexture>,
    decal_excelon: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>,
    silkscreen: DeckSilkscreenBuffer,
    pub state: KenwoodKdcState,
    hovered_btn: i32,
    hovered_knob: i32,
    hovered_rocker: i32,
    active_drag_knob: Option<f32>,
    last_click: Option<(std::time::Instant, usize)>,
}

impl KenwoodKdcFaceplate {
    pub fn new_with_cache(
        device: &wgpu::Device, queue: &wgpu::Queue,
        decal_cache: &mut BrandDecalCache, materials: &Arc<OpticalMaterialPack>,
    ) -> Self {
        let vis = wgpu::ShaderStages::FRAGMENT;
        let tex = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: vis, count: None,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
            },
        };
        let smp = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: vis, count: None,
            ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        };
        let ubo = wgpu::BindGroupLayoutEntry {
            binding: 0, visibility: vis, count: None,
            ty: wgpu::BindingType::Buffer { ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None },
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_kdcx969_fp_bgl"),
            entries: &[ubo, tex(1), smp(2), tex(3), smp(4), tex(5), tex(6), smp(7), tex(8), tex(9)],
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_kenwood_kdc_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/faceplate_kenwood_kdc.wgsl").into()),
        });
        let pl = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_kdcx969_fp_pl"), bind_group_layouts: &[Some(&bgl)], immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_kdcx969_fp_pipeline"), layout: Some(&pl),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_main"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState {
                module: &shader, entry_point: Some("fs_main"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format: wgpu::TextureFormat::Rgba16Float, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            primitive: wgpu::PrimitiveState::default(),
            depth_stencil: None, multisample: wgpu::MultisampleState::default(), multiview_mask: None, cache: None,
        });
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_kdcx969_fp_uniform"),
            size: std::mem::size_of::<KenwoodKdcUniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_kdcx969_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear, mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge, address_mode_v: wgpu::AddressMode::ClampToEdge, ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_kenwood = decal_cache.get_or_load(device, queue, "kenwood_red_triangle_metal.png");
        let decal_excelon = decal_cache.get_or_load(device, queue, "kenwood_excelon_dsp_badge.png");
        Self {
            bgl, pipeline, uniform_buf, sampler, decal_sampler, decal_kenwood, decal_excelon,
            materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_kdcx969_silk_r8"),
            state: KenwoodKdcState::default(),
            hovered_btn: -1, hovered_knob: -1, hovered_rocker: -1,
            active_drag_knob: None, last_click: None,
        }
    }

    fn ensure_silkscreen(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, l: &KenwoodKdcLayout) -> i64 {
        let key = 0x4B44_4358_3936_3901_u64;
        self.silkscreen.ensure_size(device, queue, l.is_faceplate_2d, l.deck_rect[2], l.deck_rect[3], key, |c| {
            let (dx, dy, s) = (l.deck_rect[0], l.deck_rect[1], l.unit_s);
            c.draw_text("KDC-X969  //  3D MASK  \u{00b7}  QUAD 1-BIT DAC  \u{00b7}  SRS WOW", 918.0 * s, 27.5 * s, 7.6 * s, 0.45 * s, SilkAlign::Right, Some(640.0 * s));
            c.draw_text("PUSH AUD / VOL", l.knob_vol[0] - dx, 155.0 * s, 6.2 * s, 0.36 * s, SilkAlign::Center, Some(122.0 * s));
            c.draw_text("3D MASK  //  SYSTEM Q-EX", 24.0 * s, 244.0 * s, 7.2 * s, 0.40 * s, SilkAlign::Left, Some(198.0 * s));
            const BTN_LABELS: [&str; 10] = ["ATT", "ILLUM", "1 \u{00b7} FLAT", "2", "3", "4", "5", "6 / RTN", "DISP", "DIM"];
            for (bi, lbl) in BTN_LABELS.iter().enumerate() {
                let b = l.buttons[bi];
                let (cy_off, fpx) = if (2..=7).contains(&bi) { (2.5 * s, 8.4 * s) } else { (3.0 * s, 7.6 * s) };
                c.draw_text(lbl, (b[0] + b[2]) * 0.5 - dx, (b[1] + b[3]) * 0.5 - dy + cy_off, fpx, 0.28 * s, SilkAlign::Center, Some((b[2] - b[0] - 8.0 * s).max(20.0)));
            }
            let (rx, ry, rr, ar) = (l.rocker_circle[0] - dx, l.rocker_circle[1] - dy, l.rocker_circle[2], (4.2 * s).max(2.0));
            let off = rr * 0.65;
            c.draw_arrow_triangle(rx, ry - off, ar, SilkArrowDir::Up);
            c.draw_arrow_triangle(rx, ry + off, ar, SilkArrowDir::Down);
            c.draw_arrow_triangle(rx - off, ry, ar, SilkArrowDir::Left);
            c.draw_arrow_triangle(rx + off, ry, ar, SilkArrowDir::Right);
            c.draw_text("Q+", rx, ry - rr - 8.0 * s, 6.0 * s, 0.25 * s, SilkAlign::Center, Some(48.0 * s));
            c.draw_text("Q-", rx, ry + rr + 8.0 * s, 6.0 * s, 0.25 * s, SilkAlign::Center, Some(48.0 * s));
        })
    }

    fn btn_active_packed(&self) -> [[f32; 4]; 3] {
        let on = |b: bool| if b { 1.0 } else { 0.0 };
        let is_flat = !self.state.user_q_active && self.state.sys_q_preset == 0 && self.state.srs_wow_mode == 0 && self.state.bms_boost_step == 0 && self.state.es_xover_mode == 0;
        [
            [on(self.state.att_active), 1.0, on(is_flat), on(self.state.disp_mode > 0)],
            [on(self.state.sys_q_preset > 0 || self.state.user_q_active), on(self.state.srs_wow_mode > 0), on(self.state.bms_boost_step > 0), on(self.state.es_xover_mode > 0)],
            [on(self.state.disp_mode > 0), on(self.state.dimmer_on), 0.0, 0.0],
        ]
    }
}

impl BespokeFaceplate for KenwoodKdcFaceplate {
    fn preset_id(&self) -> &'static str { "car-kenwood-kdc" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        KenwoodKdcLayout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        KenwoodKdcLayout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).fl_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        KenwoodKdcLayout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) { (self.state.fl_brightness(), None) }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_kenwood_kdc_panel(
                self.state.disp_mode, self.state.illum_mode, self.state.att_active, self.state.dimmer_on,
                self.state.sys_q_preset, self.state.user_q_active, self.state.effective_tone_db(),
                self.state.srs_wow_mode, self.state.bms_boost_step, self.state.es_xover_mode,
                self.state.vol_step(), ctx.mode == PresentationMode::BareSpectrum,
            );
        }
        let l = KenwoodKdcLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) { self.state.apply_tune_params(params); }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        let v = fin0(value).round() as i32;
        match key {
            "disp_mode" => self.state.disp_mode = v.clamp(0, 3) as u8,
            "illum_mode" => self.state.illum_mode = v.clamp(0, 1) as u8,
            "sys_q_preset" => { self.state.sys_q_preset = v.clamp(0, 5) as u8; self.state.user_tone_db = [0.0; 3]; self.state.user_q_active = false; }
            "srs_wow_mode" => self.state.srs_wow_mode = v.clamp(0, 2) as u8,
            "bms_boost_step" => self.state.bms_boost_step = v.clamp(0, 3) as u8,
            "es_xover_mode" => self.state.es_xover_mode = v.clamp(0, 2) as u8,
            "dimmer_on" => self.state.dimmer_on = value > 0.5,
            "att_active" => self.state.att_active = value > 0.5,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = KenwoodKdcLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let (k, b, rk) = (l.hit_test_knob(x_px, y_px), l.hit_test_button(x_px, y_px), l.hit_test_rocker(x_px, y_px));
        self.hovered_knob = if k { 0 } else { -1 };
        self.hovered_btn = b.map(|i| i as i32).unwrap_or(-1);
        self.hovered_rocker = rk.map(|q| q as i32).unwrap_or(-1);
        k || b.is_some() || rk.is_some() || l.hit_test_fl(x_px, y_px)
    }

    fn clear_hover(&mut self) { self.hovered_btn = -1; self.hovered_knob = -1; self.hovered_rocker = -1; }
    fn is_dragging(&self) -> bool { self.active_drag_knob.is_some() }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = KenwoodKdcLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 100) {
                self.state.volume_norm = 0.74;
                return FaceplateInputOutcome::with_flash("VOL 26 (RESET)", 0.85);
            }
            self.active_drag_knob = Some(self.state.volume_norm);
            return FaceplateInputOutcome::consumed();
        }
        if let Some(q) = l.hit_test_rocker(x_px, y_px) {
            return match q {
                0 | 1 => {
                    let t = self.state.nudge_treble_db(if q == 0 { 1.0 } else { -1.0 });
                    FaceplateInputOutcome::with_flash(format!("Q-EX USER TREBLE {t:+.0} dB"), 0.85)
                }
                _ => {
                    let m = self.state.step_disp_mode(q == 3);
                    FaceplateInputOutcome { consumed: true, effects: vec![
                        FaceplateHostEffect::SyncChoiceParam { param_id: "kdc_disp_mode", choice_idx: m as usize },
                        FaceplateHostEffect::StatusFlash { message: format!("FL: {}", DISP_MODE_LABELS[m as usize]), duration_sec: 0.9 },
                    ]}
                }
            };
        }
        if let Some(bi) = l.hit_test_button(x_px, y_px) {
            let effects = match bi {
                0 => { let on = self.state.toggle_att(); vec![FaceplateHostEffect::StatusFlash { message: if on { "ATT -20 dB ACTIVE" } else { "ATT OFF (RETURN)" }.into(), duration_sec: 0.9 }] }
                1 => { let m = self.state.toggle_illum(); vec![
                    FaceplateHostEffect::SyncChoiceParam { param_id: "kdc_illum", choice_idx: m as usize },
                    FaceplateHostEffect::StatusFlash { message: if m == 1 { "ILLUM: KENWOOD EMERALD" } else { "ILLUM: EXCELON CRIMSON" }.into(), duration_sec: 0.9 },
                ]}
                2 => { self.state.reset_flat(); vec![FaceplateHostEffect::StatusFlash { message: "SYSTEM Q-EX: FLAT RESET".into(), duration_sec: 0.9 }] }
                3 | 8 => { let m = self.state.step_disp_mode(true); vec![
                    FaceplateHostEffect::SyncChoiceParam { param_id: "kdc_disp_mode", choice_idx: m as usize },
                    FaceplateHostEffect::StatusFlash { message: format!("FL: {}", DISP_MODE_LABELS[m as usize]), duration_sec: 0.9 },
                ]}
                4 => { let q = self.state.cycle_sys_q(); vec![FaceplateHostEffect::StatusFlash { message: format!("Q-EX: {}", SYS_Q_LABELS[q as usize]), duration_sec: 0.9 }] }
                5 => { let w = self.state.cycle_srs_wow(); vec![FaceplateHostEffect::StatusFlash { message: format!("SRS WOW: {}", SRS_WOW_LABELS[w as usize]), duration_sec: 0.9 }] }
                6 => { let b = self.state.cycle_bms(); vec![FaceplateHostEffect::StatusFlash { message: format!("B.M.S.: {}", BMS_LABELS[b as usize]), duration_sec: 0.9 }] }
                7 => { let x = self.state.cycle_es_xover(); vec![FaceplateHostEffect::StatusFlash { message: format!("SYS E's+: {}", ES_XOVER_LABELS[x as usize]), duration_sec: 0.9 }] }
                _ => { let d = self.state.toggle_dimmer(); vec![FaceplateHostEffect::StatusFlash { message: if d { "DIMMER: NIGHT (62%)" } else { "DIMMER: DAY (100%)" }.into(), duration_sec: 0.9 }] }
            };
            return FaceplateInputOutcome { consumed: true, effects };
        }
        if l.hit_test_fl(x_px, y_px) {
            let m = self.state.step_disp_mode(true);
            return FaceplateInputOutcome { consumed: true, effects: vec![
                FaceplateHostEffect::SyncChoiceParam { param_id: "kdc_disp_mode", choice_idx: m as usize },
                FaceplateHostEffect::StatusFlash { message: format!("FL: {}", DISP_MODE_LABELS[m as usize]), duration_sec: 0.9 },
            ]};
        }
        FaceplateInputOutcome::default()
    }

    fn on_pointer_drag(&mut self, _x: f32, _y: f32, dx: f32, dy: f32, _ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        if let Some(raw) = self.active_drag_knob {
            let next = (raw - dy * 0.006 + dx * 0.002).clamp(0.0, 1.0);
            self.active_drag_knob = Some(next);
            self.state.volume_norm = next;
            return FaceplateInputOutcome::with_flash(format!("VOL {:02}", self.state.vol_step()), 0.65);
        }
        FaceplateInputOutcome::default()
    }

    fn on_pointer_up(&mut self) { self.active_drag_knob = None; }

    fn draw(&self, encoder: &mut wgpu::CommandEncoder, target_view: &wgpu::TextureView, display_view: &wgpu::TextureView, ctx: &FaceplateDrawCtx<'_>) {
        let l = KenwoodKdcLayout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let u = KenwoodKdcUniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, if l.is_faceplate_2d { 1.0 } else { 0.0 }],
            deck_rect: l.deck_rect, upper_leaf: l.upper_leaf, lower_skirt: l.lower_skirt, crimson_wing: l.crimson_wing,
            kenwood_badge_rect: l.kenwood_badge_rect, excelon_badge_rect: l.excelon_badge_rect,
            fl_bezel_rect: l.fl_bezel_rect, fl_rect: l.fl_rect,
            knob_vol: [l.knob_vol[0], l.knob_vol[1], l.knob_vol[2], self.state.volume_norm],
            rocker_circle: l.rocker_circle,
            optics: [l.unit_s, l.hinge_y, self.state.fl_brightness(), fin0(ctx.audio_energy).clamp(0.0, 1.0)],
            state_a: [self.state.illum_mode as f32, if self.state.att_active { 1.0 } else { 0.0 }, if self.state.dimmer_on { 1.0 } else { 0.0 }, self.state.disp_mode as f32],
            interact: [self.hovered_btn as f32, self.hovered_knob as f32, self.hovered_rocker as f32, 0.0],
            buttons: l.buttons, btn_active: self.btn_active_packed(), cavity_radiance: ctx.cavity_radiance,
        };
        ctx.queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_kdcx969_fp_bg"), layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(display_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(self.silkscreen.view()) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&self.decal_sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.decal_kenwood.view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&self.decal_excelon.view) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::Sampler(&self.materials.sampler) },
                wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::TextureView(&self.materials.clear_silver_al.view) },
                wgpu::BindGroupEntry { binding: 9, resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_kdcx969_fp_pass"),
            color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                view: target_view, depth_slice: None, resolve_target: None,
                ops: wgpu::Operations { load: wgpu::LoadOp::Clear(wgpu::Color::BLACK), store: wgpu::StoreOp::Store },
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
    use crate::faceplates::alpine_cda_9887::AlpineCda9887Layout;

    #[test]
    fn single_din_layout_aligns_with_alpine_and_fits_all_viewports() {
        for (w, h, inset) in [(1920, 1080, 48.0), (5120, 1440, 48.0), (2559, 1440, 48.0), (5120, 420, 32.0)] {
            let l = KenwoodKdcLayout::compute(w, h, inset, PresentationMode::FrontFaceplate2D);
            let alp = AlpineCda9887Layout::compute(w, h, inset, PresentationMode::FrontFaceplate2D);
            assert!((l.deck_rect[2] / l.deck_rect[3] - 3.35).abs() < 0.04, "vp {w}x{h}");
            assert_eq!(l.deck_rect, alp.deck_rect, "Dual-Bay 1:1 parity failed at {w}x{h}");
            assert!(l.deck_rect[1] >= inset && l.deck_rect[1] + l.deck_rect[3] <= h as f32);
        }
    }

    #[test]
    fn controls_cycle_tone_trim_reset_and_encoder_double_click() {
        let mut st = KenwoodKdcState::default();
        assert_eq!(st.vol_step(), 26);
        assert!(st.toggle_att() && st.att_active);
        assert!(!st.toggle_att());
        assert_eq!((st.toggle_illum(), st.toggle_illum()), (1, 0));
        assert!(st.toggle_dimmer() && (st.fl_brightness() - 0.62).abs() < 1e-4);
        assert!(!st.toggle_dimmer() && (st.fl_brightness() - 1.0).abs() < 1e-4);
        for exp in [1, 2, 3, 0] { assert_eq!(st.step_disp_mode(true), exp); }
        assert_eq!(st.step_disp_mode(false), 3);
        for exp in [1, 2, 3, 4, 5, 0] { assert_eq!(st.cycle_sys_q(), exp); }
        for exp in [1, 2, 0] { assert_eq!(st.cycle_srs_wow(), exp); }
        for exp in [1, 2, 3, 0] { assert_eq!(st.cycle_bms(), exp); }
        for exp in [1, 2, 0] { assert_eq!(st.cycle_es_xover(), exp); }
        st.cycle_sys_q(); // ROCK [5, -1, 4]
        assert_eq!(st.nudge_treble_db(1.0), 5.0);
        assert!(st.user_q_active && st.q_ex_label() == "USER");
        assert_eq!(st.nudge_treble_db(20.0), 8.0);
        assert_eq!(st.nudge_treble_db(-30.0), -8.0);
        st.cycle_srs_wow(); st.cycle_bms(); st.cycle_es_xover(); st.reset_flat();
        assert_eq!((st.sys_q_preset, st.effective_tone_db(), st.user_q_active), (0, [0.0; 3], false));
        assert_eq!((st.srs_wow_mode, st.bms_boost_step, st.es_xover_mode), (0, 0, 0));
        assert_eq!(std::mem::size_of::<KenwoodKdcUniform>() % 16, 0);
    }

    #[test]
    fn kdc_wgsl_shaders_avoid_reserved_identifiers() {
        const RESERVED: &[&str] = &["active", "sample", "target", "filter", "mod", "ref", "type", "move", "self", "super", "box", "final", "macro", "match", "override", "priv", "typeof", "unsized", "virtual", "yield", "abstract"];
        for (name, src) in [
            ("faceplate_kenwood_kdc.wgsl", include_str!("../shaders/faceplate_kenwood_kdc.wgsl")),
            ("vfd_kenwood_kdc.wgsl", include_str!("../shaders/vfd_kenwood_kdc.wgsl")),
        ] {
            for line in src.lines() {
                let code = line.split("//").next().unwrap_or("").trim();
                for kw in ["let ", "var ", "fn "] {
                    if let Some(rest) = code.strip_prefix(kw) {
                        let ident: String = rest.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
                        assert!(!RESERVED.contains(&ident.as_str()), "{name}: reserved WGSL id `{ident}`");
                    }
                }
            }
        }
    }
}
