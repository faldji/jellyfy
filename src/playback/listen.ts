/** A listen that has started and not yet been left, saved with the queue. */
export type OpenListen = {
  trackId: string;
  sessionId: string;
  /** When it last played. */
  at: number;
};

/** SR ends a listening session after this long without activity. */
export const LISTEN_RESUME_MS = 30 * 60_000;

/** Whether restoring `trackId` part-way through carries on the saved listen. */
export function canResumeListen(
  saved: OpenListen | undefined,
  trackId: string | undefined,
  position: number,
  now: number,
): saved is OpenListen {
  return Boolean(saved && saved.trackId === trackId && position > 0 && now - saved.at <= LISTEN_RESUME_MS);
}
