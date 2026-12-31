/// Parse optional `SONORA_HDR` environment override for deterministic testing.
///
/// Returns `Some(true)` for `"1"`, `"true"`, `"on"`, `"yes"` (case-insensitive),
/// `Some(false)` for `"0"`, `"false"`, `"off"`, `"no"`, and `None` otherwise.
pub fn parse_hdr_env_override(val: Option<&str>) -> Option<bool> {
    let raw = val?.trim();
    if raw.eq_ignore_ascii_case("1")
        || raw.eq_ignore_ascii_case("true")
        || raw.eq_ignore_ascii_case("on")
        || raw.eq_ignore_ascii_case("yes")
    {
        Some(true)
    } else if raw.eq_ignore_ascii_case("0")
        || raw.eq_ignore_ascii_case("false")
        || raw.eq_ignore_ascii_case("off")
        || raw.eq_ignore_ascii_case("no")
    {
        Some(false)
    } else {
        None
    }
}

/// Detects whether Windows 11 HDR / Advanced Color is actively enabled on the display
/// (or on the specific `HMONITOR` when supplied). Respects `SONORA_HDR=1/0`.
pub fn is_windows_hdr_display_active_for_monitor(target_hmonitor: Option<isize>) -> bool {
    if let Some(ov) = parse_hdr_env_override(std::env::var("SONORA_HDR").ok().as_deref()) {
        return ov;
    }
    #[cfg(target_os = "windows")]
    {
        detect_dxgi_hdr_output(target_hmonitor)
    }
    #[cfg(not(target_os = "windows"))]
    {
        let _ = target_hmonitor;
        false
    }
}

/// Detects whether Windows 11 HDR / Advanced Color is actively enabled on any attached display.
/// Respects `SONORA_HDR=1/0`.
pub fn is_windows_hdr_display_active() -> bool {
    is_windows_hdr_display_active_for_monitor(None)
}

#[cfg(target_os = "windows")]
fn detect_dxgi_hdr_output(target_hmonitor: Option<isize>) -> bool {
    use windows::core::Interface;
    use windows::Win32::Graphics::Dxgi::Common::DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020;
    use windows::Win32::Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1, IDXGIOutput6};

    // SAFETY: DXGI factory/adapter/output COM queries are read-only and scoped cleanly within this call.
    unsafe {
        let Ok(factory) = CreateDXGIFactory1::<IDXGIFactory1>() else {
            return false;
        };
        let mut any_hdr_attached = false;
        let mut adapter_idx = 0u32;
        while let Ok(adapter) = factory.EnumAdapters1(adapter_idx) {
            adapter_idx += 1;
            let mut output_idx = 0u32;
            while let Ok(output) = adapter.EnumOutputs(output_idx) {
                output_idx += 1;
                let Ok(out6) = output.cast::<IDXGIOutput6>() else {
                    continue;
                };
                let Ok(desc1) = out6.GetDesc1() else {
                    continue;
                };
                if !desc1.AttachedToDesktop.as_bool() {
                    continue;
                }
                let is_hdr = desc1.ColorSpace == DXGI_COLOR_SPACE_RGB_FULL_G2084_NONE_P2020
                    && desc1.MaxLuminance > 100.0;
                if let Some(hmon) = target_hmonitor {
                    if desc1.Monitor.0 as isize == hmon {
                        return is_hdr;
                    }
                }
                if is_hdr {
                    any_hdr_attached = true;
                }
            }
        }
        any_hdr_attached
    }
}

/// Selects the swapchain surface format safely.
///
/// On Windows, `wgpu` advertises `Rgba16Float` even when the desktop is in SDR mode;
/// selecting `Rgba16Float` on an SDR monitor dims paper-white from ~200 nits to 80 nits.
/// We therefore select `Rgba16Float` **only** when `hdr_output_active` is `true` and the
/// surface supports it; otherwise we pick an sRGB SDR format.
pub fn select_swapchain_surface_format(
    supported: &[wgpu::TextureFormat],
    hdr_output_active: bool,
) -> wgpu::TextureFormat {
    if hdr_output_active && supported.contains(&wgpu::TextureFormat::Rgba16Float) {
        return wgpu::TextureFormat::Rgba16Float;
    }
    supported
        .iter()
        .copied()
        .find(|f| {
            matches!(
                f,
                wgpu::TextureFormat::Bgra8UnormSrgb | wgpu::TextureFormat::Rgba8UnormSrgb
            )
        })
        .or_else(|| {
            supported
                .iter()
                .copied()
                .find(|f| *f != wgpu::TextureFormat::Rgba16Float)
        })
        .or_else(|| supported.first().copied())
        .unwrap_or(wgpu::TextureFormat::Bgra8UnormSrgb)
}

#[cfg(test)]
mod tests {
    use super::{parse_hdr_env_override, select_swapchain_surface_format};
    use wgpu::TextureFormat;

    #[test]
    fn hdr_env_override_parses_truthy_and_falsy() {
        assert_eq!(parse_hdr_env_override(Some("1")), Some(true));
        assert_eq!(parse_hdr_env_override(Some(" true ")), Some(true));
        assert_eq!(parse_hdr_env_override(Some("ON")), Some(true));
        assert_eq!(parse_hdr_env_override(Some("yes")), Some(true));
        assert_eq!(parse_hdr_env_override(Some("0")), Some(false));
        assert_eq!(parse_hdr_env_override(Some("false")), Some(false));
        assert_eq!(parse_hdr_env_override(Some("Off")), Some(false));
        assert_eq!(parse_hdr_env_override(Some("NO")), Some(false));
        assert_eq!(parse_hdr_env_override(Some("auto")), None);
        assert_eq!(parse_hdr_env_override(None), None);
    }

    #[test]
    fn swapchain_format_rejects_rgba16float_when_sdr() {
        let caps = [
            TextureFormat::Rgba16Float,
            TextureFormat::Bgra8UnormSrgb,
            TextureFormat::Rgba8UnormSrgb,
        ];
        assert_eq!(
            select_swapchain_surface_format(&caps, false),
            TextureFormat::Bgra8UnormSrgb
        );
        assert_eq!(
            select_swapchain_surface_format(&caps, true),
            TextureFormat::Rgba16Float
        );
        assert_eq!(
            select_swapchain_surface_format(&[TextureFormat::Bgra8UnormSrgb], true),
            TextureFormat::Bgra8UnormSrgb
        );
        assert_eq!(
            select_swapchain_surface_format(&[TextureFormat::Rgba16Float, TextureFormat::Bgra8Unorm], false),
            TextureFormat::Bgra8Unorm
        );
    }
}
