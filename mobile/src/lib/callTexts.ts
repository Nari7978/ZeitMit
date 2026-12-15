// The texts the native Android side shows by itself (incoming video dates, the ongoing call), in the language
// the app shows. Kept apart from the store so both can use it.
import { nativeCalls } from '../../modules/zeitmit-calls';
import { getLang, t } from '../i18n';

/** English templates; `{…}` is filled in on the phone. */
const TEXTS: Record<string, string> = {
  instantTitle: 'Video date request from {who}',
  instantBody: '{length} · You earn {earn} · Answer within 2 minutes',
  ringJoinTitle: '{who} is waiting in your video date',
  ringPingTitle: '{who} is pinging you',
  ringBody: 'Join your video date now',
  testTitle: 'Test call from ZeitMit', testBody: 'This is how video date requests ring.',
  // The phone's own incoming video date screen (1.3.16+), like InstantRequest and IncomingRing
  screenInstant: 'New video date request', screenAnswerIn: 'Answer within 2 minutes', screenVerified: 'ID verified',
  screenLength: 'Video date · {length}', screenStarts: 'Starts as soon as you accept', screenEarn: 'You earn',
  screenHeld: 'Already paid and held by ZeitMit', screenRings: 'Rings with sound and vibration until you answer',
  screenRing: 'Video date', screenWaiting: 'is waiting in your video date', screenPinging: 'is pinging you from your video date',
  screenConnecting: 'Connecting…', screenEnded: 'This request has ended.', screenLeft: '{n} seconds left',
  accept: 'Accept', decline: 'Decline', join: 'Join now', notNow: 'Not now',
  channelIncoming: 'Incoming video dates', channelOngoing: 'Video date in progress',
  ongoingTitle: 'Video date with {who}', ongoingBody: 'Tap to go back to the call', hangUp: 'Hang up',
  min: '{n} min', hour: '1 hour', hours: '{n} hours', halfHours: '{n}½ hours', hm: '{h} h {m} min',
};

/** Sends the notification texts in the language the app shows now (and the language, for amounts: "25 €"). */
export function syncCallTexts() {
  if (!nativeCalls.available) return;
  nativeCalls.setTexts({ ...Object.fromEntries(Object.entries(TEXTS).map(([k, v]) => [k, t(v)])), lang: getLang() });
}

