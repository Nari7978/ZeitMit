// Pick (or take) a photo, shrink it on the phone, and upload it to the API (stored on the free plan).
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { api, API_URL } from '../api';

/** 'face': the ID check's selfie of just the face (kept as the verified photo once approved). 'arrival': an "I'm here" selfie. */
export type PhotoKind = 'avatar' | 'companion' | 'gallery' | 'id' | 'face' | 'arrival';

const SIZE: Record<PhotoKind, number> = { avatar: 400, companion: 900, gallery: 900, id: 1200, face: 900, arrival: 800 };

/** Absolute URL for a `/photos/…` path from the API. */
export const photoUri = (url?: string | null) => (url ? (url.startsWith('http') ? url : API_URL + url) : null);

/**
 * Lets the user choose a photo (or take one with the camera) and uploads it.
 * Returns the uploaded photo, or null if they cancelled. Throws on permission or upload errors.
 */
export async function pickAndUpload(kind: PhotoKind, source: 'library' | 'camera' = 'library') {
  const perm = source === 'camera' ? await ImagePicker.requestCameraPermissionsAsync() : await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted && Platform.OS !== 'web') throw new Error(source === 'camera' ? 'Allow camera access in your phone settings to take a photo.' : 'Allow photo access in your phone settings to choose a picture.');
  // The ID check's photos are sent as taken (no cropping); its selfie opens the front camera.
  const raw = kind === 'id' || kind === 'face';
  const opts: ImagePicker.ImagePickerOptions = {
    mediaTypes: ['images'], allowsEditing: !raw, aspect: kind === 'avatar' ? [1, 1] : [4, 5], quality: 1,
    ...(kind === 'face' ? { cameraType: ImagePicker.CameraType.front } : {}),
  };
  const res = source === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (res.canceled || !res.assets?.[0]) return null;
  const a = res.assets[0];
  const wide = (a.width ?? 0) >= (a.height ?? 0);
  const small = await manipulateAsync(a.uri, [{ resize: wide ? { width: SIZE[kind] } : { height: SIZE[kind] } }], { compress: 0.72, format: SaveFormat.JPEG, base64: true });
  if (!small.base64) throw new Error('Couldn’t read that photo. Try another one.');
  // `review`: a new photo of an approved listing, waiting for ZeitMit to approve it.
  return api<{ id: string; url: string; review?: boolean }>('POST', '/photos', { kind, data: small.base64, mime: 'image/jpeg' });
}

/**
 * The selfie for "I'm here" at a meet-up: the front camera only (never the library), shrunk to about 60 KB.
 * Never throws: `cancelled` when they closed the camera, `error` when it couldn't open (no camera or no permission).
 */
export async function takeSelfie(): Promise<{ data: string } | { cancelled: true } | { error: 'no-camera' }> {
  try {
    const perm = await ImagePicker.requestCameraPermissionsAsync();
    if (!perm.granted && Platform.OS !== 'web') return { error: 'no-camera' };
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], cameraType: ImagePicker.CameraType.front, allowsEditing: false, quality: 0.8 });
    if (res.canceled || !res.assets?.[0]) return { cancelled: true };
    const a = res.assets[0];
    const wide = (a.width ?? 0) >= (a.height ?? 0);
    const small = await manipulateAsync(a.uri, [{ resize: wide ? { width: SIZE.arrival } : { height: SIZE.arrival } }], { compress: 0.6, format: SaveFormat.JPEG, base64: true });
    return small.base64 ? { data: small.base64 } : { error: 'no-camera' };
  } catch {
    return { error: 'no-camera' };
  }
}
