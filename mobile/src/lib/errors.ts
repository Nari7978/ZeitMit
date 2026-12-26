// App error reports: when a screen crashes or JavaScript throws an error nobody catches, a short technical report
// (the error, the screen, the app version and phone type; no messages, photos or personal data) goes to ZeitMit's own
// server, where the team sees it in the admin panel. No third-party crash service.
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { API_URL, tokenStore } from '../api';

let sent = 0;
const MAX_PER_SESSION = 10;
let lastScreen = '';

/** The screen the person is on, sent with a report (set by the root layout as they move around). */
export const setErrorScreen = (path: string) => { lastScreen = path; };

export function reportError(error: unknown, extra: { fatal?: boolean; where?: string } = {}) {
  if (sent >= MAX_PER_SESSION) return;
  sent++;
  const e = error instanceof Error ? error : new Error(String(error));
  const token = tokenStore.get();
  const body = {
    message: `${e.name}: ${e.message}`.slice(0, 500),
    stack: (e.stack ?? '').split('\n').slice(0, 12).join('\n').slice(0, 2000),
    screen: (extra.where ?? lastScreen).slice(0, 120),
    fatal: !!extra.fatal,
    appVersion: Constants.expoConfig?.version ?? '',
    platform: `${Platform.OS} ${String(Platform.Version)}`,
  };
  // Fire and forget: reporting must never cause another error.
  fetch(`${API_URL}/client-errors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  }).catch(() => {});
}

/** Reports errors nobody caught before React Native shows its crash screen (or closes the app). */
export function installErrorReporting() {
  const g = globalThis as unknown as { ErrorUtils?: { getGlobalHandler: () => (e: unknown, fatal?: boolean) => void; setGlobalHandler: (h: (e: unknown, fatal?: boolean) => void) => void } };
  const eu = g.ErrorUtils;
  if (!eu || (eu as { __zeitmit?: boolean }).__zeitmit) return;
  (eu as { __zeitmit?: boolean }).__zeitmit = true;
  const previous = eu.getGlobalHandler();
  eu.setGlobalHandler((err, fatal) => {
    reportError(err, { fatal });
    previous(err, fatal);
  });
}
