import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

import { CircleAction } from '@/components/CircleAction';
import { RadioPill } from '@/components/RadioPill';
import { useT } from '@/i18n';
import { useColors } from '@/theme/useColors';

type Props = {
  onPlay: () => void;
  onShuffle?: () => void;
  playing?: boolean;
  busy?: boolean;
  radioId?: string;
  leading?: ReactNode;
};

export function GreenPlayButton({
  onPlay,
  playing,
  busy,
}: {
  onPlay: () => void;
  playing?: boolean;
  busy?: boolean;
}) {
  const c = useColors();
  const t = useT();
  return (
    <Pressable
      onPress={() => {
        void Haptics.selectionAsync().catch(() => undefined);
        onPlay();
      }}
      accessibilityRole="button"
      accessibilityLabel={t(busy ? 'common.loading' : playing ? 'common.pause' : 'common.play')}
      style={({ pressed }) => [styles.play, { backgroundColor: c.accent }, pressed && { transform: [{ scale: 0.96 }] }]}>
      {busy ? (
        <ActivityIndicator color={c.onAccent} />
      ) : (
        <Ionicons name={playing ? 'pause' : 'play'} size={28} color={c.onAccent} />
      )}
    </Pressable>
  );
}

export function CollectionActions({ onPlay, onShuffle, playing, busy, radioId, leading }: Props) {
  const t = useT();
  return (
    <View style={styles.row}>
      {leading}
      <View style={{ flex: 1 }} />
      {radioId ? <RadioPill id={radioId} /> : null}
      {onShuffle ? <CircleAction name="shuffle" label={t('common.shuffle')} onPress={onShuffle} /> : null}
      <GreenPlayButton onPlay={onPlay} playing={playing} busy={busy} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    marginBottom: 8,
  },
  play: {
    width: 56,
    height: 56,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
