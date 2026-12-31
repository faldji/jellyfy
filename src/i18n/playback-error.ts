import { logger } from '@/lib/logger';

import { translate, type MessageKey } from '.';

/** Failure reasons the engines and native module report in English. */
const KNOWN: Record<string, MessageKey> = {
  'Nothing to play': 'errors.nothingToPlay',
  'Session expired': 'errors.sessionExpired',
  'Network connection lost': 'errors.network',
  'This audio format is not supported': 'errors.format',
  'Playback failed': 'errors.playback',
  'Playback cannot continue in the background': 'errors.background',
  'Not signed in': 'errors.notSignedIn',
};

/** What to show for a playback failure. Anything unrecognised is logged and replaced by the fallback. */
export function playbackErrorText(error: unknown, fallback: MessageKey = 'errors.playback'): string {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  const known = KNOWN[message];
  if (known) return translate(known);
  if (message && !/https?:|api_key|authorization/i.test(message)) logger.warn('Playback error', { message });
  return translate(fallback);
}
