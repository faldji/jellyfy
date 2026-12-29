import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useIsAdmin, useSrDebug, useSrHealth } from '@/api/hooks';
import { selectSrEnabled } from '@/api/sr';
import { radii, spacing } from '@/constants/theme';
import { usePlayer } from '@/store/player';
import { useSettings } from '@/store/settings';
import { useColors } from '@/theme/useColors';

/** SR health card plus, for Jellyfin admins, a debug view of one recommendation request. */
export function SrStatus() {
  const c = useColors();
  const srOn = useSettings(selectSrEnabled);
  const health = useSrHealth();
  const admin = useIsAdmin();
  const current = usePlayer((s) => s.current);
  const [requestId, setRequestId] = useState('');
  const [shown, setShown] = useState<string | undefined>();
  const debug = useSrDebug(shown);
  if (!srOn) return null;

  const model = String(health.data?.modelStatus ?? health.data?.status ?? 'unknown');
  const state = health.isLoading
    ? { label: 'Checking…', detail: 'Contacting the recommendation service', color: c.textMuted }
    : health.isError
      ? { label: 'Unreachable', detail: 'Using Jellyfin only', color: c.danger }
      : model === 'ok'
        ? { label: 'Healthy', detail: 'Model: ok', color: c.accent }
        : { label: model === 'baseline' ? 'Baseline' : 'Degraded', detail: `Model: ${model}`, color: c.textSub };
  const lastRequest = current?.srRef?.requestId;

  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.hairline }]}>
      <View style={styles.head}>
        <View style={[styles.icon, { backgroundColor: c.elevate }]}>
          <Ionicons name="sparkles" size={18} color={c.accent} />
        </View>
        <View style={styles.headText}>
          <Text style={[styles.title, { color: c.text }]}>Smart Recommendations</Text>
          <Text style={[styles.detail, { color: c.textSub }]}>{state.detail}</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: c.elevate }]}>
          <View style={[styles.dot, { backgroundColor: state.color }]} />
          <Text style={[styles.badgeText, { color: c.text }]}>{state.label}</Text>
        </View>
      </View>
      {admin.data ? (
        <View style={[styles.debug, { borderTopColor: c.hairline }]}>
          <Text style={[styles.label, { color: c.textSub }]}>Debug a recommendation request</Text>
          <View style={styles.inputRow}>
            <TextInput
              value={requestId}
              onChangeText={setRequestId}
              placeholder={lastRequest ?? 'requestId'}
              placeholderTextColor={c.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={[styles.input, { backgroundColor: c.elevate, color: c.text }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Load request"
              onPress={() => setShown(requestId.trim() || lastRequest)}
              style={[styles.button, { backgroundColor: c.accent }]}>
              <Text style={{ color: c.onAccent, fontWeight: '800' }}>Load</Text>
            </Pressable>
          </View>
          {debug.isLoading ? <Text style={{ color: c.textSub }}>Loading…</Text> : null}
          {debug.isError ? <Text style={{ color: c.textMuted }}>Request not found or not allowed.</Text> : null}
          {debug.data !== undefined ? (
            <Text selectable style={[styles.json, { color: c.text, backgroundColor: c.elevate }]}>
              {JSON.stringify(debug.data, null, 2)}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    marginBottom: spacing.md,
    borderWidth: StyleSheet.hairlineWidth,
    padding: spacing.md,
    gap: spacing.md,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  headText: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 15, fontWeight: '700' },
  detail: { fontSize: 13 },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
  badgeText: { fontSize: 12, fontWeight: '700' },
  debug: { gap: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: spacing.md },
  label: { fontSize: 13, fontWeight: '600' },
  inputRow: { flexDirection: 'row', gap: spacing.sm },
  input: { flex: 1, minWidth: 0, borderRadius: radii.md, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  button: { borderRadius: radii.md, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  json: { fontSize: 11, fontFamily: 'monospace', padding: spacing.sm, borderRadius: radii.md },
});
