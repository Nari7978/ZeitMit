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

// ---------- SOS: nothing may wait for GPS ----------

type Point = { lat: number; lng: number };

/** The last position the phone already knows (from the last 10 minutes): no prompt, no waiting. For the SOS itself. */
export async function lastLocation(): Promise<Point | null> {
  try {
    const { status } = await Location.getForegroundPermissionsAsync();
    if (status !== 'granted') return null;
    const p = await Location.getLastKnownPositionAsync({ maxAge: 10 * 60_000 });
    return p ? { lat: p.coords.latitude, lng: p.coords.longitude } : null;
  } catch {
    return null;
  }
}

/**
 * A fresh position, waiting `ms` at most (indoors GPS can take long). Asks for permission when it can (after the SOS
 * went out, so the alert never waits for the question). Null when not allowed or not found. Never throws.
 */
export async function freshLocation(ms = 8000): Promise<Point | null> {
  try {
    const now = await Location.getForegroundPermissionsAsync();
    let status = now.status;
    if (status !== 'granted' && now.canAskAgain) status = (await Location.requestForegroundPermissionsAsync()).status;
    if (status !== 'granted') return null;
    const p = await Promise.race([
      Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High }),
      new Promise<null>((r) => setTimeout(() => r(null), ms)),
    ]);
    return p ? { lat: p.coords.latitude, lng: p.coords.longitude } : null;
  } catch {
    return null;
  }
}

/** The street address of a position (the phone's own lookup), to read out when calling 112. Null if unknown. */
export async function placeName(p: Point): Promise<string | null> {
  try {
    const [a] = await Promise.race([
      Location.reverseGeocodeAsync({ latitude: p.lat, longitude: p.lng }),
      new Promise<never[]>((r) => setTimeout(() => r([]), 6000)),
    ]);
    if (!a) return null;
    const street = [a.street, a.streetNumber].filter(Boolean).join(' ') || a.name || '';
    const town = [a.postalCode, a.city ?? a.district].filter(Boolean).join(' ');
    return [street, town].filter(Boolean).join(', ') || null;
  } catch {
    return null;
  }
}
