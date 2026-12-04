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

  // Soft silver-platinum outer glow pass (restrained, no blowout)
  ctx.save();
  ctx.shadowColor = 'rgba(229, 231, 235, 0.72)';
  ctx.shadowBlur = 32;
  ctx.fillStyle = '#e5e7eb';
  for (let i = 0; i < letters.length; i++) {
    ctx.fillText(letters[i], startX + i * spacing, cy);
  }
  ctx.restore();

  // Razor-sharp pure platinum-white core pass
  const grad = ctx.createLinearGradient(0, cy - 80, 0, cy + 80);
  grad.addColorStop(0.0, '#ffffff');
  grad.addColorStop(0.5, '#e5e7eb');
  grad.addColorStop(1.0, '#a0a8b3');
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

  // Outer ultra-fine platinum hairline ring
  ctx.strokeStyle = 'rgba(229, 231, 235, 0.36)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 455, 0, Math.PI * 2);
  ctx.stroke();

  // Secondary dotted silver ring
  ctx.strokeStyle = 'rgba(160, 168, 179, 0.28)';
  ctx.lineWidth = 1.3;
  ctx.setLineDash([4, 10]);
  ctx.beginPath();
  ctx.arc(cx, cy, 420, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // Concentric precision rings
  const radii = [368, 336, 290, 260];
  radii.forEach((r, idx) => {
    ctx.strokeStyle = idx % 2 === 0 ? 'rgba(229, 231, 235, 0.28)' : 'rgba(160, 168, 179, 0.18)';
    ctx.lineWidth = idx === 0 ? 1.6 : 1.0;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  });

  // 72 precision radial ticks
  for (let i = 0; i < 72; i++) {
    const angle = (i / 72) * Math.PI * 2;
    const isMajor = i % 6 === 0;
    const isCardinal = i % 18 === 0;
    const r0 = isCardinal ? 305 : isMajor ? 336 : 352;
    const r1 = isCardinal ? 455 : isMajor ? 395 : 374;

    ctx.strokeStyle = isCardinal
      ? 'rgba(255, 255, 255, 0.56)'
      : isMajor
        ? 'rgba(229, 231, 235, 0.34)'
        : 'rgba(160, 168, 179, 0.20)';
    ctx.lineWidth = isCardinal ? 1.8 : isMajor ? 1.3 : 1.0;

    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * r0, cy + Math.sin(angle) * r0);
    ctx.lineTo(cx + Math.cos(angle) * r1, cy + Math.sin(angle) * r1);
    ctx.stroke();
  }

  // Opposite quadrant platinum arc accents
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.lineWidth = 2.2;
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
    float head = fract(vUv.x - uTime * uSpeed + uPhase);
    float comet = pow(1.0 - head, 5.5) * 1.15 + pow(1.0 - fract(head + 0.5), 4.2) * 0.58;
    float baseRing = 0.20 + 0.10 * sin(vUv.x * 6.28318 * 2.0 + uTime * 2.0);
    float tubeCore = exp(-pow((vUv.y - 0.5) * 3.5, 2.0));

    float intensity = (baseRing + comet) * tubeCore * uReveal;
    vec3 silver = vec3(0.66, 0.69, 0.74);
    vec3 platinum = vec3(1.0, 1.0, 1.0);
    vec3 color = mix(silver, platinum, clamp(comet * 0.7, 0.0, 1.0));

    gl_FragColor = vec4(color * intensity * 1.12, clamp(intensity, 0.0, 1.0));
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

    float centerMask = smoothstep(0.06, 0.24, abs(p.y));
    float vRay = exp(-abs(p.x) * 85.0) * exp(-abs(p.y) * 2.4) * (0.30 + 0.70 * centerMask);
    float hRay = exp(-abs(p.y) * 76.0) * exp(-abs(p.x) * 2.9) * 0.24;

    float core = exp(-r * r * 18.0) * (0.10 + uBurst * 0.92);
    float halo = exp(-r * r * 4.5) * (0.07 + uBurst * 0.40);
    float burstRing = exp(-pow((r - (1.0 - uBurst) * 0.85) * 14.0, 2.0)) * uBurst * 0.55;

    float shimmer = 0.95 + 0.05 * sin(uTime * 3.2);
    float lum = (vRay + hRay + core + halo + burstRing) * uIntensity * shimmer;

    vec3 silver = vec3(0.627, 0.659, 0.702);
    vec3 white = vec3(1.0, 1.0, 1.0);
    vec3 color = mix(silver, white, clamp(lum * 0.8, 0.0, 1.0));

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

    float distCenter = abs(vUv.x - 0.5) * 2.0;
    float revealEdge = smoothstep(uReveal * 1.25, uReveal * 1.25 - 0.28, distCenter);
    float alpha = tex.a * revealEdge * smoothstep(0.0, 0.25, uReveal);

    float sheenPos = fract(uTime * 0.20) * 1.6 - 0.3;
    float sheen = exp(-pow((vUv.x - sheenPos) * 7.0, 2.0)) * 0.26;

    vec3 color = tex.rgb * (1.0 + sheen + uBurst * 0.45);
    gl_FragColor = vec4(color * alpha, alpha);
  }
`;

const SPARKS_VERTEX = /* glsl */ `
  precision highp float;
  // type: 0 = fingertip energy bridge, 1 = orbiting core sparks, 2 = luminous falling comet trail, 3 = world-fixed parallax depth motes
  attribute vec4 aSeed;

  uniform float uTime;
  uniform float uBridge;
  uniform float uReveal;
  uniform float uBurst;
  uniform float uReach;
  uniform float uFallSpeed;
  uniform float uImpactBurst;
  uniform float uCameraY;
  uniform float uNexusY;
  uniform vec3 uLeftTip;
  uniform vec3 uRightTip;

  varying float vAlpha;
  varying float vHot;

  void main() {
    float type = aSeed.w;
    vec3 pos;
    float size = 1.0;

    if (type < 0.5) {
      // 0: Undulating platinum energy stream connecting left fingertip -> right fingertip
      float t = fract(aSeed.x + uTime * (0.30 + aSeed.z * 0.24));
      vec3 leftP = uLeftTip + vec3((1.0 - uReach) * -4.65, sin(uTime * 0.96 - 1.35) * 0.062, 0.0);
      vec3 rightP = uRightTip + vec3((1.0 - uReach) * 4.65, sin(uTime * 1.08 + 1.35) * 0.062, 0.0);

      pos = mix(leftP, rightP, t);
      float arcEnv = sin(t * 3.14159);
      float waveY = sin(t * 9.5 - uTime * 4.5 + aSeed.y * 6.28) * 0.22 * arcEnv;
      float waveZ = cos(t * 7.5 + uTime * 3.8 + aSeed.y * 6.28) * 0.18 * arcEnv;
      float spread = (aSeed.y - 0.5) * 0.20 * arcEnv;

      pos.y += waveY + spread + 0.16 * arcEnv;
      pos.z += waveZ + 0.06;

      vAlpha = arcEnv * uBridge * (0.42 + 0.58 * sin(uTime * 6.0 + aSeed.x * 20.0));
      vHot = 0.65 + 0.35 * arcEnv + uBurst * 0.6;
      size = (2.1 + aSeed.z * 2.8) * (0.7 + 0.5 * arcEnv);
    } else if (type < 1.5) {
      // 1: Orbiting platinum sparks around the NEXUS core
      float angle = aSeed.x * 6.28318 + uTime * (0.18 + aSeed.z * 0.35);
      float baseRadius = 0.68 + aSeed.y * 2.05;
      float burstPush = (uBurst + uImpactBurst * 0.95) * 1.45;
      float r = baseRadius + burstPush * (0.5 + aSeed.z);

      pos = vec3(
        cos(angle) * r * 1.15,
        sin(angle) * r * 0.85 + sin(uTime * 0.9 + aSeed.x * 12.0) * 0.14,
        sin(angle * 2.0 + uTime * 0.7) * 0.65 + (aSeed.z - 0.5) * burstPush * 1.1
      );

      float twinkle = 0.45 + 0.55 * sin(uTime * (3.0 + aSeed.z * 5.0) + aSeed.x * 31.0);
      vAlpha = twinkle * uReveal * 0.78;
      vHot = 0.40 + (uBurst + uImpactBurst) * 0.65;
      size = 1.7 + aSeed.z * 3.0 + (uBurst + uImpactBurst) * 1.8;
    } else if (type < 2.5) {
      // 2: Dedicated luminous falling comet trail streaming UPWARD behind NEXUS under gravity!
      float speedMask = smoothstep(0.03, 0.28, uFallSpeed);
      float life = fract(aSeed.x + uTime * (0.55 + aSeed.z * 0.75));
      float trailLen = 2.2 + uFallSpeed * 6.2;
      float radialAngle = aSeed.y * 6.28318 + uTime * 0.8;
      // Tapered luminous wake: tight around NEXUS, gently fanning outward behind it
      float spreadR = mix(0.28, 1.35, pow(life, 0.75)) * (0.35 + aSeed.z * 0.85);
      float spiral = sin(life * 8.0 - uTime * 5.0 + aSeed.y * 6.28) * 0.14 * life;

      pos = vec3(
        cos(radialAngle) * spreadR + spiral,
        life * trailLen + 0.15,
        sin(radialAngle) * spreadR * 0.65
      );

      float headFade = smoothstep(0.0, 0.08, life);
      float tailFade = pow(1.0 - life, 1.45);
      vAlpha = speedMask * headFade * tailFade * (0.55 + 0.45 * aSeed.z);
      vHot = (1.0 - life * 0.75) * speedMask;
      size = (1.9 + aSeed.z * 3.4) * (1.15 - life * 0.65);
    } else {
      // 3: Subtle world-fixed ambient depth motes (mod 18 divides 36 exactly -> seamless loop!)
      // Streaks smoothly upward past camera during Scene 2 & Scene 4 falls so descent is unmistakable
      float worldX = (aSeed.x - 0.5) * 20.0;
      float baseWorldY = aSeed.y * 18.0;
      float wrappedRelY = mod(baseWorldY - uCameraY, 18.0) - 9.0;
      float localY = wrappedRelY + (uCameraY - uNexusY);
      float worldZ = -1.2 - aSeed.z * 4.5;

      pos = vec3(
        worldX + sin(uTime * 0.35 + aSeed.y * 14.0) * 0.18,
        localY,
        worldZ
      );

      float edgeSoft = 1.0 - smoothstep(6.2, 8.8, abs(wrappedRelY));
      float twinkle = 0.5 + 0.5 * sin(uTime * (1.4 + aSeed.z * 2.2) + aSeed.x * 29.0);
      // Fade ambient motes smoothly out of pure black on initial page load
      float introFade = smoothstep(0.25, 2.2, uTime);
      vAlpha = edgeSoft * twinkle * (0.14 + uFallSpeed * 0.34) * introFade;
      vHot = 0.15 + uFallSpeed * 0.35;
      size = 1.4 + aSeed.z * 2.1 + uFallSpeed * 1.1;
    }

    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_Position = projectionMatrix * mvPos;
    gl_PointSize = clamp(size * (14.0 / max(-mvPos.z, 1.0)), 1.3, 12.0);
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

    float glow = exp(-d * d * 4.6);
    vec3 silver = vec3(0.627, 0.659, 0.702);
    vec3 platinum = vec3(0.898, 0.906, 0.922);
    vec3 white = vec3(1.0, 1.0, 1.0);
    vec3 col = mix(silver, platinum, clamp(vHot * 0.85, 0.0, 1.0));
    col = mix(col, white, clamp((vHot - 0.45) * 1.2, 0.0, 1.0));

    gl_FragColor = vec4(col * glow * 1.15, glow * vAlpha);
  }
`;

export interface NexusCoreSystem {
  group: THREE.Group;
  update: (time: number, timeline: TimelineState) => void;
  dispose: () => void;
}

export function createNexusCore(): NexusCoreSystem {
  const group = new THREE.Group();
  // Sub-pivot for subtle organic aerodynamic tilt during falls (keeps trail vertical in world Y!)
  const emblemPivot = new THREE.Group();
  group.add(emblemPivot);

  const disposables: Array<{ dispose: () => void }> = [];

  // 1. Crisp NEXUS Wordmark with dark contrast veil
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
        gl_FragColor = vec4(0.0, 0.0, 0.0, falloff * 0.78 * uReveal);
      }
    `,
    uniforms: { uReveal: { value: 0 } },
    transparent: true,
    depthWrite: false,
  });
  const backdropMesh = new THREE.Mesh(backdropGeo, backdropMat);
  backdropMesh.position.set(0, -0.02, 0.30);
  emblemPivot.add(backdropMesh);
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
  emblemPivot.add(logoMesh);
  disposables.push(logoGeo, logoMat);

  // 2. Two Independent 3D Platinum Orbital Rings
  const ringGeo1 = new THREE.TorusGeometry(1.18, 0.026, 16, 128);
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
  emblemPivot.add(ring1);
  disposables.push(ringGeo1, ringMat1);

  const ringGeo2 = new THREE.TorusGeometry(1.38, 0.015, 12, 128);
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
  emblemPivot.add(ring2);
  disposables.push(ringGeo2, ringMat2);

  // 3. Precision Circular Platinum HUD (dual counter-rotating layers)
  const hudTex = createCircularHudTexture();
  disposables.push(hudTex);

  const hudGeo = new THREE.PlaneGeometry(3.55, 3.55);
  const hudMatOuter = new THREE.MeshBasicMaterial({
    map: hudTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: new THREE.Color('#e5e7eb'),
  });
  const hudOuter = new THREE.Mesh(hudGeo, hudMatOuter);
  hudOuter.position.set(0, 0.02, -0.18);
  emblemPivot.add(hudOuter);

  const hudGeoInner = new THREE.PlaneGeometry(2.55, 2.55);
  const hudMatInner = new THREE.MeshBasicMaterial({
    map: hudTex,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    color: new THREE.Color('#a0a8b3'),
  });
  const hudInner = new THREE.Mesh(hudGeoInner, hudMatInner);
  hudInner.position.set(0, 0.02, -0.12);
  emblemPivot.add(hudInner);
  disposables.push(hudGeo, hudMatOuter, hudGeoInner, hudMatInner);

  // 4. Restrained Platinum Crosshair Flare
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
  emblemPivot.add(flareMesh);
  disposables.push(flareGeo, flareMat);

  // 5. Fingertip Energy Bridge + Orbiting Sparks + Falling Comet Trail + Ambient Parallax Motes
  const bridgeCount = 220;
  const sparkCount = 300;
  const trailCount = 280;
  const ambientCount = 240;
  const totalSparks = bridgeCount + sparkCount + trailCount + ambientCount;
  const sparkPositions = new Float32Array(totalSparks * 3);
  const sparkSeeds = new Float32Array(totalSparks * 4);

  let seed = 42719;
  const nextRand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < totalSparks; i++) {
    let type = 3.0;
    if (i < bridgeCount) type = 0.0;
    else if (i < bridgeCount + sparkCount) type = 1.0;
    else if (i < bridgeCount + sparkCount + trailCount) type = 2.0;

    sparkSeeds[i * 4 + 0] = nextRand();
    sparkSeeds[i * 4 + 1] = nextRand();
    sparkSeeds[i * 4 + 2] = nextRand();
    sparkSeeds[i * 4 + 3] = type;
  }

  const sparksGeo = new THREE.BufferGeometry();
  sparksGeo.setAttribute('position', new THREE.BufferAttribute(sparkPositions, 3));
  sparksGeo.setAttribute('aSeed', new THREE.BufferAttribute(sparkSeeds, 4));
  sparksGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 32);

  const sparksUniforms = {
    uTime: { value: 0 },
    uBridge: { value: 0 },
    uReveal: { value: 0 },
    uBurst: { value: 0 },
    uReach: { value: 0 },
    uFallSpeed: { value: 0 },
    uImpactBurst: { value: 0 },
    uCameraY: { value: 0 },
    uNexusY: { value: 0 },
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
    const burst = Math.max(timeline.ignitionBurst * 0.85, timeline.catchImpactBurst * 0.30);
    const bridge = timeline.energyBridge;

    // Continuous movement aligning NEXUS with right catching palm & returning to center
    group.position.x = timeline.nexusX;
    group.position.y = timeline.nexusY;
    emblemPivot.rotation.z = timeline.emblemTiltZ;
    emblemPivot.rotation.x = timeline.emblemTiltX;

    // Wordmark & backdrop
    backdropMat.uniforms.uReveal.value = reveal;
    logoUniforms.uTime.value = time;
    logoUniforms.uReveal.value = reveal;
    logoUniforms.uBurst.value = burst;
    const logoScale = 0.94 + 0.06 * reveal + burst * 0.03;
    logoMesh.scale.setScalar(logoScale);
    backdropMesh.scale.setScalar(logoScale);

    // Independent 3D orbital rings (gentle spin speedup while falling!)
    const spinBoost = 1.0 + timeline.fallSpeed * 0.35;
    ringUniforms1.uTime.value = time;
    ringUniforms1.uReveal.value = reveal * 0.92 + burst * 0.35;
    ring1.rotation.z = -0.46 + Math.sin(time * 0.36) * 0.11 * spinBoost;
    ring1.rotation.y = 0.42 + Math.cos(time * 0.28) * 0.15 * spinBoost;
    ring1.scale.setScalar(0.88 + 0.12 * reveal + burst * 0.06);

    ringUniforms2.uTime.value = time;
    ringUniforms2.uReveal.value = reveal * 0.65 + burst * 0.25;
    ring2.rotation.z = 0.32 - Math.cos(time * 0.27) * 0.13 * spinBoost;
    ring2.rotation.x = 1.24 + Math.sin(time * 0.23) * 0.11 * spinBoost;
    ring2.scale.setScalar(0.86 + 0.14 * reveal + burst * 0.07);

    // Counter-rotating circular HUD
    hudOuter.rotation.z = time * 0.055;
    hudMatOuter.opacity = reveal * 0.65;
    hudOuter.scale.setScalar(0.92 + 0.08 * reveal);

    hudInner.rotation.z = -time * 0.085;
    hudMatInner.opacity = reveal * 0.44;
    hudInner.scale.setScalar(0.90 + 0.10 * reveal);

    // Crosshair flare
    flareUniforms.uTime.value = time;
    flareUniforms.uIntensity.value = Math.max(reveal * 0.72, bridge * 0.48);
    flareUniforms.uBurst.value = burst;

    // Sparks, falling comet trail & seamless parallax depth motes
    sparksUniforms.uTime.value = time;
    sparksUniforms.uBridge.value = bridge;
    sparksUniforms.uReveal.value = reveal;
    sparksUniforms.uBurst.value = timeline.ignitionBurst;
    sparksUniforms.uReach.value = timeline.reach;
    sparksUniforms.uFallSpeed.value = timeline.fallSpeed;
    sparksUniforms.uImpactBurst.value = timeline.catchImpactBurst;
    sparksUniforms.uCameraY.value = timeline.cameraY;
    sparksUniforms.uNexusY.value = timeline.nexusY;
  };

  const dispose = () => {
    for (const item of disposables) {
      item.dispose();
    }
  };

  return { group, update, dispose };
}
