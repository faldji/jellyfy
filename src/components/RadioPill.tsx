import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';

import { radii } from '@/constants/theme';
import { useColors } from '@/theme/useColors';

/** "Start radio" action for an album, artist, or playlist page. */
export function RadioPill({ id }: { id?: string }) {
  const c = useColors();
  const router = useRouter();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Start radio"
      disabled={!id}
      onPress={() => id && router.push({ pathname: '/radio/[id]', params: { id } })}
      style={({ pressed }) => [
        styles.pill,
        { backgroundColor: pressed ? c.elevateHover : c.elevate, borderColor: c.hairline },
      ]}>
      <Ionicons name="radio-outline" size={16} color={c.accent} />
      <Text style={[styles.label, { color: c.text }]}>Radio</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 14,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth,
  },
  label: { fontSize: 13, fontWeight: '700' },
});
