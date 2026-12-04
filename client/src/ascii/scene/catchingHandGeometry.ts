import * as THREE from 'three';
import { QualityTier } from './handGeometry';
import {
  CATCH_HOLD_POSE,
  CATCH_OPEN_POSE,
  DecodedRiggedHandMesh,
  decodeRiggedHandMesh,
  RIGGED_HAND_BONE_COUNT,
  RIGGED_HAND_FK_ORDER,
  RIGGED_HAND_PARENT_MAP,
  RIGGED_HAND_ROOT_MATRIX,
} from './catchingHandMeshData';

export const CATCH_PALM_CENTER_X = 0.0;

const DEG = Math.PI / 180;

// --- Row-major 4x4 Matrix Math Helpers (matches Python FK 1:1) ---
function mulMat4(a: Float32Array, aOff: number, b: Float32Array, bOff: number, out: Float32Array, outOff: number): void {
  for (let r = 0; r < 4; r++) {
    const a0 = a[aOff + r * 4];
    const a1 = a[aOff + r * 4 + 1];
    const a2 = a[aOff + r * 4 + 2];
    const a3 = a[aOff + r * 4 + 3];
    for (let c = 0; c < 4; c++) {
      out[outOff + r * 4 + c] =
        a0 * b[bOff + c] +
        a1 * b[bOff + 4 + c] +
        a2 * b[bOff + 8 + c] +
        a3 * b[bOff + 12 + c];
    }
  }
}

/** Invert a rigid or uniformly-scaled affine 4x4 row-major matrix */
function invertAffine4(m: Float32Array, mOff: number, out: Float32Array, outOff: number): void {
  const m00 = m[mOff],     m01 = m[mOff + 1], m02 = m[mOff + 2], m03 = m[mOff + 3];
  const m10 = m[mOff + 4], m11 = m[mOff + 5], m12 = m[mOff + 6], m13 = m[mOff + 7];
  const m20 = m[mOff + 8], m21 = m[mOff + 9], m22 = m[mOff + 10], m23 = m[mOff + 11];

  const c00 = m11 * m22 - m12 * m21;
  const c01 = m12 * m20 - m10 * m22;
  const c02 = m10 * m21 - m11 * m20;
  const det = m00 * c00 + m01 * c01 + m02 * c02;
  const invDet = 1 / (det || 1);

  const r00 = c00 * invDet;
  const r01 = (m02 * m21 - m01 * m22) * invDet;
  const r02 = (m01 * m12 - m02 * m11) * invDet;
  const r10 = c01 * invDet;
  const r11 = (m00 * m22 - m02 * m20) * invDet;
  const r12 = (m02 * m10 - m00 * m12) * invDet;
  const r20 = c02 * invDet;
  const r21 = (m01 * m20 - m00 * m21) * invDet;
  const r22 = (m00 * m11 - m01 * m10) * invDet;

  out[outOff]      = r00; out[outOff + 1]  = r01; out[outOff + 2]  = r02; out[outOff + 3]  = -(r00 * m03 + r01 * m13 + r02 * m23);
  out[outOff + 4]  = r10; out[outOff + 5]  = r11; out[outOff + 6]  = r12; out[outOff + 7]  = -(r10 * m03 + r11 * m13 + r12 * m23);
  out[outOff + 8]  = r20; out[outOff + 9]  = r21; out[outOff + 10] = r22; out[outOff + 11] = -(r20 * m03 + r21 * m13 + r22 * m23);
  out[outOff + 12] = 0;   out[outOff + 13] = 0;   out[outOff + 14] = 0;   out[outOff + 15] = 1;
}

/** Build Euler XYZ (Rz * Ry * Rx) rotation matrix in row-major 4x4 */
function setEulerXYZ(rxDeg: number, ryDeg: number, rzDeg: number, out: Float32Array): void {
  const rx = rxDeg * DEG;
  const ry = ryDeg * DEG;
  const rz = rzDeg * DEG;
  const cx = Math.cos(rx), sx = Math.sin(rx);
  const cy = Math.cos(ry), sy = Math.sin(ry);
  const cz = Math.cos(rz), sz = Math.sin(rz);

  out[0] = cz * cy;
  out[1] = cz * sy * sx - sz * cx;
  out[2] = cz * sy * cx + sz * sx;
  out[3] = 0;

  out[4] = sz * cy;
  out[5] = sz * sy * sx + cz * cx;
  out[6] = sz * sy * cx - cz * sx;
  out[7] = 0;

  out[8] = -sy;
  out[9] = cy * sx;
  out[10] = cy * cx;
  out[11] = 0;

  out[12] = 0;
  out[13] = 0;
  out[14] = 0;
  out[15] = 1;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function smoothstep01(v: number): number {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

// Finger group lookup per bone index for organic closing cascade & living breathing:
// 0=thumb, 1=index, 2=middle, 3=ring, 4=pinky, -1=wrist/forearm
function getFingerGroup(boneIdx: number): number {
  if (boneIdx >= 20 && boneIdx <= 23) return 0; // thumb
  if (boneIdx >= 15 && boneIdx <= 19) return 1; // index
  if (boneIdx >= 10 && boneIdx <= 14) return 2; // middle
  if (boneIdx >= 5 && boneIdx <= 9) return 3;   // ring
  if (boneIdx >= 0 && boneIdx <= 4) return 4;   // pinky
  return -1;
}

const FINGER_CLOSE_LAGS = [0.03, 0.0, 0.055, 0.115, 0.175];

export class CatchingHandRig {
  readonly boneCount = RIGGED_HAND_BONE_COUNT;
  private readonly ibm: Float32Array;
  private readonly bindWorld: Float32Array;
  private readonly restLocal: Float32Array;
  private readonly rootMat: Float32Array;

  // Reusable scratch buffers (zero per-frame allocations)
  private readonly worldMats: Float32Array;
  private readonly skinMats: Float32Array;
  private readonly tmpDelta = new Float32Array(16);
  private readonly tmpA = new Float32Array(16);

  constructor(mesh: DecodedRiggedHandMesh) {
    const n = mesh.boneCount;
    this.ibm = mesh.inverseBindMatrices;
    this.bindWorld = new Float32Array(n * 16);
    this.restLocal = new Float32Array(n * 16);
    this.rootMat = new Float32Array(RIGGED_HAND_ROOT_MATRIX);
    this.worldMats = new Float32Array(n * 16);
    this.skinMats = new Float32Array(n * 16);

    for (let j = 0; j < n; j++) {
      invertAffine4(this.ibm, j * 16, this.bindWorld, j * 16);
    }

    const invParent = new Float32Array(16);
    for (let j = 0; j < n; j++) {
      const p = RIGGED_HAND_PARENT_MAP[j];
      if (p >= 0) {
        invertAffine4(this.bindWorld, p * 16, invParent, 0);
        mulMat4(invParent, 0, this.bindWorld, j * 16, this.restLocal, j * 16);
      } else {
        this.restLocal.set(this.bindWorld.subarray(j * 16, j * 16 + 16), j * 16);
      }
    }
  }

  /**
   * Solve the 26-bone hierarchical FK skeleton and write Three.js Matrix4 uniforms.
   * Also returns the raw row-major Float32Array skin palette for CPU sampling.
   */
  evaluate(
    time: number,
    grip: number,
    wristFlex: number,
    outThreeMats?: THREE.Matrix4[],
  ): Float32Array {
    const n = this.boneCount;

    for (let oi = 0; oi < n; oi++) {
      const j = RIGGED_HAND_FK_ORDER[oi];
      const p = RIGGED_HAND_PARENT_MAP[j];

      let rx = 0;
      let ry = 0;
      let rz = 0;

      const openEuler = CATCH_OPEN_POSE[j];
      const holdEuler = CATCH_HOLD_POSE[j];

      if (openEuler && holdEuler) {
        const fg = getFingerGroup(j);
        if (fg >= 0) {
          const lag = FINGER_CLOSE_LAGS[fg];
          const staggered = smoothstep01(grip * 1.24 - lag);
          // Subtle living organic finger breathing (never robotic or frozen)
          const breath =
            Math.sin(time * 1.32 + fg * 1.25) * 0.065 +
            Math.sin(time * 0.71 + fg * 2.15) * 0.035;
          const tEff = Math.max(-0.08, Math.min(1.09, staggered + breath * (0.35 + 0.65 * staggered)));
          rx = openEuler[0] + (holdEuler[0] - openEuler[0]) * tEff;
          ry = openEuler[1] + (holdEuler[1] - openEuler[1]) * tEff;
          rz = openEuler[2] + (holdEuler[2] - openEuler[2]) * tEff;
        } else {
          // Bone 24: anatomical wrist flexion & supple impact recoil
          const tW = smoothstep01(grip);
          const breathWrist = Math.sin(time * 0.94) * 1.65 + Math.sin(time * 0.52) * 0.75;
          const recoilDeg = wristFlex * 42.0;
          rx = openEuler[0] + (holdEuler[0] - openEuler[0]) * tW + recoilDeg + breathWrist;
          ry = openEuler[1] + (holdEuler[1] - openEuler[1]) * tW + recoilDeg * 0.25;
          rz = openEuler[2] + (holdEuler[2] - openEuler[2]) * tW + Math.cos(time * 0.86) * 0.9;
        }
      }

      setEulerXYZ(rx, ry, rz, this.tmpDelta);

      if (p === -1) {
        // Root bone (forearm): rootMat * B[j] * delta
        mulMat4(this.rootMat, 0, this.bindWorld, j * 16, this.tmpA, 0);
        mulMat4(this.tmpA, 0, this.tmpDelta, 0, this.worldMats, j * 16);
      } else {
        // Child bone: world[p] * restLocal[j] * delta
        mulMat4(this.worldMats, p * 16, this.restLocal, j * 16, this.tmpA, 0);
        mulMat4(this.tmpA, 0, this.tmpDelta, 0, this.worldMats, j * 16);
      }

      mulMat4(this.worldMats, j * 16, this.ibm, j * 16, this.skinMats, j * 16);
    }

    if (outThreeMats) {
      for (let j = 0; j < n; j++) {
        const o = j * 16;
        outThreeMats[j].set(
          this.skinMats[o],     this.skinMats[o + 1],  this.skinMats[o + 2],  this.skinMats[o + 3],
          this.skinMats[o + 4], this.skinMats[o + 5],  this.skinMats[o + 6],  this.skinMats[o + 7],
          this.skinMats[o + 8], this.skinMats[o + 9],  this.skinMats[o + 10], this.skinMats[o + 11],
          this.skinMats[o + 12], this.skinMats[o + 13], this.skinMats[o + 14], this.skinMats[o + 15],
        );
      }
    }

    return this.skinMats;
  }
}

export interface CatchingHandParticleData {
  count: number;
  /** Bind-space 3D position on the sculpted anatomical mesh (transformed by GPU skinning) */
  positions: Float32Array;
  /** Bind-space 3D smooth surface normal */
  normals: Float32Array;
  randoms: Float32Array;
  /** x: palmProgress (0 forearm -> 1 fingertips), y: cupProximity, z: ao, w: isDust */
  meta: Float32Array;
  /** 4 skeletal bone indices (0..25) per particle */
  skinIndices: Float32Array;
  /** 4 normalized skeletal bone weights per particle */
  skinWeights: Float32Array;
  charScale: number;
  rig: CatchingHandRig;
}

function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Merge bone weights across a triangle's 3 vertices at barycentric (w0, w1, w2) and keep top 4 */
function blendTriangleSkinning(
  mesh: DecodedRiggedHandMesh,
  i0: number,
  i1: number,
  i2: number,
  b0: number,
  b1: number,
  b2: number,
  outIdx: number[],
  outWt: number[],
): void {
  const accum = new Float32Array(RIGGED_HAND_BONE_COUNT);
  const verts = [i0, i1, i2];
  const barys = [b0, b1, b2];
  for (let v = 0; v < 3; v++) {
    const vi = verts[v] * 4;
    const bv = barys[v];
    for (let k = 0; k < 4; k++) {
      const w = mesh.weights[vi + k] * bv;
      if (w > 1e-6) {
        accum[mesh.joints[vi + k]] += w;
      }
    }
  }

  // Pick top 4 bone weights
  const topI = [0, 0, 0, 0];
  const topW = [0, 0, 0, 0];
  for (let b = 0; b < RIGGED_HAND_BONE_COUNT; b++) {
    const w = accum[b];
    if (w <= topW[3]) continue;
    let slot = 3;
    while (slot > 0 && w > topW[slot - 1]) {
      topW[slot] = topW[slot - 1];
      topI[slot] = topI[slot - 1];
      slot--;
    }
    topW[slot] = w;
    topI[slot] = b;
  }

  const sum = topW[0] + topW[1] + topW[2] + topW[3] || 1;
  outIdx.push(topI[0], topI[1], topI[2], topI[3]);
  outWt.push(topW[0] / sum, topW[1] / sum, topW[2] / sum, topW[3] / sum);
}

export function generateCatchingHandParticleData(tier: QualityTier): CatchingHandParticleData {
  const mesh = decodeRiggedHandMesh();
  const rig = new CatchingHandRig(mesh);

  // Skin the 3D mesh on the gently-cupped open pose (grip=0.08) so all 4 fingers, thumb,
  // palm, wrist, and forearm are un-foreshortened and receive crisp single-layer ASCII sampling.
  const skinMats = rig.evaluate(0.0, 0.08, 0.0);

  const posedPos = new Float32Array(mesh.vertCount * 3);
  const posedNrm = new Float32Array(mesh.vertCount * 3);

  for (let vi = 0; vi < mesh.vertCount; vi++) {
    const px = mesh.positions[vi * 3];
    const py = mesh.positions[vi * 3 + 1];
    const pz = mesh.positions[vi * 3 + 2];
    const nx = mesh.normals[vi * 3];
    const ny = mesh.normals[vi * 3 + 1];
    const nz = mesh.normals[vi * 3 + 2];

    let ox = 0, oy = 0, oz = 0;
    let onx = 0, ony = 0, onz = 0;
    const jBase = vi * 4;
    for (let k = 0; k < 4; k++) {
      const w = mesh.weights[jBase + k];
      if (w <= 1e-6) continue;
      const m = mesh.joints[jBase + k] * 16;
      ox += w * (skinMats[m] * px + skinMats[m + 1] * py + skinMats[m + 2] * pz + skinMats[m + 3]);
      oy += w * (skinMats[m + 4] * px + skinMats[m + 5] * py + skinMats[m + 6] * pz + skinMats[m + 7]);
      oz += w * (skinMats[m + 8] * px + skinMats[m + 9] * py + skinMats[m + 10] * pz + skinMats[m + 11]);

      onx += w * (skinMats[m] * nx + skinMats[m + 1] * ny + skinMats[m + 2] * nz);
      ony += w * (skinMats[m + 4] * nx + skinMats[m + 5] * ny + skinMats[m + 6] * nz);
      onz += w * (skinMats[m + 8] * nx + skinMats[m + 9] * ny + skinMats[m + 10] * nz);
    }
    const nl = Math.hypot(onx, ony, onz) || 1;
    posedPos[vi * 3] = ox;
    posedPos[vi * 3 + 1] = oy;
    posedPos[vi * 3 + 2] = oz;
    posedNrm[vi * 3] = onx / nl;
    posedNrm[vi * 3 + 1] = ony / nl;
    posedNrm[vi * 3 + 2] = onz / nl;
  }

  // Sampling viewport bounds (covers entire hand + forearm gracefully past right/bottom-right edge)
  const minX = -2.85;
  const maxX = 12.8;
  const minY = -6.8;
  const maxY = 2.45;

  // Build 2D spatial acceleration grid over triangles for fast ray-mesh intersections
  const GRID_X = 40;
  const GRID_Y = 28;
  const invSpanX = GRID_X / (maxX - minX);
  const invSpanY = GRID_Y / (maxY - minY);
  const buckets: number[][] = Array.from({ length: GRID_X * GRID_Y }, () => []);

  for (let ti = 0; ti < mesh.triCount; ti++) {
    const i0 = mesh.indices[ti * 3];
    const i1 = mesh.indices[ti * 3 + 1];
    const i2 = mesh.indices[ti * 3 + 2];
    const x0 = posedPos[i0 * 3], y0 = posedPos[i0 * 3 + 1];
    const x1 = posedPos[i1 * 3], y1 = posedPos[i1 * 3 + 1];
    const x2 = posedPos[i2 * 3], y2 = posedPos[i2 * 3 + 1];

    const tMinX = Math.min(x0, x1, x2);
    const tMaxX = Math.max(x0, x1, x2);
    const tMinY = Math.min(y0, y1, y2);
    const tMaxY = Math.max(y0, y1, y2);
    if (tMaxX < minX || tMinX > maxX || tMaxY < minY || tMinY > maxY) continue;

    const gx0 = Math.max(0, Math.min(GRID_X - 1, Math.floor((tMinX - minX) * invSpanX)));
    const gx1 = Math.max(0, Math.min(GRID_X - 1, Math.floor((tMaxX - minX) * invSpanX)));
    const gy0 = Math.max(0, Math.min(GRID_Y - 1, Math.floor((tMinY - minY) * invSpanY)));
    const gy1 = Math.max(0, Math.min(GRID_Y - 1, Math.floor((tMaxY - minY) * invSpanY)));

    for (let gy = gy0; gy <= gy1; gy++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        buckets[gy * GRID_X + gx].push(ti);
      }
    }
  }

  const config =
    tier === 'high'
      ? { dx: 0.098, dy: 0.130, charScale: 0.156, dustCount: 250 }
      : tier === 'medium'
        ? { dx: 0.122, dy: 0.162, charScale: 0.192, dustCount: 165 }
        : { dx: 0.152, dy: 0.202, charScale: 0.238, dustCount: 100 };

  const rand = createRng(20261203);

  const posList: number[] = [];
  const normList: number[] = [];
  const randList: number[] = [];
  const metaList: number[] = [];
  const skinIdxList: number[] = [];
  const skinWtList: number[] = [];

  const emitHit = (
    ti: number,
    b0: number,
    b1: number,
    b2: number,
    worldX: number,
    worldY: number,
    worldZ: number,
    aoBoost: number,
  ) => {
    const i0 = mesh.indices[ti * 3];
    const i1 = mesh.indices[ti * 3 + 1];
    const i2 = mesh.indices[ti * 3 + 2];

    // Feather out far right forearm gracefully beyond x > 10.6
    const rightFade = clamp01((maxX - worldX) / 2.2);
    if (rightFade < 0.96 && rand() > rightFade * rightFade) return;

    // Interpolate bind-space position & smooth normal
    const bx = b0 * mesh.positions[i0 * 3] + b1 * mesh.positions[i1 * 3] + b2 * mesh.positions[i2 * 3];
    const by = b0 * mesh.positions[i0 * 3 + 1] + b1 * mesh.positions[i1 * 3 + 1] + b2 * mesh.positions[i2 * 3 + 1];
    const bz = b0 * mesh.positions[i0 * 3 + 2] + b1 * mesh.positions[i1 * 3 + 2] + b2 * mesh.positions[i2 * 3 + 2];

    const bnx = b0 * mesh.normals[i0 * 3] + b1 * mesh.normals[i1 * 3] + b2 * mesh.normals[i2 * 3];
    const bny = b0 * mesh.normals[i0 * 3 + 1] + b1 * mesh.normals[i1 * 3 + 1] + b2 * mesh.normals[i2 * 3 + 1];
    const bnz = b0 * mesh.normals[i0 * 3 + 2] + b1 * mesh.normals[i1 * 3 + 2] + b2 * mesh.normals[i2 * 3 + 2];
    const bnl = Math.hypot(bnx, bny, bnz) || 1;

    const ao = clamp01((b0 * mesh.ao[i0] + b1 * mesh.ao[i1] + b2 * mesh.ao[i2]) * aoBoost);
    const palmProg = clamp01(1.0 - (worldX - (-2.3)) / 15.0);
    const distCore = Math.hypot(worldX, worldY - 0.06, worldZ + 0.12);
    const cupProx = Math.exp(-(distCore * distCore) / 7.5);

    posList.push(bx, by, bz);
    normList.push(bnx / bnl, bny / bnl, bnz / bnl);
    randList.push(rand(), rand(), rand(), rand());
    metaList.push(palmProg, cupProx, Math.max(0.28, ao), 0.0);
    blendTriangleSkinning(mesh, i0, i1, i2, b0, b1, b2, skinIdxList, skinWtList);
  };

  // Structured screen-aligned monospace ASCII ray-casting (+Z -> -Z)
  for (let y = minY; y <= maxY; y += config.dy) {
    const gy = Math.max(0, Math.min(GRID_Y - 1, Math.floor((y - minY) * invSpanY)));
    for (let x = minX; x <= maxX; x += config.dx) {
      const gx = Math.max(0, Math.min(GRID_X - 1, Math.floor((x - minX) * invSpanX)));
      const triList = buckets[gy * GRID_X + gx];
      if (triList.length === 0) continue;

      let bestZ = -1e9;
      let bestTi = -1;
      let bestB0 = 0, bestB1 = 0, bestB2 = 0;

      for (let k = 0; k < triList.length; k++) {
        const ti = triList[k];
        const i0 = mesh.indices[ti * 3];
        const i1 = mesh.indices[ti * 3 + 1];
        const i2 = mesh.indices[ti * 3 + 2];

        const x0 = posedPos[i0 * 3], y0 = posedPos[i0 * 3 + 1];
        const x1 = posedPos[i1 * 3], y1 = posedPos[i1 * 3 + 1];
        const x2 = posedPos[i2 * 3], y2 = posedPos[i2 * 3 + 1];

        const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
        if (Math.abs(area) < 1e-7) continue;

        const invArea = 1 / area;
        const b0 = ((x1 - x) * (y2 - y) - (y1 - y) * (x2 - x)) * invArea;
        if (b0 < -1e-4) continue;
        const b1 = ((x2 - x) * (y0 - y) - (y2 - y) * (x0 - x)) * invArea;
        if (b1 < -1e-4) continue;
        const b2 = 1 - b0 - b1;
        if (b2 < -1e-4) continue;

        const zHit = b0 * posedPos[i0 * 3 + 2] + b1 * posedPos[i1 * 3 + 2] + b2 * posedPos[i2 * 3 + 2];

        if (zHit > bestZ) {
          bestZ = zHit;
          bestTi = ti;
          bestB0 = b0;
          bestB1 = b1;
          bestB2 = b2;
        }
      }

      if (bestTi >= 0) {
        emitHit(bestTi, bestB0, bestB1, bestB2, x, y, bestZ, 1.0);
      }
    }
  }

  // Subtle floating platinum ASCII dust embers anchored gently around the sculpted hand
  let dustAdded = 0;
  let tries = 0;
  while (dustAdded < config.dustCount && tries < config.dustCount * 6) {
    tries++;
    const vi = Math.floor(rand() * mesh.vertCount);
    const wx = posedPos[vi * 3];
    if (wx > 10.8) continue;
    const jBase = vi * 4;
    // Small organic halo offset in bind space (meters)
    const ox = (rand() - 0.5) * 0.032;
    const oy = (rand() - 0.5) * 0.032;
    const oz = (rand() - 0.5) * 0.032;
    posList.push(mesh.positions[vi * 3] + ox, mesh.positions[vi * 3 + 1] + oy, mesh.positions[vi * 3 + 2] + oz);
    normList.push(0, 0, 1);
    randList.push(rand(), rand(), rand(), rand());
    const palmProg = clamp01(1.0 - (wx - (-2.3)) / 15.0);
    const cupProx = Math.exp(-(wx * wx + posedPos[vi * 3 + 1] * posedPos[vi * 3 + 1]) / 8.5);
    metaList.push(palmProg, cupProx, 0.82, 1.0);
    skinIdxList.push(
      mesh.joints[jBase],
      mesh.joints[jBase + 1],
      mesh.joints[jBase + 2],
      mesh.joints[jBase + 3],
    );
    skinWtList.push(
      mesh.weights[jBase],
      mesh.weights[jBase + 1],
      mesh.weights[jBase + 2],
      mesh.weights[jBase + 3],
    );
    dustAdded++;
  }

  return {
    count: posList.length / 3,
    positions: new Float32Array(posList),
    normals: new Float32Array(normList),
    randoms: new Float32Array(randList),
    meta: new Float32Array(metaList),
    skinIndices: new Float32Array(skinIdxList),
    skinWeights: new Float32Array(skinWtList),
    charScale: config.charScale,
    rig,
  };
}
