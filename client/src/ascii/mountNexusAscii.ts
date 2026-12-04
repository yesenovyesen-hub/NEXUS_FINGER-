import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

import { createAsciiAtlas } from './scene/asciiAtlas';
import { generateHandsParticleData, type QualityTier } from './scene/handGeometry';
import { CATCH_PALM_CENTER_X, generateCatchingHandParticleData } from './scene/catchingHandGeometry';
import { createAsciiHands } from './scene/asciiHands';
import { createCatchingHand } from './scene/catchingHand';
import { createNexusCore } from './scene/nexusCore';
import { createInteractionController } from './scene/interaction';
import { CATCH_IMPACT_TIME, evaluateTimeline, FALL_STAGE_Y, REBIRTH_STAGE_Y } from './scene/timeline';
import { startCanvas2DFallback } from './scene/fallback2d';

export interface NexusAsciiHandle {
  setPaused: (paused: boolean) => void;
  dispose: () => void;
}

function detectQualityTier(width: number): QualityTier {
  const cores = navigator.hardwareConcurrency || 4;
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  if (isMobile || width < 768) return cores >= 6 ? 'medium' : 'low';
  return cores >= 6 ? 'high' : 'medium';
}

function isWebGLAvailable(): boolean {
  try {
    const canvas = document.createElement('canvas');
    return Boolean(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch {
    return false;
  }
}

async function waitForFonts(): Promise<void> {
  if (!('fonts' in document)) return;
  try {
    await Promise.race([document.fonts.ready, new Promise<void>((resolve) => setTimeout(resolve, 900))]);
  } catch {
    // Continue with fallback fonts if the browser font API fails.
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
    return startCanvas2DFallback(fallbackCanvas, container);
  }

  onModeChange?.('webgl');
  const initialWidth = Math.max(container.clientWidth, 1);
  const initialHeight = Math.max(container.clientHeight, 1);
  const tier = detectQualityTier(initialWidth);
  const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  let reducedMotion = reducedMotionQuery.matches;
  const onReducedMotionChange = (event: MediaQueryListEvent) => {
    reducedMotion = event.matches;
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

  // These are the current Finger scene modules copied verbatim, including its rigged ASCII catch hand.
  const atlas = createAsciiAtlas();
  const asciiHands = createAsciiHands(generateHandsParticleData(tier), atlas);
  const catchingHand = createCatchingHand(generateCatchingHandParticleData(tier), atlas);
  const nexusCore = createNexusCore();
  const interaction = createInteractionController(webglCanvas, camera);
  scene.add(asciiHands.mesh, catchingHand.mesh, nexusCore.group, interaction.shockwaveGroup);

  const composer = new EffectComposer(renderer);
  const renderPass = new RenderPass(scene, camera);
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(initialWidth, initialHeight),
    tier === 'low' ? 0.26 : 0.36,
    0.46,
    0.42,
  );
  const outputPass = new OutputPass();
  composer.addPass(renderPass);
  composer.addPass(bloomPass);
  composer.addPass(outputPass);

  const resize = () => {
    const width = Math.max(container.clientWidth, 1);
    const height = Math.max(container.clientHeight, 1);
    const aspect = width / height;
    camera.aspect = aspect;
    const targetHalfWidth = aspect < 0.75 ? 9.1 : aspect < 1.15 ? 8.6 : 8.7;
    const tanHalfV = Math.tan(THREE.MathUtils.degToRad(camera.fov) * 0.5);
    baseCameraZ.value = Math.max(12.8, Math.min(34.0, targetHalfWidth / Math.max(tanHalfV * aspect, 0.15)));
    camera.position.z = baseCameraZ.value;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, maxDpr));
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    bloomPass.resolution.set(width, height);
  };
  resize();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);

  let elapsed = 0;
  let previousCycleTime = 0;
  let catchShockTriggered = false;
  let lastNow = performance.now();
  let rafId = 0;
  let contextLost = false;
  let hidden = document.hidden;
  let observerPaused = false;
  let disposed = false;
  const cameraTarget = new THREE.Vector3(0, 0.05, 0);

  const shouldRender = () => !disposed && !contextLost && !hidden && !observerPaused;
  const stopLoop = () => {
    if (!rafId) return;
    cancelAnimationFrame(rafId);
    rafId = 0;
  };
  const scheduleNext = () => {
    if (!shouldRender() || rafId) return;
    lastNow = performance.now();
    rafId = requestAnimationFrame(animate);
  };

  const animate = (now: number) => {
    rafId = 0;
    if (!shouldRender()) return;
    const delta = Math.min((now - lastNow) * 0.001, 0.05);
    lastNow = now;
    elapsed += delta;
    const timeline = evaluateTimeline(elapsed, reducedMotion);

    if (!reducedMotion && !timeline.isIntro && timeline.cycleTime < previousCycleTime - 5) {
      interaction.shiftWorldY(-REBIRTH_STAGE_Y);
      catchShockTriggered = false;
    }
    if (
      !reducedMotion && !timeline.isIntro && !catchShockTriggered &&
      timeline.cycleTime >= CATCH_IMPACT_TIME && timeline.cycleTime < CATCH_IMPACT_TIME + 0.6
    ) {
      catchShockTriggered = true;
      interaction.triggerWorldShockwave(CATCH_PALM_CENTER_X, FALL_STAGE_Y - 0.35, 0.4);
    }
    previousCycleTime = timeline.cycleTime;

    const idleX = Math.sin(elapsed * 0.25) * 0.18;
    const idleY = Math.cos(elapsed * 0.21) * 0.11;
    const camX = interaction.parallax.x * 0.72 + idleX;
    const camY = timeline.cameraY + interaction.parallax.y * 0.44 + idleY + 0.08;
    const camZ = baseCameraZ.value - timeline.ignitionBurst * 0.35 - timeline.catchImpactBurst * 0.22;
    camera.position.set(camX, camY, camZ);
    cameraTarget.set(0, timeline.cameraY + 0.05, 0);
    camera.lookAt(cameraTarget);
    camera.updateMatrixWorld();

    interaction.update(delta);
    asciiHands.update(elapsed, timeline, interaction.pointerWorld, interaction.pointerVelocity, interaction.pointerActive, interaction.shockwaves);
    catchingHand.update(elapsed, timeline, interaction.pointerWorld, interaction.pointerVelocity, interaction.pointerActive, interaction.shockwaves);
    nexusCore.update(elapsed, timeline);

    const disFlash = timeline.disintegrate * (1 - timeline.disintegrate) + timeline.catchDisintegrate * (1 - timeline.catchDisintegrate);
    bloomPass.strength = (tier === 'low' ? 0.26 : 0.36) + timeline.ignitionBurst * 0.22 + timeline.catchImpactBurst * 0.14 + disFlash * 0.18;
    composer.render();
    rafId = requestAnimationFrame(animate);
  };

  const onVisibilityChange = () => {
    hidden = document.hidden;
    if (hidden) stopLoop();
    else scheduleNext();
  };
  const onContextLost = (event: Event) => {
    event.preventDefault();
    contextLost = true;
    stopLoop();
  };
  const onContextRestored = () => {
    contextLost = false;
    scheduleNext();
  };
  document.addEventListener('visibilitychange', onVisibilityChange);
  webglCanvas.addEventListener('webglcontextlost', onContextLost, false);
  webglCanvas.addEventListener('webglcontextrestored', onContextRestored, false);

  composer.render();
  scheduleNext();
  return {
    setPaused(paused) {
      if (disposed || observerPaused === paused) return;
      observerPaused = paused;
      if (paused) stopLoop();
      else scheduleNext();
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
      catchingHand.dispose();
      nexusCore.dispose();
      atlas.texture.dispose();
      bloomPass.dispose();
      outputPass.dispose();
      composer.dispose();
      renderer.dispose();
    },
  };
}
