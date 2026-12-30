/**
 * Whether the play button should show a spinner instead of play/pause.
 * `playing` is the play intent. Buffering only counts while the user wants to hear
 * audio: a paused queue may keep prefetching and must still offer Play.
 */
export function isTransportBusy(state: {
  preparing: boolean;
  buffering: boolean;
  playing: boolean;
  extending?: boolean;
}): boolean {
  return state.preparing || Boolean(state.extending) || (state.buffering && state.playing);
}

/**
 * How long the end-of-queue extend may stay in flight before it is abandoned.
 * Covers seed resolution, the SR radio request and track hydration; a cold server
 * needs well over ten seconds, and giving up drops the batch.
 */
export const EXTEND_TIMEOUT_MS = 30000;

export function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('timeout')), ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}
