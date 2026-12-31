import { Ionicons } from '@expo/vector-icons';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { SettingSelectProps } from '@/components/setting-select-types';
import { radii, spacing } from '@/constants/theme';
import { SheetBackdrop, SheetGrabber, useSwipeDownClose } from '@/hooks/use-swipe-down-close';
import { useT } from '@/i18n';
import { useColors } from '@/theme/useColors';

/** A settings row that opens its choices in a bottom sheet. */
export function SettingSelect<T extends string | number>({
  label,
  description,
  value,
  options,
  onChange,
}: SettingSelectProps<T>) {
  const c = useColors();
  const t = useT();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const [open, setOpen] = useState(false);
  const { createHandle, style, backdropStyle, dismiss } = useSwipeDownClose(() => setOpen(false), {
    active: open,
    animateIn: true,
  });
  const current = options.find((option) => option.value === value);

  return (
    <>
      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${current?.label ?? ''}`}
        style={[styles.row, { borderBottomColor: c.hairline }]}>
        <Text style={[styles.rowLabel, { color: c.text }]}>{label}</Text>
        <Text style={[styles.rowValue, { color: c.textSub }]} numberOfLines={1}>
          {current?.label}
        </Text>
        <Ionicons name="chevron-forward" size={18} color={c.textMuted} />
      </Pressable>
      <Modal
        visible={open}
        transparent
        animationType="none"
        onRequestClose={dismiss}
        presentationStyle="overFullScreen"
        statusBarTranslucent>
        {open ? (
          <GestureHandlerRootView style={styles.fill}>
            <SheetBackdrop style={backdropStyle} />
            <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityLabel={t('common.close')} />
            <Animated.View
              accessibilityViewIsModal
              style={[styles.sheet, style, { backgroundColor: c.sheet, paddingBottom: insets.bottom + spacing.md }]}>
              <GestureDetector gesture={createHandle()}>
                <View style={styles.header}>
                  <SheetGrabber color={c.textMuted} />
                  <Text style={[styles.title, { color: c.text }]} accessibilityRole="header">
                    {label}
                  </Text>
                  {description ? <Text style={[styles.description, { color: c.textSub }]}>{description}</Text> : null}
                </View>
              </GestureDetector>
              <ScrollView
                style={{ maxHeight: height - insets.top - insets.bottom - 140 }}
                accessibilityRole="radiogroup">
                {options.map((option) => {
                  const selected = option.value === value;
                  return (
                    <Pressable
                      key={option.value}
                      onPress={() => {
                        if (!selected) onChange(option.value);
                        dismiss();
                      }}
                      accessibilityRole="radio"
                      accessibilityLabel={[option.label, option.detail, option.hint].filter(Boolean).join(', ')}
                      accessibilityState={{ selected, checked: selected }}
                      style={({ pressed }) => [styles.option, pressed && { backgroundColor: c.elevate }]}>
                      <View style={styles.optionText}>
                        <View style={styles.optionLine}>
                          <Text style={[styles.optionLabel, { color: selected ? c.accent : c.text }]}>
                            {option.label}
                          </Text>
                          {option.detail ? (
                            <Text style={[styles.detail, { color: c.textSub }]}>{option.detail}</Text>
                          ) : null}
                        </View>
                        {option.hint ? <Text style={[styles.hint, { color: c.textSub }]}>{option.hint}</Text> : null}
                      </View>
                      {selected ? <Ionicons name="checkmark" size={20} color={c.accent} /> : null}
                    </Pressable>
                  );
                })}
              </ScrollView>
            </Animated.View>
          </GestureHandlerRootView>
        ) : null}
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  row: {
    marginHorizontal: spacing.lg,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  rowLabel: { flexGrow: 1, flexShrink: 1, fontSize: 16, fontWeight: '600' },
  rowValue: { flexShrink: 1, fontSize: 14 },
  fill: { flex: 1, justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: radii.xl, borderTopRightRadius: radii.xl },
  header: { paddingTop: spacing.sm, paddingBottom: spacing.sm },
  title: { fontSize: 16, fontWeight: '800', paddingHorizontal: spacing.lg },
  description: { fontSize: 13, lineHeight: 18, paddingHorizontal: spacing.lg, marginTop: 4 },
  option: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 46,
    paddingHorizontal: spacing.lg,
    paddingVertical: 10,
  },
  optionText: { flex: 1 },
  optionLine: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: 8 },
  optionLabel: { fontSize: 16, fontWeight: '600' },
  detail: { fontSize: 13 },
  hint: { fontSize: 13, marginTop: 2 },
});
