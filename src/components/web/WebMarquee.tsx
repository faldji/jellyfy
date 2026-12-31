import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { MARQUEE, marqueeEase, rampShare, runMarquee, travelMs } from '@/components/marquee';

/** Linear keyframes that trace the soft start, constant middle and soft stop. */
function leg(from: number, to: number, ramp: number): Keyframe[] {
  const shares = [0, 0.25, 0.5, 0.75, 1];
  const offsets = [...shares.map((s) => s * ramp), ...shares.map((s) => 1 - ramp + s * ramp)];
  return offsets.map((offset) => ({
    offset,
    transform: `translateX(${from + (to - from) * marqueeEase(offset, ramp)}px)`,
  }));
}

/**
 * Single-line DOM text that slides to reveal an overflowing tail, pauses, then returns.
 * Transform-only, and nothing animates during the pauses.
 */
export function WebMarquee({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  const box = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [dist, setDist] = useState(0);

  useEffect(() => {
    const measure = () => {
      if (!box.current || !inner.current) return;
      const overflow = inner.current.scrollWidth - box.current.clientWidth;
      const next = overflow > 2 ? Math.ceil(overflow) + MARQUEE.gapPx : 0;
      // Ignore layout jitter, which would restart the cycle.
      setDist((prev) => (!next || !prev || Math.abs(next - prev) > 3 ? next : prev));
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (box.current) observer?.observe(box.current);
    if (inner.current) observer?.observe(inner.current);
    return () => observer?.disconnect();
  }, [children]);

  useEffect(() => {
    const element = inner.current;
    if (!element || !dist || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const duration = travelMs(dist);
    const ramp = rampShare(duration);
    let animation: Animation | null = null;
    let stop: (() => void) | null = null;
    // Coming back to the tab starts again with the full hold.
    const restart = () => {
      stop?.();
      animation?.cancel();
      stop = document.hidden
        ? null
        : runMarquee(duration, (out) => {
            animation?.cancel();
            animation = element.animate(leg(out ? 0 : -dist, out ? -dist : 0, ramp), { duration, fill: 'forwards' });
          });
    };
    restart();
    document.addEventListener('visibilitychange', restart);
    return () => {
      document.removeEventListener('visibilitychange', restart);
      stop?.();
      animation?.cancel();
    };
  }, [dist, children]);

  return (
    <span ref={box} className="jf-marq" style={style}>
      <span ref={inner} className="jf-marq-in">
        {children}
      </span>
    </span>
  );
}
