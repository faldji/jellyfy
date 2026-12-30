import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useState } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { authorizationHeader } from '@/api/client';
import type { BaseItem } from '@/api/types';
import { imageUrl } from '@/api/jellyfin';
import { radii } from '@/constants/theme';
import { colorFromId, colorFromIdLight } from '@/lib/hash-color';
import { useAuth } from '@/store/auth';
import { useDownloads } from '@/store/downloads';
import { useColors } from '@/theme/useColors';

type Props = {
  item?: Pick<BaseItem, 'id' | 'imageTags' | 'albumId' | 'albumPrimaryImageTag' | 'parentId' | 'type'> | null;
  size: number;
  rounded?: 'square' | 'circle' | 'album';
  style?: StyleProp<ViewStyle>;
};

const styles = StyleSheet.create({
  placeholder: { alignItems: 'center', justifyContent: 'center' },
});

export function CoverArt({ item, size, rounded = 'album', style }: Props) {
  const c = useColors();
  const [failed, setFailed] = useState(false);
  const session = useAuth((s) => s.session);
  const record = useDownloads((s) => (item ? s.items[item.id] : undefined));
  const radius =
    rounded === 'circle' ? size / 2 : rounded === 'square' ? radii.sm : 6;
  const owned =
    record?.artworkUri && (!record.ownerId || !session?.userId || record.ownerId === session.userId)
      ? record.artworkUri
      : null;
  const uri = owned ?? (session && item ? imageUrl(session, item, size * 2, { tokenInQuery: false }) : null);
  const bg = colorFromId(item?.id);
  const bg2 = colorFromIdLight(item?.id);

  return (
    <View
      style={[
        {
          width: size,
          height: size,
          borderRadius: radius,
          backgroundColor: bg,
          overflow: 'hidden',
        },
        style,
      ]}>
      <View style={[StyleSheet.absoluteFill, { backgroundColor: bg2, opacity: 0.55 }]} />
      {uri ? (
        <Image
          source={{
            uri,
            headers: owned || !session ? undefined : { Authorization: authorizationHeader(session) },
          }}
          style={StyleSheet.absoluteFill}
          contentFit="cover"
          cachePolicy="memory-disk"
          transition={200}
          recyclingKey={item?.id}
          onError={() => setFailed(true)}
          onLoad={() => setFailed(false)}
        />
      ) : null}
      {failed ? (
        <View style={[StyleSheet.absoluteFill, styles.placeholder]}>
          <Ionicons
            name={item?.type === 'MusicArtist' ? 'person' : 'musical-notes'}
            size={Math.max(14, size * 0.4)}
            color="rgba(255,255,255,0.7)"
          />
        </View>
      ) : null}
      {!uri ? <View style={[StyleSheet.absoluteFill, { borderWidth: StyleSheet.hairlineWidth, borderColor: c.hairline, borderRadius: radius }]} /> : null}
    </View>
  );
}
