import {
  artistGridYear,
  formatArtistGridOverview,
  searchArtistGridTracks,
} from './artistgrid';

class MusicSearchError extends Error {
  status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'MusicSearchError';
    this.status = status;
  }
}

const REQUEST_TIMEOUT_MS = 25000;
const MUSICBRAINZ_USER_AGENT = 'VdCStudiosCompanion/1.0.0 (https://vdcstudios.duckdns.org)';

export type MusicSource = 'musicbrainz' | 'discogs' | 'apple' | 'deezer' | 'artistgrid' | 'manual';

/** One track (or release) result from an online music source. */
export interface MusicSearchResult {
  key: string;
  source: Exclude<MusicSource, 'manual'>;
  title: string;
  artist: string;
  artists: string[];
  album: string | null;
  year: number | null;
  trackNumber: number | null;
  discNumber: number | null;
  genres: string[];
  overview: string | null;
  imageUrl: string | null;
  sourceUrl: string | null;
  /** Discogs release id, used to look up the track list when applying. */
  releaseId: string | null;
  /** Short extra line for the result row, such as ArtistGrid era and type. */
  detail: string | null;
}

export interface DiscogsRelease {
  title: string;
  year: number | null;
  artists: string[];
  genres: string[];
  styles: string[];
  tracklist: Array<{ position: string | null; title: string | null }>;
  imageUrl: string | null;
  url: string | null;
}

function text(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function yearFromText(value: unknown): number | null {
  const raw = text(value);
  if (!raw) return null;
  const match = raw.match(/\b(19|20)\d{2}\b/);
  if (!match) return null;
  const year = Number.parseInt(match[0], 10);
  return year >= 1800 && year <= 2200 ? year : null;
}

function uniqueStrings(values: Array<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const clean = value?.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function normalize(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

async function fetchJson(url: string, init: RequestInit, sourceName: string): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(url, { ...init, signal: controller.signal });
  } catch {
    throw new MusicSearchError(
      controller.signal.aborted
        ? `${sourceName} took too long to answer.`
        : `Cannot reach ${sourceName}. Check your internet connection.`,
    );
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    let message = `${sourceName} error (${response.status}).`;
    try {
      const data = (await response.json()) as { message?: unknown; error?: unknown };
      const detail = text(data?.message) ?? text(data?.error);
      if (detail) message = detail;
    } catch {
      // Keep the default message.
    }
    throw new MusicSearchError(message, response.status);
  }
  try {
    return await response.json();
  } catch {
    throw new MusicSearchError(`${sourceName} returned invalid data.`);
  }
}

// ---------------------------------------------------------------------------
// MusicBrainz
// ---------------------------------------------------------------------------

interface MbArtistCredit {
  name?: unknown;
  joinphrase?: unknown;
}

interface MbRelease {
  id?: unknown;
  title?: unknown;
  date?: unknown;
  status?: unknown;
  'release-group'?: {
    'primary-type'?: unknown;
    'secondary-types'?: unknown;
    'first-release-date'?: unknown;
  } | null;
}

interface MbRecording {
  id?: unknown;
  title?: unknown;
  'artist-credit'?: MbArtistCredit[] | null;
  releases?: MbRelease[] | null;
  tags?: Array<{ name?: unknown }> | null;
}

function mbReleaseScore(release: MbRelease): number {
  let score = 0;
  const status = text(release.status)?.toLowerCase();
  if (status === 'official') score += 100;
  if (status === 'bootleg' || status === 'promotion') score -= 120;
  const group = release['release-group'];
  const primary = text(group?.['primary-type'])?.toLowerCase();
  if (primary === 'album') score += 40;
  else if (primary === 'ep' || primary === 'single') score += 30;
  else if (primary === 'broadcast' || primary === 'other') score -= 40;
  const secondary = stringList(group?.['secondary-types']).map((value) => value.toLowerCase());
  for (const kind of secondary) {
    if (kind === 'live' || kind === 'compilation' || kind === 'dj-mix' || kind === 'mixtape/street' || kind === 'remix') {
      score -= 35;
    }
  }
  if (secondary.length === 0) score += 25;
  return score;
}

function pickMbRelease(recording: MbRecording): MbRelease | null {
  const releases = Array.isArray(recording.releases)
    ? recording.releases.filter((release): release is MbRelease => !!release && typeof release === 'object')
    : [];
  if (releases.length === 0) return null;
  let best: MbRelease | null = null;
  let bestScore = -Infinity;
  for (const release of releases) {
    const score = mbReleaseScore(release);
    if (score > bestScore) {
      best = release;
      bestScore = score;
    }
  }
  return best;
}

async function searchMusicBrainz(artist: string, title: string): Promise<MusicSearchResult[]> {
  const parts: string[] = [];
  const escape = (value: string) => value.replace(/"/g, '\\"');
  if (title) parts.push(`recording:"${escape(title)}"`);
  if (artist) parts.push(`artist:"${escape(artist)}"`);
  if (parts.length === 0) throw new Error('Enter an artist or track title.');

  const query = new URLSearchParams({
    query: parts.join(' AND '),
    fmt: 'json',
    limit: '20',
  });
  const url = `https://musicbrainz.org/ws/2/recording?${query.toString()}`;
  const init = {
    headers: { Accept: 'application/json', 'User-Agent': MUSICBRAINZ_USER_AGENT },
  };
  let data: { recordings?: MbRecording[] };
  try {
    data = (await fetchJson(url, init, 'MusicBrainz')) as { recordings?: MbRecording[] };
  } catch (error) {
    // MusicBrainz sometimes says it is busy for a few seconds. Try one more time.
    if (error instanceof MusicSearchError && error.status === 503) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      data = (await fetchJson(url, init, 'MusicBrainz')) as { recordings?: MbRecording[] };
    } else {
      throw error;
    }
  }
  const rows = Array.isArray(data?.recordings) ? data.recordings : [];
  const results: MusicSearchResult[] = [];
  for (const recording of rows) {
    const name = text(recording.title);
    const id = text(recording.id);
    if (!name || !id) continue;
    const credits = Array.isArray(recording['artist-credit']) ? recording['artist-credit'] : [];
    const artists = uniqueStrings(credits.map((credit) => text(credit?.name)));
    const release = pickMbRelease(recording);
    const releaseId = text(release?.id);
    const album = text(release?.title);
    const year =
      yearFromText(release?.date) ??
      yearFromText(release?.['release-group']?.['first-release-date']);
    const genres = uniqueStrings(
      (Array.isArray(recording.tags) ? recording.tags : []).map((tag) => text(tag?.name)),
    );
    results.push({
      key: `musicbrainz-${id}`,
      source: 'musicbrainz',
      title: name,
      artist: artists.join(', '),
      artists,
      album,
      year,
      trackNumber: null,
      discNumber: null,
      genres,
      overview: null,
      imageUrl: releaseId
        ? `https://coverartarchive.org/release/${encodeURIComponent(releaseId)}/front-500`
        : null,
      sourceUrl: `https://musicbrainz.org/recording/${encodeURIComponent(id)}`,
      releaseId,
      detail: releaseId ? 'MusicBrainz recording' : 'MusicBrainz recording (no release)',
    });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Discogs (needs the user's own free personal token)
// ---------------------------------------------------------------------------

interface DiscogsSearchRow {
  id?: unknown;
  title?: unknown;
  year?: unknown;
  cover_image?: unknown;
  thumb?: unknown;
  uri?: unknown;
  genre?: unknown;
  style?: unknown;
}

function splitDiscogsTitle(raw: string): { artist: string; title: string } {
  const index = raw.indexOf(' - ');
  if (index < 0) return { artist: '', title: raw };
  return { artist: raw.slice(0, index).trim(), title: raw.slice(index + 3).trim() };
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return uniqueStrings(value.map((entry) => text(entry)));
}

/** Discogs search returns releases. The release id is used to find the track later. */
async function searchDiscogs(
  artist: string,
  title: string,
  token: string | null,
): Promise<MusicSearchResult[]> {
  const cleanToken = (token ?? '').trim();
  if (!cleanToken) {
    throw new MusicSearchError('Add your Discogs token first.', 401);
  }
  const query = new URLSearchParams({
    q: [artist, title].filter(Boolean).join(' ').trim(),
    type: 'release',
    per_page: '20',
  });
  if (!query.get('q')) throw new Error('Enter an artist or track title.');
  let data: { results?: DiscogsSearchRow[] };
  try {
    data = (await fetchJson(
      `https://api.discogs.com/database/search?${query.toString()}`,
      {
        headers: {
          Accept: 'application/json',
          Authorization: `Discogs token=${cleanToken}`,
          'User-Agent': MUSICBRAINZ_USER_AGENT,
        },
      },
      'Discogs',
    )) as { results?: DiscogsSearchRow[] };
  } catch (error) {
    if (error instanceof MusicSearchError && error.status === 401) {
      throw new MusicSearchError('Discogs says this token is not valid. Check your Discogs token.', 401);
    }
    throw error;
  }
  const rows = Array.isArray(data?.results) ? data.results : [];
  const results: MusicSearchResult[] = [];
  for (const row of rows) {
    const id = text(row.id);
    const rawTitle = text(row.title);
    if (!id || !rawTitle) continue;
    const parsed = splitDiscogsTitle(rawTitle);
    const imageUrl = text(row.cover_image) ?? text(row.thumb);
    const uri = text(row.uri);
    results.push({
      key: `discogs-${id}`,
      source: 'discogs',
      title: parsed.title || rawTitle,
      artist: parsed.artist,
      artists: parsed.artist ? [parsed.artist] : [],
      album: parsed.title || null,
      year: yearFromText(row.year),
      trackNumber: null,
      discNumber: null,
      genres: uniqueStrings([...stringList(row.genre), ...stringList(row.style)]),
      overview: null,
      imageUrl,
      sourceUrl: uri ? (uri.startsWith('http') ? uri : `https://www.discogs.com${uri}`) : null,
      releaseId: id,
      detail: 'Discogs release',
    });
  }
  return results;
}

interface DiscogsTrack {
  position?: unknown;
  title?: unknown;
  type_?: unknown;
}

interface DiscogsImage {
  type?: unknown;
  uri?: unknown;
}

interface DiscogsReleaseRaw {
  title?: unknown;
  year?: unknown;
  artists?: Array<{ name?: unknown; anv?: unknown }> | null;
  genres?: unknown;
  styles?: unknown;
  tracklist?: DiscogsTrack[] | null;
  images?: DiscogsImage[] | null;
  uri?: unknown;
}

/** Full release data, used to find the track title, artists and cover. */
export async function getDiscogsRelease(
  token: string,
  releaseId: string,
): Promise<DiscogsRelease> {
  const cleanToken = token.trim();
  if (!cleanToken) throw new MusicSearchError('Add your Discogs token first.', 401);
  let data: DiscogsReleaseRaw;
  try {
    data = (await fetchJson(
      `https://api.discogs.com/releases/${encodeURIComponent(releaseId)}`,
      {
        headers: {
          Accept: 'application/json',
          Authorization: `Discogs token=${cleanToken}`,
          'User-Agent': MUSICBRAINZ_USER_AGENT,
        },
      },
      'Discogs',
    )) as DiscogsReleaseRaw;
  } catch (error) {
    if (error instanceof MusicSearchError && error.status === 401) {
      throw new MusicSearchError('Discogs says this token is not valid. Check your Discogs token.', 401);
    }
    throw error;
  }
  const artists = uniqueStrings(
    (Array.isArray(data.artists) ? data.artists : []).map(
      (artist) => text(artist?.name) ?? text(artist?.anv),
    ),
  );
  const tracklist = (Array.isArray(data.tracklist) ? data.tracklist : [])
    .filter((track) => {
      const type = text(track?.type_)?.toLowerCase();
      return type !== 'heading' && type !== 'index';
    })
    .map((track) => ({
      position: text(track?.position),
      title: text(track?.title),
    }));
  const images = Array.isArray(data.images) ? data.images : [];
  const primary =
    images.find((image) => text(image?.type)?.toLowerCase() === 'primary') ?? images[0];
  const uri = text(data.uri);
  return {
    title: text(data.title) ?? '',
    year: yearFromText(data.year),
    artists,
    genres: stringList(data.genres),
    styles: stringList(data.styles),
    tracklist,
    imageUrl: text(primary?.uri),
    url: uri ? (uri.startsWith('http') ? uri : `https://www.discogs.com${uri}`) : null,
  };
}

/** Find the track in a Discogs release that best matches this title. */
export function pickDiscogsTrackTitle(release: DiscogsRelease, wantedTitle: string): string | null {
  const wanted = normalize(wantedTitle);
  if (!wanted) return release.tracklist.find((track) => track.title)?.title ?? null;
  let best: { title: string; score: number } | null = null;
  for (const track of release.tracklist) {
    if (!track.title) continue;
    const candidate = normalize(track.title);
    let score = 0;
    if (candidate === wanted) score = 1000;
    else if (candidate.includes(wanted)) score = 700 - Math.min(200, candidate.length - wanted.length);
    else if (wanted.includes(candidate)) score = 600 - Math.min(200, wanted.length - candidate.length);
    if (score > 0 && (!best || score > best.score)) best = { title: track.title, score };
  }
  return best?.title ?? null;
}

// ---------------------------------------------------------------------------
// Apple Music / iTunes Search API (free, no key)
// ---------------------------------------------------------------------------

interface ItunesSongRow {
  trackId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
  releaseDate?: string;
  trackNumber?: number;
  discNumber?: number;
  primaryGenreName?: string;
}

function resizeAppleArtwork(url: string, size: number): string {
  if (!/\/\d+x\d+bb\.(jpg|png)$/i.test(url)) return url;
  return url.replace(/\/\d+x\d+bb\.(jpg|png)$/i, `/${size}x${size}bb.$1`);
}

async function searchAppleTracks(artist: string, title: string): Promise<MusicSearchResult[]> {
  const term = [artist, title].filter(Boolean).join(' ').trim();
  if (!term) throw new Error('Enter an artist or track title.');
  const query = new URLSearchParams({
    term,
    entity: 'song',
    media: 'music',
    limit: '20',
  });
  const data = (await fetchJson(
    `https://itunes.apple.com/search?${query.toString()}`,
    { headers: { Accept: 'application/json' } },
    'Apple Music',
  )) as { results?: ItunesSongRow[] };
  const rows = Array.isArray(data?.results) ? data.results : [];
  const results: MusicSearchResult[] = [];
  for (const row of rows) {
    const name = text(row.trackName);
    if (!name) continue;
    const artistName = text(row.artistName) ?? '';
    const artwork = text(row.artworkUrl100);
    const id = row.trackId != null ? String(row.trackId) : `${name}-${results.length}`;
    const genres = text(row.primaryGenreName) ? [text(row.primaryGenreName)!] : [];
    results.push({
      key: `apple-${id}`,
      source: 'apple',
      title: name,
      artist: artistName,
      artists: artistName ? [artistName] : [],
      album: text(row.collectionName),
      year: yearFromText(row.releaseDate),
      trackNumber: numberOrNull(row.trackNumber),
      discNumber: numberOrNull(row.discNumber),
      genres,
      overview: null,
      imageUrl: artwork ? resizeAppleArtwork(artwork, 1000) : null,
      sourceUrl: null,
      releaseId: null,
      detail: 'Apple Music',
    });
  }
  return results;
}

// ---------------------------------------------------------------------------
// Deezer (free, no key)
// ---------------------------------------------------------------------------

interface DeezerSearchRow {
  id?: number;
  title?: string;
  artist?: { name?: string };
  album?: { title?: string; cover_xl?: string; cover_big?: string; cover_medium?: string };
  link?: string;
}

async function searchDeezerTracks(artist: string, title: string): Promise<MusicSearchResult[]> {
  const term = [artist, title].filter(Boolean).join(' ').trim();
  if (!term) throw new Error('Enter an artist or track title.');
  const query = new URLSearchParams({ q: term, limit: '20' });
  const data = (await fetchJson(
    `https://api.deezer.com/search?${query.toString()}`,
    { headers: { Accept: 'application/json' } },
    'Deezer',
  )) as { data?: DeezerSearchRow[]; error?: { message?: unknown } };
  if (data?.error && text(data.error.message)) {
    throw new MusicSearchError(text(data.error.message)!);
  }
  const rows = Array.isArray(data?.data) ? data.data : [];
  const results: MusicSearchResult[] = [];
  for (const row of rows) {
    const name = text(row.title);
    if (!name) continue;
    const artistName = text(row.artist?.name) ?? '';
    const album = row.album;
    const imageUrl = text(album?.cover_xl) ?? text(album?.cover_big) ?? text(album?.cover_medium);
    const id = row.id != null ? String(row.id) : `${name}-${results.length}`;
    results.push({
      key: `deezer-${id}`,
      source: 'deezer',
      title: name,
      artist: artistName,
      artists: artistName ? [artistName] : [],
      album: text(album?.title),
      year: null,
      trackNumber: null,
      discNumber: null,
      genres: [],
      overview: null,
      imageUrl,
      sourceUrl: text(row.link),
      releaseId: null,
      detail: 'Deezer',
    });
  }
  return results;
}

// ---------------------------------------------------------------------------
// ArtistGrid (app-side unreleased tracker source)
// ---------------------------------------------------------------------------

async function searchArtistGrid(artist: string, title: string): Promise<MusicSearchResult[]> {
  const found = await searchArtistGridTracks({ artist, title });
  return found.tracks.map((track) => {
    const detail = [track.era, track.type, track.quality].filter(Boolean).join(' · ') || null;
    return {
      key: `artistgrid-${track.id}`,
      source: 'artistgrid' as const,
      title: track.name,
      artist: found.artist,
      artists: [found.artist],
      album: null,
      year: artistGridYear(track),
      trackNumber: null,
      discNumber: null,
      genres: [],
      overview: formatArtistGridOverview(track),
      imageUrl: track.imageUrl,
      sourceUrl: track.link,
      releaseId: null,
      detail,
    };
  });
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

export async function searchMusicSource(
  source: Exclude<MusicSource, 'manual'>,
  params: { artist: string; title: string; discogsToken?: string | null },
): Promise<MusicSearchResult[]> {
  const artist = params.artist.trim();
  const title = params.title.trim();
  switch (source) {
    case 'musicbrainz':
      return searchMusicBrainz(artist, title);
    case 'discogs':
      return searchDiscogs(artist, title, params.discogsToken ?? null);
    case 'apple':
      return searchAppleTracks(artist, title);
    case 'deezer':
      return searchDeezerTracks(artist, title);
    case 'artistgrid':
      return searchArtistGrid(artist, title);
  }
}
