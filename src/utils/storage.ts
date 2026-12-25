import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

// SecureStore is not available in the web preview. Use localStorage there.
interface WebStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function webStorage(): WebStorage | undefined {
  return (globalThis as { localStorage?: WebStorage }).localStorage;
}

export async function readStored(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    try {
      return webStorage()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key);
}

export async function writeStored(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      webStorage()?.setItem(key, value);
    } catch {
      // Storage is full or blocked.
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

export async function deleteStored(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    try {
      webStorage()?.removeItem(key);
    } catch {
      // Nothing to remove.
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}
