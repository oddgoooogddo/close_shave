// Dual-control-point multi-touch & desktop input system:
// - Control Point 1: Rotate Pad (bottom-left) + direct canvas drag (arcball rotation + inertia)
// - Control Point 2: Razor Pad (bottom-right) + right-drag / Shift-drag on canvas
//   Hovers cleanly above skin on touchdown (zero accidental nicks!), engages smoothly on stroke pull
//   or brief steady hold for simultaneous two-thumb "lathe shaving".

import { clamp } from './math.js';

export class DualControls {
  constructor({ canvas, rotatePad, rotatePuck, razorPad, razorPuck, foamBtn, rinseBtn, widthBtns, onUnlockAudio, onFoam, onRinse, onWidthChange }) {
    this.canvas = canvas;
    this.rotatePad = rotatePad;
    this.rotatePuck = rotatePuck;
    this.razorPad = razorPad;
    this.razorPuck = razorPuck;
    this.foamBtn = foamBtn;
    this.rinseBtn = rinseBtn;
    this.widthBtns = widthBtns || [];
    this.onUnlockAudio = onUnlockAudio;
    this.onFoam = onFoam;
    this.onRinse = onRinse;
    this.onWidthChange = onWidthChange;

    // Rotation state (angular velocity in world screen axes: rx around Y, ry around X)
    this.rotPointerId = null;
    this.rotSource = null; // 'pad' | 'canvas'
    this.rotLastX = 0;
    this.rotLastY = 0;
    this.rotVelX = 0; // horizontal drag -> yaw around Y
    this.rotVelY = 0; // vertical drag -> pitch around X
    this.rotDeltaX = 0;
    this.rotDeltaY = 0;

    // Razor state
    this.razorPointerId = null;
    this.razorSource = null; // 'pad' | 'canvas'
    this.razorTouching = false;
    this.razorEngaged = false;
    this.razorDownTime = 0;
    this.razorDownX = 0;
    this.razorDownY = 0;
    this.razorDragDist = 0;
    this.lastRazorTapTime = 0;

    // Normalized screen target for razor raycast (NDC: x in [-1..1], y in [-1..1], +Y up)
    this.razorNdcX = 0.0;
    this.razorNdcY = 0.08;
    this.razorScreenVelX = 0;
    this.razorScreenVelY = 0;

    // Keyboard helpers for desktop testing & play
    this.spaceHeld = false;
    this.keys = new Set();

    this._bindEvents();
  }

  _bindEvents() {
    const unlock = () => {
      if (this.onUnlockAudio) this.onUnlockAudio();
    };

    // Prevent context menu on canvas so right-click razor control works cleanly on desktop
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    // ---------------------------------------------------------------------
    // CONTROL POINT 1: ROTATE PAD (Bottom-Left)
    // ---------------------------------------------------------------------
    this.rotatePad.addEventListener('pointerdown', (e) => {
      unlock();
      if (this.rotPointerId !== null) return;
      e.preventDefault();
      e.stopPropagation();
      this.rotatePad.setPointerCapture(e.pointerId);
      this.rotPointerId = e.pointerId;
      this.rotSource = 'pad';
      this.rotLastX = e.clientX;
      this.rotLastY = e.clientY;
      this.rotatePad.classList.add('is-active');
      this._updatePadPuck(this.rotatePad, this.rotatePuck, e.clientX, e.clientY, true);
    });

    this.rotatePad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.rotPointerId || this.rotSource !== 'pad') return;
      e.preventDefault();
      const dx = e.clientX - this.rotLastX;
      const dy = e.clientY - this.rotLastY;
      this.rotLastX = e.clientX;
      this.rotLastY = e.clientY;
      this.rotDeltaX += dx * 0.0115;
      this.rotDeltaY += dy * 0.0115;
      this._updatePadPuck(this.rotatePad, this.rotatePuck, e.clientX, e.clientY, true);
    });

    const endRotPad = (e) => {
      if (e.pointerId !== this.rotPointerId || this.rotSource !== 'pad') return;
      this.rotPointerId = null;
      this.rotSource = null;
      this.rotatePad.classList.remove('is-active');
      this.rotatePuck.style.transform = 'translate(-50%, -50%)';
    };
    this.rotatePad.addEventListener('pointerup', endRotPad);
    this.rotatePad.addEventListener('pointercancel', endRotPad);

    // ---------------------------------------------------------------------
    // CONTROL POINT 2: RAZOR PAD (Bottom-Right)
    // ---------------------------------------------------------------------
    this.razorPad.addEventListener('pointerdown', (e) => {
      unlock();
      if (this.razorPointerId !== null) return;
      e.preventDefault();
      e.stopPropagation();

      // Quick double-tap on Razor Pad also flicks/rinses clogged hair!
      const now = performance.now();
      if (now - this.lastRazorTapTime < 260 && this.onRinse) {
        this.onRinse();
      }
      this.lastRazorTapTime = now;

      this.razorPad.setPointerCapture(e.pointerId);
      this.razorPointerId = e.pointerId;
      this.razorSource = 'pad';
      this.razorTouching = true;
      this.razorEngaged = false;
      this.razorDownTime = now;
      this.razorDownX = e.clientX;
      this.razorDownY = e.clientY;
      this.razorDragDist = 0;
      this.razorPad.classList.add('is-active');
      this._mapRazorPadToNdc(e.clientX, e.clientY, true);
    });

    this.razorPad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.razorPointerId || this.razorSource !== 'pad') return;
      e.preventDefault();
      const step = Math.hypot(e.clientX - this.razorDownX, e.clientY - this.razorDownY);
      this.razorDragDist = Math.max(this.razorDragDist, step);
      if (this.razorDragDist > 9) {
        this.razorEngaged = true;
      }
      this._mapRazorPadToNdc(e.clientX, e.clientY, false);
    });

    const endRazorPad = (e) => {
      if (e.pointerId !== this.razorPointerId || this.razorSource !== 'pad') return;
      this.razorPointerId = null;
      this.razorSource = null;
      this.razorTouching = false;
      this.razorEngaged = false;
      this.razorPad.classList.remove('is-active', 'is-engaged');
      this.razorPuck.style.transform = 'translate(-50%, -50%)';
    };
    this.razorPad.addEventListener('pointerup', endRazorPad);
    this.razorPad.addEventListener('pointercancel', endRazorPad);

    // ---------------------------------------------------------------------
    // DIRECT CANVAS INTERACTION (Fallback & Desktop Power-User Controls)
    // Left drag on canvas = Rotate blob; Right-drag or Shift+drag = Razor!
    // ---------------------------------------------------------------------
    this.canvas.addEventListener('pointerdown', (e) => {
      unlock();
      const wantRazor = e.button === 2 || e.shiftKey;
      if (wantRazor) {
        if (this.razorPointerId !== null) return;
        e.preventDefault();
        this.canvas.setPointerCapture(e.pointerId);
        this.razorPointerId = e.pointerId;
        this.razorSource = 'canvas';
        this.razorTouching = true;
        this.razorEngaged = false;
        this.razorDownTime = performance.now();
        this.razorDownX = e.clientX;
        this.razorDownY = e.clientY;
        this.razorDragDist = 0;
        this._mapCanvasToNdc(e.clientX, e.clientY, true);
      } else {
        if (this.rotPointerId !== null) return;
        e.preventDefault();
        this.canvas.setPointerCapture(e.pointerId);
        this.rotPointerId = e.pointerId;
        this.rotSource = 'canvas';
        this.rotLastX = e.clientX;
        this.rotLastY = e.clientY;
      }
    });

    this.canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.rotPointerId && this.rotSource === 'canvas') {
        e.preventDefault();
        const dx = e.clientX - this.rotLastX;
        const dy = e.clientY - this.rotLastY;
        this.rotLastX = e.clientX;
        this.rotLastY = e.clientY;
        this.rotDeltaX += dx * 0.0085;
        this.rotDeltaY += dy * 0.0085;
      } else if (e.pointerId === this.razorPointerId && this.razorSource === 'canvas') {
        e.preventDefault();
        const step = Math.hypot(e.clientX - this.razorDownX, e.clientY - this.razorDownY);
        this.razorDragDist = Math.max(this.razorDragDist, step);
        if (this.razorDragDist > 7) {
          this.razorEngaged = true;
        }
        this._mapCanvasToNdc(e.clientX, e.clientY, false);
      }
    });

    const endCanvas = (e) => {
      if (e.pointerId === this.rotPointerId && this.rotSource === 'canvas') {
        this.rotPointerId = null;
        this.rotSource = null;
      }
      if (e.pointerId === this.razorPointerId && this.razorSource === 'canvas') {
        this.razorPointerId = null;
        this.razorSource = null;
        this.razorTouching = false;
        this.razorEngaged = false;
      }
    };
    this.canvas.addEventListener('pointerup', endCanvas);
    this.canvas.addEventListener('pointercancel', endCanvas);

    // Foam lather spray button
    if (this.foamBtn) {
      this.foamBtn.addEventListener('pointerdown', (e) => {
        unlock();
        e.preventDefault();
        e.stopPropagation();
        if (this.onFoam) this.onFoam();
      });
    }

    // Rinse / Water mist button
    if (this.rinseBtn) {
      this.rinseBtn.addEventListener('pointerdown', (e) => {
        unlock();
        e.preventDefault();
        e.stopPropagation();
        if (this.onRinse) this.onRinse();
      });
    }

    // Variable razor width buttons (S / M / L)
    this.widthBtns.forEach((btn, idx) => {
      btn.addEventListener('pointerdown', (e) => {
        unlock();
        e.preventDefault();
        e.stopPropagation();
        if (this.onWidthChange) this.onWidthChange(idx);
      });
    });

    // Desktop keyboard shortcuts:
    // Arrow keys / WASD = smooth rotate, Space = hold razor engaged (lathe shave!),
    // F = foam lather, R = water rinse/flick, 1/2/3 or [/] = razor width S/M/L
    window.addEventListener('keydown', (e) => {
      if (e.repeat) return;
      unlock();
      if (e.code === 'Space') {
        e.preventDefault();
        this.spaceHeld = true;
      } else if (e.code === 'KeyF') {
        if (this.onFoam) this.onFoam();
      } else if (e.code === 'KeyR') {
        if (this.onRinse) this.onRinse();
      } else if (e.code === 'Digit1') {
        if (this.onWidthChange) this.onWidthChange(0);
      } else if (e.code === 'Digit2') {
        if (this.onWidthChange) this.onWidthChange(1);
      } else if (e.code === 'Digit3') {
        if (this.onWidthChange) this.onWidthChange(2);
      } else if (e.code === 'BracketLeft') {
        if (this.onWidthChange) this.onWidthChange('prev');
      } else if (e.code === 'BracketRight') {
        if (this.onWidthChange) this.onWidthChange('next');
      } else {
        this.keys.add(e.code);
      }
    });

    window.addEventListener('keyup', (e) => {
      if (e.code === 'Space') {
        this.spaceHeld = false;
      } else {
        this.keys.delete(e.code);
      }
    });
  }

  _updatePadPuck(pad, puck, clientX, clientY, clampCircle) {
    const r = pad.getBoundingClientRect();
    const cx = r.left + r.width * 0.5;
    const cy = r.top + r.height * 0.5;
    const maxR = r.width * 0.36;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const len = Math.hypot(dx, dy);
    if (clampCircle && len > maxR) {
      dx = (dx / len) * maxR;
      dy = (dy / len) * maxR;
    }
    puck.style.transform = `translate(calc(-50% + ${dx.toFixed(1)}px), calc(-50% + ${dy.toFixed(1)}px))`;
    return { nx: dx / maxR, ny: -dy / maxR };
  }

  _mapRazorPadToNdc(clientX, clientY, snap) {
    const { nx, ny } = this._updatePadPuck(this.razorPad, this.razorPuck, clientX, clientY, true);
    // Map circular pad nicely over the sculpture's screen framing (slight vertical lift on portrait)
    const aspect = this.canvas.clientWidth / Math.max(this.canvas.clientHeight, 1);
    const xSpan = aspect < 0.85 ? 0.88 : Math.min(0.62, 0.74 / Math.max(aspect, 0.9));
    const ySpan = aspect < 0.85 ? 0.62 : 0.78;
    const yCenter = aspect < 0.85 ? 0.04 : -0.02;

    const targetX = clamp(nx * xSpan, -0.92, 0.92);
    const targetY = clamp(ny * ySpan + yCenter, -0.88, 0.88);
    if (snap) {
      this.razorNdcX = targetX;
      this.razorNdcY = targetY;
      this.razorScreenVelX = 0;
      this.razorScreenVelY = 0;
    } else {
      this.razorScreenVelX = targetX - this.razorNdcX;
      this.razorScreenVelY = targetY - this.razorNdcY;
      this.razorNdcX = targetX;
      this.razorNdcY = targetY;
    }
  }

  _mapCanvasToNdc(clientX, clientY, snap) {
    const r = this.canvas.getBoundingClientRect();
    const nx = ((clientX - r.left) / Math.max(r.width, 1)) * 2 - 1;
    const ny = 1 - ((clientY - r.top) / Math.max(r.height, 1)) * 2;
    const tx = clamp(nx, -0.95, 0.95);
    const ty = clamp(ny, -0.95, 0.95);
    if (snap) {
      this.razorNdcX = tx;
      this.razorNdcY = ty;
      this.razorScreenVelX = 0;
      this.razorScreenVelY = 0;
    } else {
      this.razorScreenVelX = tx - this.razorNdcX;
      this.razorScreenVelY = ty - this.razorNdcY;
      this.razorNdcX = tx;
      this.razorNdcY = ty;
    }
  }

  // Call once per simulation frame
  sample(dt, safeForAutoEngage) {
    const h = Math.min(dt, 0.05);

    // Optional keyboard rotation
    const keyRot = 2.1 * h;
    if (this.keys.has('ArrowLeft') || this.keys.has('KeyA')) this.rotDeltaX -= keyRot;
    if (this.keys.has('ArrowRight') || this.keys.has('KeyD')) this.rotDeltaX += keyRot;
    if (this.keys.has('ArrowUp') || this.keys.has('KeyW')) this.rotDeltaY -= keyRot;
    if (this.keys.has('ArrowDown') || this.keys.has('KeyS')) this.rotDeltaY += keyRot;

    // Smooth rotational inertia
    if (this.rotPointerId !== null || this.rotDeltaX !== 0 || this.rotDeltaY !== 0) {
      const targetVx = this.rotDeltaX / Math.max(h, 0.004);
      const targetVy = this.rotDeltaY / Math.max(h, 0.004);
      const blend = 1 - Math.exp(-24 * h);
      this.rotVelX += (targetVx - this.rotVelX) * blend;
      this.rotVelY += (targetVy - this.rotVelY) * blend;
      this.rotDeltaX = 0;
      this.rotDeltaY = 0;
    } else {
      const decay = Math.exp(-6.5 * h);
      this.rotVelX *= decay;
      this.rotVelY *= decay;
      if (Math.abs(this.rotVelX) < 0.002) this.rotVelX = 0;
      if (Math.abs(this.rotVelY) < 0.002) this.rotVelY = 0;
    }

    // Support steady-hold "lathe engage" after 240ms when hovering safely over hair!
    if (this.razorTouching && !this.razorEngaged && safeForAutoEngage) {
      if (performance.now() - this.razorDownTime > 240) {
        this.razorEngaged = true;
      }
    }

    const engaged = this.razorEngaged || this.spaceHeld;
    const hovering = this.razorTouching || this.spaceHeld;

    if (this.razorPad) {
      this.razorPad.classList.toggle('is-engaged', engaged);
    }

    const out = {
      rotStepX: this.rotVelX * h,
      rotStepY: this.rotVelY * h,
      rotVelX: this.rotVelX,
      rotVelY: this.rotVelY,
      razorHovering: hovering,
      razorEngaged: engaged,
      razorNdcX: this.razorNdcX,
      razorNdcY: this.razorNdcY,
      razorMoveMag: Math.hypot(this.razorScreenVelX, this.razorScreenVelY),
    };

    this.razorScreenVelX = 0;
    this.razorScreenVelY = 0;
    return out;
  }
}
