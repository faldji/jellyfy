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
import { PlayerBar } from '@/components/web/PlayerBar';
import { QueueDrawer } from '@/components/web/QueueDrawer';
import { ShortcutsHelp, useWebShortcuts } from '@/components/web/Shortcuts';
import { Sidebar } from '@/components/web/Sidebar';
import { useDesktopWeb } from '@/hooks/use-desktop-web';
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
  const router = useRouter();
  const openPalette = useWebShell((s) => s.setPaletteOpen);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 20, height: 60 }}>
      <Pressable
        onPress={() => router.canGoBack() && router.back()}
        accessibilityRole="button"
        accessibilityLabel="Back"
        style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="chevron-back" size={18} color={c.text} />
      </Pressable>
      <Pressable
        onPress={() => window.history.forward()}
        accessibilityRole="button"
        accessibilityLabel="Forward"
        style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: c.surface, alignItems: 'center', justifyContent: 'center' }}>
        <Ionicons name="chevron-forward" size={18} color={c.text} />
      </Pressable>
      <Pressable
        onPress={() => openPalette(true)}
        accessibilityRole="search"
        accessibilityLabel="Search"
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
        <Text style={{ flex: 1, color: c.textSub, fontSize: 14 }}>Search</Text>
        <Text style={{ color: c.textMuted, fontSize: 11 }}>/  ·  Ctrl K</Text>
      </Pressable>
      <View style={{ flex: 1 }} />
      <Pressable
        onPress={() => useWebShell.getState().setShortcutsOpen(true)}
        accessibilityRole="button"
        accessibilityLabel="Keyboard shortcuts">
        <Ionicons name="help-circle-outline" size={22} color={c.textSub} />
      </Pressable>
      <UserAvatar onPress={() => router.navigate('/settings')} />
    </View>
  );
}

function DesktopShell() {
  const c = useColors();
  const router = useRouter();
  const pathname = usePathname();
  useWebShortcuts();

  // The full-screen mobile player and queue become the drawer on desktop.
  useEffect(() => {
    if (pathname === '/player' || pathname === '/queue') {
      useWebShell.getState().setQueueOpen(true);
      closeOverlay(router);
    }
  }, [pathname, router]);

  return (
    <View style={{ flex: 1, backgroundColor: c.bgDeep }}>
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
      <CommandPalette />
      <ShortcutsHelp />
      <ContextMenuHost />
      <CreatePlaylistHost />
      <ActionSheetHost />
    </View>
  );
}
