import { Link, Stack } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { spacing } from '@/constants/theme';
import { useT } from '@/i18n';
import { useColors } from '@/theme/useColors';

export default function NotFound() {
  const c = useColors();
  const t = useT();
  return (
    <>
      <Stack.Screen options={{ title: t('home.pageNotFound'), headerShown: false }} />
      <View style={[styles.wrap, { backgroundColor: c.bg }]}>
        <Text style={[styles.title, { color: c.text }]}>{t('home.pageNotFound')}</Text>
        <Link href="/" style={styles.link}>
          <Text style={[styles.linkText, { color: c.accent }]}>{t('home.backHome')}</Text>
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  title: { fontSize: 20, fontWeight: '800', textAlign: 'center', paddingHorizontal: spacing.lg },
  linkText: { fontWeight: '700' },
  link: { padding: 8 },
});
