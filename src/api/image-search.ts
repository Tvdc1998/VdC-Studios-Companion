import { ApiError } from './jellyfin';

const SEARCH_TIMEOUT_MS = 20000;
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';

async function fetchSearchJson(url: string, init: RequestInit = {}): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), SEARCH_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: controller.signal });
  } catch {
    const timedOut = controller.signal.aborted;
    throw new ApiError(
      'network',
      timedOut
        ? 'The image search took too long.'
        : 'Cannot reach the image search. Check your internet connection.',
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    let message = `Image search error (${response.status})`;
    try {
      const data = (await response.json()) as { status_message?: unknown };
      if (typeof data?.status_message === 'string' && data.status_message) {
        message = data.status_message;
      }
    } catch {
      // Keep the default message.
    }
    throw new ApiError(response.status === 401 ? 'auth' : 'http', message, response.status);
  }

  try {
    return await response.json();
  } catch {
    throw new ApiError('http', 'The image search sent an answer that cannot be read.');
  }
}

// ---------------------------------------------------------------------------
// Apple Music (iTunes Search API). Free, no key.
// ---------------------------------------------------------------------------

export interface AppleAlbum {
  id: string;
  title: string;
  artist: string;
  artworkSmall: string;
  artworkLarge: string;
  year: number | null;
  trackCount: number | null;
}

interface ItunesRawResult {
  collectionId?: number;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  trackCount?: number;
}

/** The iTunes API gives a 100x100 URL. The same URL serves other sizes. */
function resizeAppleArtwork(url: string, size: number): string {
  if (!/\/\d+x\d+bb\.(jpg|png)$/i.test(url)) return url;
  return url.replace(/\/\d+x\d+bb\.(jpg|png)$/i, `/${size}x${size}bb.$1`);
}

export async function searchAppleAlbums(term: string): Promise<AppleAlbum[]> {
  const query = new URLSearchParams({
    term: term.trim(),
    entity: 'album',
    media: 'music',
    limit: '25',
  });
  const data = (await fetchSearchJson(`https://itunes.apple.com/search?${query.toString()}`, {
    headers: { Accept: 'application/json' },
  })) as { results?: ItunesRawResult[] };
  const rows = Array.isArray(data?.results) ? data.results : [];
  const albums: AppleAlbum[] = [];
  for (const row of rows) {
    if (!row.artworkUrl100 || !row.collectionName) continue;
    const yearValue = typeof row.releaseDate === 'string' ? Number.parseInt(row.releaseDate.slice(0, 4), 10) : NaN;
    albums.push({
      id: row.collectionId != null ? String(row.collectionId) : `${row.collectionName}-${albums.length}`,
      title: row.collectionName,
      artist: row.artistName ?? '',
      artworkSmall: resizeAppleArtwork(row.artworkUrl100, 300),
      artworkLarge: resizeAppleArtwork(row.artworkUrl100, 1000),
      year: Number.isFinite(yearValue) ? yearValue : null,
      trackCount: typeof row.trackCount === 'number' ? row.trackCount : null,
    });
  }
  return albums;
}

// ---------------------------------------------------------------------------
// TMDB (The Movie Database). Needs the user's own free API key.
// ---------------------------------------------------------------------------

export interface TmdbTitle {
  id: string;
  mediaType: 'movie' | 'tv';
  title: string;
  year: number | null;
  posterSmall: string | null;
  posterLarge: string | null;
  backdropSmall: string | null;
  backdropLarge: string | null;
}

interface TmdbRawResult {
  media_type?: string;
  id?: number;
  title?: string;
  name?: string;
  release_date?: string;
  first_air_date?: string;
  poster_path?: string | null;
  backdrop_path?: string | null;
}

/** A TMDB v4 "API Read Access Token" is a JWT and starts with "eyJ". */
export function isTmdbBearerToken(key: string): boolean {
  return key.trim().startsWith('eyJ');
}

export async function searchTmdb(term: string, apiKey: string): Promise<TmdbTitle[]> {
  const key = apiKey.trim();
  if (!key) throw new ApiError('auth', 'Add your TMDB API key first.');

  const query = new URLSearchParams({
    query: term.trim(),
    include_adult: 'false',
    language: 'en-US',
    page: '1',
  });
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (isTmdbBearerToken(key)) {
    headers.Authorization = `Bearer ${key}`;
  } else {
    query.set('api_key', key);
  }

  let data: unknown;
  try {
    data = await fetchSearchJson(`https://api.themoviedb.org/3/search/multi?${query.toString()}`, {
      headers,
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      throw new ApiError('auth', 'TMDB says this API key is not valid. Check your TMDB key.', 401);
    }
    throw error;
  }

  const rawResults = (data as { results?: unknown } | null)?.results;
  const rows = Array.isArray(rawResults) ? (rawResults as TmdbRawResult[]) : [];
  const titles: TmdbTitle[] = [];
  for (const row of rows) {
    const mediaType = row.media_type === 'movie' || row.media_type === 'tv' ? row.media_type : null;
    if (!mediaType) continue; // Skip people and other result types.
    const date = mediaType === 'movie' ? row.release_date : row.first_air_date;
    const yearValue = typeof date === 'string' && date.length >= 4 ? Number.parseInt(date.slice(0, 4), 10) : NaN;
    titles.push({
      id: `${mediaType}-${row.id ?? titles.length}`,
      mediaType,
      title: (mediaType === 'movie' ? row.title : row.name) ?? '',
      year: Number.isFinite(yearValue) ? yearValue : null,
      posterSmall: row.poster_path ? `${TMDB_IMAGE_BASE}/w342${row.poster_path}` : null,
      posterLarge: row.poster_path ? `${TMDB_IMAGE_BASE}/original${row.poster_path}` : null,
      backdropSmall: row.backdrop_path ? `${TMDB_IMAGE_BASE}/w780${row.backdrop_path}` : null,
      backdropLarge: row.backdrop_path ? `${TMDB_IMAGE_BASE}/original${row.backdrop_path}` : null,
    });
  }
  return titles;
}
