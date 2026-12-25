/**
 * ArtistGrid app-side metadata source.
 * It searches the fan trackers for unreleased music directly from the phone.
 * This source is not a Jellyfin plugin and is not visible to other clients.
 */

const ARTISTS_CSV_URL = 'https://artists.artistgrid.cx/artists.csv';
const TRACKER_API_BASE = 'https://trackerapi.artistgrid.cx';
const REQUEST_TIMEOUT_MS = 25000;
const DIRECTORY_TTL_MS = 30 * 60 * 1000;
const RESULT_LIMIT = 60;

export interface ArtistGridTrack {
  id: string;
  name: string;
  artist: string;
  era: string | null;
  credits: string | null;
  notes: string | null;
  type: string | null;
  quality: string | null;
  availableLength: string | null;
  trackLength: string | null;
  leakDate: string | null;
  link: string | null;
  imageUrl: string | null;
}

export interface ArtistGridSearchResponse {
  artist: string;
  trackerId: string;
  total: number;
  tracks: ArtistGridTrack[];
}

interface DirectoryEntry {
  name: string;
  trackerId: string;
  linksWork: boolean;
  best: boolean;
  isAlt: boolean;
}

interface RawLink {
  url?: unknown;
}

interface RawTrackName {
  raw?: unknown;
  title?: unknown;
  credits?: unknown;
}

interface RawTrack {
  name?: RawTrackName | string | null;
  notes?: unknown;
  track_length?: unknown;
  leak_date?: unknown;
  type?: unknown;
  available_length?: unknown;
  quality?: unknown;
  links?: RawLink[] | null;
  image?: unknown;
  era?: unknown;
  sub_era?: unknown;
}

interface RawEra {
  name?: unknown;
  cover_art?: unknown;
  tracks?: RawTrack[] | null;
}

interface RawTracker {
  name?: unknown;
  eras?: RawEra[] | null;
  tracks?: RawTrack[] | null;
  tab?: { name?: unknown } | null;
}

let directoryCache: { entries: DirectoryEntry[]; fetchedAt: number } | null = null;

function text(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return null;
}

/** Parse one CSV field list. Handles quotes and commas inside quotes. */
function parseCsv(input: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      field = '';
      if (row.some((part) => part.length > 0)) rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some((part) => part.length > 0)) rows.push(row);
  return rows;
}

function normalize(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function trackerIdFromValue(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    if (/^https?:\/\//i.test(trimmed)) {
      const url = new URL(trimmed);
      const pathMatch = url.pathname.match(/\/sh\/([^/]+)/);
      if (pathMatch) return decodeURIComponent(pathMatch[1]);
      const queryId = url.searchParams.get('id');
      if (url.pathname.replace(/\/+$/, '') === '/view' && queryId) return queryId;
      return null;
    }
    const relative = trimmed.match(/^\/?sh\/([^/]+)/);
    if (relative) return decodeURIComponent(relative[1]);
    return trimmed;
  } catch {
    return null;
  }
}

function directTrackerId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) return trackerIdFromValue(trimmed);
  if (/^(sh|view)[/?]/i.test(trimmed)) return trackerIdFromValue(`/${trimmed}`);
  if (/\s/.test(trimmed)) return null;
  if (trimmed.length === 44 || trimmed.includes('.') || trimmed.startsWith('2PACX-')) return trimmed;
  return null;
}

function parseArtistsCsv(input: string): DirectoryEntry[] {
  const rows = parseCsv(input);
  const headers = (rows.shift() ?? []).map((header) =>
    header.replace(/^\uFEFF/, '').trim().toLowerCase(),
  );
  const nameIndex = headers.indexOf('name');
  const urlIndex = headers.indexOf('url');
  if (nameIndex < 0 || urlIndex < 0) {
    throw new Error('ArtistGrid artist list is not valid.');
  }
  const linksWorkIndex = headers.indexOf('links_work');
  const bestIndex = headers.indexOf('best');
  const entries: DirectoryEntry[] = [];
  for (const fields of rows) {
    const rawName = text(fields[nameIndex]);
    const rawUrl = text(fields[urlIndex]);
    if (!rawName || !rawUrl) continue;
    const trackerId = trackerIdFromValue(rawUrl);
    if (!trackerId) continue;
    const isAlt = /\[alt\b/i.test(rawName);
    const name = rawName.replace(/\s*\[Alt[^\]]*\]\s*$/i, '').trim() || rawName;
    entries.push({
      name,
      trackerId,
      linksWork: linksWorkIndex >= 0 ? text(fields[linksWorkIndex]) === '1' : false,
      best: bestIndex >= 0 ? text(fields[bestIndex])?.toLowerCase() === 'true' : false,
      isAlt,
    });
  }
  return entries;
}

function findArtistEntry(query: string, entries: DirectoryEntry[]): DirectoryEntry | null {
  const cleaned = query.replace(/\s*\[Alt[^\]]*\]\s*$/i, '');
  const wanted = normalize(cleaned);
  if (!wanted) return null;
  let best: { entry: DirectoryEntry; score: number } | null = null;
  for (const entry of entries) {
    const candidate = normalize(entry.name);
    if (!candidate) continue;
    let score = 0;
    if (candidate === wanted) {
      score = 10000;
    } else if (wanted.length >= 3 && candidate.startsWith(wanted)) {
      score = 7000 - (candidate.length - wanted.length);
    } else if (wanted.length >= 3 && candidate.includes(wanted)) {
      score = 6000 - (candidate.length - wanted.length);
    } else if (candidate.length >= 3 && wanted.includes(candidate)) {
      score = 5000 - (wanted.length - candidate.length);
    }
    if (score === 0) continue;
    if (entry.linksWork) score += 100;
    if (entry.best) score += 50;
    if (!entry.isAlt) score += 200;
    if (!best || score > best.score) best = { entry, score };
  }
  return best?.entry ?? null;
}

function cleanTrackerName(name: string): string {
  const cleaned = name.replace(/\s+(track[ëe]r|tracker|discography|discog)\s*$/i, '').trim();
  return cleaned || name;
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      headers: { Accept: 'application/json, text/csv, */*' },
      signal: controller.signal,
    });
  } catch {
    throw new Error(
      controller.signal.aborted
        ? 'ArtistGrid took too long to answer.'
        : 'Cannot reach ArtistGrid. Check your internet connection.',
    );
  } finally {
    clearTimeout(timer);
  }
}

async function getArtistsDirectory(): Promise<DirectoryEntry[]> {
  if (directoryCache && Date.now() - directoryCache.fetchedAt < DIRECTORY_TTL_MS) {
    return directoryCache.entries;
  }
  try {
    const response = await fetchWithTimeout(ARTISTS_CSV_URL);
    if (!response.ok) throw new Error(`ArtistGrid error (${response.status}).`);
    const entries = parseArtistsCsv(await response.text());
    if (entries.length === 0) throw new Error('ArtistGrid artist list is empty.');
    directoryCache = { entries, fetchedAt: Date.now() };
    return entries;
  } catch (error) {
    if (directoryCache) return directoryCache.entries;
    throw error;
  }
}

async function fetchTracker(trackerId: string): Promise<RawTracker> {
  const response = await fetchWithTimeout(
    `${TRACKER_API_BASE}/sh/${encodeURIComponent(trackerId)}/`,
  );
  if (response.status === 404) {
    throw new Error('No ArtistGrid tracker found for this artist.');
  }
  if (!response.ok) throw new Error(`ArtistGrid error (${response.status}).`);
  try {
    return (await response.json()) as RawTracker;
  } catch {
    throw new Error('ArtistGrid returned invalid data.');
  }
}

function flattenTracker(raw: RawTracker, trackerId: string, artist: string): ArtistGridTrack[] {
  const tracks: ArtistGridTrack[] = [];
  const push = (rawTrack: RawTrack | null | undefined, eraName: string | null, eraImage: string | null) => {
    if (!rawTrack || typeof rawTrack !== 'object') return;
    const rawName = rawTrack.name;
    let name: string | null = null;
    let credits: string | null = null;
    if (typeof rawName === 'string') {
      name = text(rawName);
    } else if (rawName && typeof rawName === 'object') {
      name = text(rawName.title) ?? text(rawName.raw);
      if (Array.isArray(rawName.credits)) {
        credits =
          rawName.credits
            .map((credit) => text(credit))
            .filter((credit): credit is string => !!credit)
            .join(' · ') || null;
      }
    }
    if (!name) return;
    let link: string | null = null;
    if (Array.isArray(rawTrack.links)) {
      for (const rawLink of rawTrack.links) {
        const candidate = typeof rawLink === 'string' ? rawLink : rawLink?.url;
        const url = text(candidate);
        if (url && /^https?:\/\//i.test(url)) {
          link = url;
          break;
        }
      }
    }
    const image = text(rawTrack.image) ?? eraImage;
    tracks.push({
      id: `${trackerId}:${tracks.length}`,
      name,
      artist,
      era: eraName,
      credits,
      notes: text(rawTrack.notes),
      type: text(rawTrack.type),
      quality: text(rawTrack.quality),
      availableLength: text(rawTrack.available_length),
      trackLength: text(rawTrack.track_length),
      leakDate: text(rawTrack.leak_date),
      link,
      imageUrl: image && /^https?:\/\//i.test(image) ? image : null,
    });
  };

  const tabName = text(raw.tab?.name);
  if (Array.isArray(raw.eras)) {
    for (const era of raw.eras) {
      if (!era || typeof era !== 'object') continue;
      const eraName = text(era.name) ?? tabName;
      const eraImage = text(era.cover_art);
      if (Array.isArray(era.tracks)) {
        for (const track of era.tracks) push(track, eraName, eraImage);
      }
    }
  }
  if (Array.isArray(raw.tracks)) {
    for (const track of raw.tracks) {
      const eraName = text(track?.era) ?? text(track?.sub_era) ?? tabName;
      push(track, eraName, null);
    }
  }
  return tracks;
}

function scoreMatch(candidate: string, query: string, tokens: string[]): number {
  if (!candidate || !query) return 0;
  if (candidate === query) return 1000;
  if (candidate.startsWith(query)) return 800 - Math.min(150, candidate.length - query.length);
  if (candidate.includes(query)) return 600 - Math.min(150, candidate.length - query.length);
  if (tokens.length > 0 && tokens.every((token) => candidate.includes(token))) return 400;
  return 0;
}

/**
 * Find an artist tracker and search its tracks by title.
 * The artist field can be a name, a tracker link, or a tracker ID.
 */
export async function searchArtistGridTracks(params: {
  artist: string;
  title: string;
}): Promise<ArtistGridSearchResponse> {
  const artistInput = params.artist.trim();
  const titleInput = params.title.trim();
  if (!artistInput) throw new Error('Enter an artist name or tracker link.');
  if (!titleInput) throw new Error('Enter a track title.');

  let artistName = artistInput;
  let trackerId = directTrackerId(artistInput);
  if (!trackerId) {
    const entries = await getArtistsDirectory();
    const match = findArtistEntry(artistInput, entries);
    if (!match) throw new Error(`No ArtistGrid tracker found for "${artistInput}".`);
    artistName = match.name;
    trackerId = match.trackerId;
  }

  const raw = await fetchTracker(trackerId);
  if (directTrackerId(artistInput)) {
    const trackerName = text(raw.name);
    if (trackerName) artistName = cleanTrackerName(trackerName);
  }

  const tracks = flattenTracker(raw, trackerId, artistName);
  const query = normalize(titleInput);
  const tokens = query.split(' ').filter(Boolean);
  let matches: Array<{ track: ArtistGridTrack; score: number; order: number }> = [];

  for (let index = 0; index < tracks.length; index++) {
    const track = tracks[index];
    const score = scoreMatch(normalize(track.name), query, tokens);
    if (score > 0) matches.push({ track, score, order: index });
  }

  if (matches.length === 0) {
    for (let index = 0; index < tracks.length; index++) {
      const track = tracks[index];
      const haystack = normalize(`${track.notes ?? ''} ${track.credits ?? ''}`);
      const score = scoreMatch(haystack, query, tokens);
      if (score > 0) matches.push({ track, score, order: index });
    }
  }

  matches.sort((left, right) => right.score - left.score || left.order - right.order);
  matches = matches.slice(0, RESULT_LIMIT);

  return {
    artist: artistName,
    trackerId,
    total: matches.length,
    tracks: matches.map((match) => match.track),
  };
}

/** Notes and facts to store in the Jellyfin Overview field. */
export function formatArtistGridOverview(track: ArtistGridTrack): string | null {
  const parts: string[] = [];
  if (track.notes) parts.push(track.notes);
  const facts: string[] = [];
  if (track.era) facts.push(`Era: ${track.era}`);
  if (track.type) facts.push(`Type: ${track.type}`);
  if (track.quality) facts.push(`Quality: ${track.quality}`);
  if (track.availableLength) facts.push(`Available: ${track.availableLength}`);
  if (track.trackLength) facts.push(`Length: ${track.trackLength}`);
  if (track.leakDate) facts.push(`Leak date: ${track.leakDate}`);
  if (track.credits) facts.push(`Credits: ${track.credits}`);
  if (track.link) facts.push(`Source: ${track.link}`);
  if (facts.length > 0) parts.push(facts.join(' · '));
  return parts.length > 0 ? parts.join('\n\n') : null;
}

/** Year from the leak date, for example "Apr 23, 2023" gives 2023. */
export function artistGridYear(track: ArtistGridTrack): number | null {
  if (!track.leakDate) return null;
  const match = track.leakDate.match(/\b(?:19|20)\d{2}\b/);
  if (!match) return null;
  const year = Number(match[0]);
  return year >= 1800 && year <= 2200 ? year : null;
}
