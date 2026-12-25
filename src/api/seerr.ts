import { ApiError } from './jellyfin';

const SEERR_TIMEOUT_MS = 20000;
const SEERR_DEFAULT_PORT = 5055;
const TMDB_IMAGE_BASE = 'https://image.tmdb.org/t/p';

/**
 * Clean up the Seerr address the user typed: add http:// when missing
 * and remove trailing slashes. Seerr usually runs on plain HTTP.
 */
export function normalizeSeerrUrl(input: string): string {
  let url = input.trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) url = `http://${url}`;
  return url.replace(/\/+$/, '');
}

/** Default Seerr address for a Jellyfin server: the same host on port 5055. */
export function defaultSeerrUrl(jellyfinServerUrl: string): string {
  try {
    const parsed = new URL(jellyfinServerUrl);
    return `http://${parsed.hostname}:${SEERR_DEFAULT_PORT}`;
  } catch {
    return '';
  }
}

interface SeerrRequestOptions {
  method?: string;
  body?: unknown;
  timeoutMs?: number;
}

/**
 * Seerr uses a session cookie after login. On the phone the cookie is stored
 * by the app and sent with each call. The web preview needs credentials.
 */
async function seerrRequest<T>(baseUrl: string, path: string, options: SeerrRequestOptions = {}): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? SEERR_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${baseUrl}/api/v1${path}`, {
      method: options.method ?? 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json',
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
  } catch {
    const timedOut = controller.signal.aborted;
    throw new ApiError(
      'network',
      timedOut
        ? 'Seerr took too long to answer.'
        : `Cannot reach Seerr at ${baseUrl}. Check the address and that Seerr is on.`,
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok || response.status === 202) {
    let message = `Seerr error (${response.status})`;
    try {
      const data = (await response.json()) as { message?: unknown; error?: unknown };
      const text =
        typeof data?.message === 'string' && data.message
          ? data.message
          : typeof data?.error === 'string' && data.error
            ? data.error
            : '';
      if (text) message = text;
    } catch {
      // Body is not JSON. Keep the default message.
    }
    if (response.status === 401) {
      throw new ApiError('auth', message, 401);
    }
    throw new ApiError('http', message, response.status);
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  if (!text) return undefined as T;
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new ApiError('http', 'Seerr sent an answer that cannot be read.');
  }
}

type RawRecord = Record<string, unknown>;

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function yearFromDate(value: unknown): number | null {
  const year = Number.parseInt(text(value).slice(0, 4), 10);
  return Number.isFinite(year) ? year : null;
}

function tmdbImage(path: unknown, size: string): string | null {
  const value = text(path);
  if (!value) return null;
  const clean = value.startsWith('/') ? value : `/${value}`;
  return `${TMDB_IMAGE_BASE}/${size}${clean}`;
}

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

export interface SeerrUser {
  id: number;
  name: string;
}

function parseSeerrUser(data: RawRecord | undefined): SeerrUser {
  return {
    id: numberOrNull(data?.id) ?? 0,
    name: text(data?.displayName) || text(data?.username) || text(data?.jellyfinUsername) || 'Admin',
  };
}

/**
 * Sign in to Seerr with the Jellyfin user name and password.
 * Seerr answers with a session cookie. The app keeps the cookie for later calls.
 */
export async function loginSeerr(
  baseUrl: string,
  username: string,
  password: string,
): Promise<SeerrUser> {
  let data: RawRecord | undefined;
  try {
    data = await seerrRequest<RawRecord>(baseUrl, '/auth/jellyfin', {
      method: 'POST',
      body: { username, password },
    });
  } catch (error) {
    if (error instanceof ApiError) {
      const serverText = error.message;
      if (error.status === 401 || error.status === 403) {
        throw new ApiError(
          'auth',
          /access denied/i.test(serverText)
            ? 'This Jellyfin user has no Seerr account yet. Ask a Seerr admin to let this user in.'
            : 'Seerr did not accept the Jellyfin user name or password.',
          error.status,
        );
      }
      if (/jellyfin login is disabled/i.test(serverText)) {
        throw new ApiError(
          'auth',
          'Jellyfin sign-in is off in Seerr. Turn on "Enable Jellyfin Sign-In" in Seerr under Settings → Users.',
        );
      }
      if (/no admin user|must provide/i.test(serverText)) {
        throw new ApiError(
          'http',
          'Seerr is not set up for Jellyfin login yet. Open Seerr in a browser and finish the setup.',
        );
      }
    }
    throw error;
  }
  return parseSeerrUser(data);
}

/** The Seerr user of the current session. Fails when the session is not valid. */
export async function getSeerrMe(baseUrl: string): Promise<SeerrUser> {
  const data = await seerrRequest<RawRecord>(baseUrl, '/auth/me');
  return parseSeerrUser(data);
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export type SeerrMediaType = 'movie' | 'tv';

/** Status of the media on the server: 2 pending, 3 processing, 4 partly, 5 available. */
export interface SeerrSearchItem {
  id: number;
  mediaType: SeerrMediaType;
  title: string;
  year: number | null;
  posterUrl: string | null;
  overview: string | null;
  mediaStatus: number | null;
}

export interface SeerrSearchResult {
  results: SeerrSearchItem[];
  totalPages: number;
}

/** Turn TMDB style rows from Seerr into list items. People and collections are skipped. */
function parseMediaRows(rows: RawRecord[], fallbackType?: SeerrMediaType): SeerrSearchItem[] {
  const results: SeerrSearchItem[] = [];
  for (const row of rows) {
    const rawType = row.mediaType ?? row.media_type ?? fallbackType;
    if (rawType !== 'movie' && rawType !== 'tv') continue;
    const mediaInfo = (row.mediaInfo ?? row.media_info) as RawRecord | undefined;
    const title =
      rawType === 'movie'
        ? text(row.title) || text(row.name) || text(row.originalTitle)
        : text(row.name) || text(row.title) || text(row.originalName);
    results.push({
      id: numberOrNull(row.id) ?? 0,
      mediaType: rawType,
      title: title || 'Untitled',
      year: yearFromDate(
        rawType === 'movie'
          ? (row.releaseDate ?? row.release_date)
          : (row.firstAirDate ?? row.first_air_date),
      ),
      posterUrl: tmdbImage(row.posterPath ?? row.poster_path, 'w342'),
      overview: text(row.overview) || null,
      mediaStatus: mediaInfo ? numberOrNull(mediaInfo.status) : null,
    });
  }
  return results;
}

export async function searchSeerr(baseUrl: string, query: string): Promise<SeerrSearchResult> {
  const params = new URLSearchParams({ query: query.trim(), page: '1' });
  const data = await seerrRequest<RawRecord>(baseUrl, `/search?${params.toString()}`);
  const rows = Array.isArray(data?.results) ? (data.results as RawRecord[]) : [];
  return {
    results: parseMediaRows(rows),
    totalPages: numberOrNull(data?.totalPages ?? data?.total_pages) ?? 1,
  };
}

export type SeerrDiscoverCategory =
  | 'trending'
  | 'movies'
  | 'tv'
  | 'upcoming-movies'
  | 'upcoming-tv';

export interface SeerrDiscoverResult {
  page: number;
  totalPages: number;
  results: SeerrSearchItem[];
}

const DISCOVER_PATHS: Record<SeerrDiscoverCategory, string> = {
  trending: '/discover/trending',
  movies: '/discover/movies',
  tv: '/discover/tv',
  'upcoming-movies': '/discover/movies/upcoming',
  'upcoming-tv': '/discover/tv/upcoming',
};

/** Films and series Seerr shows on its Discover pages (trending, popular, upcoming). */
export async function getSeerrDiscover(
  baseUrl: string,
  category: SeerrDiscoverCategory,
  page = 1,
): Promise<SeerrDiscoverResult> {
  const params = new URLSearchParams({ page: String(page) });
  const data = await seerrRequest<RawRecord>(baseUrl, `${DISCOVER_PATHS[category]}?${params.toString()}`);
  const rows = Array.isArray(data?.results) ? (data.results as RawRecord[]) : [];
  const fallbackType: SeerrMediaType | undefined =
    category === 'movies' || category === 'upcoming-movies'
      ? 'movie'
      : category === 'tv' || category === 'upcoming-tv'
        ? 'tv'
        : undefined;
  return {
    page: numberOrNull(data?.page) ?? page,
    totalPages: numberOrNull(data?.totalPages ?? data?.total_pages) ?? 1,
    results: parseMediaRows(rows, fallbackType),
  };
}

export interface SeerrSeason {
  seasonNumber: number;
  name: string;
  episodeCount: number | null;
}

/** Seasons of a series, from Seerr (which gets them from TMDB). */
export async function getSeerrSeasons(baseUrl: string, tmdbId: number): Promise<SeerrSeason[]> {
  const data = await seerrRequest<RawRecord>(baseUrl, `/tv/${tmdbId}`);
  const rows = Array.isArray(data?.seasons) ? (data.seasons as RawRecord[]) : [];
  return rows
    .map((row) => {
      const seasonNumber = numberOrNull(row.seasonNumber ?? row.season_number) ?? 0;
      const fallbackName = seasonNumber === 0 ? 'Specials' : `Season ${seasonNumber}`;
      return {
        seasonNumber,
        name: text(row.name) || fallbackName,
        episodeCount: numberOrNull(row.episodeCount ?? row.episode_count),
      };
    })
    .sort((a, b) => a.seasonNumber - b.seasonNumber);
}

export interface SeerrMediaDetails {
  title: string;
  year: number | null;
  posterUrl: string | null;
}

/** Title, year and poster of one film or series, from Seerr. */
export async function getSeerrMediaDetails(
  baseUrl: string,
  mediaType: SeerrMediaType,
  tmdbId: number,
): Promise<SeerrMediaDetails> {
  const data = await seerrRequest<RawRecord>(baseUrl, `/${mediaType}/${tmdbId}`);
  const title =
    mediaType === 'movie'
      ? text(data?.title) || text(data?.name)
      : text(data?.name) || text(data?.title);
  return {
    title: title || 'Untitled',
    year: yearFromDate(
      mediaType === 'movie'
        ? (data?.releaseDate ?? data?.release_date)
        : (data?.firstAirDate ?? data?.first_air_date),
    ),
    posterUrl: tmdbImage(data?.posterPath ?? data?.poster_path, 'w185'),
  };
}

// ---------------------------------------------------------------------------
// Requests
// ---------------------------------------------------------------------------

export interface SeerrRequestInput {
  mediaType: SeerrMediaType;
  mediaId: number;
  seasons?: number[];
}

export interface SeerrCreatedRequest {
  id: number | null;
  mediaStatus: number | null;
}

/** Create a request as the signed-in user. An admin user approves it at once. */
export async function createSeerrRequest(
  baseUrl: string,
  input: SeerrRequestInput,
): Promise<SeerrCreatedRequest> {
  const body: Record<string, unknown> = {
    mediaType: input.mediaType,
    mediaId: input.mediaId,
  };
  if (input.mediaType === 'tv' && input.seasons && input.seasons.length > 0) {
    body.seasons = input.seasons;
  }
  const data = await seerrRequest<RawRecord>(baseUrl, '/request', {
    method: 'POST',
    body,
  });
  const media = data?.media as RawRecord | undefined;
  return {
    id: numberOrNull(data?.id),
    mediaStatus: media ? numberOrNull(media.status) : null,
  };
}

export interface SeerrRequest {
  id: number;
  mediaType: SeerrMediaType;
  tmdbId: number;
  /** 1 pending, 2 approved, 3 declined, 4 failed, 5 completed. */
  status: number;
  /** 1 unknown, 2 pending, 3 processing, 4 partly available, 5 available, 6 deleted. */
  mediaStatus: number | null;
  seasons: number[];
  requestedBy: string | null;
}

/** Requests for the signed-in user (all requests for an admin user), newest first. */
export async function getSeerrRequests(baseUrl: string, take = 30): Promise<SeerrRequest[]> {
  const params = new URLSearchParams({
    take: String(take),
    sort: 'added',
    sortDirection: 'desc',
  });
  const data = await seerrRequest<RawRecord>(baseUrl, `/request?${params.toString()}`);
  const rows = Array.isArray(data?.results) ? (data.results as RawRecord[]) : [];
  const requests: SeerrRequest[] = [];
  for (const row of rows) {
    const media = (row.media ?? {}) as RawRecord;
    const seasons = Array.isArray(row.seasons)
      ? (row.seasons as RawRecord[])
          .map((season) => numberOrNull(season.seasonNumber ?? season.season_number) ?? 0)
          .sort((a, b) => a - b)
      : [];
    const rawType = row.type ?? media.mediaType ?? media.media_type;
    const mediaType: SeerrMediaType =
      rawType === 'tv' || rawType === 'series' || (!rawType && seasons.length > 0) ? 'tv' : 'movie';
    const id = numberOrNull(row.id) ?? 0;
    const tmdbId = numberOrNull(media.tmdbId ?? media.tmdb_id) ?? 0;
    if (!id || !tmdbId) continue;
    const requestedBy = row.requestedBy as RawRecord | undefined;
    requests.push({
      id,
      mediaType,
      tmdbId,
      status: numberOrNull(row.status) ?? 0,
      mediaStatus: numberOrNull(media.status),
      seasons,
      requestedBy: text(requestedBy?.displayName) || text(requestedBy?.username) || null,
    });
  }
  return requests;
}

/** Remove a request from Seerr. */
export async function deleteSeerrRequest(baseUrl: string, requestId: number): Promise<void> {
  await seerrRequest<void>(baseUrl, `/request/${requestId}`, { method: 'DELETE' });
}
