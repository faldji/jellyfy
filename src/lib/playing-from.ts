import type { Href } from 'expo-router';

import type { BaseItem } from '@/api/types';

export function playingFrom(
  contextId: string | null,
  current: BaseItem,
): { kicker: string; label: string; href?: Href } {
  if (contextId === 'likes') {
    return { kicker: 'Playing from', label: 'Liked Songs', href: '/(app)/(tabs)/likes' };
  }
  if (contextId === 'downloads') {
    return { kicker: 'Playing from', label: 'Downloads', href: '/downloads' };
  }
  if (contextId === 'library') {
    return { kicker: 'Playing from', label: 'Your Library', href: '/(app)/(tabs)/library' };
  }
  if (contextId === 'search') {
    return { kicker: 'Playing from', label: 'Search', href: '/(app)/(tabs)/search' };
  }
  if (contextId?.startsWith('radio:')) {
    const id = contextId.slice(6);
    return {
      kicker: 'Playing from',
      label: 'Radio',
      href: { pathname: '/radio/[id]', params: { id } },
    };
  }
  if (contextId?.startsWith('mix:')) {
    const id = contextId.slice(4);
    return {
      kicker: 'Playing from',
      label: 'Mix',
      href: { pathname: '/artist/[id]', params: { id } },
    };
  }
  if (contextId && current.albumId && contextId === current.albumId) {
    return {
      kicker: 'Playing from',
      label: current.album ?? 'Album',
      href: { pathname: '/album/[id]', params: { id: current.albumId } },
    };
  }
  if (contextId && contextId !== current.id) {
    const artistMatch =
      current.artistItems?.some((entry) => entry.id === contextId) ||
      current.albumArtists?.some((entry) => entry.id === contextId);
    if (artistMatch) {
      return {
        kicker: 'Playing from',
        label: current.albumArtist ?? current.artists?.[0] ?? 'Artist',
        href: { pathname: '/artist/[id]', params: { id: contextId } },
      };
    }
    return {
      kicker: 'Playing from',
      label: 'Playlist',
      href: { pathname: '/playlist/[id]', params: { id: contextId } },
    };
  }
  if (current.albumId) {
    return {
      kicker: 'Now playing',
      label: current.album ?? 'Queue',
      href: { pathname: '/album/[id]', params: { id: current.albumId } },
    };
  }
  return { kicker: 'Now playing', label: 'Queue' };
}
