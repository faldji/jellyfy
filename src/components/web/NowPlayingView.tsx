import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef } from 'react';
import { useWindowDimensions } from 'react-native';

import { useFavoriteMutation, useLyrics } from '@/api/hooks';
import { imageUrl } from '@/api/jellyfin';
import { CoverArt } from '@/components/CoverArt';
import { linesFromDto } from '@/components/LyricsCard';
import { QueueList } from '@/components/web/QueueList';
import { SeekBar, Transport } from '@/components/web/Transport';
import { IconBtn } from '@/components/web/ui';
import { VolumeControl } from '@/components/web/VolumeControl';
import { colorFromId } from '@/lib/hash-color';
import { artistLine } from '@/lib/format';
import { useAuth } from '@/store/auth';
import { usePlayer } from '@/store/player';
import { useWebShell } from '@/store/web-shell';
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
  const router = useRouter();
  const { height } = useWindowDimensions();
  const session = useAuth((s) => s.session);
  const current = usePlayer((s) => s.current)!;
  const error = usePlayer((s) => s.error);
  const panel = useWebShell((s) => s.nowPlayingPanel);
  const setPanel = useWebShell((s) => s.setNowPlayingPanel);
  const setOpen = useWebShell((s) => s.setNowPlayingOpen);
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
      className="jf-text"
      role="dialog"
      aria-label="Now playing"
      style={{ position: 'fixed', inset: 0, zIndex: 950, background: c.bgDeep, overflow: 'hidden', display: 'flex', flexDirection: 'column', color: c.text }}>
      <style>{`.jf-np-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(360px,460px);gap:24px;flex:1;min-height:0;padding:0 32px 32px;box-sizing:border-box}
@media (max-width:1000px){.jf-np-body{grid-template-columns:minmax(0,1fr)}.jf-np-panel{display:none}}`}</style>
      <div style={{ position: 'absolute', inset: 0, background: tint, opacity: 0.35 }} />
      {backdrop ? (
        <div style={{ position: 'absolute', inset: -60, backgroundImage: `url(${backdrop})`, backgroundSize: 'cover', backgroundPosition: 'center', filter: 'blur(70px) saturate(1.3)', opacity: 0.55 }} />
      ) : null}
      <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(${c.bgDeep}99, ${c.bgDeep}ee)` }} />

      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 64, padding: '0 20px', flexShrink: 0 }}>
        <IconBtn name="chevron-down" label="Close (Esc)" size={26} box={40} onClick={() => setOpen(false)} />
        <span style={{ fontSize: 12, fontWeight: 700, letterSpacing: 1, textTransform: 'uppercase', color: c.textSub }}>Now playing</span>
        <div style={{ display: 'flex', gap: 4 }}>
          <IconBtn name="list" label="Up next" active={panel === 'queue'} box={40} onClick={() => setPanel('queue')} />
          <IconBtn name="mic-outline" label="Lyrics" active={panel === 'lyrics'} box={40} onClick={() => setPanel('lyrics')} />
        </div>
      </div>

      <div className="jf-np-body" style={{ position: 'relative' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 22, minWidth: 0, minHeight: 0 }}>
          <div style={{ boxShadow: '0 24px 70px rgba(0,0,0,0.55)', borderRadius: 12, lineHeight: 0 }}>
            <CoverArt item={current} size={art} rounded="album" style={{ borderRadius: 12 }} />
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
                  {current.name}
                </button>
                <button
                  type="button"
                  className="jf-link jf-focus"
                  title={error ?? artistLine(current)}
                  onClick={() => artistId && go({ pathname: '/artist/[id]', params: { id: artistId } })}
                  style={{ fontSize: 16, marginTop: 4, color: error ? c.danger : c.textSub, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'block' }}>
                  {error ?? artistLine(current)}
                </button>
              </div>
              <IconBtn
                name={liked ? 'heart' : 'heart-outline'}
                label={liked ? 'Remove from Liked Songs (L)' : 'Add to Liked Songs (L)'}
                active={liked}
                size={24}
                box={44}
                onClick={() => favorite.mutate({ item: current, favorite: !liked })}
              />
              <IconBtn
                name="add-circle-outline"
                label="Add to playlist"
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
                style={{ padding: '6px 14px', borderRadius: 16, fontSize: 13, fontWeight: 700, background: panel === tab ? c.text : c.surface, color: panel === tab ? c.bg : c.textSub }}>
                {tab === 'queue' ? 'Up next' : 'Lyrics'}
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

function LyricsPanel({ id }: { id: string }) {
  const c = useColors();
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

  if (lyrics.isLoading) return <Empty text="Loading lyrics…" />;
  if (!lines.length) return <Empty text="No lyrics for this song." />;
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
      <Ionicons name="mic-off-outline" size={16} color={c.textSub} />
      {text}
    </div>
  );
}
