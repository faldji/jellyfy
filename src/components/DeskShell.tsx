import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter, type Href } from 'expo-router';
import { useState, type ComponentProps, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useFavoriteMutation } from '@/api/hooks';
import { CoverArt } from '@/components/CoverArt';
import { DeskBar } from '@/components/DeskBar';
import { IconButton } from '@/components/IconButton';
import { LyricsBody } from '@/components/LyricsBody';
import { QueueList } from '@/components/QueueList';
import { UserAvatar } from '@/components/UserAvatar';
import { APP_NAME } from '@/constants/app';
import { radii, spacing } from '@/constants/theme';
import { resolveDeviceName } from '@/lib/device';
import { artistLine, primaryArtistName } from '@/lib/format';
import { openPrimaryArtist } from '@/lib/navigation';
import { playingFrom } from '@/lib/playing-from';
import { DESK_BAR_HEIGHT, DESK_COLUMN, DESK_SIDEBAR } from '@/lib/web-shell';
import { useAuth } from '@/store/auth';
import { useDesk } from '@/store/desk';
import { usePlayer } from '@/store/player';
import { useUi } from '@/store/ui';
import { useColors } from '@/theme/useColors';

type IconName = ComponentProps<typeof Ionicons>['name'];

const NAV: {
  key: string;
  label: string;
  href: Href;
  on: IconName;
  off: IconName;
  selected: (pathname: string) => boolean;
}[] = [
  { key: 'home', label: 'Home', href: '/', on: 'home', off: 'home-outline', selected: (path) => path === '/' || path === '' },
  {
    key: 'search',
    label: 'Search',
    href: '/search',
    on: 'search',
    off: 'search-outline',
    selected: (path) => path.startsWith('/search'),
  },
  {
    key: 'library',
    label: 'Your Library',
    href: '/library',
    on: 'library',
    off: 'library-outline',
    selected: (path) => path.startsWith('/library'),
  },
  {
    key: 'likes',
    label: 'Liked Songs',
    href: '/(app)/(tabs)/likes',
    on: 'heart',
    off: 'heart-outline',
    selected: (path) => path === '/likes' || path.startsWith('/likes/'),
  },
];

function openSidebarRoute(router: ReturnType<typeof useRouter>, href: Href) {
  useUi.getState().closeCreate();
  useDesk.getState().closeFullscreen();
  try {
    if (router.canDismiss()) router.dismissTo('/(app)/(tabs)');
  } catch {
    // Already at the tab root.
  }
  router.navigate(href);
}

export function DeskShell({ children }: { children: ReactNode }) {
  const fullscreen = useDesk((s) => s.fullscreen);
  const column = useDesk((s) => s.column);
  const c = useColors();

  return (
    <View style={[styles.frame, { backgroundColor: c.bg }]}>
      <View style={styles.body}>
        <View style={styles.row}>
          {fullscreen ? (
            <DeskStage />
          ) : (
            <View style={styles.library}>
              <DeskSidebar />
              <View style={styles.center}>{children}</View>
            </View>
          )}
          {column !== 'closed' ? <DeskColumn padClose={fullscreen} /> : null}
        </View>
        {fullscreen ? (
          <View style={styles.fullClose} pointerEvents="box-none">
            <IconButton
              name="close"
              size={26}
              accessibilityLabel="Close"
              onPress={() => useDesk.getState().closeFullscreen()}
            />
          </View>
        ) : null}
      </View>
      <DeskBar />
    </View>
  );
}

function DeskSidebar() {
  const router = useRouter();
  const pathname = usePathname();
  const c = useColors();
  const session = useAuth((s) => s.session);
  const createOpen = useUi((s) => s.createOpen);
  const toggleCreate = useUi((s) => s.toggleCreate);
  const settingsOn = pathname === '/settings' || pathname.startsWith('/settings/');

  return (
    <View style={[styles.sidebar, { borderRightColor: c.hairline }]}>
      <View>
        <Text style={[styles.word, { color: c.text }]}>{APP_NAME}</Text>
        {NAV.map((item) => {
          const on = !createOpen && item.selected(pathname);
          const color = on ? c.accent : c.textSub;
          return (
            <Pressable
              key={item.key}
              onPress={() => openSidebarRoute(router, item.href)}
              style={[styles.navItem, on && { backgroundColor: c.elevate }]}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={item.label}>
              <Ionicons name={on ? item.on : item.off} size={20} color={color} />
              <Text style={[styles.navLabel, { color: on ? c.text : c.textSub }]} numberOfLines={1}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
        <Pressable
          onPress={toggleCreate}
          style={[styles.navItem, createOpen && { backgroundColor: c.elevate }]}
          accessibilityRole="tab"
          accessibilityState={{ selected: createOpen }}
          accessibilityLabel="Create">
          <Ionicons name={createOpen ? 'close' : 'add'} size={20} color={createOpen ? c.accent : c.textSub} />
          <Text style={[styles.navLabel, { color: createOpen ? c.text : c.textSub }]}>Create</Text>
        </Pressable>
      </View>
      <View style={[styles.footer, { borderTopColor: c.hairline }]}>
        <View style={styles.account}>
          <UserAvatar size={36} />
          <View style={styles.accountText}>
            <Text style={[styles.accountName, { color: c.text }]} numberOfLines={1}>
              {session?.userName}
            </Text>
            <Text style={[styles.accountMeta, { color: c.textSub }]} numberOfLines={1}>
              {session?.serverName}
            </Text>
            <Text style={[styles.accountMeta, { color: c.textMuted }]} numberOfLines={1}>
              {session?.serverUrl}
            </Text>
            <Text style={[styles.accountMeta, { color: c.textMuted }]} numberOfLines={1}>
              {resolveDeviceName()}
            </Text>
          </View>
        </View>
        <Pressable
          onPress={() => openSidebarRoute(router, '/settings')}
          style={[styles.navItem, settingsOn && { backgroundColor: c.elevate }]}
          accessibilityRole="button"
          accessibilityState={{ selected: settingsOn }}
          accessibilityLabel="Settings">
          <Ionicons name={settingsOn ? 'settings' : 'settings-outline'} size={20} color={settingsOn ? c.accent : c.textSub} />
          <Text style={[styles.navLabel, { color: settingsOn ? c.text : c.textSub }]}>Settings</Text>
        </Pressable>
      </View>
    </View>
  );
}

function DeskColumn({ padClose }: { padClose: boolean }) {
  const c = useColors();
  const column = useDesk((s) => s.column);
  const index = usePlayer((s) => s.index);
  const queue = usePlayer((s) => s.queue);
  const lyrics = column === 'lyrics';
  const count = !lyrics && queue.length > 0 && index >= 0 ? `${index + 1} of ${queue.length}` : '';

  return (
    <View style={[styles.column, { borderLeftColor: c.hairline, backgroundColor: c.bg }]}>
      <View style={[styles.panelHead, padClose && styles.panelHeadClose]}>
        <Text style={[styles.panelTitle, { color: c.text }]}>{lyrics ? 'Lyrics' : 'Queue'}</Text>
        {count ? (
          <Text style={[styles.panelCount, { color: c.textMuted }]} numberOfLines={1}>
            {count}
          </Text>
        ) : null}
      </View>
      <View style={styles.panelBody}>{lyrics ? <LyricsBody active /> : <QueueList />}</View>
    </View>
  );
}

function DeskStage() {
  const router = useRouter();
  const c = useColors();
  const { width, height } = useWindowDimensions();
  const column = useDesk((s) => s.column);
  const [measured, setMeasured] = useState(0);
  const current = usePlayer((s) => s.current);
  const contextId = usePlayer((s) => s.contextId);
  const index = usePlayer((s) => s.index);
  const queue = usePlayer((s) => s.queue);
  const favorite = useFavoriteMutation();
  const liked = Boolean(current?.userData?.isFavorite);
  const source = current ? playingFrom(contextId, current) : null;
  const artistId = current?.artistItems?.[0]?.id ?? current?.albumArtists?.[0]?.id;
  const artistName = current ? primaryArtistName(current) : '';
  const count = queue.length > 1 && index >= 0 ? ` · ${index + 1} of ${queue.length}` : '';
  const available = measured > 0 ? measured : Math.max(0, width - (column === 'closed' ? 0 : DESK_COLUMN));
  const inner = Math.max(0, available - spacing.xxl * 2);
  const art = Math.round(Math.min(360, Math.max(180, height - DESK_BAR_HEIGHT - 280), inner * 0.72));
  const block = Math.min(inner, Math.max(art, 420));
  const onStageLayout = (event: { nativeEvent: { layout: { width: number } } }) => {
    const next = Math.floor(event.nativeEvent.layout.width);
    setMeasured((prev) => (prev === next ? prev : next));
  };

  const show = (href: Href) => {
    useDesk.getState().closeFullscreen();
    router.push(href);
  };

  if (!current || !source) {
    return (
      <View style={styles.stage} onLayout={onStageLayout}>
        <Text style={[styles.stageTitle, { color: c.text }]}>Nothing playing</Text>
      </View>
    );
  }

  return (
    <View style={styles.stage} onLayout={onStageLayout}>
      <View style={[styles.stageColumn, { width: block }]}>
        <CoverArt item={current} size={art} />
        <Text style={[styles.stageTitle, { color: c.text }]} numberOfLines={2}>
          {current.name}
        </Text>
        {artistId || artistName ? (
          <Pressable
            style={styles.stageArtistHit}
            onPress={() => {
              useDesk.getState().closeFullscreen();
              openPrimaryArtist(router, current);
            }}
            accessibilityRole="button"
            accessibilityLabel={`Open artist ${artistLine(current)}`}>
            <Text style={[styles.stageArtist, { color: c.textSub }]} numberOfLines={1}>
              {artistLine(current)}
            </Text>
          </Pressable>
        ) : (
          <Text style={[styles.stageArtist, { color: c.textSub }]} numberOfLines={1}>
            {artistLine(current)}
          </Text>
        )}
        <View style={styles.fromRow}>
          <Pressable
            style={styles.kickerHit}
            disabled={!source.href}
            onPress={() => source.href && show(source.href)}
            accessibilityRole={source.href ? 'button' : undefined}
            accessibilityLabel={`${source.kicker} ${source.label}`}>
            <Text style={[styles.kicker, { color: c.textMuted }]} numberOfLines={2}>
              {source.kicker} {source.label}
              {count}
            </Text>
          </Pressable>
          <IconButton
            name={liked ? 'heart' : 'heart-outline'}
            size={22}
            color={liked ? c.accent : c.textSub}
            accessibilityLabel={liked ? 'Unlike' : 'Like'}
            onPress={() => favorite.mutate({ item: current, favorite: !liked })}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { flex: 1, minHeight: 0 },
  body: { flex: 1, minHeight: 0 },
  row: { flex: 1, flexDirection: 'row', minHeight: 0 },
  library: { flex: 1, flexDirection: 'row', minWidth: 0, minHeight: 0 },
  center: { flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden' },
  sidebar: {
    width: DESK_SIDEBAR,
    borderRightWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.lg,
    paddingHorizontal: spacing.sm,
    justifyContent: 'space-between',
  },
  word: {
    fontSize: 22,
    fontWeight: '800',
    paddingHorizontal: spacing.md,
    marginBottom: spacing.lg,
  },
  navItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: 10,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
  },
  navLabel: { fontSize: 14, fontWeight: '700', flexShrink: 1 },
  footer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  account: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.sm },
  accountText: { flex: 1, minWidth: 0 },
  accountName: { fontSize: 14, fontWeight: '700' },
  accountMeta: { fontSize: 11, marginTop: 1 },
  column: {
    width: DESK_COLUMN,
    minHeight: 0,
    borderLeftWidth: StyleSheet.hairlineWidth,
  },
  panelHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  panelHeadClose: { paddingRight: 48 },
  panelTitle: { fontSize: 18, fontWeight: '800' },
  panelCount: { fontSize: 12, fontWeight: '600' },
  panelBody: { flex: 1, minHeight: 0 },
  stage: {
    flex: 1,
    minWidth: 0,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: spacing.xxl,
    paddingBottom: spacing.lg,
  },
  stageColumn: { maxWidth: '100%', alignItems: 'center', gap: spacing.sm },
  stageTitle: {
    alignSelf: 'stretch',
    fontSize: 32,
    fontWeight: '800',
    marginTop: spacing.lg,
    textAlign: 'center',
  },
  stageArtistHit: { alignSelf: 'stretch', maxWidth: '100%' },
  stageArtist: { alignSelf: 'stretch', fontSize: 16, fontWeight: '600', textAlign: 'center' },
  fromRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
    gap: spacing.md,
    marginTop: spacing.sm,
    maxWidth: '100%',
  },
  kickerHit: { flexShrink: 1 },
  kicker: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
    textAlign: 'center',
  },
  fullClose: { position: 'absolute', top: spacing.md, right: spacing.md, zIndex: 2 },
});
