import { Ionicons } from '@expo/vector-icons';
import { Children, useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewInstance,
  type ViewStyle,
} from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';

import { spacing } from '@/constants/theme';
import { useT } from '@/i18n';
import { visibleRange } from '@/lib/rail';
import { useColors } from '@/theme/useColors';

type Props = {
  title: string;
  onSeeAll?: () => void;
  children: React.ReactNode;
};

export function Section({ title, onSeeAll, children }: Props) {
  const c = useColors();
  const t = useT();
  return (
    <View style={styles.section}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: c.text }]}>{title}</Text>
        {onSeeAll ? (
          <Pressable onPress={onSeeAll} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('common.showAll')}>
            <Text style={[styles.seeAll, { color: c.accent }]}>{t('common.showAll')}</Text>
          </Pressable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function railItems(children: React.ReactNode) {
  return Children.map(children, (child, index) =>
    child == null ? null : (
      <View key={index} collapsable={false} style={styles.item}>
        {child}
      </View>
    )
  );
}

export function HorizontalRail({
  children,
  onVisible,
}: {
  children: React.ReactNode;
  /** Called with the [from, to) child indices that stayed on screen briefly. */
  onVisible?: (from: number, to: number) => void;
}) {
  const c = useColors();
  const t = useT();
  const { width: windowW } = useWindowDimensions();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const [offset, setOffset] = useState(0);
  const [viewport, setViewport] = useState(0);
  const [contentW, setContentW] = useState(0);
  const count = Children.count(children);

  useEffect(() => {
    if (!onVisible || !count) return;
    const stride = (contentW - spacing.lg) / count;
    const [from, to] = visibleRange(offset, viewport, spacing.lg, stride, count);
    if (to <= from) return;
    const handle = setTimeout(() => onVisible(from, to), 500);
    return () => clearTimeout(handle);
  }, [contentW, count, offset, onVisible, viewport]);

  const overflow = contentW > viewport + 8;
  const showArrows = overflow && (Platform.OS === 'web' || windowW >= 768);
  const atStart = offset <= 8;
  const atEnd = offset + viewport >= contentW - 8;
  const page = Math.max(160, viewport - 48);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setOffset(event.nativeEvent.contentOffset.x);
  };

  const scrollBy = (dir: -1 | 1) => {
    const next = Math.max(0, Math.min(Math.max(0, contentW - viewport), offset + dir * page));
    scrollRef.current?.scrollTo({ x: next, animated: true });
    setOffset(next);
  };

  return (
    <View style={styles.railWrap} onLayout={(event) => setViewport(event.nativeEvent.layout.width)}>
      <ScrollView
        ref={scrollRef}
        horizontal
        nestedScrollEnabled
        directionalLockEnabled
        disableIntervalMomentum
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        scrollEventThrottle={16}
        onScroll={onScroll}
        onContentSizeChange={(width) => setContentW(width)}
        style={styles.railScroll}
        contentContainerStyle={styles.railNative}
        {...(Platform.OS === 'web' ? { dataSet: { rail: '1' } } : {})}>
        {railItems(children)}
      </ScrollView>
      {showArrows && !atStart ? (
        <Pressable
          onPress={() => scrollBy(-1)}
          accessibilityRole="button"
          accessibilityLabel={t('common.previous')}
          style={[styles.arrow, styles.arrowLeft, { backgroundColor: c.elevate, borderColor: c.hairline }]}>
          <Ionicons name="chevron-back" size={20} color={c.text} />
        </Pressable>
      ) : null}
      {showArrows && !atEnd ? (
        <Pressable
          onPress={() => scrollBy(1)}
          accessibilityRole="button"
          accessibilityLabel={t('common.next')}
          style={[styles.arrow, styles.arrowRight, { backgroundColor: c.elevate, borderColor: c.hairline }]}>
          <Ionicons name="chevron-forward" size={20} color={c.text} />
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: spacing.xl, gap: spacing.md },
  header: {
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  title: { fontSize: 22, fontWeight: '800', letterSpacing: -0.3, flex: 1, paddingRight: spacing.md },
  seeAll: { fontSize: 13, fontWeight: '700' },
  railWrap: { position: 'relative' },
  railScroll: { flexGrow: 0, flexShrink: 0 },
  railNative: {
    flexDirection: 'row',
    flexWrap: 'nowrap',
    alignItems: 'flex-start',
    paddingHorizontal: spacing.lg,
    gap: spacing.lg,
    flexGrow: 0,
  },
  item: { flexShrink: 0, flexGrow: 0 },
  arrow: {
    position: 'absolute',
    top: '36%',
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: StyleSheet.hairlineWidth,
    zIndex: 2,
    ...Platform.select({
      web: { boxShadow: '0 4px 16px rgba(0,0,0,0.28)' } as ViewStyle,
      default: { elevation: 4 },
    }),
  },
  arrowLeft: { left: 6 },
  arrowRight: { right: 6 },
});
