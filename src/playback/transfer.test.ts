import { describe, expect, it } from 'vitest';

import { parseRemoteMessage } from './remote-commands';
import { handoffMatches, refsOf, stillSameQueue, takeoverPlan, withRefs, type Handoff } from './transfer';

const handoff: Handoff = {
  srSessionId: 'sess-1',
  startItemId: 'AB-CD',
  started: true,
  contextId: 'radio:artist-1',
  continueWithSr: true,
  refs: {},
};

describe('transfer handoff', () => {
  it('arrives as a SendString command and matches the Play it precedes', () => {
    const cmd = parseRemoteMessage({
      MessageType: 'GeneralCommand',
      Data: { Name: 'SendString', Arguments: { JellyfyHandoff: JSON.stringify(handoff) } },
    });
    expect(cmd).toEqual({ kind: 'handoff', handoff: { ...handoff, shuffle: false, reorder: false } });
    expect(handoffMatches(handoff, 'abcd')).toBe(true);
    expect(handoffMatches(handoff, 'other')).toBe(false);
  });

  it('ignores SendString from other clients', () => {
    const send = (Arguments: Record<string, string>) =>
      parseRemoteMessage({ MessageType: 'GeneralCommand', Data: { Name: 'SendString', Arguments } });
    expect(send({ String: 'hello' })).toBeNull();
    expect(send({ JellyfyHandoff: '{broken' })).toBeNull();
  });

  it('carries recommendation attribution across to the reloaded tracks', () => {
    const srRef = { requestId: 'req', position: 3, at: 10 };
    const refs = refsOf([{ id: 'A-1', srRef }, { id: 'b2' }, { id: 'c3', srRef }], ['a1', 'b2']);
    expect(withRefs([{ id: 'a1' }, { id: 'b2' }], refs)).toEqual([{ id: 'a1', srRef }, { id: 'b2' }]);
  });

  it('takes over its own copy of the transferred track without a skip or a second start', () => {
    const plan = (patch: Partial<Parameters<typeof takeoverPlan>[0]>) =>
      takeoverPlan({ handoff, localId: 'abcd', localPlaying: true, localStarted: true, ...patch });
    expect(plan({ handoff: { ...handoff, started: false } })).toEqual({ release: true, started: true });
    expect(plan({ localId: 'other' })).toEqual({ release: false, started: true });
    // A plain Jellyfin client replaying the current track is a real skip and restart.
    expect(plan({ handoff: null })).toEqual({ release: false, started: false });
    expect(plan({ handoff: null, localPlaying: false })).toEqual({ release: true, started: false });
  });

  it('keeps the context on take-back only while the other device plays that queue', () => {
    expect(stillSameQueue(['a', 'b', 'c', 'd'], ['a', 'b'])).toBe(true);
    expect(stillSameQueue(['x', 'y'], ['a', 'b'])).toBe(false);
    expect(stillSameQueue(['a'], undefined)).toBe(false);
  });
});
