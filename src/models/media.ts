import { itemImageUrl } from '@/api/jellyfin';
import type { BaseItemDto } from '@/api/types';

/** The few fields the list screens need. Keeps large libraries light in memory. */
export interface MediaItem {
  id: string;
  name: string;
  sortName: string;
  type: string;
  year: number | null;
  primaryTag: string | null;
  thumbTag: string | null;
  albumId: string | null;
  albumPrimaryTag: string | null;
  album: string | null;
  artists: string[];
  albumArtist: string | null;
  /** Track number for Audio, episode number for Episode, season number for Season. */
  indexNumber: number | null;
  /** Disc number for Audio, season number for Episode. */
  parentIndexNumber: number | null;
  runtimeTicks: number | null;
}

export function toMediaItem(dto: BaseItemDto): MediaItem {
  return {
    id: dto.Id,
    name: dto.Name ?? '',
    sortName: dto.SortName || dto.Name || '',
    type: dto.Type ?? '',
    year: dto.ProductionYear ?? null,
    primaryTag: dto.ImageTags?.Primary ?? null,
    thumbTag: dto.ImageTags?.Thumb ?? null,
    albumId: typeof dto.AlbumId === 'string' ? dto.AlbumId : null,
    albumPrimaryTag:
      typeof dto.AlbumPrimaryImageTag === 'string' ? dto.AlbumPrimaryImageTag : null,
    album: typeof dto.Album === 'string' ? dto.Album : null,
    artists: Array.isArray(dto.Artists) ? dto.Artists.filter((a) => typeof a === 'string') : [],
    albumArtist: typeof dto.AlbumArtist === 'string' ? dto.AlbumArtist : null,
    indexNumber: typeof dto.IndexNumber === 'number' ? dto.IndexNumber : null,
    parentIndexNumber: typeof dto.ParentIndexNumber === 'number' ? dto.ParentIndexNumber : null,
    runtimeTicks: typeof dto.RunTimeTicks === 'number' ? dto.RunTimeTicks : null,
  };
}

/** Poster or cover image (2:3 or square, the card crops it). */
export function posterUrl(serverUrl: string, token: string, item: MediaItem): string | null {
  return itemImageUrl(serverUrl, token, item.id, 'Primary', item.primaryTag, { maxWidth: 320 });
}

/** 16:9 thumbnail: the Thumb image when the item has one, else the poster cropped. */
export function landscapeUrl(serverUrl: string, token: string, item: MediaItem): string | null {
  return (
    itemImageUrl(serverUrl, token, item.id, 'Thumb', item.thumbTag, { maxWidth: 480 }) ??
    itemImageUrl(serverUrl, token, item.id, 'Primary', item.primaryTag, { maxWidth: 480 })
  );
}

/** Small square image for a track row: the album cover. */
export function trackThumbUrl(serverUrl: string, token: string, item: MediaItem): string | null {
  if (!item.albumId || !item.albumPrimaryTag) return null;
  return itemImageUrl(serverUrl, token, item.albumId, 'Primary', item.albumPrimaryTag, {
    maxWidth: 160,
  });
}

/** "Artist · Album" line for a track row. */
export function trackSubtitle(item: MediaItem): string {
  const artist = item.artists[0] || item.albumArtist || '';
  return [artist, item.album].filter(Boolean).join(' · ');
}

/** Artist name for an album cover card. */
export function albumArtistName(item: MediaItem): string {
  return item.albumArtist || item.artists[0] || '';
}
