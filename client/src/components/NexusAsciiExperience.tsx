import React, { useEffect, useRef, useState } from 'react';
import type { NexusAsciiHandle } from '../ascii/mountNexusAscii';

interface NexusAsciiExperienceProps {
  className?: string;
}

export const NexusAsciiExperience: React.FC<NexusAsciiExperienceProps> = ({ className = '' }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const webglCanvasRef = useRef<HTMLCanvasElement>(null);
  const fallbackCanvasRef = useRef<HTMLCanvasElement>(null);
  const handleRef = useRef<NexusAsciiHandle | null>(null);

  const [shouldBoot, setShouldBoot] = useState(false);
  const [isInView, setIsInView] = useState(false);
  const isInViewRef = useRef(false);
  isInViewRef.current = isInView;
  const [renderMode, setRenderMode] = useState<'webgl' | 'fallback2d'>('webgl');

  // Observe visibility: lazy-boot when scrolling near the cinematic section, pause when off-screen
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (typeof IntersectionObserver === 'undefined') {
      setShouldBoot(true);
      setIsInView(true);
      return;
    }

    const preloadObserver = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldBoot(true);
          preloadObserver.disconnect();
        }
      },
      { rootMargin: '320px 0px' }
    );

    const visibilityObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        setIsInView(visible);
        if (visible) setShouldBoot(true);
      },
      { threshold: 0.02 }
    );

    preloadObserver.observe(el);
    visibilityObserver.observe(el);

    return () => {
      preloadObserver.disconnect();
      visibilityObserver.disconnect();
    };
  }, []);

  // Lazy-load Three.js engine module and mount renderer with strict disposal
  useEffect(() => {
    if (!shouldBoot) return;
    const container = containerRef.current;
    const webglCanvas = webglCanvasRef.current;
    const fallbackCanvas = fallbackCanvasRef.current;
    if (!container || !webglCanvas || !fallbackCanvas) return;

    let cancelled = false;
    let activeHandle: NexusAsciiHandle | null = null;

    void import('../ascii/mountNexusAscii').then(async ({ mountNexusAsciiExperience }) => {
      if (cancelled) return;
      const handle = await mountNexusAsciiExperience({
        container,
        webglCanvas,
        fallbackCanvas,
        onModeChange: (mode) => {
          if (!cancelled) setRenderMode(mode);
        },
        isCancelled: () => cancelled,
      });
      if (!handle) return;
      if (cancelled) {
        handle.dispose();
        return;
      }
      activeHandle = handle;
      handleRef.current = handle;
      handle.setPaused(!isInViewRef.current);
    });

    return () => {
      cancelled = true;
      if (activeHandle) {
        activeHandle.dispose();
        activeHandle = null;
      }
      if (handleRef.current) {
        handleRef.current.dispose();
        handleRef.current = null;
      }
    };
  }, [shouldBoot]);

  // Synchronize IntersectionObserver pause/resume state without recreating WebGL context
  useEffect(() => {
    handleRef.current?.setPaused(!isInView);
  }, [isInView]);

  return (
    <div
      ref={containerRef}
      className={`nx-ascii-stage ${className}`.trim()}
      role="img"
      aria-label="Интерактивная 3D ASCII-инсталляция NEXUS: две золотые руки и светящийся центральный символ"
      data-testid="nexus-ascii-experience"
    >
      <canvas
        ref={webglCanvasRef}
        className="nx-ascii-canvas"
        style={{ display: renderMode === 'webgl' ? 'block' : 'none' }}
      />
      <canvas
        ref={fallbackCanvasRef}
        className="nx-ascii-canvas"
        style={{ display: renderMode === 'fallback2d' ? 'block' : 'none' }}
      />
      {/* Seamless top atmospheric gradient feathering into the pure black stage */}
      <div className="nx-ascii-top-feather" aria-hidden="true" />
      <div className="nx-ascii-hint mono" aria-hidden="true">
        Двигайте курсор · Кликните для энергетической волны
      </div>
    </div>
  );
};

export default NexusAsciiExperience;
