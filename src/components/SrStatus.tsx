import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';

import { useIsAdmin, useSrDebug, useSrHealth } from '@/api/hooks';
import { spacing } from '@/constants/theme';
import { usePlayer } from '@/store/player';
import { useSettings } from '@/store/settings';
import { selectSrEnabled } from '@/api/sr';
import { useColors } from '@/theme/useColors';

/** SR health line plus, for Jellyfin admins, a debug view of one recommendation request. Unstyled on purpose. */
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

  const status = health.isLoading
    ? 'Checking…'
    : health.isError
      ? 'Unreachable. Using Jellyfin only.'
      : `Model: ${String(health.data?.modelStatus ?? health.data?.status ?? 'unknown')}`;
  const lastRequest = current?.srRef?.requestId;

  return (
    <View style={styles.wrap}>
      <Text style={[styles.line, { color: health.isError ? c.textMuted : c.textSub }]}>{status}</Text>
      {admin.data ? (
        <View style={styles.debug}>
          <Text style={[styles.line, { color: c.textSub }]}>Debug a recommendation request</Text>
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
            onPress={() => setShown(requestId.trim() || lastRequest)}
            style={styles.button}>
            <Text style={{ color: c.accent, fontWeight: '700' }}>Load</Text>
          </Pressable>
          {debug.isLoading ? <Text style={{ color: c.textSub }}>Loading…</Text> : null}
          {debug.isError ? <Text style={{ color: c.textMuted }}>Request not found or not allowed.</Text> : null}
          {debug.data !== undefined ? (
            <Text selectable style={[styles.json, { color: c.text }]}>
              {JSON.stringify(debug.data, null, 2)}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: spacing.lg, gap: 8, marginBottom: 8 },
  line: { fontSize: 13 },
  debug: { gap: 8 },
  input: { borderRadius: 8, paddingHorizontal: 12, paddingVertical: 10, fontSize: 14 },
  button: { alignSelf: 'flex-start', paddingVertical: 6 },
  json: { fontSize: 11, fontFamily: 'monospace' },
});
