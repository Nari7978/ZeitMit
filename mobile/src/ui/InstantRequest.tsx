// A free-now video date request, full screen over whatever is open (like an incoming ride request): who, how long,
// what you earn, a 2-minute countdown, Decline / Accept. It rings with a ringtone and vibration until it's answered or
// the time is up. (With the app closed, the push notification rings instead.)
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, useWindowDimensions, View } from 'react-native';
import { router } from 'expo-router';
import Svg, { Circle } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, shadows } from '../theme';
import { eur, hours } from '../data';
import { hueOf, useStore, type CompBooking } from '../store';
import { startRinging, stopRinging } from '../lib/freeNow';
import { nativeCalls } from '../../modules/zeitmit-calls';
import { Initial } from '../screens/companion/Shell';
import { Icon } from './Icon';
import { fitSize, H, PressBox, Row, Txt } from './primitives';
import { Ambient, Sparkle } from './playful';
import { useAppWidth } from './layout';
import { t as tr } from '../i18n';

const REPLY_S = 120;
/** Requests answered (or let go) on this phone: they stay out while the lists catch up. */
const handled = new Set<string>();
/** Answered elsewhere on this phone (its notification's Accept or Decline). */
export const markInstantHandled = (id: string) => { handled.add(id); };

/** The open free-now request, if any (the oldest, with time left). */
const pick = (requests: CompBooking[], t: number) => requests.find((r) => r.instant && !handled.has(r.id) && (r.expiresAt ?? 0) > t) ?? null;

export function InstantRequest() {
  const requests = useStore((s) => s.comp.requests);
  const [t, setT] = useState(() => Date.now() / 1000);
  const [busy, setBusy] = useState<'accept' | 'decline' | null>(null);
  const insets = useSafeAreaInsets();
  // Short phones: a smaller ring and clock, and the middle scrolls rather than running into the buttons.
  const short = useWindowDimensions().height < 720;
  const width = useAppWidth();
  const req = pick(requests, t);
  const id = req?.id;

  // A clock for the countdown while one is open; at 0 it goes (and the lists are asked again).
  useEffect(() => {
    if (!id) return;
    const iv = setInterval(() => setT(Date.now() / 1000), 500);
    return () => clearInterval(iv);
  }, [id]);
  useEffect(() => {
    if (!id) return;
    // Shown here now: the phone's own ringing (Android, when the app was opened for it) stops, this one takes over.
    nativeCalls.endIncoming(id);
    startRinging();
    return () => stopRinging();
  }, [id]);
  useEffect(() => {
    if (req || !requests.some((r) => r.instant && (r.expiresAt ?? 0) <= t && !handled.has(r.id))) return;
    // The time is up for one still listed: ask again, so it shows as missed and the customer gets their money back.
    for (const r of requests) if (r.instant && (r.expiresAt ?? 0) <= t) handled.add(r.id);
    nativeCalls.lockScreen(false);
    void useStore.getState().loadCompanionSide();
  }, [req, requests, t]);
  if (!req) return null;

  const left = Math.max(0, Math.ceil((req.expiresAt ?? t) - t));
  const share = Math.min(1, left / REPLY_S);
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  const since = req.customer?.since ? new Date(req.customer.since * 1000).getFullYear() : null;
  const accept = async () => {
    if (busy) return;
    setBusy('accept');
    stopRinging();
    const ok = await useStore.getState().acceptRequest(req.id);
    handled.add(req.id);
    setBusy(null);
    if (ok) router.push(`/call/${req.id}`);
    else nativeCalls.lockScreen(false);
  };
  const decline = async () => {
    if (busy) return;
    setBusy('decline');
    stopRinging();
    handled.add(req.id);
    await useStore.getState().declineRequest(req.id);
    nativeCalls.lockScreen(false);
    setBusy(null);
  };
  // Short phones: a smaller ring with one soft halo, the clock over its edge and no footnote, so the earnings still show.
  const R = short ? 48 : 72, C = 2 * Math.PI * R;
  const ring = 2 * R + 16;
  const halo = ring + (short ? 16 : 96);
  return (
    <View testID="instant-request" accessibilityViewIsModal accessibilityRole="alert" accessibilityLiveRegion="assertive"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 120, backgroundColor: colors.sun, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16, paddingHorizontal: 24 }}>
      <Ambient kind="light" />
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Row style={[{ gap: 8, backgroundColor: colors.white, borderRadius: 999, height: 40, paddingHorizontal: 16 }, shadows.soft]}>
          <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: colors.pink }} />
          <Txt size={13} weight={700}>New video date request</Txt>
        </Row>
        <Txt size={13} color={colors.gray600}>Answer within 2 minutes</Txt>
      </View>

      <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, alignItems: 'center', justifyContent: 'center', gap: short ? 8 : 16, paddingVertical: 8 }}>
        {/* Soft rings around the face, the countdown running round it in pink. */}
        <View style={{ width: halo, height: halo, alignItems: 'center', justifyContent: 'center' }}>
          {short ? null : <View pointerEvents="none" style={{ position: 'absolute', width: halo, height: halo, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.28)' }} />}
          <View pointerEvents="none" style={{ position: 'absolute', width: ring + (short ? 16 : 48), height: ring + (short ? 16 : 48), borderRadius: 999, backgroundColor: 'rgba(255,255,255,.42)' }} />
          <Sparkle size={24} color={colors.ink} style={{ position: 'absolute', top: short ? -8 : 8, right: short ? -24 : 16 }} />
          <Sparkle size={16} color={colors.pink} style={{ position: 'absolute', bottom: short ? 8 : 24, left: short ? -24 : 16 }} />
          <Svg width={ring} height={ring} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
            <Circle cx={R + 8} cy={R + 8} r={R} stroke="rgba(255,255,255,.7)" strokeWidth={8} fill="none" />
            <Circle cx={R + 8} cy={R + 8} r={R} stroke={colors.pink} strokeWidth={8} fill="none" strokeLinecap="round" strokeDasharray={`${C}`} strokeDashoffset={C * (1 - share)} />
          </Svg>
          <View style={[{ borderRadius: 999, borderWidth: 4, borderColor: colors.white }, shadows.card]}>
            <Initial who={req.who} hue={hueOf(req.customerId)} url={req.avatarUrl} size={2 * R - 24} fontSize={34} />
          </View>
        </View>
        <View style={[{ height: 40, marginTop: short ? -24 : 0, zIndex: 1, paddingHorizontal: 16, borderRadius: 999, backgroundColor: colors.pink, flexDirection: 'row', alignItems: 'center', gap: 8, transform: [{ rotate: '-3deg' }] }, shadows.sticker]}>
          <Icon name="clock" size={16} color={colors.white} />
          <H size={22} color={colors.white} accessibilityLabel={tr(`${left} seconds left`)}>{clock}</H>
        </View>
        <View style={{ alignSelf: 'stretch', alignItems: 'center', gap: 8 }}>
          {/* A long name takes two lines, its longest word sized to fit (it ran off both edges) */}
          <H size={short ? 22 : fitSize(req.who, width - 48, 34, 22)} numberOfLines={2} align="center">{req.who}</H>
          <Row style={{ gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
            {req.customer?.verified ? (
              <Row style={[{ gap: 4, backgroundColor: colors.mint, borderRadius: 16, height: 32, paddingHorizontal: 12, transform: [{ rotate: '3deg' }] }, shadows.sticker]}>
                <Icon name="badge-check" size={16} />
                <Txt size={13} weight={700}>ID verified</Txt>
              </Row>
            ) : null}
            {since ? <Txt size={13} color={colors.gray600}>{`Member since ${since}`}</Txt> : null}
          </Row>
        </View>
        <View style={[{ alignSelf: 'stretch', backgroundColor: colors.white, borderRadius: 24, padding: 16, gap: 8 }, shadows.card]}>
          <Row style={{ gap: 8 }}><Icon name="video" size={20} /><Txt size={17} weight={700}>{`Video date · ${hours(req.dur)}`}</Txt></Row>
          <Row style={{ gap: 8 }}><Icon name="clock" size={20} /><Txt size={17}>Starts as soon as you accept</Txt></Row>
          <View style={{ height: 1, backgroundColor: colors.hairline, marginVertical: 4 }} />
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 }}>
            <View>
              <Txt size={13} color={colors.gray600}>You earn</Txt>
              <H size={34} color={colors.green}>{eur(req.payout / 100)}</H>
            </View>
            <Txt size={13} color={colors.gray600} align="right" style={{ flex: 1 }}>Already paid and held by ZeitMit</Txt>
          </Row>
        </View>
      </ScrollView>

      {/* Big round answers, like a phone call: Decline on the left, Accept on the right. */}
      <Row style={{ justifyContent: 'center', gap: 96, marginTop: 8 }}>
        <PressBox fx="scale" onPress={() => void decline()} accessibilityLabel={tr('Decline')} disabled={!!busy} style={{ alignItems: 'center', gap: 8 }}>
          <View style={[{ width: 80, height: 80, borderRadius: 999, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }, shadows.card]}>
            {busy === 'decline' ? <ActivityIndicator color={colors.ink} /> : <Icon name="x" size={32} />}
          </View>
          <Txt size={13} weight={700}>Decline</Txt>
        </PressBox>
        <PressBox fx="scale" onPress={() => void accept()} accessibilityLabel={tr('Accept')} disabled={!!busy} style={{ alignItems: 'center', gap: 8 }}>
          <View style={[{ width: 80, height: 80, borderRadius: 999, backgroundColor: colors.mint, borderWidth: 4, borderColor: colors.white, alignItems: 'center', justifyContent: 'center' }, shadows.card]}>
            {busy === 'accept' ? <ActivityIndicator color={colors.ink} /> : <Icon name="video" size={32} />}
          </View>
          <Txt size={13} weight={700}>Accept</Txt>
        </PressBox>
      </Row>
      {short ? null : <Txt size={13} color={colors.gray600} align="center" style={{ marginTop: 16 }}>Rings with sound and vibration until you answer</Txt>}
    </View>
  );
}
