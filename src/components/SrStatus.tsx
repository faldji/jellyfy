import { Ionicons } from '@expo/vector-icons';
import { StyleSheet, Text, View } from 'react-native';

import { useSrHealth } from '@/api/hooks';
import { selectSrEnabled } from '@/api/sr';
import { spacing } from '@/constants/theme';
import { useT } from '@/i18n';
import { useSettings } from '@/store/settings';
import { useColors } from '@/theme/useColors';

/** Whether the recommendation service answers. */
export function SrStatus() {
  const c = useColors();
  const t = useT();
  const srOn = useSettings(selectSrEnabled);
  const health = useSrHealth();
  if (!srOn) return null;

  const state = health.isLoading
    ? { label: t('settings.sr.checking'), color: c.textMuted }
    : health.isError
      ? { label: t('settings.sr.unreachable'), color: c.danger }
      : { label: t('settings.sr.connected'), color: c.accent };

  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.hairline }]}>
      <View style={[styles.icon, { backgroundColor: c.elevate }]}>
        <Ionicons name="sparkles" size={18} color={c.accent} />
      </View>
      <Text style={[styles.label, { color: c.text }]}>{state.label}</Text>
      <View style={[styles.dot, { backgroundColor: state.color }]} />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    marginBottom: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.md,
  },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  label: { flex: 1, minWidth: 0, fontSize: 14, fontWeight: '600' },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
