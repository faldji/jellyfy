import { useRouter } from 'expo-router';

import { CircleAction } from '@/components/CircleAction';
import { useT } from '@/i18n';

/** "Start radio" action for an album, artist, or playlist page. */
export function RadioPill({ id }: { id?: string }) {
  const router = useRouter();
  const t = useT();
  return (
    <CircleAction
      name="radio-outline"
      label={t('common.startRadio')}
      disabled={!id}
      onPress={() => id && router.push({ pathname: '/radio/[id]', params: { id } })}
    />
  );
}
