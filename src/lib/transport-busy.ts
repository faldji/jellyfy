/**
 * Whether the play button should show a spinner instead of play/pause.
 * `playing` is the play intent. Buffering only counts while the user wants to hear
 * audio: a paused queue may keep prefetching and must still offer Play.
 */
export function isTransportBusy(state: { preparing: boolean; buffering: boolean; playing: boolean }): boolean {
  return state.preparing || (state.buffering && state.playing);
}
