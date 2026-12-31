import { Tabs } from 'expo-router';

import { useT } from '@/i18n';
import { useColors } from '@/theme/useColors';

export default function TabsLayout() {
  const c = useColors();
  const t = useT();
  return (
    <Tabs
      tabBar={() => null}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: c.bg },
        tabBarStyle: { display: 'none', height: 0 },
      }}>
      <Tabs.Screen name="index" options={{ title: t('common.home') }} />
      <Tabs.Screen name="search" options={{ title: t('common.search') }} />
      <Tabs.Screen name="library" options={{ title: t('common.library') }} />
      <Tabs.Screen name="likes" options={{ title: t('common.likedSongs'), href: null }} />
    </Tabs>
  );
}
