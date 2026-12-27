/** Jellyfy SR plugin client. Unused unless the user enabled SR and set a URL. */

import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

import { authorizationHeader, fetchWithRetry, type Session } from '@/api/client';
import { createApi } from '@/api/jellyfin';
import {
  mergeRecommendationMemory,
  parseRecommendationMemory,
  recommendationForTrack,
  rememberTrackRecommendation,
  serializeRecommendationMemory,
  type SrRecommendationMemory,
} from '@/api/sr-recommendations';
import type { BaseItem, QueryResult } from '@/api/types';
import { normalizeServerUrl } from '@/lib/format';
import { normId } from '@/lib/ids';
import { logger } from '@/lib/logger';
import { getSession } from '@/store/auth';
import { useSettings } from '@/store/settings';

export const SR_SOURCE = 'jellyfy-mobile';

export type SrRecommendation = {
  trackId: string;
  score: number;
  reason: { type?: string; [key: string]: unknown };
};

export type SrRecommendationResponse = {
  requestId: string;
  modelVersion: string;
  recommendations: SrRecommendation[];
};

export type SrEventType =
  | 'PLAY_START'
  | 'PLAY_COMPLETE'
  | 'SKIP'
  | 'PAUSE'
  | 'RESUME'
  | 'REPLAY'
  | 'FAVORITE'
  | 'UNFAVORITE';

const REC_KEY = 'jellyfy.sr.recommendations';

/** Process lifetime only. A restart starts a new SR session; recommendation ids are stored separately. */
let clientSessionId: string | null = null;
let recommendationMemory: SrRecommendationMemory | null = null;
let memoryGeneration = 0;
let memoryReady: Promise<void> | null = null;

function loadRecommendationMemory(): Promise<void> {
  if (memoryReady) return memoryReady;
  const generation = memoryGeneration;
  memoryReady = (async () => {
    let stored: SrRecommendationMemory | null = null;
    try {
      stored = parseRecommendationMemory(await AsyncStorage.getItem(REC_KEY));
    } catch {
      stored = null;
    }
    if (generation !== memoryGeneration) return;
    recommendationMemory = mergeRecommendationMemory(stored, recommendationMemory, Date.now());
  })();
  return memoryReady;
}

async function persistRecommendationMemory(): Promise<void> {
  const generation = memoryGeneration;
  const snapshot = recommendationMemory;
  try {
    if (!snapshot || Object.keys(snapshot.refs).length === 0) {
      await AsyncStorage.removeItem(REC_KEY);
      return;
    }
    if (generation !== memoryGeneration) return;
    await AsyncStorage.setItem(REC_KEY, serializeRecommendationMemory(snapshot));
    if (generation !== memoryGeneration) await AsyncStorage.removeItem(REC_KEY);
  } catch {
    // A missed write only drops the link after the next process start.
  }
}

/** Drop recommendation ids on logout. The next sign-in must not inherit them. */
export function clearSrRecommendations(): void {
  memoryGeneration += 1;
  recommendationMemory = null;
  memoryReady = Promise.resolve();
  void persistRecommendationMemory();
}

export function srClientSessionId(): string {
  if (!clientSessionId) {
    try {
      clientSessionId =
        typeof Crypto.randomUUID === 'function' ? Crypto.randomUUID() : `sr-${Date.now().toString(36)}`;
    } catch {
      clientSessionId = `sr-${Date.now().toString(36)}`;
    }
  }
  return clientSessionId;
}

export function selectSrEnabled(state: { srEnabled?: boolean; srBaseUrl?: string } | null | undefined): boolean {
  return Boolean(state?.srEnabled && normalizeServerUrl(state.srBaseUrl));
}

export function isSrEnabled(): boolean {
  return selectSrEnabled(useSettings.getState());
}

export function srBaseUrl(): string {
  return normalizeServerUrl(useSettings.getState().srBaseUrl);
}

function rememberRecommendations(payload: SrRecommendationResponse) {
  const userId = getSession()?.userId;
  if (!userId) return;
  const at = Date.now();
  for (const [position, item] of payload.recommendations.entries()) {
    if (!normId(item.trackId)) continue;
    recommendationMemory = rememberTrackRecommendation(
      recommendationMemory,
      userId,
      item.trackId,
      payload.requestId,
      position,
      at,
    );
  }
  void persistRecommendationMemory();
}

export function recommendationRef(trackId: string): { requestId: string; position: number } | undefined {
  const userId = getSession()?.userId;
  if (!userId) return undefined;
  return recommendationForTrack(recommendationMemory, userId, trackId, Date.now());
}

async function srFetch<T>(path: string, init: { method?: string; body?: unknown; query?: Record<string, string | number | undefined> } = {}): Promise<T> {
  const session = getSession();
  const base = srBaseUrl();
  if (!session || !base) {
    throw new Error('Smart Recommendations is not configured');
  }
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(init.query ?? {})) {
    if (value === undefined || value === '') continue;
    qs.set(key, String(value));
  }
  const url = `${base}${path}${qs.size ? `?${qs}` : ''}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: authorizationHeader(session),
  };
  if (init.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  const { response } = await fetchWithRetry(url, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  const text = await response.text();
  const parsed = text ? (JSON.parse(text) as T) : (undefined as T);
  if (!response.ok) {
    throw new Error(`SR ${response.status}`);
  }
  return parsed;
}

export async function fetchSrHome(limit: number): Promise<SrRecommendationResponse> {
  const payload = await srFetch<SrRecommendationResponse>('/api/v1/recommendations', {
    query: { limit, sessionId: srClientSessionId() },
  });
  rememberRecommendations(payload);
  return payload;
}

export async function fetchSrRadio(kind: 'track' | 'artist' | 'album', id: string, limit = 40): Promise<SrRecommendationResponse> {
  const path =
    kind === 'artist'
      ? `/api/v1/radio/artists/${encodeURIComponent(id)}`
      : kind === 'album'
        ? `/api/v1/radio/albums/${encodeURIComponent(id)}`
        : `/api/v1/radio/tracks/${encodeURIComponent(id)}`;
  const payload = await srFetch<SrRecommendationResponse>(path, {
    query: { limit, sessionId: srClientSessionId() },
  });
  rememberRecommendations(payload);
  return payload;
}

export async function fetchSrNext(currentTrackId: string, limit = 20): Promise<SrRecommendationResponse> {
  const payload = await srFetch<SrRecommendationResponse>('/api/v1/recommendations/next', {
    method: 'POST',
    body: {
      sessionId: srClientSessionId(),
      currentTrackId,
      limit,
    },
  });
  rememberRecommendations(payload);
  return payload;
}

export async function hydrateSrTracks(session: Session, payload: SrRecommendationResponse): Promise<BaseItem[]> {
  const ids = payload.recommendations.map((item) => item.trackId).filter(Boolean);
  if (!ids.length) return [];
  const api = createApi(session);
  const result: QueryResult = await api.items({
    ids,
    includeItemTypes: ['Audio'],
    limit: ids.length,
  });
  const byId = new Map((result.items ?? []).map((item) => [normId(item.id), item]));
  return ids.map((id) => byId.get(normId(id))).filter((item): item is BaseItem => Boolean(item));
}

export async function postSrEvent(input: {
  eventType: SrEventType;
  trackId: string;
  positionMs?: number;
  durationMs?: number;
  userId: string;
}): Promise<void> {
  if (!isSrEnabled()) return;
  await loadRecommendationMemory();
  const rec = recommendationRef(input.trackId);
  await srFetch('/api/v1/events', {
    method: 'POST',
    body: {
      eventId: typeof Crypto.randomUUID === 'function' ? Crypto.randomUUID() : `evt-${Date.now()}`,
      eventType: input.eventType,
      occurredAt: new Date().toISOString(),
      userId: input.userId,
      sessionId: srClientSessionId(),
      trackId: input.trackId,
      source: SR_SOURCE,
      positionMs: input.positionMs !== undefined ? Math.round(input.positionMs) : undefined,
      durationMs: input.durationMs !== undefined ? Math.round(input.durationMs) : undefined,
      recommendation: rec ? { requestId: rec.requestId, position: rec.position } : undefined,
    },
  });
}

export function postSrEventSafe(input: {
  eventType: SrEventType;
  trackId: string;
  positionMs?: number;
  durationMs?: number;
}): void {
  const session = getSession();
  if (!session || !isSrEnabled()) return;
  void postSrEvent({ ...input, userId: session.userId }).catch((err) => {
    // Plugin must not break playback, but a swallowed 400 hid missing SKIP.
    logger.warn('SR event failed', { eventType: input.eventType, trackId: input.trackId, error: err });
  });
}
