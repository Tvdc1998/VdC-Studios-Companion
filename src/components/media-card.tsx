import { MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import type { ComponentProps, ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Colors, FontSize, Radius, Spacing } from '@/constants/theme';
import type { MediaItem } from '@/models/media';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

interface ImageBoxProps {
  uri: string | null;
  width: number;
  height: number;
  fallbackIcon: MaterialIconName;
  borderRadius?: number;
}

function ImageBox({ uri, width, height, fallbackIcon, borderRadius = Radius.sm }: ImageBoxProps) {
  if (!uri) {
    return (
      <View
        style={[
          styles.imageBox,
          styles.imageFallback,
          { width, height, borderRadius },
        ]}
      >
        <MaterialIcons
          name={fallbackIcon}
          size={Math.max(18, Math.min(width, height) * 0.38)}
          color={Colors.textMuted}
        />
      </View>
    );
  }
  return (
    <Image
      source={{ uri }}
      style={[styles.imageBox, { width, height, borderRadius }]}
      contentFit="cover"
      transition={120}
      cachePolicy="memory-disk"
    />
  );
}

interface CardPressProps {
  onPress?: () => void;
  onLongPress?: () => void;
  children: ReactNode;
  style?: object;
}

function CardPress({ onPress, onLongPress, children, style }: CardPressProps) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      style={({ pressed }) => [style, pressed && styles.pressed]}
    >
      {children}
    </Pressable>
  );
}

interface PosterCardProps {
  item: MediaItem;
  uri: string | null;
  width: number;
  fallbackIcon?: MaterialIconName;
  onPress?: () => void;
  onLongPress?: () => void;
}

/** 2:3 poster with the title below. Used by Films, Series and Collecties. */
export function PosterCard({
  item,
  uri,
  width,
  fallbackIcon = 'movie',
  onPress,
  onLongPress,
}: PosterCardProps) {
  return (
    <CardPress onPress={onPress} onLongPress={onLongPress} style={{ width }}>
      <ImageBox uri={uri} width={width} height={Math.round(width * 1.5)} fallbackIcon={fallbackIcon} />
      <Text style={styles.posterTitle} numberOfLines={2}>
        {item.name}
      </Text>
    </CardPress>
  );
}

interface CoverCardProps {
  item: MediaItem;
  uri: string | null;
  size: number;
  subtitle?: string;
  onPress?: () => void;
  onLongPress?: () => void;
}

/** Square album cover with title and artist below. */
export function CoverCard({ item, uri, size, subtitle, onPress, onLongPress }: CoverCardProps) {
  return (
    <CardPress onPress={onPress} onLongPress={onLongPress} style={{ width: size }}>
      <ImageBox uri={uri} width={size} height={size} fallbackIcon="album" borderRadius={Radius.md} />
      <Text style={styles.coverTitle} numberOfLines={1}>
        {item.name}
      </Text>
      {/* Always render the subtitle line so every card has the same height. */}
      <Text style={styles.coverSubtitle} numberOfLines={1}>
        {subtitle || ' '}
      </Text>
    </CardPress>
  );
}

interface ThumbCardProps {
  item: MediaItem;
  uri: string | null;
  width: number;
  fallbackIcon?: MaterialIconName;
  onPress?: () => void;
  onLongPress?: () => void;
}

/** 16:9 thumbnail with the title below. Used by Muziekvideo's. */
export function ThumbCard({
  item,
  uri,
  width,
  fallbackIcon = 'music-video',
  onPress,
  onLongPress,
}: ThumbCardProps) {
  return (
    <CardPress onPress={onPress} onLongPress={onLongPress} style={{ width }}>
      <ImageBox
        uri={uri}
        width={width}
        height={Math.round((width * 9) / 16)}
        fallbackIcon={fallbackIcon}
        borderRadius={Radius.md}
      />
      <Text style={styles.thumbTitle} numberOfLines={2}>
        {item.name}
      </Text>
    </CardPress>
  );
}

interface MediaRowProps {
  uri: string | null;
  fallbackIcon: MaterialIconName;
  title: string;
  subtitle?: string;
  square?: boolean;
  onPress?: () => void;
  onLongPress?: () => void;
}

/** List row: small image on the left, title and subtitle on the right. */
export const MEDIA_ROW_HEIGHT = 68;

export function MediaRow({
  uri,
  fallbackIcon,
  title,
  subtitle,
  square = false,
  onPress,
  onLongPress,
}: MediaRowProps) {
  const imageWidth = square ? 54 : 96;
  const imageHeight = 54;
  return (
    <CardPress onPress={onPress} onLongPress={onLongPress} style={styles.row}>
      <ImageBox
        uri={uri}
        width={imageWidth}
        height={imageHeight}
        fallbackIcon={fallbackIcon}
        borderRadius={Radius.sm}
      />
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={styles.rowSubtitle} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
    </CardPress>
  );
}

const styles = StyleSheet.create({
  imageBox: {
    backgroundColor: Colors.elevated,
  },
  imageFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.75,
  },
  posterTitle: {
    marginTop: Spacing.xs + 2,
    minHeight: 34,
    maxHeight: 34,
    color: Colors.text,
    fontSize: FontSize.xs + 1,
    lineHeight: 17,
    fontWeight: '500',
  },
  coverTitle: {
    marginTop: Spacing.xs + 2,
    height: 17,
    color: Colors.text,
    fontSize: FontSize.xs + 1,
    lineHeight: 17,
    fontWeight: '600',
  },
  coverSubtitle: {
    height: 15,
    color: Colors.textSecondary,
    fontSize: FontSize.xs - 1,
    lineHeight: 15,
  },
  thumbTitle: {
    marginTop: Spacing.xs + 2,
    minHeight: 34,
    maxHeight: 34,
    color: Colors.text,
    fontSize: FontSize.xs + 1,
    lineHeight: 17,
    fontWeight: '500',
  },
  row: {
    height: MEDIA_ROW_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: 6,
    paddingHorizontal: Spacing.xs,
  },
  rowText: {
    flex: 1,
  },
  rowTitle: {
    color: Colors.text,
    fontSize: FontSize.md - 1,
    fontWeight: '500',
    lineHeight: 19,
  },
  rowSubtitle: {
    marginTop: 2,
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
  },
});
