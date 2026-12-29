/// Returns `x` if finite (`!NaN && !Inf`), else `0.0`.
#[inline(always)]
pub fn fin0(x: f32) -> f32 {
    if x.is_finite() {
        x
    } else {
        0.0
    }
}

/// Returns `x` if finite (`!NaN && !Inf`), else `0.0`.
#[inline(always)]
pub fn fin0_f64(x: f64) -> f64 {
    if x.is_finite() {
        x
    } else {
        0.0
    }
}

/// Flushes non-finite values and subnormal/near-zero denormals to exact `0.0`.
#[inline(always)]
pub fn flush_denorm_f32(x: f32) -> f32 {
    if x.is_finite() && x.abs() >= 1.0e-30 {
        x
    } else {
        0.0
    }
}

/// Flushes non-finite values and subnormal/near-zero denormals to exact `0.0`.
#[inline(always)]
pub fn flush_denorm_f64(x: f64) -> f64 {
    if x.is_finite() && x.abs() >= 1.0e-30 {
        x
    } else {
        0.0
    }
}

/// Sanitizes non-finite values to `0.0` and clamps into the finite IEEE-754 binary16 range.
#[inline(always)]
pub fn clamp_f16_finite(x: f32) -> f32 {
    fin0(x).clamp(-65_504.0, 65_504.0)
}

/// Converts a linear amplitude ratio to dB with a finite floor of `-120.0 dB`.
#[inline(always)]
pub fn lin_to_db_floor(lin: f64) -> f32 {
    let v = fin0_f64(lin.abs());
    if v > 1.0e-6 {
        fin0((20.0 * v.log10()) as f32).max(-120.0)
    } else {
        -120.0
    }
}

/// Sanitizes non-finite values and clamps `-eps..eps` (including `-0.0`) to positive `0.0` before formatting.
#[inline(always)]
pub fn sanitize_signed_zero_eps(val: f32, eps: f32) -> f32 {
    let v = fin0(val);
    let e = fin0(eps).abs();
    if v.abs() < e || v == 0.0 {
        0.0
    } else {
        v
    }
}
