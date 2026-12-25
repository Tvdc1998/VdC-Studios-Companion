import { Ionicons } from '@expo/vector-icons';
import { Stack } from 'expo-router';
import { Linking, Pressable, View } from 'react-native';

import { Colors } from '@/constants/theme';
import { ItemActionsProvider } from '@/features/actions/item-actions';
import { fetchLatestRelease, isNewer, currentVersion } from '@/api/updates';
import { useSession } from '@/state/session';
import { confirm, notify } from '@/utils/dialog';

export default function AppLayout() {
  const { session, signOut } = useSession();

  async function checkForUpdates() {
    try {
      const release = await fetchLatestRelease();
      if (isNewer(release.tag, currentVersion())) {
        const ok = await confirm(
          'Update available',
          `Version ${release.tag} is available. You have ${currentVersion()}. Open download page?`,
          'Download',
        );
        if (ok && release.apkUrl) {
          await Linking.openURL(release.apkUrl);
        } else if (ok) {
          await Linking.openURL(release.url);
        }
      } else {
        notify('Up to date', `You have version ${currentVersion()}.`);
      }
    } catch (e) {
      notify('Update check failed', e instanceof Error ? e.message : String(e));
    }
  }

  async function confirmSignOut() {
    const ok = await confirm(
      'Log out',
      'Remove this server session from the phone?',
      'Log out',
      true,
    );
    if (ok) await signOut();
  }

  return (
    <ItemActionsProvider>
      <Stack
        screenOptions={{
          headerStyle: { backgroundColor: Colors.surface },
          headerTintColor: Colors.text,
          headerTitleStyle: { fontWeight: '700' },
          contentStyle: { backgroundColor: Colors.background },
        }}
      >
        <Stack.Screen
          name="index"
          options={{
            title: session?.serverName ?? 'VdC Studios Companion',
            headerRight: () => (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <Pressable
                  onPress={() => void checkForUpdates()}
                  hitSlop={12}
                  accessibilityLabel="Check for updates"
                  style={{ paddingHorizontal: 4 }}
                >
                  <Ionicons name="cloud-download-outline" size={24} color={Colors.text} />
                </Pressable>
                <Pressable
                  onPress={() => void confirmSignOut()}
                  hitSlop={12}
                  accessibilityLabel="Log out"
                  style={{ paddingHorizontal: 4 }}
                >
                  <Ionicons name="log-out-outline" size={24} color={Colors.text} />
                </Pressable>
              </View>
            ),
          }}
        />
        <Stack.Screen
          name="library/[id]"
          options={({ route }) => ({
            title: (route.params as { name?: string } | undefined)?.name ?? 'Library',
          })}
        />
        <Stack.Screen
          name="series/[id]"
          options={({ route }) => ({
            title: (route.params as { name?: string } | undefined)?.name ?? 'Series',
          })}
        />
        <Stack.Screen
          name="album/[id]"
          options={({ route }) => ({
            title: (route.params as { name?: string } | undefined)?.name ?? 'Album',
          })}
        />
        <Stack.Screen name="edit/[id]" options={{ title: 'Edit metadata' }} />
        <Stack.Screen name="images/[id]" options={{ title: 'Edit images' }} />
        <Stack.Screen name="seerr" options={{ title: 'Seerr' }} />
      </Stack>
    </ItemActionsProvider>
  );
}
