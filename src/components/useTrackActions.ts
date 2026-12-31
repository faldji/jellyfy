import { useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { Platform } from 'react-native';

import { useFavoriteMutation, useRemoveFromPlaylist } from '@/api/hooks';
import type { BaseItem } from '@/api/types';
import { translate, useT } from '@/i18n';
import { downloadErrorMessage, isDownloadCancelled, watchDownload } from '@/lib/download';
import { isAudio } from '@/lib/media';
import type { SheetAction } from '@/components/ActionSheet';
import { useDownloads } from '@/store/downloads';
import { usePlayer } from '@/store/player';
import { useToast } from '@/store/toast';

export function useTrackActions(options?: { playlistId?: string }) {
  const router = useRouter();
  const t = useT();
  const [item, setItem] = useState<BaseItem | null>(null);
  const favorite = useFavoriteMutation();
  const removeFromPlaylist = useRemoveFromPlaylist();
  const toast = useToast((s) => s.show);
  const playNext = usePlayer((s) => s.playNext);
  const enqueue = usePlayer((s) => s.enqueue);
  const playItem = usePlayer((s) => s.playItem);
  const downloaded = useDownloads((s) => (item ? s.isDownloaded(item.id) : false));
  const downloading = useDownloads((s) => (item ? s.progress[item.id] != null : false));
  const playlistId = options?.playlistId;

  const actions: SheetAction[] = useMemo(() => {
    if (!item) return [];
    const liked = Boolean(item.userData?.isFavorite);
    const audio = isAudio(item);
    const list: SheetAction[] = [];

    if (audio) {
      list.push(
        { key: 'next', label: t('common.playNext'), onPress: () => void playNext(item) },
        { key: 'queue', label: t('common.addToQueue'), onPress: () => enqueue(item) },
        {
          key: 'playlist',
          label: t('common.addToPlaylist'),
          onPress: () => router.push({ pathname: '/add-to-playlist', params: { ids: item.id } }),
        }
      );
    } else {
      list.push({
        key: 'play',
        label: t('common.play'),
        onPress: () => void playItem(item),
      });
    }

    list.push({
      key: 'like',
      label: t(
        item.type === 'MusicArtist'
          ? liked
            ? 'shared.actions.unfollow'
            : 'shared.actions.follow'
          : liked
            ? 'common.unlike'
            : 'shared.actions.addToLiked'
      ),
      onPress: () => favorite.mutate({ item, favorite: !liked }),
    });

    list.push({
      key: 'radio',
      label: t('common.startRadio'),
      onPress: () => router.push({ pathname: '/radio/[id]', params: { id: item.id } }),
    });

    if (audio && item.albumId) {
      list.push({
        key: 'album',
        label: t('shared.actions.goToAlbum'),
        onPress: () => router.push({ pathname: '/album/[id]', params: { id: item.albumId! } }),
      });
    }
    const artistId = item.artistItems?.[0]?.id ?? item.albumArtists?.[0]?.id;
    if (artistId) {
      list.push({
        key: 'artist',
        label: t('shared.actions.goToArtist'),
        onPress: () => router.push({ pathname: '/artist/[id]', params: { id: artistId } }),
      });
    }

    if (audio && playlistId && item.playlistItemId) {
      list.push({
        key: 'remove-playlist',
        label: t('shared.actions.removeFromPlaylist'),
        destructive: true,
        onPress: () =>
          removeFromPlaylist.mutate({ playlistId, entryIds: [item.playlistItemId!] }),
      });
    }

    if (Platform.OS !== 'web' && item.canDownload !== false) {
      if (audio) {
        list.push({
          key: 'download',
          label: t(
            downloaded ? 'shared.actions.removeDownload' : downloading ? 'shared.actions.downloading' : 'common.download'
          ),
          disabled: downloading,
          destructive: downloaded,
          onPress: () => {
            if (downloaded) {
              void useDownloads.getState().remove(item.id);
              toast(translate('shared.actions.removedDownload'));
            } else {
              void useDownloads
                .getState()
                .download(item)
                .then(() => toast(translate('shared.actions.downloaded')))
                .catch((error: unknown) => {
                  if (isDownloadCancelled(error)) return;
                  toast(downloadErrorMessage(error));
                });
            }
          },
        });
      } else if (item.type === 'MusicAlbum' || item.type === 'Playlist' || item.type === 'MusicArtist') {
        const label = t(
          item.type === 'MusicAlbum'
            ? 'shared.actions.downloadAlbum'
            : item.type === 'Playlist'
              ? 'shared.actions.downloadPlaylist'
              : 'shared.actions.downloadSongs'
        );
        list.push({
          key: 'download',
          label,
          onPress: () => watchDownload(useDownloads.getState().downloadCollection(item), toast),
        });
      }
    }
    return list;
  }, [
    downloaded,
    downloading,
    enqueue,
    favorite,
    item,
    playItem,
    playNext,
    playlistId,
    removeFromPlaylist,
    router,
    t,
    toast,
  ]);

  return {
    target: item,
    open: setItem,
    close: () => setItem(null),
    visible: Boolean(item),
    actions,
  };
}
