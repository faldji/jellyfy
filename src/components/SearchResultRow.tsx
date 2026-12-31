import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useFavoriteMutation } from '@/api/hooks';
import type { BaseItem } from '@/api/types';
import { CoverArt } from '@/components/CoverArt';
import { CoverActions, isItemActive } from '@/components/CoverActions';
import { IconButton } from '@/components/IconButton';
import { spacing } from '@/constants/theme';
import { translate, useT, type Translate } from '@/i18n';
import { artistLine } from '@/lib/format';
import { useTransportPlaying } from '@/hooks/use-cast-mirror';
import { usePlayer } from '@/store/player';
import { useColors } from '@/theme/useColors';

export function searchResultLine(item: BaseItem, t: Translate = translate): string {
  if (item.type === 'MusicArtist') return t('common.artist');
  if (item.type === 'Playlist') return t('common.playlist');
  if (item.type === 'MusicAlbum') {
    const artist = artistLine(item);
    return artist ? t('shared.row.albumBy', { artist }) : t('common.album');
  }
  const artist = artistLine(item);
  return artist ? t('shared.row.songBy', { artist }) : t('common.song');
}

type Props = {
  item: BaseItem;
  onPress: () => void;
  onMore?: () => void;
};

export function SearchResultRow({ item, onPress, onMore }: Props) {
  const c = useColors();
  const t = useT();
  const current = usePlayer((s) => s.current);
  const playing = useTransportPlaying();
  const contextId = usePlayer((s) => s.contextId);
  const favorite = useFavoriteMutation();
  const active = isItemActive(item, current, contextId);
  const liked = Boolean(item.userData?.isFavorite);

  return (
    <View style={styles.wrap}>
      <View style={styles.cover}>
        <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={item.name}>
          <CoverArt item={item} size={48} rounded={item.type === 'MusicArtist' ? 'circle' : 'square'} />
        </Pressable>
        <CoverActions
          item={item}
          size={48}
          compact
          onPlay={item.type === 'Audio' ? onPress : undefined}
        />
      </View>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.row, pressed && { backgroundColor: c.surfaceHover }]}
        accessibilityRole="button"
        accessibilityLabel={item.name}>
        <View style={styles.meta}>
          <Text style={[styles.name, { color: active ? c.accent : c.text }]} numberOfLines={1}>
            {item.name}
          </Text>
          <View style={styles.metaRow}>
            <Text style={[styles.sub, { color: active && playing ? c.accent : c.textSub }, styles.subFlex]} numberOfLines={1}>
              {active && playing
                ? t('shared.row.playing', { details: searchResultLine(item, t) })
                : searchResultLine(item, t)}
            </Text>
            {item.srRef ? (
              <View
                style={[styles.srTag, { backgroundColor: c.accentDim }]}
                accessibilityLabel={t('shared.search.smartTagLabel')}>
                <Ionicons name="sparkles" size={10} color={c.accent} />
                <Text style={[styles.srTagText, { color: c.accent }]} numberOfLines={1}>
                  {t('shared.search.smartTag')}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
      </Pressable>
      <IconButton
        name={liked ? 'heart' : 'heart-outline'}
        size={18}
        color={liked ? c.accent : c.textSub}
        accessibilityLabel={t(liked ? 'common.unlike' : 'common.like')}
        onPress={() => favorite.mutate({ item, favorite: !liked })}
      />
      {onMore ? (
        <IconButton name="ellipsis-horizontal" size={18} color={c.textSub} onPress={onMore} accessibilityLabel={t('common.moreOptions')} />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingRight: spacing.sm,
    minHeight: 60,
  },
  cover: { marginLeft: spacing.lg },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingLeft: 12,
    paddingRight: spacing.lg,
    paddingVertical: 8,
    minWidth: 0,
  },
  meta: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 16, fontWeight: '500' },
  sub: { fontSize: 13 },
  subFlex: { flexShrink: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  srTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 6,
  },
  srTagText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.4 },
});
