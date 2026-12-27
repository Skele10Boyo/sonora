// Sonora — Interactive Studio Camera Rig (Orbit / Pan / Zoom)
// Strict zero-drift idle guarantee: when !isOffset && !isDragging && !isResetting
// and all velocities === 0, apply() performs ZERO writes to camera transforms.
// Named ES exports ONLY for app/build-preview.mjs compatibility.

import * as THREE from 'three';

const EPS_ZERO = 1e-6;
const EPS_OFFSET = 1e-6;
const RESET_DURATION_SEC = 0.28; // 280 ms cubic-out ease
const MIN_ZOOM_SCALE = 0.35;
const MAX_ZOOM_SCALE = 2.6;
const RIGHT_DRAG_SUPPRESS_PX = 4;

function clamp(v, lo, hi) {
  return v < lo ? lo : (v > hi ? hi : v);
}

function getClientCoords(e) {
  return {
    x: Number(e?.clientX) || 0,
    y: Number(e?.clientY) || 0,
  };
}

function pointerEventToNdc(e, canvas, out) {
  if (!canvas || typeof canvas.getBoundingClientRect !== 'function') {
    out.x = 0;
    out.y = 0;
    return out;
  }
  const rect = canvas.getBoundingClientRect();
  const w = Math.max(1, rect.width || canvas.width || 1);
  const h = Math.max(1, rect.height || canvas.height || 1);
  out.x = ((e.clientX - rect.left) / w) * 2 - 1;
  out.y = -((e.clientY - rect.top) / h) * 2 + 1;
  return out;
}

export class StudioCameraRig {
  constructor({
    minPolar = 0.08,
    maxPolar = Math.PI * 0.495,
    floorMinY = 0.15,
    minZoomScale = MIN_ZOOM_SCALE,
    maxZoomScale = MAX_ZOOM_SCALE,
    dampingRate = 12.0,
    orbitSensitivity = 0.0055,
    panSensitivity = 1.0,
    zoomSensitivity = 0.0012,
    onOffsetChange = null,
    shouldYieldPointerDown = null,
  } = {}) {
    this.minPolar = minPolar;
    this.maxPolar = maxPolar;
    this.floorMinY = floorMinY;
    this.minZoomScale = minZoomScale;
    this.maxZoomScale = maxZoomScale;
    this.dampingRate = dampingRate;
    this.orbitSensitivity = orbitSensitivity;
    this.panSensitivity = panSensitivity;
    this.zoomSensitivity = zoomSensitivity;

    this._onOffsetChange = typeof onOffsetChange === 'function' ? onOffsetChange : null;
    this._shouldYieldPointerDown = typeof shouldYieldPointerDown === 'function' ? shouldYieldPointerDown : null;

    // Offsets relative to captured home pose
    this.azimuthOffset = 0;
    this.polarOffset = 0;
    this.zoomScale = 1.0;
    this.panOffset = new THREE.Vector3(0, 0, 0);

    // Damped target offsets
    this._targetAzimuth = 0;
    this._targetPolar = 0;
    this._targetZoomScale = 1.0;
    this._targetPan = new THREE.Vector3(0, 0, 0);

    // Velocities (for strict zero-drift snap cutoff < 1e-6)
    this._velAzimuth = 0;
    this._velPolar = 0;
    this._velZoom = 0;
    this._velPan = new THREE.Vector3(0, 0, 0);

    // Interaction state
    this._isDragging = false;
    this._dragMode = null; // 'orbit' | 'pan' | 'right-pan' | null
    this._activePointerId = null;
    this._lastX = 0;
    this._lastY = 0;
    this._rightDragTravelPx = 0;
    this._suppressNextContextMenu = false;
    this._isOffset = false;

    // Animated reset state (280 ms cubic-out ease)
    this._isResetting = false;
    this._resetElapsed = 0;
    this._resetDuration = RESET_DURATION_SEC;
    this._resetStartAzimuth = 0;
    this._resetStartPolar = 0;
    this._resetStartZoom = 1.0;
    this._resetStartPan = new THREE.Vector3(0, 0, 0);

    // Captured home pose (pre-allocated, zero GC)
    this._hasHomePose = false;
    this._hasApplied = false;
    this._homePos = new THREE.Vector3();
    this._homeQuat = new THREE.Quaternion();
    this._homeTarget = new THREE.Vector3();
    this._baseDist = 18.0;
    this._baseAzimuth = 0.0;
    this._basePolar = Math.PI * 0.35;
    this._lastAppliedPos = new THREE.Vector3();
    this._lastAppliedQuat = new THREE.Quaternion();
    this._worldUp = new THREE.Vector3(0, 1, 0);

    // Scratch math objects (ZERO per-frame allocations)
    this._tmpOffset = new THREE.Vector3();
    this._tmpDir = new THREE.Vector3();
    this._tmpRight = new THREE.Vector3();
    this._tmpUp = new THREE.Vector3();
    this._tmpTarget = new THREE.Vector3();
    this._pannedTarget = new THREE.Vector3();
    this._ndcScratch = { x: 0, y: 0 };
    this._currentDist = 18.0;
    this._activeFloorMinY = floorMinY;

    // Attached DOM listeners
    this._canvas = null;
    this._eventTarget = null;
    this._callbacks = null;
    this._onPointerDown = null;
    this._onPointerMove = null;
    this._onPointerUp = null;
    this._onWheel = null;
    this._onContextMenu = null;
    this._onDblClick = null;
    this._sceneCapturing = false;
  }

  get isOffset() {
    return this._isOffset;
  }

  get isDragging() {
    return this._isDragging;
  }

  get isResetting() {
    return this._isResetting;
  }

  get onOffsetChange() {
    return this._onOffsetChange;
  }

  set onOffsetChange(fn) {
    this._onOffsetChange = typeof fn === 'function' ? fn : null;
  }

  _hasAnyVelocity() {
    return (
      Math.abs(this._velAzimuth) >= EPS_ZERO ||
      Math.abs(this._velPolar) >= EPS_ZERO ||
      Math.abs(this._velZoom) >= EPS_ZERO ||
      Math.abs(this._velPan.x) >= EPS_ZERO ||
      Math.abs(this._velPan.y) >= EPS_ZERO ||
      Math.abs(this._velPan.z) >= EPS_ZERO
    );
  }

  _hasAnyOffsetOrTarget() {
    return (
      Math.abs(this.azimuthOffset) > EPS_OFFSET ||
      Math.abs(this.polarOffset) > EPS_OFFSET ||
      Math.abs(this.zoomScale - 1.0) > EPS_OFFSET ||
      this.panOffset.lengthSq() > EPS_OFFSET * EPS_OFFSET ||
      Math.abs(this._targetAzimuth) > EPS_OFFSET ||
      Math.abs(this._targetPolar) > EPS_OFFSET ||
      Math.abs(this._targetZoomScale - 1.0) > EPS_OFFSET ||
      this._targetPan.lengthSq() > EPS_OFFSET * EPS_OFFSET
    );
  }

  _syncOffsetFlag() {
    const next = this._hasAnyOffsetOrTarget();
    if (next !== this._isOffset) {
      this._isOffset = next;
      if (this._onOffsetChange) {
        try {
          this._onOffsetChange(next);
        } catch {}
      }
    }
  }

  _updateBasisFromCamera(camera, target) {
    this._homePos.copy(camera.position);
    this._homeQuat.copy(camera.quaternion);
    if (target && Number.isFinite(target.x) && Number.isFinite(target.y) && Number.isFinite(target.z)) {
      this._homeTarget.set(target.x, target.y, target.z);
    } else if (Array.isArray(target) && target.length >= 3) {
      this._homeTarget.set(Number(target[0]) || 0, Number(target[1]) || 0, Number(target[2]) || 0);
    } else {
      camera.getWorldDirection(this._tmpDir);
      const forwardDist = Math.max(0.5, camera.position.length());
      this._homeTarget.copy(camera.position).addScaledVector(this._tmpDir, forwardDist);
    }

    this._tmpOffset.copy(this._homePos).sub(this._homeTarget);
    const dist = Math.max(0.1, this._tmpOffset.length());
    this._baseDist = dist;
    this._basePolar = Math.acos(clamp(this._tmpOffset.y / dist, -1.0, 1.0));
    this._baseAzimuth = Math.atan2(this._tmpOffset.x, this._tmpOffset.z);
    this._currentDist = dist * this.zoomScale;
    this._activeFloorMinY = this._homePos.y < this.floorMinY ? this._homePos.y : this.floorMinY;
    this._hasHomePose = true;
  }

  /**
   * Captures the scene's stationary home pose immediately after sceneController.update().
   * Guards against self-accumulation when a static scene does not overwrite camera.position.
   */
  captureHomePose(camera, target = null, { force = false, floorMinY = null } = {}) {
    if (!camera || !camera.position || !camera.quaternion) return false;
    if (typeof floorMinY === 'number' && Number.isFinite(floorMinY)) {
      this.floorMinY = floorMinY;
    }

    if (!force && this._hasApplied && this._isOffset) {
      const posDiffSq = camera.position.distanceToSquared(this._lastAppliedPos);
      const qDot = Math.abs(camera.quaternion.dot(this._lastAppliedQuat));
      if (posDiffSq < 1e-10 && (1.0 - qDot) < 1e-10) {
        // Scene did not rewrite camera transform this frame — keep true home pose intact
        return false;
      }
    }

    this._updateBasisFromCamera(camera, target);
    return true;
  }

  /**
   * Applies damped orbit/pan/zoom offsets onto `camera`.
   * STRICT ZERO-DRIFT IDLE: if not offset, not dragging, not resetting, and all velocities === 0,
   * this method returns immediately with zero writes to camera.position, quaternion, or matrixWorld.
   */
  apply(camera, dt = 0.01667) {
    if (!camera || !camera.position || !camera.quaternion) return false;

    const anyVel = this._hasAnyVelocity();
    const anyOffset = this._hasAnyOffsetOrTarget();

    // Strict zero-drift idle fast-path: ZERO writes to camera!
    if (!this._isOffset && !anyOffset && !this._isDragging && !this._isResetting && !anyVel) {
      return false;
    }

    if (!this._hasHomePose) {
      this._updateBasisFromCamera(camera, null);
    }

    const safeDt = dt > 0.0002 && dt < 0.2 ? dt : 0.01667;

    if (this._isResetting) {
      this._resetElapsed += safeDt;
      const u = clamp(this._resetElapsed / this._resetDuration, 0.0, 1.0);
      const inv = 1.0 - u;
      const easeOut = 1.0 - inv * inv * inv;
      const remain = 1.0 - easeOut;

      this.azimuthOffset = this._resetStartAzimuth * remain;
      this.polarOffset = this._resetStartPolar * remain;
      this.zoomScale = this._resetStartZoom + (1.0 - this._resetStartZoom) * easeOut;
      this.panOffset.copy(this._resetStartPan).multiplyScalar(remain);

      if (u >= 1.0) {
        this.azimuthOffset = 0;
        this.polarOffset = 0;
        this.zoomScale = 1.0;
        this.panOffset.set(0, 0, 0);
        this._targetAzimuth = 0;
        this._targetPolar = 0;
        this._targetZoomScale = 1.0;
        this._targetPan.set(0, 0, 0);
        this._velAzimuth = 0;
        this._velPolar = 0;
        this._velZoom = 0;
        this._velPan.set(0, 0, 0);
        this._isResetting = false;
        this._hasApplied = false;

        camera.position.copy(this._homePos);
        camera.quaternion.copy(this._homeQuat);
        camera.updateMatrixWorld();
        this._syncOffsetFlag();
        return true;
      }
    } else {
      const alpha = 1.0 - Math.exp(-safeDt * this.dampingRate);

      const remAz = this._targetAzimuth - this.azimuthOffset;
      const remPol = this._targetPolar - this.polarOffset;
      const remZoom = this._targetZoomScale - this.zoomScale;
      const remPx = this._targetPan.x - this.panOffset.x;
      const remPy = this._targetPan.y - this.panOffset.y;
      const remPz = this._targetPan.z - this.panOffset.z;

      const dAz = remAz * alpha;
      const dPol = remPol * alpha;
      const dZoom = remZoom * alpha;
      const dPx = remPx * alpha;
      const dPy = remPy * alpha;
      const dPz = remPz * alpha;

      this._velAzimuth = dAz / safeDt;
      this._velPolar = dPol / safeDt;
      this._velZoom = dZoom / safeDt;
      this._velPan.set(dPx / safeDt, dPy / safeDt, dPz / safeDt);

      this.azimuthOffset += dAz;
      this.polarOffset += dPol;
      this.zoomScale += dZoom;
      this.panOffset.set(
        this.panOffset.x + dPx,
        this.panOffset.y + dPy,
        this.panOffset.z + dPz
      );

      // Snap tiny residual damping velocities directly to 0 so settled poses have zero drift
      if (!this._isDragging) {
        if (Math.abs(this._velAzimuth) < EPS_ZERO && Math.abs(remAz) < 1e-5) {
          this.azimuthOffset = Math.abs(this._targetAzimuth) < EPS_OFFSET ? 0 : this._targetAzimuth;
          this._targetAzimuth = this.azimuthOffset;
          this._velAzimuth = 0;
        }
        if (Math.abs(this._velPolar) < EPS_ZERO && Math.abs(remPol) < 1e-5) {
          this.polarOffset = Math.abs(this._targetPolar) < EPS_OFFSET ? 0 : this._targetPolar;
          this._targetPolar = this.polarOffset;
          this._velPolar = 0;
        }
        if (Math.abs(this._velZoom) < EPS_ZERO && Math.abs(remZoom) < 1e-5) {
          this.zoomScale = Math.abs(this._targetZoomScale - 1.0) < EPS_OFFSET ? 1.0 : this._targetZoomScale;
          this._targetZoomScale = this.zoomScale;
          this._velZoom = 0;
        }
        if (Math.abs(this._velPan.x) < EPS_ZERO && Math.abs(remPx) < 1e-5) {
          this.panOffset.x = Math.abs(this._targetPan.x) < EPS_OFFSET ? 0 : this._targetPan.x;
          this._targetPan.x = this.panOffset.x;
          this._velPan.x = 0;
        }
        if (Math.abs(this._velPan.y) < EPS_ZERO && Math.abs(remPy) < 1e-5) {
          this.panOffset.y = Math.abs(this._targetPan.y) < EPS_OFFSET ? 0 : this._targetPan.y;
          this._targetPan.y = this.panOffset.y;
          this._velPan.y = 0;
        }
        if (Math.abs(this._velPan.z) < EPS_ZERO && Math.abs(remPz) < 1e-5) {
          this.panOffset.z = Math.abs(this._targetPan.z) < EPS_OFFSET ? 0 : this._targetPan.z;
          this._targetPan.z = this.panOffset.z;
          this._velPan.z = 0;
        }
      }
    }

    // Clamp zoom & polar cleanly
    const dist = clamp(
      this._baseDist * this.zoomScale,
      this._baseDist * this.minZoomScale,
      this._baseDist * this.maxZoomScale
    );
    this._currentDist = dist;

    const effMaxPolar = this._basePolar > this.maxPolar ? this._basePolar : this.maxPolar;
    const polar = clamp(this._basePolar + this.polarOffset, this.minPolar, effMaxPolar);
    const azimuth = this._baseAzimuth + this.azimuthOffset;

    this._pannedTarget.copy(this._homeTarget).add(this.panOffset);
    const sinP = Math.sin(polar);
    let px = this._pannedTarget.x + dist * sinP * Math.sin(azimuth);
    let py = this._pannedTarget.y + dist * Math.cos(polar);
    let pz = this._pannedTarget.z + dist * sinP * Math.cos(azimuth);

    // Enforce floor clearance so camera never clips beneath reflective floors
    const minY = this._activeFloorMinY;
    if (py < minY) {
      py = minY;
      const dy = clamp((py - this._pannedTarget.y) / dist, -1.0, 1.0);
      const clampedPolar = Math.acos(dy);
      const clampedSinP = Math.sin(clampedPolar);
      px = this._pannedTarget.x + dist * clampedSinP * Math.sin(azimuth);
      pz = this._pannedTarget.z + dist * clampedSinP * Math.cos(azimuth);
      this.polarOffset = clampedPolar - this._basePolar;
      if (this._targetPolar > this.polarOffset) {
        this._targetPolar = this.polarOffset;
      }
    }

    camera.position.set(px, py, pz);
    camera.lookAt(this._pannedTarget);
    camera.updateMatrixWorld();

    this._lastAppliedPos.copy(camera.position);
    this._lastAppliedQuat.copy(camera.quaternion);
    this._hasApplied = true;
    this._syncOffsetFlag();
    return true;
  }

  /**
   * Resets all orbit/pan/zoom offsets back to exact 0 (home pose).
   * `animated = true` eases over 280 ms (cubic-out); `animated = false` snaps immediately.
   */
  resetView(animated = true) {
    this._isDragging = false;
    this._dragMode = null;
    this._activePointerId = null;

    if (!animated) {
      this._isResetting = false;
      this._resetElapsed = 0;
      this.azimuthOffset = 0;
      this.polarOffset = 0;
      this.zoomScale = 1.0;
      this.panOffset.set(0, 0, 0);
      this._targetAzimuth = 0;
      this._targetPolar = 0;
      this._targetZoomScale = 1.0;
      this._targetPan.set(0, 0, 0);
      this._velAzimuth = 0;
      this._velPolar = 0;
      this._velZoom = 0;
      this._velPan.set(0, 0, 0);
      this._hasApplied = false;
      this._hasHomePose = false;
      this._syncOffsetFlag();
      return;
    }

    if (!this._hasAnyOffsetOrTarget() && !this._hasAnyVelocity()) {
      this._isResetting = false;
      this._syncOffsetFlag();
      return;
    }

    this._resetStartAzimuth = this.azimuthOffset;
    this._resetStartPolar = this.polarOffset;
    this._resetStartZoom = this.zoomScale;
    this._resetStartPan.copy(this.panOffset);
    this._resetElapsed = 0;
    this._resetDuration = RESET_DURATION_SEC;
    this._targetAzimuth = 0;
    this._targetPolar = 0;
    this._targetZoomScale = 1.0;
    this._targetPan.set(0, 0, 0);
    this._velAzimuth = 0;
    this._velPolar = 0;
    this._velZoom = 0;
    this._velPan.set(0, 0, 0);
    this._isResetting = true;
    this._syncOffsetFlag();
  }

  _computeViewPlaneAxes(outRight, outUp) {
    const effMaxPolar = this._basePolar > this.maxPolar ? this._basePolar : this.maxPolar;
    const polar = clamp(this._basePolar + this.polarOffset, this.minPolar, effMaxPolar);
    const azimuth = this._baseAzimuth + this.azimuthOffset;
    const sinP = Math.sin(polar);
    this._tmpDir.set(-sinP * Math.sin(azimuth), -Math.cos(polar), -sinP * Math.cos(azimuth)).normalize();
    outRight.crossVectors(this._tmpDir, this._worldUp);
    if (outRight.lengthSq() < 1e-6) {
      outRight.set(1, 0, 0);
    } else {
      outRight.normalize();
    }
    outUp.crossVectors(outRight, this._tmpDir).normalize();
  }

  attach(canvas, callbacks = {}) {
    this.detach();
    if (!canvas || typeof canvas.addEventListener !== 'function') return false;

    this._canvas = canvas;
    this._callbacks = callbacks || {};
    this._eventTarget = typeof window !== 'undefined' ? window : canvas;

    this._onPointerDown = (e) => {
      if (!e) return;
      const button = e.button ?? 0;
      const shift = Boolean(e.shiftKey);
      const isRight = button === 2;
      const isPan = isRight || button === 1 || (button === 0 && shift);
      const isOrbit = button === 0 && !shift;
      if (!isOrbit && !isPan) return;

      const ndc = pointerEventToNdc(e, canvas, this._ndcScratch);
      const yieldCheck = this._callbacks.shouldYieldPointerDown || this._shouldYieldPointerDown;
      if (typeof yieldCheck === 'function' && yieldCheck(ndc.x, ndc.y, e)) {
        if (isOrbit && typeof this._callbacks.onOrbitClaim === 'function') {
          this._callbacks.onOrbitClaim(e);
        }
        this._sceneCapturing = true;
        this._isDragging = false;
        this._dragMode = null;
        return;
      }

      if (isOrbit && typeof this._callbacks.onOrbitClaim === 'function' && this._callbacks.onOrbitClaim(e)) {
        this._sceneCapturing = true;
        this._isDragging = false;
        this._dragMode = null;
        return;
      }

      this._sceneCapturing = false;
      this._isResetting = false;
      this._isDragging = true;
      this._dragMode = isRight ? 'right-pan' : (isPan ? 'pan' : 'orbit');
      this._activePointerId = e.pointerId ?? null;
      const c = getClientCoords(e);
      this._lastX = c.x;
      this._lastY = c.y;
      this._rightDragTravelPx = 0;
      if (isRight) this._suppressNextContextMenu = false;

      if (isPan && typeof e.preventDefault === 'function') {
        e.preventDefault();
      }
      if (e.pointerId !== undefined && typeof canvas.setPointerCapture === 'function') {
        try { canvas.setPointerCapture(e.pointerId); } catch {}
      }
      this._callbacks.onDragStart?.(e, this._dragMode);
    };

    this._onPointerMove = (e) => {
      if (!e) return;
      if (this._sceneCapturing) {
        this._callbacks.onScenePointerMove?.(e);
        return;
      }
      if (!this._isDragging) {
        this._callbacks.onHover?.(e);
        return;
      }
      if (this._activePointerId !== null && e.pointerId !== undefined && e.pointerId !== this._activePointerId) {
        return;
      }

      const c = getClientCoords(e);
      const dx = c.x - this._lastX;
      const dy = c.y - this._lastY;
      this._lastX = c.x;
      this._lastY = c.y;

      if (this._dragMode === 'right-pan') {
        this._rightDragTravelPx += Math.hypot(dx, dy);
        if (this._rightDragTravelPx > RIGHT_DRAG_SUPPRESS_PX) {
          this._suppressNextContextMenu = true;
        }
      }

      if (this._dragMode === 'orbit') {
        this._targetAzimuth -= dx * this.orbitSensitivity;
        const effMaxPolar = this._basePolar > this.maxPolar ? this._basePolar : this.maxPolar;
        const minOff = this.minPolar - this._basePolar;
        const maxOff = effMaxPolar - this._basePolar;
        this._targetPolar = clamp(this._targetPolar - dy * this.orbitSensitivity, minOff, maxOff);
        this._callbacks.onDragMove?.(e, this._dragMode, dx, dy);
      } else if (this._dragMode === 'pan' || this._dragMode === 'right-pan') {
        const rect = typeof canvas.getBoundingClientRect === 'function' ? canvas.getBoundingClientRect() : null;
        const viewH = Math.max(240, rect?.height || canvas.height || 720);
        const dist = Math.max(0.5, this._currentDist || this._baseDist);
        const scale = (dist * this.panSensitivity) / viewH;
        this._computeViewPlaneAxes(this._tmpRight, this._tmpUp);
        this._targetPan.addScaledVector(this._tmpRight, -dx * scale);
        this._targetPan.addScaledVector(this._tmpUp, dy * scale);
        this._callbacks.onDragMove?.(e, this._dragMode, dx, dy);
      }

      this._syncOffsetFlag();
    };

    this._onPointerUp = (e) => {
      if (this._sceneCapturing) {
        this._sceneCapturing = false;
        this._callbacks.onScenePointerUp?.(e);
      }
      if (this._isDragging) {
        if (this._activePointerId !== null && e?.pointerId !== undefined && e.pointerId !== this._activePointerId) {
          return;
        }
        if (this._activePointerId !== null && typeof canvas.releasePointerCapture === 'function') {
          try { canvas.releasePointerCapture(this._activePointerId); } catch {}
        }
        this._isDragging = false;
        this._dragMode = null;
        this._activePointerId = null;
        this._callbacks.onDragEnd?.(e);
      }
    };

    this._onWheel = (e) => {
      if (!e) return;
      if (typeof this._callbacks.shouldYieldWheel === 'function' && this._callbacks.shouldYieldWheel(e)) {
        return;
      }
      if (typeof e.preventDefault === 'function') e.preventDefault();
      let delta = Number(e.deltaY) || 0;
      if (e.deltaMode === 1) delta *= 16;
      else if (e.deltaMode === 2) delta *= 800;
      const clamped = clamp(delta, -400, 400);
      if (Math.abs(clamped) < 1e-4) return;
      this._isResetting = false;
      this._targetZoomScale = clamp(
        this._targetZoomScale * Math.exp(clamped * this.zoomSensitivity),
        this.minZoomScale,
        this.maxZoomScale
      );
      this._syncOffsetFlag();
    };

    this._onContextMenu = (e) => {
      if (this._suppressNextContextMenu) {
        this._suppressNextContextMenu = false;
        if (typeof e?.preventDefault === 'function') e.preventDefault();
      }
    };

    this._onDblClick = (e) => {
      const ndc = pointerEventToNdc(e, canvas, this._ndcScratch);
      const yieldCheck = this._callbacks.shouldYieldPointerDown || this._shouldYieldPointerDown;
      if (typeof yieldCheck === 'function' && yieldCheck(ndc.x, ndc.y, e)) {
        return;
      }
      this.resetView(true);
    };

    canvas.addEventListener('pointerdown', this._onPointerDown);
    canvas.addEventListener('wheel', this._onWheel, { passive: false });
    canvas.addEventListener('contextmenu', this._onContextMenu);
    canvas.addEventListener('dblclick', this._onDblClick);
    this._eventTarget.addEventListener('pointermove', this._onPointerMove, { passive: true });
    this._eventTarget.addEventListener('pointerup', this._onPointerUp, { passive: true });
    this._eventTarget.addEventListener('pointercancel', this._onPointerUp, { passive: true });
    return true;
  }

  detach() {
    if (this._canvas) {
      if (this._onPointerDown) this._canvas.removeEventListener?.('pointerdown', this._onPointerDown);
      if (this._onWheel) this._canvas.removeEventListener?.('wheel', this._onWheel);
      if (this._onContextMenu) this._canvas.removeEventListener?.('contextmenu', this._onContextMenu);
      if (this._onDblClick) this._canvas.removeEventListener?.('dblclick', this._onDblClick);
    }
    if (this._eventTarget) {
      if (this._onPointerMove) this._eventTarget.removeEventListener?.('pointermove', this._onPointerMove);
      if (this._onPointerUp) this._eventTarget.removeEventListener?.('pointerup', this._onPointerUp);
      if (this._onPointerUp) this._eventTarget.removeEventListener?.('pointercancel', this._onPointerUp);
    }
    this._canvas = null;
    this._eventTarget = null;
    this._callbacks = null;
    this._onPointerDown = null;
    this._onPointerMove = null;
    this._onPointerUp = null;
    this._onWheel = null;
    this._onContextMenu = null;
    this._onDblClick = null;
    this._sceneCapturing = false;
    this._isDragging = false;
    this._dragMode = null;
    this._activePointerId = null;
  }

  getState() {
    return {
      isOffset: this._isOffset,
      isDragging: this._isDragging,
      isResetting: this._isResetting,
      azimuthOffset: this.azimuthOffset,
      polarOffset: this.polarOffset,
      zoomScale: this.zoomScale,
      panOffset: { x: this.panOffset.x, y: this.panOffset.y, z: this.panOffset.z },
      velocities: {
        azimuth: this._velAzimuth,
        polar: this._velPolar,
        zoom: this._velZoom,
        panX: this._velPan.x,
        panY: this._velPan.y,
        panZ: this._velPan.z,
      },
      baseDist: this._baseDist,
      floorMinY: this._activeFloorMinY,
    };
  }
}
