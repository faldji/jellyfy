# Internationalisation

Strings live in `locales/en/<area>.ts` (English, the source) and `locales/<language>.ts`.

## Using a message

- In a component: `const t = useT();` then `t('library.sortRecent')`. Every component that shows text calls `useT` itself, so it re-renders when the language changes.
- Outside React (toasts, store actions, playback): `translate('errors.playback')`. Call it when the text is needed, never at module load.
- A module-level table stores message keys (type `MessageKey`), and the component translates them.
- Parameters: `t('errors.lostDevice', { device })` fills `{device}`. Numbers are formatted for the language.
- Plurals: the message is `{ one: '{count} song', other: '{count} songs' }`, used as `t('common.songCount', { count })`. Never add an "s" in code.
- Never build a sentence by concatenating translated pieces; use one message with parameters, because word order differs.

## Key names

`<area>.<camelCaseName>`, or `<area>.<group>.<name>`. The area is the file name. Reuse a `common.*` key when the meaning is the same; do not duplicate it in an area file.

## One name per thing

| Use | Not |
|---|---|
| Liked Songs | Liked, Favorites |
| Queue | Next up, Up next |
| Song(s) | Track(s) |
| This device | This phone |
| Your Library | Library (as a screen title or tab) |
| Smart Recommendations | SR, plugin |
| Playlist, Album, Artist, Radio, Lyrics, Shuffle, Repeat | synonyms |

## Never translate

- Jellyfin content: song, album, artist, playlist, genre, user, server and device names.
- Brands: Jellyfy, Jellyfin.
- Protocol and API values: item types (`Audio`, `MusicAlbum`, `MusicArtist`, `Playlist`, `MusicGenre`), sort and filter values (`SortName`, `DateCreated`, `Descending`, `IsFavorite`), remote commands (`PlayNow`, `PlayNext`, `PlayLast`, `SendString`, `JellyfyHandoff`, `SetVolume`, `Mute`), SR event types and surfaces, `contextId` values, storage keys, route names.
- Any string that is compared, stored, sent to a server or another device, or used as a key. Translate only at the point of display.

## Plain language

No error codes, class names or raw `error.message` on screen. Show an `errors.*` message and send the detail to `console.warn`.
