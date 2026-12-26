// Navigation helpers mirroring the prototype's overlay transitions.
import { router, type Href } from 'expo-router';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { CALL_OPENS_EARLY_S, whenShort, type BTab, type Kind } from './data';
import { useStore, type Filters } from './store';

/**
 * Opens a screen, once: a second tap within 0.6 s (a double tap, or two taps while the first screen is still sliding
 * in) is ignored, so the same screen doesn't open twice.
 */
let lastPush = 0;
export function pushOnce(href: Href) {
  const t = Date.now();
  if (t - lastPush < 600) return;
  lastPush = t;
  router.push(href);
}

/** Back to the previous screen, or to the start when there's none (a screen opened straight from a link). */
export function goBack() {
  if (router.canGoBack()) router.back();
  else router.replace('/');
}

export function openProfile(id: string) {
  useStore.getState().closeSheet();
  pushOnce({ pathname: '/profile/[id]', params: { id } });
}

/** Companion side: the profile of someone who booked you. */
export function openCustomer(id: string) {
  useStore.getState().closeSheet();
  pushOnce({ pathname: '/customer/[id]', params: { id } });
}

/** Picks a new time for a booking (either side; the other side accepts or declines). */
export function openReschedule(bookingId: string) {
  useStore.getState().closeSheet();
  pushOnce({ pathname: '/reschedule/[id]', params: { id: bookingId } });
}

/** Opens the booking flow (optionally on a day, YYYY-MM-DD), or the one-time ID check first if the customer isn't verified yet. */
/** The step-by-step booking; `kind` limits it to video dates or in-person activities (e.g. from that kind's day strip). */
export function openBooking(cid: string, date?: string, kind?: Kind) {
  if (useStore.getState().user?.idStatus !== 'approved') return openVerify(cid);
  pushOnce({ pathname: '/book/[cid]', params: { cid, ...(date ? { date } : {}), ...(kind ? { kind } : {}) } });
}

/** Books a companion's next free time of one kind on one page: what you'd like to do, how long, pay. */
export function openQuickBook(cid: string, kind: Kind = 'meet') {
  if (useStore.getState().user?.idStatus !== 'approved') return openVerify(cid);
  pushOnce({ pathname: '/book/[cid]', params: { cid, quick: '1', kind } });
}

/** A video date now with a companion who is free now: pick how long and pay (they have 2 minutes to accept). */
export function openInstant(cid: string, max: number) {
  if (useStore.getState().user?.idStatus !== 'approved') return openVerify(cid);
  useStore.getState().openSheet('instant', { instantAsk: { cid, max, minutes: 30, agree: false, busy: false } });
}

export function openVerify(next?: string) {
  useStore.getState().closeSheet();
  pushOnce({ pathname: '/verify', params: next ? { next } : {} });
}

/** "Book again": profile with the booking flow on top. */
export function bookAgain(cid: string) {
  openProfile(cid);
  lastPush = 0; // the booking opens on top of the profile on purpose
  openBooking(cid);
}

export function openChat(key: string) {
  const s = useStore.getState();
  s.markConvoRead(key);
  s.closeSheet();
  pushOnce({ pathname: '/chat/[id]', params: { id: key } });
}

/** Chat is unlocked by a paid booking that is still pending or confirmed (or recently completed). */
export function canMessage(cid: string, s = useStore.getState()) {
  return s.convos.some((c) => c.cid === cid && c.canSend) || s.bookings.some((b) => b.cid === cid && (b.status === 'pending' || b.status === 'confirmed'));
}

/** Message a companion you've booked; otherwise explain that chat opens after booking. */
export async function messageCompanion(cid: string, name?: string) {
  const s = useStore.getState();
  if (!canMessage(cid)) {
    s.showToast(name ? `You can message ${name} once you’ve booked. Add a note to your request instead.` : 'Chat opens once you’ve booked. Add a note to your request instead.');
    return;
  }
  const id = await s.openConversation(cid);
  if (id) openChat(id);
}

/** Jump to Search with filters applied (Discover shortcuts). */
export function searchWith(patch: Partial<Filters>) {
  useStore.getState().setF(patch);
  router.navigate('/search');
}

/** Close any overlays and land on the Bookings tab. */
export function toBookings(btab: BTab) {
  useStore.setState({ btab, sheet: null });
  router.dismissTo('/bookings');
}

/** Which mode the app was in last (companions open the app where they left it). */
const MODE_KEY = 'zeitmit.mode';
const saveMode = (mode: 'customer' | 'companion') => {
  if (Platform.OS === 'web') { try { globalThis.localStorage?.setItem(MODE_KEY, mode); } catch { /* storage off */ } return; }
  void SecureStore.setItemAsync(MODE_KEY, mode).catch(() => {});
};

export function toCompanionMode() {
  useStore.setState({ sheet: null });
  saveMode('companion');
  router.dismissTo('/companion');
}

/** On start: back to companion mode if that's where the app was last, while `stillHome()` (nothing else opened). */
export async function restoreMode(stillHome: () => boolean) {
  let mode: string | null = null;
  try {
    mode = Platform.OS === 'web' ? globalThis.localStorage?.getItem(MODE_KEY) ?? null : await SecureStore.getItemAsync(MODE_KEY);
  } catch {
    return;
  }
  if (mode === 'companion' && stillHome()) router.replace('/companion');
}

/** Opens a booking's own chat thread (each booking has one). */
export async function openBookingChat(bookingId: string) {
  const s = useStore.getState();
  const known = [...s.convos, ...s.compConvos].find((c) => c.bookingId === bookingId);
  if (known) return openChat(known.id);
  const id = await s.openBookingThread(bookingId);
  if (id) openChat(id);
}

/** Opens a video date's call, or says when it opens (10 minutes before the start). */
export function joinVideoDate(bookingId: string, startsAt: number) {
  const opens = startsAt - CALL_OPENS_EARLY_S;
  if (Date.now() / 1000 < opens) {
    useStore.getState().showToast(`Your video date opens ${whenShort(opens)}, 10 minutes before the start.`);
    return;
  }
  useStore.setState({ sheet: null });
  router.push(`/call/${bookingId}`);
}

/**
 * Opens the screen a notification points to: "chat:<id>", "tab:<bookings tab>", "comp:<tab>", "support:<id>",
 * "checkin", "verify", "home", "become", "payouts". Loads what it needs first if the app just started.
 */
export async function followGo(go: string) {
  if (!go) return;
  const s = useStore.getState();
  if (go.startsWith('chat:')) {
    const id = go.slice(5);
    const side = () => {
      const st = useStore.getState();
      return st.compConvos.some((c) => c.id === id) ? 'comp' : st.convos.some((c) => c.id === id) ? 'customer' : null;
    };
    if (!side()) await s.refresh();
    // Companion chats sit under companion mode, so Back leads to the companion inbox.
    router.dismissTo(side() === 'comp' ? '/companion/inbox' : '/messages');
    openChat(id);
  } else if (go.startsWith('tab:')) {
    toBookings(go.slice(4) as BTab);
  } else if (go === 'checkin') {
    if (!s.checkin) await s.loadCheckin();
    if (useStore.getState().checkin) useStore.getState().openSheet('sos');
    else s.showToast('That check-in has already ended.');
  } else if (go.startsWith('feedback:')) {
    // “How did it go?” after a meet-up: the booking may not be loaded yet when the notification opened the app.
    const id = go.slice(9);
    const known = () => { const st = useStore.getState(); return st.bookings.some((b) => b.id === id) || st.comp.done.some((b) => b.id === id); };
    if (!known()) await s.refresh();
    useStore.getState().openFeedback(id);
  } else if (go.startsWith('support:')) {
    // A request to the ZeitMit team (Help & support): the team replied, or it was received or closed.
    useStore.setState({ sheet: null });
    router.push({ pathname: '/support/[id]', params: { id: go.slice(8) } });
  } else if (go.startsWith('call:')) {
    // Someone is waiting in a video date: straight into the call (it checks the time itself).
    useStore.setState({ sheet: null });
    router.push(`/call/${go.slice(5)}`);
  } else if (go === 'verify') {
    openVerify();
  } else if (go === 'home') {
    useStore.setState({ sheet: null });
    router.dismissTo('/');
  } else if (go === 'payouts') {
    useStore.setState({ sheet: null });
    router.push('/payouts');
  } else if (go === 'become') {
    useStore.setState({ sheet: null });
    router.push('/become');
  } else if (go.startsWith('comp:')) {
    const tab = go.slice(5);
    useStore.setState({ sheet: null });
    router.dismissTo(tab === 'overview' ? '/companion' : (`/companion/${tab}` as '/companion'));
  }
}

export function toCustomerMode() {
  useStore.setState({ sheet: null });
  saveMode('customer');
  router.dismissTo('/account');
}
