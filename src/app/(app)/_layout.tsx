import { Ionicons } from '@expo/vector-icons';
import { Stack } from 'expo-router';
import { Pressable } from 'react-native';

import { Colors } from '@/constants/theme';
import { ItemActionsProvider } from '@/features/actions/item-actions';
import { useSession } from '@/state/session';
import { confirm } from '@/utils/dialog';

export default function AppLayout() {
  const { session, signOut } = useSession();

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
              <Pressable
                onPress={() => void confirmSignOut()}
                hitSlop={12}
                accessibilityLabel="Log out"
                style={{ paddingHorizontal: 4 }}
              >
                <Ionicons name="log-out-outline" size={24} color={Colors.text} />
              </Pressable>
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
