// Sonora — Safari/WebKit-Safe WebGL Context Acquisition & Precision Guard
// Eliminates premature probe-context loss (WEBGL_lose_context before WebGLRenderer)
// and guards Three.js WebGLCapabilities.getMaxPrecision() against Safari/iOS WebKit
// returning null from gl.getShaderPrecisionFormat(...) or zombie contexts under
// powerPreference: 'high-performance'.

const SOFTWARE_GL_RE = /SwiftShader|llvmpipe|softpipe|Software|Basic Render|Mesa Offscreen|Subzero/i;

/**
 * Verifies a WebGL / WebGL2 context is genuinely alive (not null, not lost,
 * and responding to VERSION queries — catches Safari/WebKit zombie contexts).
 */
export function isWebGLContextUsable(gl) {
  if (!gl) return false;
  try {
    if (typeof gl.isContextLost === 'function' && gl.isContextLost()) {
      return false;
    }
    if (typeof gl.getParameter === 'function') {
      const version = gl.getParameter(gl.VERSION);
      if (!version || typeof version !== 'string') {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Inspects an already-acquired WebGL context to detect software rasterizers
 * (SwiftShader, llvmpipe, etc.) without allocating a sacrificial probe canvas
 * or invoking WEBGL_lose_context before Three.js initializes.
 */
export function detectSoftwareWebGLFromContext(gl) {
  if (!gl) return true;
  try {
    const ext = typeof gl.getExtension === 'function'
      ? gl.getExtension('WEBGL_debug_renderer_info')
      : null;
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const str = String(gl.getParameter(param) || '');
    return SOFTWARE_GL_RE.test(str);
  } catch {
    return false;
  }
}

/**
 * Patches gl.getShaderPrecisionFormat on a live WebGL2 context so that if
 * Safari/iOS WebKit returns null (known WebKit/Metal iframe & GPU-switch quirk),
 * Three.js WebGLCapabilities.getMaxPrecision() receives WebGL2-spec-compliant
 * precision descriptors instead of throwing `null is not an object`.
 *
 * Returns true if a null/invalid precision result was observed during probe
 * or if the method was wrapped safely.
 */
export function patchShaderPrecisionFormat(gl) {
  if (!gl || typeof gl.getShaderPrecisionFormat !== 'function') return false;
  if (gl.__sonoraPrecisionPatched) return true;

  const origGetPrecision = gl.getShaderPrecisionFormat.bind(gl);
  const HIGH_FLOAT = gl.HIGH_FLOAT ?? 0x8df2;
  const MEDIUM_FLOAT = gl.MEDIUM_FLOAT ?? 0x8df1;
  const LOW_FLOAT = gl.LOW_FLOAT ?? 0x8df0;
  const HIGH_INT = gl.HIGH_INT ?? 0x8df5;
  const MEDIUM_INT = gl.MEDIUM_INT ?? 0x8df4;
  const LOW_INT = gl.LOW_INT ?? 0x8df3;

  const fallbackDescriptor = (precisionType) => {
    if (precisionType === HIGH_FLOAT) return { rangeMin: 127, rangeMax: 127, precision: 23 };
    if (precisionType === MEDIUM_FLOAT) return { rangeMin: 15, rangeMax: 15, precision: 10 };
    if (precisionType === LOW_FLOAT) return { rangeMin: 1, rangeMax: 1, precision: 8 };
    if (precisionType === HIGH_INT) return { rangeMin: 31, rangeMax: 30, precision: 0 };
    if (precisionType === MEDIUM_INT) return { rangeMin: 15, rangeMax: 14, precision: 0 };
    if (precisionType === LOW_INT) return { rangeMin: 7, rangeMax: 6, precision: 0 };
    return { rangeMin: 15, rangeMax: 15, precision: 10 };
  };

  gl.getShaderPrecisionFormat = function sonoraSafeGetShaderPrecisionFormat(shaderType, precisionType) {
    try {
      const res = origGetPrecision(shaderType, precisionType);
      if (res && typeof res.precision === 'number') {
        return res;
      }
    } catch {}
    return fallbackDescriptor(precisionType);
  };
  gl.__sonoraPrecisionPatched = true;
  return true;
}

/**
 * Progressively acquires a verified, live WebGL2RenderingContext across fresh
 * canvases so a poisoned/lost canvas from a rejected powerPreference never
 * blocks fallback recovery.
 *
 * @param {() => HTMLCanvasElement} createCanvas - Factory returning a fresh canvas
 * @param {{ preserveDrawingBuffer?: boolean, alpha?: boolean, depth?: boolean, stencil?: boolean, antialias?: boolean }} [options]
 * @returns {{ canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, isSoftwareGl: boolean, attempt: number, attributes: object } | null}
 */
export function acquireSafeWebGL2Context(createCanvas, options = {}) {
  const preserveDrawingBuffer = Boolean(options.preserveDrawingBuffer);
  const alpha = Boolean(options.alpha);
  const depth = options.depth !== false;
  const stencil = Boolean(options.stencil);
  const antialias = Boolean(options.antialias);

  const attempts = [
    {
      alpha,
      depth,
      stencil,
      antialias,
      powerPreference: 'high-performance',
      preserveDrawingBuffer,
    },
    {
      alpha,
      depth,
      stencil,
      antialias,
      powerPreference: 'default',
      preserveDrawingBuffer,
    },
    preserveDrawingBuffer ? { preserveDrawingBuffer: true } : {},
  ];

  for (let i = 0; i < attempts.length; i++) {
    const attrs = attempts[i];
    let canvas = null;
    try {
      canvas = createCanvas();
      if (!canvas || typeof canvas.getContext !== 'function') continue;
      const gl = Object.keys(attrs).length > 0
        ? canvas.getContext('webgl2', attrs)
        : canvas.getContext('webgl2');

      if (!isWebGLContextUsable(gl)) {
        continue;
      }

      patchShaderPrecisionFormat(gl);
      const isSoftwareGl = detectSoftwareWebGLFromContext(gl);
      return {
        canvas,
        gl,
        isSoftwareGl,
        attempt: i + 1,
        attributes: attrs,
      };
    } catch {
      // Try next fallback attribute profile on a fresh canvas
    }
  }

  return null;
}

/**
 * Progressively acquires a verified, live WebGL1RenderingContext across fresh
 * canvases (used by SonoraWebGLEngine for Safari/WebKit resilience).
 */
export function acquireSafeWebGL1Context(createCanvas, options = {}) {
  const preserveDrawingBuffer = Boolean(options.preserveDrawingBuffer);
  const attempts = [
    {
      alpha: false,
      antialias: true,
      depth: false,
      stencil: false,
      preserveDrawingBuffer,
      powerPreference: 'high-performance',
    },
    {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer,
      powerPreference: 'default',
    },
    preserveDrawingBuffer ? { preserveDrawingBuffer: true } : {},
  ];

  for (let i = 0; i < attempts.length; i++) {
    const attrs = attempts[i];
    try {
      const canvas = createCanvas();
      if (!canvas || typeof canvas.getContext !== 'function') continue;
      const gl = Object.keys(attrs).length > 0
        ? canvas.getContext('webgl', attrs)
        : canvas.getContext('webgl');
      if (!isWebGLContextUsable(gl)) continue;
      patchShaderPrecisionFormat(gl);
      return { canvas, gl, attempt: i + 1, attributes: attrs };
    } catch {
      // Try next fallback profile
    }
  }

  return null;
}
