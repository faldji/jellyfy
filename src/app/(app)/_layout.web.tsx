import { Ionicons } from '@expo/vector-icons';
import { Redirect, Stack, usePathname, useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ActionSheetHost } from '@/components/ActionSheet';
import { AppTabBar } from '@/components/AppTabBar';
import { CreatePlaylistHost } from '@/components/CreatePlaylistHost';
import { CreateSheet } from '@/components/CreateSheet';
import { GlassProvider } from '@/components/GlassSurface';
import { NowPlayingBar } from '@/components/MiniPlayer';
import { UserAvatar } from '@/components/UserAvatar';
import { CommandPalette } from '@/components/web/CommandPalette';
import { ContextMenuHost } from '@/components/web/ContextMenuHost';
import { NowPlayingView } from '@/components/web/NowPlayingView';
import { PlayerBar } from '@/components/web/PlayerBar';
import { PlaylistReorderHost } from '@/components/web/PlaylistReorderHost';
import { LyricsDrawer } from '@/components/web/LyricsDrawer';
import { QueueDrawer } from '@/components/web/QueueDrawer';
import { ShortcutsHelp, useWebShortcuts } from '@/components/web/Shortcuts';
import { Sidebar } from '@/components/web/Sidebar';
import { IconBtn, WebStyles } from '@/components/web/ui';
import { useDesktopWeb } from '@/hooks/use-desktop-web';
import { useT } from '@/i18n';
import { closeOverlay } from '@/lib/navigation';
import { useAuth } from '@/store/auth';
import { useWebShell } from '@/store/web-shell';
import { useColors } from '@/theme/useColors';

const overlayScreen = {
  presentation: 'transparentModal' as const,
  animation: 'none' as const,
  contentStyle: { backgroundColor: 'transparent' },
  gestureEnabled: false,
};

export default function AppGroupLayout() {
  const session = useAuth((s) => s.session);
  const desktop = useDesktopWeb();
  if (!session) return <Redirect href="/login" />;
  return desktop ? <DesktopShell /> : <CompactShell />;
}

/** Narrow browser windows keep the mobile chrome. */
function CompactShell() {
  const c = useColors();
  return (
    <View style={{ flex: 1, backgroundColor: c.bgDeep }}>
      <GlassProvider>
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: c.bg },
            animation: 'slide_from_right',
          }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="player" options={overlayScreen} />
          <Stack.Screen name="queue" options={overlayScreen} />
          <Stack.Screen name="add-to-playlist" options={overlayScreen} />
          <Stack.Screen name="create-playlist" options={overlayScreen} />
        </Stack>
      </GlassProvider>
      <NowPlayingBar />
      <AppTabBar />
      <CreateSheet />
      <CreatePlaylistHost />
      <ActionSheetHost />
    </View>
  );
}

function TopBar() {
  const c = useColors();
  const t = useT();
  const router = useRouter();
  const openPalette = useWebShell((s) => s.setPaletteOpen);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, height: 60 }}>
      <IconBtn name="chevron-back" label={t('player.web.back')} size={18} box={32} onClick={() => router.canGoBack() && router.back()} style={{ background: c.surface }} />
      <IconBtn name="chevron-forward" label={t('player.web.forward')} size={18} box={32} onClick={() => window.history.forward()} style={{ background: c.surface }} />
      <Pressable
        onPress={() => openPalette(true)}
        accessibilityRole="search"
        accessibilityLabel={t('common.search')}
        {...({ title: t('player.web.searchHint') } as object)}
        style={({ hovered }: { hovered?: boolean }) => ({
          flex: 1,
          maxWidth: 480,
          height: 38,
          marginLeft: 8,
          flexDirection: 'row',
          alignItems: 'center',
          gap: 10,
          paddingHorizontal: 14,
          borderRadius: 19,
          backgroundColor: hovered ? c.elevate : c.surface,
        })}>
        <Ionicons name="search" size={16} color={c.textSub} />
        <Text style={{ flex: 1, color: c.textSub, fontSize: 14 }} numberOfLines={1}>{t('common.search')}</Text>
        <Text style={{ color: c.textMuted, fontSize: 11 }}>/  ·  Ctrl K</Text>
      </Pressable>
      <View style={{ flex: 1 }} />
      <IconBtn name="help-circle-outline" label={t('player.web.shortcuts')} size={22} box={36} onClick={() => useWebShell.getState().setShortcutsOpen(true)} />
      <UserAvatar onPress={() => router.navigate('/settings')} />
    </View>
  );
}

function DesktopShell() {
  const c = useColors();
  const router = useRouter();
  const pathname = usePathname();
  useWebShortcuts();

  // The full-screen mobile player and queue become the fullscreen view and the drawer on desktop.
  useEffect(() => {
    if (pathname === '/player') useWebShell.getState().setNowPlayingOpen(true);
    else if (pathname === '/queue') useWebShell.getState().setQueueOpen(true);
    else return;
    closeOverlay(router);
  }, [pathname, router]);

  useEffect(() => {
    useWebShell.getState().applyVolume();
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: c.bgDeep }}>
      <WebStyles />
      <View style={{ flex: 1, flexDirection: 'row', minHeight: 0 }}>
        <Sidebar />
        <View style={{ flex: 1, minWidth: 0, marginVertical: 8, marginRight: 8, borderRadius: 12, overflow: 'hidden', backgroundColor: c.bg }}>
          <TopBar />
          <View style={{ flex: 1, minHeight: 0 }}>
            <Stack
              screenOptions={{
                headerShown: false,
                contentStyle: { backgroundColor: c.bg },
                animation: 'none',
              }}>
              <Stack.Screen name="(tabs)" />
              <Stack.Screen name="player" options={overlayScreen} />
              <Stack.Screen name="queue" options={overlayScreen} />
              <Stack.Screen name="add-to-playlist" options={overlayScreen} />
              <Stack.Screen name="create-playlist" options={overlayScreen} />
            </Stack>
          </View>
        </View>
      </View>
      <PlayerBar />
      <QueueDrawer />
      <LyricsDrawer />
      <NowPlayingView />
      <CommandPalette />
      <PlaylistReorderHost />
      <ShortcutsHelp />
      <ContextMenuHost />
      <CreateSheet />
      <CreatePlaylistHost />
      <ActionSheetHost />
    </View>
  );
}
