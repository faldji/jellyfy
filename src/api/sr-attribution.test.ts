import { describe, expect, it } from 'vitest';

import { SR_REF_TTL_MS, mergeSrSearch, orderRecommended, recommendationRef, takeNewDisplays } from '@/api/sr-attribution';

const at = 1_700_000_000_000;
const payload = { requestId: 'req-1', recommendations: [{ trackId: 'Ab-Cd' }, { trackId: 'gone' }, { trackId: 'ef' }] };

describe('mergeSrSearch', () => {
  it('puts SR-ranked songs first in SR order and leaves other hits in place', () => {
    const jf = [{ id: 'a1', type: 'MusicArtist' as const }, { id: 's1', type: 'Audio' as const }, { id: 's2', type: 'Audio' as const }, { id: 's3', type: 'Audio' as const }];
    const ranked = orderRecommended({ requestId: 'r', recommendations: [{ trackId: 'S3' }, { trackId: 'zz' }, { trackId: 's2' }] }, [{ id: 's2' }, { id: 's3' }], at);
    const merged = mergeSrSearch(jf, ranked);
    expect(merged.map((i) => i.id)).toEqual(['a1', 's3', 's2', 's1']);
    expect(merged[1].srRef?.requestId).toBe('r');
  });

  it('returns Jellyfin hits when SR matched none of them', () => {
    const jf = [{ id: 's1', type: 'Audio' as const }];
    expect(mergeSrSearch(jf, [{ id: 'other', type: 'Audio' as const }])).toBe(jf);
  });
});

describe('SR attribution', () => {
  it('tags hydrated items with the backend position and keeps backend order', () => {
    const items = orderRecommended(payload, [{ id: 'ef' }, { id: 'abcd' }], at);
    expect(items.map((item) => item.id)).toEqual(['abcd', 'ef']);
    expect(items.map((item) => recommendationRef(item, at))).toEqual([
      { requestId: 'req-1', position: 0 },
      { requestId: 'req-1', position: 2 },
    ]);
  });

  it('reports each displayed position once, grouped by request', () => {
    const items = orderRecommended(payload, [{ id: 'abcd' }, { id: 'ef' }], at);
    const reported = new Set<string>();
    expect([...takeNewDisplays([items[0]!, { srRef: undefined }], reported, at)]).toEqual([['req-1', [0]]]);
    expect([...takeNewDisplays(items, reported, at)]).toEqual([['req-1', [2]]]);
    expect(takeNewDisplays(items, reported, at).size).toBe(0);
  });

  it('gives no reference to the same track from elsewhere or after expiry', () => {
    const [recommended] = orderRecommended(payload, [{ id: 'abcd' }], at);
    expect(recommendationRef({ srRef: undefined }, at)).toBeUndefined();
    expect(recommendationRef(recommended!, at + SR_REF_TTL_MS + 1)).toBeUndefined();
  });
});
