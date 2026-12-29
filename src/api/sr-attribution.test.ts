import { describe, expect, it } from 'vitest';

import { SR_REF_TTL_MS, orderRecommended, recommendationRef } from '@/api/sr-attribution';

const at = 1_700_000_000_000;
const payload = { requestId: 'req-1', recommendations: [{ trackId: 'Ab-Cd' }, { trackId: 'gone' }, { trackId: 'ef' }] };

describe('SR attribution', () => {
  it('tags hydrated items with the backend position and keeps backend order', () => {
    const items = orderRecommended(payload, [{ id: 'ef' }, { id: 'abcd' }], at);
    expect(items.map((item) => item.id)).toEqual(['abcd', 'ef']);
    expect(items.map((item) => recommendationRef(item, at))).toEqual([
      { requestId: 'req-1', position: 0 },
      { requestId: 'req-1', position: 2 },
    ]);
  });

  it('gives no reference to the same track from elsewhere or after expiry', () => {
    const [recommended] = orderRecommended(payload, [{ id: 'abcd' }], at);
    expect(recommendationRef({ srRef: undefined }, at)).toBeUndefined();
    expect(recommendationRef(recommended!, at + SR_REF_TTL_MS + 1)).toBeUndefined();
  });
});
