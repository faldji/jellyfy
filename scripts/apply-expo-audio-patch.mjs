/**
 * expo-audio 57.0.5 lock screen is play/pause and optional ±10s.
 * The patch adds next, previous, shuffle, and repeat so the engine owns the queue.
 * Rebuild the dev client after this runs. Expo Go does not compile it.
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const markerFile = 'node_modules/expo-audio/ios/MediaController.swift';
const pkgFile = 'node_modules/expo-audio/package.json';
const patchFile = 'patches/expo-audio+57.0.5.patch';

if (!existsSync(pkgFile) || !existsSync(markerFile)) {
  process.exit(0);
}

const version = JSON.parse(readFileSync(pkgFile, 'utf8')).version;
if (version !== '57.0.5') {
  console.warn(
    `expo-audio ${version} does not match patches/expo-audio+57.0.5.patch. Lock-screen next and previous stay unavailable until the patch is updated.`
  );
  process.exit(0);
}

const source = readFileSync(markerFile, 'utf8');
if (source.includes('onRemoteShuffle')) {
  process.exit(0);
}

function applyWith(command, args) {
  return spawnSync(command, args, { stdio: 'inherit' });
}

// Git for Windows resolves "/dev/null" in a new-file hunk to "dev/null".
const nullDir = 'dev';
const nullFile = 'dev/null';
const createdNull = !existsSync(nullFile);
if (createdNull) {
  mkdirSync(nullDir, { recursive: true });
  writeFileSync(nullFile, '');
}
const git = applyWith('git', ['apply', '--ignore-whitespace', patchFile]);
if (createdNull) rmSync(nullDir, { recursive: true, force: true });
const result = git.status === 0 ? git : applyWith('patch', ['-p1', '--forward', '--batch', '--input', patchFile]);
if (result.status !== 0) {
  console.error('Failed to apply the expo-audio lock-screen patch.');
  process.exit(result.status ?? 1);
}
