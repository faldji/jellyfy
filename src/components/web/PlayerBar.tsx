import { useRouter } from 'expo-router';

import { useFavoriteMutation } from '@/api/hooks';
import { CoverArt } from '@/components/CoverArt';
import { CastBar } from '@/components/web/CastBar';
import { CastPicker } from '@/components/web/CastPicker';
import { SeekBar, Transport } from '@/components/web/Transport';
import { IconBtn } from '@/components/web/ui';
import { VolumeControl } from '@/components/web/VolumeControl';
import { WebMarquee } from '@/components/web/WebMarquee';
import { WEB_PLAYER_BAR_HEIGHT } from '@/constants/theme';
import { useT } from '@/i18n';
import { artistLine } from '@/lib/format';
import { usePlayer } from '@/store/player';
import { useWebShell } from '@/store/web-shell';
import { useColors } from '@/theme/useColors';
import { useCast } from '@/store/cast';

export function PlayerBar() {
  const c = useColors();
  const t = useT();
  const router = useRouter();
  const current = usePlayer((s) => s.current);
  const error = usePlayer((s) => s.error);
  const favorite = useFavoriteMutation();
  const queueOpen = useWebShell((s) => s.queueOpen);
  const toggleQueue = useWebShell((s) => s.toggleQueue);
  const lyricsOpen = useWebShell((s) => s.lyricsOpen);
  const fs = useWebShell((s) => s.nowPlayingOpen && s.nowPlayingFullscreen);
  const toggleLyrics = useWebShell((s) => s.toggleLyrics);
  const shell = useWebShell.getState;
  const casting = useCast((s) => s.target !== null);

  if (casting) return <CastBar />;
  if (!current) return null;
  const liked = Boolean(current.userData?.isFavorite);
  const artistId = current.artistItems?.[0]?.id ?? current.albumArtists?.[0]?.id;

  return (
    <div
      className="jf-text"
      style={{
        height: WEB_PLAYER_BAR_HEIGHT,
        // Above the Now Playing view, so popovers opening upwards aren't covered.
        position: 'relative',
        zIndex: 860,
        display: 'grid',
        gridTemplateColumns: 'minmax(0,1fr) minmax(320px,640px) minmax(0,1fr)',
        alignItems: 'center',
        gap: 16,
        padding: '0 16px',
        boxSizing: 'border-box',
        flexShrink: 0,
        background: c.bgDeep,
        borderTop: `1px solid ${c.hairline}`,
      }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
        <button
          type="button"
          className="jf-link jf-focus"
          onClick={() => shell().setNowPlayingOpen(true)}
          title={t('web.nowPlaying')}
          aria-label={t('web.openNowPlaying')}
          style={{ lineHeight: 0, borderRadius: 6, flexShrink: 0 }}>
          <CoverArt item={current} size={56} rounded="album" />
        </button>
        <div style={{ minWidth: 0, flex: '0 1 auto' }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: c.text, display: 'flex' }}>
            <button
              type="button"
              className="jf-link jf-focus"
              title={current.name ?? ''}
              onClick={() => current.albumId && router.push({ pathname: '/album/[id]', params: { id: current.albumId } })}
              style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <WebMarquee>{current.name}</WebMarquee>
            </button>
          </div>
          <div style={{ fontSize: 12, marginTop: 2, color: error ? c.danger : c.textSub, display: 'flex' }}>
            <button
              type="button"
              className="jf-link jf-focus"
              title={error ?? artistLine(current)}
              onClick={() => artistId && router.push({ pathname: '/artist/[id]', params: { id: artistId } })}
              style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <WebMarquee>{error ?? artistLine(current)}</WebMarquee>
            </button>
          </div>
        </div>
        <IconBtn
          name={liked ? 'heart' : 'heart-outline'}
          label={t('web.withShortcut', { label: t(liked ? 'common.unlike' : 'web.addToLiked'), shortcut: 'L' })}
          active={liked}
          size={18}
          onClick={() => favorite.mutate({ item: current, favorite: !liked })}
        />
        <IconBtn
          name="add-circle-outline"
          label={t('common.addToPlaylist')}
          size={20}
          onClick={() => router.push({ pathname: '/add-to-playlist', params: { ids: current.id } })}
        />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
        <Transport />
        <SeekBar />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 2, minWidth: 0 }}>
        <IconBtn name="microphone-variant" label={t('common.lyrics')} active={lyricsOpen} onClick={toggleLyrics} />
        <IconBtn name="playlist-music" label={t('web.withShortcut', { label: t('common.queue'), shortcut: 'Q' })} active={queueOpen} onClick={toggleQueue} />
        <CastPicker />
        <VolumeControl />
        <IconBtn name="chevron-up" label={t('web.nowPlaying')} onClick={() => shell().setNowPlayingOpen(true)} />
        <IconBtn
          name={fs ? 'contract-outline' : 'expand-outline'}
          label={t('web.withShortcut', { label: t(fs ? 'web.exitFullScreen' : 'web.fullScreen'), shortcut: 'F' })}
          active={fs}
          onClick={() => shell().toggleNowPlayingFullscreen()}
        />
      </div>
    </div>
  );
}
