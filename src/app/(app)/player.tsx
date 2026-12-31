import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter, type Href } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { createApi } from '@/api/jellyfin';
import { findArtistByName } from '@/api/library';
import type { BaseItem, SessionInfo } from '@/api/types';
import { useFavoriteMutation } from '@/api/hooks';
import { ActionSheet, type SheetAction } from '@/components/ActionSheet';
import { CastVolume } from '@/components/CastVolume';
import { CoverArt } from '@/components/CoverArt';
import { IconButton } from '@/components/IconButton';
import { PlaybackToneControls } from '@/components/PlaybackTone';
import { LyricsCard } from '@/components/LyricsCard';
import { SeekBar } from '@/components/SeekBar';
import { SpectrumBars } from '@/components/SpectrumBars';
import { useTrackActions } from '@/components/useTrackActions';
import { radii, spacing } from '@/constants/theme';
import { useCastMirror, useTransportShuffle } from '@/hooks/use-cast-mirror';
import { canShuffle } from '@/playback/cast-state';
import { SheetBackdrop, SheetGrabber, SheetSurface, useSwipeDownClose } from '@/hooks/use-swipe-down-close';
import { resolveDeviceName } from '@/lib/device';
import { artistLine, primaryArtistName } from '@/lib/format';
import { isTransportBusy } from '@/lib/transport-busy';
import { colorFromId } from '@/lib/hash-color';
import { closeOverlay } from '@/lib/navigation';
import { neighborIndex } from '@/lib/queue';
import { sessionDeviceLabel } from '@/playback/device-target';
import { getSession } from '@/store/auth';
import { useCast } from '@/store/cast';
import { castControl, returnToThisDevice } from '@/playback/cast';
import { usePlayer } from '@/store/player';
import { useSettings } from '@/store/settings';
import { useToast } from '@/store/toast';
import { useColors } from '@/theme/useColors';

const QUALITY_LABEL: Record<string, string> = {
  original: 'Original',
  high: 'High',
  normal: 'Normal',
  low: 'Low',
};

function playingFrom(
  contextId: string | null,
  current: BaseItem
): { kicker: string; label: string; href?: Href } {
  if (contextId === 'likes') {
    return { kicker: 'Playing from', label: 'Liked Songs', href: '/(app)/(tabs)/likes' };
  }
  if (contextId === 'downloads') {
    return { kicker: 'Playing from', label: 'Downloads', href: '/downloads' };
  }
  if (contextId === 'library') {
    return { kicker: 'Playing from', label: 'Your Library', href: '/(app)/(tabs)/library' };
  }
  if (contextId === 'recommended') {
    return { kicker: 'Playing from', label: 'Recommended for you', href: '/(app)/(tabs)' };
  }
  if (contextId === 'search') {
    return { kicker: 'Playing from', label: 'Search', href: '/(app)/(tabs)/search' };
  }
  if (contextId?.startsWith('radio:')) {
    const id = contextId.slice(6);
    return {
      kicker: 'Playing from',
      label: 'Radio',
      href: { pathname: '/radio/[id]', params: { id } },
    };
  }
  if (contextId?.startsWith('mix:')) {
    const id = contextId.slice(4);
    return {
      kicker: 'Playing from',
      label: 'Mix',
      href: { pathname: '/artist/[id]', params: { id } },
    };
  }
  if (contextId && current.albumId && contextId === current.albumId) {
    return {
      kicker: 'Playing from',
      label: current.album ?? 'Album',
      href: { pathname: '/album/[id]', params: { id: current.albumId } },
    };
  }
  if (contextId && contextId !== current.id) {
    const artistMatch =
      current.artistItems?.some((entry) => entry.id === contextId) ||
      current.albumArtists?.some((entry) => entry.id === contextId);
    if (artistMatch) {
      return {
        kicker: 'Playing from',
        label: current.albumArtist ?? current.artists?.[0] ?? 'Artist',
        href: { pathname: '/artist/[id]', params: { id: contextId } },
      };
    }
    return {
      kicker: 'Playing from',
      label: 'Playlist',
      href: { pathname: '/playlist/[id]', params: { id: contextId } },
    };
  }
  if (current.albumId) {
    return {
      kicker: 'Now playing',
      label: current.album ?? 'Queue',
      href: { pathname: '/album/[id]', params: { id: current.albumId } },
    };
  }
  return { kicker: 'Now playing', label: 'Queue' };
}

const HERE = Platform.OS === 'web' ? 'This device' : 'This phone';

function bumpSkip() {
  if (Platform.OS === 'web') return;
  void Haptics.selectionAsync();
}

export default function PlayerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const c = useColors();
  const cast = useCastMirror();
  const localCurrent = usePlayer((s) => s.current);
  const queue = usePlayer((s) => s.queue);
  const localIndex = usePlayer((s) => s.index);
  const contextId = usePlayer((s) => s.contextId);
  const localPlaying = usePlayer((s) => s.playing);
  const buffering = usePlayer((s) => s.buffering);
  const localPreparing = usePlayer((s) => s.preparing);
  const localExtending = usePlayer((s) => s.extending);
  const localPosition = usePlayer((s) => s.position);
  const localDuration = usePlayer((s) => s.duration);
  const localBuffered = usePlayer((s) => s.buffered);
  const bufferedStart = usePlayer((s) => s.bufferedStart);
  const shuffle = useTransportShuffle();
  const repeat = usePlayer((s) => s.repeat);
  const playbackSpeed = usePlayer((s) => s.playbackSpeed);
  const cyclePlaybackSpeed = usePlayer((s) => s.cyclePlaybackSpeed);
  const localError = usePlayer((s) => s.error);
  const localToggle = usePlayer((s) => s.togglePlay);
  const localPrevious = usePlayer((s) => s.previous);
  const localSeek = usePlayer((s) => s.seek);
  const skipTo = usePlayer((s) => s.skipTo);
  const next = usePlayer((s) => s.next);
  const continueWithSr = usePlayer((s) => s.continueWithSr);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);
  const cycleRepeat = usePlayer((s) => s.cycleRepeat);
  const quality = useSettings((s) => s.quality);
  const remoteControlEnabled = useSettings((s) => s.remoteControlEnabled);
  const favorite = useFavoriteMutation();
  const actions = useTrackActions();
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [devicesOpen, setDevicesOpen] = useState(false);
  const castTarget = useCast((s) => s.target);
  const castShuffle = useCast((s) => canShuffle(s.remote));
  const [deviceTargets, setDeviceTargets] = useState<SessionInfo[] | null>(null);
  const sendingDevice = useRef(false);

  // While another device plays, this screen shows that device and sends it the commands.
  const current = cast ? cast.item : localCurrent;
  const index = cast ? cast.index : localIndex;
  const playing = cast ? cast.playing : localPlaying;
  const preparing = cast ? cast.pending : localPreparing;
  const extending = cast ? false : localExtending;
  const error = cast ? null : localError;
  const position = cast ? cast.position : localPosition;
  const duration = cast ? cast.duration : localDuration;
  const buffered = cast ? 0 : localBuffered;
  const locked = Boolean(cast && (cast.pending || cast.idle));
  const togglePlay = cast ? castControl.togglePlay : localToggle;
  const previous = cast ? castControl.previous : localPrevious;
  const seek = cast ? castControl.seek : localSeek;

  const wrap = repeat === 'all';
  const prevIndex = current && index >= 0 ? neighborIndex(index, queue.length, -1, wrap) : null;
  const nextIndex = current && index >= 0 ? neighborIndex(index, queue.length, 1, wrap) : null;
  // The other device owns its queue, so previous and next are always offered there.
  const canPrev = cast ? !locked : prevIndex != null;
  const canNext = cast ? !locked : repeat === 'one' || nextIndex != null || Boolean(continueWithSr);
  const liked = Boolean(current?.userData?.isFavorite);
  const artistId = current?.artistItems?.[0]?.id ?? current?.albumArtists?.[0]?.id;
  const artistName = current ? primaryArtistName(current) : '';
  const openArtist = () => {
    if (!current) return;
    if (artistId) {
      router.push({ pathname: '/artist/[id]', params: { id: artistId } });
      return;
    }
    if (!artistName) return;
    const session = getSession();
    if (!session) return;
    void findArtistByName(createApi(session), artistName).then((id) => {
      if (id) router.push({ pathname: '/artist/[id]', params: { id } });
      else useToast.getState().show('Could not open this artist.');
    });
  };
  const source = current ? playingFrom(contextId, current) : null;
  const device = resolveDeviceName();
  const castUnreachable = useCast((s) => s.unreachable);
  const outputLabel = castTarget
    ? castUnreachable
      ? `Can't reach ${castTarget.label}`
      : `Playing on ${castTarget.label}`
    : device;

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
        label: castTarget ? `${HERE} · take playback back` : HERE,
        onPress: () => {
          if (castTarget) void returnToThisDevice();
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
        label: (track ? `${name} · ${track}` : name) + (castTarget?.id === target.id ? ' · playing' : ''),
        onPress: () => {
          if (sendingDevice.current) return;
          sendingDevice.current = true;
          const done = () => {
            sendingDevice.current = false;
          };
          usePlayer.getState().playOnDevice(target).then(done, done);
        },
      });
    }
    return rows;
  }, [deviceTargets, castTarget]);
  const artSize = Math.round(Math.min(width - 64, Math.max(196, height * 0.34), 328));
  const wash = current ? colorFromId(current.id) : c.bg;

  const pageW = useSharedValue(artSize);
  const dragX = useSharedValue(0);
  const canPrevSv = useSharedValue(0);
  const canNextSv = useSharedValue(0);

  useEffect(() => {
    canPrevSv.value = canPrev ? 1 : 0;
    canNextSv.value = canNext ? 1 : 0;
  }, [canNext, canNextSv, canPrev, canPrevSv]);

  useEffect(() => {
    dragX.value = 0;
    pageW.value = artSize;
  }, [artSize, current?.id, dragX, pageW]);

  useEffect(() => {
    setLyricsOpen(false);
  }, [current?.id]);

  const close = () => {
    dragX.value = 0;
    closeOverlay(router);
  };
  const { gesture: dismissPan, style: sheetStyle, backdropStyle, dismiss } = useSwipeDownClose(close, {
    animateIn: true,
    interceptBack: true,
  });
  const goPrevTrack = () => {
    if (cast) {
      bumpSkip();
      void castControl.previous();
      return;
    }
    if (prevIndex == null) return;
    bumpSkip();
    void skipTo(prevIndex);
  };
  const goNextTrack = () => {
    bumpSkip();
    if (cast) {
      void castControl.next();
      return;
    }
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

  const skipPan = Gesture.Pan()
    .activeOffsetX([-18, 18])
    .failOffsetY([-16, 16])
    .onUpdate((e) => {
      const w = Math.max(1, pageW.value);
      let x = e.translationX;
      if (x > 0 && !canPrevSv.value) x *= 0.22;
      if (x < 0 && !canNextSv.value) x *= 0.22;
      dragX.value = Math.max(-w * 0.92, Math.min(w * 0.92, x));
    })
    .onEnd((e) => {
      const w = Math.max(1, pageW.value);
      const threshold = Math.min(80, w * 0.24);
      if ((e.translationX < -threshold || e.velocityX < -650) && canNextSv.value) {
        dragX.value = withTiming(-w, { duration: 160 }, (done) => {
          if (!done) return;
          runOnJS(goNextTrack)();
          dragX.value = 0;
        });
        return;
      }
      if ((e.translationX > threshold || e.velocityX > 650) && canPrevSv.value) {
        dragX.value = withTiming(w, { duration: 160 }, (done) => {
          if (!done) return;
          runOnJS(goPrevTrack)();
          dragX.value = 0;
        });
        return;
      }
      dragX.value = withSpring(0, { damping: 22, stiffness: 260 });
    });

  const sliderStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: -pageW.value + dragX.value }],
  }));

  if (!current) {
    return (
      <View style={styles.overlay}>
      <SheetBackdrop style={backdropStyle} />
      <SheetSurface wash={c.bg} style={[styles.screen, sheetStyle, { paddingTop: insets.top + 12 }]}>
        <GestureDetector gesture={dismissPan}>
          <View>
            <SheetGrabber color={c.textMuted} />
            <View style={styles.topBar}>
              <IconButton name="chevron-down" accessibilityLabel="Close" onPress={dismiss} />
              <View style={{ width: 24 }} />
            </View>
          </View>
        </GestureDetector>
        <Text style={[styles.emptyTitle, { color: c.text }]}>Nothing is playing</Text>
        <Text style={[styles.emptySub, { color: c.textSub }]}>Play a song from your library.</Text>
        <Pressable
          onPress={dismiss}
          style={[styles.emptyBtn, { backgroundColor: c.accent }]}
          accessibilityRole="button"
          accessibilityLabel="Close">
          <Text style={[styles.emptyBtnText, { color: c.onAccent }]}>Back</Text>
        </Pressable>
      </SheetSurface>
      </View>
    );
  }

  const prevItem = prevIndex != null ? queue[prevIndex] : null;
  const nextItem = nextIndex != null ? queue[nextIndex] : null;
  const repeatLabel = repeat === 'one' ? 'Repeat one' : repeat === 'all' ? 'Repeat all' : 'Repeat off';

  return (
    <View style={styles.overlay}>
    <SheetBackdrop style={backdropStyle} />
    <SheetSurface
      wash={c.bg}
      style={[styles.screen, sheetStyle, { paddingTop: insets.top + 2, paddingBottom: insets.bottom + 10 }]}>
      <LinearGradient colors={[wash, c.bg]} style={styles.wash} pointerEvents="none" />
      <GestureDetector gesture={dismissPan}>
        <View style={styles.stage}>
          <SheetGrabber color={c.textMuted} />
          <View style={styles.topBar}>
            <IconButton name="chevron-down" accessibilityLabel="Close" onPress={dismiss} />
            <Pressable
              disabled={!source?.href}
              onPress={() => source?.href && router.push(source.href)}
              style={styles.nowWrap}
              accessibilityRole={source?.href ? 'button' : undefined}
              accessibilityLabel={source ? `${source.kicker} ${source.label}` : 'Now playing'}>
              <Text style={[styles.kicker, { color: c.textMuted }]}>{source?.kicker}</Text>
              <Text style={[styles.now, { color: c.text }]} numberOfLines={1}>
                {source?.label}
                {queue.length > 1 && index >= 0 ? ` · ${index + 1} of ${queue.length}` : ''}
              </Text>
            </Pressable>
            <IconButton
              name="ellipsis-horizontal"
              accessibilityLabel="More"
              onPress={() => actions.open(current)}
            />
          </View>

          <View style={styles.stageBody}>
          <GestureDetector gesture={skipPan}>
            <View
              style={[
                styles.artLift,
                styles.artFrame,
                { width: artSize, height: artSize },
                Platform.OS === 'web' ? webPan : null,
              ]}
              onLayout={(e) => {
                pageW.value = Math.max(1, e.nativeEvent.layout.width);
              }}
              accessibilityRole="adjustable"
              accessibilityLabel="Album art. Swipe for previous or next track"
              accessibilityActions={[
                ...(canPrev ? [{ name: 'decrement' as const, label: 'Previous track' }] : []),
                ...(canNext ? [{ name: 'increment' as const, label: 'Next track' }] : []),
              ]}
              onAccessibilityAction={(event) => {
                if (event.nativeEvent.actionName === 'decrement') goPrevTrack();
                if (event.nativeEvent.actionName === 'increment') goNextTrack();
              }}>
              <Animated.View style={[styles.artSlider, sliderStyle]}>
                <ArtSlide item={prevItem} size={artSize} dimmed />
                <ArtSlide item={current} size={artSize} />
                <ArtSlide item={nextItem} size={artSize} dimmed />
              </Animated.View>
            </View>
          </GestureDetector>

          <View style={styles.meta}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.title, { color: c.text }]} numberOfLines={2}>
                {current.name}
              </Text>
              {artistId || artistName ? (
                <Pressable
                  onPress={openArtist}
                  accessibilityRole="button"
                  accessibilityLabel={`Open artist ${artistLine(current)}`}>
                  <Text style={[styles.artist, { color: c.textSub }]} numberOfLines={1}>
                    {artistLine(current)}
                  </Text>
                </Pressable>
              ) : (
                <Text style={[styles.artist, { color: c.textSub }]} numberOfLines={1}>
                  {artistLine(current)}
                </Text>
              )}
            </View>
            <IconButton
              name={liked ? 'heart' : 'heart-outline'}
              color={liked ? c.accent : c.text}
              size={26}
              accessibilityLabel={liked ? 'Unlike' : 'Like'}
              onPress={() => favorite.mutate({ item: current, favorite: !liked })}
            />
          </View>
          </View>
        </View>
      </GestureDetector>

      <View style={{ paddingHorizontal: spacing.xl }}>
        <SeekBar
          position={position}
          duration={duration}
          playing={playing && !preparing}
          buffered={buffered}
          bufferedStart={bufferedStart}
          onSeek={(s) => void seek(s)}
        />
        {error ? <Text style={[styles.status, { color: c.danger }]}>{error}</Text> : null}
        {preparing && !error ? (
          <Text style={[styles.status, { color: c.textSub }]}>
            {cast ? `Connecting to ${cast.target.label}…` : 'Loading…'}
          </Text>
        ) : null}
        {cast?.idle || cast?.unreachable ? (
          <Text style={[styles.status, { color: cast.unreachable ? c.danger : c.textSub }]}>
            {cast.unreachable ? `Lost connection to ${cast.target.label}` : `Nothing playing on ${cast.target.label}`}
          </Text>
        ) : null}
        {cast?.unreachable ? (
          <View style={styles.lostRow}>
            {[
              { label: 'Retry', onPress: () => void castControl.retry() },
              { label: HERE, onPress: () => void returnToThisDevice() },
            ].map((action) => (
              <Pressable
                key={action.label}
                onPress={action.onPress}
                hitSlop={6}
                style={[styles.lostBtn, { borderColor: c.hairline }]}
                accessibilityRole="button"
                accessibilityLabel={action.label}>
                <Text style={[styles.lostBtnText, { color: c.text }]}>{action.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>

      <View style={styles.controls}>
        <View style={styles.slot}>
          <IconButton
            name="shuffle"
            color={shuffle ? c.accent : c.textSub}
            disabled={Boolean(cast) && !castShuffle}
            accessibilityLabel={shuffle ? 'Shuffle on' : 'Shuffle off'}
            onPress={() => void toggleShuffle()}
          />
        </View>
        <View style={styles.slot}>
          <IconButton
            name="play-skip-back"
            size={34}
            disabled={locked}
            color={locked ? c.textMuted : c.text}
            accessibilityLabel="Previous"
            onPress={() => void previous()}
          />
        </View>
        <View style={styles.slot}>
          <Pressable
            onPress={() => void togglePlay()}
            disabled={locked}
            style={({ pressed }) => [
              styles.bigPlay,
              styles.playLift,
              { backgroundColor: c.text, opacity: cast?.idle ? 0.6 : 1, transform: [{ scale: pressed ? 0.96 : 1 }] },
            ]}
            accessibilityRole="button"
            accessibilityLabel={preparing ? 'Cancel' : playing ? 'Pause' : 'Play'}>
            {isTransportBusy({ preparing, buffering, playing, extending }) ? (
              <ActivityIndicator color={c.bg} />
            ) : (
              <Ionicons
                name={playing ? 'pause' : 'play'}
                size={32}
                color={c.bg}
                style={playing ? undefined : styles.playNudge}
              />
            )}
          </Pressable>
        </View>
        <View style={styles.slot}>
          <IconButton
            name="play-skip-forward"
            size={34}
            color={canNext ? c.text : c.textMuted}
            disabled={!canNext}
            accessibilityLabel="Next"
            onPress={goNextTrack}
          />
        </View>
        <View style={styles.slot}>
          <IconButton
            name="list"
            color={c.text}
            accessibilityLabel="Queue"
            onPress={() => router.push('/queue')}
          />
        </View>
      </View>

      <View style={styles.secondary}>
        <View style={styles.tools}>
          <Pressable
            onPress={() => cyclePlaybackSpeed()}
            disabled={Boolean(cast)}
            accessibilityRole="button"
            accessibilityLabel={`Playback speed ${playbackSpeed}×`}
            style={[styles.speed, cast ? styles.unavailable : null]}>
            <Text style={[styles.speedText, { color: playbackSpeed === 1 ? c.textSub : c.accent }]}>{playbackSpeed}×</Text>
          </Pressable>
          <View>
            <IconButton
              name="repeat"
              size={22}
              color={repeat === 'off' ? c.textSub : c.accent}
              disabled={Boolean(cast)}
              accessibilityLabel={repeatLabel}
              onPress={cycleRepeat}
            />
            {repeat === 'one' ? <Text style={[styles.one, { color: c.accent }]}>1</Text> : null}
          </View>
          <IconButton
            name="chatbubble-ellipses-outline"
            size={22}
            color={lyricsOpen ? c.accent : c.textSub}
            accessibilityLabel={lyricsOpen ? 'Hide lyrics' : 'Show lyrics'}
            onPress={() => setLyricsOpen((open) => !open)}
          />
          {remoteControlEnabled ? (
            <IconButton
              name="tv-outline"
              size={22}
              color={c.textSub}
              accessibilityLabel="Play on another device"
              onPress={() => setDevicesOpen(true)}
            />
          ) : null}
        </View>
        <View style={styles.toneGap} />
        {cast ? <CastVolume volume={cast.volume} muted={cast.muted} /> : <PlaybackToneControls />}
      </View>

      <Pressable
        onPress={() => (castTarget && remoteControlEnabled ? setDevicesOpen(true) : router.push('/settings'))}
        style={[styles.deviceChip, { backgroundColor: c.elevate }]}
        accessibilityRole="button"
        accessibilityLabel={castTarget ? outputLabel : `Playing on ${device}`}>
        <SpectrumBars playing={playing && !preparing && !error} color={playing ? c.accent : c.textMuted} height={14} />
        <Text style={[styles.deviceName, { color: castTarget ? c.accent : c.text }]} numberOfLines={1}>
          {outputLabel}
          <Text style={[styles.deviceSub, { color: c.textMuted }]}>
            {`  ·  ${QUALITY_LABEL[quality] ?? quality}`}
          </Text>
        </Text>
      </Pressable>

      <LyricsCard
        open={lyricsOpen}
        onClose={() => setLyricsOpen(false)}
        remote={cast ? { item: current, position } : undefined}
      />

      <ActionSheet
        visible={actions.visible}
        title={actions.target?.name}
        subtitle={artistLine(actions.target ?? current)}
        actions={actions.actions}
        onClose={actions.close}
      />
      <ActionSheet
        visible={remoteControlEnabled && devicesOpen}
        title="Play on"
        actions={deviceActions}
        onClose={() => setDevicesOpen(false)}
      />
    </SheetSurface>
    </View>
  );
}

function ArtSlide({
  item,
  size,
  dimmed = false,
}: {
  item: BaseItem | null | undefined;
  size: number;
  dimmed?: boolean;
}) {
  return (
    <View style={[styles.artSlide, { width: size, height: size }, dimmed && { opacity: 0.4 }]}>
      {item ? <CoverArt item={item} size={size} /> : null}
    </View>
  );
}

const webPan = { touchAction: 'none' } as Record<string, string>;

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'transparent' },
  screen: { flex: 1 },
  wash: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: '46%',
    opacity: 0.55,
  },
  stage: { flex: 1, minHeight: 0 },
  stageBody: { flex: 1, justifyContent: 'flex-end', minHeight: 0 },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
  },
  nowWrap: { flex: 1, alignItems: 'center', paddingHorizontal: 8 },
  kicker: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.8,
    textTransform: 'uppercase',
  },
  now: { fontWeight: '700', fontSize: 13, textAlign: 'center' },
  artLift: {
    ...Platform.select({
      web: { boxShadow: '0 16px 40px rgba(0,0,0,0.35)' },
      default: {
        shadowColor: '#000',
        shadowOpacity: 0.32,
        shadowRadius: 18,
        shadowOffset: { width: 0, height: 10 },
        elevation: 12,
      },
    }),
  },
  artFrame: {
    alignSelf: 'center',
    marginTop: 18,
    marginBottom: 22,
    overflow: 'hidden',
    borderRadius: radii.lg,
  },
  artSlider: { flexDirection: 'row', width: '300%', height: '100%' },
  artSlide: { alignItems: 'center', justifyContent: 'center' },
  meta: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    marginBottom: 10,
    gap: 12,
  },
  title: { fontSize: 24, fontWeight: '800', letterSpacing: -0.4 },
  artist: { fontSize: 15, marginTop: 4 },
  status: { fontSize: 12, marginTop: 4 },
  lostRow: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.sm },
  lostBtn: { borderWidth: 1, borderRadius: 999, paddingHorizontal: spacing.lg, paddingVertical: 6 },
  lostBtnText: { fontSize: 13, fontWeight: '600' },
  controls: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    marginTop: 10,
  },
  slot: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  bigPlay: {
    width: 68,
    height: 68,
    borderRadius: 34,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playLift: {
    ...Platform.select({
      web: { boxShadow: '0 8px 20px rgba(0,0,0,0.28)' },
      default: {
        shadowColor: '#000',
        shadowOpacity: 0.28,
        shadowRadius: 10,
        shadowOffset: { width: 0, height: 4 },
        elevation: 8,
      },
    }),
  },
  playNudge: { marginLeft: 3 },
  one: { position: 'absolute', right: -2, top: -4, fontSize: 10, fontWeight: '900' },
  secondary: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.lg,
    marginTop: 8,
  },
  tools: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 0,
    gap: 16,
  },
  toneGap: { flexGrow: 1, flexShrink: 0, minWidth: 28 },
  deviceChip: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 14,
    maxWidth: '88%',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 999,
  },
  deviceName: { fontSize: 13, fontWeight: '700', flexShrink: 1 },
  unavailable: { opacity: 0.35 },
  deviceSub: { fontSize: 12, fontWeight: '600' },
  speed: { minWidth: 36, height: 32, alignItems: 'center', justifyContent: 'center' },
  speedText: { fontSize: 13, fontWeight: '800' },
  emptyTitle: { fontSize: 22, fontWeight: '800', textAlign: 'center', marginTop: 64 },
  emptySub: { fontSize: 15, textAlign: 'center', marginTop: 8 },
  emptyBtn: {
    alignSelf: 'center',
    marginTop: 24,
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 999,
  },
  emptyBtnText: { fontWeight: '800' },
});
