import { useQueries } from '@tanstack/react-query';
import { useMemo } from 'react';

import { getLibraryPreviewItems, itemImageUrl, itemImageVariantUrl } from '@/api/jellyfin';
import type { BaseItemDto } from '@/api/types';
import { libraryLook } from '@/constants/libraries';
import { useSession } from '@/state/session';

const ITEM_TYPES: Record<string, string> = {
  movies: 'Movie',
  tvshows: 'Series',
  music: 'MusicAlbum',
  musicvideos: 'MusicVideo',
  boxsets: 'BoxSet',
};

/**
 * Best image for a wide library tile: the library's own image from Jellyfin,
 * else the backdrop or poster of a recent item (the same way Streamapp does it).
 */
function tileImageUrl(
  serverUrl: string,
  token: string,
  library: BaseItemDto,
  items: BaseItemDto[],
): string | null {
  const ownBackdrop = library.BackdropImageTags?.[0];
  if (ownBackdrop) {
    return itemImageVariantUrl(serverUrl, token, library.Id, 'Backdrop', 0, ownBackdrop, {
      maxWidth: 640,
    });
  }
  const ownPrimary = library.ImageTags?.Primary;
  if (ownPrimary) {
    return itemImageUrl(serverUrl, token, library.Id, 'Primary', ownPrimary, { maxWidth: 640 });
  }
  for (const item of items) {
    const tag = item.BackdropImageTags?.[0];
    if (tag) {
      return itemImageVariantUrl(serverUrl, token, item.Id, 'Backdrop', 0, tag, {
        maxWidth: 640,
      });
    }
  }
  for (const item of items) {
    const tag = item.ImageTags?.Primary;
    if (tag) {
      return itemImageUrl(serverUrl, token, item.Id, 'Primary', tag, { maxWidth: 640 });
    }
  }
  return null;
}

/** One image URL per library for the home screen library tiles. */
export function useLibraryTileImages(libraries: BaseItemDto[]): Record<string, string | null> {
  const { session } = useSession();

  const results = useQueries({
    queries: libraries.map((library) => {
      const itemTypes = ITEM_TYPES[libraryLook(library.CollectionType).kind];
      return {
        queryKey: ['libraryTile', session?.serverUrl, session?.userId, library.Id, itemTypes],
        enabled: !!session && !!itemTypes,
        staleTime: 5 * 60 * 1000,
        queryFn: () =>
          getLibraryPreviewItems(
            session!.serverUrl,
            session!.accessToken,
            session!.deviceId,
            library.Id,
            itemTypes!,
          ),
      };
    }),
  });

  return useMemo(() => {
    const map: Record<string, string | null> = {};
    if (!session) return map;
    libraries.forEach((library, index) => {
      const items = results[index]?.data?.Items ?? [];
      map[library.Id] = tileImageUrl(session.serverUrl, session.accessToken, library, items);
    });
    return map;
  }, [libraries, results, session]);
}
