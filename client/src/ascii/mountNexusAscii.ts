import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { createAsciiAtlas } from './scene/asciiAtlas';
import { generateHandsParticleData, type QualityTier } from './scene/handGeometry';
import { createAsciiHands } from './scene/asciiHands';
import { createNexusCore } from './scene/nexusCore';
import { createInteractionController } from './scene/interaction';
import { evaluateTimeline } from './scene/timeline';
import { startCanvas2DFallback } from './scene/fallback2d';

export interface NexusAsciiHandle {
  setPaused: (paused: boolean) => void;
  dispose: () => void;
}

function detectQualityTier(containerWidth: number): QualityTier {
  const cores = navigator.hardwareConcurrency || 4;
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const narrow = containerWidth < 768;

  if (isMobile || narrow) {
    return cores >= 6 ? 'medium' : 'low';
  }
  if (cores >= 6) return 'high';
  return 'medium';
}

function isWebGLAvailable(): boolean {
  try {
    const testCanvas = document.createElement('canvas');
    const gl = testCanvas.getContext('webgl2') || testCanvas.getContext('webgl');
    return Boolean(gl);
  } catch {
    return false;
  }
}

async function waitForFonts(): Promise<void> {
  if (!('fonts' in document)) return;
  try {
    await Promise.race([
      document.fonts.ready,
      new Promise<void>((resolve) => setTimeout(resolve, 750)),
    ]);
  } catch {
    // Proceed with fallback fonts if font loading API fails
  }
}

export async function mountNexusAsciiExperience(params: {
  container: HTMLElement;
  webglCanvas: HTMLCanvasElement;
  fallbackCanvas: HTMLCanvasElement;
  onModeChange?: (mode: 'webgl' | 'fallback2d') => void;
  isCancelled: () => boolean;
}): Promise<NexusAsciiHandle | null> {
  const { container, webglCanvas, fallbackCanvas, onModeChange, isCancelled } = params;

  await waitForFonts();
  if (isCancelled()) return null;

  if (!isWebGLAvailable()) {
    onModeChange?.('fallback2d');
    const fallbackHandle = startCanvas2DFallback(fallbackCanvas, container);
    return fallbackHandle;
  }

  onModeChange?.('webgl');

  const initialWidth = Math.max(container.clientWidth, 1);
  const initialHeight = Math.max(container.clientHeight, 1);
  const tier = detectQualityTier(initialWidth);

  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = reducedMotionQuery.matches;
  const onReducedMotionChange = (e: MediaQueryListEvent) => {
    reducedMotion = e.matches;
  };
  reducedMotionQuery.addEventListener?.('change', onReducedMotionChange);

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: webglCanvas,
      antialias: tier === 'high',
      powerPreference: 'high-performance',
      alpha: false,
      stencil: false,
      depth: true,
    });
  } catch {
    reducedMotionQuery.removeEventListener?.('change', onReducedMotionChange);
    onModeChange?.('fallback2d');
    return startCanvas2DFallback(fallbackCanvas, container);
  }

  renderer.setClearColor(0x000000, 1);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.06;

  const maxDpr = tier === 'high' ? 2 : tier === 'medium' ? 1.5 : 1.25;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);

  const camera = new THREE.PerspectiveCamera(38, initialWidth / initialHeight, 0.1, 100);
  const baseCameraZ = { value: 14.5 };

  // Build GPU ASCII atlas, 3D anatomical hands, central NEXUS emblem, and pointer/shockwave interaction
  const atlas = createAsciiAtlas();
  const handData = generateHandsParticleData(tier);
  const asciiHands = createAsciiHands(handData, atlas);
  const nexusCore = createNexusCore();
  const interaction = createInteractionController(webglCanvas, camera);

  scene.add(asciiHands.mesh);
  scene.add(nexusCore.group);
  scene.add(interaction.shockwaveGroup);

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(initialWidth, initialHeight),
    tier === 'low' ? 0.42 : 0.62,
    0.58,
    0.26
  );
  const outputPass = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);

  const handleResize = () => {
    const w = Math.max(container.clientWidth, 1);
    const h = Math.max(container.clientHeight, 1);
    const aspect = w / h;

    camera.aspect = aspect;
    const targetHalfWidth = aspect < 0.75 ? 9.2 : aspect < 1.15 ? 8.6 : 8.7;
    const fovRad = THREE.MathUtils.degToRad(camera.fov);
    const tanHalfV = Math.tan(fovRad * 0.5);
    const tanHalfH = tanHalfV * aspect;
    baseCameraZ.value = Math.max(12.8, Math.min(34.0, targetHalfWidth / Math.max(tanHalfH, 0.15)));

    camera.position.z = baseCameraZ.value;
    camera.updateProjectionMatrix();

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    bloomPass.resolution.set(w, h);
  };

  handleResize();
  const resizeObserver = new ResizeObserver(handleResize);
  resizeObserver.observe(container);

  // Start slightly into the assembly phase so first visible frame has immediate golden motion
  let elapsed = 1.4;
  let lastNow = performance.now();
  let rafId = 0;
  let isContextLost = false;
  let isHidden = document.hidden;
  let isPausedByObserver = false;
  let disposed = false;

  const cameraTarget = new THREE.Vector3(0, 0.05, 0);

  const shouldRender = () => !disposed && !isContextLost && !isHidden && !isPausedByObserver;

  const scheduleNext = () => {
    if (!shouldRender() || rafId) return;
    lastNow = performance.now();
    rafId = requestAnimationFrame(animate);
  };

  const stopLoop = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const animate = (now: number) => {
    rafId = 0;
    if (!shouldRender()) return;

    const delta = Math.min((now - lastNow) * 0.001, 0.05);
    lastNow = now;
    elapsed += delta;

    interaction.update(delta);
    const timeline = evaluateTimeline(elapsed, reducedMotion);

    const idleX = Math.sin(elapsed * 0.25) * 0.18;
    const idleY = Math.cos(elapsed * 0.21) * 0.11;
    const camX = interaction.parallax.x * 0.72 + idleX;
    const camY = interaction.parallax.y * 0.44 + idleY + 0.08;
    const camZ = baseCameraZ.value - timeline.ignitionBurst * 0.35;

    camera.position.set(camX, camY, camZ);
    camera.lookAt(cameraTarget);

    asciiHands.update(
      elapsed,
      timeline,
      interaction.pointerWorld,
      interaction.pointerVelocity,
      interaction.pointerActive,
      interaction.shockwaves
    );

    nexusCore.update(elapsed, timeline);

    bloomPass.strength =
      (tier === 'low' ? 0.42 : 0.62) +
      timeline.ignitionBurst * 0.48 +
      timeline.disintegrate * (1.0 - timeline.disintegrate) * 0.45;

    composer.render();
    rafId = requestAnimationFrame(animate);
  };

  const onVisibilityChange = () => {
    isHidden = document.hidden;
    if (isHidden) {
      stopLoop();
    } else {
      scheduleNext();
    }
  };
  document.addEventListener('visibilitychange', onVisibilityChange);

  const onContextLost = (e: Event) => {
    e.preventDefault();
    isContextLost = true;
    stopLoop();
  };

  const onContextRestored = () => {
    isContextLost = false;
    scheduleNext();
  };

  webglCanvas.addEventListener('webglcontextlost', onContextLost, false);
  webglCanvas.addEventListener('webglcontextrestored', onContextRestored, false);

  // Render an immediate frame so canvas is never blank, then start RAF loop
  composer.render();
  scheduleNext();

  return {
    setPaused(paused: boolean) {
      if (disposed || isPausedByObserver === paused) return;
      isPausedByObserver = paused;
      if (paused) {
        stopLoop();
      } else {
        scheduleNext();
      }
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      stopLoop();
      resizeObserver.disconnect();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      reducedMotionQuery.removeEventListener?.('change', onReducedMotionChange);
      webglCanvas.removeEventListener('webglcontextlost', onContextLost);
      webglCanvas.removeEventListener('webglcontextrestored', onContextRestored);
      interaction.dispose();
      asciiHands.dispose();
      nexusCore.dispose();
      atlas.texture.dispose();
      bloomPass.dispose();
      outputPass.dispose();
      composer.dispose();
      renderer.dispose();
    },
  };
}
