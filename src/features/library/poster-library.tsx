import { MaterialIcons } from '@expo/vector-icons';
import { router, Stack } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import { MEDIA_ROW_HEIGHT, MediaRow, PosterCard } from '@/components/media-card';
import { EmptyView, ErrorView, ListFooter, LoadingView } from '@/components/status-views';
import { Colors, FontSize, Spacing } from '@/constants/theme';
import { useItemActions } from '@/features/actions/item-actions';
import { useLibraryItems } from '@/hooks/use-library-items';
import { landscapeUrl, posterUrl, type MediaItem } from '@/models/media';
import { useSession } from '@/state/session';
import { chunk, groupByLetter } from '@/utils/alphabet';
import { readStored, writeStored } from '@/utils/storage';

type ViewMode = 'grid' | 'list';

interface PosterLibraryProps {
  libraryId: string;
  kind: 'movies' | 'tvshows' | 'boxsets';
}

const ITEM_TYPES: Record<PosterLibraryProps['kind'], string> = {
  movies: 'Movie',
  tvshows: 'Series',
  boxsets: 'BoxSet',
};

const FALLBACK_ICONS = {
  movies: 'movie',
  tvshows: 'tv',
  boxsets: 'video-library',
} as const;

const PADDING = Spacing.md;
const GAP = Spacing.sm;
const COLUMNS = 3;
const HEADER_HEIGHT = 36;
const GRID_ROW_EXTRA = 44; // title (40) + row marginBottom (4)
const LIST_ROW_HEIGHT = MEDIA_ROW_HEIGHT;

type Row =
  | { type: 'header'; letter: string }
  | { type: 'grid'; items: MediaItem[] }
  | { type: 'item'; item: MediaItem };

/**
 * A–Z library screen for Films, Series and Collecties.
 * Poster grid or thumbnail list; the button at the top right switches.
 */
export function PosterLibrary({ libraryId, kind }: PosterLibraryProps) {
  const { session } = useSession();
  const { openActions } = useItemActions();
  const { width } = useWindowDimensions();
  const [viewMode, setViewMode] = useState<ViewMode>('grid');
  const listRef = useRef<FlatList<Row>>(null);

  const query = useLibraryItems(libraryId, ITEM_TYPES[kind], 'SortName');
  const { items, isLoading, isError, error, refetch, isRefetching, isLoadingMore, loadMoreError, loadMore, total } =
    query;

  const storageKey = `jellyfin-companion.viewmode.${libraryId}`;

  useEffect(() => {
    let active = true;
    (async () => {
      const stored = await readStored(storageKey);
      if (active && (stored === 'grid' || stored === 'list')) setViewMode(stored);
    })();
    return () => {
      active = false;
    };
  }, [storageKey]);

  const toggleViewMode = useCallback(() => {
    setViewMode((previous) => {
      const next: ViewMode = previous === 'grid' ? 'list' : 'grid';
      void writeStored(storageKey, next);
      return next;
    });
  }, [storageKey]);

  const cellWidth = Math.floor(
    (width - PADDING * 2 - ALPHABET_RAIL_WIDTH - GAP * (COLUMNS - 1)) / COLUMNS,
  );
  const posterHeight = Math.round(cellWidth * 1.5);

  const { rows, headerIndex, offsets, rowHeights } = useMemo(() => {
    const sections = groupByLetter(items, 'sortName');
    const nextRows: Row[] = [];
    const index = new Map<string, number>();
    for (const section of sections) {
      index.set(section.letter, nextRows.length);
      nextRows.push({ type: 'header', letter: section.letter });
      if (viewMode === 'grid') {
        for (const rowItems of chunk(section.items, COLUMNS)) {
          nextRows.push({ type: 'grid', items: rowItems });
        }
      } else {
        for (const item of section.items) nextRows.push({ type: 'item', item });
      }
    }
    // Fixed row heights give FlatList exact offsets, so rail jumps always land right.
    const gridHeight = posterHeight + GRID_ROW_EXTRA;
    const heights = nextRows.map((row) => {
      if (row.type === 'header') return HEADER_HEIGHT;
      return row.type === 'grid' ? gridHeight : LIST_ROW_HEIGHT;
    });
    const nextOffsets: number[] = [];
    let totalHeight = 0;
    for (const height of heights) {
      nextOffsets.push(totalHeight);
      totalHeight += height;
    }
    return { rows: nextRows, headerIndex: index, offsets: nextOffsets, rowHeights: heights };
  }, [items, viewMode, posterHeight]);

  const getItemLayout = useCallback(
    (_data: ArrayLike<Row> | null | undefined, index: number) => ({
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

  const headerButton = (
    <Pressable
      onPress={toggleViewMode}
      hitSlop={10}
      style={styles.headerButton}
      accessibilityRole="button"
      accessibilityLabel={
        viewMode === 'grid' ? 'Switch to list view with thumbnails' : 'Switch to poster view'
      }
    >
      <MaterialIcons
        name={viewMode === 'grid' ? 'view-list' : 'image'}
        size={24}
        color={Colors.text}
      />
    </Pressable>
  );

  if (isLoading && items.length === 0) {
    return (
      <View style={styles.container}>
        <Stack.Screen options={{ headerRight: () => headerButton }} />
        <LoadingView />
      </View>
    );
  }

  if (isError && items.length === 0) {
    return (
      <View style={styles.container}>
        <Stack.Screen options={{ headerRight: () => headerButton }} />
        <ErrorView
          message={error instanceof Error ? error.message : undefined}
          onRetry={() => void refetch()}
        />
      </View>
    );
  }

  if (total === 0 && items.length === 0) {
    return (
      <View style={styles.container}>
        <Stack.Screen options={{ headerRight: () => headerButton }} />
        <EmptyView message="This library has no items yet." />
      </View>
    );
  }

  const fallbackIcon = FALLBACK_ICONS[kind];
  const serverUrl = session.serverUrl;
  const token = session.accessToken;

  function openMenu(media: MediaItem) {
    openActions({
      id: media.id,
      name: media.name,
      type: media.type || ITEM_TYPES[kind],
      year: media.year,
    });
  }

  // Series open their detail screen on tap and the menu on long-press.
  function handlePress(media: MediaItem) {
    if (kind === 'tvshows') {
      router.push({ pathname: '/series/[id]', params: { id: media.id, name: media.name } });
      return;
    }
    openMenu(media);
  }

  function renderRow({ item: row }: { item: Row }) {
    if (row.type === 'header') {
      return (
        <View style={styles.headerRow}>
          <Text style={styles.letterHeader}>{row.letter}</Text>
        </View>
      );
    }
    if (row.type === 'grid') {
      return (
        <View style={styles.gridRow}>
          {row.items.map((media) => (
            <PosterCard
              key={media.id}
              item={media}
              width={cellWidth}
              uri={posterUrl(serverUrl, token, media)}
              fallbackIcon={fallbackIcon}
              onPress={() => handlePress(media)}
              onLongPress={kind === 'tvshows' ? () => openMenu(media) : undefined}
            />
          ))}
        </View>
      );
    }
    const media = row.item;
    return (
      <MediaRow
        uri={landscapeUrl(serverUrl, token, media)}
        fallbackIcon={fallbackIcon}
        title={media.name}
        subtitle={media.year ? String(media.year) : undefined}
        onPress={() => handlePress(media)}
        onLongPress={kind === 'tvshows' ? () => openMenu(media) : undefined}
      />
    );
  }

  return (
    <View style={styles.container}>
      <Stack.Screen options={{ headerRight: () => headerButton }} />
      <FlatList
        ref={listRef}
        data={rows}
        keyExtractor={(row) => {
          if (row.type === 'header') return `h-${row.letter}`;
          if (row.type === 'grid') return `g-${row.items[0].id}`;
          return `i-${row.item.id}`;
        }}
        renderItem={renderRow}
        getItemLayout={getItemLayout}
        contentContainerStyle={styles.listContent}
        initialNumToRender={12}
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
  headerButton: {
    paddingHorizontal: Spacing.xs,
  },
  listContent: {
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
  gridRow: {
    flexDirection: 'row',
    gap: GAP,
    marginBottom: 4,
  },
});
