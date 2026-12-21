import { Modal, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { LyricsBody } from '@/components/LyricsBody';
import { IconButton } from '@/components/IconButton';
import { spacing } from '@/constants/theme';
import { SheetBackdrop, SheetGrabber, SheetSurface, useSwipeDownClose } from '@/hooks/use-swipe-down-close';
import { colorFromId } from '@/lib/hash-color';
import { usePlayer } from '@/store/player';

type Props = {
  open: boolean;
  onClose: () => void;
};

export function LyricsCard({ open, onClose }: Props) {
  const current = usePlayer((s) => s.current);
  const insets = useSafeAreaInsets();
  const { gesture, style, backdropStyle, dismiss } = useSwipeDownClose(onClose, {
    active: open,
    animateIn: true,
  });

  if (!current) return null;

  const bg = colorFromId(current.id);

  return (
    <Modal
      visible={open}
      transparent
      animationType="none"
      onRequestClose={dismiss}
      presentationStyle="overFullScreen"
      statusBarTranslucent>
      {open ? (
      <GestureHandlerRootView style={styles.fill}>
        <SheetBackdrop style={backdropStyle} />
        <SheetSurface
          wash={bg}
          style={[styles.sheet, style, { paddingTop: insets.top + 2, paddingBottom: insets.bottom + 16 }]}>
          <GestureDetector gesture={gesture}>
            <View>
              <SheetGrabber color="rgba(255,255,255,0.7)" />
              <View style={styles.sheetNav}>
                <IconButton name="chevron-down" color="#fff" accessibilityLabel="Close lyrics" onPress={dismiss} />
                <Text style={styles.sheetTitle} numberOfLines={1}>
                  {current.name}
                </Text>
                <View style={{ width: 24 }} />
              </View>
            </View>
          </GestureDetector>
          <LyricsBody active={open} variant="sheet" />
        </SheetSurface>
      </GestureHandlerRootView>
      ) : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1, backgroundColor: 'transparent' },
  sheet: { flex: 1 },
  sheetNav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginBottom: 12,
  },
  sheetTitle: { color: '#fff', fontWeight: '800', maxWidth: '70%', textAlign: 'center' },
});
