import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';

// Repeat, cast, queue and lyrics come from MaterialCommunityIcons; everything else stays on Ionicons.
const COMMUNITY = ['repeat', 'repeat-once', 'monitor-speaker', 'playlist-music', 'microphone-variant'] as const;
type CommunityName = (typeof COMMUNITY)[number];

export type GlyphName = ComponentProps<typeof Ionicons>['name'] | CommunityName;

export function Glyph({ name, ...props }: { name: GlyphName } & Omit<ComponentProps<typeof Ionicons>, 'name'>) {
  if ((COMMUNITY as readonly string[]).includes(name)) {
    return <MaterialCommunityIcons name={name as CommunityName} {...props} />;
  }
  return <Ionicons name={name as ComponentProps<typeof Ionicons>['name']} {...props} />;
}
