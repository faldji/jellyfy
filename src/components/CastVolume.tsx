import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { LevelSlider } from '@/components/LevelSlider';
import { useT } from '@/i18n';
import { castControl } from '@/playback/cast';
import { holdActive, type Hold } from '@/playback/cast-state';
import { useColors } from '@/theme/useColors';

/** Volume of the device being controlled. `volume` is null until it reports one. */
export function CastVolume({ volume, muted }: { volume: number | null; muted: boolean }) {
  const c = useColors();
  const t = useT();
  const [drag, setDrag] = useState<number | null>(null);
  const [hold, setHold] = useState<Hold | null>(null);
  const reported = muted ? 0 : volume;
  const shown = drag ?? (holdActive(hold, reported, Date.now(), 0.02) ? hold.value : (reported ?? 1));
  const silent = shown <= 0.001;

  return (
    <View style={styles.row}>
      <Pressable
        onPress={() => {
          setHold({ value: silent ? (volume ?? 1) : 0, at: Date.now() });
          void castControl.setMuted(!silent);
        }}
        accessibilityRole="button"
        accessibilityLabel={t(silent ? 'shared.volume.deviceUnmute' : 'shared.volume.deviceMute')}
        hitSlop={8}
        style={styles.icon}>
        <Ionicons name={silent ? 'volume-mute' : 'volume-high'} size={20} color={c.accent} />
      </Pressable>
      <View style={styles.slider}>
        <LevelSlider
          value={shown}
          accessibilityLabel={t('shared.volume.deviceLabel')}
          onChange={setDrag}
          onCommit={(value) => {
            setDrag(null);
            setHold({ value, at: Date.now() });
            void castControl.setVolume(value);
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', flexShrink: 1, gap: 2 },
  icon: { width: 28, height: 32, alignItems: 'center', justifyContent: 'center' },
  slider: { width: 96, minWidth: 64, flexShrink: 1 },
});
