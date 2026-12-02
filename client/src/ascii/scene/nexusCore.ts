import * as THREE from 'three';
import { LEFT_FINGERTIP, RIGHT_FINGERTIP } from './handGeometry';
import { TimelineState } from './timeline';

function createNexusWordmarkTexture(): THREE.CanvasTexture {
  const width = 2048;
  const height = 512;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to create NEXUS wordmark canvas');

  ctx.clearRect(0, 0, width, height);

  const letters = ['N', 'E', 'X', 'U', 'S'];
  const fontSize = 168;
  ctx.font = `600 ${fontSize}px "Orbitron", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const spacing = 292;
  const startX = width * 0.5 - ((letters.length - 1) * spacing) * 0.5;
  const cy = height * 0.52;

  // Soft warm gold outer glow pass
  ctx.save();
  ctx.shadowColor = 'rgba(255, 198, 108, 0.95)';
  ctx.shadowBlur = 42;
  ctx.fillStyle = '#ffd999';
  for (let i = 0; i < letters.length; i++) {
    ctx.fillText(letters[i], startX + i * spacing, cy);
  }
  ctx.restore();

  // Razor-sharp luminous white-gold core pass
  const grad = ctx.createLinearGradient(0, cy - 80, 0, cy + 80);
  grad.addColorStop(0.0, '#ffffff');
  grad.addColorStop(0.45, '#fff6df');
  grad.addColorStop(1.0, '#f7d598');
  ctx.fillStyle = grad;
  for (let i = 0; i < letters.length; i++) {
    ctx.fillText(letters[i], startX + i * spacing, cy);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function createCircularHudTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Failed to create HUD canvas');

  ctx.clearRect(0, 0, size, size);
  const cx = size * 0.5;
  const cy = size * 0.5;

  // Outer ultra-fine hairline ring
  ctx.strokeStyle = 'rgba(255, 206, 132, 0.42)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, 455, 0, Math.PI * 2);
  ctx.stroke();

  // Secondary ring with subtle dotted segments
  ctx.strokeStyle = 'rgba(255, 196, 112, 0.32)';
  ctx.lineWidth = 1.4;
  ctx.setLineDash([4, 10]);
  ctx.beginPath();
  ctx.arc(cx, cy, 420, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Mid concentric rings
  const radii = [368, 336, 290, 260];
  radii.forEach((r, idx) => {
    ctx.strokeStyle = idx % 2 === 0 ? 'rgba(255, 204, 128, 0.34)' : 'rgba(240, 170, 86, 0.22)';
    ctx.lineWidth = idx === 0 ? 1.8 : 1.1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  });

  // 72 precision radial ticks around the HUD perimeter
  for (let i = 0; i < 72; i++) {
    const angle = (i / 72) * Math.PI * 2;
    const isMajor = i % 6 === 0;
    const isCardinal = i % 18 === 0;
    const r0 = isCardinal ? 305 : isMajor ? 336 : 352;
    const r1 = isCardinal ? 455 : isMajor ? 395 : 374;

    ctx.strokeStyle = isCardinal
      ? 'rgba(255, 228, 174, 0.65)'
      : isMajor
        ? 'rgba(255, 198, 120, 0.42)'
        : 'rgba(240, 170, 86, 0.24)';
    ctx.lineWidth = isCardinal ? 2.0 : isMajor ? 1.4 : 1.0;

    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
    ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
    ctx.stroke();
  }

  // Subtle glowing arc highlights on opposite quadrants
  ctx.strokeStyle = 'rgba(255, 226, 168, 0.55)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(cx, cy, 396, -0.55, 0.35);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 396, Math.PI - 0.55, Math.PI + 0.35);
  ctx.stroke();

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const ORBITAL_RING_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ORBITAL_RING_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uReveal;
  uniform float uSpeed;
  uniform float uPhase;
  varying vec2 vUv;

  void main() {
    // Traveling bright energy comet along the torus circumference (vUv.x)
    float head = fract(vUv.x - uTime * uSpeed + uPhase);
    float comet = pow(1.0 - head, 5.5) * 1.4 + pow(1.0 - fract(head + 0.5), 4.0) * 0.75;
    float baseRing = 0.24 + 0.14 * sin(vUv.x * 6.28318 * 2.0 + uTime * 2.0);

    // Soft tube cross-section glow (vUv.y)
    float tubeCore = exp(-pow((vUv.y - 0.5) * 3.4, 2.0));

    float intensity = (baseRing + comet) * tubeCore * uReveal;
    vec3 gold = vec3(1.0, 0.74, 0.34);
    vec3 hot = vec3(1.0, 0.97, 0.88);
    vec3 color = mix(gold, hot, clamp(comet * 0.65, 0.0, 1.0));

    gl_FragColor = vec4(color * intensity * 1.35, clamp(intensity, 0.0, 1.0));
  }
`;

const CROSSHAIR_FLARE_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CROSSHAIR_FLARE_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uIntensity;
  uniform float uBurst;
  varying vec2 vUv;

  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);

    // Sharp vertical anamorphic flare (peaks above and below NEXUS, softer right behind letters)
    float centerMask = smoothstep(0.06, 0.24, abs(p.y));
    float vRay = exp(-abs(p.x) * 80.0) * exp(-abs(p.y) * 2.3) * (0.35 + 0.65 * centerMask);
    float hRay = exp(-abs(p.y) * 70.0) * exp(-abs(p.x) * 2.8) * 0.28;

    // Subtle radiant core glow (bright on ignition burst, restrained during steady display so NEXUS stays razor-sharp)
    float core = exp(-r * r * 18.0) * (0.14 + uBurst * 1.45);
    float halo = exp(-r * r * 4.2) * (0.10 + uBurst * 0.65);

    // Expanding burst ring during ignition
    float burstRing = exp(-pow((r - (1.0 - uBurst) * 0.85) * 14.0, 2.0)) * uBurst * 0.85;

    float shimmer = 0.94 + 0.06 * sin(uTime * 3.2);
    float lum = (vRay + hRay + core + halo + burstRing) * uIntensity * shimmer;

    vec3 warmGold = vec3(1.0, 0.72, 0.30);
    vec3 whiteGold = vec3(1.0, 0.96, 0.85);
    vec3 color = mix(warmGold, whiteGold, clamp(lum * 0.75, 0.0, 1.0));

    gl_FragColor = vec4(color * lum, clamp(lum, 0.0, 1.0));
  }
`;

const LOGO_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const LOGO_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform sampler2D uMap;
  uniform float uReveal;
  uniform float uBurst;
  uniform float uTime;
  varying vec2 vUv;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.01) discard;

    // Center-outward energy reveal mask
    float distCenter = abs(vUv.x - 0.5) * 2.0;
    float revealEdge = smoothstep(uReveal * 1.25, uReveal * 1.25 - 0.28, distCenter);
    float alpha = tex.a * revealEdge * smoothstep(0.0, 0.25, uReveal);

    // Subtle traveling sheen across NEXUS letters
    float sheenPos = fract(uTime * 0.22) * 1.6 - 0.3;
    float sheen = exp(-pow((vUv.x - sheenPos) * 7.0, 2.0)) * 0.35;

    vec3 color = tex.rgb * (1.05 + sheen + uBurst * 0.9);
    gl_FragColor = vec4(color * alpha, alpha);
  }
`;

const SPARKS_VERTEX = /* glsl */ `
  precision highp float;
  attribute vec4 aSeed; // x: t along bridge or orbit angle, y: radius/amp, z: speed, w: type (0=bridge, 1=core spark)

  uniform float uTime;
  uniform float uBridge;
  uniform float uReveal;
  uniform float uBurst;
  uniform float uDisintegrate;
  uniform float uReach;
  uniform vec3 uLeftTip;
  uniform vec3 uRightTip;

  varying float vAlpha;
  varying float vHot;

  void main() {
    float type = aSeed.w;
    vec3 pos;
    float size = 1.0;

    if (type < 0.5) {
      // Undulating energy stream connecting left fingertip -> right fingertip
      float t = fract(aSeed.x + uTime * (0.28 + aSeed.z * 0.22));
      vec3 leftP = uLeftTip + vec3((1.0 - uReach) * -2.85, sin(uTime * 1.05 - 1.2) * 0.055, 0.0);
      vec3 rightP = uRightTip + vec3((1.0 - uReach) * 2.85, sin(uTime * 1.05 + 1.2) * 0.055, 0.0);

      pos = mix(leftP, rightP, t);
      float arcEnv = sin(t * 3.14159);
      float waveY = sin(t * 9.5 - uTime * 4.5 + aSeed.y * 6.28) * 0.22 * arcEnv;
      float waveZ = cos(t * 7.5 + uTime * 3.8 + aSeed.y * 6.28) * 0.18 * arcEnv;
      float spread = (aSeed.y - 0.5) * 0.22 * arcEnv;

      pos.y += waveY + spread + 0.20 * arcEnv;
      pos.z += waveZ + 0.06;

      vAlpha = arcEnv * uBridge * (0.45 + 0.55 * sin(uTime * 6.0 + aSeed.x * 20.0));
      vHot = 0.65 + 0.35 * arcEnv + uBurst;
      size = (2.2 + aSeed.z * 3.0) * (0.7 + 0.5 * arcEnv);
    } else {
      // Orbiting & exploding golden sparks around the NEXUS core
      float angle = aSeed.x * 6.28318 + uTime * (0.18 + aSeed.z * 0.35);
      float baseRadius = 0.65 + aSeed.y * 2.1;
      float burstPush = uBurst * 1.35 + uDisintegrate * uDisintegrate * 5.8;
      float r = baseRadius + burstPush * (0.5 + aSeed.z);

      pos = vec3(
        cos(angle) * r * 1.15,
        sin(angle) * r * 0.85 + sin(uTime * 0.9 + aSeed.x * 12.0) * 0.14,
        sin(angle * 2.0 + uTime * 0.7) * 0.65 + (aSeed.z - 0.5) * burstPush * 1.2
      );

      float twinkle = 0.45 + 0.55 * sin(uTime * (3.0 + aSeed.z * 5.0) + aSeed.x * 31.0);
      float disFade = 1.0 - smoothstep(0.62, 1.0, uDisintegrate);
      vAlpha = twinkle * max(uReveal, uBridge * 0.7) * disFade;
      vHot = 0.45 + uBurst * 0.8 + uDisintegrate * 0.8;
      size = 1.8 + aSeed.z * 3.4 + uBurst * 2.2;
    }

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp(size * (14.0 / max(-mvPos.z, 1.0)), 1.5, 14.0);
  }
`;

const SPARKS_FRAGMENT = /* glsl */ `
  precision highp float;
  varying float vAlpha;
  varying float vHot;

  void main() {
    if (vAlpha <= 0.005) discard;
    vec2 c = gl_PointCoord - 0.5;
    float d = length(c) * 2.0;
    if (d > 1.0) discard;

    float glow = exp(-d * d * 4.5);
    vec3 gold = vec3(1.0, 0.74, 0.32);
    vec3 hot = vec3(1.0, 0.97, 0.88);
    vec3 col = mix(gold, hot, clamp(vHot * 0.65, 0.0, 1.0));

    gl_FragColor = vec4(col * glow * 1.35, glow * vAlpha);
  }
`;

export interface NexusCoreSystem {
  group: THREE.Group;
  update: (time: number, timeline: TimelineState) => void;
  dispose: () => void;
}

export function createNexusCore(): NexusCoreSystem {
  const group = new THREE.Group();
  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Crisp NEXUS Wordmark with subtle contrast backdrop so rings never wash out letters
  const backdropGeo = new THREE.PlaneGeometry(3.4, 0.72);
  const backdropMat = new THREE.ShaderMaterial({
    vertexShader: LOGO_VERTEX,
    fragmentShader: /* glsl */ `
      precision highp float;
      uniform float uReveal;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float falloff = exp(-dot(p * vec2(1.1, 1.6), p * vec2(1.1, 1.6)) * 2.6);
        gl_FragColor = vec4(0.0, 0.0, 0.0, falloff * 0.76 * uReveal);
      }
    `,
    uniforms: { uReveal: { value: 0 } },
    transparent: true,
    depthWrite: false,
  });
  const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
  backdropMesh.position.set(0, -0.02, 0.30);
  group.add(backdropMesh);
  disposables.push(backdropGeo, backdropMat);

  const logoTex = createNexusWordmarkTexture();
  disposables.push(logoTex);
  const logoGeo = new THREE.PlaneGeometry(3.45, 0.86);
  const logoUniforms = {
    uMap: { value: logoTex },
    uReveal: { value: 0 },
    uBurst: { value: 0 },
    uTime: { value: 0 },
  };
  const logoMat = new THREE.ShaderMaterial({
    vertexShader: LOGO_VERTEX,
    fragmentShader: LOGO_FRAGMENT,
    uniforms: logoUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const logoMesh = new THREE.Mesh(logoGeo, logoMat);
  logoMesh.position.set(0, -0.02, 0.38);
  group.add(logoMesh);
  disposables.push(logoGeo, logoMat);

  // 2. Two Independent 3D Luminous Orbital Rings
  const ringGeo1 = new THREE.TorusGeometry(1.18, 0.028, 16, 128);
  const ringUniforms1 = {
    uTime: { value: 0 },
    uReveal: { value: 0 },
    uSpeed: { value: 0.24 },
    uPhase: { value: 0.0 },
  };
  const ringMat1 = new THREE.ShaderMaterial({
    vertexShader: ORBITAL_RING_VERTEX,
    fragmentShader: ORBITAL_RING_FRAGMENT,
    uniforms: ringUniforms1,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const ring1 = new THREE.Mesh(ringGeo1, ringMat1);
  ring1.position.set(0, 0.02, 0.12);
  ring1.rotation.set(1.12, 0.42, -0.46);
  group.add(ring1);
  disposables.push(ringGeo1, ringMat1);

  const ringGeo2 = new THREE.TorusGeometry(1.38, 0.016, 12, 128);
  const ringUniforms2 = {
    uTime: { value: 0 },
    uReveal: { value: 0 },
    uSpeed: { value: -0.17 },
    uPhase: { value: 0.55 },
  };
  const ringMat2 = new THREE.ShaderMaterial({
    vertexShader: ORBITAL_RING_VERTEX,
    fragmentShader: ORBITAL_RING_FRAGMENT,
    uniforms: ringUniforms2,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const ring2 = new THREE.Mesh(ringGeo2, ringMat2);
  ring2.position.set(0, 0.02, 0.04);
  ring2.rotation.set(1.24, -0.35, 0.32);
  group.add(ring2);
  disposables.push(ringGeo2, ringMat2);

  // 3. Precision Circular HUD Interface (dual counter-rotating layers)
  const hudTex = createCircularHudTexture();
  disposables.push(hudTex);

  const hudGeo = new THREE.PlaneGeometry(3.55, 3.55);
  const hudMatOuter = new THREE.MeshBasicMaterial({
    map: hudTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: new THREE.Color('#ffcf86'),
  });
  const hudOuter = new THREE.Mesh(hudGeo, hudMatOuter);
  hudOuter.position.set(0, 0.02, -0.18);
  group.add(hudOuter);

  const hudGeoInner = new THREE.PlaneGeometry(2.55, 2.55);
  const hudMatInner = new THREE.MeshBasicMaterial({
    map: hudTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: new THREE.Color('#f5b462'),
  });
  const hudInner = new THREE.Mesh(hudGeoInner, hudMatInner);
  hudInner.position.set(0, 0.02, -0.12);
  group.add(hudInner);
  disposables.push(hudGeo, hudMatOuter, hudGeoInner, hudMatInner);

  // 4. Central Crosshair Anamorphic Lens Flare & Energy Core
  const flareGeo = new THREE.PlaneGeometry(4.4, 4.4);
  const flareUniforms = {
    uTime: { value: 0 },
    uIntensity: { value: 0 },
    uBurst: { value: 0 },
  };
  const flareMat = new THREE.ShaderMaterial({
    vertexShader: CROSSHAIR_FLARE_VERTEX,
    fragmentShader: CROSSHAIR_FLARE_FRAGMENT,
    uniforms: flareUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const flareMesh = new THREE.Mesh(flareGeo, flareMat);
  flareMesh.position.set(0, 0.02, 0.06);
  group.add(flareMesh);
  disposables.push(flareGeo, flareMat);

  // 5. Fingertip Energy Bridge + Orbiting Golden Sparks
  const bridgeCount = 220;
  const sparkCount = 340;
  const totalSparks = bridgeCount + sparkCount;
  const sparkPositions = new Float32Array(totalSparks * 3);
  const sparkSeeds = new Float32Array(totalSparks * 4);

  for (let i = 0; i < totalSparks; i++) {
    const isBridge = i < bridgeCount;
    sparkSeeds[i * 4 + 0] = Math.random();
    sparkSeeds[i * 4 + 1] = Math.random();
    sparkSeeds[i * 4 + 2] = Math.random();
    sparkSeeds[i * 4 + 3] = isBridge ? 0.0 : 1.0;
  }

  const sparksGeo = new THREE.BufferGeometry();
  sparksGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  sparksGeo.setAttribute('aSeed', new THREE.BufferAttribute(sparkSeeds, 4));
  sparksGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 16);

  const sparksUniforms = {
    uTime: { value: 0 },
    uBridge: { value: 0 },
    uReveal: { value: 0 },
    uBurst: { value: 0 },
    uDisintegrate: { value: 0 },
    uReach: { value: 0 },
    uLeftTip: { value: LEFT_FINGERTIP.clone() },
    uRightTip: { value: RIGHT_FINGERTIP.clone() },
  };

  const sparksMat = new THREE.ShaderMaterial({
    vertexShader: SPARKS_VERTEX,
    fragmentShader: SPARKS_FRAGMENT,
    uniforms: sparksUniforms,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });

  const sparksPoints = new THREE.Points(sparksGeo, sparksMat);
  sparksPoints.frustumCulled = false;
  group.add(sparksPoints);
  disposables.push(sparksGeo, sparksMat);

  const update = (time: number, timeline: TimelineState) => {
    const reveal = timeline.nexusReveal;
    const burst = timeline.ignitionBurst;
    const bridge = timeline.energyBridge;

    // Wordmark reveal & subtle scale settle
    backdropMat.uniforms.uReveal.value = reveal;
    logoUniforms.uTime.value = time;
    logoUniforms.uReveal.value = reveal;
    logoUniforms.uBurst.value = burst;
    const logoScale = 0.94 + 0.06 * reveal + burst * 0.04;
    logoMesh.scale.setScalar(logoScale);
    backdropMesh.scale.setScalar(logoScale);

    // Independent 3D orbital ring rotations
    ringUniforms1.uTime.value = time;
    ringUniforms1.uReveal.value = reveal * 0.95 + burst * 0.5;
    ring1.rotation.z = -0.46 + Math.sin(time * 0.35) * 0.09;
    ring1.rotation.y = 0.42 + Math.cos(time * 0.28) * 0.14;
    ring1.scale.setScalar(0.88 + 0.12 * reveal + burst * 0.08);

    ringUniforms2.uTime.value = time;
    ringUniforms2.uReveal.value = reveal * 0.65 + burst * 0.35;
    ring2.rotation.z = 0.32 - Math.cos(time * 0.26) * 0.12;
    ring2.rotation.x = 1.24 + Math.sin(time * 0.22) * 0.10;
    ring2.scale.setScalar(0.86 + 0.14 * reveal + burst * 0.10);

    // Counter-rotating circular HUD
    hudOuter.rotation.z = time * 0.055;
    hudMatOuter.opacity = reveal * 0.72;
    hudOuter.scale.setScalar(0.92 + 0.08 * reveal);

    hudInner.rotation.z = -time * 0.085;
    hudMatInner.opacity = reveal * 0.48;
    hudInner.scale.setScalar(0.90 + 0.10 * reveal);

    // Crosshair flare & energy core
    flareUniforms.uTime.value = time;
    flareUniforms.uIntensity.value = Math.max(reveal * 0.85, bridge * 0.55);
    flareUniforms.uBurst.value = burst;

    // Energy stream & sparks
    sparksUniforms.uTime.value = time;
    sparksUniforms.uBridge.value = bridge;
    sparksUniforms.uReveal.value = reveal;
    sparksUniforms.uBurst.value = burst;
    sparksUniforms.uDisintegrate.value = timeline.disintegrate;
    sparksUniforms.uReach.value = timeline.reach;
  };

  const dispose = () => {
    for (const item of disposables) {
      item.dispose();
    }
  };

  return { group, update, dispose };
}
