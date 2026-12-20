import { createApi, type Session } from '@/api/jellyfin';
import { fetchAlbumTracks, fetchArtistTracks, fetchPlaylistTracks } from '@/api/library';
import { emitNet } from '@/api/net';
import { COLLECTION_PAGE, takeLoadedPages } from '@/api/paging';
import { queryClient } from '@/api/query';
import { queryKeys } from '@/api/query-keys';
import { fetchSrNext, fetchSrRadio, hydrateSrTracks, isSrEnabled } from '@/api/sr';
import type { BaseItem } from '@/api/types';
import { normId } from '@/lib/ids';
import { isAudio } from '@/lib/media';

type Paged = { pages?: { items?: BaseItem[] | null; totalRecordCount?: number }[] };

/** Pages already scrolled, or a previous play of this same cap. */
export function cachedCollection(pagesKey: readonly unknown[], playKey: readonly unknown[], limit: number): BaseItem[] | null {
  const paged = queryClient.getQueryData<Paged>(pagesKey);
  const fromPages = takeLoadedPages(paged?.pages, limit, COLLECTION_PAGE);
  if (fromPages) return fromPages;
  const played = queryClient.getQueryData<BaseItem[]>(playKey);
  return played ? played.slice(0, limit) : null;
}

export async function loadTracksForItem(session: Session, item: BaseItem, limit: number): Promise<BaseItem[]> {
  const api = createApi(session);
  const userId = session.userId;
  if (item.type === 'Playlist') {
    const cached = cachedCollection(
      queryKeys.playlistItems.pages(userId, item.id, COLLECTION_PAGE),
      queryKeys.playlistItems.play(userId, item.id, limit),
      limit
    );
    if (cached) {
      emitNet({ method: 'GET', path: `/Playlists/${item.id}/Items`, ms: 0, cacheHit: true });
      return cached;
    }
    const tracks = await queryClient.fetchQuery({
      queryKey: queryKeys.playlistItems.play(userId, item.id, limit),
      queryFn: () => fetchPlaylistTracks(api, item.id, limit),
    });
    return tracks.slice(0, limit);
  }
  if (item.type === 'MusicAlbum') {
    const cached = cachedCollection(
      queryKeys.albumTracks.pages(userId, item.id, COLLECTION_PAGE),
      queryKeys.albumTracks.play(userId, item.id, limit),
      limit
    );
    if (cached) {
      emitNet({ method: 'GET', path: `/Items`, ms: 0, cacheHit: true, action: 'album-play' });
      return cached;
    }
    const tracks = await queryClient.fetchQuery({
      queryKey: queryKeys.albumTracks.play(userId, item.id, limit),
      queryFn: () => fetchAlbumTracks(api, item.id, limit),
    });
    return tracks.slice(0, limit);
  }
  if (item.type === 'MusicArtist') {
    const cached = cachedCollection(
      queryKeys.artistTracks.pages(userId, item.id, COLLECTION_PAGE),
      queryKeys.artistTracks.play(userId, item.id, limit),
      limit
    );
    if (cached) {
      emitNet({ method: 'GET', path: `/Items`, ms: 0, cacheHit: true, action: 'artist-play' });
      return cached;
    }
    const tracks = await queryClient.fetchQuery({
      queryKey: queryKeys.artistTracks.play(userId, item.id, limit),
      queryFn: () => fetchArtistTracks(api, item.id, limit),
    });
    return tracks.slice(0, limit);
  }
  return [];
}

/** Tracks to append when the queue is ending. SR next, then Instant Mix, skipping ids already queued. */
export async function loadContinuationTracks(
  session: Session,
  currentId: string,
  queuedIds: string[],
  limit: number,
): Promise<BaseItem[]> {
  const seen = new Set(queuedIds.map((id) => normId(id)).filter(Boolean));
  const fresh = (items: BaseItem[]) =>
    items.filter((item) => isAudio(item) && !seen.has(normId(item.id))).slice(0, limit);
  if (isSrEnabled()) {
    try {
      const payload = await fetchSrNext(currentId, limit);
      const extra = fresh(await hydrateSrTracks(session, payload));
      if (extra.length) return extra;
    } catch {
      // Smart Recommendations is optional. Instant Mix still extends the queue.
    }
  }
  try {
    const mix = await createApi(session).instantMix(currentId, limit);
    return fresh(mix.items ?? []);
  } catch {
    return [];
  }
}

/** SR radio when it is on, otherwise Jellyfin Instant Mix. */
export async function loadTracksForMix(session: Session, item: BaseItem, limit: number): Promise<BaseItem[]> {
  const api = createApi(session);
  if (isSrEnabled()) {
    try {
      const kind = item.type === 'MusicArtist' ? 'artist' : item.type === 'MusicAlbum' ? 'album' : 'track';
      const payload = await fetchSrRadio(kind, item.id, limit);
      const items = await hydrateSrTracks(session, payload);
      if (items.length) return items.filter(isAudio).slice(0, limit);
    } catch {
      // Fall through to Jellyfin Instant Mix.
    }
  }
  const mix = await api.instantMix(item.id, limit);
  return (mix.items ?? []).filter(isAudio).slice(0, limit);
}
