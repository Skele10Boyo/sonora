use std::collections::HashMap;
use std::sync::Arc;

use sonora_core::{
    fin0, AudioFrameSnapshot, DspChainState, GhostTonalComparison, HardwareDisplayKind,
    PresetParamValue, ISO_31_BANDS, ISO_31_CENTERS_HZ,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::glb_scene::GlbScene;

/// Shared bezel safety margin (pixels) preventing raised 3D inner bezels from clipping edge Hz/dB text.
pub const BEZEL_SAFE_INSET_PX: f32 = 24.0;

/// Instantaneous diegetic light spill emitted from active hardware displays/sculptures onto nearby metal & troughs.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct DiegeticBounceLight {
    /// World-space line-emitter anchor `[x, y, z, falloff_radius_m]`.
    pub pos_radius: [f32; 4],
    /// Linear HDR bounce tint and scalar intensity `[r, g, b, power]`.
    pub color_power: [f32; 4],
}

/// Object-safe lifecycle controller for modular preset display/sculpture compute + articulation backends.
pub trait DisplayController: Send {
    /// Called immediately after the preset's `.glb` `GlbScene` has been mounted.
    fn mount(&mut self, _device: &wgpu::Device, _queue: &wgpu::Queue, _scene: Option<&mut GlbScene>) {}

    /// Called before GPU resources are dropped on preset switch or shutdown.
    fn unmount(&mut self) {}

    /// Updates physics/ballistics, stages 3D sculpture node articulation (if any), and dispatches compute work.
    fn dispatch_compute(
        &mut self,
        queue: &wgpu::Queue,
        encoder: &mut wgpu::CommandEncoder,
        audio_group0: &AudioGroup0Resources,
        scene: Option<&mut GlbScene>,
        snap: &AudioFrameSnapshot,
        dt_sec: f32,
    );

    /// Output `Rgba16Float` display/palette texture bound to `t_display` in `pbr.wgsl`.
    fn display_view(&self) -> &wgpu::TextureView;

    /// Exact active GPU VRAM footprint of this controller's textures & buffers.
    fn active_vram_bytes(&self) -> u64;

    /// Receives live `Shift+A` `PresetParamDescriptor` slider/toggle/choice mutations.
    fn apply_preset_params(&mut self, params: &[(&str, PresetParamValue)]);

    /// Optional inline mastering DSP state sync (bypass, DBFB, soundfield, EQ).
    fn sync_dsp_state(&mut self, _state: &DspChainState) {}

    /// Optional loudness-matched Ghost Reference DNA overlay sync (`Ctrl+R` / `Shift+R`).
    fn sync_ghost_reference(&mut self, _ghost: &GhostTonalComparison) {}

    /// Optional master volume / attenuator normalization (`[0..1]`).
    fn set_master_volume_norm(&mut self, _norm: f32) {}

    /// Optional front-panel switch state sync for bespoke analog meter consoles (`hw-ta-n77`).
    fn sync_ta_n77es_panel(
        &mut self,
        _meter_lamp_on: bool,
        _lamp_dim_gain: f32,
        _range_x01: bool,
        _peak_hold_on: bool,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel cursor/memory/display sync for bespoke dual-stereo EQ VFD (`hw-seq-711`).
    #[allow(clippy::too_many_arguments)]
    fn sync_seq_711_panel(
        &mut self,
        _eq_db: [i8; 7],
        _active_memory: u8,
        _selected_band: u8,
        _cursor_highlight: bool,
        _display_mode: u8,
        _eq_on: bool,
        _peak_hold_on: bool,
        _dimmer_gain: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel state sync for bespoke dual `10+10` true-stereo EQ VFD (`hw-seq-333`).
    #[allow(clippy::too_many_arguments)]
    fn sync_seq_333_panel(
        &mut self,
        _eq_l_db: [i8; 10],
        _eq_r_db: [i8; 10],
        _input_sel: u8,
        _mic_cal: bool,
        _eq_routing: u8,
        _character_rev: bool,
        _eq_ch_mode: u8,
        _active_mem: u8,
        _selected_band: u8,
        _display_mode: u8,
        _dimmer_gain: f32,
        _phosphor_gain: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel state sync for bespoke 14-fader split-stereo FL EQ (`hw-seq-411`).
    #[allow(clippy::too_many_arguments)]
    fn sync_seq_411_panel(
        &mut self,
        _eq_l_db: [f32; 7],
        _eq_r_db: [f32; 7],
        _eq_on: bool,
        _tape_monitor: bool,
        _lr_linked: bool,
        _vfd_mode: u8,
        _dimmer_gain: f32,
        _phosphor_gain: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel DSP/EQ/PEQ/Jog sync for bespoke 24-band VFD (`technics-vfd`).
    #[allow(clippy::too_many_arguments)]
    fn sync_ge90_panel(
        &mut self,
        _dsp_mode: u8,
        _eq_preset: u8,
        _user_slot: i8,
        _eq_on: bool,
        _spectrum_mode: u8,
        _selected_band: u8,
        _peq_band_idx: [u8; 3],
        _peq_gains_db: [f32; 3],
        _q_narrow: bool,
        _jog_freq_mode: bool,
        _dimmer_gain: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel channel/mode/memory/lock sync for bespoke `technics-sh8066-touch`.
    #[allow(clippy::too_many_arguments)]
    fn sync_sh_8066_panel(
        &mut self,
        _eq_l_db: [i8; 12],
        _eq_r_db: [i8; 12],
        _active_memory: u8,
        _channel_mode: u8,
        _display_mode: u8,
        _eq_on: bool,
        _locked: bool,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel fader/memory/display/eq sync for bespoke `sansui-se9-servo`.
    #[allow(clippy::too_many_arguments)]
    fn sync_se_9_panel(
        &mut self,
        _eq_l_db: [f32; 8],
        _eq_r_db: [f32; 8],
        _active_memory: i32,
        _channel_mode: u8,
        _eq_on: bool,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel control/memory/trim sync for bespoke `klark-dn60-rt60`.
    #[allow(clippy::too_many_arguments)]
    fn sync_klark_dn60_panel(
        &mut self,
        _input_mic: bool,
        _a_weighting: bool,
        _res_2db: bool,
        _resp_mode: u8,
        _peak_detector: bool,
        _max_hold_on: bool,
        _clear_peaks_epoch: u32,
        _active_memory: i32,
        _mem_curve_31: [f32; 31],
        _ref_offset_db: f32,
        _intensity_gain: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Snapshot of live 31-column normalized levels (`30` ISO + `OVERALL`) for `STORE -> MEM 1..3`.
    fn dn60_live_levels(&self) -> Option<[f32; 31]> {
        None
    }

    /// Optional front-panel display/crossover/dimmer/volume sync for bespoke `car-pioneer-p99rs`.
    #[allow(clippy::too_many_arguments)]
    fn sync_pioneer_p99rs_panel(
        &mut self,
        _oel_mode: u8,
        _xover_on: bool,
        _xover_focus: u8,
        _auto_ta_on: bool,
        _oel_gain: f32,
        _vol_step: u8,
        _source_idx: u8,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel view/illum/preset/dimmer/volume sync for bespoke `car-alpine-cda9887`.
    #[allow(clippy::too_many_arguments)]
    fn sync_alpine_cda9887_panel(
        &mut self,
        _view_mode: u8,
        _illum_idx: u8,
        _imprint_on: bool,
        _mx_pro_on: bool,
        _preset_idx: u8,
        _biolite_gain: f32,
        _vol_step: u8,
        _source_idx: u8,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel DSP/illum/bypass/memory/fader sync for bespoke `car-sony-xr-c900`.
    #[allow(clippy::too_many_arguments)]
    fn sync_sony_xrc900_panel(
        &mut self,
        _dsp_mode: u8,
        _illum_mode: u8,
        _direct_vol: bool,
        _mem_code: u8,
        _vol_step: u8,
        _eq_gains_db: [f32; 10],
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel FL/illum/DSP/att/dimmer/volume sync for bespoke `car-kenwood-kdc`.
    #[allow(clippy::too_many_arguments)]
    fn sync_kenwood_kdc_panel(
        &mut self,
        _disp_mode: u8,
        _illum_mode: u8,
        _att_active: bool,
        _dimmer_on: bool,
        _sys_q_preset: u8,
        _user_q_active: bool,
        _effective_tone_db: [f32; 3],
        _srs_wow_mode: u8,
        _bms_boost_step: u8,
        _es_xover_mode: u8,
        _vol_step: u8,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel VFD/DSP/input/stream/dimmer/mute/volume sync for bespoke `hw-ta-e9000`.
    #[allow(clippy::too_many_arguments)]
    fn sync_ta_e9000_panel(
        &mut self,
        _vfd_mode: u8,
        _sf_mode: u8,
        _eq_preset: u8,
        _input_idx: u8,
        _stream_diag: bool,
        _dimmer_gain: f32,
        _muted: bool,
        _volume_norm: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel D.R.C./PEQ/Early-Ref/input/dimmer/mute/volume sync for bespoke `hw-ta-e1000`.
    #[allow(clippy::too_many_arguments)]
    fn sync_ta_e1000_panel(
        &mut self,
        _peq_on: bool,
        _drc_on: bool,
        _surr_on: bool,
        _selected_band: u8,
        _peq_gains_db: [f32; 3],
        _peq_q_steps: [u8; 3],
        _drc_step: i8,
        _vfd_center_mode: u8,
        _sf_prog: u8,
        _input_idx: u8,
        _dimmer_gain: f32,
        _phosphor_gain: f32,
        _muted: bool,
        _volume_norm: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel quartz tuner / DBFB / PEQ / surround / Pulse D/A sync for bespoke `hw-str-d2020`.
    #[allow(clippy::too_many_arguments)]
    fn sync_str_d2020_panel(
        &mut self,
        _vfd_mode: u8,
        _input_idx: u8,
        _tuner_is_am: bool,
        _tuner_preset_idx: u8,
        _tuner_freq_khz: u32,
        _dbfb_on: bool,
        _dbfb_contour_db: f32,
        _peq_on: bool,
        _tone_gains_db: [f32; 3],
        _surr_mode: u8,
        _speakers_a: bool,
        _speakers_b: bool,
        _dimmer_gain: f32,
        _phosphor_gain: f32,
        _muted: bool,
        _volume_norm: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel architectural grid / Quartz tuner / DBFB / Legato Linear sync for `hw-str-av850`.
    #[allow(clippy::too_many_arguments)]
    fn sync_str_av850_panel(
        &mut self,
        _input_idx: u8,
        _surr_mode: u8,
        _dbfb_on: bool,
        _dbfb_boost: f32,
        _vfd_dimmer: f32,
        _muted: bool,
        _volume_norm: f32,
        _speakers_a: bool,
        _speakers_b: bool,
        _bass_db: i8,
        _treble_db: i8,
        _tuner_is_am: bool,
        _tuner_preset_idx: u8,
        _tuner_freq_khz: u32,
        _memory_armed: bool,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel 9-band / Dolby Pro-Logic / DBFB / servo volume sync for `hw-sony-str-d1011s`.
    #[allow(clippy::too_many_arguments)]
    fn sync_str_d1011s_panel(
        &mut self,
        _input_idx: u8,
        _pro_logic_mode: u8,
        _dbfb_mode: u8,
        _dbfb_level: f32,
        _vfd_dimmer: f32,
        _muted: bool,
        _volume_norm: f32,
        _speakers_a: bool,
        _speakers_b: bool,
        _bass_db: f32,
        _treble_db: f32,
        _delay_ms: u8,
        _rear_level_db: i8,
        _test_tone: bool,
        _tuner_is_am: bool,
        _tuner_preset_idx: u8,
        _tuner_freq_khz: u32,
        _memory_armed: bool,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel 15-band 3D waterfall / Bi-Amp / Groove / Jog sync for `hw-sony-mhc-99es`.
    #[allow(clippy::too_many_arguments)]
    fn sync_mhc_99es_panel(
        &mut self,
        _vfd_view: u8,
        _groove_dbfb_mode: u8,
        _vfd_dimmer: f32,
        _input_idx: u8,
        _surround_mode: u8,
        _geq_on: bool,
        _geq_15_db: [f32; 15],
        _pfile_idx: u8,
        _selected_band: u8,
        _bass_db: f32,
        _treble_db: f32,
        _muted: bool,
        _timer_on: bool,
        _volume_norm: f32,
        _tuner_is_am: bool,
        _tuner_freq_khz: u32,
        _is_bare_viewport: bool,
    ) {}

    /// Instantaneous colored light spill cast onto adjacent hardware chamfers and troughs.
    fn diegetic_bounce(&self) -> DiegeticBounceLight {
        DiegeticBounceLight::default()
    }

    /// Resizes the controller's `Rgba16Float` display texture to native viewport/aperture pixels.
    /// Returns the signed VRAM byte delta `(new_bytes - old_bytes)`.
    fn ensure_resolution(&mut self, _device: &wgpu::Device, _width: u32, _height: u32) -> i64 {
        0
    }

    /// Prepares a direct-to-HDR fullscreen view (e.g. `vectorscope` phosphor goniometer)
    /// bypassing any intermediate `5120x1440` display texture. Returns signed VRAM delta.
    fn prepare_direct_view(
        &mut self,
        _device: &wgpu::Device,
        _queue: &wgpu::Queue,
        _vp_w: u32,
        _vp_h: u32,
        _top_inset_px: f32,
    ) -> i64 {
        0
    }

    /// Draws directly into the bay's `Rgba16Float` HDR render target in a single `dc = 1, tris = 2`
    /// fullscreen pass. Returns `true` if handled (skipping `Faceplate2dCompositor::draw`).
    fn draw_direct_hdr(
        &self,
        _queue: &wgpu::Queue,
        _encoder: &mut wgpu::CommandEncoder,
        _target_hdr_view: &wgpu::TextureView,
    ) -> bool {
        false
    }

    /// Read-only snapshot of live parameter values for diagnostics and automated bench audits.
    fn debug_param_summary(&self) -> Vec<(String, f32)> {
        Vec::new()
    }
}

/// Allocates a native-DPI `Rgba16Float` compute output texture + default view and returns its byte footprint.
pub fn create_display_target(
    device: &wgpu::Device,
    label: &str,
    width: u32,
    height: u32,
) -> (wgpu::Texture, wgpu::TextureView, u64) {
    let w = width.max(320);
    let h = height.max(200);
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some(label),
        size: wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Rgba16Float,
        usage: wgpu::TextureUsages::STORAGE_BINDING | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    let view = tex.create_view(&wgpu::TextureViewDescriptor::default());
    let bytes = (w as u64) * (h as u64) * 8;
    (tex, view, bytes)
}

/// Returns `true` when `snap` contains digital silence across bands, CQT, ISO-31, transient, and waveform.
#[inline]
pub fn is_snapshot_silent(snap: &AudioFrameSnapshot) -> bool {
    let mut max_e = snap
        .fast_transient
        .abs()
        .max(snap.macro_envelope.abs())
        .max(snap.transient_punch.abs());
    if max_e > 5.0e-4 {
        return false;
    }
    for &v in &snap.bands_128_mid {
        max_e = max_e.max(v.abs());
        if max_e > 5.0e-4 {
            return false;
        }
    }
    for &v in &snap.cqt_84 {
        max_e = max_e.max(v.abs());
        if max_e > 5.0e-4 {
            return false;
        }
    }
    for &v in snap
        .iso31_mid
        .iter()
        .chain(snap.iso31_l.iter())
        .chain(snap.iso31_r.iter())
    {
        if v.abs() > 5.0e-4 {
            return false;
        }
    }
    for &v in &snap.waveform_512_l {
        if v.abs() > 5.0e-4 {
            return false;
        }
    }
    for &v in &snap.waveform_512_r {
        if v.abs() > 5.0e-4 {
            return false;
        }
    }
    if snap
        .peak_l
        .abs()
        .max(snap.peak_r.abs())
        .max(snap.rms_l.abs())
        .max(snap.rms_r.abs())
        > 5.0e-4
    {
        return false;
    }
    for &[l, r] in &snap.stereo_pcm_1024 {
        if l.abs() > 5.0e-4 || r.abs() > 5.0e-4 {
            return false;
        }
    }
    for &v in &snap.azimuth_64 {
        if v.abs() > 5.0e-4 {
            return false;
        }
    }
    for &db in &snap.spec_reassigned_dbfs {
        if db > -115.0 {
            return false;
        }
    }
    true
}

/// Returns `true` when `snap` carries live multi-rate IEC 61260 energy (as opposed to legacy
/// synthetic test snapshots that only populate `bands_512_*`).
#[inline]
pub fn snapshot_has_iso31(snap: &AudioFrameSnapshot) -> bool {
    snap.iso31_mid
        .iter()
        .chain(snap.iso31_l.iter())
        .chain(snap.iso31_r.iter())
        .any(|&v| fin0(v) > 1.0e-6)
}

/// Maps linear multi-rate IEC 61260 peak-RMS amplitude onto a calibrated `-64 .. -6 dBFS` RTA range.
#[inline]
pub fn iso31_lin_to_rta01(lin: f32) -> f32 {
    let a = fin0(lin);
    if a <= 1.0e-5 {
        return 0.0;
    }
    let db = 20.0 * a.log10();
    ((db + 64.0) / 58.0).clamp(0.0, 1.0)
}

/// Log-frequency linear interpolation across the 31 ISO 1/3-octave center frequencies (`20 Hz .. 20 kHz`).
#[inline]
pub fn sample_iso31_lin_log(iso31: &[f32; ISO_31_BANDS], freq_hz: f32) -> f32 {
    let f_min = ISO_31_CENTERS_HZ[0];
    let f_max = ISO_31_CENTERS_HZ[ISO_31_BANDS - 1];
    let u = ((freq_hz.clamp(f_min, f_max) / f_min).ln() / (f_max / f_min).ln())
        * (ISO_31_BANDS - 1) as f32;
    let i0 = (u.floor() as usize).min(ISO_31_BANDS - 1);
    let i1 = (i0 + 1).min(ISO_31_BANDS - 1);
    let frac = (u - i0 as f32).clamp(0.0, 1.0);
    let a = fin0(iso31[i0]).max(0.0);
    let b = fin0(iso31[i1]).max(0.0);
    a + (b - a) * frac
}

/// Samples calibrated `[0..1]` multi-rate IEC 61260 RTA energy with subtle HPSS percussive snap.
#[inline]
pub fn sample_iso31_rta01(
    iso31: &[f32; ISO_31_BANDS],
    perc31: &[f32; ISO_31_BANDS],
    transient_punch: f32,
    freq_hz: f32,
) -> f32 {
    let lin = sample_iso31_lin_log(iso31, freq_hz);
    if lin <= 1.0e-5 {
        return 0.0;
    }
    let perc = sample_iso31_lin_log(perc31, freq_hz);
    (iso31_lin_to_rta01(lin)
        + 0.12 * iso31_lin_to_rta01(perc) * fin0(transient_punch).clamp(0.0, 1.0))
        .clamp(0.0, 1.0)
}

/// Exponentially damps a slice of visual states toward exact `0.0` during prolonged digital silence.
#[inline]
pub fn damp_slice_f32(vals: &mut [f32], damp: f32) {
    for v in vals.iter_mut() {
        *v *= damp;
        if v.abs() < 1.0e-4 {
            *v = 0.0;
        }
    }
}

/// Factory provider registered with `DisplayControllerRegistry` for one or more `HardwareDisplayKind`s.
pub trait DisplayProvider: Send + Sync {
    fn supports(&self, kind: HardwareDisplayKind) -> bool;

    fn create_controller(
        &self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        audio_group0: &AudioGroup0Resources,
        kind: HardwareDisplayKind,
    ) -> Box<dyn DisplayController>;
}

/// Trait-driven registry routing Wave 11+ (and future waves) display/sculpture controllers
/// without adding bespoke per-wave runtime fields to `SonoraRenderer`.
#[derive(Default)]
pub struct DisplayControllerRegistry {
    providers: Vec<Arc<dyn DisplayProvider>>,
    route_cache: HashMap<HardwareDisplayKind, usize>,
    last_ghost_ref: GhostTonalComparison,
}

impl DisplayControllerRegistry {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn set_ghost_reference(&mut self, ghost: GhostTonalComparison) {
        self.last_ghost_ref = ghost;
    }

    pub fn register<P: DisplayProvider + 'static>(&mut self, provider: P) {
        self.providers.push(Arc::new(provider));
        self.route_cache.clear();
    }

    pub fn supports(&self, kind: HardwareDisplayKind) -> bool {
        if self.route_cache.contains_key(&kind) {
            return true;
        }
        self.providers.iter().any(|p| p.supports(kind))
    }

    pub fn create(
        &mut self,
        device: &wgpu::Device,
        queue: &wgpu::Queue,
        audio_group0: &AudioGroup0Resources,
        kind: HardwareDisplayKind,
    ) -> Option<Box<dyn DisplayController>> {
        let provider_idx = if let Some(&idx) = self.route_cache.get(&kind) {
            idx
        } else {
            let found = self.providers.iter().position(|p| p.supports(kind))?;
            self.route_cache.insert(kind, found);
            found
        };
        let provider = self.providers.get(provider_idx)?;
        let mut ctrl = provider.create_controller(device, queue, audio_group0, kind);
        ctrl.sync_ghost_reference(&self.last_ghost_ref);
        Some(ctrl)
    }
}

/// Builds the default `DisplayControllerRegistry` with every modular display/sculpture provider
/// (including Wave F / Pass F2 `VfdSeq333Provider`, Pass F3 `VfdTaE1000Provider`, and Pass F5 `VfdSeq411Provider`).
pub(crate) fn build_default_controller_registry(
    device: &wgpu::Device,
    audio_group0: &AudioGroup0Resources,
    materials: &Arc<crate::faceplates::OpticalMaterialPack>,
) -> DisplayControllerRegistry {
    use crate::displays::{
        BioliteAlpineCda9887Provider, GoniometerProvider, LedKlarkDn60Provider, LoudnessProvider,
        NdspWave15Provider, OelPioneerP99RsProvider, RtaWave11Provider, RtaWave12Provider,
        ScopeProvider, ScopesWave13Provider, ScopesWave14Provider, SpectrogramProvider,
        VfdKenwoodKdcProvider, VfdMhc99EsProvider, VfdSe9Provider, VfdSeq333Provider, VfdSeq411Provider,
        VfdSeq711Provider, VfdSh8066Provider, VfdSonyXrC900Provider, VfdStrAv850Provider,
        VfdStrD1011SProvider, VfdStrD2020Provider, VfdTaE1000Provider, VfdTaE9000Provider,
        VfdTechnicsGe90Provider, VuTaN77EsProvider, Wave16FlagshipProvider,
    };
    let mut reg = DisplayControllerRegistry::new();
    reg.register(RtaWave11Provider::new(device, audio_group0));
    reg.register(RtaWave12Provider::new(device, audio_group0));
    reg.register(ScopesWave13Provider::new(device, audio_group0));
    reg.register(ScopesWave14Provider::new(device, audio_group0));
    reg.register(NdspWave15Provider::new(device, audio_group0));
    reg.register(Wave16FlagshipProvider::new(device, audio_group0));
    reg.register(crate::controllers::Wave20PhysicalOpticsProvider::new(device, audio_group0));
    reg.register(crate::controllers::Wave21VoxelPcbProvider::new(device, audio_group0));
    reg.register(crate::controllers::Wave22CausticNatureProvider::new(device, audio_group0));
    reg.register(VuTaN77EsProvider::new(device, audio_group0, materials));
    reg.register(VfdMhc99EsProvider::new(device, audio_group0));
    reg.register(VfdStrAv850Provider::new(device, audio_group0));
    reg.register(VfdStrD1011SProvider::new(device, audio_group0));
    reg.register(VfdStrD2020Provider::new(device, audio_group0));
    reg.register(VfdSeq333Provider::new(device, audio_group0));
    reg.register(VfdSeq411Provider::new(device, audio_group0));
    reg.register(VfdSeq711Provider::new(device, audio_group0));
    reg.register(VfdSh8066Provider::new(device, audio_group0));
    reg.register(VfdSe9Provider::new(device, audio_group0));
    reg.register(VfdTechnicsGe90Provider::new(device, audio_group0));
    reg.register(LedKlarkDn60Provider::new(device, audio_group0));
    reg.register(OelPioneerP99RsProvider::new(device, audio_group0));
    reg.register(BioliteAlpineCda9887Provider::new(device, audio_group0));
    reg.register(VfdSonyXrC900Provider::new(device, audio_group0));
    reg.register(VfdKenwoodKdcProvider::new(device, audio_group0));
    reg.register(VfdTaE1000Provider::new(device, audio_group0));
    reg.register(VfdTaE9000Provider::new(device, audio_group0));
    reg.register(GoniometerProvider::new(device, audio_group0));
    reg.register(SpectrogramProvider::new(device, audio_group0));
    reg.register(LoudnessProvider::new(device, audio_group0));
    reg.register(ScopeProvider::new(device, audio_group0));
    reg
}
