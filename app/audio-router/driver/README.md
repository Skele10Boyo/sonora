# Sonora DSP Bridge — Windows Virtual Audio Driver

This folder holds the Windows Virtual Audio Driver packaging and automated installer for **Sonora's Live Chrome / Windows DSP Bridge**, which intercepts audio from Google Chrome (or any Windows application), processes it in real time through Sonora's EQ, mastering hardware presets, reverb, and limiter at ultra-low latency (`latencyHint: 'interactive'`), and plays the modified audio to your chosen speakers/headphones.

## Automatic One-Click Driver Installer (Recommended)
Windows 10/11 x64 Secure Boot requires kernel-mode `.sys` audio drivers to be Microsoft WHQL / EV signed. Because an unsigned `.sys` binary cannot be generated locally and would be rejected by Windows, Sonora includes an automated installer that downloads what's needed and verifies its digital signature before installing:

1. **Inside Sonora Desktop App**: Open **Audio Inputs → Live Chrome / Windows DSP Bridge** and click **Install Virtual Audio Driver**.
2. **Standalone Launcher**: Double-click **`Install-Sonora-Audio-Driver.bat`** (or run **`Install-Or-Upgrade-Sonora.bat`**).

### What `app/audio-router/install-virtual-driver.ps1` Does
1. Checks whether a compatible virtual audio loopback endpoint (`Sonora DSP Bridge` or `VB-Audio Virtual Cable`) is already installed.
2. If you have placed your own WHQL-signed `SonoraVirtualAudio.sys` and `SonoraVirtualAudio.cat` beside `SonoraVirtualAudio.inf`, verifies its Authenticode signature and installs it via `pnputil`.
3. Otherwise downloads the official, Microsoft-signed **VB-Audio Virtual Cable** driver (first via Microsoft `winget` `VB-Audio.Cable`, or over HTTPS TLS 1.2+ directly from `https://download.vb-audio.com/Download_CABLE/`), verifies its Authenticode digital signature (`VB-Audio` / `Vincent Burel`), and silently installs it with UAC elevation (`VBCABLE_Setup_x64.exe -i -h`).
4. `app/audio-router/win-audio-router.ps1` automatically detects the installed virtual endpoint, switches Chrome/Windows playback to it behind the scenes when enabled, and restores your physical speakers automatically when stopped or on app exit.
