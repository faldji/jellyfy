import { Ionicons } from '@expo/vector-icons';
import { useState, type CSSProperties } from 'react';

import type { BaseItem } from '@/api/types';
import { CoverArt } from '@/components/CoverArt';
import { IconBtn } from '@/components/web/ui';
import { useCastMirror } from '@/hooks/use-cast-mirror';
import { useT } from '@/i18n';
import { artistLine, formatTicks } from '@/lib/format';
import { DRAG_ITEM_TYPE, domItemProps, registeredItem } from '@/lib/web-items';
import { usePlayer } from '@/store/player';
import { useColors } from '@/theme/useColors';

const DRAG_ROW = 'application/x-jellyfy-queue-row';
export const QUEUE_ROW_HEIGHT = 56;

/**
 * Now playing + upcoming list shared by the queue drawer and the full-screen player.
 * Every row has the same height and columns: cover, text, duration, actions.
 */
export function QueueList() {
  const c = useColors();
  const t = useT();
  const localQueue = usePlayer((s) => s.queue);
  const localIndex = usePlayer((s) => s.index);
  const localCurrent = usePlayer((s) => s.current);
  const localPlaying = usePlayer((s) => s.playing);
  const cast = useCastMirror();
  // While casting the list follows the other device; the queue there can't be edited from here.
  const queue = cast ? cast.queue : localQueue;
  const index = cast && cast.index >= 0 ? cast.index : localIndex;
  const current = cast ? (cast.item ?? localCurrent) : localCurrent;
  const playing = cast ? cast.playing : localPlaying;
  const skipTo = usePlayer((s) => s.skipTo);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const removeAt = usePlayer((s) => s.removeAt);
  const move = usePlayer((s) => s.move);
  const enqueue = usePlayer((s) => s.enqueue);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  const upcoming = queue.map((item, i) => ({ item, i })).filter((row) => row.i > index);
  const last = queue.length - 1;

  const clear = () => {
    for (let i = queue.length - 1; i > index; i -= 1) removeAt(i);
  };

  const section: CSSProperties = {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 40,
    padding: '0 8px',
    color: c.textMuted,
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  };

  return (
    <div
      className="jf-text"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes(DRAG_ITEM_TYPE)) e.preventDefault();
      }}
      onDrop={(e) => {
        const raw = e.dataTransfer.getData(DRAG_ITEM_TYPE);
        if (!raw || dragFrom != null) return;
        e.preventDefault();
        const item = registeredItem((JSON.parse(raw) as { id: string }).id);
        if (item) enqueue(item);
      }}>
      {current ? (
        <>
          <div style={section}>{t('web.nowPlaying')}</div>
          <Row
            item={current}
            active
            playing={playing}
            onClick={() => void togglePlay()}
          />
        </>
      ) : (
        <div style={{ color: c.textSub, padding: 16, fontSize: 14 }}>{t('web.queue.empty')}</div>
      )}

      {upcoming.length ? (
        <div style={section}>
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t('web.queue.upcoming', { count: upcoming.length })}</span>
          {cast ? null : (
          <button
            type="button"
            className="jf-link jf-focus"
            onClick={clear}
            title={t('web.queue.clearHint')}
            style={{ flexShrink: 0, marginLeft: 8, color: c.textSub, fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 0.6 }}>
            {t('web.queue.clear')}
          </button>
          )}
        </div>
      ) : current ? (
        <div style={{ color: c.textMuted, fontSize: 13, padding: '12px 8px' }}>{t('web.queue.nothingMore')}</div>
      ) : null}

      {upcoming.map(({ item, i }, n) => (
        <div
          key={`${item.id}-${i}`}
          draggable={!cast}          onDragStart={(e) => {
            e.dataTransfer.setData(DRAG_ROW, String(i));
            e.dataTransfer.effectAllowed = 'move';
            setDragFrom(i);
          }}
          onDragOver={(e) => {
            if (dragFrom == null) return;
            e.preventDefault();
            setOver(i);
          }}
          onDrop={(e) => {
            if (dragFrom == null) return;
            e.preventDefault();
            e.stopPropagation();
            if (dragFrom !== i) move(dragFrom, i);
            setDragFrom(null);
            setOver(null);
          }}
          onDragEnd={() => {
            setDragFrom(null);
            setOver(null);
          }}
          style={{
            boxShadow:
              over === i && dragFrom !== i ? `inset 0 ${dragFrom != null && dragFrom < i ? -2 : 2}px 0 ${c.accent}` : 'none',
            opacity: dragFrom === i ? 0.4 : 1,
          }}>
          <Row
            item={item}
            onClick={() => void skipTo(i)}
            onUp={!cast && n > 0 ? () => move(i, i - 1) : undefined}
            onDown={!cast && i < last ? () => move(i, i + 1) : undefined}
            onRemove={cast ? undefined : () => removeAt(i)}
          />
        </div>
      ))}
    </div>
  );
}

function Row({
  item,
  active,
  playing,
  onClick,
  onUp,
  onDown,
  onRemove,
}: {
  item: BaseItem;
  active?: boolean;
  playing?: boolean;
  onClick: () => void;
  onUp?: () => void;
  onDown?: () => void;
  onRemove?: () => void;
}) {
  const c = useColors();
  const t = useT();
  const upcoming = !active;
  const editable = Boolean(onRemove);
  return (
    <div
      {...domItemProps(item)}
      className="jf-row jf-focus"
      role="button"
      tabIndex={0}
      title={t(upcoming ? 'web.queue.playSong' : playing ? 'common.pause' : 'common.play')}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onClick();
      }}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        height: QUEUE_ROW_HEIGHT,
        padding: '0 8px',
        boxSizing: 'border-box',
        borderRadius: 8,
        cursor: 'pointer',
        background: active ? c.surface : undefined,
      }}>
      <div style={{ width: 16, flexShrink: 0, display: 'flex', justifyContent: 'center', opacity: upcoming ? undefined : 1 }}>
        {upcoming ? (
          editable ? (
            <span className="jf-row-actions" style={{ display: 'flex', cursor: 'grab' }} title={t('web.queue.drag')}>
              <Ionicons name="reorder-two" size={16} color={c.textMuted} />
            </span>
          ) : null
        ) : (
          <Ionicons name={playing ? 'volume-high' : 'play'} size={14} color={c.accent} />
        )}
      </div>
      <CoverArt item={item} size={40} rounded="square" />
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{ color: active ? c.accent : c.text, fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
          title={item.name ?? ''}>
          {item.name}
        </div>
        <div style={{ color: c.textSub, fontSize: 12, marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {artistLine(item)}
        </div>
      </div>
      <span style={{ color: c.textMuted, fontSize: 12, width: 40, textAlign: 'right', fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
        {formatTicks(item.runTimeTicks)}
      </span>
      <div style={{ display: 'flex', width: 96, justifyContent: 'flex-end', flexShrink: 0 }}>
        {editable ? (
          <span className="jf-row-actions" style={{ display: 'flex' }}>
            <IconBtn name="chevron-up" label={t('web.queue.moveUp')} size={16} box={28} disabled={!onUp} onClick={() => onUp?.()} />
            <IconBtn name="chevron-down" label={t('web.queue.moveDown')} size={16} box={28} disabled={!onDown} onClick={() => onDown?.()} />
            <IconBtn name="trash-outline" label={t('web.queue.remove')} size={16} box={28} onClick={() => onRemove?.()} />
          </span>
        ) : null}
      </div>
    </div>
  );
}
