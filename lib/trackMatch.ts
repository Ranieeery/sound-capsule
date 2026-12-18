import { normalizeArtistName, textSimilarity } from '@/lib/artistMatch';

export interface DeezerTrackLike {
  title?: string;
  title_short?: string;
  rank?: number;
  artist?: { name?: string };
  album?: {
    title?: string;
    cover_xl?: string;
    cover_big?: string;
    cover_medium?: string;
  };
}

export function pickBestTrackMatch<T extends DeezerTrackLike>(
  artistQuery: string,
  trackQuery: string,
  candidates: readonly T[],
  minimumScore = 0.65,
): { track: T; imageUrl: string; score: number } | null {
  const normArtist = normalizeArtistName(artistQuery);
  const normTrack = normalizeArtistName(trackQuery);
  if (!normArtist || !normTrack) return null;

  let best: { track: T; imageUrl: string; score: number } | null = null;

  for (const candidate of candidates) {
    const imageUrl =
      candidate.album?.cover_xl ??
      candidate.album?.cover_big ??
      candidate.album?.cover_medium;
    if (!imageUrl) continue;

    const normCandArtist = normalizeArtistName(candidate.artist?.name);
    if (!normCandArtist) continue;

    const artistScore = textSimilarity(normArtist, normCandArtist);
    if (artistScore < 0.6) continue;

    const normTitle = normalizeArtistName(candidate.title);
    const normShort = normalizeArtistName(candidate.title_short);
    const titleScore = Math.max(
      normTitle ? textSimilarity(normTrack, normTitle) : 0,
      normShort ? textSimilarity(normTrack, normShort) : 0,
    );
    if (titleScore < 0.55) continue;

    const score = titleScore * 0.6 + artistScore * 0.4;
    const candRank = candidate.rank ?? 0;
    const bestRank = best?.track.rank ?? -1;

    if (
      !best ||
      score > best.score + 1e-9 ||
      (Math.abs(score - best.score) < 1e-9 && candRank > bestRank)
    ) {
      best = { track: candidate, imageUrl, score };
    }
  }

  return best && best.score >= minimumScore ? best : null;
}

export interface DeezerAlbumLike {
  title?: string;
  fans?: number;
  artist?: { name?: string };
  cover_xl?: string;
  cover_big?: string;
  cover_medium?: string;
}

export function pickBestAlbumMatch<T extends DeezerAlbumLike>(
  artistQuery: string,
  albumQuery: string,
  candidates: readonly T[],
  minimumScore = 0.65,
): { album: T; imageUrl: string; score: number } | null {
  const normArtist = normalizeArtistName(artistQuery);
  const normAlbum = normalizeArtistName(albumQuery);
  if (!normArtist || !normAlbum) return null;

  let best: { album: T; imageUrl: string; score: number } | null = null;

  for (const candidate of candidates) {
    const imageUrl =
      candidate.cover_xl ?? candidate.cover_big ?? candidate.cover_medium;
    if (!imageUrl) continue;

    const normCandArtist = normalizeArtistName(candidate.artist?.name);
    if (!normCandArtist) continue;

    const artistScore = textSimilarity(normArtist, normCandArtist);
    if (artistScore < 0.6) continue;

    const normTitle = normalizeArtistName(candidate.title);
    if (!normTitle) continue;
    const titleScore = textSimilarity(normAlbum, normTitle);
    if (titleScore < 0.55) continue;

    const score = titleScore * 0.6 + artistScore * 0.4;
    const candFans = candidate.fans ?? 0;
    const bestFans = best?.album.fans ?? -1;

    if (
      !best ||
      score > best.score + 1e-9 ||
      (Math.abs(score - best.score) < 1e-9 && candFans > bestFans)
    ) {
      best = { album: candidate, imageUrl, score };
    }
  }

  return best && best.score >= minimumScore ? best : null;
}
