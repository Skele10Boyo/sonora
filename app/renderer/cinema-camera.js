// Sonora Cinema 3D — Reusable Cinema Camera Rig (`cinema-camera.js`)
// Supports two physically disciplined camera modes:
//   1. 'orbital': Slow, weighted crane / orbital drift for epic world scenes (Tier 1 & Tier 2)
//   2. 'bench':   Ultra-subtle seated-bench breathing + damped pointer parallax for Reference
//                 CRT Oscilloscopes (Tier 3), locking circular tubes to a 1:1 perfect circle
//                 from 4:3 up to 32:9 @ 5K while tightly framing the hero on 4:3 and naturally
//                 revealing flanking hardware controls, meters, BNC jacks, and rack ears on ultrawide.

import * as THREE from 'three';

/**
 * Computes exact bench camera distance for a CRT instrument so:
 * - On 4:3 (aspect ~ 1.333), the primary CRT + bezel fills the frame cleanly with tight studio margins.
 * - On 16:9 / 21:9 / 32:9, vertical FOV stays locked so the circular tube remains 1:1 circular
 *   and occupies the same commanding vertical height while ultrawide wings reveal flanking hardware!
 */
export function computeBenchCameraFraming({
  heroHalfHeight = 3.25,
  heroHalfWidth = 3.95,
  vFovDeg = 32,
  aspect = 16 / 9,
  verticalMargin = 1.18,
  horizontalMargin = 1.12,
} = {}) {
  const safeAspect = Math.max(0.75, Math.min(4.2, Number(aspect) || 16 / 9));
  const halfFovRad = ((vFovDeg * 0.5) * Math.PI) / 180;
  const tanV = Math.tan(halfFovRad);
  const tanH = tanV * safeAspect;

  const distForHeight = (heroHalfHeight * verticalMargin) / tanV;
  const distForWidth = (heroHalfWidth * horizontalMargin) / tanH;

  // Never clip the core CRT tube + immediate bezel on 4:3, never zoom uncomfortably close on 32:9
  const distance = Math.max(distForHeight, distForWidth);
  const visibleHalfHeight = distance * tanV;
  const visibleHalfWidth = distance * tanH;

  return {
    distance,
    visibleHalfHeight,
    visibleHalfWidth,
    aspect: safeAspect,
  };
}

export class CinemaCameraRig {
  constructor(options = {}) {
    this.mode = options.mode || 'bench';
    this.baseTarget = new THREE.Vector3(
      options.targetX ?? 0,
      options.targetY ?? 0,
      options.targetZ ?? 0
    );
    this.heroHalfHeight = options.heroHalfHeight ?? 3.25;
    this.heroHalfWidth = options.heroHalfWidth ?? 3.95;
    this.vFovDeg = options.vFovDeg ?? 32;
    this.verticalMargin = options.verticalMargin ?? 1.16;
    this.horizontalMargin = options.horizontalMargin ?? 1.12;
    this.parallaxYawMax = options.parallaxYawMax ?? 0.10;
    this.parallaxPitchMax = options.parallaxPitchMax ?? 0.065;
    this.breathAmp = options.breathAmp ?? 0.032;
    this.lookOffsetX = options.lookOffsetX ?? 0;
    this.lookOffsetY = options.lookOffsetY ?? 0;
    this._lookVec = new THREE.Vector3();
  }

  update(camera, {
    time = 0,
    slowTime = 0,
    aspect = 16 / 9,
    yaw = 0,
    pitch = 0,
    tremorX = 0,
    tremorY = 0,
    tremorZ = 0,
    adaptiveDist = 14,
  } = {}) {
    if (this.mode === 'bench') {
      const framing = computeBenchCameraFraming({
        heroHalfHeight: this.heroHalfHeight,
        heroHalfWidth: this.heroHalfWidth,
        vFovDeg: this.vFovDeg,
        aspect,
        verticalMargin: this.verticalMargin,
        horizontalMargin: this.horizontalMargin,
      });

      // Ultra-subtle seated-bench breathing + strictly bounded pointer parallax
      // Keeps circular CRT tubes visually centered and rock-solid (Tier 3 precision)
      const clampedYaw = Math.max(-this.parallaxYawMax, Math.min(this.parallaxYawMax, yaw * 0.24));
      const clampedPitch = Math.max(-this.parallaxPitchMax, Math.min(this.parallaxPitchMax, pitch * 0.20));

      const breathX = Math.sin(time * 0.34) * this.breathAmp;
      const breathY = Math.cos(time * 0.27) * this.breathAmp * 0.65;
      const dist = framing.distance;

      // On 4:3, keep camera centered cleanly on the primary CRT hero; on ultrawide, gently center
      // the full instrument faceplate while keeping the tube rock-steady
      const wideFactor = Math.max(0, Math.min(1, (aspect - 1.38) / 1.1));
      const cx = this.baseTarget.x + this.lookOffsetX * wideFactor;
      const cy = this.baseTarget.y + this.lookOffsetY;
      const cz = this.baseTarget.z;

      const sinY = Math.sin(clampedYaw);
      const cosY = Math.cos(clampedYaw);
      const sinP = Math.sin(clampedPitch);
      const cosP = Math.cos(clampedPitch);

      camera.position.set(
        cx + sinY * cosP * dist + breathX,
        cy + sinP * dist + breathY,
        cz + cosY * cosP * dist
      );
      this._lookVec.set(cx, cy, cz);
      camera.lookAt(this._lookVec);
      return framing;
    }

    // Orbital / crane mode for macro world scenes
    const driftYaw = Math.sin(slowTime * 0.14) * 0.18 + yaw * 0.55;
    const elev = this.baseTarget.y + 3.0 + Math.sin(slowTime * 0.11) * 0.6 + pitch * 4.0;
    camera.position.set(
      this.baseTarget.x + Math.sin(driftYaw) * adaptiveDist + tremorX * 8.0,
      elev + tremorY * 8.0,
      this.baseTarget.z + Math.cos(driftYaw) * adaptiveDist + tremorZ * 6.0
    );
    this._lookVec.set(
      this.baseTarget.x + tremorX * 2.5,
      this.baseTarget.y + tremorY * 2.5,
      this.baseTarget.z
    );
    camera.lookAt(this._lookVec);
    return { distance: adaptiveDist, aspect };
  }
}
