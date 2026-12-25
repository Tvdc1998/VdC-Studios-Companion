import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';

import { getItemImages, getRemoteImages } from '@/api/jellyfin';
import type { RemoteImageInfo } from '@/api/types';
import { useSession } from '@/state/session';

const REMOTE_PAGE_SIZE = 24;

/** Images stored on the server for an item. Always fresh after a change. */
export function useItemImages(itemId: string | null | undefined) {
  const { session } = useSession();
  return useQuery({
    queryKey: ['itemImages', session?.serverUrl, itemId],
    enabled: !!session && !!itemId,
    staleTime: 0,
    queryFn: () =>
      getItemImages(session!.serverUrl, session!.accessToken, session!.deviceId, itemId!),
  });
}

/** Online images of the enabled providers for one image type, in pages of 24. */
export function useRemoteImages(
  itemId: string | null | undefined,
  type: string,
  enabled: boolean,
) {
  const { session } = useSession();
  const query = useInfiniteQuery({
    queryKey: ['remoteImages', session?.serverUrl, itemId, type],
    enabled: !!session && !!itemId && enabled,
    staleTime: 60_000,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      getRemoteImages(
        session!.serverUrl,
        session!.accessToken,
        session!.deviceId,
        itemId!,
        type,
        pageParam,
        REMOTE_PAGE_SIZE,
      ),
    getNextPageParam: (lastPage, allPages) => {
      const loaded = allPages.reduce((sum, page) => sum + page.Images.length, 0);
      if (lastPage.Images.length === 0 || loaded >= lastPage.TotalRecordCount) return undefined;
      return loaded;
    },
  });

  const items = useMemo<RemoteImageInfo[]>(
    () => query.data?.pages.flatMap((page) => page.Images) ?? [],
    [query.data],
  );
  const total = query.data?.pages[0]?.TotalRecordCount ?? 0;
  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;

  return {
    items,
    total,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    isRefetching: query.isRefetching,
    hasNextPage,
    isLoadingMore: isFetchingNextPage,
    loadMoreError: isFetchNextPageError,
    loadMore: fetchNextPage,
  };
}
