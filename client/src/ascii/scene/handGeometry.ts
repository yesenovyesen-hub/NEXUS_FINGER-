import * as THREE from 'three';

export type QualityTier = 'high' | 'medium' | 'low';

interface TaperedCapsule {
  ax: number;
  ay: number;
  az: number;
  bax: number;
  bay: number;
  baz: number;
  invBaDot: number;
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
  cosNegZ: number;
  sinNegZ: number;
  hasRot: boolean;
}

interface SdfGroup {
  capsules: TaperedCapsule[];
  ellipsoids: Ellipsoid[];
}

interface FingerGroup extends SdfGroup {
  palmBlend: number;
  fingerBlend: number;
  /** Knuckle pivot in world coordinates for subtle organic living micro-flexion */
  pivotX: number;
  pivotY: number;
  /** Living micro-motion amplitude (radians) and phase offset */
  liveAmp: number;
  livePhase: number;
}

interface HandDefinition {
  side: -1 | 1; // -1 = left (Adam's relaxed hand), +1 = right (God's reaching hand)
  palm: SdfGroup;
  fingers: FingerGroup[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
  wristX: number;
  wristPivot: [number, number];
  tipX: number;
  tipPos: [number, number, number];
}

// Michelangelo's "The Creation of Adam" fingertip anchors framing the central NEXUS emblem
export const LEFT_FINGERTIP = new THREE.Vector3(-1.50, -0.10, 0.02);
export const RIGHT_FINGERTIP = new THREE.Vector3(1.50, 0.08, 0.02);

// Isotropic mapping from anatomical reference coordinates (0..100%) to 3D world units
const REF_ASPECT_Y = 207 / 211;
const SCALE_X = 0.170;
const SCALE_Y = SCALE_X * REF_ASPECT_Y;

const LEFT_TIP_REF: readonly [number, number] = [49.1, 48.5];
const RIGHT_TIP_REF: readonly [number, number] = [51.5, 47.0];

type RefMapper = (u: number, v: number) => [number, number];

const mapLeftAdam: RefMapper = (u, v) => [
  LEFT_FINGERTIP.x + (u - LEFT_TIP_REF[0]) * SCALE_X,
  LEFT_FINGERTIP.y - (v - LEFT_TIP_REF[1]) * SCALE_Y,
];

const mapRightGod: RefMapper = (u, v) => [
  RIGHT_FINGERTIP.x + (u - RIGHT_TIP_REF[0]) * SCALE_X,
  RIGHT_FINGERTIP.y - (v - RIGHT_TIP_REF[1]) * SCALE_Y,
];

export const LEFT_WRIST_PIVOT: readonly [number, number] = mapLeftAdam(16.5, 39.8);
export const RIGHT_WRIST_PIVOT: readonly [number, number] = mapRightGod(84.5, 45.7);

function makeCapsule(
  map: RefMapper,
  u1: number,
  v1: number,
  z1: number,
  u2: number,
  v2: number,
  z2: number,
  r1Pct: number,
  r2Pct: number,
  blend: number,
): TaperedCapsule {
  const [ax, ay] = map(u1, v1);
  const [bx, by] = map(u2, v2);
  const bax = bx - ax;
  const bay = by - ay;
  const baz = z2 - z1;
  const baDot = bax * bax + bay * bay + baz * baz;
  return {
    ax,
    ay,
    az: z1,
    bax,
    bay,
    baz,
    invBaDot: baDot > 1e-8 ? 1.0 / baDot : 0.0,
    ra: r1Pct * SCALE_X,
    rb: r2Pct * SCALE_X,
    blend,
  };
}

function makeEllipsoid(
  map: RefMapper,
  u: number,
  v: number,
  z: number,
  ruPct: number,
  rvPct: number,
  rz: number,
  blend: number,
  rotDeg = 0,
): Ellipsoid {
  const [cx, cy] = map(u, v);
  const rad = (-rotDeg * Math.PI) / 180;
  const hasRot = Math.abs(rotDeg) > 1e-4;
  return {
    cx,
    cy,
    cz: z,
    rx: ruPct * SCALE_X,
    ry: rvPct * SCALE_Y,
    rz,
    blend,
    cosNegZ: hasRot ? Math.cos(rad) : 1,
    sinNegZ: hasRot ? Math.sin(rad) : 0,
    hasRot,
  };
}

function smin(a: number, b: number, k: number): number {
  const h = Math.max(k - Math.abs(a - b), 0.0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

function sdTaperedCapsule(px: number, py: number, pz: number, c: TaperedCapsule): number {
  const pax = px - c.ax;
  const pay = py - c.ay;
  const paz = pz - c.az;
  const t = Math.max(0, Math.min(1, (pax * c.bax + pay * c.bay + paz * c.baz) * c.invBaDot));
  const dx = pax - c.bax * t;
  const dy = pay - c.bay * t;
  const dz = paz - c.baz * t;
  const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
  const r = c.ra + (c.rb - c.ra) * t;
  return dist - r;
}

function sdEllipsoid(px: number, py: number, pz: number, e: Ellipsoid): number {
  const ox = px - e.cx;
  const oy = py - e.cy;
  const oz = pz - e.cz;
  const lx = e.hasRot ? ox * e.cosNegZ - oy * e.sinNegZ : ox;
  const ly = e.hasRot ? ox * e.sinNegZ + oy * e.cosNegZ : oy;
  const dx = lx / e.rx;
  const dy = ly / e.ry;
  const dz = oz / e.rz;
  const k0 = Math.sqrt(dx * dx + dy * dy + dz * dz);
  if (k0 < 1e-6) return -Math.min(e.rx, e.ry, e.rz);
  const d2x = dx / e.rx;
  const d2y = dy / e.ry;
  const d2z = dz / e.rz;
  const k1 = Math.sqrt(d2x * d2x + d2y * d2y + d2z * d2z);
  return (k0 * (k0 - 1.0)) / k1;
}

function evalGroupSDF(px: number, py: number, pz: number, group: SdfGroup): number {
  let d = 1e6;
  let first = true;
  const caps = group.capsules;
  for (let i = 0; i < caps.length; i++) {
    const c = caps[i];
    const dc = sdTaperedCapsule(px, py, pz, c);
    d = first ? dc : smin(d, dc, c.blend);
    first = false;
  }
  const ells = group.ellipsoids;
  for (let i = 0; i < ells.length; i++) {
    const e = ells[i];
    const de = sdEllipsoid(px, py, pz, e);
    d = first ? de : smin(d, de, e.blend);
    first = false;
  }
  return d;
}

function evalHandSDF(px: number, py: number, pz: number, hand: HandDefinition): number {
  const dPalm = evalGroupSDF(px, py, pz, hand.palm);
  let d = dPalm;

  const fingers = hand.fingers;
  for (let i = 0; i < fingers.length; i++) {
    const f = fingers[i];
    const dFinger = evalGroupSDF(px, py, pz, f);
    const dAttached = smin(dPalm, dFinger, f.palmBlend);
    d = smin(d, dAttached, f.fingerBlend);
  }

  const ridge = Math.sin(py * 9.0 + px * 2.1) * 0.005;
  return d + ridge;
}

function buildLeftHand(): HandDefinition {
  // Left hand (Michelangelo's Creation of Adam — Adam's relaxed left hand)
  const m = mapLeftAdam;
  const [idxPx, idxPy] = m(35.5, 39.8);
  const [midPx, midPy] = m(37.6, 42.6);
  const [rngPx, rngPy] = m(35.8, 43.8);
  const [pnkPx, pnkPy] = m(32.8, 45.2);
  const [thbPx, thbPy] = m(26.5, 46.2);

  return {
    side: -1,
    wristX: -9.85,
    wristPivot: [LEFT_WRIST_PIVOT[0], LEFT_WRIST_PIVOT[1]],
    tipX: LEFT_FINGERTIP.x,
    tipPos: [LEFT_FINGERTIP.x, LEFT_FINGERTIP.y, LEFT_FINGERTIP.z],
    bounds: { minX: -9.9, maxX: -1.15, minY: -2.45, maxY: 2.55 },
    palm: {
      capsules: [
        makeCapsule(m, -4.5, 53.2, -0.35, 6.5, 46.0, -0.18, 7.6, 6.3, 0.40),
        makeCapsule(m, 6.5, 46.0, -0.18, 14.8, 40.4, -0.05, 6.3, 4.9, 0.42),
        makeCapsule(m, 14.8, 40.4, -0.05, 20.0, 39.2, 0.04, 4.9, 4.2, 0.38),
        makeCapsule(m, 19.5, 39.0, 0.05, 29.0, 39.8, 0.08, 4.1, 3.4, 0.36),
        makeCapsule(m, 29.0, 39.8, 0.08, 35.8, 40.0, 0.10, 3.4, 2.3, 0.28),
        makeCapsule(m, 20.5, 41.6, 0.14, 29.5, 44.8, 0.22, 3.5, 2.9, 0.34),
        makeCapsule(m, 29.5, 44.8, 0.22, 37.2, 43.2, 0.02, 2.7, 2.2, 0.28),
      ],
      ellipsoids: [
        makeEllipsoid(m, 17.4, 38.4, 0.04, 4.8, 2.55, 0.50, 0.34, 12),
        makeEllipsoid(m, 26.8, 41.2, 0.10, 7.2, 4.2, 0.48, 0.34, -10),
        makeEllipsoid(m, 25.0, 45.2, 0.28, 4.8, 3.0, 0.44, 0.30, -24),
        makeEllipsoid(m, 35.6, 39.0, 0.15, 2.0, 1.55, 0.26, 0.14, -15),
      ],
    },
    fingers: [
      {
        palmBlend: 0.16,
        fingerBlend: 0.020,
        pivotX: idxPx,
        pivotY: idxPy,
        liveAmp: 0.038,
        livePhase: 0.0,
        capsules: [
          makeCapsule(m, 35.5, 39.8, 0.14, 43.0, 42.1, 0.11, 2.05, 1.62, 0.10),
          makeCapsule(m, 43.0, 42.1, 0.11, 46.8, 45.6, 0.06, 1.58, 1.28, 0.08),
          makeCapsule(m, 46.8, 45.6, 0.06, 49.1, 48.8, 0.02, 1.24, 0.92, 0.07),
        ],
        ellipsoids: [
          makeEllipsoid(m, 43.1, 41.8, 0.14, 1.5, 1.25, 0.21, 0.09, -26),
        ],
      },
      {
        palmBlend: 0.15,
        fingerBlend: 0.018,
        pivotX: midPx,
        pivotY: midPy,
        liveAmp: 0.052,
        livePhase: 0.85,
        capsules: [
          makeCapsule(m, 37.6, 42.6, -0.08, 42.8, 46.0, -0.10, 1.85, 1.48, 0.10),
          makeCapsule(m, 42.8, 46.0, -0.10, 44.8, 50.2, -0.13, 1.45, 1.20, 0.08),
          makeCapsule(m, 44.8, 50.2, -0.13, 46.2, 53.9, -0.15, 1.18, 0.90, 0.07),
        ],
        ellipsoids: [],
      },
      {
        palmBlend: 0.14,
        fingerBlend: 0.018,
        pivotX: rngPx,
        pivotY: rngPy,
        liveAmp: 0.056,
        livePhase: 1.55,
        capsules: [
          makeCapsule(m, 35.8, 43.8, -0.22, 40.3, 47.5, -0.24, 1.72, 1.38, 0.10),
          makeCapsule(m, 40.3, 47.5, -0.24, 42.1, 51.2, -0.26, 1.35, 1.12, 0.08),
          makeCapsule(m, 42.1, 51.2, -0.26, 43.2, 54.0, -0.28, 1.10, 0.85, 0.07),
        ],
        ellipsoids: [],
      },
      {
        palmBlend: 0.14,
        fingerBlend: 0.018,
        pivotX: pnkPx,
        pivotY: pnkPy,
        liveAmp: 0.058,
        livePhase: 2.25,
        capsules: [
          makeCapsule(m, 32.8, 45.2, -0.34, 35.4, 48.6, -0.36, 1.50, 1.20, 0.08),
          makeCapsule(m, 35.4, 48.6, -0.36, 35.2, 51.6, -0.36, 1.18, 0.98, 0.07),
          makeCapsule(m, 35.2, 51.6, -0.36, 34.8, 54.2, -0.34, 0.95, 0.76, 0.06),
        ],
        ellipsoids: [],
      },
      {
        palmBlend: 0.24,
        fingerBlend: 0.020,
        pivotX: thbPx,
        pivotY: thbPy,
        liveAmp: 0.032,
        livePhase: 3.1,
        capsules: [
          makeCapsule(m, 24.5, 45.4, 0.30, 29.8, 47.9, 0.38, 2.45, 1.95, 0.15),
          makeCapsule(m, 29.8, 47.9, 0.38, 34.2, 49.9, 0.40, 1.88, 1.58, 0.11),
          makeCapsule(m, 34.2, 49.9, 0.40, 37.4, 52.6, 0.34, 1.56, 1.28, 0.08),
        ],
        ellipsoids: [
          makeEllipsoid(m, 37.0, 52.3, 0.35, 1.55, 1.32, 0.23, 0.09, -35),
        ],
      },
    ],
  };
}

function buildRightHand(): HandDefinition {
  // Right hand (Michelangelo's Creation of Adam — God's reaching right hand)
  const m = mapRightGod;
  const [idxPx, idxPy] = m(69.0, 45.8);
  const [thbPx, thbPy] = m(74.2, 48.8);
  const [midPx, midPy] = m(68.2, 51.8);
  const [rngPx, rngPy] = m(71.2, 53.0);
  const [pnkPx, pnkPy] = m(74.4, 54.4);

  return {
    side: 1,
    wristX: 9.85,
    wristPivot: [RIGHT_WRIST_PIVOT[0], RIGHT_WRIST_PIVOT[1]],
    tipX: RIGHT_FINGERTIP.x,
    tipPos: [RIGHT_FINGERTIP.x, RIGHT_FINGERTIP.y, RIGHT_FINGERTIP.z],
    bounds: { minX: 1.15, maxX: 9.9, minY: -2.85, maxY: 2.35 },
    palm: {
      capsules: [
        makeCapsule(m, 104.5, 43.6, -0.35, 92.5, 45.0, -0.18, 7.5, 6.4, 0.42),
        makeCapsule(m, 92.5, 45.0, -0.18, 84.8, 45.7, -0.06, 6.4, 4.9, 0.44),
        makeCapsule(m, 84.8, 45.7, -0.06, 77.2, 46.2, 0.04, 4.9, 4.7, 0.40),
        makeCapsule(m, 78.0, 44.8, 0.08, 69.2, 45.8, 0.10, 3.6, 2.4, 0.32),
        makeCapsule(m, 70.5, 46.8, 0.16, 66.2, 47.8, 0.22, 2.4, 1.9, 0.24),
        makeCapsule(m, 82.5, 48.0, 0.02, 76.4, 52.4, 0.02, 3.9, 3.2, 0.36),
        makeCapsule(m, 76.4, 52.4, 0.02, 71.2, 52.6, -0.04, 3.1, 2.5, 0.32),
      ],
      ellipsoids: [
        makeEllipsoid(m, 76.8, 48.0, 0.10, 6.8, 4.7, 0.52, 0.38, 10),
        makeEllipsoid(m, 77.6, 52.6, 0.06, 5.4, 2.8, 0.40, 0.36, 22),
        makeEllipsoid(m, 69.4, 45.5, 0.14, 2.4, 1.85, 0.28, 0.18, 6),
      ],
    },
    fingers: [
      {
        palmBlend: 0.18,
        fingerBlend: 0.018,
        pivotX: idxPx,
        pivotY: idxPy,
        liveAmp: 0.024, // Purposeful extended index stays steady with subtle living poise
        livePhase: 0.4,
        capsules: [
          makeCapsule(m, 69.0, 45.8, 0.12, 61.5, 46.1, 0.10, 2.00, 1.56, 0.10),
          makeCapsule(m, 61.5, 46.1, 0.10, 55.8, 46.5, 0.06, 1.54, 1.30, 0.08),
          makeCapsule(m, 55.8, 46.5, 0.06, 51.7, 47.1, 0.02, 1.28, 1.02, 0.07),
        ],
        ellipsoids: [
          makeEllipsoid(m, 61.2, 46.0, 0.13, 1.55, 1.35, 0.21, 0.10, 4),
        ],
      },
      {
        palmBlend: 0.24,
        fingerBlend: 0.016,
        pivotX: thbPx,
        pivotY: thbPy,
        liveAmp: 0.028,
        livePhase: 1.9,
        capsules: [
          makeCapsule(m, 76.6, 48.0, 0.34, 71.0, 49.7, 0.44, 2.95, 2.20, 0.16),
          makeCapsule(m, 71.0, 49.7, 0.44, 66.2, 51.6, 0.50, 2.12, 1.78, 0.11),
          makeCapsule(m, 66.2, 51.6, 0.50, 62.3, 53.5, 0.46, 1.72, 1.48, 0.09),
        ],
        ellipsoids: [
          makeEllipsoid(m, 62.5, 53.5, 0.47, 1.72, 1.48, 0.25, 0.09, 24),
        ],
      },
      {
        palmBlend: 0.14,
        fingerBlend: 0.016,
        pivotX: midPx,
        pivotY: midPy,
        liveAmp: 0.048,
        livePhase: 1.1,
        capsules: [
          makeCapsule(m, 69.2, 50.8, -0.04, 64.6, 55.3, 0.04, 1.75, 1.48, 0.10),
          makeCapsule(m, 64.6, 55.3, 0.04, 64.0, 59.0, 0.06, 1.45, 1.28, 0.08),
          makeCapsule(m, 64.0, 59.0, 0.06, 64.1, 62.2, 0.04, 1.25, 1.00, 0.07),
        ],
        ellipsoids: [],
      },
      {
        palmBlend: 0.14,
        fingerBlend: 0.016,
        pivotX: rngPx,
        pivotY: rngPy,
        liveAmp: 0.052,
        livePhase: 1.85,
        capsules: [
          makeCapsule(m, 72.0, 52.2, -0.10, 67.9, 56.2, -0.04, 1.68, 1.42, 0.10),
          makeCapsule(m, 67.9, 56.2, -0.04, 67.0, 59.4, -0.02, 1.40, 1.22, 0.08),
          makeCapsule(m, 67.0, 59.4, -0.02, 66.7, 62.0, -0.05, 1.20, 0.96, 0.07),
        ],
        ellipsoids: [],
      },
      {
        palmBlend: 0.14,
        fingerBlend: 0.016,
        pivotX: pnkPx,
        pivotY: pnkPy,
        liveAmp: 0.058,
        livePhase: 2.6,
        capsules: [
          makeCapsule(m, 75.0, 53.8, -0.16, 72.3, 57.1, -0.12, 1.55, 1.28, 0.09),
          makeCapsule(m, 72.3, 57.1, -0.12, 71.7, 59.5, -0.10, 1.25, 1.10, 0.08),
          makeCapsule(m, 71.7, 59.5, -0.10, 71.8, 61.2, -0.12, 1.08, 0.88, 0.07),
        ],
        ellipsoids: [],
      },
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

function smoothstep01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

export interface HandParticleData {
  count: number;
  positions: Float32Array;
  normals: Float32Array;
  randoms: Float32Array;
  meta: Float32Array;   // handSide (-1/+1), armProgress (0..1), ao (0..1), isDust (0/1)
  pivots: Float32Array; // fingerPivotX, fingerPivotY, liveFlexAmp (signed rad), digitPhase + wristWeight encoded cleanly
  wristWeights: Float32Array; // per-particle wrist flex weight (0 forearm -> 1 hand)
  charScale: number;
}

export function generateHandsParticleData(tier: QualityTier): HandParticleData {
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
  const pivotList: number[] = [];
  const wristList: number[] = [];

  for (const hand of hands) {
    const { minX, maxX, minY, maxY } = hand.bounds;
    const spanX = Math.abs(hand.tipX - hand.wristX);
    const [wx, _wy] = hand.wristPivot;

    for (let y = minY; y <= maxY; y += dy) {
      for (let x = minX; x <= maxX; x += dx) {
        let z = 1.65;
        let hit = false;

        for (let step = 0; step < 44; step++) {
          const d = evalHandSDF(x, y, z, hand);
          if (d < 0.014) {
            hit = true;
            break;
          }
          z -= Math.max(d * 0.82, 0.022);
          if (z < -1.45) break;
        }

        if (!hit) continue;

        for (let ref = 0; ref < 3; ref++) {
          z -= evalHandSDF(x, y, z, hand) * 0.85;
        }

        const [nx, ny, nz] = computeNormal(x, y, z, hand);

        const aoSample1 = evalHandSDF(x + nx * 0.18, y + ny * 0.18, z + nz * 0.18, hand);
        const aoSample2 = evalHandSDF(x + nx * 0.36, y + ny * 0.36, z + nz * 0.36, hand);
        const ao = Math.max(0.22, Math.min(1.0, (aoSample1 / 0.18) * 0.6 + (aoSample2 / 0.36) * 0.4));

        const armProgress = Math.max(0, Math.min(1, 1.0 - Math.abs(x - hand.tipX) / spanX));
        const edgeFade = Math.min(1.0, Math.abs(x - hand.wristX) / 1.85);
        if (edgeFade < 0.95 && rand() > edgeFade * edgeFade) continue;

        // Softmin anatomical finger skinning weights for subtle living micro-motion
        const dPalm = evalGroupSDF(x, y, z, hand.palm);
        const temp = 0.11;
        const wPalm = Math.exp(-Math.max(-0.5, Math.min(2.0, dPalm)) / temp);
        let wSum = wPalm;
        let wFingerSum = 0;
        let accPivX = 0;
        let accPivY = 0;
        let accAmp = 0;
        let accPhase = 0;

        for (let i = 0; i < hand.fingers.length; i++) {
          const f = hand.fingers[i];
          const df = evalGroupSDF(x, y, z, f);
          const wf = Math.exp(-Math.max(-0.5, Math.min(2.0, df)) / temp);
          const distP = Math.hypot(x - f.pivotX, y - f.pivotY);
          const ramp = Math.max(0, Math.min(1.2, (distP - 0.12) / 1.75));
          const smoothRamp = ramp * 0.55 + ramp * ramp * 0.45;
          wSum += wf;
          wFingerSum += wf;
          accPivX += wf * f.pivotX;
          accPivY += wf * f.pivotY;
          accAmp += wf * f.liveAmp * smoothRamp;
          accPhase += wf * f.livePhase;
        }

        const pivX = wFingerSum > 1e-6 ? accPivX / wFingerSum : 0;
        const pivY = wFingerSum > 1e-6 ? accPivY / wFingerSum : 0;
        const liveAmp = wSum > 1e-6 ? accAmp / wSum : 0;
        const livePhase = wFingerSum > 1e-6 ? accPhase / wFingerSum : 0;

        // Smooth wrist flex weight (0 along forearm -> 1 across palm & fingers)
        const pastWrist = hand.side < 0 ? x - wx : wx - x;
        const wristWeight = smoothstep01((pastWrist + 0.55) / 1.85);

        posList.push(x, y, z);
        normList.push(nx, ny, nz);
        randList.push(rand(), rand(), rand(), rand());
        metaList.push(hand.side, armProgress, ao, 0.0);
        pivotList.push(pivX, pivY, liveAmp, livePhase);
        wristList.push(wristWeight);
      }
    }

    // Subtle floating platinum ASCII embers around the hand silhouette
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
        metaList.push(hand.side, armProgress, 0.58, 1.0);
        pivotList.push(0, 0, 0, rand() * 6.28);
        wristList.push(0.25);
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
    pivots: new Float32Array(pivotList),
    wristWeights: new Float32Array(wristList),
    charScale,
  };
}
