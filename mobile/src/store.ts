// App state backed by the ZeitMit API. Navigation (which screen is open) lives in Expo Router;
// everything else lives here. Actions show a toast and return false when a request fails.
import { create, type StateCreator } from 'zustand';
import { api, ApiError, setSuspendedHandler, setUnauthorizedHandler, tokenStore } from './api';
import { pickAndUpload, takeSelfie } from './lib/photos';
import { welcomeStore } from './lib/welcome';
import { showMeStore } from './lib/showMe';
import { askLocation, currentLocation, freshLocation, lastLocation, placeName, quickLocation } from './lib/location';
import { runCheckout } from './lib/checkout';
import { resolveLang, setLang } from './i18n';
import { syncCallTexts } from './lib/callTexts';
import { supportChanged } from './lib/support';
import { nativeCalls } from '../modules/zeitmit-calls';
import { TZ } from './lib/tz';
import type { Range, WeekRange } from './lib/dates';
import { localWeekday, eur, firstOpen, freeOf, isVideo, type ActId, type BookingStatus, type BTab, type Companion, type Gender, type Kind, type SORT, type Tone } from './data';

/** Same rule as the API: customers cancel for free until this many hours before the start. */
export const FREE_CANCEL_HOURS = 24;
/**
 * Companions can enter the customer's meet code from this many hours before the start (same rule as the API). Both
 * sides can say "I'm here" from then on too.
 */
export const CODE_OPENS_HOURS = 2;
/** When each side said "I'm here" at an in-person meet-up (null: not yet). */
export type Arrived = { me: number | null; other: number | null };

export type Filters = {
  type: 'all' | 'date';
  acts: ActId[];
  when: 'any' | 'today' | 'tomorrow' | 'weekend';
  /** Only companions free now for a video date (it starts as soon as they accept). */
  now?: boolean;
  max: number;
  langs: string[];
  rating: number;
  pref: 'any' | 'w' | 'm' | 'nb';
  lgbtq: boolean;
};
export const EMPTY_FILTERS: Filters = { type: 'all', acts: [], when: 'any', max: 60, langs: [], rating: 0, pref: 'any', lgbtq: false };

export type Pay = 'held' | 'released' | 'refunded';
/** A suggested new time for a booking, waiting for the other side's answer (`end`: its end, same length). */
export type Resched = { at: number; by: 'customer' | 'companion'; day: string; time: string; end: string; full: string };
/** When a booking is: start and end (unix), length, and as shown (`day`, `time`, `end`, in this phone's zone). */
type When = { kind: Kind; startsAt: number; endsAt: number; minutes: number; day: string; time: string; end: string; full: string; dur: number };
export type Booking = When & {
  id: string; cid: string; companionName: string; hue: number; photoUrl?: string | null; creditUsed?: number; act: ActId;
  place: string; note?: string; status: BookingStatus; pay: Pay; total: number; otp?: string; reviewed: boolean;
  /**
   * ZeitMit's fee (kept once the companion accepts), what went back to you (`total` stays the price), and a video
   * date's paid minutes when the companion wasn't there for all of it.
   */
  fee?: number; refunded?: number; minutesPaid?: number;
  /** You already told the safety team how this meet-up went. */
  feedback?: boolean;
  cancelledBy?: 'customer' | 'companion' | 'support' | 'system';
  resched?: Resched | null; reschedLeft?: number;
  /**
   * A request: until when the companion can accept it (within 24 hours of the request and at least 3 hours before
   * the start), after which it expires and is refunded. A confirmed booking: until when cancelling is free.
   */
  expiresAt?: number; freeUntil?: number;
  /** A video date now (Free now): 2 minutes for the companion to answer, and it starts when they accept. */
  instant?: boolean;
  /** In person, once accepted: "I'm here" times (the app shows the meet code once you've said it), and whether you reported someone else came. */
  arrived?: Arrived; reported?: boolean;
};
export type Convo = {
  id: string; cid: string; customerId: string; name: string; hue: number; photoUrl?: string | null; bookingId: string | null; act: ActId | null; startsAt: number | null;
  status: BookingStatus | 'none'; last: { me: boolean; t: string } | null; lastAt: number; unread: number;
  /** Chats are open only with a paid booking (and for 7 days after the meeting). */
  canSend: boolean;
};
export type Notif = { id: string; icon: string; tone: Tone; title: string; body: string; go: string; read: number; created_at: number };
export type CompBooking = When & {
  id: string; who: string; customerId: string; avatarUrl?: string | null; act: ActId;
  place: string; note: string; status: BookingStatus; pay: Pay; payout: number; feedback?: boolean;
  /** A video date: the minutes you were paid for, when you weren't in the call for all of it. */
  minutesPaid?: number;
  customer?: { bio: string; verified: boolean; since: number | null };
  resched?: Resched | null; reschedLeft?: number;
  /** A request: accept it by then (within 24 hours, at least 3 hours before the start), or it expires and is refunded. */
  expiresAt?: number;
  /** A video date now (you're free now): 2 minutes to answer, and it starts as soon as you accept. */
  instant?: boolean;
  /** A request: how many other requests want time that overlaps it (accepting one of them ends the others). */
  overlaps?: number;
  /** Cancelled bookings: who cancelled, and the note shown for it. */
  cancelledBy?: 'customer' | 'companion' | 'support' | 'system'; cancelNote?: string;
  /** The customer's face, checked against their ID by ZeitMit (requests and coming meet-ups; null for older checks). */
  verifiedPhotoUrl?: string | null;
  /** In person, once accepted: "I'm here" times (you enter the code once you've said it), and whether you reported someone else came. */
  arrived?: Arrived; reported?: boolean;
};
/** A companion's own hours for one date (they replace that weekday's weekly hours); no ranges = a day off. */
export type HoursDay = { date: string; ranges: Range[] };
/** Time a companion blocked (a break, time off): closed whatever the hours say, until removed. */
export type Block = { id: string; startsAt: number; endsAt: number; note: string };
/** One calendar for both kinds of date, in the companion's time zone. */
/**
 * A companion's calendar: their zone, weekly hours, dates with their own hours, blocked time, and how far ahead they
 * can be booked per kind (minutes; `noticeOptions` are the choices).
 */
export type Hours = {
  tz: string; week: WeekRange[]; days: HoursDay[]; blocks: Block[];
  notice: Record<Kind, number>; noticeOptions: Record<Kind, number[]>;
};
/** As on the server (backend/src/lib/hours.ts), for servers from before companions chose their notice. */
const NOTICE_FALLBACK = { notice: { video: 20, meet: 90 }, noticeOptions: { video: [20, 60, 240], meet: [90, 240, 1440] } };
export type SheetKind =
  | 'filter' | 'sort' | 'city' | 'chatmenu' | 'report' | 'review' | 'edit' | 'saved' | 'gift'
  | 'safety' | 'sos' | 'checkinShare' | 'trusted' | 'cancel' | 'otp' | 'otpin' | 'delete' | 'redeem' | 'feedback' | 'hours' | 'block' | 'bookKind' | 'instant';

/** Private answers after a meet-up: only the safety team sees them. `about` is the other person's user id. */
export type Feedback = {
  bid: string | null; name: string; about: string | null; side: 'customer' | 'companion';
  safe: 'yes' | 'unsure' | 'no' | null; stars: number; tags: string[]; note: string; busy: boolean; sent: { concern: boolean } | null;
};
const EMPTY_FEEDBACK: Feedback = { bid: null, name: '', about: null, side: 'customer', safe: null, stars: 0, tags: [], note: '', busy: false, sent: null };
export type SortKey = keyof typeof SORT;
export type Prefs = {
  pushMessages: boolean; pushBookings: boolean; emailUpdates: boolean; marketing: boolean;
  showOnline: boolean; readReceipts: boolean; discoveryPref: 'any' | 'w' | 'm' | 'nb'; discoveryMaxRate: number;
};
export type Lang = 'auto' | 'en' | 'de';
export type User = {
  id: string; email: string; name: string; first: string; bio: string; ageConfirmed: boolean; createdAt: number;
  avatarUrl: string | null; credit: number; prefs: Prefs; language: Lang;
  /** ID check needed before the first booking. */
  idStatus: IdStatus; idNote: string | null;
  /** Optional details companions see when you book them. */
  gender: Gender | null; age: number | null; languages: string[]; interests: string[];
  /** The ID check's selfie, which companions you book see (checks from app 1.3.15 on). */
  verifiedPhotoUrl: string | null;
};
/** A running safety check-in (same shape as the API's). */
export type Checkin = {
  id: string; status: 'active' | 'alerted' | 'sos'; every: number; nextDue: number | null; share: boolean;
  contactName: string; contactPhone: string; contactEmail?: string; shareUrl: string | null; otherName: string; place: string; startsAt: number; endsAt: number;
};
/** The trusted contact saved for next time (and for an SOS when no check-in runs). */
export type Trusted = { name: string; phone: string; email: string };
/**
 * The SOS screen: counting down (`idle`, 5 seconds to cancel a mistaken tap), sending, sent (what reached whom), or
 * failed (nothing reached ZeitMit: call 112). `place`: the street address, to read out to 112.
 */
export type SosState = {
  phase: 'idle' | 'sending' | 'sent' | 'failed'; bookingId: string | null; id?: string; at?: number;
  contactName?: string; contactMail?: 'sent' | 'failed' | 'none'; loc?: { lat: number; lng: number } | null; place?: string | null;
};
type SosResult = { ok: true; id: string; at: number; again: boolean; contactName: string; contactMail: 'sent' | 'failed' | 'none'; checkin: Checkin | null };
export const SOS_IDLE: SosState = { phase: 'idle', bookingId: null };
/**
 * The in-person meet-up on now (from 30 minutes before the start until an hour after the end), as customer or
 * companion: SOS and a check-in are one tap away then, whether a check-in runs or not. The meet code doesn't end it.
 */
export function meetNow(s: { bookings: Booking[]; comp: { upcoming: CompBooking[]; done: CompBooking[] } }, at = Date.now() / 1000): { id: string; name: string } | null {
  const on = (b: { status: BookingStatus; act: ActId; startsAt: number; endsAt: number }) =>
    (b.status === 'confirmed' || b.status === 'completed') && !isVideo(b.act) && at >= b.startsAt - 30 * 60 && at <= b.endsAt + 60 * 60;
  const mine = s.bookings.find(on);
  if (mine) return { id: mine.id, name: mine.companionName };
  const theirs = [...s.comp.upcoming, ...s.comp.done].find(on);
  return theirs ? { id: theirs.id, name: theirs.who } : null;
}
export type IdStatus = 'none' | 'pending' | 'approved' | 'rejected';
export type CompanionStatus = 'none' | 'pending' | 'approved' | 'rejected';

/** A request: start (unix) and length in minutes. */
/** `instant`: a video date now with a companion who is free now (no start: it starts when they accept). */
export type NewBooking = { cid: string; act: ActId; startsAt: number; minutes: number; place: string; note: string; boundariesAgreed: boolean; instant?: boolean };
/** Free now for video dates, as a companion sees it: on until (null: off), switched off after missed requests at, the choices (hours). */
export type FreeNowState = { until: number | null; paused: number | null; hours: number[] };
export type CompanionApplication = {
  name: string; showAge: boolean; about: string; interests: string[]; acts: ActId[]; ok: string[]; okVideo?: string[]; langs: string[];
  rate: number; days: string[]; wins: string[]; adult: boolean; rules: boolean; idPhotoId?: string; photoId?: string; tagline?: string;
  levels?: Record<string, string>; area?: string; age: number; gender: 'w' | 'm' | 'nb'; pronouns?: string; galleryIds: string[];
};

/** Photos a companion shows besides the profile photo: the application needs the minimum. */
export const GALLERY_MIN = 3;
export const GALLERY_MAX = 6;

type State = {
  session: 'loading' | 'out' | 'in';
  /** The server says this account is suspended: the app shows why (and how to get help) instead of failing everywhere. */
  suspended: boolean;
  /** A screen someone tried to open while logged out (a link or a notification): opened once they're logged in. */
  afterLogin: string | null;
  /** This phone has seen the welcome screens (they show once, before the first login). */
  welcomed: boolean;
  user: User | null;
  companionStatus: CompanionStatus;
  companions: Companion[];
  byId: Record<string, Companion>;
  loading: boolean;
  saved: string[]; bump: string | null; city: string;
  query: string; f: Filters; sort: SortKey;
  btab: BTab;
  bookings: Booking[];
  convos: Convo[];
  compConvos: Convo[];
  notifs: Notif[];
  toast: string | null;
  /** `gallery`: how many photos the listing has besides the profile photo (null until loaded). */
  /** `history`: past meet-ups and bookings that didn't happen, newest first; `hours`: the calendar (null until loaded). */
  comp: {
    requests: CompBooking[]; upcoming: CompBooking[]; done: CompBooking[]; history: CompBooking[];
    /** Cents. `nextAvailableAt`: when the oldest pending amount can be withdrawn (missing from older servers). */
    earnings: { held: number; released: number; releasedCount: number; available: number; pending: number; requested: number; paidOut: number; nextAvailableAt?: number | null };
    rate: number; acts: ActId[]; gallery: number | null; hours: Hours | null; freeNow: FreeNowState | null;
    /** The companion's own rating as customers see it (null: no reviews yet). */
    rating: number | null; reviews: number;
  };
  edit: ProfileEdit | null;
  review: { bid: string | null; stars: number; text: string };
  feedback: Feedback;
  reportReason: string | null;
  /** User the report / block sheet refers to. */
  reportTarget: string | null;
  /** Conversation the chat menu refers to. */
  sheetChat: string | null;
  sheet: SheetKind | null;
  otpFor: string | null;
  /** "Book now" on a profile: in person or video date? For which companion, with when each kind is next free (unix). */
  bookAsk: { cid: string; free: Record<Kind, number | null> } | null;
  /** "Video date now" with a companion who is free now: who, and the length picked (minutes). */
  instantAsk: { cid: string; max: number; minutes: number | null; agree: boolean; busy: boolean } | null;
  /** Draft for the cancel sheet: which booking, from whose side, and the reason picked. */
  cancel: { bid: string | null; side: 'customer' | 'companion'; reason: string | null; busy: boolean };
  /** The hours sheet: one weekday's weekly hours (`day`, 0 = Mon) or one date's (`date`), a day off or these ranges. */
  hoursEdit: { day: number | null; date: string | null; off: boolean; ranges: Range[]; busy: boolean };
  /** The blocked-time sheet: a new block (`id` null) or one to change, from `date` `from` until `until` `to`, in the companion's zone. */
  blockEdit: { id: string | null; date: string | null; from: string; until: string | null; to: string; note: string; busy: boolean };
  otpIn: { uid: string | null; val: string; err: boolean; done: boolean; busy: boolean };
  gift: { amt: number; to: string; msg: string; done: boolean; code?: string };
  checkin: Checkin | null;
  /** A booking waiting for its card payment (Stripe Checkout). Its time is held for others meanwhile. */
  pendingCheckout: { key: string; id: string; url: string; cid: string } | null;
  /** Draft for the check-in sheet. `name` is the other person (companion or customer). */
  safety: { bid: string | null; name?: string; share: boolean; every: number; contactName: string; contactPhone: string; contactEmail: string };
  trusted: Trusted | null;
  sosState: SosState;
  /** "I'm here" said on this phone (booking id → time), so the code shows even before the server answers or offline. */
  arrivedHere: Record<string, number>;
  /**
   * "I'm here" in progress for `bid`. `retry`: the camera didn't open or was closed, so "Continue without a photo"
   * shows; `why` says which (sent with it, for the team).
   */
  arrival: { bid: string | null; busy: boolean; retry: boolean; why?: 'no-camera' | 'declined' };
  /** A "not the same person" report being sent (booking id). */
  reporting: string | null;
};

type Actions = {
  set: (patch: Partial<State>) => void;
  showToast: (msg: string) => void;
  boot: () => Promise<void>;
  /** Done with the welcome screens: on to login, and they don't show again. */
  finishWelcome: () => void;
  requestCode: (email: string) => Promise<{ ok: boolean; devCode?: string }>;
  verifyCode: (email: string, code: string) => Promise<{ ok: boolean; isNew?: boolean }>;
  finishSignup: (name: string) => Promise<boolean>;
  logout: () => Promise<void>;
  /** Reloads everything (`skipMe`: the profile was just loaded). */
  refresh: (opts?: { skipMe?: boolean }) => Promise<void>;
  /** Live "something changed for you" from the API (`go` as in notifications): reloads what it touches. */
  onLive: (go: string) => void;
  loadCompanionSide: () => Promise<void>;
  toggleSave: (id: string) => void;
  setF: (patch: Partial<Filters>) => void;
  clearAll: () => void;
  openSheet: (sheet: SheetKind, patch?: Partial<State>) => void;
  /** Opens the private “How did it go?” sheet for a meet-up of yours (either side). */
  openFeedback: (bookingId: string) => void;
  submitFeedback: () => Promise<void>;
  /** Saves one weekday's weekly hours; false if it didn't work. */
  saveWeekDay: (day: number, ranges: Range[]) => Promise<boolean>;
  /** Saves a date's own hours (`ranges` empty = a day off); false if it didn't work. */
  saveDay: (date: string, ranges: Range[]) => Promise<boolean>;
  /** Back to the weekly hours on this date. */
  removeDay: (date: string) => Promise<boolean>;
  /** Blocks time (`id`: changes that block). */
  saveBlock: (b: { id: string | null; startsAt: number; endsAt: number; note: string }) => Promise<boolean>;
  removeBlock: (id: string) => Promise<boolean>;
  /** The time zone a companion's hours are in. */
  setCompanionTz: (tz: string) => Promise<boolean>;
  /** How far ahead customers can book this kind of date with you (minutes, one of the options). */
  setNotice: (kind: Kind, minutes: number) => Promise<boolean>;
  /** Free now for video dates: on for 1, 2 or 3 hours, or off (null). */
  setFreeNow: (hours: number | null) => Promise<boolean>;
  /** Your open app checks in while Free now is on (it only counts while it does). */
  freeNowSeen: () => Promise<void>;
  closeSheet: () => void;
  addBooking: (b: NewBooking) => Promise<Booking | null>;
  /** Frees the time held by an unpaid checkout, e.g. after the customer cancelled or closed it. */
  releaseCheckout: () => Promise<void>;
  /** Answers a suggested new time (accept / decline), or withdraws your own. */
  answerReschedule: (bookingId: string, answer: 'accept' | 'decline' | 'withdraw') => Promise<boolean>;
  cancelBooking: (id: string, reason?: string | null) => Promise<boolean>;
  companionCancel: (id: string, reason?: string | null) => Promise<boolean>;
  openConversation: (cid: string) => Promise<string | null>;
  openBookingThread: (bookingId: string) => Promise<string | null>;
  markConvoRead: (id: string) => void;
  readNotif: (id: string) => void;
  markAllRead: () => void;
  submitReview: () => Promise<void>;
  /** Accepts a request; true when it's confirmed. */
  acceptRequest: (id: string) => Promise<boolean>;
  declineRequest: (id: string) => Promise<void>;
  verifyOtp: () => Promise<void>;
  /** "I'm here" at an in-person meet-up: a selfie (or `skip` it), the location if allowed. Never blocks the meet code. */
  arrive: (side: 'customer' | 'companion', bid: string, skip?: 'no-camera' | 'declined') => Promise<void>;
  /** "This isn't the person from the profile / booking": tells the ZeitMit team. */
  reportNotSame: (side: 'customer' | 'companion', bid: string) => Promise<boolean>;
  submitCompanion: (a: CompanionApplication) => Promise<boolean>;
  submitVerification: (idPhotoId: string, selfiePhotoId: string) => Promise<boolean>;
  setListing: (patch: { rate?: number; acts?: ActId[] }) => void;
  startCheckin: () => Promise<void>;
  checkinOk: () => Promise<void>;
  loadCheckin: () => Promise<void>;
  endCheckin: () => Promise<void>;
  /** Opens the SOS screen (its 5-second countdown starts), for the meet-up `bookingId` when there's no check-in. */
  openSos: (bookingId?: string | null) => void;
  /** Sends the SOS now: to ZeitMit at once (a known location if there is one), then a fresh location and the address. */
  sosNow: () => Promise<void>;
  /** "I'm safe now" after an SOS. */
  sosSafe: () => Promise<void>;
  loadTrusted: () => Promise<void>;
  saveTrusted: (k: Trusted) => Promise<boolean>;
  removeTrusted: () => Promise<void>;
  sendLocation: () => Promise<void>;
  sendGift: () => Promise<void>;
  saveEdit: () => Promise<void>;
  deleteAccount: () => Promise<void>;
  report: () => Promise<void>;
  block: (targetId: string) => Promise<boolean>;
  uploadAvatar: (source: 'library' | 'camera') => Promise<void>;
  savePrefs: (patch: Partial<Prefs>) => void;
  setLanguage: (lang: Lang) => void;
  redeemGift: (code: string) => Promise<boolean>;
  setPushToken: (token: string | null) => void;
};

export const priceOf = (b: Pick<Booking, 'total'>) => b.total / 100;

const EMPTY_COMP: State['comp'] = { requests: [], upcoming: [], done: [], history: [], earnings: { held: 0, released: 0, releasedCount: 0, available: 0, pending: 0, requested: 0, paidOut: 0 }, rate: 25, acts: [], gallery: null, hours: null, freeNow: null, rating: null, reviews: 0 };

let toastTimer: ReturnType<typeof setTimeout> | undefined;
let bumpTimer: ReturnType<typeof setTimeout> | undefined;
let listingTimer: ReturnType<typeof setTimeout> | undefined;

const msg = (e: unknown) => (e instanceof ApiError || e instanceof Error ? e.message : 'Something went wrong. Please try again.');

/** Whether you've said "I'm here" for this booking (the server knows, or this phone does). */
export const hasArrived = (b: { id: string; arrived?: Arrived }, local: Record<string, number>) => !!(b.arrived?.me || local[b.id]);
/** "I'm here" that couldn't be sent (no connection at the meet-up): tried again every half minute for a while. */
let arrivalRetry: { send: () => Promise<unknown>; left: number } | null = null;
let arrivalTimer: ReturnType<typeof setTimeout> | undefined;
const retryArrival = () => {
  clearTimeout(arrivalTimer);
  arrivalTimer = setTimeout(async () => {
    const r = arrivalRetry;
    if (!r) return;
    try {
      await r.send();
      arrivalRetry = null;
    } catch (e) {
      // Only a missing connection is worth trying again; anything the server refused stays as it is.
      if (e instanceof ApiError && e.status === 0 && --r.left > 0) retryArrival();
      else arrivalRetry = null;
    }
  }, 30_000);
};

// Live updates come in bursts (a booking notifies several things at once): reload once for the lot.
let liveTimer: ReturnType<typeof setTimeout> | undefined;
let liveFull = false;
let refreshedAt = 0;
/** How long ago everything was last reloaded from the API (the app polls only as a fallback to live updates). */
export const msSinceRefresh = () => Date.now() - refreshedAt;

/** The current value when fresh data from the API is the same, so screens showing it don't redraw. */
const keep = <T,>(cur: T, fresh: T): T => (cur === fresh || JSON.stringify(cur) === JSON.stringify(fresh) ? cur : fresh);
/** `keep` for each property: the parts that didn't change (and the whole object, if nothing did) stay the same. */
const keepEach = <T extends object>(cur: T, fresh: T): T => {
  const c = cur as Record<string, unknown>; const f = fresh as Record<string, unknown>; const out: Record<string, unknown> = {};
  let changed = Object.keys(c).length !== Object.keys(f).length;
  for (const k of Object.keys(f)) { out[k] = keep(c[k], f[k]); if (out[k] !== c[k]) changed = true; }
  return changed ? (out as T) : cur;
};

/**
 * Drops updates that change nothing (every value is already the same). Zustand tells every screen about any update,
 * and those that read several values redraw even when nothing they show changed (e.g. closing a sheet that was closed).
 */
const skipNoop = <T extends object>(creator: StateCreator<T>): StateCreator<T> => (set, get, api) => {
  const guarded = ((partial: unknown, replace?: boolean) => {
    const cur = get() as Record<string, unknown>;
    const next = (typeof partial === 'function' ? (partial as (s: T) => unknown)(cur as T) : partial) as Record<string, unknown> | null;
    if (!replace && next && Object.keys(next).every((k) => Object.is(next[k], cur[k]))) return;
    (set as (p: unknown, r?: boolean) => void)(next, replace);
  }) as typeof set;
  api.setState = guarded;
  return creator(guarded, get, api);
};

type MeResponse = {
  id: string; email: string; name: string; bio: string; age_confirmed: number; created_at: number; companionStatus: CompanionStatus; saved: string[]; avatarUrl: string | null;
  credit: number; prefs: Prefs; language: Lang; idStatus: IdStatus; idNote: string | null; gender: Gender | null; age: number | null; languages: string[]; interests: string[];
  verifiedPhotoUrl?: string | null;
  /** The language the app last reported showing (emails use it when the setting follows the phone). */
  uiLang?: 'en' | 'de' | null;
  /** The time zone the app last reported (notifications and emails show times in it). */
  timezone?: string | null;
};
/** Draft for the "Personal details" sheet. */
export type ProfileEdit = { name: string; bio: string; gender: Gender | null; age: string; languages: string[]; interests: string[] };

export const useStore = create<State & Actions>()(skipNoop((set, get) => {
  /** Runs a request, toasting the error on failure. */
  async function attempt<T>(fn: () => Promise<T>): Promise<T | undefined> {
    try {
      return await fn();
    } catch (e) {
      get().showToast(msg(e));
      return undefined;
    }
  }

  const applyMe = (me: MeResponse) => {
    const shown = resolveLang(me.language);
    setLang(shown);
    syncCallTexts();
    if (me.uiLang !== shown) api('PATCH', '/me', { uiLanguage: shown }).catch(() => {});
    // Times in notifications and emails follow this phone's time zone.
    if (me.timezone !== TZ) api('PATCH', '/me', { timezone: TZ }).catch(() => {});
    // The gender filter comes from this phone, never the server (lib/showMe).
    const prefs: Prefs = { ...me.prefs, discoveryPref: showMeStore.get() };
    // Discovery preferences pre-fill the search filters (until the user changes them).
    const f = get().f;
    if (f === EMPTY_FILTERS && me.prefs && (prefs.discoveryPref !== 'any' || prefs.discoveryMaxRate < 60)) {
      set({ f: { ...EMPTY_FILTERS, pref: prefs.discoveryPref, max: prefs.discoveryMaxRate } });
    }
    set((s) => ({
      user: keep(s.user, {
        id: me.id, email: me.email, name: me.name, first: (me.name || me.email.split('@')[0]).split(' ')[0], bio: me.bio, ageConfirmed: !!me.age_confirmed,
        createdAt: me.created_at, avatarUrl: me.avatarUrl, credit: me.credit, prefs, language: me.language, idStatus: me.idStatus ?? 'none', idNote: me.idNote ?? null,
        gender: me.gender ?? null, age: me.age ?? null, languages: me.languages ?? [], interests: me.interests ?? [],
        verifiedPhotoUrl: me.verifiedPhotoUrl ?? null,
      }),
      companionStatus: me.companionStatus,
      saved: keep(s.saved, me.saved),
    }));
  };

  return {
    session: 'loading', suspended: false, afterLogin: null, welcomed: false, user: null, companionStatus: 'none',
    companions: [], byId: {}, loading: true,
    saved: [], bump: null, city: 'Berlin',
    query: '', f: EMPTY_FILTERS, sort: 'recommended',
    btab: 'upcoming',
    bookings: [], convos: [], compConvos: [], notifs: [],
    toast: null,
    comp: EMPTY_COMP,
    edit: null,
    review: { bid: null, stars: 5, text: '' },
    feedback: EMPTY_FEEDBACK,
    reportReason: null, reportTarget: null, sheetChat: null,
    sheet: null,
    bookAsk: null,
    instantAsk: null,
    cancel: { bid: null, side: 'customer', reason: null, busy: false },
    hoursEdit: { day: null, date: null, off: false, ranges: [], busy: false },
    blockEdit: { id: null, date: null, from: '12:00', until: null, to: '13:00', note: '', busy: false },
    otpFor: null, otpIn: { uid: null, val: '', err: false, done: false, busy: false },
    arrivedHere: {}, arrival: { bid: null, busy: false, retry: false }, reporting: null,
    gift: { amt: 100, to: '', msg: '', done: false },
    checkin: null,
    pendingCheckout: null,
    safety: { bid: null, share: true, every: 30, contactName: '', contactPhone: '', contactEmail: '' },
    trusted: null,
    sosState: SOS_IDLE,

    set: (patch) => set(patch),
    showToast: (m) => {
      clearTimeout(toastTimer);
      set({ toast: m });
      toastTimer = setTimeout(() => set({ toast: null }), 2600);
    },

    // ---------- session ----------
    boot: async () => {
      setUnauthorizedHandler(() => { void get().logout(); });
      setSuspendedHandler(() => set({ suspended: true, sheet: null }));
      const [t, welcomed] = await Promise.all([tokenStore.load(), welcomeStore.load(), showMeStore.load()]);
      set({ welcomed });
      if (!t) return set({ session: 'out' });
      // A slow connection shouldn't keep the start screen up: after 6 s the app opens and fills in when the profile arrives.
      const slow = setTimeout(() => { if (get().session === 'loading') set({ session: 'in' }); }, 6000);
      try {
        applyMe(await api<MeResponse>('GET', '/me'));
        set({ session: 'in' });
        await get().refresh({ skipMe: true });
      } catch (e) {
        // Offline: keep the session and let the screens retry; expired: log out; suspended: the app says why.
        if (e instanceof ApiError && e.status === 401) await get().logout();
        else set({ session: 'in', ...(e instanceof ApiError && e.code === 'suspended' ? { suspended: true } : {}) });
      } finally {
        clearTimeout(slow);
      }
    },
    finishWelcome: () => {
      set({ welcomed: true });
      void welcomeStore.save();
    },
    requestCode: async (email) => {
      const r = await attempt(() => api<{ sent: boolean; devCode?: string }>('POST', '/auth/request-code', { email }));
      return r ? { ok: true, devCode: r.devCode } : { ok: false };
    },
    verifyCode: async (email, code) => {
      const r = await attempt(() => api<{ token: string; isNew: boolean }>('POST', '/auth/verify', { email, code }));
      if (!r) return { ok: false };
      await tokenStore.save(r.token);
      const me = await attempt(() => api<MeResponse>('GET', '/me'));
      if (!me) return { ok: false };
      applyMe(me);
      const needsProfile = !me.name || !me.age_confirmed;
      if (!needsProfile) {
        set({ session: 'in' });
        void get().refresh();
      }
      return { ok: true, isNew: needsProfile };
    },
    finishSignup: async (name) => {
      const ok = await attempt(() => api('PATCH', '/me', { name: name.trim(), ageConfirmed: true }));
      if (!ok) return false;
      applyMe(await api<MeResponse>('GET', '/me'));
      set({ session: 'in' });
      void get().refresh();
      return true;
    },
    logout: async () => {
      // Stop pushes to this phone before forgetting the session.
      if (tokenStore.get()) await api('PATCH', '/me', { pushToken: null }).catch(() => {});
      nativeCalls.stopFreeNow();
      await tokenStore.save(null);
      // The next person on this phone starts with a clean search.
      void showMeStore.save('any');
      arrivalRetry = null;
      set({ session: 'out', suspended: false, user: null, f: EMPTY_FILTERS, query: '', bookings: [], convos: [], compConvos: [], notifs: [], saved: [], comp: EMPTY_COMP, companionStatus: 'none', checkin: null, trusted: null, sosState: SOS_IDLE, sheet: null, arrivedHere: {}, arrival: { bid: null, busy: false, retry: false } });
    },

    refresh: async (opts) => {
      refreshedAt = Date.now();
      // Everything at once: the companion side too when we already know they have one.
      const side = get().companionStatus !== 'none' ? get().loadCompanionSide() : null;
      void get().loadCheckin();
      void get().loadTrusted();
      const [list, me, bookings, convos, notifs] = await Promise.allSettled([
        api<Companion[]>('GET', '/companions'),
        opts?.skipMe ? Promise.resolve(null) : api<MeResponse>('GET', '/me'),
        api<Booking[]>('GET', '/bookings'),
        api<Convo[]>('GET', '/conversations'),
        api<Notif[]>('GET', '/me/notifications'),
      ]);
      if (list.status === 'fulfilled') {
        const companions = keep(get().companions, list.value);
        set({ companions, byId: companions === get().companions ? get().byId : Object.fromEntries(companions.map((c) => [c.id, c])), loading: false });
      } else if (get().loading) get().showToast(msg(list.reason));
      if (me.status === 'fulfilled' && me.value) applyMe(me.value);
      set((s) => ({
        bookings: bookings.status === 'fulfilled' ? keep(s.bookings, bookings.value) : s.bookings,
        convos: convos.status === 'fulfilled' ? keep(s.convos, convos.value) : s.convos,
        notifs: notifs.status === 'fulfilled' ? keep(s.notifs, notifs.value) : s.notifs,
      }));
      await side;
      // Just became a companion (e.g. applied on another phone): load that side now.
      if (!side && get().companionStatus !== 'none') await get().loadCompanionSide();
    },
    onLive: (go) => {
      // A new message only touches the inboxes (and a reply from the team its request); everything else may change
      // bookings, earnings or the profile.
      if (go.startsWith('support:')) supportChanged(go.slice(8));
      else if (!go.startsWith('chat:')) liveFull = true;
      clearTimeout(liveTimer);
      liveTimer = setTimeout(() => {
        const full = liveFull;
        liveFull = false;
        if (get().session !== 'in') return;
        if (full) return void get().refresh();
        void Promise.allSettled([
          api<Convo[]>('GET', '/conversations').then((convos) => set((s) => ({ convos: keep(s.convos, convos) }))),
          api<Notif[]>('GET', '/me/notifications').then((notifs) => set((s) => ({ notifs: keep(s.notifs, notifs) }))),
          get().companionStatus !== 'none' ? api<Convo[]>('GET', '/conversations?side=companion').then((compConvos) => set((s) => ({ compConvos: keep(s.compConvos, compConvos) }))) : null,
        ]);
      }, 400);
    },
    loadCompanionSide: async () => {
      const [bk, profile, convos] = await Promise.allSettled([
        api<Pick<State['comp'], 'requests' | 'upcoming' | 'done' | 'history' | 'earnings'>>('GET', '/companion/bookings'),
        api<Companion & {
          timezone?: string; week?: WeekRange[]; days?: HoursDay[]; blocks?: Block[]; notice?: Hours['notice']; noticeOptions?: Hours['noticeOptions']; freeNow?: FreeNowState;
          review?: { gallery?: { ids: string[] } };
        }>('GET', '/companion'),
        api<Convo[]>('GET', '/conversations?side=companion'),
      ]);
      set((s) => ({
        comp: keepEach(s.comp, {
          ...s.comp,
          ...(bk.status === 'fulfilled' ? bk.value : {}),
          ...(profile.status === 'fulfilled' && profile.value.rate ? {
            // Photos waiting for review count too (the nudge to add photos is about what they've done).
            rate: profile.value.rate, acts: profile.value.acts, gallery: profile.value.review?.gallery?.ids.length ?? profile.value.gallery?.length ?? 0,
            hours: {
              tz: profile.value.timezone ?? 'Europe/Berlin', week: profile.value.week ?? [], days: profile.value.days ?? [], blocks: profile.value.blocks ?? [],
              notice: profile.value.notice ?? NOTICE_FALLBACK.notice, noticeOptions: profile.value.noticeOptions ?? NOTICE_FALLBACK.noticeOptions,
            },
            freeNow: profile.value.freeNow ?? null,
            rating: profile.value.rating ?? null, reviews: profile.value.reviews ?? 0,
          } : {}),
        }),
        compConvos: convos.status === 'fulfilled' ? keep(s.compConvos, convos.value) : s.compConvos,
      }));
    },

    // ---------- browse ----------
    toggleSave: (id) => {
      const was = get().saved.includes(id);
      set((s) => ({ saved: was ? s.saved.filter((x) => x !== id) : [...s.saved, id], bump: id }));
      clearTimeout(bumpTimer);
      bumpTimer = setTimeout(() => set({ bump: null }), 240);
      api(was ? 'DELETE' : 'PUT', `/me/saved/${id}`).catch((e) => {
        set((s) => ({ saved: was ? [...s.saved, id] : s.saved.filter((x) => x !== id) }));
        get().showToast(msg(e));
      });
    },
    setF: (patch) => set((s) => ({ f: { ...s.f, ...patch } })),
    clearAll: () => set({ f: EMPTY_FILTERS, query: '' }),
    openSheet: (sheet, patch) => set({ ...patch, sheet }),
    closeSheet: () => set({ sheet: null }),

    // ---------- bookings ----------
    addBooking: async (b) => {
      // Retrying after an unfinished payment reuses the same checkout (it stays open for ~30 min).
      const key = `${b.cid}|${b.act}|${b.instant ? 'now' : b.startsAt}|${b.minutes}`;
      let pending = get().pendingCheckout;
      if (!pending || pending.key !== key) {
        const bk = await attempt(() => api<Booking & { checkoutUrl?: string }>('POST', '/bookings', {
          companionId: b.cid, act: b.act, ...(b.instant ? { instant: true } : { startsAt: b.startsAt }), minutes: b.minutes, place: b.place, note: b.note, boundariesAgreed: b.boundariesAgreed,
        }));
        if (!bk) return null;
        if (!bk.checkoutUrl) {
          set((s) => ({ bookings: [bk, ...s.bookings] }));
          void get().refresh();
          return bk;
        }
        pending = { key, id: bk.id, url: bk.checkoutUrl, cid: b.cid };
        set({ pendingCheckout: pending });
      }
      const outcome = await runCheckout(pending.url);
      const paidNow = async () => {
        const r = await api<{ paid: boolean; booking?: Booking }>('POST', `/bookings/${pending!.id}/confirm-payment`);
        if (!r.paid || !r.booking) return null;
        set((s) => ({ pendingCheckout: null, bookings: [r.booking!, ...s.bookings.filter((x) => x.id !== r.booking!.id)] }));
        void get().refresh();
        return r.booking;
      };
      try {
        const bk = await paidNow();
        if (bk) return bk;
      } catch (e) {
        if (!(e instanceof ApiError && e.status === 402)) {
          get().showToast(msg(e));
          return null;
        }
      }
      if (outcome === 'success') {
        // Stripe says it went through but hasn't confirmed it yet: the request follows once it has.
        get().showToast('We’re still confirming your payment. Check Bookings in a moment.');
        return null;
      }
      // Cancelled or closed without paying: close that checkout so it can't be paid later.
      await get().releaseCheckout();
      if (!get().pendingCheckout && get().bookings.some((x) => x.id === pending!.id)) return get().bookings.find((x) => x.id === pending!.id)!;
      get().showToast('Payment cancelled. Your request wasn’t sent.');
      return null;
    },
    releaseCheckout: async () => {
      const p = get().pendingCheckout;
      if (!p) return;
      try {
        const r = await api<{ released: boolean; paid: boolean }>('POST', `/bookings/${p.id}/release`);
        if (r.paid) {
          // Paid after all (just before closing): it's a real request now.
          const c = await api<{ paid: boolean; booking?: Booking }>('POST', `/bookings/${p.id}/confirm-payment`).catch(() => null);
          if (c?.booking) set((s) => ({ bookings: [c.booking!, ...s.bookings.filter((x) => x.id !== c.booking!.id)] }));
          void get().refresh();
        }
        set({ pendingCheckout: null });
      } catch {
        // Couldn't reach the API: the hold stays (tapping Pay again continues it) and expires on its own.
      }
    },
    answerReschedule: async (bookingId, answer) => {
      const r = await attempt(() => (answer === 'accept'
        ? api<{ full?: string; confirmed?: boolean }>('POST', `/bookings/${bookingId}/reschedule/accept`)
        : api<{ full?: string; confirmed?: boolean }>('DELETE', `/bookings/${bookingId}/reschedule`)));
      if (!r) return false;
      get().showToast(answer === 'accept'
        ? `Moved to ${r.full}.${r.confirmed ? ' Your booking is confirmed.' : ''}`
        : answer === 'withdraw' ? 'Suggestion withdrawn. The booking keeps its time.' : 'Declined. The booking keeps its time.');
      await get().refresh();
      return true;
    },
    cancelBooking: async (id, reason) => {
      set((s) => ({ cancel: { ...s.cancel, busy: true } }));
      const r = await attempt(() => api<{ refunded: number; late: boolean; feeKept?: number }>('POST', `/bookings/${id}/cancel`, { reason: reason ?? undefined }));
      set((s) => ({ cancel: { ...s.cancel, busy: false } }));
      if (!r) return false;
      set({ sheet: null });
      get().showToast(r.late ? `Booking cancelled. No refund, as it was less than ${FREE_CANCEL_HOURS} hours before.`
        : r.feeKept ? `Cancelled. ${eur(r.refunded / 100)} refunded. The ${eur(r.feeKept / 100)} service fee isn’t refundable.`
          : `Cancelled. ${eur(r.refunded / 100)} refunded in full.`);
      await get().refresh();
      return true;
    },
    companionCancel: async (id, reason) => {
      const b = [...get().comp.requests, ...get().comp.upcoming].find((x) => x.id === id);
      set((s) => ({ cancel: { ...s.cancel, busy: true } }));
      const r = await attempt(() => api<{ refunded: number }>('POST', `/companion/bookings/${id}/cancel`, { reason: reason ?? undefined }));
      set((s) => ({ cancel: { ...s.cancel, busy: false } }));
      if (!r) return false;
      set({ sheet: null });
      get().showToast(`Booking cancelled. ${b?.who ?? 'Your customer'} gets ${eur(r.refunded / 100)} back.`);
      await get().loadCompanionSide();
      return true;
    },
    openFeedback: (bid) => {
      const s = get();
      const mine = s.bookings.find((b) => b.id === bid);
      const theirs = s.comp.done.find((b) => b.id === bid);
      if (!mine && !theirs) return get().showToast('That meet-up isn’t in your bookings any more.');
      if ((mine ?? theirs)!.feedback) return get().showToast('You already told us how this one went. Thank you!');
      set({
        sheet: 'feedback',
        feedback: mine
          ? { ...EMPTY_FEEDBACK, bid, name: mine.companionName, about: mine.cid, side: 'customer' }
          : { ...EMPTY_FEEDBACK, bid, name: theirs!.who.split(' ')[0], about: theirs!.customerId, side: 'companion' },
      });
    },
    submitFeedback: async () => {
      const f = get().feedback;
      if (!f.bid || !f.safe || !f.stars || f.busy) return;
      set({ feedback: { ...f, busy: true } });
      const r = await attempt(() => api<{ concern: boolean }>('POST', `/bookings/${f.bid}/feedback`, { safe: f.safe, stars: f.stars, tags: f.tags, note: f.note }));
      if (!r) return set((s) => ({ feedback: { ...s.feedback, busy: false } }));
      const mark = <T extends { id: string; feedback?: boolean }>(list: T[]) => list.map((b) => (b.id === f.bid ? { ...b, feedback: true } : b));
      const markComp = (c: State['comp']) => ({ ...c, done: mark(c.done), history: mark(c.history) });
      set((s) => ({ feedback: { ...s.feedback, busy: false, sent: { concern: r.concern } }, bookings: mark(s.bookings), comp: markComp(s.comp) }));
    },
    submitReview: async () => {
      const { review } = get();
      const ok = await attempt(() => api('POST', `/bookings/${review.bid}/review`, { stars: review.stars, text: review.text }));
      if (!ok) return;
      set((s) => ({ sheet: null, bookings: s.bookings.map((b) => (b.id === review.bid ? { ...b, reviewed: true } : b)) }));
      get().showToast('Thanks! Your review is live.');
    },

    // ---------- chat ----------
    openConversation: async (cid) => {
      const existing = get().convos.find((c) => c.cid === cid && c.canSend);
      if (existing) return existing.id;
      const r = await attempt(() => api<{ id: string }>('POST', '/conversations', { companionId: cid }));
      if (!r) return null;
      void api<Convo[]>('GET', '/conversations').then((convos) => set({ convos })).catch(() => {});
      return r.id;
    },
    openBookingThread: async (bookingId) => {
      const r = await attempt(() => api<{ id: string }>('POST', '/conversations', { bookingId }));
      if (!r) return null;
      // Load the inbox so the chat screen finds the new thread (customer or companion side).
      await Promise.allSettled([
        api<Convo[]>('GET', '/conversations').then((convos) => set({ convos })),
        get().companionStatus !== 'none' ? api<Convo[]>('GET', '/conversations?side=companion').then((compConvos) => set({ compConvos })) : Promise.resolve(),
      ]);
      return r.id;
    },
    markConvoRead: (id) =>
      set((s) => ({
        convos: s.convos.map((c) => (c.id === id ? { ...c, unread: 0 } : c)),
        compConvos: s.compConvos.map((c) => (c.id === id ? { ...c, unread: 0 } : c)),
      })),

    // ---------- notifications ----------
    readNotif: (id) => {
      set((s) => ({ notifs: s.notifs.map((x) => (x.id === id ? { ...x, read: 1 } : x)) }));
      api('POST', '/me/notifications/read', { ids: [id] }).catch(() => {});
    },
    markAllRead: () => {
      set((s) => ({ notifs: s.notifs.map((n) => ({ ...n, read: 1 })) }));
      api('POST', '/me/notifications/read', {}).catch(() => {});
    },

    // ---------- companion side ----------
    acceptRequest: async (id) => {
      const r = get().comp.requests.find((x) => x.id === id);
      const ok = await attempt(() => api('POST', `/companion/bookings/${id}/accept`));
      // Not accepted (too late, or that time was just taken): it's ended now, so the lists change either way.
      if (!ok) {
        await get().loadCompanionSide();
        return false;
      }
      const others = r?.overlaps ?? 0;
      if (r?.instant) get().showToast('Accepted. The video date starts now.');
      else get().showToast(`Accepted. ${r?.who ?? 'The customer'} has been notified.${others ? ` ${others === 1 ? 'The other request' : `The ${others} other requests`} for that time ended and ${others === 1 ? 'was' : 'were'} refunded.` : ''}`);
      await get().loadCompanionSide();
      return true;
    },
    declineRequest: async (id) => {
      const r = get().comp.requests.find((x) => x.id === id);
      const ok = await attempt(() => api('POST', `/companion/bookings/${id}/decline`));
      if (!ok) return;
      get().showToast('Declined. ' + (r?.who ?? 'The customer') + ' won’t be charged.');
      await get().loadCompanionSide();
    },
    verifyOtp: async () => {
      const { otpIn } = get();
      if (!otpIn.uid || otpIn.val.length < 4 || otpIn.busy) return;
      set({ otpIn: { ...otpIn, busy: true } });
      try {
        await api('POST', `/companion/bookings/${otpIn.uid}/verify-code`, { code: otpIn.val });
        set((s) => ({ otpIn: { ...s.otpIn, done: true, busy: false } }));
        await get().loadCompanionSide();
      } catch (e) {
        const wrong = e instanceof ApiError && e.status === 400;
        set((s) => ({ otpIn: { ...s.otpIn, err: wrong, busy: false } }));
        if (!wrong) get().showToast(msg(e));
      }
    },
    arrive: async (side, bid, skip) => {
      if (get().arrival.busy) return;
      set({ arrival: { bid, busy: true, retry: false } });
      let shot: string | null = null;
      if (!skip) {
        const r = await takeSelfie();
        if (!('data' in r)) {
          // Closed the camera, or it couldn't open: offer to try again or to go on without a photo.
          set({ arrival: { bid, busy: false, retry: true, why: 'error' in r ? 'no-camera' : 'declined' } });
          get().showToast('error' in r ? 'The camera didn’t open. You can continue without a photo.' : 'No selfie taken. Try again, or continue without a photo.');
          return;
        }
        shot = r.data;
      }
      const where = await quickLocation();
      const path = side === 'customer' ? `/bookings/${bid}/arrive` : `/companion/bookings/${bid}/arrive`;
      let photoId: string | undefined;
      const send = async () => {
        if (shot && !photoId) photoId = (await api<{ id: string }>('POST', '/photos', { kind: 'arrival', data: shot, mime: 'image/jpeg' })).id;
        return api<Arrived>('POST', path, { ...(photoId ? { photoId } : { skipped: skip ?? 'declined' }), ...(where ?? {}) });
      };
      // What the server says (or, without an answer, just "you're here"), keeping that the other side had arrived.
      const here = (got: Arrived) => {
        const merge = <B extends { id: string; arrived?: Arrived }>(b: B): B => (b.id === bid ? { ...b, arrived: { me: got.me, other: got.other ?? b.arrived?.other ?? null } } : b);
        set((s) => ({
          arrivedHere: { ...s.arrivedHere, [bid]: got.me ?? Math.floor(Date.now() / 1000) },
          arrival: { bid: null, busy: false, retry: false },
          bookings: side === 'customer' ? s.bookings.map(merge) : s.bookings,
          comp: side === 'companion' ? { ...s.comp, upcoming: s.comp.upcoming.map(merge) } : s.comp,
        }));
      };
      try {
        here(await send());
      } catch (e) {
        // The meet code never waits for this: with no connection it's sent later, and anything else is left out.
        here({ me: Math.floor(Date.now() / 1000), other: null });
        if (e instanceof ApiError && e.status === 0) {
          arrivalRetry = { send, left: 10 };
          retryArrival();
        }
      }
    },
    reportNotSame: async (side, bid) => {
      if (get().reporting) return false;
      set({ reporting: bid });
      const ok = await attempt(() => api('POST', side === 'customer' ? `/bookings/${bid}/not-same-person` : `/companion/bookings/${bid}/not-same-person`));
      set((s) => ({
        reporting: null,
        ...(ok === undefined ? {} : side === 'customer'
          ? { bookings: s.bookings.map((b) => (b.id === bid ? { ...b, reported: true } : b)) }
          : { comp: { ...s.comp, upcoming: s.comp.upcoming.map((b) => (b.id === bid ? { ...b, reported: true } : b)) } }),
      }));
      if (ok === undefined) return false;
      get().showToast('Thanks. Our safety team is on it.');
      return true;
    },
    submitCompanion: async (a) => {
      const ok = await attempt(() => api('POST', '/companion/apply', a));
      if (!ok) return false;
      set({ companionStatus: 'pending', comp: { ...get().comp, rate: a.rate, acts: a.acts, gallery: a.galleryIds.length } });
      void get().loadCompanionSide();
      return true;
    },
    submitVerification: async (idPhotoId, selfiePhotoId) => {
      const ok = await attempt(() => api('POST', '/me/verification', { idPhotoId, selfiePhotoId }));
      if (!ok) return false;
      set((s) => ({ user: s.user ? { ...s.user, idStatus: 'pending', idNote: null } : s.user }));
      return true;
    },
    saveWeekDay: async (day, ranges) => {
      const h = get().comp.hours;
      if (!h) return false;
      const week = [...h.week.filter((r) => r.day !== day), ...ranges.map((r) => ({ ...r, day }))];
      const r = await attempt(() => api<{ week: WeekRange[] }>('PUT', '/companion/hours/week', { ranges: week }));
      if (!r) return false;
      set((s) => ({ comp: { ...s.comp, hours: s.comp.hours && { ...s.comp.hours, week: r.week } } }));
      get().showToast('Saved. Bookings you already have stay.');
      return true;
    },
    saveDay: async (date, ranges) => {
      const r = await attempt(() => api<{ date: string; ranges: Range[]; kept: number }>('PUT', `/companion/hours/days/${date}`, { ranges }));
      if (!r) return false;
      set((s) => ({ comp: { ...s.comp, hours: s.comp.hours && { ...s.comp.hours, days: [...s.comp.hours.days.filter((d) => d.date !== date), { date, ranges: r.ranges }].sort((a, b) => a.date.localeCompare(b.date)) } } }));
      // Bookings already made that day aren't touched.
      get().showToast(r.kept ? (r.kept === 1 ? 'Saved. Your booking that day stays.' : `Saved. Your ${r.kept} bookings that day stay.`) : 'Saved');
      return true;
    },
    removeDay: async (date) => {
      const ok = await attempt(() => api('DELETE', `/companion/hours/days/${date}`));
      if (!ok) return false;
      set((s) => ({ comp: { ...s.comp, hours: s.comp.hours && { ...s.comp.hours, days: s.comp.hours.days.filter((d) => d.date !== date) } } }));
      return true;
    },
    saveBlock: async (b) => {
      const body = { startsAt: b.startsAt, endsAt: b.endsAt, note: b.note };
      const r = await attempt(() => (b.id
        ? api<{ block: Block; kept: number }>('PATCH', `/companion/hours/blocks/${b.id}`, body)
        : api<{ block: Block; kept: number }>('POST', '/companion/hours/blocks', body)));
      if (!r) return false;
      set((s) => ({ comp: { ...s.comp, hours: s.comp.hours && { ...s.comp.hours, blocks: [...s.comp.hours.blocks.filter((x) => x.id !== r.block.id), r.block].sort((x, y) => x.startsAt - y.startsAt) } } }));
      get().showToast(r.kept ? (r.kept === 1 ? 'Blocked. The booking already in that time stays.' : `Blocked. The ${r.kept} bookings already in that time stay.`) : 'Blocked. Customers can’t book that time.');
      return true;
    },
    removeBlock: async (id) => {
      const ok = await attempt(() => api('DELETE', `/companion/hours/blocks/${id}`));
      if (!ok) return false;
      set((s) => ({ comp: { ...s.comp, hours: s.comp.hours && { ...s.comp.hours, blocks: s.comp.hours.blocks.filter((x) => x.id !== id) } } }));
      get().showToast('Unblocked. That time is open again where your hours are.');
      return true;
    },
    setFreeNow: async (hours) => {
      const r = await attempt(() => api<FreeNowState>(hours ? 'PUT' : 'DELETE', '/companion/free-now', hours ? { hours } : undefined));
      if (!r) return false;
      set((s) => ({ comp: { ...s.comp, freeNow: r } }));
      return true;
    },
    freeNowSeen: async () => {
      try {
        const r = await api<FreeNowState>('POST', '/companion/free-now/seen');
        set((s) => ({ comp: { ...s.comp, freeNow: r } }));
      } catch { /* next time */ }
    },
    setNotice: async (kind, minutes) => {
      const before = get().comp.hours;
      // Shown at once; put back if the server says no.
      set((s) => ({ comp: { ...s.comp, hours: s.comp.hours && { ...s.comp.hours, notice: { ...s.comp.hours.notice, [kind]: minutes } } } }));
      const ok = await attempt(() => api('PATCH', '/companion', { notice: { [kind]: minutes } }));
      if (!ok) set((s) => ({ comp: { ...s.comp, hours: before } }));
      return !!ok;
    },
    setCompanionTz: async (tz) => {
      const ok = await attempt(() => api('PATCH', '/companion', { timezone: tz }));
      if (!ok) return false;
      set((s) => ({ comp: { ...s.comp, hours: s.comp.hours && { ...s.comp.hours, tz } } }));
      void get().loadCompanionSide();
      return true;
    },
    setListing: (patch) => {
      set((s) => ({ comp: { ...s.comp, ...patch } }));
      clearTimeout(listingTimer);
      listingTimer = setTimeout(() => {
        const { rate, acts } = get().comp;
        // Hours open for both kinds are video hours too, the moment video dates are on offer.
        api('PATCH', '/companion', { rate, acts }).catch((e) => get().showToast(msg(e)));
      }, 600);
    },

    // ---------- safety ----------
    startCheckin: async () => {
      const { safety } = get();
      if (!safety.contactName.trim() || !safety.contactPhone.trim()) return get().showToast('Add a trusted contact first.');
      const ck = await attempt(() => api<Checkin>('POST', '/safety/checkins', {
        bookingId: safety.bid, contactName: safety.contactName, contactPhone: safety.contactPhone, contactEmail: safety.contactEmail.trim(), share: safety.share, every: safety.every,
      }));
      if (!ck) return;
      // The server saved the contact for next time too.
      set({ trusted: { name: ck.contactName, phone: ck.contactPhone, email: ck.contactEmail ?? '' } });
      // Next: send the contact the live link on WhatsApp.
      set({ checkin: ck, sheet: 'checkinShare' });
      if (ck.share && (await askLocation())) void get().sendLocation();
    },
    checkinOk: async () => {
      const { checkin } = get();
      if (!checkin) return;
      const loc = checkin.share ? await currentLocation() : null;
      const r = await attempt(() => api<{ nextDue: number | null }>('POST', `/safety/checkins/${checkin.id}/ok`, loc ?? {}));
      if (!r) return;
      const wasSos = checkin.status === 'sos';
      set((s) => ({ sheet: s.sheet === 'sos' ? null : s.sheet, sosState: wasSos ? SOS_IDLE : s.sosState, checkin: s.checkin ? { ...s.checkin, status: 'active', nextDue: r.nextDue } : null }));
      get().showToast(wasSos ? 'Glad you’re safe. We told the team.' : checkin.every ? `Thanks! Next check-in in ${checkin.every} min.` : 'Thanks! Next check-in at the end.');
    },
    endCheckin: async () => {
      const { checkin } = get();
      if (checkin) await api('POST', `/safety/checkins/${checkin.id}/end`).catch(() => {});
      set({ sheet: null, checkin: null });
      get().showToast('Check-in ended. Hope it was a good time!');
    },
    sendLocation: async () => {
      const { checkin } = get();
      if (!checkin?.share) return;
      const loc = await currentLocation();
      if (loc) await api('POST', `/safety/checkins/${checkin.id}/location`, loc).catch(() => {});
    },
    loadCheckin: async () => {
      const [ck, open] = await Promise.all([
        api<Checkin | null>('GET', '/safety/checkins/active').catch(() => undefined),
        api<{ id: string; at: number; contactName: string; contactMail: 'sent' | 'failed' | 'none' } | null>('GET', '/safety/sos/current').catch(() => undefined),
      ]);
      if (ck !== undefined) set((s) => ({ checkin: keep(s.checkin, ck) }));
      // An SOS still open (after a restart): the SOS screen shows it as sent, not a new countdown.
      if (open !== undefined) {
        set((s) => (open ? { sosState: s.sosState.id === open.id ? s.sosState : { ...SOS_IDLE, phase: 'sent', ...open } } : s.sosState.phase === 'sent' ? { sosState: SOS_IDLE } : {}));
      }
      if (ck?.share) void get().sendLocation();
    },
    openSos: (bookingId) => {
      const { sosState } = get();
      // Already sent (or being sent): show what happened instead of counting down again.
      set({ sheet: 'sos', sosState: sosState.phase === 'sent' || sosState.phase === 'sending' ? sosState : { ...SOS_IDLE, bookingId: bookingId ?? null } });
    },
    sosNow: async () => {
      if (get().sosState.phase === 'sending' || get().sosState.phase === 'sent') return;
      const bookingId = get().sosState.bookingId;
      set((s) => ({ sosState: { ...s.sosState, phase: 'sending' } }));
      // Never waits for GPS: the position the phone already knows goes with it, a fresh one follows.
      const known = await lastLocation();
      let r: SosResult | null = null;
      for (let i = 0; i < 3 && !r; i++) {
        r = await api<SosResult>('POST', '/safety/sos', { bookingId, ...(known ?? {}) }).catch(() => null);
        if (!r && i < 2) await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
      }
      if (!r) {
        set((s) => ({ sosState: { ...s.sosState, phase: 'failed' } }));
        return;
      }
      const sent = r;
      set((s) => ({
        sosState: { ...s.sosState, phase: 'sent', id: sent.id, at: sent.at, contactName: sent.contactName, contactMail: sent.contactMail, loc: known },
        checkin: sent.checkin ? { ...sent.checkin, status: 'sos', share: true } : s.checkin ? { ...s.checkin, status: 'sos', share: true } : null,
      }));
      const fresh = await freshLocation(8000);
      if (fresh) void api('POST', `/safety/sos/${sent.id}/location`, fresh).catch(() => {});
      const where = fresh ?? known;
      if (where) {
        set((s) => (s.sosState.id === sent.id ? { sosState: { ...s.sosState, loc: where } } : {}));
        const place = await placeName(where);
        set((s) => (s.sosState.id === sent.id ? { sosState: { ...s.sosState, place } } : {}));
      }
    },
    sosSafe: async () => {
      const { sosState, checkin } = get();
      if (sosState.id) {
        const done = await attempt(() => api('POST', `/safety/sos/${sosState.id}/safe`));
        if (!done) return;
      }
      set((s) => ({ sheet: null, sosState: SOS_IDLE, checkin: s.checkin ? { ...s.checkin, status: 'active' } : null }));
      get().showToast(sosState.id ? 'Glad you’re safe. We told the team.' : 'OK. If you need help, call 112.');
      if (checkin && !sosState.id) void get().loadCheckin();
    },
    loadTrusted: async () => {
      const k = await api<Trusted | null>('GET', '/safety/contact').catch(() => undefined);
      if (k === undefined) return;
      set((s) => ({
        trusted: k,
        // An empty check-in form starts with the saved contact.
        safety: k && !s.safety.contactName.trim() && !s.safety.contactPhone.trim() ? { ...s.safety, contactName: k.name, contactPhone: k.phone, contactEmail: k.email } : s.safety,
      }));
    },
    saveTrusted: async (k) => {
      const r = await attempt(() => api<Trusted>('PUT', '/safety/contact', k));
      if (!r) return false;
      set((s) => ({ trusted: r, safety: { ...s.safety, contactName: r.name, contactPhone: r.phone, contactEmail: r.email } }));
      return true;
    },
    removeTrusted: async () => {
      const r = await attempt(() => api('DELETE', '/safety/contact'));
      if (!r) return;
      set((s) => ({ trusted: null, safety: { ...s.safety, contactName: '', contactPhone: '', contactEmail: '' } }));
    },

    // ---------- account ----------
    sendGift: async () => {
      const { gift } = get();
      if (!gift.to.trim()) return;
      const r = await attempt(() => api<{ id: string; code?: string; checkoutUrl?: string }>('POST', '/gifts', { amount: gift.amt, to: gift.to, message: gift.msg }));
      if (!r) return;
      if (r.code) return set({ gift: { ...gift, done: true, code: r.code } });
      await runCheckout(r.checkoutUrl!);
      try {
        const c = await api<{ paid: boolean; code?: string }>('POST', `/gifts/${r.id}/confirm-payment`);
        if (c.paid && c.code) return set({ gift: { ...get().gift, done: true, code: c.code } });
      } catch {
        // 402: not paid
      }
      get().showToast('Payment not finished, so no gift was sent.');
    },
    saveEdit: async () => {
      const e = get().edit;
      if (!e) return;
      if (!e.name.trim()) return get().showToast('Name can’t be empty');
      const age = e.age.trim() ? Number(e.age) : null;
      if (age !== null && !(Number.isInteger(age) && age >= 18 && age <= 99)) return get().showToast('Enter an age between 18 and 99.');
      const patch = { name: e.name.trim(), bio: e.bio, gender: e.gender, age, languages: e.languages, interests: e.interests };
      const ok = await attempt(() => api('PATCH', '/me', patch));
      if (!ok) return;
      set((s) => ({ user: s.user ? { ...s.user, ...patch, first: patch.name.split(' ')[0] } : s.user, sheet: null }));
      get().showToast('Profile updated');
    },
    deleteAccount: async () => {
      const ok = await attempt(() => api('DELETE', '/me'));
      if (!ok) return;
      set({ sheet: null });
      await get().logout();
      get().showToast('Account deleted. Your data is removed within 30 days.');
    },
    report: async () => {
      const { reportReason, reportTarget } = get();
      if (!reportReason || !reportTarget) return;
      const ok = await attempt(() => api<{ ticket?: string }>('POST', '/me/reports', { targetId: reportTarget, reason: reportReason }));
      if (!ok) return;
      set({ sheet: null });
      // Followed under Profile → Help & support, where the safety team answers.
      get().showToast(ok.ticket ? `Report ${ok.ticket} sent. You’ll find our answer under Help & support.` : 'Report sent. Our safety team reviews it within 24 hours.');
    },
    block: async (targetId) => {
      const ok = await attempt(() => api('POST', '/me/blocks', { targetId }));
      if (ok) get().showToast('Blocked. They can’t message or book you.');
      return !!ok;
    },
    uploadAvatar: async (source) => {
      const r = await attempt(() => pickAndUpload('avatar', source));
      if (!r) return;
      set((s) => ({ user: s.user ? { ...s.user, avatarUrl: r.url } : s.user }));
      get().showToast('Profile photo updated');
    },
    savePrefs: (patch) => {
      const prev = get().user?.prefs;
      set((s) => ({ user: s.user ? { ...s.user, prefs: { ...s.user.prefs, ...patch } } : s.user }));
      // The gender filter is saved on this phone only; the rest goes to the server.
      const { discoveryPref, ...rest } = patch;
      if (discoveryPref) void showMeStore.save(discoveryPref);
      if (!Object.keys(rest).length) return;
      api('PATCH', '/me', { prefs: rest }).catch((e) => {
        set((s) => ({ user: s.user && prev ? { ...s.user, prefs: { ...prev, discoveryPref: showMeStore.get() } } : s.user }));
        get().showToast(msg(e));
      });
    },
    setLanguage: (lang) => {
      const shown = resolveLang(lang);
      setLang(shown);
      syncCallTexts();
      set((s) => ({ user: s.user ? { ...s.user, language: lang } : s.user }));
      api('PATCH', '/me', { language: lang, uiLanguage: shown }).catch(() => {});
    },
    redeemGift: async (code) => {
      const r = await attempt(() => api<{ added: number; credit: number }>('POST', '/gifts/redeem', { code }));
      if (!r) return false;
      set((s) => ({ user: s.user ? { ...s.user, credit: r.credit } : s.user }));
      get().showToast(`${eur(r.added / 100)} added. It’s used automatically on your next booking.`);
      return true;
    },
    setPushToken: (token) => {
      // pushCalls: this phone rings incoming video dates full screen by itself (Android 1.3.8+).
      api('PATCH', '/me', { pushToken: token, pushCalls: nativeCalls.available }).catch(() => {});
    },
  };
}));

// ---- derived selectors ----

export function filtered(list: Companion[], query: string, f: Filters, sort: SortKey) {
  const q = query.trim().toLowerCase();
  const today = localWeekday();
  const r = list.filter((c) => {
    if (q) {
      const hay = [c.name, c.area, c.tagline, 'berlin', ...c.interests, ...c.langs.map((l) => l[0]), ...c.acts].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (f.type === 'date' && !c.acts.some((a) => ['date', 'plusone', 'family', 'call'].includes(a))) return false;
    if (f.acts.length && !f.acts.some((a) => c.acts.includes(a))) return false;
    if (f.now && !c.freeNow) return false;
    // "When" follows the kind of date picked: video dates only, in person only, or either.
    const free = f.when !== 'any' ? freeOf(c, f.acts) : null;
    if (f.when === 'today' && !free!.today) return false;
    if (f.when === 'tomorrow' && !free!.days.includes((today + 1) % 7)) return false;
    if (f.when === 'weekend' && !(free!.days.includes(5) || free!.days.includes(6) || free!.today)) return false;
    if (c.rate > f.max) return false;
    if (f.langs.length && !f.langs.every((l) => c.langs.some((x) => x[0] === l))) return false;
    if (f.rating && !(c.rating && c.rating >= f.rating)) return false;
    if (f.pref !== 'any' && c.g !== f.pref) return false;
    if (f.lgbtq && !c.lgbtq) return false;
    return true;
  });
  if (sort === 'price') r.sort((a, b) => a.rate - b.rate);
  if (sort === 'rating') r.sort((a, b) => (b.rating || 0) - (a.rating || 0));
  if (sort === 'soonest') r.sort((a, b) => firstOpen(a, f.acts) - firstOpen(b, f.acts));
  return r;
}

export const filterCount = (f: Filters) =>
  (f.type !== 'all' ? 1 : 0) + f.acts.length + (f.when !== 'any' ? 1 : 0) + (f.max < 60 ? 1 : 0) + f.langs.length + (f.rating ? 1 : 0) + (f.pref !== 'any' ? 1 : 0) + (f.lgbtq ? 1 : 0);

export const toggleIn = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

/** Stable hue for a customer's initial avatar. */
export const hueOf = (id: string) => [...id].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) % 360, 7);
