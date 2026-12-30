import type { BaseItem } from '@/api/types';
import { useTransportPlaying } from '@/hooks/use-cast-mirror';
import { isTransportBusy } from '@/lib/transport-busy';
import { usePlayer } from '@/store/player';

export function useCollectionPlayback(contextId?: string, items: BaseItem[] = [], seed?: BaseItem | null) {
  const playCollection = usePlayer((s) => s.playCollection);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const playing = useTransportPlaying();
  const preparing = usePlayer((s) => s.preparing);
  const buffering = usePlayer((s) => s.buffering);
  const extending = usePlayer((s) => s.extending);
  const activeId = usePlayer((s) => s.contextId);
  const active = Boolean(contextId && activeId === contextId);

  return {
    active,
    playing: active && playing,
    /** Spinner state, same rule as the player bar. The button stays pressable (pause / cancel). */
    busy: active && isTransportBusy({ preparing, buffering, playing, extending }),
    /** Tracks are still being fetched; a second start or shuffle would race it. */
    preparing: active && preparing,
    play() {
      if (active) {
        void togglePlay();
        return;
      }
      void playCollection(items, {
        contextId,
        seed: seed ?? undefined,
        continueWithSr: Boolean(contextId?.startsWith('radio:') || contextId?.startsWith('mix:')),
      });
    },
    shuffle() {
      void playCollection(items, {
        contextId,
        seed: seed ?? undefined,
        shuffle: true,
        continueWithSr: Boolean(contextId?.startsWith('radio:') || contextId?.startsWith('mix:')),
      });
    },
  };
}
