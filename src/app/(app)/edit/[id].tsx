import { MaterialIcons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { errorMessage, updateItem } from '@/api/jellyfin';
import type { BaseItemDto } from '@/api/types';
import { ErrorView, LoadingView } from '@/components/status-views';
import { Colors, FontSize, Radius, Spacing } from '@/constants/theme';
import { itemTypeLabel } from '@/features/actions/item-actions';
import { useItem } from '@/hooks/use-item';
import { useSession } from '@/state/session';
import { notify } from '@/utils/dialog';

interface FormState {
  name: string;
  sortName: string;
  originalTitle: string;
  year: string;
  overview: string;
  genres: string;
  albumArtist: string;
  artists: string;
  trackNumber: string;
  discNumber: string;
  lockData: boolean;
}

type TextKey = Exclude<keyof FormState, 'lockData'>;

interface TextFieldDef {
  key: TextKey;
  label: string;
  placeholder?: string;
  hint?: string;
  numeric?: boolean;
  multiline?: boolean;
  switch?: false;
}

interface SwitchFieldDef {
  key: 'lockData';
  label: string;
  hint?: string;
  switch: true;
}

type FieldDef = TextFieldDef | SwitchFieldDef;

const NAME: TextFieldDef = { key: 'name', label: 'Title' };
const SORT: TextFieldDef = {
  key: 'sortName',
  label: 'Sort title',
  hint: 'Leave empty to sort by the title.',
};
const ORIGINAL: TextFieldDef = { key: 'originalTitle', label: 'Original title' };
const YEAR: TextFieldDef = { key: 'year', label: 'Year', numeric: true, placeholder: 'e.g. 1999' };
const GENRES: TextFieldDef = { key: 'genres', label: 'Genres', hint: 'Separate genres with commas.' };
const OVERVIEW: TextFieldDef = { key: 'overview', label: 'Overview', multiline: true };
const LOCK: SwitchFieldDef = {
  key: 'lockData',
  label: 'Lock this item',
  hint: 'Jellyfin will not change this metadata automatically.',
  switch: true,
};

const FIELDS_BY_TYPE: Record<string, FieldDef[]> = {
  Movie: [NAME, SORT, ORIGINAL, YEAR, GENRES, OVERVIEW, LOCK],
  Series: [NAME, SORT, ORIGINAL, YEAR, GENRES, OVERVIEW, LOCK],
  MusicVideo: [NAME, SORT, YEAR, GENRES, OVERVIEW, LOCK],
  MusicAlbum: [NAME, SORT, { key: 'albumArtist', label: 'Album artist' }, YEAR, GENRES, OVERVIEW, LOCK],
  Audio: [
    NAME,
    SORT,
    { key: 'artists', label: 'Artists', hint: 'Separate artists with commas.' },
    { key: 'trackNumber', label: 'Track number', numeric: true },
    { key: 'discNumber', label: 'Disc number', numeric: true },
    YEAR,
    OVERVIEW,
    LOCK,
  ],
  BoxSet: [NAME, SORT, OVERVIEW, LOCK],
};

const DEFAULT_FIELDS: FieldDef[] = [NAME, SORT, OVERVIEW, LOCK];

function getFields(type: string): FieldDef[] {
  return FIELDS_BY_TYPE[type] ?? DEFAULT_FIELDS;
}

function formFromItem(item: BaseItemDto): FormState {
  return {
    name: item.Name ?? '',
    sortName: item.ForcedSortName ?? '',
    originalTitle: item.OriginalTitle ?? '',
    year: item.ProductionYear ? String(item.ProductionYear) : '',
    overview: item.Overview ?? '',
    genres: (item.Genres ?? []).join(', '),
    albumArtist: item.AlbumArtist ?? '',
    artists: (item.Artists ?? []).join(', '),
    trackNumber: item.IndexNumber != null ? String(item.IndexNumber) : '',
    discNumber: item.ParentIndexNumber != null ? String(item.ParentIndexNumber) : '',
    lockData: item.LockData === true,
  };
}

/** Comma list to trimmed names without empty entries and doubles. */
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

/** Whole number from text. Returns null for empty text, undefined for bad text. */
function parseWholeNumber(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (!/^\d+$/.test(trimmed)) return undefined;
  return Number.parseInt(trimmed, 10);
}

/** Edit metadata of one item: title, sort title, year, overview and more. */
export default function EditMetadataScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session } = useSession();
  const queryClient = useQueryClient();
  const insets = useSafeAreaInsets();
  const itemQuery = useItem(id);
  const item = itemQuery.data;
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (item && !form) setForm(formFromItem(item));
  }, [item, form]);

  if (!session) return null;
  if (itemQuery.isLoading) return <LoadingView />;
  if (itemQuery.isError) {
    return (
      <ErrorView
        message={errorMessage(itemQuery.error)}
        onRetry={() => void itemQuery.refetch()}
      />
    );
  }
  if (!item || !form) return <LoadingView />;
  if (!session.isAdmin) {
    return (
      <View style={styles.center}>
        <Text style={styles.notice}>
          This user cannot edit metadata. Log in with a Jellyfin admin user.
        </Text>
      </View>
    );
  }

  const serverUrl = session.serverUrl;
  const token = session.accessToken;
  const deviceId = session.deviceId;
  const fields = getFields(item.Type ?? '');
  const currentItem: BaseItemDto = item;
  const currentForm: FormState = form;

  function setText(key: TextKey, value: string) {
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));
  }

  function setLock(value: boolean) {
    setForm((prev) => (prev ? { ...prev, lockData: value } : prev));
  }

  async function handleSave() {
    const title = currentForm.name.trim();
    if (!title) {
      notify('Title is empty', 'Enter a title before you save.');
      return;
    }
    const keys = new Set(fields.map((field) => field.key));
    const updated: BaseItemDto = {
      ...currentItem,
      Name: title,
      ForcedSortName: currentForm.sortName.trim() || null,
      LockData: currentForm.lockData,
    };
    if (keys.has('originalTitle')) updated.OriginalTitle = currentForm.originalTitle.trim() || null;
    if (keys.has('overview')) updated.Overview = currentForm.overview.trim() || null;
    if (keys.has('genres')) updated.Genres = splitList(currentForm.genres);
    if (keys.has('albumArtist')) updated.AlbumArtist = currentForm.albumArtist.trim() || null;
    if (keys.has('artists')) updated.Artists = splitList(currentForm.artists);
    if (keys.has('year')) {
      const year = parseWholeNumber(currentForm.year);
      if (year === undefined || (year !== null && (year < 1800 || year > 2200))) {
        notify('Year is not valid', 'Enter a year between 1800 and 2200, or leave it empty.');
        return;
      }
      updated.ProductionYear = year;
    }
    if (keys.has('trackNumber')) {
      const track = parseWholeNumber(currentForm.trackNumber);
      if (track === undefined) {
        notify('Track number is not valid', 'Use a whole number, or leave it empty.');
        return;
      }
      updated.IndexNumber = track;
    }
    if (keys.has('discNumber')) {
      const disc = parseWholeNumber(currentForm.discNumber);
      if (disc === undefined) {
        notify('Disc number is not valid', 'Use a whole number, or leave it empty.');
        return;
      }
      updated.ParentIndexNumber = disc;
    }

    setSaving(true);
    try {
      await updateItem(serverUrl, token, deviceId, updated);
      // Show the new text at once and refresh the lists in the background.
      queryClient.setQueryData(['item', serverUrl, id], updated);
      void queryClient.invalidateQueries({ queryKey: ['item', serverUrl, id] });
      void queryClient.invalidateQueries({ queryKey: ['libraryItems'] });
      void queryClient.invalidateQueries({ queryKey: ['seasons'] });
      void queryClient.invalidateQueries({ queryKey: ['episodes'] });
      void queryClient.invalidateQueries({ queryKey: ['albumTracks'] });
      router.back();
    } catch (error) {
      notify('Could not save', errorMessage(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.container}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.form}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
      >
        <Text style={styles.itemHeading}>{item.Name}</Text>
        <Text style={styles.itemSubheading}>{itemTypeLabel(item.Type ?? '')}</Text>
        {fields.map((field) =>
          field.switch ? (
            <View key={field.key} style={styles.lockRow}>
              <View style={styles.lockText}>
                <Text style={styles.label}>{field.label}</Text>
                {field.hint ? <Text style={styles.hint}>{field.hint}</Text> : null}
              </View>
              <Switch
                value={form.lockData}
                onValueChange={setLock}
                trackColor={{ false: Colors.border, true: Colors.accent }}
                thumbColor="#FFFFFF"
                accessibilityLabel={field.label}
              />
            </View>
          ) : (
            <View key={field.key} style={styles.field}>
              <Text style={styles.label}>{field.label}</Text>
              <TextInput
                style={[styles.input, field.multiline && styles.multiline]}
                value={form[field.key]}
                onChangeText={(text) => setText(field.key, text)}
                placeholder={field.placeholder}
                placeholderTextColor={Colors.textMuted}
                keyboardType={field.numeric ? 'number-pad' : 'default'}
                multiline={field.multiline}
                textAlignVertical={field.multiline ? 'top' : 'center'}
                autoCorrect={!field.numeric}
                accessibilityLabel={field.label}
              />
              {field.hint ? <Text style={styles.hint}>{field.hint}</Text> : null}
            </View>
          ),
        )}
      </ScrollView>
      <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, Spacing.md) }]}>
        <Pressable
          style={({ pressed }) => [
            styles.saveButton,
            pressed && styles.pressed,
            saving && styles.disabled,
          ]}
          onPress={() => void handleSave()}
          disabled={saving}
          accessibilityRole="button"
          accessibilityLabel="Save changes"
        >
          {saving ? (
            <ActivityIndicator color="#FFFFFF" />
          ) : (
            <MaterialIcons name="check" size={26} color="#FFFFFF" />
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Spacing.xl,
    backgroundColor: Colors.background,
  },
  notice: {
    color: Colors.textSecondary,
    fontSize: FontSize.sm,
    lineHeight: 20,
    textAlign: 'center',
  },
  form: {
    padding: Spacing.lg,
    paddingBottom: Spacing.xxl,
    gap: Spacing.md,
  },
  itemHeading: {
    color: Colors.text,
    fontSize: FontSize.lg,
    fontWeight: '700',
  },
  itemSubheading: {
    color: Colors.accent,
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
    marginTop: -Spacing.sm,
    marginBottom: Spacing.xs,
  },
  field: {
    gap: Spacing.xs + 2,
  },
  label: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs + 1,
    fontWeight: '600',
  },
  hint: {
    color: Colors.textMuted,
    fontSize: FontSize.xs,
    lineHeight: 16,
  },
  input: {
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    color: Colors.text,
    fontSize: FontSize.md - 1,
    height: 46,
  },
  multiline: {
    height: 120,
    paddingTop: Spacing.sm + 2,
  },
  lockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    backgroundColor: Colors.surface,
    borderColor: Colors.border,
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
    marginTop: Spacing.xs,
  },
  lockText: {
    flex: 1,
    gap: 2,
  },
  footer: {
    paddingHorizontal: Spacing.lg,
    paddingTop: Spacing.md,
    backgroundColor: Colors.surface,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  saveButton: {
    height: 48,
    borderRadius: Radius.md,
    backgroundColor: Colors.accent,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.8,
  },
  disabled: {
    opacity: 0.6,
  },
});
