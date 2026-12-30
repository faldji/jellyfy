import { Ionicons } from '@expo/vector-icons';
import type { ComponentProps, CSSProperties, ReactNode } from 'react';

import { useColors } from '@/theme/useColors';

export type IconName = ComponentProps<typeof Ionicons>['name'];

/** One shared stylesheet so every desktop control gets the same hover, focus and reveal behavior. */
export function WebStyles() {
  const c = useColors();
  const css = `
.jf-btn{display:inline-flex;align-items:center;justify-content:center;border:0;padding:0;margin:0;background:transparent;border-radius:50%;cursor:pointer;flex-shrink:0;font:inherit;transition:background-color .12s,transform .12s}
.jf-btn:hover:not(:disabled){background:${c.surfaceHover}}
.jf-btn:active:not(:disabled){transform:scale(.94)}
.jf-btn:disabled{opacity:.35;cursor:default}
.jf-btn:focus-visible,.jf-focus:focus-visible{outline:2px solid ${c.accent};outline-offset:2px}
.jf-row{position:relative;transition:background-color .1s}
.jf-row:hover,.jf-row:focus-within{background:${c.surface}}
.jf-row-actions{opacity:0;transition:opacity .1s}
.jf-row:hover .jf-row-actions,.jf-row:focus-within .jf-row-actions{opacity:1}
.jf-scroll{scrollbar-width:thin;scrollbar-color:${c.elevate} transparent}
.jf-scroll::-webkit-scrollbar{width:10px}
.jf-scroll::-webkit-scrollbar-thumb{background:${c.elevate};border-radius:8px;border:2px solid transparent;background-clip:padding-box}
.jf-text{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.jf-link{cursor:pointer;background:none;border:0;padding:0;font:inherit;color:inherit;text-align:left;max-width:100%}
.jf-link:hover{text-decoration:underline}
.jf-marq{display:block;min-width:0;max-width:100%;overflow:hidden;white-space:nowrap}
.jf-marq-in{display:inline-block;will-change:transform}
.jf-marq-go .jf-marq-in{animation:jf-marq var(--jf-d) ease-in-out infinite}
.jf-link:hover .jf-marq-in{text-decoration:underline}
@keyframes jf-marq{0%,20%{transform:translateX(0)}50%,70%{transform:translateX(var(--jf-x))}100%{transform:translateX(0)}}
@media (prefers-reduced-motion:reduce){.jf-marq{text-overflow:ellipsis}.jf-marq-in{display:inline}.jf-marq-go .jf-marq-in{animation:none}}
`;
  return <style>{css}</style>;
}

type BtnProps = {
  name: IconName;
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  size?: number;
  box?: number;
  iconColor?: string;
  filled?: boolean;
  style?: CSSProperties;
  className?: string;
  badge?: string;
};

/** Round icon button with a native tooltip and a visible keyboard focus ring. */
export function IconBtn({ name, label, onClick, active, disabled, size = 20, box = 36, filled, style, className, badge, iconColor }: BtnProps) {
  const c = useColors();
  return (
    <button
      type="button"
      className={`jf-btn ${className ?? ''}`}
      title={label}
      aria-label={label}
      aria-pressed={active === undefined ? undefined : active}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      style={{
        width: box,
        height: box,
        position: 'relative',
        ...(filled ? { background: c.text } : null),
        ...style,
      }}>
      <Ionicons name={name} size={size} color={iconColor ?? (filled ? c.bg : active ? c.accent : c.textSub)} />
      {badge ? (
        <span style={{ position: 'absolute', top: 3, right: 3, fontSize: 9, fontWeight: 800, color: c.accent }}>{badge}</span>
      ) : null}
    </button>
  );
}

export function Hint({ children }: { children: ReactNode }) {
  const c = useColors();
  return <span style={{ color: c.textMuted, fontSize: 12 }}>{children}</span>;
}
