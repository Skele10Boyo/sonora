// Sonora Cinema 3D — Physically Based Rayleigh + Mie + Ozone Atmosphere Sky Dome
// Analytical atmospheric scattering with optional deep-space starfield and
// screen-space crepuscular ray / radial corona scatter projection (zero per-frame allocs).

import * as THREE from 'three';

const _sunWorld = new THREE.Vector3();
const _sunProj = new THREE.Vector3();
const _camForward = new THREE.Vector3();

/**
 * Pure analytical Rayleigh + Mie luminance estimate for unit testing and tuning.
 */
export function computeRayleighMieSample(cosZenith, cosSun, turbidity = 2.4) {
  const cz = Math.max(0.015, Math.min(1.0, cosZenith));
  const opticalDepth = 1.0 / (cz + 0.15 * Math.pow(Math.max(0.0, 93.885 - Math.acos(cz) * 57.2958), -1.253) + 0.04);
  const rayleighPhase = 0.75 * (1.0 + cosSun * cosSun);
  const g = 0.78;
  const g2 = g * g;
  const miePhase = (1.0 - g2) / (4.0 * Math.PI * Math.pow(Math.max(0.08, 1.0 + g2 - 2.0 * g * cosSun), 1.5));
  const turb = Math.max(0.5, turbidity);
  return {
    opticalDepth,
    rayleigh: rayleighPhase * Math.min(8.0, opticalDepth),
    mie: miePhase * turb * Math.min(6.0, opticalDepth),
  };
}

/**
 * Projects a directional light vector (pointing toward the sun/moon) into screen UV [0..1]
 * plus a smooth visibility weight for lightweight crepuscular / radial corona post scattering.
 * Zero per-frame heap allocations.
 */
export function projectCrepuscularSource(sunDir, camera, out) {
  _sunWorld.copy(sunDir).normalize().multiplyScalar(220.0).add(camera.position);
  _sunProj.copy(_sunWorld).project(camera);

  camera.getWorldDirection(_camForward);
  const facing = _camForward.dot(sunDir);

  out.x = _sunProj.x * 0.5 + 0.5;
  out.y = _sunProj.y * 0.5 + 0.5;
  // Fade gracefully when source moves behind camera or far off-screen
  const offscreen = Math.max(Math.abs(out.x - 0.5) - 0.68, Math.abs(out.y - 0.5) - 0.68, 0.0);
  const edgeFade = Math.max(0.0, 1.0 - offscreen * 2.2);
  const frontFade = Math.max(0.0, Math.min(1.0, (facing + 0.18) / 0.45));
  out.visibility = edgeFade * frontFade;
  return out;
}

const ATMOSPHERE_VERTEX_SHADER = `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = normalize(position);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ATMOSPHERE_FRAGMENT_SHADER = `
  precision highp float;

  uniform vec3 uSunDir;
  uniform float uSunIntensity;
  uniform float uSunDiscSize;
  uniform float uTurbidity;
  uniform float uMieG;
  uniform float uHorizonHaze;
  uniform vec3 uHorizonColor;
  uniform vec3 uZenithTint;
  uniform vec3 uAlpenglowColor;
  uniform float uAlpenglowStrength;
  uniform float uStarIntensity;
  uniform float uNightFloor;
  uniform float uAudioGlow;
  uniform float uTime;

  varying vec3 vWorldDir;

  // High-precision 3D hash for crisp pinpoint stars (no blocky tiles at 5K)
  float hash31(vec3 p) {
    p = fract(p * vec3(443.8975, 397.2973, 491.1871));
    p += dot(p, p.yxz + 19.19);
    return fract((p.x + p.y) * p.z);
  }

  // Analytical Rayleigh + Ozone + Cornette-Shanks Mie scattering
  vec3 computeAtmosphericSky(vec3 dir, vec3 sunDir) {
    float y = dir.y;
    float sunElev = sunDir.y;

    // Smooth optical airmass (Chapman approximation, clamped gracefully near/below horizon)
    float elevClamped = max(y, 0.0);
    float airmass = 1.0 / (elevClamped + 0.14 * pow(elevClamped + 0.095, -0.82) + 0.025);
    airmass = min(airmass, 28.0);

    // Sun optical depth drives authentic golden-hour / dusk / twilight spectral shift
    float sunAirmass = 1.0 / (max(sunElev + 0.08, 0.015) + 0.12);
    sunAirmass = min(sunAirmass, 26.0);

    // Physical scattering coefficients (Rayleigh RGB + Chappuis Ozone absorption)
    vec3 betaR = vec3(0.058, 0.135, 0.331);
    vec3 betaO = vec3(0.028, 0.072, 0.006); // Ozone creates authentic violet-indigo twilight!
    vec3 betaM = vec3(0.024) * uTurbidity;

    // Transmittance along solar path & viewing path
    vec3 sunTrans = exp(-(betaR * 0.55 + betaO * 0.65 + betaM * 0.32) * sunAirmass);
    vec3 viewTrans = exp(-(betaR * 0.24 + betaO * 0.18 + betaM * 0.18) * airmass);

    float cosTheta = dot(dir, sunDir);
    float rayleighPhase = 0.75 * (1.0 + cosTheta * cosTheta);

    // Cornette-Shanks Mie forward-scattering phase
    float g = clamp(uMieG, 0.2, 0.96);
    float g2 = g * g;
    float denom = pow(max(0.03, 1.0 + g2 - 2.0 * g * cosTheta), 1.5);
    float miePhase = (1.5 * (1.0 - g2) / (2.0 + g2)) * ((1.0 + cosTheta * cosTheta) / denom);

    // Combine Rayleigh sky dome + Mie solar aureole
    vec3 scatterR = betaR * rayleighPhase * (1.0 - viewTrans) * 4.4;
    vec3 scatterM = betaM * miePhase * (1.0 - exp(-0.22 * airmass)) * 0.38;

    float dayWeight = smoothstep(-0.22, 0.14, sunElev);
    vec3 sky = (scatterR + scatterM) * sunTrans * uSunIntensity * (0.28 + 0.72 * dayWeight);

    // Deep indigo-violet zenith atmosphere & night skylight floor
    float zenithMask = smoothstep(-0.04, 0.65, y);
    sky += uZenithTint * (uNightFloor + 0.24 * zenithMask) * (1.0 + uAudioGlow * 0.12);

    // Twilight / Alpenglow horizon band (anti-solar & solar horizon rose-amber belt)
    float horizonBand = exp(-pow(abs(y) * 5.2 + 0.0001, 1.6));
    float solarAzimuth = smoothstep(-0.45, 0.92, cosTheta) * 0.65 + 0.35;
    vec3 alpenglow = uAlpenglowColor * horizonBand * uAlpenglowStrength * solarAzimuth * (1.0 + uAudioGlow * 0.24);
    sky += alpenglow;

    // Warm/cool atmospheric horizon haze blending smoothly into terrain/sea mist
    float hazeCurve = exp(-max(y, 0.0) * (7.5 / max(0.35, uHorizonHaze)));
    sky = mix(sky, uHorizonColor * (1.0 + uAudioGlow * 0.16) + alpenglow * 0.55, clamp(hazeCurve * uHorizonHaze * 0.78, 0.0, 0.94));

    // Below-horizon atmospheric nadir falloff (never harsh black seam)
    if (y < 0.0) {
      float below = smoothstep(0.0, -0.35, y);
      sky = mix(sky, uHorizonColor * 0.36 + uZenithTint * 0.18, below);
    }

    // Optional crisp HDR solar disc & Mie corona
    if (uSunDiscSize > 0.0001 && sunElev > -0.10) {
      float sunAngle = acos(clamp(cosTheta, -1.0, 1.0));
      float disc = smoothstep(uSunDiscSize * 1.45, uSunDiscSize * 0.55, sunAngle);
      float aureole = exp(-sunAngle / max(0.015, uSunDiscSize * 5.2)) * 0.65;
      float horizonOcc = smoothstep(-0.04, 0.04, y);
      vec3 sunCol = mix(vec3(1.0, 0.52, 0.22), vec3(1.0, 0.95, 0.86), clamp(sunElev * 2.8 + 0.25, 0.0, 1.0));
      sky += sunCol * (disc * 4.5 + aureole * 1.35) * uSunIntensity * horizonOcc;
    }

    return clamp(sky, vec3(0.0), vec3(64.0));
  }

  // Crisp multi-scale procedural starfield with subtle Milky Way dust glow
  vec3 computeStarfield(vec3 dir) {
    if (uStarIntensity <= 0.001) return vec3(0.0);
    float aboveHorizon = smoothstep(-0.02, 0.22, dir.y);
    if (aboveHorizon <= 0.001) return vec3(0.0);

    vec3 acc = vec3(0.0);
    // Two angular grids for bright primary stars and faint dense background stars
    vec3 p1 = dir * 165.0;
    vec3 id1 = floor(p1);
    vec3 f1 = fract(p1) - 0.5;
    float h1 = hash31(id1);
    if (h1 > 0.968) {
      vec3 jitter = vec3(hash31(id1 + 11.3), hash31(id1 + 27.9), hash31(id1 + 43.1)) - 0.5;
      float d = length(f1 - jitter * 0.55);
      float star = smoothstep(0.16, 0.015, d);
      float twinkle = 0.78 + 0.22 * sin(uTime * (1.2 + fract(h1 * 31.7) * 2.4) + h1 * 90.0);
      vec3 tempCol = mix(vec3(0.72, 0.84, 1.0), vec3(1.0, 0.86, 0.68), fract(h1 * 17.3));
      acc += tempCol * star * star * twinkle * (1.2 + fract(h1 * 53.1) * 1.4);
    }

    vec3 p2 = dir * 320.0;
    vec3 id2 = floor(p2);
    vec3 f2 = fract(p2) - 0.5;
    float h2 = hash31(id2 + 71.7);
    if (h2 > 0.955) {
      vec3 jitter2 = vec3(hash31(id2 + 5.1), hash31(id2 + 19.4), hash31(id2 + 37.2)) - 0.5;
      float d2 = length(f2 - jitter2 * 0.52);
      float s2 = smoothstep(0.19, 0.02, d2);
      acc += vec3(0.76, 0.85, 1.0) * s2 * 0.48;
    }

    // Subtle inclined galactic dust band
    float galPlane = abs(dot(dir, normalize(vec3(0.42, 0.68, -0.60))));
    float galBand = exp(-galPlane * galPlane * 14.0) * 0.045;
    acc += vec3(0.32, 0.42, 0.68) * galBand;

    return acc * uStarIntensity * aboveHorizon;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec3 sunDir = normalize(uSunDir);

    vec3 color = computeAtmosphericSky(dir, sunDir);
    color += computeStarfield(dir);

    gl_FragColor = vec4(max(vec3(0.0), color), 1.0);
  }
`;

/**
 * Creates a reusable physically based Rayleigh + Mie + Ozone sky dome.
 */
export function createAtmosphereSky({
  radius = 320,
  sunDir = [0.45, 0.14, -0.88],
  sunIntensity = 1.4,
  sunDiscSize = 0.022,
  turbidity = 2.6,
  mieG = 0.80,
  horizonHaze = 0.65,
  horizonColor = 0x2c3648,
  zenithTint = 0x0b1630,
  alpenglowColor = 0xd96848,
  alpenglowStrength = 0.45,
  starIntensity = 0.0,
  nightFloor = 0.06,
} = {}) {
  const geo = new THREE.SphereGeometry(radius, 48, 32);
  const sunVec = new THREE.Vector3(sunDir[0], sunDir[1], sunDir[2]).normalize();

  const uniforms = {
    uSunDir: { value: sunVec },
    uSunIntensity: { value: sunIntensity },
    uSunDiscSize: { value: sunDiscSize },
    uTurbidity: { value: turbidity },
    uMieG: { value: mieG },
    uHorizonHaze: { value: horizonHaze },
    uHorizonColor: { value: new THREE.Color(horizonColor) },
    uZenithTint: { value: new THREE.Color(zenithTint) },
    uAlpenglowColor: { value: new THREE.Color(alpenglowColor) },
    uAlpenglowStrength: { value: alpenglowStrength },
    uStarIntensity: { value: starIntensity },
    uNightFloor: { value: nightFloor },
    uAudioGlow: { value: 0.0 },
    uTime: { value: 0.0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: ATMOSPHERE_VERTEX_SHADER,
    fragmentShader: ATMOSPHERE_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: true,
    fog: false,
  });

  const mesh = new THREE.Mesh(geo, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;

  return {
    mesh,
    material,
    uniforms,
    setSunDirection(x, y, z) {
      uniforms.uSunDir.value.set(x, y, z).normalize();
    },
    projectGodRayOrigin(camera, out) {
      return projectCrepuscularSource(uniforms.uSunDir.value, camera, out);
    },
    dispose() {
      geo.dispose();
      material.dispose();
    },
  };
}
