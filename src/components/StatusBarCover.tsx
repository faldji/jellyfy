import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useColors } from '@/theme/useColors';

/** Keeps scrolled content from drawing under the status bar. Renders nothing without a top inset (web). */
export function StatusBarCover() {
  const insets = useSafeAreaInsets();
  const c = useColors();
  if (!insets.top) return null;
  return (
    <View
      pointerEvents="none"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: c.bg }}
    />
  );
}
