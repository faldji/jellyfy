import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';

import type { DesktopPromptProps, DesktopSheetProps } from '@/components/desktop-sheet-types';
import { useT } from '@/i18n';
import { useColors } from '@/theme/useColors';

const MARGIN = 8;
const GAP = 4;
const MENU_WIDTH = 264;

let pointed: { element: HTMLElement; at: number } | null = null;
// What to give focus back to; a dialog opened from a menu inherits the menu's opener.
let opener: HTMLElement | null = null;
// There is no document while routes are rendered on the server.
if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (e) => {
      const element = (e.target as Element).closest?.<HTMLElement>('button,[role="button"],[tabindex]');
      pointed = element ? { element, at: Date.now() } : null;
    },
    true
  );
}

/** Remembers what had focus on open and gives it back on close. */
function useOpener() {
  const [trigger] = useState(() => {
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && !active.closest('[data-desktop-sheet]')) opener = active;
    return opener;
  });
  useEffect(
    () => () => {
      // Leave focus alone if whatever the action opened already took it.
      if (document.activeElement === document.body) trigger?.focus({ preventScroll: true });
    },
    [trigger]
  );
  return trigger;
}

const focusables = (panel: HTMLElement | null) => [
  ...(panel?.querySelectorAll<HTMLElement>('input, button:not(:disabled)') ?? []),
];

function focusStep(panel: HTMLElement | null, step: number) {
  const list = focusables(panel);
  const at = list.indexOf(document.activeElement as HTMLElement);
  list[(at + step + list.length) % list.length]?.focus();
}

// Keeps focus on the controls, and so the keys handled here, when the panel itself is clicked.
function keepFocus(e: MouseEvent) {
  e.stopPropagation();
  if (!(e.target instanceof HTMLInputElement)) e.preventDefault();
}

function useSurface(): CSSProperties {
  const c = useColors();
  return {
    background: c.sheet,
    border: `1px solid ${c.hairline}`,
    boxShadow: '0 16px 40px rgba(0,0,0,0.4)',
    color: c.text,
    fontFamily: 'system-ui, sans-serif',
    boxSizing: 'border-box',
    overflowY: 'auto',
  };
}

const BUTTON: CSSProperties = {
  border: 0,
  borderRadius: 999,
  padding: '10px 18px',
  font: '700 14px system-ui, sans-serif',
  cursor: 'pointer',
};

const BUTTON_ROW: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  justifyContent: 'flex-end',
  gap: 8,
  marginTop: 24,
};

/** A centred modal card: Escape and outside clicks close it, Tab stays inside. */
function DialogFrame({
  panelRef,
  role,
  labelledBy,
  describedBy,
  onClose,
  children,
}: {
  panelRef: RefObject<HTMLDivElement | null>;
  role: 'dialog' | 'alertdialog';
  labelledBy: string;
  describedBy?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const c = useColors();
  const surface = useSurface();
  return createPortal(
    <div
      data-desktop-sheet
      // Keys stop here so the player's document-level shortcuts don't also act on them.
      onKeyDown={(e: KeyboardEvent) => {
        e.stopPropagation();
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        } else if (e.key === 'Tab') {
          e.preventDefault();
          focusStep(panelRef.current, e.shiftKey ? -1 : 1);
        }
      }}
      onMouseDown={(e) => {
        e.preventDefault();
        onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 10000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: c.overlay,
      }}>
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={labelledBy}
        aria-describedby={describedBy}
        onMouseDown={keepFocus}
        style={{ ...surface, width: 400, maxWidth: '100%', maxHeight: '100%', borderRadius: 16, padding: 24 }}>
        {children}
      </div>
    </div>,
    document.body
  );
}

/** A one-field form, used to name and rename playlists. */
export function DesktopPrompt({
  title,
  initialValue = '',
  placeholder,
  submitLabel,
  onSubmit,
  onClose,
}: DesktopPromptProps) {
  const c = useColors();
  const t = useT();
  const id = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState(initialValue);
  const empty = !value.trim();
  useOpener();

  useEffect(() => {
    inputRef.current?.select();
    inputRef.current?.focus();
  }, []);

  return (
    <DialogFrame panelRef={panelRef} role="dialog" labelledBy={`${id}-title`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!empty) onSubmit(value.trim());
        }}>
        <div id={`${id}-title`} style={{ fontSize: 18, fontWeight: 800 }}>
          {title}
        </div>
        <input
          ref={inputRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={placeholder}
          aria-labelledby={`${id}-title`}
          style={{
            width: '100%',
            boxSizing: 'border-box',
            marginTop: 16,
            padding: '10px 12px',
            borderRadius: 8,
            border: `1px solid ${c.textMuted}`,
            background: 'transparent',
            color: c.text,
            font: '500 15px system-ui, sans-serif',
          }}
        />
        <div style={BUTTON_ROW}>
          <button type="button" onClick={onClose} style={{ ...BUTTON, background: c.elevate, color: c.text }}>
            {t('common.cancel')}
          </button>
          <button
            type="submit"
            disabled={empty}
            style={{
              ...BUTTON,
              background: c.accent,
              color: c.onAccent,
              opacity: empty ? 0.45 : 1,
              cursor: empty ? 'default' : 'pointer',
            }}>
            {submitLabel}
          </button>
        </div>
      </form>
    </DialogFrame>
  );
}

/** A confirmation dialog, or a menu under whatever opened it. */
export function DesktopSheet({ title, subtitle, actions, confirm, onClose }: DesktopSheetProps) {
  const c = useColors();
  const t = useT();
  const id = useId();
  const surface = useSurface();
  const panelRef = useRef<HTMLDivElement>(null);
  const trigger = useOpener();
  const [anchor] = useState(() => {
    const element = pointed && Date.now() - pointed.at < 1000 ? pointed.element : trigger;
    return element?.isConnected ? element.getBoundingClientRect() : null;
  });
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    // The first button is Cancel in a dialog and the first action in a menu.
    focusables(panelRef.current)[0]?.focus();
    const dismiss = () => closeRef.current();
    window.addEventListener('resize', dismiss);
    return () => window.removeEventListener('resize', dismiss);
  }, []);

  useLayoutEffect(() => {
    const height = panelRef.current?.offsetHeight ?? 0;
    const maxLeft = window.innerWidth - MENU_WIDTH - MARGIN;
    const maxTop = window.innerHeight - height - MARGIN;
    let left = (window.innerWidth - MENU_WIDTH) / 2;
    let top = window.innerHeight / 3;
    if (anchor) {
      // Below the trigger and aligned to its left edge, flipped where that leaves the window.
      left = anchor.left > maxLeft ? anchor.right - MENU_WIDTH : anchor.left;
      top = anchor.bottom + GAP > maxTop ? anchor.top - GAP - height : anchor.bottom + GAP;
    }
    setPosition({
      left: Math.max(MARGIN, Math.min(left, maxLeft)),
      top: Math.max(MARGIN, Math.min(top, maxTop)),
    });
  }, [anchor, actions.length]);

  if (confirm) {
    return (
      <DialogFrame
        panelRef={panelRef}
        role="alertdialog"
        labelledBy={`${id}-title`}
        describedBy={subtitle ? `${id}-message` : undefined}
        onClose={onClose}>
        <div id={`${id}-title`} style={{ fontSize: 18, fontWeight: 800, overflowWrap: 'anywhere' }}>
          {title}
        </div>
        {subtitle ? (
          <div id={`${id}-message`} style={{ marginTop: 8, fontSize: 14, lineHeight: 1.4, color: c.textSub }}>
            {subtitle}
          </div>
        ) : null}
        <div style={BUTTON_ROW}>
          <button type="button" onClick={onClose} style={{ ...BUTTON, background: c.elevate, color: c.text }}>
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
              style={{ ...BUTTON, background: c.danger, color: '#fff' }}>
              {action.label}
            </button>
          ))}
        </div>
      </DialogFrame>
    );
  }

  return createPortal(
    <div
      data-desktop-sheet
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Tab') return onClose();
        const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
        if (!step && e.key !== 'Escape') return;
        e.preventDefault();
        if (step) focusStep(panelRef.current, step);
        else onClose();
      }}
      onMouseDown={(e) => {
        e.preventDefault();
        onClose();
      }}
      style={{ position: 'fixed', inset: 0, zIndex: 10000 }}>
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
    </div>,
    document.body
  );
}
