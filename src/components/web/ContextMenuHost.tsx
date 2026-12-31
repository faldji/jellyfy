import { usePathname } from 'expo-router';
import { useEffect, useState } from 'react';

import { Glyph, type GlyphName } from '@/components/Glyph';
import { useTrackActions } from '@/components/useTrackActions';
import { DRAG_ITEM_TYPE, registeredItem } from '@/lib/web-items';
import { useColors } from '@/theme/useColors';
import type { BaseItem } from '@/api/types';

type Menu = { item: BaseItem; x: number; y: number };

function itemAt(target: EventTarget | null): BaseItem | undefined {
  const el = (target as HTMLElement | null)?.closest?.('[data-item-id]') as HTMLElement | null;
  const id = el?.dataset.itemId;
  return id ? registeredItem(id) : undefined;
}

/**
 * Global right-click menu and drag source for any row/card tagged with webItemProps.
 * Reuses the mobile action list so both shells stay in sync.
 */
export function ContextMenuHost() {
  const c = useColors();
  const [menu, setMenu] = useState<Menu | null>(null);
  const pathname = usePathname();
  const playlistId = /^\/playlist\/([^/]+)/.exec(pathname)?.[1];
  const actions = useTrackActions({ playlistId: playlistId ? decodeURIComponent(playlistId) : undefined });
  const { open, close } = actions;

  useEffect(() => {
    const onContext = (e: MouseEvent) => {
      const item = itemAt(e.target);
      if (!item) return;
      e.preventDefault();
      open(item);
      setMenu({ item, x: e.clientX, y: e.clientY });
    };
    const onOver = (e: MouseEvent) => {
      const el = (e.target as HTMLElement | null)?.closest?.('[data-item-id]') as HTMLElement | null;
      if (el && !el.draggable) el.draggable = true;
    };
    const onDragStart = (e: DragEvent) => {
      const item = itemAt(e.target);
      if (!item || !e.dataTransfer) return;
      e.dataTransfer.setData(DRAG_ITEM_TYPE, JSON.stringify({ id: item.id, type: item.type, name: item.name }));
      e.dataTransfer.setData('text/plain', item.name ?? '');
      e.dataTransfer.effectAllowed = 'copyMove';
    };
    document.addEventListener('contextmenu', onContext);
    document.addEventListener('mouseover', onOver);
    document.addEventListener('dragstart', onDragStart);
    return () => {
      document.removeEventListener('contextmenu', onContext);
      document.removeEventListener('mouseover', onOver);
      document.removeEventListener('dragstart', onDragStart);
    };
  }, [open]);

  useEffect(() => {
    if (!menu) return;
    const dismiss = () => {
      setMenu(null);
      close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') dismiss();
    };
    window.addEventListener('blur', dismiss);
    window.addEventListener('resize', dismiss);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('blur', dismiss);
      window.removeEventListener('resize', dismiss);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu, close]);

  if (!menu) return null;
  const dismiss = () => {
    setMenu(null);
    close();
  };
  const W = 264;
  const H = actions.actions.length * 36 + 48;
  const left = Math.max(8, Math.min(menu.x, window.innerWidth - W - 8));
  const top = Math.max(8, Math.min(menu.y, window.innerHeight - H - 8));

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 1000 }}
      onMouseDown={dismiss}
      onContextMenu={(e) => {
        e.preventDefault();
        dismiss();
      }}>
      <div
        role="menu"
        onMouseDown={(e) => e.stopPropagation()}
        style={{
          position: 'absolute',
          left,
          top,
          width: W,
          padding: 6,
          borderRadius: 10,
          background: c.bg,
          border: `1px solid ${c.hairline}`,
          boxShadow: '0 16px 40px rgba(0,0,0,0.5)',
          color: c.text,
          font: '500 13px system-ui, sans-serif',
        }}>
        <div style={{ padding: '6px 10px 8px', color: c.textSub, fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {menu.item.name}
        </div>
        {actions.actions.map((a) => (
          <MenuRow
            key={a.key}
            label={a.label}
            icon={a.key === 'queue' ? 'playlist-music' : undefined}
            disabled={a.disabled}
            destructive={a.destructive}
            onPick={() => {
              dismiss();
              a.onPress();
            }}
          />
        ))}
      </div>
    </div>
  );
}

function MenuRow({
  label,
  icon,
  onPick,
  disabled,
  destructive,
}: {
  label: string;
  icon?: GlyphName;
  onPick: () => void;
  disabled?: boolean;
  destructive?: boolean;
}) {
  const c = useColors();
  const [hover, setHover] = useState(false);
  return (
    <div
      role="menuitem"
      aria-disabled={disabled}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onClick={() => !disabled && onPick()}
      title={label}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 8,
        padding: '8px 10px',
        borderRadius: 6,
        cursor: disabled ? 'default' : 'pointer',
        background: hover && !disabled ? c.elevate : 'transparent',
        color: disabled ? c.textMuted : destructive ? c.danger : c.text,
      }}>
      <span style={{ flex: 1, minWidth: 0, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{label}</span>
      {icon ? <Glyph name={icon} size={16} color={disabled ? c.textMuted : c.textSub} /> : null}
    </div>
  );
}
