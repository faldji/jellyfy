import { Ionicons } from '@expo/vector-icons';
import { useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import { LevelSlider } from '@/components/LevelSlider';
import { useT } from '@/i18n';
import { usePlayer } from '@/store/player';
import { useSettings } from '@/store/settings';
import { useColors } from '@/theme/useColors';

function volumeIcon(volume: number): 'volume-mute' | 'volume-low' | 'volume-medium' | 'volume-high' {
  if (volume <= 0.001) return 'volume-mute';
  if (volume < 0.34) return 'volume-low';
  if (volume < 0.67) return 'volume-medium';
  return 'volume-high';
}

export function PlaybackToneControls() {
  const c = useColors();
  const t = useT();
  const saved = useSettings((state) => state.volume);
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? saved;
  const held = useRef(saved > 0.001 ? saved : 1);

  const mute = () => {
    if (shown <= 0.001) {
      const before = useSettings.getState().volumeBeforeRemote;
      const restore = before && before > 0.001 ? before : held.current > 0.001 ? held.current : 1;
      setDrag(null);
      useSettings.getState().setVolume(restore);
      return;
    }
    held.current = shown;
    setDrag(null);
    useSettings.getState().setVolume(0);
  };

  return (
    <View style={styles.row}>
      <Pressable
        onPress={mute}
        accessibilityRole="button"
        accessibilityLabel={t(shown <= 0.001 ? 'shared.volume.unmute' : 'shared.volume.mute')}
        hitSlop={8}
        style={styles.icon}>
        <Ionicons name={volumeIcon(shown)} size={20} color={c.textSub} />
      </Pressable>
      <View style={styles.slider}>
        <LevelSlider
          value={shown}
          accessibilityLabel={t('shared.volume.label')}
          onChange={(value) => {
            if (drag == null && shown > 0.001) held.current = shown;
            setDrag(value);
            usePlayer.getState().setVolume(value);
          }}
          onCommit={(value) => {
            setDrag(null);
            if (value > 0.001) held.current = value;
            useSettings.getState().setVolume(value);
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    flexShrink: 1,
    gap: 2,
  },
  icon: { width: 28, height: 32, alignItems: 'center', justifyContent: 'center' },
  slider: { width: 96, minWidth: 64, flexShrink: 1 },
});
