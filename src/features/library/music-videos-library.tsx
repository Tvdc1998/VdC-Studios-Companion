import { useCallback, useMemo } from 'react';
import {
  FlatList,
  RefreshControl,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';

import { ThumbCard } from '@/components/media-card';
import { EmptyView, ErrorView, ListFooter, LoadingView } from '@/components/status-views';
import { Colors, Spacing } from '@/constants/theme';
import { useItemActions } from '@/features/actions/item-actions';
import { useLibraryItems } from '@/hooks/use-library-items';
import { landscapeUrl, type MediaItem } from '@/models/media';
import { useSession } from '@/state/session';
import { chunk } from '@/utils/alphabet';

const PADDING = Spacing.md;
const GAP = Spacing.sm;
const COLUMNS = 2;
const THUMB_ROW_EXTRA = 56; // title (40) + row marginBottom (16)

/** Music videos library: 16:9 thumbnail grid, A to Z. */
export function MusicVideosLibrary({ libraryId }: { libraryId: string }) {
  const { session } = useSession();
  const { openActions } = useItemActions();
  const { width } = useWindowDimensions();
  const { items, isLoading, isError, error, refetch, isRefetching, isLoadingMore, loadMoreError, loadMore, total } =
    useLibraryItems(libraryId, 'MusicVideo', 'SortName');

  const cellWidth = Math.floor((width - PADDING * 2 - GAP * (COLUMNS - 1)) / COLUMNS);
  const rowHeight = Math.round((cellWidth * 9) / 16) + THUMB_ROW_EXTRA;
  const rows = useMemo(() => chunk(items, COLUMNS), [items]);

  const getItemLayout = useCallback(
    (_data: ArrayLike<MediaItem[]> | null | undefined, index: number) => ({
      length: rowHeight,
      offset: rowHeight * index,
      index,
    }),
    [rowHeight],
  );

  if (!session) return null;
  if (isLoading && items.length === 0) return <LoadingView />;
  if (isError && items.length === 0) {
    return (
      <ErrorView
        message={error instanceof Error ? error.message : undefined}
        onRetry={() => void refetch()}
      />
    );
  }
  if (total === 0 && items.length === 0) {
    return <EmptyView message="This library has no music videos yet." />;
  }

  const serverUrl = session.serverUrl;
  const token = session.accessToken;

  return (
    <View style={styles.container}>
      <FlatList
        data={rows}
        keyExtractor={(row) => row[0].id}
        getItemLayout={getItemLayout}
        contentContainerStyle={styles.content}
        initialNumToRender={8}
        windowSize={9}
        refreshControl={
          <RefreshControl
            refreshing={isRefetching}
            onRefresh={() => void refetch()}
            tintColor={Colors.accent}
            colors={[Colors.accent]}
          />
        }
        ListFooterComponent={
          <ListFooter loading={isLoadingMore} error={loadMoreError} onRetry={() => void loadMore()} />
        }
        renderItem={({ item: row }) => (
          <View style={styles.row}>
            {row.map((video: MediaItem) => (
              <ThumbCard
                key={video.id}
                item={video}
                width={cellWidth}
                uri={landscapeUrl(serverUrl, token, video)}
                onPress={() =>
                  openActions({
                    id: video.id,
                    name: video.name,
                    type: video.type || 'MusicVideo',
                    year: video.year,
                  })
                }
              />
            ))}
          </View>
        )}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    paddingHorizontal: PADDING,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xxl,
  },
  row: {
    flexDirection: 'row',
    gap: GAP,
    marginBottom: Spacing.lg,
  },
});
