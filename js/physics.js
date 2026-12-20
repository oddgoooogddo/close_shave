// Synchronized 3D soft-body jiggle physics (matches GLSL vertex shader exactly)
// + exact sphere-tracing raycast against the live wobbling SDF.

import { clamp, quatConjugate, quatRotateVec, v3Norm } from './math.js';
import { evalNormal } from './mesher.js';

export class SoftBodyPhysics {
  constructor() {
    this.stiffness = 60;
    this.damping = 6.0;
    this.jiggleScale = 0.5;
    this.dragForce = 0.5;
    this.flinchPower = 0.7;

    // Spring-damper deformation modes in blob-local space
    this.sway = [0, 0, 0];
    this.swayVel = [0, 0, 0];

    this.twist = [0, 0, 0];
    this.twistVel = [0, 0, 0];

    this.squash = [0, 0, 0];
    this.squashVel = [0, 0, 0];

    // Local blade poke / skin drag dimple
    this.pokePos = [0, 0, 1];
    this.pokeVec = [0, 0, 0];
    this.pokeTarget = [0, 0, 0];

    // Subtle living breathing pulse
    this.time = 0;
    this.energy = 0;
  }

  configure(phys) {
    this.stiffness = phys.stiffness;
    this.damping = phys.damping;
    this.jiggleScale = phys.jiggleScale;
    this.dragForce = phys.dragForce;
    this.flinchPower = phys.flinchPower;
    this.reset();
  }

  reset() {
    this.sway = [0, 0, 0];
    this.swayVel = [0, 0, 0];
    this.twist = [0, 0, 0];
    this.twistVel = [0, 0, 0];
    this.squash = [0, 0, 0];
    this.squashVel = [0, 0, 0];
    this.pokePos = [0, 0, 1];
    this.pokeVec = [0, 0, 0];
    this.pokeTarget = [0, 0, 0];
    this.energy = 0;
  }

  // Inject inertial recoil when the user rotates the blob (angular accel in blob-local space)
  addSpinImpulse(angAccelLocal) {
    const s = this.jiggleScale;
    // Rotational lag opposes acceleration
    this.twistVel[0] -= angAccelLocal[0] * 0.24 * s;
    this.twistVel[1] -= angAccelLocal[1] * 0.24 * s;
    this.twistVel[2] -= angAccelLocal[2] * 0.24 * s;
    // Cross-coupled sway gives juicy lobar momentum
    this.swayVel[0] += angAccelLocal[1] * 0.14 * s;
    this.swayVel[1] -= angAccelLocal[0] * 0.14 * s;
    this.swayVel[2] += (angAccelLocal[0] - angAccelLocal[1]) * 0.06 * s;
  }

  // Inject blade drag force & local skin pull when shaving
  addBladeDrag(localPos, localNormal, localDragDir, strength) {
    const s = this.jiggleScale * this.dragForce;
    this.pokePos[0] = localPos[0];
    this.pokePos[1] = localPos[1];
    this.pokePos[2] = localPos[2];

    const pull = clamp(strength * 0.095 * s, 0, 0.16);
    const indent = clamp(0.022 + strength * 0.02 * s, 0, 0.065);
    this.pokeTarget[0] = localDragDir[0] * pull - localNormal[0] * indent;
    this.pokeTarget[1] = localDragDir[1] * pull - localNormal[1] * indent;
    this.pokeTarget[2] = localDragDir[2] * pull - localNormal[2] * indent;

    // Transfer drag into whole-blob sway & twist torque
    const imp = strength * 0.42 * s;
    this.swayVel[0] += localDragDir[0] * imp;
    this.swayVel[1] += localDragDir[1] * imp;
    this.swayVel[2] += localDragDir[2] * imp;

    // Torque = r x F
    const tx = localPos[1] * localDragDir[2] - localPos[2] * localDragDir[1];
    const ty = localPos[2] * localDragDir[0] - localPos[0] * localDragDir[2];
    const tz = localPos[0] * localDragDir[1] - localPos[1] * localDragDir[0];
    this.twistVel[0] += tx * imp * 1.1;
    this.twistVel[1] += ty * imp * 1.1;
    this.twistVel[2] += tz * imp * 1.1;
  }

  clearBladePoke() {
    this.pokeTarget[0] = 0;
    this.pokeTarget[1] = 0;
    this.pokeTarget[2] = 0;
  }

  // Outraged full-blob comedic flinch when nicking a sensitive dome!
  triggerFlinch(localPos, localNormal) {
    const f = this.flinchPower * (0.65 + 0.55 * this.jiggleScale);
    // Sharp volume-preserving recoil away from nicked spot
    this.swayVel[0] -= localNormal[0] * 1.65 * f;
    this.swayVel[1] -= localNormal[1] * 1.65 * f;
    this.swayVel[2] -= localNormal[2] * 1.65 * f;

    // Comedic squash-and-stretch shudder
    this.squashVel[0] += (Math.abs(localNormal[0]) > 0.5 ? -2.2 : 1.1) * f;
    this.squashVel[1] += (Math.abs(localNormal[1]) > 0.5 ? -2.2 : 1.1) * f;
    this.squashVel[2] += (Math.abs(localNormal[2]) > 0.5 ? -2.2 : 1.1) * f;

    // Quick twist recoil
    this.twistVel[0] += (Math.random() - 0.5) * 3.0 * f;
    this.twistVel[1] += (Math.random() - 0.5) * 3.0 * f;
    this.twistVel[2] += (Math.random() - 0.5) * 2.2 * f;

    // Deep momentary poke indent
    this.pokePos[0] = localPos[0];
    this.pokePos[1] = localPos[1];
    this.pokePos[2] = localPos[2];
    this.pokeVec[0] = -localNormal[0] * 0.11 * clamp(f, 0.4, 1.3);
    this.pokeVec[1] = -localNormal[1] * 0.11 * clamp(f, 0.4, 1.3);
    this.pokeVec[2] = -localNormal[2] * 0.11 * clamp(f, 0.4, 1.3);
  }

  step(dt) {
    const h = Math.min(dt, 0.033);
    this.time += h;
    const k = this.stiffness;
    const c = this.damping;

    // Substep twice for rock-solid spring stability even on high stiffness
    const sub = 2;
    const sh = h / sub;
    for (let s = 0; s < sub; s++) {
      for (let i = 0; i < 3; i++) {
        // Sway spring
        const aSway = -k * this.sway[i] - c * this.swayVel[i];
        this.swayVel[i] += aSway * sh;
        this.sway[i] = clamp(this.sway[i] + this.swayVel[i] * sh, -0.26, 0.26);

        // Twist spring (slightly stiffer so forms never invert)
        const aTwist = -k * 1.25 * this.twist[i] - c * 1.1 * this.twistVel[i];
        this.twistVel[i] += aTwist * sh;
        this.twist[i] = clamp(this.twist[i] + this.twistVel[i] * sh, -0.34, 0.34);

        // Squash spring (higher frequency jelly ripple)
        const aSq = -k * 1.65 * this.squash[i] - c * 1.05 * this.squashVel[i];
        this.squashVel[i] += aSq * sh;
        this.squash[i] = clamp(this.squash[i] + this.squashVel[i] * sh, -0.22, 0.22);
      }
      // Enforce approximate volume preservation on squash
      const meanSq = (this.squash[0] + this.squash[1] + this.squash[2]) / 3;
      this.squash[0] -= meanSq;
      this.squash[1] -= meanSq;
      this.squash[2] -= meanSq;
    }

    // Smoothly track local blade dimple
    const pokeLerp = 1 - Math.exp(-18 * h);
    for (let i = 0; i < 3; i++) {
      this.pokeVec[i] += (this.pokeTarget[i] - this.pokeVec[i]) * pokeLerp;
    }

    // Compute live kinetic wobble energy (drives squish sound + wobble meter)
    const v2 =
      this.swayVel[0] ** 2 + this.swayVel[1] ** 2 + this.swayVel[2] ** 2 +
      this.twistVel[0] ** 2 + this.twistVel[1] ** 2 + this.twistVel[2] ** 2 +
      this.squashVel[0] ** 2 + this.squashVel[1] ** 2 + this.squashVel[2] ** 2;
    const d2 =
      this.sway[0] ** 2 + this.sway[1] ** 2 + this.sway[2] ** 2 +
      this.twist[0] ** 2 + this.twist[1] ** 2 + this.twist[2] ** 2;
    this.energy = Math.sqrt(v2 * 0.25 + d2 * 6.0);
  }

  // Exact GPU-matched deformation offset at rest-space point (px, py, pz)
  getEffectiveSquash() {
    // Tiny alive idle breathing (1.1% gentle pulse)
    const breath = Math.sin(this.time * 2.15) * 0.011;
    return [
      this.squash[0] + breath,
      this.squash[1] - breath * 0.65,
      this.squash[2] + breath * 0.4,
    ];
  }

  deformOffset(px, py, pz) {
    const sq = this.getEffectiveSquash();
    const r2 = px * px + py * py + pz * pz;
    const swGain = 0.28 + 0.55 * r2;
    const twGain = 0.35 + 0.45 * Math.sqrt(r2 + 0.05);

    const cx = this.twist[1] * pz - this.twist[2] * py;
    const cy = this.twist[2] * px - this.twist[0] * pz;
    const cz = this.twist[0] * py - this.twist[1] * px;

    const dxp = px - this.pokePos[0];
    const dyp = py - this.pokePos[1];
    const dzp = pz - this.pokePos[2];
    const w = Math.exp(-(dxp * dxp + dyp * dyp + dzp * dzp) * 7.5);

    return [
      px * sq[0] + this.sway[0] * swGain + cx * twGain + this.pokeVec[0] * w,
      py * sq[1] + this.sway[1] * swGain + cy * twGain + this.pokeVec[1] * w,
      pz * sq[2] + this.sway[2] * swGain + cz * twGain + this.pokeVec[2] * w,
    ];
  }

  deformPoint(px, py, pz) {
    const off = this.deformOffset(px, py, pz);
    return [px + off[0], py + off[1], pz + off[2]];
  }

  // Invert deformPoint via 2 fixed-point steps (accurate to < 0.0005)
  undeformPoint(qx, qy, qz) {
    let rx = qx, ry = qy, rz = qz;
    for (let i = 0; i < 2; i++) {
      const off = this.deformOffset(rx, ry, rz);
      rx = qx - off[0];
      ry = qy - off[1];
      rz = qz - off[2];
    }
    return [rx, ry, rz];
  }

  // Deform a rest-space normal using local Jacobian finite differences
  deformNormal(px, py, pz, nx, ny, nz) {
    // Build orthonormal tangent pair
    const ax = Math.abs(ny) < 0.9 ? 0 : 1;
    const ay = Math.abs(ny) < 0.9 ? 1 : 0;
    const az = 0;
    let tx = ay * nz - az * ny;
    let ty = az * nx - ax * nz;
    let tz = ax * ny - ay * nx;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;

    const bx = ny * tz - nz * ty;
    const by = nz * tx - nx * tz;
    const bz = nx * ty - ny * tx;

    const e = 0.012;
    const p0 = this.deformPoint(px, py, pz);
    const pt = this.deformPoint(px + tx * e, py + ty * e, pz + tz * e);
    const pb = this.deformPoint(px + bx * e, py + by * e, pz + bz * e);

    const dtx = pt[0] - p0[0], dty = pt[1] - p0[1], dtz = pt[2] - p0[2];
    const dbx = pb[0] - p0[0], dby = pb[1] - p0[1], dbz = pb[2] - p0[2];

    // Cross(dt, db) gives outward normal matching cross(t, b) = n
    const cnx = dty * dbz - dtz * dby;
    const cny = dtz * dbx - dtx * dbz;
    const cnz = dtx * dby - dty * dbx;
    return v3Norm(cnx, cny, cnz);
  }

  // Raycast from camera ray (world space) onto the LIVE DEFORMED blob surface
  raycastDeformed(level, blobQuat, rayOriginWorld, rayDirWorld) {
    const invQ = quatConjugate(blobQuat);
    const ro = quatRotateVec(invQ, rayOriginWorld);
    const rd = quatRotateVec(invQ, rayDirWorld);

    // Bounding sphere cull (radius 2.2)
    const b = ro[0] * rd[0] + ro[1] * rd[1] + ro[2] * rd[2];
    const c = ro[0] * ro[0] + ro[1] * ro[1] + ro[2] * ro[2] - 2.2 * 2.2;
    const disc = b * b - c;
    if (disc < 0) return null;

    let t = Math.max(0.1, -b - Math.sqrt(disc));
    const tMax = -b + Math.sqrt(disc);

    for (let step = 0; step < 36; step++) {
      if (t > tMax) return null;
      const qx = ro[0] + rd[0] * t;
      const qy = ro[1] + rd[1] * t;
      const qz = ro[2] + rd[2] * t;
      const rp = this.undeformPoint(qx, qy, qz);
      const d = level.sdf(rp[0], rp[1], rp[2]);
      if (d < 0.0025) {
        // Refine exact hit
        const restPos = rp;
        const restNormal = evalNormal(level, restPos[0], restPos[1], restPos[2], 0.004);
        const defPos = this.deformPoint(restPos[0], restPos[1], restPos[2]);
        const defNormal = this.deformNormal(
          restPos[0], restPos[1], restPos[2],
          restNormal[0], restNormal[1], restNormal[2]
        );
        const worldPos = quatRotateVec(blobQuat, defPos);
        const worldNormal = v3Norm(...quatRotateVec(blobQuat, defNormal));
        return {
          t,
          restPos,
          restNormal,
          defPos,
          defNormal,
          worldPos,
          worldNormal,
        };
      }
      // Slightly conservative step factor (0.78) to guarantee stability under elastic stretch
      t += Math.max(d * 0.78, 0.004);
    }
    return null;
  }
}
