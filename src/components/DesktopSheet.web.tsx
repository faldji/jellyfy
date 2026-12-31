import { useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent } from 'react';
import { createPortal } from 'react-dom';

import type { DesktopSheetProps } from '@/components/desktop-sheet-types';
import { useT } from '@/i18n';
import { useColors } from '@/theme/useColors';

const MARGIN = 8;
const MENU_WIDTH = 264;

let pointer = { x: 0, y: 0, at: 0 };
// What to give focus back to; a dialog opened from a menu inherits the menu's opener.
let opener: HTMLElement | null = null;
// There is no document while routes are rendered on the server.
if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (e) => {
      pointer = { x: e.clientX, y: e.clientY, at: Date.now() };
    },
    true
  );
}

/** A confirmation dialog, or a menu next to whatever opened it. */
export function DesktopSheet({ title, subtitle, actions, confirm, onClose }: DesktopSheetProps) {
  const c = useColors();
  const t = useT();
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [trigger] = useState(() => {
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && !active.closest('[data-desktop-sheet]')) opener = active;
    return opener;
  });
  const [anchor] = useState(() => {
    if (Date.now() - pointer.at < 1000) return pointer;
    const rect = trigger && trigger !== document.body ? trigger.getBoundingClientRect() : null;
    return rect ? { x: rect.left, y: rect.bottom } : { x: window.innerWidth / 2, y: window.innerHeight / 3 };
  });
  const [position, setPosition] = useState({ left: anchor.x, top: anchor.y });
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  const buttons = () => [...(panelRef.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])];

  useEffect(() => {
    // The first button is Cancel in a dialog and the first action in a menu.
    buttons()[0]?.focus();
    const dismiss = () => closeRef.current();
    window.addEventListener('resize', dismiss);
    return () => {
      window.removeEventListener('resize', dismiss);
      // Leave focus alone if whatever the action opened already took it.
      if (document.activeElement === document.body) trigger?.focus({ preventScroll: true });
    };
  }, [trigger]);

  useLayoutEffect(() => {
    const height = panelRef.current?.offsetHeight ?? 0;
    setPosition({
      left: Math.max(MARGIN, Math.min(anchor.x, window.innerWidth - MENU_WIDTH - MARGIN)),
      top: Math.max(MARGIN, Math.min(anchor.y, window.innerHeight - height - MARGIN)),
    });
  }, [anchor, actions.length]);

  // Keys stop here so the player's document-level shortcuts don't also act on them.
  const onKey = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
      return;
    }
    if (!confirm && e.key === 'Tab') {
      onClose();
      return;
    }
    const list = buttons();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const step =
      e.key === 'Tab'
        ? e.shiftKey
          ? -1
          : 1
        : !confirm && e.key === 'ArrowDown'
          ? 1
          : !confirm && e.key === 'ArrowUp'
            ? -1
            : 0;
    if (!step) return;
    e.preventDefault();
    list[(at + step + list.length) % list.length]?.focus();
  };

  // Keeps focus on the buttons, and so the keys handled here, when the panel itself is clicked.
  const keepFocus = (e: MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
  };

  const surface: CSSProperties = {
    background: c.sheet,
    border: `1px solid ${c.hairline}`,
    boxShadow: '0 16px 40px rgba(0,0,0,0.4)',
    color: c.text,
    fontFamily: 'system-ui, sans-serif',
    boxSizing: 'border-box',
    overflowY: 'auto',
  };
  const button: CSSProperties = {
    border: 0,
    borderRadius: 999,
    padding: '10px 18px',
    font: 'inherit',
    fontSize: 14,
    fontWeight: 700,
    cursor: 'pointer',
  };

  const body = confirm ? (
    <div
      ref={panelRef}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={`${id}-title`}
      aria-describedby={subtitle ? `${id}-message` : undefined}
      onMouseDown={keepFocus}
      style={{ ...surface, width: 400, maxWidth: '100%', maxHeight: '100%', borderRadius: 16, padding: 24 }}>
      <div id={`${id}-title`} style={{ fontSize: 18, fontWeight: 800, overflowWrap: 'anywhere' }}>
        {title}
      </div>
      {subtitle ? (
        <div id={`${id}-message`} style={{ marginTop: 8, fontSize: 14, lineHeight: 1.4, color: c.textSub }}>
          {subtitle}
        </div>
      ) : null}
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 8, marginTop: 24 }}>
        <button type="button" onClick={onClose} style={{ ...button, background: c.elevate, color: c.text }}>
          {t('common.cancel')}
        </button>
        {actions.map((action) => (
          <button
            key={action.key}
            type="button"
            disabled={action.disabled}
            onClick={() => {
              onClose();
              action.onPress();
            }}
            style={{ ...button, background: c.danger, color: '#fff' }}>
            {action.label}
          </button>
        ))}
      </div>
    </div>
  ) : (
    <div
      ref={panelRef}
      role="menu"
      aria-label={title}
      onMouseDown={keepFocus}
      style={{
        ...surface,
        position: 'absolute',
        ...position,
        width: MENU_WIDTH,
        maxHeight: `calc(100% - ${MARGIN * 2}px)`,
        borderRadius: 10,
        padding: 6,
      }}>
      {title ? (
        <div style={{ padding: '6px 10px 8px', fontSize: 12, color: c.textSub }}>
          <div style={{ fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {title}
          </div>
          {subtitle ? (
            <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{subtitle}</div>
          ) : null}
        </div>
      ) : null}
      {actions.map((action) => (
        <button
          key={action.key}
          type="button"
          role="menuitem"
          disabled={action.disabled}
          onMouseEnter={(e) => e.currentTarget.focus()}
          onFocus={(e) => (e.currentTarget.style.background = c.elevate)}
          onBlur={(e) => (e.currentTarget.style.background = 'transparent')}
          onClick={() => {
            onClose();
            action.onPress();
          }}
          style={{
            display: 'block',
            width: '100%',
            border: 0,
            borderRadius: 6,
            padding: '8px 10px',
            background: 'transparent',
            textAlign: 'left',
            font: '500 13px system-ui, sans-serif',
            cursor: action.disabled ? 'default' : 'pointer',
            color: action.disabled ? c.textMuted : action.destructive ? c.danger : c.text,
          }}>
          {action.label}
        </button>
      ))}
    </div>
  );

  return createPortal(
    <div
      data-desktop-sheet
      onKeyDown={onKey}
      onMouseDown={(e) => {
        e.preventDefault();
        onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        ...(confirm
          ? { display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, background: c.overlay }
          : null),
      }}>
      {body}
    </div>,
    document.body
  );
}
