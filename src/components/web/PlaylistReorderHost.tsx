import { useQueryClient } from '@tanstack/react-query';
import { usePathname } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';

import { jellyfinFetch } from '@/api/client';
import { useItem, usePlaylistTrackPages } from '@/api/hooks';
import { invalidateLibraryQueries } from '@/api/query-keys';
import { translate } from '@/i18n';
import { useAuth } from '@/store/auth';
import { useToast } from '@/store/toast';
import { useColors } from '@/theme/useColors';

const MARK = 'data-reorder-over';

/**
 * Drag-to-reorder for the song rows of the open playlist page. Works on the rows the shared
 * page already renders (tagged with data-item-id), so the mobile page stays untouched.
 */
export function PlaylistReorderHost() {
  const pathname = usePathname();
  const id = /^\/playlist\/([^/]+)/.exec(pathname)?.[1];
  if (!id) return null;
  return <Reorder id={decodeURIComponent(id)} />;
}

function Reorder({ id }: { id: string }) {
  const c = useColors();
  const session = useAuth((s) => s.session);
  const client = useQueryClient();
  const toast = useToast((s) => s.show);
  const playlist = useItem(id);
  const tracks = usePlaylistTrackPages(id);
  const items = useMemo(() => tracks.data?.pages.flatMap((p) => p.items ?? []) ?? [], [tracks.data]);
  const canEdit = playlist.data?.canDelete !== false;
  const drag = useRef<number | null>(null);
  const latest = useRef({ items, canEdit, session });
  latest.current = { items, canEdit, session };

  useEffect(() => {
    const rowEls = () => {
      const ids = new Set(latest.current.items.map((i) => i.id));
      return Array.from(document.querySelectorAll<HTMLElement>('[data-item-id]')).filter((el) =>
        ids.has(el.dataset.itemId ?? '')
      );
    };
    const rowOf = (target: EventTarget | null) => {
      const el = (target as HTMLElement | null)?.closest?.('[data-item-id]') as HTMLElement | null;
      return el ? rowEls().indexOf(el) : -1;
    };
    const clearMarks = () =>
      document.querySelectorAll<HTMLElement>(`[${MARK}]`).forEach((el) => {
        el.removeAttribute(MARK);
        el.style.boxShadow = '';
      });

    const onStart = (e: DragEvent) => {
      const idx = latest.current.canEdit ? rowOf(e.target) : -1;
      drag.current = idx >= 0 ? idx : null;
    };
    const onOver = (e: DragEvent) => {
      if (drag.current == null) return;
      const idx = rowOf(e.target);
      if (idx < 0) return;
      e.preventDefault();
      clearMarks();
      const el = rowEls()[idx];
      el.setAttribute(MARK, '1');
      el.style.boxShadow = `inset 0 ${idx > drag.current ? -2 : 2}px 0 ${c.accent}`;
    };
    const onDrop = (e: DragEvent) => {
      const from = drag.current;
      const to = rowOf(e.target);
      drag.current = null;
      clearMarks();
      const { items: list, session: s } = latest.current;
      if (from == null || to < 0 || from === to || !s) return;
      const entry = list[from]?.playlistItemId;
      if (!entry) return;
      e.preventDefault();
      jellyfinFetch(s.serverUrl, `/Playlists/${id}/Items/${entry}/Move/${to}`, { auth: s, method: 'POST' })
        .then(() => invalidateLibraryQueries(client))
        .catch((error: unknown) => {
          console.warn('Playlist reorder failed', error);
          toast(translate('web.reorderFailed'));
        });
    };
    const onEnd = () => {
      drag.current = null;
      clearMarks();
    };
    document.addEventListener('dragstart', onStart);
    document.addEventListener('dragover', onOver);
    document.addEventListener('drop', onDrop);
    document.addEventListener('dragend', onEnd);
    return () => {
      document.removeEventListener('dragstart', onStart);
      document.removeEventListener('dragover', onOver);
      document.removeEventListener('drop', onDrop);
      document.removeEventListener('dragend', onEnd);
      clearMarks();
    };
  }, [id, c.accent, client, toast]);

  return null;
}
