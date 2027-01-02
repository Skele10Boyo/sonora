use std::collections::HashMap;
use std::sync::Arc;

use sonora_core::{
    AudioFrameSnapshot, DspChainState, GhostTonalComparison, HardwareDisplayKind, PresetParamValue,
};

use crate::audio_gpu::AudioGroup0Resources;
use crate::glb_scene::GlbScene;

#[path = "controller_helpers.rs"]
mod controller_helpers;
pub use self::controller_helpers::*;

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

    /// Optional front-panel 9-band + SUB / LPF / EQ routing / pattern sync for bespoke `car-sony-xe744`.
    #[allow(clippy::too_many_arguments)]
    fn sync_sony_xe744_panel(
        &mut self,
        _disp_pattern: u8,
        _sub_lpf: u8,
        _illum_dimmer: f32,
        _eq_routing: u8,
        _preset_idx: u8,
        _selected_band: u8,
        _eq_9_db: [f32; 9],
        _sub_level: f32,
        _input_fader_norm: f32,
        _pwr_att_mode: u8,
        _memory_armed: bool,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel 9-fader EQ / SUB Xover / peak-hold / dimmer sync for bespoke `car-sony-xe90mk2`.
    #[allow(clippy::too_many_arguments)]
    fn sync_sony_xe90mk2_panel(
        &mut self,
        _eq_enabled: bool,
        _sub_xover: u8,
        _amber_dimmer: f32,
        _contour_code: u8,
        _peak_hold_on: bool,
        _eq_9_db: [f32; 9],
        _sub_level: f32,
        _input_gain_norm: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel 11-band + SUB phase/LPF / chiclets / dimmer sync for bespoke `car-alpine-3331`.
    #[allow(clippy::too_many_arguments)]
    fn sync_alpine_3331_panel(
        &mut self,
        _disp_mode: u8,
        _sub_phase_lpf: u8,
        _emerald_dimmer: f32,
        _eq_defeat: bool,
        _preset_idx: u8,
        _selected_band: u8,
        _eq_11_db: [f32; 11],
        _sub_level: f32,
        _input_fader_norm: f32,
        _pwr_off: bool,
        _memory_armed: bool,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel 15-band theater / SFC / auto-EQ / MDLP sync for bespoke `car-pioneer-carrozzeria`.
    #[allow(clippy::too_many_arguments)]
    fn sync_pioneer_carrozzeria_panel(
        &mut self,
        _theater_mode: u8,
        _sfc_mode: u8,
        _oel_dimmer: f32,
        _auto_eq_on: bool,
        _eq_enabled: bool,
        _mdlp_rec: bool,
        _preset_idx: u8,
        _user_eq_offset_db: [f32; 15],
        _att_on: bool,
        _pwr_off: bool,
        _volume_norm: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel multicolor OEL / Easy-EQ / BBE / volume sync for bespoke `car-pioneer-oel`.
    #[allow(clippy::too_many_arguments)]
    fn sync_pioneer_p8600_panel(
        &mut self,
        _oel_mode: u8,
        _easy_eq: u8,
        _oel_brightness: f32,
        _bbe_on: bool,
        _auto_eq_on: bool,
        _user_eq_13_db: [f32; 13],
        _att_on: bool,
        _pwr_off: bool,
        _volume_norm: f32,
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

    /// Optional front-panel medical thermal printer state sync for `sony-up897-thermal`.
    #[allow(clippy::too_many_arguments)]
    fn sync_up897_panel(
        &mut self,
        _power_on: bool,
        _polarity_film: bool,
        _char_contrast: f32,
        _scroll_rate: f32,
        _bright_trim: f32,
        _freeze_copy: bool,
        _print_pulse_01: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel kinetic ovoid & studio cradle state sync for `sony-rolly-kinetic`.
    #[allow(clippy::too_many_arguments)]
    fn sync_rolly_panel(
        &mut self,
        _power_on: bool,
        _oel_palette: u8,
        _wing_gain: f32,
        _ring_focus: f32,
        _wing_hold: bool,
        _bt_stream_usb: bool,
        _dimmer_gain: f32,
        _wing_angle_l: f32,
        _wing_angle_r: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel CNC ESD metrology bench jig state sync for `pcb-enig-bus-rta`.
    #[allow(clippy::too_many_arguments)]
    fn sync_pcb_enig_panel(
        &mut self,
        _power_on: bool,
        _dip_peak_hold: bool,
        _dip_trace_pulse: bool,
        _dip_ghost_ref: bool,
        _dip_pad_10db: bool,
        _bypass_on: bool,
        _clear_peaks_epoch: u32,
        _trace_pulse: f32,
        _enig_specular: f32,
        _via_halo: f32,
        _is_bare_viewport: bool,
    ) {}

    /// Optional front-panel gunmetal probe-carrier & open-cavity ASIC state sync for `pcb-kapton-flex-asic`.
    #[allow(clippy::too_many_arguments)]
    fn sync_pcb_kapton_panel(
        &mut self,
        _zif_bias_on: bool,
        _sss_backlight_on: bool,
        _peak_hold_on: bool,
        _ghost_ref_on: bool,
        _bypass_on: bool,
        _clear_peaks_epoch: u32,
        _kapton_scatter: f32,
        _copper_contrast: f32,
        _ice_gold_split: f32,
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
    pub(super) providers: Vec<Arc<dyn DisplayProvider>>,
    pub(super) route_cache: HashMap<HardwareDisplayKind, usize>,
    pub(super) last_ghost_ref: GhostTonalComparison,
}

#[path = "controller_registry_init.rs"]
mod registry_init;

pub(crate) use self::registry_init::build_default_controller_registry;
