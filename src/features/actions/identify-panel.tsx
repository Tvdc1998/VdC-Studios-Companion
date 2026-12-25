import { MaterialIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useCallback, useEffect, useState, type ComponentProps } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import { applyRemoteSearch, errorMessage, remoteSearch, type RemoteSearchType } from '@/api/jellyfin';
import type { RemoteSearchResult } from '@/api/types';
import { IconButton } from '@/components/icon-button';
import { Colors, FontSize, Radius, Spacing } from '@/constants/theme';
import { useItem } from '@/hooks/use-item';
import { useSession } from '@/state/session';
import { confirm, notify } from '@/utils/dialog';

interface IdentifyPanelProps {
  itemId: string;
  searchType: RemoteSearchType;
  fallbackName: string;
  fallbackYear?: number | null;
  onApplied: (result: RemoteSearchResult) => void;
}

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

const RESULT_ICONS: Record<RemoteSearchType, MaterialIconName> = {
  Movie: 'movie',
  Series: 'tv',
  MusicAlbum: 'album',
  MusicVideo: 'music-video',
};

function resultKey(result: RemoteSearchResult, index: number): string {
  const ids = result.ProviderIds ? Object.values(result.ProviderIds).join('-') : '';
  return `${result.SearchProviderName ?? ''}-${ids}-${result.Name ?? ''}-${index}`;
}

/**
 * Search remote metadata providers and apply one match to the item.
 * The search fields start with the current title and year of the item.
 */
export function IdentifyPanel({
  itemId,
  searchType,
  fallbackName,
  fallbackYear,
  onApplied,
}: IdentifyPanelProps) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const { height: windowHeight } = useWindowDimensions();
  const itemQuery = useItem(itemId);

  const [name, setName] = useState<string | null>(null);
  const [year, setYear] = useState('');
  const [replaceImages, setReplaceImages] = useState(true);
  const [results, setResults] = useState<RemoteSearchResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [applyingKey, setApplyingKey] = useState<string | null>(null);

  const serverUrl = session?.serverUrl;
  const token = session?.accessToken;
  const deviceId = session?.deviceId;

  const runSearch = useCallback(
    async (searchName: string, searchYear: string) => {
      if (!serverUrl || !token || !deviceId) return;
      const trimmed = searchName.trim();
      if (!trimmed) {
        setSearchError('Enter a title to search for.');
        return;
      }
      const parsedYear = Number.parseInt(searchYear.trim(), 10);
      setSearching(true);
      setSearchError(null);
      try {
        const found = await remoteSearch(serverUrl, token, deviceId, searchType, {
          SearchInfo: {
            Name: trimmed,
            ...(Number.isFinite(parsedYear) ? { Year: parsedYear } : {}),
          },
          ItemId: itemId,
          IncludeDisabledProviders: false,
        });
        setResults(Array.isArray(found) ? found : []);
      } catch (error) {
        setResults(null);
        setSearchError(errorMessage(error));
      } finally {
        setSearching(false);
      }
    },
    [serverUrl, token, deviceId, searchType, itemId],
  );

  const itemReady = itemQuery.data !== undefined || itemQuery.isError;

  // Fill the search fields from the item once, then search at once.
  useEffect(() => {
    if (name !== null || !itemReady) return;
    const item = itemQuery.data;
    const initialName = (item?.Name || fallbackName || '').trim();
    const initialYear = item?.ProductionYear ?? fallbackYear ?? null;
    const yearText = initialYear ? String(initialYear) : '';
    setName(initialName);
    setYear(yearText);
    void runSearch(initialName, yearText);
  }, [name, itemReady, itemQuery.data, fallbackName, fallbackYear, runSearch]);

  async function applyResult(result: RemoteSearchResult, key: string) {
    if (!serverUrl || !token || !deviceId) return;
    const matchName = result.Name || 'this result';
    const matchYear = result.ProductionYear ? ` (${result.ProductionYear})` : '';
    const ok = await confirm(
      'Use this match?',
      `"${matchName}"${matchYear}\n\nThe metadata of this item will be replaced.`,
      'Use match',
    );
    if (!ok) return;
    setApplyingKey(key);
    try {
      await applyRemoteSearch(serverUrl, token, deviceId, itemId, result, replaceImages);
      // Refresh in the background so the sheet can close right away.
      void queryClient.invalidateQueries({ queryKey: ['item', serverUrl] });
      void queryClient.invalidateQueries({ queryKey: ['itemImages', serverUrl] });
      void queryClient.invalidateQueries({ queryKey: ['libraryItems'] });
      void queryClient.invalidateQueries({ queryKey: ['seasons'] });
      void queryClient.invalidateQueries({ queryKey: ['episodes'] });
      void queryClient.invalidateQueries({ queryKey: ['albumTracks'] });
      onApplied(result);
    } catch (error) {
      notify('Could not apply this match', errorMessage(error));
    } finally {
      setApplyingKey(null);
    }
  }

  const panelHeight = Math.min(560, Math.round(windowHeight * 0.62));
  const fallbackIcon = RESULT_ICONS[searchType];

  return (
    <View style={[{ height: panelHeight }, styles.panelRoot]}>
      <Text style={styles.hint}>
        Search for the right title. Tap a match to replace the metadata of this item.
      </Text>
      <View style={styles.searchRow}>
        <TextInput
          style={[styles.input, styles.nameInput]}
          value={name ?? ''}
          onChangeText={setName}
          placeholder="Title"
          placeholderTextColor={Colors.textMuted}
          returnKeyType="search"
          onSubmitEditing={() => void runSearch(name ?? '', year)}
          autoCorrect={false}
          accessibilityLabel="Search title"
        />
        <TextInput
          style={[styles.input, styles.yearInput]}
          value={year}
          onChangeText={setYear}
          placeholder="Year"
          placeholderTextColor={Colors.textMuted}
          keyboardType="number-pad"
          maxLength={4}
          returnKeyType="search"
          onSubmitEditing={() => void runSearch(name ?? '', year)}
          accessibilityLabel="Search year"
        />
        <IconButton
          icon="search"
          label="Search again"
          onPress={() => void runSearch(name ?? '', year)}
          variant="primary"
          busy={searching}
        />
      </View>
      <View style={styles.replaceRow}>
        <View style={styles.replaceText}>
          <Text style={styles.replaceLabel}>Replace all images</Text>
          <Text style={styles.replaceHint}>Also use the images from the match.</Text>
        </View>
        <Switch
          value={replaceImages}
          onValueChange={setReplaceImages}
          trackColor={{ false: Colors.border, true: Colors.accent }}
          thumbColor="#FFFFFF"
        />
      </View>
      <View style={styles.results}>
        {searchError ? (
          <Text style={styles.message}>{searchError}</Text>
        ) : results === null ? (
          <View style={styles.centerBox}>
            {itemReady ? null : (
              <>
                <ActivityIndicator color={Colors.accent} />
                <Text style={styles.message}>Loading item details…</Text>
              </>
            )}
          </View>
        ) : results.length === 0 ? (
          <Text style={styles.message}>
            {searchType === 'MusicVideo'
              ? 'No matches found. Jellyfin has no built-in metadata provider for music videos. Install the YouTube Metadata plugin on your Jellyfin server, then search by title here.'
              : 'No matches found. Change the title or year and search again.'}
          </Text>
        ) : (
          <FlatList
            data={results}
            keyExtractor={resultKey}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.listContent}
            ItemSeparatorComponent={ResultSeparator}
            renderItem={({ item: result, index }) => {
              const key = resultKey(result, index);
              const busy = applyingKey === key;
              const providerIds = Object.entries(result.ProviderIds ?? {}).filter(
                ([, value]) => !!value,
              );
              const meta = [
                result.SearchProviderName,
                ...providerIds
                  .slice(0, 2)
                  .map(([provider, value]) => `${provider.toUpperCase()} ${value}`),
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <Pressable
                  style={({ pressed }) => [styles.resultRow, pressed && styles.pressed]}
                  onPress={() => void applyResult(result, key)}
                  disabled={applyingKey !== null}
                  accessibilityRole="button"
                  accessibilityLabel={`Use match ${result.Name ?? ''}`}
                >
                  <View style={styles.thumb}>
                    {result.ImageUrl ? (
                      <Image
                        source={{ uri: result.ImageUrl }}
                        style={styles.thumbImage}
                        contentFit="cover"
                        transition={100}
                      />
                    ) : (
                      <MaterialIcons name={fallbackIcon} size={26} color={Colors.textMuted} />
                    )}
                  </View>
                  <View style={styles.resultText}>
                    <Text style={styles.resultTitle} numberOfLines={2}>
                      {result.Name || 'Untitled'}
                      {result.ProductionYear ? ` (${result.ProductionYear})` : ''}
                    </Text>
                    {meta ? (
                      <Text style={styles.resultMeta} numberOfLines={1}>
                        {meta}
                      </Text>
                    ) : null}
                    {result.Overview ? (
                      <Text style={styles.resultOverview} numberOfLines={2}>
                        {result.Overview}
                      </Text>
                    ) : null}
                  </View>
                  {busy ? <ActivityIndicator color={Colors.accent} /> : null}
                </Pressable>
              );
            }}
          />
        )}
      </View>
    </View>
  );
}

function ResultSeparator() {
  return <View style={styles.separator} />;
}

const styles = StyleSheet.create({
  panelRoot: {
    // Shrink the results list when the keyboard leaves less space.
    flexShrink: 1,
  },
  hint: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs + 1,
    lineHeight: 18,
    marginBottom: Spacing.sm,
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
  nameInput: {
    flex: 1,
  },
  yearInput: {
    width: 72,
  },
  pressed: {
    opacity: 0.75,
  },
  replaceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.sm,
  },
  replaceText: {
    flex: 1,
  },
  replaceLabel: {
    color: Colors.text,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  replaceHint: {
    color: Colors.textMuted,
    fontSize: FontSize.xs - 1,
    marginTop: 1,
  },
  results: {
    flex: 1,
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
    paddingVertical: Spacing.md,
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
    width: 48,
    height: 72,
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
  },
  resultOverview: {
    marginTop: 3,
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
    lineHeight: 16,
  },
});
