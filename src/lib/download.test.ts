import { describe, expect, it } from 'vitest';

import type { BaseItem } from '@/api/types';
import {
  audioExtension,
  DownloadCancelledError,
  downloadBatchMessage,
  downloadErrorMessage,
  downloadFileName,
  formatBytes,
  isDownloadCancelled,
  itemFromDownload,
  tracksToSave,
} from '@/lib/download';

const track = (partial: Partial<BaseItem> & { id: string }): BaseItem => ({
  type: 'Audio',
  ...partial,
});

describe('audio file names', () => {
  it('keeps a known container and maps ALAC onto m4a', () => {
    expect(audioExtension('FLAC')).toBe('flac');
    expect(audioExtension('alac')).toBe('m4a');
    expect(audioExtension('mp3, junk')).toBe('mp3');
    expect(audioExtension('../mp3')).toBe('mp3');
  });

  it('falls back when the container is missing or not audio', () => {
    expect(audioExtension(null)).toBe('audio');
    expect(audioExtension('exe')).toBe('audio');
    expect(audioExtension('')).toBe('audio');
  });

  it('builds a name that stays inside the downloads folder', () => {
    expect(downloadFileName('abc-1', 'flac')).toBe('abc-1.flac');
    expect(downloadFileName('abc-1', 'jpg')).toBe('abc-1.jpg');
    expect(downloadFileName('ab/c', 'mp3')).toBe('abc.mp3');
    expect(downloadFileName('id', 'not-audio')).toBe('id.audio');
    expect(() => downloadFileName('../', 'mp3')).toThrow('Could not download.');
  });
});

describe('download messages', () => {
  it('keeps known sentences and drops anything that could carry a URL or token', () => {
    expect(downloadErrorMessage(new Error('Not signed in.'))).toBe('You are not signed in.');
    expect(downloadErrorMessage(new Error('https://jellyfin.example/Items/1/Download?api_key=secret'))).toBe(
      'Could not download.'
    );
    expect(downloadErrorMessage(new Error('UnableToDownload Authorization: MediaBrowser Token="x"'))).toBe(
      'Could not download.'
    );
    expect(downloadErrorMessage('nope')).toBe('Could not download.');
  });

  it('summarizes a collection without counts that hide a total failure', () => {
    expect(downloadBatchMessage({ saved: 0, skipped: 0, failed: 0 })).toBe('Nothing to download.');
    expect(downloadBatchMessage({ saved: 0, skipped: 4, failed: 0 })).toBe('Already downloaded');
    expect(downloadBatchMessage({ saved: 1, skipped: 0, failed: 0 })).toBe('Downloaded');
    expect(downloadBatchMessage({ saved: 3, skipped: 1, failed: 0 })).toBe('Downloaded 3 songs');
    expect(downloadBatchMessage({ saved: 2, skipped: 0, failed: 1 })).toBe('Downloaded 2 songs. 1 failed.');
    expect(downloadBatchMessage({ saved: 0, skipped: 1, failed: 2 })).toBe('Could not download.');
    expect(downloadBatchMessage({ saved: 0, skipped: 0, failed: 0, cancelled: 2 })).toBe('Download cancelled.');
    expect(downloadBatchMessage({ saved: 1, skipped: 0, failed: 0, cancelled: 1 })).toBe('Downloaded');
  });

  it('treats a removed in-flight save as a cancel, not a failure sentence', () => {
    const error = new DownloadCancelledError();
    expect(isDownloadCancelled(error)).toBe(true);
    expect(isDownloadCancelled(new Error('Could not download.'))).toBe(false);
    expect(downloadErrorMessage(error)).toBe('Could not download.');
  });
});

describe('tracksToSave', () => {
  it('skips collections, blocked items, duplicates, and files already stored', () => {
    const album = track({ id: 'album', type: 'MusicAlbum' });
    const blocked = track({ id: 'no', canDownload: false });
    const done = track({ id: 'done' });
    const next = track({ id: 'next' });
    const plan = tracksToSave([album, blocked, done, next, next], (id) => id === 'done');
    expect(plan.todo.map((item) => item.id)).toEqual(['next']);
    expect(plan.skipped).toBe(1);
  });
});

describe('itemFromDownload', () => {
  it('keeps the artist id so now playing can open the artist', () => {
    const item = itemFromDownload({
      id: 't1',
      name: 'Jefe',
      artists: ['Ninho'],
      artistId: 'artist-1',
    });
    expect(item.artistItems?.[0]?.id).toBe('artist-1');
    expect(item.albumArtists?.[0]?.name).toBe('Ninho');
    expect(item.type).toBe('Audio');
  });

  it('leaves the artist as a name when the save has no id', () => {
    const item = itemFromDownload({ id: 't1', name: 'Jefe', artists: ['Ninho'] });
    expect(item.artistItems).toBeUndefined();
    expect(item.artists).toEqual(['Ninho']);
  });
});

describe('formatBytes', () => {
  it('formats a file size and hides an unknown one', () => {
    expect(formatBytes(undefined)).toBe('');
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('2 KB');
    expect(formatBytes(5.5 * 1024 * 1024)).toBe('5.5 MB');
  });
});
