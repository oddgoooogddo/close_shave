// Watertight Surface Nets SDF mesher + Newton isosurface projection
// + area-weighted 3D hair strand generator + fast spatial hash grid.

import { clamp, mulberry32, v3Norm } from './math.js';

// Analytical finite-difference gradient of any level's SDF
export function evalNormal(level, x, y, z, eps = 0.0025) {
  const dx = level.sdf(x + eps, y, z) - level.sdf(x - eps, y, z);
  const dy = level.sdf(x, y + eps, z) - level.sdf(x, y - eps, z);
  const dz = level.sdf(x, y, z + eps) - level.sdf(x, y, z - eps);
  return v3Norm(dx, dy, dz);
}

// 12 edges of a unit cube: pairs of corner indices (0..7) where
// corner bit0=x, bit1=y, bit2=z
const CUBE_EDGES = [
  [0, 1], [2, 3], [4, 5], [6, 7], // X edges
  [0, 2], [1, 3], [4, 6], [5, 7], // Y edges
  [0, 4], [1, 5], [2, 6], [3, 7], // Z edges
];

const CORNER_OFFSETS = [
  [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
  [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
];

// Spatial hash grid for O(1) radius queries over vertices and hair strands
export class SpatialHash {
  constructor(cellSize = 0.14) {
    this.cellSize = cellSize;
    this.invCell = 1.0 / cellSize;
    this.buckets = new Map();
  }

  _key(ix, iy, iz) {
    // Shift by 512 so coordinates [-512..511] pack cleanly into a 30-bit integer
    return ((ix + 512) << 20) | ((iy + 512) << 10) | (iz + 512);
  }

  insert(index, x, y, z) {
    const ix = Math.floor(x * this.invCell);
    const iy = Math.floor(y * this.invCell);
    const iz = Math.floor(z * this.invCell);
    const k = this._key(ix, iy, iz);
    let arr = this.buckets.get(k);
    if (!arr) {
      arr = [];
      this.buckets.set(k, arr);
    }
    arr.push(index);
  }

  query(x, y, z, radius, callback) {
    const inv = this.invCell;
    const x0 = Math.floor((x - radius) * inv);
    const x1 = Math.floor((x + radius) * inv);
    const y0 = Math.floor((y - radius) * inv);
    const y1 = Math.floor((y + radius) * inv);
    const z0 = Math.floor((z - radius) * inv);
    const z1 = Math.floor((z + radius) * inv);
    for (let ix = x0; ix <= x1; ix++) {
      for (let iy = y0; iy <= y1; iy++) {
        for (let iz = z0; iz <= z1; iz++) {
          const arr = this.buckets.get(this._key(ix, iy, iz));
          if (!arr) continue;
          for (let i = 0; i < arr.length; i++) {
            callback(arr[i]);
          }
        }
      }
    }
  }
}

export function buildSculptureData(level) {
  const N = level.gridRes || 46;
  const B = level.bounds || 1.6;
  const minC = -B;
  const step = (2 * B) / N;
  const stride = N + 1;
  const stride2 = stride * stride;

  // 1. Sample SDF on (N+1)^3 corner lattice
  const field = new Float32Array((N + 1) * (N + 1) * (N + 1));
  for (let iz = 0; iz <= N; iz++) {
    const z = minC + iz * step;
    const zOff = iz * stride2;
    for (let iy = 0; iy <= N; iy++) {
      const y = minC + iy * step;
      const yzOff = zOff + iy * stride;
      for (let ix = 0; ix <= N; ix++) {
        const x = minC + ix * step;
        field[yzOff + ix] = level.sdf(x, y, z);
      }
    }
  }

  // 2. Create one dual vertex per sign-changing cell
  const cellVert = new Int32Array(N * N * N);
  cellVert.fill(-1);
  const posList = [];
  const cornerVals = new Float32Array(8);

  const cellIndex = (ix, iy, iz) => (iz * N + iy) * N + ix;

  for (let iz = 0; iz < N; iz++) {
    for (let iy = 0; iy < N; iy++) {
      for (let ix = 0; ix < N; ix++) {
        let mask = 0;
        for (let c = 0; c < 8; c++) {
          const [ox, oy, oz] = CORNER_OFFSETS[c];
          const v = field[(iz + oz) * stride2 + (iy + oy) * stride + (ix + ox)];
          cornerVals[c] = v;
          if (v < 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;

        let sx = 0, sy = 0, sz = 0, count = 0;
        for (let e = 0; e < 12; e++) {
          const a = CUBE_EDGES[e][0];
          const b = CUBE_EDGES[e][1];
          const va = cornerVals[a];
          const vb = cornerVals[b];
          if ((va < 0) === (vb < 0)) continue;
          const denom = va - vb;
          const t = Math.abs(denom) > 1e-7 ? clamp(va / denom, 0, 1) : 0.5;
          const oa = CORNER_OFFSETS[a];
          const ob = CORNER_OFFSETS[b];
          sx += oa[0] + (ob[0] - oa[0]) * t;
          sy += oa[1] + (ob[1] - oa[1]) * t;
          sz += oa[2] + (ob[2] - oa[2]) * t;
          count++;
        }

        const inv = 1 / Math.max(count, 1);
        let px = minC + (ix + sx * inv) * step;
        let py = minC + (iy + sy * inv) * step;
        let pz = minC + (iz + sz * inv) * step;

        // Project cleanly onto SDF = 0 via 2 damped Newton steps
        for (let iter = 0; iter < 2; iter++) {
          const d = level.sdf(px, py, pz);
          if (Math.abs(d) < 1e-4) break;
          const [nx, ny, nz] = evalNormal(level, px, py, pz, step * 0.15);
          const corr = clamp(d, -step * 0.45, step * 0.45);
          px -= nx * corr;
          py -= ny * corr;
          pz -= nz * corr;
        }

        const vIdx = posList.length / 3;
        cellVert[cellIndex(ix, iy, iz)] = vIdx;
        posList.push(px, py, pz);
      }
    }
  }

  const vertCount = posList.length / 3;
  const positions = new Float32Array(posList);

  // 3. Emit outward-facing quads across sign-changing interior grid edges
  const quads = [];
  const pushQuad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) {
      quads.push(a, d, c, b);
    } else {
      quads.push(a, b, c, d);
    }
  };

  for (let z = 1; z < N; z++) {
    for (let y = 1; y < N; y++) {
      for (let x = 1; x < N; x++) {
        const v0 = field[z * stride2 + y * stride + x];
        const in0 = v0 < 0;

        // +X edge
        if (x < N - 1) {
          const vx = field[z * stride2 + y * stride + (x + 1)];
          if (in0 !== (vx < 0)) {
            const a = cellVert[cellIndex(x, y - 1, z - 1)];
            const b = cellVert[cellIndex(x, y, z - 1)];
            const c = cellVert[cellIndex(x, y, z)];
            const d = cellVert[cellIndex(x, y - 1, z)];
            pushQuad(a, b, c, d, !in0);
          }
        }
        // +Y edge
        if (y < N - 1) {
          const vy = field[z * stride2 + (y + 1) * stride + x];
          if (in0 !== (vy < 0)) {
            const a = cellVert[cellIndex(x - 1, y, z - 1)];
            const b = cellVert[cellIndex(x - 1, y, z)];
            const c = cellVert[cellIndex(x, y, z)];
            const d = cellVert[cellIndex(x, y, z - 1)];
            pushQuad(a, b, c, d, !in0);
          }
        }
        // +Z edge
        if (z < N - 1) {
          const vz = field[(z + 1) * stride2 + y * stride + x];
          if (in0 !== (vz < 0)) {
            const a = cellVert[cellIndex(x - 1, y - 1, z)];
            const b = cellVert[cellIndex(x, y - 1, z)];
            const c = cellVert[cellIndex(x, y, z)];
            const d = cellVert[cellIndex(x - 1, y, z)];
            pushQuad(a, b, c, d, !in0);
          }
        }
      }
    }
  }

  // 4. One gentle tangential relaxation pass + exact SDF snap for buttery smooth shading
  const accum = new Float32Array(vertCount * 3);
  const counts = new Uint16Array(vertCount);
  for (let i = 0; i < quads.length; i += 4) {
    const q0 = quads[i], q1 = quads[i + 1], q2 = quads[i + 2], q3 = quads[i + 3];
    const pairs = [[q0, q1], [q1, q2], [q2, q3], [q3, q0]];
    for (let p = 0; p < 4; p++) {
      const u = pairs[p][0], v = pairs[p][1];
      accum[u * 3 + 0] += positions[v * 3 + 0];
      accum[u * 3 + 1] += positions[v * 3 + 1];
      accum[u * 3 + 2] += positions[v * 3 + 2];
      counts[u]++;
      accum[v * 3 + 0] += positions[u * 3 + 0];
      accum[v * 3 + 1] += positions[u * 3 + 1];
      accum[v * 3 + 2] += positions[u * 3 + 2];
      counts[v]++;
    }
  }

  for (let v = 0; v < vertCount; v++) {
    const c = counts[v];
    if (c === 0) continue;
    const inv = 1 / c;
    let px = positions[v * 3 + 0] * 0.62 + accum[v * 3 + 0] * inv * 0.38;
    let py = positions[v * 3 + 1] * 0.62 + accum[v * 3 + 1] * inv * 0.38;
    let pz = positions[v * 3 + 2] * 0.62 + accum[v * 3 + 2] * inv * 0.38;
    const d = level.sdf(px, py, pz);
    const [nx, ny, nz] = evalNormal(level, px, py, pz, step * 0.15);
    const corr = clamp(d, -step * 0.4, step * 0.4);
    positions[v * 3 + 0] = px - nx * corr;
    positions[v * 3 + 1] = py - ny * corr;
    positions[v * 3 + 2] = pz - nz * corr;
  }

  // Split quads along shorter diagonal for optimal triangle quality
  const triCount = (quads.length / 4) * 2;
  const indices = new Uint32Array(triCount * 3);
  let ti = 0;
  for (let i = 0; i < quads.length; i += 4) {
    const a = quads[i], b = quads[i + 1], c = quads[i + 2], d = quads[i + 3];
    const dac =
      (positions[a * 3] - positions[c * 3]) ** 2 +
      (positions[a * 3 + 1] - positions[c * 3 + 1]) ** 2 +
      (positions[a * 3 + 2] - positions[c * 3 + 2]) ** 2;
    const dbd =
      (positions[b * 3] - positions[d * 3]) ** 2 +
      (positions[b * 3 + 1] - positions[d * 3 + 1]) ** 2 +
      (positions[b * 3 + 2] - positions[d * 3 + 2]) ** 2;
    if (dac <= dbd) {
      indices[ti++] = a; indices[ti++] = b; indices[ti++] = c;
      indices[ti++] = a; indices[ti++] = c; indices[ti++] = d;
    } else {
      indices[ti++] = a; indices[ti++] = b; indices[ti++] = d;
      indices[ti++] = b; indices[ti++] = c; indices[ti++] = d;
    }
  }

  // 5. Compute exact analytical normals, static (sensitivity, hairMask), dynamic skinState & spatial hash
  const normals = new Float32Array(vertCount * 3);
  // Static per-vertex [sensitivity, initialHairMask]
  const sensMask = new Float32Array(vertCount * 2);
  // Dynamic vertex state: [shavedAmount, razorBurn, foamLather, waterWetness]
  const skinState = new Float32Array(vertCount * 4);
  const vertexHash = new SpatialHash(0.18);

  for (let v = 0; v < vertCount; v++) {
    const px = positions[v * 3 + 0];
    const py = positions[v * 3 + 1];
    const pz = positions[v * 3 + 2];
    const [nx, ny, nz] = evalNormal(level, px, py, pz, 0.004);
    normals[v * 3 + 0] = nx;
    normals[v * 3 + 1] = ny;
    normals[v * 3 + 2] = nz;
    const sens = clamp(level.sensitivity(px, py, pz), 0, 1);
    const hm = clamp(level.hairMask(px, py, pz), 0, 1);
    sensMask[v * 2 + 0] = sens;
    sensMask[v * 2 + 1] = hm;
    skinState[v * 4 + 0] = 0.0; // shavedAmount
    skinState[v * 4 + 1] = 0.0; // razorBurn
    skinState[v * 4 + 2] = 0.0; // creamy white shaving foam
    skinState[v * 4 + 3] = 0.0; // water hydration sheen
    vertexHash.insert(v, px, py, pz);
  }

  // 6. Sample 3D hair strands weighted by triangle area * hairMask
  const rand = mulberry32(1337 + level.id * 9973);
  const triWeights = new Float32Array(triCount);
  let totalWeight = 0;

  for (let t = 0; t < triCount; t++) {
    const i0 = indices[t * 3 + 0];
    const i1 = indices[t * 3 + 1];
    const i2 = indices[t * 3 + 2];
    const hm = (sensMask[i0 * 2 + 1] + sensMask[i1 * 2 + 1] + sensMask[i2 * 2 + 1]) / 3;
    if (hm < 0.12) {
      triWeights[t] = totalWeight;
      continue;
    }
    const ax = positions[i0 * 3], ay = positions[i0 * 3 + 1], az = positions[i0 * 3 + 2];
    const bx = positions[i1 * 3] - ax, by = positions[i1 * 3 + 1] - ay, bz = positions[i1 * 3 + 2] - az;
    const cx = positions[i2 * 3] - ax, cy = positions[i2 * 3 + 1] - ay, cz = positions[i2 * 3 + 2] - az;
    const crx = by * cz - bz * cy;
    const cry = bz * cx - bx * cz;
    const crz = bx * cy - by * cx;
    const area = 0.5 * Math.hypot(crx, cry, crz);
    totalWeight += area * hm;
    triWeights[t] = totalWeight;
  }

  const targetHairs = level.hair.count;
  const hairRoots = new Float32Array(targetHairs * 3);
  const hairNormals = new Float32Array(targetHairs * 3);
  const hairGrains = new Float32Array(targetHairs * 3);
  // [baseLength, curliness, thickness, seed]
  const hairParams = new Float32Array(targetHairs * 4);
  // Dynamic per-hair state: [remainingLength (1..0), bendAmount (-1..1)]
  const hairState = new Float32Array(targetHairs * 2);
  const hairHash = new SpatialHash(0.14);

  const pickTri = (target) => {
    let lo = 0, hi = triCount - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (triWeights[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  let actualHairs = 0;
  let attempts = 0;
  const maxAttempts = targetHairs * 3;

  while (actualHairs < targetHairs && attempts < maxAttempts && totalWeight > 0) {
    attempts++;
    const t = pickTri(rand() * totalWeight);
    const i0 = indices[t * 3 + 0];
    const i1 = indices[t * 3 + 1];
    const i2 = indices[t * 3 + 2];
    let r1 = rand(), r2 = rand();
    if (r1 + r2 > 1) {
      r1 = 1 - r1;
      r2 = 1 - r2;
    }
    const r0 = 1 - r1 - r2;

    let px = positions[i0 * 3] * r0 + positions[i1 * 3] * r1 + positions[i2 * 3] * r2;
    let py = positions[i0 * 3 + 1] * r0 + positions[i1 * 3 + 1] * r1 + positions[i2 * 3 + 1] * r2;
    let pz = positions[i0 * 3 + 2] * r0 + positions[i1 * 3 + 2] * r1 + positions[i2 * 3 + 2] * r2;

    // Snap root tightly onto SDF surface so roots never float or sink
    const d = level.sdf(px, py, pz);
    const [nx, ny, nz] = evalNormal(level, px, py, pz, 0.004);
    px -= nx * d;
    py -= ny * d;
    pz -= nz * d;

    const sens = level.sensitivity(px, py, pz);
    const mask = level.hairMask(px, py, pz);
    if (sens > 0.10 || mask < 0.18) continue;
    if (rand() > mask) continue;

    const [gx, gy, gz] = level.grain(px, py, pz, nx, ny, nz);

    const h = actualHairs;
    hairRoots[h * 3 + 0] = px;
    hairRoots[h * 3 + 1] = py;
    hairRoots[h * 3 + 2] = pz;

    hairNormals[h * 3 + 0] = nx;
    hairNormals[h * 3 + 1] = ny;
    hairNormals[h * 3 + 2] = nz;

    hairGrains[h * 3 + 0] = gx;
    hairGrains[h * 3 + 1] = gy;
    hairGrains[h * 3 + 2] = gz;

    const lenJitter = 0.72 + rand() * 0.56;
    const curlJitter = 0.78 + rand() * 0.44;
    const thickJitter = 0.82 + rand() * 0.36;

    hairParams[h * 4 + 0] = level.hair.length * lenJitter * (0.72 + 0.28 * mask);
    hairParams[h * 4 + 1] = level.hair.curliness * curlJitter;
    hairParams[h * 4 + 2] = level.hair.thickness * thickJitter;
    hairParams[h * 4 + 3] = rand() * Math.PI * 2;

    hairState[h * 2 + 0] = 1.0;
    hairState[h * 2 + 1] = 0.0;

    hairHash.insert(h, px, py, pz);
    actualHairs++;
  }

  return {
    vertCount,
    triCount,
    positions,
    normals,
    sensMask,
    skinState,
    indices,
    vertexHash,
    hairCount: actualHairs,
    hairRoots: hairRoots.subarray(0, actualHairs * 3),
    hairNormals: hairNormals.subarray(0, actualHairs * 3),
    hairGrains: hairGrains.subarray(0, actualHairs * 3),
    hairParams: hairParams.subarray(0, actualHairs * 4),
    hairState: hairState.subarray(0, actualHairs * 2),
    hairHash,
  };
}
