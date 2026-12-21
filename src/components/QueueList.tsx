import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { EmptyState } from '@/components/EmptyState';
import { IconButton } from '@/components/IconButton';
import { TrackRow } from '@/components/TrackRow';
import { spacing } from '@/constants/theme';
import { usePlayer } from '@/store/player';
import { useColors } from '@/theme/useColors';

const queueNudgeSlop = { top: 12, bottom: 12, left: 0, right: 0 };

export function QueueList() {
  const c = useColors();
  const queue = usePlayer((s) => s.queue);
  const index = usePlayer((s) => s.index);
  const current = usePlayer((s) => s.current);
  const playing = usePlayer((s) => s.playing);
  const skipTo = usePlayer((s) => s.skipTo);
  const removeAt = usePlayer((s) => s.removeAt);
  const move = usePlayer((s) => s.move);
  const nextUp = queue.slice(index + 1);

  return (
    <ScrollView style={styles.fill} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {!current ? (
        <EmptyState title="Nothing in the queue" subtitle="Play an album, playlist, or song and it will show up here." />
      ) : (
        <>
          <Text style={[styles.label, { color: playing ? c.accent : c.text }]}>
            Now playing{playing ? '' : ' (paused)'}
          </Text>
          <TrackRow item={current} onPress={() => void skipTo(index)} />
          <Text style={[styles.label, { color: c.text }]}>Next up</Text>
          {nextUp.map((item, i) => {
            const realIndex = index + 1 + i;
            return (
              <View key={`${item.id}-${realIndex}`} style={styles.row}>
                <View style={styles.fill}>
                  <TrackRow item={item} onPress={() => void skipTo(realIndex)} />
                </View>
                <IconButton
                  name="chevron-up"
                  size={18}
                  color={c.textSub}
                  accessibilityLabel="Move up"
                  disabled={i === 0}
                  hitSlop={queueNudgeSlop}
                  onPress={() => move(realIndex, realIndex - 1)}
                />
                <IconButton
                  name="chevron-down"
                  size={18}
                  color={c.textSub}
                  accessibilityLabel="Move down"
                  disabled={realIndex >= queue.length - 1}
                  hitSlop={queueNudgeSlop}
                  onPress={() => move(realIndex, realIndex + 1)}
                />
                <Pressable
                  onPress={() => removeAt(realIndex)}
                  style={styles.remove}
                  accessibilityRole="button"
                  accessibilityLabel="Remove">
                  <Text style={[styles.removeText, { color: c.textSub }]}>Remove</Text>
                </Pressable>
              </View>
            );
          })}
          {nextUp.length === 0 ? <Text style={[styles.empty, { color: c.textSub }]}>The queue ends here.</Text> : null}
        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingBottom: 24 },
  label: {
    fontWeight: '800',
    fontSize: 13,
    paddingHorizontal: spacing.lg,
    marginTop: 12,
    marginBottom: 4,
  },
  row: { flexDirection: 'row', alignItems: 'center' },
  remove: { paddingRight: spacing.lg },
  removeText: { fontWeight: '700', fontSize: 12 },
  empty: { padding: spacing.xl },
});
