use std::sync::Arc;

use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, PresetParamValue, PresentationMode};

use crate::displays::vfd_seq_333::{
    VfdSeq333Geometry, SEQ333_DIMMER_GAINS, SEQ333_INPUT_LABELS, SEQ333_NUM_BANDS,
};
use crate::faceplates::decal::{create_decal_trilinear_sampler, BrandDecalCache, DecalTexture};
use crate::faceplates::{
    pack_silk_key, track_knob_click, BespokeFaceplate, CavityRadiance4, DeckSilkscreenBuffer,
    FaceplateButtonCommand, FaceplateDrawCtx, FaceplateHitCtx, FaceplateHostEffect,
    FaceplateInputOutcome, FaceplatePrepareCtx, OpticalMaterialPack, SilkAlign, SilkArrowDir,
};

pub const SEQ333_DECK_REF_W: f32 = 1140.0;
pub const SEQ333_DECK_REF_H: f32 = 360.0;
pub const SONY_WORDMARK_AR: f32 = 1537.0 / 304.0;
pub const SONY_ES_INGOT_AR: f32 = 667.0 / 418.0;
pub const SONY_SEQ_333ES_SILK_AR: f32 = 810.0 / 219.0;

pub const SEQ333_PRESET_A: [i8; SEQ333_NUM_BANDS] = [4, 2, 0, -2, 2, 4, 6, 4, 2, 0];
pub const SEQ333_PRESET_B: [i8; SEQ333_NUM_BANDS] = [8, 6, 2, 0, -2, 0, 2, 4, 6, 8];
pub const SEQ333_PRESET_C: [i8; SEQ333_NUM_BANDS] = [0, 0, 2, 2, 0, 2, 4, 6, 8, 6];
pub const SEQ333_FLAT: [i8; SEQ333_NUM_BANDS] = [0; SEQ333_NUM_BANDS];

/// Interactive panel-local state for the 1989 `Sony SEQ-333ES` Dual `10+10` True-Stereo Equalizer.
#[derive(Clone, Copy, Debug)]
pub struct SonySeq333State {
    pub eq_l_db: [i8; SEQ333_NUM_BANDS], pub eq_r_db: [i8; SEQ333_NUM_BANDS],
    pub user_mems_l: [[i8; SEQ333_NUM_BANDS]; 4], pub user_mems_r: [[i8; SEQ333_NUM_BANDS]; 4],
    /// `0..=3` User `1..4`, `4..=6` Fixed `A..C`, `7` = `FLAT` (cold boot).
    pub active_memory: u8,
    /// `0` = `LINE`, `1` = `TAPE 1`, `2` = `TAPE 2`.
    pub input_sel: u8, pub mic_cal: bool,
    /// `0` = `EQ`, `1` = `AEQ`, `2` = `OFF` (bypass).
    pub eq_routing: u8, pub character_reverse: bool,
    /// `0` = RTA+EQ, `1` = RTA Only, `2` = EQ Curve + Peak Envelope.
    pub display_mode: u8,
    /// `0` = `100%`, `1` = `72%`, `2` = `48%`.
    pub dimmer_idx: u8,
    /// `0` = `L·R` linked, `1` = `L` independent, `2` = `R` independent.
    pub eq_ch_mode: u8, pub selected_band: u8,
    pub sense_norm: f32, pub pink_noise_norm: f32, pub phosphor_gain: f32,
}

impl Default for SonySeq333State {
    fn default() -> Self {
        Self {
            eq_l_db: SEQ333_FLAT, eq_r_db: SEQ333_FLAT,
            user_mems_l: [SEQ333_FLAT; 4], user_mems_r: [SEQ333_FLAT; 4],
            active_memory: 7, input_sel: 0, mic_cal: false, eq_routing: 0,
            character_reverse: false, display_mode: 0, dimmer_idx: 0, eq_ch_mode: 0,
            selected_band: 5, sense_norm: 0.50, pink_noise_norm: 0.50, phosphor_gain: 1.00,
        }
    }
}

impl SonySeq333State {
    pub fn dimmer_gain(&self) -> f32 { SEQ333_DIMMER_GAINS[self.dimmer_idx.min(2) as usize] }

    pub fn effective_curves_db(&self) -> ([i8; SEQ333_NUM_BANDS], [i8; SEQ333_NUM_BANDS]) {
        if self.eq_routing == 2 { return (SEQ333_FLAT, SEQ333_FLAT); }
        let sgn: i8 = if self.character_reverse { -1 } else { 1 };
        let (mut l, mut r) = (SEQ333_FLAT, SEQ333_FLAT);
        for i in 0..SEQ333_NUM_BANDS { l[i] = self.eq_l_db[i] * sgn; r[i] = self.eq_r_db[i] * sgn; }
        (l, r)
    }

    pub fn select_memory(&mut self, slot: u8) {
        let s = slot.min(7);
        self.active_memory = s;
        let (l, r) = match s {
            0..=3 => (self.user_mems_l[s as usize], self.user_mems_r[s as usize]),
            4 => (SEQ333_PRESET_A, SEQ333_PRESET_A),
            5 => (SEQ333_PRESET_B, SEQ333_PRESET_B),
            6 => (SEQ333_PRESET_C, SEQ333_PRESET_C),
            _ => (SEQ333_FLAT, SEQ333_FLAT),
        };
        self.eq_l_db = l; self.eq_r_db = r;
        if s == 7 { self.character_reverse = false; }
    }

    fn commit_user_if_active(&mut self) {
        if self.active_memory < 4 {
            let idx = self.active_memory as usize;
            self.user_mems_l[idx] = self.eq_l_db; self.user_mems_r[idx] = self.eq_r_db;
        }
    }

    pub fn adjust_selected_band(&mut self, delta_db: i8) {
        let bi = self.selected_band.min(9) as usize;
        let step = if self.character_reverse { -delta_db } else { delta_db };
        match self.eq_ch_mode {
            1 => self.eq_l_db[bi] = (self.eq_l_db[bi] + step).clamp(-12, 12),
            2 => self.eq_r_db[bi] = (self.eq_r_db[bi] + step).clamp(-12, 12),
            _ => {
                self.eq_l_db[bi] = (self.eq_l_db[bi] + step).clamp(-12, 12);
                self.eq_r_db[bi] = (self.eq_r_db[bi] + step).clamp(-12, 12);
            }
        }
        self.commit_user_if_active();
    }

    pub fn set_band_visual_db(&mut self, is_right: bool, band: u8, visual_db: i8) {
        let bi = band.min(9) as usize;
        self.selected_band = bi as u8;
        let snapped = ((visual_db.clamp(-12, 12) / 2) * 2).clamp(-12, 12);
        let stored = if self.character_reverse { -snapped } else { snapped };
        match self.eq_ch_mode {
            1 if !is_right => self.eq_l_db[bi] = stored,
            1 => { self.eq_ch_mode = 2; self.eq_r_db[bi] = stored; }
            2 if is_right => self.eq_r_db[bi] = stored,
            2 => { self.eq_ch_mode = 1; self.eq_l_db[bi] = stored; }
            _ => { self.eq_l_db[bi] = stored; self.eq_r_db[bi] = stored; }
        }
        self.commit_user_if_active();
    }
}

/// Complete pixel-snapped `1140 : 360` orthographic layout for `hw-seq-333`.
#[derive(Clone, Copy, Debug)]
pub struct SonySeq333Layout {
    pub vp_w: f32, pub vp_h: f32, pub top_inset_px: f32, pub is_faceplate_2d: bool,
    pub scale: f32, pub unit_s: f32,
    pub deck_rect: [f32; 4], pub fascia_rect: [f32; 4],
    pub cheek_w: f32, pub seam_w: f32, pub header_rule_y: f32,
    pub vfd_bezel_rect: [f32; 4], pub vfd_rect: [f32; 4],
    pub sony_emblem_rect: [f32; 4], pub es_badge_rect: [f32; 4], pub model_decal_rect: [f32; 4],
    /// `[cx, cy, r, 0.0]` 1/4" gold-sleeved acoustic room-calibration MIC jack.
    pub mic_jack: [f32; 4],
    /// `[0] = SENSE`, `[1] = PINK NOISE`.
    pub knobs: [[f32; 4]; 2],
    pub cursor_center_xy: [f32; 2], pub cursor_dish_r: f32,
    /// `0=POWER, 1=EQUALIZATION, 2..=4=LINE/TAPE1/TAPE2, 5=LINE/MIC, 6=CHARACTER, 7=DISPLAY,`
    /// `8=DIMMER, 9=EQ MODE, 10=LVL+, 11=LVL-, 12=<BAND, 13=BAND>, 14..=17=1..4, 18..=21=A..C/FLAT`.
    pub buttons: [[f32; 4]; 22],
}

impl SonySeq333Layout {
    pub fn compute(vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> Self {
        let w = vp_w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX) as f32;
        let h = vp_h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX) as f32;
        let inset = top_inset_px.clamp(0.0, h * 0.25).round();
        let avail_h = (h - inset).max(140.0);
        if mode == PresentationMode::BareSpectrum {
            return Self {
                vp_w: w, vp_h: h, top_inset_px: 0.0, is_faceplate_2d: false, scale: 1.0, unit_s: 1.0,
                deck_rect: [0.0, 0.0, w, h], fascia_rect: [0.0, 0.0, w, h],
                cheek_w: 0.0, seam_w: 0.0, header_rule_y: 0.0,
                vfd_bezel_rect: [0.0, 0.0, w, h], vfd_rect: [0.0, 0.0, w, h],
                sony_emblem_rect: [0.0; 4], es_badge_rect: [0.0; 4], model_decal_rect: [0.0; 4],
                mic_jack: [0.0; 4], knobs: [[0.0; 4]; 2],
                cursor_center_xy: [0.0; 2], cursor_dish_r: 0.0, buttons: [[0.0; 4]; 22],
            };
        }

        let max_w = (w * 0.92).min(w - 32.0).max(280.0);
        let max_h = (avail_h * 0.80).min(avail_h - 28.0).max(110.0);
        let scale = (max_w / SEQ333_DECK_REF_W).min(max_h / SEQ333_DECK_REF_H);
        let deck_w = (SEQ333_DECK_REF_W * scale).round();
        let deck_h = (SEQ333_DECK_REF_H * scale).round();
        let deck_x = ((w - deck_w) * 0.5).round();
        let deck_y = (inset + (avail_h - deck_h) * 0.50).round().max(inset + 12.0);
        let cheek_w = (deck_w * 0.026).round().max(6.0);
        let seam_w = (2.0 * scale.clamp(0.75, 2.5)).round().max(2.0);
        let rx = (deck_x + cheek_w + seam_w).round();
        let rw = (deck_w - 2.0 * (cheek_w + seam_w)).max(200.0).round();
        let proud_y = (1.5 * scale).round().max(1.0);
        let ry = (deck_y + proud_y).round();
        let rh = (deck_h - 2.0 * proud_y).max(96.0).round();
        let s = rw / 1076.0;

        let header_cy = (ry + 0.082 * rh).round();
        let header_rule_y = (ry + 0.155 * rh).round();
        let sony_h = (16.5 * s).round().max(5.0);
        let sony_w = sony_h * SONY_WORDMARK_AR;
        let sony_x = (rx + 20.0 * s).round();
        let sony_y = (header_cy - sony_h * 0.5).round();
        let es_h = (19.5 * s).round().max(6.0);
        let es_w = es_h * SONY_ES_INGOT_AR;
        let es_x = (sony_x + sony_w + 9.0 * s).round();
        let es_y = (header_cy - es_h * 0.5).round();
        let mod_h = (28.0 * s).round().max(7.0);
        let mod_w = mod_h * SONY_SEQ_333ES_SILK_AR;
        let mod_x = (rx + rw - 20.0 * s - mod_w).round();
        let mod_y = (header_cy - mod_h * 0.5).round();

        // Wide center recessed smoked-glass Dual 10+10 VFD window
        let bx = (rx + 208.0 * s).round();
        let by = (ry + 64.0 * s).round();
        let bw = (638.0 * s).round();
        let bh = (270.0 * s).round();
        let pad_x = (8.0 * s).round().max(3.0);
        let pad_y = (7.0 * s).round().max(3.0);
        let vfd_bezel_rect = [bx, by, bw, bh];
        let vfd_rect = [bx + pad_x, by + pad_y, (bw - 2.0 * pad_x).max(160.0), (bh - 2.0 * pad_y).max(80.0)];

        let btn = |x0: f32, y0: f32, bw: f32, bh: f32| {
            let x = (rx + x0 * s).round();
            let y = (ry + y0 * s).round();
            [x, y, x + (bw * s).round().max(8.0), y + (bh * s).round().max(7.0)]
        };
        let mut buttons = [[0.0_f32; 4]; 22];
        // Left acoustic calibration & source bay
        buttons[0] = btn(22.0, 84.0, 54.0, 24.0);   // POWER
        buttons[1] = btn(88.0, 84.0, 100.0, 24.0);  // EQUALIZATION
        buttons[2] = btn(22.0, 146.0, 52.0, 22.0);  // LINE
        buttons[3] = btn(79.0, 146.0, 52.0, 22.0);  // TAPE 1
        buttons[4] = btn(136.0, 146.0, 52.0, 22.0); // TAPE 2
        let mic_jack = [(rx + 56.0 * s).round(), (ry + 220.0 * s).round(), (13.5 * s).round().max(5.0), 0.0];
        buttons[5] = btn(98.0, 208.0, 88.0, 24.0);  // LINE / MIC
        let knobs = [
            [(rx + 62.0 * s).round(), (ry + 292.0 * s).round(), (16.5 * s).round().max(6.0), 0.5],
            [(rx + 148.0 * s).round(), (ry + 292.0 * s).round(), (16.5 * s).round().max(6.0), 0.5],
        ];

        // Right computerized EQ, character-reverse, cursor pad & 8-preset memory bank
        buttons[6] = btn(862.0, 84.0, 68.0, 22.0);  // CHARACTER
        buttons[7] = btn(936.0, 84.0, 58.0, 22.0);  // DISPLAY
        buttons[8] = btn(1000.0, 84.0, 54.0, 22.0); // DIMMER
        buttons[9] = btn(862.0, 167.0, 54.0, 26.0); // EQ MODE (L·R / L / R)

        let pcx = 988.0_f32;
        let pcy = 180.0_f32;
        buttons[10] = btn(pcx - 27.0, pcy - 41.0, 54.0, 24.0); // LEVEL +
        buttons[11] = btn(pcx - 27.0, pcy + 17.0, 54.0, 24.0); // LEVEL -
        buttons[12] = btn(pcx - 62.0, pcy - 12.0, 48.0, 24.0); // < BAND
        buttons[13] = btn(pcx + 14.0, pcy - 12.0, 48.0, 24.0); // BAND >
        let cursor_center_xy = [(rx + pcx * s).round(), (ry + pcy * s).round()];
        let cursor_dish_r = (9.5 * s).max(4.0);

        for i in 0..4 {
            let x0 = 861.0 + i as f32 * 50.0;
            buttons[14 + i] = btn(x0, 256.0, 44.0, 22.0); // 1..4
            buttons[18 + i] = btn(x0, 288.0, 44.0, 22.0); // A..C, FLAT
        }

        Self {
            vp_w: w, vp_h: h, top_inset_px: inset, is_faceplate_2d: true, scale, unit_s: s,
            deck_rect: [deck_x, deck_y, deck_w, deck_h], fascia_rect: [rx, ry, rw, rh],
            cheek_w, seam_w, header_rule_y, vfd_bezel_rect, vfd_rect,
            sony_emblem_rect: [sony_x, sony_y, sony_w, sony_h],
            es_badge_rect: [es_x, es_y, es_w, es_h],
            model_decal_rect: [mod_x, mod_y, mod_w, mod_h],
            mic_jack, knobs, cursor_center_xy, cursor_dish_r, buttons,
        }
    }

    pub fn display_target_size(&self) -> (u32, u32) {
        (
            (self.vfd_rect[2].round() as u32).clamp(320, crate::quality::MAX_RENDER_WIDTH_PX),
            (self.vfd_rect[3].round() as u32).clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX),
        )
    }

    pub fn hit_test_knob(&self, px: f32, py: f32) -> Option<usize> {
        if !self.is_faceplate_2d { return None; }
        for (i, k) in self.knobs.iter().enumerate() {
            let (dx, dy, hr) = (px - k[0], py - k[1], k[2] + 6.0 * self.unit_s.max(0.7));
            if dx * dx + dy * dy <= hr * hr { return Some(i); }
        }
        None
    }

    pub fn hit_test_button(&self, px: f32, py: f32) -> Option<(usize, FaceplateButtonCommand)> {
        if !self.is_faceplate_2d { return None; }
        for (i, b) in self.buttons.iter().enumerate() {
            if px >= b[0] && px <= b[2] && py >= b[1] - 2.0 && py <= b[3] + 2.0 {
                let cmd = match i {
                    0 => FaceplateButtonCommand::Seq333PowerStatus,
                    1 => FaceplateButtonCommand::CycleSeq333Routing,
                    2..=4 => FaceplateButtonCommand::SelectSeq333Input((i - 2) as u8),
                    5 => FaceplateButtonCommand::ToggleSeq333MicCal,
                    6 => FaceplateButtonCommand::ToggleSeq333Character,
                    7 => FaceplateButtonCommand::CycleSeq333Display,
                    8 => FaceplateButtonCommand::CycleSeq333Dimmer,
                    9 => FaceplateButtonCommand::CycleSeq333EqMode,
                    10 => FaceplateButtonCommand::Seq333CursorLevelUp,
                    11 => FaceplateButtonCommand::Seq333CursorLevelDown,
                    12 => FaceplateButtonCommand::Seq333CursorBandPrev,
                    13 => FaceplateButtonCommand::Seq333CursorBandNext,
                    14..=20 => FaceplateButtonCommand::SelectSeq333Memory((i - 14) as u8),
                    21 => FaceplateButtonCommand::FlatSeq333Curve,
                    _ => return None,
                };
                return Some((i, cmd));
            }
        }
        None
    }

    pub fn hit_test_vfd(&self, px: f32, py: f32) -> Option<(bool, u8, i8)> {
        if !self.is_faceplate_2d { return None; }
        let v = self.vfd_rect;
        if px < v[0] || px > v[0] + v[2] || py < v[1] || py > v[1] + v[3] { return None; }
        let (vw, vh) = self.display_target_size();
        VfdSeq333Geometry::compute(vw, vh, false).hit_test_band_db(px - v[0], py - v[1])
    }
}

#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct SonySeq333Uniform {
    pub canvas_and_mode: [f32; 4], pub deck_rect: [f32; 4], pub fascia_rect: [f32; 4],
    pub vfd_bezel_rect: [f32; 4], pub vfd_rect: [f32; 4], pub cheek_and_scale: [f32; 4],
    pub sony_emblem_rect: [f32; 4], pub es_badge_rect: [f32; 4], pub model_decal_rect: [f32; 4],
    pub mic_jack: [f32; 4], pub cursor_pad: [f32; 4], pub optics_and_hover: [f32; 4],
    pub knobs: [[f32; 4]; 2], pub buttons: [[f32; 4]; 22], pub btn_states: [[f32; 4]; 22],
    pub cavity_radiance: [[f32; 4]; 4],
}
impl Default for SonySeq333Uniform { fn default() -> Self { Self::zeroed() } }

/// Dedicated 2.5D Santos Rosewood & brushed-black ES faceplate for `hw-seq-333`.
pub struct SonySeq333Faceplate {
    bgl: wgpu::BindGroupLayout, pipeline: wgpu::RenderPipeline, uniform_buf: wgpu::Buffer,
    sampler: wgpu::Sampler, decal_sampler: wgpu::Sampler,
    decal_sony: Arc<DecalTexture>, decal_es: Arc<DecalTexture>, decal_model: Arc<DecalTexture>,
    materials: Arc<OpticalMaterialPack>, silkscreen: DeckSilkscreenBuffer,
    pub state: SonySeq333State,
    hovered_btn: i32, hovered_knob: i32,
    drag_knob: Option<(usize, f32)>, drag_vfd_active: bool,
    last_click: Option<(std::time::Instant, usize)>,
}

impl SonySeq333Faceplate {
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
        let tex_e = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: wgpu::ShaderStages::FRAGMENT, count: None,
            ty: wgpu::BindingType::Texture {
                sample_type: wgpu::TextureSampleType::Float { filterable: true },
                view_dimension: wgpu::TextureViewDimension::D2, multisampled: false,
            },
        };
        let smp_e = |binding: u32| wgpu::BindGroupLayoutEntry {
            binding, visibility: wgpu::ShaderStages::FRAGMENT, count: None,
            ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
        };
        let bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("sonora_seq_333_fp_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0, visibility: wgpu::ShaderStages::FRAGMENT, count: None,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform, has_dynamic_offset: false, min_binding_size: None,
                    },
                },
                tex_e(1), smp_e(2), tex_e(3), smp_e(4), tex_e(5), tex_e(6), tex_e(7),
                smp_e(8), tex_e(9), tex_e(10),
            ],
        });
        let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("faceplate_seq_333_wgsl"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../shaders/faceplate_seq_333.wgsl").into()),
        });
        let layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("sonora_seq_333_fp_pl"), bind_group_layouts: &[Some(&bgl)], immediate_size: 0,
        });
        let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("sonora_seq_333_fp_pipeline"), layout: Some(&layout),
            vertex: wgpu::VertexState { module: &shader, entry_point: Some("vs_main"), buffers: &[], compilation_options: Default::default() },
            fragment: Some(wgpu::FragmentState {
                module: &shader, entry_point: Some("fs_main"), compilation_options: Default::default(),
                targets: &[Some(wgpu::ColorTargetState { format: wgpu::TextureFormat::Rgba16Float, blend: None, write_mask: wgpu::ColorWrites::ALL })],
            }),
            primitive: wgpu::PrimitiveState::default(), depth_stencil: None,
            multisample: wgpu::MultisampleState::default(), multiview_mask: None, cache: None,
        });
        let uniform_buf = device.create_buffer(&wgpu::BufferDescriptor {
            label: Some("sonora_seq_333_fp_uniform"), size: std::mem::size_of::<SonySeq333Uniform>() as u64,
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST, mapped_at_creation: false,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            label: Some("sonora_seq_333_fp_sampler"),
            mag_filter: wgpu::FilterMode::Linear, min_filter: wgpu::FilterMode::Linear,
            mipmap_filter: wgpu::MipmapFilterMode::Nearest,
            address_mode_u: wgpu::AddressMode::ClampToEdge, address_mode_v: wgpu::AddressMode::ClampToEdge,
            ..Default::default()
        });
        let decal_sampler = create_decal_trilinear_sampler(device);
        let decal_sony = decal_cache.get_or_load(device, queue, "sony_wordmark_chrome.png");
        let decal_es = decal_cache.get_or_load(device, queue, "sony_es_gold_ingot.png");
        let decal_model = decal_cache.get_or_load(device, queue, "sony_seq_333es_model_silk.png");
        Self {
            bgl, pipeline, uniform_buf, sampler, decal_sampler,
            decal_sony, decal_es, decal_model, materials: Arc::clone(materials),
            silkscreen: DeckSilkscreenBuffer::new(device, "sonora_seq_333_silk"),
            state: SonySeq333State::default(),
            hovered_btn: -1, hovered_knob: -1, drag_knob: None, drag_vfd_active: false, last_click: None,
        }
    }

    pub fn ensure_deck_silkscreen(&mut self, device: &wgpu::Device, queue: &wgpu::Queue, l: &SonySeq333Layout) -> i64 {
        let extra = pack_silk_key((l.fascia_rect[0] - l.deck_rect[0]).round() as i32, (l.vfd_rect[0] - l.deck_rect[0]).round() as i32);
        self.silkscreen.ensure_size(device, queue, l.is_faceplate_2d, l.deck_rect[2], l.deck_rect[3], extra, |c| {
            let (dx, dy, s, rx, ry) = (l.deck_rect[0], l.deck_rect[1], l.unit_s, l.fascia_rect[0], l.fascia_rect[1]);
            let btn_lbl = |cv: &mut crate::faceplates::DeckSilkscreenCanvas<'_>, i: usize, txt: &str, px: f32| {
                let b = l.buttons[i];
                let mw = ((b[2] - b[0]) - 5.0 * s.max(1.0)).max(10.0);
                let y_off = if i != 0 && (i < 10 || i > 13) { 2.0 * s } else { 0.0 };
                cv.draw_centered(txt, (b[0] + b[2]) * 0.5 - dx, (b[1] + b[3]) * 0.5 + y_off - dy, px * s, 0.24 * s, Some(mw));
            };
            btn_lbl(c, 0, "POWER", 7.4);
            btn_lbl(c, 1, "EQUALIZATION", 6.9);
            c.draw_centered("EQ / AEQ / OFF", (l.buttons[1][0] + l.buttons[1][2]) * 0.5 - dx, l.buttons[1][3] + 9.0 * s - dy, 5.8 * s, 0.25 * s, None);
            c.draw_centered("INPUT SELECTOR", rx + 105.0 * s - dx, ry + 135.0 * s - dy, 6.2 * s, 0.55 * s, None);
            for (i, lbl) in SEQ333_INPUT_LABELS.iter().enumerate() { btn_lbl(c, 2 + i, lbl, 6.5); }
            c.draw_centered("MIC / RTA INPUT", rx + 105.0 * s - dx, ry + 190.0 * s - dy, 6.2 * s, 0.55 * s, None);
            c.draw_centered("MIC", l.mic_jack[0] - dx, l.mic_jack[1] + l.mic_jack[2] + 9.5 * s - dy, 6.5 * s, 0.30 * s, None);
            btn_lbl(c, 5, "LINE / MIC", 6.6);
            for (ki, lbl) in ["SENSE", "PINK NOISE"].iter().enumerate() {
                let k = l.knobs[ki];
                c.draw_centered(lbl, k[0] - dx, k[1] + k[2] + 12.5 * s - dy, 6.4 * s, 0.35 * s, None);
            }
            btn_lbl(c, 6, "CHARACTER", 6.3);
            btn_lbl(c, 7, "DISPLAY", 6.3);
            btn_lbl(c, 8, "DIMMER", 6.3);
            c.draw_centered("EQ MODE", (l.buttons[9][0] + l.buttons[9][2]) * 0.5 - dx, l.buttons[9][1] - 10.0 * s - dy, 6.0 * s, 0.35 * s, None);
            btn_lbl(c, 9, "L\u{00b7}R / L / R", 6.3);
            c.draw_centered("LEVEL / BAND CURSOR", l.cursor_center_xy[0] - dx, ry + 128.0 * s - dy, 6.0 * s, 0.50 * s, None);
            for (bi, lbl, dir, af) in [
                (10usize, "LVL", SilkArrowDir::Up, true), (11, "LVL", SilkArrowDir::Down, true),
                (12, "BAND", SilkArrowDir::Left, true), (13, "BAND", SilkArrowDir::Right, false),
            ] {
                let b = l.buttons[bi];
                c.draw_arrow_and_label(lbl, dir, af, (b[0] + b[2]) * 0.5 - dx, (b[1] + b[3]) * 0.5 - dy, 6.2 * s, s * 0.90);
            }
            c.draw_centered("MEMORY PRESET", rx + 958.0 * s - dx, ry + 244.0 * s - dy, 6.2 * s, 0.55 * s, None);
            for (i, lbl) in ["1", "2", "3", "4", "A", "B", "C", "FLAT"].iter().enumerate() { btn_lbl(c, 14 + i, lbl, if i == 7 { 6.4 } else { 7.4 }); }
            c.draw_text("USER MEM / FIXED", rx + 958.0 * s - dx, ry + 322.0 * s - dy, 5.8 * s, 0.35 * s, SilkAlign::Center, None);
        })
    }

    pub fn build_uniform(&self, l: &SonySeq333Layout, audio_energy: f32, rad: CavityRadiance4) -> SonySeq333Uniform {
        let (em, aq, vm, am) = ([0.220, 0.949, 0.596], [0.306, 0.949, 0.894], [1.000, 0.392, 0.220], [1.000, 0.650, 0.220]);
        let st = &self.state;
        let dim = st.dimmer_gain();
        let mut bs = [[0.0_f32; 4]; 22];
        bs[0] = [1.0, em[0], em[1], em[2]];
        bs[1] = [match st.eq_routing { 0 => 1.0, 1 => 0.85, _ => 0.0 }, if st.eq_routing == 1 { aq[0] } else { vm[0] }, if st.eq_routing == 1 { aq[1] } else { vm[1] }, if st.eq_routing == 1 { aq[2] } else { vm[2] }];
        for i in 0..3 { bs[2 + i] = [if st.input_sel == i as u8 && !st.mic_cal { 1.0 } else { 0.0 }, am[0], am[1], am[2]]; }
        bs[5] = [if st.mic_cal { 1.0 } else { 0.0 }, aq[0], aq[1], aq[2]];
        bs[6] = [if st.character_reverse { 1.0 } else { 0.0 }, vm[0], vm[1], vm[2]];
        bs[7] = [if st.display_mode != 1 { 0.85 } else { 0.0 }, aq[0], aq[1], aq[2]];
        bs[8] = [dim, aq[0], aq[1], aq[2]];
        bs[9] = [if st.eq_ch_mode != 0 { 1.0 } else { 0.45 }, am[0], am[1], am[2]];
        for i in 10..14 { bs[i] = [0.0, aq[0], aq[1], aq[2]]; }
        for i in 0..4 { bs[14 + i] = [if st.active_memory == i as u8 { 1.0 } else { 0.0 }, aq[0], aq[1], aq[2]]; }
        for i in 0..3 { bs[18 + i] = [if st.active_memory == (4 + i) as u8 { 1.0 } else { 0.0 }, am[0], am[1], am[2]]; }
        bs[21] = [if st.active_memory == 7 { 1.0 } else { 0.0 }, em[0], em[1], em[2]];
        let mut knobs = l.knobs;
        knobs[0][3] = st.sense_norm.clamp(0.0, 1.0);
        knobs[1][3] = st.pink_noise_norm.clamp(0.0, 1.0);
        SonySeq333Uniform {
            canvas_and_mode: [l.vp_w, l.vp_h, l.top_inset_px, if l.is_faceplate_2d { 1.0 } else { 0.0 }],
            deck_rect: l.deck_rect, fascia_rect: l.fascia_rect, vfd_bezel_rect: l.vfd_bezel_rect, vfd_rect: l.vfd_rect,
            cheek_and_scale: [l.cheek_w, l.seam_w, l.unit_s, l.header_rule_y],
            sony_emblem_rect: l.sony_emblem_rect, es_badge_rect: l.es_badge_rect, model_decal_rect: l.model_decal_rect,
            mic_jack: [l.mic_jack[0], l.mic_jack[1], l.mic_jack[2], if st.mic_cal { 1.0 } else { 0.0 }],
            cursor_pad: [l.cursor_center_xy[0], l.cursor_center_xy[1], l.cursor_dish_r, self.hovered_btn as f32],
            optics_and_hover: [dim, audio_energy.clamp(0.0, 1.0), if st.character_reverse { 1.0 } else { 0.0 }, self.hovered_knob as f32],
            knobs, buttons: l.buttons, btn_states: bs, cavity_radiance: rad,
        }
    }
}

impl BespokeFaceplate for SonySeq333Faceplate {
    fn preset_id(&self) -> &'static str { "hw-seq-333" }
    fn deck_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> [f32; 4] {
        SonySeq333Layout::compute(vp_w, vp_h, top_inset_px, mode).deck_rect
    }
    fn display_cutout_rect(&self, vp_w: u32, vp_h: u32, top_inset_px: f32) -> [f32; 4] {
        SonySeq333Layout::compute(vp_w, vp_h, top_inset_px, PresentationMode::FrontFaceplate2D).vfd_rect
    }
    fn display_target_size(&self, vp_w: u32, vp_h: u32, top_inset_px: f32, mode: PresentationMode) -> (u32, u32) {
        SonySeq333Layout::compute(vp_w, vp_h, top_inset_px, mode).display_target_size()
    }
    fn silk_dimensions(&self) -> (u32, u32) { self.silkscreen.dimensions() }
    fn release_residency(&mut self, device: &wgpu::Device) -> i64 { self.silkscreen.release(device) }
    fn cavity_radiance_params(&self) -> (f32, Option<[f32; 3]>) { (self.state.dimmer_gain(), None) }

    fn sync_and_prepare(&mut self, ctx: &mut FaceplatePrepareCtx<'_>) -> i64 {
        let is_bare = ctx.mode == PresentationMode::BareSpectrum;
        if let Some(ctrl) = ctx.controller.as_deref_mut() {
            ctrl.sync_seq_333_panel(
                self.state.eq_l_db, self.state.eq_r_db, self.state.input_sel, self.state.mic_cal,
                self.state.eq_routing, self.state.character_reverse, self.state.eq_ch_mode,
                self.state.active_memory, self.state.selected_band, self.state.display_mode,
                self.state.dimmer_gain(), self.state.phosphor_gain, is_bare,
            );
        }
        let l = SonySeq333Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        self.ensure_deck_silkscreen(ctx.device, ctx.queue, &l)
    }

    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]) {
        for &(id, val) in params {
            match (id, val) {
                ("seq333_phosphor_gain", PresetParamValue::Float(v)) => self.state.phosphor_gain = fin0(v).clamp(0.45, 1.65),
                ("seq333_eq_overlay", PresetParamValue::Choice(i)) => self.state.display_mode = (i as u8).min(2),
                ("seq333_dimmer", PresetParamValue::Choice(i)) => self.state.dimmer_idx = (i as u8).min(2),
                _ => {}
            }
        }
    }

    fn configure_audit_param(&mut self, key: &str, value: f32) {
        match key {
            "select_memory" => self.state.select_memory(value.round().clamp(0.0, 7.0) as u8),
            "character_reverse" => self.state.character_reverse = value >= 0.5,
            "eq_routing" => self.state.eq_routing = value.round().clamp(0.0, 2.0) as u8,
            "display_mode" => self.state.display_mode = value.round().clamp(0.0, 2.0) as u8,
            "dimmer_idx" => self.state.dimmer_idx = value.round().clamp(0.0, 2.0) as u8,
            "eq_ch_mode" => self.state.eq_ch_mode = value.round().clamp(0.0, 2.0) as u8,
            "selected_band" => self.state.selected_band = value.round().clamp(0.0, 9.0) as u8,
            "input_sel" => self.state.input_sel = value.round().clamp(0.0, 2.0) as u8,
            "mic_cal" => self.state.mic_cal = value >= 0.5,
            _ => {}
        }
    }

    fn on_pointer_hover(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> bool {
        let l = SonySeq333Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let btn = l.hit_test_button(x_px, y_px).map(|(i, _)| i);
        let knb = l.hit_test_knob(x_px, y_px);
        let on_vfd = l.hit_test_vfd(x_px, y_px).is_some();
        self.hovered_btn = btn.map(|i| i as i32).unwrap_or(-1);
        self.hovered_knob = knb.map(|i| i as i32).unwrap_or(-1);
        btn.is_some() || knb.is_some() || on_vfd
    }

    fn clear_hover(&mut self) { self.hovered_btn = -1; self.hovered_knob = -1; }
    fn is_dragging(&self) -> bool { self.drag_knob.is_some() || self.drag_vfd_active }
    fn on_pointer_up(&mut self) { self.drag_knob = None; self.drag_vfd_active = false; }

    fn on_pointer_down(&mut self, x_px: f32, y_px: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        let l = SonySeq333Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        if let Some(ki) = l.hit_test_knob(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 100 + ki) {
                if ki == 0 { self.state.sense_norm = 0.50; } else { self.state.pink_noise_norm = 0.50; }
                return FaceplateInputOutcome::with_flash(if ki == 0 { "SENSE · 50%" } else { "PINK NOISE · 50%" }, 1.2);
            }
            self.drag_knob = Some((ki, if ki == 0 { self.state.sense_norm } else { self.state.pink_noise_norm }));
            return FaceplateInputOutcome::consumed();
        }
        if let Some((is_r, band, db)) = l.hit_test_vfd(x_px, y_px) {
            if track_knob_click(&mut self.last_click, 200 + band as usize) {
                self.state.set_band_visual_db(is_r, band, 0);
                return FaceplateInputOutcome::with_flash("EQ BAND · 0 dB", 1.1);
            }
            self.state.set_band_visual_db(is_r, band, db);
            self.drag_vfd_active = true;
            return FaceplateInputOutcome::consumed();
        }
        let Some((_, cmd)) = l.hit_test_button(x_px, y_px) else { return FaceplateInputOutcome::default(); };
        let mut effects = Vec::new();
        let msg = match cmd {
            FaceplateButtonCommand::Seq333PowerStatus => "SONY SEQ-333ES · ON".to_string(),
            FaceplateButtonCommand::CycleSeq333Routing => {
                self.state.eq_routing = (self.state.eq_routing + 1) % 3;
                format!("EQUALIZATION · {}", ["EQ", "AEQ", "OFF"][self.state.eq_routing as usize])
            }
            FaceplateButtonCommand::SelectSeq333Input(i) => {
                self.state.input_sel = i.min(2); self.state.mic_cal = false;
                format!("INPUT · {}", SEQ333_INPUT_LABELS[self.state.input_sel as usize])
            }
            FaceplateButtonCommand::ToggleSeq333MicCal => {
                self.state.mic_cal = !self.state.mic_cal;
                if self.state.mic_cal { "RTA INPUT · MIC CAL".into() } else { "RTA INPUT · LINE".into() }
            }
            FaceplateButtonCommand::ToggleSeq333Character => {
                self.state.character_reverse = !self.state.character_reverse;
                if self.state.character_reverse { "CHARACTER · REVERSED".into() } else { "CHARACTER · NORMAL".into() }
            }
            FaceplateButtonCommand::CycleSeq333Display => {
                self.state.display_mode = (self.state.display_mode + 1) % 3;
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "seq333_eq_overlay", choice_idx: self.state.display_mode as usize });
                format!("DISPLAY · {}", ["RTA + EQ", "RTA ONLY", "EQ + PEAK"][self.state.display_mode as usize])
            }
            FaceplateButtonCommand::CycleSeq333Dimmer => {
                self.state.dimmer_idx = (self.state.dimmer_idx + 1) % 3;
                effects.push(FaceplateHostEffect::SyncChoiceParam { param_id: "seq333_dimmer", choice_idx: self.state.dimmer_idx as usize });
                format!("DIMMER · {}%", [100, 72, 48][self.state.dimmer_idx as usize])
            }
            FaceplateButtonCommand::CycleSeq333EqMode => {
                self.state.eq_ch_mode = (self.state.eq_ch_mode + 1) % 3;
                format!("EQ MODE · {}", ["L·R LINKED", "LEFT CH", "RIGHT CH"][self.state.eq_ch_mode as usize])
            }
            FaceplateButtonCommand::Seq333CursorLevelUp => { self.state.adjust_selected_band(2); format!("BAND {} · +2 dB", self.state.selected_band + 1) }
            FaceplateButtonCommand::Seq333CursorLevelDown => { self.state.adjust_selected_band(-2); format!("BAND {} · -2 dB", self.state.selected_band + 1) }
            FaceplateButtonCommand::Seq333CursorBandPrev => { self.state.selected_band = (self.state.selected_band + 9) % 10; format!("BAND {}", self.state.selected_band + 1) }
            FaceplateButtonCommand::Seq333CursorBandNext => { self.state.selected_band = (self.state.selected_band + 1) % 10; format!("BAND {}", self.state.selected_band + 1) }
            FaceplateButtonCommand::SelectSeq333Memory(m) => {
                self.state.select_memory(m);
                format!("MEMORY · {}", ["1", "2", "3", "4", "A", "B", "C", "FLAT"][m.min(7) as usize])
            }
            FaceplateButtonCommand::FlatSeq333Curve => { self.state.select_memory(7); "MEMORY · FLAT (0 dB)".into() }
            _ => return FaceplateInputOutcome::default(),
        };
        effects.push(FaceplateHostEffect::StatusFlash { message: msg, duration_sec: 1.4 });
        FaceplateInputOutcome { consumed: true, effects }
    }

    fn on_pointer_drag(&mut self, x_px: f32, y_px: f32, _dx: f32, dy: f32, ctx: &FaceplateHitCtx) -> FaceplateInputOutcome {
        if let Some((ki, cur)) = self.drag_knob.as_mut() {
            *cur = (*cur - dy / 160.0).clamp(0.0, 1.0);
            if *ki == 0 { self.state.sense_norm = *cur; } else { self.state.pink_noise_norm = *cur; }
            return FaceplateInputOutcome::consumed();
        }
        if self.drag_vfd_active {
            let l = SonySeq333Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
            if let Some((is_r, band, db)) = l.hit_test_vfd(x_px, y_px) {
                self.state.set_band_visual_db(is_r, band, db);
            }
            return FaceplateInputOutcome::consumed();
        }
        FaceplateInputOutcome::default()
    }

    fn draw(&self, encoder: &mut wgpu::CommandEncoder, target_view: &wgpu::TextureView, display_view: &wgpu::TextureView, ctx: &FaceplateDrawCtx<'_>) {
        let l = SonySeq333Layout::compute(ctx.vp_w, ctx.vp_h, ctx.top_inset_px, ctx.mode);
        let u = self.build_uniform(&l, ctx.audio_energy, ctx.cavity_radiance);
        ctx.queue.write_buffer(&self.uniform_buf, 0, bytemuck::bytes_of(&u));
        let bg = ctx.device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("sonora_seq_333_fp_bg"), layout: &self.bgl,
            entries: &[
                wgpu::BindGroupEntry { binding: 0, resource: self.uniform_buf.as_entire_binding() },
                wgpu::BindGroupEntry { binding: 1, resource: wgpu::BindingResource::TextureView(display_view) },
                wgpu::BindGroupEntry { binding: 2, resource: wgpu::BindingResource::Sampler(&self.sampler) },
                wgpu::BindGroupEntry { binding: 3, resource: wgpu::BindingResource::TextureView(self.silkscreen.view()) },
                wgpu::BindGroupEntry { binding: 4, resource: wgpu::BindingResource::Sampler(&self.decal_sampler) },
                wgpu::BindGroupEntry { binding: 5, resource: wgpu::BindingResource::TextureView(&self.decal_sony.view) },
                wgpu::BindGroupEntry { binding: 6, resource: wgpu::BindingResource::TextureView(&self.decal_es.view) },
                wgpu::BindGroupEntry { binding: 7, resource: wgpu::BindingResource::TextureView(&self.decal_model.view) },
                wgpu::BindGroupEntry { binding: 8, resource: wgpu::BindingResource::Sampler(&self.materials.sampler) },
                wgpu::BindGroupEntry { binding: 9, resource: wgpu::BindingResource::TextureView(&self.materials.santos_rosewood.view) },
                wgpu::BindGroupEntry { binding: 10, resource: wgpu::BindingResource::TextureView(&self.materials.anodized_black_al.view) },
            ],
        });
        let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
            label: Some("sonora_seq_333_fp_pass"),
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

    fn overlaps(a: [f32; 4], b: [f32; 4]) -> bool {
        a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]
    }
    fn rect_to_aabb(r: [f32; 4]) -> [f32; 4] { [r[0], r[1], r[0] + r[2], r[1] + r[3]] }

    #[test]
    fn seq_333_layout_zero_overlap_and_exact_decal_ar() {
        for (vw, vh) in [(1920, 1080), (5120, 1440), (2559, 1440), (5120, 420)] {
            let l = SonySeq333Layout::compute(vw, vh, 48.0, PresentationMode::FrontFaceplate2D);
            assert!(l.deck_rect[0] >= 0.0 && l.deck_rect[1] >= 48.0);
            assert!(l.deck_rect[0] + l.deck_rect[2] <= vw as f32);
            assert!(l.deck_rect[1] + l.deck_rect[3] <= vh as f32);
            let vfd_b = rect_to_aabb(l.vfd_bezel_rect);
            for i in 0..22 {
                assert!(!overlaps(l.buttons[i], vfd_b), "{vw}x{vh} btn {i} hits VFD");
                for j in (i + 1)..22 {
                    assert!(!overlaps(l.buttons[i], l.buttons[j]), "{vw}x{vh} btn {i} hits {j}");
                }
            }
            for ki in 0..2 {
                let k = l.knobs[ki];
                let kb = [k[0] - k[2], k[1] - k[2], k[0] + k[2], k[1] + k[2]];
                assert!(!overlaps(kb, vfd_b), "{vw}x{vh} knob {ki} hits VFD");
            }
            let mb = [l.mic_jack[0] - l.mic_jack[2], l.mic_jack[1] - l.mic_jack[2], l.mic_jack[0] + l.mic_jack[2], l.mic_jack[1] + l.mic_jack[2]];
            assert!(!overlaps(mb, l.buttons[5]), "{vw}x{vh} MIC jack hits LINE/MIC");
            assert!(((l.sony_emblem_rect[2] / l.sony_emblem_rect[3]) - SONY_WORDMARK_AR).abs() < 0.02);
            assert!(((l.es_badge_rect[2] / l.es_badge_rect[3]) - SONY_ES_INGOT_AR).abs() < 0.02);
            assert!(((l.model_decal_rect[2] / l.model_decal_rect[3]) - SONY_SEQ_333ES_SILK_AR).abs() < 0.02);
        }
        assert_eq!(std::mem::size_of::<SonySeq333Uniform>() % 16, 0);
    }

    #[test]
    fn seq_333_state_flat_boot_character_reverse_and_lr_sculpting() {
        let mut st = SonySeq333State::default();
        assert_eq!(st.active_memory, 7);
        assert_eq!(st.eq_l_db, SEQ333_FLAT);
        assert_eq!(st.eq_r_db, SEQ333_FLAT);
        st.select_memory(5); // Preset B
        assert_eq!(st.effective_curves_db().0, SEQ333_PRESET_B);
        st.character_reverse = true;
        let (rl, rr) = st.effective_curves_db();
        assert_eq!(rl[0], -8); assert_eq!(rr[9], -8);
        st.eq_routing = 2; // OFF bypass
        assert_eq!(st.effective_curves_db(), (SEQ333_FLAT, SEQ333_FLAT));
        st.eq_routing = 0; st.character_reverse = false;
        st.eq_ch_mode = 1; st.selected_band = 2; st.adjust_selected_band(2);
        assert_eq!(st.eq_l_db[2], SEQ333_PRESET_B[2] + 2);
        assert_eq!(st.eq_r_db[2], SEQ333_PRESET_B[2]);
        st.eq_ch_mode = 0; st.set_band_visual_db(false, 4, -6);
        assert_eq!((st.eq_l_db[4], st.eq_r_db[4]), (-6, -6));
        st.select_memory(7);
        assert_eq!(st.eq_l_db, SEQ333_FLAT);
    }
}
