import { useQuery } from '@tanstack/react-query';

import { getAlbumTracks } from '@/api/jellyfin';
import { toMediaItem } from '@/models/media';
import { useSession } from '@/state/session';

/** Tracks of an album, in disc and track order. */
export function useAlbumTracks(albumId: string | null | undefined) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['albumTracks', session?.serverUrl, albumId],
    enabled: !!session && !!albumId,
    queryFn: async () => {
      const result = await getAlbumTracks(
        session!.serverUrl,
        session!.accessToken,
        session!.deviceId,
        albumId!,
        session!.userId,
      );
      return result.Items.map(toMediaItem);
    },
  });
}
