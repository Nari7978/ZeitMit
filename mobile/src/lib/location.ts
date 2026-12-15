// Foreground location: for safety check-ins (only when the user turned sharing on) and for "I'm here" at a meet-up.
import * as Location from 'expo-location';

export async function askLocation() {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    return status === 'granted';
  } catch {
    return false;
  }
}

/** Current position, or null if unavailable / not allowed. Never throws. */
export async function currentLocation(): Promise<{ lat: number; lng: number } | null> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const p = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
    return { lat: p.coords.latitude, lng: p.coords.longitude };
  } catch {
    return null;
  }
}

/**
 * Where the phone is when they say "I'm here": asks once, waits a few seconds at most (indoors GPS can take long),
 * and gives up quietly. Null when not allowed or unknown. Never throws.
 */
export async function quickLocation(): Promise<{ lat: number; lng: number; accuracy?: number } | null> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const last = await Location.getLastKnownPositionAsync({ maxAge: 5 * 60_000, requiredAccuracy: 200 }).catch(() => null);
    const p = last ?? (await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
      new Promise<null>((r) => setTimeout(() => r(null), 6000)),
    ]));
    return p ? { lat: p.coords.latitude, lng: p.coords.longitude, ...(p.coords.accuracy != null ? { accuracy: p.coords.accuracy } : {}) } : null;
  } catch {
    return null;
  }
}
