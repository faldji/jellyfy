/** Timing shared by the phone and web marquees. */
export const MARQUEE = {
  msPerPx: 58,
  /** Time to reach full speed, and to stop. */
  rampMs: 600,
  minTravelMs: 2500,
  holdStartMs: 6000,
  holdEndMs: 2000,
  /** Extra travel so the last glyph clears the edge. */
  gapPx: 10,
};

/** One leg's duration. The ramps are added so the middle runs at `msPerPx`. */
export function travelMs(distance: number): number {
  return Math.max(MARQUEE.minTravelMs, Math.round(distance * MARQUEE.msPerPx + MARQUEE.rampMs));
}

/** Share of a leg spent in each ramp. */
export function rampShare(travel: number): number {
  return Math.min(0.25, MARQUEE.rampMs / travel);
}

/** Constant speed with a soft start and stop: progress 0..1 at time 0..1. */
export function marqueeEase(t: number, ramp: number): number {
  'worklet';
  const speed = 1 / (1 - ramp);
  if (t < ramp) return (speed * t * t) / (2 * ramp);
  if (t > 1 - ramp) return 1 - (speed * (1 - t) * (1 - t)) / (2 * ramp);
  return speed * (t - ramp / 2);
}

/**
 * Hold, move out, hold, move back, repeat. Only timers run during a hold.
 * Returns a function that stops the cycle.
 */
export function runMarquee(travel: number, move: (out: boolean) => void): () => void {
  let timer: ReturnType<typeof setTimeout>;
  const wait = (out: boolean, ms: number) => {
    timer = setTimeout(() => {
      move(out);
      wait(!out, travel + (out ? MARQUEE.holdEndMs : MARQUEE.holdStartMs));
    }, ms);
  };
  wait(true, MARQUEE.holdStartMs);
  return () => clearTimeout(timer);
}
