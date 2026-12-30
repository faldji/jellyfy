import { useRef, useState } from 'react';

type Props = {
  value: number;
  max: number;
  onChange: (value: number) => void;
  /** Fires once when a drag ends (seek commits here for progress bars). */
  onCommit?: (value: number) => void;
  /** Fill while hovered or dragged. */
  color: string;
  /** Fill at rest. */
  idleColor: string;
  trackColor: string;
  label: string;
  height?: number;
};

/** Pointer-driven slider for the desktop bar. Thumb appears on hover or drag. */
export function WebSlider({ value, max, onChange, onCommit, color, idleColor, trackColor, label, height = 4 }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState(false);
  const [dragging, setDragging] = useState(false);
  const ratio = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;

  const valueAt = (clientX: number) => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * max;
  };

  return (
    <div
      ref={ref}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(max)}
      aria-valuenow={Math.round(value)}
      tabIndex={0}
      className="jf-focus"
      onKeyDown={(e) => {
        const step = max / 20;
        const dir = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 0;
        if (!dir || max <= 0) return;
        e.preventDefault();
        e.stopPropagation();
        const next = Math.max(0, Math.min(max, value + dir * step));
        onChange(next);
        onCommit?.(next);
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onPointerDown={(e) => {
        if (max <= 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        setDragging(true);
        onChange(valueAt(e.clientX));
      }}
      onPointerMove={(e) => {
        if (dragging) onChange(valueAt(e.clientX));
      }}
      onPointerUp={(e) => {
        if (!dragging) return;
        setDragging(false);
        onCommit?.(valueAt(e.clientX));
      }}
      style={{
        position: 'relative',
        flex: 1,
        minWidth: 0,
        height: 16,
        display: 'flex',
        alignItems: 'center',
        cursor: 'pointer',
        touchAction: 'none',
      }}>
      <div style={{ width: '100%', height, borderRadius: height, background: trackColor, overflow: 'hidden' }}>
        <div style={{ width: `${ratio * 100}%`, height: '100%', background: hover || dragging ? color : idleColor }} />
      </div>
      <div
        style={{
          position: 'absolute',
          left: `calc(${ratio * 100}% - 6px)`,
          width: 12,
          height: 12,
          borderRadius: 6,
          background: idleColor,
          boxShadow: '0 1px 4px rgba(0,0,0,0.5)',
          opacity: hover || dragging ? 1 : 0,
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}
