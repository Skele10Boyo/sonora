// Sonora Cinema 3D — Half-Resolution Planar Reflection & PBR Wet-Surface Module
// Renders mirrored-camera reflections with oblique near-plane clipping, particle layer
// exclusion (REFLECTION_EXCLUDE_LAYER), FrameTimeGovernor resolution scaling, and
// animated raindrop ripple / glacial water normal-perturbed PBR shaders (zero per-frame allocs).

import * as THREE from 'three';

// Assign heavy particle clouds (e.g., 40,000 rain streaks) to this layer so the
// reflection camera automatically skips them for locked 60 FPS at 5K ultrawide.
export const REFLECTION_EXCLUDE_LAYER = 2;

const TIER_REFLECTION_SCALES = [0.5, 0.42, 0.35, 0.28];

let _moduleActivePassCount = 0;
let _moduleTotalPassCount = 0;
let _moduleSkippedPassCount = 0;

/**
 * Resets the per-frame active planar reflection pass counter (called before preRender).
 */
export function resetPlanarReflectionFrameCount() {
  _moduleActivePassCount = 0;
}

/**
 * Returns module-level planar reflection pass telemetry for engine diagnostics.
 */
export function getPlanarReflectionTelemetry() {
  return {
    activePassCount: _moduleActivePassCount,
    totalPassCount: _moduleTotalPassCount,
    skippedPassCount: _moduleSkippedPassCount,
  };
}

function isSurfaceActiveInScene(scene, mesh) {
  if (!scene || !mesh || mesh.visible === false) return false;
  let cur = mesh;
  while (cur) {
    if (cur.visible === false) return false;
    if (cur === scene) return true;
    cur = cur.parent || null;
  }
  return false;
}

/**
 * Pure resolution budget calculator governed by FrameTimeGovernor tier.
 * Uses 0.5x viewport scale capped at 1920x720 on hardware GL and 640x360 on ci-software.
 * Preserves the legacy boolean 3rd-arg overload: computeReflectionResolution(w, h, isSoftwareGl).
 */
export function computeReflectionResolution(canvasWidth, canvasHeight, qualityTier = 0, isSoftwareGl = false) {
  let tierIdx = 0;
  let soft = Boolean(isSoftwareGl);
  if (typeof qualityTier === 'boolean') {
    soft = qualityTier;
    tierIdx = 0;
  } else {
    tierIdx = Math.max(0, Math.min(TIER_REFLECTION_SCALES.length - 1, Number(qualityTier) || 0));
  }
  const baseScale = soft ? Math.min(0.35, TIER_REFLECTION_SCALES[tierIdx]) : TIER_REFLECTION_SCALES[tierIdx];
  const maxW = soft ? 640 : 1920;
  const maxH = soft ? 360 : 720;

  const rawW = Math.max(128, Math.round(canvasWidth * baseScale));
  const rawH = Math.max(96, Math.round(canvasHeight * baseScale));
  const clampFactor = Math.min(1.0, maxW / rawW, maxH / rawH);

  return {
    width: Math.max(128, Math.round(rawW * clampFactor)),
    height: Math.max(96, Math.round(rawH * clampFactor)),
    scale: baseScale,
  };
}

/**
 * Creates a zero-per-frame-allocation half-resolution planar reflection pass for a
 * horizontal plane at `y = yLevel` (world normal +Y).
 */
export function createPlanarReflection({
  yLevel = 0.0,
  hdrFloatSupported = true,
  clipBias = 0.008,
} = {}) {
  const rtType = hdrFloatSupported ? THREE.HalfFloatType : THREE.UnsignedByteType;
  const renderTarget = new THREE.WebGLRenderTarget(512, 288, {
    type: rtType,
    format: THREE.RGBAFormat,
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: true,
    stencilBuffer: false,
    generateMipmaps: false,
  });
  renderTarget.texture.colorSpace = THREE.NoColorSpace;

  const reflectionCamera = new THREE.PerspectiveCamera();
  // Enable default layer 0 & layer 1, explicitly exclude REFLECTION_EXCLUDE_LAYER (2)
  reflectionCamera.layers.enable(0);
  reflectionCamera.layers.enable(1);
  reflectionCamera.layers.disable(REFLECTION_EXCLUDE_LAYER);

  // Pre-allocated scratch math objects (ZERO per-frame heap allocations)
  const textureMatrix = new THREE.Matrix4();
  const _biasMatrix = new THREE.Matrix4().set(
    0.5, 0.0, 0.0, 0.5,
    0.0, 0.5, 0.0, 0.5,
    0.0, 0.0, 0.5, 0.5,
    0.0, 0.0, 0.0, 1.0
  );
  const _camPos = new THREE.Vector3();
  const _lookTarget = new THREE.Vector3();
  const _camUp = new THREE.Vector3();
  const _viewDir = new THREE.Vector3();
  const _planeNormal = new THREE.Vector3(0, 1, 0);
  const _planePoint = new THREE.Vector3(0, yLevel, 0);
  const _clipPlane = new THREE.Vector4();
  const _q = new THREE.Vector4();
  const _normalMat = new THREE.Matrix3();
  const _viewNormal = new THREE.Vector3();
  const _viewPoint = new THREE.Vector3();
  const _savedSize = new THREE.Vector2();
  const trackedSurfaces = new Set();

  let currentY = yLevel;
  let rtWidth = 512;
  let rtHeight = 288;
  let activePassCount = 0;
  let totalPassCount = 0;
  let skippedPassCount = 0;

  function hasActiveSurface(scene, surfaceMesh = null) {
    if (!scene) return false;
    if (surfaceMesh) {
      return isSurfaceActiveInScene(scene, surfaceMesh);
    }
    if (trackedSurfaces.size > 0) {
      for (const mesh of trackedSurfaces) {
        if (isSurfaceActiveInScene(scene, mesh)) return true;
      }
      return false;
    }
    let found = false;
    if (typeof scene.traverse === 'function') {
      scene.traverse((obj) => {
        if (!found && obj.userData?.isPlanarReflector && isSurfaceActiveInScene(scene, obj)) {
          found = true;
        }
      });
    }
    return found;
  }

  function render(renderer, scene, mainCamera, surfaceMesh, { qualityTier = 0, isSoftwareGl = false } = {}) {
    if (!renderer || !scene || !mainCamera) {
      activePassCount = 0;
      skippedPassCount += 1;
      _moduleSkippedPassCount += 1;
      return false;
    }
    if (surfaceMesh) {
      trackedSurfaces.add(surfaceMesh);
    }
    if (!hasActiveSurface(scene, surfaceMesh || null)) {
      activePassCount = 0;
      skippedPassCount += 1;
      _moduleSkippedPassCount += 1;
      return false;
    }

    renderer.getDrawingBufferSize(_savedSize);
    const budget = computeReflectionResolution(_savedSize.x || 1280, _savedSize.y || 720, qualityTier, isSoftwareGl);
    if (budget.width !== rtWidth || budget.height !== rtHeight) {
      rtWidth = budget.width;
      rtHeight = budget.height;
      renderTarget.setSize(rtWidth, rtHeight);
    }

    // Mirror camera position, look target, and up vector across horizontal plane y = currentY
    mainCamera.updateMatrixWorld();
    _camPos.setFromMatrixPosition(mainCamera.matrixWorld);
    mainCamera.getWorldDirection(_viewDir);
    _lookTarget.copy(_camPos).add(_viewDir);
    _camUp.set(0, 1, 0).applyQuaternion(mainCamera.quaternion);

    // Only render when camera is above the reflection surface
    if (_camPos.y <= currentY + 0.02) {
      activePassCount = 0;
      skippedPassCount += 1;
      _moduleSkippedPassCount += 1;
      return false;
    }

    _camPos.y = 2.0 * currentY - _camPos.y;
    _lookTarget.y = 2.0 * currentY - _lookTarget.y;
    _camUp.y = -_camUp.y;

    reflectionCamera.fov = mainCamera.fov;
    reflectionCamera.aspect = mainCamera.aspect;
    reflectionCamera.near = mainCamera.near;
    reflectionCamera.far = mainCamera.far;
    reflectionCamera.position.copy(_camPos);
    reflectionCamera.up.copy(_camUp);
    reflectionCamera.lookAt(_lookTarget);
    reflectionCamera.updateMatrixWorld();
    reflectionCamera.updateProjectionMatrix();

    // Update projective texture matrix BEFORE applying oblique near-plane clip
    // so projective UV lookups match the reflection camera cleanly.
    textureMatrix.copy(_biasMatrix);
    textureMatrix.multiply(reflectionCamera.projectionMatrix);
    textureMatrix.multiply(reflectionCamera.matrixWorldInverse);

    // Apply Eric Lengyel oblique near-plane clipping in reflection camera view space
    // so geometry submerged below y = currentY cannot bleed into the reflection.
    _planePoint.set(0, currentY, 0);
    _viewPoint.copy(_planePoint).applyMatrix4(reflectionCamera.matrixWorldInverse);
    _normalMat.getNormalMatrix(reflectionCamera.matrixWorldInverse);
    _viewNormal.copy(_planeNormal).applyMatrix3(_normalMat).normalize();

    // Ensure clip plane faces toward the reflected camera (view space origin)
    const d = -_viewPoint.dot(_viewNormal) + clipBias;
    _clipPlane.set(_viewNormal.x, _viewNormal.y, _viewNormal.z, d);

    const proj = reflectionCamera.projectionMatrix;
    const elements = proj.elements;
    _q.x = (Math.sign(_clipPlane.x) + elements[8]) / elements[0];
    _q.y = (Math.sign(_clipPlane.y) + elements[9]) / elements[5];
    _q.z = -1.0;
    _q.w = (1.0 + elements[10]) / elements[14];

    const dotCQ = _clipPlane.dot(_q);
    if (Math.abs(dotCQ) > 1e-4) {
      const scale = 2.0 / dotCQ;
      elements[2] = _clipPlane.x * scale;
      elements[6] = _clipPlane.y * scale;
      elements[10] = _clipPlane.z * scale + 1.0;
      elements[14] = _clipPlane.w * scale;
    }

    const prevTarget = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    const prevVisible = surfaceMesh ? surfaceMesh.visible : true;
    const prevToneMapping = renderer.toneMapping;

    renderer.xr.enabled = false;
    // Keep linear HDR values inside reflection RT so main pass ACES tone-maps everything once
    renderer.toneMapping = THREE.NoToneMapping;
    if (surfaceMesh) surfaceMesh.visible = false;

    renderer.setRenderTarget(renderTarget);
    renderer.clear();
    renderer.render(scene, reflectionCamera);

    if (surfaceMesh) surfaceMesh.visible = prevVisible;
    renderer.toneMapping = prevToneMapping;
    renderer.xr.enabled = prevXr;
    renderer.setRenderTarget(prevTarget);

    activePassCount = 1;
    totalPassCount += 1;
    _moduleActivePassCount += 1;
    _moduleTotalPassCount += 1;
    return true;
  }

  return {
    renderTarget,
    texture: renderTarget.texture,
    textureMatrix,
    reflectionCamera,
    get activePassCount() {
      return activePassCount;
    },
    get totalPassCount() {
      return totalPassCount;
    },
    get skippedPassCount() {
      return skippedPassCount;
    },
    registerSurface(mesh) {
      if (mesh) trackedSurfaces.add(mesh);
    },
    unregisterSurface(mesh) {
      if (mesh) trackedSurfaces.delete(mesh);
    },
    hasActiveSurface,
    setYLevel(y) {
      currentY = y;
    },
    render,
    dispose() {
      trackedSurfaces.clear();
      activePassCount = 0;
      renderTarget.dispose();
    },
  };
}

const WET_SURFACE_VERTEX = `
  uniform mat4 uTextureMatrix;
  varying vec4 vReflectCoord;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vReflectCoord = uTextureMatrix * wp;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const WET_SURFACE_FRAGMENT = `
  precision highp float;

  uniform sampler2D tReflection;
  uniform sampler2D tNormalMap;
  uniform sampler2D tRoughnessMap;
  uniform float uMode; // 0.0 = rain-asphalt, 1.0 = glacial-water
  uniform float uTime;
  uniform float uRippleIntensity;
  uniform float uReflectStrength;
  uniform float uRoughnessScale;
  uniform float uDistortion;
  uniform vec3 uBaseColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  uniform vec3 uAccentLightPos;
  uniform vec3 uAccentLightColor;
  uniform vec3 uSecondLightColor;
  uniform float uAudioEnergy;

  varying vec4 vReflectCoord;
  varying vec3 vWorldPos;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  vec2 hash22(vec2 p) {
    float n = hash21(p);
    return vec2(n, hash21(p + n * 19.37));
  }

  // Multi-scale animated concentric raindrop ripple rings (asphalt puddles)
  vec2 computeRainRipples(vec2 pos, float t) {
    vec2 slope = vec2(0.0);
    for (int layer = 0; layer < 3; layer++) {
      float fl = float(layer);
      float freq = 0.72 + fl * 0.48;
      vec2 p = pos * freq + vec2(fl * 13.7, fl * 29.1);
      vec2 cell = floor(p);
      vec2 local = fract(p) - 0.5;

      vec2 rnd = hash22(cell + fl * 17.0);
      float life = fract(t * (0.68 + rnd.x * 0.42) + rnd.y);
      vec2 center = (rnd - 0.5) * 0.56;
      vec2 delta = local - center;
      float d = length(delta);

      // Expanding concentric ring with physical amplitude decay
      float radius = life * 0.46;
      float ringDist = d - radius;
      float env = exp(-ringDist * ringDist * 130.0) * (1.0 - life) * smoothstep(0.0, 0.08, life);
      float wave = sin(ringDist * 48.0) * env;
      vec2 dir = delta / max(0.001, d);
      slope += dir * wave * (0.55 + fl * 0.18);
    }
    return slope;
  }

  // Wind-chiseled glacial lagoon capillary waves
  vec2 computeGlacialRipples(vec2 pos, float t) {
    vec2 s = vec2(0.0);
    float w1 = sin(pos.x * 0.95 + pos.y * 0.35 + t * 0.75);
    float w2 = cos(pos.x * 0.52 - pos.y * 1.15 - t * 0.58);
    float w3 = sin(pos.x * 2.15 + pos.y * 1.72 + t * 1.12) * 0.45;
    float w4 = cos(pos.x * 3.4 - pos.y * 2.8 + t * 1.45) * 0.25;
    s.x = (w1 * 0.48 + w3 * 0.35 + w4 * 0.22);
    s.y = (w2 * 0.48 - w3 * 0.28 + w4 * 0.26);
    return s;
  }

  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float dist = length(cameraPosition - vWorldPos);
    vec2 worldXZ = vWorldPos.xz;

    // Sample procedural surface normal & roughness
    vec2 texUv = worldXZ * (uMode < 0.5 ? 0.14 : 0.075);
    vec3 mapN = texture2D(tNormalMap, texUv).xyz * 2.0 - 1.0;
    float mapRough = texture2D(tRoughnessMap, texUv).r;

    float rough;
    vec2 rippleSlope;
    float puddleMask = 1.0;

    if (uMode < 0.5) {
      // Rain-slicked asphalt with organic standing puddles & road lane wear
      float macroPuddle = sin(worldXZ.x * 0.16 + 0.7) * cos(worldXZ.y * 0.12 - 0.4) * 0.5 + 0.5;
      float microPuddle = texture2D(tRoughnessMap, worldXZ * 0.032 + vec2(0.21, 0.47)).r;
      puddleMask = smoothstep(0.26, 0.72, macroPuddle * 0.58 + microPuddle * 0.55);
      // Puddles are mirror-smooth (0.06 roughness), damp asphalt is satin (0.28..0.52)
      rough = mix(clamp(mapRough * 0.58 * uRoughnessScale, 0.20, 0.62), 0.055, puddleMask);
      rippleSlope = computeRainRipples(worldXZ, uTime) * uRippleIntensity * (0.38 + 0.62 * puddleMask);
    } else {
      // Tranquil arctic glacial lagoon with smooth wind lanes
      float windLane = 0.55 + 0.45 * sin(worldXZ.x * 0.09 + worldXZ.y * 0.07 + uTime * 0.12);
      rough = clamp(0.05 + mapRough * 0.10 * uRoughnessScale * windLane, 0.04, 0.24);
      rippleSlope = computeGlacialRipples(worldXZ, uTime) * uRippleIntensity * (0.45 + 0.55 * windLane);
    }

    // Construct perturbed world surface normal
    float normalAmp = uMode < 0.5 ? mix(0.22, 0.04, puddleMask) : 0.05;
    vec3 N = normalize(vec3(
      mapN.x * normalAmp + rippleSlope.x * uDistortion,
      1.0,
      mapN.y * normalAmp + rippleSlope.y * uDistortion
    ));

    // Distance-hardening contact sharpness: razor-sharp at near contact planes, gently softens with distance
    float contactSharp = smoothstep(2.5, 28.0, dist);
    float grazingStretch = 1.0 + (1.0 - clamp(V.y, 0.05, 1.0)) * 2.2;
    vec2 projUv = vReflectCoord.xy / max(0.0001, vReflectCoord.w);
    float distScale = 1.0 / (1.0 + dist * 0.018);
    float perturbScale = mix(0.28, 1.0, contactSharp);
    vec2 perturb = N.xz * (uDistortion * (0.35 + rough * 1.45) * perturbScale) * distScale;
    vec2 reflUv = clamp(projUv + perturb, 0.002, 0.998);

    // Dual-tap anisotropic roughness blur (grazing wet-obsidian vertical streak + tighter lateral spread)
    vec3 refl = texture2D(tReflection, reflUv).rgb;
    float baseBlur = rough * 0.014 * (0.28 + 0.72 * contactSharp);
    if (baseBlur > 0.0005) {
      vec2 anisoY = vec2(0.0, baseBlur * grazingStretch * 1.65);
      vec2 anisoX = vec2(baseBlur * 0.55, 0.0);
      vec3 rVert = 0.5 * (
        texture2D(tReflection, clamp(reflUv + anisoY, 0.002, 0.998)).rgb +
        texture2D(tReflection, clamp(reflUv - anisoY, 0.002, 0.998)).rgb
      );
      vec3 rHoriz = 0.5 * (
        texture2D(tReflection, clamp(reflUv + anisoX, 0.002, 0.998)).rgb +
        texture2D(tReflection, clamp(reflUv - anisoX, 0.002, 0.998)).rgb
      );
      float blurBlend = mix(0.22, 0.62, contactSharp) * clamp(rough * 2.4, 0.15, 1.0);
      refl = mix(refl, rVert * 0.68 + rHoriz * 0.32, blurBlend);
    }

    // Physical Schlick Fresnel + roughness-modulated reflection energy: reflection * (1 - roughness)
    float NdotV = clamp(dot(N, V), 0.02, 1.0);
    float f0 = uMode < 0.5 ? mix(0.035, 0.065, puddleMask) : 0.028;
    float fresnel = f0 + (1.0 - f0) * pow(max(0.0001, 1.0 - NdotV), 4.2);
    float reflWeight = (1.0 - rough) * (0.34 + 0.66 * fresnel) * uReflectStrength;

    // Base wet asphalt or deep arctic water body color
    vec3 baseCol = uBaseColor;
    if (uMode < 0.5) {
      // Subtle center-avenue wet road markings & asphalt aggregate depth
      float laneStripe = smoothstep(0.32, 0.12, abs(abs(worldXZ.x) - 5.2)) * step(0.38, fract(worldXZ.y * 0.11));
      float curbLine = smoothstep(0.45, 0.12, abs(abs(worldXZ.x) - 14.5));
      baseCol += vec3(0.09, 0.075, 0.045) * laneStripe * (1.0 - puddleMask * 0.55);
      baseCol += vec3(0.05, 0.07, 0.09) * curbLine;
      // Darken standing wet puddles physically (internal absorption)
      baseCol *= mix(1.0, 0.48, puddleMask);
    } else {
      // Deep glacial water depth tint (near-shore volcanic sand absorption -> deep indigo-teal)
      float shallow = smoothstep(38.0, 6.0, dist) * 0.35;
      baseCol = mix(uBaseColor, uBaseColor * 0.55 + vec3(0.008, 0.028, 0.042), shallow);
    }

    // Grazing specular highlight from primary neon/lunar accent light
    vec3 L = normalize(uAccentLightPos - vWorldPos);
    vec3 H = normalize(L + V);
    float specPow = mix(220.0, 22.0, rough);
    float spec = pow(max(0.0001, clamp(dot(N, H), 0.0, 1.0)), specPow) * (1.0 - rough * 0.72);
    vec3 specCol = uAccentLightColor * spec * (0.45 + uAudioEnergy * 0.38);

    // Secondary opposing rim sheen for rich wet-street color contrast
    vec3 L2 = normalize(vec3(-uAccentLightPos.x, uAccentLightPos.y * 0.8, uAccentLightPos.z * 0.7) - vWorldPos);
    vec3 H2 = normalize(L2 + V);
    float spec2 = pow(max(0.0001, clamp(dot(N, H2), 0.0, 1.0)), specPow * 0.7) * (1.0 - rough * 0.78);
    specCol += uSecondLightColor * spec2 * (0.28 + uAudioEnergy * 0.25);

    // Raindrop ring glint catches overhead HDR light cleanly
    float rippleSpark = length(rippleSlope) * (uMode < 0.5 ? 0.32 : 0.14) * (0.5 + 0.5 * fresnel);
    vec3 col = baseCol * (1.0 - fresnel * 0.55) + refl * reflWeight + specCol + (uAccentLightColor + uSecondLightColor) * rippleSpark * 0.12;

    // Exponential atmospheric perspective fog (seamless blend into distant sky/mist)
    float fogFactor = 1.0 - exp(-pow(max(0.0001, dist * uFogDensity), 1.55));
    col = mix(col, uFogColor, clamp(fogFactor, 0.0, 0.96));

    gl_FragColor = vec4(clamp(col, vec3(0.0), vec3(64.0)), 1.0);
  }
`;

/**
 * Creates a normal-perturbed PBR wet-reflection ShaderMaterial paired with `createPlanarReflection`.
 */
export function createWetSurfaceMaterial({
  reflectionTexture,
  textureMatrix,
  normalMap,
  roughnessMap,
  mode = 'rain-asphalt',
  rippleIntensity = 0.85,
  reflectStrength = 1.05,
  roughnessScale = 1.0,
  distortion = 0.26,
  baseColor = 0x05070c,
  fogColor = 0x09111c,
  fogDensity = 0.011,
  accentLightPos = [16, 26, -34],
  accentLightColor = 0xff7a3c,
  secondLightColor = 0x2de0ff,
} = {}) {
  const uniforms = {
    tReflection: { value: reflectionTexture },
    uTextureMatrix: { value: textureMatrix },
    tNormalMap: { value: normalMap },
    tRoughnessMap: { value: roughnessMap },
    uMode: { value: mode === 'glacial-water' ? 1.0 : 0.0 },
    uTime: { value: 0.0 },
    uRippleIntensity: { value: rippleIntensity },
    uReflectStrength: { value: reflectStrength },
    uRoughnessScale: { value: roughnessScale },
    uDistortion: { value: distortion },
    uBaseColor: { value: new THREE.Color(baseColor) },
    uFogColor: { value: new THREE.Color(fogColor) },
    uFogDensity: { value: fogDensity },
    uAccentLightPos: { value: new THREE.Vector3(accentLightPos[0], accentLightPos[1], accentLightPos[2]) },
    uAccentLightColor: { value: new THREE.Color(accentLightColor) },
    uSecondLightColor: { value: new THREE.Color(secondLightColor) },
    uAudioEnergy: { value: 0.0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WET_SURFACE_VERTEX,
    fragmentShader: WET_SURFACE_FRAGMENT,
    depthWrite: true,
    depthTest: true,
    fog: false,
  });

  return { material, uniforms };
}
