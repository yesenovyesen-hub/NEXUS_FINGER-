export interface TimelineState {
  cycleTime: number;
  cycleDuration: number;
  /** 0 = scattered/off-edge, 1 = fully assembled anatomical hands */
  assembly: number;
  /** 0 = retracted toward edges, 1 = reaching close to center */
  reach: number;
  /** 0..1 intensity of energy stream bridging fingertips */
  energyBridge: number;
  /** 0..1 visibility & glow of NEXUS logo + HUD + orbital rings */
  nexusReveal: number;
  /** 0..1 brief intense burst flash right when NEXUS ignites */
  ignitionBurst: number;
  /** 0..1 disintegration progress (0 = intact, 1 = blown apart & faded) */
  disintegrate: number;
  /** 0..1 overall global visibility (smooth fade at loop boundary) */
  globalAlpha: number;
  /** Continuous energy pulse wave position traveling wrist(0) -> fingertip(1) */
  pulseWave: number;
}

const CYCLE_DURATION = 18.0; // seconds — mirrors the 17-18s reference video pacing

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
    // Respect prefers-reduced-motion: hold the assembled cinematic hero state
    return {
      cycleTime: 8.5,
      cycleDuration: CYCLE_DURATION,
      assembly: 1.0,
      reach: 1.0,
      energyBridge: 0.9,
      nexusReveal: 1.0,
      ignitionBurst: 0.0,
      disintegrate: 0.0,
      globalAlpha: 1.0,
      pulseWave: (elapsedSeconds * 0.22) % 1.4,
    };
  }

  const t = ((elapsedSeconds % CYCLE_DURATION) + CYCLE_DURATION) % CYCLE_DURATION;

  // Phase 1 (0.0 - 0.8s): Dark anticipation
  // Phase 2 (0.8 - 4.4s): Hands emerge from edges & assemble from scattered ASCII particles
  const assembly = easeOutCubic(clamp01((t - 0.7) / 3.2));
  const reach = easeInOutQuint(clamp01((t - 1.2) / 3.4));

  // Phase 3 (4.2 - 6.0s): Energy arc bridges fingertips -> ignition burst -> NEXUS logo reveals
  const bridgeIn = smoothstep(4.0, 5.1, t);
  const bridgeOut = 1.0 - smoothstep(13.6, 14.3, t);
  const energyBridge = bridgeIn * bridgeOut;

  // Sharp cinematic flash peaking at ~5.1s
  const burstUp = smoothstep(4.65, 5.05, t);
  const burstDown = 1.0 - smoothstep(5.05, 6.1, t);
  const ignitionBurst = burstUp * burstDown;

  // NEXUS logo & orbital rings reveal through the burst and stay alive until disintegration
  const nexusIn = smoothstep(4.85, 5.85, t);
  const nexusOut = 1.0 - smoothstep(13.8, 14.9, t);
  const nexusReveal = nexusIn * nexusOut;

  // Phase 5 (13.8 - 16.6s): Dramatic center-outward particle disintegration (matching 00:16 of video)
  const disintegrate = smoothstep(13.8, 16.5, t);

  // Smooth fade-out at end of disintegration and swift seamless fade-in on next loop
  const fadeIn = smoothstep(0.15, 0.9, t);
  const fadeOut = 1.0 - smoothstep(16.1, 17.5, t);
  const globalAlpha = fadeIn * fadeOut;

  // Energy pulses traveling along the arms toward the fingertips every ~2.6s
  const pulseWave = ((t * 0.42) % 1.35) - 0.15;

  return {
    cycleTime: t,
    cycleDuration: CYCLE_DURATION,
    assembly,
    reach,
    energyBridge,
    nexusReveal,
    ignitionBurst,
    disintegrate,
    globalAlpha,
    pulseWave,
  };
}
