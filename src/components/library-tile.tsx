import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { BaseItemDto } from '@/api/types';
import { libraryLook } from '@/constants/libraries';
import { FontSize, Radius, Spacing } from '@/constants/theme';

const DEFAULT_TILE_WIDTH = 240;

interface LibraryTileProps {
  library: BaseItemDto;
  imageUrl: string | null;
  width?: number;
  onPress: () => void;
}

/**
 * One library card on the home screen: a wide 16:9 tile with the Jellyfin image
 * and the library name on top, like the Streamapp home screen.
 */
export function LibraryTile({
  library,
  imageUrl,
  width = DEFAULT_TILE_WIDTH,
  onPress,
}: LibraryTileProps) {
  const look = libraryLook(library.CollectionType);
  const height = Math.round((width * 9) / 16);
  return (
    <Pressable
      onPress={onPress}
      android_ripple={{ color: 'rgba(255,255,255,0.2)' }}
      style={({ pressed }) => [
        styles.card,
        { width, height, backgroundColor: look.color },
        pressed && styles.pressed,
      ]}
      accessibilityRole="button"
      accessibilityLabel={`Open library ${library.Name ?? ''}`}
    >
      {imageUrl ? (
        <>
          <Image
            source={{ uri: imageUrl }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={120}
            cachePolicy="memory-disk"
          />
          <View style={styles.scrim} />
          <View style={styles.scrimBottom} />
          <Text style={styles.titleOnImage} numberOfLines={2}>
            {library.Name}
          </Text>
        </>
      ) : (
        <View style={styles.fallback}>
          <MaterialIcons name={look.icon} size={38} color="#FFFFFF" />
          <Text style={styles.titleFallback} numberOfLines={2}>
            {library.Name}
          </Text>
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: Radius.lg,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.82,
  },
  scrim: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.38)',
  },
  scrimBottom: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    height: '55%',
    backgroundColor: 'rgba(0,0,0,0.28)',
  },
  titleOnImage: {
    color: '#FFFFFF',
    fontSize: 20,
    fontWeight: '700',
    textAlign: 'center',
    paddingHorizontal: Spacing.md,
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
  },
  titleFallback: {
    color: '#FFFFFF',
    fontSize: FontSize.sm,
    fontWeight: '700',
    textAlign: 'center',
  },
});
