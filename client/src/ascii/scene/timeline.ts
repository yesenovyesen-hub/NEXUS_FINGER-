export interface TimelineState {
  cycleTime: number;
  cycleDuration: number;
  /** True during the initial black-screen entrance before the eternal cycle begins */
  isIntro: boolean;

  // --- Scene 1 & Scene 4: Michelangelo Creation Hands ---
  assembly: number;
  reach: number;
  energyBridge: number;
  nexusReveal: number;
  ignitionBurst: number;
  disintegrate: number;
  globalAlpha: number;
  creationOffsetY: number;
  pulseWave: number;

  // --- Continuous NEXUS & Camera Vertical Tracking ---
  nexusX: number;
  nexusY: number;
  cameraY: number;
  fallSpeed: number;
  emblemTiltZ: number;
  emblemTiltX: number;

  // --- Scene 3: The Catching Left Hand ---
  catchAssembly: number;
  catchEntry: number;
  catchGrip: number;
  catchWristFlex: number;
  catchRecoilY: number;
  catchImpactBurst: number;
  catchDisintegrate: number;
  catchAlpha: number;
  catchBaseY: number;
}

export const INTRO_DURATION = 6.0;
export const CYCLE_DURATION = 30.0;
export const FALL_STAGE_Y = -18.0;
export const REBIRTH_STAGE_Y = -36.0;
export const CATCH_IMPACT_TIME = 11.4;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeInOutQuint(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 16 * x * x * x * x * x : 1 - Math.pow(-2 * x + 2, 5) / 2;
}

export function evaluateTimeline(elapsedSeconds: number, reducedMotion: boolean): TimelineState {
  if (reducedMotion) {
    return {
      cycleTime: 2.0,
      cycleDuration: CYCLE_DURATION,
      isIntro: false,
      assembly: 1.0,
      reach: 1.0,
      energyBridge: 0.95,
      nexusReveal: 1.0,
      ignitionBurst: 0.0,
      disintegrate: 0.0,
      globalAlpha: 1.0,
      creationOffsetY: 0.0,
      pulseWave: ((elapsedSeconds * 0.34) % 1.35) - 0.15,
      nexusX: 0.0,
      nexusY: 0.0,
      cameraY: 0.0,
      fallSpeed: 0.0,
      emblemTiltZ: 0.0,
      emblemTiltX: 0.0,
      catchAssembly: 0.0,
      catchEntry: 0.0,
      catchGrip: 0.0,
      catchWristFlex: 0.0,
      catchRecoilY: 0.0,
      catchImpactBurst: 0.0,
      catchDisintegrate: 0.0,
      catchAlpha: 0.0,
      catchBaseY: FALL_STAGE_Y,
    };
  }

  // =========================================================================
  // INITIAL ENTRANCE (0.0 - 6.0s on page load / refresh):
  // Exact original cinematic reveal:
  //   0.00 - 0.20s : Completely pure black screen (#000000)
  //   0.20 - 3.90s : Scattered platinum ASCII particles emerge from outside
  //                  left & right edges and gradually form both Michelangelo hands
  //   1.15 - 4.65s : Both hands glide fluidly inward from screen edges toward center
  //   4.00 - 5.10s : Energy bridge sparks between approaching fingertips
  //   4.65 - 6.00s : Restrained ignition flash & center-outward NEXUS reveal
  // =========================================================================
  if (elapsedSeconds < INTRO_DURATION) {
    const t = Math.max(0, elapsedSeconds);
    const globalAlpha = smoothstep(0.18, 0.95, t);
    const assembly = easeOutCubic(clamp01((t - 0.65) / 3.25));
    const reach = easeInOutQuint(clamp01((t - 1.15) / 3.50));
    const energyBridge = smoothstep(4.0, 5.1, t);
    const burstUp = smoothstep(4.65, 5.05, t);
    const burstDown = 1.0 - smoothstep(5.05, 6.0, t);
    const ignitionBurst = burstUp * burstDown;
    const nexusReveal = smoothstep(4.85, 5.85, t);
    const pulseWave = ((t * 0.38) % 1.35) - 0.15;

    return {
      cycleTime: 0.0,
      cycleDuration: CYCLE_DURATION,
      isIntro: true,
      assembly,
      reach,
      energyBridge,
      nexusReveal,
      ignitionBurst,
      disintegrate: 0.0,
      globalAlpha,
      creationOffsetY: 0.0,
      pulseWave,
      nexusX: 0.0,
      nexusY: 0.0,
      cameraY: 0.0,
      fallSpeed: 0.0,
      emblemTiltZ: 0.0,
      emblemTiltX: 0.0,
      catchAssembly: 0.0,
      catchEntry: 0.0,
      catchGrip: 0.0,
      catchWristFlex: 0.0,
      catchRecoilY: 0.0,
      catchImpactBurst: 0.0,
      catchDisintegrate: 0.0,
      catchAlpha: 0.0,
      catchBaseY: FALL_STAGE_Y,
    };
  }

  // =========================================================================
  // ETERNAL CONTINUOUS CYCLE (30.0s seamless loop starting right from hero state)
  // SCENE 1 (0.0 - 4.8s): Creation steady hero hold
  // SCENE 2 (4.8 - 11.4s): Michelangelo hands dissolve, NEXUS drops under gravity (0 -> -18)
  // SCENE 3 (9.0 - 17.8s): 3D anatomical LEFT hand enters from right, catches at 11.4s
  //                        with spring recoil, wrist flex & gentle apple-holding curl
  // SCENE 4 (16.0 - 30.0s): Catching hand dissolves, NEXUS falls (-18 -> -36) while
  //                         Michelangelo hands visibly reform & approach from opposite sides
  // =========================================================================
  const cycleElapsed = elapsedSeconds - INTRO_DURATION;
  const t = ((cycleElapsed % CYCLE_DURATION) + CYCLE_DURATION) % CYCLE_DURATION;

  const inRebirthStage = t >= 13.5;
  const creationOffsetY = inRebirthStage ? REBIRTH_STAGE_Y : 0.0;

  let assembly = 1.0;
  let reach = 1.0;
  let disintegrate = 0.0;
  let globalAlpha = 1.0;

  if (!inRebirthStage) {
    disintegrate = smoothstep(4.8, 7.6, t);
    globalAlpha = 1.0 - smoothstep(7.3, 8.5, t);
  } else {
    // Both Michelangelo hands visibly reform from scattered ASCII particles & enter from outside left/right edges!
    assembly = easeOutCubic(clamp01((t - 20.0) / 3.7));
    reach = easeInOutQuint(clamp01((t - 20.6) / 4.2));
    disintegrate = 0.0;
    globalAlpha = smoothstep(19.7, 20.6, t);
  }

  const bridgeFadeOut = 1.0 - smoothstep(4.6, 5.5, t);
  const bridgeReignite = smoothstep(24.3, 25.5, t);
  const energyBridge = inRebirthStage ? bridgeReignite : bridgeFadeOut;

  const burstUp = smoothstep(24.55, 25.05, t);
  const burstDown = 1.0 - smoothstep(25.05, 26.45, t);
  const ignitionBurst = burstUp * burstDown;

  // NEXUS remains continuously visible through all scenes of the cycle
  const nexusReveal = 1.0;

  // --- Fall 1 (Scene 2: t in [5.4, 11.4], duration 6.0s): gravity drop 0 -> -18 ---
  const u1 = clamp01((t - 5.4) / 6.0);
  const fall1 = u1 * u1 * (1.55 - 0.55 * u1);
  const fall1Vel = u1 > 0 && u1 < 1 ? (2 * u1 * 1.55 - 3 * u1 * u1 * 0.55) / 6.0 : 0.0;

  // --- Physical Catch Recoil, 3D Wrist Flex & Soft Alive Holding Poise ---
  let catchRecoilY = 0.0;
  let catchWristFlex = 0.0;
  const holdPoiseEnv = smoothstep(12.3, 13.3, t) * (1.0 - smoothstep(15.6, 17.0, t));
  const holdFloatY = Math.sin(elapsedSeconds * 1.15) * 0.062 * holdPoiseEnv;

  if (t >= CATCH_IMPACT_TIME && t < 18.0) {
    const dt = t - CATCH_IMPACT_TIME;
    const damp = 1.0 - smoothstep(15.5, 17.2, t);
    // C1 velocity-matched impact absorption (-1.18 * 3.68 = -4.34 u/s)
    catchRecoilY = -1.18 * Math.sin(dt * 3.68) * Math.exp(-dt * 2.55) * damp + holdFloatY;
    // Positive angle dips the palm & leftward-pointing fingers gently downward around the right wrist axis
    catchWristFlex =
      0.19 * Math.sin(dt * 3.25) * Math.exp(-dt * 2.05) * damp +
      Math.cos(elapsedSeconds * 1.15) * 0.022 * holdPoiseEnv;
  }

  // --- Fall 2 (Scene 4: t in [17.0, 24.6], duration 7.6s): -18 -> -36 ---
  const u2 = clamp01((t - 17.0) / 7.6);
  const p2 = Math.pow(u2, 1.15);
  const fall2 = p2 * p2 * (3.0 - 2.0 * p2);
  const fall2Vel =
    u2 > 0 && u2 < 1
      ? (6.0 * p2 * (1.0 - p2) * 1.15 * Math.pow(Math.max(u2, 1e-4), 0.15)) / 7.6
      : 0.0;

  const nexusX = 0.0;
  const nexusY =
    fall1 * FALL_STAGE_Y +
    fall2 * (REBIRTH_STAGE_Y - FALL_STAGE_Y) +
    catchRecoilY;

  const fallSpeed = Math.min(1.25, (fall1Vel + fall2Vel) * 4.8);

  const fallEnv1 = Math.sin(u1 * Math.PI) * (u1 > 0 && u1 < 1 ? 1 : 0);
  const fallEnv2 = Math.sin(u2 * Math.PI) * (u2 > 0 && u2 < 1 ? 1 : 0);
  const emblemTiltZ =
    Math.sin(t * 1.35) * 0.075 * fallEnv1 - Math.sin(t * 1.25) * 0.070 * fallEnv2;
  const emblemTiltX = 0.14 * fallEnv1 + 0.13 * fallEnv2;

  // --- Smooth Cinematic Camera Tracking (deliberate lag & lead, zero top-edge clip) ---
  const uCam1 = clamp01((t - 6.4) / 4.5);
  const camFall1 = uCam1 * uCam1 * (3.0 - 2.0 * uCam1);

  const uCam2 = clamp01((t - 17.7) / 5.2);
  const camFall2 = uCam2 * uCam2 * (3.0 - 2.0 * uCam2);

  const catchFrameBias =
    -0.68 * smoothstep(9.2, 11.1, t) * (1.0 - smoothstep(16.8, 19.4, t));

  const cameraY =
    camFall1 * FALL_STAGE_Y +
    camFall2 * (REBIRTH_STAGE_Y - FALL_STAGE_Y) +
    catchFrameBias +
    catchRecoilY * 0.18;

  // --- Scene 3 Catching Left Hand Choreography ---
  const catchAssembly = easeOutCubic(clamp01((t - 9.0) / 1.9));
  const catchEntry = easeOutCubic(clamp01((t - 9.2) / 1.9));

  // Subtle responsive finger curl around NEXUS right on impact, holding relaxed like an apple
  const catchGripIn = smoothstep(11.30, 12.95, t);
  const catchGripOut = 1.0 - smoothstep(15.6, 17.2, t);
  const catchGrip = catchGripIn * catchGripOut;

  const impactUp = smoothstep(11.30, 11.46, t);
  const impactDown = 1.0 - smoothstep(11.46, 12.55, t);
  const catchImpactBurst = impactUp * impactDown;

  const catchDisintegrate = smoothstep(16.0, 19.2, t);
  const catchAlpha = smoothstep(8.8, 9.5, t) * (1.0 - smoothstep(18.8, 19.8, t));

  const pulseWave = ((elapsedSeconds * 0.36) % 1.35) - 0.15;

  return {
    cycleTime: t,
    cycleDuration: CYCLE_DURATION,
    isIntro: false,
    assembly,
    reach,
    energyBridge,
    nexusReveal,
    ignitionBurst,
    disintegrate,
    globalAlpha,
    creationOffsetY,
    pulseWave,
    nexusX,
    nexusY,
    cameraY,
    fallSpeed,
    emblemTiltZ,
    emblemTiltX,
    catchAssembly,
    catchEntry,
    catchGrip,
    catchWristFlex,
    catchRecoilY,
    catchImpactBurst,
    catchDisintegrate,
    catchAlpha,
    catchBaseY: FALL_STAGE_Y,
  };
}
