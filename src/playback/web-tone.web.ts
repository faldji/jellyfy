import type { AudioPlayer } from 'expo-audio';
import { getAudioContext } from 'expo-audio/build/AudioUtils.web';

import { EQ_FREQUENCIES, clampVolume, normalizeBands, type PlaybackTone } from '@/playback/eq';

type WebAudioPlayer = AudioPlayer & {
  media?: HTMLAudioElement;
  sourceNode?: MediaElementAudioSourceNode | null;
  analyser?: AnalyserNode | null;
  setAudioSamplingEnabled: (enabled: boolean) => void;
};

type Graph = {
  media: HTMLAudioElement;
  filters: BiquadFilterNode[];
  gain: GainNode;
};

const wrapped = new WeakSet<WebAudioPlayer>();
let desiredVolume = 1;
let desiredEq: PlaybackTone = { enabled: false, bands: EQ_FREQUENCIES.map(() => 0) };
let graph: Graph | null = null;

function needsGraph(): boolean {
  return desiredVolume < 0.999 || desiredEq.enabled;
}

function disconnect(node: AudioNode) {
  try {
    node.disconnect();
  } catch {
    // A node with no outputs throws in some browsers.
  }
}

function canAttach(media: HTMLAudioElement): boolean {
  const src = media.currentSrc || media.src || '';
  if (!src) return false;
  if (src.startsWith('blob:') || src.startsWith('data:')) return true;
  try {
    return new URL(src, window.location.href).origin === window.location.origin;
  } catch {
    return false;
  }
}

function sourceFor(player: WebAudioPlayer, media: HTMLAudioElement): MediaElementAudioSourceNode | null {
  const existing = player.sourceNode;
  if (existing && existing.mediaElement === media) return existing;
  if (!canAttach(media)) return null;
  try {
    const ctx = existing?.context instanceof AudioContext ? existing.context : getAudioContext();
    const created = ctx.createMediaElementSource(media);
    player.sourceNode = created;
    return created;
  } catch {
    return null;
  }
}

function paint(player: WebAudioPlayer) {
  const media = player.media;
  if (!media) return;
  if (!needsGraph() && !graph) {
    media.volume = desiredVolume;
    return;
  }

  const source = sourceFor(player, media);
  if (!source) {
    media.volume = desiredVolume;
    return;
  }
  const ctx = source.context;
  if (!(ctx instanceof AudioContext)) return;
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);

  if (!graph || graph.media !== media) {
    if (graph) {
      disconnect(graph.gain);
      graph.filters.forEach(disconnect);
    }
    const filters = EQ_FREQUENCIES.map((hz) => {
      const node = ctx.createBiquadFilter();
      node.type = 'peaking';
      node.frequency.value = hz;
      node.Q.value = Math.SQRT2;
      node.gain.value = 0;
      return node;
    });
    const gain = ctx.createGain();
    gain.gain.value = desiredVolume;
    graph = { media, filters, gain };
  }

  disconnect(source);
  let head: AudioNode = source;
  for (const filter of graph.filters) {
    disconnect(filter);
    head.connect(filter);
    head = filter;
  }
  disconnect(graph.gain);
  head.connect(graph.gain);
  if (player.analyser) graph.gain.connect(player.analyser);
  else graph.gain.connect(ctx.destination);

  const gains = desiredEq.enabled ? normalizeBands(desiredEq.bands) : EQ_FREQUENCIES.map(() => 0);
  graph.filters.forEach((filter, index) => {
    filter.gain.value = gains[index] ?? 0;
  });
  graph.gain.gain.value = desiredVolume;
  // The gain node is the volume. Leaving the element at 1 avoids applying it twice.
  media.volume = 1;
}

function bind(player: WebAudioPlayer) {
  if (wrapped.has(player) || typeof player.setAudioSamplingEnabled !== 'function') return;
  const original = player.setAudioSamplingEnabled.bind(player);
  player.setAudioSamplingEnabled = (enabled: boolean) => {
    original(enabled);
    paint(player);
  };
  wrapped.add(player);
}

/** Volume and EQ for the web player. The graph is attached only after the user leaves unity gain or enables EQ. */
export function applyWebTone(player: AudioPlayer, volume: number, eq: PlaybackTone) {
  desiredVolume = clampVolume(volume);
  desiredEq = { enabled: Boolean(eq.enabled), bands: normalizeBands(eq.bands) };
  const raw = player as WebAudioPlayer;
  try {
    bind(raw);
    paint(raw);
  } catch {
    if (raw.media) raw.media.volume = desiredVolume;
  }
}

export function resumeWebTone(): Promise<void> {
  const ctx = graph?.gain.context;
  if (!(ctx instanceof AudioContext) || ctx.state === 'running') return Promise.resolve();
  return ctx.resume().then(
    () => undefined,
    () => undefined
  );
}
