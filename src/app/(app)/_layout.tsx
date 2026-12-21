import { Redirect, Stack, usePathname, useRouter } from 'expo-router';
import { useEffect, useRef } from 'react';
import { Platform, useWindowDimensions, View } from 'react-native';

import { ActionSheetHost } from '@/components/ActionSheet';
import { AppTabBar } from '@/components/AppTabBar';
import { CreatePlaylistHost } from '@/components/CreatePlaylistHost';
import { CreateSheet } from '@/components/CreateSheet';
import { DeskShell } from '@/components/DeskShell';
import { GlassProvider } from '@/components/GlassSurface';
import { NowPlayingBar } from '@/components/MiniPlayer';
import { closeOverlay } from '@/lib/navigation';
import { isDeskShell, webShell } from '@/lib/web-shell';
import { useAuth } from '@/store/auth';
import { useDesk } from '@/store/desk';
import { useColors } from '@/theme/useColors';

const overlayScreen = {
  presentation: 'transparentModal' as const,
  animation: 'none' as const,
  contentStyle: { backgroundColor: 'transparent' },
  gestureEnabled: false,
};

export default function AppGroupLayout() {
  const session = useAuth((s) => s.session);
  const c = useColors();
  const { width } = useWindowDimensions();
  const pathname = usePathname();
  const router = useRouter();
  const shell = webShell(Platform.OS, width);
  const desk = isDeskShell(shell);
  const dismissed = useRef<string | null>(null);

  useEffect(() => {
    if (!desk) {
      dismissed.current = null;
      useDesk.getState().syncBand(null);
      return;
    }
    // Band first. Fullscreen or the queue column is a second update and wins.
    useDesk.getState().syncBand(shell === 'wide' ? 'wide' : 'desk');
    const overlay = pathname === '/player' || pathname === '/queue';
    if (!overlay) {
      dismissed.current = null;
      return;
    }
    if (dismissed.current === pathname) return;
    dismissed.current = pathname;
    if (pathname === '/player') useDesk.getState().openFullscreen();
    else useDesk.getState().showQueue();
    closeOverlay(router);
  }, [desk, pathname, router, shell]);

  if (!session) return <Redirect href="/login" />;

  const stack = (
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
  );

  return (
    <View style={{ flex: 1, backgroundColor: c.bgDeep }}>
      {desk ? (
        <DeskShell>{stack}</DeskShell>
      ) : (
        <>
          {stack}
          <NowPlayingBar />
          <AppTabBar />
        </>
      )}
      <CreateSheet />
      <CreatePlaylistHost />
      <ActionSheetHost />
    </View>
  );
}
