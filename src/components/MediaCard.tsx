import { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';

import type { BaseItem } from '@/api/types';
import { CoverArt } from '@/components/CoverArt';
import { CoverActions, isItemActive } from '@/components/CoverActions';
import { CARD_SIZE, spacing } from '@/constants/theme';
import { useT } from '@/i18n';
import { artistLine, yearOf } from '@/lib/format';
import { isAudio } from '@/lib/media';
import { webItemProps } from '@/lib/web-items';
import { useTransportPlaying } from '@/hooks/use-cast-mirror';
import { usePlayer } from '@/store/player';
import { useColors } from '@/theme/useColors';

type Props = {
  item: BaseItem;
  onPress: () => void;
  size?: number;
  /** When set, the cover play disc uses this queue instead of starting a one-track session. */
  playQueue?: BaseItem[];
  continueWithSr?: boolean;
  /** Names the shelf in "Playing from" for queues started from the cover disc. */
  contextId?: string;
};

export function MediaCard({ item, onPress, size = CARD_SIZE, playQueue, continueWithSr, contextId: playContextId }: Props) {
  const c = useColors();
  const t = useT();
  const current = usePlayer((s) => s.current);
  const playing = useTransportPlaying();
  const contextId = usePlayer((s) => s.contextId);
  const active = isItemActive(item, current, contextId);
  const circle = item.type === 'MusicArtist';
  const [hover, setHover] = useState(false);
  const hideDisc = Platform.OS === 'web' && !hover && !(active && playing);
  const subtitle =
    item.type === 'MusicArtist'
      ? t('common.artist')
      : item.type === 'Playlist'
        ? t('common.playlist')
        : item.type === 'MusicAlbum'
          ? [yearOf(item), artistLine(item)].filter(Boolean).join(' • ')
          : artistLine(item);

  return (
    <Pressable
      accessible={false}
      onHoverIn={() => setHover(true)}
      onHoverOut={() => setHover(false)}
      style={[{ width: size, flexShrink: 0 }, Platform.OS === 'web' && hover && styles.hover]}
      {...webItemProps(item)}>
      <View>
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={item.name}>
          <CoverArt item={item} size={size} rounded={circle ? 'circle' : 'album'} />
        </Pressable>
        <View style={[StyleSheet.absoluteFill, styles.discLayer, hideDisc && styles.discHidden]}>
          <CoverActions
            item={item}
            size={size}
            onPlay={
              playQueue?.length && isAudio(item)
                ? () => {
                    const start = Math.max(0, playQueue.findIndex((row) => row.id === item.id));
                    void usePlayer.getState().playItems(playQueue, start, { continueWithSr, contextId: playContextId });
                  }
                : undefined
            }
          />
        </View>
      </View>
      <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={item.name}>
        <Text style={[styles.title, { color: active && playing ? c.accent : c.text }]} numberOfLines={1}>
          {item.name}
        </Text>
        {subtitle ? (
          <Text style={[styles.sub, { color: c.textSub }]} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </Pressable>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  hover: { opacity: 0.96 },
  discLayer: { pointerEvents: 'box-none' },
  discHidden: { opacity: 0 },
  title: {
    fontSize: 13,
    fontWeight: '700',
    marginTop: spacing.sm,
  },
  sub: {
    fontSize: 12,
    marginTop: 2,
    lineHeight: 16,
  },
});
