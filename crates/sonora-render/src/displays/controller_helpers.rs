use sonora_core::{
    fin0, AudioFrameSnapshot, ISO_31_BANDS, ISO_31_CENTERS_HZ,
};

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
