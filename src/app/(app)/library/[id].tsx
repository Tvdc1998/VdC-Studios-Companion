import { useLocalSearchParams } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';

import { Colors, FontSize, Spacing } from '@/constants/theme';
import { MusicLibrary } from '@/features/library/music-library';
import { MusicVideosLibrary } from '@/features/library/music-videos-library';
import { PosterLibrary } from '@/features/library/poster-library';

/** Picks the right library screen for the tapped library tile. */
export default function LibraryScreen() {
  const params = useLocalSearchParams<{ id: string; name?: string; kind?: string }>();
  const { id, kind } = params;

  if (kind === 'music') return <MusicLibrary libraryId={id} />;
  if (kind === 'musicvideos') return <MusicVideosLibrary libraryId={id} />;
  if (kind === 'tvshows' || kind === 'boxsets') {
    return <PosterLibrary libraryId={id} kind={kind} />;
  }
  if (kind === 'movies') return <PosterLibrary libraryId={id} kind="movies" />;

  return (
    <View style={styles.container}>
      <Text style={styles.note}>This library type is not supported.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
    backgroundColor: Colors.background,
  },
  note: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    textAlign: 'center',
  },
});
