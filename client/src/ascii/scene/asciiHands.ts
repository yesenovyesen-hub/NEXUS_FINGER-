import * as THREE from 'three';
import { AsciiAtlas } from './asciiAtlas';
import { HandParticleData, LEFT_FINGERTIP, RIGHT_FINGERTIP } from './handGeometry';
import { TimelineState } from './timeline';

export interface ShockwaveUniform {
  x: number;
  y: number;
  age: number;
  strength: number;
}

const VERTEX_SHADER = /* glsl */ `
  precision highp float;

  attribute vec3 aOffset;
  attribute vec3 aNormal;
  attribute vec4 aRandom;
  attribute vec4 aMeta; // x: handSide (-1/+1), y: armProgress (0..1), z: ao (0..1), w: isDust (0/1)

  uniform float uTime;
  uniform float uCharScale;
  uniform float uAssembly;
  uniform float uReach;
  uniform float uEnergyBridge;
  uniform float uIgnitionBurst;
  uniform float uDisintegrate;
  uniform float uGlobalAlpha;
  uniform float uPulseWave;

  uniform vec3 uPointerPos;
  uniform vec2 uPointerVel;
  uniform float uPointerActive;

  uniform vec4 uShock0; // xy: world center, z: radius/age, w: strength
  uniform vec4 uShock1;
  uniform vec4 uShock2;

  uniform vec3 uLeftTip;
  uniform vec3 uRightTip;

  varying vec2 vUv;
  varying float vLuminance;
  varying float vAlpha;
  varying float vGlyphIndex;
  varying float vHotGlow;

  // Compact 3D hash-based smooth noise for organic curl-like turbulence
  vec3 hash33(vec3 p) {
    p = fract(p * vec3(443.8975, 397.2973, 491.1871));
    p += dot(p.zxy, p.yxz + 19.19);
    return fract(vec3(p.x * p.y, p.z * p.x, p.y * p.z)) * 2.0 - 1.0;
  }

  vec3 smoothNoise3(vec3 p) {
    vec3 i = floor(p);
    vec3 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    vec3 n000 = hash33(i + vec3(0.0, 0.0, 0.0));
    vec3 n100 = hash33(i + vec3(1.0, 0.0, 0.0));
    vec3 n010 = hash33(i + vec3(0.0, 1.0, 0.0));
    vec3 n110 = hash33(i + vec3(1.0, 1.0, 0.0));
    vec3 n001 = hash33(i + vec3(0.0, 0.0, 1.0));
    vec3 n101 = hash33(i + vec3(1.0, 0.0, 1.0));
    vec3 n011 = hash33(i + vec3(0.0, 1.0, 1.0));
    vec3 n111 = hash33(i + vec3(1.0, 1.0, 1.0));
    vec3 nx00 = mix(n000, n100, f.x);
    vec3 nx10 = mix(n010, n110, f.x);
    vec3 nx01 = mix(n001, n101, f.x);
    vec3 nx11 = mix(n011, n111, f.x);
    vec3 nxy0 = mix(nx00, nx10, f.y);
    vec3 nxy1 = mix(nx01, nx11, f.y);
    return mix(nxy0, nxy1, f.z);
  }

  void applyShockwave(vec4 shock, inout vec3 pos, inout float energyBoost) {
    if (shock.w <= 0.001) return;
    vec2 toP = pos.xy - shock.xy;
    float dist = length(toP);
    float ringRadius = shock.z * 6.8;
    float bandWidth = 0.85 + shock.z * 0.55;
    float ring = exp(-pow((dist - ringRadius) / bandWidth, 2.0));
    vec2 dir = dist > 0.001 ? toP / dist : vec2(1.0, 0.0);
    float push = ring * shock.w * 0.72;
    pos.xy += dir * push;
    pos.z += ring * shock.w * 0.55;
    energyBoost += ring * shock.w * 1.15;
  }

  void main() {
    vUv = uv;

    float handSide = aMeta.x;    // -1 left, +1 right
    float armProg = aMeta.y;     // 0 wrist -> 1 fingertip
    float ao = aMeta.z;
    float isDust = aMeta.w;

    vec3 basePos = aOffset;
    vec3 norm = normalize(aNormal);

    // 1. Hand reaching translation (hands glide in from edges toward fingertips)
    float slideOffset = (1.0 - uReach) * 2.85 * handSide;
    basePos.x += slideOffset;

    // Gentle organic Renaissance breathing & subtle finger float
    float breath = sin(uTime * 1.05 + handSide * 1.2) * 0.055;
    float waveY = sin(uTime * 1.35 + armProg * 3.2 + handSide) * 0.025 * armProg;
    basePos.y += breath + waveY;
    basePos.z += cos(uTime * 0.85 + armProg * 2.0) * 0.04;

    // Dust particles gently drift around the silhouette
    if (isDust > 0.5) {
      vec3 drift = vec3(
        sin(uTime * 0.7 + aRandom.x * 6.283),
        cos(uTime * 0.6 + aRandom.y * 6.283) + 0.15 * sin(uTime * 0.4 + aRandom.z * 6.28),
        sin(uTime * 0.5 + aRandom.w * 6.283)
      ) * 0.16;
      basePos += drift;
    }

    // 2. Particle Assembly (staggered convergence from scattered cloud into ASCII grid)
    float localAssemble = clamp((uAssembly * 1.35) - (1.0 - armProg) * 0.25 - aRandom.x * 0.22, 0.0, 1.0);
    localAssemble = localAssemble * localAssemble * (3.0 - 2.0 * localAssemble);
    float scatterAmt = 1.0 - localAssemble;

    vec3 scatterDir = normalize(vec3(
      (aRandom.x - 0.5) * 2.0 + handSide * 0.9,
      (aRandom.y - 0.5) * 2.0,
      (aRandom.z - 0.5) * 2.2
    ));
    vec3 pos = basePos + scatterDir * scatterAmt * (2.6 + aRandom.w * 3.8);
    // Subtle swirl while assembling
    float swirlAngle = scatterAmt * (aRandom.w - 0.5) * 2.4;
    float cs = cos(swirlAngle);
    float sn = sin(swirlAngle);
    vec2 relCenter = pos.xy - basePos.xy;
    pos.xy = basePos.xy + vec2(relCenter.x * cs - relCenter.y * sn, relCenter.x * sn + relCenter.y * cs);

    // 3. Interactive Pointer Repulsion & Swirl
    float pointerBoost = 0.0;
    if (uPointerActive > 0.001) {
      vec2 toPtr = pos.xy - uPointerPos.xy;
      float pDist = length(toPtr);
      float influence = exp(-pDist * pDist * 0.55) * uPointerActive;
      if (influence > 0.001) {
        vec2 pushDir = pDist > 0.001 ? toPtr / pDist : vec2(0.0, 1.0);
        vec2 tangent = vec2(-pushDir.y, pushDir.x);
        float velMag = min(length(uPointerVel), 1.8);
        pos.xy += pushDir * influence * (0.28 + velMag * 0.18);
        pos.xy += tangent * influence * 0.16 * (aRandom.z - 0.5) * 2.0;
        pos.xy += uPointerVel * influence * 0.22;
        pos.z += influence * 0.35;
        pointerBoost = influence * 0.65;
      }
    }

    // 4. Click / Tap Energy Shockwaves
    float shockBoost = 0.0;
    applyShockwave(uShock0, pos, shockBoost);
    applyShockwave(uShock1, pos, shockBoost);
    applyShockwave(uShock2, pos, shockBoost);

    // 5. Cinematic Center-Outward Disintegration (matching 00:16 of reference video)
    float disProg = 0.0;
    float disSpark = 0.0;
    if (uDisintegrate > 0.001) {
      float distFromCenter = length(basePos.xy);
      // Fingertips near center shatter first, wave sweeps outward across palms & wrists
      float delay = clamp(distFromCenter / 10.5, 0.0, 0.65) + aRandom.y * 0.18;
      disProg = clamp((uDisintegrate * 1.48) - delay, 0.0, 1.0);
      float disEase = disProg * disProg;

      vec3 outDir = normalize(vec3(
        basePos.x * 0.45 + (aRandom.x - 0.5) * 1.8,
        basePos.y * 0.55 + (aRandom.y - 0.5) * 1.8,
        (aRandom.z - 0.35) * 2.2
      ));
      vec3 curl = smoothNoise3(basePos * 0.55 + vec3(uTime * 0.65));
      pos += (outDir * 3.4 + curl * 2.6) * disEase;

      // Intense white-gold spark flare right as particles break loose
      disSpark = sin(clamp(disProg * 2.2, 0.0, 1.0) * 3.14159) * (0.65 + aRandom.w * 0.9);
    }

    // 6. Physically-inspired 3D Anatomical Lighting
    vec3 keyLightDir = normalize(vec3(0.05, 0.68, 0.73));
    float ndlKey = max(dot(norm, keyLightDir), 0.0);

    // Core energy point light at (0, 0.06, 0.5)
    vec3 corePos = vec3(0.0, 0.06, 0.55);
    vec3 toCore = corePos - pos;
    float coreDist = length(toCore);
    vec3 coreDir = toCore / max(coreDist, 0.001);
    float ndlCore = max(dot(norm, coreDir), 0.0);
    float coreAtten = 1.0 / (1.0 + 0.14 * coreDist * coreDist);
    float corePower = (0.55 + 0.95 * uEnergyBridge + 1.4 * uIgnitionBurst) * coreAtten;

    // View-space Fresnel rim light (gives iconic glowing gold silhouette contours)
    vec3 viewDir = normalize(cameraPosition - pos);
    float fresnel = pow(1.0 - max(dot(norm, viewDir), 0.0), 2.3);

    // Fingertip proximity glow (intense golden-white spark at reaching tips)
    float tipDistL = length(pos - (uLeftTip + vec3((1.0 - uReach) * -2.85, breath, 0.0)));
    float tipDistR = length(pos - (uRightTip + vec3((1.0 - uReach) * 2.85, breath, 0.0)));
    float tipDist = min(tipDistL, tipDistR);
    float tipGlow = exp(-tipDist * tipDist * 2.4) * (0.55 + 0.95 * uEnergyBridge + 1.2 * uIgnitionBurst);

    // Energy pulse traveling wrist (0) -> fingertip (1)
    float pulseBand = exp(-pow((armProg - uPulseWave) / 0.11, 2.0));
    float pulseGlow = pulseBand * (0.28 + 0.42 * uEnergyBridge) * (1.0 - isDust * 0.6);

    // Subtle specular highlight along raised knuckles & dorsal surfaces
    vec3 halfVec = normalize(keyLightDir + viewDir);
    float spec = pow(max(dot(norm, halfVec), 0.0), 14.0) * 0.55;

    float lum = (0.14 + ndlKey * 0.68 + spec) * ao
              + ndlCore * corePower * 0.95
              + fresnel * 0.42
              + tipGlow * 0.95
              + pulseGlow
              + pointerBoost * 0.55
              + shockBoost * 0.75
              + disSpark * 0.95;

    // Soften far wrist edge so forearms emerge seamlessly from pure black
    float wristFade = smoothstep(0.0, 0.18, armProg);
    lum *= mix(0.28, 1.0, wristFade);

    if (isDust > 0.5) {
      float twinkle = 0.5 + 0.5 * sin(uTime * (2.2 + aRandom.x * 3.0) + aRandom.y * 20.0);
      lum = (0.22 + 0.55 * twinkle + tipGlow * 0.6 + disSpark * 0.8) * (0.45 + 0.55 * uEnergyBridge);
    }

    vLuminance = clamp(lum, 0.0, 2.2);
    vHotGlow = clamp(tipGlow + pulseGlow * 0.75 + shockBoost + disSpark + uIgnitionBurst * coreAtten * 1.4, 0.0, 2.0);

    // Dynamic ASCII glyph selection mapped from surface luminance + live subtle character mutation
    float mutateRate = 1.6 + aRandom.z * 4.5 + (pulseGlow + shockBoost + disSpark) * 8.0;
    float mutateStep = floor(uTime * mutateRate + aRandom.w * 37.0);
    float jitter = (fract(sin(mutateStep * 127.1 + aRandom.x * 311.7) * 43758.5453) - 0.5) * 6.0;
    float baseGlyph = clamp(vLuminance * 0.82, 0.02, 0.99) * 61.0 + 2.0;
    vGlyphIndex = clamp(floor(baseGlyph + jitter), 1.0, 63.0);

    // Alpha visibility
    float assembleFade = smoothstep(0.0, 0.35, localAssemble);
    float disFade = 1.0 - smoothstep(0.58, 1.0, disProg);
    float dustScale = isDust > 0.5 ? 0.68 : 1.0;
    vAlpha = uGlobalAlpha * assembleFade * disFade * (isDust > 0.5 ? 0.65 : 1.0) * smoothstep(0.02, 0.14, vLuminance);

    // Camera-facing billboard quad with tall monospace aspect ratio (0.68 : 1.0)
    float scaleBoost = 1.0 + tipGlow * 0.18 + shockBoost * 0.22 + disSpark * 0.32 - disProg * 0.25;
    vec2 quadSize = vec2(uCharScale * 0.68, uCharScale * 1.0) * dustScale * max(scaleBoost, 0.35);

    vec4 mvCenter = modelViewMatrix * vec4(pos, 1.0);
    mvCenter.xy += position.xy * quadSize;

    gl_Position = projectionMatrix * mvCenter;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  precision highp float;

  uniform sampler2D uAtlas;
  uniform float uAtlasCols;
  uniform float uAtlasRows;

  varying vec2 vUv;
  varying float vLuminance;
  varying float vAlpha;
  varying float vGlyphIndex;
  varying float vHotGlow;

  void main() {
    if (vAlpha <= 0.004) discard;

    float idx = floor(vGlyphIndex + 0.5);
    float col = mod(idx, uAtlasCols);
    float row = floor(idx / uAtlasCols);

    // Slight inset avoids atlas cell bleeding
    vec2 insetUv = vUv * 0.88 + 0.06;
    vec2 atlasUv = vec2(
      (col + insetUv.x) / uAtlasCols,
      (row + (1.0 - insetUv.y)) / uAtlasRows
    );

    float glyphMask = texture2D(uAtlas, atlasUv).a;
    if (glyphMask < 0.08) discard;

    // Warm Renaissance gold palette: rich bronze -> warm amber -> luminous gold -> white-gold
    vec3 cBronze    = vec3(0.42, 0.19, 0.04);
    vec3 cAmber     = vec3(0.88, 0.50, 0.14);
    vec3 cGold      = vec3(1.00, 0.78, 0.38);
    vec3 cWhiteGold = vec3(1.00, 0.96, 0.84);

    float t = clamp(vLuminance * 1.15, 0.0, 1.7);
    vec3 color = mix(cBronze, cAmber, smoothstep(0.04, 0.44, t));
    color = mix(color, cGold, smoothstep(0.38, 0.88, t));
    color = mix(color, cWhiteGold, smoothstep(0.82, 1.42, t));

    // Hot white-gold boost for fingertips, energy pulses, shockwaves, and disintegration sparks
    color = mix(color, vec3(1.0, 0.98, 0.88), clamp(vHotGlow * 0.55, 0.0, 0.88));
    color *= (1.08 + vHotGlow * 0.82);

    float finalAlpha = glyphMask * vAlpha;
    gl_FragColor = vec4(color * finalAlpha, finalAlpha);
  }
`;

export interface AsciiHandsSystem {
  mesh: THREE.Mesh;
  particleCount: number;
  update: (
    time: number,
    timeline: TimelineState,
    pointerPos: THREE.Vector3,
    pointerVel: THREE.Vector2,
    pointerActive: number,
    shockwaves: ShockwaveUniform[],
  ) => void;
  dispose: () => void;
}

export function createAsciiHands(
  data: HandParticleData,
  atlas: AsciiAtlas,
): AsciiHandsSystem {
  const basePlane = new THREE.PlaneGeometry(1, 1);
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = basePlane.index;
  geometry.attributes.position = basePlane.attributes.position;
  geometry.attributes.uv = basePlane.attributes.uv;
  geometry.instanceCount = data.count;

  geometry.setAttribute('aOffset', new THREE.InstancedBufferAttribute(data.positions, 3));
  geometry.setAttribute('aNormal', new THREE.InstancedBufferAttribute(data.normals, 3));
  geometry.setAttribute('aRandom', new THREE.InstancedBufferAttribute(data.randoms, 4));
  geometry.setAttribute('aMeta', new THREE.InstancedBufferAttribute(data.meta, 4));

  // Large bounding sphere so instanced GPU displacements are never clipped
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 24);
  basePlane.dispose();

  const uniforms = {
    uAtlas: { value: atlas.texture },
    uAtlasCols: { value: atlas.cols },
    uAtlasRows: { value: atlas.rows },
    uTime: { value: 0 },
    uCharScale: { value: data.charScale },
    uAssembly: { value: 0 },
    uReach: { value: 0 },
    uEnergyBridge: { value: 0 },
    uIgnitionBurst: { value: 0 },
    uDisintegrate: { value: 0 },
    uGlobalAlpha: { value: 1 },
    uPulseWave: { value: 0 },
    uPointerPos: { value: new THREE.Vector3(999, 999, 0) },
    uPointerVel: { value: new THREE.Vector2(0, 0) },
    uPointerActive: { value: 0 },
    uShock0: { value: new THREE.Vector4(0, 0, 0, 0) },
    uShock1: { value: new THREE.Vector4(0, 0, 0, 0) },
    uShock2: { value: new THREE.Vector4(0, 0, 0, 0) },
    uLeftTip: { value: LEFT_FINGERTIP.clone() },
    uRightTip: { value: RIGHT_FINGERTIP.clone() },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });

  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;

  const update = (
    time: number,
    timeline: TimelineState,
    pointerPos: THREE.Vector3,
    pointerVel: THREE.Vector2,
    pointerActive: number,
    shockwaves: ShockwaveUniform[],
  ) => {
    uniforms.uTime.value = time;
    uniforms.uAssembly.value = timeline.assembly;
    uniforms.uReach.value = timeline.reach;
    uniforms.uEnergyBridge.value = timeline.energyBridge;
    uniforms.uIgnitionBurst.value = timeline.ignitionBurst;
    uniforms.uDisintegrate.value = timeline.disintegrate;
    uniforms.uGlobalAlpha.value = timeline.globalAlpha;
    uniforms.uPulseWave.value = timeline.pulseWave;

    uniforms.uPointerPos.value.copy(pointerPos);
    uniforms.uPointerVel.value.copy(pointerVel);
    uniforms.uPointerActive.value = pointerActive;

    const s0 = shockwaves[0];
    const s1 = shockwaves[1];
    const s2 = shockwaves[2];
    uniforms.uShock0.value.set(s0.x, s0.y, s0.age, s0.strength);
    uniforms.uShock1.value.set(s1.x, s1.y, s1.age, s1.strength);
    uniforms.uShock2.value.set(s2.x, s2.y, s2.age, s2.strength);
  };

  const dispose = () => {
    geometry.dispose();
    material.dispose();
  };

  return {
    mesh,
    particleCount: data.count,
    update,
    dispose,
  };
}
