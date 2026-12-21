import { describe, expect, it } from 'vitest';

import type { BaseItem, SessionInfo } from '@/api/types';
import { castQueueFromSession, repeatArgument, shuffledAround } from '@/playback/cast-view';

function item(id: string, name: string): BaseItem {
  return { id, name, type: 'Audio', runTimeTicks: 180_000_0000 };
}

describe('castQueueFromSession', () => {
  it('follows the remote item, position, and pause using known titles', () => {
    const known = [item('a', 'One'), item('b', 'Two')];
    const entry: SessionInfo = {
      id: 's',
      nowPlayingItem: item('b', 'Two'),
      nowPlayingQueue: [{ id: 'a' }, { id: 'b' }],
      playState: { positionTicks: 20_000_0000, isPaused: false, repeatMode: 'RepeatOne', playbackOrder: 'Shuffle' },
    };
    const view = castQueueFromSession(entry, known);
    expect(view?.queue.index).toBe(1);
    expect(view?.queue.items.map((row) => row.name)).toEqual(['One', 'Two']);
    expect(view?.queue.position).toBe(20);
    expect(view?.queue.playing).toBe(true);
    expect(view?.queue.repeat).toBe('one');
    expect(view?.queue.shuffle).toBe(true);
    expect(view?.missingIds).toEqual([]);
  });

  it('keeps the current item when the queue ids are not expanded and ignores an unset check-in session with nothing playing', () => {
    const entry: SessionInfo = {
      id: 's',
      nowPlayingItem: item('b', 'Two'),
      nowPlayingQueue: [{ id: 'a' }, { id: 'b' }],
      playState: { isPaused: true },
    };
    const view = castQueueFromSession(entry, []);
    expect(view?.queue.items.map((row) => row.id)).toEqual(['b']);
    expect(view?.queue.playing).toBe(false);
    expect(view?.missingIds).toEqual(['a']);
    expect(castQueueFromSession({ id: 'idle' }, [])).toBeNull();
  });
});

describe('repeatArgument', () => {
  it('maps the player cycle onto Jellyfin names', () => {
    expect(repeatArgument('off')).toBe('RepeatNone');
    expect(repeatArgument('all')).toBe('RepeatAll');
    expect(repeatArgument('one')).toBe('RepeatOne');
  });
});

describe('shuffledAround', () => {
  it('keeps the current item first', () => {
    const items = [item('a', 'A'), item('b', 'B'), item('c', 'C')];
    const next = shuffledAround(items, 1);
    expect(next.items[0]?.id).toBe('b');
    expect(next.index).toBe(0);
    expect(next.items).toHaveLength(3);
  });
});
