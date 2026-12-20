// CLOSE SHAVE — Core game loop, swept-capsule shaving mechanics, foam/water lubrication,
// grain/burn/nick simulation, stray-hair rotation compass, scoring, and HUD controller.

import {
  clamp,
  quatConjugate,
  quatFromAxisAngle,
  quatMul,
  quatNormalize,
  quatRotateVec,
  v3Cross,
  v3Dot,
  v3Norm,
} from './math.js';
import { LEVELS } from './levels.js';
import { buildSculptureData } from './mesher.js';
import { SoftBodyPhysics } from './physics.js';
import { TactileAudio } from './audio.js';
import { StudioRenderer } from './renderer.js';
import { DualControls } from './controls.js';

const STORAGE_KEY = 'close_shave_progress_v2';

// 3 interchangeable razor cartridge widths: Detail (S), Classic (M), Wide Sweep (L)
const RAZOR_SIZES = [
  { key: 'S', label: 'DETAIL BLADE', bladeWidth: 0.135, headScaleX: 0.56, reticleRadius: 0.14, nickSpan: 0.038, dragMult: 0.72 },
  { key: 'M', label: 'CLASSIC BLADE', bladeWidth: 0.255, headScaleX: 1.00, reticleRadius: 0.24, nickSpan: 0.080, dragMult: 1.00 },
  { key: 'L', label: 'WIDE SWEEP', bladeWidth: 0.395, headScaleX: 1.48, reticleRadius: 0.35, nickSpan: 0.165, dragMult: 1.24 },
];

class CloseShaveGame {
  constructor() {
    this.dom = {
      canvas: document.getElementById('gl-canvas'),
      rotatePad: document.getElementById('rotate-pad'),
      rotatePuck: document.getElementById('rotate-puck'),
      razorPad: document.getElementById('razor-pad'),
      razorPuck: document.getElementById('razor-puck'),
      foamBtn: document.getElementById('foam-btn'),
      foamFill: document.getElementById('foam-fill'),
      rinseBtn: document.getElementById('rinse-btn'),
      clogFill: document.getElementById('clog-fill'),
      widthBtns: Array.from(document.querySelectorAll('.width-btn')),
      scoreVal: document.getElementById('score-val'),
      comboBadge: document.getElementById('combo-badge'),
      progressFill: document.getElementById('progress-fill'),
      progressPct: document.getElementById('progress-pct'),
      levelName: document.getElementById('level-name'),
      levelTag: document.getElementById('level-tag'),
      hintPill: document.getElementById('hint-pill'),
      toastLayer: document.getElementById('toast-layer'),
      muteBtn: document.getElementById('mute-btn'),
      levelsBtn: document.getElementById('levels-btn'),
      restartBtn: document.getElementById('restart-btn'),
      levelDrawer: document.getElementById('level-drawer'),
      levelGrid: document.getElementById('level-grid'),
      drawerClose: document.getElementById('drawer-close'),
      introOverlay: document.getElementById('intro-overlay'),
      startBtn: document.getElementById('start-btn'),
      resultOverlay: document.getElementById('result-overlay'),
      resultTitle: document.getElementById('result-title'),
      resultStars: document.getElementById('result-stars'),
      resultScore: document.getElementById('result-score'),
      resultClean: document.getElementById('result-clean'),
      resultNicks: document.getElementById('result-nicks'),
      resultBurn: document.getElementById('result-burn'),
      resultReplay: document.getElementById('result-replay'),
      resultNext: document.getElementById('result-next'),
    };

    this.renderer = new StudioRenderer(this.dom.canvas);
    this.physics = new SoftBodyPhysics();
    this.audio = new TactileAudio();
    this.controls = new DualControls({
      canvas: this.dom.canvas,
      rotatePad: this.dom.rotatePad,
      rotatePuck: this.dom.rotatePuck,
      razorPad: this.dom.razorPad,
      razorPuck: this.dom.razorPuck,
      foamBtn: this.dom.foamBtn,
      rinseBtn: this.dom.rinseBtn,
      widthBtns: this.dom.widthBtns,
      onUnlockAudio: () => this.audio.unlock(),
      onFoam: () => this.applyFoam(),
      onRinse: () => this.rinseRazor(),
      onWidthChange: (arg) => this.setRazorWidth(arg),
    });

    this.progress = this._loadProgress();
    this.levelIndex = 0;
    this.level = LEVELS[0];
    this.mesh = null;

    this.blobQuat = [0, 0, 0, 1];
    this.prevRotVelX = 0;
    this.prevRotVelY = 0;

    // Gameplay metrics
    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.trimmedSum = 0; // continuous sum of (1 - hairRem) across all hairs!
    this.shavedHairs = 0;
    this.totalHairs = 1;
    this.nickCount = 0;
    this.burnEvents = 0;
    this.burnAccum = 0;
    this.frontFoamLevel = 0;
    this.levelCompleted = false;
    this.completeTimer = 0;
    this.gameStarted = false;

    // Live 3D Razor state
    this.razorSizeIdx = 1; // Default: M (Classic)
    this.razor = {
      visible: false,
      worldPos: [1.45, -0.05, 1.55],
      normal: [0, 0, 1],
      up: [0, -1, 0],
      right: [-1, 0, 0],
      opacity: 0.0,
      clog: 0,
      engagedBlend: 0,
      reticleRestPos: [0, 0, 1],
      reticleVis: 0,
      reticleRadius: RAZOR_SIZES[1].reticleRadius,
      headScaleX: RAZOR_SIZES[1].headScaleX,
      dangerBlend: 0,
      grainAlignment: 1,
      flickAnim: 0,
    };

    this.wasEngagedOnSkin = false;
    this.prevHitRestPos = null;
    this.prevBladeDirLocal = [0, -1, 0];
    this.lastNickTime = -10;
    this.lastBurnPenaltyTime = -10;
    this.lastToastTime = -10;
    this.lastCompassCheck = 0;
    this.skinDirty = false;
    this.hairDirty = false;

    this.tissues = [];
    this.particles = [];

    this.time = 0;
    this.lastFrameTime = performance.now();

    this._bindUI();
    this.setRazorWidth(1, true);
    this.loadLevel(0, false);
    this._renderLevelDrawer();

    window.addEventListener('resize', () => this.renderer.resize());
    requestAnimationFrame((t) => this._loop(t));
  }

  _loadProgress() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return { bestScores: {}, bestStars: {} };
  }

  _saveProgress() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.progress));
    } catch (_) {}
  }

  _bindUI() {
    this.dom.startBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.gameStarted = true;
      this.dom.introOverlay.classList.add('is-hidden');
    });

    this.dom.muteBtn.addEventListener('click', () => {
      this.audio.unlock();
      const next = !this.audio.muted;
      this.audio.setMuted(next);
      this.dom.muteBtn.setAttribute('aria-pressed', String(next));
      this.dom.muteBtn.textContent = next ? '🔇' : '🔊';
    });

    this.dom.levelsBtn.addEventListener('click', () => {
      this.audio.unlock();
      this._renderLevelDrawer();
      this.dom.levelDrawer.classList.remove('is-hidden');
    });

    this.dom.drawerClose.addEventListener('click', () => {
      this.dom.levelDrawer.classList.add('is-hidden');
    });

    this.dom.levelDrawer.addEventListener('click', (e) => {
      if (e.target === this.dom.levelDrawer) {
        this.dom.levelDrawer.classList.add('is-hidden');
      }
    });

    this.dom.restartBtn.addEventListener('click', () => {
      this.audio.unlock();
      this.loadLevel(this.levelIndex, true);
    });

    this.dom.resultReplay.addEventListener('click', () => {
      this.audio.unlock();
      this.dom.resultOverlay.classList.add('is-hidden');
      this.loadLevel(this.levelIndex, true);
    });

    this.dom.resultNext.addEventListener('click', () => {
      this.audio.unlock();
      this.dom.resultOverlay.classList.add('is-hidden');
      const nextIdx = (this.levelIndex + 1) % LEVELS.length;
      this.loadLevel(nextIdx, true);
    });
  }

  _renderLevelDrawer() {
    this.dom.levelGrid.innerHTML = '';
    LEVELS.forEach((lvl, idx) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'level-card' + (idx === this.levelIndex ? ' is-current' : '');
      const stars = this.progress.bestStars[lvl.id] || 0;
      const best = this.progress.bestScores[lvl.id] || 0;
      const starStr = '★'.repeat(stars) + '☆'.repeat(3 - stars);
      const swSkin = `rgb(${Math.round(lvl.palette.base[0]*255)},${Math.round(lvl.palette.base[1]*255)},${Math.round(lvl.palette.base[2]*255)})`;
      const swHair = `rgb(${Math.round(lvl.palette.hairTip[0]*255)},${Math.round(lvl.palette.hairTip[1]*255)},${Math.round(lvl.palette.hairTip[2]*255)})`;
      card.innerHTML = `
        <div class="level-card-top">
          <span class="level-num">0${lvl.id}</span>
          <span class="level-swatches">
            <i style="background:${swSkin}"></i>
            <i style="background:${swHair}"></i>
          </span>
          <span class="level-stars">${starStr}</span>
        </div>
        <div class="level-card-name">${lvl.name}</div>
        <div class="level-card-tag">${lvl.tag}</div>
        ${best > 0 ? `<div class="level-card-best">Best ${best.toLocaleString()}</div>` : ''}
      `;
      card.addEventListener('click', () => {
        this.dom.levelDrawer.classList.add('is-hidden');
        this.dom.introOverlay.classList.add('is-hidden');
        this.gameStarted = true;
        this.loadLevel(idx, true);
      });
      this.dom.levelGrid.appendChild(card);
    });
  }

  loadLevel(index, dismissIntro = true) {
    this.levelIndex = clamp(index, 0, LEVELS.length - 1);
    this.level = LEVELS[this.levelIndex];
    if (dismissIntro) {
      this.gameStarted = true;
      this.dom.introOverlay.classList.add('is-hidden');
    }
    this.dom.resultOverlay.classList.add('is-hidden');

    this.mesh = buildSculptureData(this.level);
    this.renderer.uploadSculpture(this.mesh);
    this.physics.configure(this.level.physics);

    this.blobQuat = quatNormalize([...this.level.initialRot]);
    this.prevRotVelX = 0;
    this.prevRotVelY = 0;

    this.score = 0;
    this.combo = 1;
    this.comboTimer = 0;
    this.trimmedSum = 0;
    this.shavedHairs = 0;
    this.totalHairs = Math.max(1, this.mesh.hairCount);
    this.nickCount = 0;
    this.burnEvents = 0;
    this.burnAccum = 0;
    this.frontFoamLevel = 0;
    this.levelCompleted = false;
    this.completeTimer = 0;

    this.razor.clog = 0;
    this.razor.flickAnim = 0;
    this.razor.engagedBlend = 0;
    this.razor.reticleVis = 0;
    this.wasEngagedOnSkin = false;
    this.prevHitRestPos = null;
    this.tissues = [];
    this.particles = [];

    this.dom.levelName.textContent = `0${this.level.id} · ${this.level.name}`;
    this.dom.levelTag.textContent = this.level.tag;
    this._showHint(this.level.hint, 6500);
    this._syncHud();
  }

  setRazorWidth(arg, silent = false) {
    let idx = this.razorSizeIdx;
    if (arg === 'prev') idx = Math.max(0, idx - 1);
    else if (arg === 'next') idx = Math.min(RAZOR_SIZES.length - 1, idx + 1);
    else idx = clamp(Number(arg), 0, RAZOR_SIZES.length - 1);

    if (!silent && idx === this.razorSizeIdx) return;
    this.razorSizeIdx = idx;
    this.dom.widthBtns.forEach((btn, i) => {
      const active = i === idx;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    if (!silent) {
      this.audio.playBladeSwitch(idx);
      this._vibrate(8);
      this._toast(RAZOR_SIZES[idx].label, 'good', true);
    }
  }

  _showHint(text, autoHideMs = 0) {
    this.dom.hintPill.textContent = text;
    this.dom.hintPill.classList.remove('is-faded');
    clearTimeout(this._hintTimer);
    if (autoHideMs > 0) {
      this._hintTimer = setTimeout(() => {
        this.dom.hintPill.classList.add('is-faded');
      }, autoHideMs);
    }
  }

  // Spray creamy whipped shaving foam + hydrating water onto the front-facing sculpture surface!
  applyFoam() {
    if (!this.mesh || this.levelCompleted) return;
    const invQ = quatConjugate(this.blobQuat);
    const camLocal = quatRotateVec(invQ, [0, 0, 1]);
    const normals = this.mesh.normals;
    const sState = this.mesh.skinState;
    const sensMask = this.mesh.sensMask;

    for (let v = 0; v < this.mesh.vertCount; v++) {
      const nx = normals[v * 3 + 0];
      const ny = normals[v * 3 + 1];
      const nz = normals[v * 3 + 2];
      const facing = nx * camLocal[0] + ny * camLocal[1] + nz * camLocal[2];
      if (facing > 0.02) {
        const coat = clamp((facing - 0.02) * 1.45, 0, 1);
        const sens = sensMask[v * 2 + 0];
        // Leave sensitive domes slightly clearer so players can always see obstacles cleanly
        const domeThin = sens > 0.45 ? 0.48 : 1.0;
        const o = v * 4;
        sState[o + 2] = Math.min(1.0, sState[o + 2] + coat * 0.92 * domeThin);
        sState[o + 3] = Math.min(1.0, sState[o + 3] + coat * 0.95);
        // Soothing foam also slightly cools minor fresh redness
        sState[o + 1] = Math.max(0.0, sState[o + 1] - coat * 0.08);
      }
    }
    this.skinDirty = true;
    this.frontFoamLevel = 1.0;
    this.audio.playFoamSpray();
    this._vibrate(12);

    // Gentle satisfying splash-wobble from the lather mist
    const localSplash = quatRotateVec(invQ, [0, 0, -0.35]);
    this.physics.swayVel[0] += localSplash[0] * this.physics.jiggleScale;
    this.physics.swayVel[1] += localSplash[1] * this.physics.jiggleScale;
    this.physics.swayVel[2] += localSplash[2] * this.physics.jiggleScale;

    // Fluffy white foam puffs & water sparkle mist over the front of the sculpture
    for (let i = 0; i < 34; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.sqrt(Math.random()) * 0.95;
      const isWater = i % 3 === 0;
      this._spawnParticle({
        x: Math.cos(ang) * rad,
        y: Math.sin(ang) * rad,
        z: 1.05 + Math.random() * 0.45,
        vx: Math.cos(ang) * (0.45 + Math.random() * 0.5),
        vy: Math.sin(ang) * 0.35 + 0.3,
        vz: 0.25 + Math.random() * 0.45,
        len: isWater ? 0.032 : 0.055 + Math.random() * 0.04,
        width: isWater ? 0.015 : 0.030 + Math.random() * 0.018,
        color: isWater ? [0.85, 0.96, 1.0] : [0.99, 0.99, 1.0],
        gravity: isWater ? 2.4 : 0.65,
        maxLife: 0.5 + Math.random() * 0.45,
      });
    }

    this._toast('LATHERED UP! · SILKY GLIDE', 'good');
    this._syncHud();
  }

  // Flick hair clog off the blades AND mist refreshing water across the sculpture!
  rinseRazor() {
    if (!this.mesh) return;
    const hadClog = this.razor.clog;
    this.razor.clog = 0;
    this.razor.flickAnim = 1.0;
    this.audio.playFlickRinse();
    this._vibrate(14);

    // Hydrate facing skin with crisp glistening water mist!
    const invQ = quatConjugate(this.blobQuat);
    const camLocal = quatRotateVec(invQ, [0, 0, 1]);
    const normals = this.mesh.normals;
    const sState = this.mesh.skinState;
    for (let v = 0; v < this.mesh.vertCount; v++) {
      const facing =
        normals[v * 3] * camLocal[0] +
        normals[v * 3 + 1] * camLocal[1] +
        normals[v * 3 + 2] * camLocal[2];
      if (facing > 0.05) {
        sState[v * 4 + 3] = Math.min(1.0, sState[v * 4 + 3] + facing * 0.85);
      }
    }
    this.skinDirty = true;

    // Launch rinsed hair clump off razor + sparkling water droplets!
    const [rx, ry, rz] = this.razor.visible ? this.razor.worldPos : [0.4, 0.1, 1.3];
    const [nx, ny, nz] = this.razor.visible ? this.razor.normal : [0, 0, 1];
    const hairBurst = Math.round(hadClog * 26);
    for (let i = 0; i < hairBurst; i++) {
      this._spawnParticle({
        x: rx + (Math.random() - 0.5) * 0.24,
        y: ry + (Math.random() - 0.5) * 0.08,
        z: rz + 0.03,
        vx: nx * (0.8 + Math.random() * 0.9) + (Math.random() - 0.5) * 1.4,
        vy: ny * 0.7 + 0.6 + Math.random() * 0.9,
        vz: nz * 0.6 + (Math.random() - 0.5) * 0.8,
        len: 0.075 + Math.random() * 0.055,
        width: 0.006,
        color: this.level.palette.hairRoot,
        gravity: 3.1,
        maxLife: 0.65 + Math.random() * 0.45,
      });
    }
    for (let i = 0; i < 18; i++) {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.random() * 0.85;
      this._spawnParticle({
        x: Math.cos(ang) * rad,
        y: Math.sin(ang) * rad,
        z: 1.15 + Math.random() * 0.3,
        vx: Math.cos(ang) * 0.5,
        vy: Math.sin(ang) * 0.35 + 0.45,
        vz: 0.3,
        len: 0.03,
        width: 0.015,
        color: [0.80, 0.95, 1.0],
        gravity: 2.6,
        maxLife: 0.45 + Math.random() * 0.35,
      });
    }

    this._toast(hadClog > 0.28 ? 'RINSED & HYDRATED!' : 'WATER MIST!', 'good');
    this._syncHud();
  }

  _vibrate(ms) {
    try {
      if (navigator.vibrate) navigator.vibrate(ms);
    } catch (_) {}
  }

  _toast(text, kind = 'good', force = false) {
    if (!force && this.time - this.lastToastTime < 0.42) return;
    this.lastToastTime = this.time;
    const el = document.createElement('div');
    el.className = `float-toast is-${kind}`;
    el.textContent = text;
    this.dom.toastLayer.appendChild(el);
    setTimeout(() => el.remove(), 1150);
  }

  _spawnParticle({ x, y, z, vx, vy, vz, len, width = 0.0055, color, gravity = 3.2, maxLife = 0.9 }) {
    if (this.particles.length >= this.renderer.maxParticles) {
      this.particles.shift();
    }
    const dir = v3Norm(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5);
    const c = color || this.level.palette.hairTip;
    this.particles.push({
      x, y, z,
      vx, vy, vz,
      ax: dir[0] * len,
      ay: dir[1] * len,
      az: dir[2] * len,
      r: c[0], g: c[1], b: c[2],
      width,
      gravity,
      spinX: (Math.random() - 0.5) * 11,
      life: 0,
      maxLife,
      alpha: 0.94,
    });
  }

  _getGoalProgress() {
    const rawCoverage = this.trimmedSum / this.totalHairs;
    return clamp(rawCoverage / this.level.targetCoverage, 0, 1);
  }

  _syncHud() {
    const goalPct = Math.min(100, Math.round(this._getGoalProgress() * 100));
    this.dom.scoreVal.textContent = Math.max(0, Math.round(this.score)).toLocaleString();
    this.dom.progressPct.textContent = `${goalPct}%`;
    this.dom.progressFill.style.width = `${goalPct}%`;

    if (this.combo > 1) {
      this.dom.comboBadge.textContent = `×${this.combo}`;
      this.dom.comboBadge.classList.add('is-visible');
    } else {
      this.dom.comboBadge.classList.remove('is-visible');
    }

    const clogPct = Math.round(clamp(this.razor.clog, 0, 1) * 100);
    this.dom.clogFill.style.height = `${clogPct}%`;
    this.dom.rinseBtn.classList.toggle('is-clogged', this.razor.clog > 0.72);

    if (this.dom.foamFill) {
      const fPct = Math.round(clamp(this.frontFoamLevel, 0, 1) * 100);
      this.dom.foamFill.style.height = `${fPct}%`;
    }
  }

  _loop(now) {
    const dt = clamp((now - this.lastFrameTime) * 0.001, 0.001, 0.035);
    this.lastFrameTime = now;
    this.time += dt;

    this._update(dt);
    this._draw();

    requestAnimationFrame((t) => this._loop(t));
  }

  _update(dt) {
    if (!this.gameStarted) {
      const qIdle = quatFromAxisAngle(0, 1, 0, dt * 0.28);
      this.blobQuat = quatNormalize(quatMul(qIdle, this.blobQuat));
      this.physics.step(dt);
      this._positionParkedRazor(dt);
      return;
    }

    const ray = this.renderer.screenToRay(this.controls.razorNdcX, this.controls.razorNdcY);
    const hoverHit = this.physics.raycastDeformed(this.level, this.blobQuat, ray.origin, ray.dir);
    const hoverSens = hoverHit
      ? this.level.sensitivity(hoverHit.restPos[0], hoverHit.restPos[1], hoverHit.restPos[2])
      : 1.0;

    const input = this.controls.sample(dt, hoverHit !== null && hoverSens < 0.35);

    // 1. Trackball rotation + soft-body inertial recoil
    const dYaw = input.rotStepX;
    const dPitch = input.rotStepY;
    if (Math.abs(dYaw) > 1e-6 || Math.abs(dPitch) > 1e-6) {
      const qYaw = quatFromAxisAngle(0, 1, 0, dYaw);
      const qPitch = quatFromAxisAngle(1, 0, 0, dPitch);
      this.blobQuat = quatNormalize(quatMul(qYaw, quatMul(qPitch, this.blobQuat)));
    }

    const accX = clamp((input.rotVelY - this.prevRotVelY) / Math.max(dt, 0.01), -45, 45);
    const accY = clamp((input.rotVelX - this.prevRotVelX) / Math.max(dt, 0.01), -45, 45);
    this.prevRotVelX = input.rotVelX;
    this.prevRotVelY = input.rotVelY;

    if (Math.hypot(accX, accY) > 0.4) {
      const invQ = quatConjugate(this.blobQuat);
      const localAcc = quatRotateVec(invQ, [accX * 0.075, accY * 0.075, 0]);
      this.physics.addSpinImpulse(localAcc);
      if (this.physics.energy > 0.55) {
        this.audio.playSquish(this.physics.energy);
      }
    }

    // 2. Step soft-body jiggle physics
    this.physics.step(dt);

    // 3. Re-cast razor ray onto live wobbling sculpture
    const activeRay = this.renderer.screenToRay(input.razorNdcX, input.razorNdcY);
    const hit = this.physics.raycastDeformed(this.level, this.blobQuat, activeRay.origin, activeRay.dir);

    this._updateRazorAndShave(dt, input, activeRay, hit);

    // 4. Gentle foam drying & water evaporation + combo timer
    this._decayLubrication(dt);
    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0 && this.combo > 1) {
        this.combo = 1;
        this._syncHud();
      }
    }

    // 5. Update particles
    this._updateParticles(dt);

    // 6. Periodically guide the player toward remaining unshaved patches once >= 68% done!
    if (!this.levelCompleted && this.time - this.lastCompassCheck > 0.9) {
      this.lastCompassCheck = this.time;
      this._updateStrayCompass();
    }

    // 7. Upload dynamic GPU state buffers
    if (this.skinDirty || this.hairDirty) {
      this.renderer.updateDynamicState(
        this.skinDirty ? this.mesh.skinState : null,
        this.hairDirty ? this.mesh.hairState : null
      );
      this.skinDirty = false;
      this.hairDirty = false;
    }

    // 8. Check level completion (winnable & cleanly synced with 100% progress bar!)
    if (!this.levelCompleted) {
      if (this._getGoalProgress() >= 0.999) {
        this.levelCompleted = true;
        this.completeTimer = 0;
        // Cleanly clear any last tiny stragglers for a dazzling gallery victory finish
        for (let i = 0; i < this.mesh.hairCount; i++) {
          this.mesh.hairState[i * 2] = 0;
        }
        this.renderer.updateDynamicState(null, this.mesh.hairState);
        this.trimmedSum = this.totalHairs;
        this._syncHud();
        this.audio.playLevelClear();
        this._vibrate([25, 45, 40]);
        this._toast('SILKY SMOOTH!', 'clear', true);
      }
    } else {
      this.completeTimer += dt;
      const qSpin = quatFromAxisAngle(0, 1, 0, dt * 0.65);
      this.blobQuat = quatNormalize(quatMul(qSpin, this.blobQuat));
      if (this.completeTimer >= 1.1 && this.dom.resultOverlay.classList.contains('is-hidden')) {
        this._showResults();
      }
    }
  }

  _updateStrayCompass() {
    const goalP = this._getGoalProgress();
    if (goalP < 0.68 || !this.mesh) return;

    const hRoots = this.mesh.hairRoots;
    const hState = this.mesh.hairState;
    let cx = 0, cy = 0, cz = 0;
    let remCount = 0;
    let frontCount = 0;

    for (let i = 0; i < this.mesh.hairCount; i++) {
      if (hState[i * 2] < 0.05) continue;
      const wp = quatRotateVec(this.blobQuat, [hRoots[i * 3], hRoots[i * 3 + 1], hRoots[i * 3 + 2]]);
      cx += wp[0];
      cy += wp[1];
      cz += wp[2];
      remCount++;
      if (wp[2] > 0.25) frontCount++;
    }
    if (remCount === 0) return;

    // If plenty of hair is still facing the user, show subtle sparkle hint; otherwise tell which way to rotate!
    if (frontCount / remCount > 0.35) {
      this._showHint('Almost done — shave the sparkling golden strands!', 0);
      return;
    }

    cx /= remCount;
    cy /= remCount;
    cz /= remCount;
    let dirHint = 'Rotate around to find remaining hair on the back!';
    if (Math.abs(cx) > Math.abs(cy) && Math.abs(cx) > 0.2) {
      dirHint = cx > 0 ? 'Rotate right-to-left — more hair on the right side!' : 'Rotate left-to-right — more hair on the left side!';
    } else if (Math.abs(cy) > 0.2) {
      dirHint = cy > 0 ? 'Tilt downward — remaining hair near the top!' : 'Tilt upward — remaining hair underneath!';
    }
    this._showHint(dirHint, 0);
  }

  _positionParkedRazor(dt) {
    const aspect = this.renderer.width / Math.max(this.renderer.height, 1);
    const isPortrait = aspect < 0.85;
    const tPos = isPortrait ? [1.25, -0.75, 1.85] : [1.45, -0.05, 1.55];
    const targetOp = isPortrait ? 0.0 : 0.88;
    const lerp = 1 - Math.exp(-8 * dt);
    for (let i = 0; i < 3; i++) {
      this.razor.worldPos[i] += (tPos[i] - this.razor.worldPos[i]) * lerp;
    }
    this.razor.normal = v3Norm(-0.34, 0.18, 0.92);
    this.razor.up = v3Norm(0.28, -0.93, 0.22);
    this.razor.right = v3Norm(...v3Cross(this.razor.up, this.razor.normal));
    this.razor.up = v3Norm(...v3Cross(this.razor.normal, this.razor.right));
    this.razor.opacity += (targetOp - this.razor.opacity) * lerp;
    this.razor.visible = this.razor.opacity > 0.02;
    this.razor.reticleVis *= Math.exp(-12 * dt);
    this.razor.engagedBlend *= Math.exp(-14 * dt);
  }

  _updateRazorAndShave(dt, input, ray, hit) {
    if (this.razor.flickAnim > 0) {
      this.razor.flickAnim = Math.max(0, this.razor.flickAnim - dt * 3.8);
    }

    // Smoothly morph 3D razor cartridge head & reticle ring to selected S / M / L size
    const sizeCfg = RAZOR_SIZES[this.razorSizeIdx];
    const morphLerp = 1 - Math.exp(-18 * dt);
    this.razor.headScaleX += (sizeCfg.headScaleX - this.razor.headScaleX) * morphLerp;
    this.razor.reticleRadius += (sizeCfg.reticleRadius - this.razor.reticleRadius) * morphLerp;

    if (!input.razorHovering || this.levelCompleted) {
      this.wasEngagedOnSkin = false;
      this.prevHitRestPos = null;
      this.physics.clearBladePoke();
      this._positionParkedRazor(dt);
      return;
    }

    const lerpFast = 1 - Math.exp(-26 * dt);
    const engagedTarget = input.razorEngaged && hit !== null ? 1.0 : 0.0;
    this.razor.engagedBlend += (engagedTarget - this.razor.engagedBlend) * (1 - Math.exp(-22 * dt));
    this.razor.visible = true;
    this.razor.opacity += (0.98 - this.razor.opacity) * lerpFast;

    if (!hit) {
      const airDist = 2.65;
      const airPos = [
        ray.origin[0] + ray.dir[0] * airDist,
        ray.origin[1] + ray.dir[1] * airDist,
        ray.origin[2] + ray.dir[2] * airDist,
      ];
      for (let i = 0; i < 3; i++) {
        this.razor.worldPos[i] += (airPos[i] - this.razor.worldPos[i]) * lerpFast;
      }
      this.razor.reticleVis *= Math.exp(-14 * dt);
      this.wasEngagedOnSkin = false;
      this.prevHitRestPos = null;
      this.physics.clearBladePoke();
      return;
    }

    const lift = 0.008 + (1 - this.razor.engagedBlend) * 0.135;
    const flickWiggle = Math.sin(this.razor.flickAnim * Math.PI * 4) * 0.18 * this.razor.flickAnim;
    const targetPos = [
      hit.worldPos[0] + hit.worldNormal[0] * (lift + Math.abs(flickWiggle) * 0.35),
      hit.worldPos[1] + hit.worldNormal[1] * (lift + Math.abs(flickWiggle) * 0.35),
      hit.worldPos[2] + hit.worldNormal[2] * (lift + Math.abs(flickWiggle) * 0.35),
    ];
    for (let i = 0; i < 3; i++) {
      this.razor.worldPos[i] += (targetPos[i] - this.razor.worldPos[i]) * lerpFast;
    }

    this.razor.reticleRestPos = hit.restPos;
    this.razor.reticleVis += (1.0 - this.razor.reticleVis) * lerpFast;
    const sens = this.level.sensitivity(hit.restPos[0], hit.restPos[1], hit.restPos[2]);
    const dangerTarget = clamp((sens - 0.30) / 0.35, 0, 1);
    this.razor.dangerBlend += (dangerTarget - this.razor.dangerBlend) * lerpFast;

    const invQ = quatConjugate(this.blobQuat);
    let stepDist = 0;
    let strokeDirLocal = this.prevBladeDirLocal;
    let lateralSlip = 0;

    if (input.razorEngaged && this.wasEngagedOnSkin && this.prevHitRestPos) {
      const dx = hit.restPos[0] - this.prevHitRestPos[0];
      const dy = hit.restPos[1] - this.prevHitRestPos[1];
      const dz = hit.restPos[2] - this.prevHitRestPos[2];
      const dn = dx * hit.restNormal[0] + dy * hit.restNormal[1] + dz * hit.restNormal[2];
      const tx = dx - dn * hit.restNormal[0];
      const ty = dy - dn * hit.restNormal[1];
      const tz = dz - dn * hit.restNormal[2];
      stepDist = Math.hypot(tx, ty, tz);

      if (stepDist > 0.0035) {
        strokeDirLocal = [tx / stepDist, ty / stepDist, tz / stepDist];
        const align = v3Dot(strokeDirLocal, this.prevBladeDirLocal);
        lateralSlip = Math.sqrt(Math.max(0, 1 - align * align));
        const steer = 1 - Math.exp(-12 * dt);
        const bx = this.prevBladeDirLocal[0] + (strokeDirLocal[0] - this.prevBladeDirLocal[0]) * steer;
        const by = this.prevBladeDirLocal[1] + (strokeDirLocal[1] - this.prevBladeDirLocal[1]) * steer;
        const bz = this.prevBladeDirLocal[2] + (strokeDirLocal[2] - this.prevBladeDirLocal[2]) * steer;
        this.prevBladeDirLocal = v3Norm(bx, by, bz);
      }
    } else {
      const g = this.level.grain(
        hit.restPos[0], hit.restPos[1], hit.restPos[2],
        hit.restNormal[0], hit.restNormal[1], hit.restNormal[2]
      );
      this.prevBladeDirLocal = g;
    }

    const worldPull = v3Norm(...quatRotateVec(this.blobQuat, this.prevBladeDirLocal));
    const nSmooth = v3Norm(
      this.razor.normal[0] + (hit.worldNormal[0] - this.razor.normal[0]) * lerpFast,
      this.razor.normal[1] + (hit.worldNormal[1] - this.razor.normal[1]) * lerpFast,
      this.razor.normal[2] + (hit.worldNormal[2] - this.razor.normal[2]) * lerpFast
    );
    const pdn = v3Dot(worldPull, nSmooth);
    let up = v3Norm(
      worldPull[0] - pdn * nSmooth[0],
      worldPull[1] - pdn * nSmooth[1],
      worldPull[2] - pdn * nSmooth[2]
    );
    let right = v3Norm(...v3Cross(up, nSmooth));
    up = v3Norm(...v3Cross(nSmooth, right));

    if (Math.abs(flickWiggle) > 0.001) {
      const cf = Math.cos(flickWiggle * 2.5);
      const sf = Math.sin(flickWiggle * 2.5);
      const nRight = [
        right[0] * cf + up[0] * sf,
        right[1] * cf + up[1] * sf,
        right[2] * cf + up[2] * sf,
      ];
      up = v3Norm(...v3Cross(nSmooth, nRight));
      right = nRight;
    }

    this.razor.normal = nSmooth;
    this.razor.up = up;
    this.razor.right = right;

    const localGrain = this.level.grain(
      hit.restPos[0], hit.restPos[1], hit.restPos[2],
      hit.restNormal[0], hit.restNormal[1], hit.restNormal[2]
    );
    const grainDot = v3Dot(strokeDirLocal, localGrain);
    this.razor.grainAlignment += (grainDot - this.razor.grainAlignment) * 0.25;

    // -----------------------------------------------------------------------
    // ACTIVE SWEPT-CAPSULE SHAVING SIMULATION
    // -----------------------------------------------------------------------
    if (input.razorEngaged) {
      const wasOn = this.wasEngagedOnSkin;
      const startPos = wasOn && this.prevHitRestPos ? this.prevHitRestPos : hit.restPos;
      this.wasEngagedOnSkin = true;
      this.prevHitRestPos = hit.restPos;

      if (stepDist < 0.0035) {
        this.physics.addBladeDrag(hit.restPos, hit.restNormal, strokeDirLocal, 0.10);
        return;
      }

      const speed = stepDist / Math.max(dt, 0.004);
      const bladeRightLocal = v3Norm(...quatRotateVec(invQ, right));
      const bladeWidth = sizeCfg.bladeWidth;
      const bladeDepth = 0.10;

      // 1. FAIR SENSITIVE DOME NICK CHECK (scales accurately with S / M / L blade width!)
      let maxSens = sens;
      const nSpan = sizeCfg.nickSpan;
      for (const sOff of [-nSpan, nSpan]) {
        const sv = this.level.sensitivity(
          hit.restPos[0] + bladeRightLocal[0] * sOff,
          hit.restPos[1] + bladeRightLocal[1] * sOff,
          hit.restPos[2] + bladeRightLocal[2] * sOff
        );
        if (sv > maxSens) maxSens = sv;
      }

      if (maxSens > 0.62 && speed > 0.16 && this.time - this.lastNickTime > 0.78) {
        this._triggerNick(hit.restPos, hit.restNormal, bladeRightLocal, 'CLIPPED A DOME! -150');
        return;
      }

      // Check tissue-paper obstacles
      for (let i = 0; i < this.tissues.length; i++) {
        const tp = this.tissues[i];
        const dTp = Math.hypot(
          hit.restPos[0] - tp.restPos[0],
          hit.restPos[1] - tp.restPos[1],
          hit.restPos[2] - tp.restPos[2]
        );
        if (dTp < 0.095 && speed > 0.28 && this.time - this.lastBurnPenaltyTime > 0.48) {
          this.lastBurnPenaltyTime = this.time;
          this.score = Math.max(0, this.score - 35);
          this.combo = 1;
          this.physics.addBladeDrag(hit.restPos, hit.restNormal, strokeDirLocal, 1.1);
          this.audio.playSnag(0.8);
          this._toast('AVOID TISSUE! -35', 'burn');
          this._syncHud();
        }
      }

      // 2. SAMPLE LOCAL FOAM & WATER LUBRICATION UNDER THE BLADE!
      const sState = this.mesh.skinState;
      const vPos = this.mesh.positions;
      const vSensMask = this.mesh.sensMask;
      let foamSum = 0, wetSum = 0, lubeSamples = 0;
      this.mesh.vertexHash.query(hit.restPos[0], hit.restPos[1], hit.restPos[2], 0.22, (vIdx) => {
        foamSum += sState[vIdx * 4 + 2];
        wetSum += sState[vIdx * 4 + 3];
        lubeSamples++;
      });
      const localFoam = lubeSamples > 0 ? foamSum / lubeSamples : 0;
      const localWet = lubeSamples > 0 ? wetSum / lubeSamples : 0;
      const lubrication = clamp(localFoam * 0.85 + localWet * 0.45, 0, 1);

      // 3. SWEPT MULTI-SUBSTEP HAIR CUTTING (ZERO TUNNELING!)
      const coarseness = this.level.hair.coarseness;
      const clogPenalty = this.razor.clog > 0.86 ? 0.50 : 1.0 - this.razor.clog * 0.24;
      const againstGrain = Math.max(0, -grainDot);
      const isSnagging = againstGrain > 0.40 && coarseness > 0.45 && lubrication < 0.45;

      // Foam/water softens coarse hair dramatically (+48% cutting power!)
      let cutBase = (1.28 / this.level.hair.passesNeeded) * clogPenalty * (1.0 + 0.48 * lubrication);
      if (againstGrain > 0.25) {
        cutBase *= clamp(1.0 - againstGrain * 0.42 * coarseness * (1.0 - 0.55 * lubrication), 0.45, 1.0);
      }

      let hairsCutNow = 0;
      let hairsTouchedNow = 0;
      const hRoots = this.mesh.hairRoots;
      const hGrains = this.mesh.hairGrains;
      const hState = this.mesh.hairState;

      const subSteps = clamp(Math.ceil(stepDist / 0.065), 1, 7);
      const visitedHairs = new Set();
      const queryR = bladeWidth + 0.05;

      for (let s = 0; s < subSteps; s++) {
        const frac = subSteps === 1 ? 1.0 : (s + 1) / subSteps;
        const cx = startPos[0] + (hit.restPos[0] - startPos[0]) * frac;
        const cy = startPos[1] + (hit.restPos[1] - startPos[1]) * frac;
        const cz = startPos[2] + (hit.restPos[2] - startPos[2]) * frac;

        this.mesh.hairHash.query(cx, cy, cz, queryR, (hIdx) => {
          if (visitedHairs.has(hIdx)) return;
          const prevRem = hState[hIdx * 2 + 0];
          if (prevRem < 0.05) return;

          const hx = hRoots[hIdx * 3 + 0] - cx;
          const hy = hRoots[hIdx * 3 + 1] - cy;
          const hz = hRoots[hIdx * 3 + 2] - cz;

          const alongEdge = Math.abs(hx * bladeRightLocal[0] + hy * bladeRightLocal[1] + hz * bladeRightLocal[2]);
          if (alongEdge > bladeWidth) return;
          const alongPull = Math.abs(hx * strokeDirLocal[0] + hy * strokeDirLocal[1] + hz * strokeDirLocal[2]);
          if (alongPull > bladeDepth) return;
          const alongNorm = Math.abs(hx * hit.restNormal[0] + hy * hit.restNormal[1] + hz * hit.restNormal[2]);
          if (alongNorm > 0.24) return;

          visitedHairs.add(hIdx);
          hairsTouchedNow++;

          const hgDot =
            strokeDirLocal[0] * hGrains[hIdx * 3 + 0] +
            strokeDirLocal[1] * hGrains[hIdx * 3 + 1] +
            strokeDirLocal[2] * hGrains[hIdx * 3 + 2];

          const strandCut = cutBase * (hgDot >= 0 ? 1.12 : 0.78);
          let nextRem = Math.max(0, prevRem - strandCut);
          // Snap tiny invisible stubble cleanly to 0 so stages are 100% cleanly winnable!
          if (nextRem < 0.26) nextRem = 0.0;

          const deltaTrim = prevRem - nextRem;
          if (deltaTrim > 0) {
            hState[hIdx * 2 + 0] = nextRem;
            hState[hIdx * 2 + 1] = clamp(hgDot >= 0 ? 0.85 : -0.95, -1, 1);
            this.trimmedSum += deltaTrim;
            this.hairDirty = true;

            if (nextRem === 0.0) {
              hairsCutNow++;
              this.shavedHairs++;
              const clogGain = this.level.hair.clogRate * (1.0 - 0.35 * lubrication);
              this.razor.clog = Math.min(1.0, this.razor.clog + clogGain);

              if (hairsCutNow <= 9 && Math.random() < 0.68) {
                const wPos = quatRotateVec(
                  this.blobQuat,
                  this.physics.deformPoint(hRoots[hIdx * 3], hRoots[hIdx * 3 + 1], hRoots[hIdx * 3 + 2])
                );
                const useTip = Math.random() < 0.65;
                this._spawnParticle({
                  x: wPos[0] + hit.worldNormal[0] * 0.03,
                  y: wPos[1] + hit.worldNormal[1] * 0.03,
                  z: wPos[2] + hit.worldNormal[2] * 0.03,
                  vx: hit.worldNormal[0] * 0.42 + (Math.random() - 0.5) * 0.82,
                  vy: hit.worldNormal[1] * 0.35 + 0.32 + Math.random() * 0.42,
                  vz: hit.worldNormal[2] * 0.42 + (Math.random() - 0.5) * 0.62,
                  len: this.level.hair.length * (0.45 + Math.random() * 0.35),
                  width: 0.0058,
                  color: useTip ? this.level.palette.hairTip : this.level.palette.hairRoot,
                  gravity: 3.1,
                  maxLife: 0.72 + Math.random() * 0.48,
                });
              }
            }
          }
        });
      }

      // 4. PHYSICS DRAG & SCORE ACCRUAL (FOAM & DETAIL BLADE CALM JIGGLE DRAG!)
      let dragStrength = (0.22 + clamp(speed * 0.18, 0, 0.65)) * sizeCfg.dragMult * (1.0 - 0.45 * lubrication);
      if (hairsTouchedNow > 0) {
        dragStrength += Math.min(hairsTouchedNow, 14) * 0.045 * (0.5 + coarseness) * (1.0 - 0.40 * lubrication);
      }
      if (isSnagging && hairsTouchedNow > 0) {
        dragStrength *= 1.48;
        this.audio.playSnag(coarseness);
      }
      if (this.razor.clog > 0.82) {
        dragStrength *= 1.32;
      }
      this.physics.addBladeDrag(hit.restPos, hit.restNormal, strokeDirLocal, dragStrength);

      if (hairsCutNow > 0) {
        const qualityMult = grainDot > 0.12 ? 1.25 : grainDot < -0.35 ? 0.78 : 1.0;
        const lubeBonus = lubrication > 0.35 ? 1.12 : 1.0;
        const ptsPerHair = (10 + coarseness * 14) * qualityMult * lubeBonus;
        this.score += hairsCutNow * ptsPerHair * (1 + (this.combo - 1) * 0.28);
        this.comboTimer = 1.75;
        if (grainDot > -0.20 && lateralSlip < 0.48 && this.razor.clog < 0.88) {
          this.combo = Math.min(5, this.combo + (hairsCutNow >= 4 ? 1 : 0));
        }
        this.audio.playHairCut(hairsCutNow, coarseness, grainDot);
        if (hairsCutNow >= 3) this._vibrate(6);
      }

      // 5. SWEPT SKIN UPDATE: WIPE CLEAN TRACKS THROUGH SHAVING FOAM + RAZOR BURN!
      let bareScrapeRatio = 0;
      let vChecked = 0;

      let burnRate = 0;
      if (lateralSlip > 0.56 && speed > 0.48 && wasOn) {
        burnRate += (lateralSlip - 0.50) * 1.35;
      }
      if (isSnagging && hairsTouchedNow > 1) {
        burnRate += againstGrain * coarseness * this.level.hair.againstGrainPenalty * 0.62;
      }
      if (this.razor.clog > 0.88 && speed > 0.38) {
        burnRate += 0.65;
      }
      // Foam & water lubrication protect skin from razor burn by up to 70%!
      burnRate *= 1.0 - 0.70 * lubrication;

      if (lateralSlip > 0.86 && speed > 2.35 && wasOn && lubrication < 0.45 && this.time - this.lastNickTime > 1.1) {
        this._triggerNick(hit.restPos, hit.restNormal, bladeRightLocal, 'SIDEWAYS NICK! -150');
        return;
      }

      const visitedVerts = new Set();
      let wipedFoamParticles = 0;

      for (let s = 0; s < subSteps; s++) {
        const frac = subSteps === 1 ? 1.0 : (s + 1) / subSteps;
        const cx = startPos[0] + (hit.restPos[0] - startPos[0]) * frac;
        const cy = startPos[1] + (hit.restPos[1] - startPos[1]) * frac;
        const cz = startPos[2] + (hit.restPos[2] - startPos[2]) * frac;

        this.mesh.vertexHash.query(cx, cy, cz, bladeWidth + 0.05, (vIdx) => {
          if (visitedVerts.has(vIdx)) return;
          const vx = vPos[vIdx * 3 + 0] - cx;
          const vy = vPos[vIdx * 3 + 1] - cy;
          const vz = vPos[vIdx * 3 + 2] - cz;
          const ae = Math.abs(vx * bladeRightLocal[0] + vy * bladeRightLocal[1] + vz * bladeRightLocal[2]);
          if (ae > bladeWidth * 1.02) return;
          const ap = Math.abs(vx * strokeDirLocal[0] + vy * strokeDirLocal[1] + vz * strokeDirLocal[2]);
          if (ap > bladeDepth * 1.15) return;
          const an = Math.abs(vx * hit.restNormal[0] + vy * hit.restNormal[1] + vz * hit.restNormal[2]);
          if (an > 0.24) return;

          visitedVerts.add(vIdx);
          vChecked++;
          const o = vIdx * 4;
          const sensV = vSensMask[vIdx * 2 + 0];
          const prevShaved = sState[o + 0];
          const prevFoam = sState[o + 2];

          if (prevShaved > 0.76 && hairsCutNow === 0 && prevFoam < 0.12 && sensV < 0.4) {
            bareScrapeRatio++;
          }

          if (sensV < 0.48) {
            const falloff = 1.0 - clamp((ae / bladeWidth) * 0.25, 0, 0.35);
            // Reveal velvety shaved skin
            sState[o + 0] = Math.min(1.0, prevShaved + (hairsCutNow > 0 ? 0.90 : 0.38) * falloff);
            // Carve crisp clean tracks straight through the creamy white shaving foam!
            if (prevFoam > 0.04) {
              sState[o + 2] = Math.max(0.0, prevFoam - 0.92 * falloff);
              // Leave glistening wet clearcoat trail where foam was wiped clean!
              sState[o + 3] = Math.max(sState[o + 3], 0.82 * falloff);
              if (wipedFoamParticles < 4 && Math.random() < 0.14) {
                wipedFoamParticles++;
                this._spawnParticle({
                  x: hit.worldPos[0] + (Math.random() - 0.5) * 0.22,
                  y: hit.worldPos[1] + (Math.random() - 0.5) * 0.10,
                  z: hit.worldPos[2] + 0.05,
                  vx: hit.worldNormal[0] * 0.3 + (Math.random() - 0.5) * 0.5,
                  vy: 0.25 + Math.random() * 0.3,
                  vz: 0.25,
                  len: 0.045,
                  width: 0.024,
                  color: [0.99, 0.99, 1.0],
                  gravity: 1.4,
                  maxLife: 0.45 + Math.random() * 0.3,
                });
              }
            } else {
              // Subtle moisture trail from razor's lubricating strip
              sState[o + 3] = Math.max(sState[o + 3], 0.45 * falloff);
            }
            this.skinDirty = true;
          }
        });
      }

      if (vChecked > 0 && hairsCutNow === 0) {
        const bareFrac = bareScrapeRatio / vChecked;
        if (bareFrac > 0.60 && speed > 0.65) {
          burnRate += (bareFrac - 0.50) * clamp(speed * 0.38, 0.2, 1.1) * (1.0 - 0.72 * lubrication);
        } else if (speed > 0.20) {
          this.audio.playSoapyGlide(speed);
        }
      }

      if (burnRate > 0.20) {
        const addBurn = clamp(burnRate * dt * 2.4, 0, 0.38);
        this.mesh.vertexHash.query(hit.restPos[0], hit.restPos[1], hit.restPos[2], bladeWidth * 0.85, (vIdx) => {
          const vx = vPos[vIdx * 3 + 0] - hit.restPos[0];
          const vy = vPos[vIdx * 3 + 1] - hit.restPos[1];
          const vz = vPos[vIdx * 3 + 2] - hit.restPos[2];
          const d = Math.hypot(vx, vy, vz);
          if (d > bladeWidth * 0.85) return;
          const w = 1.0 - d / (bladeWidth * 0.85);
          sState[vIdx * 4 + 1] = Math.min(1.0, sState[vIdx * 4 + 1] + addBurn * w);
          this.skinDirty = true;
        });

        this.burnAccum += addBurn;
        if (this.time - this.lastBurnPenaltyTime > 0.36) {
          this.lastBurnPenaltyTime = this.time;
          this.burnEvents++;
          const pen = this.razor.clog > 0.88 ? 25 : 15;
          this.score = Math.max(0, this.score - pen);
          this.combo = 1;
          this.audio.playRazorBurn();
          this._vibrate(18);
          if (this.razor.clog > 0.88) {
            this._toast(`CLOGGED BLADE! -${pen}`, 'burn');
          } else if (lateralSlip > 0.58) {
            this._toast(`SIDEWAYS SLIP! -${pen}`, 'burn');
          } else if (isSnagging) {
            this._toast(`TRY FOAM / WITH GRAIN! -${pen}`, 'burn');
          } else {
            this._toast(`DRY RAZOR BURN! -${pen}`, 'burn');
          }
        }
      }

      this._syncHud();
    } else {
      this.wasEngagedOnSkin = false;
      this.prevHitRestPos = null;
      this.physics.clearBladePoke();
    }
  }

  _triggerNick(restPos, restNorm, restTan, label) {
    this.lastNickTime = this.time;
    this.nickCount++;
    this.score = Math.max(0, this.score - 150);
    this.combo = 1;
    this.comboTimer = 0;

    this.physics.triggerFlinch(restPos, restNorm);
    this.audio.playNickAndTissue();
    this._vibrate([32, 30, 20]);

    const sState = this.mesh.skinState;
    const vPos = this.mesh.positions;
    this.mesh.vertexHash.query(restPos[0], restPos[1], restPos[2], 0.16, (vIdx) => {
      const dx = vPos[vIdx * 3 + 0] - restPos[0];
      const dy = vPos[vIdx * 3 + 1] - restPos[1];
      const dz = vPos[vIdx * 3 + 2] - restPos[2];
      const d = Math.hypot(dx, dy, dz);
      if (d < 0.14) {
        sState[vIdx * 4 + 1] = Math.min(1.0, sState[vIdx * 4 + 1] + (1 - d / 0.14) * 0.72);
        this.skinDirty = true;
      }
    });

    this.tissues.push({
      restPos: [...restPos],
      restNorm: [...restNorm],
      restTan: [...restTan],
      scale: 0.105 + Math.random() * 0.024,
      seed: Math.random() * 100,
      createdAt: this.time,
    });
    if (this.tissues.length > 18) {
      this.tissues.shift();
    }

    this._toast(label, 'nick', true);
    this._syncHud();
  }

  _decayLubrication(dt) {
    if (!this.mesh) return;
    const s = this.mesh.skinState;
    let changed = false;
    const foamDecay = dt * 0.028; // Foam stays lush for ~25-35s unless wiped by razor
    const wetDecay = dt * 0.065;  // Water sheen stays glossy for ~15s
    let foamAccum = 0;

    for (let i = 0; i < s.length; i += 4) {
      if (s[i + 2] > 0.004) {
        s[i + 2] = Math.max(0, s[i + 2] - foamDecay);
        foamAccum += s[i + 2];
        changed = true;
      }
      if (s[i + 3] > 0.004) {
        s[i + 3] = Math.max(0, s[i + 3] - wetDecay);
        changed = true;
      }
    }
    if (changed) {
      this.skinDirty = true;
      this.frontFoamLevel = clamp((foamAccum / Math.max(1, this.mesh.vertCount)) * 2.6, 0, 1);
      if (this.dom.foamFill) {
        this.dom.foamFill.style.height = `${Math.round(this.frontFoamLevel * 100)}%`;
      }
    }
  }

  _updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.vy -= p.gravity * dt;
      p.vx *= Math.exp(-1.9 * dt);
      p.vz *= Math.exp(-1.9 * dt);
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;

      const ca = Math.cos(p.spinX * dt);
      const sa = Math.sin(p.spinX * dt);
      const nay = p.ay * ca - p.az * sa;
      const naz = p.ay * sa + p.az * ca;
      p.ay = nay;
      p.az = naz;

      const t = p.life / p.maxLife;
      p.alpha = t > 0.58 ? (1 - t) / 0.42 : 0.94;
    }
  }

  _showResults() {
    const finalScore = Math.max(0, Math.round(this.score));
    const burnPct = Math.min(100, Math.round(this.burnAccum * 14));

    let stars = 1;
    if (this.nickCount <= 2 && burnPct <= 35) stars = 2;
    if (this.nickCount === 0 && burnPct <= 15) stars = 3;

    const id = this.level.id;
    this.progress.bestScores[id] = Math.max(this.progress.bestScores[id] || 0, finalScore);
    this.progress.bestStars[id] = Math.max(this.progress.bestStars[id] || 0, stars);
    this._saveProgress();

    const titles = ['Barely Decent', 'Silky Smooth', 'Gallery Perfection'];
    this.dom.resultTitle.textContent = titles[stars - 1];
    this.dom.resultStars.textContent = '★'.repeat(stars) + '☆'.repeat(3 - stars);
    this.dom.resultScore.textContent = finalScore.toLocaleString();
    this.dom.resultClean.textContent = '100%';
    this.dom.resultNicks.textContent = `${this.nickCount} ${this.nickCount === 1 ? 'tissue' : 'tissues'}`;
    this.dom.resultBurn.textContent = burnPct <= 8 ? 'None' : `${burnPct}%`;

    const isLast = this.levelIndex === LEVELS.length - 1;
    this.dom.resultNext.textContent = isLast ? 'Play From 01' : `Next: ${LEVELS[this.levelIndex + 1].name}`;
    this.dom.resultOverlay.classList.remove('is-hidden');
  }

  _draw() {
    const goalP = this._getGoalProgress();
    const highlightStrays = clamp((goalP - 0.70) / 0.16, 0, 1);

    this.renderer.render({
      level: this.level,
      physics: this.physics,
      blobQuat: this.blobQuat,
      razor: this.razor,
      tissues: this.tissues,
      particles: this.particles,
      highlightStrays,
      time: this.time,
    });
  }
}

window.addEventListener('DOMContentLoaded', () => {
  try {
    window.__closeShave = new CloseShaveGame();
  } catch (err) {
    console.error(err);
    document.body.innerHTML = `<div style="padding:2rem;font-family:system-ui;color:#4a2b2b">
      <h2>WebGL2 Unavailable</h2><p>${err.message}</p></div>`;
  }
});
