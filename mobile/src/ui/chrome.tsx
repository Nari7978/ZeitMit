// App chrome: floating nav bar, check-in bar and toast.
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { colors, shadows } from '../theme';
import { useShallow } from 'zustand/react/shallow';
import { meetNow, useStore } from '../store';
import { Icon } from './Icon';
import { Enter, Txt } from './primitives';
import { getLang, locale, t } from '../i18n';

const clock = (unix: number) => new Intl.DateTimeFormat(locale(), { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(unix * 1000));

/** Distance of the floating nav bar from the bottom edge (24 px in the design, more above a home indicator). */
export function useNavBottom() {
  return Math.max(24, useSafeAreaInsets().bottom);
}

type NavDef = { name: string; label: string; icon: string; badge?: number };

/**
 * The floating nav menu: a dark glass pill 64 tall, 16 from the edges (room for German labels); the open tab is a sun-yellow pill with ink icon
 * and label, the others white at 75%. A pink badge counts what's new.
 */
export function NavBar({ state, navigateToTab, items }: BottomTabBarProps & { items: NavDef[] }) {
  const bottom = useNavBottom();
  return (
    <View
      accessibilityRole="tablist"
      style={[{ position: 'absolute', left: 16, right: 16, bottom, height: 64, padding: 6, borderRadius: 32, backgroundColor: colors.nav, flexDirection: 'row' }, shadows.float]}
    >
      {items.map((it) => {
        const idx = state.routes.findIndex((r) => r.name === it.name);
        const on = state.index === idx;
        const color = on ? colors.ink : colors.navText;
        return (
          <Pressable
            key={it.name}
            accessibilityRole="tab"
            // Named by what it shows: the label, and the badge count when there is one ("1 Requests").
            aria-selected={on}
            onPress={() => {
              useStore.getState().closeSheet();
              if (!on) navigateToTab(state.routes[idx].key);
            }}
            // Each tab takes the width its label needs plus an equal share of the rest, so longer words ("Buchungen",
            // "Entdecken") fit without being cut.
            style={{ flexGrow: 1, flexShrink: 1, flexBasis: 'auto', minWidth: 0, paddingHorizontal: 4, alignItems: 'center', justifyContent: 'center' }}
          >
            {/* The highlight keeps its colour and only shows or hides: Android drops the rounded corners of a
                background that was transparent when the tab first rendered. */}
            <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 999, backgroundColor: colors.sun, opacity: on ? 1 : 0 }} />
            <View>
              <Icon name={it.icon} size={20} color={color} />
              {it.badge ? (
                <View style={{ position: 'absolute', top: -8, left: 12, minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 999, backgroundColor: colors.pink, alignItems: 'center', justifyContent: 'center' }}>
                  <Txt size={13} lh={16} weight={700} color={colors.white} maxFontSizeMultiplier={1.2}>{it.badge > 99 ? '99+' : String(it.badge)}</Txt>
                </View>
              ) : null}
            </View>
            {/* The bold label, unseen, holds the width, so tabs don't shift when the bold one changes. */}
            <View style={{ maxWidth: '100%' }}>
              <Txt size={13} lh={16} weight={700} numberOfLines={1} maxFontSizeMultiplier={1.2} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden style={{ opacity: 0 }}>{it.label}</Txt>
              <Txt size={13} lh={16} weight={on ? 700 : 500} color={color} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={1.2} align="center" style={{ position: 'absolute', left: 0, right: 0, top: 0 }}>{it.label}</Txt>
            </View>
          </Pressable>
        );
      })}
    </View>
  );
}

/** “Messages” is too long for a tab in German: the tab says “Chats” there (the screen keeps its full title). */
const messagesTab = () => (getLang() === 'de' ? 'Chats' : 'Messages');

export function CustomerNavBar(props: BottomTabBarProps) {
  const pending = useStore((s) => s.bookings.filter((b) => b.status === 'pending').length);
  const unread = useStore((s) => s.convos.reduce((a, c) => a + c.unread, 0));
  return (
    <NavBar
      {...props}
      items={[
        { name: 'index', label: 'Discover', icon: 'compass' },
        { name: 'search', label: 'Search', icon: 'search' },
        { name: 'bookings', label: 'Bookings', icon: 'calendar-days', badge: pending },
        { name: 'messages', label: messagesTab(), icon: 'message-circle', badge: unread },
        { name: 'account', label: 'Profile', icon: 'circle-user' },
      ]}
    />
  );
}

export function CompanionNavBar(props: BottomTabBarProps) {
  const reqs = useStore((s) => s.comp.requests.length);
  const unread = useStore((s) => s.compConvos.reduce((a, c) => a + c.unread, 0));
  return (
    <NavBar
      {...props}
      items={[
        { name: 'index', label: 'Today', icon: 'house' },
        { name: 'requests', label: 'Requests', icon: 'inbox', badge: reqs },
        { name: 'calendar', label: 'Calendar', icon: 'calendar-range' },
        { name: 'inbox', label: messagesTab(), icon: 'message-circle', badge: unread },
        { name: 'listing', label: 'Profile', icon: 'circle-user' },
      ]}
    />
  );
}

/**
 * Above the nav: the green "Check-in on" bar while a safety check-in runs, and during any in-person meet-up without
 * one a bar with Check-in and SOS (the meet code doesn't end either). After an SOS it turns pink and shows what was sent.
 */
export function CheckinBar() {
  const checkin = useStore((s) => s.checkin);
  const sheet = useStore((s) => s.sheet);
  const sos = useStore((s) => s.sosState);
  // The meet-up window moves with the clock: look again every minute.
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((n) => n + 1), 60_000);
    return () => clearInterval(timer);
  }, []);
  const meet = useStore(useShallow((s) => meetNow(s)));
  // While a check-in runs with sharing on, the location goes out every 5 minutes; every minute after an SOS.
  const ckId = checkin?.id;
  const ckState = checkin?.status;
  useEffect(() => {
    if (!ckId) return;
    const timer = setInterval(() => void useStore.getState().sendLocation(), ckState === 'sos' ? 60 * 1000 : 5 * 60 * 1000);
    return () => clearInterval(timer);
  }, [ckId, ckState]);
  const bottom = useNavBottom() + 76;
  if (sheet) return null;
  const { checkinOk, openSheet, openSos } = useStore.getState();
  const sosButton = (bookingId?: string) => (
    <Pressable
      accessibilityRole="button"
      onPress={() => openSos(bookingId)}
      accessibilityLabel={t('SOS: get help now')}
      hitSlop={4}
      style={{ height: 40, paddingHorizontal: 16, borderRadius: 999, backgroundColor: colors.sos, justifyContent: 'center' }}
    >
      <Txt size={13} weight={700} color={colors.white}>SOS</Txt>
    </Pressable>
  );
  const bar = (bg: string, children: ReactNode) => (
    <Enter style={{ position: 'absolute', left: 16, right: 16, bottom, zIndex: 45 }}>
      <View style={[{ minHeight: 64, paddingVertical: 8, paddingRight: 8, paddingLeft: 16, borderRadius: 24, backgroundColor: bg, flexDirection: 'row', alignItems: 'center', gap: 8 }, shadows.float]}>
        {children}
      </View>
    </Enter>
  );

  if (checkin) {
    const state = checkin.status;
    const bg = state === 'sos' ? colors.blush : state === 'alerted' ? colors.amberSticker : colors.mintSoft;
    const line = state === 'sos' ? 'SOS sent · tap for help' : state === 'alerted' ? 'Missed check-in · tap “I’m OK”' : checkin.nextDue ? 'Next check-in ' + clock(checkin.nextDue) : 'Check in at the end';
    return bar(bg, (
      <>
        <Pressable accessibilityRole="button" accessibilityLabel={t(state === 'sos' ? 'SOS sent · tap for help' : 'Share live link')} onPress={() => (state === 'sos' ? openSos() : openSheet('checkinShare'))} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
          <Icon name={state === 'active' ? 'shield-check' : 'shield-alert'} size={24} color={state === 'sos' ? colors.roseDeep : colors.green} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt size={17} weight={700} numberOfLines={1}>Check-in on · {checkin.otherName}</Txt>
            <Txt size={13} color={colors.gray600} numberOfLines={1}>{line}</Txt>
          </View>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => void checkinOk()}
          hitSlop={4}
          style={{ height: 40, paddingHorizontal: 16, borderRadius: 999, backgroundColor: colors.white, justifyContent: 'center' }}
        >
          <Txt size={13} weight={700}>{state === 'sos' ? 'I’m safe' : 'I’m OK'}</Txt>
        </Pressable>
        {sosButton()}
      </>
    ));
  }
  // An SOS that went out without a check-in (no meet-up was found): still one tap from what was sent.
  if (sos.phase === 'sent' || sos.phase === 'failed') {
    return bar(colors.blush, (
      <Pressable accessibilityRole="button" onPress={() => openSos()} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
        <Icon name="shield-alert" size={24} color={colors.roseDeep} />
        <Txt size={17} weight={700} numberOfLines={1} style={{ flex: 1 }}>{sos.phase === 'sent' ? 'SOS sent · tap for help' : 'SOS didn’t go out · tap'}</Txt>
      </Pressable>
    ));
  }
  if (!meet) return null;
  return bar(colors.white, (
    <>
      <Icon name="shield-check" size={24} color={colors.violet} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt size={17} weight={700} numberOfLines={1}>Meet-up now · {meet.name}</Txt>
        <Txt size={13} color={colors.gray600} numberOfLines={1}>Safety: check-in or SOS</Txt>
      </View>
      <Pressable
        accessibilityRole="button"
        onPress={() => openSheet('safety', { safety: { ...useStore.getState().safety, bid: meet.id, name: meet.name } })}
        hitSlop={4}
        style={{ height: 40, paddingHorizontal: 16, borderRadius: 999, backgroundColor: colors.lilac, justifyContent: 'center' }}
      >
        <Txt size={13} weight={700}>Check-in</Txt>
      </Pressable>
      {sosButton(meet.id)}
    </>
  ));
}

export function Toast({ bottom }: { bottom: number }) {
  const msg = useStore((s) => s.toast);
  const op = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (msg) {
      op.setValue(0);
      Animated.timing(op, { toValue: 1, duration: 200, useNativeDriver: true }).start();
    }
  }, [msg, op]);
  if (!msg) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', left: 20, right: 20, bottom, zIndex: 95, alignItems: 'center' }}>
      <Animated.View
        accessibilityLiveRegion="polite"
        style={{
          opacity: op, maxWidth: '100%', paddingVertical: 12, paddingHorizontal: 16, borderRadius: 24, backgroundColor: colors.ink,
          ...shadows.float,
        }}
      >
        <Txt size={17} color={colors.white}>{msg}</Txt>
      </Animated.View>
    </View>
  );
}
