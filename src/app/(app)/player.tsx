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
import { Glyph, type GlyphName } from '@/components/Glyph';
import { IconButton } from '@/components/IconButton';
import { PlaybackToneControls } from '@/components/PlaybackTone';
import { LyricsCard } from '@/components/LyricsCard';
import { SeekBar } from '@/components/SeekBar';
import { SpectrumBars } from '@/components/SpectrumBars';
import { useTrackActions } from '@/components/useTrackActions';
import { radii, spacing } from '@/constants/theme';
import { useCastMirror, useTransportRepeat, useTransportShuffle } from '@/hooks/use-cast-mirror';
import { canRepeat, canShuffle } from '@/playback/cast-state';
import { SheetBackdrop, SheetGrabber, SheetSurface, useSwipeDownClose } from '@/hooks/use-swipe-down-close';
import { useT, type MessageKey, type Translate } from '@/i18n';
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

const QUALITY_LABEL: Record<string, MessageKey> = {
  original: 'player.quality.original',
  high: 'player.quality.high',
  normal: 'player.quality.normal',
  low: 'player.quality.low',
};

function playingFrom(
  contextId: string | null,
  current: BaseItem,
  t: Translate
): { kicker: string; label: string; spoken: string; href?: Href } {
  const from = (label: string, href: Href) => ({
    kicker: t('player.playingFrom'),
    label,
    spoken: t('player.playingFromSource', { source: label }),
    href,
  });
  const now = (label: string, href?: Href) => ({
    kicker: t('player.nowPlaying'),
    label,
    spoken: t('player.nowPlayingSource', { source: label }),
    href,
  });
  if (contextId === 'likes') return from(t('common.likedSongs'), '/(app)/(tabs)/likes');
  if (contextId === 'downloads') return from(t('common.downloads'), '/downloads');
  if (contextId === 'library') return from(t('common.library'), '/(app)/(tabs)/library');
  if (contextId === 'recommended') return from(t('player.recommended'), '/(app)/(tabs)');
  if (contextId === 'search') return from(t('common.search'), '/(app)/(tabs)/search');
  if (contextId?.startsWith('radio:')) {
    const id = contextId.slice(6);
    return from(t('player.radio'), { pathname: '/radio/[id]', params: { id } });
  }
  if (contextId?.startsWith('mix:')) {
    const id = contextId.slice(4);
    return from(t('player.mix'), { pathname: '/artist/[id]', params: { id } });
  }
  if (contextId && current.albumId && contextId === current.albumId) {
    return from(current.album ?? t('common.album'), { pathname: '/album/[id]', params: { id: current.albumId } });
  }
  if (contextId && contextId !== current.id) {
    const artistMatch =
      current.artistItems?.some((entry) => entry.id === contextId) ||
      current.albumArtists?.some((entry) => entry.id === contextId);
    if (artistMatch) {
      return from(current.albumArtist ?? current.artists?.[0] ?? t('common.artist'), {
        pathname: '/artist/[id]',
        params: { id: contextId },
      });
    }
    return from(t('common.playlist'), { pathname: '/playlist/[id]', params: { id: contextId } });
  }
  if (current.albumId) {
    return now(current.album ?? t('common.queue'), { pathname: '/album/[id]', params: { id: current.albumId } });
  }
  return now(t('common.queue'));
}

function bumpSkip() {
  if (Platform.OS === 'web') return;
  void Haptics.selectionAsync();
}

export default function PlayerScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const c = useColors();
  const t = useT();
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
  const repeat = useTransportRepeat();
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
  const castRepeat = useCast((s) => canRepeat(s.remote));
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
      else useToast.getState().show(t('player.artistUnavailable'));
    });
  };
  const source = current ? playingFrom(contextId, current, t) : null;
  const device = resolveDeviceName();
  const castUnreachable = useCast((s) => s.unreachable);
  const outputLabel = castTarget
    ? castUnreachable
      ? t('player.cantReach', { device: castTarget.label })
      : t('player.playingOn', { device: castTarget.label })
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
      return [{ key: 'loading', label: t('player.findingDevices'), disabled: true, onPress: () => undefined }];
    }
    const rows: SheetAction[] = [
      {
        key: 'here',
        label: castTarget ? t('player.takeBack') : t('common.thisDevice'),
        onPress: () => {
          if (castTarget) void returnToThisDevice();
        },
      },
    ];
    if (deviceTargets.length === 0) {
      rows.push({ key: 'empty', label: t('player.noDevices'), disabled: true, onPress: () => undefined });
    }
    for (const target of deviceTargets) {
      const name = sessionDeviceLabel(target);
      const track = target.nowPlayingItem?.name;
      const row = track ? `${name} · ${track}` : name;
      rows.push({
        key: target.id ?? name,
        label: castTarget?.id === target.id ? t('player.devicePlaying', { device: row }) : row,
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
  }, [deviceTargets, castTarget, t]);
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
              <IconButton name="chevron-down" accessibilityLabel={t('common.close')} onPress={dismiss} />
              <View style={{ width: 24 }} />
            </View>
          </View>
        </GestureDetector>
        <Text style={[styles.emptyTitle, { color: c.text }]}>{t('player.nothingPlaying')}</Text>
        <Text style={[styles.emptySub, { color: c.textSub }]}>{t('player.nothingPlayingHint')}</Text>
        <Pressable
          onPress={dismiss}
          style={[styles.emptyBtn, { backgroundColor: c.accent }]}
          accessibilityRole="button"
          accessibilityLabel={t('common.back')}>
          <Text style={[styles.emptyBtnText, { color: c.onAccent }]}>{t('common.back')}</Text>
        </Pressable>
      </SheetSurface>
      </View>
    );
  }

  const prevItem = prevIndex != null ? queue[prevIndex] : null;
  const nextItem = nextIndex != null ? queue[nextIndex] : null;
  const repeatLabel = t(
    repeat === 'one' ? 'common.repeatOne' : repeat === 'all' ? 'player.repeatAll' : 'player.repeatOff'
  );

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
            <IconButton name="chevron-down" accessibilityLabel={t('common.close')} onPress={dismiss} />
            <Pressable
              disabled={!source?.href}
              onPress={() => source?.href && router.push(source.href)}
              style={styles.nowWrap}
              accessibilityRole={source?.href ? 'button' : undefined}
              accessibilityLabel={source ? source.spoken : t('player.nowPlaying')}>
              <Text style={[styles.kicker, { color: c.textMuted }]} numberOfLines={1}>
                {source?.kicker}
              </Text>
              <Text style={[styles.now, { color: c.text }]} numberOfLines={1}>
                {source && queue.length > 1 && index >= 0
                  ? t('player.sourcePosition', { source: source.label, position: index + 1, total: queue.length })
                  : source?.label}
              </Text>
            </Pressable>
            <IconButton
              name="ellipsis-horizontal"
              accessibilityLabel={t('common.moreOptions')}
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
              accessibilityLabel={t('player.albumArt')}
              accessibilityActions={[
                ...(canPrev ? [{ name: 'decrement' as const, label: t('player.previousSong') }] : []),
                ...(canNext ? [{ name: 'increment' as const, label: t('player.nextSong') }] : []),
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
                  accessibilityLabel={t('player.openArtist', { artist: artistLine(current) })}>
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
              accessibilityLabel={liked ? t('common.unlike') : t('common.like')}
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
            {cast ? t('player.connecting', { device: cast.target.label }) : t('common.loading')}
          </Text>
        ) : null}
        {cast?.idle || cast?.unreachable ? (
          <Text style={[styles.status, { color: cast.unreachable ? c.danger : c.textSub }]}>
            {t(cast.unreachable ? 'errors.lostDevice' : 'player.nothingOn', { device: cast.target.label })}
          </Text>
        ) : null}
        {cast?.unreachable ? (
          <View style={styles.lostRow}>
            {[
              { label: t('common.retry'), onPress: () => void castControl.retry() },
              { label: t('common.thisDevice'), onPress: () => void returnToThisDevice() },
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
            accessibilityLabel={shuffle ? t('player.shuffleOn') : t('player.shuffleOff')}
            onPress={() => void toggleShuffle()}
          />
        </View>
        <View style={styles.slot}>
          <IconButton
            name="play-skip-back"
            size={34}
            disabled={locked}
            color={locked ? c.textMuted : c.text}
            accessibilityLabel={t('common.previous')}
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
            accessibilityLabel={t(preparing ? 'common.cancel' : playing ? 'common.pause' : 'common.play')}>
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
            accessibilityLabel={t('common.next')}
            onPress={goNextTrack}
          />
        </View>
        <View style={styles.slot}>
          <GlyphButton
            name="playlist-music"
            size={24}
            color={c.text}
            accessibilityLabel={t('common.queue')}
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
            accessibilityLabel={t('player.speed', { speed: playbackSpeed })}
            style={[styles.speed, cast ? styles.unavailable : null]}>
            <Text style={[styles.speedText, { color: cast || playbackSpeed === 1 ? c.textSub : c.accent }]}>{playbackSpeed}×</Text>
          </Pressable>
          <GlyphButton
            name={repeat === 'one' ? 'repeat-once' : 'repeat'}
            color={repeat === 'off' ? c.textSub : c.accent}
            disabled={Boolean(cast) && !castRepeat}
            accessibilityLabel={repeatLabel}
            onPress={cycleRepeat}
          />
          <GlyphButton
            name="microphone-variant"
            color={lyricsOpen ? c.accent : c.textSub}
            accessibilityLabel={lyricsOpen ? t('player.hideLyrics') : t('player.showLyrics')}
            onPress={() => setLyricsOpen((open) => !open)}
          />
          {remoteControlEnabled ? (
            <GlyphButton
              name="monitor-speaker"
              color={c.textSub}
              accessibilityLabel={t('common.connectDevice')}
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
        accessibilityLabel={castTarget ? outputLabel : t('player.playingOn', { device })}>
        <SpectrumBars playing={playing && !preparing && !error} color={playing ? c.accent : c.textMuted} height={14} />
        <Text style={[styles.deviceName, { color: castTarget ? c.accent : c.text }]} numberOfLines={1}>
          {outputLabel}
          <Text style={[styles.deviceSub, { color: c.textMuted }]}>
            {`  ·  ${QUALITY_LABEL[quality] ? t(QUALITY_LABEL[quality]) : quality}`}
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
        title={t('player.playOn')}
        actions={deviceActions}
        onClose={() => setDevicesOpen(false)}
      />
    </SheetSurface>
    </View>
  );
}

/** IconButton for the glyphs that are not in Ionicons. */
function GlyphButton({
  name,
  size = 22,
  color,
  disabled,
  accessibilityLabel,
  onPress,
}: {
  name: GlyphName;
  size?: number;
  color: string;
  disabled?: boolean;
  accessibilityLabel: string;
  onPress: () => void;
}) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={() => {
        void Haptics.selectionAsync().catch(() => undefined);
        onPress();
      }}
      hitSlop={10}
      style={({ pressed }) => ({ opacity: disabled ? 0.35 : pressed ? 0.55 : 1 })}>
      <Glyph name={name} size={size} color={disabled ? c.textMuted : color} />
    </Pressable>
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
  nowWrap: { flex: 1, minWidth: 0, alignItems: 'center', paddingHorizontal: 8 },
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
  lostRow: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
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
  emptyTitle: { fontSize: 22, fontWeight: '800', textAlign: 'center', marginTop: 64, paddingHorizontal: spacing.lg },
  emptySub: { fontSize: 15, textAlign: 'center', marginTop: 8, paddingHorizontal: spacing.lg },
  emptyBtn: {
    alignSelf: 'center',
    marginTop: 24,
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 999,
  },
  emptyBtnText: { fontWeight: '800' },
});
