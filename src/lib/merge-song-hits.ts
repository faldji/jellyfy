type Identified = { id: string };

/** SR-ranked hits first, then the artist's songs, then name-paged rows, without duplicates. */
export function mergeSongHits<T extends Identified>(hits: T[], artistSongs: T[], rows: T[]): T[] {
  const seen = new Set<string>();
  return [...hits, ...artistSongs, ...rows].filter((song) => {
    if (seen.has(song.id)) return false;
    seen.add(song.id);
    return true;
  });
}
