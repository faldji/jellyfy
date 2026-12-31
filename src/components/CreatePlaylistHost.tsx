import { useRouter } from 'expo-router';
import { type ComponentRef, type RefObject, useEffect, useRef, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCreatePlaylist } from '@/api/hooks';
import { DesktopPrompt } from '@/components/DesktopSheet';
import { radii, spacing } from '@/constants/theme';
import { useDesktopWeb } from '@/hooks/use-desktop-web';
import { SheetBackdrop, SheetGrabber, SheetSurface, useSwipeDownClose } from '@/hooks/use-swipe-down-close';
import { translate, useT } from '@/i18n';
import { useUi } from '@/store/ui';
import { useColors } from '@/theme/useColors';

/** Android modals do not resize for the keyboard, so lift the sheet above its top edge. */
function useAndroidKeyboardHeight(overlay: RefObject<ComponentRef<typeof View> | null>) {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const show = Keyboard.addListener('keyboardDidShow', (e) => {
      const top = e.endCoordinates.screenY;
      overlay.current?.measureInWindow((_x, y, _w, h) => setHeight(Math.max(0, y + h - top)));
    });
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      show.remove();
      hide.remove();
    };
  }, [overlay]);
  return height;
}

export function CreatePlaylistForm({ onClose, interceptBack = false }: { onClose: () => void; interceptBack?: boolean }) {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const c = useColors();
  const t = useT();
  const desktop = useDesktopWeb();
  const create = useCreatePlaylist();
  const [name, setName] = useState('');
  const overlayRef = useRef<ComponentRef<typeof View>>(null);
  const keyboardHeight = useAndroidKeyboardHeight(overlayRef);
  const pendingId = useRef<string | null>(null);
  const { gesture, style, backdropStyle, dismiss } = useSwipeDownClose(
    () => {
      const id = pendingId.current;
      pendingId.current = null;
      onClose();
      if (id) router.push({ pathname: '/playlist/[id]', params: { id } });
    },
    { animateIn: true, interceptBack }
  );

  if (desktop) {
    return (
      <DesktopPrompt
        title={t('shared.createPlaylist.heading')}
        placeholder={t('shared.createPlaylist.defaultName')}
        submitLabel={t('common.create')}
        onClose={onClose}
        onSubmit={(name) => {
          if (create.isPending) return;
          create.mutate(
            { name },
            {
              onSuccess: (result) => {
                onClose();
                if (result.id) router.push({ pathname: '/playlist/[id]', params: { id: result.id } });
              },
            }
          );
        }}
      />
    );
  }

  return (
    <View ref={overlayRef} collapsable={false} style={styles.overlay}>
      <SheetBackdrop style={backdropStyle} />
      <SheetSurface
        wash={c.sheet}
        style={[styles.sheet, style, { paddingBottom: (keyboardHeight ? 0 : insets.bottom) + 24, marginBottom: keyboardHeight }]}>
      <GestureDetector gesture={gesture}>
        <View>
          <SheetGrabber color={c.textMuted} />
        </View>
      </GestureDetector>
      <KeyboardAvoidingView
        style={styles.fill}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Text style={[styles.heading, { color: c.text }]}>{t('shared.createPlaylist.heading')}</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          autoFocus
          placeholder={t('shared.createPlaylist.defaultName')}
          placeholderTextColor={c.textMuted}
          style={[styles.input, { color: c.text, borderBottomColor: c.text }]}
        />
        <View style={styles.actions}>
          <Pressable onPress={dismiss} style={[styles.cancel, { borderColor: c.textMuted }]}>
            <Text style={[styles.cancelText, { color: c.text }]}>{t('common.cancel')}</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              const trimmed = name.trim() || translate('shared.createPlaylist.defaultName');
              create.mutate(
                { name: trimmed },
                {
                  onSuccess: (result) => {
                    pendingId.current = result.id ?? null;
                    dismiss();
                  },
                }
              );
            }}
            style={[styles.create, { backgroundColor: c.accent }]}>
            <Text style={[styles.createText, { color: c.onAccent }]}>{t('common.create')}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
      </SheetSurface>
    </View>
  );
}

/** Renders above stack modals. Mount once in the app shell. */
export function CreatePlaylistHost() {
  const open = useUi((s) => s.createPlaylistOpen);
  const close = useUi((s) => s.closeCreatePlaylist);
  // The desktop dialog brings its own layer and focus handling.
  if (useDesktopWeb()) return open ? <CreatePlaylistForm onClose={close} /> : null;
  return (
    <Modal
      visible={open}
      transparent
      animationType="none"
      onRequestClose={close}
      presentationStyle="overFullScreen"
      statusBarTranslucent>
      {open ? <CreatePlaylistForm onClose={close} /> : null}
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'transparent' },
  sheet: {
    paddingTop: 8,
    paddingHorizontal: spacing.xl,
    ...(Platform.OS === 'web' ? { width: '100%', maxWidth: 520, alignSelf: 'center' as const } : null),
  },
  fill: { paddingBottom: 12 },
  heading: { fontSize: 22, fontWeight: '800', textAlign: 'center', marginBottom: 36 },
  input: {
    fontSize: 32,
    fontWeight: '800',
    textAlign: 'center',
    borderBottomWidth: 2,
    paddingVertical: 8,
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 12, marginTop: 28 },
  cancel: {
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: radii.pill,
    borderWidth: 1,
  },
  cancelText: { fontWeight: '800', fontSize: 16 },
  create: { paddingHorizontal: 32, paddingVertical: 12, borderRadius: radii.pill },
  createText: { fontWeight: '800', fontSize: 16 },
});
