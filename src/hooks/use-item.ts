import { useQuery } from '@tanstack/react-query';

import { getItem } from '@/api/jellyfin';
import { useSession } from '@/state/session';

/** Full item details. Always fresh, so edited metadata shows at once. */
export function useItem(itemId: string | null | undefined, enabled = true) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['item', session?.serverUrl, itemId],
    enabled: !!session && !!itemId && enabled,
    staleTime: 0,
    queryFn: () =>
      getItem(session!.serverUrl, session!.accessToken, session!.deviceId, itemId!, session!.userId),
  });
}
