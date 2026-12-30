import { Platform } from 'react-native';

import type { BaseItem } from '@/api/types';

const MAX = 3000;
const registry = new Map<string, BaseItem>();

/**
 * Tags a row/card so the web shell can resolve it for right-click menus and drag-and-drop.
 * Returns undefined off web, so spreading it into native components is a no-op.
 */
export function webItemProps(item: BaseItem): { dataSet: { itemId: string } } | undefined {
  if (Platform.OS !== 'web') return undefined;
  registry.delete(item.id);
  registry.set(item.id, item);
  if (registry.size > MAX) {
    const oldest = registry.keys().next().value;
    if (oldest) registry.delete(oldest);
  }
  return { dataSet: { itemId: item.id } };
}

export function registeredItem(id: string): BaseItem | undefined {
  return registry.get(id);
}

export const DRAG_ITEM_TYPE = 'application/x-jellyfy-item';

/** DOM twin of webItemProps for the web-only components that render plain elements. */
export function domItemProps(item: BaseItem): { 'data-item-id': string } {
  webItemProps(item);
  return { 'data-item-id': item.id };
}
