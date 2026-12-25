import { bytesToBase64 } from '@/utils/base64';
import type {
  AuthResult,
  BaseItemDto,
  ItemImageInfo,
  ItemsResult,
  PublicSystemInfo,
  RemoteImageResult,
  RemoteSearchQuery,
  RemoteSearchResult,
} from './types';

export const APP_VERSION = '1.0.0';
const CLIENT_NAME = 'VdC Studios Companion';
const DEVICE_NAME = 'Android';
const REQUEST_TIMEOUT_MS = 20000;

export type ApiErrorKind = 'network' | 'http' | 'auth';

export class ApiError extends Error {
  kind: ApiErrorKind;
  status?: number;

  constructor(kind: ApiErrorKind, message: string, status?: number) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
  }
}

/**
 * Clean up the address the user typed: add https:// when missing,
 * remove trailing slashes. A bare host with port 8096 is a local
 * Jellyfin server that uses plain HTTP.
 */
export function normalizeServerUrl(input: string): string {
  let url = input.trim();
  if (!url) return '';
  if (!/^https?:\/\//i.test(url)) {
    const isLocalHttp = /:8096(\/|$)/.test(url);
    url = `${isLocalHttp ? 'http' : 'https'}://${url}`;
  }
  return url.replace(/\/+$/, '');
}

/** The MediaBrowser authorization header Jellyfin expects on every call. */
export function authorizationHeader(deviceId: string, token?: string): string {
  let header =
    `MediaBrowser Client="${CLIENT_NAME}", Device="${DEVICE_NAME}", ` +
    `DeviceId="${deviceId}", Version="${APP_VERSION}"`;
  if (token) header += `, Token="${token}"`;
  return header;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  token?: string;
  deviceId: string;
  timeoutMs?: number;
}

async function request<T>(serverUrl: string, path: string, options: RequestOptions): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? REQUEST_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetch(`${serverUrl}${path}`, {
      method: options.method ?? 'GET',
      headers: {
        Accept: 'application/json',
        Authorization: authorizationHeader(options.deviceId, options.token),
        ...(options.body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: controller.signal,
    });
  } catch {
    const timedOut = controller.signal.aborted;
    throw new ApiError(
      'network',
      timedOut ? 'The server took too long to answer.' : 'Cannot reach the server.',
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    let message = `Server error (${response.status})`;
    try {
      const data = await response.json();
      if (data && typeof data.Message === 'string' && data.Message) message = data.Message;
    } catch {
      // Body is not JSON. Keep the default message.
    }
    throw new ApiError(response.status === 401 ? 'auth' : 'http', message, response.status);
  }

  if (response.status === 204) return undefined as T;
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Public server info. Used to check the address before login. */
export function getPublicInfo(serverUrl: string, deviceId: string): Promise<PublicSystemInfo> {
  return request<PublicSystemInfo>(serverUrl, '/System/Info/Public', { deviceId });
}

export function authenticate(
  serverUrl: string,
  userName: string,
  password: string,
  deviceId: string,
): Promise<AuthResult> {
  return request<AuthResult>(serverUrl, '/Users/AuthenticateByName', {
    method: 'POST',
    body: { Username: userName, Pw: password },
    deviceId,
  });
}

/** Libraries the signed-in user can see (Movies, Shows, Music, ...). */
export function getLibraryViews(
  serverUrl: string,
  token: string,
  deviceId: string,
): Promise<ItemsResult> {
  return request<ItemsResult>(serverUrl, '/UserViews', { token, deviceId });
}

export interface LibraryItemsParams {
  parentId: string;
  includeItemTypes: string;
  sortBy?: string;
  startIndex?: number;
  limit?: number;
  fields?: string;
}

/** Items of one library, sorted by the server (A to Z). */
export function getLibraryItems(
  serverUrl: string,
  token: string,
  deviceId: string,
  params: LibraryItemsParams,
): Promise<ItemsResult> {
  const query = new URLSearchParams({
    ParentId: params.parentId,
    Recursive: 'true',
    IncludeItemTypes: params.includeItemTypes,
    SortBy: params.sortBy ?? 'SortName',
    SortOrder: 'Ascending',
    StartIndex: String(params.startIndex ?? 0),
    Limit: String(params.limit ?? 200),
    Fields: params.fields ?? 'SortName',
  });
  return request<ItemsResult>(serverUrl, `/Items?${query.toString()}`, { token, deviceId });
}

/** Recent items of one library, with image tags, used for the library tile image. */
export function getLibraryPreviewItems(
  serverUrl: string,
  token: string,
  deviceId: string,
  parentId: string,
  includeItemTypes: string,
  limit = 20,
): Promise<ItemsResult> {
  const query = new URLSearchParams({
    ParentId: parentId,
    Recursive: 'true',
    IncludeItemTypes: includeItemTypes,
    SortBy: 'DateCreated',
    SortOrder: 'Descending',
    StartIndex: '0',
    Limit: String(limit),
    EnableImageTypes: 'Primary,Thumb,Backdrop',
    ImageTypeLimit: '1',
    EnableTotalRecordCount: 'false',
  });
  return request<ItemsResult>(serverUrl, `/Items?${query.toString()}`, { token, deviceId });
}

/** A short message for an error, with a hint when the user is not allowed. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 403) return 'This user is not allowed to do this. An admin user is needed.';
    return error.message;
  }
  if (error instanceof Error) return error.message;
  return 'Something went wrong.';
}

/** Full details of one item (all fields). */
export function getItem(
  serverUrl: string,
  token: string,
  deviceId: string,
  itemId: string,
  userId?: string,
): Promise<BaseItemDto> {
  const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  return request<BaseItemDto>(serverUrl, `/Items/${encodeURIComponent(itemId)}${query}`, {
    token,
    deviceId,
  });
}

/** Save edited metadata. Send the full item back with the changed fields. */
export function updateItem(
  serverUrl: string,
  token: string,
  deviceId: string,
  item: BaseItemDto,
): Promise<void> {
  return request<void>(serverUrl, `/Items/${encodeURIComponent(item.Id)}`, {
    method: 'POST',
    token,
    deviceId,
    body: item,
  });
}

export type RemoteSearchType = 'Movie' | 'Series' | 'MusicAlbum' | 'MusicVideo';

/** Search the metadata providers that the server has enabled for this type. */
export function remoteSearch(
  serverUrl: string,
  token: string,
  deviceId: string,
  type: RemoteSearchType,
  query: RemoteSearchQuery,
): Promise<RemoteSearchResult[]> {
  return request<RemoteSearchResult[]>(serverUrl, `/Items/RemoteSearch/${type}`, {
    method: 'POST',
    token,
    deviceId,
    body: query,
  });
}

/** Apply a search result to an item. This replaces the metadata of the item. */
export function applyRemoteSearch(
  serverUrl: string,
  token: string,
  deviceId: string,
  itemId: string,
  result: RemoteSearchResult,
  replaceAllImages: boolean,
): Promise<void> {
  const query = new URLSearchParams({ replaceAllImages: String(replaceAllImages) });
  return request<void>(
    serverUrl,
    `/Items/RemoteSearch/Apply/${encodeURIComponent(itemId)}?${query.toString()}`,
    { method: 'POST', token, deviceId, body: result },
  );
}

/** Seasons of a series (season 0 is Specials). */
export function getSeasons(
  serverUrl: string,
  token: string,
  deviceId: string,
  seriesId: string,
  userId?: string,
): Promise<ItemsResult> {
  const query = userId ? `?userId=${encodeURIComponent(userId)}` : '';
  return request<ItemsResult>(
    serverUrl,
    `/Shows/${encodeURIComponent(seriesId)}/Seasons${query}`,
    { token, deviceId },
  );
}

/** Episodes of one season of a series. Without a seasonId it returns all episodes. */
export function getEpisodes(
  serverUrl: string,
  token: string,
  deviceId: string,
  seriesId: string,
  seasonId: string | null,
  userId?: string,
): Promise<ItemsResult> {
  const query = new URLSearchParams({ Fields: 'Overview,SortName', Limit: '500' });
  if (seasonId) query.set('seasonId', seasonId);
  if (userId) query.set('userId', userId);
  return request<ItemsResult>(
    serverUrl,
    `/Shows/${encodeURIComponent(seriesId)}/Episodes?${query.toString()}`,
    { token, deviceId },
  );
}

/** Tracks of one album, in disc and track order. */
export function getAlbumTracks(
  serverUrl: string,
  token: string,
  deviceId: string,
  albumId: string,
  userId?: string,
): Promise<ItemsResult> {
  const query = new URLSearchParams({
    ParentId: albumId,
    Recursive: 'false',
    IncludeItemTypes: 'Audio',
    SortBy: 'ParentIndexNumber,IndexNumber,SortName',
    SortOrder: 'Ascending',
    Fields: 'SortName',
    Limit: '500',
  });
  if (userId) query.set('userId', userId);
  return request<ItemsResult>(serverUrl, `/Items?${query.toString()}`, { token, deviceId });
}

/** All images stored on the server for an item (type, index, tag). */
export async function getItemImages(
  serverUrl: string,
  token: string,
  deviceId: string,
  itemId: string,
): Promise<ItemImageInfo[]> {
  const images = await request<ItemImageInfo[]>(
    serverUrl,
    `/Items/${encodeURIComponent(itemId)}/Images`,
    { token, deviceId },
  );
  // The server leaves out ImageIndex when it is 0. Fill it in.
  return (images ?? []).map((image) => ({
    ...image,
    ImageIndex: typeof image.ImageIndex === 'number' ? image.ImageIndex : 0,
  }));
}

/** Online images of the enabled providers for one image type. */
export function getRemoteImages(
  serverUrl: string,
  token: string,
  deviceId: string,
  itemId: string,
  type: string,
  startIndex = 0,
  limit = 24,
): Promise<RemoteImageResult> {
  const query = new URLSearchParams({
    type,
    startIndex: String(startIndex),
    limit: String(limit),
  });
  return request<RemoteImageResult>(
    serverUrl,
    `/Items/${encodeURIComponent(itemId)}/RemoteImages?${query.toString()}`,
    { token, deviceId },
  );
}

/** Download an online image to the server and add it to the item. */
export function downloadRemoteImage(
  serverUrl: string,
  token: string,
  deviceId: string,
  itemId: string,
  type: string,
  imageUrl: string,
): Promise<void> {
  const query = new URLSearchParams({ Type: type, ImageUrl: imageUrl });
  return request<void>(
    serverUrl,
    `/Items/${encodeURIComponent(itemId)}/RemoteImages/Download?${query.toString()}`,
    { method: 'POST', token, deviceId },
  );
}

/** Remove one image from an item. */
export function deleteItemImage(
  serverUrl: string,
  token: string,
  deviceId: string,
  itemId: string,
  imageType: string,
  imageIndex: number,
): Promise<void> {
  return request<void>(
    serverUrl,
    `/Items/${encodeURIComponent(itemId)}/Images/${imageType}/${imageIndex}`,
    { method: 'DELETE', token, deviceId },
  );
}

/** Change the order of images of one type. newIndex 0 makes the image the main one. */
export function reorderItemImage(
  serverUrl: string,
  token: string,
  deviceId: string,
  itemId: string,
  imageType: string,
  imageIndex: number,
  newIndex: number,
): Promise<void> {
  const query = new URLSearchParams({ newIndex: String(newIndex) });
  return request<void>(
    serverUrl,
    `/Items/${encodeURIComponent(itemId)}/Images/${imageType}/${imageIndex}/Index?${query.toString()}`,
    { method: 'POST', token, deviceId },
  );
}

/**
 * Upload image bytes from the phone to the server for this item.
 * Jellyfin expects the body as base64 text with the real image content type.
 */
export async function uploadItemImage(
  serverUrl: string,
  token: string,
  deviceId: string,
  itemId: string,
  imageType: string,
  bytes: Uint8Array,
  contentType: string,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 60000);
  let response: Response;
  try {
    response = await fetch(`${serverUrl}/Items/${encodeURIComponent(itemId)}/Images/${imageType}`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        Authorization: authorizationHeader(deviceId, token),
        'Content-Type': contentType,
      },
      body: bytesToBase64(bytes),
      signal: controller.signal,
    });
  } catch {
    const timedOut = controller.signal.aborted;
    throw new ApiError(
      'network',
      timedOut ? 'The upload took too long.' : 'Cannot reach the server.',
    );
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok) {
    let message = `Server error (${response.status})`;
    try {
      const data = await response.json();
      if (data && typeof data.Message === 'string' && data.Message) message = data.Message;
    } catch {
      // Body is not JSON. Keep the default message.
    }
    throw new ApiError(response.status === 401 ? 'auth' : 'http', message, response.status);
  }
}

export type ImageKind = 'Primary' | 'Thumb' | 'Backdrop';

interface ImageOptions {
  maxWidth?: number;
  quality?: number;
}

/** URL of an item image with its index, e.g. Backdrop 1. */
export function itemImageVariantUrl(
  serverUrl: string,
  token: string,
  itemId: string,
  type: string,
  index: number,
  tag: string | null | undefined,
  options: ImageOptions = {},
): string {
  const query = new URLSearchParams({
    quality: String(options.quality ?? 88),
    api_key: token,
  });
  if (tag) query.set('tag', tag);
  if (options.maxWidth) query.set('maxWidth', String(options.maxWidth));
  return `${serverUrl}/Items/${encodeURIComponent(itemId)}/Images/${type}/${index}?${query.toString()}`;
}

/** URL of an item image. The token is passed as api_key so images also work in <img> tags. */
export function itemImageUrl(
  serverUrl: string,
  token: string,
  itemId: string,
  kind: ImageKind,
  tag: string | null | undefined,
  options: ImageOptions = {},
): string | null {
  if (!itemId || !tag) return null;
  const query = new URLSearchParams({
    tag,
    quality: String(options.quality ?? 88),
    api_key: token,
  });
  if (options.maxWidth) query.set('maxWidth', String(options.maxWidth));
  return `${serverUrl}/Items/${itemId}/Images/${kind}?${query.toString()}`;
}
