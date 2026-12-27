<#
.SYNOPSIS
  Sonora Windows Core Audio Virtual DSP Bridge Router
  Switches Windows / Chrome default playback cleanly to the hidden virtual audio bridge
  ("Sonora DSP Bridge" or signed VB-Audio Virtual Cable) and restores the user's selected
  physical output device automatically on stop, recovery, or app exit.
#>
param(
  [ValidateSet('list', 'status', 'start', 'stop', 'recover')]
  [string]$Action = 'status',
  [string]$TargetId = ''
)

$ErrorActionPreference = 'Stop'

$StateDir = Join-Path $env:APPDATA 'Sonora'
$StateFile = Join-Path $StateDir 'dsp-bridge-state.json'

$CSharpCode = @"
using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;

namespace SonoraAudioRouter {
  [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
  internal class MMDeviceEnumeratorComObject { }

  [Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  internal interface IMMDeviceEnumerator {
    int EnumAudioEndpoints(int dataFlow, int dwStateMask, out IMMDeviceCollection ppDevices);
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice ppEndpoint);
  }

  [Guid("0BD7A1BE-7A1A-44DB-8397-CC5392387B5E"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  internal interface IMMDeviceCollection {
    int GetCount(out uint pcDevices);
    int Item(uint nDevice, out IMMDevice ppDevice);
  }

  [Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  internal interface IMMDevice {
    int Activate(ref Guid iid, int dwClsCtx, IntPtr pActivationParams, [MarshalAs(UnmanagedType.IUnknown)] out object ppInterface);
    int OpenPropertyStore(int stgmAccess, out IPropertyStore ppProperties);
    int GetId([MarshalAs(UnmanagedType.LPWStr)] out string ppstrId);
    int GetState(out int pdwState);
  }

  [StructLayout(LayoutKind.Sequential)]
  internal struct PropertyKey {
    public Guid fmtid;
    public uint pid;
  }

  [StructLayout(LayoutKind.Explicit, Size = 24)]
  internal struct PropVariant {
    [FieldOffset(0)] public ushort vt;
    [FieldOffset(8)] public IntPtr pwszVal;
  }

  [Guid("886d8eeb-8cf2-4446-8d02-cdba1dbdcf99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  internal interface IPropertyStore {
    int GetCount(out uint cProps);
    int GetAt(uint iProp, out PropertyKey pkey);
    int GetValue(ref PropertyKey key, out PropVariant pv);
  }

  [ComImport, Guid("870af99c-171d-4f9e-af0d-e63df40c2bc9")]
  internal class PolicyConfigClient { }

  [Guid("f8679f50-850a-41cf-9c72-430f290290c8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  internal interface IPolicyConfig {
    int GetMixFormat(string pszDeviceName, IntPtr ppFormat);
    int GetDeviceFormat(string pszDeviceName, int bDefault, IntPtr ppFormat);
    int ResetDeviceFormat(string pszDeviceName);
    int SetDeviceFormat(string pszDeviceName, IntPtr pEndpointFormat, IntPtr mixFormat);
    int GetProcessingPeriod(string pszDeviceName, int bDefault, IntPtr pmftDefaultPeriod, IntPtr pmftMinimumPeriod);
    int SetProcessingPeriod(string pszDeviceName, IntPtr pmftPeriod);
    int GetShareMode(string pszDeviceName, IntPtr pMode);
    int SetShareMode(string pszDeviceName, IntPtr mode);
    int GetPropertyValue(string pszDeviceName, ref PropertyKey key, out PropVariant pv);
    int SetPropertyValue(string pszDeviceName, ref PropertyKey key, ref PropVariant pv);
    int SetDefaultEndpoint([MarshalAs(UnmanagedType.LPWStr)] string wszDeviceId, int role);
    int SetEndpointVisibility([MarshalAs(UnmanagedType.LPWStr)] string wszDeviceId, int bVisible);
  }

  public class AudioEndpointInfo {
    public string Id { get; set; }
    public string Name { get; set; }
    public string Flow { get; set; }
    public bool IsDefault { get; set; }
    public bool IsVirtualBridge { get; set; }
  }

  public static class Router {
    [DllImport("ole32.dll")]
    private static extern int PropVariantClear(ref PropVariant pvar);

    private static PropertyKey PKEY_Device_FriendlyName = new PropertyKey {
      fmtid = new Guid("a45c254e-df1c-4efd-8020-67d146a850e0"),
      pid = 14
    };

    private static string GetName(IMMDevice dev) {
      IPropertyStore store;
      if (dev.OpenPropertyStore(0, out store) != 0 || store == null) return "Audio Device";
      PropVariant pv = new PropVariant();
      try {
        if (store.GetValue(ref PKEY_Device_FriendlyName, out pv) == 0 && pv.vt == 31 && pv.pwszVal != IntPtr.Zero) {
          return Marshal.PtrToStringUni(pv.pwszVal) ?? "Audio Device";
        }
        return "Audio Device";
      } finally {
        PropVariantClear(ref pv);
      }
    }

    private static bool IsBridgeName(string name) {
      if (string.IsNullOrEmpty(name)) return false;
      string low = name.ToLowerInvariant();
      return low.Contains("sonora dsp")
        || low.Contains("sonora virtual")
        || low.Contains("cable input")
        || low.Contains("cable output")
        || low.Contains("vb-audio virtual cable")
        || low.Contains("voicemeeter input")
        || low.Contains("voicemeeter out")
        || low.Contains("voicemeeter aux");
    }

    public static List<AudioEndpointInfo> ListEndpoints(int dataFlow) {
      var list = new List<AudioEndpointInfo>();
      var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
      string defId = "";
      try {
        IMMDevice defDev;
        if (enumerator.GetDefaultAudioEndpoint(dataFlow, 0, out defDev) == 0 && defDev != null) {
          defDev.GetId(out defId);
        }
      } catch { }

      IMMDeviceCollection coll;
      if (enumerator.EnumAudioEndpoints(dataFlow, 1, out coll) != 0 || coll == null) return list;
      uint count = 0;
      coll.GetCount(out count);
      for (uint i = 0; i < count; i++) {
        IMMDevice dev;
        if (coll.Item(i, out dev) != 0 || dev == null) continue;
        string id;
        dev.GetId(out id);
        string name = GetName(dev);
        list.Add(new AudioEndpointInfo {
          Id = id,
          Name = name,
          Flow = dataFlow == 0 ? "render" : "capture",
          IsDefault = string.Equals(id, defId, StringComparison.OrdinalIgnoreCase),
          IsVirtualBridge = IsBridgeName(name)
        });
      }
      return list;
    }

    public static bool SetDefaultPlayback(string deviceId) {
      if (string.IsNullOrEmpty(deviceId)) return false;
      var policy = (IPolicyConfig)(new PolicyConfigClient());
      // Set for Console (0), Multimedia (1), and Communications (2) so Chrome picks it up immediately
      int r0 = policy.SetDefaultEndpoint(deviceId, 0);
      int r1 = policy.SetDefaultEndpoint(deviceId, 1);
      int r2 = policy.SetDefaultEndpoint(deviceId, 2);
      return (r0 == 0 || r1 == 0 || r2 == 0);
    }
  }
}
"@

Add-Type -TypeDefinition $CSharpCode -Language CSharp | Out-Null

function Get-BridgeState {
  if (Test-Path $StateFile) {
    try { return (Get-Content -Raw -Path $StateFile | ConvertFrom-Json) } catch { return $null }
  }
  return $null
}

$renders = [SonoraAudioRouter.Router]::ListEndpoints(0)
$captures = [SonoraAudioRouter.Router]::ListEndpoints(1)
$virtualRender = $renders | Where-Object { $_.IsVirtualBridge } | Select-Object -First 1
$virtualCapture = $captures | Where-Object { $_.IsVirtualBridge } | Select-Object -First 1
$currentDefault = $renders | Where-Object { $_.IsDefault } | Select-Object -First 1
$saved = Get-BridgeState

function Restore-PhysicalOutput([string]$PreferredId) {
  $restored = $false
  if ($PreferredId) {
    try { $restored = [SonoraAudioRouter.Router]::SetDefaultPlayback($PreferredId) } catch { $restored = $false }
  }
  if (-not $restored) {
    $firstPhys = $renders | Where-Object { -not $_.IsVirtualBridge } | Select-Object -First 1
    if ($firstPhys) {
      try { $restored = [SonoraAudioRouter.Router]::SetDefaultPlayback($firstPhys.Id) } catch { $restored = $false }
    }
  }
  return $restored
}

switch ($Action) {
  'list' {
    @{
      ok = $true
      driverInstalled = ($null -ne $virtualRender -and $null -ne $virtualCapture)
      virtualRender = $virtualRender
      virtualCapture = $virtualCapture
      currentDefault = $currentDefault
      bridgeActive = ($null -ne $saved -and $saved.active -eq $true)
      physicalOutputs = @($renders | Where-Object { -not $_.IsVirtualBridge })
    } | ConvertTo-Json -Depth 5
  }
  'status' {
    @{
      ok = $true
      driverInstalled = ($null -ne $virtualRender -and $null -ne $virtualCapture)
      virtualRenderName = if ($virtualRender) { $virtualRender.Name } else { '' }
      virtualCaptureName = if ($virtualCapture) { $virtualCapture.Name } else { '' }
      currentDefaultName = if ($currentDefault) { $currentDefault.Name } else { '' }
      bridgeActive = ($null -ne $saved -and $saved.active -eq $true)
      savedPhysicalName = if ($saved) { $saved.previousDefaultName } else { '' }
    } | ConvertTo-Json -Depth 4
  }
  'start' {
    if ($null -eq $virtualRender -or $null -eq $virtualCapture) {
      @{
        ok = $false
        code = 'DRIVER_NOT_INSTALLED'
        error = 'No virtual audio bridge endpoint found. Install the signed VB-Audio Virtual Cable driver first.'
      } | ConvertTo-Json -Depth 4
      exit 0
    }
    $savedPrevIsVirtual = $false
    if ($saved -and $saved.previousDefaultId) {
      $savedMatch = $renders | Where-Object { $_.Id -eq $saved.previousDefaultId } | Select-Object -First 1
      if ($savedMatch -and $savedMatch.IsVirtualBridge) { $savedPrevIsVirtual = $true }
    }
    $prevId = ''
    $prevName = ''
    if ($saved -and $saved.previousDefaultId -and -not $savedPrevIsVirtual) {
      $prevId = [string]$saved.previousDefaultId
      $prevName = if ($saved.previousDefaultName) { [string]$saved.previousDefaultName } else { '' }
    } elseif ($currentDefault -and -not $currentDefault.IsVirtualBridge) {
      $prevId = [string]$currentDefault.Id
      $prevName = [string]$currentDefault.Name
    }

    $switched = $false
    $switchError = ''
    try {
      $switched = [SonoraAudioRouter.Router]::SetDefaultPlayback($virtualRender.Id)
    } catch {
      $switched = $false
      $switchError = $_.Exception.Message
    }

    if ($switched) {
      if (-not (Test-Path $StateDir)) { New-Item -ItemType Directory -Path $StateDir -Force | Out-Null }
      @{
        active = $true
        previousDefaultId = $prevId
        previousDefaultName = $prevName
        virtualRenderId = $virtualRender.Id
        virtualRenderName = $virtualRender.Name
        virtualCaptureName = $virtualCapture.Name
        startedAt = (Get-Date).ToString('o')
      } | ConvertTo-Json -Depth 4 | Set-Content -Path $StateFile -Encoding UTF8
    } else {
      if (Test-Path $StateFile) { Remove-Item -Force $StateFile -ErrorAction SilentlyContinue }
    }

    $result = @{
      ok = $switched
      bridgeActive = $switched
      previousDefaultId = $prevId
      previousDefaultName = $prevName
      virtualRenderName = $virtualRender.Name
      virtualCaptureName = $virtualCapture.Name
    }
    if (-not $switched -and $switchError) { $result.error = $switchError }
    $result | ConvertTo-Json -Depth 4
  }
  'stop' {
    $restoreId = if ($TargetId) { $TargetId } elseif ($saved -and $saved.previousDefaultId) { [string]$saved.previousDefaultId } else { '' }
    $restored = Restore-PhysicalOutput -PreferredId $restoreId
    if (Test-Path $StateFile) { Remove-Item -Force $StateFile -ErrorAction SilentlyContinue }
    @{
      ok = $true
      restored = $restored
      bridgeActive = $false
    } | ConvertTo-Json -Depth 4
  }
  'recover' {
    $isStale = ($null -ne $saved -and $saved.active -eq $true)
    $onVirtual = ($null -ne $currentDefault -and $currentDefault.IsVirtualBridge -eq $true)
    if ($isStale -or $onVirtual) {
      $restoreId = if ($saved -and $saved.previousDefaultId) { [string]$saved.previousDefaultId } else { '' }
      $restored = Restore-PhysicalOutput -PreferredId $restoreId
      if (Test-Path $StateFile) { Remove-Item -Force $StateFile -ErrorAction SilentlyContinue }
      @{
        ok = $true
        recovered = $true
        restored = $restored
        bridgeActive = $false
      } | ConvertTo-Json -Depth 4
    } else {
      if (Test-Path $StateFile) { Remove-Item -Force $StateFile -ErrorAction SilentlyContinue }
      @{
        ok = $true
        recovered = $false
        bridgeActive = $false
      } | ConvertTo-Json -Depth 4
    }
  }
}
