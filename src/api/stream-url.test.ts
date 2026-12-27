import { describe, expect, it, vi } from 'vitest';

vi.mock('react-native', () => ({
  Platform: { OS: 'web' },
}));

vi.mock('expo-device', () => ({
  deviceName: 'Test',
  osName: 'Web',
  modelName: 'Test',
}));

import type { Session } from '@/api/client';
import { streamUrl } from '@/api/jellyfin';

const session: Session = {
  serverUrl: 'https://jellyfin.example',
  serverName: 'Example',
  accessToken: 'token-value',
  userId: 'user',
  userName: 'test',
  deviceId: 'device',
  deviceName: 'Test',
};

describe('streamUrl', () => {
  it('authenticates a web stream with ApiKey', () => {
    const url = streamUrl(session, 'track-1', 'high', { playSessionId: 'session-1' });
    const params = new URL(url).searchParams;
    expect(url.startsWith('https://jellyfin.example/Audio/track-1/universal?')).toBe(true);
    expect(params.get('ApiKey')).toBe('token-value');
    expect(params.get('api_key')).toBeNull();
    expect(params.get('playSessionId')).toBe('session-1');
  });
});
