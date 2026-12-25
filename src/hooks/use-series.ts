import { useQuery } from '@tanstack/react-query';

import { getEpisodes, getSeasons } from '@/api/jellyfin';
import { toMediaItem } from '@/models/media';
import { useSession } from '@/state/session';

/** Seasons of a series, in server order. */
export function useSeasons(seriesId: string | null | undefined) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['seasons', session?.serverUrl, seriesId],
    enabled: !!session && !!seriesId,
    queryFn: async () => {
      const result = await getSeasons(
        session!.serverUrl,
        session!.accessToken,
        session!.deviceId,
        seriesId!,
        session!.userId,
      );
      return result.Items.map(toMediaItem);
    },
  });
}

/** Episodes of one season. Without a seasonId it loads all episodes of the series. */
export function useEpisodes(
  seriesId: string | null | undefined,
  seasonId: string | null,
  enabled = true,
) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['episodes', session?.serverUrl, seriesId, seasonId ?? 'all'],
    enabled: !!session && !!seriesId && enabled,
    queryFn: async () => {
      const result = await getEpisodes(
        session!.serverUrl,
        session!.accessToken,
        session!.deviceId,
        seriesId!,
        seasonId,
        session!.userId,
      );
      return result.Items.map(toMediaItem);
    },
  });
}
