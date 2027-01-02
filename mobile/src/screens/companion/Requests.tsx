import { useEffect, useState, type ReactNode } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { colors, shadows } from '../../theme';
import { AM, eur, hours, isVideo, memberSince, placeFor, videoEnded } from '../../data';
import { addDays, dateLabel, localAt, localToday } from '../../lib/dates';
import { hueOf, useStore, type CompBooking } from '../../store';
import { Icon } from '../../ui/Icon';
import { Box, Enter, H, Row, Txt } from '../../ui/primitives';
import { EmptyState, PrimaryButton, SecondaryButton, TextButton } from '../../ui/common';
import { ReschedBox } from '../../ui/ReschedBox';
import { CompShell, Initial } from './Shell';
import { PastRow } from './History';
import { UpcomingCard } from './UpcomingCard';
import { openBookingChat, openCustomer, openReschedule } from '../../nav';
import { t } from '../../i18n';

type Tab = 'new' | 'upcoming' | 'past';

/** Bookings in one place: new requests to answer, confirmed ones still to come, and what's past. */
export default function Requests() {
  const requests = useStore((s) => s.comp.requests);
  // An ended video date is settled right then, so it isn't listed as still to come.
  const upcoming = useStore((s) => s.comp.upcoming).filter((u) => !videoEnded(u));
  const history = useStore((s) => s.comp.history);
  const [tab, setTab] = useState<Tab>('new');
  const tabs: [Tab, string][] = [
    ['new', requests.length ? `New · ${requests.length}` : 'New'],
    ['upcoming', upcoming.length ? `Upcoming · ${upcoming.length}` : 'Upcoming'],
    ['past', 'Past'],
  ];
  return (
    <CompShell title="Requests" ambient="sun">
      <View accessibilityRole="tablist" style={{ height: 48, padding: 4, borderRadius: 999, backgroundColor: 'rgba(17,17,17,.06)', flexDirection: 'row' }}>
        {tabs.map(([k, label]) => {
          const on = tab === k;
          return (
            <Pressable key={k} accessibilityRole="tab" aria-selected={on} onPress={() => setTab(k)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 }}>
              {/* Shown or hidden, never recoloured, so Android keeps the rounded corners. */}
              <View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 999, backgroundColor: colors.white, opacity: on ? 1 : 0 }, on ? shadows.soft : null]} />
              <Txt size={13} weight={700} color={on ? colors.ink : colors.gray600} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{label}</Txt>
            </Pressable>
          );
        })}
      </View>
      {tab === 'new' ? (
        <>
          {requests.map((r) => <Enter key={r.id}><RequestCard r={r} /></Enter>)}
          {!requests.length ? (
            <EmptyState icon="inbox" tilt={-4} title="You’re all caught up" body="New booking requests will appear here." />
          ) : null}
        </>
      ) : null}
      {tab === 'upcoming' ? (
        <>
          {upcoming.map((u) => <UpcomingCard key={u.id} u={u} />)}
          {!upcoming.length ? <EmptyState icon="calendar" tilt={-3} title="Nothing coming up yet" body="Requests you accept show here, with the meet code when it’s time." /> : null}
        </>
      ) : null}
      {tab === 'past' ? (
        history.length ? (
          <>
            <Box shadow={4} style={{ paddingHorizontal: 16, paddingVertical: 4, borderRadius: 24, backgroundColor: colors.white }}>
              {history.slice(0, 10).map((b, i) => <PastRow key={b.id} b={b} first={i === 0} />)}
            </Box>
            {history.length > 10 ? <TextButton label={`See all ${history.length}`} onPress={() => router.push('/history')} style={{ alignSelf: 'center', minHeight: 48 }} /> : null}
          </>
        ) : <EmptyState icon="history" tilt={-3} title="No past bookings yet" body="Your meet-ups and cancellations will collect here." />
      ) : null}
    </CompShell>
  );
}

/** A request: until when to answer on top, who it is, what and when, what you earn, then the answer. */
function RequestCard({ r }: { r: CompBooking }) {
  const { acceptRequest, declineRequest } = useStore.getState();
  const first = r.who.split(' ')[0];
  const video = isVideo(r.act);
  const canSuggest = !r.instant && !r.resched && (r.reschedLeft ?? 1) > 0;
  return (
    <Box shadow={4} style={{ borderRadius: 32, backgroundColor: colors.white, overflow: 'hidden' }}>
      {/* Not accepted by then, the request expires and is refunded (short notice: a countdown of the minutes left). */}
      {r.expiresAt ? <AnswerBy until={r.expiresAt} banner /> : null}
      <View style={{ padding: 24, gap: 16 }}>
        <Row style={{ gap: 16 }}>
          <Pressable accessibilityRole="button" onPress={() => openCustomer(r.customerId)} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
            <Initial who={r.who} hue={hueOf(r.customerId)} url={r.verifiedPhotoUrl ?? r.avatarUrl} size={56} fontSize={22} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Row style={{ gap: 4 }}>
                <Txt size={17} weight={700} numberOfLines={2} style={{ flexShrink: 1 }}>{r.who}</Txt>
                {r.customer?.verified ? <Icon name="badge-check" size={16} color={colors.green} /> : null}
              </Row>
              {r.customer ? (
                <Txt size={13} color={colors.gray600}>{r.customer.verified ? 'ID verified' : 'ID not verified'}{r.customer.since ? ' · ' + memberSince(r.customer.since) : ''}</Txt>
              ) : null}
              <Txt size={13} weight={700} style={{ textDecorationLine: 'underline' }}>View profile</Txt>
            </View>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t(`Message ${r.who}`)} onPress={() => void openBookingChat(r.id)} style={[{ width: 48, height: 48, borderRadius: 999, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }, shadows.soft]}>
            <Icon name="message-circle" size={20} />
          </Pressable>
        </Row>
        {r.customer?.bio ? <Txt raw size={13} color={colors.gray600} numberOfLines={3}>{r.customer.bio}</Txt> : null}
        {/* Requests don't hold time: other customers may want the same time, and accepting one ends the others. */}
        {r.overlaps ? (
          <Row style={{ gap: 8, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 16, backgroundColor: colors.lilac, alignItems: 'flex-start' }}>
            <Icon name="layers" size={16} />
            <Txt size={13} style={{ flex: 1 }}>{r.overlaps === 1 ? 'Another request wants time that overlaps this one. Accepting one ends the other, refunded in full.' : `${r.overlaps} other requests want time that overlaps this one. Accepting one ends the others, refunded in full.`}</Txt>
          </Row>
        ) : null}
        <View style={{ padding: 16, borderRadius: 24, backgroundColor: colors.cream, gap: 8 }}>
          <Row style={{ gap: 16, alignItems: 'flex-start' }}>
            <Detail label="Activity" style={{ flex: 1 }}><Txt size={17} weight={700}>{AM[r.act].label}</Txt></Detail>
            <Detail label="Length" style={{ flex: 1 }}><Txt size={17} weight={700}>{hours(r.dur)}</Txt></Detail>
          </Row>
          <Detail label="When">
            {r.instant
              ? <Txt size={17} weight={700} color={colors.green}>Now · starts when you accept</Txt>
              : <Txt raw size={17} weight={700}>{`${t(r.day)}, ${r.time}–${r.end}`}</Txt>}
          </Detail>
          <Row style={{ gap: 16, alignItems: 'flex-end' }}>
            <Detail label="Where" style={{ flex: 1 }}>
              <Txt size={17} weight={700} numberOfLines={2} color={r.place || video ? colors.ink : colors.gray600}>{placeFor(r.act, r.place)}</Txt>
            </Detail>
            {r.place && !video ? (
              <TextButton label="Open map" size={13} underline onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.place)}`)} style={{ minHeight: 40 }} />
            ) : null}
          </Row>
        </View>
        {r.note ? (
          <View style={{ paddingVertical: 12, paddingHorizontal: 16, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderBottomRightRadius: 24, borderBottomLeftRadius: 8, backgroundColor: colors.butter }}>
            <Txt size={13} weight={700} color={colors.gray600}>{`${first} wrote`}</Txt>
            <Txt raw size={17}>“{r.note}”</Txt>
          </View>
        ) : null}
        <Row style={{ gap: 16, padding: 16, borderRadius: 24, backgroundColor: colors.mintSoft }}>
          <View>
            <Txt size={13} weight={700} color={colors.green}>You earn</Txt>
            <H size={34} ls={-0.03}>{eur(r.payout / 100)}</H>
          </View>
          <Txt size={13} color={colors.gray800} style={{ flex: 1 }}>
            {video ? 'Already paid and held by ZeitMit. Yours after the call if you stay for the booked time.' : `Already paid and held by ZeitMit. Yours when you enter ${first}’s meet code.`}
          </Txt>
        </Row>
        {r.resched ? <ReschedBox bookingId={r.id} resched={r.resched} mine={r.resched.by === 'companion'} other={first} current={`${r.day} · ${r.time}–${r.end}`} /> : null}
        <PrimaryButton label="Accept request" icon="sparkles" style={{ flexDirection: 'row-reverse' }} onPress={() => void acceptRequest(r.id)} />
        {canSuggest ? <SecondaryButton label="Suggest another time" icon="calendar-clock" height={56} onPress={() => openReschedule(r.id)} /> : null}
        <TextButton label="Decline request" color={colors.roseDeep} onPress={() => void declineRequest(r.id)} style={{ alignSelf: 'center', minHeight: 48 }} />
      </View>
    </Box>
  );
}

function Detail({ label, children, style }: { label: string; children: ReactNode; style?: object }) {
  return (
    <View style={[{ minWidth: 0 }, style]}>
      <Txt size={13} color={colors.gray600}>{label}</Txt>
      {children}
    </View>
  );
}

/** Until when to answer, in words: "Answer by tomorrow, 10:00". */
function answerByText(until: number) {
  const p = localAt(until);
  const today = localToday();
  if (p.date === today) return `Answer by ${p.time} today`;
  if (p.date === addDays(today, 1)) return `Answer by tomorrow, ${p.time}`;
  return `Answer by ${dateLabel(p.date)}, ${p.time}`;
}
/** "25 min", "21 h", "3 days" */
const leftText = (min: number) => (min < 60 ? `${min} min` : min < 48 * 60 ? `${Math.round(min / 60)} h` : `${Math.round(min / 1440)} days`);

/**
 * How long is left to answer a request. `banner`: across the top of its card, with until when; otherwise a small chip
 * ("Answer in 21 h"). With half an hour or less left (a short-notice request) it counts down, in red at the end.
 */
export function AnswerBy({ until, banner }: { until: number; banner?: boolean }) {
  const [now, setNow] = useState(() => Date.now() / 1000);
  const soon = until - now <= 30 * 60;
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now() / 1000), soon ? 15000 : 60000);
    return () => clearInterval(iv);
  }, [soon]);
  const min = Math.max(0, Math.ceil((until - now) / 60));
  const urgent = soon && min <= 5;
  const fg = urgent ? colors.roseDeep : colors.amberDeep;
  const bg = urgent ? colors.redSoft : colors.amberSoft;
  const up = min <= 0;
  if (banner) {
    return (
      <Row style={{ gap: 8, minHeight: 48, paddingVertical: 8, paddingHorizontal: 24, backgroundColor: bg }}>
        <Icon name={soon ? 'alarm-clock' : 'hourglass'} size={16} color={fg} />
        <Txt size={13} weight={700} color={fg} style={{ flex: 1 }}>{up ? 'Time to answer is up' : answerByText(until)}</Txt>
        {up ? null : (
          <View style={[{ height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: urgent ? colors.pink : colors.white, justifyContent: 'center', transform: [{ rotate: '-2deg' }] }, shadows.sticker]}>
            <Txt size={13} weight={700} color={urgent ? colors.white : fg}>{`${leftText(min)} left`}</Txt>
          </View>
        )}
      </Row>
    );
  }
  return (
    <Row style={{ gap: 4, height: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: bg, alignSelf: 'flex-start' }}>
      <Icon name={soon ? 'alarm-clock' : 'hourglass'} size={16} color={fg} />
      <Txt size={13} weight={700} color={fg}>{up ? 'Time to answer is up' : `Answer in ${leftText(min)}`}</Txt>
    </Row>
  );
}
