import { MaterialIcons } from '@expo/vector-icons';
import { Stack } from 'expo-router';
import { Image } from 'expo-image';
import { useMemo } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { errorMessage } from '@/api/jellyfin';
import { HeaderMenuButton } from '@/components/header-menu-button';
import { EmptyView, ErrorView, LoadingView } from '@/components/status-views';
import { Colors, FontSize, Radius, Spacing } from '@/constants/theme';
import { useItemActions } from '@/features/actions/item-actions';
import { useAlbumTracks } from '@/hooks/use-album-tracks';
import { useItem } from '@/hooks/use-item';
import { albumArtistName, posterUrl, toMediaItem, type MediaItem } from '@/models/media';
import { useSession } from '@/state/session';
import { formatRuntime, formatTrackTime, totalRuntime } from '@/utils/format';

const EMPTY_TRACKS: MediaItem[] = [];
const PADDING = Spacing.lg;

type AlbumRow = { type: 'disc'; label: string } | { type: 'track'; track: MediaItem };

/** Album screen: cover, album info and the track list. Tap a track for its menu. */
export function AlbumDetail({ albumId }: { albumId: string }) {
  const { session } = useSession();
  const { openActions } = useItemActions();
  const itemQuery = useItem(albumId);
  const tracksQuery = useAlbumTracks(albumId);
  const tracks = tracksQuery.data ?? EMPTY_TRACKS;

  const rows = useMemo<AlbumRow[]>(() => {
    const discs = new Set<number>();
    for (const track of tracks) {
      if (track.parentIndexNumber != null) discs.add(track.parentIndexNumber);
    }
    const multiDisc = discs.size > 1;
    const out: AlbumRow[] = [];
    let lastDisc: number | null = null;
    for (const track of tracks) {
      if (multiDisc && track.parentIndexNumber != null && track.parentIndexNumber !== lastDisc) {
        out.push({ type: 'disc', label: `Disc ${track.parentIndexNumber}` });
        lastDisc = track.parentIndexNumber;
      }
      out.push({ type: 'track', track });
    }
    return out;
  }, [tracks]);

  if (!session) return null;
  if (itemQuery.isLoading) return <LoadingView />;
  if (itemQuery.isError) {
    return (
      <ErrorView
        message={errorMessage(itemQuery.error)}
        onRetry={() => void itemQuery.refetch()}
      />
    );
  }
  if (!itemQuery.data) return <LoadingView />;

  const album = itemQuery.data;
  const serverUrl = session.serverUrl;
  const token = session.accessToken;
  const albumItem = toMediaItem(album);
  const coverUri = posterUrl(serverUrl, token, albumItem);
  const artist = albumArtistName(albumItem);
  const metaText = [
    album.ProductionYear ? String(album.ProductionYear) : null,
    tracks.length > 0 ? `${tracks.length} ${tracks.length === 1 ? 'track' : 'tracks'}` : null,
    formatRuntime(totalRuntime(tracks.map((track) => track.runtimeTicks))),
  ]
    .filter(Boolean)
    .join(' · ');

  const refreshing = itemQuery.isRefetching || tracksQuery.isRefetching;

  function refreshAll() {
    void itemQuery.refetch();
    void tracksQuery.refetch();
  }

  function openAlbumMenu() {
    openActions({
      id: album.Id,
      name: album.Name,
      type: album.Type || 'MusicAlbum',
      year: album.ProductionYear ?? null,
    });
  }

  function openTrack(track: MediaItem) {
    openActions({
      id: track.id,
      name: track.name,
      type: track.type || 'Audio',
      albumId: track.albumId ?? album.Id,
      album: track.album ?? album.Name,
    });
  }

  const listHeader = (
    <View style={styles.headerBlock}>
      <View style={styles.heroRow}>
        {coverUri ? (
          <Image
            source={{ uri: coverUri }}
            style={styles.cover}
            contentFit="cover"
            transition={150}
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={[styles.cover, styles.coverFallback]}>
            <MaterialIcons name="album" size={40} color={Colors.textMuted} />
          </View>
        )}
        <View style={styles.heroText}>
          <Text style={styles.albumTitle}>{album.Name}</Text>
          {artist ? <Text style={styles.artist}>{artist}</Text> : null}
          {metaText ? <Text style={styles.metaLine}>{metaText}</Text> : null}
        </View>
      </View>
      {album.Overview ? (
        <Text style={styles.overview} numberOfLines={4}>
          {album.Overview}
        </Text>
      ) : null}
      <Text style={styles.sectionTitle}>Tracks</Text>
    </View>
  );

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{ headerRight: () => <HeaderMenuButton onPress={openAlbumMenu} label="Album options" /> }}
      />
      <FlatList
        data={rows}
        keyExtractor={(row) => (row.type === 'disc' ? `disc-${row.label}` : row.track.id)}
        contentContainerStyle={styles.content}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          tracksQuery.isLoading ? (
            <ActivityIndicator style={styles.listSpinner} color={Colors.accent} />
          ) : tracksQuery.isError ? (
            <ErrorView
              message={errorMessage(tracksQuery.error)}
              onRetry={() => void tracksQuery.refetch()}
            />
          ) : (
            <EmptyView message="This album has no tracks." />
          )
        }
        renderItem={({ item: row }) => {
          if (row.type === 'disc') {
            return <Text style={styles.discHeader}>{row.label}</Text>;
          }
          const track = row.track;
          const trackArtists = track.artists.join(', ');
          return (
            <TrackRow
              track={track}
              showArtist={!!trackArtists && trackArtists !== artist}
              onPress={() => openTrack(track)}
            />
          );
        }}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refreshAll}
            tintColor={Colors.accent}
            colors={[Colors.accent]}
          />
        }
      />
    </View>
  );
}

interface TrackRowProps {
  track: MediaItem;
  showArtist: boolean;
  onPress: () => void;
}

function TrackRow({ track, showArtist, onPress }: TrackRowProps) {
  const runtime = formatTrackTime(track.runtimeTicks);
  return (
    <View style={styles.trackRow}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.trackMain, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Options for ${track.name}`}
      >
        <Text style={styles.trackNumber}>{track.indexNumber ?? '–'}</Text>
        <View style={styles.trackText}>
          <Text style={styles.trackTitle} numberOfLines={1}>
            {track.name}
          </Text>
          {showArtist ? (
            <Text style={styles.trackArtist} numberOfLines={1}>
              {track.artists.join(', ')}
            </Text>
          ) : null}
        </View>
        {runtime ? <Text style={styles.trackRuntime}>{runtime}</Text> : null}
      </Pressable>
      <Pressable
        onPress={onPress}
        hitSlop={10}
        style={styles.moreButton}
        accessibilityRole="button"
        accessibilityLabel={`Options for ${track.name}`}
      >
        <MaterialIcons name="more-vert" size={20} color={Colors.textSecondary} />
      </Pressable>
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
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  headerBlock: {
    marginBottom: Spacing.xs,
  },
  heroRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  cover: {
    width: 112,
    height: 112,
    borderRadius: Radius.md,
    backgroundColor: Colors.elevated,
  },
  coverFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroText: {
    flex: 1,
    paddingTop: Spacing.xs,
    gap: Spacing.xs,
  },
  albumTitle: {
    color: Colors.text,
    fontSize: FontSize.lg,
    fontWeight: '700',
    lineHeight: 26,
  },
  artist: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm + 1,
    fontWeight: '500',
  },
  metaLine: {
    color: Colors.textMuted,
    fontSize: FontSize.xs + 1,
  },
  overview: {
    marginTop: Spacing.md,
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    lineHeight: 21,
  },
  sectionTitle: {
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
    color: Colors.text,
    fontSize: FontSize.md + 1,
    fontWeight: '700',
  },
  discHeader: {
    marginTop: Spacing.md,
    marginBottom: Spacing.xs,
    color: Colors.accent,
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
  },
  listSpinner: {
    paddingVertical: Spacing.xl,
  },
  pressed: {
    opacity: 0.75,
  },
  trackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.md - 1,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  trackMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
  },
  trackNumber: {
    width: 26,
    textAlign: 'center',
    color: Colors.textMuted,
    fontSize: FontSize.sm,
    fontVariant: ['tabular-nums'],
  },
  trackText: {
    flex: 1,
  },
  trackTitle: {
    color: Colors.text,
    fontSize: FontSize.sm + 1,
    fontWeight: '500',
    lineHeight: 20,
  },
  trackArtist: {
    marginTop: 2,
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
  },
  trackRuntime: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs + 1,
    fontVariant: ['tabular-nums'],
  },
  moreButton: {
    paddingHorizontal: Spacing.xs,
    paddingVertical: Spacing.xs,
  },
});
