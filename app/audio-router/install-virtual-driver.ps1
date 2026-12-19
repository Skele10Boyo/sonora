<#
.SYNOPSIS
  Sonora Windows Virtual Audio Driver Installer & Auto-Downloader
  Installs a signed, low-latency Windows WaveRT virtual audio loopback driver
  for Sonora's Live Chrome / Windows DSP Bridge.

  Order of operations:
    1. Detects if a compatible virtual audio endpoint (Sonora DSP Bridge or
       VB-Audio Virtual Cable) is already installed.
    2. If a valid WHQL/Authenticode-signed SonoraVirtualAudio.sys + .cat sits
       beside driver\SonoraVirtualAudio.inf, installs it via pnputil.
    3. Otherwise automatically downloads and silently installs the official,
       Microsoft-signed VB-Audio Virtual Cable driver (via winget or direct
       HTTPS download from download.vb-audio.com with Authenticode signature
       verification before execution).
#>
param(
  [switch]$Json,
  [switch]$Force
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 -bor [Net.SecurityProtocolType]::Tls13

$ScriptRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$RouterScript = Join-Path $ScriptRoot 'win-audio-router.ps1'
$DriverDir = Join-Path $ScriptRoot 'driver'
$CustomInf = Join-Path $DriverDir 'SonoraVirtualAudio.inf'
$CustomSys = Join-Path $DriverDir 'SonoraVirtualAudio.sys'
$CustomCat = Join-Path $DriverDir 'SonoraVirtualAudio.cat'

function Write-Info([string]$Msg) {
  if (-not $Json) { Write-Host "  [Sonora] $Msg" }
}

function Emit-Result([hashtable]$Obj) {
  if ($Json) {
    $Obj | ConvertTo-Json -Depth 5
  } else {
    if ($Obj.ok) {
      Write-Host ""
      Write-Host "  SUCCESS: $($Obj.message)" -ForegroundColor Green
    } else {
      Write-Host ""
      Write-Host "  ERROR: $($Obj.error)" -ForegroundColor Red
    }
  }
}

function Get-RouterStatus {
  if (-not (Test-Path $RouterScript)) { return $null }
  try {
    $raw = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $RouterScript -Action status 2>$null
    if ($raw) { return ($raw | Out-String | ConvertFrom-Json) }
  } catch {}
  return $null
}

function Test-IsAdmin {
  $id = [Security.Principal.WindowsIdentity]::GetCurrent()
  $p = New-Object Security.Principal.WindowsPrincipal($id)
  return $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Invoke-ElevatedProcess([string]$FilePath, [string[]]$ArgumentList, [string]$WorkingDir = '') {
  $params = @{
    FilePath = $FilePath
    ArgumentList = $ArgumentList
    Wait = $true
    PassThru = $true
  }
  if ($WorkingDir) { $params.WorkingDirectory = $WorkingDir }
  if (-not (Test-IsAdmin)) {
    $params.Verb = 'RunAs'
  } else {
    $params.WindowStyle = 'Hidden'
  }
  $proc = Start-Process @params
  return $proc.ExitCode
}

function Expand-ZipSafely([string]$ZipPath, [string]$DestDir) {
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $fullDest = [System.IO.Path]::GetFullPath($DestDir)
  if (-not $fullDest.EndsWith([System.IO.Path]::DirectorySeparatorChar)) {
    $fullDest += [System.IO.Path]::DirectorySeparatorChar
  }
  New-Item -ItemType Directory -Path $fullDest -Force | Out-Null
  $archive = [System.IO.Compression.ZipFile]::OpenRead($ZipPath)
  try {
    foreach ($entry in $archive.Entries) {
      if ([string]::IsNullOrEmpty($entry.Name)) { continue }
      $targetPath = [System.IO.Path]::GetFullPath((Join-Path $fullDest $entry.FullName))
      if (-not $targetPath.StartsWith($fullDest, [System.StringComparison]::OrdinalIgnoreCase)) {
        throw "Unsafe archive entry detected: $($entry.FullName)"
      }
      $parent = Split-Path -Parent $targetPath
      if (-not (Test-Path $parent)) { New-Item -ItemType Directory -Path $parent -Force | Out-Null }
      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $targetPath, $true)
    }
  } finally {
    $archive.Dispose()
  }
}

try {
  # Step 1: Check whether a compatible virtual audio bridge is already present
  $stBefore = Get-RouterStatus
  if (-not $Force -and $stBefore -and $stBefore.driverInstalled) {
    Emit-Result @{
      ok = $true
      installed = $true
      alreadyInstalled = $true
      method = 'existing'
      rebootRecommended = $false
      virtualRenderName = $stBefore.virtualRenderName
      message = "Virtual audio bridge already installed ($($stBefore.virtualRenderName))."
    }
    exit 0
  }

  # Step 2: If a WHQL/Authenticode-signed custom SonoraVirtualAudio.sys + .cat is present, install it
  if ((Test-Path $CustomInf) -and (Test-Path $CustomSys) -and (Test-Path $CustomCat)) {
    Write-Info "Found local SonoraVirtualAudio.sys; verifying Authenticode signature..."
    $sig = Get-AuthenticodeSignature -FilePath $CustomSys
    if ($sig.Status -ne 'Valid') {
      throw "Local SonoraVirtualAudio.sys failed signature verification ($($sig.Status)). Remove unsigned files or sign with a WHQL/EV certificate."
    }
    Write-Info "Signature verified ($($sig.SignerCertificate.Subject)). Installing via pnputil..."
    $code = Invoke-ElevatedProcess -FilePath 'pnputil.exe' -ArgumentList @('/add-driver', "`"$CustomInf`"", '/install') -WorkingDir $DriverDir
    Start-Sleep -Seconds 2
    $stAfter = Get-RouterStatus
    Emit-Result @{
      ok = ($code -eq 0 -or $code -eq 3010 -or ($stAfter -and $stAfter.driverInstalled))
      installed = [bool]($stAfter -and $stAfter.driverInstalled)
      method = 'local-sonora-inf'
      rebootRecommended = ($code -eq 3010 -or -not ($stAfter -and $stAfter.driverInstalled))
      virtualRenderName = if ($stAfter) { $stAfter.virtualRenderName } else { '' }
      message = if ($stAfter -and $stAfter.driverInstalled) {
        "Installed signed Sonora Virtual Audio Driver ($($stAfter.virtualRenderName))."
      } else {
        'Installed signed Sonora Virtual Audio Driver. Restart Windows if the virtual audio endpoint does not appear immediately.'
      }
    }
    exit 0
  }

  # Step 3A: Try Microsoft Windows Package Manager (winget) first for official VB-Audio Virtual Cable
  $wingetCmd = Get-Command winget.exe -ErrorAction SilentlyContinue
  if ($wingetCmd) {
    Write-Info "Installing signed VB-Audio Virtual Cable via Windows Package Manager (winget)..."
    try {
      $wgCode = Invoke-ElevatedProcess -FilePath $wingetCmd.Source -ArgumentList @(
        'install', '--id', 'VB-Audio.Cable', '--exact', '--silent',
        '--accept-package-agreements', '--accept-source-agreements'
      )
      Start-Sleep -Seconds 3
      $stWg = Get-RouterStatus
      if ($stWg -and $stWg.driverInstalled) {
        Emit-Result @{
          ok = $true
          installed = $true
          method = 'winget-vbcable'
          rebootRecommended = $false
          virtualRenderName = $stWg.virtualRenderName
          message = "Downloaded and installed signed VB-Audio Virtual Cable ($($stWg.virtualRenderName))."
        }
        exit 0
      }
      if ($wgCode -eq 0 -or $wgCode -eq 3010) {
        Emit-Result @{
          ok = $true
          installed = $false
          method = 'winget-vbcable'
          rebootRecommended = $true
          virtualRenderName = ''
          message = 'VB-Audio Virtual Cable driver installed via winget. Please restart Windows once so the new virtual audio device initializes.'
        }
        exit 0
      }
    } catch {
      Write-Info "winget unavailable or skipped ($($_.Exception.Message)); falling back to direct official HTTPS download..."
    }
  }

  # Step 3B: Direct HTTPS download from official VB-Audio CDN + Authenticode verification
  $tempRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("SonoraDriverInstall-" + [Guid]::NewGuid().ToString('N'))
  $zipPath = Join-Path $tempRoot 'VBCABLE_Driver_Pack.zip'
  $extractDir = Join-Path $tempRoot 'extracted'
  New-Item -ItemType Directory -Path $tempRoot -Force | Out-Null

  try {
    $officialUrls = @(
      'https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack45.zip',
      'https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack46.zip',
      'https://download.vb-audio.com/Download_CABLE/VBCABLE_Driver_Pack43.zip'
    )
    $downloadedUrl = ''
    foreach ($url in $officialUrls) {
      try {
        Write-Info "Downloading official signed driver pack from $url ..."
        Invoke-WebRequest -Uri $url -OutFile $zipPath -UseBasicParsing -MaximumRedirection 3 -TimeoutSec 45
        if ((Test-Path $zipPath) -and ((Get-Item $zipPath).Length -gt 200000)) {
          $downloadedUrl = $url
          break
        }
      } catch {
        continue
      }
    }

    if (-not $downloadedUrl) {
      throw 'Could not download VB-Audio Virtual Cable from download.vb-audio.com. Check your internet connection or download manually from https://vb-audio.com/Cable/.'
    }

    Write-Info "Extracting driver archive safely..."
    Expand-ZipSafely -ZipPath $zipPath -DestDir $extractDir

    $setupName = if ([Environment]::Is64BitOperatingSystem) { 'VBCABLE_Setup_x64.exe' } else { 'VBCABLE_Setup.exe' }
    $setupExe = Get-ChildItem -Path $extractDir -Filter $setupName -Recurse | Select-Object -First 1
    if (-not $setupExe) {
      throw "Expected installer '$setupName' was not found in the downloaded archive."
    }

    # Mandatory Authenticode digital signature check before executing downloaded setup binary
    Write-Info "Verifying digital signature on $($setupExe.Name)..."
    $sig = Get-AuthenticodeSignature -FilePath $setupExe.FullName
    $subject = if ($sig.SignerCertificate) { $sig.SignerCertificate.Subject } else { '' }
    if ($sig.Status -ne 'Valid' -or ($subject -notmatch 'VB-Audio|Vincent Burel')) {
      throw "Downloaded driver installer failed digital signature verification (Status: $($sig.Status), Subject: $subject)."
    }

    Write-Info "Signature verified ($subject). Installing signed virtual audio driver (UAC prompt may appear)..."
    $exitCode = Invoke-ElevatedProcess -FilePath $setupExe.FullName -ArgumentList @('-i', '-h') -WorkingDir $setupExe.DirectoryName
    Start-Sleep -Seconds 3

    $stAfter = Get-RouterStatus
    $detected = [bool]($stAfter -and $stAfter.driverInstalled)
    Emit-Result @{
      ok = ($detected -or $exitCode -eq 0 -or $exitCode -eq 3010)
      installed = $detected
      method = 'https-vbcable'
      sourceUrl = $downloadedUrl
      rebootRecommended = (-not $detected)
      virtualRenderName = if ($stAfter) { $stAfter.virtualRenderName } else { '' }
      message = if ($detected) {
        "Downloaded, verified, and installed signed VB-Audio Virtual Cable ($($stAfter.virtualRenderName)). Sonora Live Chrome DSP Bridge is ready!"
      } else {
        'Downloaded, verified, and installed signed VB-Audio Virtual Cable. Restart Windows once to finish registering the virtual audio device.'
      }
    }
  } finally {
    if (Test-Path $tempRoot) {
      Remove-Item -Path $tempRoot -Recurse -Force -ErrorAction SilentlyContinue
    }
  }
} catch {
  Emit-Result @{
    ok = $false
    installed = $false
    error = $_.Exception.Message
  }
  exit 1
}
