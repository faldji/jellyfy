import { Ionicons } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';

import { useSearchAll } from '@/api/hooks';
import type { BaseItem } from '@/api/types';
import { CoverArt } from '@/components/CoverArt';
import { Glyph, type GlyphName } from '@/components/Glyph';
import { useDebounced } from '@/hooks/use-debounce';
import { useT, type MessageKey, type Translate } from '@/i18n';
import { artistLine } from '@/lib/format';
import { isAudio } from '@/lib/media';
import { hrefForItem } from '@/lib/navigation';
import { usePlayer } from '@/store/player';
import { useRecents } from '@/store/recents';
import { useWebShell } from '@/store/web-shell';
import { useColors } from '@/theme/useColors';

type Entry =
  | { key: string; kind: 'nav'; label: MessageKey; icon: GlyphName; href: Href }
  | { key: string; kind: 'item'; item: BaseItem };

const NAV: Extract<Entry, { kind: 'nav' }>[] = [
  { key: 'home', kind: 'nav', label: 'web.palette.goHome', icon: 'home-outline', href: '/' },
  { key: 'browse', kind: 'nav', label: 'web.browse', icon: 'compass-outline', href: '/search' },
  { key: 'library', kind: 'nav', label: 'web.palette.goLibrary', icon: 'library-outline', href: '/library' },
  { key: 'likes', kind: 'nav', label: 'web.palette.goLikedSongs', icon: 'heart-outline', href: '/likes' },
  { key: 'settings', kind: 'nav', label: 'web.palette.openSettings', icon: 'settings-outline', href: '/settings' },
];

/** Cmd/Ctrl+K or "/" search over the whole library. Enter plays songs and opens everything else. */
export function CommandPalette() {
  const open = useWebShell((s) => s.paletteOpen);
  return open ? <PaletteBody /> : null;
}

function PaletteBody() {
  const c = useColors();
  const t = useT();
  const router = useRouter();
  const setOpen = useWebShell((s) => s.setPaletteOpen);
  const playItem = usePlayer((s) => s.playItem);
  const touchQuery = useRecents((s) => s.touchQuery);
  const [term, setTerm] = useState('');
  const [cursor, setCursor] = useState(0);
  const q = useDebounced(term.trim(), 200);
  const search = useSearchAll(q, q.length >= 2);

  const entries: Entry[] = useMemo(() => {
    if (q.length < 2) {
      const needle = term.trim().toLowerCase();
      return needle ? NAV.filter((e) => t(e.label).toLowerCase().includes(needle)) : NAV;
    }
    return (search.data?.items ?? []).slice(0, 12).map((item) => ({ key: item.id, kind: 'item' as const, item }));
  }, [q, term, search.data?.items, t]);

  const active = Math.min(cursor, Math.max(0, entries.length - 1));
  const setActive = setCursor;
  const close = () => setOpen(false);
  const run = (entry: Entry | undefined) => {
    if (!entry) return;
    close();
    if (entry.kind === 'nav') {
      router.navigate(entry.href);
      return;
    }
    if (q) touchQuery(q);
    if (isAudio(entry.item)) void playItem(entry.item);
    else router.push(hrefForItem(entry.item));
  };

  return (
    <div
      style={{ position: 'fixed', inset: 0, zIndex: 1100, background: c.overlay, display: 'flex', justifyContent: 'center', alignItems: 'flex-start', paddingTop: '14vh' }}
      onMouseDown={close}>
      <div
        role="dialog"
        aria-label={t('web.palette.label')}
        onMouseDown={(e) => e.stopPropagation()}
        style={{ width: 600, maxWidth: 'calc(100vw - 32px)', fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif', background: c.bg, border: `1px solid ${c.hairline}`, borderRadius: 14, boxShadow: '0 24px 70px rgba(0,0,0,0.6)', overflow: 'hidden' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: `1px solid ${c.hairline}` }}>
          <Ionicons name="search" size={18} color={c.textSub} />
          <input
            autoFocus
            value={term}
            placeholder={t('web.palette.placeholder')}
            onChange={(e) => {
              setTerm(e.target.value);
              setCursor(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setActive((i) => Math.min(entries.length - 1, i + 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setActive((i) => Math.max(0, i - 1));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                run(entries[active]);
              } else if (e.key === 'Escape') {
                close();
              }
            }}
            style={{ flex: 1, minWidth: 0, background: 'transparent', border: 'none', outline: 'none', color: c.text, fontSize: 16, fontFamily: 'inherit' }}
          />
          <span style={{ color: c.textMuted, fontSize: 11, border: `1px solid ${c.hairline}`, borderRadius: 4, padding: '1px 5px' }}>Esc</span>
        </div>
        <div style={{ maxHeight: 420, overflowY: 'auto', padding: 6 }}>
          {q.length >= 2 && search.isLoading ? <Text style={{ color: c.textSub, padding: 12 }}>{t('web.palette.searching')}</Text> : null}
          {q.length >= 2 && !search.isLoading && !entries.length ? (
            <Text style={{ color: c.textSub, padding: 12 }}>{t('web.palette.noResults', { query: q })}</Text>
          ) : null}
          {entries.map((entry, i) => (
            <div
              key={entry.key}
              role="option"
              aria-selected={i === active}
              onMouseMove={() => setActive(i)}
              onClick={() => run(entry)}
              style={{ display: 'flex', alignItems: 'center', gap: 12, padding: 8, borderRadius: 8, cursor: 'pointer', background: i === active ? c.elevate : 'transparent' }}>
              {entry.kind === 'nav' ? (
                <>
                  <View style={{ width: 40, alignItems: 'center' }}>
                    <Glyph name={entry.icon} size={20} color={c.textSub} />
                  </View>
                  <span style={{ color: c.text, fontSize: 14, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t(entry.label)}</span>
                </>
              ) : (
                <>
                  <CoverArt item={entry.item} size={40} rounded={entry.item.type === 'MusicArtist' ? 'circle' : 'album'} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ color: c.text, fontSize: 14, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{entry.item.name}</div>
                    <div style={{ color: c.textSub, fontSize: 12, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{kindLabel(entry.item, t)}</div>
                  </div>
                  <span style={{ color: c.textMuted, fontSize: 11, flexShrink: 0, whiteSpace: 'nowrap' }}>{t(isAudio(entry.item) ? 'web.palette.enterToPlay' : 'web.palette.enterToOpen')}</span>
                </>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function kindLabel(item: BaseItem, t: Translate): string {
  const artist = artistLine(item);
  switch (item.type) {
    case 'MusicArtist':
      return t('common.artist');
    case 'MusicAlbum':
      return artist ? t('web.palette.albumBy', { artist }) : t('common.album');
    case 'Playlist':
      return t('common.playlist');
    case 'MusicGenre':
    case 'Genre':
      return t('web.genre');
    default:
      return artist ? t('web.palette.songBy', { artist }) : t('common.song');
  }
}
