import { MaterialIcons } from '@expo/vector-icons';
import { Stack } from 'expo-router';
import { Image } from 'expo-image';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { errorMessage, itemImageUrl } from '@/api/jellyfin';
import { BottomSheet } from '@/components/bottom-sheet';
import { HeaderMenuButton } from '@/components/header-menu-button';
import { EmptyView, ErrorView, LoadingView } from '@/components/status-views';
import { Colors, FontSize, Radius, Spacing } from '@/constants/theme';
import { useItemActions } from '@/features/actions/item-actions';
import { useItem } from '@/hooks/use-item';
import { useEpisodes, useSeasons } from '@/hooks/use-series';
import { posterUrl, toMediaItem, type MediaItem } from '@/models/media';
import { useSession } from '@/state/session';
import { formatRuntime } from '@/utils/format';

const EMPTY_SEASONS: MediaItem[] = [];
const EMPTY_EPISODES: MediaItem[] = [];

const PADDING = Spacing.lg;

/** Series screen: poster, overview, season selector and the episode list. */
export function SeriesDetail({ seriesId }: { seriesId: string }) {
  const { session } = useSession();
  const { openActions } = useItemActions();
  const itemQuery = useItem(seriesId);
  const seasonsQuery = useSeasons(seriesId);
  const seasons = seasonsQuery.data ?? EMPTY_SEASONS;
  const [pickedSeasonId, setPickedSeasonId] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);

  // Start on the first normal season. Specials (season 0) are in the picker too.
  const defaultSeasonId = useMemo(() => {
    if (seasons.length === 0) return null;
    return (seasons.find((season) => (season.indexNumber ?? 0) > 0) ?? seasons[0]).id;
  }, [seasons]);

  const activeSeasonId = pickedSeasonId ?? defaultSeasonId;
  const activeSeason = seasons.find((season) => season.id === activeSeasonId) ?? null;
  const episodesQuery = useEpisodes(seriesId, activeSeasonId, seasonsQuery.isSuccess);
  const episodes = episodesQuery.data ?? EMPTY_EPISODES;

  if (!session) return null;
  if (itemQuery.isLoading || seasonsQuery.isLoading) return <LoadingView />;
  if (itemQuery.isError || seasonsQuery.isError) {
    return (
      <ErrorView
        message={errorMessage(itemQuery.error ?? seasonsQuery.error)}
        onRetry={() => {
          void itemQuery.refetch();
          void seasonsQuery.refetch();
        }}
      />
    );
  }
  if (!itemQuery.data) return <LoadingView />;

  const series = itemQuery.data;
  const serverUrl = session.serverUrl;
  const token = session.accessToken;
  const posterUri = posterUrl(serverUrl, token, toMediaItem(series));
  const seriesThumbUri =
    itemImageUrl(serverUrl, token, series.Id, 'Thumb', series.ImageTags?.Thumb, { maxWidth: 360 }) ??
    posterUri;

  const genreLine = (series.Genres ?? []).slice(0, 3).join(' · ');
  const metaLine = [
    series.ProductionYear,
    seasons.length > 0
      ? `${seasons.length} ${seasons.length === 1 ? 'season' : 'seasons'}`
      : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const refreshing =
    itemQuery.isRefetching || seasonsQuery.isRefetching || episodesQuery.isRefetching;

  function refreshAll() {
    void itemQuery.refetch();
    void seasonsQuery.refetch();
    void episodesQuery.refetch();
  }

  function openSeriesMenu() {
    openActions({
      id: series.Id,
      name: series.Name,
      type: series.Type || 'Series',
      year: series.ProductionYear ?? null,
    });
  }

  function openEpisode(episode: MediaItem) {
    const seasonNumber = episode.parentIndexNumber ?? activeSeason?.indexNumber ?? null;
    const label =
      episode.indexNumber != null
        ? `${seasonNumber != null ? `S${seasonNumber} ` : ''}E${episode.indexNumber}`
        : undefined;
    openActions({
      id: episode.id,
      name: episode.name,
      type: episode.type || 'Episode',
      detail: label,
    });
  }

  const listHeader = (
    <View style={styles.headerBlock}>
      <View style={styles.heroRow}>
        {posterUri ? (
          <Image
            source={{ uri: posterUri }}
            style={styles.poster}
            contentFit="cover"
            transition={150}
            cachePolicy="memory-disk"
          />
        ) : (
          <View style={[styles.poster, styles.posterFallback]}>
            <MaterialIcons name="tv" size={36} color={Colors.textMuted} />
          </View>
        )}
        <View style={styles.heroText}>
          <Text style={styles.seriesTitle}>{series.Name}</Text>
          {metaLine ? <Text style={styles.metaLine}>{metaLine}</Text> : null}
          {genreLine ? <Text style={styles.genreLine}>{genreLine}</Text> : null}
        </View>
      </View>
      {series.Overview ? (
        <Text style={styles.overview} numberOfLines={5}>
          {series.Overview}
        </Text>
      ) : null}
      <View style={styles.episodeHeader}>
        <Text style={styles.sectionTitle}>Episodes</Text>
        {seasons.length > 0 ? (
          <Pressable
            style={({ pressed }) => [styles.seasonButton, pressed && styles.pressed]}
            onPress={() => setPickerOpen(true)}
            accessibilityRole="button"
            accessibilityLabel={`Choose season. Now: ${activeSeason?.name ?? ''}`}
          >
            <Text style={styles.seasonButtonText} numberOfLines={1}>
              {activeSeason?.name ?? 'Season'}
            </Text>
            <MaterialIcons name="expand-more" size={20} color={Colors.text} />
          </Pressable>
        ) : null}
      </View>
    </View>
  );

  return (
    <View style={styles.container}>
      <Stack.Screen
        options={{ headerRight: () => <HeaderMenuButton onPress={openSeriesMenu} label="Series options" /> }}
      />
      <FlatList
        data={episodes}
        keyExtractor={(episode) => episode.id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={listHeader}
        ListEmptyComponent={
          episodesQuery.isLoading ? (
            <ActivityIndicator style={styles.listSpinner} color={Colors.accent} />
          ) : episodesQuery.isError ? (
            <ErrorView
              message={errorMessage(episodesQuery.error)}
              onRetry={() => void episodesQuery.refetch()}
            />
          ) : (
            <EmptyView message="This season has no episodes." />
          )
        }
        renderItem={({ item: episode }) => (
          <EpisodeRow
            episode={episode}
            thumbUri={
              itemImageUrl(serverUrl, token, episode.id, 'Primary', episode.primaryTag, {
                maxWidth: 360,
              }) ?? seriesThumbUri
            }
            onPress={() => openEpisode(episode)}
          />
        )}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={refreshAll}
            tintColor={Colors.accent}
            colors={[Colors.accent]}
          />
        }
      />
      <BottomSheet
        visible={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Season"
        subtitle={series.Name}
      >
        <View style={styles.seasonList}>
          {seasons.map((season) => {
            const active = season.id === activeSeasonId;
            const seasonPoster = posterUrl(serverUrl, token, season);
            return (
              <Pressable
                key={season.id}
                onPress={() => {
                  setPickedSeasonId(season.id);
                  setPickerOpen(false);
                }}
                style={({ pressed }) => [styles.seasonOption, pressed && styles.optionPressed]}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={season.name}
              >
                <View style={styles.seasonOptionImageBox}>
                  {seasonPoster ? (
                    <Image
                      source={{ uri: seasonPoster }}
                      style={styles.seasonOptionImage}
                      contentFit="cover"
                      transition={100}
                    />
                  ) : (
                    <MaterialIcons name="tv" size={20} color={Colors.textMuted} />
                  )}
                </View>
                <Text
                  style={[styles.seasonOptionText, active && styles.seasonOptionTextActive]}
                  numberOfLines={1}
                >
                  {season.name}
                </Text>
                {active ? <MaterialIcons name="check" size={22} color={Colors.accent} /> : null}
              </Pressable>
            );
          })}
        </View>
      </BottomSheet>
    </View>
  );
}

interface EpisodeRowProps {
  episode: MediaItem;
  thumbUri: string | null;
  onPress: () => void;
}

function EpisodeRow({ episode, thumbUri, onPress }: EpisodeRowProps) {
  const runtime = formatRuntime(episode.runtimeTicks);
  const label = [
    episode.parentIndexNumber != null && episode.indexNumber != null
      ? `S${episode.parentIndexNumber} E${episode.indexNumber}`
      : episode.indexNumber != null
        ? `Episode ${episode.indexNumber}`
        : null,
    runtime,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <View style={styles.episodeRow}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.episodeMain, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Options for ${episode.name}`}
      >
        <View style={styles.episodeThumbBox}>
          {thumbUri ? (
            <Image
              source={{ uri: thumbUri }}
              style={styles.episodeThumb}
              contentFit="cover"
              transition={120}
              cachePolicy="memory-disk"
            />
          ) : (
            <MaterialIcons name="tv" size={26} color={Colors.textMuted} />
          )}
        </View>
        <View style={styles.episodeText}>
          <Text style={styles.episodeTitle} numberOfLines={2}>
            {episode.name}
          </Text>
          {label ? (
            <Text style={styles.episodeMeta} numberOfLines={1}>
              {label}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        onPress={onPress}
        hitSlop={12}
        style={styles.moreButton}
        accessibilityRole="button"
        accessibilityLabel={`Options for ${episode.name}`}
      >
        <MaterialIcons name="more-vert" size={22} color={Colors.textSecondary} />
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
    marginBottom: Spacing.sm,
  },
  heroRow: {
    flexDirection: 'row',
    gap: Spacing.md,
  },
  poster: {
    width: 96,
    height: 144,
    borderRadius: Radius.md,
    backgroundColor: Colors.elevated,
  },
  posterFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroText: {
    flex: 1,
    paddingTop: Spacing.xs,
    gap: Spacing.xs,
  },
  seriesTitle: {
    color: Colors.text,
    fontSize: FontSize.lg,
    fontWeight: '700',
    lineHeight: 26,
  },
  metaLine: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs + 1,
  },
  genreLine: {
    color: Colors.textMuted,
    fontSize: FontSize.xs + 1,
    lineHeight: 18,
  },
  overview: {
    marginTop: Spacing.md,
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    lineHeight: 21,
  },
  episodeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    marginTop: Spacing.lg,
    marginBottom: Spacing.xs,
  },
  sectionTitle: {
    color: Colors.text,
    fontSize: FontSize.md + 1,
    fontWeight: '700',
  },
  seasonButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    maxWidth: '62%',
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.sm,
    paddingVertical: Spacing.sm - 1,
  },
  seasonButtonText: {
    flexShrink: 1,
    color: Colors.text,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.75,
  },
  optionPressed: {
    backgroundColor: Colors.elevated,
  },
  listSpinner: {
    paddingVertical: Spacing.xl,
  },
  episodeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm + 2,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  episodeMain: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  episodeThumbBox: {
    width: 108,
    height: 61,
    borderRadius: Radius.sm,
    backgroundColor: Colors.elevated,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  episodeThumb: {
    width: '100%',
    height: '100%',
  },
  episodeText: {
    flex: 1,
  },
  episodeTitle: {
    color: Colors.text,
    fontSize: FontSize.sm + 1,
    fontWeight: '600',
    lineHeight: 19,
  },
  episodeMeta: {
    marginTop: 3,
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
  },
  moreButton: {
    padding: Spacing.xs,
  },
  seasonList: {
    gap: Spacing.xs,
    paddingBottom: Spacing.sm,
  },
  seasonOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.md,
  },
  seasonOptionImageBox: {
    width: 40,
    height: 58,
    borderRadius: Radius.sm,
    backgroundColor: Colors.elevated,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  seasonOptionImage: {
    width: '100%',
    height: '100%',
  },
  seasonOptionText: {
    flex: 1,
    color: Colors.text,
    fontSize: FontSize.md,
    fontWeight: '500',
  },
  seasonOptionTextActive: {
    color: Colors.accent,
    fontWeight: '700',
  },
});
