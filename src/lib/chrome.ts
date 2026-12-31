import type { Href } from 'expo-router';

import type { MessageKey } from '@/i18n';

export const CHROME_HIDDEN = ['/player', '/queue', '/add-to-playlist', '/create-playlist'] as const;

export function hideAppChrome(pathname: string): boolean {
  return CHROME_HIDDEN.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export type AppTabKey = 'index' | 'search' | 'library' | 'queue';

export const APP_TABS: {
  key: AppTabKey;
  href: Href;
  label: MessageKey;
  /** Ionicons names; `queue` uses the MaterialCommunityIcons queue glyph. */
  on: 'home' | 'search' | 'library' | 'playlist-music';
  off: 'home-outline' | 'search-outline' | 'library-outline' | 'playlist-music';
}[] = [
  { key: 'index', href: '/', label: 'common.home', on: 'home', off: 'home-outline' },
  { key: 'search', href: '/search', label: 'common.search', on: 'search', off: 'search-outline' },
  { key: 'library', href: '/library', label: 'common.libraryTab', on: 'library', off: 'library-outline' },
  { key: 'queue', href: '/queue', label: 'common.queue', on: 'playlist-music', off: 'playlist-music' },
];

export function tabFromPathname(pathname: string): AppTabKey | null {
  if (pathname === '/' || pathname === '') return 'index';
  if (pathname.startsWith('/search')) return 'search';
  if (pathname.startsWith('/library')) return 'library';
  return null;
}
