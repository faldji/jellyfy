import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter, type Href } from 'expo-router';
import { useRef, useState, type ComponentProps } from 'react';
import { Pressable, Text, View } from 'react-native';

import { useAddToPlaylist, useItems } from '@/api/hooks';
import { CoverArt } from '@/components/CoverArt';
import { DRAG_ITEM_TYPE } from '@/lib/web-items';
import { useUi } from '@/store/ui';
import { SIDEBAR_RAIL, useWebShell } from '@/store/web-shell';
import { useColors } from '@/theme/useColors';

type IconName = ComponentProps<typeof Ionicons>['name'];

const NAV: { key: string; label: string; href: Href; on: IconName; off: IconName; match: (p: string) => boolean }[] = [
  { key: 'home', label: 'Home', href: '/', on: 'home', off: 'home-outline', match: (p) => p === '/' || p === '' },
  { key: 'search', label: 'Browse', href: '/search', on: 'compass', off: 'compass-outline', match: (p) => p.startsWith('/search') },
  { key: 'library', label: 'Your Library', href: '/library', on: 'library', off: 'library-outline', match: (p) => p.startsWith('/library') },
  { key: 'likes', label: 'Liked Songs', href: '/likes', on: 'heart', off: 'heart-outline', match: (p) => p.startsWith('/likes') },
];

function NavRow({
  icon,
  label,
  active,
  collapsed,
  onPress,
}: {
  icon: IconName;
  label: string;
  active?: boolean;
  collapsed: boolean;
  onPress: () => void;
}) {
  const c = useColors();
  const [hover, setHover] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      accessibilityRole="link"
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: 14,
        height: 40,
        paddingHorizontal: collapsed ? 0 : 12,
        justifyContent: collapsed ? 'center' : 'flex-start',
        borderRadius: 8,
        backgroundColor: active ? c.elevate : hover ? c.surface : 'transparent',
      }}>
      <Ionicons name={icon} size={20} color={active || hover ? c.text : c.textSub} />
      {collapsed ? null : (
        <Text numberOfLines={1} style={{ color: active || hover ? c.text : c.textSub, fontSize: 14, fontWeight: '600' }}>
          {label}
        </Text>
      )}
    </Pressable>
  );
}

function PlaylistRow({ id, name, item, collapsed }: { id: string; name: string; item: Parameters<typeof CoverArt>[0]['item']; collapsed: boolean }) {
  const c = useColors();
  const router = useRouter();
  const add = useAddToPlaylist();
  const [hover, setHover] = useState(false);
  const [drop, setDrop] = useState(false);
  return (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onClick={() => router.push({ pathname: '/playlist/[id]', params: { id } })}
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
        background: drop ? c.elevateHover : hover ? c.surface : 'transparent',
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
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: collapsed ? 'center' : 'space-between', paddingHorizontal: collapsed ? 0 : 8, height: 36 }}>
        {collapsed ? null : <Text style={{ color: c.text, fontSize: 20, fontWeight: '900', letterSpacing: -0.5 }}>Jellyfy</Text>}
        <Pressable onPress={toggle} accessibilityRole="button" accessibilityLabel={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}>
          <Ionicons name={collapsed ? 'chevron-forward' : 'chevron-back'} size={20} color={c.textSub} />
        </Pressable>
      </View>

      <View style={{ gap: 2 }}>
        {NAV.map((n) => {
          const active = n.match(pathname);
          return (
            <NavRow
              key={n.key}
              icon={active ? n.on : n.off}
              label={n.label}
              active={active}
              collapsed={collapsed}
              onPress={() => router.navigate(n.href)}
            />
          );
        })}
      </View>

      <div style={{ height: 1, background: c.hairline, margin: '4px 6px' }} />

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: collapsed ? 'center' : 'space-between', paddingHorizontal: collapsed ? 0 : 8 }}>
        {collapsed ? null : <Text style={{ color: c.textMuted, fontSize: 12, fontWeight: '700', letterSpacing: 0.6 }}>PLAYLISTS</Text>}
        <Pressable onPress={openCreatePlaylist} accessibilityRole="button" accessibilityLabel="New playlist">
          <Ionicons name="add" size={20} color={c.textSub} />
        </Pressable>
      </View>

      <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 2 }}>
        {(playlists.data?.items ?? []).map((p) => (
          <PlaylistRow key={p.id} id={p.id} name={p.name ?? 'Playlist'} item={p} collapsed={collapsed} />
        ))}
      </div>

      <NavRow
        icon="settings-outline"
        label="Settings"
        active={pathname.startsWith('/settings')}
        collapsed={collapsed}
        onPress={() => router.navigate('/settings')}
      />

      {collapsed ? null : (
        <div
          role="separator"
          aria-label="Resize sidebar"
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
