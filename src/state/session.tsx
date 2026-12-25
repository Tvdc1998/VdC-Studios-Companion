import * as Crypto from 'expo-crypto';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';

import { ApiError, authenticate, getPublicInfo, normalizeServerUrl } from '@/api/jellyfin';
import { deleteStored, readStored, writeStored } from '@/utils/storage';

export interface Session {
  serverUrl: string;
  serverName: string;
  serverVersion: string;
  accessToken: string;
  userId: string;
  userName: string;
  isAdmin: boolean;
  deviceId: string;
}

interface SessionContextValue {
  session: Session | null;
  isLoading: boolean;
  signIn: (serverUrl: string, userName: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const SESSION_KEY = 'jellyfin-companion.session';
const DEVICE_KEY = 'jellyfin-companion.deviceId';
const PASSWORD_KEY = 'jellyfin-companion.jellyfinPassword';

/** The Jellyfin password from the last sign-in. Seerr uses it to sign in too. */
export async function readJellyfinPassword(): Promise<string | null> {
  try {
    const value = await readStored(PASSWORD_KEY);
    return value !== null && value !== '' ? value : null;
  } catch {
    return null;
  }
}

export async function writeJellyfinPassword(password: string): Promise<void> {
  await writeStored(PASSWORD_KEY, password);
}

async function getDeviceId(): Promise<string> {
  const existing = await readStored(DEVICE_KEY);
  if (existing) return existing;
  const id = Crypto.randomUUID();
  await writeStored(DEVICE_KEY, id);
  return id;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const raw = await readStored(SESSION_KEY);
        if (raw && active) setSession(JSON.parse(raw) as Session);
      } catch {
        // Unreadable session. Keep the user signed out.
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const signIn = useCallback(async (serverUrl: string, userName: string, password: string) => {
    const base = normalizeServerUrl(serverUrl);
    if (!base) throw new ApiError('http', 'Enter the server address.');
    if (!userName.trim()) throw new ApiError('http', 'Enter the user name.');

    const deviceId = await getDeviceId();
    const info = await getPublicInfo(base, deviceId);

    let auth;
    try {
      auth = await authenticate(base, userName.trim(), password, deviceId);
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        throw new ApiError('auth', 'Wrong user name or password.', 401);
      }
      throw error;
    }

    const next: Session = {
      serverUrl: base,
      serverName: info.ServerName || 'Jellyfin',
      serverVersion: info.Version || '',
      accessToken: auth.AccessToken,
      userId: auth.User.Id,
      userName: auth.User.Name,
      isAdmin: auth.User.Policy?.IsAdministrator === true,
      deviceId,
    };
    await writeStored(SESSION_KEY, JSON.stringify(next));
    // Keep the password in the safe phone storage so Seerr can use the same login.
    await writeStored(PASSWORD_KEY, password);
    setSession(next);
  }, []);

  const signOut = useCallback(async () => {
    await deleteStored(SESSION_KEY);
    await deleteStored(PASSWORD_KEY);
    setSession(null);
  }, []);

  const value = useMemo<SessionContextValue>(
    () => ({ session, isLoading, signIn, signOut }),
    [session, isLoading, signIn, signOut],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const value = useContext(SessionContext);
  if (!value) throw new Error('useSession must be used inside SessionProvider');
  return value;
}
