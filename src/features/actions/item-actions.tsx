import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { RemoteSearchType } from '@/api/jellyfin';
import type { RemoteSearchResult } from '@/api/types';
import { BottomSheet } from '@/components/bottom-sheet';
import { Colors, FontSize, Radius, Spacing } from '@/constants/theme';
import { useSession } from '@/state/session';
import { notify } from '@/utils/dialog';

import { IdentifyPanel } from './identify-panel';
import { MusicSearchPanel } from './music-search-panel';

type MaterialIconName = ComponentProps<typeof MaterialIcons>['name'];

/** The item the user pressed or long-pressed in a library list. */
export interface ActionTarget {
  id: string;
  name: string;
  type: string;
  year?: number | null;
  albumId?: string | null;
  album?: string | null;
  /** Extra line for the sheet header, such as "S1 E2" for an episode. */
  detail?: string;
}

interface IdentifyTarget {
  itemId: string;
  searchType: RemoteSearchType;
  name: string;
  year: number | null;
  /** "Identify" or "Identify album" for a track. */
  label: string;
  isTrack: boolean;
}

type SheetState =
  | { mode: 'menu'; target: ActionTarget }
  | { mode: 'identify'; target: ActionTarget; identify: IdentifyTarget }
  | { mode: 'musicsearch'; target: ActionTarget };

interface ItemActionsValue {
  openActions: (target: ActionTarget) => void;
}

const ItemActionsContext = createContext<ItemActionsValue | null>(null);

const TYPE_LABELS: Record<string, string> = {
  Movie: 'Movie',
  Series: 'Series',
  Season: 'Season',
  Episode: 'Episode',
  MusicAlbum: 'Album',
  Audio: 'Track',
  MusicVideo: 'Music video',
  BoxSet: 'Box set',
};

export function itemTypeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type;
}

/** Which remote search handles this item type. A track identifies its album. */
function resolveIdentify(target: ActionTarget): IdentifyTarget | null {
  if (target.type === 'Audio') {
    if (!target.albumId) return null;
    return {
      itemId: target.albumId,
      searchType: 'MusicAlbum',
      name: target.album || target.name,
      year: null,
      label: 'Identify album',
      isTrack: true,
    };
  }
  const base = {
    itemId: target.id,
    name: target.name,
    year: target.year ?? null,
    label: 'Identify',
    isTrack: false,
  };
  switch (target.type) {
    case 'Movie':
      return { ...base, searchType: 'Movie' };
    case 'Series':
      return { ...base, searchType: 'Series' };
    case 'MusicAlbum':
      return { ...base, searchType: 'MusicAlbum' };
    case 'MusicVideo':
      return { ...base, searchType: 'MusicVideo' };
    default:
      return null;
  }
}

/**
 * Provides the popup menu for items: Edit metadata, Identify and Edit images.
 * Wrap the app screens in this provider and call openActions(target).
 */
export function ItemActionsProvider({ children }: { children: ReactNode }) {
  const { session } = useSession();
  const [sheet, setSheet] = useState<SheetState | null>(null);
  const successTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const openActions = useCallback((target: ActionTarget) => {
    setSheet({ mode: 'menu', target });
  }, []);

  const closeSheet = useCallback(() => {
    setSheet(null);
  }, []);

  const value = useMemo<ItemActionsValue>(() => ({ openActions }), [openActions]);

  const target = sheet?.target ?? null;
  const identify = sheet?.mode === 'identify' ? sheet.identify : null;
  const isAdmin = session?.isAdmin === true;

  function guardAdmin(action: () => void) {
    if (!isAdmin) {
      notify(
        'Admin needed',
        'This Jellyfin user cannot change metadata. Log in with an admin user.',
      );
      return;
    }
    action();
  }

  function openEditMetadata(active: ActionTarget) {
    guardAdmin(() => {
      setSheet(null);
      router.push({ pathname: '/edit/[id]', params: { id: active.id } });
    });
  }

  function openIdentify(active: ActionTarget) {
    const next = resolveIdentify(active);
    if (!next) return;
    guardAdmin(() => {
      // The sheet stays open and shows the search panel with a back arrow.
      setSheet({ mode: 'identify', target: active, identify: next });
    });
  }

  function openMusicSearch(active: ActionTarget) {
    guardAdmin(() => {
      setSheet({ mode: 'musicsearch', target: active });
    });
  }

  function openEditImages(active: ActionTarget) {
    guardAdmin(() => {
      // A track has no images of its own. Edit the images of its album instead.
      const imageItemId = active.type === 'Audio' && active.albumId ? active.albumId : active.id;
      setSheet(null);
      router.push({ pathname: '/images/[id]', params: { id: imageItemId } });
    });
  }

  function handleApplied(result: RemoteSearchResult) {
    setSheet(null);
    if (successTimer.current) clearTimeout(successTimer.current);
    // Wait for the sheet to slide away before the message appears.
    successTimer.current = setTimeout(() => {
      notify('Metadata updated', `The match "${result.Name ?? ''}" is applied.`);
    }, 280);
  }

  const identifyAvailable = target ? resolveIdentify(target) !== null : false;

  let title = '';
  let subtitle: string | null = null;
  if (sheet?.mode === 'menu') {
    title = sheet.target.name;
    const typeLabel = itemTypeLabel(sheet.target.type);
    subtitle = sheet.target.detail
      ? `${typeLabel} · ${sheet.target.detail}`
      : [typeLabel, sheet.target.year].filter(Boolean).join(' · ');
  } else if (sheet?.mode === 'identify') {
    title = sheet.identify.label;
    subtitle = sheet.identify.isTrack
      ? `Album of track: ${sheet.target.name}`
      : sheet.target.name;
  } else if (sheet?.mode === 'musicsearch') {
    title = 'Search music info';
    subtitle = `Track: ${sheet.target.name}`;
  }

  return (
    <ItemActionsContext.Provider value={value}>
      {children}
      <BottomSheet
        visible={sheet !== null}
        onClose={closeSheet}
        title={title}
        subtitle={subtitle}
        onBack={
          sheet?.mode === 'identify' || sheet?.mode === 'musicsearch'
            ? () => setSheet({ mode: 'menu', target: sheet.target })
            : undefined
        }
      >
        {sheet?.mode === 'menu' ? (
          <View style={styles.menu}>
            {!isAdmin ? (
              <Text style={styles.adminNote}>
                This user is not an admin. Editing, identify and images need an admin user.
              </Text>
            ) : null}
            <MenuRow
              icon="edit"
              color={Colors.accent}
              label="Edit metadata"
              onPress={() => openEditMetadata(sheet.target)}
            />
            {identifyAvailable ? (
              <MenuRow
                icon="search"
                color="#E08A3C"
                label={resolveIdentify(sheet.target)?.label ?? 'Identify'}
                onPress={() => openIdentify(sheet.target)}
              />
            ) : null}
            {sheet.target.type === 'Audio' ? (
              <MenuRow
                icon="library-music"
                color="#1F9D8B"
                label="Search track info & cover"
                onPress={() => openMusicSearch(sheet.target)}
              />
            ) : null}
            <MenuRow
              icon="image"
              color="#8E5BD9"
              label="Edit images"
              onPress={() => openEditImages(sheet.target)}
            />
          </View>
        ) : null}
        {sheet?.mode === 'identify' && identify ? (
          <IdentifyPanel
            key={`${identify.itemId}-${identify.searchType}`}
            itemId={identify.itemId}
            searchType={identify.searchType}
            fallbackName={identify.name}
            fallbackYear={identify.year}
            onApplied={handleApplied}
          />
        ) : null}
        {sheet?.mode === 'musicsearch' ? (
          <MusicSearchPanel
            key={`musicsearch-${sheet.target.id}`}
            itemId={sheet.target.id}
            fallbackName={sheet.target.name}
            onApplied={handleApplied}
          />
        ) : null}
      </BottomSheet>
    </ItemActionsContext.Provider>
  );
}

export function useItemActions(): ItemActionsValue {
  const value = useContext(ItemActionsContext);
  if (!value) throw new Error('useItemActions must be used inside ItemActionsProvider');
  return value;
}

interface MenuRowProps {
  icon: MaterialIconName;
  color: string;
  label: string;
  onPress: () => void;
}

function MenuRow({ icon, color, label, onPress }: MenuRowProps) {
  return (
    <Pressable
      style={({ pressed }) => [styles.menuRow, pressed && styles.pressed]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={[styles.menuIcon, { backgroundColor: color }]}>
        <MaterialIcons name={icon} size={22} color="#FFFFFF" />
      </View>
      <Text style={styles.menuLabel}>{label}</Text>
      <Ionicons name="chevron-forward" size={20} color={Colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  menu: {
    gap: Spacing.xs,
    paddingBottom: Spacing.sm,
  },
  adminNote: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
    lineHeight: 18,
    marginBottom: Spacing.sm,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: Spacing.md,
    paddingHorizontal: Spacing.sm,
    borderRadius: Radius.md,
  },
  pressed: {
    backgroundColor: Colors.elevated,
  },
  menuIcon: {
    width: 40,
    height: 40,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  menuLabel: {
    flex: 1,
    color: Colors.text,
    fontSize: FontSize.md,
    fontWeight: '600',
  },
});
