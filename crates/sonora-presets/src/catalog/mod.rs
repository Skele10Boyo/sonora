mod sony_hifi;
mod car_audio_a;
mod car_audio_b;
mod studio_mastering;
mod classic_hifi;
mod graphic_optical_a;
mod graphic_optical_b;

use sonora_core::PresetMetadata;
use sony_hifi::*;
use car_audio_a::*;
use car_audio_b::*;
use studio_mastering::*;
use classic_hifi::*;
use graphic_optical_a::*;
use graphic_optical_b::*;

pub const PRESET_CATALOG: &[PresetMetadata] = &[
    PRESET_HW_STR_D2020, // hw-str-d2020
    PRESET_CIN3D_BRUTALIST_SANCTUARY, // cin3d-brutalist-sanctuary
    PRESET_MINIMETERS_QUAD, // minimeters-quad
    PRESET_HW_TA_E1000, // hw-ta-e1000
    PRESET_HW_TA_E2000, // hw-ta-e2000
    PRESET_HW_SONY_STR_D1011S, // hw-sony-str-d1011s
    PRESET_HW_STR_AV850, // hw-str-av850
    PRESET_HW_SEQ_333, // hw-seq-333
    PRESET_HW_SEQ_711, // hw-seq-711
    PRESET_HW_SEQ_411, // hw-seq-411
    PRESET_HW_SONY_MHC_99ES, // hw-sony-mhc-99es
    PRESET_TECHNICS_VFD, // technics-vfd
    PRESET_CAR_SONY_XE744, // car-sony-xe744
    PRESET_CAR_SONY_XE90MK2, // car-sony-xe90mk2
    PRESET_CAR_ALPINE_3331, // car-alpine-3331
    PRESET_CAR_PIONEER_CARROZZERIA, // car-pioneer-carrozzeria
    PRESET_CAR_PIONEER_OEL, // car-pioneer-oel
    PRESET_CAR_PIONEER_P99RS, // car-pioneer-p99rs
    PRESET_CAR_SONY_BLACKPANEL, // car-sony-blackpanel
    PRESET_CAR_SONY_XR_C900, // car-sony-xr-c900
    PRESET_CAR_ALPINE_7909, // car-alpine-7909
    PRESET_CAR_ALPINE_CDA9887, // car-alpine-cda9887
    PRESET_CAR_SONY_CDX_M8800, // car-sony-cdx-m8800
    PRESET_CAR_SONY_MOBILE_ES, // car-sony-mobile-es
    PRESET_CAR_SONY_XE8MK2, // car-sony-xe8mk2
    PRESET_CAR_SONY_XPLOD_M630, // car-sony-xplod-m630
    PRESET_CAR_ALPINE_CDA7930, // car-alpine-cda7930
    PRESET_CAR_PIONEER_DEH_P9400MP, // car-pioneer-deh-p9400mp
    PRESET_CAR_JVC_KAMELEON, // car-jvc-kameleon
    PRESET_CAR_KENWOOD_KDC, // car-kenwood-kdc
    PRESET_CAR_ECLIPSE_DSP, // car-eclipse-dsp
    PRESET_CAR_AUDIOCONTROL_EQS, // car-audiocontrol-eqs
    PRESET_CAR_JDM_TOWER, // car-jdm-tower
    PRESET_AUTO8_R34MFD, // auto8-r34mfd
    PRESET_CIN3D_WANGAN_COCKPIT, // cin3d-wangan-cockpit
    PRESET_SPEC_RTSA_DPX, // spec-rtsa-dpx
    PRESET_RGB_WAVEFORM, // rgb-waveform
    PRESET_TELE_SDR_WATERFALL, // tele-sdr-waterfall
    PRESET_HARMONIC_SPIRAL, // harmonic-spiral
    PRESET_TONAL_BALANCE, // tonal-balance
    PRESET_LOUDNESS_RADAR, // loudness-radar
    PRESET_SPECTROGRAM, // spectrogram
    PRESET_VECTORSCOPE, // vectorscope
    PRESET_MULTIBAND_CORRELOMETER, // multiband-correlometer
    PRESET_TONNETZ_HARMONY, // tonnetz-harmony
    PRESET_GLACIER, // glacier
    PRESET_TUNGSTEN, // tungsten
    PRESET_OBSIDIAN, // obsidian
    PRESET_PRISM_SILK, // prism-silk
    PRESET_DIETER, // dieter
    PRESET_CLASSIC_HIFI, // classic-hifi
    PRESET_HORIZON_LINE, // horizon-line
    PRESET_VELVET_PULSE, // velvet-pulse
    PRESET_BLUEPRINT, // blueprint
    PRESET_LIQUID_SILK, // liquid-silk
    PRESET_RIDGE_HORIZON, // ridge-horizon
    PRESET_POLAR_STEREO, // polar-stereo
    PRESET_BIFROST, // bifrost
    PRESET_STEREO_CASCADE, // stereo-cascade
    PRESET_PHOSPHOR_SCOPE, // phosphor-scope
    PRESET_SOLARIS, // solaris
    PRESET_DEEP_CURRENT, // deep-current
    PRESET_ORBITAL_HALO, // orbital-halo
    PRESET_EMBER_GLOW, // ember-glow
    PRESET_MELODIC_BLOOM, // melodic-bloom
    PRESET_NDSP_STEMS, // ndsp-stems
    PRESET_NDSP_WATERFALL, // ndsp-waterfall
    PRESET_NDSP_OVERTONES, // ndsp-overtones
    PRESET_NDSP_ISO226, // ndsp-iso226
    PRESET_NDSP_TRANSIENT, // ndsp-transient
    PRESET_SONY_UP897_THERMAL, // sony-up897-thermal
    PRESET_SANSUI_SE9_SERVO, // sansui-se9-servo
    PRESET_TECHNICS_SH8066_TOUCH, // technics-sh8066-touch
    PRESET_KLARK_DN60_RT60, // klark-dn60-rt60
    PRESET_SONY_ROLLY_KINETIC, // sony-rolly-kinetic
    PRESET_FLUID_MATRIX_RTA, // fluid-matrix-rta
    PRESET_KINETIC_FLIPDOT_RTA, // kinetic-flipdot-rta
    PRESET_PHYS_ULTRASONIC_LEVITATOR, // phys-ultrasonic-levitator
    PRESET_OPTICS_FIBER_MAGICEYE, // optics-fiber-magiceye
    PRESET_VOXEL_PULSE_VOID, // voxel-pulse-void
    PRESET_VOXEL_NOIR_SHADOWBOX, // voxel-noir-shadowbox
    PRESET_VOXEL_HORIZON_MIRROR, // voxel-horizon-mirror
    PRESET_VOXEL_CRYSTAL_STRATA, // voxel-crystal-strata
    PRESET_PCB_ENIG_BUS_RTA, // pcb-enig-bus-rta
    PRESET_PCB_KAPTON_FLEX_ASIC, // pcb-kapton-flex-asic
    PRESET_CAUSTIC_GRANITE_RIVER, // caustic-granite-river
    PRESET_CAUSTIC_BOROSILICATE_ORGAN, // caustic-borosilicate-organ
    PRESET_NATURE_BASALT_MAGMA, // nature-basalt-magma
    PRESET_NATURE_ONYX_VEIN, // nature-onyx-vein
    PRESET_NATURE_BIOLUM_BARK, // nature-biolum-bark
    PRESET_HW_TA_N77, // hw-ta-n77
    PRESET_HW_TA_E9000, // hw-ta-e9000
];
