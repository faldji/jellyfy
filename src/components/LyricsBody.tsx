import { useEffect, useMemo, useRef } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';

import { useLyrics } from '@/api/hooks';
import type { LyricDto } from '@/api/types';
import { spacing } from '@/constants/theme';
import { usePlayer } from '@/store/player';
import { useColors } from '@/theme/useColors';

function lyricUnit(starts: number[]): 'ticks' | 'ms' | 's' {
  const positive = starts.filter((value) => value > 0);
  if (!positive.length) return 's';
  const max = Math.max(...positive);
  if (max >= 10_000_000) return 'ticks';
  if (max > 1_000) return 'ms';
  return 's';
}

function lyricStartSeconds(start: number | undefined, unit: 'ticks' | 'ms' | 's'): number {
  if (!start || start < 0) return 0;
  if (unit === 'ticks') return start / 10_000_000;
  if (unit === 'ms') return start / 1_000;
  return start;
}

function linesFromDto(data?: LyricDto | null): { text: string; at: number; index: number }[] {
  const raw = data?.lyrics ?? [];
  const unit = lyricUnit(raw.map((line) => line.start ?? 0));
  const out: { text: string; at: number }[] = [];
  for (const line of raw) {
    const chunk = typeof line.text === 'string' ? line.text : '';
    const at = lyricStartSeconds(line.start, unit);
    for (const part of chunk.split(/\r?\n/)) {
      const text = part.trim();
      if (text) out.push({ text, at });
    }
  }
  return out.map((line, index) => ({ ...line, index }));
}

type Props = {
  active: boolean;
  /** Sheet text sits on the cover wash. Plain text sits on the page. */
  variant?: 'sheet' | 'plain';
};

export function LyricsBody({ active, variant = 'plain' }: Props) {
  const current = usePlayer((s) => s.current);
  const position = usePlayer((s) => s.position);
  const lyrics = useLyrics(current?.id, Boolean(current && active));
  const c = useColors();
  const scrollRef = useRef<ScrollViewInstance>(null);
  const lineYs = useRef<Record<number, number>>({});
  const follow = useRef(true);
  const activeRef = useRef(-1);
  const resumeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sheet = variant === 'sheet';
  const activeColor = sheet ? '#fff' : c.text;
  const idleColor = sheet ? 'rgba(255,255,255,0.45)' : c.textMuted;
  const messageColor = sheet ? 'rgba(255,255,255,0.85)' : c.textSub;

  const trackId = current?.id;
  const lines = useMemo(() => linesFromDto(lyrics.data), [lyrics.data]);
  const synced = lines.some((line) => line.at > 0);
  const activeIndex = useMemo(() => {
    if (!synced) return -1;
    let index = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].at <= position + 0.05) index = i;
      else break;
    }
    return index;
  }, [lines, position, synced]);

  activeRef.current = activeIndex;

  const jumpTo = (index: number) => {
    const y = lineYs.current[index];
    if (y == null) return;
    scrollRef.current?.scrollTo({ y: Math.max(0, y - 120), animated: true });
  };

  const clearResume = () => {
    if (!resumeTimer.current) return;
    clearTimeout(resumeTimer.current);
    resumeTimer.current = null;
  };

  const pauseFollow = () => {
    follow.current = false;
    clearResume();
  };

  const scheduleResume = () => {
    clearResume();
    resumeTimer.current = setTimeout(() => {
      follow.current = true;
      jumpTo(activeRef.current);
    }, 2500);
  };

  useEffect(() => () => clearResume(), []);

  useEffect(() => {
    lineYs.current = {};
    follow.current = true;
    clearResume();
  }, [trackId]);

  useEffect(() => {
    if (!follow.current || !active || activeIndex < 0) return;
    jumpTo(activeIndex);
  }, [active, activeIndex]);

  if (!current) return null;

  const loading = lyrics.isLoading || (lyrics.isFetching && !lyrics.data);
  const empty = !loading && (lyrics.isError || lines.length === 0);

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={activeColor} />
        <Text style={[styles.message, { color: messageColor }]}>Loading lyrics…</Text>
      </View>
    );
  }
  if (empty) {
    return (
      <View style={styles.center}>
        <Text style={[styles.message, { color: messageColor }]}>No lyrics for this track</Text>
      </View>
    );
  }

  return (
    <View style={styles.fill}>
      <ScrollView
        ref={scrollRef}
        style={styles.fill}
        onScrollBeginDrag={pauseFollow}
        onScrollEndDrag={scheduleResume}
        onMomentumScrollEnd={scheduleResume}
        contentContainerStyle={styles.lines}>
        {lines.map((line) => (
          <Text
            key={`${trackId}-${line.index}`}
            onLayout={(event) => {
              lineYs.current[line.index] = event.nativeEvent.layout.y;
            }}
            style={[styles.line, { color: line.index === activeIndex ? activeColor : idleColor }]}>
            {line.text}
          </Text>
        ))}
      </ScrollView>
      <Text style={[styles.hint, { color: sheet ? 'rgba(255,255,255,0.7)' : c.textMuted }]}>
        {synced ? 'Synced lyrics' : 'Lyrics'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xl, gap: 12 },
  message: { fontSize: 16, fontWeight: '700', textAlign: 'center' },
  lines: { paddingHorizontal: spacing.lg, paddingBottom: 32, gap: 16 },
  line: { fontSize: 22, fontWeight: '800', lineHeight: 30 },
  hint: { textAlign: 'center', fontSize: 12, marginTop: 8, marginBottom: 8 },
});
