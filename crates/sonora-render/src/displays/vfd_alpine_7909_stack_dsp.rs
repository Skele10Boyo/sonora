use bytemuck::{Pod, Zeroable};
use sonora_core::{fin0, AudioFrameSnapshot};

use crate::displays::controller;

pub const ALPINE_3347_BANDS: usize = 11;
pub const ALPINE_3347_SEGS: i32 = 16;

/// Exact 1990 Alpine 3347 11-band Electronic Graphic Equalizer center frequencies (Hz).
pub const BANDS_11_ALPINE_3347_HZ: [f32; ALPINE_3347_BANDS] = [
    31.5, 63.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 12_000.0, 16_000.0,
];

pub const ALPINE_3347_HZ_LABELS: [&str; ALPINE_3347_BANDS] = [
    "31.5", "63", "125", "250", "500", "1K", "2K", "4K", "8K", "12K", "16K",
];

pub const A7909_SFC_HUD_TAGS: [&str; 5] = [
    "CDS DIRECT",
    "S.F.C. HALL",
    "S.F.C. CLUB",
    "S.F.C. STUDIO",
    "S.F.C. STAD",
];

pub const A7909_DISP_MODE_LABELS: [&str; 3] = [
    "11-BAND RTA + S.F.C. SPLINE",
    "DUAL L/R SPLIT 11-BAND RTA",
    "JUBA CDS PEAK & NODE MATRIX",
];

pub const ALPINE_3347_MEM_LABELS: [&str; 4] = ["M1", "M2", "M3", "M4"];

/// 4 SQ competition memory trims (`M1` flat cold boot, `M2` concert warmth, `M3` club punch, `M4` air).
pub const ALPINE_3347_MEM_PRESETS_DB: [[f32; ALPINE_3347_BANDS]; 4] = [
    [0.0; ALPINE_3347_BANDS],
    [2.0, 1.5, 0.5, 0.0, 0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 2.0],
    [4.5, 3.5, 1.5, -1.0, -1.5, -0.5, 1.0, 2.0, 3.0, 3.5, 2.5],
    [1.0, 0.5, 0.0, -0.5, 0.5, 1.5, 2.0, 2.5, 3.0, 3.5, 4.0],
];

/// Authentic 3347 Sound Field Controller (`S.F.C.`) acoustic venue contours (dB).
pub const A7909_SFC_CONTOURS_DB: [[f32; ALPINE_3347_BANDS]; 5] = [
    [0.0; ALPINE_3347_BANDS],                                      // 0: BYPASS (CDS)
    [2.5, 3.2, 2.0, 0.6, 0.0, 0.8, 1.8, 2.6, 2.4, 1.8, 1.2],       // 1: CONCERT HALL
    [5.0, 4.2, 2.2, -0.8, -1.2, 0.4, 2.0, 3.2, 4.0, 3.4, 2.2],     // 2: LIVE CLUB
    [1.8, 1.5, 0.8, 1.2, 1.6, 1.4, 1.0, 1.4, 2.4, 3.2, 2.8],       // 3: JAZZ STUDIO
    [4.8, 5.4, 3.0, 0.0, -0.8, 0.0, 1.6, 2.8, 3.8, 4.2, 3.6],      // 4: STADIUM
];

const TAU_ATTACK: f32 = 0.0042;
const TAU_DECAY: f32 = 0.145;
const PEAK_HOLD_SEC: f32 = 0.55;
const PEAK_GRAVITY: f32 = 1.88;
const SILENCE_TAU: f32 = 0.025;
pub const UPPER_VFD_WIDTH_RATIO: f32 = 510.0 / 568.0;
pub const UPPER_VFD_V_END: f32 = 0.24;
pub const LOWER_VFD_V_START: f32 = 0.26;

/// Returns normalized `[-1.0..1.0]` (`dB / 12.0`) 11-band `3347` S.F.C. + EQ transfer contour.
/// `sfc_venue == 0` (`BYPASS (CDS)`) engages pure CD Straight bypass and returns exact `[0.0; 11]`.
pub fn compute_sfc_curve_11(sfc_venue: u8, user_eq_db: &[f32; ALPINE_3347_BANDS]) -> [f32; ALPINE_3347_BANDS] {
    let venue = sfc_venue.min(4) as usize;
    if venue == 0 {
        return [0.0; ALPINE_3347_BANDS];
    }
    let contour = &A7909_SFC_CONTOURS_DB[venue];
    let mut out = [0.0_f32; ALPINE_3347_BANDS];
    for i in 0..ALPINE_3347_BANDS {
        let sum_db = (contour[i] + fin0(user_eq_db[i])).clamp(-12.0, 12.0);
        out[i] = sum_db / 12.0;
    }
    out
}

/// Deterministic pixel-snapped Dual-Window geometry for the `7909J + 3347` emerald VFD texture.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Alpine7909DisplayGeom {
    pub total_w: u32,
    pub total_h: u32,
    pub is_bare: bool,
    pub dock_clear_y: u32,
    pub up_w: u32,
    pub up_y0: f32,
    pub up_h: f32,
    pub up_pills: [[f32; 4]; 2], // [0]=CDS, [1]=D.A.P.
    pub up_seg7_rect: [f32; 4],
    pub up_lr_bar_rect: [f32; 4],
    pub lo_y0: f32,
    pub lo_h: f32,
    pub lo_top_rule_y: f32,
    pub lo_bot_rule_y: f32,
    pub lo_pills: [[f32; 4]; 4], // [0]=BBE, [1]=S.F.C., [2]=MEM, [3]=SUBW
    pub bands_rect: [f32; 4],
    pub top_strip_h: f32,
    pub bot_strip_h: f32,
}

impl Alpine7909DisplayGeom {
    pub fn compute(w: u32, h: u32, is_bare: bool) -> Self {
        let tw = w.clamp(320, crate::quality::MAX_RENDER_WIDTH_PX);
        let th = h.clamp(200, crate::quality::MAX_RENDER_HEIGHT_PX);
        let (dock_clear_y, up_y0, up_h, up_w, lo_y0, lo_h) = if is_bare {
            let dy = 76_u32;
            let avail = th.saturating_sub(dy).max(120) as f32;
            let uh = (avail * 0.14).round().clamp(42.0, 132.0);
            let gap = 8.0_f32;
            let ly0 = dy as f32 + uh + gap;
            (dy, dy as f32, uh, tw, ly0, (th as f32 - ly0).max(60.0))
        } else {
            let uh = (th as f32 * UPPER_VFD_V_END).floor().max(36.0);
            let uw = ((tw as f32 * UPPER_VFD_WIDTH_RATIO).round() as u32).clamp(160, tw);
            let ly0 = (th as f32 * LOWER_VFD_V_START).ceil().max(uh + 2.0);
            (0_u32, 0.0, uh, uw, ly0, (th as f32 - ly0).max(80.0))
        };

        // Upper 7909J bay: left info + [CDS]/[D.A.P.] pills, center 7-seg peak dB, right L/R bars.
        let up_wf = up_w as f32;
        let up_pad_x = (up_wf * 0.028).round().clamp(6.0, 34.0);
        let up_inner_w = (up_wf - 2.0 * up_pad_x).max(140.0);
        let pill_h = (up_h * 0.34).round().clamp(11.0, 36.0);
        let pill_y = (up_y0 + up_h * 0.56).round().min(up_y0 + up_h - pill_h - 3.0);
        let pill_w = (up_inner_w * 0.105).round().clamp(28.0, 120.0);
        let pill_gap = (up_inner_w * 0.016).round().clamp(4.0, 18.0);
        let up_pills = [
            [up_pad_x, pill_y, pill_w, pill_h],
            [up_pad_x + pill_w + pill_gap, pill_y, pill_w, pill_h],
        ];
        let seg_h = (up_h * 0.64).round().clamp(18.0, 72.0);
        let seg_w = (seg_h * 2.85).round().min(up_inner_w * 0.25);
        let seg_x = (up_pad_x + up_inner_w * 0.42).round();
        let seg_y = (up_y0 + (up_h - seg_h) * 0.50).round();
        let up_seg7_rect = [seg_x, seg_y, seg_w, seg_h];

        let lr_w = (up_inner_w * 0.28).round().clamp(52.0, 420.0);
        let lr_h = (up_h * 0.62).round().clamp(18.0, 68.0);
        let lr_x = (up_wf - up_pad_x - lr_w).round();
        let lr_y = (up_y0 + (up_h - lr_h) * 0.50).round();
        let up_lr_bar_rect = [lr_x, lr_y, lr_w, lr_h];

        // Lower 3347 bay: header pills, 11-band analyzer plot, bottom ISO Hz strip.
        let twf = tw as f32;
        let top_strip_h = (lo_h * if is_bare { 0.088 } else { 0.165 }).round().clamp(20.0, 72.0);
        let bot_strip_h = (lo_h * if is_bare { 0.082 } else { 0.135 }).round().clamp(16.0, 56.0);
        let lo_top_rule_y = (lo_y0 + top_strip_h).round();
        let lo_bot_rule_y = (th as f32 - bot_strip_h).round();
        let body_h = (lo_bot_rule_y - lo_top_rule_y).max(40.0);

        let pad_x = (twf * 0.026).round().clamp(8.0, 46.0);
        let left_margin = if tw >= 460 { (twf * 0.062).round().clamp(28.0, 96.0) } else { pad_x };
        let plot_y = (lo_top_rule_y + (body_h * 0.075).round().clamp(4.0, 20.0)).round();
        let plot_h = (lo_bot_rule_y - (body_h * 0.075).round().clamp(4.0, 20.0) - plot_y).max(32.0);
        let plot_w = (twf - left_margin - pad_x).max(160.0).floor();
        let bands_rect = [left_margin, plot_y, plot_w, plot_h];

        let lp_h = (top_strip_h * 0.62).round().clamp(12.0, 38.0);
        let lp_y = (lo_y0 + (top_strip_h - lp_h) * 0.50).round();
        let lp_w = (twf * 0.078).round().clamp(28.0, 96.0);
        let lp_gap = (twf * 0.012).round().clamp(4.0, 16.0);
        let right_edge = twf - pad_x;
        let lo_pills = [
            [right_edge - 4.0 * lp_w - 3.0 * lp_gap, lp_y, lp_w, lp_h],
            [right_edge - 3.0 * lp_w - 2.0 * lp_gap, lp_y, lp_w, lp_h],
            [right_edge - 2.0 * lp_w - lp_gap, lp_y, lp_w, lp_h],
            [right_edge - lp_w, lp_y, lp_w, lp_h],
        ];

        Self {
            total_w: tw,
            total_h: th,
            is_bare,
            dock_clear_y,
            up_w,
            up_y0,
            up_h,
            up_pills,
            up_seg7_rect,
            up_lr_bar_rect,
            lo_y0,
            lo_h,
            lo_top_rule_y,
            lo_bot_rule_y,
            lo_pills,
            bands_rect,
            top_strip_h,
            bot_strip_h,
        }
    }
}

/// 16-byte-aligned uniform buffer for `vfd_alpine_7909_stack.wgsl`.
#[repr(C)]
#[derive(Clone, Copy, Debug, Pod, Zeroable)]
pub struct VfdAlpine7909Uniform {
    pub canvas: [f32; 4],         // [tw, th, dock_clear_y, up_w]
    pub upper_bounds: [f32; 4],   // [up_y0, up_h, lo_y0, lo_h]
    pub lo_rules: [f32; 4],       // [lo_top_rule_y, lo_bot_rule_y, selected_band, pwr_off]
    pub up_seg7_rect: [f32; 4],   // [x, y, w, h]
    pub up_lr_bar_rect: [f32; 4], // [x, y, w, h]
    pub bands_rect: [f32; 4],     // [x, y, w, h]
    pub optics: [f32; 4],         // [vfd_luminance, signal_gate, punch, peak_db_tenths]
    pub panel_a: [f32; 4],        // [sfc_venue, disp_mode, bbe_on, subw_mode]
    pub panel_b: [f32; 4],        // [mem_idx, dap_on, meter_l, meter_r]
    pub up_pills: [[f32; 4]; 2],
    pub lo_pills: [[f32; 4]; 4],
    pub levels_mid_11: [[f32; 4]; 3],
    pub peaks_mid_11: [[f32; 4]; 3],
    pub levels_l_11: [[f32; 4]; 3],
    pub levels_r_11: [[f32; 4]; 3],
    pub peaks_l_11: [[f32; 4]; 3],
    pub peaks_r_11: [[f32; 4]; 3],
    pub sfc_curve_11: [[f32; 4]; 3],
}

impl Default for VfdAlpine7909Uniform {
    fn default() -> Self {
        Self::zeroed()
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct InkCacheKey {
    pub(super) out_w: u32,
    pub(super) out_h: u32,
    pub(super) is_bare: bool,
    pub(super) sfc_venue: u8,
    pub(super) disp_mode: u8,
    pub(super) bbe_on: bool,
    pub(super) subw_mode: u8,
    pub(super) mem_idx: u8,
    pub(super) dap_on: bool,
    pub(super) selected_band: u8,
    pub(super) sel_gain_q: i16,
    pub(super) pwr_off: bool,
}

pub(super) fn create_r8_tex(
    device: &wgpu::Device,
    label: &str,
    w: u32,
    h: u32,
) -> (wgpu::Texture, wgpu::TextureView, u64) {
    let (tw, th) = (w.max(1), h.max(1));
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d { width: tw, height: th, depth_or_array_layers: 1 },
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

pub(super) fn pack_11(v: &[f32; ALPINE_3347_BANDS]) -> [[f32; 4]; 3] {
    [
        [fin0(v[0]), fin0(v[1]), fin0(v[2]), fin0(v[3])],
        [fin0(v[4]), fin0(v[5]), fin0(v[6]), fin0(v[7])],
        [fin0(v[8]), fin0(v[9]), fin0(v[10]), 0.0],
    ]
}

fn sample_band_64(bands_64: &[f32; 64], fc: f32, bi: usize) -> f32 {
    let ls = 1000.0_f32.ln();
    let f_lo = (fc * 0.72).max(20.0);
    let f_hi = (fc * 1.38).min(19_500.0);
    let b0 = (((f_lo / 20.0).ln() / ls).clamp(0.0, 1.0) * 63.0).floor() as usize;
    let b1 = (((f_hi / 20.0).ln() / ls).clamp(0.0, 1.0) * 63.0).ceil() as usize;
    let (mut pk, mut sum, mut n) = (0.0_f32, 0.0_f32, 0usize);
    for &v in &bands_64[b0.min(63)..=b1.min(63)] {
        let fv = fin0(v).max(0.0);
        pk = pk.max(fv);
        sum += fv;
        n += 1;
    }
    let tilt = 1.0 + (bi as f32 / ALPINE_3347_BANDS as f32) * 0.40;
    ((pk * 0.65 + (sum / n.max(1) as f32) * 0.35) * tilt * 1.18).clamp(0.0, 0.97)
}

fn sample_band_512(spec_512: &[f32; 512], cqt_84: &[f32; 84], fc: f32, bi: usize) -> f32 {
    let ls = 1000.0_f32.ln();
    let f_lo = (fc * 0.74).max(20.0);
    let f_hi = (fc * 1.34).min(19_500.0);
    let b0 = (((f_lo / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).floor() as usize;
    let b1 = (((f_hi / 20.0).ln() / ls).clamp(0.0, 1.0) * 511.0).ceil() as usize;
    let (mut pk, mut sum, mut n) = (0.0_f32, 0.0_f32, 0usize);
    for &v in &spec_512[b0.min(511)..=b1.min(511)] {
        let fv = fin0(v).max(0.0);
        pk = pk.max(fv);
        sum += fv;
        n += 1;
    }
    let mut cqt_pk = 0.0_f32;
    if fc < 4200.0 {
        let c0 = (((f_lo / 32.703_197).max(1.0).log2() * 12.0).floor() as i32).clamp(0, 83) as usize;
        let c1 = (((f_hi / 32.703_197).max(1.0).log2() * 12.0).ceil() as i32).clamp(c0 as i32, 83) as usize;
        for &c in &cqt_84[c0..=c1] {
            cqt_pk = cqt_pk.max(fin0(c));
        }
    }
    let tilt = 1.0 + (bi as f32 / ALPINE_3347_BANDS as f32) * 0.42;
    ((pk * 0.64 + (sum / n.max(1) as f32) * 0.36).max(cqt_pk * 0.85) * tilt * 1.20).clamp(0.0, 0.97)
}

fn step_ballistic_11(
    lv: &mut [f32; ALPINE_3347_BANDS],
    pk: &mut [f32; ALPINE_3347_BANDS],
    tm: &mut [f32; ALPINE_3347_BANDS],
    vel: &mut [f32; ALPINE_3347_BANDS],
    i: usize,
    raw: f32,
    atk: f32,
    rel: f32,
    dt: f32,
) {
    let cur = lv[i];
    let nv = (cur + (raw - cur) * if raw >= cur { atk } else { rel }).clamp(0.0, 0.97);
    lv[i] = if nv < 1.0e-5 { 0.0 } else { nv };
    if lv[i] >= pk[i] {
        pk[i] = lv[i];
        tm[i] = PEAK_HOLD_SEC;
        vel[i] = 0.0;
    } else if tm[i] > 0.0 {
        tm[i] = (tm[i] - dt).max(0.0);
    } else {
        vel[i] = (vel[i] + PEAK_GRAVITY * dt).min(2.3);
        pk[i] = (pk[i] - vel[i] * dt).max(lv[i]);
    }
}

/// Zero-allocation stereo 11-band ballistics, upper `7909J` dBFS readout & strict silence gate.
#[derive(Clone, Copy, Debug)]
pub struct Alpine7909AudioState {
    pub levels_mid_11: [f32; ALPINE_3347_BANDS],
    pub peaks_mid_11: [f32; ALPINE_3347_BANDS],
    pub levels_l_11: [f32; ALPINE_3347_BANDS],
    pub levels_r_11: [f32; ALPINE_3347_BANDS],
    pub peaks_l_11: [f32; ALPINE_3347_BANDS],
    pub peaks_r_11: [f32; ALPINE_3347_BANDS],
    tm_m: [f32; ALPINE_3347_BANDS],
    vel_m: [f32; ALPINE_3347_BANDS],
    tm_l: [f32; ALPINE_3347_BANDS],
    vel_l: [f32; ALPINE_3347_BANDS],
    tm_r: [f32; ALPINE_3347_BANDS],
    vel_r: [f32; ALPINE_3347_BANDS],
    pub meter_l: f32,
    pub meter_r: f32,
    pub peak_db_tenths: u16,
    pub punch: f32,
    pub bounce_energy: f32,
    silence_sec: f32,
    pub signal_gate: f32,
}

impl Default for Alpine7909AudioState {
    fn default() -> Self {
        Self {
            levels_mid_11: [0.0; ALPINE_3347_BANDS],
            peaks_mid_11: [0.0; ALPINE_3347_BANDS],
            levels_l_11: [0.0; ALPINE_3347_BANDS],
            levels_r_11: [0.0; ALPINE_3347_BANDS],
            peaks_l_11: [0.0; ALPINE_3347_BANDS],
            peaks_r_11: [0.0; ALPINE_3347_BANDS],
            tm_m: [0.0; ALPINE_3347_BANDS],
            vel_m: [0.0; ALPINE_3347_BANDS],
            tm_l: [0.0; ALPINE_3347_BANDS],
            vel_l: [0.0; ALPINE_3347_BANDS],
            tm_r: [0.0; ALPINE_3347_BANDS],
            vel_r: [0.0; ALPINE_3347_BANDS],
            meter_l: 0.0,
            meter_r: 0.0,
            peak_db_tenths: 480,
            punch: 0.0,
            bounce_energy: 0.0,
            silence_sec: 0.0,
            signal_gate: 0.0,
        }
    }
}

impl Alpine7909AudioState {
    pub fn reset(&mut self) {
        *self = Self::default();
    }

    pub fn step_audio(
        &mut self,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
        sfc_venue: u8,
        user_eq_db: &[f32; ALPINE_3347_BANDS],
        bbe_on: bool,
        pwr_off: bool,
    ) {
        if pwr_off {
            self.reset();
            return;
        }
        let dt = fin0(dt_sec).clamp(0.0, 0.05);
        let (mut pk_l, mut pk_r) = (0.0_f32, 0.0_f32);
        for i in 0..512 {
            pk_l = pk_l.max(fin0(snap.pcm_lr[i][0]).abs()).max(fin0(snap.waveform_512_l[i]).abs());
            pk_r = pk_r.max(fin0(snap.pcm_lr[i][1]).abs()).max(fin0(snap.waveform_512_r[i]).abs());
        }
        if controller::is_snapshot_silent(snap) && pk_l.max(pk_r) <= 5.0e-4 {
            self.silence_sec += dt;
            let damp = (-dt / SILENCE_TAU).exp();
            let decay = |s: &mut [f32]| {
                for v in s.iter_mut() {
                    *v *= damp;
                    if !v.is_finite() || v.abs() < 1.0e-5 { *v = 0.0; }
                }
            };
            for arr in [
                &mut self.levels_mid_11, &mut self.peaks_mid_11,
                &mut self.levels_l_11, &mut self.levels_r_11,
                &mut self.peaks_l_11, &mut self.peaks_r_11,
                &mut self.tm_m, &mut self.vel_m,
                &mut self.tm_l, &mut self.vel_l,
                &mut self.tm_r, &mut self.vel_r,
            ] {
                decay(arr);
            }
            for v in [&mut self.meter_l, &mut self.meter_r, &mut self.punch, &mut self.bounce_energy] {
                *v *= damp;
                if !v.is_finite() || v.abs() < 1.0e-5 { *v = 0.0; }
            }
            let mut max_e = self.meter_l.max(self.meter_r);
            for i in 0..ALPINE_3347_BANDS {
                max_e = max_e.max(self.levels_mid_11[i]).max(self.peaks_mid_11[i])
                    .max(self.peaks_l_11[i]).max(self.peaks_r_11[i]);
            }
            if max_e < 1.0e-5 {
                self.signal_gate = 0.0;
                self.peak_db_tenths = 480;
            } else {
                let g = (max_e * 3.0).clamp(0.0, 1.0) * (-self.silence_sec / 0.05).exp();
                self.signal_gate = if g < 1.0e-5 { 0.0 } else { g };
            }
            return;
        }

        self.silence_sec = 0.0;
        self.signal_gate = 1.0;
        let has_iso = controller::snapshot_has_iso31(snap);
        let atk = 1.0 - (-dt / TAU_ATTACK).exp();
        let rel = 1.0 - (-dt / TAU_DECAY).exp();
        let meter_rel = 1.0 - (-dt / 0.11).exp();
        let punch = fin0(snap.transient_punch).clamp(0.0, 1.0);
        self.punch = punch;
        let sfc_c = compute_sfc_curve_11(sfc_venue, user_eq_db);
        let mut sum_e = 0.0_f32;

        for (i, &fc) in BANDS_11_ALPINE_3347_HZ.iter().enumerate() {
            let tilt = 0.96 + (i as f32 / (ALPINE_3347_BANDS - 1) as f32) * 0.28;
            let bbe_lift = if bbe_on && i >= 7 { 0.06 } else { 0.0 };
            let (mut rm, mut rl, mut rr) = if has_iso {
                let m = controller::sample_iso31_rta01(&snap.iso31_mid, &snap.percussive_energy_31, punch, fc);
                let l = controller::sample_iso31_rta01(&snap.iso31_l, &snap.percussive_energy_31, punch, fc);
                let r = controller::sample_iso31_rta01(&snap.iso31_r, &snap.percussive_energy_31, punch, fc);
                ((m * tilt).clamp(0.0, 0.97), (l * tilt).clamp(0.0, 0.97), (r * tilt).clamp(0.0, 0.97))
            } else {
                let m = sample_band_512(&snap.bands_512_mid, &snap.cqt_84, fc, i);
                let l = sample_band_64(&snap.bands_64_l, fc, i);
                let r = sample_band_64(&snap.bands_64_r, fc, i);
                (m, l, r)
            };
            let shape = (sfc_c[i] * 0.14 + bbe_lift).max(-0.08);
            if rm > 1.0e-4 { rm = (rm + shape).clamp(0.0, 0.97); }
            if rl > 1.0e-4 { rl = (rl + shape).clamp(0.0, 0.97); }
            if rr > 1.0e-4 { rr = (rr + shape).clamp(0.0, 0.97); }
            step_ballistic_11(&mut self.levels_mid_11, &mut self.peaks_mid_11, &mut self.tm_m, &mut self.vel_m, i, rm, atk, rel, dt);
            step_ballistic_11(&mut self.levels_l_11, &mut self.peaks_l_11, &mut self.tm_l, &mut self.vel_l, i, rl, atk, rel, dt);
            step_ballistic_11(&mut self.levels_r_11, &mut self.peaks_r_11, &mut self.tm_r, &mut self.vel_r, i, rr, atk, rel, dt);
            sum_e += self.levels_mid_11[i];
        }

        let tgt_l = (pk_l * 1.15).max(fin0(snap.rms_l) * 1.65).clamp(0.0, 1.0);
        let tgt_r = (pk_r * 1.15).max(fin0(snap.rms_r) * 1.65).clamp(0.0, 1.0);
        self.meter_l = (self.meter_l + (tgt_l - self.meter_l) * if tgt_l >= self.meter_l { atk } else { meter_rel }).clamp(0.0, 1.0);
        self.meter_r = (self.meter_r + (tgt_r - self.meter_r) * if tgt_r >= self.meter_r { atk } else { meter_rel }).clamp(0.0, 1.0);
        let pk_db = 20.0 * self.meter_l.max(self.meter_r).max(1.0e-4).log10();
        self.peak_db_tenths = ((-pk_db).clamp(0.0, 48.0) * 10.0).round() as u16;
        let avg = (sum_e / ALPINE_3347_BANDS as f32).clamp(0.0, 1.0);
        self.bounce_energy += (avg - self.bounce_energy) * 0.28;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn alpine_7909_uniform_geom_sfc_and_silence_gate() {
        assert_eq!(BANDS_11_ALPINE_3347_HZ.len(), 11);
        assert_eq!(std::mem::size_of::<VfdAlpine7909Uniform>() % 16, 0);
        let g_min = Alpine7909DisplayGeom::compute(160, 90, false);
        assert_eq!((g_min.total_w, g_min.total_h), (320, 200));
        assert!(g_min.up_h < g_min.lo_y0);
        let g_bare = Alpine7909DisplayGeom::compute(1920, 1080, true);
        assert_eq!(g_bare.dock_clear_y, 76);
        assert!(g_bare.up_y0 >= 76.0 && g_bare.lo_y0 > g_bare.up_y0 + g_bare.up_h);

        let eq = [2.0; 11];
        assert_eq!(compute_sfc_curve_11(0, &eq), [0.0; 11]);
        assert!(compute_sfc_curve_11(2, &eq)[0] > 0.4);

        let mut st = Alpine7909AudioState::default();
        assert_eq!(st.signal_gate, 0.0);
        let mut live = AudioFrameSnapshot::default();
        for b in 0..24 {
            live.iso31_mid[b] = 0.14;
            live.iso31_l[b] = 0.25;
            live.iso31_r[b] = 0.06;
        }
        live.rms_l = 0.52;
        live.rms_r = 0.42;
        for _ in 0..14 {
            st.step_audio(&live, 1.0 / 60.0, 1, &[0.0; 11], true, false);
        }
        assert_eq!(st.signal_gate, 1.0);
        assert!(st.levels_mid_11[1] > 0.35 && st.levels_l_11[1] > st.levels_r_11[1]);
        let silent = AudioFrameSnapshot::default();
        for _ in 0..64 {
            st.step_audio(&silent, 1.0 / 60.0, 1, &[0.0; 11], true, false);
        }
        assert_eq!(st.signal_gate, 0.0);
        assert_eq!(st.levels_mid_11, [0.0; 11]);
        assert_eq!(st.meter_l, 0.0);
        st.step_audio(&live, 1.0 / 60.0, 1, &[0.0; 11], true, false);
        st.reset();
        assert_eq!(st.signal_gate, 0.0);
    }
}
