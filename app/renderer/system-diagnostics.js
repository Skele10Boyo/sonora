// Sonora — In-App System & Audio Pipeline Diagnostics Collector & Formatter
// Async-safe read-only snapshot combining GPU, viewport, shader warm-up, split cockpit,
// frame timing, Web Audio latency/routing, and optional Electron desktop runtime telemetry.

const KNOWN_ASPECTS = Object.freeze([
  { label: '32:9', value: 32 / 9 },
  { label: '21:9', value: 21 / 9 },
  { label: '16:9', value: 16 / 9 },
  { label: '16:10', value: 16 / 10 },
  { label: '3:2', value: 3 / 2 },
  { label: '4:3', value: 4 / 3 },
  { label: '5:4', value: 5 / 4 },
  { label: '1:1', value: 1 },
]);

function finiteOr(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function roundNum(value, decimals = 2) {
  const n = finiteOr(value, 0);
  const f = 10 ** decimals;
  return Math.round(n * f) / f;
}

function formatAspectLabel(width, height) {
  const w = finiteOr(width, 0);
  const h = finiteOr(height, 0);
  if (w <= 0 || h <= 0) return 'unknown';
  const ratio = w / h;
  for (let i = 0; i < KNOWN_ASPECTS.length; i++) {
    const entry = KNOWN_ASPECTS[i];
    if (Math.abs(ratio - entry.value) <= 0.06) {
      return entry.label;
    }
  }
  return `${ratio.toFixed(2)}:1`;
}

function probeGpuInfo(cinemaEngine, webglEngine) {
  let gl = null;
  if (cinemaEngine?.isMounted && typeof cinemaEngine?.renderer?.getContext === 'function') {
    try { gl = cinemaEngine.renderer.getContext(); } catch {}
  }
  if (!gl && webglEngine?.isMounted && webglEngine?.gl) {
    gl = webglEngine.gl;
  }

  let renderer = '';
  let vendor = '';
  if (gl && typeof gl.getParameter === 'function') {
    try {
      const dbg = typeof gl.getExtension === 'function'
        ? gl.getExtension('WEBGL_debug_renderer_info')
        : null;
      if (dbg) {
        if (dbg.UNMASKED_RENDERER_WEBGL !== undefined) {
          renderer = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '').trim();
        }
        if (dbg.UNMASKED_VENDOR_WEBGL !== undefined) {
          vendor = String(gl.getParameter(dbg.UNMASKED_VENDOR_WEBGL) || '').trim();
        }
      }
    } catch {}
    if (!renderer && gl.RENDERER !== undefined) {
      try { renderer = String(gl.getParameter(gl.RENDERER) || '').trim(); } catch {}
    }
    if (!vendor && gl.VENDOR !== undefined) {
      try { vendor = String(gl.getParameter(gl.VENDOR) || '').trim(); } catch {}
    }
  }

  if (!renderer && typeof cinemaEngine?._gpuRendererName === 'string') {
    renderer = cinemaEngine._gpuRendererName.trim();
  }
  if (!vendor && typeof cinemaEngine?._gpuVendorName === 'string') {
    vendor = cinemaEngine._gpuVendorName.trim();
  }

  return {
    renderer: renderer || 'unknown-gpu',
    vendor: vendor || 'unknown-vendor',
  };
}

function normalizeBridgeStatus(raw, fallbackAudio) {
  if (raw && typeof raw === 'object') {
    if (typeof raw.status === 'string' && raw.status) return raw.status;
    if (raw.bridgeActive) return 'active';
    if (raw.installed === false || raw.driverInstalled === false) return 'driver-missing';
    if (raw.ok === false) return 'error';
    return 'inactive';
  }
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  if (fallbackAudio?.vbCableBridgeStatus) return String(fallbackAudio.vbCableBridgeStatus);
  return fallbackAudio?.dspBridgeActive ? 'active' : 'inactive';
}

export async function collectSystemDiagnostics({
  cinemaEngine = null,
  webglEngine = null,
  canvasEngine = null,
  audio = null,
  desktopBridge = null,
  perfTelemetry = null,
  splitCockpit = null,
} = {}) {
  const cinemaTelem = typeof cinemaEngine?.getTelemetry === 'function'
    ? cinemaEngine.getTelemetry()
    : null;
  const cinemaPerf = cinemaEngine?.isMounted && typeof cinemaEngine?.getPerfTelemetry === 'function'
    ? cinemaEngine.getPerfTelemetry()
    : null;
  const webglPerf = webglEngine?.isMounted && typeof webglEngine?.getPerfTelemetry === 'function'
    ? webglEngine.getPerfTelemetry()
    : null;
  const activePerf = perfTelemetry || cinemaPerf || webglPerf || {};

  const gpu = probeGpuInfo(cinemaEngine, webglEngine);
  const renderProfile = String(
    cinemaTelem?.renderProfile
    || cinemaPerf?.renderProfile
    || cinemaEngine?.renderProfile
    || (webglEngine?.isMounted ? 'webgl2' : 'canvas2d')
  );

  const activeCanvas = (
    (cinemaEngine?.isMounted && cinemaEngine?.active && cinemaEngine?.canvas)
    || (webglEngine?.isMounted && webglEngine?.active && webglEngine?.canvas)
    || (canvasEngine?.active && canvasEngine?.canvas)
    || cinemaEngine?.canvas
    || webglEngine?.canvas
    || canvasEngine?.canvas
    || null
  );
  const rect = activeCanvas?.getBoundingClientRect?.() || null;
  const fallbackCssW = typeof window !== 'undefined' ? finiteOr(window.innerWidth, 0) : 0;
  const fallbackCssH = typeof window !== 'undefined' ? finiteOr(window.innerHeight, 0) : 0;
  const fallbackDpr = typeof window !== 'undefined' ? (finiteOr(window.devicePixelRatio, 1) || 1) : 1;

  const cssWidth = Math.max(0, Math.round(finiteOr(
    rect?.width ?? cinemaEngine?._lastWidth ?? canvasEngine?.w ?? fallbackCssW,
    0
  )));
  const cssHeight = Math.max(0, Math.round(finiteOr(
    rect?.height ?? cinemaEngine?._lastHeight ?? canvasEngine?.h ?? fallbackCssH,
    0
  )));
  const dprRaw = finiteOr(cinemaTelem?.dpr ?? cinemaEngine?._activeDpr ?? fallbackDpr, 1);
  const dpr = roundNum(dprRaw > 0 ? dprRaw : 1, 2);

  const physicalWidth = Math.max(0, Math.round(finiteOr(
    activeCanvas?.width ?? cinemaTelem?.width ?? (cssWidth * dpr),
    0
  )));
  const physicalHeight = Math.max(0, Math.round(finiteOr(
    activeCanvas?.height ?? cinemaTelem?.height ?? (cssHeight * dpr),
    0
  )));
  const aspectLabel = formatAspectLabel(physicalWidth || cssWidth, physicalHeight || cssHeight);

  const msaaSamples = Math.max(0, Math.round(finiteOr(cinemaTelem?.msaaSamples ?? 0, 0)));
  const hdrHalfFloat = Boolean(cinemaTelem?.hdrFloatSupported ?? cinemaEngine?.hdrFloatSupported ?? false);
  const khrParallelShaderCompile = Boolean(
    typeof cinemaEngine?.hasParallelShaderCompile === 'function'
      ? cinemaEngine.hasParallelShaderCompile()
      : (cinemaTelem?.khrParallelShaderCompile ?? false)
  );
  const rawPrewarm = typeof cinemaEngine?.getShaderPrewarmStatus === 'function'
    ? cinemaEngine.getShaderPrewarmStatus()
    : cinemaTelem?.shaderPrewarm;
  const shaderPrewarm = {
    supported: Boolean(rawPrewarm?.supported ?? khrParallelShaderCompile),
    queued: Math.max(0, Math.round(finiteOr(rawPrewarm?.queued, 0))),
    inflight: Math.max(0, Math.round(finiteOr(rawPrewarm?.inflight, 0))),
    finalized: Math.max(0, Math.round(finiteOr(rawPrewarm?.finalized, 0))),
    active: Boolean(rawPrewarm?.active),
  };

  const rawSplit = typeof splitCockpit?.getState === 'function'
    ? splitCockpit.getState()
    : (splitCockpit && typeof splitCockpit === 'object' ? splitCockpit : null);
  const splitCockpitInfo = rawSplit
    ? {
        enabled: Boolean(rawSplit.enabled),
        splitRatio: roundNum(finiteOr(rawSplit.splitRatio, 0.64), 3),
        companionPresetId: String(rawSplit.companionPresetId || ''),
        companionCanvasMode: String(rawSplit.companionCanvasMode || ''),
        companionLabel: String(rawSplit.companionLabel || ''),
      }
    : {
        enabled: false,
        splitRatio: 0.64,
        companionPresetId: '',
        companionCanvasMode: '',
        companionLabel: '',
      };

  const meanMs = roundNum(Math.max(0, finiteOr(
    activePerf.meanMs ?? cinemaTelem?.avgFrameMs ?? activePerf.cpuMs ?? activePerf.gpuMs,
    0
  )), 2);
  const p50Ms = roundNum(Math.max(0, finiteOr(
    activePerf.p50Ms ?? activePerf.calibration?.p50Ms ?? meanMs,
    meanMs
  )), 2);
  const p95Ms = roundNum(Math.max(0, finiteOr(
    activePerf.p95Ms ?? activePerf.calibration?.p95Ms ?? meanMs,
    meanMs
  )), 2);
  const fpsVal = finiteOr(activePerf.fps, meanMs > 0 ? Math.min(480, 1000 / meanMs) : 0);
  const frameTimes = {
    fps: roundNum(Math.max(0, fpsVal), 1),
    meanMs,
    p50Ms,
    p95Ms,
    drawCalls: Math.max(0, Math.round(finiteOr(activePerf.drawCalls ?? cinemaTelem?.calls, 0))),
    geometries: Math.max(0, Math.round(finiteOr(cinemaTelem?.geometries ?? activePerf.geometries, 0))),
    textures: Math.max(0, Math.round(finiteOr(cinemaTelem?.textures ?? activePerf.textures, 0))),
  };

  let desktop = null;
  if (typeof desktopBridge?.getSystemDiagnostics === 'function') {
    try {
      const info = await desktopBridge.getSystemDiagnostics();
      if (info && typeof info === 'object') {
        desktop = {
          appVersion: String(info.appVersion || ''),
          electronVersion: String(info.electronVersion || ''),
          chromeVersion: String(info.chromeVersion || ''),
          nodeVersion: String(info.nodeVersion || ''),
          platform: String(info.platform || ''),
          arch: String(info.arch || ''),
          bridgeStatus: info.bridgeStatus ?? null,
          smtcState: info.smtcState ?? null,
        };
      }
    } catch {
      desktop = null;
    }
  }

  const audioCtx = audio?.ctx || null;
  const inlineState = typeof audio?.inlineDsp?.getState === 'function'
    ? audio.inlineDsp.getState()
    : null;
  const baseLatencyMs = roundNum(Math.max(0, finiteOr(
    audioCtx?.baseLatency !== undefined ? audioCtx.baseLatency * 1000 : audio?.baseLatencyMs,
    0
  )), 2);
  const outputLatencyMs = roundNum(Math.max(0, finiteOr(
    audioCtx?.outputLatency !== undefined ? audioCtx.outputLatency * 1000 : audio?.outputLatencyMs,
    0
  )), 2);
  const audioInfo = {
    sampleRate: Math.max(0, Math.round(finiteOr(audioCtx?.sampleRate ?? audio?.sampleRate, 0))),
    state: String(audioCtx?.state ?? audio?.state ?? 'unknown'),
    baseLatencyMs,
    outputLatencyMs,
    limiterLookaheadMs: 1.5,
    activeInputSource: String(audio?.activeInputSource ?? audio?.sourceKind ?? audio?.kind ?? 'none'),
    outputSinkId: String(audio?.outputSinkId ?? ''),
    outputSinkLabel: String(audio?.outputSinkLabel ?? ''),
    vbCableBridgeStatus: normalizeBridgeStatus(desktop?.bridgeStatus ?? audio?.vbCableBridgeStatus, audio),
    crossfeedMode: String(audio?.crossfeedMode ?? audio?.inlineDsp?.crossfeedMode ?? inlineState?.crossfeedMode ?? 'off'),
    soundfieldMode: String(audio?.soundfieldMode ?? inlineState?.soundfield ?? 'off'),
    abDry: Boolean(audio?.abDry ?? audio?.masterBypass ?? inlineState?.abDry ?? false),
  };

  return {
    timestamp: new Date().toISOString(),
    gpuRenderer: gpu.renderer,
    gpuVendor: gpu.vendor,
    gpu,
    renderProfile,
    physicalWidth,
    physicalHeight,
    cssWidth,
    cssHeight,
    dpr,
    aspectLabel,
    msaaSamples,
    hdrHalfFloat,
    khrParallelShaderCompile,
    shaderPrewarm,
    splitCockpit: splitCockpitInfo,
    frameTimes,
    audio: audioInfo,
    desktop,
  };
}

export function formatSystemDiagnosticsText(snapshot) {
  const s = snapshot && typeof snapshot === 'object' ? snapshot : {};
  const gpuRenderer = String(s.gpuRenderer || s.gpu?.renderer || 'unknown-gpu');
  const gpuVendor = String(s.gpuVendor || s.gpu?.vendor || 'unknown-vendor');
  const renderProfile = String(s.renderProfile || 'unknown');
  const physW = Math.round(finiteOr(s.physicalWidth, 0));
  const physH = Math.round(finiteOr(s.physicalHeight, 0));
  const cssW = Math.round(finiteOr(s.cssWidth, 0));
  const cssH = Math.round(finiteOr(s.cssHeight, 0));
  const dpr = roundNum(finiteOr(s.dpr, 1), 2);
  const aspectLabel = String(s.aspectLabel || formatAspectLabel(physW || cssW, physH || cssH));
  const msaa = Math.round(finiteOr(s.msaaSamples, 0));
  const hdr = s.hdrHalfFloat ? 'RGBA16F HDR' : 'RGBA8 fallback';
  const khr = s.khrParallelShaderCompile ? 'supported' : 'unavailable';

  const pw = s.shaderPrewarm && typeof s.shaderPrewarm === 'object' ? s.shaderPrewarm : {};
  const sc = s.splitCockpit && typeof s.splitCockpit === 'object' ? s.splitCockpit : {};
  const ft = s.frameTimes && typeof s.frameTimes === 'object' ? s.frameTimes : {};
  const au = s.audio && typeof s.audio === 'object' ? s.audio : {};

  const lines = [
    'Sonora System & Audio Pipeline Diagnostics',
    `Timestamp: ${s.timestamp || new Date().toISOString()}`,
    '',
    '[Display & Render Pipeline]',
    `GPU Renderer: ${gpuRenderer}`,
    `GPU Vendor: ${gpuVendor}`,
    `Render Profile: ${renderProfile}`,
    `Resolution: ${physW}x${physH} px (CSS ${cssW}x${cssH}, DPR ${dpr}, Aspect ${aspectLabel})`,
    `MSAA / HDR: ${msaa}x MSAA | ${hdr}`,
    `KHR_parallel_shader_compile: ${khr} (queued=${Math.round(finiteOr(pw.queued, 0))}, inflight=${Math.round(finiteOr(pw.inflight, 0))}, finalized=${Math.round(finiteOr(pw.finalized, 0))}, active=${Boolean(pw.active)})`,
    `Split Cockpit: ${sc.enabled ? `enabled (${Math.round(finiteOr(sc.splitRatio, 0.64) * 100)}% primary, companion=${sc.companionPresetId || 'none'})` : 'disabled'}`,
    '',
    '[Frame Timing & GPU Memory]',
    `FPS: ${roundNum(finiteOr(ft.fps, 0), 1)} | Mean: ${roundNum(finiteOr(ft.meanMs, 0), 2)} ms | p50: ${roundNum(finiteOr(ft.p50Ms, 0), 2)} ms | p95: ${roundNum(finiteOr(ft.p95Ms, 0), 2)} ms`,
    `Draw Calls: ${Math.round(finiteOr(ft.drawCalls, 0))} | Geometries: ${Math.round(finiteOr(ft.geometries, 0))} | Textures: ${Math.round(finiteOr(ft.textures, 0))}`,
    '',
    '[Audio Pipeline]',
    `Context: ${Math.round(finiteOr(au.sampleRate, 0))} Hz (${au.state || 'unknown'})`,
    `Latency: base=${roundNum(finiteOr(au.baseLatencyMs, 0), 2)} ms | output=${roundNum(finiteOr(au.outputLatencyMs, 0), 2)} ms | limiter lookahead=${roundNum(finiteOr(au.limiterLookaheadMs, 1.5), 1)} ms`,
    `Input Source: ${au.activeInputSource || 'none'}`,
    `Output Sink: ${au.outputSinkLabel || 'default'}${au.outputSinkId ? ` (${au.outputSinkId})` : ''}`,
    `VB-Cable Bridge: ${au.vbCableBridgeStatus || 'inactive'}`,
    `DSP Modes: crossfeed=${au.crossfeedMode || 'off'} | soundfield=${au.soundfieldMode || 'off'} | abDry=${Boolean(au.abDry)}`,
  ];

  if (s.desktop && typeof s.desktop === 'object') {
    const d = s.desktop;
    lines.push(
      '',
      '[Desktop Runtime]',
      `App: v${d.appVersion || '0.0.0'} | Platform: ${d.platform || 'unknown'}/${d.arch || 'unknown'}`,
      `Versions: Electron ${d.electronVersion || '?'} | Chrome ${d.chromeVersion || '?'} | Node ${d.nodeVersion || '?'}`
    );
  }

  return lines.join('\n');
}
