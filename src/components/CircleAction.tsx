import * as Haptics from 'expo-haptics';
import { Pressable, StyleSheet } from 'react-native';

import { Glyph, type GlyphName } from '@/components/Glyph';
import { useColors } from '@/theme/useColors';

type Props = {
  name: GlyphName;
  label: string;
  onPress: () => void;
  active?: boolean;
  disabled?: boolean;
};

/** Compact 44pt round secondary action (radio, shuffle) that sits beside the play disc. */
export function CircleAction({ name, label, onPress, active, disabled }: Props) {
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={() => {
        void Haptics.selectionAsync().catch(() => undefined);
        onPress();
      }}
      style={({ pressed }) => [
        styles.circle,
        { backgroundColor: pressed ? c.elevateHover : c.elevate, borderColor: c.hairline, opacity: disabled ? 0.4 : 1 },
      ]}>
      <Glyph name={name} size={20} color={active ? c.accent : c.text} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  circle: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
  },
});
