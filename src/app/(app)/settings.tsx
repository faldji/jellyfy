import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { StreamQuality } from '@/api/types';
import { EqSheet } from '@/components/EqSheet';
import { GlassSurface } from '@/components/GlassSurface';
import { HomeLayoutEditor } from '@/components/HomeLayoutEditor';
import { IconButton } from '@/components/IconButton';
import { useNowPlayingPadding } from '@/components/MiniPlayer';
import { resolveDeviceName } from '@/lib/device';
import { normalizeServerUrl } from '@/lib/format';
import { closeOverlay } from '@/lib/navigation';
import { PLAY_ALL_LIMITS } from '@/lib/play-all';
import { SrStatus } from '@/components/SrStatus';
import { StatusBarCover } from '@/components/StatusBarCover';
import { radii, spacing } from '@/constants/theme';
import { LANGUAGES, useT, type MessageKey } from '@/i18n';
import { useAuth } from '@/store/auth';
import { usePlayer } from '@/store/player';
import { useRecents } from '@/store/recents';
import { useSettings } from '@/store/settings';
import { ACCENT_SWATCHES, previewColors, THEME_META, type AccentId } from '@/theme/palettes';
import { useColors } from '@/theme/useColors';

const QUALITIES: { key: StreamQuality; label: MessageKey; hint: MessageKey | null; kbps?: number }[] = [
  { key: 'original', label: 'settings.quality.original', hint: 'settings.quality.originalHint' },
  { key: 'high', label: 'settings.quality.high', hint: null, kbps: 320 },
  { key: 'normal', label: 'settings.quality.normal', hint: null, kbps: 192 },
  { key: 'low', label: 'settings.quality.low', hint: null, kbps: 96 },
];

export default function SettingsScreen() {
  const router = useRouter();
  const t = useT();
  const language = useSettings((s) => s.language);
  const setLanguage = useSettings((s) => s.setLanguage);
  const insets = useSafeAreaInsets();
  const c = useColors();
  const session = useAuth((s) => s.session);
  const logout = useAuth((s) => s.logout);
  const quality = useSettings((s) => s.quality);
  const setQuality = useSettings((s) => s.setQuality);
  const themeId = useSettings((s) => s.themeId);
  const setThemeId = useSettings((s) => s.setThemeId);
  const accentId = useSettings((s) => s.accentId);
  const setAccentId = useSettings((s) => s.setAccentId);
  const playAllLimit = useSettings((s) => s.playAllLimit);
  const setPlayAllLimit = useSettings((s) => s.setPlayAllLimit);
  const srEnabled = useSettings((s) => s.srEnabled);
  const srBaseUrl = useSettings((s) => s.srBaseUrl);
  const setSrEnabled = useSettings((s) => s.setSrEnabled);
  const setSrBaseUrl = useSettings((s) => s.setSrBaseUrl);
  const remoteControlEnabled = useSettings((s) => s.remoteControlEnabled);
  const setRemoteControlEnabled = useSettings((s) => s.setRemoteControlEnabled);
  const eqEnabled = useSettings((s) => s.eqEnabled);
  const [eqOpen, setEqOpen] = useState(false);
  const bottomPad = useNowPlayingPadding();

  return (
    <View style={{ flex: 1, backgroundColor: c.bg }}>
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: bottomPad }}>
      <View style={styles.nav}>
        <IconButton name="chevron-back" accessibilityLabel={t('common.back')} onPress={() => closeOverlay(router)} />
        <Text style={[styles.title, { color: c.text }]}>{t('settings.title')}</Text>
        <View style={{ width: 24 }} />
      </View>

      <Text style={[styles.section, { color: c.textSub }]}>{t('settings.account')}</Text>
      <GlassSurface style={[styles.card, { borderColor: c.hairline }]}>
        <Text style={[styles.rowTitle, { color: c.text }]}>{session?.userName}</Text>
        <Text style={[styles.hint, { color: c.textSub }]}>{session?.serverName}</Text>
        <Text style={[styles.hint, { color: c.textSub }]}>{session?.serverUrl}</Text>
        <Text style={[styles.hint, { color: c.textSub }]}>{resolveDeviceName()}</Text>
      </GlassSurface>

      <Text style={[styles.section, { color: c.textSub }]}>{t('settings.language')}</Text>
      <View style={styles.languageRow}>
        {[{ id: 'system' as const, name: t('settings.languageSystem') }, ...LANGUAGES].map((item) => {
          const active = language === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => setLanguage(item.id)}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              style={[
                styles.languageChip,
                { backgroundColor: active ? c.accent : c.elevate, borderColor: active ? c.accent : c.hairline },
              ]}>
              <Text style={[styles.languageName, { color: active ? c.onAccent : c.text }]}>{item.name}</Text>
            </Pressable>
          );
        })}
      </View>
      {language === 'system' ? (
        <Text style={[styles.blurb, styles.languageHint, { color: c.textMuted }]}>{t('settings.languageSystemHint')}</Text>
      ) : null}

      <Text style={[styles.section, { color: c.textSub }]}>{t('settings.theme')}</Text>
      <Text style={[styles.blurb, { color: c.textMuted }]}>{t('settings.themeBlurb')}</Text>
      <View style={styles.themeGrid}>
        {THEME_META.map((item) => {
          const preview = previewColors(item.id);
          const active = themeId === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => setThemeId(item.id)}
              style={[
                styles.themeCard,
                {
                  backgroundColor: preview.bg,
                  borderColor: active ? c.accent : preview.hairline,
                },
              ]}>
              <View style={styles.themeSwatches}>
                <View style={[styles.dot, { backgroundColor: preview.accent }]} />
                <View style={[styles.dot, { backgroundColor: preview.elevate }]} />
                <View style={[styles.dot, { backgroundColor: preview.text }]} />
              </View>
              <Text style={[styles.themeName, { color: preview.text }]}>{t(item.label)}</Text>
              <Text style={[styles.themeHint, { color: preview.textMuted }]} numberOfLines={2}>
                {t(item.hint)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.section, { color: c.textSub }]}>{t('settings.accentColor')}</Text>
      <View style={styles.accentRow}>
        {ACCENT_SWATCHES.map((item) => {
          const hex = item.id === 'theme' ? c.accent : item.hex;
          const active = accentId === item.id;
          return (
            <Pressable
              key={item.id}
              onPress={() => setAccentId(item.id as AccentId)}
              accessibilityLabel={t(item.label)}
              style={[
                styles.accentDot,
                {
                  backgroundColor: hex,
                  borderColor: active ? c.text : 'transparent',
                },
              ]}>
              {item.id === 'theme' ? <Text style={[styles.accentT, { color: c.onAccent }]}>T</Text> : null}
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.section, { color: c.textSub }]}>{t('settings.sr.title')}</Text>
      <Text style={[styles.blurb, { color: c.textMuted }]}>{t('settings.sr.blurb')}</Text>
      <Pressable
        style={[styles.option, { borderBottomColor: c.hairline }]}
        onPress={() => setSrEnabled(!srEnabled)}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.rowTitle, { color: c.text }]}>{t('settings.sr.use')}</Text>
          <Text style={[styles.hint, { color: c.textSub }]}>
            {t(
              srEnabled && !normalizeServerUrl(srBaseUrl)
                ? 'settings.sr.needsAddress'
                : srEnabled
                  ? 'settings.sr.on'
                  : 'settings.off',
            )}
          </Text>
        </View>
        <View
          style={[
            styles.radio,
            { borderColor: srEnabled ? c.accent : c.textMuted, backgroundColor: srEnabled ? c.accent : 'transparent' },
          ]}
        />
      </Pressable>
      <TextInput
        value={srBaseUrl}
        onChangeText={setSrBaseUrl}
        onBlur={() => setSrBaseUrl(normalizeServerUrl(srBaseUrl))}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        accessibilityLabel={t('settings.sr.address')}
        placeholder="https://sr.example.com"
        placeholderTextColor={c.textMuted}
        style={[styles.urlInput, { backgroundColor: c.elevate, color: c.text }]}
      />
      <SrStatus />

      <Text style={[styles.section, { color: c.textSub }]}>{t('settings.remote.title')}</Text>
      <Text style={[styles.blurb, { color: c.textMuted }]}>{t('settings.remote.blurb')}</Text>
      <Pressable
        style={[styles.option, { borderBottomColor: c.hairline }]}
        onPress={() => setRemoteControlEnabled(!remoteControlEnabled)}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.rowTitle, { color: c.text }]}>{t('settings.remote.title')}</Text>
          <Text style={[styles.hint, { color: c.textSub }]}>
            {t(remoteControlEnabled ? 'settings.remote.on' : 'settings.off')}
          </Text>
        </View>
        <View
          style={[
            styles.radio,
            {
              borderColor: remoteControlEnabled ? c.accent : c.textMuted,
              backgroundColor: remoteControlEnabled ? c.accent : 'transparent',
            },
          ]}
        />
      </Pressable>

      <Text style={[styles.section, { color: c.textSub }]}>{t('settings.homeTitle')}</Text>
      <HomeLayoutEditor />

      <Text style={[styles.section, { color: c.textSub }]}>{t('settings.playAll.title')}</Text>
      <Text style={[styles.blurb, { color: c.textMuted }]}>{t('settings.playAll.blurb')}</Text>
      {PLAY_ALL_LIMITS.map((item) => {
        const active = playAllLimit === item.key;
        return (
          <Pressable
            key={item.key}
            style={[styles.option, { borderBottomColor: c.hairline }]}
            onPress={() => setPlayAllLimit(item.key)}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: c.text }]}>
                {item.key ? t('settings.playAll.limit', { count: item.key }) : t('settings.playAll.noLimit')}
              </Text>
              <Text style={[styles.hint, { color: c.textSub }]}>{t(item.hint)}</Text>
            </View>
            <View
              style={[
                styles.radio,
                { borderColor: active ? c.accent : c.textMuted, backgroundColor: active ? c.accent : 'transparent' },
              ]}
            />
          </Pressable>
        );
      })}

      <Text style={[styles.section, { color: c.textSub }]}>{t('settings.equalizer')}</Text>
      <Text style={[styles.blurb, { color: c.textMuted }]}>{t('settings.equalizerBlurb')}</Text>
      <Pressable
        style={[styles.option, { borderBottomColor: c.hairline }]}
        onPress={() => setEqOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={t('settings.equalizer')}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.rowTitle, { color: c.text }]}>{t('settings.equalizer')}</Text>
          <Text style={[styles.hint, { color: c.textSub }]}>{t(eqEnabled ? 'settings.on' : 'settings.off')}</Text>
        </View>
      </Pressable>
      <EqSheet open={eqOpen} onClose={() => setEqOpen(false)} />

      <Text style={[styles.section, { color: c.textSub }]}>{t('settings.quality.title')}</Text>
      {QUALITIES.map((item) => {
        const active = quality === item.key;
        return (
          <Pressable
            key={item.key}
            style={[styles.option, { borderBottomColor: c.hairline }]}
            onPress={() => {
              if (quality === item.key) return;
              setQuality(item.key);
              void usePlayer.getState().reloadCurrent();
            }}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.rowTitle, { color: c.text }]}>{t(item.label)}</Text>
              <Text style={[styles.hint, { color: c.textSub }]}>
                {item.hint ? t(item.hint) : `${item.kbps} kbps`}
              </Text>
            </View>
            <View
              style={[
                styles.radio,
                { borderColor: active ? c.accent : c.textMuted, backgroundColor: active ? c.accent : 'transparent' },
              ]}
            />
          </Pressable>
        );
      })}

      <Pressable style={[styles.option, { borderBottomColor: c.hairline }]} onPress={() => useRecents.getState().clear()}>
        <Text style={[styles.rowTitle, { color: c.text }]}>{t('settings.clearRecents')}</Text>
      </Pressable>

      <Pressable
        style={[styles.option, { marginTop: 24, borderBottomColor: 'transparent' }]}
        onPress={() => {
          void logout().then(() => router.replace('/login'));
        }}>
        <Text style={[styles.rowTitle, { color: c.danger }]}>{t('settings.logOut')}</Text>
      </Pressable>
    </ScrollView>
    <StatusBarCover />
    </View>
  );
}

const styles = StyleSheet.create({
  nav: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    marginBottom: 16,
  },
  title: { fontWeight: '800', fontSize: 16 },
  section: {
    fontWeight: '800',
    textTransform: 'uppercase',
    fontSize: 12,
    paddingHorizontal: spacing.lg,
    marginTop: 22,
    marginBottom: 8,
  },
  blurb: { paddingHorizontal: spacing.lg, fontSize: 13, lineHeight: 18, marginBottom: 10 },
  card: {
    marginHorizontal: spacing.lg,
    borderRadius: radii.lg,
    padding: spacing.lg,
    gap: 4,
    borderWidth: StyleSheet.hairlineWidth,
  },
  themeGrid: {
    paddingHorizontal: spacing.lg,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  themeCard: {
    width: '47%',
    flexGrow: 1,
    borderRadius: 12,
    borderWidth: 2,
    padding: 12,
    minHeight: 96,
  },
  themeSwatches: { flexDirection: 'row', gap: 6, marginBottom: 10 },
  dot: { width: 14, height: 14, borderRadius: 7 },
  themeName: { fontWeight: '800', fontSize: 15 },
  themeHint: { fontSize: 11, marginTop: 2 },
  accentRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    paddingHorizontal: spacing.lg,
    marginTop: 4,
  },
  accentDot: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 3,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accentT: { color: '#fff', fontWeight: '900', fontSize: 12 },
  languageRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: spacing.lg },
  languageChip: { borderRadius: 18, borderWidth: StyleSheet.hairlineWidth, paddingHorizontal: 14, paddingVertical: 8 },
  languageName: { fontSize: 14, fontWeight: '600' },
  languageHint: { marginTop: 10, marginBottom: 0 },
  option: {
    marginHorizontal: spacing.lg,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowTitle: { fontSize: 16, fontWeight: '600' },
  hint: { marginTop: 2 },
  radio: { width: 22, height: 22, borderRadius: 11, borderWidth: 2 },
  urlInput: {
    marginHorizontal: spacing.lg,
    marginTop: 8,
    borderRadius: radii.sm,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
  },
});
