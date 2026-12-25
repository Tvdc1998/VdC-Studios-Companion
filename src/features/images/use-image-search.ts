import { useCallback, useEffect, useRef, useState } from 'react';

import { errorMessage } from '@/api/jellyfin';
import { searchAppleAlbums, searchTmdb, type AppleAlbum, type TmdbTitle } from '@/api/image-search';
import { deleteStored, readStored, writeStored } from '@/utils/storage';

const TMDB_KEY_STORAGE = 'jellyfin-companion.tmdbApiKey';

export type SearchStatus = 'idle' | 'loading' | 'error' | 'done';

export interface SearchResultState<T> {
  results: T[];
  status: SearchStatus;
  error: string | null;
}

/** Apple Music album search. Searches once when `active` becomes true. */
export function useAppleSearch(initialTerm: string, active: boolean) {
  const [term, setTerm] = useState(initialTerm);
  const [state, setState] = useState<SearchResultState<AppleAlbum>>({
    results: [],
    status: 'idle',
    error: null,
  });
  const searchedRef = useRef(false);

  // Put the item name in the box until the user starts a search.
  useEffect(() => {
    if (!searchedRef.current && initialTerm) setTerm(initialTerm);
  }, [initialTerm]);

  const search = useCallback(async (value: string) => {
    const trimmed = value.trim();
    if (!trimmed) {
      setState({ results: [], status: 'error', error: 'Enter an artist or album name.' });
      return;
    }
    searchedRef.current = true;
    setState({ results: [], status: 'loading', error: null });
    try {
      const results = await searchAppleAlbums(trimmed);
      setState({ results, status: 'done', error: null });
    } catch (error) {
      setState({ results: [], status: 'error', error: errorMessage(error) });
    }
  }, []);

  useEffect(() => {
    if (active && !searchedRef.current && initialTerm.trim()) {
      searchedRef.current = true;
      void search(initialTerm);
    }
  }, [active, initialTerm, search]);

  return { term, setTerm, ...state, search };
}

/** TMDB film/series search. Searches once when active and a key is present. */
export function useTmdbSearch(initialTerm: string, apiKey: string | null, active: boolean) {
  const [term, setTerm] = useState(initialTerm);
  const [state, setState] = useState<SearchResultState<TmdbTitle>>({
    results: [],
    status: 'idle',
    error: null,
  });
  const searchedRef = useRef(false);
  const apiKeyRef = useRef(apiKey);
  apiKeyRef.current = apiKey;

  useEffect(() => {
    if (!searchedRef.current && initialTerm) setTerm(initialTerm);
  }, [initialTerm]);

  // `keyOverride` lets the screen search right after a new key was saved,
  // before the state with the new key is rendered.
  const search = useCallback(async (value: string, keyOverride?: string) => {
    const trimmed = value.trim();
    if (!trimmed) {
      setState({ results: [], status: 'error', error: 'Enter a film or series title.' });
      return;
    }
    const key = (keyOverride ?? apiKeyRef.current ?? '').trim();
    if (!key) {
      setState({ results: [], status: 'error', error: 'Add your TMDB API key first.' });
      return;
    }
    searchedRef.current = true;
    setState({ results: [], status: 'loading', error: null });
    try {
      const results = await searchTmdb(trimmed, key);
      setState({ results, status: 'done', error: null });
    } catch (error) {
      setState({ results: [], status: 'error', error: errorMessage(error) });
    }
  }, []);

  useEffect(() => {
    if (active && apiKey && !searchedRef.current && initialTerm.trim()) {
      searchedRef.current = true;
      void search(initialTerm);
    }
  }, [active, apiKey, initialTerm, search]);

  return { term, setTerm, ...state, search };
}

/** TMDB API key, saved on this phone only. */
export function useTmdbKey() {
  const [key, setKey] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const stored = await readStored(TMDB_KEY_STORAGE);
        if (active) setKey(stored && stored.trim() ? stored.trim() : null);
      } catch {
        // Key cannot be read. Ask for it again.
      } finally {
        if (active) setLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const save = useCallback(async (value: string) => {
    const clean = value.trim();
    if (!clean) return;
    await writeStored(TMDB_KEY_STORAGE, clean);
    setKey(clean);
  }, []);

  const clear = useCallback(async () => {
    await deleteStored(TMDB_KEY_STORAGE);
    setKey(null);
  }, []);

  return { key, loaded, save, clear };
}
