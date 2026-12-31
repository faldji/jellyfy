import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';

import type { SettingSelectProps } from '@/components/setting-select-types';
import { spacing } from '@/constants/theme';
import { useColors } from '@/theme/useColors';

type Placement = { right: number; width: number; maxHeight: number; top?: number; bottom?: number };

const GAP = 4;
const MARGIN = 8;
const WIDTH = 260;

/** A settings row with a dropdown listbox anchored to its value. */
export function SettingSelect<T extends string | number>({
  label,
  description,
  value,
  options,
  onChange,
}: SettingSelectProps<T>) {
  const c = useColors();
  const id = useId();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const [active, setActive] = useState(0);
  const selectedIndex = Math.max(0, options.findIndex((option) => option.value === value));
  const current = options[selectedIndex];
  const text = (option: (typeof options)[number]) =>
    option.detail ? `${option.label} (${option.detail})` : option.label;

  const openList = () => {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const below = window.innerHeight - rect.bottom - GAP - MARGIN;
    const above = rect.top - GAP - MARGIN;
    const wanted = options.reduce((sum, option) => sum + (option.hint ? 52 : 34), 12);
    const down = below >= wanted || below >= above;
    const width = Math.min(Math.max(rect.width, WIDTH), window.innerWidth - MARGIN * 2);
    setActive(selectedIndex);
    setPlacement({
      width,
      right: Math.max(MARGIN, Math.min(window.innerWidth - rect.right, window.innerWidth - width - MARGIN)),
      maxHeight: down ? below : above,
      ...(down ? { top: rect.bottom + GAP } : { bottom: window.innerHeight - rect.top + GAP }),
    });
  };

  const close = useCallback(() => {
    setPlacement(null);
    buttonRef.current?.focus();
  }, []);

  const pick = (index: number) => {
    const option = options[index];
    close();
    if (option && option.value !== value) onChange(option.value);
  };

  const open = placement !== null;

  useEffect(() => {
    if (!open) return;
    listRef.current?.focus();
    window.addEventListener('resize', close);
    return () => window.removeEventListener('resize', close);
  }, [open, close]);

  useEffect(() => {
    if (!open) return;
    document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, id]);

  // Handled keys must not reach the player's document-level shortcuts.
  const onListKey = (e: KeyboardEvent) => {
    if (e.key === 'Tab') {
      close();
      return;
    }
    const moves: Record<string, number> = {
      ArrowDown: Math.min(options.length - 1, active + 1),
      ArrowUp: Math.max(0, active - 1),
      Home: 0,
      End: options.length - 1,
    };
    if (e.key in moves) setActive(moves[e.key]!);
    else if (e.key === 'Enter' || e.key === ' ') pick(active);
    else if (e.key === 'Escape') close();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const onButtonKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      openList();
      return;
    }
    // The click that Enter and Space produce opens the list.
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        margin: `0 ${spacing.lg}px`,
        padding: '12px 0',
        borderBottom: `1px solid ${c.hairline}`,
        font: '600 16px system-ui, sans-serif',
        color: c.text,
      }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div id={`${id}-label`}>{label}</div>
        {description ? (
          <div style={{ marginTop: 2, fontSize: 13, fontWeight: 400, color: c.textSub }}>{description}</div>
        ) : null}
      </div>
      <button
        ref={buttonRef}
        type="button"
        id={`${id}-button`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}-button`}
        onClick={openList}
        onKeyDown={onButtonKey}
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          minWidth: 190,
          maxWidth: '60%',
          padding: '8px 12px',
          borderRadius: 8,
          border: `1px solid ${open ? c.accent : c.hairline}`,
          background: c.elevate,
          color: c.text,
          font: '500 14px system-ui, sans-serif',
          textAlign: 'left',
          cursor: 'pointer',
        }}>
        <span>{current ? text(current) : ''}</span>
        <span aria-hidden="true">▾</span>
      </button>
      {placement
        ? createPortal(
            <div style={{ position: 'fixed', inset: 0, zIndex: 1000 }} onMouseDown={(e) => {
              e.preventDefault();
              close();
            }}>
              <div
                ref={listRef}
                role="listbox"
                tabIndex={-1}
                aria-labelledby={`${id}-label`}
                aria-activedescendant={`${id}-${active}`}
                onKeyDown={onListKey}
                onMouseDown={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  ...placement,
                  boxSizing: 'border-box',
                  overflowY: 'auto',
                  padding: 6,
                  borderRadius: 10,
                  outline: 'none',
                  background: c.bg,
                  border: `1px solid ${c.hairline}`,
                  boxShadow: '0 16px 40px rgba(0,0,0,0.5)',
                  font: '500 13px system-ui, sans-serif',
                }}>
                {options.map((option, index) => {
                  const selected = index === selectedIndex;
                  return (
                    <div
                      key={option.value}
                      id={`${id}-${index}`}
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setActive(index)}
                      onClick={() => pick(index)}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '8px 10px',
                        borderRadius: 6,
                        cursor: 'pointer',
                        background: index === active ? c.elevate : 'transparent',
                        color: selected ? c.accent : c.text,
                      }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div>{text(option)}</div>
                        {option.hint ? (
                          <div style={{ marginTop: 2, fontSize: 12, color: c.textSub }}>{option.hint}</div>
                        ) : null}
                      </div>
                      <span aria-hidden="true" style={{ width: 14 }}>{selected ? '✓' : ''}</span>
                    </div>
                  );
                })}
              </div>
            </div>,
            document.body,
          )
        : null}
    </div>
  );
}
