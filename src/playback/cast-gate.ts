export type CastAction = 'toggle' | 'pause' | 'resume' | 'next' | 'previous' | 'seek';

type Gate = {
  active: () => boolean;
  handle: (action: CastAction, seconds?: number) => void;
};

let gate: Gate | null = null;

/** The engine calls this so lock-screen and media keys follow the cast target. */
export function setCastGate(next: Gate | null) {
  gate = next;
}

export function castTakes(action: CastAction, seconds?: number): boolean {
  if (!gate?.active()) return false;
  gate.handle(action, seconds);
  return true;
}
