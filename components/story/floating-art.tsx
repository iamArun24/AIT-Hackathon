'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import type { FloatingVariant } from './floating-scene';

/**
 * Renders a small Three.js composition. Until WebGL is ready (or when it is unavailable,
 * or the viewer prefers reduced motion) the static `fallback` stays on screen.
 */
export function FloatingArt({
  variant,
  className,
  fallback,
}: {
  variant: FloatingVariant;
  className?: string;
  fallback?: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const el = host.current;
    if (!el || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let scene: { dispose(): void } | null = null;
    let cancelled = false;
    import('./floating-scene')
      .then(({ createFloatingScene }) => {
        if (cancelled) return;
        scene = createFloatingScene(el, variant);
        requestAnimationFrame(() => !cancelled && setReady(true));
      })
      .catch(() => {
        // WebGL unavailable: the static fallback remains.
      });
    return () => {
      cancelled = true;
      scene?.dispose();
    };
  }, [variant]);
  return (
    <div className={cn('floating-art', ready && 'floating-ready', className)} aria-hidden="true">
      <div ref={host} className="floating-host" />
      {fallback && <div className="floating-fallback">{fallback}</div>}
    </div>
  );
}
