import { useEffect, useState, type ReactNode } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { colors } from '../../theme';
import { AM, eur, hours, isVideo, memberSince, placeFor, videoEnded } from '../../data';
import { addDays, dateLabel, localAt, localToday } from '../../lib/dates';
import { hueOf, useStore, type CompBooking } from '../../store';
import { Icon } from '../../ui/Icon';
import { Box, Chip, Enter, H, Row, Txt } from '../../ui/primitives';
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
    <CompShell title="Requests">
      <Row style={{ gap: 8, flexWrap: 'wrap' }}>
        {tabs.map(([k, label]) => <Chip key={k} label={label} on={tab === k} height={36} weight={600} onPress={() => setTab(k)} />)}
      </Row>
      {tab === 'new' ? (
        <>
          {requests.map((r) => <Enter key={r.id}><RequestCard r={r} /></Enter>)}
          {!requests.length ? (
            <View style={{ alignItems: 'center', paddingVertical: 40, paddingHorizontal: 24, gap: 8 }}>
              <Icon name="inbox" size={34} color={colors.gray400} />
              <Txt size={17} weight={700}>You’re all caught up</Txt>
              <Txt size={14} color={colors.gray600} align="center">New booking requests will appear here.</Txt>
            </View>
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
            <Box shadow={4} style={{ paddingHorizontal: 14, paddingVertical: 4, borderRadius: 18, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink }}>
              {history.slice(0, 10).map((b, i) => <PastRow key={b.id} b={b} first={i === 0} />)}
            </Box>
            {history.length > 10 ? <TextButton label={`See all ${history.length}`} size={14} weight={700} onPress={() => router.push('/history')} style={{ alignSelf: 'center' }} /> : null}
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
    <Box shadow={4} style={{ borderRadius: 22, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, overflow: 'hidden' }}>
      {/* Not accepted by then, the request expires and is refunded (short notice: a countdown of the minutes left). */}
      {r.expiresAt ? <AnswerBy until={r.expiresAt} banner /> : null}
      <View style={{ padding: 16, gap: 12 }}>
        <Row style={{ gap: 12 }}>
          <Pressable accessibilityRole="button" onPress={() => openCustomer(r.customerId)} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Initial who={r.who} hue={hueOf(r.customerId)} url={r.verifiedPhotoUrl ?? r.avatarUrl} size={52} radius={16} fontSize={20} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Row style={{ gap: 6 }}>
                <Txt size={17} weight={700} numberOfLines={2} style={{ flexShrink: 1 }}>{r.who}</Txt>
                {r.customer?.verified ? <Icon name="badge-check" size={16} color={colors.green} /> : null}
              </Row>
              {r.customer ? (
                <Txt size={12} color={colors.gray600}>{r.customer.verified ? 'ID verified' : 'ID not verified'}{r.customer.since ? ' · ' + memberSince(r.customer.since) : ''}</Txt>
              ) : null}
              <Txt size={13} weight={700} style={{ textDecorationLine: 'underline' }}>View profile</Txt>
            </View>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t(`Message ${r.who}`)} onPress={() => void openBookingChat(r.id)} style={{ width: 44, height: 44, borderRadius: 14, borderWidth: 2, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="message-circle" size={19} />
          </Pressable>
        </Row>
        {r.customer?.bio ? <Txt raw size={13} lh={1.45} color={colors.gray800} numberOfLines={3}>{r.customer.bio}</Txt> : null}
        {/* Requests don't hold time: other customers may want the same time, and accepting one ends the others. */}
        {r.overlaps ? (
          <Row style={{ gap: 8, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.lilac, alignItems: 'flex-start' }}>
            <Icon name="layers" size={14} style={{ marginTop: 2 }} />
            <Txt size={13} lh={1.45} style={{ flex: 1 }}>{r.overlaps === 1 ? 'Another request wants time that overlaps this one. Accepting one ends the other, refunded in full.' : `${r.overlaps} other requests want time that overlaps this one. Accepting one ends the others, refunded in full.`}</Txt>
          </Row>
        ) : null}
        <View style={{ padding: 12, borderRadius: 14, backgroundColor: colors.cream, gap: 10 }}>
          <Row style={{ gap: 12, alignItems: 'flex-start' }}>
            <Detail label="Activity" style={{ flex: 1 }}><Txt size={14} weight={600}>{AM[r.act].label}</Txt></Detail>
            <Detail label="Length" style={{ flex: 1 }}><Txt size={14} weight={600}>{hours(r.dur)}</Txt></Detail>
          </Row>
          <Detail label="When">
            {r.instant
              ? <Txt size={14} weight={600} color={colors.greenDeep}>Now · starts when you accept</Txt>
              : <Txt raw size={14} weight={600}>{`${t(r.day)}, ${r.time}–${r.end}`}</Txt>}
          </Detail>
          <Row style={{ gap: 12, alignItems: 'flex-end' }}>
            <Detail label="Where" style={{ flex: 1 }}>
              <Txt size={14} weight={600} numberOfLines={2} color={r.place || video ? colors.ink : colors.gray600}>{placeFor(r.act, r.place)}</Txt>
            </Detail>
            {r.place && !video ? (
              <TextButton label="Open map" size={13} weight={700} underline onPress={() => void Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(r.place)}`)} />
            ) : null}
          </Row>
        </View>
        {r.note ? (
          <View style={{ paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, backgroundColor: colors.butter, gap: 2 }}>
            <Txt size={12} weight={600} color={colors.gray600}>{`${first} wrote`}</Txt>
            <Txt raw size={14} lh={1.45} color={colors.gray800}>“{r.note}”</Txt>
          </View>
        ) : null}
        <Row style={{ gap: 12, padding: 12, borderRadius: 14, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.mintSoft }}>
          <View>
            <Txt size={12} weight={600}>You earn</Txt>
            <H size={28} ls={-0.03}>{eur(r.payout / 100)}</H>
          </View>
          <Txt size={12} lh={1.45} color={colors.gray800} style={{ flex: 1 }}>
            {video ? 'Already paid and held by ZeitMit. Yours after the call if you stay for the booked time.' : `Already paid and held by ZeitMit. Yours when you enter ${first}’s meet code.`}
          </Txt>
        </Row>
        {r.resched ? <ReschedBox bookingId={r.id} resched={r.resched} mine={r.resched.by === 'companion'} other={first} current={`${r.day} · ${r.time}–${r.end}`} /> : null}
        <PrimaryButton label="Accept request" height={50} radius={14} size={15} shadowColor="transparent" onPress={() => void acceptRequest(r.id)} />
        {canSuggest ? <SecondaryButton label="Suggest another time" icon="calendar-clock" height={44} radius={12} size={14} onPress={() => openReschedule(r.id)} /> : null}
        <TextButton label="Decline request" size={14} weight={700} color={colors.red} onPress={() => void declineRequest(r.id)} style={{ alignSelf: 'center', paddingVertical: 4 }} />
      </View>
    </Box>
  );
}

function Detail({ label, children, style }: { label: string; children: ReactNode; style?: object }) {
  return (
    <View style={[{ minWidth: 0, gap: 1 }, style]}>
      <Txt size={12} weight={600} color={colors.gray600}>{label}</Txt>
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
      <Row style={{ gap: 8, paddingVertical: 10, paddingHorizontal: 14, backgroundColor: bg, borderBottomWidth: 2, borderBottomColor: colors.ink }}>
        <Icon name={soon ? 'alarm-clock' : 'hourglass'} size={15} color={fg} />
        <Txt size={13} weight={700} color={fg} style={{ flex: 1 }}>{up ? 'Time to answer is up' : answerByText(until)}</Txt>
        {up ? null : (
          <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: colors.white }}>
            <Txt size={12} weight={700} color={fg}>{`${leftText(min)} left`}</Txt>
          </View>
        )}
      </Row>
    );
  }
  return (
    <Row style={{ gap: 5, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 10, backgroundColor: bg, alignSelf: 'flex-start' }}>
      <Icon name={soon ? 'alarm-clock' : 'hourglass'} size={13} color={fg} />
      <Txt size={12} weight={700} color={fg}>{up ? 'Time to answer is up' : `Answer in ${leftText(min)}`}</Txt>
    </Row>
  );
}
