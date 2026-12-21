import type { Href } from 'expo-router';

import { createApi } from '@/api/jellyfin';
import { findArtistByName } from '@/api/library';
import type { BaseItem } from '@/api/types';
import { APP_TABS } from '@/lib/chrome';
import { primaryArtistName } from '@/lib/format';
import { getSession } from '@/store/auth';
import { useToast } from '@/store/toast';
import { useUi } from '@/store/ui';

type OverlayRouter = {
  canDismiss: () => boolean;
  dismiss: (count?: number) => void;
  canGoBack: () => boolean;
  back: () => void;
  replace: (href: Href) => void;
};

export function hrefForItem(item: Pick<BaseItem, 'id' | 'type' | 'name'>): Href {
  switch (item.type) {
    case 'MusicAlbum':
      return { pathname: '/album/[id]', params: { id: item.id } };
    case 'MusicArtist':
      return { pathname: '/artist/[id]', params: { id: item.id } };
    case 'Playlist':
      return { pathname: '/playlist/[id]', params: { id: item.id } };
    case 'MusicGenre':
    case 'Genre':
      return { pathname: '/genre/[name]', params: { name: item.id, title: item.name } };
    default:
      return { pathname: '/album/[id]', params: { id: item.id } };
  }
}

/** Open the track's first artist. Looks the name up when the item has no artist id. */
export function openPrimaryArtist(router: { push: (href: Href) => void }, item: BaseItem) {
  const artistId = item.artistItems?.[0]?.id ?? item.albumArtists?.[0]?.id;
  if (artistId) {
    router.push({ pathname: '/artist/[id]', params: { id: artistId } });
    return;
  }
  const artistName = primaryArtistName(item);
  if (!artistName) return;
  const session = getSession();
  if (!session) return;
  void findArtistByName(createApi(session), artistName).then((id) => {
    if (id) router.push({ pathname: '/artist/[id]', params: { id } });
    else useToast.getState().show('Could not open this artist.');
  });
}

/** Close a modal (now playing, queue) without dispatching GO_BACK on an empty stack. */
export function closeOverlay(router: OverlayRouter) {
  try {
    if (router.canDismiss()) {
      router.dismiss();
      return;
    }
  } catch {
    // canDismiss can throw from a root layout.
  }
  try {
    if (router.canGoBack()) {
      router.back();
      return;
    }
  } catch {
    // No history entry (reload on /player, cold deep link).
  }
  const tab = APP_TABS.find((entry) => entry.key === useUi.getState().lastTab) ?? APP_TABS[0];
  router.replace(tab.href);
}
