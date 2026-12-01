import type { StateStorage } from 'zustand/middleware';

const memoryStore = new Map<string, string>();

const memoryStorage: StateStorage = {
  getItem: async (name) => memoryStore.get(name) ?? null,
  setItem: async (name, value) => {
    memoryStore.set(name, value);
  },
  removeItem: async (name) => {
    memoryStore.delete(name);
  },
};

let cachedStorage: StateStorage | null = null;

export function getAppStorage(): StateStorage {
  if (cachedStorage) return cachedStorage;
  const isNodeTest =
    typeof process !== 'undefined' &&
    Boolean(process.versions?.node) &&
    typeof window === 'undefined';
  if (isNodeTest) {
    cachedStorage = memoryStorage;
    return cachedStorage;
  }

  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const asyncStorage = require('@react-native-async-storage/async-storage').default as StateStorage;
    if (asyncStorage && typeof asyncStorage.getItem === 'function') {
      cachedStorage = asyncStorage;
      return cachedStorage;
    }
  } catch {
    // Fallback to in-memory storage if native AsyncStorage is unavailable
  }
  cachedStorage = memoryStorage;
  return cachedStorage;
}
