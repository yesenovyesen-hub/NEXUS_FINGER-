import * as THREE from 'three';

export type QualityTier = 'high' | 'medium' | 'low';

interface TaperedCapsule {
  ax: number;
  ay: number;
  az: number;
  bx: number;
  by: number;
  bz: number;
  ra: number;
  rb: number;
  blend: number;
}

interface Ellipsoid {
  cx: number;
  cy: number;
  cz: number;
  rx: number;
  ry: number;
  rz: number;
  blend: number;
}

interface HandDefinition {
  side: -1 | 1; // -1 = left (God's hand), +1 = right (Adam's hand)
  capsules: TaperedCapsule[];
  ellipsoids: Ellipsoid[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  wristX: number;
  tipX: number;
  tipPos: [number, number, number];
}

export const LEFT_FINGERTIP = new THREE.Vector3(-1.58, 0.24, 0.02);
export const RIGHT_FINGERTIP = new THREE.Vector3(1.58, -0.06, 0.02);

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0.0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function sdTaperedCapsule(
  px: number,
  py: number,
  pz: number,
  c: TaperedCapsule,
): number {
  const pax = px - c.ax;
  const pay = py - c.ay;
  const paz = pz - c.az;
  const bax = c.bx - c.ax;
  const bay = c.by - c.ay;
  const baz = c.bz - c.az;
  const baDot = bax * bax + bay * bay + baz * baz;
  const t = Math.max(0, Math.min(1, (pax * bax + pay * bay + paz * baz) / baDot));
  const dx = pax - bax * t;
  const dy = pay - bay * t;
  const dz = paz - baz * t;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const r = c.ra + (c.rb - c.ra) * t;
  return dist - r;
}

function sdEllipsoid(px: number, py: number, pz: number, e: Ellipsoid): number {
  const dx = (px - e.cx) / e.rx;
  const dy = (py - e.cy) / e.ry;
  const dz = (pz - e.cz) / e.rz;
  const k0 = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (k0 < 1e-6) return -Math.min(e.rx, e.ry, e.rz);
  const d2x = dx / e.rx;
  const d2y = dy / e.ry;
  const d2z = dz / e.rz;
  const k1 = Math.sqrt(d2x * d2x + d2y * d2y + d2z * d2z);
  return (k0 * (k0 - 1.0)) / k1;
}

function evalHandSDF(px: number, py: number, pz: number, hand: HandDefinition): number {
  let d = 1e6;
  for (let i = 0; i < hand.capsules.length; i++) {
    const c = hand.capsules[i];
    const dc = sdTaperedCapsule(px, py, pz, c);
    d = i === 0 ? dc : smin(d, dc, c.blend);
  }
  for (let i = 0; i < hand.ellipsoids.length; i++) {
    const e = hand.ellipsoids[i];
    const de = sdEllipsoid(px, py, pz, e);
    d = smin(d, de, e.blend);
  }
  // Subtle organic skin / tendon micro-relief along the dorsum
  const ridge = Math.sin(py * 9.5 + px * 2.2) * 0.012;
  return d + ridge;
}

function buildLeftHand(): HandDefinition {
  // Left hand (Creation of Adam — God's hand reaching from upper-left to center-left)
  return {
    side: -1,
    wristX: -9.8,
    tipX: LEFT_FINGERTIP.x,
    tipPos: [LEFT_FINGERTIP.x, LEFT_FINGERTIP.y, LEFT_FINGERTIP.z],
    bounds: { minX: -9.8, maxX: -1.25, minY: -1.65, maxY: 3.25 },
    capsules: [
      // Forearm & wrist (tapering naturally toward wrist)
      { ax: -10.2, ay: 2.35, az: -0.35, bx: -6.8, by: 1.82, bz: -0.14, ra: 0.92, rb: 0.68, blend: 0.45 },
      { ax: -6.8, ay: 1.82, az: -0.14, bx: -5.3, by: 1.52, bz: 0.02, ra: 0.68, rb: 0.66, blend: 0.48 },

      // Metacarpals (fanning out from wrist to knuckles)
      { ax: -5.5, ay: 1.62, az: 0.05, bx: -3.62, by: 1.44, bz: 0.14, ra: 0.46, rb: 0.30, blend: 0.38 }, // Index MC
      { ax: -5.5, ay: 1.38, az: -0.02, bx: -3.86, by: 1.04, bz: -0.02, ra: 0.48, rb: 0.30, blend: 0.40 }, // Middle MC
      { ax: -5.6, ay: 1.12, az: -0.12, bx: -4.22, by: 0.68, bz: -0.18, ra: 0.46, rb: 0.28, blend: 0.40 }, // Ring MC
      { ax: -5.7, ay: 0.90, az: -0.22, bx: -4.60, by: 0.38, bz: -0.34, ra: 0.40, rb: 0.24, blend: 0.38 }, // Pinky MC

      // Hero Index Finger (3 articulated phalanges reaching toward NEXUS)
      { ax: -3.62, ay: 1.44, az: 0.14, bx: -2.74, by: 1.00, bz: 0.11, ra: 0.27, rb: 0.22, blend: 0.20 },
      { ax: -2.74, ay: 1.00, az: 0.11, bx: -2.10, by: 0.58, bz: 0.06, ra: 0.21, rb: 0.17, blend: 0.15 },
      { ax: -2.10, ay: 0.58, az: 0.06, bx: -1.62, by: 0.26, bz: 0.02, ra: 0.165, rb: 0.12, blend: 0.12 },

      // Middle Finger (gracefully arched & drooping below index)
      { ax: -3.86, ay: 1.04, az: -0.02, bx: -3.12, by: 0.52, bz: -0.04, ra: 0.26, rb: 0.21, blend: 0.22 },
      { ax: -3.12, ay: 0.52, az: -0.04, bx: -2.84, by: -0.10, bz: -0.08, ra: 0.20, rb: 0.165, blend: 0.15 },
      { ax: -2.84, ay: -0.10, az: -0.08, bx: -2.86, by: -0.66, bz: -0.12, ra: 0.16, rb: 0.12, blend: 0.12 },

      // Ring Finger (curled gracefully behind middle)
      { ax: -4.22, ay: 0.68, az: -0.18, bx: -3.64, by: 0.16, bz: -0.20, ra: 0.24, rb: 0.19, blend: 0.22 },
      { ax: -3.64, ay: 0.16, az: -0.20, bx: -3.52, by: -0.40, bz: -0.24, ra: 0.185, rb: 0.15, blend: 0.14 },
      { ax: -3.52, ay: -0.40, az: -0.24, bx: -3.64, by: -0.88, bz: -0.26, ra: 0.145, rb: 0.11, blend: 0.12 },

      // Pinky Finger (tucked softly back)
      { ax: -4.60, ay: 0.38, az: -0.34, bx: -4.22, by: -0.08, bz: -0.36, ra: 0.21, rb: 0.17, blend: 0.20 },
      { ax: -4.22, ay: -0.08, az: -0.36, bx: -4.18, by: -0.52, bz: -0.40, ra: 0.16, rb: 0.13, blend: 0.14 },
      { ax: -4.18, ay: -0.52, az: -0.40, bx: -4.34, by: -0.84, bz: -0.42, ra: 0.125, rb: 0.095, blend: 0.11 },

      // Thumb (palmar side, naturally tucked down-forward)
      { ax: -5.45, ay: 1.02, az: 0.24, bx: -4.68, by: 0.52, bz: 0.34, ra: 0.38, rb: 0.28, blend: 0.34 },
      { ax: -4.68, ay: 0.52, az: 0.34, bx: -4.22, by: 0.04, bz: 0.32, ra: 0.25, rb: 0.20, blend: 0.18 },
      { ax: -4.22, ay: 0.04, az: 0.32, bx: -4.08, by: -0.38, bz: 0.24, ra: 0.19, rb: 0.14, blend: 0.14 },
    ],
    ellipsoids: [
      // Palm fullness & dorsal arch
      { cx: -5.10, cy: 1.25, cz: 0.08, rx: 1.18, ry: 0.78, rz: 0.52, blend: 0.42 },
      // Thenar eminence (thumb base muscle pad)
      { cx: -5.15, cy: 0.85, cz: 0.28, rx: 0.72, ry: 0.52, rz: 0.42, blend: 0.35 },
      // Knuckle ridge emphasis (subtle anatomical light catchers)
      { cx: -3.62, cy: 1.46, cz: 0.18, rx: 0.26, ry: 0.24, rz: 0.24, blend: 0.18 },
      { cx: -2.74, cy: 1.02, cz: 0.14, rx: 0.21, ry: 0.20, rz: 0.20, blend: 0.14 },
    ],
  };
}

function buildRightHand(): HandDefinition {
  // Right hand (Creation of Adam — Adam's hand reaching from lower-right to center-right)
  return {
    side: 1,
    wristX: 9.8,
    tipX: RIGHT_FINGERTIP.x,
    tipPos: [RIGHT_FINGERTIP.x, RIGHT_FINGERTIP.y, RIGHT_FINGERTIP.z],
    bounds: { minX: 1.25, maxX: 9.8, minY: -2.55, maxY: 1.55 },
    capsules: [
      // Forearm & wrist entering from right
      { ax: 10.2, ay: 0.08, az: -0.35, bx: 6.85, by: 0.18, bz: -0.14, ra: 0.88, rb: 0.64, blend: 0.45 },
      { ax: 6.85, ay: 0.18, az: -0.14, bx: 5.45, by: 0.02, bz: 0.00, ra: 0.64, rb: 0.62, blend: 0.48 },

      // Metacarpals
      { ax: 5.55, ay: 0.22, az: 0.04, bx: 3.80, by: 0.28, bz: 0.10, ra: 0.44, rb: 0.29, blend: 0.38 }, // Index MC
      { ax: 5.55, ay: -0.02, az: -0.04, bx: 4.02, by: -0.14, bz: -0.04, ra: 0.46, rb: 0.29, blend: 0.40 }, // Middle MC
      { ax: 5.65, ay: -0.26, az: -0.14, bx: 4.35, by: -0.52, bz: -0.18, ra: 0.44, rb: 0.27, blend: 0.40 }, // Ring MC
      { ax: 5.75, ay: -0.48, az: -0.24, bx: 4.72, by: -0.84, bz: -0.34, ra: 0.38, rb: 0.23, blend: 0.38 }, // Pinky MC

      // Hero Index Finger (reaching horizontally left toward NEXUS)
      { ax: 3.80, ay: 0.28, az: 0.10, bx: 2.92, by: 0.18, bz: 0.08, ra: 0.26, rb: 0.21, blend: 0.20 },
      { ax: 2.92, ay: 0.18, az: 0.08, bx: 2.22, by: 0.06, bz: 0.04, ra: 0.20, rb: 0.165, blend: 0.15 },
      { ax: 2.22, ay: 0.06, az: 0.04, bx: 1.62, by: -0.06, bz: 0.02, ra: 0.16, rb: 0.12, blend: 0.12 },

      // Middle Finger (Adam's classic languid downward drape)
      { ax: 4.02, ay: -0.14, az: -0.04, bx: 3.36, by: -0.68, bz: -0.06, ra: 0.25, rb: 0.20, blend: 0.22 },
      { ax: 3.36, ay: -0.68, az: -0.06, bx: 3.16, by: -1.34, bz: -0.10, ra: 0.195, rb: 0.16, blend: 0.15 },
      { ax: 3.16, ay: -1.34, az: -0.10, bx: 3.24, by: -1.94, bz: -0.14, ra: 0.155, rb: 0.115, blend: 0.12 },

      // Ring Finger (draping behind middle)
      { ax: 4.35, ay: -0.52, az: -0.18, bx: 3.88, by: -1.06, bz: -0.22, ra: 0.23, rb: 0.185, blend: 0.22 },
      { ax: 3.88, ay: -1.06, az: -0.22, bx: 3.82, by: -1.64, bz: -0.26, ra: 0.18, rb: 0.145, blend: 0.14 },
      { ax: 3.82, ay: -1.64, az: -0.26, bx: 3.96, by: -2.10, bz: -0.28, ra: 0.14, rb: 0.105, blend: 0.12 },

      // Pinky Finger (draping behind ring)
      { ax: 4.72, ay: -0.84, az: -0.34, bx: 4.38, by: -1.32, bz: -0.36, ra: 0.20, rb: 0.16, blend: 0.20 },
      { ax: 4.38, ay: -1.32, az: -0.36, bx: 4.38, by: -1.78, bz: -0.40, ra: 0.155, rb: 0.125, blend: 0.14 },
      { ax: 4.38, ay: -1.78, az: -0.40, bx: 4.54, by: -2.08, bz: -0.42, ra: 0.12, rb: 0.09, blend: 0.11 },

      // Thumb (resting gracefully on the palmar foreground)
      { ax: 5.35, ay: -0.20, az: 0.24, bx: 4.58, by: -0.62, bz: 0.34, ra: 0.36, rb: 0.27, blend: 0.34 },
      { ax: 4.58, ay: -0.62, az: 0.34, bx: 4.08, by: -1.04, bz: 0.30, ra: 0.24, rb: 0.19, blend: 0.18 },
      { ax: 4.08, ay: -1.04, az: 0.30, bx: 3.90, by: -1.42, bz: 0.22, ra: 0.18, rb: 0.135, blend: 0.14 },
    ],
    ellipsoids: [
      // Palm arch
      { cx: 5.20, cy: -0.10, cz: 0.06, rx: 1.18, ry: 0.76, rz: 0.50, blend: 0.42 },
      // Thenar pad
      { cx: 5.15, cy: -0.42, cz: 0.28, rx: 0.68, ry: 0.48, rz: 0.40, blend: 0.34 },
      // Knuckle highlights
      { cx: 3.80, cy: 0.30, cz: 0.14, rx: 0.25, ry: 0.23, rz: 0.23, blend: 0.18 },
      { cx: 2.92, cy: 0.20, cz: 0.12, rx: 0.20, ry: 0.19, rz: 0.19, blend: 0.14 },
    ],
  };
}

function computeNormal(px: number, py: number, pz: number, hand: HandDefinition): [number, number, number] {
  const eps = 0.015;
  const dx = evalHandSDF(px + eps, py, pz, hand) - evalHandSDF(px - eps, py, pz, hand);
  const dy = evalHandSDF(px, py + eps, pz, hand) - evalHandSDF(px, py - eps, pz, hand);
  const dz = evalHandSDF(px, py, pz + eps, hand) - evalHandSDF(px, py, pz - eps, hand);
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  return [dx / len, dy / len, dz / len];
}

// Deterministic PRNG for consistent, crisp layouts
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface HandParticleData {
  count: number;
  positions: Float32Array;
  normals: Float32Array;
  randoms: Float32Array; // r1, r2, r3, r4
  meta: Float32Array;    // handSide (-1/+1), armProgress (0..1), ao/edge (0..1), isDust (0 or 1)
  charScale: number;
}

export function generateHandsParticleData(tier: QualityTier): HandParticleData {
  // Structured horizontal ASCII scanline grid spacing (tall monospace proportion)
  const gridConfig: Record<QualityTier, { dx: number; dy: number; dustPerHand: number; charScale: number }> = {
    high: { dx: 0.068, dy: 0.102, dustPerHand: 550, charScale: 0.108 },
    medium: { dx: 0.084, dy: 0.124, dustPerHand: 360, charScale: 0.130 },
    low: { dx: 0.106, dy: 0.152, dustPerHand: 220, charScale: 0.158 },
  };

  const { dx, dy, dustPerHand, charScale } = gridConfig[tier];
  const hands = [buildLeftHand(), buildRightHand()];
  const rand = mulberry32(133742);

  const posList: number[] = [];
  const normList: number[] = [];
  const randList: number[] = [];
  const metaList: number[] = [];

  for (const hand of hands) {
    const { minX, maxX, minY, maxY } = hand.bounds;
    const spanX = Math.abs(hand.tipX - hand.wristX);

    // Raymarch each (x, y) ASCII scanline cell onto the 3D anatomical surface
    for (let y = minY; y <= maxY; y += dy) {
      for (let x = minX; x <= maxX; x += dx) {
        let z = 1.65;
        let hit = false;
        let minStepDist = 1e6;

        for (let step = 0; step < 36; step++) {
          const d = evalHandSDF(x, y, z, hand);
          if (d < minStepDist) minStepDist = d;
          if (d < 0.014) {
            hit = true;
            break;
          }
          z -= Math.max(d * 0.85, 0.025);
          if (z < -1.45) break;
        }

        if (!hit) continue;

        const [nx, ny, nz] = computeNormal(x, y, z, hand);

        // Estimate local ambient occlusion (crevices between fingers & palm folds)
        const aoSample1 = evalHandSDF(x + nx * 0.18, y + ny * 0.18, z + nz * 0.18, hand);
        const aoSample2 = evalHandSDF(x + nx * 0.36, y + ny * 0.36, z + nz * 0.36, hand);
        const ao = Math.max(0.18, Math.min(1.0, (aoSample1 / 0.18) * 0.6 + (aoSample2 / 0.36) * 0.4));

        // Arm progress: 0 at outer edge/wrist -> 1 at reaching index fingertip
        const armProgress = Math.max(
          0,
          Math.min(1, 1.0 - Math.abs(x - hand.tipX) / spanX),
        );

        // Soft organic fade on the far forearm edge so it dissolves into darkness naturally
        const edgeFade = Math.min(1.0, Math.abs(x - hand.wristX) / 1.85);
        if (edgeFade < 0.95 && rand() > edgeFade * edgeFade) continue;

        posList.push(x, y, z);
        normList.push(nx, ny, nz);
        randList.push(rand(), rand(), rand(), rand());
        metaList.push(hand.side, armProgress, ao, 0.0);
      }
    }

    // Add delicate floating ASCII embers / aura characters around the hand silhouette
    let addedDust = 0;
    let attempts = 0;
    while (addedDust < dustPerHand && attempts < dustPerHand * 14) {
      attempts++;
      const x = minX + rand() * (maxX - minX);
      const y = minY + rand() * (maxY - minY);
      const z = (rand() - 0.5) * 1.4;
      const d = evalHandSDF(x, y, z, hand);
      if (d > 0.08 && d < 0.72) {
        const armProgress = Math.max(0, Math.min(1, 1.0 - Math.abs(x - hand.tipX) / spanX));
        posList.push(x, y, z);
        normList.push(0, 0.3, 0.95);
        randList.push(rand(), rand(), rand(), rand());
        metaList.push(hand.side, armProgress, 0.55, 1.0);
        addedDust++;
      }
    }
  }

  return {
    count: posList.length / 3,
    positions: new Float32Array(posList),
    normals: new Float32Array(normList),
    randoms: new Float32Array(randList),
    meta: new Float32Array(metaList),
    charScale,
  };
}
