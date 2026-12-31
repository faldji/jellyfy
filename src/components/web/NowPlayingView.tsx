import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';

import { useFavoriteMutation, useLyrics } from '@/api/hooks';
import { imageUrl } from '@/api/jellyfin';
import { CoverArt } from '@/components/CoverArt';
import { Glyph } from '@/components/Glyph';
import { linesFromDto } from '@/components/LyricsCard';
import { QueueList } from '@/components/web/QueueList';
import { SeekBar, Transport } from '@/components/web/Transport';
import { IconBtn } from '@/components/web/ui';
import { VolumeControl } from '@/components/web/VolumeControl';
import { WebMarquee } from '@/components/web/WebMarquee';
import { useT } from '@/i18n';
import { colorFromId } from '@/lib/hash-color';
import { WEB_PLAYER_BAR_HEIGHT } from '@/constants/theme';
import { SIDEBAR_RAIL, useWebShell } from '@/store/web-shell';
import { artistLine } from '@/lib/format';
import { useAuth } from '@/store/auth';
import { usePlayer } from '@/store/player';
import { useColors } from '@/theme/useColors';

/** Full-screen now playing view. Opened from the bottom bar; Esc or the chevron closes it. */
export function NowPlayingView() {
  const open = useWebShell((s) => s.nowPlayingOpen);
  const current = usePlayer((s) => s.current);
  if (!open || !current) return null;
  return <Body />;
}

function Body() {
  const c = useColors();
  const t = useT();
  const router = useRouter();
  const { height } = useWindowDimensions();
  const session = useAuth((s) => s.session);
  const current = usePlayer((s) => s.current)!;
  const error = usePlayer((s) => s.error);
  const playing = usePlayer((s) => s.playing);
  const panel = useWebShell((s) => s.nowPlayingPanel);
  const setPanel = useWebShell((s) => s.setNowPlayingPanel);
  const setOpen = useWebShell((s) => s.setNowPlayingOpen);
  const fs = useWebShell((s) => s.nowPlayingFullscreen);
  const toggleFs = useWebShell((s) => s.toggleNowPlayingFullscreen);
  const sidebarWidth = useWebShell((s) => (s.sidebarCollapsed ? SIDEBAR_RAIL : s.sidebarWidth));
  const { width } = useWindowDimensions();
  const inApp = !fs && width >= 900;
  const favorite = useFavoriteMutation();
  const liked = Boolean(current.userData?.isFavorite);
  const artistId = current.artistItems?.[0]?.id ?? current.albumArtists?.[0]?.id;
  const art = Math.round(Math.max(220, Math.min(480, height * 0.44)));
  const backdrop = session ? imageUrl(session, current, 256) : null;
  const tint = colorFromId(current.id);
  const go = (path: Parameters<typeof router.push>[0]) => {
    setOpen(false);
    router.push(path);
  };

  return (
    <div
      className="jf-text jf-np"
      role="dialog"
      aria-label={t('web.nowPlaying')}
      style={
        inApp
          ? { position: 'fixed', top: 8, right: 8, bottom: WEB_PLAYER_BAR_HEIGHT + 8, left: sidebarWidth, borderRadius: 12, zIndex: 850, background: c.bgDeep, overflow: 'hidden', display: 'flex', flexDirection: 'column', color: c.text }
          : { position: 'fixed', top: 0, left: 0, width: '100vw', height: '100dvh', zIndex: 850, background: c.bgDeep, overflow: 'hidden', display: 'flex', flexDirection: 'column', color: c.text }
      }>
      <style>{`.jf-np-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(360px,460px);gap:24px;flex:1;min-height:0;padding:0 32px calc(24px + env(safe-area-inset-bottom));box-sizing:border-box}
.jf-np-left{overflow-y:auto;overflow-x:hidden}
@media (max-width:1000px){.jf-np-body{grid-template-columns:minmax(0,1fr)}.jf-np-panel{display:none}}
@keyframes jf-np-fade{from{opacity:0}to{opacity:1}}
@keyframes jf-np-drift-a{0%{transform:translate3d(-6%,-4%,0) scale(1.25)}50%{transform:translate3d(6%,5%,0) scale(1.45)}100%{transform:translate3d(-6%,-4%,0) scale(1.25)}}
@keyframes jf-np-drift-b{0%{transform:translate3d(8%,6%,0) scale(1.5) rotate(0deg)}50%{transform:translate3d(-7%,-5%,0) scale(1.3) rotate(8deg)}100%{transform:translate3d(8%,6%,0) scale(1.5) rotate(0deg)}}
@keyframes jf-np-art-in{from{opacity:0;transform:translate3d(0,14px,0) scale(.92)}to{opacity:1;transform:none}}
.jf-np-blob{position:absolute;inset:-20%;background-size:cover;background-position:center;filter:blur(60px) saturate(1.4);will-change:transform,opacity;animation:jf-np-fade .9s ease both}
.jf-np-blob.a{animation:jf-np-fade .9s ease both,jf-np-drift-a 38s ease-in-out infinite}
.jf-np-blob.b{animation:jf-np-fade .9s ease both,jf-np-drift-b 52s ease-in-out infinite}
.jf-np-art{animation:jf-np-art-in .5s cubic-bezier(.2,.8,.2,1) both}
.jf-np-art-inner{transition:transform .5s cubic-bezier(.2,.8,.2,1),box-shadow .5s ease;will-change:transform}
.jf-np-art-inner.playing{transform:scale(1);box-shadow:0 30px 80px rgba(0,0,0,.6)}
.jf-np-art-inner.paused{transform:scale(.93);box-shadow:0 12px 30px rgba(0,0,0,.4)}
@media (prefers-reduced-motion:reduce){.jf-np-blob,.jf-np-blob.a,.jf-np-blob.b,.jf-np-art{animation:none}.jf-np-art-inner{transition:none}}`}</style>
      <Backdrop url={backdrop} tint={tint} base={c.bgDeep} />

      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', minHeight: 64, padding: 'calc(env(safe-area-inset-top) + 12px) 20px 12px', flexShrink: 0, boxSizing: 'border-box' }}>
        <IconBtn name={fs ? 'close' : 'chevron-down'} label={t('web.withShortcut', { label: t(fs ? 'common.close' : 'web.closeNowPlaying'), shortcut: 'Esc' })} size={24} box={40} onClick={() => setOpen(false)} iconColor="#fff" style={{ background: 'rgba(0,0,0,0.55)', borderRadius: 20, border: '1px solid rgba(255,255,255,0.25)' }} />
        <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase', color: c.textSub, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', padding: '0 8px' }}>{t('web.nowPlaying')}</span>
        <div style={{ display: 'flex', gap: 4 }}>
          <IconBtn name={fs ? 'contract-outline' : 'expand-outline'} label={t('web.withShortcut', { label: t(fs ? 'web.exitFullScreen' : 'web.fullScreen'), shortcut: 'F' })} active={fs} box={40} onClick={toggleFs} />
          <IconBtn name="playlist-music" label={t('common.queue')} active={panel === 'queue'} box={40} onClick={() => setPanel('queue')} />
          <IconBtn name="microphone-variant" label={t('common.lyrics')} active={panel === 'lyrics'} box={40} onClick={() => setPanel('lyrics')} />
        </div>
      </div>

      <div className="jf-np-body" style={{ position: 'relative' }}>
        <div className="jf-np-left jf-scroll" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 22, minWidth: 0, minHeight: 0 }}>
          <div key={current.id} className="jf-np-art" style={{ lineHeight: 0, flexShrink: 0 }}>
            <div className={`jf-np-art-inner ${playing ? 'playing' : 'paused'}`} style={{ borderRadius: 12 }}>
              <CoverArt item={current} size={art} rounded="album" style={{ borderRadius: 12 }} />
            </div>
          </div>
          <div style={{ width: Math.max(art, 420), maxWidth: '100%' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <button
                  type="button"
                  className="jf-link jf-focus"
                  title={current.name ?? ''}
                  onClick={() => current.albumId && go({ pathname: '/album/[id]', params: { id: current.albumId } })}
                  style={{ fontSize: 26, fontWeight: 800, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>
                  <WebMarquee>{current.name}</WebMarquee>
                </button>
                <button
                  type="button"
                  className="jf-link jf-focus"
                  title={error ?? artistLine(current)}
                  onClick={() => artistId && go({ pathname: '/artist/[id]', params: { id: artistId } })}
                  style={{ fontSize: 16, marginTop: 4, color: error ? c.danger : c.textSub, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>
                  <WebMarquee>{error ?? artistLine(current)}</WebMarquee>
                </button>
              </div>
              <IconBtn
                name={liked ? 'heart' : 'heart-outline'}
                label={t('web.withShortcut', { label: t(liked ? 'common.unlike' : 'web.addToLiked'), shortcut: 'L' })}
                active={liked}
                size={24}
                box={44}
                onClick={() => favorite.mutate({ item: current, favorite: !liked })}
              />
              <IconBtn
                name="add-circle-outline"
                label={t('common.addToPlaylist')}
                size={26}
                box={44}
                onClick={() => go({ pathname: '/add-to-playlist', params: { ids: current.id } })}
              />
            </div>
            <div style={{ marginTop: 16 }}>
              <SeekBar height={6} timeWidth={44} />
            </div>
          </div>
          <Transport large />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <VolumeControl expandWidth={140} />
          </div>
        </div>

        <div
          className="jf-np-panel"
          style={{ background: `${c.bg}cc`, border: `1px solid ${c.hairline}`, borderRadius: 14, display: 'flex', flexDirection: 'column', minHeight: 0, overflow: 'hidden', backdropFilter: 'blur(20px)' }}>
          <div style={{ display: 'flex', gap: 8, padding: '14px 16px 4px' }}>
            {(['queue', 'lyrics'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                className="jf-link jf-focus"
                onClick={() => setPanel(tab)}
                style={{ padding: '6px 14px', borderRadius: 16, fontSize: 13, fontWeight: 700, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', background: panel === tab ? c.text : c.surface, color: panel === tab ? c.bg : c.textSub }}>
                {t(tab === 'queue' ? 'common.queue' : 'common.lyrics')}
              </button>
            ))}
          </div>
          <div className="jf-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '4px 12px 16px' }}>
            {panel === 'queue' ? <QueueList /> : <LyricsPanel id={current.id} />}
          </div>
        </div>
      </div>
    </div>
  );
}

function Backdrop({ url, tint, base }: { url: string | null; tint: string; base: string }) {
  const [layers, setLayers] = useState<{ url: string | null; key: number }[]>([{ url, key: 0 }]);
  useEffect(() => {
    setLayers((prev) => (prev[prev.length - 1].url === url ? prev : [...prev.slice(-1), { url, key: prev[prev.length - 1].key + 1 }]));
  }, [url]);
  useEffect(() => {
    if (layers.length < 2) return undefined;
    const t = setTimeout(() => setLayers((p) => p.slice(-1)), 1000);
    return () => clearTimeout(t);
  }, [layers]);
  return (
    <>
      <div style={{ position: 'absolute', inset: 0, background: tint, opacity: 0.3 }} />
      {layers.map((l) =>
        l.url ? (
          <div key={l.key} style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
            <div className="jf-np-blob a" style={{ backgroundImage: `url(${l.url})`, opacity: 0.5 }} />
            <div className="jf-np-blob b" style={{ backgroundImage: `url(${l.url})`, opacity: 0.3, mixBlendMode: 'screen' }} />
          </div>
        ) : null,
      )}
      <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(${base}88, ${base}ee)`, pointerEvents: 'none' }} />
    </>
  );
}

export function LyricsPanel({ id }: { id: string }) {
  const c = useColors();
  const t = useT();
  const lyrics = useLyrics(id, true);
  const position = usePlayer((s) => s.position);
  const seek = usePlayer((s) => s.seek);
  const lines = useMemo(() => linesFromDto(lyrics.data), [lyrics.data]);
  const synced = lines.some((l) => l.at > 0);
  let active = -1;
  if (synced) {
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].at <= position + 0.05) active = i;
      else break;
    }
  }
  const activeRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [active]);

  if (lyrics.isLoading) return <Empty text={t('web.lyrics.loading')} />;
  if (!lines.length) return <Empty text={t('web.lyrics.none')} />;
  return (
    <div style={{ padding: '8px 8px 40vh' }}>
      {lines.map((line) => {
        const isActive = line.index === active;
        return (
          <div
            key={line.index}
            ref={isActive ? activeRef : undefined}
            onClick={() => synced && void seek(line.at)}
            style={{
              padding: '6px 0',
              fontSize: 22,
              lineHeight: 1.35,
              fontWeight: 800,
              cursor: synced ? 'pointer' : 'default',
              color: !synced || isActive ? c.text : c.textMuted,
              transition: 'color .2s',
            }}>
            {line.text}
          </div>
        );
      })}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  const c = useColors();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: c.textSub, padding: 16, fontSize: 14 }}>
      <Glyph name="microphone-variant" size={16} color={c.textSub} />
      {text}
    </div>
  );
}
