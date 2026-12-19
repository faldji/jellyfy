# Android playback

Release notes for the Media3 player. ADR-0008 is the decision. This file is the migration record.

## Architecture

```mermaid
flowchart LR
  UI["Screens via usePlayer"] --> Client["engine.android.ts"]
  Client -->|"setQueue and commands"| Runtime["PlaybackRuntime"]
  Runtime --> Player["ExoPlayer playlist"]
  Runtime --> Session["MediaSession"]
  Session --> System["Lock screen, notification, headset"]
  Runtime --> Report["JellyfinReporter"]
  Report --> Jellyfin["Jellyfin /Sessions"]
  Client -->|"catalog, SR, UI"| Jellyfin
  Player -->|"events"| Client
```

| Concern | Owner |
| --- | --- |
| Playlist, index, playhead, shuffle, repeat, speed | `PlaybackRuntime` |
| Audio focus, noisy-audio pause, wake lock | ExoPlayer |
| Lock screen, notification, Bluetooth, headset | `MediaSession` |
| Jellyfin Playing / Progress / Stopped | `JellyfinReporter` while the service is alive |
| Queue construction, downloads, quality, Smart Recommendations | JavaScript |
| UI | `usePlayer` mirror |

The native service can play an album through to the end with no JavaScript callback. ExoPlayer moves to the next `MediaItem` on its own. Smart Recommendations only append after an `ended` event reaches JS. That extension does not run when the runtime is gone.

In-app Next on repeat-one seeks to 0. Lock-screen Next skips even on repeat-one. Previous seeks to 0 when the wall clock is past 3 seconds, otherwise it moves to the previous item, wrapping only on repeat-all.

Shuffle reorders the Media3 playlist by moving items already in it. Turning shuffle on puts the current item first and shuffles the rest. Turning it off restores source order. The current item is not replaced, so its source and playhead stay. `shuffleModeEnabled` stays false so the current index matches play order. The session still reports the app's shuffle flag.

## Dependency report

| Piece | Choice |
| --- | --- |
| Expo SDK | Stays 57. Not upgraded. |
| React Native | Stays 0.86.3. |
| Media3 | `1.11.1` in `modules/jellyfy-playback` only (`exoplayer`, `session`, `datasource`). |
| `expo-audio` | Still a dependency for iOS and web. Android autolinking excludes it. `buildFromSource` was removed. |
| HTTP | `DefaultHttpDataSource` for audio. `HttpURLConnection` for reporting. OkHttp was not added. |
| Android Auto library | Not added. |

`app.json` sets the expo-audio plugin `enableBackgroundPlayback` to false. iOS background audio remains `UIBackgroundModes: audio` plus `setAudioModeAsync` in the iOS engine. `postinstall` still applies `patches/expo-audio+57.0.5.patch` for iOS. On Windows, Git for Windows cannot open `/dev/null` in that patch, so the script creates a temporary empty `dev/null`, runs `git apply --ignore-whitespace`, and deletes it.

## Migration summary

1. The Android client sends one playlist. It does not replace the current URL on each transition.
2. Reconnect reads the native snapshot. A non-empty native queue wins over AsyncStorage. A cold process restores the persisted queue paused.
3. Logout calls `requestStop()`, and the service releases the player only on that path. Losing the React Native activity only drops the JS event listener.
4. Quality changes and new downloads rewrite upcoming items. The current item is reopened with a new play session and the current wall position.
5. The iOS engine was not replaced. It gained `playbackSpeed` on the snapshot so the now-playing control typechecks on every platform.

## Changed files

| Path | Role |
| --- | --- |
| `modules/jellyfy-playback/**` | Media3 service, reporter, Expo module |
| `src/playback/engine.android.ts` | Android `playback` singleton |
| `src/playback/engine-android.ts` | Client |
| `src/playback/native-port.ts` | Lazy native module |
| `src/playback/android-plan.ts` | Event reduction and SR effects |
| `src/playback/android-queue.ts` | Stream target and event parsing |
| `src/playback/queue-order.ts`, `catalog.ts`, `engine-types.ts` | Shared decisions |
| `src/playback/engine.ts` | iOS/web speed only |
| `src/playback/report.ts` | Shared progress gap |
| `src/store/player.ts`, `src/app/(app)/player.tsx` | Speed control |
| `src/api/client.ts` | `notifyUnauthorized()` |
| `package.json`, `app.json` | Unlink expo-audio on Android; do not register its media service |
| `scripts/apply-expo-audio-patch.mjs` | Apply the iOS patch without a `patch` binary |
| `.github/workflows/ci.yml` | `npm test` and `tsc` |

## Tests

CI runs `npm test` and `npm run typecheck`. Those tests cover queue math, the native-event reducer, stream-target selection, progress dedupe, and the iOS/web helpers. They do not construct ExoPlayer, and they do not build an APK.

## Known limitations

- Force-stop and process death stop audio. After the process is created again, the queue restores paused.
- Media3's idle foreground timeout stays at its default of 10 minutes after pause. A paused notification can then be eligible for removal under Doze or an OEM killer.
- Swiping the task away does not stop a loaded queue (`stopWithTask` is false, and `onTaskRemoved` stops the service only when the queue is empty). Android can still destroy the process later.
- Gapless is best effort between separate Jellyfin responses.
- Transcoded seek reopens the item with `startTimeTicks`. The session clock stays on the wall position.
- Android Auto browsing is not implemented.
- Smart Recommendations need a live JS runtime.
- A 401 from the reporter or a 401/403 from the stream calls `notifyUnauthorized()` once per failure episode.
- The service does not request an exemption from battery optimizations.

## Build

From a clean checkout:

```powershell
npm install
npx expo run:android
```

`npm install` applies the iOS expo-audio patch. Android does not compile that package. The first native build generates `android/` and merges `PlaybackService` from the module manifest. The service is exported, uses `foregroundServiceType="mediaPlayback"`, and handles `androidx.media3.session.MediaSessionService`.

Permissions already declared on the app are `POST_NOTIFICATIONS`, `MODIFY_AUDIO_SETTINGS`, `FOREGROUND_SERVICE`, and `FOREGROUND_SERVICE_MEDIA_PLAYBACK`. The module also declares `WAKE_LOCK`. No extra permission was added. The client requests notification permission on Android 13+ when playback attaches.

iOS is unchanged aside from the speed field: `npx expo run:ios` on macOS. Web still uses the expo-audio engine.

EAS profiles in `eas.json` are unchanged. CI runs unit tests and `tsc`. It does not build an APK.
