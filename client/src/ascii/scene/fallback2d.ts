// Lightweight 2D Canvas fallback for devices without WebGL support (container-scoped)

export interface Fallback2DHandle {
  setPaused: (paused: boolean) => void;
  dispose: () => void;
}

export function startCanvas2DFallback(
  canvas: HTMLCanvasElement,
  container: HTMLElement
): Fallback2DHandle {
  const ctx = canvas.getContext('2d');
  if (!ctx) return { setPaused: () => {}, dispose: () => {} };

  const glyphs = ' .,:;~-+*=?!/\\|()[]{}<>0123456789NEXUS#$%&@';
  let rafId = 0;
  let width = 0;
  let height = 0;
  let paused = false;
  let disposed = false;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = Math.max(1, container.clientWidth);
    height = Math.max(1, container.clientHeight);
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  resize();
  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(container);

  const render = (now: number) => {
    if (disposed || paused) {
      rafId = 0;
      return;
    }

    const t = now * 0.001;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);

    const cx = width * 0.5;
    const cy = height * 0.5;
    const scale = Math.min(width, height) * 0.0022;

    // Subtle golden orbital rings
    ctx.save();
    ctx.translate(cx, cy);
    ctx.strokeStyle = 'rgba(255, 200, 118, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, 115 * scale, 48 * scale, -0.42 + Math.sin(t * 0.4) * 0.1, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255, 190, 100, 0.24)';
    ctx.beginPath();
    ctx.arc(0, 0, 130 * scale, 0, Math.PI * 2);
    ctx.stroke();

    // Flowing ASCII particles converging from left and right
    ctx.font = '600 12px "JetBrains Mono", Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = 0; i < 180; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const p = (i * 0.037 + t * 0.08) % 1;
      const x = side * (95 + p * 260) * scale;
      const y = (Math.sin(i * 1.7 + t) * 58 + side * -18) * scale;
      const lum = Math.max(0.15, 1.0 - p);
      ctx.fillStyle = `rgba(255, ${Math.floor(170 + lum * 75)}, ${Math.floor(70 + lum * 120)}, ${lum * 0.85})`;
      const ch = glyphs[Math.floor((lum * 0.8 + 0.1) * (glyphs.length - 1))];
      ctx.fillText(ch, x, y);
    }

    // NEXUS wordmark
    ctx.fillStyle = '#fff5dc';
    ctx.shadowColor = 'rgba(255, 196, 108, 0.9)';
    ctx.shadowBlur = 18;
    ctx.font = `600 ${Math.max(20, Math.round(34 * scale))}px "Orbitron", sans-serif`;
    ctx.fillText('N E X U S', 0, 0);
    ctx.restore();

    rafId = requestAnimationFrame(render);
  };

  rafId = requestAnimationFrame(render);

  return {
    setPaused(nextPaused: boolean) {
      if (disposed || paused === nextPaused) return;
      paused = nextPaused;
      if (paused && rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (!paused && !rafId) {
        rafId = requestAnimationFrame(render);
      }
    },
    dispose() {
      disposed = true;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      resizeObserver.disconnect();
    },
  };
}
