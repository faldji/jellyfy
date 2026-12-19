/**
 * Stock expo-audio 58.0.12 lock screen is play/pause, next and previous
 * when the playable supports them, and optional ±10s.
 * The patch keeps the queue in the engine: shuffle, repeat, injected duration,
 * and a seek that reopens a transcode instead of moving the player clock.
 * Rebuild the iOS dev client after this runs. Expo Go does not compile it.
 */
import { readFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const markerFile = 'node_modules/expo-audio/ios/MediaController.swift';
const pkgFile = 'node_modules/expo-audio/package.json';
const patchFile = 'patches/expo-audio+58.0.12.patch';

if (!existsSync(pkgFile) || !existsSync(markerFile)) {
  process.exit(0);
}

const version = JSON.parse(readFileSync(pkgFile, 'utf8')).version;
if (version !== '58.0.12') {
  console.warn(
    `expo-audio ${version} does not match patches/expo-audio+58.0.12.patch. Lock-screen shuffle, repeat, and transcode seek stay unavailable until the patch is updated.`
  );
  process.exit(0);
}

const source = readFileSync(markerFile, 'utf8');
if (source.includes('func updateTransport')) {
  process.exit(0);
}

function applyWith(command, args) {
  return spawnSync(command, args, { stdio: 'inherit' });
}

const git = applyWith('git', ['apply', '--ignore-whitespace', patchFile]);
const result = git.status === 0 ? git : applyWith('patch', ['-p1', '--forward', '--batch', '--input', patchFile]);
if (result.status !== 0) {
  console.error('Failed to apply the expo-audio lock-screen patch.');
  process.exit(result.status ?? 1);
}
