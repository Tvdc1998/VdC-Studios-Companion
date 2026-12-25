import { Ionicons } from '@expo/vector-icons';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useMemo } from 'react';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';

import { getLibraryViews } from '@/api/jellyfin';
import type { BaseItemDto } from '@/api/types';
import { LibraryTile } from '@/components/library-tile';
import { libraryLook } from '@/constants/libraries';
import { Colors, FontSize, Radius, Spacing } from '@/constants/theme';
import { useLibraryTileImages } from '@/hooks/use-library-tile-images';
import { useSession } from '@/state/session';

export default function HomeScreen() {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const { width: windowWidth } = useWindowDimensions();
  const tileWidth = Math.floor((windowWidth - Spacing.lg * 2 - Spacing.md) / 2);

  const viewsQuery = useQuery({
    queryKey: ['libraryViews', session?.serverUrl, session?.userId],
    enabled: !!session,
    queryFn: () => getLibraryViews(session!.serverUrl, session!.accessToken, session!.deviceId),
  });

  const libraries = useMemo(
    () =>
      (viewsQuery.data?.Items ?? []).filter(
        (item) => libraryLook(item.CollectionType).kind !== 'other',
      ),
    [viewsQuery.data],
  );
  const tileImages = useLibraryTileImages(libraries);

  if (!session) return null;

  function openLibrary(library: BaseItemDto) {
    const look = libraryLook(library.CollectionType);
    router.push({
      pathname: '/library/[id]',
      params: { id: library.Id, name: library.Name, kind: look.kind },
    });
  }

  function refresh() {
    void viewsQuery.refetch();
    void queryClient.invalidateQueries({ queryKey: ['libraryTile'] });
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={viewsQuery.isRefetching}
          onRefresh={refresh}
          tintColor={Colors.accent}
          colors={[Colors.accent]}
        />
      }
    >
      <Text style={styles.signedIn}>
        Signed in as {session.userName}
        {session.serverVersion ? `  ·  Jellyfin ${session.serverVersion}` : ''}
      </Text>
      {!session.isAdmin ? (
        <View style={styles.notice}>
          <Ionicons name="information-circle-outline" size={18} color={Colors.textSecondary} />
          <Text style={styles.noticeText}>
            This user is not an admin. Metadata, identify and image edits need an admin user.
          </Text>
        </View>
      ) : null}
      <Pressable
        style={({ pressed }) => [styles.seerrCard, pressed && styles.pressed]}
        onPress={() => router.push('/seerr')}
        accessibilityRole="button"
        accessibilityLabel="Open Seerr to request films and series"
      >
        <View style={styles.seerrIcon}>
          <Ionicons name="paper-plane-outline" size={20} color={Colors.accent} />
        </View>
        <View style={styles.seerrText}>
          <Text style={styles.seerrTitle}>Seerr</Text>
          <Text style={styles.seerrSubtitle}>Search and request films and series</Text>
        </View>
        <Ionicons name="chevron-forward" size={20} color={Colors.textMuted} />
      </Pressable>
      <Text style={styles.heading}>Libraries</Text>
      {viewsQuery.isLoading ? (
        <ActivityIndicator style={styles.centerBox} color={Colors.accent} size="large" />
      ) : viewsQuery.isError ? (
        <View style={styles.centerBox}>
          <Text style={styles.errorText}>
            Could not load your libraries.{'\n'}
            {viewsQuery.error instanceof Error ? viewsQuery.error.message : ''}
          </Text>
          <Pressable style={styles.retryButton} onPress={() => void viewsQuery.refetch()}>
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : libraries.length === 0 ? (
        <View style={styles.centerBox}>
          <Text style={styles.emptyText}>
            No libraries found. Check that this user can see libraries in Jellyfin.
          </Text>
        </View>
      ) : (
        <View style={styles.libraryGrid}>
          {libraries.map((item) => (
            <LibraryTile
              key={item.Id}
              library={item}
              imageUrl={tileImages[item.Id] ?? null}
              width={tileWidth}
              onPress={() => openLibrary(item)}
            />
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    paddingTop: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  signedIn: {
    marginHorizontal: Spacing.lg,
    color: Colors.textMuted,
    fontSize: FontSize.xs,
    marginBottom: Spacing.md,
  },
  notice: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.lg,
  },
  noticeText: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
    lineHeight: 18,
  },
  seerrCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginHorizontal: Spacing.lg,
    marginBottom: Spacing.lg,
  },
  pressed: {
    opacity: 0.75,
  },
  seerrIcon: {
    width: 42,
    height: 42,
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(0, 164, 220, 0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  seerrText: {
    flex: 1,
  },
  seerrTitle: {
    color: Colors.text,
    fontSize: FontSize.md,
    fontWeight: '700',
  },
  seerrSubtitle: {
    marginTop: 2,
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
  },
  heading: {
    marginHorizontal: Spacing.lg,
    color: Colors.text,
    fontSize: FontSize.lg,
    fontWeight: '700',
    marginBottom: Spacing.md,
  },
  libraryGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.sm,
    gap: Spacing.md,
  },
  centerBox: {
    alignItems: 'center',
    paddingVertical: Spacing.xxl,
    paddingHorizontal: Spacing.lg,
  },
  errorText: {
    color: '#FF9A9D',
    fontSize: FontSize.sm,
    textAlign: 'center',
    lineHeight: 20,
  },
  emptyText: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    textAlign: 'center',
    lineHeight: 20,
  },
  retryButton: {
    marginTop: Spacing.lg,
    backgroundColor: Colors.accent,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.xl,
    paddingVertical: Spacing.sm + 2,
  },
  retryText: {
    color: '#FFFFFF',
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
});
