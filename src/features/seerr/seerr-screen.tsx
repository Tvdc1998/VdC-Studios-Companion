import { MaterialIcons } from '@expo/vector-icons';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Image } from 'expo-image';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ApiError, errorMessage } from '@/api/jellyfin';
import {
  createSeerrRequest,
  defaultSeerrUrl,
  deleteSeerrRequest,
  getSeerrDiscover,
  getSeerrMe,
  getSeerrMediaDetails,
  getSeerrRequests,
  getSeerrSeasons,
  loginSeerr,
  normalizeSeerrUrl,
  searchSeerr,
  type SeerrDiscoverCategory,
  type SeerrRequest,
  type SeerrSearchItem,
} from '@/api/seerr';
import { BottomSheet } from '@/components/bottom-sheet';
import { IconButton } from '@/components/icon-button';
import { LoadingView } from '@/components/status-views';
import { Colors, FontSize, Radius, Spacing } from '@/constants/theme';
import { useSession } from '@/state/session';
import { confirm, notify } from '@/utils/dialog';

import { useSeerrConfig } from './use-seerr-config';

type Tone = 'good' | 'warn' | 'bad' | 'neutral';

function toneColor(tone: Tone): string {
  if (tone === 'good') return Colors.success;
  if (tone === 'warn') return '#E0A23C';
  if (tone === 'bad') return '#FF8A8D';
  return Colors.textMuted;
}

/** Text for the availability status of a search result. */
function mediaStatusLabel(status: number | null): string | null {
  switch (status) {
    case 2:
      return 'Pending';
    case 3:
      return 'Processing';
    case 4:
      return 'Partly available';
    case 5:
      return 'Available';
    default:
      return null;
  }
}

/** A result can be requested unless it is already pending, processing or available. */
function canRequestMedia(status: number | null): boolean {
  return status !== 2 && status !== 3 && status !== 5;
}

function searchStatusTone(status: number | null): Tone {
  return status === 5 ? 'good' : 'warn';
}

function formatSeasons(seasons: number[]): string {
  return seasons.map((n) => (n === 0 ? 'Specials' : String(n))).join(', ');
}

function requestStatus(request: SeerrRequest): { label: string; tone: Tone } {
  if (request.status === 1) return { label: 'Pending approval', tone: 'warn' };
  if (request.status === 3) return { label: 'Declined', tone: 'bad' };
  if (request.status === 4) return { label: 'Failed', tone: 'bad' };
  if (request.status === 5) return { label: 'Available', tone: 'good' };
  // Approved:
  if (request.mediaStatus === 5) return { label: 'Available', tone: 'good' };
  if (request.mediaStatus === 4) return { label: 'Partly available', tone: 'warn' };
  if (request.mediaStatus === 3) return { label: 'Processing', tone: 'warn' };
  return { label: 'Requested', tone: 'warn' };
}

function canCancelRequest(request: SeerrRequest): boolean {
  return request.status === 1 || request.status === 2;
}

/** Seerr tab: find films and series, send requests and see their status. */
export function SeerrScreen() {
  const { session } = useSession();
  const defaultUrl = session ? defaultSeerrUrl(session.serverUrl) : '';
  const config = useSeerrConfig(defaultUrl);
  const [setupOpen, setSetupOpen] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);

  if (!config.loaded || !session) return <LoadingView />;

  const connected = !!config.baseUrl && !!config.password;
  const needSetup = setupOpen || !connected;

  async function handleConnect(rawUrl: string, rawPassword: string) {
    if (!session) return;
    const url = normalizeSeerrUrl(rawUrl);
    if (!url || !/^https?:\/\/[^\s/]+/i.test(url)) {
      setConnectError('Enter a correct address, for example http://yourserver:5055');
      return;
    }
    if (!rawPassword) {
      setConnectError('Enter your Jellyfin password.');
      return;
    }
    setConnecting(true);
    setConnectError(null);
    try {
      await loginSeerr(url, session.userName, rawPassword);
      await getSeerrMe(url);
      await config.save(url, rawPassword);
      setSetupOpen(false);
    } catch (error) {
      setConnectError(errorMessage(error));
    } finally {
      setConnecting(false);
    }
  }

  if (needSetup) {
    return (
      <SeerrSetup
        userName={session.userName}
        initialUrl={config.baseUrl}
        initialPassword={config.password ?? ''}
        busy={connecting}
        error={connectError}
        canCancel={connected}
        onCancel={() => {
          setConnectError(null);
          setSetupOpen(false);
        }}
        onConnect={(url, password) => void handleConnect(url, password)}
      />
    );
  }

  return (
    <SeerrConnected
      baseUrl={config.baseUrl}
      userName={session.userName}
      password={config.password ?? ''}
      onChangeConnection={() => {
        setConnectError(null);
        setSetupOpen(true);
      }}
    />
  );
}

interface SeerrSetupProps {
  userName: string;
  initialUrl: string;
  initialPassword: string;
  busy: boolean;
  error: string | null;
  canCancel: boolean;
  onCancel: () => void;
  onConnect: (url: string, password: string) => void;
}

function SeerrSetup({
  userName,
  initialUrl,
  initialPassword,
  busy,
  error,
  canCancel,
  onCancel,
  onConnect,
}: SeerrSetupProps) {
  const [url, setUrl] = useState(initialUrl);
  const [password, setPassword] = useState(initialPassword);

  async function openSeerr() {
    const clean = normalizeSeerrUrl(url);
    if (!clean) {
      notify('No address', 'Enter the Seerr address first.');
      return;
    }
    try {
      await WebBrowser.openBrowserAsync(clean);
    } catch {
      notify('Could not open the browser', 'Open the Seerr address in your browser.');
    }
  }

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.heading}>Connect to Seerr</Text>
      <Text style={styles.paragraph}>
        Seerr handles requests for your Jellyfin server. It signs in with your Jellyfin account.
        Check the Seerr address and enter your Jellyfin password.
      </Text>

      <Text style={styles.label}>Seerr address</Text>
      <TextInput
        style={styles.input}
        value={url}
        onChangeText={setUrl}
        placeholder="http://yourserver:5055"
        placeholderTextColor={Colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="url"
        accessibilityLabel="Seerr address"
      />

      <Text style={styles.label}>Jellyfin password for {userName}</Text>
      <TextInput
        style={styles.input}
        value={password}
        onChangeText={setPassword}
        placeholder="Your Jellyfin password"
        placeholderTextColor={Colors.textMuted}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry
        textContentType="password"
        accessibilityLabel="Jellyfin password"
      />
      <View style={styles.hintRow}>
        <Text style={[styles.hint, styles.hintText]}>
          Use the same user name and password as your Jellyfin login. The password is saved on this
          phone only, in safe storage.
        </Text>
        <IconButton
          icon="open-in-new"
          label="Open Seerr in the browser"
          onPress={() => void openSeerr()}
          variant="secondary"
          size="sm"
        />
      </View>

      {error ? (
        <Text style={styles.errorText} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : null}

      <View style={styles.buttonRow}>
        <IconButton
          icon="login"
          label="Connect to Seerr"
          onPress={() => onConnect(url, password)}
          variant="primary"
          size="lg"
          busy={busy}
        />
        {canCancel ? (
          <IconButton
            icon="close"
            label="Cancel"
            onPress={onCancel}
            variant="secondary"
            size="lg"
            disabled={busy}
          />
        ) : null}
      </View>
    </ScrollView>
  );
}

interface SeerrConnectedProps {
  baseUrl: string;
  userName: string;
  password: string;
  onChangeConnection: () => void;
}

function SeerrConnected({ baseUrl, userName, password, onChangeConnection }: SeerrConnectedProps) {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'discover' | 'search' | 'requests'>('discover');
  const [category, setCategory] = useState<SeerrDiscoverCategory>('trending');
  const [term, setTerm] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [seriesTarget, setSeriesTarget] = useState<SeerrSearchItem | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const meQuery = useQuery({
    queryKey: ['seerrMe', baseUrl],
    queryFn: async () => {
      try {
        return await getSeerrMe(baseUrl);
      } catch (error) {
        // The Seerr session is gone or not made yet. Sign in again with Jellyfin.
        if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
          await loginSeerr(baseUrl, userName, password);
          return await getSeerrMe(baseUrl);
        }
        throw error;
      }
    },
    retry: false,
  });
  const connected = meQuery.isSuccess;

  const searchQuery = useQuery({
    queryKey: ['seerrSearch', baseUrl, submitted],
    queryFn: () => searchSeerr(baseUrl, submitted),
    enabled: connected && !!submitted,
    retry: false,
  });

  const discoverQuery = useInfiniteQuery({
    queryKey: ['seerrDiscover', baseUrl, category],
    queryFn: ({ pageParam }) => getSeerrDiscover(baseUrl, category, pageParam),
    initialPageParam: 1,
    getNextPageParam: (last) => (last.page < last.totalPages ? last.page + 1 : undefined),
    enabled: connected && tab === 'discover',
    retry: false,
  });

  const requestsQuery = useQuery({
    queryKey: ['seerrRequests', baseUrl],
    queryFn: () => getSeerrRequests(baseUrl),
    enabled: connected && tab === 'requests',
    retry: false,
  });

  if (meQuery.isPending) return <LoadingView />;

  if (meQuery.isError) {
    return (
      <View style={styles.container}>
        <View style={styles.centerBox}>
          <Text style={styles.errorText}>
            Could not connect to Seerr.{'\n'}
            {errorMessage(meQuery.error)}
          </Text>
          <View style={styles.errorActions}>
            <IconButton
              icon="refresh"
              label="Try again"
              onPress={() => void meQuery.refetch()}
              variant="primary"
            />
            <IconButton
              icon="settings"
              label="Change Seerr connection"
              onPress={onChangeConnection}
              variant="secondary"
            />
          </View>
        </View>
      </View>
    );
  }

  const searchItems = searchQuery.data?.results ?? [];
  const discoverItems = discoverQuery.data?.pages.flatMap((p) => p.results) ?? [];
  const requestItems = requestsQuery.data ?? [];

  function handleSearch() {
    const clean = term.trim();
    if (!clean) {
      notify('No search words', 'Type a film or series name first.');
      return;
    }
    if (clean === submitted) {
      void searchQuery.refetch();
    } else {
      setSubmitted(clean);
    }
  }

  async function refreshLists() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['seerrDiscover'] }),
      queryClient.invalidateQueries({ queryKey: ['seerrSearch'] }),
      queryClient.invalidateQueries({ queryKey: ['seerrRequests'] }),
    ]);
  }

  async function handleRequest(item: SeerrSearchItem) {
    if (item.mediaType === 'tv') {
      setSeriesTarget(item);
      return;
    }
    const yearText = item.year ? ` (${item.year})` : '';
    const ok = await confirm(
      'Request film?',
      `Ask Seerr to add "${item.title}"${yearText} to your server.`,
      'Request',
    );
    if (!ok) return;
    const key = `search-${item.mediaType}-${item.id}`;
    setBusyKey(key);
    try {
      await createSeerrRequest(baseUrl, { mediaType: 'movie', mediaId: item.id });
      await refreshLists();
      notify('Request sent', `"${item.title}"${yearText} is requested.`);
    } catch (error) {
      notify('Could not send the request', errorMessage(error));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCancelRequest(request: SeerrRequest, title: string) {
    const ok = await confirm(
      'Cancel request?',
      `Remove the request for "${title}" from Seerr?`,
      'Cancel request',
      true,
    );
    if (!ok) return;
    const key = `request-${request.id}`;
    setBusyKey(key);
    try {
      await deleteSeerrRequest(baseUrl, request.id);
      await refreshLists();
      notify('Request removed', `The request for "${title}" is removed from Seerr.`);
    } catch (error) {
      notify('Could not remove the request', errorMessage(error));
    } finally {
      setBusyKey(null);
    }
  }

  const searchEmpty = searchQuery.isFetching ? (
    <View style={styles.centerBox}>
      <ActivityIndicator color={Colors.accent} />
      <Text style={styles.note}>Searching Seerr…</Text>
    </View>
  ) : searchQuery.isError ? (
    <View style={styles.centerBox}>
      <Text style={styles.errorText}>
        Search failed.{'\n'}
        {errorMessage(searchQuery.error)}
      </Text>
      <IconButton
        icon="refresh"
        label="Try again"
        onPress={() => void searchQuery.refetch()}
        variant="primary"
        style={styles.retryButton}
      />
    </View>
  ) : (
    <Text style={styles.note}>
      {submitted
        ? 'No films or series found. Try other words.'
        : 'Type a film or series name and tap the search button.'}
    </Text>
  );

  const discoverEmpty = discoverQuery.isPending ? (
    <View style={styles.centerBox}>
      <ActivityIndicator color={Colors.accent} />
      <Text style={styles.note}>Loading films and series…</Text>
    </View>
  ) : discoverQuery.isError ? (
    <View style={styles.centerBox}>
      <Text style={styles.errorText}>
        Could not load films and series.{'\n'}
        {errorMessage(discoverQuery.error)}
      </Text>
      <IconButton
        icon="refresh"
        label="Try again"
        onPress={() => void discoverQuery.refetch()}
        variant="primary"
        style={styles.retryButton}
      />
    </View>
  ) : (
    <Text style={styles.note}>Nothing to show here right now.</Text>
  );

  const discoverFooter = discoverQuery.isFetchingNextPage ? (
    <View style={styles.centerBox}>
      <ActivityIndicator color={Colors.accent} />
      <Text style={styles.note}>Loading more…</Text>
    </View>
  ) : undefined;

  const requestsEmpty = requestsQuery.isPending ? (
    <View style={styles.centerBox}>
      <ActivityIndicator color={Colors.accent} />
      <Text style={styles.note}>Loading requests…</Text>
    </View>
  ) : requestsQuery.isError ? (
    <View style={styles.centerBox}>
      <Text style={styles.errorText}>
        Could not load the requests.{'\n'}
        {errorMessage(requestsQuery.error)}
      </Text>
      <IconButton
        icon="refresh"
        label="Try again"
        onPress={() => void requestsQuery.refetch()}
        variant="primary"
        style={styles.retryButton}
      />
    </View>
  ) : (
    <Text style={styles.note}>No requests yet. Use Discover or Search to request a film or series.</Text>
  );

  return (
    <View style={styles.container}>
      <View style={styles.topBar}>
        <View style={styles.dot} />
        <Text style={styles.topBarText} numberOfLines={1}>
          Connected to Seerr as {meQuery.data?.name ?? 'Admin'}
        </Text>
        <IconButton
          icon="settings"
          label="Change Seerr connection"
          onPress={onChangeConnection}
          variant="ghost"
          size="sm"
        />
      </View>

      <View style={styles.tabs}>
        {(['discover', 'search', 'requests'] as const).map((option) => {
          const active = tab === option;
          const label = option === 'discover' ? 'Discover' : option === 'search' ? 'Search' : 'Requests';
          const a11yLabel =
            option === 'discover' ? 'Discover on Seerr' : option === 'search' ? 'Search Seerr' : 'Seerr requests';
          return (
            <Pressable
              key={option}
              onPress={() => setTab(option)}
              style={[styles.tab, active && styles.tabActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={a11yLabel}
            >
              <Text style={[styles.tabText, active && styles.tabTextActive]}>{label}</Text>
            </Pressable>
          );
        })}
      </View>

      {tab === 'discover' ? (
        <>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipBar}
            contentContainerStyle={styles.chipBarContent}
            keyboardShouldPersistTaps="handled"
          >
            {DISCOVER_CATEGORIES.map((option) => {
              const active = category === option.id;
              return (
                <Pressable
                  key={option.id}
                  onPress={() => setCategory(option.id)}
                  style={[styles.chip, active && styles.chipActive]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={option.a11yLabel}
                >
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{option.label}</Text>
                </Pressable>
              );
            })}
          </ScrollView>
          <FlatList
            data={discoverItems}
            keyExtractor={(item) => `${item.mediaType}-${item.id}`}
            contentContainerStyle={styles.listContent}
            ItemSeparatorComponent={Separator}
            ListEmptyComponent={discoverEmpty}
            ListFooterComponent={discoverFooter}
            onEndReachedThreshold={0.5}
            onEndReached={() => {
              if (discoverQuery.hasNextPage && !discoverQuery.isFetchingNextPage) {
                void discoverQuery.fetchNextPage();
              }
            }}
            refreshControl={
              <RefreshControl
                refreshing={discoverQuery.isRefetching && !discoverQuery.isFetchingNextPage}
                onRefresh={() => void discoverQuery.refetch()}
                tintColor={Colors.accent}
                colors={[Colors.accent]}
              />
            }
            renderItem={({ item }) => (
              <SearchRow
                item={item}
                busy={busyKey === `search-${item.mediaType}-${item.id}`}
                disabled={busyKey !== null}
                onRequest={() => void handleRequest(item)}
              />
            )}
          />
        </>
      ) : tab === 'search' ? (
        <>
          <View style={styles.searchRow}>
            <TextInput
              style={[styles.input, styles.searchInput]}
              value={term}
              onChangeText={setTerm}
              placeholder="Film or series title"
              placeholderTextColor={Colors.textMuted}
              returnKeyType="search"
              onSubmitEditing={handleSearch}
              autoCorrect={false}
              accessibilityLabel="Seerr search words"
            />
            <IconButton
              icon="search"
              label="Search Seerr now"
              onPress={handleSearch}
              variant="primary"
              busy={searchQuery.isFetching}
            />
          </View>
          <FlatList
            data={searchItems}
            keyExtractor={(item) => `${item.mediaType}-${item.id}`}
            contentContainerStyle={styles.listContent}
            keyboardShouldPersistTaps="handled"
            ItemSeparatorComponent={Separator}
            ListEmptyComponent={searchEmpty}
            renderItem={({ item }) => (
              <SearchRow
                item={item}
                busy={busyKey === `search-${item.mediaType}-${item.id}`}
                disabled={busyKey !== null}
                onRequest={() => void handleRequest(item)}
              />
            )}
          />
        </>
      ) : (
        <FlatList
          data={requestItems}
          keyExtractor={(item) => String(item.id)}
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={Separator}
          refreshControl={
            <RefreshControl
              refreshing={requestsQuery.isRefetching}
              onRefresh={() => void requestsQuery.refetch()}
              tintColor={Colors.accent}
              colors={[Colors.accent]}
            />
          }
          ListEmptyComponent={requestsEmpty}
          renderItem={({ item }) => (
            <RequestRow
              baseUrl={baseUrl}
              request={item}
              busy={busyKey === `request-${item.id}`}
              disabled={busyKey !== null}
              onCancel={(title) => void handleCancelRequest(item, title)}
            />
          )}
        />
      )}

      <SeasonSheet
        key={seriesTarget ? `series-${seriesTarget.id}` : 'closed'}
        baseUrl={baseUrl}
        series={seriesTarget}
        onClose={() => setSeriesTarget(null)}
      />
    </View>
  );
}

const DISCOVER_CATEGORIES: { id: SeerrDiscoverCategory; label: string; a11yLabel: string }[] = [
  { id: 'trending', label: 'Trending', a11yLabel: 'Trending now' },
  { id: 'movies', label: 'Films', a11yLabel: 'Popular films' },
  { id: 'tv', label: 'Series', a11yLabel: 'Popular series' },
  { id: 'upcoming-movies', label: 'New films', a11yLabel: 'Upcoming films' },
  { id: 'upcoming-tv', label: 'New series', a11yLabel: 'Upcoming series' },
];

function Separator() {
  return <View style={styles.separator} />;
}

interface SearchRowProps {
  item: SeerrSearchItem;
  busy: boolean;
  disabled: boolean;
  onRequest: () => void;
}

function SearchRow({ item, busy, disabled, onRequest }: SearchRowProps) {
  const canRequest = canRequestMedia(item.mediaStatus);
  const statusLabel = mediaStatusLabel(item.mediaStatus);
  const meta = [
    item.mediaType === 'tv' ? 'Series' : 'Film',
    item.year ? String(item.year) : null,
    item.mediaStatus === 4 ? 'Partly available' : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <View style={styles.row}>
      <View style={styles.posterBox}>
        {item.posterUrl ? (
          <Image
            source={{ uri: item.posterUrl }}
            style={styles.posterImage}
            contentFit="cover"
            transition={100}
            cachePolicy="memory-disk"
          />
        ) : (
          <MaterialIcons
            name={item.mediaType === 'tv' ? 'tv' : 'movie'}
            size={24}
            color={Colors.textMuted}
          />
        )}
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {item.title}
        </Text>
        <Text style={styles.rowMeta} numberOfLines={1}>
          {meta}
        </Text>
        {statusLabel && !canRequest ? (
          <Text style={[styles.statusText, { color: toneColor(searchStatusTone(item.mediaStatus)) }]}>
            {statusLabel}
          </Text>
        ) : null}
        {item.overview ? (
          <Text style={styles.rowOverview} numberOfLines={2}>
            {item.overview}
          </Text>
        ) : null}
      </View>
      {canRequest ? (
        <IconButton
          icon="add"
          label={`Request ${item.title}`}
          onPress={onRequest}
          variant="primary"
          disabled={disabled}
          busy={busy}
        />
      ) : null}
    </View>
  );
}

interface RequestRowProps {
  baseUrl: string;
  request: SeerrRequest;
  busy: boolean;
  disabled: boolean;
  onCancel: (title: string) => void;
}

function RequestRow({ baseUrl, request, busy, disabled, onCancel }: RequestRowProps) {
  const detailsQuery = useQuery({
    queryKey: ['seerrMedia', baseUrl, request.mediaType, request.tmdbId],
    queryFn: () => getSeerrMediaDetails(baseUrl, request.mediaType, request.tmdbId),
    staleTime: 10 * 60_000,
    retry: false,
  });
  const title =
    detailsQuery.data?.title ??
    (detailsQuery.isError ? `${request.mediaType === 'tv' ? 'Series' : 'Film'} #${request.tmdbId}` : 'Loading…');
  const meta = [
    request.mediaType === 'tv' ? 'Series' : 'Film',
    detailsQuery.data?.year ? String(detailsQuery.data.year) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  const status = requestStatus(request);
  const seasonsText =
    request.mediaType === 'tv' && request.seasons.length > 0
      ? `Seasons: ${formatSeasons(request.seasons)}`
      : null;
  const cancellable = canCancelRequest(request);
  return (
    <View style={styles.row}>
      <View style={styles.posterBox}>
        {detailsQuery.data?.posterUrl ? (
          <Image
            source={{ uri: detailsQuery.data.posterUrl }}
            style={styles.posterImage}
            contentFit="cover"
            transition={100}
            cachePolicy="memory-disk"
          />
        ) : (
          <MaterialIcons
            name={request.mediaType === 'tv' ? 'tv' : 'movie'}
            size={24}
            color={Colors.textMuted}
          />
        )}
      </View>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle} numberOfLines={2}>
          {title}
        </Text>
        <Text style={styles.rowMeta} numberOfLines={1}>
          {meta}
        </Text>
        {seasonsText ? (
          <Text style={styles.rowMeta} numberOfLines={1}>
            {seasonsText}
          </Text>
        ) : null}
        <Text style={[styles.statusText, { color: toneColor(status.tone) }]}>{status.label}</Text>
      </View>
      {cancellable ? (
        <IconButton
          icon="close"
          label={`Cancel request for ${title}`}
          onPress={() => onCancel(title)}
          variant="danger"
          size="sm"
          iconSize={18}
          disabled={disabled}
          busy={busy}
        />
      ) : null}
    </View>
  );
}

interface SeasonSheetProps {
  baseUrl: string;
  series: SeerrSearchItem | null;
  onClose: () => void;
}

function SeasonSheet({ baseUrl, series, onClose }: SeasonSheetProps) {
  const queryClient = useQueryClient();
  const seriesId = series?.id ?? 0;
  const seasonsQuery = useQuery({
    queryKey: ['seerrSeasons', baseUrl, seriesId],
    queryFn: () => getSeerrSeasons(baseUrl, seriesId),
    enabled: !!series,
    retry: false,
  });
  const [selected, setSelected] = useState<number[] | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Select all normal seasons when the list arrives.
  useEffect(() => {
    if (seasonsQuery.data && selected === null) {
      setSelected(seasonsQuery.data.filter((s) => s.seasonNumber > 0).map((s) => s.seasonNumber));
    }
  }, [seasonsQuery.data, selected]);

  const seasons = seasonsQuery.data ?? [];
  const chosen = selected ?? [];

  function toggle(seasonNumber: number) {
    setSelected((previous) => {
      const current = previous ?? [];
      return current.includes(seasonNumber)
        ? current.filter((n) => n !== seasonNumber)
        : [...current, seasonNumber];
    });
  }

  async function submit() {
    if (!series || chosen.length === 0) return;
    const numbers = [...chosen].sort((a, b) => a - b);
    const labels = numbers.map((n) => (n === 0 ? 'Specials' : `Season ${n}`)).join(', ');
    const ok = await confirm(
      'Request series?',
      `Ask Seerr to add "${series.title}" to your server.\n\n${labels}`,
      'Request',
    );
    if (!ok) return;
    setSubmitting(true);
    try {
      await createSeerrRequest(baseUrl, {
        mediaType: 'tv',
        mediaId: series.id,
        seasons: numbers,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['seerrDiscover'] }),
        queryClient.invalidateQueries({ queryKey: ['seerrSearch'] }),
        queryClient.invalidateQueries({ queryKey: ['seerrRequests'] }),
      ]);
      notify('Request sent', `"${series.title}" is requested.`);
      onClose();
    } catch (error) {
      notify('Could not send the request', errorMessage(error));
    } finally {
      setSubmitting(false);
    }
  }

  const subtitle = series ? `Series${series.year ? ` · ${series.year}` : ''}` : null;

  return (
    <BottomSheet
      visible={series !== null}
      onClose={onClose}
      title={series?.title ?? 'Seasons'}
      subtitle={subtitle}
    >
      <View style={styles.sheetBody}>
        {seasonsQuery.isLoading ? (
          <View style={styles.centerBox}>
            <ActivityIndicator color={Colors.accent} />
            <Text style={styles.note}>Loading seasons…</Text>
          </View>
        ) : seasonsQuery.isError ? (
          <View style={styles.centerBox}>
            <Text style={styles.errorText}>
              Could not load the seasons.{'\n'}
              {errorMessage(seasonsQuery.error)}
            </Text>
            <IconButton
              icon="refresh"
              label="Try again"
              onPress={() => void seasonsQuery.refetch()}
              variant="primary"
              style={styles.retryButton}
            />
          </View>
        ) : seasons.length === 0 ? (
          <Text style={styles.note}>No seasons found for this series.</Text>
        ) : (
          <>
            <Text style={styles.sheetHint}>Choose the seasons to request.</Text>
            <ScrollView style={styles.seasonList} contentContainerStyle={styles.seasonListContent}>
              {seasons.map((season) => {
                const active = chosen.includes(season.seasonNumber);
                return (
                  <Pressable
                    key={season.seasonNumber}
                    style={({ pressed }) => [styles.seasonRow, pressed && styles.pressed]}
                    onPress={() => toggle(season.seasonNumber)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: active }}
                    accessibilityLabel={season.name}
                  >
                    <MaterialIcons
                      name={active ? 'check-box' : 'check-box-outline-blank'}
                      size={24}
                      color={active ? Colors.accent : Colors.textMuted}
                    />
                    <Text style={styles.seasonName} numberOfLines={1}>
                      {season.name}
                    </Text>
                    <Text style={styles.seasonMeta} numberOfLines={1}>
                      {season.episodeCount != null
                        ? `${season.episodeCount} episode${season.episodeCount === 1 ? '' : 's'}`
                        : ''}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <View style={styles.seasonFooter}>
              <Text style={styles.seasonCount}>
                {chosen.length === 0
                  ? 'Select a season'
                  : `${chosen.length} season${chosen.length === 1 ? '' : 's'} selected`}
              </Text>
              <IconButton
                icon="send"
                label="Request selected seasons"
                onPress={() => void submit()}
                variant="primary"
                size="lg"
                busy={submitting}
                disabled={chosen.length === 0}
              />
            </View>
          </>
        )}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  content: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
  },
  heading: {
    color: Colors.text,
    fontSize: FontSize.lg,
    fontWeight: '700',
    marginBottom: Spacing.sm,
  },
  paragraph: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    lineHeight: 20,
    marginBottom: Spacing.lg,
  },
  label: {
    color: Colors.text,
    fontSize: FontSize.sm,
    fontWeight: '600',
    marginBottom: Spacing.xs,
    marginTop: Spacing.sm,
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
  hintRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  hint: {
    color: Colors.textMuted,
    fontSize: FontSize.xs + 1,
    lineHeight: 18,
  },
  hintText: {
    flex: 1,
  },
  errorText: {
    color: '#FF9A9D',
    fontSize: FontSize.sm,
    lineHeight: 20,
    textAlign: 'center',
    marginTop: Spacing.md,
  },
  buttonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.lg,
  },
  errorActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm,
  },
  pressed: {
    opacity: 0.75,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.success,
  },
  topBarText: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: FontSize.xs + 1,
  },
  tabs: {
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    paddingBottom: Spacing.sm,
  },
  tab: {
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.lg,
    paddingVertical: Spacing.sm - 1,
  },
  tabActive: {
    backgroundColor: Colors.accent,
    borderColor: Colors.accent,
  },
  tabText: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
  tabTextActive: {
    color: '#FFFFFF',
  },
  chipBar: {
    flexGrow: 0,
    paddingBottom: Spacing.sm,
  },
  chipBarContent: {
    paddingHorizontal: Spacing.lg,
    gap: Spacing.sm,
  },
  chip: {
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.pill,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.xs + 1,
  },
  chipActive: {
    borderColor: Colors.accent,
    backgroundColor: Colors.elevated,
  },
  chipText: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
  },
  chipTextActive: {
    color: Colors.accent,
  },
  searchRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.xs,
    paddingBottom: Spacing.sm,
  },
  searchInput: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: Spacing.lg,
    paddingBottom: Spacing.xxl,
    flexGrow: 1,
  },
  separator: {
    height: 1,
    backgroundColor: Colors.border,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.md,
  },
  posterBox: {
    width: 54,
    height: 81,
    borderRadius: Radius.sm,
    backgroundColor: Colors.elevated,
    borderColor: Colors.border,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  posterImage: {
    width: '100%',
    height: '100%',
  },
  rowText: {
    flex: 1,
  },
  rowTitle: {
    color: Colors.text,
    fontSize: FontSize.sm + 1,
    fontWeight: '600',
    lineHeight: 19,
  },
  rowMeta: {
    marginTop: 2,
    color: Colors.accent,
    fontSize: FontSize.xs,
  },
  statusText: {
    marginTop: 3,
    fontSize: FontSize.xs,
    fontWeight: '700',
  },
  rowOverview: {
    marginTop: 3,
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
    lineHeight: 16,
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
  retryButton: {
    marginTop: Spacing.xs,
  },
  sheetBody: {
    paddingBottom: Spacing.xs,
  },
  sheetHint: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs + 1,
    marginBottom: Spacing.sm,
  },
  seasonList: {
    maxHeight: 320,
  },
  seasonListContent: {
    paddingBottom: Spacing.xs,
  },
  seasonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingVertical: Spacing.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  seasonName: {
    flex: 1,
    color: Colors.text,
    fontSize: FontSize.sm + 1,
    fontWeight: '600',
  },
  seasonMeta: {
    color: Colors.textMuted,
    fontSize: FontSize.xs,
  },
  seasonFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    marginTop: Spacing.md,
  },
  seasonCount: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    fontWeight: '600',
  },
});
