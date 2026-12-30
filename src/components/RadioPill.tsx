import { useRouter } from 'expo-router';

import { CircleAction } from '@/components/CircleAction';

/** "Start radio" action for an album, artist, or playlist page. */
export function RadioPill({ id }: { id?: string }) {
  const router = useRouter();
  return (
    <CircleAction
      name="radio-outline"
      label="Start radio"
      disabled={!id}
      onPress={() => id && router.push({ pathname: '/radio/[id]', params: { id } })}
    />
  );
}
