// 6 handcrafted modernist organic sculptures (Jean Arp / Henry Moore / Georgia O'Keeffe
// abstraction — playful sensual innuendo without literal anatomy), diverse skin tones,
// varied hair colors (including blonde & ginger), rising jelly wobble, and glossy bare domes.

import {
  clamp,
  smoothstep,
  smin,
  ssub,
  sdSphere,
  sdEllipsoid,
  sdCapsule,
  sdRoundCone,
  v3Norm,
} from './math.js';

function projectTangent(vx, vy, vz, nx, ny, nz) {
  const d = vx * nx + vy * ny + vz * nz;
  let tx = vx - d * nx;
  let ty = vy - d * ny;
  let tz = vz - d * nz;
  const len = Math.hypot(tx, ty, tz);
  if (len < 1e-4) {
    const fx = Math.abs(ny) < 0.9 ? 0 : 1;
    const fy = Math.abs(ny) < 0.9 ? 1 : 0;
    const fz = 0;
    tx = fy * nz - fz * ny;
    ty = fz * nx - fx * nz;
    tz = fx * ny - fy * nx;
    return v3Norm(tx, ty, tz);
  }
  return [tx / len, ty / len, tz / len];
}

function domeField(dObstacle, band = 0.07) {
  return 1.0 - smoothstep(-0.02, band, dObstacle);
}

export const LEVELS = [
  // =========================================================================
  // LEVEL 1: THE PEACH — Firm sunlit porcelain-apricot orb + Honey Blonde fuzz
  // =========================================================================
  {
    id: 1,
    name: 'The Peach',
    tag: 'Firm · Honey Blonde Fuzz',
    subtitle: 'Sun-warmed porcelain curves with fine golden peach fuzz.',
    hint: 'Try FOAM for a silky glide — steer around the glossy top crest.',
    bounds: 1.48,
    gridRes: 42,
    initialRot: [0.12, -0.22, 0.02, 0.968],
    physics: {
      stiffness: 98,
      damping: 9.8,
      jiggleScale: 0.28,
      dragForce: 0.32,
      flinchPower: 0.45,
    },
    hair: {
      count: 1850,
      length: 0.14,
      thickness: 0.0064,
      curliness: 0.05,
      coarseness: 0.20,
      clogRate: 0.00055,
      againstGrainPenalty: 0.30,
      passesNeeded: 0.95,
      variegation: 0.18,
    },
    palette: {
      // Sunlit apricot-porcelain skin + warm honey-blonde hair
      base: [0.91, 0.71, 0.59],
      sss: [0.94, 0.40, 0.31],
      dome: [0.89, 0.50, 0.47],
      hairRoot: [0.56, 0.41, 0.20],
      hairTip: [0.90, 0.78, 0.47],
    },
    targetCoverage: 0.89,
    sdf(x, y, z) {
      const left = sdEllipsoid(x, y, z, -0.20, 0.0, 0.02, 0.80, 0.94, 0.84);
      const right = sdEllipsoid(x, y, z, 0.20, -0.02, 0.02, 0.80, 0.93, 0.84);
      let d = smin(left, right, 0.34);
      const tip = sdSphere(x, y, z, 0.0, -0.45, 0.05, 0.62);
      d = smin(d, tip, 0.35);
      // Gentle shallow peach seam
      const cleft = sdCapsule(x, y, z, 0.0, -0.52, 0.85, 0.0, 0.65, 0.80, 0.13);
      d = ssub(d, cleft, 0.22);
      const crest = sdSphere(x, y, z, 0.0, 0.76, 0.36, 0.24);
      d = smin(d, crest, 0.09);
      return d;
    },
    sensitivity(x, y, z) {
      const crest = sdSphere(x, y, z, 0.0, 0.76, 0.36, 0.25);
      return domeField(crest, 0.07);
    },
    hairMask(x, y, z) {
      // Clean generous margin around crest so zero hairs hide in nick territory
      const crestBuf = sdSphere(x, y, z, 0.0, 0.76, 0.36, 0.36);
      if (crestBuf < 0) return 0;
      const sens = this.sensitivity(x, y, z);
      if (sens > 0.08) return 0;
      return clamp(smoothstep(0.0, 0.12, crestBuf), 0, 1);
    },
    grain(x, y, z, nx, ny, nz) {
      return projectTangent(x * 0.22, -1.0, z * 0.1, nx, ny, nz);
    },
  },

  // =========================================================================
  // LEVEL 2: TWIN PEBBLES — Golden Honey-Olive bilobed Arp form + Warm Brunette
  // =========================================================================
  {
    id: 2,
    name: 'Twin Pebbles',
    tag: 'Springy · Warm Brunette',
    subtitle: 'Golden-olive bilobed pebbles joined by a soft curved saddle.',
    hint: 'Shave the saddle and curves — avoid the three glossy domes.',
    bounds: 1.56,
    gridRes: 44,
    initialRot: [0.16, 0.26, -0.05, 0.951],
    physics: {
      stiffness: 64,
      damping: 6.4,
      jiggleScale: 0.50,
      dragForce: 0.48,
      flinchPower: 0.65,
    },
    hair: {
      count: 2050,
      length: 0.165,
      thickness: 0.0068,
      curliness: 0.14,
      coarseness: 0.35,
      clogRate: 0.00075,
      againstGrainPenalty: 0.50,
      passesNeeded: 1.0,
      variegation: 0.16,
    },
    palette: {
      // Warm golden-olive / honey-bronze skin + soft espresso-brunette hair
      base: [0.76, 0.55, 0.40],
      sss: [0.86, 0.35, 0.22],
      dome: [0.71, 0.38, 0.33],
      hairRoot: [0.14, 0.08, 0.06],
      hairTip: [0.34, 0.21, 0.14],
    },
    targetCoverage: 0.89,
    sdf(x, y, z) {
      const left = sdEllipsoid(x, y, z, -0.48, 0.08, 0.02, 0.62, 0.76, 0.64);
      const right = sdEllipsoid(x, y, z, 0.48, -0.10, -0.02, 0.64, 0.80, 0.65);
      const bridge = sdCapsule(x, y, z, -0.35, 0.24, 0.0, 0.35, 0.18, 0.0, 0.44);
      let d = smin(left, right, 0.32);
      d = smin(d, bridge, 0.28);
      const domeL = sdSphere(x, y, z, -0.68, 0.14, 0.42, 0.23);
      const domeR = sdSphere(x, y, z, 0.66, -0.22, 0.44, 0.24);
      const nodule = sdSphere(x, y, z, 0.02, 0.54, 0.26, 0.18);
      d = smin(d, domeL, 0.07);
      d = smin(d, domeR, 0.07);
      d = smin(d, nodule, 0.06);
      return d;
    },
    sensitivity(x, y, z) {
      const domeL = sdSphere(x, y, z, -0.68, 0.14, 0.42, 0.24);
      const domeR = sdSphere(x, y, z, 0.66, -0.22, 0.44, 0.25);
      const nodule = sdSphere(x, y, z, 0.02, 0.54, 0.26, 0.19);
      const d = Math.min(domeL, Math.min(domeR, nodule));
      return domeField(d, 0.065);
    },
    hairMask(x, y, z) {
      const domeL = sdSphere(x, y, z, -0.68, 0.14, 0.42, 0.36);
      const domeR = sdSphere(x, y, z, 0.66, -0.22, 0.44, 0.37);
      const nodule = sdSphere(x, y, z, 0.02, 0.54, 0.26, 0.31);
      const d = Math.min(domeL, Math.min(domeR, nodule));
      if (d < 0) return 0;
      const baldPatch = sdSphere(x, y, z, 0.0, 0.30, -0.58, 0.34);
      return clamp(smoothstep(0.0, 0.12, d) * smoothstep(-0.04, 0.20, baldPatch), 0, 1);
    },
    grain(x, y, z, nx, ny, nz) {
      const outward = x >= 0 ? 0.55 : -0.55;
      return projectTangent(outward, -0.82, z * 0.2, nx, ny, nz);
    },
  },

  // =========================================================================
  // LEVEL 3: THE BONNET — Abstract Brancusi/Arp curved S-vessel
  // Fair translucent ivory skin + Vibrant Copper Ginger wavy hair!
  // =========================================================================
  {
    id: 3,
    name: 'The Bonnet',
    tag: 'Supple · Copper Ginger Wavy',
    subtitle: 'An asymmetrical curved organic vessel with a tilted scalloped crown.',
    hint: 'Spray FOAM before tackling wavy ginger curls; flick when clogged!',
    bounds: 1.62,
    gridRes: 46,
    initialRot: [0.10, -0.32, 0.05, 0.941],
    physics: {
      stiffness: 46,
      damping: 5.0,
      jiggleScale: 0.72,
      dragForce: 0.62,
      flinchPower: 0.82,
    },
    hair: {
      count: 2150,
      length: 0.195,
      thickness: 0.0074,
      curliness: 0.34,
      coarseness: 0.50,
      clogRate: 0.00105,
      againstGrainPenalty: 0.68,
      passesNeeded: 1.08,
      variegation: 0.25,
    },
    palette: {
      // Fair alabaster-ivory skin + bright copper-ginger hair!
      base: [0.95, 0.81, 0.74],
      sss: [0.96, 0.48, 0.42],
      dome: [0.92, 0.58, 0.57],
      hairRoot: [0.54, 0.19, 0.07],
      hairTip: [0.89, 0.43, 0.16],
    },
    targetCoverage: 0.88,
    sdf(x, y, z) {
      // Abstract S-curved organic torso leaning gracefully off-axis (Brancusi / Arp)
      const swayX = Math.sin(y * 1.45) * 0.20;
      const swayZ = Math.cos(y * 1.2) * 0.10;
      const torso = sdRoundCone(
        x - swayX, y, z - swayZ,
        -0.08, -0.88, -0.05,
        0.10, 0.58, 0.08,
        0.62, 0.42
      );
      // Sweeping asymmetric side-hip swelling (not twin spheres — one lush sculptural bulge!)
      const hip = sdEllipsoid(x, y, z, -0.34, -0.44, 0.06, 0.54, 0.56, 0.56);
      // Counter-balancing upper-right tilted bonnet/petal crown (oblique abstract hood)
      const hood = sdEllipsoid(x, y, z, 0.24, 0.72, 0.12, 0.60, 0.40, 0.52);
      const crestSide = sdEllipsoid(x, y, z, -0.22, 0.58, 0.22, 0.34, 0.30, 0.34);

      let d = smin(torso, hip, 0.30);
      d = smin(d, hood, 0.18);
      d = smin(d, crestSide, 0.20);

      // Gentle diagonal sculptural flute along the side
      const flute = sdCapsule(x, y, z, -0.35, -0.15, 0.65, 0.22, 0.32, 0.56, 0.12);
      d = ssub(d, flute, 0.20);

      // Two playful glossy pebble domes tucked on opposite flanks
      const domeA = sdSphere(x, y, z, 0.50, -0.28, 0.28, 0.20);
      const domeB = sdSphere(x, y, z, -0.44, 0.08, -0.40, 0.21);
      d = smin(d, domeA, 0.07);
      d = smin(d, domeB, 0.07);
      return d;
    },
    sensitivity(x, y, z) {
      // Tilted glossy crown bonnet + 2 pebble domes
      const hood = sdEllipsoid(x, y, z, 0.24, 0.74, 0.12, 0.58, 0.38, 0.50);
      const domeA = sdSphere(x, y, z, 0.50, -0.28, 0.28, 0.21);
      const domeB = sdSphere(x, y, z, -0.44, 0.08, -0.40, 0.22);
      const d = Math.min(hood, Math.min(domeA, domeB));
      return domeField(d, 0.065);
    },
    hairMask(x, y, z) {
      const hoodBuf = sdEllipsoid(x, y, z, 0.24, 0.74, 0.12, 0.70, 0.50, 0.62);
      const domeA = sdSphere(x, y, z, 0.50, -0.28, 0.28, 0.33);
      const domeB = sdSphere(x, y, z, -0.44, 0.08, -0.40, 0.34);
      const d = Math.min(hoodBuf, Math.min(domeA, domeB));
      if (d < 0 || y > 0.42) return 0;
      return clamp(smoothstep(0.0, 0.13, d) * smoothstep(0.44, 0.24, y), 0, 1);
    },
    grain(x, y, z, nx, ny, nz) {
      return projectTangent(-z * 0.45 + 0.18, -0.88, x * 0.45, nx, ny, nz);
    },
  },

  // =========================================================================
  // LEVEL 4: THE ORCHID — Abstract O'Keeffe diagonal folded-wave shell
  // Deep Chestnut-Mahogany skin + Sunlit Platinum-Gold Blonde wavy hair!
  // =========================================================================
  {
    id: 4,
    name: 'The Orchid',
    tag: 'Soft & Jiggly · Golden Blonde Wavy',
    subtitle: 'Sculptural folded wave petals in warm chestnut with sunlit blonde locks.',
    hint: 'Lather with FOAM to glide cleanly around the S-curved glossy fold.',
    bounds: 1.62,
    gridRes: 48,
    initialRot: [0.08, 0.22, -0.04, 0.971],
    physics: {
      stiffness: 36,
      damping: 4.2,
      jiggleScale: 0.88,
      dragForce: 0.72,
      flinchPower: 0.92,
    },
    hair: {
      count: 2300,
      length: 0.205,
      thickness: 0.0078,
      curliness: 0.48,
      coarseness: 0.62,
      clogRate: 0.0012,
      againstGrainPenalty: 0.82,
      passesNeeded: 1.15,
      variegation: 0.22,
    },
    palette: {
      // Rich warm chestnut-mahogany skin + luminous golden-platinum blonde hair!
      base: [0.46, 0.27, 0.20],
      sss: [0.78, 0.30, 0.20],
      dome: [0.56, 0.27, 0.28],
      hairRoot: [0.64, 0.49, 0.27],
      hairTip: [0.95, 0.86, 0.58],
    },
    targetCoverage: 0.88,
    sdf(x, y, z) {
      // Abstract diagonal shell-wave sculpture (Georgia O'Keeffe / Jean Arp folded blossom)
      const core = sdEllipsoid(x, y, z, 0.0, 0.0, -0.10, 0.86, 1.04, 0.68);
      // Two sweeping diagonal twisted petal wings framing an oblique S-wave channel
      const wingL = sdEllipsoid(x, y, z, -0.46, 0.14, 0.14, 0.48, 0.86, 0.54);
      const wingR = sdEllipsoid(x, y, z, 0.46, -0.14, 0.14, 0.48, 0.86, 0.54);
      let d = smin(core, smin(wingL, wingR, 0.34), 0.28);

      // Oblique curving S-wave valley (NOT a straight vertical slit — sweeps diagonally!)
      const waveX = Math.sin(y * 2.1) * 0.24 - y * 0.28;
      const valley = sdCapsule(
        x - waveX, y, z,
        0.0, -0.58, 0.68,
        0.0, 0.58, 0.68,
        0.16
      );
      d = ssub(d, valley, 0.22);

      // Asymmetric glossy sculptural stones nestled on offset outer curves (abstract, non-literal!)
      const stoneA = sdEllipsoid(x, y, z, -0.26, 0.46, 0.50, 0.23, 0.19, 0.20);
      const stoneB = sdEllipsoid(x, y, z, 0.30, -0.42, 0.50, 0.22, 0.18, 0.20);
      const stoneBack = sdSphere(x, y, z, 0.05, 0.06, -0.74, 0.24);
      d = smin(d, stoneA, 0.07);
      d = smin(d, stoneB, 0.07);
      d = smin(d, stoneBack, 0.08);
      return d;
    },
    sensitivity(x, y, z) {
      const waveX = Math.sin(y * 2.1) * 0.24 - y * 0.28;
      const valleyZone = sdCapsule(
        x - waveX, y, z,
        0.0, -0.54, 0.54,
        0.0, 0.54, 0.54,
        0.19
      );
      const stoneA = sdEllipsoid(x, y, z, -0.26, 0.46, 0.50, 0.24, 0.20, 0.21);
      const stoneB = sdEllipsoid(x, y, z, 0.30, -0.42, 0.50, 0.23, 0.19, 0.21);
      const stoneBack = sdSphere(x, y, z, 0.05, 0.06, -0.74, 0.25);
      const d = Math.min(Math.min(valleyZone, stoneA), Math.min(stoneB, stoneBack));
      return domeField(d, 0.065);
    },
    hairMask(x, y, z) {
      const waveX = Math.sin(y * 2.1) * 0.24 - y * 0.28;
      const valleyBuf = sdCapsule(
        x - waveX, y, z,
        0.0, -0.56, 0.52,
        0.0, 0.56, 0.52,
        0.32
      );
      const stoneA = sdEllipsoid(x, y, z, -0.26, 0.46, 0.50, 0.36, 0.32, 0.33);
      const stoneB = sdEllipsoid(x, y, z, 0.30, -0.42, 0.50, 0.35, 0.31, 0.33);
      const stoneBack = sdSphere(x, y, z, 0.05, 0.06, -0.74, 0.36);
      const d = Math.min(Math.min(valleyBuf, stoneA), Math.min(stoneB, stoneBack));
      if (d < 0) return 0;
      return clamp(smoothstep(0.0, 0.13, d), 0, 1);
    },
    grain(x, y, z, nx, ny, nz) {
      const signX = x >= 0 ? 1 : -1;
      return projectTangent(signX * (0.45 + 0.25 * Math.max(0, z)), -0.78, -0.20 * Math.abs(x), nx, ny, nz);
    },
  },

  // =========================================================================
  // LEVEL 5: THE SADDLE — Very jiggly reclining Henry Moore tri-lobe cluster
  // Warm Caramel-Sienna skin + Deep Fiery Auburn-Ginger coarse curls!
  // =========================================================================
  {
    id: 5,
    name: 'The Saddle',
    tag: 'Very Jiggly · Fiery Auburn Curls',
    subtitle: 'A reclining tri-lobe cluster with bouncy coarse ginger ringlets.',
    hint: 'Coarse curls LOVE shaving foam — lather up to glide without snagging!',
    bounds: 1.66,
    gridRes: 48,
    initialRot: [0.16, -0.28, -0.05, 0.945],
    physics: {
      stiffness: 27,
      damping: 3.4,
      jiggleScale: 1.12,
      dragForce: 0.85,
      flinchPower: 1.05,
    },
    hair: {
      count: 2500,
      length: 0.22,
      thickness: 0.0084,
      curliness: 0.78,
      coarseness: 0.80,
      clogRate: 0.00135,
      againstGrainPenalty: 1.05,
      passesNeeded: 1.25,
      variegation: 0.28,
    },
    palette: {
      // Toasted caramel-sienna skin + deep fiery auburn-ginger curls!
      base: [0.64, 0.41, 0.29],
      sss: [0.85, 0.32, 0.20],
      dome: [0.66, 0.33, 0.31],
      hairRoot: [0.42, 0.12, 0.05],
      hairTip: [0.79, 0.30, 0.12],
    },
    targetCoverage: 0.87,
    sdf(x, y, z) {
      // Henry Moore abstract reclining tri-lobe arch (seamless sculptural sweep, zero glans collar!)
      const lobeLeft = sdEllipsoid(x, y, z, -0.56, -0.34, 0.08, 0.56, 0.58, 0.56);
      const lobeRight = sdEllipsoid(x, y, z, 0.54, -0.44, -0.08, 0.56, 0.56, 0.54);
      // Smoothly flowing cantilevered shoulder arching gracefully up-left (no constricted neck/tip)
      const archA = sdRoundCone(x, y, z, 0.22, -0.10, 0.0, -0.34, 0.62, 0.14, 0.50, 0.42);
      const archB = sdEllipsoid(x, y, z, -0.42, 0.66, 0.16, 0.46, 0.38, 0.42);
      // Balancing smooth hip terrace on right-upper curve
      const terrace = sdEllipsoid(x, y, z, 0.44, 0.18, 0.18, 0.40, 0.36, 0.38);

      let d = smin(lobeLeft, lobeRight, 0.28);
      d = smin(d, smin(archA, archB, 0.32), 0.30);
      d = smin(d, terrace, 0.24);

      // 3 smooth glossy pebble nodules peeking along the curves
      const n1 = sdSphere(x, y, z, 0.68, -0.38, 0.34, 0.20);
      const n2 = sdSphere(x, y, z, -0.78, -0.26, 0.36, 0.19);
      const n3 = sdSphere(x, y, z, 0.06, -0.06, -0.56, 0.21);
      d = smin(d, n1, 0.06);
      d = smin(d, n2, 0.06);
      d = smin(d, n3, 0.06);
      return d;
    },
    sensitivity(x, y, z) {
      // Only the 3 scattered pebble nodules are sensitive glossy domes — arch stays uniform flesh tone!
      const n1 = sdSphere(x, y, z, 0.68, -0.38, 0.34, 0.21);
      const n2 = sdSphere(x, y, z, -0.78, -0.26, 0.36, 0.20);
      const n3 = sdSphere(x, y, z, 0.06, -0.06, -0.56, 0.22);
      const d = Math.min(n1, Math.min(n2, n3));
      return domeField(d, 0.065);
    },
    hairMask(x, y, z) {
      const n1 = sdSphere(x, y, z, 0.68, -0.38, 0.34, 0.33);
      const n2 = sdSphere(x, y, z, -0.78, -0.26, 0.36, 0.32);
      const n3 = sdSphere(x, y, z, 0.06, -0.06, -0.56, 0.34);
      const d = Math.min(n1, Math.min(n2, n3));
      if (d < 0) return 0;
      // Soft bare crown patch at very top of the cantilevered shoulder (same flesh tone, no color collar!)
      const topFade = smoothstep(0.92, 0.42, y - x * 0.22);
      return clamp(smoothstep(0.0, 0.13, d) * topFade, 0, 1);
    },
    grain(x, y, z, nx, ny, nz) {
      const swirl = Math.sin(x * 2.2 + y * 1.8);
      return projectTangent(
        (x >= 0 ? 0.6 : -0.6) + 0.3 * swirl,
        -0.65 + 0.3 * Math.cos(z * 2.2),
        -0.3 * Math.sign(x || 1) * swirl,
        nx, ny, nz
      );
    },
  },

  // =========================================================================
  // LEVEL 6: GRAND AMALGAM — Maximum wobble baroque Arp finale
  // Deep Velvet Espresso-Cocoa skin + Sunlit Frosted Honey-Auburn ultra-curls!
  // =========================================================================
  {
    id: 6,
    name: 'Grand Amalgam',
    tag: 'Max Wobble · Honey-Auburn Curls',
    subtitle: 'A sinuous velvet-espresso gallery finale crowned with lush variegated curls.',
    hint: 'Foam + gentle two-thumb lathe rotation is the secret to 3 stars!',
    bounds: 1.70,
    gridRes: 48,
    initialRot: [0.14, 0.36, -0.06, 0.920],
    physics: {
      stiffness: 21,
      damping: 2.85,
      jiggleScale: 1.32,
      dragForce: 0.98,
      flinchPower: 1.18,
    },
    hair: {
      count: 2700,
      length: 0.225,
      thickness: 0.0088,
      curliness: 0.94,
      coarseness: 0.92,
      clogRate: 0.00145,
      againstGrainPenalty: 1.20,
      passesNeeded: 1.32,
      variegation: 0.45, // Rich multi-tone sunlit auburn + honey-blonde highlight locks!
    },
    palette: {
      // Deep velvet espresso-cocoa skin + warm copper-amber SSS + rich multi-tone auburn/gold curls!
      base: [0.32, 0.19, 0.15],
      sss: [0.74, 0.25, 0.20],
      dome: [0.46, 0.22, 0.25],
      hairRoot: [0.36, 0.16, 0.08],
      hairTip: [0.88, 0.62, 0.30],
    },
    targetCoverage: 0.87,
    sdf(x, y, z) {
      // Sinuous baroque organic sculpture with seamless upper sweep (zero collar/glans!)
      const core = sdEllipsoid(x, y, z, 0.0, -0.02, 0.0, 0.74, 0.86, 0.66);
      const lobeA = sdEllipsoid(x, y, z, -0.52, -0.58, 0.12, 0.50, 0.54, 0.50);
      const lobeB = sdEllipsoid(x, y, z, 0.48, -0.62, -0.08, 0.52, 0.54, 0.50);
      const crestR = sdRoundCone(x, y, z, 0.16, 0.16, 0.04, 0.52, 0.80, 0.16, 0.46, 0.38);
      const crownR = sdEllipsoid(x, y, z, 0.56, 0.84, 0.18, 0.42, 0.34, 0.38);
      const wingL = sdRoundCone(x, y, z, -0.54, -0.14, 0.20, -0.44, 0.64, 0.22, 0.36, 0.30);

      let d = smin(core, smin(lobeA, lobeB, 0.26), 0.28);
      d = smin(d, smin(crestR, crownR, 0.30), 0.28);
      d = smin(d, wingL, 0.24);

      // Soft curved diagonal wave dimple
      const waveX = -0.16 + Math.sin(y * 2.4) * 0.14;
      const cleft = sdCapsule(x - waveX, y, z, 0.0, -0.26, 0.66, 0.0, 0.42, 0.66, 0.14);
      d = ssub(d, cleft, 0.18);

      // 4 sculptural glossy stones tucked across the silhouette
      const d1 = sdSphere(x, y, z, 0.72, -0.10, 0.34, 0.19);
      const d2 = sdSphere(x, y, z, -0.74, -0.54, 0.30, 0.19);
      const d3 = sdSphere(x, y, z, 0.16, -0.22, -0.64, 0.21);
      const d4 = sdSphere(x, y, z, -0.38, 0.52, -0.46, 0.19);
      d = smin(d, d1, 0.06);
      d = smin(d, d2, 0.06);
      d = smin(d, d3, 0.065);
      d = smin(d, d4, 0.06);
      return d;
    },
    sensitivity(x, y, z) {
      // Only the 4 scattered glossy stones — upper crest stays seamless espresso flesh tone!
      const d1 = sdSphere(x, y, z, 0.72, -0.10, 0.34, 0.20);
      const d2 = sdSphere(x, y, z, -0.74, -0.54, 0.30, 0.20);
      const d3 = sdSphere(x, y, z, 0.16, -0.22, -0.64, 0.22);
      const d4 = sdSphere(x, y, z, -0.38, 0.52, -0.46, 0.20);
      const d = Math.min(Math.min(d1, d2), Math.min(d3, d4));
      return domeField(d, 0.065);
    },
    hairMask(x, y, z) {
      const d1 = sdSphere(x, y, z, 0.72, -0.10, 0.34, 0.32);
      const d2 = sdSphere(x, y, z, -0.74, -0.54, 0.30, 0.32);
      const d3 = sdSphere(x, y, z, 0.16, -0.22, -0.64, 0.34);
      const d4 = sdSphere(x, y, z, -0.38, 0.52, -0.46, 0.32);
      const d = Math.min(Math.min(d1, d2), Math.min(d3, d4));
      if (d < 0) return 0;
      const topFade = smoothstep(1.05, 0.52, y + x * 0.25);
      return clamp(smoothstep(0.0, 0.13, d) * topFade, 0, 1);
    },
    grain(x, y, z, nx, ny, nz) {
      const gx = Math.cos(y * 2.0 - z * 1.4) * 0.7 + (x >= 0 ? 0.35 : -0.35);
      const gy = -0.65 + 0.4 * Math.sin(x * 2.2 + z * 1.6);
      const gz = Math.sin(x * 2.0 - y * 1.6) * 0.55;
      return projectTangent(gx, gy, gz, nx, ny, nz);
    },
  },
];
