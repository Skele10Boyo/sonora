// Sonora Cinema 3D — Reusable GPU Mass-Particle & Debris Systems
// Drives 30,000–50,000+ embers, Keplerian molten boulders, ionized ejecta, and stars
// purely in vertex/fragment GLSL shaders with zero per-frame JS loops or allocations.

import * as THREE from 'three';

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 30,000 GPU-driven slowly lofting volcanic embers & glowing ash motes.
 * Heavy geological scale: buoyant slow upward drift, thermal blackbody cooling,
 * and depth-of-field bokeh softening. Zero per-frame CPU updates.
 */
export function createVolcanicEmberSystem({
  count = 30000,
  origin = new THREE.Vector3(0, 8.8, -4.5),
  spreadRadius = 4.2,
  maxHeight = 28.0,
} = {}) {
  const rand = mulberry32(4109);
  const geom = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const aSeed = new Float32Array(count * 4); // x: phase, y: radialDist, z: angle, w: size/kind
  const aDrift = new Float32Array(count * 3); // x: riseSpeed, y: swirlFreq, z: windBias

  for (let i = 0; i < count; i++) {
    const isFarAmbient = i >= count * 0.72;
    const phase = rand();
    const angle = rand() * Math.PI * 2;
    const rad = isFarAmbient
      ? (8.0 + Math.pow(rand(), 0.7) * 58.0) // Wide panoramic volcanic ash/embers across 32:9!
      : (Math.pow(rand(), 0.65) * spreadRadius);
    const size = isFarAmbient
      ? (0.65 + Math.pow(rand(), 2.2) * 1.8)
      : (0.85 + Math.pow(rand(), 2.4) * 2.8);

    positions[i * 3] = origin.x + Math.cos(angle) * rad;
    positions[i * 3 + 1] = origin.y;
    positions[i * 3 + 2] = origin.z + Math.sin(angle) * rad;

    aSeed[i * 4] = phase;
    aSeed[i * 4 + 1] = rad;
    aSeed[i * 4 + 2] = angle;
    aSeed[i * 4 + 3] = isFarAmbient ? -size : size; // negative marks ambient valley embers

    // Slow, awe-inspiring geological buoyancy (never frantic arcade speed!)
    aDrift[i * 3] = isFarAmbient ? (0.028 + rand() * 0.032) : (0.036 + rand() * 0.052);
    aDrift[i * 3 + 1] = 0.25 + rand() * 0.65;
    aDrift[i * 3 + 2] = (rand() - 0.35) * 1.4;
  }

  geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geom.setAttribute('aSeed', new THREE.BufferAttribute(aSeed, 4));
  geom.setAttribute('aDrift', new THREE.BufferAttribute(aDrift, 3));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uIncandescence: { value: 0.45 },
      uConvection: { value: 0.3 },
      uOrigin: { value: origin.clone() },
      uMaxHeight: { value: maxHeight },
    },
    vertexShader: `
      attribute vec4 aSeed;
      attribute vec3 aDrift;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uIncandescence;
      uniform float uConvection;
      uniform vec3 uOrigin;
      uniform float uMaxHeight;

      varying float vLife;
      varying float vHeat;
      varying float vBokeh;

      void main() {
        float phase = aSeed.x;
        float baseRad = aSeed.y;
        float ang = aSeed.z;
        bool isAmbient = aSeed.w < 0.0;
        float baseSize = abs(aSeed.w);

        float life = fract(phase + uTime * aDrift.x);
        vLife = life;

        vec3 pos;
        if (isAmbient) {
          float driftX = sin(uTime * 0.14 + ang * 3.0) * 3.5 + life * 11.0 * aDrift.z;
          float driftZ = cos(uTime * 0.11 + ang * 2.0) * 2.5;
          pos.x = uOrigin.x + cos(ang) * baseRad + driftX;
          pos.z = uOrigin.z + sin(ang) * baseRad * 0.55 + driftZ;
          pos.y = -2.0 + life * (uMaxHeight * 0.85) + sin(life * 5.0 + ang) * 1.2;
          vHeat = (0.35 + 0.45 * sin(phase * 19.0 + uTime * 0.6)) * (1.0 - life * 0.65);
        } else {
          // Buoyant expanding pyroclastic column with gentle downwind shear
          float safeLife = max(1e-5, life);
          float expand = 1.0 + pow(safeLife, 1.25) * (4.4 + uConvection * 0.8);
          float swirlAng = ang + life * (1.35 + aDrift.y * 0.9) + sin(uTime * 0.28 + phase * 12.0) * 0.25;
          float windX = pow(safeLife, 1.5) * (10.5 + aDrift.z * 5.5);
          float windZ = pow(safeLife, 1.4) * (2.5 * sin(ang * 2.0));
          pos.x = uOrigin.x + cos(swirlAng) * baseRad * expand + windX;
          pos.z = uOrigin.z + sin(swirlAng) * baseRad * expand + windZ;
          pos.y = uOrigin.y - 0.6 + pow(safeLife, 0.86) * uMaxHeight;
          vHeat = clamp((1.0 - life * 0.88) * (0.72 + uIncandescence * 0.68), 0.0, 1.35);
        }

        vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mvPosition;

        float dist = max(4.0, -mvPosition.z);
        // Subtle depth-of-field circle-of-confusion softening for near/far motes
        float dof = clamp(abs(dist - 32.0) / 42.0, 0.0, 1.0);
        vBokeh = dof;
        float ptSize = (baseSize * (0.72 + dof * 0.65) * (1.0 - life * 0.38)) * (145.0 / dist) * uPixelRatio;
        gl_PointSize = clamp(ptSize, 0.75, 8.5);
      }
    `,
    fragmentShader: `
      varying float vLife;
      varying float vHeat;
      varying float vBokeh;

      vec3 blackbody(float t) {
        vec3 c1 = vec3(0.45, 0.025, 0.004);
        vec3 c2 = vec3(1.65, 0.34, 0.02);
        vec3 c3 = vec3(2.95, 1.75, 0.58);
        return t < 0.45
          ? mix(c1, c2, clamp(t / 0.45, 0.0, 1.0))
          : mix(c2, c3, clamp((t - 0.45) / 0.55, 0.0, 1.0));
      }

      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float r = length(uv);
        if (r > 0.5) discard;

        // Sharp incandescent spark core when in focus, gentle bokeh disc when out of focus
        float softness = mix(0.11, 0.36, vBokeh);
        float core = exp(-r * r / max(0.012, softness * 0.14));
        float halo = smoothstep(0.5, 0.08, r) * 0.22;
        float fade = smoothstep(0.0, 0.08, vLife) * smoothstep(1.0, 0.62, vLife);

        vec3 col = blackbody(vHeat) * (core * (1.0 - vBokeh * 0.45) + halo);
        float alpha = (core * 0.72 + halo * 0.32) * fade * (0.32 + vHeat * 0.34);
        gl_FragColor = vec4(col * alpha, alpha);
      }
    `,
  });

  const points = new THREE.Points(geom, mat);
  points.frustumCulled = false;
  return {
    mesh: points,
    update(ballistics, pixelRatio) {
      mat.uniforms.uTime.value = ballistics.simTime;
      mat.uniforms.uPixelRatio.value = pixelRatio;
      mat.uniforms.uIncandescence.value = ballistics.incandescence;
      mat.uniforms.uConvection.value = ballistics.convection;
    },
    dispose() {
      geom.dispose();
      mat.dispose();
    },
  };
}

/**
 * 50,000 GPU-driven planetary collision debris & silicate ejecta system:
 *  - 6,000 true 3D tumbling jagged molten rock boulders (InstancedMesh, GPU Keplerian arcs)
 *  - 44,000 GPU vaporized silicate dust & molten ejecta droplets forming orbital ribbons
 */
export function createKeplerDebrisSystem({
  rockCount = 4200,
  dustCount = 45800,
  impactPoint = new THREE.Vector3(2.9, 0.7, 1.6),
  sunDir = new THREE.Vector3(-0.72, 0.38, 0.58).normalize(),
} = {}) {
  const rand = mulberry32(9917);
  const group = new THREE.Group();

  // ---- Part A: 4,200 GPU-Instanced Smooth-Shaded Craggy Mantle Boulders ----
  // Indexed SphereGeometry ensures computeVertexNormals() yields smooth organic shading (zero flat low-poly triangles!)
  const baseGeo = new THREE.SphereGeometry(0.105, 10, 8);
  const posAttr = baseGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const vx = posAttr.getX(i);
    const vy = posAttr.getY(i);
    const vz = posAttr.getZ(i);
    const len = Math.hypot(vx, vy, vz) || 1;
    const dx = vx / len;
    const dy = vy / len;
    const dz = vz / len;
    // Smooth multi-frequency organic craggy asteroid displacement (seamless at seam because function of unit dir!)
    const n1 = Math.sin(dx * 3.7 + dy * 2.9) * Math.cos(dz * 3.3 - dx * 2.1);
    const n2 = Math.sin(dx * 7.1 - dz * 6.4 + dy * 5.2) * 0.38;
    const scaleR = 0.80 + n1 * 0.24 + n2 * 0.14;
    posAttr.setXYZ(i, vx * scaleR * 1.12, vy * scaleR * 0.82, vz * scaleR * 0.96);
  }
  baseGeo.computeVertexNormals();

  const aOrbit = new Float32Array(rockCount * 4);  // x: semiMajor, y: ecc/spread, z: inclination, w: phase
  const aSpin = new Float32Array(rockCount * 4);   // xyz: tumble axis, w: scale
  const aHeat = new Float32Array(rockCount * 2);   // x: initial molten heat, y: arcGroup

  for (let i = 0; i < rockCount; i++) {
    const stream = rand();
    // Primary tidal ejecta ribbon (65%) + wide outer debris ring spanning 32:9 (35%)
    const isRibbon = stream < 0.66;
    const semiMajor = isRibbon
      ? (6.4 + Math.pow(rand(), 0.78) * 16.5)
      : (11.5 + Math.pow(rand(), 0.65) * 30.0);
    const ecc = isRibbon ? (0.14 + rand() * 0.30) : (0.06 + rand() * 0.20);
    const incl = (rand() - 0.5) * (isRibbon ? 0.44 : 0.34);
    const phase = rand() * Math.PI * 2;

    aOrbit[i * 4] = semiMajor;
    aOrbit[i * 4 + 1] = ecc;
    aOrbit[i * 4 + 2] = incl;
    aOrbit[i * 4 + 3] = phase;

    const sx = rand() * 2 - 1;
    const sy = rand() * 2 - 1;
    const sz = rand() * 2 - 1;
    const sl = Math.hypot(sx, sy, sz) || 1;
    aSpin[i * 4] = sx / sl;
    aSpin[i * 4 + 1] = sy / sl;
    aSpin[i * 4 + 2] = sz / sl;
    // Realistic power-law size distribution (many fine fragments, rare medium boulders, never chunky lens blockers)
    aSpin[i * 4 + 3] = (isRibbon ? 0.24 : 0.20) + Math.pow(rand(), 3.4) * 1.25;

    aHeat[i * 2] = isRibbon ? (0.42 + rand() * 0.58) : (0.10 + rand() * 0.32);
    aHeat[i * 2 + 1] = isRibbon ? 1.0 : 0.0;
  }

  baseGeo.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(aOrbit, 4));
  baseGeo.setAttribute('aSpin', new THREE.InstancedBufferAttribute(aSpin, 4));
  baseGeo.setAttribute('aHeat', new THREE.InstancedBufferAttribute(aHeat, 2));

  const rockMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uIncandescence: { value: 0.5 },
      uCoreFlash: { value: 0 },
      uImpactPos: { value: impactPoint.clone() },
      uSunDir: { value: sunDir.clone() },
    },
    vertexShader: `
      attribute vec4 aOrbit;
      attribute vec4 aSpin;
      attribute vec2 aHeat;

      uniform float uTime;
      uniform vec3 uImpactPos;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vMolten;
      varying float vDistImpact;

      mat3 axisAngleMat(vec3 axis, float a) {
        float c = cos(a);
        float s = sin(a);
        float oc = 1.0 - c;
        return mat3(
          oc * axis.x * axis.x + c,           oc * axis.x * axis.y - axis.z * s,  oc * axis.z * axis.x + axis.y * s,
          oc * axis.x * axis.y + axis.z * s,  oc * axis.y * axis.y + c,           oc * axis.y * axis.z - axis.x * s,
          oc * axis.z * axis.x - axis.y * s,  oc * axis.y * axis.z + axis.x * s,  oc * axis.z * axis.z + c
        );
      }

      void main() {
        float a = aOrbit.x;
        float e = aOrbit.y;
        float inc = aOrbit.z;
        float ph = aOrbit.w;

        // Majestic Keplerian orbital angular velocity: omega ~ a^(-1.5), heavy cosmic timescale!
        float omega = 0.24 / pow(max(3.5, a * 0.22), 1.35);
        float theta = ph + uTime * omega;

        // Curved elliptical arc tilted along the grazing impact plane
        float r = (a * (1.0 - e * e)) / (1.0 + e * cos(theta - 0.65));
        vec3 orbPos = vec3(
          cos(theta) * r,
          sin(theta) * r * sin(inc) + sin(theta * 2.0 + ph) * 0.55,
          sin(theta) * r * cos(inc) * 0.85
        );

        // Bias inner arc smoothly toward the grazing impact ejecta plume
        float plumePull = aHeat.y * exp(-pow(mod(theta + 3.14159, 6.28318) - 3.14159, 2.0) * 0.45);
        orbPos = mix(orbPos, orbPos * 0.58 + uImpactPos * 0.62, plumePull * 0.42);

        // Slow heavy tumbling rotation
        mat3 rot = axisAngleMat(normalize(aSpin.xyz), uTime * (0.25 + aHeat.x * 0.35) + ph * 5.0);
        vec3 localPos = rot * (position * aSpin.w);
        vec3 worldPos = orbPos + localPos;

        vWorldPos = worldPos;
        vWorldNormal = normalize(rot * normal);
        vDistImpact = length(worldPos - uImpactPos);
        vMolten = aHeat.x * exp(-vDistImpact * 0.085);

        gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uIncandescence;
      uniform float uCoreFlash;
      uniform vec3 uImpactPos;
      uniform vec3 uSunDir;

      varying vec3 vWorldPos;
      varying vec3 vWorldNormal;
      varying float vMolten;
      varying float vDistImpact;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 V = normalize(cameraPosition - vWorldPos);

        // Micro-rock surface grain variation so boulders feel like textured basalt, never plastic
        float grain = sin(vWorldPos.x * 18.0 + vWorldPos.y * 14.0) * cos(vWorldPos.z * 16.0 - vWorldPos.x * 11.0);
        float microShade = 0.82 + 0.24 * grain;

        // Crisp distant solar key light
        float sunDiff = max(0.0, dot(N, uSunDir));
        vec3 Hsun = normalize(uSunDir + V);
        float sunSpec = pow(max(0.0, dot(N, Hsun)), 26.0) * 0.16;

        // Dynamic molten impact crater point illumination on every tumbling rock face
        vec3 toImpact = uImpactPos - vWorldPos;
        float dist = max(1.4, length(toImpact));
        vec3 L_imp = toImpact / dist;
        float impAtten = (10.0 + uIncandescence * 14.0 + uCoreFlash * 14.0) / (1.0 + dist * dist * 0.24);
        float impDiff = max(0.0, dot(N, L_imp)) * impAtten;

        // Dark basaltic planetary mantle rock albedo
        vec3 albedo = vec3(0.068, 0.062, 0.058) * microShade;
        vec3 col = albedo * (vec3(0.012, 0.016, 0.028) + vec3(0.95, 0.96, 1.0) * sunDiff * 1.15);
        col += vec3(0.85, 0.90, 1.0) * sunSpec;
        col += albedo * vec3(1.35, 0.36, 0.06) * impDiff;

        // Internal incandescent magma veins on hot fresh mantle ejecta
        float crack = smoothstep(0.32, 0.94, vMolten * (0.72 + uIncandescence * 0.65) + grain * 0.12);
        vec3 lava = mix(vec3(0.95, 0.14, 0.015), vec3(2.6, 1.25, 0.32), crack);
        col += lava * crack * (0.35 + 0.45 * (1.0 - max(0.0, dot(N, V))));

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const rockMesh = new THREE.InstancedMesh(baseGeo, rockMat, rockCount);
  const dummy = new THREE.Matrix4();
  for (let i = 0; i < rockCount; i++) rockMesh.setMatrixAt(i, dummy);
  rockMesh.instanceMatrix.needsUpdate = true;
  rockMesh.frustumCulled = false;
  group.add(rockMesh);

  // ---- Part B: 44,000 GPU Vaporized Silicate Dust & Molten Ejecta Streams ----
  const dustGeo = new THREE.BufferGeometry();
  const dPos = new Float32Array(dustCount * 3);
  const dOrbit = new Float32Array(dustCount * 4);
  const dMeta = new Float32Array(dustCount * 3); // x: size, y: temp, z: streamFactor

  for (let i = 0; i < dustCount; i++) {
    const isArc = rand() < 0.74;
    const semiMajor = isArc
      ? (4.6 + Math.pow(rand(), 0.72) * 26.0)
      : (10.0 + Math.pow(rand(), 0.6) * 44.0); // Stretches naturally to 32:9 wings!
    const ecc = isArc ? (0.14 + rand() * 0.42) : (0.06 + rand() * 0.22);
    const incl = (rand() - 0.5) * (isArc ? 0.34 : 0.55);
    const phase = rand() * Math.PI * 2;

    dPos[i * 3] = 0;
    dPos[i * 3 + 1] = 0;
    dPos[i * 3 + 2] = 0;

    dOrbit[i * 4] = semiMajor;
    dOrbit[i * 4 + 1] = ecc;
    dOrbit[i * 4 + 2] = incl;
    dOrbit[i * 4 + 3] = phase;

    dMeta[i * 3] = 0.65 + Math.pow(rand(), 2.6) * 2.4;
    dMeta[i * 3 + 1] = isArc ? (0.35 + rand() * 0.65) : (0.10 + rand() * 0.35);
    dMeta[i * 3 + 2] = isArc ? 1.0 : 0.0;
  }

  dustGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
  dustGeo.setAttribute('aOrbit', new THREE.BufferAttribute(dOrbit, 4));
  dustGeo.setAttribute('aMeta', new THREE.BufferAttribute(dMeta, 3));

  const dustMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uIncandescence: { value: 0.5 },
      uCoreFlash: { value: 0 },
      uImpactPos: { value: impactPoint.clone() },
    },
    vertexShader: `
      attribute vec4 aOrbit;
      attribute vec3 aMeta;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uIncandescence;
      uniform float uCoreFlash;
      uniform vec3 uImpactPos;

      varying float vHeat;
      varying float vAlpha;

      void main() {
        float a = aOrbit.x;
        float e = aOrbit.y;
        float inc = aOrbit.z;
        float ph = aOrbit.w;

        float omega = 0.22 / pow(max(3.2, a * 0.22), 1.38);
        float theta = ph + uTime * omega;
        float r = (a * (1.0 - e * e)) / (1.0 + e * cos(theta - 0.58));

        // Braided harmonic filament waves along the orbital debris sheet
        float braid = sin(theta * 3.0 + a * 0.45) * 0.45;
        vec3 pos = vec3(
          cos(theta) * r,
          sin(theta) * r * sin(inc) + braid,
          sin(theta) * r * cos(inc) * 0.82
        );

        float distImp = length(pos - uImpactPos);
        float proximity = exp(-distImp * 0.14);
        vHeat = clamp(aMeta.y * (0.36 + proximity * 1.15) * (0.70 + uIncandescence * 0.55 + uCoreFlash * 0.48), 0.0, 1.35);
        vAlpha = (0.065 + proximity * 0.30) * (0.50 + aMeta.z * 0.50);

        vec4 mv = modelViewMatrix * vec4(pos, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = max(5.0, -mv.z);
        gl_PointSize = clamp(aMeta.x * (110.0 / d) * uPixelRatio, 0.65, 5.5);
      }
    `,
    fragmentShader: `
      varying float vHeat;
      varying float vAlpha;

      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float r = length(uv);
        if (r > 0.5) discard;
        float soft = exp(-r * r * 20.0);
        vec3 coldDust = vec3(0.32, 0.38, 0.52);
        vec3 molten = vec3(1.85, 0.52, 0.08);
        vec3 whiteHot = vec3(3.2, 2.2, 1.1);
        vec3 col = vHeat < 0.5
          ? mix(coldDust, molten, vHeat * 2.0)
          : mix(molten, whiteHot, clamp((vHeat - 0.5) * 1.4, 0.0, 1.0));
        float a = soft * vAlpha;
        gl_FragColor = vec4(col * a, a);
      }
    `,
  });

  const dustPoints = new THREE.Points(dustGeo, dustMat);
  dustPoints.frustumCulled = false;
  group.add(dustPoints);

  return {
    mesh: group,
    update(ballistics, pixelRatio) {
      rockMat.uniforms.uTime.value = ballistics.simTime;
      rockMat.uniforms.uIncandescence.value = ballistics.incandescence;
      rockMat.uniforms.uCoreFlash.value = ballistics.coreFlash;
      dustMat.uniforms.uTime.value = ballistics.simTime;
      dustMat.uniforms.uPixelRatio.value = pixelRatio;
      dustMat.uniforms.uIncandescence.value = ballistics.incandescence;
      dustMat.uniforms.uCoreFlash.value = ballistics.coreFlash;
    },
    dispose() {
      baseGeo.dispose();
      rockMat.dispose();
      dustGeo.dispose();
      dustMat.dispose();
    },
  };
}

/**
 * 40,000 GPU-driven ionized supernova filament knots sculpted into coherent 3D braided
 * Crab-Nebula Rayleigh-Taylor tendrils (leaving deep pitch-black cosmic voids between arms).
 * Zero uniform circular dot spray; razor-fine stellar/filament knot distribution.
 */
export function createSupernovaParticleSystem({ count = 40000 } = {}) {
  const rand = mulberry32(7331);
  const geom = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const aMeta = new Float32Array(count * 4); // x: shellRadius, y: filamentType (0=O-III, 1=H-a, 2=GoldDust), z: phase, w: size

  // Pre-generate 26 coherent 3D curved Rayleigh-Taylor filament spines radiating from the pulsar remnant
  const filamentCount = 26;
  const spines = [];
  for (let f = 0; f < filamentCount; f++) {
    // Golden-angle Fibonacci distribution biased gently toward equatorial wings for 32:9 sweep
    const y0 = ((f + 0.5) / filamentCount) * 2 - 1;
    const phi0 = f * 2.3999632297 + (rand() - 0.5) * 0.35;
    const rXZ = Math.sqrt(Math.max(0.05, 1 - y0 * y0));
    const dirX = rXZ * Math.cos(phi0);
    const dirY = y0 * 0.78;
    const dirZ = rXZ * Math.sin(phi0);
    const len = Math.hypot(dirX, dirY, dirZ) || 1;
    spines.push({
      dx: dirX / len,
      dy: dirY / len,
      dz: dirZ / len,
      twist: (rand() - 0.5) * 1.85,
      curlFreq: 2.2 + rand() * 2.4,
      curlPhase: rand() * Math.PI * 2,
      maxRad: 11.0 + rand() * 14.5,
      species: f % 3, // Balanced O-III cyan, H-alpha crimson, Gold heavy-element tendrils
      stretchX: 1.25 + (Math.abs(y0) < 0.45 ? 0.35 : 0.0),
    });
  }

  for (let i = 0; i < count; i++) {
    let px;
    let py;
    let pz;
    let rad;
    let species;
    let knotSize;

    if (i < count * 0.78) {
      // 78% tightly braided along the 26 coherent 3D Rayleigh-Taylor filament tendrils
      const sp = spines[i % filamentCount];
      const t = Math.pow(rand(), 0.72); // 0 near core -> 1 outer shock tip
      const rBase = 2.4 + t * sp.maxRad;

      // Orthogonal basis around filament axis for helical braid + tight organic thickness
      const upX = Math.abs(sp.dy) > 0.85 ? 1 : 0;
      const upY = Math.abs(sp.dy) > 0.85 ? 0 : 1;
      const upZ = 0;
      let tx = upY * sp.dz - upZ * sp.dy;
      let ty = upZ * sp.dx - upX * sp.dz;
      let tz = upX * sp.dy - upY * sp.dx;
      const tLen = Math.hypot(tx, ty, tz) || 1;
      tx /= tLen; ty /= tLen; tz /= tLen;

      const bx = sp.dy * tz - sp.dz * ty;
      const by = sp.dz * tx - sp.dx * tz;
      const bz = sp.dx * ty - sp.dy * tx;

      // Sinuous 3D curl along filament + tight Gaussian-like cross-section (preserves pitch-black voids!)
      const swayAng = t * sp.curlFreq + sp.curlPhase;
      const swayAmp = (0.45 + t * 2.4) * Math.sin(t * Math.PI * 0.92);
      const thick = (0.18 + t * 0.85) * Math.pow(rand(), 1.65);
      const theta = rand() * Math.PI * 2 + t * sp.twist * 4.0;

      const offT = Math.cos(swayAng) * swayAmp + Math.cos(theta) * thick;
      const offB = Math.sin(swayAng) * swayAmp + Math.sin(theta) * thick;

      px = (sp.dx * rBase + tx * offT + bx * offB) * sp.stretchX;
      py = (sp.dy * rBase + ty * offT + by * offB) * 0.90;
      pz = (sp.dz * rBase + tz * offT + bz * offB);
      rad = Math.hypot(px / sp.stretchX, py / 0.90, pz);
      species = sp.species;
      // Sharp power-law knot distribution: 90% razor-fine dust, 10% brighter ionized knots
      knotSize = 0.55 + Math.pow(rand(), 3.6) * 2.2;
    } else {
      // 22% equatorial synchrotron torus wisps & outer panoramic wing streamers (fills 32:9 cleanly)
      const isTorus = i < count * 0.90;
      const ang = rand() * Math.PI * 2;
      if (isTorus) {
        const ringR = 3.2 + Math.pow(rand(), 0.7) * 5.2;
        const tubeR = (rand() - 0.5) * 1.45;
        const tilt = 0.44;
        const x0 = Math.cos(ang) * ringR;
        const y0 = tubeR + Math.sin(ang * 3.0) * 0.35;
        const z0 = Math.sin(ang) * ringR;
        px = x0 * Math.cos(tilt) - y0 * Math.sin(tilt);
        py = x0 * Math.sin(tilt) + y0 * Math.cos(tilt);
        pz = z0;
        rad = Math.hypot(px, py, pz);
        species = 0.0; // Inner O-III synchrotron cyan-blue
        knotSize = 0.52 + Math.pow(rand(), 3.2) * 1.8;
      } else {
        // Panoramic outer wing dust arcs spanning 32:9 left & right edges
        const side = rand() > 0.5 ? 1 : -1;
        const wingR = 13.0 + Math.pow(rand(), 0.75) * 21.0;
        const spreadA = (rand() - 0.5) * 1.05;
        const arcCurl = Math.sin(wingR * 0.22 + spreadA * 3.0) * 2.2;
        px = side * Math.cos(spreadA) * wingR * 1.35;
        py = (Math.sin(spreadA) * wingR * 0.45 + arcCurl) * 0.85;
        pz = (rand() - 0.5) * 16.0;
        rad = Math.hypot(px * 0.75, py, pz);
        species = rand() > 0.45 ? 2.0 : 1.0;
        knotSize = 0.50 + Math.pow(rand(), 3.8) * 1.7;
      }
    }

    pos[i * 3] = px;
    pos[i * 3 + 1] = py;
    pos[i * 3 + 2] = pz;

    aMeta[i * 4] = rad;
    aMeta[i * 4 + 1] = species;
    aMeta[i * 4 + 2] = rand() * Math.PI * 2;
    aMeta[i * 4 + 3] = knotSize;
  }

  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('aMeta', new THREE.BufferAttribute(aMeta, 4));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
      uShockRadius: { value: 8.0 },
      uShockAmp: { value: 0.5 },
      uCoreFlash: { value: 0.3 },
      uIncandescence: { value: 0.5 },
    },
    vertexShader: `
      attribute vec4 aMeta;
      uniform float uTime;
      uniform float uPixelRatio;
      uniform float uShockRadius;
      uniform float uShockAmp;
      uniform float uCoreFlash;
      uniform float uIncandescence;

      varying float vSpecies;
      varying float vShockHit;
      varying float vGlow;

      void main() {
        float rad = aMeta.x;
        float species = aMeta.y;
        float ph = aMeta.z;
        float sz = aMeta.w;

        // Heavy cosmic scale: imperceptibly slow expansion + curl-like breathing
        vec3 dir = normalize(position + vec3(0.0001));
        float slowDrift = sin(uTime * 0.16 + ph) * 0.25 + cos(uTime * 0.11 + rad * 0.38) * 0.20;

        // Physical shockwave passage: slight outward pressure push + bright ionization excitation
        float dShock = abs(rad - uShockRadius);
        float shockHit = exp(-dShock * dShock * 0.32) * uShockAmp;

        vec3 p = position + dir * (slowDrift + shockHit * 0.65);
        // Gentle galactic rotation
        float ca = cos(uTime * 0.028);
        float sa = sin(uTime * 0.028);
        p.xz = mat2(ca, -sa, sa, ca) * p.xz;

        vSpecies = species;
        vShockHit = shockHit;
        // Core-out illumination: inner knots receive stronger pulsar flash light
        float coreFalloff = 1.0 / (1.0 + rad * rad * 0.018);
        vGlow = (0.34 + uIncandescence * 0.36 + uCoreFlash * 1.15 * coreFalloff + shockHit * 1.45);

        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float dist = max(6.0, -mv.z);
        // Razor-fine pinpoint knots (zero chunky polka dots!)
        gl_PointSize = clamp((sz * (1.0 + shockHit * 0.35)) * (86.0 / dist) * uPixelRatio, 0.70, 5.2);
      }
    `,
    fragmentShader: `
      varying float vSpecies;
      varying float vShockHit;
      varying float vGlow;

      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float r = length(uv);
        if (r > 0.5) discard;

        // Sharp pinpoint ionized emission knot with faint optical falloff
        float core = exp(-r * r * 28.0);
        float halo = exp(-r * r * 9.0) * 0.22;
        float shape = core + halo;

        vec3 cOIII = vec3(0.14, 0.85, 1.48);    // Doubly-ionized Oxygen [O III] cyan-blue
        vec3 cHa   = vec3(1.58, 0.18, 0.30);    // H-alpha ionized hydrogen crimson
        vec3 cGold = vec3(1.42, 0.84, 0.24);    // Heavy-element gold-silicate dust

        vec3 col = vSpecies < 0.5 ? cOIII : (vSpecies < 1.5 ? cHa : cGold);
        // Shockwave passage superheats knots toward blue-white HDR plasma
        col = mix(col, vec3(2.2, 2.6, 3.4), clamp(vShockHit * 0.60, 0.0, 0.82));

        float alpha = shape * clamp(0.08 + vGlow * 0.15, 0.0, 0.68);
        gl_FragColor = vec4(col * vGlow * alpha, alpha);
      }
    `,
  });

  const points = new THREE.Points(geom, mat);
  points.frustumCulled = false;

  return {
    mesh: points,
    update(ballistics, pixelRatio, shockRadius) {
      mat.uniforms.uTime.value = ballistics.simTime;
      mat.uniforms.uPixelRatio.value = pixelRatio;
      mat.uniforms.uShockRadius.value = shockRadius;
      mat.uniforms.uShockAmp.value = ballistics.shockwaveAmp;
      mat.uniforms.uCoreFlash.value = ballistics.coreFlash;
      mat.uniforms.uIncandescence.value = ballistics.incandescence;
    },
    dispose() {
      geom.dispose();
      mat.dispose();
    },
  };
}

/**
 * Physically grounded 360-degree deep-field starfield dome with Milky Way band clustering
 * and true B-V Planck blackbody star temperatures. Zero flat white dots; fills 32:9 seamlessly.
 */
export function createDeepStarfield({ count = 7500, radius = 240, galaxyTilt = 0.42 } = {}) {
  const rand = mulberry32(1337);
  const geom = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const meta = new Float32Array(count * 2); // x: size, y: twinkle phase

  const cosT = Math.cos(galaxyTilt);
  const sinT = Math.sin(galaxyTilt);

  // Realistic Planck stellar colors (O/B blue, A white, F/G cream, K amber, M soft red)
  const palette = [
    [0.62, 0.78, 1.15],
    [0.82, 0.90, 1.10],
    [1.02, 0.98, 0.92],
    [1.08, 0.88, 0.62],
    [1.05, 0.66, 0.44],
  ];

  for (let i = 0; i < count; i++) {
    const inBand = i < count * 0.42;
    let u = rand() * 2 - 1;
    if (inBand) {
      // Concentrate along galactic plane using Gaussian-like power curve
      u = Math.sign(u) * Math.pow(Math.abs(u), 2.8) * 0.36;
    }
    const phi = rand() * Math.PI * 2;
    const sq = Math.sqrt(Math.max(0, 1 - u * u));
    const sx = sq * Math.cos(phi);
    const sy = u;
    const sz = sq * Math.sin(phi);

    // Tilt galactic plane
    const ry = sy * cosT - sz * sinT;
    const rz = sy * sinT + sz * cosT;
    const r = radius * (0.85 + rand() * 0.30);

    pos[i * 3] = sx * r;
    pos[i * 3 + 1] = ry * r;
    pos[i * 3 + 2] = rz * r;

    const pIdx = Math.min(palette.length - 1, Math.floor(Math.pow(rand(), 1.15) * palette.length));
    const mag = Math.pow(rand(), 3.2);
    const lum = 0.28 + mag * 1.45;
    col[i * 3] = palette[pIdx][0] * lum;
    col[i * 3 + 1] = palette[pIdx][1] * lum;
    col[i * 3 + 2] = palette[pIdx][2] * lum;

    meta[i * 2] = 0.65 + mag * 2.4;
    meta[i * 2 + 1] = rand() * Math.PI * 2;
  }

  geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geom.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geom.setAttribute('aMeta', new THREE.BufferAttribute(meta, 2));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
      uPixelRatio: { value: 1 },
    },
    vertexShader: `
      attribute vec3 color;
      attribute vec2 aMeta;
      uniform float uTime;
      uniform float uPixelRatio;
      varying vec3 vColor;
      varying float vTwinkle;

      void main() {
        vColor = color;
        vTwinkle = 0.78 + 0.22 * sin(uTime * 0.85 + aMeta.y);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp(aMeta.x * uPixelRatio * 1.45, 0.75, 6.0);
      }
    `,
    fragmentShader: `
      varying vec3 vColor;
      varying float vTwinkle;
      void main() {
        vec2 uv = gl_PointCoord - 0.5;
        float r = length(uv);
        if (r > 0.5) discard;
        float airy = exp(-r * r * 24.0) + exp(-r * r * 6.5) * 0.22;
        gl_FragColor = vec4(vColor * vTwinkle * airy, airy);
      }
    `,
  });

  const points = new THREE.Points(geom, mat);
  points.frustumCulled = false;
  return {
    mesh: points,
    update(time, pixelRatio) {
      mat.uniforms.uTime.value = time;
      mat.uniforms.uPixelRatio.value = pixelRatio;
    },
    dispose() {
      geom.dispose();
      mat.dispose();
    },
  };
}
