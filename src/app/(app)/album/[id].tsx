import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAlbumTrackPages, useFavoriteMutation, useItem } from '@/api/hooks';
import { ActionSheet } from '@/components/ActionSheet';
import { CoverArt } from '@/components/CoverArt';
import { IconButton } from '@/components/IconButton';
import { CircleAction } from '@/components/CircleAction';
import { RadioPill } from '@/components/RadioPill';
import { TrackRow } from '@/components/TrackRow';
import { useTrackActions } from '@/components/useTrackActions';
import { spacing } from '@/constants/theme';
import { groupAlbumDiscs } from '@/lib/album';
import { useT } from '@/i18n';
import { artistLine, formatTicks, yearOf } from '@/lib/format';
import { nearListEnd } from '@/lib/near-list-end';
import { closeOverlay } from '@/lib/navigation';
import { useCollectionPlayback } from '@/hooks/use-collection-playback';
import { useNowPlayingPadding } from '@/components/MiniPlayer';
import { usePlayer } from '@/store/player';
import { useColors } from '@/theme/useColors';
import { StatusBarCover } from '@/components/StatusBarCover';

export default function AlbumScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useColors();
  const t = useT();
  const album = useItem(id);
  const tracks = useAlbumTrackPages(id);
  const playItems = usePlayer((s) => s.playItems);
  const playItem = usePlayer((s) => s.playItem);
  const actions = useTrackActions();
  const favorite = useFavoriteMutation();
  const items = useMemo(() => tracks.data?.pages.flatMap((page) => page.items ?? []) ?? [], [tracks.data]);
  const songCount = tracks.data?.pages[0]?.totalRecordCount ?? items.length;
  const discs = useMemo(() => groupAlbumDiscs(items), [items]);
  const multiDisc = discs.length > 1;
  const collection = useCollectionPlayback(id, items, album.data);
  const bottomPad = useNowPlayingPadding();
  const artistId = album.data?.albumArtists?.[0]?.id ?? album.data?.artistItems?.[0]?.id;
  const meta = [
    yearOf(album.data ?? {}),
    songCount ? t('common.songCount', { count: songCount }) : null,
    album.data?.runTimeTicks || album.data?.cumulativeRunTimeTicks
      ? formatTicks(album.data.cumulativeRunTimeTicks ?? album.data.runTimeTicks)
      : null,
  ]
    .filter(Boolean)
    .join(' • ');

  return (
    <>
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ paddingTop: insets.top + 4, paddingBottom: bottomPad }}
      scrollEventThrottle={16}
      onScroll={(event) => {
        if (nearListEnd(event) && tracks.hasNextPage && !tracks.isFetchingNextPage) void tracks.fetchNextPage();
      }}>
      <View style={styles.nav}>
        <IconButton name="chevron-back" accessibilityLabel={t('common.back')} onPress={() => closeOverlay(router)} />
      </View>

      <View style={styles.artWrap}>
        <CoverArt item={album.data} size={220} />
      </View>

      <Text style={[styles.title, { color: c.text }]}>{album.data?.name ?? (album.isLoading ? '' : t('common.album'))}</Text>

      {artistId ? (
        <Pressable
          style={styles.artistRow}
          onPress={() => router.push({ pathname: '/artist/[id]', params: { id: artistId } })}>
          <CoverArt item={album.data} size={24} rounded="circle" />
          <Text style={[styles.artistName, { color: c.text }]}>{artistLine(album.data ?? {})}</Text>
        </Pressable>
      ) : (
        <Text style={[styles.artistName, { color: c.text, paddingHorizontal: spacing.lg }]}>
          {artistLine(album.data ?? {})}
        </Text>
      )}

      <Text style={[styles.meta, { color: c.textMuted }]}>{meta}</Text>

      <View style={styles.actions}>
        <IconButton
          name={album.data?.userData?.isFavorite ? 'heart' : 'heart-outline'}
          color={album.data?.userData?.isFavorite ? c.accent : c.textSub}
          accessibilityLabel={t('detail.likeAlbum')}
          onPress={() =>
            album.data && favorite.mutate({ item: album.data, favorite: !album.data.userData?.isFavorite })
          }
        />
        <IconButton
          name="ellipsis-horizontal"
          color={c.textSub}
          accessibilityLabel={t('common.moreOptions')}
          onPress={() => album.data && actions.open(album.data)}
        />
        <View style={{ flex: 1 }} />
        <RadioPill id={id} />
        <CircleAction
          name="shuffle"
          label={t('detail.shuffleAlbum')}
          onPress={() => {
            if (collection.preparing) return;
            if (!tracks.hasNextPage && items.length) {
              collection.shuffle();
              return;
            }
            if (album.data) void playItem(album.data, { shuffle: true, contextId: id });
          }}
        />
        <Pressable
          onPress={() => {
            if (collection.active || (!tracks.hasNextPage && items.length)) {
              collection.play();
              return;
            }
            if (album.data) void playItem(album.data, { contextId: id });
          }}
          style={[styles.play, { backgroundColor: c.accent }]}
          accessibilityLabel={t(collection.busy ? 'common.loading' : collection.playing ? 'common.pause' : 'common.play')}>
          {collection.busy ? (
            <ActivityIndicator color={c.onAccent} />
          ) : (
            <Ionicons name={collection.playing ? 'pause' : 'play'} size={28} color={c.onAccent} />
          )}
        </Pressable>
      </View>

      {discs.map((group) => (
        <View key={group.disc}>
          {multiDisc ? (
            <Text style={[styles.disc, { color: c.textMuted }]}>{t('detail.disc', { disc: group.disc })}</Text>
          ) : null}
          {group.tracks.map((item, index) => (
            <TrackRow
              key={item.id}
              item={item}
              index={index}
              showCover={false}
              subtitle={artistLine(item)}
              onPress={() =>
                void playItems(items, items.findIndex((row) => row.id === item.id), { contextId: id })
              }
              onMore={() => actions.open(item)}
            />
          ))}
        </View>
      ))}
      {tracks.isLoading || tracks.isFetchingNextPage ? (
        <ActivityIndicator color={c.text} style={{ marginVertical: 20 }} />
      ) : null}

      <ActionSheet
        visible={actions.visible}
        title={actions.target?.name}
        subtitle={album.data?.name}
        actions={actions.actions}
        onClose={actions.close}
      />
    </ScrollView>
    <StatusBarCover />
    </>
  );
}

const styles = StyleSheet.create({
  nav: { paddingHorizontal: spacing.lg, marginBottom: 8 },
  artWrap: {
    alignItems: 'center',
    marginBottom: 20,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: { width: 0, height: 12 },
  },
  title: { fontSize: 28, fontWeight: '800', letterSpacing: -0.4, paddingHorizontal: spacing.lg },
  artistRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: spacing.lg,
    marginTop: 10,
  },
  artistName: { fontWeight: '700', fontSize: 14, flexShrink: 1 },
  meta: { paddingHorizontal: spacing.lg, marginTop: 6, fontSize: 13 },
  disc: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.sm,
    fontSize: 13,
    fontWeight: '700',
  },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    marginTop: 12,
    marginBottom: 8,
  },
  play: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
