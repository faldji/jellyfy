/**
 * A reloaded web page forgets it was casting. The target is remembered so the page can take up
 * the remote control again. Native has no localStorage, so nothing is kept there.
 */
import type { Session } from '@/api/jellyfin';
import type { CastTarget } from '@/store/cast';

const KEY = 'jellyfy.cast';

type Saved = { userId: string; serverUrl: string; target: CastTarget };

export function saveCast(session: Session | null, target: CastTarget | null): void {
  try {
    if (!target) globalThis.localStorage?.removeItem(KEY);
    else if (session) {
      const saved: Saved = { userId: session.userId, serverUrl: session.serverUrl, target };
      globalThis.localStorage?.setItem(KEY, JSON.stringify(saved));
    }
  } catch {
    // Storage can be full or blocked. The page then starts as a local player.
  }
}

export function savedCast(session: Session | null): CastTarget | null {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as Saved) : null;
    if (!session || saved?.userId !== session.userId || saved.serverUrl !== session.serverUrl) return null;
    return saved.target;
  } catch {
    return null;
  }
}
