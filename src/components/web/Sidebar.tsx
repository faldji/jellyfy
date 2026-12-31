import { usePathname, useRouter, type Href } from 'expo-router';
import { useRef, useState } from 'react';

import { useAddToPlaylist, useItems } from '@/api/hooks';
import { CoverArt } from '@/components/CoverArt';
import { Glyph, type GlyphName } from '@/components/Glyph';
import { IconBtn } from '@/components/web/ui';
import { useT, type MessageKey } from '@/i18n';
import { DRAG_ITEM_TYPE } from '@/lib/web-items';
import { useUi } from '@/store/ui';
import { SIDEBAR_RAIL, useWebShell } from '@/store/web-shell';
import { useColors } from '@/theme/useColors';

const NAV: { key: string; label: MessageKey; href: Href; on: GlyphName; off: GlyphName; match: (p: string) => boolean }[] = [
  { key: 'home', label: 'common.home', href: '/', on: 'home', off: 'home-outline', match: (p) => p === '/' || p === '' },
  { key: 'search', label: 'web.browse', href: '/search', on: 'compass', off: 'compass-outline', match: (p) => p.startsWith('/search') },
  { key: 'library', label: 'common.library', href: '/library', on: 'library', off: 'library-outline', match: (p) => p.startsWith('/library') },
  { key: 'likes', label: 'common.likedSongs', href: '/likes', on: 'heart', off: 'heart-outline', match: (p) => p.startsWith('/likes') },
];

function NavRow({
  icon,
  label,
  active,
  collapsed,
  onPress,
}: {
  icon: GlyphName;
  label: string;
  active?: boolean;
  collapsed: boolean;
  onPress: () => void;
}) {
  const c = useColors();
  return (
    <button
      type="button"
      className="jf-btn jf-nav"
      title={label}
      aria-label={label}
      aria-current={active ? 'page' : undefined}
      onClick={onPress}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 14,
        height: 40,
        flexShrink: 0,
        width: '100%',
        padding: collapsed ? 0 : '0 12px',
        justifyContent: collapsed ? 'center' : 'flex-start',
        borderRadius: 8,
        background: active ? c.elevate : undefined,
        color: active ? c.text : c.textSub,
        fontSize: 14,
        fontWeight: 600,
        fontFamily: 'inherit',
      }}>
      <Glyph name={icon} size={20} color={active ? c.text : c.textSub} />
      {collapsed ? null : <span style={{ minWidth: 0, textAlign: 'left', lineHeight: '17px', display: '-webkit-box', WebkitBoxOrient: 'vertical', WebkitLineClamp: 2, overflow: 'hidden' }}>{label}</span>}
    </button>
  );
}

function PlaylistRow({ id, name, item, collapsed, active }: { id: string; name: string; item: Parameters<typeof CoverArt>[0]['item']; collapsed: boolean; active: boolean }) {
  const c = useColors();
  const router = useRouter();
  const add = useAddToPlaylist();
  const [drop, setDrop] = useState(false);
  return (
    <div
      className="jf-row jf-focus"
      role="link"
      tabIndex={0}
      aria-current={active ? 'page' : undefined}
      onClick={() => router.push({ pathname: '/playlist/[id]', params: { id } })}
      onKeyDown={(e) => {
        if (e.key === 'Enter') router.push({ pathname: '/playlist/[id]', params: { id } });
      }}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes(DRAG_ITEM_TYPE)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
        setDrop(true);
      }}
      onDragLeave={() => setDrop(false)}
      onDrop={(e) => {
        setDrop(false);
        const raw = e.dataTransfer.getData(DRAG_ITEM_TYPE);
        if (!raw) return;
        e.preventDefault();
        const dragged = JSON.parse(raw) as { id: string; type?: string };
        if (dragged.type && dragged.type !== 'Audio') return;
        add.mutate({ playlistId: id, ids: [dragged.id] });
      }}
      title={name}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 12,
        padding: collapsed ? '6px 0' : '6px 8px',
        justifyContent: collapsed ? 'center' : 'flex-start',
        borderRadius: 8,
        cursor: 'pointer',
        background: drop ? c.elevateHover : active ? c.elevate : undefined,
        outline: drop ? `2px solid ${c.accent}` : 'none',
      }}>
      <CoverArt item={item} size={36} rounded="album" />
      {collapsed ? null : (
        <span style={{ color: c.text, fontSize: 14, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{name}</span>
      )}
    </div>
  );
}

export function Sidebar() {
  const c = useColors();
  const t = useT();
  const router = useRouter();
  const pathname = usePathname();
  const collapsed = useWebShell((s) => s.sidebarCollapsed);
  const width = useWebShell((s) => s.sidebarWidth);
  const toggle = useWebShell((s) => s.toggleSidebar);
  const setWidth = useWebShell((s) => s.setSidebarWidth);
  const openCreatePlaylist = useUi((s) => s.openCreatePlaylist);
  const playlists = useItems(['web-sidebar-playlists'], {
    includeItemTypes: ['Playlist'],
    recursive: true,
    sortBy: ['SortName'],
    limit: 100,
  });
  const drag = useRef<{ x: number; w: number } | null>(null);
  const [resizing, setResizing] = useState(false);
  const outer = collapsed ? SIDEBAR_RAIL : width;

  return (
    <div style={{ position: 'relative', width: outer, flexShrink: 0, display: 'flex', flexDirection: 'column', padding: '12px 8px', gap: 8, boxSizing: 'border-box', fontFamily: 'system-ui, -apple-system, Segoe UI, sans-serif' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : 'space-between', padding: collapsed ? 0 : '0 8px', height: 36 }}>
        {collapsed ? null : <span style={{ color: c.text, fontSize: 20, fontWeight: 900, letterSpacing: -0.5 }}>Jellyfy</span>}
        <IconBtn name={collapsed ? 'chevron-forward' : 'chevron-back'} label={t('web.withShortcut', { label: t(collapsed ? 'web.sidebar.expand' : 'web.sidebar.collapse'), shortcut: '[' })} box={32} onClick={toggle} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        {NAV.map((n) => {
          const active = n.match(pathname);
          return (
            <NavRow
              key={n.key}
              icon={active ? n.on : n.off}
              label={t(n.label)}
              active={active}
              collapsed={collapsed}
              onPress={() => router.navigate(n.href)}
            />
          );
        })}
      </div>

      <div style={{ height: 1, background: c.hairline, margin: '4px 6px' }} />

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : 'space-between', padding: collapsed ? 0 : '0 0 0 8px' }}>
        {collapsed ? null : <span style={{ color: c.textMuted, fontSize: 12, fontWeight: 700, letterSpacing: 0.6, textTransform: 'uppercase', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{t('common.playlists')}</span>}
        <IconBtn name="add" label={t('common.newPlaylist')} box={32} onClick={openCreatePlaylist} />
      </div>

      <div className="jf-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
        {(playlists.data?.items ?? []).map((p) => (
          <PlaylistRow key={p.id} id={p.id} name={p.name ?? t('common.playlist')} item={p} collapsed={collapsed} active={pathname === `/playlist/${p.id}`} />
        ))}
      </div>

      <NavRow
        icon="settings-outline"
        label={t('common.settings')}
        active={pathname.startsWith('/settings')}
        collapsed={collapsed}
        onPress={() => router.navigate('/settings')}
      />

      {collapsed ? null : (
        <div
          role="separator"
          aria-label={t('web.sidebar.resize')}
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            drag.current = { x: e.clientX, w: width };
            setResizing(true);
          }}
          onPointerMove={(e) => {
            if (drag.current) setWidth(drag.current.w + e.clientX - drag.current.x);
          }}
          onPointerUp={() => {
            drag.current = null;
            setResizing(false);
          }}
          style={{
            position: 'absolute',
            top: 0,
            right: -3,
            bottom: 0,
            width: 6,
            cursor: 'col-resize',
            background: resizing ? c.accent : 'transparent',
            opacity: resizing ? 0.5 : 1,
            zIndex: 5,
          }}
        />
      )}
    </div>
  );
}
