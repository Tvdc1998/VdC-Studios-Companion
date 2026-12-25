import { MaterialIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as WebBrowser from 'expo-web-browser';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import {
  deleteItemImage,
  downloadRemoteImage,
  errorMessage,
  itemImageVariantUrl,
  reorderItemImage,
  uploadItemImage,
} from '@/api/jellyfin';
import type { AppleAlbum, TmdbTitle } from '@/api/image-search';
import type { ItemImageInfo, RemoteImageInfo } from '@/api/types';
import { IconButton } from '@/components/icon-button';
import { ErrorView, LoadingView } from '@/components/status-views';
import { Colors, FontSize, Radius, Spacing } from '@/constants/theme';
import { itemTypeLabel } from '@/features/actions/item-actions';
import { useItem } from '@/hooks/use-item';
import { useItemImages, useRemoteImages } from '@/hooks/use-item-images';
import { albumArtistName, toMediaItem } from '@/models/media';
import { useSession } from '@/state/session';
import { base64ToBytes } from '@/utils/base64';
import { confirm, notify } from '@/utils/dialog';

import { useAppleSearch, useTmdbKey, useTmdbSearch, type SearchStatus } from './use-image-search';

const PADDING = Spacing.lg;
const GAP = Spacing.md;
const TMDB_SETTINGS_URL = 'https://www.themoviedb.org/settings/api';

type ImageSource = 'server' | 'apple' | 'tmdb';

interface ImageTypeOption {
  type: string;
  label: string;
}

/** Image types that the item type can have, with short names for the chips. */
function imageTypeOptions(itemType: string): ImageTypeOption[] {
  if (itemType === 'MusicAlbum' || itemType === 'Audio') {
    return [
      { type: 'Primary', label: 'Cover' },
      { type: 'Backdrop', label: 'Backdrop' },
      { type: 'Disc', label: 'Disc' },
    ];
  }
  const options: ImageTypeOption[] = [
    { type: 'Primary', label: 'Poster' },
    { type: 'Backdrop', label: 'Backdrop' },
  ];
  if (itemType === 'Episode' || itemType === 'Season') return options;
  options.push({ type: 'Logo', label: 'Logo' }, { type: 'Art', label: 'Art' });
  if (itemType !== 'Series') options.push({ type: 'Banner', label: 'Banner' });
  options.push({ type: 'Thumb', label: 'Thumbnail' });
  if (itemType !== 'Series') options.push({ type: 'Disc', label: 'Disc' });
  return options;
}

/** Width divided by height when the image size is known, kept in a sane range. */
function sizeAspect(width?: number | null, height?: number | null): number | null {
  if (!width || !height || width <= 0 || height <= 0) return null;
  const ratio = width / height;
  return Math.min(3.2, Math.max(0.4, ratio));
}

/**
 * Shape of the image boxes: width divided by height, and how the image fits.
 * Use the real size of the image when the server sends it, so a square cover
 * shows as a square and a wide image shows wide.
 */
function imageLayout(
  itemType: string,
  type: string,
  width?: number | null,
  height?: number | null,
): { aspect: number; fit: 'cover' | 'contain' } {
  const known = sizeAspect(width, height);
  const contain = type === 'Logo' || type === 'Banner' || type === 'Disc';
  if (known) return { aspect: known, fit: contain ? 'contain' : 'cover' };
  if (type === 'Primary') {
    if (isMusicType(itemType)) return { aspect: 1, fit: 'cover' };
    if (itemType === 'MusicVideo') return { aspect: 16 / 9, fit: 'cover' };
    return { aspect: 2 / 3, fit: 'cover' };
  }
  if (type === 'Disc') return { aspect: 1, fit: 'contain' };
  if (contain) return { aspect: 16 / 9, fit: 'contain' };
  return { aspect: 16 / 9, fit: 'cover' };
}

function isMusicType(itemType: string | undefined): boolean {
  return itemType === 'MusicAlbum' || itemType === 'Audio';
}

async function readAssetBytes(asset: ImagePicker.ImagePickerAsset): Promise<Uint8Array | null> {
  if (asset.base64) return base64ToBytes(asset.base64);
  try {
    const response = await fetch(asset.uri);
    const buffer = await response.arrayBuffer();
    return new Uint8Array(buffer);
  } catch {
    return null;
  }
}

interface SearchEmptyProps {
  status: SearchStatus;
  error: string | null;
  loadingText: string;
  emptyText: string;
  hintText: string;
  onRetry: () => void;
}

/** Message in the list while a search has no results to show. */
function SearchEmpty({ status, error, loadingText, emptyText, hintText, onRetry }: SearchEmptyProps) {
  if (status === 'loading') {
    return (
      <View style={styles.centerBox}>
        <ActivityIndicator color={Colors.accent} />
        <Text style={styles.note}>{loadingText}</Text>
      </View>
    );
  }
  if (status === 'error') {
    return (
      <View style={styles.centerBox}>
        <Text style={styles.errorText}>{error ?? 'Something went wrong.'}</Text>
        <IconButton
          icon="refresh"
          label="Try again"
          onPress={onRetry}
          variant="primary"
          style={styles.retryButton}
        />
      </View>
    );
  }
  return <Text style={styles.note}>{status === 'done' ? emptyText : hintText}</Text>;
}

/**
 * Edit images of one item: view and delete the images on the server,
 * choose the main image, pick one from the server's providers or from
 * Apple Music / TMDB, or upload one.
 */
export function ImageEditor({ itemId }: { itemId: string }) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const { width } = useWindowDimensions();
  const itemQuery = useItem(itemId);
  const imagesQuery = useItemImages(itemId);
  const [selectedType, setSelectedType] = useState('Primary');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [source, setSource] = useState<ImageSource>('server');
  const [showKeyForm, setShowKeyForm] = useState(false);
  const [keyInput, setKeyInput] = useState('');

  const itemType = itemQuery.data?.Type ?? '';
  const itemLoaded = itemQuery.data !== undefined;
  const musicItem = isMusicType(itemQuery.data?.Type);

  const appleInitial = useMemo(() => {
    const data = itemQuery.data;
    if (!data || !isMusicType(data.Type)) return '';
    const name = (data.Name ?? '').trim();
    const artist = albumArtistName(toMediaItem(data)).trim();
    if (!name) return artist;
    if (!artist || name.toLowerCase().includes(artist.toLowerCase())) return name;
    return `${artist} ${name}`;
  }, [itemQuery.data]);

  const tmdbInitial = useMemo(() => {
    const data = itemQuery.data;
    if (!data || isMusicType(data.Type)) return '';
    return (data.Name ?? '').trim();
  }, [itemQuery.data]);

  const typeOptions = useMemo(() => imageTypeOptions(itemType), [itemType]);
  const remoteQuery = useRemoteImages(itemId, selectedType, !!session && itemLoaded);
  const appleSearch = useAppleSearch(appleInitial, itemLoaded && source === 'apple');
  const tmdbKey = useTmdbKey();
  const tmdbSearch = useTmdbSearch(tmdbInitial, tmdbKey.key, itemLoaded && source === 'tmdb');

  if (!session) return null;
  if (itemQuery.isLoading || imagesQuery.isLoading) return <LoadingView />;
  if (itemQuery.isError || imagesQuery.isError) {
    return (
      <ErrorView
        message={errorMessage(itemQuery.error ?? imagesQuery.error)}
        onRetry={() => {
          void itemQuery.refetch();
          void imagesQuery.refetch();
        }}
      />
    );
  }
  if (!itemQuery.data) return <LoadingView />;

  const item = itemQuery.data;
  const serverUrl = session.serverUrl;
  const token = session.accessToken;
  const deviceId = session.deviceId;
  const images = imagesQuery.data ?? [];
  const currentImages = images
    .filter((image) => image.ImageType === selectedType)
    .sort((a, b) => a.ImageIndex - b.ImageIndex);
  const labelFor = (type: string) =>
    typeOptions.find((option) => option.type === type)?.label ?? type;
  const activeLabel = labelFor(selectedType).toLowerCase();
  const cardWidth = Math.floor((width - PADDING * 2 - GAP) / 2);
  const refreshing =
    itemQuery.isRefetching || imagesQuery.isRefetching || remoteQuery.isRefetching;

  const sourceOptions: { id: ImageSource; label: string }[] = musicItem
    ? [
        { id: 'server', label: 'Jellyfin server' },
        { id: 'apple', label: 'Apple Music' },
      ]
    : [
        { id: 'server', label: 'Jellyfin server' },
        { id: 'tmdb', label: 'TMDB' },
      ];

  const tmdbTypeSupported = selectedType === 'Primary' || selectedType === 'Backdrop';
  const tmdbVisible =
    source === 'tmdb' && tmdbTypeSupported && tmdbKey.loaded && !!tmdbKey.key && !showKeyForm;
  const tmdbItems = tmdbVisible
    ? tmdbSearch.results.filter((title) =>
        selectedType === 'Backdrop' ? !!title.backdropSmall : !!title.posterSmall,
      )
    : [];

  function refreshAll() {
    void itemQuery.refetch();
    void imagesQuery.refetch();
    void remoteQuery.refetch();
  }

  function refreshAfterChange() {
    // Use the new data at once and refresh only what an image change can touch.
    void queryClient.invalidateQueries({ queryKey: ['itemImages', serverUrl, itemId] });
    void queryClient.invalidateQueries({ queryKey: ['item', serverUrl] });
    void queryClient.invalidateQueries({ queryKey: ['libraryItems'] });
    void queryClient.invalidateQueries({ queryKey: ['seasons'] });
    void queryClient.invalidateQueries({ queryKey: ['episodes'] });
    void queryClient.invalidateQueries({ queryKey: ['albumTracks'] });
  }

  async function handleDelete(image: ItemImageInfo) {
    const ok = await confirm(
      'Delete image?',
      `Remove this ${labelFor(image.ImageType).toLowerCase()} image from "${item.Name}"?`,
      'Delete',
      true,
    );
    if (!ok) return;
    const key = `current-${image.ImageIndex}`;
    setBusyKey(key);
    try {
      await deleteItemImage(serverUrl, token, deviceId, itemId, image.ImageType, image.ImageIndex);
      refreshAfterChange();
    } catch (error) {
      notify('Could not delete the image', errorMessage(error));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleMakeMain(image: ItemImageInfo) {
    const key = `current-${image.ImageIndex}`;
    setBusyKey(key);
    try {
      await reorderItemImage(serverUrl, token, deviceId, itemId, image.ImageType, image.ImageIndex, 0);
      refreshAfterChange();
    } catch (error) {
      notify('Could not move the image', errorMessage(error));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleDownload(remote: RemoteImageInfo) {
    if (!remote.Url) return;
    const ok = await confirm(
      'Use this image?',
      `Jellyfin downloads this ${activeLabel} image from ${remote.ProviderName || 'the provider'} for "${item.Name}".`,
      'Use image',
    );
    if (!ok) return;
    const key = `remote-${remote.Url}`;
    setBusyKey(key);
    try {
      await downloadRemoteImage(serverUrl, token, deviceId, itemId, selectedType, remote.Url);
      refreshAfterChange();
      notify('Image saved', `The new ${activeLabel} image is saved.`);
    } catch (error) {
      notify('Could not download the image', errorMessage(error));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleExternalDownload(
    url: string,
    key: string,
    sourceName: string,
    what: string,
  ) {
    const ok = await confirm(
      'Use this image?',
      `Jellyfin downloads this ${what} from ${sourceName} for "${item.Name}".`,
      'Use image',
    );
    if (!ok) return;
    setBusyKey(key);
    try {
      await downloadRemoteImage(serverUrl, token, deviceId, itemId, selectedType, url);
      refreshAfterChange();
      notify('Image saved', `The new ${activeLabel} image is saved.`);
    } catch (error) {
      notify('Could not download the image', errorMessage(error));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSaveKey() {
    const clean = keyInput.trim();
    if (!clean) {
      notify('No key entered', 'Paste your TMDB API key first.');
      return;
    }
    try {
      await tmdbKey.save(clean);
    } catch (error) {
      notify('Could not save the key', errorMessage(error));
      return;
    }
    setShowKeyForm(false);
    const searchTerm = tmdbSearch.term.trim() || item.Name?.trim() || '';
    void tmdbSearch.search(searchTerm, clean);
  }

  async function handleOpenTmdbSettings() {
    try {
      await WebBrowser.openBrowserAsync(TMDB_SETTINGS_URL);
    } catch {
      notify(
        'Could not open the browser',
        'Go to themoviedb.org, open your account settings, then API.',
      );
    }
  }

  async function handleUpload() {
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          notify('No access to your photos', 'Allow photo access to upload an image.');
          return;
        }
      }
      const picked = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        quality: 0.9,
        base64: true,
      });
      if (picked.canceled || picked.assets.length === 0) return;
      const asset = picked.assets[0];
      const bytes = await readAssetBytes(asset);
      if (!bytes || bytes.length === 0) {
        notify('Could not read the image', 'Try another image.');
        return;
      }
      setUploading(true);
      const contentType = asset.mimeType || 'image/jpeg';
      await uploadItemImage(serverUrl, token, deviceId, itemId, selectedType, bytes, contentType);
      refreshAfterChange();
      notify('Image uploaded', `The new ${activeLabel} image is saved.`);
    } catch (error) {
      notify('Could not upload the image', errorMessage(error));
    } finally {
      setUploading(false);
    }
  }

  const searchStatus = appleSearch.status;
  const tmdbStatus = tmdbSearch.status;

  const listHeader = (
    <View>
      <Text style={styles.itemName}>{item.Name}</Text>
      <Text style={styles.itemMeta}>{itemTypeLabel(item.Type ?? '')}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.chips}
      >
        {typeOptions.map((option) => {
          const active = option.type === selectedType;
          return (
            <Pressable
              key={option.type}
              onPress={() => setSelectedType(option.type)}
              style={[styles.chip, active && styles.chipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={option.label}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>
          Current {activeLabel}
          {currentImages.length > 0 ? ` (${currentImages.length})` : ''}
        </Text>
        <IconButton
          icon="file-upload"
          label={`Upload a new ${activeLabel} image from your phone`}
          onPress={() => void handleUpload()}
          variant="primary"
          busy={uploading}
        />
      </View>

      {currentImages.length === 0 ? (
        <Text style={styles.emptyNote}>
          No {activeLabel} image yet. Upload one, or find one below.
        </Text>
      ) : (
        <View style={styles.currentGrid}>
          {currentImages.map((image) => {
            const layout = imageLayout(itemType, image.ImageType, image.Width, image.Height);
            const uri = itemImageVariantUrl(
              serverUrl,
              token,
              itemId,
              image.ImageType,
              image.ImageIndex,
              image.ImageTag,
              { maxWidth: 480 },
            );
            const key = `current-${image.ImageIndex}`;
            const busy = busyKey === key;
            const boxHeight = Math.round(cardWidth / layout.aspect);
            return (
              <View key={key} style={[styles.currentCard, { width: cardWidth }]}>
                <View style={[styles.imageBox, { width: cardWidth, height: boxHeight }]}>
                  <Image
                    source={{ uri }}
                    style={styles.fill}
                    contentFit={layout.fit}
                    transition={120}
                    cachePolicy="memory-disk"
                  />
                  {image.ImageIndex === 0 && currentImages.length > 1 ? (
                    <View style={styles.mainBadge}>
                      <Text style={styles.mainBadgeText}>Main</Text>
                    </View>
                  ) : null}
                </View>
                <View style={styles.currentFooter}>
                  {image.ImageIndex > 0 ? (
                    <IconButton
                      icon="star-outline"
                      label={`Make this the main ${activeLabel} image`}
                      onPress={() => void handleMakeMain(image)}
                      variant="ghost"
                      size="sm"
                      color={Colors.accent}
                      disabled={busy || busyKey !== null}
                    />
                  ) : (
                    <Text style={styles.inUseText}>In use</Text>
                  )}
                  <IconButton
                    icon="delete-outline"
                    label={`Delete this ${activeLabel} image`}
                    onPress={() => void handleDelete(image)}
                    variant="ghost"
                    size="sm"
                    color={Colors.danger}
                    iconSize={21}
                    busy={busy}
                    disabled={busyKey !== null}
                  />
                </View>
              </View>
            );
          })}
        </View>
      )}

      <View style={styles.sectionHeader}>
        <Text style={styles.sectionTitle}>Find images</Text>
      </View>
      <View style={styles.sourceRow}>
        {sourceOptions.map((option) => {
          const active = source === option.id;
          return (
            <Pressable
              key={option.id}
              onPress={() => setSource(option.id)}
              style={[styles.sourceChip, active && styles.sourceChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Find images with ${option.label}`}
            >
              <Text style={[styles.sourceChipText, active && styles.sourceChipTextActive]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {source === 'server' ? (
        <Text style={styles.sectionHint}>
          Images that your Jellyfin server found for this item. Tap one to use it.
        </Text>
      ) : null}

      {source === 'apple' ? (
        <>
          <View style={styles.searchRow}>
            <TextInput
              style={[styles.input, styles.searchInput]}
              value={appleSearch.term}
              onChangeText={appleSearch.setTerm}
              placeholder="Artist or album"
              placeholderTextColor={Colors.textMuted}
              returnKeyType="search"
              onSubmitEditing={() => void appleSearch.search(appleSearch.term)}
              autoCorrect={false}
              accessibilityLabel="Apple Music search words"
            />
            <IconButton
              icon="search"
              label="Search Apple Music"
              onPress={() => void appleSearch.search(appleSearch.term)}
              variant="primary"
              busy={searchStatus === 'loading'}
            />
          </View>
          <Text style={[styles.sectionHint, styles.searchHint]}>
            Album covers from the Apple Music store. Tap a cover to use it.
          </Text>
        </>
      ) : null}

      {source === 'tmdb' ? (
        !tmdbTypeSupported ? (
          <Text style={[styles.emptyNote, styles.searchHint]}>
            TMDB search gives posters and backdrops. Choose Poster or Backdrop above to use it.
          </Text>
        ) : !tmdbKey.loaded ? null : !tmdbKey.key || showKeyForm ? (
          <View style={styles.keyBox}>
            <Text style={styles.keyTitle}>Your TMDB API key</Text>
            <Text style={styles.keyHint}>
              TMDB needs your own free API key. Get it on themoviedb.org under Settings → API (use the
              open button below). Paste the API Key (v3) or the API Read Access Token (v4) here. The
              key is saved on this phone only.
            </Text>
            <TextInput
              style={styles.input}
              value={keyInput}
              onChangeText={setKeyInput}
              placeholder="TMDB API key"
              placeholderTextColor={Colors.textMuted}
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="TMDB API key"
            />
            <View style={styles.keyButtons}>
              <IconButton
                icon="check"
                label="Save TMDB key"
                onPress={() => void handleSaveKey()}
                variant="primary"
              />
              {tmdbKey.key ? (
                <IconButton
                  icon="close"
                  label="Cancel"
                  onPress={() => setShowKeyForm(false)}
                  variant="secondary"
                />
              ) : null}
              <IconButton
                icon="open-in-new"
                label="Open TMDB API settings"
                onPress={() => void handleOpenTmdbSettings()}
                variant="secondary"
              />
            </View>
          </View>
        ) : (
          <>
            <View style={styles.searchRow}>
              <TextInput
                style={[styles.input, styles.searchInput]}
                value={tmdbSearch.term}
                onChangeText={tmdbSearch.setTerm}
                placeholder="Film or series title"
                placeholderTextColor={Colors.textMuted}
                returnKeyType="search"
                onSubmitEditing={() => void tmdbSearch.search(tmdbSearch.term)}
                autoCorrect={false}
                accessibilityLabel="TMDB search words"
              />
              <IconButton
                icon="search"
                label="Search TMDB"
                onPress={() => void tmdbSearch.search(tmdbSearch.term)}
                variant="primary"
                busy={tmdbStatus === 'loading'}
              />
            </View>
            <View style={styles.tmdbFooterRow}>
              <Text style={[styles.sectionHint, styles.tmdbHint]}>
                {selectedType === 'Backdrop'
                  ? 'Backdrops from TMDB. Tap one to use it.'
                  : 'Poster images from TMDB. Tap one to use it.'}
              </Text>
              <IconButton
                icon="vpn-key"
                label="Change TMDB key"
                onPress={() => {
                  setKeyInput(tmdbKey.key ?? '');
                  setShowKeyForm(true);
                }}
                variant="secondary"
                size="sm"
              />
            </View>
          </>
        )
      ) : null}
    </View>
  );

  function renderRemoteItem({ item: remote }: { item: RemoteImageInfo }) {
    const layout = imageLayout(itemType, selectedType, remote.Width, remote.Height);
    const uri = remote.ThumbnailUrl || remote.Url || null;
    const key = `remote-${remote.Url ?? uri ?? ''}`;
    const busy = busyKey === key;
    const meta = [
      remote.ProviderName,
      remote.Language ? remote.Language.toUpperCase() : null,
      remote.Width && remote.Height ? `${remote.Width}×${remote.Height}` : null,
    ]
      .filter(Boolean)
      .join(' · ');
    return (
      <Pressable
        style={({ pressed }) => [styles.remoteCard, { width: cardWidth }, pressed && styles.pressed]}
        onPress={() => void handleDownload(remote)}
        disabled={busyKey !== null}
        accessibilityRole="button"
        accessibilityLabel={`Use image from ${remote.ProviderName ?? 'provider'}`}
      >
        <View
          style={[
            styles.imageBox,
            styles.remoteBox,
            { width: cardWidth, height: Math.round(cardWidth / layout.aspect) },
          ]}
        >
          {uri ? (
            <Image
              source={{ uri }}
              style={styles.fill}
              contentFit={layout.fit}
              transition={120}
              cachePolicy="memory-disk"
            />
          ) : (
            <MaterialIcons name="image" size={28} color={Colors.textMuted} />
          )}
          {busy ? (
            <View style={styles.busyOverlay}>
              <ActivityIndicator color="#FFFFFF" />
            </View>
          ) : null}
        </View>
        <Text style={styles.remoteMeta} numberOfLines={1}>
          {meta || 'Image'}
        </Text>
      </Pressable>
    );
  }

  function renderRemoteEmpty() {
    if (remoteQuery.isLoading) {
      return (
        <View style={styles.centerBox}>
          <ActivityIndicator color={Colors.accent} />
          <Text style={styles.note}>Looking for {activeLabel} images…</Text>
        </View>
      );
    }
    if (remoteQuery.isError) {
      return (
        <View style={styles.centerBox}>
          <Text style={styles.errorText}>
            Could not load online images.{'\n'}
            {errorMessage(remoteQuery.error)}
          </Text>
          <IconButton
            icon="refresh"
            label="Try again"
            onPress={() => void remoteQuery.refetch()}
            variant="primary"
            style={styles.retryButton}
          />
        </View>
      );
    }
    return (
      <Text style={styles.note}>No {activeLabel} images found online for this item.</Text>
    );
  }

  function renderAppleItem({ item: album }: { item: AppleAlbum }) {
    const key = `apple-${album.id}`;
    const busy = busyKey === key;
    const meta = [album.artist, album.year ? String(album.year) : null].filter(Boolean).join(' · ');
    return (
      <Pressable
        style={({ pressed }) => [styles.remoteCard, { width: cardWidth }, pressed && styles.pressed]}
        onPress={() =>
          void handleExternalDownload(album.artworkLarge, key, 'Apple Music', 'album cover')
        }
        disabled={busyKey !== null}
        accessibilityRole="button"
        accessibilityLabel={`Use cover ${album.title}${album.artist ? ` by ${album.artist}` : ''}`}
      >
        <View style={[styles.imageBox, styles.remoteBox, { width: cardWidth, height: cardWidth }]}>
          <Image
            source={{ uri: album.artworkSmall }}
            style={styles.fill}
            contentFit="cover"
            transition={120}
            cachePolicy="memory-disk"
          />
          {busy ? (
            <View style={styles.busyOverlay}>
              <ActivityIndicator color="#FFFFFF" />
            </View>
          ) : null}
        </View>
        <Text style={styles.remoteTitle} numberOfLines={1}>
          {album.title}
        </Text>
        <Text style={styles.remoteMeta} numberOfLines={1}>
          {meta || 'Album'}
        </Text>
      </Pressable>
    );
  }

  function renderTmdbItem({ item: title }: { item: TmdbTitle }) {
    const isBackdrop = selectedType === 'Backdrop';
    const uri = isBackdrop ? title.backdropSmall : title.posterSmall;
    const downloadUrl = isBackdrop ? title.backdropLarge : title.posterLarge;
    const layout = imageLayout(itemType, selectedType);
    const key = `tmdb-${title.id}`;
    const busy = busyKey === key;
    const meta = [title.mediaType === 'tv' ? 'Series' : 'Movie', title.year ? String(title.year) : null]
      .filter(Boolean)
      .join(' · ');
    return (
      <Pressable
        style={({ pressed }) => [styles.remoteCard, { width: cardWidth }, pressed && styles.pressed]}
        onPress={() => {
          if (!downloadUrl) return;
          void handleExternalDownload(
            downloadUrl,
            key,
            'TMDB',
            isBackdrop ? 'backdrop' : 'poster',
          );
        }}
        disabled={busyKey !== null || !downloadUrl}
        accessibilityRole="button"
        accessibilityLabel={`Use ${isBackdrop ? 'backdrop' : 'poster'} for ${title.title}`}
      >
        <View
          style={[
            styles.imageBox,
            styles.remoteBox,
            { width: cardWidth, height: Math.round(cardWidth / layout.aspect) },
          ]}
        >
          {uri ? (
            <Image
              source={{ uri }}
              style={styles.fill}
              contentFit={layout.fit}
              transition={120}
              cachePolicy="memory-disk"
            />
          ) : null}
          {busy ? (
            <View style={styles.busyOverlay}>
              <ActivityIndicator color="#FFFFFF" />
            </View>
          ) : null}
        </View>
        <Text style={styles.remoteTitle} numberOfLines={1}>
          {title.title || 'Untitled'}
        </Text>
        <Text style={styles.remoteMeta} numberOfLines={1}>
          {meta || 'Title'}
        </Text>
      </Pressable>
    );
  }

  const listFooter = remoteQuery.isLoadingMore ? (
    <View style={styles.footerBox}>
      <ActivityIndicator color={Colors.accent} />
    </View>
  ) : remoteQuery.loadMoreError ? (
    <Pressable
      style={styles.footerBox}
      onPress={() => void remoteQuery.loadMore()}
      accessibilityRole="button"
      accessibilityLabel="Try to load more images"
    >
      <Text style={styles.note}>Could not load more images. Tap to try again.</Text>
    </Pressable>
  ) : remoteQuery.hasNextPage ? (
    <IconButton
      icon="expand-more"
      label="Show more online images"
      onPress={() => void remoteQuery.loadMore()}
      variant="secondary"
      style={styles.moreButton}
    />
  ) : undefined;

  const tmdbEmpty = !tmdbVisible ? undefined : (
      <SearchEmpty
        status={tmdbStatus}
        error={tmdbSearch.error}
        loadingText="Searching TMDB…"
        emptyText="No films or series found on TMDB. Try other words."
        hintText="Type a film or series title and tap the search button."
        onRetry={() => void tmdbSearch.search(tmdbSearch.term)}
      />
    );

  return (
    <View style={styles.container}>
      {source === 'apple' ? (
        <FlatList
          key={`apple-${selectedType}`}
          data={appleSearch.results}
          keyExtractor={(album) => album.id}
          numColumns={2}
          columnWrapperStyle={styles.remoteRow}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={listHeader}
          ListEmptyComponent={
            <SearchEmpty
              status={searchStatus}
              error={appleSearch.error}
              loadingText="Searching Apple Music…"
              emptyText="No Apple Music albums found. Try other words."
              hintText="Type an artist or album name and tap the search button."
              onRetry={() => void appleSearch.search(appleSearch.term)}
            />
          }
          renderItem={renderAppleItem}
          initialNumToRender={8}
          windowSize={7}
        />
      ) : source === 'tmdb' ? (
        <FlatList
          key={`tmdb-${selectedType}`}
          data={tmdbItems}
          keyExtractor={(title) => title.id}
          numColumns={2}
          columnWrapperStyle={tmdbItems.length > 0 ? styles.remoteRow : undefined}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={listHeader}
          ListEmptyComponent={tmdbEmpty}
          renderItem={renderTmdbItem}
          initialNumToRender={8}
          windowSize={7}
        />
      ) : (
        <FlatList
          key={`server-${selectedType}`}
          data={remoteQuery.items}
          keyExtractor={(remote, index) => `${index}-${remote.Url ?? remote.ThumbnailUrl ?? ''}`}
          numColumns={2}
          columnWrapperStyle={styles.remoteRow}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          ListHeaderComponent={listHeader}
          ListEmptyComponent={renderRemoteEmpty}
          ListFooterComponent={listFooter}
          renderItem={renderRemoteItem}
          initialNumToRender={8}
          windowSize={7}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={refreshAll}
              tintColor={Colors.accent}
              colors={[Colors.accent]}
            />
          }
        />
      )}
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
  itemName: {
    color: Colors.text,
    fontSize: FontSize.lg,
    fontWeight: '700',
  },
  itemMeta: {
    marginTop: 2,
    color: Colors.accent,
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
  },
  chips: {
    gap: Spacing.sm,
    paddingVertical: Spacing.md,
  },
  chip: {
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: Spacing.sm - 1,
  },
  chipActive: {
    backgroundColor: Colors.accent,
    borderColor: Colors.accent,
  },
  chipText: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  chipTextActive: {
    color: '#FFFFFF',
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    marginTop: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  sectionTitle: {
    flex: 1,
    color: Colors.text,
    fontSize: FontSize.md + 1,
    fontWeight: '700',
  },
  sectionHint: {
    color: Colors.textMuted,
    fontSize: FontSize.xs + 1,
    marginBottom: Spacing.md,
  },
  pressed: {
    opacity: 0.75,
  },
  disabled: {
    opacity: 0.6,
  },
  emptyNote: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    lineHeight: 20,
    marginBottom: Spacing.md,
  },
  currentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: GAP,
    rowGap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  currentCard: {},
  imageBox: {
    backgroundColor: Colors.elevated,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  fill: {
    width: '100%',
    height: '100%',
  },
  mainBadge: {
    position: 'absolute',
    top: Spacing.xs,
    left: Spacing.xs,
    backgroundColor: Colors.accent,
    borderRadius: Radius.sm,
    paddingHorizontal: Spacing.sm - 2,
    paddingVertical: 2,
  },
  mainBadgeText: {
    color: '#FFFFFF',
    fontSize: FontSize.xs - 1,
    fontWeight: '700',
  },
  currentFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Spacing.xs,
    minHeight: 38,
  },
  inUseText: {
    color: Colors.textMuted,
    fontSize: FontSize.xs + 1,
    paddingVertical: 4,
  },
  sourceRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  sourceChip: {
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md + 2,
    paddingVertical: Spacing.sm - 1,
  },
  sourceChipActive: {
    backgroundColor: Colors.elevated,
    borderColor: Colors.accent,
  },
  sourceChipText: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '700',
  },
  sourceChipTextActive: {
    color: Colors.accent,
  },
  searchRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  input: {
    backgroundColor: Colors.elevated,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    color: Colors.text,
    fontSize: FontSize.md - 1,
    height: 44,
  },
  searchInput: {
    flex: 1,
  },
  searchHint: {
    marginTop: Spacing.sm,
  },
  tmdbFooterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.sm,
    marginBottom: Spacing.md,
  },
  tmdbHint: {
    flex: 1,
    marginBottom: 0,
  },
  keyBox: {
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: Spacing.sm,
    marginBottom: Spacing.md,
  },
  keyTitle: {
    color: Colors.text,
    fontSize: FontSize.sm + 1,
    fontWeight: '700',
  },
  keyHint: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs + 1,
    lineHeight: 18,
  },
  keyButtons: {
    flexDirection: 'row',
    gap: Spacing.sm,
  },
  remoteRow: {
    gap: GAP,
    marginBottom: Spacing.md,
  },
  remoteCard: {},
  remoteBox: {},
  busyOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.55)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  remoteTitle: {
    marginTop: Spacing.xs,
    color: Colors.text,
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
  },
  remoteMeta: {
    marginTop: 2,
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
  },
  centerBox: {
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.lg,
  },
  note: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    lineHeight: 20,
    textAlign: 'center',
  },
  errorText: {
    color: '#FF9A9D',
    fontSize: FontSize.sm,
    lineHeight: 20,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: Spacing.xs,
  },
  footerBox: {
    alignItems: 'center',
    paddingVertical: Spacing.lg,
  },
  moreButton: {
    alignSelf: 'center',
    marginTop: Spacing.xs,
  },
});
