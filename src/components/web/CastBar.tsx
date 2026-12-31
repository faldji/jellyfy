import { Ionicons } from '@expo/vector-icons';
import { useEffect, useState } from 'react';

import { CoverArt } from '@/components/CoverArt';
import { CastPicker } from '@/components/web/CastPicker';
import { IconBtn } from '@/components/web/ui';
import { WebSlider } from '@/components/web/WebSlider';
import { WEB_PLAYER_BAR_HEIGHT } from '@/constants/theme';
import { useT } from '@/i18n';
import { artistLine, formatDuration } from '@/lib/format';
import { castControl, returnToThisDevice } from '@/playback/cast';
import { canRepeat, canShuffle, extrapolatePosition, isShuffled, mirrorFromSession, repeatOf } from '@/playback/cast-state';
import { cycleRepeatMode } from '@/playback/remote';
import { useCast } from '@/store/cast';
import { useWebShell } from '@/store/web-shell';
import { useColors } from '@/theme/useColors';

/** Player bar while another device plays. Controls go to that device; nothing plays or reports here. */
export function CastBar() {
  const c = useColors();
  const t = useT();
  const target = useCast((s) => s.target);
  const remote = useCast((s) => s.remote);
  const fetchedAt = useCast((s) => s.fetchedAt);
  const sending = useCast((s) => s.sending);
  const unreachable = useCast((s) => s.unreachable);
  const volume = useWebShell((s) => s.volume);
  const queueOpen = useWebShell((s) => s.queueOpen);
  const toggleQueue = useWebShell((s) => s.toggleQueue);
  const shuffled = isShuffled(remote);
  const repeat = repeatOf(remote);
  const [now, setNow] = useState(Date.now());
  const [scrub, setScrub] = useState<number | null>(null);
  const [vol, setVol] = useState<number | null>(null);
  const mirror = mirrorFromSession(remote);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);

  const item = mirror.item;
  const position = scrub ?? extrapolatePosition(mirror, fetchedAt, now);
  const level = vol ?? (mirror.muted ? 0 : (mirror.volume ?? volume));
  const silent = mirror.muted || level === 0;
  const time = { color: c.textMuted, fontSize: 11, width: 40, fontVariantNumeric: 'tabular-nums' as const };
  const lostAction = {
    color: c.text,
    border: `1px solid ${c.hairline}`,
    borderRadius: 999,
    padding: '2px 10px',
    fontSize: 11,
    fontWeight: 600,
    display: 'block',
    minWidth: 0,
    flexShrink: 1,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap' as const,
  };
  const device = target?.label ?? '';
  const status = unreachable
    ? t('errors.lostDevice', { device })
    : t(sending ? 'web.cast.sendingTo' : 'web.cast.playingOn', { device });
  const playLabel = t(mirror.paused ? 'common.play' : 'common.pause');

  return (
    <div
      className="jf-text"
      style={{
        height: WEB_PLAYER_BAR_HEIGHT,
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
        {item ? <CoverArt item={item} size={56} rounded="album" /> : null}
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 600, color: c.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {item?.name ?? t('web.cast.waiting')}
          </div>
          <div style={{ fontSize: 12, marginTop: 2, color: c.textSub, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {item ? artistLine(item) : ''}
          </div>
          <div
            role="status"
            style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11, marginTop: 2, color: unreachable ? c.danger : c.accent, fontWeight: 600 }}>
            <span title={status} style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {status}
            </span>
            {unreachable ? (
              <>
                <button type="button" className="jf-btn" style={lostAction} title={t('common.retry')} onClick={() => void castControl.retry()}>
                  {t('common.retry')}
                </button>
                <button type="button" className="jf-btn" style={lostAction} title={t('common.thisDevice')} onClick={() => void returnToThisDevice()}>
                  {t('common.thisDevice')}
                </button>
              </>
            ) : null}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <IconBtn
            name="shuffle"
            label={t(shuffled ? 'web.turnShuffleOff' : 'web.turnShuffleOn')}
            active={shuffled}
            disabled={!canShuffle(remote)}
            onClick={() => void castControl.setShuffle(!shuffled)}
          />
          <IconBtn name="play-skip-back" label={t('common.previous')} box={36} size={22} onClick={() => void castControl.previous()} />
          <button
            type="button"
            className="jf-btn"
            title={playLabel}
            aria-label={playLabel}
            onClick={() => void castControl.togglePlay()}
            style={{ width: 40, height: 40, background: c.text, margin: '0 4px' }}>
            <Ionicons name={mirror.paused ? 'play' : 'pause'} size={20} color={c.bg} style={mirror.paused ? { marginLeft: 2 } : undefined} />
          </button>
          <IconBtn name="play-skip-forward" label={t('common.next')} box={36} size={22} onClick={() => void castControl.next()} />
          <IconBtn
            name={repeat === 'one' ? 'repeat-once' : 'repeat'}
            label={t('web.withShortcut', {
              label: t(repeat === 'off' ? 'web.repeatOff' : repeat === 'all' ? 'web.repeatAll' : 'web.repeatOne'),
              shortcut: 'R',
            })}
            active={repeat !== 'off'}
            disabled={!canRepeat(remote)}
            onClick={() => void castControl.setRepeat(cycleRepeatMode(repeat))}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
          <span style={{ ...time, textAlign: 'right' }}>{formatDuration(position)}</span>
          <WebSlider
            label={t('web.seek')}
            value={position}
            max={mirror.duration}
            onChange={setScrub}
            onCommit={(v) => {
              setScrub(null);
              void castControl.seek(v);
            }}
            color={c.accent}
            idleColor={c.text}
            trackColor={c.elevate}
            height={4}
          />
          <span style={{ ...time, textAlign: 'left' }}>{formatDuration(mirror.duration)}</span>
        </div>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6, minWidth: 0 }}>
        <IconBtn name="playlist-music" label={t('common.queue')} active={queueOpen} onClick={toggleQueue} />
        <CastPicker />
        <IconBtn name="stop" label={t('web.cast.stop')} onClick={() => void castControl.stop()} />
        <IconBtn
          name={silent ? 'volume-mute' : 'volume-high'}
          label={t(silent ? 'web.cast.unmute' : 'web.cast.mute')}
          onClick={() => void castControl.setMuted(!silent)}
        />
        <div style={{ width: 104, display: 'flex' }}>
          <WebSlider
            label={t('web.cast.volume')}
            value={level}
            max={1}
            onChange={setVol}
            onCommit={(v) => {
              setVol(null);
              void castControl.setVolume(v);
            }}
            color={c.accent}
            idleColor={c.text}
            trackColor={c.elevate}
            height={5}
          />
        </div>
      </div>
    </div>
  );
}
