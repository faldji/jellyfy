import { describe, expect, it } from 'vitest';

import {
  SR_RECOMMENDATION_TTL_MS,
  mergeRecommendationMemory,
  parseRecommendationMemory,
  recommendationForTrack,
  rememberTrackRecommendation,
} from '@/api/sr-recommendations';

const userId = 'user-1';
const at = 1_700_000_000_000;

describe('SR recommendation memory', () => {
  it('remembers a track across hyphen and case differences until the window closes', () => {
    const memory = rememberTrackRecommendation(null, userId, 'Ab-Cd', 'req-1', 3, at);
    expect(recommendationForTrack(memory, userId, 'abcd', at + 1000)).toEqual({ requestId: 'req-1', position: 3 });
    expect(recommendationForTrack(memory, userId, 'abcd', at + SR_RECOMMENDATION_TTL_MS + 1)).toBeUndefined();
    expect(recommendationForTrack(memory, 'other-user', 'abcd', at + 1000)).toBeUndefined();
  });

  it('keeps a newer in-memory ref when storage loads behind it', () => {
    const stored = rememberTrackRecommendation(null, userId, 'track-a', 'old', 0, at);
    const current = rememberTrackRecommendation(null, userId, 'track-a', 'new', 1, at + 5000);
    const merged = mergeRecommendationMemory(stored, current, at + 5000);
    expect(recommendationForTrack(merged, userId, 'track-a', at + 5000)?.requestId).toBe('new');
  });

  it('drops a stored ref from another user and ignores a bad payload', () => {
    const current = rememberTrackRecommendation(null, userId, 'track-a', 'new', 1, at);
    const other = rememberTrackRecommendation(null, 'user-2', 'track-b', 'theirs', 0, at);
    expect(recommendationForTrack(mergeRecommendationMemory(other, current, at), userId, 'track-b', at)).toBeUndefined();
    expect(parseRecommendationMemory('not-json')).toBeNull();
    expect(parseRecommendationMemory(JSON.stringify(other))?.userId).toBe('user-2');
  });
});
