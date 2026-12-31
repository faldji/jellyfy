import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useItem, useRadioMix } from '@/api/hooks';
import { postSrDisplayedSafe } from '@/api/sr';
import { IconButton } from '@/components/IconButton';
import { useNowPlayingPadding } from '@/components/MiniPlayer';
import { CollectionActions } from '@/components/PlayControls';
import { TrackRow } from '@/components/TrackRow';
import { spacing } from '@/constants/theme';
import { useT } from '@/i18n';
import { closeOverlay } from '@/lib/navigation';
import { useCollectionPlayback } from '@/hooks/use-collection-playback';
import { visibleRange } from '@/lib/rail';
import { usePlayer } from '@/store/player';
import { useColors } from '@/theme/useColors';
import { StatusBarCover } from '@/components/StatusBarCover';

export default function RadioScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useColors();
  const t = useT();
  const seed = useItem(id);
  const mix = useRadioMix(id);
  const items = mix.data?.items ?? [];
  const playItems = usePlayer((s) => s.playItems);
  const collection = useCollectionPlayback(id ? `radio:${id}` : undefined, items, seed.data);
  const bottomPad = useNowPlayingPadding();

  const [scrollY, setScrollY] = useState(0);
  const [viewportH, setViewportH] = useState(0);
  const [list, setList] = useState({ y: 0, height: 0 });
  useEffect(() => {
    const found = mix.data?.items ?? [];
    const [from, to] = visibleRange(scrollY, viewportH - bottomPad, list.y, list.height / found.length, found.length);
    if (to <= from) return;
    const handle = setTimeout(() => postSrDisplayedSafe(found.slice(from, to)), 500);
    return () => clearTimeout(handle);
  }, [bottomPad, list, mix.data, scrollY, viewportH]);

  return (
    <>
    <ScrollView
      style={[styles.screen, { backgroundColor: c.bg }]}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: bottomPad }}
      onLayout={(event) => setViewportH(event.nativeEvent.layout.height)}
      onScroll={(event) => setScrollY(event.nativeEvent.contentOffset.y)}
      scrollEventThrottle={100}>
      <View style={styles.nav}>
        <IconButton name="chevron-back" accessibilityLabel={t('common.back')} onPress={() => closeOverlay(router)} />
      </View>
      <Text style={[styles.kicker, { color: c.accent }]}>{t('detail.radio')}</Text>
      <Text style={[styles.title, { color: c.text }]}>
        {seed.data?.name ? t('detail.radioTitle', { name: seed.data.name }) : seed.isLoading ? '' : t('detail.radio')}
      </Text>
      <CollectionActions
        playing={collection.playing}
        busy={collection.busy}
        onPlay={collection.play}
        onShuffle={collection.shuffle}
      />
      {mix.isLoading ? <ActivityIndicator color={c.text} style={{ marginTop: 24 }} /> : null}
      <View
        onLayout={(event) => {
          const { y, height } = event.nativeEvent.layout;
          setList({ y, height });
        }}>
        {items.map((item, index) => (
          <TrackRow
            key={`${item.id}-${index}`}
            item={item}
            onPress={() => void playItems(items, index, { contextId: id ? `radio:${id}` : undefined, continueWithSr: true })}
          />
        ))}
      </View>
    </ScrollView>
    <StatusBarCover />
    </>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  nav: { paddingHorizontal: spacing.lg },
  kicker: { fontWeight: '800', paddingHorizontal: spacing.lg, marginTop: 12 },
  title: { fontSize: 32, fontWeight: '900', paddingHorizontal: spacing.lg, marginBottom: 8 },
});
