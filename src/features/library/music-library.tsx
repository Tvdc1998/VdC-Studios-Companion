import { router } from 'expo-router';
import { useCallback, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { ALPHABET_RAIL_WIDTH, AlphabetRail } from '@/components/alphabet-rail';
import { CoverCard, MEDIA_ROW_HEIGHT, MediaRow } from '@/components/media-card';
import { EmptyView, ErrorView, ListFooter, LoadingView } from '@/components/status-views';
import { Colors, FontSize, Radius, Spacing } from '@/constants/theme';
import { useItemActions } from '@/features/actions/item-actions';
import { useLibraryItems } from '@/hooks/use-library-items';
import {
  albumArtistName,
  posterUrl,
  trackSubtitle,
  trackThumbUrl,
  type MediaItem,
} from '@/models/media';
import { useSession } from '@/state/session';
import { chunk, groupByLetter } from '@/utils/alphabet';

type MusicTab = 'albums' | 'tracks';
type LibraryQuery = ReturnType<typeof useLibraryItems>;

const PADDING = Spacing.md;
const GAP = Spacing.sm;
const ALBUM_COLUMNS = 3;
const HEADER_HEIGHT = 36;
const ALBUM_ROW_EXTRA = 54; // title (17) + artist (15) + title margin (6) + row marginBottom (16)

/** Music library with two tabs: Albums (square covers) and Tracks (A–Z list). */
export function MusicLibrary({ libraryId }: { libraryId: string }) {
  const [tab, setTab] = useState<MusicTab>('albums');
  const albumsQuery = useLibraryItems(libraryId, 'MusicAlbum', 'SortName', tab === 'albums');
  const tracksQuery = useLibraryItems(libraryId, 'Audio', 'Name', tab === 'tracks');

  return (
    <View style={styles.container}>
      <View style={styles.tabs}>
        <TabButton label="Albums" active={tab === 'albums'} onPress={() => setTab('albums')} />
        <TabButton label="Tracks" active={tab === 'tracks'} onPress={() => setTab('tracks')} />
      </View>
      {tab === 'albums' ? <AlbumsTab query={albumsQuery} /> : <TracksTab query={tracksQuery} />}
    </View>
  );
}

function TabButton({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.tab, active && styles.tabActive]}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
    </Pressable>
  );
}

function AlbumsTab({ query }: { query: LibraryQuery }) {
  const { session } = useSession();
  const { openActions } = useItemActions();
  const { width } = useWindowDimensions();
  const { items, isLoading, isError, error, refetch, isRefetching, isLoadingMore, loadMoreError, loadMore, total } =
    query;

  const coverSize = Math.floor(
    (width - PADDING * 2 - GAP * (ALBUM_COLUMNS - 1)) / ALBUM_COLUMNS,
  );
  const rowHeight = coverSize + ALBUM_ROW_EXTRA;
  const rows = useMemo(() => chunk(items, ALBUM_COLUMNS), [items]);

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
  if (total === 0 && items.length === 0) return <EmptyView message="This library has no albums yet." />;

  return (
    <FlatList
      data={rows}
      keyExtractor={(row) => row[0].id}
      getItemLayout={getItemLayout}
      contentContainerStyle={styles.albumList}
      initialNumToRender={10}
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
        <View style={styles.albumRow}>
          {row.map((album: MediaItem) => (
            <CoverCard
              key={album.id}
              item={album}
              size={coverSize}
              uri={posterUrl(session.serverUrl, session.accessToken, album)}
              subtitle={albumArtistName(album)}
              onPress={() =>
                router.push({ pathname: '/album/[id]', params: { id: album.id, name: album.name } })
              }
              onLongPress={() =>
                openActions({
                  id: album.id,
                  name: album.name,
                  type: album.type || 'MusicAlbum',
                  year: album.year,
                })
              }
            />
          ))}
        </View>
      )}
    />
  );
}

type TrackRow = { type: 'header'; letter: string } | { type: 'item'; item: MediaItem };

function TracksTab({ query }: { query: LibraryQuery }) {
  const { session } = useSession();
  const { openActions } = useItemActions();
  const { items, isLoading, isError, error, refetch, isRefetching, isLoadingMore, loadMoreError, loadMore, total } =
    query;
  const listRef = useRef<FlatList<TrackRow>>(null);

  const { rows, headerIndex, offsets, rowHeights } = useMemo(() => {
    const nextRows: TrackRow[] = [];
    const index = new Map<string, number>();
    for (const section of groupByLetter(items, 'name')) {
      index.set(section.letter, nextRows.length);
      nextRows.push({ type: 'header', letter: section.letter });
      for (const item of section.items) nextRows.push({ type: 'item', item });
    }
    // Fixed row heights give FlatList exact offsets, so rail jumps always land right.
    const heights = nextRows.map((row) =>
      row.type === 'header' ? HEADER_HEIGHT : MEDIA_ROW_HEIGHT,
    );
    const nextOffsets: number[] = [];
    let totalHeight = 0;
    for (const height of heights) {
      nextOffsets.push(totalHeight);
      totalHeight += height;
    }
    return { rows: nextRows, headerIndex: index, offsets: nextOffsets, rowHeights: heights };
  }, [items]);

  const getItemLayout = useCallback(
    (_data: ArrayLike<TrackRow> | null | undefined, index: number) => ({
      length: rowHeights[index] ?? 0,
      offset: offsets[index] ?? 0,
      index,
    }),
    [offsets, rowHeights],
  );

  const scrollToLetter = useCallback(
    (letter: string) => {
      const index = headerIndex.get(letter);
      if (index === undefined) return;
      listRef.current?.scrollToIndex({ index, animated: false, viewPosition: 0 });
    },
    [headerIndex],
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
  if (total === 0 && items.length === 0) return <EmptyView message="This library has no tracks yet." />;

  const serverUrl = session.serverUrl;
  const token = session.accessToken;

  return (
    <View style={styles.flex}>
      <FlatList
        ref={listRef}
        data={rows}
        keyExtractor={(row) => (row.type === 'header' ? `h-${row.letter}` : `i-${row.item.id}`)}
        getItemLayout={getItemLayout}
        contentContainerStyle={styles.trackList}
        initialNumToRender={16}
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
        renderItem={({ item: row }) => {
          if (row.type === 'header') {
            return (
              <View style={styles.headerRow}>
                <Text style={styles.letterHeader}>{row.letter}</Text>
              </View>
            );
          }
          const track = row.item;
          return (
            <MediaRow
              square
              uri={trackThumbUrl(serverUrl, token, track)}
              fallbackIcon="music-note"
              title={track.name}
              subtitle={trackSubtitle(track) || undefined}
              onPress={() =>
                openActions({
                  id: track.id,
                  name: track.name,
                  type: track.type || 'Audio',
                  year: track.year,
                  albumId: track.albumId,
                  album: track.album,
                })
              }
            />
          );
        }}
      />
      <AlphabetRail letters={Array.from(headerIndex.keys())} onSelect={scrollToLetter} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  flex: {
    flex: 1,
  },
  tabs: {
    flexDirection: 'row',
    alignSelf: 'center',
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.pill,
    padding: 4,
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
  },
  tab: {
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.sm,
    borderRadius: Radius.pill,
  },
  tabActive: {
    backgroundColor: Colors.accent,
  },
  tabText: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  tabTextActive: {
    color: '#FFFFFF',
  },
  albumList: {
    paddingHorizontal: PADDING,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.xxl,
  },
  albumRow: {
    flexDirection: 'row',
    gap: GAP,
    marginBottom: Spacing.lg,
  },
  trackList: {
    paddingLeft: PADDING,
    paddingRight: PADDING + ALPHABET_RAIL_WIDTH,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.xxl,
  },
  headerRow: {
    height: HEADER_HEIGHT,
    justifyContent: 'flex-end',
    paddingBottom: 6,
  },
  letterHeader: {
    color: Colors.accent,
    fontSize: FontSize.sm,
    lineHeight: 18,
    fontWeight: '700',
  },
});
