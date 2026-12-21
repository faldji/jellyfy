import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';

import { useFavoriteMutation } from '@/api/hooks';
import type { SessionInfo } from '@/api/types';
import { ActionSheet, type SheetAction } from '@/components/ActionSheet';
import { CoverArt } from '@/components/CoverArt';
import { IconButton } from '@/components/IconButton';
import { PlaybackToneControls } from '@/components/PlaybackTone';
import { SeekBar } from '@/components/SeekBar';
import { useTrackActions } from '@/components/useTrackActions';
import { radii, spacing } from '@/constants/theme';
import { resolveDeviceName } from '@/lib/device';
import { artistLine, primaryArtistName } from '@/lib/format';
import { sameId } from '@/lib/ids';
import { openPrimaryArtist } from '@/lib/navigation';
import { neighborIndex } from '@/lib/queue';
import { DESK_BAR_HEIGHT, WIDE_BREAK } from '@/lib/web-shell';
import { formatPlaybackSpeed } from '@/playback/engine-types';
import { sessionDeviceLabel } from '@/playback/device-target';
import { useDesk } from '@/store/desk';
import { useCast, usePlayer } from '@/store/player';
import { useSettings } from '@/store/settings';
import { useColors } from '@/theme/useColors';

const QUALITY_LABEL: Record<string, string> = {
  original: 'Original',
  high: 'High',
  normal: 'Normal',
  low: 'Low',
};

const COVER = 48;

export function DeskBar() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const c = useColors();
  const current = usePlayer((s) => s.current);
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const playing = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const preparing = usePlayer((s) => s.preparing);
  const error = usePlayer((s) => s.error);
  const position = usePlayer((s) => s.position);
  const duration = usePlayer((s) => s.duration);
  const buffered = usePlayer((s) => s.buffered);
  const bufferedStart = usePlayer((s) => s.bufferedStart);
  const shuffle = usePlayer((s) => s.shuffle);
  const repeat = usePlayer((s) => s.repeat);
  const playbackSpeed = usePlayer((s) => s.playbackSpeed);
  const cyclePlaybackSpeed = usePlayer((s) => s.cyclePlaybackSpeed);
  const togglePlay = usePlayer((s) => s.togglePlay);
  const previous = usePlayer((s) => s.previous);
  const seek = usePlayer((s) => s.seek);
  const skipTo = usePlayer((s) => s.skipTo);
  const next = usePlayer((s) => s.next);
  const continueWithSr = usePlayer((s) => s.continueWithSr);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);
  const cycleRepeat = usePlayer((s) => s.cycleRepeat);
  const quality = useSettings((s) => s.quality);
  const remoteControlEnabled = useSettings((s) => s.remoteControlEnabled);
  const column = useDesk((s) => s.column);
  const fullscreen = useDesk((s) => s.fullscreen);
  const toggleColumn = useDesk((s) => s.toggleColumn);
  const toggleFullscreen = useDesk((s) => s.toggleFullscreen);
  const openFullscreen = useDesk((s) => s.openFullscreen);
  const favorite = useFavoriteMutation();
  const actions = useTrackActions();
  const castSessionId = useCast((s) => s.sessionId);
  const castName = useCast((s) => s.name);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [deviceTargets, setDeviceTargets] = useState<SessionInfo[] | null>(null);
  const sendingDevice = useRef(false);

  const wrap = repeat === 'all';
  const nextIndex = current ? neighborIndex(index, queue.length, 1, wrap) : null;
  const canNext = Boolean(current) && (repeat === 'one' || nextIndex != null || Boolean(continueWithSr));
  const liked = Boolean(current?.userData?.isFavorite);
  const artistId = current?.artistItems?.[0]?.id ?? current?.albumArtists?.[0]?.id;
  const artistName = current ? primaryArtistName(current) : '';
  const repeatLabel = repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat all' : 'Repeat off';
  const qualityLabel = QUALITY_LABEL[quality] ?? quality;

  useEffect(() => {
    if (!devicesOpen || !remoteControlEnabled) return;
    let cancelled = false;
    setDeviceTargets(null);
    void usePlayer
      .getState()
      .targetSessions()
      .then((list) => {
        if (!cancelled) setDeviceTargets(list);
      });
    return () => {
      cancelled = true;
    };
  }, [devicesOpen, remoteControlEnabled]);

  const deviceActions = useMemo(() => {
    if (deviceTargets == null) {
      return [{ key: 'loading', label: 'Looking for devices…', disabled: true, onPress: () => undefined }];
    }
    const rows: SheetAction[] = [
      {
        key: 'here',
        label: resolveDeviceName(),
        selected: !castSessionId,
        onPress: () => {
          void usePlayer.getState().playHere();
        },
      },
    ];
    if (deviceTargets.length === 0) {
      rows.push({ key: 'empty', label: 'No other devices', disabled: true, onPress: () => undefined });
    }
    for (const target of deviceTargets) {
      const name = sessionDeviceLabel(target);
      const track = target.nowPlayingItem?.name;
      rows.push({
        key: target.id ?? name,
        label: track ? `${name} · ${track}` : name,
        selected: sameId(target.id, castSessionId),
        onPress: () => {
          if (sendingDevice.current) return;
          sendingDevice.current = true;
          void usePlayer
            .getState()
            .playOnDevice(target)
            .finally(() => {
              sendingDevice.current = false;
            });
        },
      });
    }
    return rows;
  }, [castSessionId, deviceTargets]);

  const openArtist = () => {
    if (!current) return;
    useDesk.getState().closeFullscreen();
    openPrimaryArtist(router, current);
  };

  const goNext = () => {
    if (!canNext) return;
    // Repeat one replays the current item. A lock-screen next still skips.
    if (repeat === 'one') {
      void next();
      return;
    }
    if (nextIndex != null) {
      void skipTo(nextIndex);
      return;
    }
    if (continueWithSr) void next();
  };

  const openSettings = () => {
    useDesk.getState().closeFullscreen();
    router.push('/settings');
  };

  return (
    <View style={[styles.bar, { backgroundColor: c.bg, borderTopColor: c.hairline }]}>
      <View style={styles.left}>
        {current ? (
          <Pressable
            onPress={openFullscreen}
            accessibilityRole="button"
            accessibilityLabel="Open full screen">
            <CoverArt item={current} size={COVER} />
          </Pressable>
        ) : (
          <View style={[styles.coverEmpty, { backgroundColor: c.elevate }]} />
        )}
        <View style={styles.titles}>
          <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
            {current?.name ?? 'Nothing playing'}
          </Text>
          {error ? (
            <Text style={[styles.artist, { color: c.danger }]} numberOfLines={1}>
              {error}
            </Text>
          ) : current && (artistId || artistName) ? (
            <Pressable onPress={openArtist} accessibilityRole="button" accessibilityLabel={`Open artist ${artistLine(current)}`}>
              <Text style={[styles.artist, { color: c.textSub }]} numberOfLines={1}>
                {artistLine(current)}
                {castName ? <Text style={{ color: c.accent }}>{` · ${castName}`}</Text> : null}
              </Text>
            </Pressable>
          ) : (
            <Text style={[styles.artist, { color: castName ? c.accent : c.textSub }]} numberOfLines={1}>
              {castName ?? (current ? artistLine(current) : '')}
            </Text>
          )}
        </View>
        {current ? (
          <IconButton
            name={liked ? 'heart' : 'heart-outline'}
            size={18}
            color={liked ? c.accent : c.textSub}
            accessibilityLabel={liked ? 'Unlike' : 'Like'}
            onPress={() => favorite.mutate({ item: current, favorite: !liked })}
          />
        ) : null}
        {current ? (
          <IconButton
            name="ellipsis-horizontal"
            size={18}
            color={c.textSub}
            accessibilityLabel="More"
            onPress={() => actions.open(current)}
          />
        ) : null}
      </View>

      <View style={styles.center}>
        <View style={styles.transport}>
          <IconButton
            name="shuffle"
            size={18}
            color={shuffle ? c.accent : c.textSub}
            accessibilityLabel={shuffle ? 'Shuffle on' : 'Shuffle off'}
            onPress={() => void toggleShuffle()}
          />
          <IconButton
            name="play-skip-back"
            size={22}
            color={current ? c.text : c.textMuted}
            disabled={!current}
            accessibilityLabel="Previous"
            onPress={() => void previous()}
          />
          <Pressable
            onPress={() => void togglePlay()}
            disabled={!current}
            style={({ pressed }) => [
              styles.play,
              { backgroundColor: c.text, transform: [{ scale: pressed ? 0.96 : 1 }], opacity: current ? 1 : 0.4 },
            ]}
            accessibilityRole="button"
            accessibilityLabel={preparing ? 'Cancel' : playing ? 'Pause' : 'Play'}>
            {preparing || (buffering && !playing) ? (
              <ActivityIndicator color={c.bg} />
            ) : (
              <Ionicons
                name={playing ? 'pause' : 'play'}
                size={20}
                color={c.bg}
                style={playing ? undefined : styles.playNudge}
              />
            )}
          </Pressable>
          <IconButton
            name="play-skip-forward"
            size={22}
            color={canNext ? c.text : c.textMuted}
            disabled={!canNext}
            accessibilityLabel="Next"
            onPress={goNext}
          />
          <View>
            <IconButton
              name="repeat"
              size={18}
              color={repeat === 'off' ? c.textSub : c.accent}
              accessibilityLabel={repeatLabel}
              onPress={cycleRepeat}
            />
            {repeat === 'one' ? <Text style={[styles.one, { color: c.accent }]}>1</Text> : null}
          </View>
        </View>
        <SeekBar
          position={position}
          duration={duration}
          playing={playing && !preparing}
          buffered={buffered}
          bufferedStart={bufferedStart}
          onSeek={(seconds) => void seek(seconds)}
        />
      </View>

      <View style={[styles.right, { gap: width >= 1280 ? spacing.lg : width >= WIDE_BREAK ? spacing.md : spacing.xs }]}>
        <Pressable
          onPress={() => cyclePlaybackSpeed()}
          accessibilityRole="button"
          accessibilityLabel={`Playback speed ${formatPlaybackSpeed(playbackSpeed)}`}
          style={styles.speed}>
          <Text style={[styles.speedText, { color: playbackSpeed === 1 ? c.textSub : c.accent }]}>
            {formatPlaybackSpeed(playbackSpeed)}
          </Text>
        </Pressable>
        <IconButton
          name="chatbubble-ellipses-outline"
          size={18}
          color={column === 'lyrics' ? c.accent : c.textSub}
          accessibilityLabel={column === 'lyrics' ? 'Hide lyrics' : 'Show lyrics'}
          onPress={() => toggleColumn('lyrics')}
        />
        <IconButton
          name="list"
          size={18}
          color={column === 'queue' ? c.accent : c.textSub}
          accessibilityLabel={column === 'queue' ? 'Hide queue' : 'Show queue'}
          onPress={() => toggleColumn('queue')}
        />
        {remoteControlEnabled ? (
          <IconButton
            name="tv-outline"
            size={18}
            color={devicesOpen || castName ? c.accent : c.textSub}
            accessibilityLabel={castName ? `Playing on ${castName}` : 'Play on another device'}
            onPress={() => setDevicesOpen(true)}
          />
        ) : null}
        <View style={styles.volume}>
          <PlaybackToneControls />
        </View>
        <Pressable
          onPress={openSettings}
          accessibilityRole="button"
          accessibilityLabel={`Streaming quality ${qualityLabel}`}
          style={[styles.quality, { borderColor: c.hairline }]}>
          <Text style={[styles.qualityText, { color: c.text }]} numberOfLines={1}>
            {qualityLabel}
          </Text>
        </Pressable>
        <IconButton
          name={fullscreen ? 'contract' : 'expand'}
          size={18}
          color={fullscreen ? c.accent : c.textSub}
          accessibilityLabel={fullscreen ? 'Exit full screen' : 'Full screen'}
          onPress={toggleFullscreen}
        />
      </View>

      <ActionSheet
        visible={actions.visible}
        title={actions.target?.name}
        subtitle={artistLine(actions.target ?? current ?? {})}
        actions={actions.actions}
        onClose={actions.close}
      />
      <ActionSheet
        visible={remoteControlEnabled && devicesOpen}
        title="Play on"
        actions={deviceActions}
        onClose={() => setDevicesOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    height: DESK_BAR_HEIGHT,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  left: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  coverEmpty: { width: COVER, height: COVER, borderRadius: 6 },
  titles: { flex: 1, minWidth: 0 },
  title: { fontSize: 13, fontWeight: '700' },
  artist: { fontSize: 12, marginTop: 1 },
  center: { width: 380, maxWidth: '40%', minWidth: 220 },
  transport: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
  },
  play: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playNudge: { marginLeft: 2 },
  one: { position: 'absolute', right: -2, top: -2, fontSize: 9, fontWeight: '900' },
  right: {
    flex: 1,
    minWidth: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
  },
  speed: { minWidth: 32, alignItems: 'center', paddingHorizontal: 2 },
  speedText: { fontSize: 13, fontWeight: '700' },
  volume: { width: 120, maxWidth: 130, flexShrink: 1 },
  quality: {
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: radii.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    marginLeft: spacing.xs,
  },
  qualityText: { fontSize: 11, fontWeight: '700' },
});
