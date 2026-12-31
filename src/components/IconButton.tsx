import * as Haptics from 'expo-haptics';
import { Pressable, type Insets, type StyleProp, type ViewStyle } from 'react-native';

import { Glyph, type GlyphName } from '@/components/Glyph';
import { useColors } from '@/theme/useColors';

type Props = {
  name: GlyphName;
  size?: number;
  color?: string;
  onPress?: () => void;
  hitSlop?: number | Insets;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel: string;
  disabled?: boolean;
};

export function IconButton({
  name,
  size = 24,
  color,
  onPress,
  hitSlop = 10,
  style,
  accessibilityLabel,
  disabled,
}: Props) {
  const theme = useColors();
  const iconColor = disabled ? theme.textMuted : (color ?? theme.text);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={() => {
        void Haptics.selectionAsync().catch(() => undefined);
        onPress?.();
      }}
      hitSlop={hitSlop}
      style={({ pressed }) => [{ opacity: disabled ? 0.35 : pressed ? 0.55 : 1 }, style]}>
      <Glyph name={name} size={size} color={iconColor} />
    </Pressable>
  );
}
