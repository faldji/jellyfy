import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useState, type ComponentProps } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { useFavoriteMutation } from '@/api/hooks';
import { CoverArt } from '@/components/CoverArt';
import { WebSlider } from '@/components/web/WebSlider';
import { WEB_PLAYER_BAR_HEIGHT } from '@/constants/theme';
import { artistLine, formatDuration } from '@/lib/format';
import { usePlayer } from '@/store/player';
import { useWebShell } from '@/store/web-shell';
import { useColors } from '@/theme/useColors';

type IconName = ComponentProps<typeof Ionicons>['name'];

function BarButton({
  name,
  label,
  onPress,
  active,
  disabled,
  size = 20,
}: {
  name: IconName;
  label: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
  size?: number;
}) {
  const c = useColors();
  const [hover, setHover] = useState(false);
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[styles.btn, hover && { backgroundColor: c.surfaceHover }, disabled && { opacity: 0.35 }]}>
      <Ionicons name={name} size={size} color={active ? c.accent : hover ? c.text : c.textSub} />
    </Pressable>
  );
}

export function PlayerBar() {
  const c = useColors();
  const router = useRouter();
  const current = usePlayer((s) => s.current);
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const preparing = usePlayer((s) => s.preparing);
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const error = usePlayer((s) => s.error);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const userNext = usePlayer((s) => s.userNext);
  const previous = usePlayer((s) => s.previous);
  const seek = usePlayer((s) => s.seek);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);
  const cycleRepeat = usePlayer((s) => s.cycleRepeat);
  const setVolume = usePlayer((s) => s.setVolume);
  const favorite = useFavoriteMutation();
  const queueOpen = useWebShell((s) => s.queueOpen);
  const toggleQueue = useWebShell((s) => s.toggleQueue);
  const [scrub, setScrub] = useState<number | null>(null);
  const [volume, setVol] = useState(1);
  const [muted, setMuted] = useState(false);

  if (!current) return null;
  const liked = Boolean(current.userData?.isFavorite);
  const shown = scrub ?? position;
  const busy = preparing || (buffering && !playing);
  const artistId = current.artistItems?.[0]?.id ?? current.albumArtists?.[0]?.id;
  const applyVolume = (v: number) => {
    setVol(v);
    setMuted(false);
    setVolume(v);
  };

  return (
    <View style={[styles.bar, { backgroundColor: c.bgDeep, borderTopColor: c.hairline }]}>
      <View style={styles.left}>
        <Pressable
          onPress={() => useWebShell.getState().setQueueOpen(true)}
          accessibilityRole="button"
          accessibilityLabel="Open now playing">
          <CoverArt item={current} size={56} rounded="album" />
        </Pressable>
        <View style={styles.meta}>
          <Pressable
            onPress={() =>
              current.albumId && router.push({ pathname: '/album/[id]', params: { id: current.albumId } })
            }>
            <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
              {current.name}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => artistId && router.push({ pathname: '/artist/[id]', params: { id: artistId } })}>
            <Text style={[styles.sub, { color: error ? c.danger : c.textSub }]} numberOfLines={1}>
              {error ?? artistLine(current)}
            </Text>
          </Pressable>
        </View>
        <BarButton
          name={liked ? 'heart' : 'heart-outline'}
          label={liked ? 'Unlike' : 'Like'}
          active={liked}
          size={18}
          onPress={() => favorite.mutate({ item: current, favorite: !liked })}
        />
      </View>

      <View style={styles.center}>
        <View style={styles.transport}>
          <BarButton name="shuffle" label="Shuffle" active={shuffle} onPress={() => void toggleShuffle()} />
          <BarButton name="play-skip-back" label="Previous" size={22} onPress={() => void previous()} />
          <Pressable
            onPress={() => void togglePlay()}
            accessibilityRole="button"
            accessibilityLabel={busy ? 'Cancel' : playing ? 'Pause' : 'Play'}
            style={({ hovered }: { hovered?: boolean }) => [
              styles.play,
              { backgroundColor: c.text, transform: [{ scale: hovered ? 1.06 : 1 }] },
            ]}>
            {busy ? (
              <ActivityIndicator color={c.bg} size="small" />
            ) : (
              <Ionicons name={playing ? 'pause' : 'play'} size={20} color={c.bg} style={playing ? undefined : styles.nudge} />
            )}
          </Pressable>
          <BarButton name="play-skip-forward" label="Next" size={22} onPress={() => void userNext()} />
          <BarButton
            name="repeat"
            label={`Repeat ${repeat}`}
            active={repeat !== 'off'}
            onPress={cycleRepeat}
          />
          {repeat === 'one' ? <Text style={[styles.one, { color: c.accent }]}>1</Text> : null}
        </View>
        <View style={styles.seekRow}>
          <Text style={[styles.time, { color: c.textMuted }]}>{formatDuration(shown)}</Text>
          <WebSlider
            label="Seek"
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
          />
          <Text style={[styles.time, { color: c.textMuted }]}>{formatDuration(duration)}</Text>
        </View>
      </View>

      <View style={styles.right}>
        <BarButton
          name="list"
          label="Queue"
          active={queueOpen}
          onPress={toggleQueue}
        />
        <BarButton
          name={muted || volume === 0 ? 'volume-mute' : volume < 0.5 ? 'volume-low' : 'volume-high'}
          label={muted ? 'Unmute' : 'Mute'}
          onPress={() => {
            const next = !muted;
            setMuted(next);
            setVolume(next ? 0 : volume || 1);
          }}
        />
        <View style={styles.volume}>
          <WebSlider
            label="Volume"
            value={muted ? 0 : volume}
            max={1}
            onChange={applyVolume}
            color={c.accent}
            idleColor={c.text}
            trackColor={c.elevate}
          />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: WEB_PLAYER_BAR_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    gap: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  left: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 },
  meta: { flexShrink: 1, minWidth: 0 },
  title: { fontSize: 14, fontWeight: '600' },
  sub: { fontSize: 12, marginTop: 2 },
  center: { flex: 2, maxWidth: 640, minWidth: 280, alignItems: 'center', gap: 2 },
  transport: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  seekRow: { flexDirection: 'row', alignItems: 'center', gap: 8, width: '100%' },
  time: { fontSize: 11, width: 36, textAlign: 'center', fontVariant: ['tabular-nums'] },
  right: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 4 },
  volume: { width: 100 },
  btn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  play: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', marginHorizontal: 4 },
  nudge: { marginLeft: 2 },
  one: { fontSize: 10, fontWeight: '800', marginLeft: -10, marginTop: -14 },
});
