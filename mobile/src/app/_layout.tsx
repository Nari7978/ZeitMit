import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Image, Linking, View } from 'react-native';
import { router, Stack, usePathname, type ErrorBoundaryProps } from 'expo-router';
import * as ExpoLinking from 'expo-linking';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold } from '@expo-google-fonts/dm-sans';
import { BricolageGrotesque_600SemiBold, BricolageGrotesque_700Bold, BricolageGrotesque_800ExtraBold } from '@expo-google-fonts/bricolage-grotesque';
import { colors } from '../theme';
import { msSinceRefresh, useStore } from '../store';
import { Toast, useNavBottom } from '../ui/chrome';
import { APP_MAX_WIDTH, useAppFrame } from '../ui/layout';
import { SheetHost } from '../sheets/SheetHost';
import { onNotificationTap, pushAccess, pushAsked, registerForPush } from '../lib/push';
import { useLive } from '../lib/live';
import { endRing, showRing } from '../lib/ring';
import { IncomingRing } from '../ui/IncomingRing';
import { InstantRequest } from '../ui/InstantRequest';
import { useFreeNowCheckIn } from '../lib/freeNow';
import { useIncomingCalls } from '../lib/calls';
import { followGo, restoreMode } from '../nav';
import { installErrorReporting, reportError, setErrorScreen } from '../lib/errors';
import { SITE_URL } from '../api';
import { Txt, H } from '../ui/primitives';
import { PrimaryButton, SecondaryButton } from '../ui/common';
import { nativeCalls } from '../../modules/zeitmit-calls';
import { reachAsked, reachMissing, REACH_ASK_EVERY_MS, ringMissing } from '../lib/callAccess';
import { useRing } from '../lib/ring';

const TAB_PATHS = ['/', '/search', '/bookings', '/messages', '/account', '/notifications'];

installErrorReporting();

/** The contact form on the website, in the person's language. */
const contactUrl = () => (useStore.getState().user?.language === 'de' ? `${SITE_URL}/kontakt/` : `${SITE_URL}/en/contact/`);

/**
 * A screen crashed: instead of a blank screen or the app closing, say so, report it to the team and offer to try
 * again or go back to the start. (expo-router shows this in place of any screen that throws while drawing.)
 */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => { reportError(error, { fatal: false }); }, [error]);
  return (
    <View style={{ flex: 1, backgroundColor: colors.sun, justifyContent: 'center', padding: 28, gap: 14 }}>
      <StatusBar style="dark" />
      <H size={28}>Something went wrong</H>
      <Txt size={15} lh={1.45} color={colors.gray600}>This screen ran into a problem. Your bookings and messages are safe, and our team has been told.</Txt>
      <PrimaryButton label="Try again" onPress={() => void retry()} />
      <SecondaryButton label="Back to the start" onPress={() => router.replace('/')} />
    </View>
  );
}

/** The account is suspended: say so and how to get help, instead of error messages on every screen. */
function Suspended() {
  return (
    <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: colors.sun, justifyContent: 'center', padding: 28, gap: 14 }}>
      <H size={28}>Your account is on hold</H>
      <Txt size={15} lh={1.45} color={colors.gray600}>Our team has paused this account, usually because of a report or a problem with a booking. You can’t book or chat while it’s on hold.</Txt>
      <Txt size={15} lh={1.45} color={colors.gray600}>If you think this is a mistake, write to us with the contact form on our website. We reply by email.</Txt>
      <PrimaryButton label="Contact us" onPress={() => void Linking.openURL(contactUrl())} />
      <SecondaryButton label="Log out" onPress={() => void useStore.getState().logout()} />
    </View>
  );
}

/** In-app links (zeitmit://…) that can wait for a login: profiles, chats, bookings and the like. */
const LINK_AFTER_LOGIN = /^\/(profile|chat|book|instant|support|reschedule|customer)\/[\w-]+$|^\/(notifications|payouts|bookings|companion|history|verify|become)$/;

// The splash screen (app.json: yellow with the wordmark) stays up until the first real screen can show.
void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 250, fade: true });

// eslint-disable-next-line @typescript-eslint/no-require-imports -- React Native loads images with require()
const SPLASH = require('../../assets/splash-icon.png');
const SPLASH_WIDTH = 168; // as in app.json
const SPLASH_RATIO = 1426 / 356; // assets/splash-icon.png

/**
 * The splash screen drawn by the app: the same picture, for when loading takes longer than the native splash stays
 * up (2.5 s). After a moment a spinner shows that it's still working.
 */
function BootScreen() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 1500);
    return () => clearTimeout(t);
  }, []);
  return (
    <View style={{ flex: 1, backgroundColor: colors.sun, alignItems: 'center', justifyContent: 'center' }}>
      <StatusBar style="dark" />
      <Image source={SPLASH} accessibilityLabel="ZeitMit" resizeMode="contain" style={{ width: SPLASH_WIDTH, height: Math.round(SPLASH_WIDTH / SPLASH_RATIO) }} />
      <View style={{ position: 'absolute', top: '50%', marginTop: 56, opacity: slow ? 1 : 0 }}>
        <ActivityIndicator color={colors.ink} />
      </View>
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    DMSans_400Regular, DMSans_500Medium, DMSans_600SemiBold, DMSans_700Bold,
    BricolageGrotesque_600SemiBold, BricolageGrotesque_700Bold, BricolageGrotesque_800ExtraBold,
  });

  const session = useStore((s) => s.session);
  const welcomed = useStore((s) => s.welcomed);
  const suspended = useStore((s) => s.suspended);
  // Fonts that fail to load fall back to the system font rather than keeping the app from starting.
  const ready = (fontsLoaded || !!fontError) && session !== 'loading';

  // Hide the native splash once the first screen is there, or after 2.5 s (BootScreen looks the same and waits on).
  useEffect(() => {
    if (ready) { SplashScreen.hide(); return; }
    const t = setTimeout(() => SplashScreen.hide(), 2500);
    return () => clearTimeout(t);
  }, [ready]);

  // Live: the API says the moment something changes for you (a request, a cancellation, a message), so screens update
  // at once; a video date rings when the other person is waiting in it. After a reconnect, reload what may have been
  // missed meanwhile.
  const live = useLive(session === 'in' ? '/live' : null, (e) => {
    if (e.type === 'changed') useStore.getState().onLive(String(e.go ?? ''));
    else if (e.type === 'ring') showRing(e);
    else if (e.type === 'ring-off' && typeof e.bookingId === 'string' && e.bookingId) endRing(e.bookingId, typeof e.at === 'number' ? e.at : undefined);
  }, () => {
    if (msSinceRefresh() > 5000) void useStore.getState().refresh();
  });

  // Restore the saved session, then keep data fresh: on app resume, every 30 s while live updates are down, and every
  // 5 minutes regardless (new companions and ratings aren't sent live).
  useEffect(() => {
    void useStore.getState().boot();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active' && useStore.getState().session === 'in') void useStore.getState().refresh();
    });
    const t = setInterval(() => {
      if (AppState.currentState !== 'active' || useStore.getState().session !== 'in') return;
      if (!live.current || msSinceRefresh() > 5 * 60000) void useStore.getState().refresh();
    }, 30000);
    return () => { sub.remove(); clearInterval(t); };
  }, [live]);

  // Push: register once signed in (if allowed); follow taps on notifications once the screens exist (a tap can arrive
  // before the navigator is mounted when it opened the app).
  useEffect(() => {
    if (session !== 'in' || !ready) return;
    void registerForPush();
    const off = onNotificationTap((go) => {
      void useStore.getState().refresh();
      setTimeout(() => void followGo(go), 60);
    });
    return off;
  }, [session, ready]);

  // Asking as the app opens (and comes back): companions who offer video dates on Android get ZeitMit's screen for
  // everything a request needs to ring with the app closed (notifications included), at most every 12 hours while
  // something is missing. Everyone else: the notifications screen, once per phone, while the phone can still ask. The
  // phone's own dialogs only come when they choose to allow something. Never over a call or a request ringing.
  const path = usePathname();
  const pathRef = useRef(path);
  pathRef.current = path;
  useEffect(() => { setErrorScreen(path); }, [path]);

  // Companions open the app where they left it: in companion mode if that's where they were last time. Only from the
  // start screen, so a link or notification that opened the app wins.
  const restored = useRef(false);
  const isCompanion = useStore((s) => s.companionStatus === 'approved');
  const profileLoaded = useStore((s) => !!s.user);
  useEffect(() => {
    if (session !== 'in' || !ready || !profileLoaded || restored.current) return;
    restored.current = true;
    if (isCompanion) void restoreMode(() => pathRef.current === '/');
  }, [session, ready, profileLoaded, isCompanion]);
  useEffect(() => { if (session === 'out') restored.current = false; }, [session]);

  // A link opened while logged out (cold start or while the app runs) is kept and opened after login.
  useEffect(() => {
    if (session !== 'out') return;
    const keep = (url: string | null | undefined) => {
      if (!url) return;
      const p = '/' + (ExpoLinking.parse(url).path ?? '').replace(/^\/+/, '');
      if (LINK_AFTER_LOGIN.test(p)) useStore.setState({ afterLogin: p });
    };
    void Linking.getInitialURL().then(keep).catch(() => {});
    const sub = Linking.addEventListener('url', (e) => keep(e.url));
    return () => sub.remove();
  }, [session]);
  useEffect(() => {
    if (session !== 'in' || !ready) return;
    const next = useStore.getState().afterLogin;
    if (!next) return;
    useStore.setState({ afterLogin: null });
    const t = setTimeout(() => router.push(next as never), 120);
    return () => clearTimeout(t);
  }, [session, ready]);
  const compReady = useStore((s) => s.companionStatus !== 'approved' || s.comp.freeNow !== null);
  useEffect(() => {
    if (session !== 'in' || !ready || !compReady) return;
    let busy = false;
    const ask = async () => {
      const s = useStore.getState();
      const p = pathRef.current;
      const ringing = !!useRing.getState().ring || s.comp.requests.some((r) => r.instant && (r.expiresAt ?? 0) > Date.now() / 1000);
      if (busy || ringing || p.startsWith('/call') || p === '/allow-calls' || p === '/turn-on-notifications') return;
      busy = true;
      try {
        if (nativeCalls.available && s.companionStatus === 'approved' && s.comp.acts.includes('call')) {
          // Free now is on but something it needs was switched off since: ask every time, until requests can ring full
          // screen with Accept and Decline again.
          if ((s.comp.freeNow?.until ?? 0) > Date.now() / 1000 && (await ringMissing()).length) {
            router.push('/allow-calls');
            return;
          }
          if (!(await reachMissing()) || Date.now() - (await reachAsked.load()) < REACH_ASK_EVERY_MS) return;
          await reachAsked.save();
          await pushAsked.save(); // it asks for notifications too
          router.push('/allow-calls');
          return;
        }
        if ((await pushAccess()) !== 'ask' || (await pushAsked.load())) return;
        await pushAsked.save();
        router.push('/turn-on-notifications');
      } finally {
        busy = false;
      }
    };
    const first = setTimeout(() => void ask(), 1200);
    let back: ReturnType<typeof setTimeout> | undefined;
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') { clearTimeout(back); back = setTimeout(() => void ask(), 800); }
    });
    return () => { clearTimeout(first); clearTimeout(back); sub.remove(); };
  }, [session, ready, compReady]);

  const checkin = useStore((s) => !!s.checkin);
  const navBottom = useNavBottom();
  const { framed } = useAppFrame();
  const onTabs = TAB_PATHS.includes(path) || path.startsWith('/companion');
  const toastBottom = onTabs ? navBottom + (checkin && path !== '/notifications' ? 158 : 82) : navBottom + 98;

  if (!ready) return <BootScreen />;
  const signedIn = session === 'in';

  return (
    <View style={{ flex: 1, backgroundColor: colors.sun }}>
      <StatusBar style="dark" />
      {/* Tablets: the phone layout in a framed column (screens get exactly APP_MAX_WIDTH inside the frame). */}
      <View style={framed ? { flex: 1, width: APP_MAX_WIDTH + 4, alignSelf: 'center', borderLeftWidth: 2, borderRightWidth: 2, borderColor: colors.ink, overflow: 'hidden' } : { flex: 1 }}>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.sun }, animation: 'fade' }}>
        <Stack.Protected guard={signedIn}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="companion" />
          <Stack.Screen name="profile/[id]" options={{ animation: 'slide_from_right', contentStyle: { backgroundColor: colors.white } }} />
          <Stack.Screen name="chat/[id]" options={{ animation: 'slide_from_right', contentStyle: { backgroundColor: colors.cream } }} />
          <Stack.Screen name="call/[id]" options={{ animation: 'fade', gestureEnabled: false, contentStyle: { backgroundColor: '#101012' } }} />
          <Stack.Screen name="notifications" options={{ animation: 'slide_from_right', contentStyle: { backgroundColor: colors.white } }} />
          <Stack.Screen name="book/[cid]" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="become" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="verify" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="payment-done" options={{ animation: 'none' }} />
          <Stack.Screen name="payouts" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="history" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="customer/[id]" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="reschedule/[id]" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="instant/[id]" options={{ animation: 'fade', gestureEnabled: false, contentStyle: { backgroundColor: colors.sun } }} />
          <Stack.Screen name="swipe" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="settings/index" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="settings/[page]" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="support/index" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="support/new" options={{ animation: 'slide_from_bottom' }} />
          <Stack.Screen name="support/[id]" options={{ animation: 'slide_from_right' }} />
          <Stack.Screen name="turn-on-notifications" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="allow-calls" options={{ animation: 'fade', gestureEnabled: false }} />
        </Stack.Protected>
        {/* First time on this phone: a few welcome screens, then login. */}
        <Stack.Protected guard={!signedIn && !welcomed}>
          <Stack.Screen name="welcome" />
        </Stack.Protected>
        <Stack.Protected guard={!signedIn}>
          <Stack.Screen name="login" />
        </Stack.Protected>
      </Stack>
      {signedIn ? <SheetHost /> : null}
      {signedIn ? <IncomingRing /> : null}
      {signedIn ? <InstantRequest /> : null}
      {signedIn ? <FreeNowCheckIn /> : null}
      {signedIn ? <IncomingCalls /> : null}
      {signedIn && suspended ? <Suspended /> : null}
      <Toast bottom={toastBottom} />
      </View>
    </View>
  );
}

/** Free now: the open app checks in while it's on (see useFreeNowCheckIn). */
function FreeNowCheckIn() {
  useFreeNowCheckIn();
  return null;
}

/** Android: the incoming video date the app was opened for, and what its notifications did (see useIncomingCalls). */
function IncomingCalls() {
  useIncomingCalls();
  return null;
}
