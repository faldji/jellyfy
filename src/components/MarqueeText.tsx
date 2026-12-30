import { useEffect, useState } from 'react';
import { Text, View, type StyleProp, type TextStyle } from 'react-native';
import Animated, {
  cancelAnimation,
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated';

const WIDE = 2400;
const GAP = 12;
const SPEED_MS_PER_PX = 28;
const PAUSE_START_MS = 1400;
const PAUSE_END_MS = 900;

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
  const x = useSharedValue(0);
  const overflow = Math.max(0, natural - box);
  const moving = active && !reduce && box > 0 && overflow > 1;

  useEffect(() => {
    cancelAnimation(x);
    x.value = 0;
    if (!moving) return;
    const duration = Math.max(600, (overflow + GAP) * SPEED_MS_PER_PX);
    const ease = Easing.inOut(Easing.quad);
    x.value = withRepeat(
      withSequence(
        withDelay(PAUSE_START_MS, withTiming(-(overflow + GAP), { duration, easing: ease })),
        withDelay(PAUSE_END_MS, withTiming(0, { duration, easing: ease })),
      ),
      -1,
    );
    return () => cancelAnimation(x);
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
    <View style={{ overflow: 'hidden', minWidth: 0 }} onLayout={(e) => setBox(e.nativeEvent.layout.width)}>
      <Animated.View style={[{ width: WIDE, flexDirection: 'row' }, slide]}>
        <Text
          style={[style, { flexShrink: 0 }]}
          numberOfLines={1}
          onLayout={(e) => setNatural(Math.ceil(e.nativeEvent.layout.width))}>
          {text}
        </Text>
      </Animated.View>
    </View>
  );
}
