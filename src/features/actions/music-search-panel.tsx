import { MaterialIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import {
  downloadRemoteImage,
  errorMessage,
  updateItem,
  uploadItemImage,
} from '@/api/jellyfin';
import {
  getDiscogsRelease,
  pickDiscogsTrackTitle,
  searchMusicSource,
  type MusicSearchResult,
  type MusicSource,
} from '@/api/music-search';
import type { BaseItemDto, RemoteSearchResult } from '@/api/types';
import { IconButton } from '@/components/icon-button';
import { Colors, FontSize, Radius, Spacing } from '@/constants/theme';
import { useItem } from '@/hooks/use-item';
import { useSession } from '@/state/session';
import { base64ToBytes } from '@/utils/base64';
import { confirm, notify } from '@/utils/dialog';
import { readStored, writeStored } from '@/utils/storage';

const DISCOGS_TOKEN_STORAGE = 'jellyfin-companion.discogsToken';
const DISCOGS_SETTINGS_URL = 'https://www.discogs.com/settings/developers';

interface MusicSearchPanelProps {
  itemId: string;
  fallbackName: string;
  onApplied: (result: RemoteSearchResult) => void;
}

type SearchMode = 'info' | 'cover';
type OnlineSource = Exclude<MusicSource, 'manual'>;

const SOURCES: Array<{ id: MusicSource; label: string }> = [
  { id: 'musicbrainz', label: 'MusicBrainz' },
  { id: 'discogs', label: 'Discogs' },
  { id: 'apple', label: 'Apple Music' },
  { id: 'deezer', label: 'Deezer' },
  { id: 'artistgrid', label: 'ArtistGrid' },
  { id: 'manual', label: 'Manual' },
];

const SOURCE_LABELS: Record<MusicSource, string> = {
  musicbrainz: 'MusicBrainz',
  discogs: 'Discogs',
  apple: 'Apple Music',
  deezer: 'Deezer',
  artistgrid: 'ArtistGrid',
  manual: 'Manual',
};

interface ManualFields {
  title: string;
  artists: string;
  album: string;
  year: string;
  genres: string;
  overview: string;
}

type ManualKey = keyof ManualFields;

const MANUAL_FIELDS: Array<{
  key: ManualKey;
  label: string;
  placeholder?: string;
  hint?: string;
  numeric?: boolean;
  multiline?: boolean;
}> = [
  { key: 'title', label: 'Title' },
  { key: 'artists', label: 'Artists', hint: 'Separate artists with commas.' },
  { key: 'album', label: 'Album' },
  { key: 'year', label: 'Year', numeric: true, placeholder: 'e.g. 1999' },
  { key: 'genres', label: 'Genres', hint: 'Separate genres with commas.' },
  { key: 'overview', label: 'Overview', multiline: true },
];

function splitList(text: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of text.split(',')) {
    const value = part.trim();
    if (value && !seen.has(value)) {
      seen.add(value);
      result.push(value);
    }
  }
  return result;
}

function uniqueList(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of values) {
    const clean = value.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
  }
  return out;
}

function parseWholeNumber(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return undefined;
  return Number.parseInt(trimmed, 10);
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

/**
 * Search music metadata and covers for one track. Sources run in the app.
 * Metadata is saved to the track and covers are saved to its album.
 */
export function MusicSearchPanel({ itemId, fallbackName, onApplied }: MusicSearchPanelProps) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const itemQuery = useItem(itemId);

  const [artist, setArtist] = useState<string | null>(null);
  const [title, setTitle] = useState<string | null>(null);
  const [source, setSource] = useState<MusicSource>('musicbrainz');
  const [mode, setMode] = useState<SearchMode>('info');
  const [results, setResults] = useState<MusicSearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);
  const [savingCoverKey, setSavingCoverKey] = useState<string | null>(null);
  const [uploadingCover, setUploadingCover] = useState(false);

  const [discogsToken, setDiscogsToken] = useState<string | null>(null);
  const [discogsLoaded, setDiscogsLoaded] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [showTokenForm, setShowTokenForm] = useState(false);

  const [manual, setManual] = useState<ManualFields | null>(null);

  const searchSeq = useRef(0);

  const serverUrl = session?.serverUrl;
  const token = session?.accessToken;
  const deviceId = session?.deviceId;

  const runSearch = useCallback(
    async (nextSource: OnlineSource, artistText: string, titleText: string, tokenValue: string | null) => {
      const trimmedArtist = artistText.trim();
      const trimmedTitle = titleText.trim();
      if (!trimmedArtist && !trimmedTitle) {
        setSearchError('Enter an artist or track title.');
        setResults(null);
        return;
      }
      const seq = ++searchSeq.current;
      setSearching(true);
      setSearchError(null);
      setResults(null);
      try {
        const found = await searchMusicSource(nextSource, {
          artist: trimmedArtist,
          title: trimmedTitle,
          discogsToken: tokenValue,
        });
        if (seq !== searchSeq.current) return;
        setResults(found);
      } catch (error) {
        if (seq !== searchSeq.current) return;
        setResults(null);
        setSearchError(error instanceof Error ? error.message : 'Search failed.');
      } finally {
        if (seq === searchSeq.current) setSearching(false);
      }
    },
    [],
  );

  const itemReady = itemQuery.data !== undefined || itemQuery.isError;
  const initialized = artist !== null;

  // Fill the search fields and manual form from the track once.
  useEffect(() => {
    if (artist !== null || !itemReady) return;
    const item = itemQuery.data;
    const initialArtist = (item?.AlbumArtist || item?.Artists?.[0] || '').trim();
    const initialTitle = (item?.Name || fallbackName || '').trim();
    setArtist(initialArtist);
    setTitle(initialTitle);
    setManual({
      title: initialTitle,
      artists: (item?.Artists ?? []).join(', '),
      album: item?.Album ?? '',
      year: item?.ProductionYear ? String(item.ProductionYear) : '',
      genres: (item?.Genres ?? []).join(', '),
      overview: item?.Overview ?? '',
    });
  }, [artist, itemReady, itemQuery.data, fallbackName]);

  // Load the saved Discogs token.
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = await readStored(DISCOGS_TOKEN_STORAGE);
        if (active && stored && stored.trim()) setDiscogsToken(stored.trim());
      } catch {
        // Token cannot be read. Ask for it again.
      } finally {
        if (active) setDiscogsLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  // Search when the source changes, or when fields are first ready.
  useEffect(() => {
    if (!initialized) return;
    if (source === 'manual') {
      searchSeq.current += 1;
      setResults(null);
      setSearching(false);
      setSearchError(null);
      return;
    }
    if (source === 'discogs' && !discogsLoaded) return;
    if (source === 'discogs' && !discogsToken) {
      searchSeq.current += 1;
      setResults(null);
      setSearching(false);
      setSearchError(null);
      return;
    }
    void runSearch(source, artist ?? '', title ?? '', source === 'discogs' ? discogsToken : null);
    // Do not search on every typed letter. Only source or token changes search again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, initialized, discogsLoaded, discogsToken, runSearch]);

  function setManualField(key: ManualKey, value: string) {
    setManual((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function refreshAfterChange() {
    void queryClient.invalidateQueries({ queryKey: ['itemImages', serverUrl] });
    void queryClient.invalidateQueries({ queryKey: ['item', serverUrl] });
    void queryClient.invalidateQueries({ queryKey: ['libraryItems'] });
    void queryClient.invalidateQueries({ queryKey: ['albumTracks'] });
  }

  function saveUpdatedItem(updated: BaseItemDto) {
    if (!serverUrl) return;
    queryClient.setQueryData(['item', serverUrl, itemId], updated);
    refreshAfterChange();
  }

  async function applyResult(result: MusicSearchResult, key: string) {
    if (!serverUrl || !token || !deviceId || !itemQuery.data) return;
    setApplyingKey(key);
    try {
      const item = itemQuery.data;
      let applyTitle = result.title;
      let applyArtists = result.artists.length > 0 ? result.artists : result.artist ? [result.artist] : [];
      let applyAlbum = result.source === 'artistgrid' ? null : result.album;
      let applyYear = result.year;
      let applyGenres = result.genres;
      let applyOverview = result.overview;

      if (result.source === 'discogs') {
        if (!discogsToken || !result.releaseId) {
          throw new Error('Add your Discogs token first.');
        }
        const release = await getDiscogsRelease(discogsToken, result.releaseId);
        const matched = pickDiscogsTrackTitle(release, item.Name || title || '');
        applyTitle = matched ?? (item.Name || result.title);
        applyAlbum = release.title || result.album;
        if (release.artists.length > 0) applyArtists = release.artists;
        applyYear = release.year ?? result.year;
        applyGenres = uniqueList([...release.genres, ...release.styles]);
        applyOverview = null;
      }

      const matchLine = [applyArtists.join(', '), applyAlbum, applyYear]
        .filter(Boolean)
        .join(' · ');
      const ok = await confirm(
        'Use this match?',
        `"${applyTitle}"${matchLine ? `\n${matchLine}` : ''}\n\nFrom ${SOURCE_LABELS[result.source]}. The metadata of this track will be replaced. The album cover will not change.`,
        'Use match',
      );
      if (!ok) return;

      const updated: BaseItemDto = {
        ...item,
        Name: applyTitle || item.Name,
        ForcedSortName: null,
      };
      if (applyArtists.length > 0) updated.Artists = applyArtists;
      if (applyAlbum) updated.Album = applyAlbum;
      if (applyYear) updated.ProductionYear = applyYear;
      if (applyGenres.length > 0) updated.Genres = applyGenres;
      if (applyOverview !== null) updated.Overview = applyOverview;
      if (result.trackNumber != null) updated.IndexNumber = result.trackNumber;
      if (result.discNumber != null) updated.ParentIndexNumber = result.discNumber;

      await updateItem(serverUrl, token, deviceId, updated);
      saveUpdatedItem(updated);
      onApplied({ Name: updated.Name });
    } catch (error) {
      notify('Could not apply this match', errorMessage(error));
    } finally {
      setApplyingKey(null);
    }
  }

  async function applyManual() {
    if (!serverUrl || !token || !deviceId || !itemQuery.data || !manual) return;
    const item = itemQuery.data;
    const nextTitle = manual.title.trim();
    if (!nextTitle) {
      notify('Title is empty', 'Enter a title before you save.');
      return;
    }
    const year = parseWholeNumber(manual.year);
    if (year === undefined || (year !== null && (year < 1800 || year > 2200))) {
      notify('Year is not valid', 'Enter a year between 1800 and 2200, or leave it empty.');
      return;
    }
    setApplyingKey('manual');
    try {
      const updated: BaseItemDto = {
        ...item,
        Name: nextTitle,
        ForcedSortName: null,
        Artists: splitList(manual.artists),
        ProductionYear: year,
        Genres: splitList(manual.genres),
        Overview: manual.overview.trim() || null,
      };
      const nextAlbum = manual.album.trim();
      if (nextAlbum) updated.Album = nextAlbum;
      await updateItem(serverUrl, token, deviceId, updated);
      saveUpdatedItem(updated);
      onApplied({ Name: nextTitle });
    } catch (error) {
      notify('Could not save', errorMessage(error));
    } finally {
      setApplyingKey(null);
    }
  }

  async function saveCover(result: MusicSearchResult) {
    if (!serverUrl || !token || !deviceId || !itemQuery.data) return;
    if (!result.imageUrl) {
      notify('No cover image', 'This result has no cover image.');
      return;
    }
    const item = itemQuery.data;
    const targetId = item.AlbumId ?? item.Id;
    const targetLabel = item.AlbumId
      ? `album "${item.Album || item.Name}"`
      : `item "${item.Name}"`;
    const ok = await confirm(
      'Use this cover?',
      `Jellyfin saves the cover from ${SOURCE_LABELS[result.source]} for the ${targetLabel}.`,
      'Use cover',
    );
    if (!ok) return;
    setSavingCoverKey(result.key);
    try {
      await downloadRemoteImage(serverUrl, token, deviceId, targetId, 'Primary', result.imageUrl);
      refreshAfterChange();
      notify('Cover saved', `The new cover is saved for the ${targetLabel}.`);
    } catch (error) {
      notify('Could not save the cover', errorMessage(error));
    } finally {
      setSavingCoverKey(null);
    }
  }

  async function uploadCover() {
    if (!serverUrl || !token || !deviceId || !itemQuery.data) return;
    const item = itemQuery.data;
    const targetId = item.AlbumId ?? item.Id;
    const targetLabel = item.AlbumId
      ? `album "${item.Album || item.Name}"`
      : `item "${item.Name}"`;
    try {
      if (Platform.OS !== 'web') {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) {
          notify('No access to your photos', 'Allow photo access to upload a cover.');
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
      setUploadingCover(true);
      const contentType = asset.mimeType || 'image/jpeg';
      await uploadItemImage(serverUrl, token, deviceId, targetId, 'Primary', bytes, contentType);
      refreshAfterChange();
      notify('Cover saved', `The new cover is saved for the ${targetLabel}.`);
    } catch (error) {
      notify('Could not upload the cover', errorMessage(error));
    } finally {
      setUploadingCover(false);
    }
  }

  function submitSearch() {
    if (source === 'manual') return;
    if (source === 'discogs') {
      if (!discogsToken) {
        setShowTokenForm(true);
        return;
      }
      void runSearch('discogs', artist ?? '', title ?? '', discogsToken);
      return;
    }
    void runSearch(source, artist ?? '', title ?? '', null);
  }

  async function saveDiscogsToken() {
    const clean = tokenInput.trim();
    if (!clean) {
      notify('No token entered', 'Paste your Discogs token first.');
      return;
    }
    try {
      await writeStored(DISCOGS_TOKEN_STORAGE, clean);
      setDiscogsToken(clean);
      setShowTokenForm(false);
    } catch (error) {
      notify('Could not save the token', errorMessage(error));
    }
  }

  async function openDiscogsSettings() {
    try {
      await WebBrowser.openBrowserAsync(DISCOGS_SETTINGS_URL);
    } catch {
      notify('Could not open the browser', 'Go to discogs.com, open Settings, then Developers.');
    }
  }

  const panelHeight = Math.min(620, Math.round(windowHeight * 0.7));
  const shownResults =
    results === null
      ? null
      : mode === 'cover'
        ? results.filter((result) => !!result.imageUrl)
        : results;
  const coverCardWidth = Math.floor((windowWidth - Spacing.lg * 2 - Spacing.md) / 2);
  const sourceLabel = SOURCE_LABELS[source];

  function renderTokenForm() {
    return (
      <View style={styles.keyBox}>
        <Text style={styles.keyTitle}>Your Discogs token</Text>
        <Text style={styles.keyHint}>
          Discogs needs your own free personal token. On discogs.com open Settings → Developers and
          generate a token. Paste it here. The token is saved on this phone only.
        </Text>
        <TextInput
          style={styles.input}
          value={tokenInput}
          onChangeText={setTokenInput}
          placeholder="Discogs token"
          placeholderTextColor={Colors.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          accessibilityLabel="Discogs token"
        />
        <View style={styles.keyButtons}>
          <IconButton
            icon="check"
            label="Save Discogs token"
            onPress={() => void saveDiscogsToken()}
            variant="primary"
          />
          {discogsToken ? (
            <IconButton
              icon="close"
              label="Cancel"
              onPress={() => setShowTokenForm(false)}
              variant="secondary"
            />
          ) : null}
          <IconButton
            icon="open-in-new"
            label="Open Discogs developer settings"
            onPress={() => void openDiscogsSettings()}
            variant="secondary"
          />
        </View>
      </View>
    );
  }

  function renderManualForm() {
    if (!manual) {
      return (
        <View style={styles.centerBox}>
          <ActivityIndicator color={Colors.accent} />
        </View>
      );
    }
    return (
      <ScrollView
        style={styles.flex}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.manualContent}
      >
        {MANUAL_FIELDS.map((field) => (
          <View key={field.key} style={styles.field}>
            <Text style={styles.fieldLabel}>{field.label}</Text>
            <TextInput
              style={[styles.input, field.multiline && styles.multiline]}
              value={manual[field.key]}
              onChangeText={(value) => setManualField(field.key, value)}
              placeholder={field.placeholder}
              placeholderTextColor={Colors.textMuted}
              keyboardType={field.numeric ? 'number-pad' : 'default'}
              maxLength={field.numeric ? 4 : undefined}
              multiline={field.multiline}
              textAlignVertical={field.multiline ? 'top' : 'center'}
              autoCorrect={!field.numeric}
              accessibilityLabel={field.label}
            />
            {field.hint ? <Text style={styles.fieldHint}>{field.hint}</Text> : null}
          </View>
        ))}
        <View style={styles.manualFooter}>
          <Text style={styles.manualHint}>Saves only this track. The album cover stays the same.</Text>
          <IconButton
            icon="check"
            label="Save track info"
            onPress={() => void applyManual()}
            variant="primary"
            busy={applyingKey === 'manual'}
          />
        </View>
      </ScrollView>
    );
  }

  function renderManualCover() {
    return (
      <View style={styles.manualCoverBox}>
        <Text style={styles.message}>
          Choose a cover image from your phone. It is saved to the{' '}
          {itemQuery.data?.AlbumId ? 'album' : 'item'}.
        </Text>
        <IconButton
          icon="file-upload"
          label="Upload cover from phone"
          onPress={() => void uploadCover()}
          variant="primary"
          busy={uploadingCover}
        />
      </View>
    );
  }

  function renderResultRow(result: MusicSearchResult) {
    const busy = applyingKey === result.key;
    const meta = [result.artist, result.album, result.year].filter(Boolean).join(' · ');
    const detail =
      result.source === 'artistgrid' || !meta
        ? result.detail
        : result.detail && result.detail !== SOURCE_LABELS[result.source]
          ? result.detail
          : null;
    return (
      <Pressable
        style={({ pressed }) => [styles.resultRow, pressed && styles.pressed]}
        onPress={() => void applyResult(result, result.key)}
        disabled={applyingKey !== null}
        accessibilityRole="button"
        accessibilityLabel={`Use match ${result.title}`}
      >
        <View style={styles.thumb}>
          {result.imageUrl ? (
            <Image
              source={{ uri: result.imageUrl }}
              style={styles.thumbImage}
              contentFit="cover"
              transition={100}
              cachePolicy="memory-disk"
            />
          ) : (
            <MaterialIcons name="music-note" size={24} color={Colors.textMuted} />
          )}
        </View>
        <View style={styles.resultText}>
          <Text style={styles.resultTitle} numberOfLines={2}>
            {result.title}
          </Text>
          {meta ? (
            <Text style={styles.resultMeta} numberOfLines={2}>
              {meta}
            </Text>
          ) : null}
          {detail ? (
            <Text style={styles.resultDetail} numberOfLines={1}>
              {detail}
            </Text>
          ) : null}
          {result.overview ? (
            <Text style={styles.resultOverview} numberOfLines={2}>
              {result.overview}
            </Text>
          ) : null}
        </View>
        {busy ? <ActivityIndicator color={Colors.accent} /> : null}
      </Pressable>
    );
  }

  function renderCoverCard(result: MusicSearchResult) {
    if (!result.imageUrl) return null;
    const busy = savingCoverKey === result.key;
    const meta = [result.artist, result.album].filter(Boolean).join(' · ') || SOURCE_LABELS[result.source];
    return (
      <Pressable
        style={({ pressed }) => [styles.coverCard, { width: coverCardWidth }, pressed && styles.pressed]}
        onPress={() => void saveCover(result)}
        disabled={savingCoverKey !== null}
        accessibilityRole="button"
        accessibilityLabel={`Use cover ${result.title}`}
      >
        <View style={[styles.coverImageBox, { width: coverCardWidth, height: coverCardWidth }]}>
          <Image
            source={{ uri: result.imageUrl }}
            style={styles.fill}
            contentFit="cover"
            transition={100}
            cachePolicy="memory-disk"
          />
          {busy ? (
            <View style={styles.busyOverlay}>
              <ActivityIndicator color="#FFFFFF" />
            </View>
          ) : null}
        </View>
        <Text style={styles.coverTitle} numberOfLines={1}>
          {result.title}
        </Text>
        <Text style={styles.coverMeta} numberOfLines={1}>
          {meta}
        </Text>
      </Pressable>
    );
  }

  function renderSearchResults() {
    if (searchError) {
      return <Text style={styles.message}>{searchError}</Text>;
    }
    if (results === null) {
      return (
        <View style={styles.centerBox}>
          {!itemReady || searching ? (
            <>
              <ActivityIndicator color={Colors.accent} />
              <Text style={styles.message}>{searching ? `Searching ${sourceLabel}…` : 'Loading track details…'}</Text>
            </>
          ) : null}
        </View>
      );
    }
    if (!shownResults || shownResults.length === 0) {
      return (
        <Text style={styles.message}>
          {mode === 'cover'
            ? `No cover images found on ${sourceLabel}. Try other words or another source.`
            : `No matches found for "${title ?? ''}" on ${sourceLabel}. Try other words or another source.`}
        </Text>
      );
    }
    if (mode === 'cover') {
      return (
        <>
          <Text style={styles.summary}>
            {shownResults.length} {shownResults.length === 1 ? 'cover' : 'covers'} · {sourceLabel}
          </Text>
          <FlatList
            key={`cover-${source}`}
            data={shownResults}
            keyExtractor={(result) => result.key}
            numColumns={2}
            columnWrapperStyle={styles.coverRow}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.listContent}
            renderItem={({ item }) => renderCoverCard(item)}
            initialNumToRender={8}
            windowSize={7}
          />
        </>
      );
    }
    return (
      <>
        <Text style={styles.summary}>
          {shownResults.length} {shownResults.length === 1 ? 'match' : 'matches'} · {sourceLabel}
        </Text>
        <FlatList
          key={`info-${source}`}
          data={shownResults}
          keyExtractor={(result) => result.key}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={ResultSeparator}
          renderItem={({ item }) => renderResultRow(item)}
          initialNumToRender={10}
          windowSize={8}
        />
      </>
    );
  }

  let body: ReactNode;
  if (source === 'manual') {
    body = mode === 'cover' ? renderManualCover() : renderManualForm();
  } else if (source === 'discogs' && !discogsLoaded) {
    body = (
      <View style={styles.centerBox}>
        <ActivityIndicator color={Colors.accent} />
      </View>
    );
  } else if (source === 'discogs' && (!discogsToken || showTokenForm)) {
    body = renderTokenForm();
  } else {
    body = renderSearchResults();
  }

  return (
    <View style={[{ height: panelHeight }, styles.panelRoot]}>
      <View style={styles.modeRow}>
        {(['info', 'cover'] as SearchMode[]).map((option) => {
          const active = mode === option;
          return (
            <Pressable
              key={option}
              onPress={() => setMode(option)}
              style={[styles.modeChip, active && styles.modeChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={option === 'info' ? 'Find track info' : 'Find cover'}
            >
              <MaterialIcons
                name={option === 'info' ? 'info-outline' : 'image'}
                size={16}
                color={active ? '#FFFFFF' : Colors.textSecondary}
              />
              <Text style={[styles.modeChipText, active && styles.modeChipTextActive]}>
                {option === 'info' ? 'Info' : 'Cover'}
              </Text>
            </Pressable>
          );
        })}
        <Text style={styles.modeHint} numberOfLines={1}>
          {mode === 'info' ? 'Save track info' : 'Save album cover'}
        </Text>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.sourceChips}
      >
        {SOURCES.map((option) => {
          const active = source === option.id;
          return (
            <Pressable
              key={option.id}
              onPress={() => setSource(option.id)}
              style={[styles.sourceChip, active && styles.sourceChipActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={`Search ${option.label}`}
            >
              <Text style={[styles.sourceChipText, active && styles.sourceChipTextActive]}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {source !== 'manual' ? (
        <>
          <TextInput
            style={styles.input}
            value={artist ?? ''}
            onChangeText={setArtist}
            placeholder={source === 'artistgrid' ? 'Artist or tracker link' : 'Artist'}
            placeholderTextColor={Colors.textMuted}
            returnKeyType="search"
            onSubmitEditing={submitSearch}
            autoCorrect={false}
            accessibilityLabel={source === 'artistgrid' ? 'Artist or tracker link' : 'Artist'}
          />
          <View style={styles.searchRow}>
            <TextInput
              style={[styles.input, styles.titleInput]}
              value={title ?? ''}
              onChangeText={setTitle}
              placeholder="Track title"
              placeholderTextColor={Colors.textMuted}
              returnKeyType="search"
              onSubmitEditing={submitSearch}
              autoCorrect={false}
              accessibilityLabel="Track title"
            />
            <IconButton
              icon="search"
              label={`Search ${sourceLabel}`}
              onPress={submitSearch}
              variant="primary"
              busy={searching}
            />
            {source === 'discogs' && discogsToken ? (
              <IconButton
                icon="vpn-key"
                label="Change Discogs token"
                onPress={() => {
                  setTokenInput(discogsToken);
                  setShowTokenForm(true);
                }}
                variant="secondary"
              />
            ) : null}
          </View>
        </>
      ) : null}

      <View style={styles.results}>{body}</View>
    </View>
  );
}

function ResultSeparator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  panelRoot: {
    flexShrink: 1,
  },
  flex: {
    flex: 1,
  },
  modeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  modeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs + 1,
  },
  modeChipActive: {
    backgroundColor: Colors.accent,
    borderColor: Colors.accent,
  },
  modeChipText: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
  },
  modeChipTextActive: {
    color: '#FFFFFF',
  },
  modeHint: {
    flex: 1,
    textAlign: 'right',
    color: Colors.textMuted,
    fontSize: FontSize.xs,
  },
  sourceChips: {
    gap: Spacing.sm,
    paddingBottom: Spacing.sm,
  },
  sourceChip: {
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs + 2,
  },
  sourceChipActive: {
    backgroundColor: Colors.elevated,
    borderColor: Colors.accent,
  },
  sourceChipText: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs + 1,
    fontWeight: '700',
  },
  sourceChipTextActive: {
    color: Colors.accent,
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
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  titleInput: {
    flex: 1,
  },
  results: {
    flex: 1,
    marginTop: Spacing.sm,
  },
  summary: {
    color: Colors.accent,
    fontSize: FontSize.xs,
    fontWeight: '600',
    paddingBottom: Spacing.xs,
  },
  centerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.lg,
  },
  message: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    lineHeight: 20,
    paddingVertical: Spacing.sm,
  },
  listContent: {
    paddingBottom: Spacing.md,
  },
  separator: {
    height: 1,
    backgroundColor: Colors.border,
  },
  resultRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm + 2,
  },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: Radius.sm,
    backgroundColor: Colors.elevated,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  thumbImage: {
    width: '100%',
    height: '100%',
  },
  resultText: {
    flex: 1,
  },
  resultTitle: {
    color: Colors.text,
    fontSize: FontSize.sm + 1,
    fontWeight: '600',
    lineHeight: 19,
  },
  resultMeta: {
    marginTop: 2,
    color: Colors.accent,
    fontSize: FontSize.xs,
    lineHeight: 16,
  },
  resultDetail: {
    marginTop: 2,
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
    fontWeight: '600',
  },
  resultOverview: {
    marginTop: 3,
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
    lineHeight: 16,
  },
  coverRow: {
    gap: Spacing.md,
    marginBottom: Spacing.md,
  },
  coverCard: {},
  coverImageBox: {
    backgroundColor: Colors.elevated,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.md,
    overflow: 'hidden',
  },
  fill: {
    width: '100%',
    height: '100%',
  },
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
  coverTitle: {
    marginTop: Spacing.xs,
    color: Colors.text,
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
  },
  coverMeta: {
    marginTop: 2,
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
  },
  keyBox: {
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
    gap: Spacing.sm,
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
  manualContent: {
    paddingBottom: Spacing.md,
    gap: Spacing.sm,
  },
  field: {
    gap: 4,
  },
  fieldLabel: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
  },
  fieldHint: {
    color: Colors.textMuted,
    fontSize: FontSize.xs,
  },
  multiline: {
    height: 84,
    paddingTop: Spacing.sm,
  },
  manualFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.xs,
  },
  manualHint: {
    flex: 1,
    color: Colors.textMuted,
    fontSize: FontSize.xs,
    lineHeight: 16,
  },
  manualCoverBox: {
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.lg,
  },
  pressed: {
    opacity: 0.75,
  },
});
