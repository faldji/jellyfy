import { useEffect, useState } from 'react';
import { AppState, Text, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';

import { MARQUEE, marqueeEase, rampShare, runMarquee, travelMs } from '@/components/marquee';

const WIDE = 2400;

/** Ignore layout jitter, which would restart the cycle. */
const settle = (next: number) => (prev: number) => (Math.abs(next - prev) > 3 ? next : prev);

type Props = {
  text: string;
  style?: StyleProp<TextStyle>;
  /** Set false to hold still (e.g. while off screen). */
  active?: boolean;
};

/**
 * Single-line text. When it overflows it slides to reveal the rest, pauses, then slides back.
 * Transform-only so it stays on the UI thread; reduced motion falls back to an ellipsis.
 */
export function MarqueeText({ text, style, active = true }: Props) {
  const reduce = useReducedMotion();
  const [box, setBox] = useState(0);
  const [natural, setNatural] = useState(0);
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  const x = useSharedValue(0);
  const overflow = Math.max(0, natural - box);
  const moving = active && foreground && !reduce && box > 0 && overflow > 1;

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => setForeground(state !== 'background'));
    return () => sub.remove();
  }, []);

  useEffect(() => {
    cancelAnimation(x);
    x.value = 0;
    if (!moving) return;
    const distance = overflow + MARQUEE.gapPx;
    const duration = travelMs(distance);
    const ramp = rampShare(duration);
    const easing = (t: number) => {
      'worklet';
      return marqueeEase(t, ramp);
    };
    const stop = runMarquee(duration, (out) => {
      x.value = withTiming(out ? -distance : 0, { duration, easing });
    });
    return () => {
      stop();
      cancelAnimation(x);
    };
  }, [moving, overflow, text, x]);

  const slide = useAnimatedStyle(() => ({ transform: [{ translateX: x.value }] }));

  if (reduce) {
    return (
      <Text style={style} numberOfLines={1}>
        {text}
      </Text>
    );
  }

  return (
    <View style={{ overflow: 'hidden', minWidth: 0 }} onLayout={(e) => setBox(settle(e.nativeEvent.layout.width))}>
      <Animated.View style={[{ width: WIDE, flexDirection: 'row' }, slide]}>
        <Text
          style={[style, { flexShrink: 0 }]}
          numberOfLines={1}
          onLayout={(e) => setNatural(settle(Math.ceil(e.nativeEvent.layout.width)))}>
          {text}
        </Text>
      </Animated.View>
    </View>
  );
}
