import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { ActivityIndicator } from 'react-native';

import { IconBtn } from '@/components/web/ui';
import { WebSlider } from '@/components/web/WebSlider';
import { useTransportRepeat, useTransportShuffle } from '@/hooks/use-cast-mirror';
import { useT } from '@/i18n';
import { formatDuration } from '@/lib/format';
import { isTransportBusy } from '@/lib/transport-busy';
import { canRepeat, canShuffle } from '@/playback/cast-state';
import { useCast } from '@/store/cast';
import { usePlayer } from '@/store/player';
import { useColors } from '@/theme/useColors';

export function SeekBar({ height = 4, timeWidth = 40 }: { height?: number; timeWidth?: number }) {
  const c = useColors();
  const t = useT();
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const seek = usePlayer((s) => s.seek);
  const [scrub, setScrub] = useState<number | null>(null);
  const shown = scrub ?? position;
  const time = { color: c.textMuted, fontSize: 11, width: timeWidth, fontVariantNumeric: 'tabular-nums' as const };
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
      <span style={{ ...time, textAlign: 'right' }}>{formatDuration(shown)}</span>
      <WebSlider
        label={t('web.seek')}
        value={shown}
        max={duration}
        onChange={setScrub}
        onCommit={(v) => {
          setScrub(null);
          void seek(v);
        }}
        color={c.accent}
        idleColor={c.text}
        trackColor={c.elevate}
        height={height}
      />
      <span style={{ ...time, textAlign: 'left' }}>{formatDuration(duration)}</span>
    </div>
  );
}

/** Shuffle / previous / play-pause / next / repeat with shared state styling. */
export function Transport({ large }: { large?: boolean }) {
  const c = useColors();
  const t = useT();
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const preparing = usePlayer((s) => s.preparing);
  const extending = usePlayer((s) => s.extending);
  const shuffle = useTransportShuffle();
  const repeat = useTransportRepeat();
  const noShuffle = useCast((s) => s.target !== null && !canShuffle(s.remote));
  const noRepeat = useCast((s) => s.target !== null && !canRepeat(s.remote));
  const togglePlay = usePlayer((s) => s.togglePlay);
  const userNext = usePlayer((s) => s.userNext);
  const previous = usePlayer((s) => s.previous);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);
  const cycleRepeat = usePlayer((s) => s.cycleRepeat);
  const busy = isTransportBusy({ preparing, buffering, playing, extending });
  const side = large ? 44 : 36;
  const skip = large ? 28 : 22;
  const play = large ? 64 : 40;
  const hint = (label: string, shortcut: string) => t('web.withShortcut', { label, shortcut });
  const repeatLabel = hint(t(repeat === 'off' ? 'web.repeatOff' : repeat === 'all' ? 'web.repeatAll' : 'web.repeatOne'), 'R');
  const playLabel = t(busy ? 'common.cancel' : playing ? 'common.pause' : 'common.play');
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: large ? 14 : 8 }}>
      <IconBtn name="shuffle" label={hint(t(shuffle ? 'web.shuffleOn' : 'web.shuffleOff'), 'S')} active={shuffle} disabled={noShuffle} box={side} size={large ? 22 : 18} onClick={() => void toggleShuffle()} />
      <IconBtn name="play-skip-back" label={hint(t('common.previous'), t('web.keys.shiftLeft'))} box={side} size={skip} onClick={() => void previous()} />
      <button
        type="button"
        className="jf-btn"
        title={busy ? playLabel : hint(playLabel, t('web.keys.space'))}
        aria-label={playLabel}
        onClick={() => void togglePlay()}
        style={{ width: play, height: play, background: c.text, margin: '0 4px' }}>
        {busy ? (
          <ActivityIndicator color={c.bg} size="small" />
        ) : (
          <Ionicons name={playing ? 'pause' : 'play'} size={play * 0.5} color={c.bg} style={playing ? undefined : { marginLeft: 2 }} />
        )}
      </button>
      <IconBtn name="play-skip-forward" label={hint(t('common.next'), t('web.keys.shiftRight'))} box={side} size={skip} onClick={() => void userNext()} />
      <IconBtn name={repeat === 'one' ? 'repeat-once' : 'repeat'} label={repeatLabel} active={repeat !== 'off'} disabled={noRepeat} box={side} size={large ? 22 : 18} onClick={cycleRepeat} />
    </div>
  );
}
