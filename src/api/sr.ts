/** Jellyfy SR plugin client. Unused unless the user enabled SR and set a URL. */

import * as Crypto from 'expo-crypto';

import { authorizationHeader, fetchWithRetry, type Session } from '@/api/client';
import { createApi } from '@/api/jellyfin';
import { orderRecommended, recommendationRef, takeNewDisplays } from '@/api/sr-attribution';
import type { BaseItem, QueryResult } from '@/api/types';
import { normalizeServerUrl } from '@/lib/format';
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

/** Process lifetime only. A restart starts a new SR session. */
let clientSessionId: string | null = null;
/** The session of a listen transferred here, until something else is started. */
let adoptedSessionId: string | null = null;
/** A track replaced by a queue change can report its leave afterwards; it keeps its session. */
let leaving: { trackId: string; sessionId: string } | null = null;

export function adoptSrSession(sessionId: string | null, leavingTrackId?: string | null): void {
  const previous = srClientSessionId();
  adoptedSessionId = sessionId;
  leaving = leavingTrackId && srClientSessionId() !== previous ? { trackId: leavingTrackId, sessionId: previous } : null;
}

function eventSessionId(eventType: SrEventType, trackId: string): string {
  if (leaving?.trackId !== trackId || (eventType !== 'SKIP' && eventType !== 'PLAY_COMPLETE')) {
    return srClientSessionId();
  }
  const { sessionId } = leaving;
  leaving = null;
  return sessionId;
}

export function srClientSessionId(): string {
  if (adoptedSessionId) return adoptedSessionId;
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
  return srFetch<SrRecommendationResponse>('/api/v1/recommendations', {
    query: { limit, sessionId: srClientSessionId() },
  });
}

export async function fetchSrRadio(
  kind: 'track' | 'artist' | 'album',
  id: string,
  limit = 40,
  currentTrackId?: string,
): Promise<SrRecommendationResponse> {
  const path =
    kind === 'artist'
      ? `/api/v1/radio/artists/${encodeURIComponent(id)}`
      : kind === 'album'
        ? `/api/v1/radio/albums/${encodeURIComponent(id)}`
        : `/api/v1/radio/tracks/${encodeURIComponent(id)}`;
  return srFetch<SrRecommendationResponse>(path, {
    query: { limit, sessionId: srClientSessionId(), currentTrackId },
  });
}

export async function fetchSrSearch(query: string, limit = 40): Promise<SrRecommendationResponse> {
  return srFetch<SrRecommendationResponse>('/api/v1/recommendations/search', {
    query: { query, limit, sessionId: srClientSessionId() },
  });
}

export type SrModelStatus = 'ok' | 'baseline' | 'degraded';

export type SrHealth = { status?: string; modelStatus?: SrModelStatus | string; [key: string]: unknown };

/** `/health` is unversioned. */
export async function fetchSrHealth(): Promise<SrHealth> {
  return srFetch<SrHealth>('/health');
}

/** Admin only: how a recommendation request was built. Shape is server-defined. */
export async function fetchSrDebug(requestId: string): Promise<unknown> {
  return srFetch<unknown>(`/api/v1/debug/recommendations/${encodeURIComponent(requestId)}`);
}

export async function fetchSrNext(currentTrackId: string, limit = 20): Promise<SrRecommendationResponse> {
  return srFetch<SrRecommendationResponse>('/api/v1/recommendations/next', {
    method: 'POST',
    body: {
      sessionId: srClientSessionId(),
      currentTrackId,
      limit,
    },
  });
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
  return orderRecommended(payload, result.items ?? [], Date.now());
}

export async function postSrEvent(input: {
  eventType: SrEventType;
  item: Pick<BaseItem, 'id' | 'srRef'>;
  positionMs?: number;
  durationMs?: number;
  userId: string;
}): Promise<void> {
  if (!isSrEnabled()) return;
  const rec = recommendationRef(input.item, Date.now());
  await srFetch('/api/v1/events', {
    method: 'POST',
    body: {
      eventId: typeof Crypto.randomUUID === 'function' ? Crypto.randomUUID() : `evt-${Date.now()}`,
      eventType: input.eventType,
      occurredAt: new Date().toISOString(),
      userId: input.userId,
      sessionId: eventSessionId(input.eventType, input.item.id),
      trackId: input.item.id,
      source: SR_SOURCE,
      positionMs: input.positionMs !== undefined ? Math.round(input.positionMs) : undefined,
      durationMs: input.durationMs !== undefined ? Math.round(input.durationMs) : undefined,
      recommendation: rec,
      // Tells the server that a missing `recommendation` means the play had none.
      context: { attribution: 'explicit' },
    },
  });
}

const reportedDisplays = new Set<string>();

/** Tell SR which recommendations were actually on screen; unseen ones are not learned from. */
export function postSrDisplayedSafe(items: Pick<BaseItem, 'srRef'>[]): void {
  if (!getSession() || !isSrEnabled()) return;
  for (const [requestId, positions] of takeNewDisplays(items, reportedDisplays, Date.now())) {
    void srFetch(`/api/v1/recommendations/${encodeURIComponent(requestId)}/displayed`, {
      method: 'POST',
      body: { positions },
    }).catch((err) => {
      for (const position of positions) reportedDisplays.delete(`${requestId}:${position}`);
      logger.warn('SR display report failed', { requestId, error: err });
    });
  }
}

export function postSrEventSafe(input: {
  eventType: SrEventType;
  item: Pick<BaseItem, 'id' | 'srRef'>;
  positionMs?: number;
  durationMs?: number;
}): void {
  const session = getSession();
  if (!session || !isSrEnabled()) return;
  void postSrEvent({ ...input, userId: session.userId }).catch((err) => {
    // Plugin must not break playback, but a swallowed 400 hid missing SKIP.
    logger.warn('SR event failed', { eventType: input.eventType, trackId: input.item.id, error: err });
  });
}
