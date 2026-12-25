import { useInfiniteQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';

import { getLibraryItems } from '@/api/jellyfin';
import { toMediaItem, type MediaItem } from '@/models/media';
import { useSession } from '@/state/session';

const PAGE_SIZE = 200;

/**
 * Load all items of one library in pages of 200. The first page shows at
 * once; the other pages load in the background so the full A–Z list fills up.
 */
export function useLibraryItems(
  libraryId: string,
  includeItemTypes: string,
  sortBy: string = 'SortName',
  enabled: boolean = true,
) {
  const { session } = useSession();

  const query = useInfiniteQuery({
    queryKey: ['libraryItems', session?.serverUrl, session?.userId, libraryId, includeItemTypes, sortBy],
    enabled: !!session && enabled,
    initialPageParam: 0,
    queryFn: ({ pageParam }) =>
      getLibraryItems(session!.serverUrl, session!.accessToken, session!.deviceId, {
        parentId: libraryId,
        includeItemTypes,
        sortBy,
        startIndex: pageParam,
        limit: PAGE_SIZE,
      }),
    getNextPageParam: (lastPage) => {
      const next = lastPage.StartIndex + lastPage.Items.length;
      if (lastPage.Items.length === 0 || next >= lastPage.TotalRecordCount) return undefined;
      return next;
    },
  });

  const { hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage } = query;
  const pageCount = query.data?.pages.length ?? 0;

  useEffect(() => {
    if (enabled && hasNextPage && !isFetchingNextPage && !isFetchNextPageError) {
      void fetchNextPage();
    }
  }, [enabled, hasNextPage, isFetchingNextPage, isFetchNextPageError, fetchNextPage, pageCount]);

  const items = useMemo<MediaItem[]>(() => {
    const byId = new Map<string, MediaItem>();
    for (const page of query.data?.pages ?? []) {
      for (const dto of page.Items) {
        if (!byId.has(dto.Id)) byId.set(dto.Id, toMediaItem(dto));
      }
    }
    return Array.from(byId.values());
  }, [query.data]);

  const total = query.data?.pages[0]?.TotalRecordCount ?? 0;

  return {
    items,
    total,
    isLoading: query.isLoading,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
    isRefetching: query.isRefetching,
    isLoadingMore: isFetchingNextPage,
    loadMoreError: isFetchNextPageError,
    hasNextPage,
    loadMore: fetchNextPage,
  };
}
