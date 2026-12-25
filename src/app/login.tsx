import { Ionicons, MaterialIcons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ApiError } from '@/api/jellyfin';
import { Colors, FontSize, Radius, Spacing } from '@/constants/theme';
import { useSession } from '@/state/session';

function messageForError(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.kind === 'auth') return 'Wrong user name or password.';
    if (error.kind === 'network') {
      return (
        'Cannot reach the server. Check the address and your internet connection.\n\n' +
        'Android also blocks servers with a self-signed certificate. Use your HTTPS ' +
        'address with a trusted certificate, for example your DuckDNS name.'
      );
    }
    return `The server refused the request: ${error.message}`;
  }
  return 'Something went wrong. Try again.';
}

export default function LoginScreen() {
  const insets = useSafeAreaInsets();
  const { signIn } = useSession();
  const [serverUrl, setServerUrl] = useState('');
  const [userName, setUserName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const passwordRef = useRef<ComponentRef<typeof TextInput>>(null);

  async function submit() {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      await signIn(serverUrl, userName, password);
      // On success the root layout swaps this screen for the home screen.
    } catch (e) {
      setError(messageForError(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[
          styles.scroll,
          { paddingTop: insets.top + Spacing.xxl, paddingBottom: insets.bottom + Spacing.xl },
        ]}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brand}>
          <Image
            source={require('../../assets/images/icon.png')}
            style={styles.logo}
            contentFit="cover"
            accessibilityLabel="VdC Studios Companion"
          />
          <Text style={styles.title}>VdC Studios Companion</Text>
          <Text style={styles.subtitle}>Connect to your Jellyfin server</Text>
        </View>

        <View style={styles.form}>
          <Text style={styles.label}>Server address</Text>
          <TextInput
            value={serverUrl}
            onChangeText={setServerUrl}
            placeholder="https://your-name.duckdns.org"
            placeholderTextColor={Colors.textMuted}
            style={styles.input}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            inputMode="url"
            returnKeyType="next"
            editable={!busy}
            onSubmitEditing={() => passwordRef.current?.focus()}
          />

          <Text style={styles.label}>User name</Text>
          <TextInput
            value={userName}
            onChangeText={setUserName}
            placeholder="User name"
            placeholderTextColor={Colors.textMuted}
            style={styles.input}
            autoCapitalize="none"
            autoCorrect={false}
            textContentType="username"
            returnKeyType="next"
            editable={!busy}
            onSubmitEditing={() => passwordRef.current?.focus()}
          />

          <Text style={styles.label}>Password</Text>
          <View style={styles.passwordRow}>
            <TextInput
              ref={passwordRef}
              value={password}
              onChangeText={setPassword}
              placeholder="Password"
              placeholderTextColor={Colors.textMuted}
              style={[styles.input, styles.passwordInput]}
              secureTextEntry={!showPassword}
              autoCapitalize="none"
              autoCorrect={false}
              textContentType="password"
              returnKeyType="go"
              editable={!busy}
              onSubmitEditing={submit}
            />
            <Pressable
              onPress={() => setShowPassword((v) => !v)}
              hitSlop={10}
              style={styles.eyeButton}
              accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
            >
              <Ionicons
                name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                size={22}
                color={Colors.textSecondary}
              />
            </Pressable>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <Pressable
            onPress={submit}
            disabled={busy}
            style={({ pressed }) => [styles.button, (busy || pressed) && styles.buttonDim]}
            accessibilityRole="button"
            accessibilityLabel="Connect"
          >
            {busy ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <MaterialIcons name="login" size={26} color="#FFFFFF" />
            )}
          </Pressable>

          <Text style={styles.hint}>
            Use your HTTPS address, for example https://your-name.duckdns.org. For a server on
            your home network, use https://IP:8920.
          </Text>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: Spacing.xl,
    justifyContent: 'center',
  },
  brand: {
    alignItems: 'center',
    marginBottom: Spacing.xxl,
  },
  logo: {
    width: 108,
    height: 108,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    marginBottom: Spacing.lg,
  },
  title: {
    color: Colors.text,
    fontSize: FontSize.xl - 2,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  subtitle: {
    marginTop: Spacing.xs,
    color: Colors.textSecondary,
    fontSize: FontSize.md,
  },
  form: {
    width: '100%',
  },
  label: {
    color: Colors.textSecondary,
    fontSize: FontSize.xs,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.6,
    marginBottom: Spacing.xs,
    marginTop: Spacing.md,
  },
  input: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    color: Colors.text,
    fontSize: FontSize.md,
  },
  passwordRow: {
    justifyContent: 'center',
  },
  passwordInput: {
    paddingRight: 48,
  },
  eyeButton: {
    position: 'absolute',
    right: Spacing.md,
  },
  errorBox: {
    marginTop: Spacing.lg,
    backgroundColor: 'rgba(229,72,77,0.12)',
    borderColor: 'rgba(229,72,77,0.5)',
    borderWidth: 1,
    borderRadius: Radius.md,
    padding: Spacing.md,
  },
  errorText: {
    color: '#FF9A9D',
    fontSize: FontSize.sm,
    lineHeight: 20,
  },
  button: {
    marginTop: Spacing.xl,
    backgroundColor: Colors.accent,
    borderRadius: Radius.md,
    paddingVertical: Spacing.md + 2,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
  },
  buttonDim: {
    opacity: 0.7,
  },
  hint: {
    marginTop: Spacing.xl,
    color: Colors.textMuted,
    fontSize: FontSize.xs,
    lineHeight: 18,
    textAlign: 'center',
  },
});
