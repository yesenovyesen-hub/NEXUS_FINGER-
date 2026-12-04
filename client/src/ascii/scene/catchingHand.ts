import * as THREE from 'three';
import { AsciiAtlas } from './asciiAtlas';
import { ShockwaveUniform } from './asciiHands';
import { CatchingHandParticleData } from './catchingHandGeometry';
import { RIGGED_HAND_BONE_COUNT } from './catchingHandMeshData';
import { TimelineState } from './timeline';

const VERTEX_SHADER = /* glsl */ `
  precision highp float;

  attribute vec3 aOffset;
  attribute vec3 aNormal;
  attribute vec4 aRandom;
  attribute vec4 aMeta;       // x: palmProgress, y: cupProximity, z: ao, w: isDust
  attribute vec4 aSkinIndex;  // 4 skeletal bone indices (0..25)
  attribute vec4 aSkinWeight; // 4 normalized skeletal bone weights

  uniform mat4 uBoneMatrices[${RIGGED_HAND_BONE_COUNT}];

  uniform float uTime;
  uniform float uCharScale;
  uniform float uAssembly;
  uniform float uEntry;
  uniform float uGrip;
  uniform float uImpactBurst;
  uniform float uDisintegrate;
  uniform float uAlpha;
  uniform vec3 uHandOffset;
  uniform vec3 uCorePos;

  uniform vec3 uPointerPos;
  uniform vec2 uPointerVel;
  uniform float uPointerActive;

  uniform vec4 uShock0;
  uniform vec4 uShock1;
  uniform vec4 uShock2;

  varying vec2 vUv;
  varying float vLuminance;
  varying float vAlpha;
  varying float vGlyphIndex;
  varying float vHotGlow;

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
    pos.xy += dir * ring * shock.w * 0.72;
    pos.z += ring * shock.w * 0.55;
    energyBoost += ring * shock.w * 0.95;
  }

  void main() {
    vUv = uv;

    if (uAlpha <= 0.002) {
      vAlpha = 0.0;
      gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
      return;
    }

    float palmProg = aMeta.x;
    float cupProx = aMeta.y;
    float ao = aMeta.z;
    float isDust = aMeta.w;

    // 1. True 26-bone GPU Linear Blend Skinning (forearm, wrist, palm, thumb & 4 articulated fingers)
    mat4 skinMat =
      aSkinWeight.x * uBoneMatrices[int(aSkinIndex.x)] +
      aSkinWeight.y * uBoneMatrices[int(aSkinIndex.y)] +
      aSkinWeight.z * uBoneMatrices[int(aSkinIndex.z)] +
      aSkinWeight.w * uBoneMatrices[int(aSkinIndex.w)];

    vec3 localPos = (skinMat * vec4(aOffset, 1.0)).xyz;
    vec3 norm = normalize(mat3(skinMat) * aNormal);

    // Subtle organic platinum particle shimmer across the living anatomical surface
    if (isDust < 0.5) {
      float flowDrift = sin(uTime * 1.45 - palmProg * 6.5 + aRandom.y * 6.283);
      localPos.xy += vec2(-0.008, 0.006 * flowDrift) * palmProg;
      localPos.z += cos(uTime * 1.05 - palmProg * 5.0 + aRandom.x * 6.283) * 0.018;
    }

    // 2. Natural diagonal entry along the right forearm axis + catch stage + physical recoil dip
    float entryRem = 1.0 - uEntry;
    vec3 entrySlide = vec3(3.65 * entryRem, -1.62 * entryRem, -0.45 * entryRem);
    vec3 basePos = localPos + entrySlide + uHandOffset;

    basePos.y += sin(uTime * 1.05 + palmProg * 2.1) * 0.032;
    basePos.z += cos(uTime * 0.85 + palmProg * 1.8) * 0.025;

    if (isDust > 0.5) {
      vec3 drift = vec3(
        sin(uTime * 0.75 + aRandom.x * 6.283),
        cos(uTime * 0.65 + aRandom.y * 6.283) + 0.16 * sin(uTime * 0.45 + aRandom.z * 6.28),
        sin(uTime * 0.55 + aRandom.w * 6.283)
      ) * 0.18;
      basePos += drift;
    }

    // 3. Organic particle assembly rising smoothly from scattered platinum embers
    float localAssemble = clamp((uAssembly * 1.35) - (1.0 - palmProg) * 0.24 - aRandom.x * 0.22, 0.0, 1.0);
    localAssemble = localAssemble * localAssemble * (3.0 - 2.0 * localAssemble);
    float scatterAmt = 1.0 - localAssemble;

    vec3 scatterDir = normalize(vec3(
      (aRandom.x - 0.5) * 2.0 + 0.55,
      (aRandom.y - 0.65) * 2.0,
      (aRandom.z - 0.5) * 2.2
    ));
    vec3 pos = basePos + scatterDir * scatterAmt * (2.4 + aRandom.w * 3.4);

    // 4. Interactive pointer repulsion & swirl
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
        pointerBoost = influence * 0.55;
      }
    }

    // 5. Energy shockwaves
    float shockBoost = 0.0;
    applyShockwave(uShock0, pos, shockBoost);
    applyShockwave(uShock1, pos, shockBoost);
    applyShockwave(uShock2, pos, shockBoost);

    // 6. Scene 4 gradual disintegration (palm dissolves first -> sweeps out to fingers & forearm)
    float disProg = 0.0;
    float disSpark = 0.0;
    if (uDisintegrate > 0.001) {
      float distFromCup = length(localPos.xy - vec2(0.2, -0.35));
      float delay = clamp(distFromCup / 10.5, 0.0, 0.58) + aRandom.y * 0.18;
      disProg = clamp((uDisintegrate * 1.48) - delay, 0.0, 1.0);
      float disEase = disProg * disProg;

      vec3 outDir = normalize(vec3(
        (aRandom.x - 0.5) * 1.9 + localPos.x * 0.16,
        0.75 + (aRandom.y - 0.2) * 1.6,
        (aRandom.z - 0.35) * 2.0
      ));
      vec3 curl = smoothNoise3(localPos * 0.55 + vec3(uTime * 0.65));
      pos += (outDir * 3.2 + curl * 2.5) * disEase;

      disSpark = sin(clamp(disProg * 2.2, 0.0, 1.0) * 3.14159) * (0.34 + aRandom.w * 0.44);
    }

    // 7. Volumetric 3D Platinum-Silver Anatomical Lighting
    vec3 keyLightDir = normalize(vec3(0.18, 0.58, 0.79));
    vec3 fillLightDir = normalize(vec3(-0.55, -0.20, 0.62));
    float ndlKey = max(dot(norm, keyLightDir), 0.0);
    float ndlFill = max(dot(norm, fillLightDir), 0.0);

    vec3 toCore = uCorePos - pos;
    float coreDist = length(toCore);
    vec3 coreDir = toCore / max(coreDist, 0.001);
    float ndlCore = max(dot(norm, coreDir), 0.0);
    float coreAtten = 1.0 / (1.0 + 0.16 * coreDist * coreDist);
    float corePower = (0.52 + 0.36 * uGrip + 0.72 * uImpactBurst) * coreAtten;

    // Physical apple-cavity contact shadow: when NEXUS rests inside the palm, the hollow palm
    // directly BEHIND the emblem drops into deep concave shadow so NEXUS reads razor-sharp
    // and the 4 foreground curled fingertips + arched thumb + palm heel pop with crisp 3D depth!
    float nearCatchY = exp(-pow((uCorePos.y - (uHandOffset.y + 0.06)) / 2.2, 2.0));
    float behindCore = smoothstep(0.12, 0.75, uCorePos.z - pos.z);
    float rCoreXY = length(pos.xy - uCorePos.xy);
    float appleInterior = 1.0 - smoothstep(0.62, 1.48, rCoreXY);
    float appleShadow = 1.0 - nearCatchY * behindCore * appleInterior * (1.0 - disProg) * 0.86;
    float appleAlphaMask = 1.0 - nearCatchY * behindCore * appleInterior * (1.0 - disProg) * 0.78;

    // Subtle crisp rim boost for foreground fingers/thumb wrapping around the NEXUS perimeter
    float fgFingerWrap = smoothstep(-0.20, 0.55, pos.z) * smoothstep(2.4, 0.9, rCoreXY);

    vec3 viewDir = normalize(cameraPosition - pos);
    float fresnel = pow(1.0 - max(dot(norm, viewDir), 0.0), 2.5);

    vec3 halfVec = normalize(keyLightDir + viewDir);
    float spec = pow(max(dot(norm, halfVec), 0.0), 18.0) * 0.44;

    float impactGlow = cupProx * uImpactBurst * 0.72 * appleShadow;
    float surfaceFlow = (0.5 + 0.5 * sin(palmProg * 11.0 - uTime * 2.0 + localPos.y * 1.4)) * 0.075;

    float lum = ((0.18 + ndlKey * 0.66 + ndlFill * 0.16 + spec + surfaceFlow) * ao
              + ndlCore * corePower * 0.78
              + fresnel * 0.34
              + fgFingerWrap * 0.24) * appleShadow
              + impactGlow
              + pointerBoost * 0.45
              + shockBoost * 0.58
              + disSpark * 0.52;

    float forearmFade = smoothstep(0.0, 0.20, palmProg);
    lum *= mix(0.30, 1.0, forearmFade);

    if (isDust > 0.5) {
      float twinkle = 0.5 + 0.5 * sin(uTime * (2.2 + aRandom.x * 3.0) + aRandom.y * 20.0);
      lum = (0.24 + 0.48 * twinkle + impactGlow * 0.5 + disSpark * 0.45) * appleShadow;
    }

    vLuminance = clamp(lum, 0.0, 1.65);
    vHotGlow = clamp(impactGlow + shockBoost + disSpark * 0.75 + uImpactBurst * coreAtten * 0.65 * appleShadow, 0.0, 1.35);

    float mutateRate = 1.4 + aRandom.z * 3.8 + (impactGlow + shockBoost + disSpark) * 6.5;
    float mutateStep = floor(uTime * mutateRate + palmProg * 6.0 + aRandom.w * 37.0);
    float jitter = (fract(sin(mutateStep * 127.1 + aRandom.x * 311.7) * 43758.5453) - 0.5) * 5.5;
    float baseGlyph = clamp(vLuminance * 0.80, 0.03, 0.99) * 61.0 + 2.0;
    vGlyphIndex = clamp(floor(baseGlyph + jitter), 1.0, 63.0);

    float assembleFade = smoothstep(0.0, 0.35, localAssemble);
    float disFade = 1.0 - smoothstep(0.58, 1.0, disProg);
    float dustScale = isDust > 0.5 ? 0.66 : 1.0;
    vAlpha = uAlpha * assembleFade * disFade * appleAlphaMask * (isDust > 0.5 ? 0.55 : 1.0) * smoothstep(0.02, 0.14, vLuminance);

    float scaleBoost = 1.0 + impactGlow * 0.16 + shockBoost * 0.18 + disSpark * 0.26 - disProg * 0.25;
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

    vec2 insetUv = vUv * 0.88 + 0.06;
    vec2 atlasUv = vec2(
      (col + insetUv.x) / uAtlasCols,
      (row + (1.0 - insetUv.y)) / uAtlasRows
    );

    float glyphMask = texture2D(uAtlas, atlasUv).a;
    if (glyphMask < 0.08) discard;

    vec3 cShadow    = vec3(0.271, 0.294, 0.333);
    vec3 cMidtone   = vec3(0.627, 0.659, 0.702);
    vec3 cPrimary   = vec3(0.898, 0.906, 0.922);
    vec3 cHighlight = vec3(1.000, 1.000, 1.000);

    float t = clamp(vLuminance * 1.06, 0.0, 1.55);
    vec3 color = mix(cShadow, cMidtone, smoothstep(0.08, 0.44, t));
    color = mix(color, cPrimary, smoothstep(0.40, 0.86, t));
    color = mix(color, cHighlight, smoothstep(0.82, 1.28, t));

    color = mix(color, cHighlight, clamp(vHotGlow * 0.48, 0.0, 0.82));
    color *= (1.02 + vHotGlow * 0.36);

    float finalAlpha = glyphMask * vAlpha;
    gl_FragColor = vec4(color * finalAlpha, finalAlpha);
  }
`;

export interface CatchingHandSystem {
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

export function createCatchingHand(
  data: CatchingHandParticleData,
  atlas: AsciiAtlas,
): CatchingHandSystem {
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
  geometry.setAttribute('aSkinIndex', new THREE.InstancedBufferAttribute(data.skinIndices, 4));
  geometry.setAttribute('aSkinWeight', new THREE.InstancedBufferAttribute(data.skinWeights, 4));

  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -18, 0), 34);
  basePlane.dispose();

  const boneMatrices: THREE.Matrix4[] = Array.from(
    { length: RIGGED_HAND_BONE_COUNT },
    () => new THREE.Matrix4(),
  );
  data.rig.evaluate(0, 0, 0, boneMatrices);

  const uniforms = {
    uAtlas: { value: atlas.texture },
    uAtlasCols: { value: atlas.cols },
    uAtlasRows: { value: atlas.rows },
    uBoneMatrices: { value: boneMatrices },
    uTime: { value: 0 },
    uCharScale: { value: data.charScale },
    uAssembly: { value: 0 },
    uEntry: { value: 0 },
    uGrip: { value: 0 },
    uImpactBurst: { value: 0 },
    uDisintegrate: { value: 0 },
    uAlpha: { value: 0 },
    uHandOffset: { value: new THREE.Vector3(0, -18.0, 0) },
    uCorePos: { value: new THREE.Vector3(0, -18.0, 0.55) },
    uPointerPos: { value: new THREE.Vector3(999, 999, 0) },
    uPointerVel: { value: new THREE.Vector2(0, 0) },
    uPointerActive: { value: 0 },
    uShock0: { value: new THREE.Vector4(0, 0, 0, 0) },
    uShock1: { value: new THREE.Vector4(0, 0, 0, 0) },
    uShock2: { value: new THREE.Vector4(0, 0, 0, 0) },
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
    mesh.visible = timeline.catchAlpha > 0.002;
    if (!mesh.visible) return;

    // Solve real-time 26-bone anatomical FK skeleton on CPU (< 0.03 ms) -> GPU LBS uniforms
    data.rig.evaluate(time, timeline.catchGrip, timeline.catchWristFlex, boneMatrices);

    uniforms.uTime.value = time;
    uniforms.uAssembly.value = timeline.catchAssembly;
    uniforms.uEntry.value = timeline.catchEntry;
    uniforms.uGrip.value = timeline.catchGrip;
    uniforms.uImpactBurst.value = timeline.catchImpactBurst;
    uniforms.uDisintegrate.value = timeline.catchDisintegrate;
    uniforms.uAlpha.value = timeline.catchAlpha;
    uniforms.uHandOffset.value.set(0, timeline.catchBaseY + timeline.catchRecoilY, 0);
    uniforms.uCorePos.value.set(timeline.nexusX, timeline.nexusY + 0.06, 0.55);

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
