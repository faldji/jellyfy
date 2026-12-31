import { useCallback, useMemo, useRef, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { IconButton } from '@/components/IconButton';
import { radii, spacing } from '@/constants/theme';
import { useDesktopWeb } from '@/hooks/use-desktop-web';
import { SheetBackdrop, SheetGrabber, SheetSurface, useSwipeDownClose } from '@/hooks/use-swipe-down-close';
import { useT, type MessageKey } from '@/i18n';
import {
  EQ_FREQUENCIES,
  EQ_GAIN_MAX,
  EQ_GAIN_MIN,
  EQ_PRESETS,
  bandsForPreset,
  clampGain,
  formatEqFrequency,
  formatGain,
  playbackEqSupported,
  type EqPresetId,
  type NamedEqPreset,
} from '@/playback/eq';
import { usePlayer } from '@/store/player';
import { useSettings } from '@/store/settings';
import { useColors } from '@/theme/useColors';

const NAMED = Object.keys(EQ_PRESETS) as NamedEqPreset[];
const TRACK = 132;
const PRESET_KEYS: Record<EqPresetId, MessageKey> = {
  flat: 'shared.eq.flat',
  bass: 'shared.eq.bass',
  treble: 'shared.eq.treble',
  vocal: 'shared.eq.vocal',
  rock: 'shared.eq.rock',
  classical: 'shared.eq.classical',
  custom: 'shared.eq.custom',
};

type Props = {
  open: boolean;
  onClose: () => void;
};

function BandFader({
  hz,
  value,
  disabled,
  onChange,
  onCommit,
}: {
  hz: number;
  value: number;
  disabled: boolean;
  onChange: (gain: number) => void;
  onCommit: (gain: number) => void;
}) {
  const c = useColors();
  const t = useT();
  const heightRef = useRef(TRACK);
  const onChangeRef = useRef(onChange);
  const onCommitRef = useRef(onCommit);
  onChangeRef.current = onChange;
  onCommitRef.current = onCommit;

  const emit = useCallback((y: number, commit: boolean) => {
    const height = Math.max(1, heightRef.current);
    const ratio = 1 - Math.min(1, Math.max(0, y / height));
    const gain = clampGain(EQ_GAIN_MIN + ratio * (EQ_GAIN_MAX - EQ_GAIN_MIN));
    onChangeRef.current(gain);
    if (commit) onCommitRef.current(gain);
  }, []);

  const gesture = useMemo(
    () =>
      Gesture.Pan()
        .enabled(!disabled)
        .minDistance(0)
        .activeOffsetY([-3, 3])
        .failOffsetX([-16, 16])
        .hitSlop(6)
        .onBegin((event) => {
          runOnJS(emit)(event.y, false);
        })
        .onUpdate((event) => {
          runOnJS(emit)(event.y, false);
        })
        .onEnd((event) => {
          runOnJS(emit)(event.y, true);
        }),
    [disabled, emit]
  );

  const onLayout = (event: LayoutChangeEvent) => {
    heightRef.current = Math.max(1, event.nativeEvent.layout.height);
  };
  const ratio = (clampGain(value) - EQ_GAIN_MIN) / (EQ_GAIN_MAX - EQ_GAIN_MIN);  const center = TRACK / 2;
  const thumbY = (1 - ratio) * TRACK;
  const fillTop = Math.min(center, thumbY);
  const fillHeight = Math.max(2, Math.abs(thumbY - center));

  const onKeyDown = (event: { key: string; preventDefault: () => void }) => {
    const steps: Record<string, number> = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 3, PageDown: -3 };
    const next =
      event.key === 'Home' ? EQ_GAIN_MAX : event.key === 'End' ? EQ_GAIN_MIN : event.key in steps ? value + steps[event.key] : null;
    if (next === null || disabled) return;
    event.preventDefault();
    onCommitRef.current(clampGain(next));
  };

  return (
    <View style={styles.band}>
      <Text style={[styles.gain, { color: value === 0 ? c.textMuted : c.text }]}>{formatGain(value)}</Text>
      <GestureDetector gesture={gesture}>
        <View
          {...((Platform.OS === 'web' ? { tabIndex: disabled ? -1 : 0, onKeyDown } : null) as object)}
          style={[styles.faderHit, Platform.OS === 'web' ? webNoTouch : null]}
          onLayout={onLayout}
          accessibilityRole="adjustable"
          accessibilityLabel={t('shared.eq.band', { frequency: formatEqFrequency(hz) })}
          accessibilityValue={{ min: EQ_GAIN_MIN, max: EQ_GAIN_MAX, now: clampGain(value) }}
          aria-valuemin={EQ_GAIN_MIN}
          aria-valuemax={EQ_GAIN_MAX}
          aria-valuenow={clampGain(value)}
          aria-valuetext={formatGain(value)}
          accessibilityState={{ disabled }}>
          <View style={[styles.faderTrack, { backgroundColor: c.hairline }]} />
          <View style={[styles.centerLine, { backgroundColor: c.textMuted }]} />
          <View
            style={[
              styles.faderFill,
              { top: fillTop, height: fillHeight, backgroundColor: c.accent },
            ]}
          />
          <View style={[styles.faderThumb, { top: thumbY - 6, backgroundColor: c.accent }]} />
        </View>
      </GestureDetector>
      <Text style={[styles.hz, { color: c.textMuted }]}>{formatEqFrequency(hz)}</Text>
    </View>
  );
}

export function EqSheet({ open, onClose }: Props) {
  const c = useColors();
  const t = useT();
  const insets = useSafeAreaInsets();
  const supported = playbackEqSupported(Platform.OS);
  const enabled = useSettings((state) => state.eqEnabled);
  const preset = useSettings((state) => state.eqPreset);
  const savedBands = useSettings((state) => state.eqBands);
  const [draft, setDraft] = useState<number[] | null>(null);
  const bands = draft ?? savedBands;
  const shownPreset: EqPresetId = draft ? 'custom' : preset;
  const presetLabel = t(PRESET_KEYS[shownPreset]);
  const hearing = supported && (enabled || draft != null);
  const desktop = useDesktopWeb();
  const { gesture, style, backdropStyle, dismiss } = useSwipeDownClose(onClose, {
    active: open && !desktop,
    animateIn: true,
  });

  const apply = useCallback((nextEnabled: boolean, nextBands: number[]) => {
    usePlayer.getState().setEq({ enabled: nextEnabled, bands: nextBands });
  }, []);

  const selectPreset = (id: NamedEqPreset) => {
    if (!supported) return;
    const next = bandsForPreset(id);
    setDraft(null);
    useSettings.getState().setEqPreset(id);
    useSettings.getState().setEqEnabled(true);
    apply(true, next);
  };

  const toggle = () => {
    if (!supported) return;
    const next = !hearing;
    setDraft(null);
    useSettings.getState().setEqEnabled(next);
    apply(next, bands);
  };

  const changeBand = (index: number, gain: number, commit: boolean) => {
    if (!supported) return;
    const next = bands.map((value, band) => (band === index ? gain : value));
    setDraft(next);
    apply(true, next);
    if (!commit) return;
    const settings = useSettings.getState();
    if (!settings.eqEnabled) settings.setEqEnabled(true);
    settings.setEqBands(next);
    setDraft(null);
  };

  const presetChips = (
    <>
      {NAMED.map((id) => {
        const active = !draft && preset === id && hearing;
        return (
          <Pressable
            key={id}
            disabled={!supported}
            onPress={() => selectPreset(id)}
            accessibilityRole="button"
            accessibilityState={{ selected: active, disabled: !supported }}
            aria-pressed={active}
            accessibilityLabel={t(PRESET_KEYS[id])}
            style={[
              styles.chip,
              {
                borderColor: active ? c.accent : c.hairline,
                backgroundColor: active ? c.accent : 'transparent',
                opacity: supported ? 1 : 0.45,
              },
            ]}>
            <Text style={[styles.chipText, { color: active ? c.onAccent : c.text }]}>{t(PRESET_KEYS[id])}</Text>
          </Pressable>
        );
      })}
      {shownPreset === 'custom' ? (
        <View style={[styles.chip, { borderColor: hearing ? c.accent : c.hairline }]}>
          <Text style={[styles.chipText, { color: hearing ? c.accent : c.textSub }]}>{t(PRESET_KEYS.custom)}</Text>
        </View>
      ) : null}
    </>
  );

  const controls = (
    <>
      <Text style={[styles.note, { color: c.textSub }]}>{t(supported ? 'shared.eq.note' : 'shared.eq.unsupported')}</Text>
      <View style={styles.toggleRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.rowTitle, { color: c.text }]}>{t('shared.eq.title')}</Text>
          <Text style={[styles.hint, { color: c.textMuted }]}>{hearing ? presetLabel : t('shared.eq.off')}</Text>
        </View>
        <Pressable
          disabled={!supported}
          onPress={toggle}
          accessibilityRole="switch"
          accessibilityState={{ checked: hearing, disabled: !supported }}
          aria-checked={hearing}
          accessibilityLabel={t('shared.eq.title')}
          style={[
            styles.toggle,
            {
              backgroundColor: hearing ? c.accent : 'transparent',
              borderColor: hearing ? c.accent : c.textMuted,
              opacity: supported ? 1 : 0.45,
            },
          ]}>
          <Text style={[styles.toggleText, { color: hearing ? c.onAccent : c.text }]}>
            {t(hearing ? 'shared.eq.on' : 'shared.eq.off')}
          </Text>
        </Pressable>
      </View>
      {desktop ? (
        <View style={[styles.chips, styles.chipsWrap]}>{presetChips}</View>
      ) : (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
          style={{ flexGrow: 0 }}>
          {presetChips}
        </ScrollView>
      )}
      <View style={[styles.faders, !supported && styles.dimmed]} pointerEvents={supported ? 'auto' : 'none'}>
        {EQ_FREQUENCIES.map((hz, index) => (
          <BandFader
            key={hz}
            hz={hz}
            value={bands[index] ?? 0}
            disabled={!supported}
            onChange={(gain) => changeBand(index, gain, false)}
            onCommit={(gain) => changeBand(index, gain, true)}
          />
        ))}
      </View>
    </>
  );

  if (desktop) {
    return (
      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={onClose}
        {...({ 'aria-label': t('shared.eq.title') } as object)}>
        <View
          style={[styles.center, { backgroundColor: c.overlay }]}
          // The player's document-level shortcuts must not act on the arrows used here.
          {...({ onKeyDown: (e: { stopPropagation: () => void }) => e.stopPropagation() } as object)}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={onClose}
            accessible={false}
            {...({ tabIndex: -1 } as object)}
          />
          <View style={[styles.panel, { backgroundColor: c.sheet, borderColor: c.hairline }]}>
            <View style={styles.nav}>
              <Text style={[styles.panelTitle, { color: c.text }]}>{t('shared.eq.title')}</Text>
              <IconButton name="close" accessibilityLabel={t('shared.eq.close')} onPress={onClose} />
            </View>
            <ScrollView style={{ flexGrow: 0 }}>{controls}</ScrollView>
          </View>
        </View>
      </Modal>
    );
  }

  return (
    <Modal
      visible={open}
      transparent
      animationType="none"
      onRequestClose={dismiss}
      presentationStyle="overFullScreen"
      statusBarTranslucent>
      {open ? (
        <GestureHandlerRootView style={styles.fill}>
          <SheetBackdrop style={backdropStyle} />
          <SheetSurface
            wash={c.bg}
            style={[styles.sheet, style, { paddingTop: insets.top + 2, paddingBottom: insets.bottom + 16 }]}>
            <GestureDetector gesture={gesture}>
              <View>
                <SheetGrabber color={c.textMuted} />
                <View style={styles.nav}>
                  <IconButton name="chevron-down" accessibilityLabel={t('shared.eq.close')} onPress={dismiss} />
                  <Text style={[styles.title, { color: c.text }]} numberOfLines={1}>
                    {t('shared.eq.title')}
                  </Text>
                  <View style={{ width: 24 }} />
                </View>
              </View>
            </GestureDetector>
            {controls}
          </SheetSurface>
        </GestureHandlerRootView>
      ) : null}
    </Modal>
  );
}

const webNoTouch = { touchAction: 'none' } as Record<string, string>;

const styles = StyleSheet.create({
  fill: { flex: 1 },
  sheet: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  panel: {
    width: 520,
    maxWidth: '100%',
    maxHeight: '100%',
    borderRadius: radii.xl,
    borderWidth: 1,
    paddingTop: spacing.md,
    paddingBottom: spacing.xl,
  },
  panelTitle: { fontSize: 18, fontWeight: '800', paddingLeft: spacing.sm, flexShrink: 1 },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap' },
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
  },
  title: { fontSize: 16, fontWeight: '800', flexShrink: 1, textAlign: 'center' },
  note: { fontSize: 13, lineHeight: 18, paddingHorizontal: spacing.xl, marginTop: 8 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    marginTop: 18,
    gap: 12,
  },
  rowTitle: { fontSize: 16, fontWeight: '700' },
  hint: { fontSize: 12, marginTop: 2 },
  toggle: {
    minWidth: 64,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  toggleText: { fontSize: 13, fontWeight: '800' },
  chips: { paddingHorizontal: spacing.xl, gap: 8, paddingVertical: 16 },
  chip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  chipText: { fontSize: 13, fontWeight: '700' },
  faders: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
    marginTop: 4,
  },
  dimmed: { opacity: 0.4 },
  band: { flex: 1, alignItems: 'center', minWidth: 0 },
  gain: { fontSize: 10, fontWeight: '700', fontVariant: ['tabular-nums'], marginBottom: 6 },
  hz: { fontSize: 10, fontWeight: '700', marginTop: 6 },
  faderHit: { width: 28, height: TRACK, alignItems: 'center', justifyContent: 'center' },
  faderTrack: { width: 4, height: TRACK, borderRadius: 2 },
  centerLine: { position: 'absolute', width: 12, height: 1, top: TRACK / 2 },
  faderFill: { position: 'absolute', width: 4, borderRadius: 2 },
  faderThumb: { position: 'absolute', width: 12, height: 12, borderRadius: 6 },
});
