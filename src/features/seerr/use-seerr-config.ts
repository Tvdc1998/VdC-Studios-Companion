import { useCallback, useEffect, useState } from 'react';

import { readJellyfinPassword, writeJellyfinPassword } from '@/state/session';
import { deleteStored, readStored, writeStored } from '@/utils/storage';

const URL_KEY = 'jellyfin-companion.seerrUrl';
/** Old versions saved a Seerr API key. New versions use the Jellyfin login. */
const OLD_API_KEY_KEY = 'jellyfin-companion.seerrApiKey';

/**
 * Seerr connection settings: the Seerr address and the Jellyfin password
 * that Seerr uses to sign in. Both are saved on this phone only.
 */
export function useSeerrConfig(defaultUrl: string) {
  const [storedUrl, setStoredUrl] = useState<string | null>(null);
  const [password, setPassword] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [url, savedPassword] = await Promise.all([
          readStored(URL_KEY),
          readJellyfinPassword(),
        ]);
        // The old API key is not used any more. Remove it.
        void deleteStored(OLD_API_KEY_KEY).catch(() => undefined);
        if (!active) return;
        setStoredUrl(url && url.trim() ? url.trim() : null);
        setPassword(savedPassword);
      } catch {
        // Settings cannot be read. Ask for them again.
      } finally {
        if (active) setLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const save = useCallback(async (url: string, jellyfinPassword: string) => {
    await writeStored(URL_KEY, url);
    await writeJellyfinPassword(jellyfinPassword);
    setStoredUrl(url);
    setPassword(jellyfinPassword);
  }, []);

  return { loaded, baseUrl: storedUrl ?? defaultUrl, password, save };
}
