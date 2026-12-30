import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import type { ComponentProps } from 'react';
import { Pressable, StyleSheet } from 'react-native';

import { useColors } from '@/theme/useColors';

type Props = {
  name: ComponentProps<typeof Ionicons>['name'];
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
      <Ionicons name={name} size={20} color={active ? c.accent : c.text} />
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
