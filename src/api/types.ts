/** Data shapes returned by the Jellyfin server. Only the fields this app uses. */

export interface PublicSystemInfo {
  ServerName: string;
  Version: string;
  Id: string;
  ProductName?: string;
  StartupWizardCompleted?: boolean;
}

export interface UserDto {
  Id: string;
  Name: string;
  Policy?: {
    IsAdministrator?: boolean;
  };
}

export interface AuthResult {
  User: UserDto;
  AccessToken: string;
  ServerId: string;
}

export interface BaseItemDto {
  Id: string;
  Name: string;
  Type?: string;
  CollectionType?: string | null;
  ImageTags?: Record<string, string>;
  BackdropImageTags?: string[];
  Overview?: string | null;
  ProductionYear?: number | null;
  SortName?: string;
  Album?: string;
  AlbumId?: string;
  AlbumPrimaryImageTag?: string;
  AlbumArtist?: string | null;
  Artists?: string[];
  IndexNumber?: number | null;
  ParentIndexNumber?: number | null;
  OriginalTitle?: string | null;
  ForcedSortName?: string | null;
  Genres?: string[] | null;
  LockData?: boolean | null;
  ProviderIds?: Record<string, string> | null;
  [key: string]: unknown;
}

/** One match from a metadata provider (TMDB, TVDB, MusicBrainz, ...). */
export interface RemoteSearchResult {
  Name?: string | null;
  ProviderIds?: Record<string, string> | null;
  ProductionYear?: number | null;
  IndexNumber?: number | null;
  ParentIndexNumber?: number | null;
  PremiereDate?: string | null;
  ImageUrl?: string | null;
  SearchProviderName?: string | null;
  Overview?: string | null;
  AlbumArtist?: string | null;
  Artists?: string[] | null;
}

/** One image that is stored on the server for an item. */
export interface ItemImageInfo {
  ImageType: string;
  ImageIndex: number;
  ImageTag?: string | null;
  Path?: string | null;
  Width?: number | null;
  Height?: number | null;
  Size?: number | null;
}

/** One image from an online provider (TMDB, Fanart, ...). */
export interface RemoteImageInfo {
  ProviderName?: string | null;
  Url?: string | null;
  ThumbnailUrl?: string | null;
  Width?: number | null;
  Height?: number | null;
  Language?: string | null;
  Type?: string | null;
  CommunityRating?: number | null;
  VoteCount?: number | null;
}

export interface RemoteImageResult {
  Images: RemoteImageInfo[];
  TotalRecordCount: number;
  Providers?: string[] | null;
}

/** Body for POST /Items/RemoteSearch/{type}. */
export interface RemoteSearchQuery {
  SearchInfo: {
    Name: string;
    Year?: number;
  };
  ItemId?: string;
  IncludeDisabledProviders?: boolean;
}

export interface ItemsResult {
  Items: BaseItemDto[];
  TotalRecordCount: number;
  StartIndex: number;
}
