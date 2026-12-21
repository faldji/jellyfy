import { describe, expect, it } from 'vitest';

import { columnAfterBand, webShell } from '@/lib/web-shell';

describe('web shell', () => {
  it('keeps phones on the native chrome at any width', () => {
    expect(webShell('ios', 1400)).toBe('native');
    expect(webShell('android', 400)).toBe('native');
  });

  it('uses the phone chrome under 900 and the desktop chrome from 900', () => {
    expect(webShell('web', 899)).toBe('phone');
    expect(webShell('web', Number.NaN)).toBe('phone');
    expect(webShell('web', 900)).toBe('desk');
    expect(webShell('web', 1099)).toBe('desk');
  });

  it('opens the wide shell at 1100', () => {
    expect(webShell('web', 1100)).toBe('wide');
    expect(webShell('web', 1600)).toBe('wide');
  });

  it('resets the column when the band changes and keeps a toggle inside a band', () => {
    expect(columnAfterBand('wide', null, 'closed')).toBe('queue');
    expect(columnAfterBand('desk', null, 'queue')).toBe('closed');
    expect(columnAfterBand('wide', 'desk', 'lyrics')).toBe('queue');
    expect(columnAfterBand('desk', 'wide', 'queue')).toBe('closed');
    expect(columnAfterBand('desk', 'desk', 'lyrics')).toBe('lyrics');
    expect(columnAfterBand('wide', 'wide', 'closed')).toBe('closed');
  });
});
