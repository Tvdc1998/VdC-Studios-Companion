import type { MaterialIcons } from '@expo/vector-icons';
import type { ComponentProps } from 'react';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

export type LibraryKind = 'movies' | 'tvshows' | 'music' | 'musicvideos' | 'boxsets' | 'other';

export interface LibraryLook {
  kind: LibraryKind;
  icon: MaterialIconName;
  color: string;
}

const LOOKS: Record<string, LibraryLook> = {
  movies: { kind: 'movies', icon: 'movie', color: '#8E5BD9' },
  tvshows: { kind: 'tvshows', icon: 'tv', color: '#D9537A' },
  music: { kind: 'music', icon: 'music-note', color: '#E08A3C' },
  musicvideos: { kind: 'musicvideos', icon: 'music-video', color: '#2FA3A0' },
  boxsets: { kind: 'boxsets', icon: 'video-library', color: '#5C6BC0' },
  books: { kind: 'other', icon: 'menu-book', color: '#3D9A57' },
  playlists: { kind: 'other', icon: 'playlist-play', color: '#4A7BD9' },
};

const FALLBACK: LibraryLook = { kind: 'other', icon: 'folder', color: '#5C6BC0' };

/** Icon, color and screen kind for a Jellyfin library, based on its CollectionType. */
export function libraryLook(collectionType?: string | null): LibraryLook {
  if (!collectionType) return FALLBACK;
  return LOOKS[collectionType.toLowerCase()] ?? FALLBACK;
}
