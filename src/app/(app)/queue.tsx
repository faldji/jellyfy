import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ActionSheet } from '@/components/ActionSheet';
import { EmptyState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { TrackRow } from '@/components/TrackRow';
import { spacing } from '@/constants/theme';
import { useCastMirror } from '@/hooks/use-cast-mirror';
import { SheetBackdrop, SheetGrabber, SheetSurface, useSwipeDownClose } from '@/hooks/use-swipe-down-close';
import { useT } from '@/i18n';
import { closeOverlay } from '@/lib/navigation';
import type { BaseItem } from '@/api/types';
import { usePlayer } from '@/store/player';
import { useColors } from '@/theme/useColors';

export default function QueueScreen() {
  const [menu, setMenu] = useState<{ item: BaseItem; realIndex: number } | null>(null);
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useColors();
  const t = useT();
  const localQueue = usePlayer((s) => s.queue);
  const localIndex = usePlayer((s) => s.index);
  const localCurrent = usePlayer((s) => s.current);
  const localPlaying = usePlayer((s) => s.playing);
  const cast = useCastMirror();
  // While casting the rows follow the other device, and tapping one plays it there.
  const queue = cast ? cast.queue : localQueue;
  const index = cast && cast.index >= 0 ? cast.index : localIndex;
  const current = cast ? (cast.item ?? localCurrent) : localCurrent;
  const playing = cast ? cast.playing : localPlaying;
  const skipTo = usePlayer((s) => s.skipTo);
  const removeAt = usePlayer((s) => s.removeAt);
  const move = usePlayer((s) => s.move);
  const nextUp = queue.slice(index + 1);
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
            <IconButton name="chevron-down" accessibilityLabel={t('common.close')} onPress={dismiss} />
            <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>{t('common.queue')}</Text>
            <View style={{ width: 24 }} />
          </View>
        </View>
      </GestureDetector>
      <ScrollView
        style={styles.fill}
        contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        keyboardShouldPersistTaps="handled">
        {!current ? (
          <EmptyState
            title={t('player.queueEmptyTitle')}
            subtitle={t('player.queueEmptyHint')}
          />
        ) : (
          <>
            <Text style={[styles.label, { color: playing ? c.accent : c.text }]}>
              {playing ? t('player.nowPlaying') : t('player.nowPlayingPaused')}
            </Text>
            <TrackRow item={current} onPress={() => void skipTo(index)} />
            <Text style={[styles.label, { color: c.text }]}>{t('common.queue')}</Text>
            {nextUp.map((item, i) => {
              const realIndex = index + 1 + i;
              return (
                <View key={`${item.id}-${realIndex}`} style={styles.row}>
                  <View style={{ flex: 1 }}>
                    <TrackRow item={item} onPress={() => void skipTo(realIndex)} />
                  </View>
                  {cast ? null : (
                    <IconButton
                      name="ellipsis-horizontal"
                      size={20}
                      color={c.textSub}
                      accessibilityLabel={t('player.songOptions', { song: item.name ?? '' })}
                      onPress={() => setMenu({ item, realIndex })}
                    />
                  )}
                </View>
              );
            })}
            {nextUp.length === 0 ? (
              <Text style={[styles.empty, { color: c.textSub }]}>{t('player.queueEnd')}</Text>
            ) : null}
          </>
        )}
      </ScrollView>
      <ActionSheet
        visible={!!menu}
        title={menu?.item.name}
        subtitle={menu?.item.album}
        onClose={() => setMenu(null)}
        actions={
          menu
            ? [
                {
                  key: 'up',
                  label: t('player.moveUp'),
                  disabled: menu.realIndex <= index + 1,
                  onPress: () => move(menu.realIndex, menu.realIndex - 1),
                },
                {
                  key: 'down',
                  label: t('player.moveDown'),
                  disabled: menu.realIndex >= queue.length - 1,
                  onPress: () => move(menu.realIndex, menu.realIndex + 1),
                },
                { key: 'remove', label: t('player.removeFromQueue'), destructive: true, onPress: () => removeAt(menu.realIndex) },
              ]
            : []
        }
      />
    </SheetSurface>
    </View>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'transparent' },
  screen: { flex: 1 },
  fill: { flex: 1 },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginBottom: 8,
  },
  title: { fontWeight: '800', fontSize: 16, flexShrink: 1, textAlign: 'center' },
  label: {
    fontWeight: '800',
    fontSize: 18,
    paddingHorizontal: spacing.lg,
    marginTop: 16,
    marginBottom: 8,
  },
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
  empty: { padding: 24 },
});
