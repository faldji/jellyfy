import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import type { BaseItem } from '@/api/types';
import { CoverArt } from '@/components/CoverArt';
import { artistLine, formatTicks } from '@/lib/format';
import { usePlayer } from '@/store/player';
import { useWebShell } from '@/store/web-shell';
import { useColors } from '@/theme/useColors';

const DRAG_ROW = 'application/x-jellyfy-queue-row';

/** Right-hand overlay: now playing + drag-to-reorder queue. No persistent right panel. */
export function QueueDrawer() {
  const c = useColors();
  const open = useWebShell((s) => s.queueOpen);
  const setOpen = useWebShell((s) => s.setQueueOpen);
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const current = usePlayer((s) => s.current);
  const skipTo = usePlayer((s) => s.skipTo);
  const removeAt = usePlayer((s) => s.removeAt);
  const move = usePlayer((s) => s.move);
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [over, setOver] = useState<number | null>(null);

  if (!open) return null;
  const upcoming = queue.map((item, i) => ({ item, i })).filter((row) => row.i > index);

  return (
    <div style={{ position: 'fixed', inset: 0, bottom: 88, zIndex: 900 }}>
      <div style={{ position: 'absolute', inset: 0 }} onMouseDown={() => setOpen(false)} />
      <div
        style={{
          position: 'absolute',
          top: 8,
          right: 8,
          bottom: 8,
          width: 400,
          maxWidth: 'calc(100vw - 16px)',
          background: c.bg,
          border: `1px solid ${c.hairline}`,
          borderRadius: 14,
          boxShadow: '0 20px 60px rgba(0,0,0,0.55)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 }}>
          <Text style={{ color: c.text, fontSize: 18, fontWeight: '800' }}>Queue</Text>
          <Pressable onPress={() => setOpen(false)} accessibilityLabel="Close queue" accessibilityRole="button">
            <Ionicons name="close" size={22} color={c.textSub} />
          </Pressable>
        </View>
        <div style={{ flex: 1, overflowY: 'auto', padding: '0 12px 16px' }}>
          {current ? (
            <>
              <Label text="Now playing" />
              <Row item={current} active onClick={() => undefined} />
            </>
          ) : (
            <Text style={{ color: c.textSub, padding: 12 }}>Nothing is queued.</Text>
          )}
          {upcoming.length ? <Label text="Next up" /> : null}
          {upcoming.map(({ item, i }) => (
            <div
              key={`${item.id}-${i}`}
              draggable
              onDragStart={(e) => {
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
                e.preventDefault();
                if (dragFrom != null && dragFrom !== i) move(dragFrom, i);
                setDragFrom(null);
                setOver(null);
              }}
              onDragEnd={() => {
                setDragFrom(null);
                setOver(null);
              }}
              style={{
                borderTop: over === i && dragFrom !== i ? `2px solid ${c.accent}` : '2px solid transparent',
                opacity: dragFrom === i ? 0.4 : 1,
                cursor: 'grab',
              }}>
              <Row item={item} onClick={() => void skipTo(i)} onRemove={() => removeAt(i)} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function Label({ text }: { text: string }) {
  const c = useColors();
  return <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: '700', padding: 8, marginTop: 8 }}>{text.toUpperCase()}</Text>;
}

function Row({
  item,
  active,
  onClick,
  onRemove,
}: {
  item: BaseItem;
  active?: boolean;
  onClick: () => void;
  onRemove?: () => void;
}) {
  const c = useColors();
  const [hover, setHover] = useState(false);
  return (
    <Pressable
      onPress={onClick}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      accessibilityRole="button"
      accessibilityLabel={item.name}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        padding: 8,
        borderRadius: 8,
        backgroundColor: hover ? c.surface : 'transparent',
      }}>
      <CoverArt item={item} size={44} rounded="album" />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: active ? c.accent : c.text, fontSize: 14, fontWeight: '600' }}>
          {item.name}
        </Text>
        <Text numberOfLines={1} style={{ color: c.textSub, fontSize: 12 }}>
          {artistLine(item)}
        </Text>
      </View>
      <Text style={{ color: c.textMuted, fontSize: 12 }}>{formatTicks(item.runTimeTicks)}</Text>
      {onRemove ? (
        <Pressable onPress={onRemove} accessibilityLabel="Remove from queue" style={{ opacity: hover ? 1 : 0 }}>
          <Ionicons name="close" size={18} color={c.textSub} />
        </Pressable>
      ) : null}
    </Pressable>
  );
}
