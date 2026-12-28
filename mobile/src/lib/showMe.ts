// The gender filter in Discover ("Show me") stays on this phone. Whom someone wants to meet can say something sensitive
// about them (Art. 9 GDPR), so it never goes to the server; only the price limit does.
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export type ShowMe = 'any' | 'w' | 'm' | 'nb';
const KEY = 'zeitmit.showMe';
const VALID: readonly string[] = ['any', 'w', 'm', 'nb'];
let current: ShowMe = 'any';

export const showMeStore = {
  get: () => current,
  async load(): Promise<ShowMe> {
    try {
      const v = Platform.OS === 'web' ? globalThis.localStorage?.getItem(KEY) : await SecureStore.getItemAsync(KEY);
      current = v && VALID.includes(v) ? (v as ShowMe) : 'any';
    } catch {
      current = 'any';
    }
    return current;
  },
  /** 'any' removes it, which is also what logging out does. */
  async save(v: ShowMe) {
    current = v;
    try {
      if (Platform.OS === 'web') {
        if (v === 'any') globalThis.localStorage?.removeItem(KEY);
        else globalThis.localStorage?.setItem(KEY, v);
      } else if (v === 'any') await SecureStore.deleteItemAsync(KEY);
      else await SecureStore.setItemAsync(KEY, v);
    } catch {
      // Not saved: the filter works until the app closes, which is harmless.
    }
  },
};
