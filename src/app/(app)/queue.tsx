import { useRouter } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/IconButton';
import { QueueList } from '@/components/QueueList';
import { spacing } from '@/constants/theme';
import { SheetBackdrop, SheetGrabber, SheetSurface, useSwipeDownClose } from '@/hooks/use-swipe-down-close';
import { closeOverlay } from '@/lib/navigation';
import { useColors } from '@/theme/useColors';

export default function QueueScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useColors();
  const close = () => closeOverlay(router);
  const { gesture, style, backdropStyle, dismiss } = useSwipeDownClose(close, {
    animateIn: true,
    interceptBack: true,
  });

  return (
    <View style={styles.overlay}>
    <SheetBackdrop style={backdropStyle} />
    <SheetSurface wash={c.bg} style={[styles.screen, style, { paddingTop: insets.top + 2 }]}>
      <GestureDetector gesture={gesture}>
        <View>
          <SheetGrabber color={c.textMuted} />
          <View style={styles.nav}>
            <IconButton name="chevron-down" accessibilityLabel="Close" onPress={dismiss} />
            <Text style={[styles.title, { color: c.text }]}>Queue</Text>
            <View style={{ width: 24 }} />
          </View>
        </View>
      </GestureDetector>
      <QueueList />
    </SheetSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'transparent' },
  screen: { flex: 1 },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginBottom: 8,
  },
  title: { fontWeight: '800', fontSize: 16 },
});
