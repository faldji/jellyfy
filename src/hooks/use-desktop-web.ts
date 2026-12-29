import { Platform, useWindowDimensions } from 'react-native';

export const DESKTOP_MIN_WIDTH = 900;

/** True for the web desktop shell. Narrow web windows fall back to the mobile chrome. */
export function useDesktopWeb(): boolean {
  const { width } = useWindowDimensions();
  return Platform.OS === 'web' && width >= DESKTOP_MIN_WIDTH;
}
