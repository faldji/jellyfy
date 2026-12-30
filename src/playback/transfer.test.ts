import { describe, expect, it } from 'vitest';

import { parseRemoteMessage } from './remote-commands';
import { handoffMatches, refsOf, stillSameQueue, withRefs, type Handoff } from './transfer';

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
    expect(cmd).toEqual({ kind: 'handoff', handoff });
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

  it('keeps the context on take-back only while the other device plays that queue', () => {
    expect(stillSameQueue(['a', 'b', 'c', 'd'], ['a', 'b'])).toBe(true);
    expect(stillSameQueue(['x', 'y'], ['a', 'b'])).toBe(false);
    expect(stillSameQueue(['a'], undefined)).toBe(false);
  });
});
