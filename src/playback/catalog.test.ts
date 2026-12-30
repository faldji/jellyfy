import { beforeEach, describe, expect, it, vi } from 'vitest';

const sr = vi.hoisted(() => ({
  fetchSrRadio: vi.fn(),
  fetchSrNext: vi.fn(),
  hydrateSrTracks: vi.fn(),
}));
const jf = vi.hoisted(() => ({ item: vi.fn(), instantMix: vi.fn() }));

vi.mock('@/api/sr', () => ({ ...sr, isSrEnabled: () => true }));
vi.mock('expo-crypto', () => ({}));
vi.mock('@/api/jellyfin', () => ({ createApi: () => jf }));
vi.mock('@/api/library', () => ({}));
vi.mock('@/api/net', () => ({ emitNet: vi.fn() }));
vi.mock('@/api/paging', () => ({ COLLECTION_PAGE: 50, takeLoadedPages: vi.fn() }));
vi.mock('@/api/query', () => ({ queryClient: {} }));
vi.mock('@/api/query-keys', () => ({ queryKeys: {} }));

import { loadContinuationTracks, mixSeedId, radioKindForType } from '@/playback/catalog';

const song = (id: string) => ({ id, type: 'Audio', mediaType: 'Audio' }) as never;
const session = {} as never;

describe('mixSeedId', () => {
  it('reads the seed from radio and mix contexts only', () => {
    expect(mixSeedId('mix:abc')).toBe('abc');
    expect(mixSeedId('radio:xyz')).toBe('xyz');
    expect(mixSeedId('album:abc')).toBeNull();
    expect(mixSeedId(null)).toBeNull();
  });
  it('maps item types to radio kinds', () => {
    expect(radioKindForType('MusicArtist')).toBe('artist');
    expect(radioKindForType('MusicAlbum')).toBe('album');
    expect(radioKindForType('Audio')).toBe('track');
    expect(radioKindForType('Playlist')).toBeNull();
  });
});

describe('loadContinuationTracks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sr.hydrateSrTracks.mockImplementation(async (_s: unknown, p: { ids: string[] }) => p.ids.map(song));
    sr.fetchSrRadio.mockImplementation(async () => ({ ids: ['a', 'b', 'c'] }));
    sr.fetchSrNext.mockImplementation(async () => ({ ids: ['n1'] }));
  });

  it('keeps asking the original artist radio and skips queued tracks', async () => {
    jf.item.mockResolvedValue({ type: 'MusicArtist' });
    const out = await loadContinuationTracks(session, 'cur', ['a'], 20, 'mix:artist-seed');
    expect(sr.fetchSrRadio).toHaveBeenCalledWith('artist', 'artist-seed', 21, 'cur');
    expect(sr.fetchSrNext).not.toHaveBeenCalled();
    expect(out.map((i: { id: string }) => i.id)).toEqual(['b', 'c']);
  });

  it('uses NEXT without a seed context', async () => {
    const out = await loadContinuationTracks(session, 'cur', [], 20, null);
    expect(sr.fetchSrRadio).not.toHaveBeenCalled();
    expect(out.map((i: { id: string }) => i.id)).toEqual(['n1']);
  });

  it('falls back to NEXT when the seed radio is empty', async () => {
    jf.item.mockResolvedValue({ type: 'MusicAlbum' });
    sr.fetchSrRadio.mockResolvedValue({ ids: [] });
    const out = await loadContinuationTracks(session, 'cur', [], 20, 'radio:album-seed');
    expect(sr.fetchSrNext).toHaveBeenCalled();
    expect(out.map((i: { id: string }) => i.id)).toEqual(['n1']);
  });
});
