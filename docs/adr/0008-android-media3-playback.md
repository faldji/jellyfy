# ADR-0008: Android playback is Media3

- Status: accepted
- Date: 2026-12-19

## Context

Android playback went through one `expo-audio` item. JavaScript loaded the next URL on every transition, and the lock screen reached that logic through a patch. The status callback stops while the player is not playing, so a locked phone could miss the end of a track. A second player beside `expo-audio` would also fight Media3 1.9.0, which that package already embeds.

iOS playback through the patched `expo-audio` player is a separate implementation and still meets the current product behavior. Web playback stays in the page.

## Decision

Android uses AndroidX Media3 1.11.1 inside the local Expo module `modules/jellyfy-playback`.

- `PlaybackService` is a `MediaSessionService`. `PlaybackRuntime` is the process-wide owner of ExoPlayer, the playlist, the playhead, shuffle, repeat, speed, audio focus, and the media session.
- The playlist is a real Media3 playlist. JavaScript sends it once. Track changes do not wait for a mounted React component.
- `src/playback/engine.android.ts` is the client. It projects native events into the existing `usePlayer` mirror. It does not post `/Sessions/Playing`, `/Progress`, or `/Stopped` on Android. `JellyfinReporter` does, from the service.
- Smart Recommendations stay in JavaScript. If the process has no JS runtime, the album still finishes and stops. The radio tail does not grow.
- iOS and web keep `src/playback/engine.ts` and `expo-audio`. Android autolinking excludes `expo-audio`. The app config sets `enableBackgroundPlayback` to false so prebuild does not register `AudioControlsService`.
- The JS interface stays the same methods the screens already call through `usePlayer`.
- Persist restore after process death stays paused, matching ADR-0003. An in-process native queue is adopted when the UI comes back.
- Android Auto library browsing is out of scope. `CONTEXT.md` does not include it. System transport controls can still bind under Media3's default session rules. The module does not override `onConnect`, so untrusted controllers do not receive session data.

## Consequences

- A fresh Android build must run prebuild or `npx expo run:android` after this change. An old `android/` directory that still lists `AudioControlsService` is stale.
- Do not report playback from both Kotlin and JavaScript.
- Do not log stream URLs, `api_key`, or `Authorization`.
- Gapless playback is ExoPlayer's best effort between separate HTTP items. Transcodes are not sample-accurate.
- Force-stop, process death, and Doze can stop audio. The service does not claim otherwise.
- Playback speed is part of the snapshot on every platform. Android applies it on ExoPlayer. iOS applies it when `setPlaybackRate` exists.
