import { useCallback, useMemo, useRef, useState } from 'react';
import { LayoutChangeEvent, Platform, StyleSheet, View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { runOnJS } from 'react-native-reanimated';

import { clampVolume } from '@/playback/eq';
import { useColors } from '@/theme/useColors';

type Props = {
  value: number;
  onChange: (value: number) => void;
  onCommit: (value: number) => void;
  accessibilityLabel: string;
};

export function LevelSlider({ value, onChange, onCommit, accessibilityLabel }: Props) {
  const c = useColors();
  const widthRef = useRef(1);
  const onChangeRef = useRef(onChange);
  const onCommitRef = useRef(onCommit);
  const [width, setWidth] = useState(1);
  onChangeRef.current = onChange;
  onCommitRef.current = onCommit;

  const emit = useCallback((x: number, commit: boolean) => {
    const next = clampVolume(x / Math.max(1, widthRef.current));
    onChangeRef.current(next);
    if (commit) onCommitRef.current(next);
  }, []);

  // Nothing is applied on touch-down: a scroll that starts here must not leave a value behind.
  const gesture = useMemo(() => {
    const drag = Gesture.Pan()
      .activeOffsetX([-3, 3])
      .failOffsetY([-18, 18])
      .hitSlop(10)
      .onStart((event) => {
        runOnJS(emit)(event.x, false);
      })
      .onUpdate((event) => {
        runOnJS(emit)(event.x, false);
      })
      .onEnd((event) => {
        runOnJS(emit)(event.x, true);
      });
    const tap = Gesture.Tap()
      .hitSlop(10)
      .onEnd((event, success) => {
        if (success) runOnJS(emit)(event.x, true);
      });
    return Gesture.Race(drag, tap);
  }, [emit]);

  const onLayout = (event: LayoutChangeEvent) => {
    const next = Math.max(1, event.nativeEvent.layout.width);
    widthRef.current = next;
    setWidth(next);
  };
  const fill = Math.min(1, Math.max(0, value)) * width;

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={[styles.hit, Platform.OS === 'web' ? webNoTouch : null]}
        onLayout={onLayout}
        accessibilityRole="adjustable"
        accessibilityLabel={accessibilityLabel}
        accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}>
        <View style={[styles.track, { backgroundColor: c.hairline }]}>
          <View style={[styles.fill, { width: fill, backgroundColor: c.accent }]} />
        </View>
      </View>
    </GestureDetector>
  );
}

const webNoTouch = { touchAction: 'none' } as Record<string, string>;

const styles = StyleSheet.create({
  hit: { flex: 1, height: 32, justifyContent: 'center' },
  track: { height: 4, borderRadius: 2, overflow: 'hidden' },
  fill: { height: 4, borderRadius: 2 },
});
