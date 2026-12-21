import type { BaseItem, SessionInfo } from '@/api/types';
import { ticksToSeconds } from '@/lib/format';
import type { RepeatModeUi } from '@/playback/engine-types';

export type CastQueue = {
  items: BaseItem[];
  index: number;
  position: number;
  playing: boolean;
  repeat: RepeatModeUi;
  shuffle: boolean;
};

function norm(id?: string | null): string {
  return (id ?? '').replace(/-/g, '').toLowerCase();
}

function repeatOf(mode?: string | null): RepeatModeUi {
  if (mode === 'RepeatOne') return 'one';
  if (mode === 'RepeatAll') return 'all';
  return 'off';
}

export function repeatArgument(mode: RepeatModeUi): string {
  if (mode === 'one') return 'RepeatOne';
  if (mode === 'all') return 'RepeatAll';
  return 'RepeatNone';
}

/**
 * What the player should show for a remote session.
 * `known` supplies artwork and titles for queue ids the session does not expand.
 */
export function castQueueFromSession(entry: SessionInfo, known: BaseItem[]): { queue: CastQueue; missingIds: string[] } | null {
  const byId = new Map<string, BaseItem>();
  for (const item of known) {
    const key = norm(item.id);
    if (key) byId.set(key, item);
  }
  const playing = entry.nowPlayingItem;
  if (playing?.id && playing.type === 'Audio') byId.set(norm(playing.id), playing);

  const ids = (entry.nowPlayingQueue ?? []).map((item) => item.id).filter((id): id is string => Boolean(id));
  const ordered = ids.length ? ids : playing?.id ? [playing.id] : [];
  if (!ordered.length) return null;

  const missingIds: string[] = [];
  const items: BaseItem[] = [];
  for (const id of ordered) {
    const found = byId.get(norm(id));
    if (found) items.push(found);
    else missingIds.push(id);
  }
  if (!items.length) return null;

  const currentKey = norm(playing?.id);
  let index = currentKey ? items.findIndex((item) => norm(item.id) === currentKey) : 0;
  if (index < 0) index = 0;

  return {
    queue: {
      items,
      index,
      position: ticksToSeconds(entry.playState?.positionTicks),
      playing: Boolean(playing) && entry.playState?.isPaused === false,
      repeat: repeatOf(entry.playState?.repeatMode),
      shuffle: entry.playState?.playbackOrder === 'Shuffle',
    },
    missingIds,
  };
}

/** Current item stays first. The rest are shuffled. */
export function shuffledAround(items: BaseItem[], index: number): { items: BaseItem[]; index: number } {
  if (items.length <= 1) return { items: [...items], index: 0 };
  const at = Math.min(Math.max(0, index), items.length - 1);
  const current = items[at] as BaseItem;
  const rest = items.filter((_, i) => i !== at);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const swap = rest[i] as BaseItem;
    rest[i] = rest[j] as BaseItem;
    rest[j] = swap;
  }
  return { items: [current, ...rest], index: 0 };
}
