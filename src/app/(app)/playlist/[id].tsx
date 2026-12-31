import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import {
  musicScope,
  useAddToPlaylist,
  useDeletePlaylist,
  useItem,
  useItems,
  useMusicParent,
  usePlaylistTrackPages,
  useRenamePlaylist,
} from '@/api/hooks';
import { ActionSheet } from '@/components/ActionSheet';
import { CoverArt } from '@/components/CoverArt';
import { DesktopPrompt } from '@/components/DesktopSheet';
import { IconButton } from '@/components/IconButton';
import { CollectionActions } from '@/components/PlayControls';
import { TrackRow } from '@/components/TrackRow';
import { useTrackActions } from '@/components/useTrackActions';
import { UserAvatar } from '@/components/UserAvatar';
import { radii, spacing } from '@/constants/theme';
import { useT } from '@/i18n';
import { watchDownload } from '@/lib/download';
import { artistLine } from '@/lib/format';
import { nearListEnd } from '@/lib/near-list-end';
import { closeOverlay } from '@/lib/navigation';
import { useNowPlayingPadding } from '@/components/MiniPlayer';
import { useCollectionPlayback } from '@/hooks/use-collection-playback';
import { useDesktopWeb } from '@/hooks/use-desktop-web';
import { useAuth } from '@/store/auth';
import { useDownloads } from '@/store/downloads';
import { usePlayer } from '@/store/player';
import { useToast } from '@/store/toast';
import { useColors } from '@/theme/useColors';
import { StatusBarCover } from '@/components/StatusBarCover';

export default function PlaylistScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useColors();
  const t = useT();
  const userName = useAuth((s) => s.session?.userName);
  const playlist = useItem(id);
  const tracks = usePlaylistTrackPages(id);
  const parentId = useMusicParent();
  const items = useMemo(() => tracks.data?.pages.flatMap((page) => page.items ?? []) ?? [], [tracks.data]);
  const [suggestReady, setSuggestReady] = useState(false);
  useEffect(() => {
    if (!items.length) return;
    const handle = setTimeout(() => setSuggestReady(true), 480);
    return () => clearTimeout(handle);
  }, [items.length]);
  const suggested = useItems(
    ['playlist-suggested', id],
    {
      includeItemTypes: ['Audio'],
      sortBy: ['Random'],
      limit: 12,
      ...musicScope(parentId),
    },
    suggestReady,
    { staleTime: 30 * 60_000 }
  );
  const add = useAddToPlaylist();
  const rename = useRenamePlaylist();
  const remove = useDeletePlaylist();
  const playItems = usePlayer((s) => s.playItems);
  const playItem = usePlayer((s) => s.playItem);
  const actions = useTrackActions({ playlistId: id });
  const collection = useCollectionPlayback(id, items, playlist.data);
  const bottomPad = useNowPlayingPadding();
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [nextName, setNextName] = useState('');
  const toast = useToast((s) => s.show);
  const canEdit = playlist.data?.canDelete !== false;
  const ownerLabel = canEdit ? (userName ?? t('detail.you')) : t('detail.sharedPlaylist');
  const desktop = useDesktopWeb();
  const saveName = (name: string) => {
    if (!id || !name) return;
    rename.mutate(
      { playlistId: id, name, ...(tracks.hasNextPage ? {} : { ids: items.map((item) => item.id) }) },
      { onSuccess: () => setRenaming(false) }
    );
  };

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

      <View style={styles.hero}>
        <CoverArt item={playlist.data} size={120} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={3} style={[styles.title, { color: c.text }]}>{playlist.data?.name ?? t('common.playlist')}</Text>
          <View style={styles.owner}>
            {canEdit ? <UserAvatar size={22} /> : null}
            <Text style={{ color: c.text, fontWeight: '600', flexShrink: 1 }}>{ownerLabel}</Text>
          </View>
        </View>
      </View>

      <CollectionActions
        radioId={canEdit || Platform.OS !== 'web' ? id : undefined}
        leading={
          canEdit || Platform.OS !== 'web' ? (
            <IconButton name="ellipsis-horizontal" color={c.textSub} accessibilityLabel={t('common.moreOptions')} onPress={() => setMenu(true)} />
          ) : null
        }
        playing={collection.playing}
        busy={collection.busy}
        onPlay={() => {
          if (collection.active || (!tracks.hasNextPage && items.length)) {
            collection.play();
            return;
          }
          if (playlist.data) void playItem(playlist.data, { contextId: id });
        }}
        onShuffle={() => {
          if (collection.preparing) return;
          if (!tracks.hasNextPage && items.length) {
            collection.shuffle();
            return;
          }
          if (playlist.data) void playItem(playlist.data, { shuffle: true, contextId: id });
        }}
      />

      {canEdit ? (
        <Pressable
          style={[styles.addPill, { backgroundColor: c.text }]}
          onPress={() => router.push({ pathname: '/add-to-playlist', params: { playlistId: id } })}>
          <Text style={[styles.addPillText, { color: c.bg }]}>+ {t('detail.addToThisPlaylist')}</Text>
        </Pressable>
      ) : null}

      {items.map((item, index) => (
        <TrackRow
          key={`${item.playlistItemId || item.id}-${index}`}
          item={item}
          subtitle={artistLine(item)}
          onPress={() => void playItems(items, index, { contextId: id })}
          onMore={() => actions.open(item)}
        />
      ))}
      {tracks.isLoading || tracks.isFetchingNextPage ? (
        <ActivityIndicator color={c.text} style={{ marginVertical: 20 }} />
      ) : null}

      {canEdit && suggested.data?.items?.length ? (
        <View style={{ marginTop: 24 }}>
          <Text style={[styles.recTitle, { color: c.text }]}>{t('detail.suggestions')}</Text>
          {suggested.data.items
            .filter((s) => !items.some((row) => row.id === s.id))
            .slice(0, 8)
            .map((item) => (
              <View key={item.id} style={styles.suggestRow}>
                <View style={{ flex: 1 }}>
                  <TrackRow item={item} onPress={() => void playItems([item], 0)} />
                </View>
                <IconButton
                  name="add-circle-outline"
                  accessibilityLabel={t('detail.add')}
                  onPress={() => id && add.mutate({ playlistId: id, ids: [item.id] })}
                />
              </View>
            ))}
        </View>
      ) : null}

      <ActionSheet
        visible={actions.visible}
        title={actions.target?.name}
        actions={actions.actions}
        onClose={actions.close}
      />
      <ActionSheet
        visible={menu}
        title={playlist.data?.name}
        subtitle={
          !canEdit ? ownerLabel : userName ? t('detail.byOwner', { owner: userName }) : t('detail.byYou')
        }
        actions={[
          ...(Platform.OS !== 'web' && playlist.data
            ? [
                {
                  key: 'download',
                  label: t('detail.downloadPlaylist'),
                  onPress: () => watchDownload(useDownloads.getState().downloadCollection(playlist.data!), toast),
                },
              ]
            : []),
          ...(canEdit
            ? [
                {
                  key: 'add',
                  label: t('detail.addSongs'),
                  onPress: () => router.push({ pathname: '/add-to-playlist', params: { playlistId: id } }),
                },
                {
                  key: 'rename',
                  label: t('detail.rename'),
                  onPress: () => {
                    setNextName(playlist.data?.name ?? '');
                    setRenaming(true);
                  },
                },
                {
                  key: 'delete',
                  label: t('detail.deletePlaylist'),
                  destructive: true,
                  onPress: () => setConfirmingDelete(true),
                },
              ]
            : []),
        ]}
        onClose={() => setMenu(false)}
      />
      <ActionSheet
        confirm
        visible={confirmingDelete}
        title={
          playlist.data?.name
            ? t('detail.deleteNamedTitle', { name: playlist.data.name })
            : t('detail.deleteTitle')
        }
        subtitle={t('detail.cannotUndo')}
        actions={[
          {
            key: 'confirm-delete',
            label: t('detail.deletePlaylist'),
            destructive: true,
            onPress: () => {
              if (id) remove.mutate(id, { onSuccess: () => closeOverlay(router) });
            },
          },
        ]}
        onClose={() => setConfirmingDelete(false)}
      />
      {desktop && renaming ? (
        <DesktopPrompt
          title={t('detail.renamePlaylist')}
          initialValue={nextName}
          submitLabel={t('common.save')}
          onClose={() => setRenaming(false)}
          onSubmit={saveName}
        />
      ) : null}
      <Modal visible={!desktop && renaming} transparent animationType="fade" onRequestClose={() => setRenaming(false)}>
        <View style={[styles.renameBackdrop, { backgroundColor: c.overlay }]}>
          <View style={[styles.renameCard, { borderColor: c.hairline, backgroundColor: c.sheet }]}>
            <Text style={[styles.renameTitle, { color: c.text }]}>{t('detail.renamePlaylist')}</Text>
            <TextInput
              value={nextName}
              onChangeText={setNextName}
              autoFocus
              style={[styles.renameInput, { color: c.text, borderBottomColor: c.text }]}
            />
            <View style={styles.renameRow}>
              <Pressable onPress={() => setRenaming(false)} style={[styles.renameBtn, { borderColor: c.textMuted }]}>
                <Text style={{ color: c.text, fontWeight: '800' }}>{t('common.cancel')}</Text>
              </Pressable>
              <Pressable
                onPress={() => saveName(nextName.trim())}
                style={[styles.renameBtn, { backgroundColor: c.accent, borderColor: c.accent }]}>
                <Text style={{ color: c.onAccent, fontWeight: '800' }}>{t('common.save')}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </ScrollView>
    <StatusBarCover />
    </>
  );
}

const styles = StyleSheet.create({
  nav: { paddingHorizontal: spacing.lg },
  hero: {
    flexDirection: 'row',
    gap: 16,
    paddingHorizontal: spacing.lg,
    paddingTop: 8,
    alignItems: 'center',
  },
  title: { fontSize: 24, fontWeight: '800' },
  owner: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 10 },
  toolbar: { flexDirection: 'row', paddingHorizontal: spacing.md, marginTop: 8 },
  addPill: {
    alignSelf: 'center',
    marginVertical: 20,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: radii.pill,
  },
  addPillText: { fontWeight: '800', fontSize: 15, textAlign: 'center' },
  recTitle: { fontSize: 22, fontWeight: '800', paddingHorizontal: spacing.lg, marginBottom: 8 },
  suggestRow: { flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
  renameBackdrop: { flex: 1, justifyContent: 'center', padding: 24 },
  renameCard: { borderRadius: radii.lg, padding: 20, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  renameTitle: { fontSize: 18, fontWeight: '800', marginBottom: 16 },
  renameInput: { fontSize: 20, fontWeight: '700', borderBottomWidth: 2, paddingVertical: 8 },
  renameRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 10, marginTop: 20 },
  renameBtn: { paddingHorizontal: 18, paddingVertical: 10, borderRadius: radii.pill, borderWidth: 1 },
});
