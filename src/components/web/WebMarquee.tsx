import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

const MS_PER_PX = 30;

/**
 * Single-line DOM text that slides to reveal an overflowing tail, pauses, then returns.
 * Animation is a transform keyframe defined in WebStyles; only runs when the text overflows.
 */
export function WebMarquee({ children, style }: { children: ReactNode; style?: CSSProperties }) {
  const box = useRef<HTMLSpanElement>(null);
  const inner = useRef<HTMLSpanElement>(null);
  const [dist, setDist] = useState(0);

  useEffect(() => {
    const measure = () => {
      if (!box.current || !inner.current) return;
      const overflow = inner.current.scrollWidth - box.current.clientWidth;
      setDist(overflow > 2 ? Math.ceil(overflow) + 8 : 0);
    };
    measure();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    if (box.current) observer?.observe(box.current);
    if (inner.current) observer?.observe(inner.current);
    return () => observer?.disconnect();
  }, [children]);

  return (
    <span
      ref={box}
      className={dist ? 'jf-marq jf-marq-go' : 'jf-marq'}
      style={
        {
          ...style,
          '--jf-x': `-${dist}px`,
          '--jf-d': `${Math.max(4000, Math.round((dist * MS_PER_PX) / 0.3))}ms`,
        } as CSSProperties
      }>
      <span ref={inner} className="jf-marq-in">
        {children}
      </span>
    </span>
  );
}
