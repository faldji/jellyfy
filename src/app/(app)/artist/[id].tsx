import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { authorizationHeader } from '@/api/client';
import { useArtistTrackPages, useFavoriteMutation, useFansAlsoLike, useInfiniteItems, useItem, useMusicParent, musicScope } from '@/api/hooks';
import { COLLECTION_PAGE } from '@/api/paging';
import { imageUrl } from '@/api/jellyfin';
import { ActionSheet } from '@/components/ActionSheet';
import { IconButton } from '@/components/IconButton';
import { CircleAction } from '@/components/CircleAction';
import { RadioPill } from '@/components/RadioPill';
import { LibraryRow } from '@/components/LibraryRow';
import { MediaCard } from '@/components/MediaCard';
import { HorizontalRail, Section } from '@/components/Section';
import { TrackRow } from '@/components/TrackRow';
import { useTrackActions } from '@/components/useTrackActions';
import { spacing } from '@/constants/theme';
import { watchDownload } from '@/lib/download';
import { nearListEnd } from '@/lib/near-list-end';
import { closeOverlay, hrefForItem } from '@/lib/navigation';
import { rankPopularTracks, sortAlbumsLatest } from '@/lib/popular-tracks';
import { useNowPlayingPadding } from '@/components/MiniPlayer';
import { useCollectionPlayback } from '@/hooks/use-collection-playback';
import { useAuth } from '@/store/auth';
import { useDownloads } from '@/store/downloads';
import { usePlayer } from '@/store/player';
import { useToast } from '@/store/toast';
import { useColors } from '@/theme/useColors';
import { StatusBarCover } from '@/components/StatusBarCover';
import { useT } from '@/i18n';

export default function ArtistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useColors();
  const t = useT();
  const session = useAuth((s) => s.session);
  const parentId = useMusicParent();
  const artist = useItem(id);
  const favorite = useFavoriteMutation();
  const albums = useInfiniteItems(
    ['artist-albums', id],
    {
      albumArtistIds: id ? [id] : undefined,
      includeItemTypes: ['MusicAlbum'],
      sortBy: ['PremiereDate', 'ProductionYear', 'DateCreated'],
      sortOrder: 'Descending',
      ...musicScope(parentId),
    },
    { enabled: Boolean(id), pageSize: COLLECTION_PAGE }
  );
  // Albums by someone else that carry a track with this artist.
  const appearsOn = useInfiniteItems(
    ['artist-appears-on', id],
    {
      contributingArtistIds: id ? [id] : undefined,
      includeItemTypes: ['MusicAlbum'],
      sortBy: ['PremiereDate', 'ProductionYear', 'DateCreated'],
      sortOrder: 'Descending',
      ...musicScope(parentId),
    },
    { enabled: Boolean(id), pageSize: COLLECTION_PAGE }
  );
  const featured = useMemo(
    () => sortAlbumsLatest(appearsOn.data?.pages.flatMap((page) => page.items ?? []) ?? []),
    [appearsOn.data]
  );
  const catalog = useArtistTrackPages(id);
  const fansAlsoLike = useFansAlsoLike(id);
  const playItems = usePlayer((s) => s.playItems);
  const playItem = usePlayer((s) => s.playItem);
  const toast = useToast((s) => s.show);
  const actions = useTrackActions();
  const catalogSongs = useMemo(
    () => catalog.data?.pages.flatMap((page) => page.items ?? []) ?? [],
    [catalog.data]
  );
  const songs = useMemo(() => rankPopularTracks(catalogSongs, id ?? '', 5), [catalogSongs, id]);
  const collection = useCollectionPlayback(
    id,
    catalogSongs,
    artist.data ?? (id ? { id, type: 'MusicArtist' } : null)
  );
  const bottomPad = useNowPlayingPadding();
  const following = Boolean(artist.data?.userData?.isFavorite);
  const hero = session && artist.data ? imageUrl(session, artist.data, 900, { tokenInQuery: false }) : null;
  const [showAllAlbums, setShowAllAlbums] = useState(false);
  const allAlbums = useMemo(
    () => sortAlbumsLatest(albums.data?.pages.flatMap((page) => page.items ?? []) ?? []),
    [albums.data]
  );
  const albumPreview = 5;
  const visibleAlbums = showAllAlbums ? allAlbums : allAlbums.slice(0, albumPreview);
  const moreAlbums = allAlbums.length > albumPreview || albums.hasNextPage;
  // Jellyfin's albumCount includes albums the artist only features on, which this page does not list.
  const albumTotal = albums.data?.pages[0]?.totalRecordCount ?? allAlbums.length;
  const [pastHero, setPastHero] = useState(false);

  return (
    <>
    <ScrollView
      style={{ flex: 1, backgroundColor: c.bg }}
      contentContainerStyle={{ paddingBottom: bottomPad }}
      scrollEventThrottle={16}
      onScroll={(event) => {
        setPastHero(event.nativeEvent.contentOffset.y > 240);
        if (!showAllAlbums || !nearListEnd(event) || !albums.hasNextPage || albums.isFetchingNextPage) return;
        void albums.fetchNextPage();
      }}>
      <View style={styles.hero}>
        {hero ? (
          <Image
            source={{
              uri: hero,
              headers: session ? { Authorization: authorizationHeader(session) } : undefined,
            }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            cachePolicy="memory-disk"
          />
        ) : null}
        <LinearGradient colors={['transparent', c.bg]} style={StyleSheet.absoluteFill} />
        {insets.top ? (
          <LinearGradient
            colors={['rgba(0,0,0,0.5)', 'transparent']}
            style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top + 24 }}
          />
        ) : null}
        <View style={[styles.heroNav, { paddingTop: insets.top + 8 }]}>
          <Pressable onPress={() => closeOverlay(router)} style={styles.back} accessibilityLabel={t('common.back')}>
            <Ionicons name="chevron-back" size={22} color="#fff" />
          </Pressable>
        </View>
        <Text style={[styles.heroName, { color: c.text }]}>{artist.data?.name ?? ''}</Text>
      </View>

      <Text style={[styles.listeners, { color: c.textMuted }]}>
        {albumTotal
          ? t('common.albumCount', { count: albumTotal })
          : artist.data?.songCount
            ? t('common.songCount', { count: artist.data.songCount })
            : t('common.artist')}
      </Text>

      <View style={styles.actions}>
        <Pressable
          onPress={() => artist.data && favorite.mutate({ item: artist.data, favorite: !following })}
          style={[
            styles.follow,
            { borderColor: following ? c.accent : c.text, backgroundColor: following ? c.accent : 'transparent' },
          ]}>
          <Text style={{ color: following ? c.onAccent : c.text, fontWeight: '700' }} numberOfLines={1}>
            {following ? t('detail.following') : t('detail.follow')}
          </Text>
        </Pressable>
        <RadioPill id={id} />
        {Platform.OS === 'web' || !artist.data ? null : (
          <IconButton
            name="download-outline"
            color={c.textSub}
            accessibilityLabel={t('detail.downloadSongs')}
            onPress={() => watchDownload(useDownloads.getState().downloadCollection(artist.data!), toast)}
          />
        )}
        <View style={{ flex: 1 }} />
        <CircleAction
          name="shuffle"
          label={t('common.shuffle')}
          onPress={() => {
            if (collection.preparing) return;
            if (artist.data) void playItem(artist.data, { shuffle: true, contextId: id });
          }}
        />
        <Pressable
          onPress={() => {
            if (collection.active) {
              collection.play();
              return;
            }
            if (artist.data) void playItem(artist.data, { contextId: id });
          }}
          style={[styles.play, { backgroundColor: c.accent }]}
          accessibilityLabel={t(collection.busy ? 'common.loading' : collection.playing ? 'common.pause' : 'common.play')}>
          {collection.busy ? (
            <ActivityIndicator color={c.onAccent} />
          ) : (
            <Ionicons name={collection.playing ? 'pause' : 'play'} size={26} color={c.onAccent} />
          )}
        </Pressable>
      </View>

      {songs.length ? (
        <Section title={t('detail.popular')}>
          {songs.map((item, index) => (
            <TrackRow
              key={item.id}
              item={item}
              index={index}
              onPress={() => {
                const pool = catalogSongs.length ? catalogSongs : songs;
                const at = pool.findIndex((track) => track.id === item.id);
                void playItems(pool, at >= 0 ? at : 0, { contextId: id });
              }}
              onMore={() => actions.open(item)}
            />
          ))}
        </Section>
      ) : null}

      {visibleAlbums.length ? (
        <Section
          title={t('common.albums')}
          onSeeAll={
            moreAlbums && !showAllAlbums
              ? () => {
                  setShowAllAlbums(true);
                  if (allAlbums.length <= albumPreview && albums.hasNextPage && !albums.isFetchingNextPage) {
                    void albums.fetchNextPage();
                  }
                }
              : undefined
          }>
          {visibleAlbums.map((item) => (
            <LibraryRow
              key={item.id}
              item={item}
              subtitle={
                item.productionYear
                  ? t('detail.albumWithYear', { year: String(item.productionYear) })
                  : t('common.album')
              }
              onPress={() => router.push(hrefForItem(item))}
            />
          ))}
          {showAllAlbums && albums.isFetchingNextPage ? (
            <ActivityIndicator color={c.text} style={{ marginVertical: 12 }} />
          ) : null}
        </Section>
      ) : null}

      {featured.length ? (
        <Section title={t('detail.appearsOn')}>
          <HorizontalRail>
            {featured.map((item) => (
              <MediaCard key={item.id} item={item} onPress={() => router.push(hrefForItem(item))} />
            ))}
          </HorizontalRail>
        </Section>
      ) : null}

      {artist.data?.overview ? (
        <Section title={t('detail.about')}>
          <Text style={{ color: c.textSub, paddingHorizontal: 16, lineHeight: 20 }}>{artist.data.overview}</Text>
        </Section>
      ) : null}

      {fansAlsoLike.data?.length ? (
        <Section title={t('detail.fansAlsoLike')}>
          <HorizontalRail>
            {fansAlsoLike.data.map((item) => (
              <MediaCard key={item.id} item={item} onPress={() => router.push(hrefForItem(item))} />
            ))}
          </HorizontalRail>
        </Section>
      ) : null}

      <ActionSheet
        visible={actions.visible}
        title={actions.target?.name}
        actions={actions.actions}
        onClose={actions.close}
      />
    </ScrollView>
    {pastHero ? <StatusBarCover /> : null}
    </>
  );
}

const styles = StyleSheet.create({
  hero: { height: 340, justifyContent: 'flex-end', backgroundColor: '#222' },
  heroNav: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: spacing.lg },
  back: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroName: {
    fontSize: 48,
    fontWeight: '900',
    paddingHorizontal: spacing.lg,
    paddingBottom: 12,
  },
  listeners: { paddingHorizontal: spacing.lg, marginTop: 10, fontSize: 13 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    marginTop: 12,
    gap: 6,
  },
  follow: {
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexShrink: 1,
  },
  play: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
