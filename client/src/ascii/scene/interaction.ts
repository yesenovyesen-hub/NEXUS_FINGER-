import * as THREE from 'three';
import { ShockwaveUniform } from './asciiHands';

const SHOCKWAVE_RING_VERTEX = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SHOCKWAVE_RING_FRAGMENT = /* glsl */ `
  precision highp float;
  uniform float uAge;
  uniform float uStrength;
  varying vec2 vUv;

  void main() {
    if (uStrength <= 0.001) discard;
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float targetR = clamp(uAge * 0.95, 0.02, 0.98);
    float ring = exp(-pow((r - targetR) * 18.0, 2.0));
    float innerTrail = exp(-pow((r - targetR * 0.88) * 9.0, 2.0)) * 0.35;
    float alpha = (ring + innerTrail) * uStrength * (1.0 - smoothstep(0.75, 1.0, r));
    if (alpha <= 0.004) discard;

    vec3 col = mix(vec3(0.627, 0.659, 0.702), vec3(1.0, 1.0, 1.0), ring);
    gl_FragColor = vec4(col * alpha * 1.05, alpha);
  }
`;

export interface InteractionController {
  pointerWorld: THREE.Vector3;
  pointerVelocity: THREE.Vector2;
  pointerActive: number;
  parallax: THREE.Vector2;
  shockwaves: ShockwaveUniform[];
  shockwaveGroup: THREE.Group;
  triggerWorldShockwave: (worldX: number, worldY: number, strength?: number) => void;
  shiftWorldY: (deltaY: number) => void;
  update: (delta: number) => void;
  dispose: () => void;
}

export function createInteractionController(
  canvas: HTMLCanvasElement,
  camera: THREE.PerspectiveCamera,
): InteractionController {
  const raycaster = new THREE.Raycaster();
  const interactionPlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const ndc = new THREE.Vector2(0, 0);
  const hitPoint = new THREE.Vector3();

  const pointerWorld = new THREE.Vector3(0, 0, 0);
  const targetPointerWorld = new THREE.Vector3(0, 0, 0);
  const prevPointerWorld = new THREE.Vector3(0, 0, 0);
  const pointerVelocity = new THREE.Vector2(0, 0);
  const parallax = new THREE.Vector2(0, 0);
  const targetParallax = new THREE.Vector2(0, 0);

  let pointerTargetActive = 0;
  let pointerActive = 0;

  const shockwaves: ShockwaveUniform[] = [
    { x: 0, y: 0, age: 0, strength: 0 },
    { x: 0, y: 0, age: 0, strength: 0 },
    { x: 0, y: 0, age: 0, strength: 0 },
  ];
  let nextShockIdx = 0;

  // Visual 3D shockwave ring planes matching each active click/tap shockwave
  const shockwaveGroup = new THREE.Group();
  const ringGeo = new THREE.PlaneGeometry(14.5, 14.5);
  const ringMeshes: Array<{
    mesh: THREE.Mesh;
    uniforms: { uAge: { value: number }; uStrength: { value: number } };
    material: THREE.ShaderMaterial;
  }> = [];

  for (let i = 0; i < 3; i++) {
    const uniforms = {
      uAge: { value: 0 },
      uStrength: { value: 0 },
    };
    const material = new THREE.ShaderMaterial({
      vertexShader: SHOCKWAVE_RING_VERTEX,
      fragmentShader: SHOCKWAVE_RING_FRAGMENT,
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(ringGeo, material);
    mesh.position.set(0, 0, 0.25);
    mesh.visible = false;
    shockwaveGroup.add(mesh);
    ringMeshes.push({ mesh, uniforms, material });
  }

  const projectToWorld = (clientX: number, clientY: number): boolean => {
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return false;
    ndc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    ndc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    targetParallax.set(ndc.x, ndc.y);

    raycaster.setFromCamera(ndc, camera);
    const hit = raycaster.ray.intersectPlane(interactionPlane, hitPoint);
    if (hit) {
      targetPointerWorld.copy(hitPoint);
      return true;
    }
    return false;
  };

  const triggerWorldShockwave = (worldX: number, worldY: number, strength = 0.75) => {
    const sw = shockwaves[nextShockIdx];
    sw.x = worldX;
    sw.y = worldY;
    sw.age = 0.01;
    sw.strength = strength;

    const visual = ringMeshes[nextShockIdx];
    visual.mesh.position.set(sw.x, sw.y, 0.28);
    visual.mesh.visible = true;

    nextShockIdx = (nextShockIdx + 1) % shockwaves.length;
  };

  const shiftWorldY = (deltaY: number) => {
    pointerWorld.y += deltaY;
    targetPointerWorld.y += deltaY;
    prevPointerWorld.y += deltaY;
    for (let i = 0; i < shockwaves.length; i++) {
      if (shockwaves[i].strength > 0.001) {
        shockwaves[i].y += deltaY;
        ringMeshes[i].mesh.position.y += deltaY;
      }
    }
  };

  const triggerShockwave = (clientX: number, clientY: number) => {
    if (!projectToWorld(clientX, clientY)) return;
    triggerWorldShockwave(targetPointerWorld.x, targetPointerWorld.y, 1.0);
  };

  const onPointerMove = (e: PointerEvent) => {
    if (projectToWorld(e.clientX, e.clientY)) {
      pointerTargetActive = 1.0;
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (projectToWorld(e.clientX, e.clientY)) {
      pointerTargetActive = 1.0;
      triggerShockwave(e.clientX, e.clientY);
    }
  };

  const onPointerLeave = () => {
    pointerTargetActive = 0;
    targetParallax.set(0, 0);
  };

  const onTouchEnd = () => {
    pointerTargetActive = 0;
  };

  canvas.addEventListener('pointermove', onPointerMove, { passive: true });
  canvas.addEventListener('pointerdown', onPointerDown, { passive: true });
  canvas.addEventListener('pointerleave', onPointerLeave, { passive: true });
  canvas.addEventListener('pointercancel', onPointerLeave, { passive: true });
  canvas.addEventListener('touchend', onTouchEnd, { passive: true });

  const update = (delta: number) => {
    const dt = Math.min(delta, 0.05);
    const lerpRate = 1 - Math.exp(-dt * 12);

    // Keep pointer world Y synced while camera tracks vertically during Fall & Rebirth
    if (pointerTargetActive > 0.01) {
      raycaster.setFromCamera(ndc, camera);
      if (raycaster.ray.intersectPlane(interactionPlane, hitPoint)) {
        targetPointerWorld.copy(hitPoint);
      }
    }

    prevPointerWorld.copy(pointerWorld);
    pointerWorld.lerp(targetPointerWorld, lerpRate);

    const vx = (pointerWorld.x - prevPointerWorld.x) / Math.max(dt, 0.008);
    const vy = (pointerWorld.y - prevPointerWorld.y) / Math.max(dt, 0.008);
    pointerVelocity.lerp(
      new THREE.Vector2(
        Math.max(-3.5, Math.min(3.5, vx * 0.2)),
        Math.max(-3.5, Math.min(3.5, vy * 0.2)),
      ),
      1 - Math.exp(-dt * 10),
    );

    pointerActive += (pointerTargetActive - pointerActive) * (1 - Math.exp(-dt * 6));
    parallax.lerp(targetParallax, 1 - Math.exp(-dt * 4.2));

    for (let i = 0; i < shockwaves.length; i++) {
      const sw = shockwaves[i];
      const visual = ringMeshes[i];
      if (sw.strength > 0.001) {
        sw.age += dt * 1.15;
        sw.strength = Math.max(0, 1.0 - sw.age * 0.92);
        visual.uniforms.uAge.value = sw.age;
        visual.uniforms.uStrength.value = sw.strength * 0.65;
        if (sw.strength <= 0.002) {
          sw.strength = 0;
          visual.mesh.visible = false;
        }
      }
    }
  };

  const dispose = () => {
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('pointercancel', onPointerLeave);
    canvas.removeEventListener('touchend', onTouchEnd);
    ringGeo.dispose();
    for (const item of ringMeshes) {
      item.material.dispose();
    }
  };

  return {
    pointerWorld,
    pointerVelocity,
    get pointerActive() {
      return pointerActive;
    },
    parallax,
    shockwaves,
    shockwaveGroup,
    triggerWorldShockwave,
    shiftWorldY,
    update,
    dispose,
  };
}
