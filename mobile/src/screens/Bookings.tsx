// The customer's bookings: Upcoming (requests waiting for an answer and confirmed meet-ups), Past and Cancelled. A
// confirmed meet-up is a ticket: when (with how soon), where, what's paid, the meet code, chat and the safety check-in.
import { Linking, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { colors } from '../theme';
import { AM, clockOf, eur, hours, isVideo, placeFor, ST, tabOf, videoEnded, whenShort, type BTab } from '../data';
import { inLabel, untilLabel, whenAt } from '../lib/dates';
import { CODE_OPENS_HOURS, FREE_CANCEL_HOURS, hasArrived, priceOf, useStore, type Booking } from '../store';
import { bookAgain, joinVideoDate, openBookingChat, openProfile, openReschedule } from '../nav';
import { Icon } from '../ui/Icon';
import { Box, Enter, H, Row, Txt, Photo } from '../ui/primitives';
import { EmptyState, Pill, PrimaryButton, StatusCover, TextButton, usePullRefresh, useTopPad } from '../ui/common';
import { BellButton } from '../ui/HeaderButtons';
import { useNavBottom } from '../ui/chrome';
import { useAppWidth } from '../ui/layout';
import { ReschedBox } from '../ui/ReschedBox';
import { ArrivalStep, HereStatus } from '../ui/Arrival';
import { t } from '../i18n';

// Requests waiting for an answer sit under Upcoming with the confirmed meet-ups ("pending" still opens that tab).
const TABS: BTab[] = ['upcoming', 'completed', 'cancelled'];
const TAB_LABEL: Record<BTab, string> = { upcoming: 'Upcoming', pending: 'Upcoming', completed: 'Past', cancelled: 'Cancelled' };
const EMPTY: Record<BTab, [string, string]> = {
  upcoming: ['No upcoming plans', 'Your requests and the meet-ups companions accept show here.'],
  pending: ['No upcoming plans', 'Your requests and the meet-ups companions accept show here.'],
  completed: ['Nothing completed yet', 'Past bookings and reviews will collect here.'],
  cancelled: ['No cancellations', 'Declined, expired and cancelled bookings show here, with what was refunded.'],
};
const inTab = (b: Booking, tab: BTab) => (tab === 'upcoming' ? tabOf(b.status) === 'upcoming' || tabOf(b.status) === 'pending' : tabOf(b.status) === tab);
const mapsUrl = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
const SOFT = 'rgba(255,255,255,.75)';

export default function Bookings() {
  const top = useTopPad();
  const refresh = usePullRefresh();
  const bottom = useNavBottom() + 90;
  const btab = useStore((s) => s.btab);
  const tab: BTab = btab === 'pending' ? 'upcoming' : btab;
  const bookings = useStore((s) => s.bookings);
  // Coming up: the next one first. Past and cancelled: the latest first (as the server sends them).
  const list = bookings.filter((b) => inTab(b, tab)).sort((a, b) => (tab === 'upcoming' ? a.startsAt - b.startsAt : b.startsAt - a.startsAt));

  return (
    <View style={{ flex: 1, backgroundColor: colors.sun }}>
      <StatusCover color={colors.sun} />
      <ScrollView showsVerticalScrollIndicator={false} refreshControl={refresh} contentContainerStyle={{ paddingTop: top, paddingBottom: bottom }}>
        <Enter>
          <Row style={{ paddingTop: 8, paddingHorizontal: 20, justifyContent: 'space-between' }}><H size={34} ls={-0.035}>Bookings</H><BellButton /></Row>
          <View accessibilityRole="tablist" style={{ marginTop: 14, marginHorizontal: 16, marginBottom: 16, padding: 4, borderRadius: 18, backgroundColor: 'rgba(17,17,17,.1)', flexDirection: 'row', gap: 4 }}>
            {TABS.map((k) => {
              const n = bookings.filter((b) => inTab(b, k)).length;
              const on = tab === k;
              return (
                <Pressable
                  key={k}
                  accessibilityRole="tab"
                  aria-selected={on}
                  onPress={() => useStore.setState({ btab: k })}
                  style={{ flex: 1, height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingHorizontal: 2 }}
                >
                  {/* Shown or hidden, never recoloured, so Android keeps the rounded corners (as in the tab bar). */}
                  <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 14, backgroundColor: colors.ink, opacity: on ? 1 : 0 }} />
                  <Txt size={14} weight={700} color={on ? colors.white : colors.gray600} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7} style={{ flexShrink: 1 }}>{TAB_LABEL[k]}</Txt>
                  {n ? <Txt raw size={13} weight={700} color={on ? colors.sun : colors.gray600}>{`· ${n}`}</Txt> : null}
                </Pressable>
              );
            })}
          </View>

          {list.length ? (
            <View style={{ gap: 14, paddingHorizontal: 16 }}>
              {list.map((b) => <BookingCard key={b.id} b={b} />)}
            </View>
          ) : (
            <EmptyState
              icon="calendar-heart"
              tilt={8}
              title={EMPTY[tab][0]}
              body={EMPTY[tab][1]}
              action={<PrimaryButton label="Discover companions" onPress={() => router.navigate('/')} height={46} radius={14} size={14} shadowColor="transparent" style={{ marginTop: 8 }} />}
            />
          )}
        </Enter>
      </ScrollView>
    </View>
  );
}

function BookingCard({ b }: { b: Booking }) {
  const narrow = useAppWidth() < 360;
  const arrivedHere = useStore((s) => s.arrivedHere);
  const checkin = useStore((s) => s.checkin);
  const c = { id: b.cid, name: b.companionName, hue: b.hue, photoUrl: b.photoUrl };
  const st = ST[b.status];
  const price = eur(priceOf(b));
  const { openSheet, safety } = useStore.getState();
  const msg = () => {
    router.navigate('/messages');
    void openBookingChat(b.id);
  };
  const cancel = () => openSheet('cancel', { cancel: { bid: b.id, side: 'customer', reason: null, busy: false } });
  // Free cancellation until FREE_CANCEL_HOURS before the start (shown on confirmed bookings). The server says until when.
  const freeUntil = b.freeUntil ?? b.startsAt - FREE_CANCEL_HOURS * 3600;
  const freeNow = Date.now() / 1000 < freeUntil;
  const moveUntil = b.startsAt - FREE_CANCEL_HOURS * 3600;
  // Moving to another time: up to 24 h before a confirmed booking (a request can move any time), never while
  // the companion's own suggestion waits for an answer, and at most a few times per booking.
  const open = b.status === 'pending' || b.status === 'confirmed';
  const canMove = open && !b.instant && (b.reschedLeft ?? 1) > 0 && b.resched?.by !== 'companion';
  const move = () => (b.status === 'confirmed' && Date.now() / 1000 >= moveUntil
    ? useStore.getState().showToast(`You can change the time up to ${FREE_CANCEL_HOURS} hours before. Send ${c.name} a message instead.`)
    : openReschedule(b.id));

  const video = isVideo(b.act);
  // From 15 minutes before an in-person meet-up, the meet code shows on the booking itself: the companion is paid with
  // it, so it's where the customer looks when they meet (the reminder push brings them here). First "I'm here" with a
  // quick selfie, then the code.
  const codeNow = b.status === 'confirmed' && !video && !!b.otp && Date.now() / 1000 >= b.startsAt - 15 * 60;
  const here = hasArrived(b, arrivedHere);
  // A video date whose booked time is over: the server settles it right then (no joining or cancelling any more).
  const ended = video && b.status === 'confirmed' && videoEnded(b);
  // A confirmed meet-up still to come shows as a ticket.
  const ticket = b.status === 'confirmed' && !ended;
  type Act = { label: string; fn: () => void; primary?: boolean };
  const again: Act = { label: 'Book again', fn: () => bookAgain(c.id) };
  const actions: Act[] = {
    // A video date happens in the app: no check-in or meet code, the call itself confirms it. In person, the safety
    // check-in has its own strip on the ticket.
    confirmed: ended ? [{ label: 'Message', fn: msg }]
      : video
      ? [{ label: 'Join video date', fn: () => joinVideoDate(b.id, b.startsAt), primary: true }, { label: 'Message', fn: msg }]
      : [
        { label: 'Meet code', fn: () => openSheet('otp', { otpFor: b.id }), primary: true },
        { label: 'Message', fn: msg },
      ],
    // A video date now: its own screen shows the answer as it comes.
    pending: b.instant
      ? [{ label: 'Cancel request', fn: cancel }, { label: 'See status', fn: () => router.push(`/instant/${b.id}`), primary: true }]
      : [
        { label: 'Message', fn: msg },
        { label: 'Cancel request', fn: cancel },
      ],
    // First the private “How did it go?” for the safety team, then the public review. A video date confirmed by the
    // call keeps its call open until the booked end, so you can get back in.
    completed: video && Date.now() / 1000 < b.endsAt
      ? [{ label: 'Message', fn: msg }, { label: 'Rejoin video date', fn: () => joinVideoDate(b.id, b.startsAt), primary: true }]
      : !b.feedback
      ? [again, { label: 'How did it go?', fn: () => useStore.getState().openFeedback(b.id), primary: true }]
      : b.reviewed
        ? [{ ...again, primary: true }]
        : [again, { label: 'Leave a review', fn: () => openSheet('review', { review: { bid: b.id, stars: 5, text: '' } }), primary: true }],
    cancelled: [again],
    rejected: [again],
    expired: [again],
    conflicted: [again],
  }[b.status];

  // What came back: all of it, all but ZeitMit's fee (cancelled once accepted), or part of a video date.
  const back = b.refunded ?? (b.pay === 'refunded' ? b.total : 0);
  const paidPart = eur((b.total - back) / 100);
  const pay = {
    held: {
      icon: 'lock', text: price + ' held by ZeitMit', bg: colors.lilac,
      sub: b.status === 'pending'
        ? (b.expiresAt ? `${c.name} has until ${untilLabel(b.expiresAt)} to accept, or it’s refunded in full` : 'Refunded in full if ' + c.name + ' declines')
        : ended ? 'The video date has ended. It’s being settled now.'
          : video ? `Goes to ${c.name} after the call. You pay only for the time they’re there.` : 'Released when ' + c.name + ' enters your meet code',
    },
    released: b.status === 'cancelled'
      ? { icon: 'circle-check', text: price + ' paid to ' + c.name, sub: video && b.cancelledBy === 'customer' && b.note?.startsWith('You didn’t join') ? 'Not refunded' : `Cancelled less than ${FREE_CANCEL_HOURS} hours before`, bg: colors.butter }
      : back > 0
        ? { icon: 'circle-check', text: `${paidPart} paid · ${eur(back / 100)} refunded`, sub: b.minutesPaid !== undefined ? `You paid for ${b.minutesPaid} of ${b.minutes} min` : 'Confirmed by your video call', bg: colors.mintSoft }
        : { icon: 'circle-check', text: price + ' released to ' + c.name, sub: video ? 'Confirmed by your video call' : 'Confirmed with meet code', bg: colors.mintSoft },
    refunded: back < b.total
      ? { icon: 'rotate-ccw', text: eur(back / 100) + ' refunded to you', sub: `The ${paidPart} service fee isn’t refundable once accepted. Back on your card in 3–5 days.`, bg: colors.butter }
      : { icon: 'rotate-ccw', text: price + ' refunded to you', sub: 'Back on your card in 3–5 days', bg: colors.butter },
  }[b.pay];

  // Where: with a look at the map while it's still to come.
  const placeRow = (
    <Row style={{ gap: 8, alignItems: 'flex-start' }}>
      <Icon name={video ? 'video' : 'map-pin'} size={15} color={colors.gray600} style={{ marginTop: 2 }} />
      <Txt size={14} numberOfLines={2} style={{ flex: 1 }} color={b.place || video ? colors.ink : colors.gray600}>{placeFor(b.act, b.place)}</Txt>
      {open && !video && b.place ? <TextButton label="Map" size={13} weight={700} underline onPress={() => void Linking.openURL(mapsUrl(b.place))} style={{ paddingVertical: 0 }} /> : null}
    </Row>
  );

  const codeBoxes = (
    <>
      {codeNow && !here ? (
        <View style={{ padding: 14, borderRadius: 14, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.mintSoft, gap: 10 }}>
          <Row style={{ justifyContent: 'space-between', gap: 8 }}>
            <Txt size={14} weight={700}>Your meet code</Txt>
            <Icon name="key-round" size={17} />
          </Row>
          <HereStatus b={b} other={c.name} />
          <ArrivalStep side="customer" bid={b.id} opensAt={b.startsAt - CODE_OPENS_HOURS * 3600} />
        </View>
      ) : null}
      {codeNow && here ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t(`Your meet code: ${b.otp!.split('').join(' ')}. Show it to ${c.name} when you meet.`)}
          onPress={() => openSheet('otp', { otpFor: b.id })}
          style={{ padding: 14, borderRadius: 14, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.mintSoft, gap: 10 }}
        >
          <Row style={{ justifyContent: 'space-between', gap: 8 }}>
            <Txt size={14} weight={700}>Your meet code</Txt>
            <Icon name="key-round" size={17} />
          </Row>
          <Row style={{ gap: 8 }}>
            {b.otp!.split('').map((d, i) => (
              <View key={i} style={{ flex: 1, height: 54, borderRadius: 12, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.sun, alignItems: 'center', justifyContent: 'center' }}>
                <H size={30} raw>{d}</H>
              </View>
            ))}
          </Row>
          <Txt size={14} color={colors.gray800}>{`Show it to ${c.name} when you meet.`}</Txt>
          <HereStatus b={b} other={c.name} />
        </Pressable>
      ) : null}
    </>
  );

  const buttons = (
    <Row style={{ gap: 10 }}>
      {actions.map((a) => (
        <Pressable
          key={a.label}
          accessibilityRole="button"
          onPress={a.fn}
          style={({ pressed }) => ({ flex: a.primary ? 1.3 : 1, minHeight: 46, borderRadius: 14, borderWidth: 2, borderColor: colors.ink, backgroundColor: a.primary ? colors.ink : colors.white, alignItems: 'center', justifyContent: 'center', transform: [{ scale: pressed ? 0.97 : 1 }] })}
        >
          {/* Long labels (German, small phones) take two lines rather than being cut. */}
          <Txt size={narrow ? 13 : 14} weight={700} color={a.primary ? colors.white : colors.ink} numberOfLines={2} align="center" style={{ paddingHorizontal: 6 }}>{a.label}</Txt>
        </Pressable>
      ))}
    </Row>
  );

  const footer = (
    <>
      {b.status === 'confirmed' && !ended ? (
        <Txt size={12} color={colors.gray600}>
          {freeNow ? `Cancel by ${whenShort(freeUntil)} to get ${eur((b.total - (b.fee ?? 0)) / 100)} back` : 'No refund if you cancel now'}
        </Txt>
      ) : null}
      {open && !ended && (canMove || b.status === 'confirmed') ? (
        <Row style={{ justifyContent: 'space-between', gap: 10, marginTop: -6 }}>
          {canMove ? <TextButton label="Change time" icon="calendar-clock" size={13} weight={700} onPress={move} style={{ paddingVertical: 6 }} /> : <View />}
          {b.status === 'confirmed' ? <TextButton label="Cancel booking" size={13} weight={700} color={colors.roseDeep} onPress={cancel} style={{ paddingVertical: 6 }} /> : null}
        </Row>
      ) : null}
    </>
  );

  if (ticket) {
    // The safety check-in for this meet-up: whether it runs, and one tap to start it (or to see it).
    const mine = !!checkin && checkin.startsAt === b.startsAt && checkin.otherName === c.name;
    return (
      <Enter>
        <Box shadow={4} style={{ borderRadius: 24 }}>
          <View style={{ backgroundColor: colors.ink, borderWidth: 2, borderColor: colors.ink, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16, gap: 12 }}>
            <Row style={{ gap: 12 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={t(`View ${c.name}’s profile`)} onPress={() => openProfile(c.id)} style={{ width: 50, height: 50, borderRadius: 16, borderWidth: 2, borderColor: colors.white, overflow: 'hidden' }}>
                <Photo hue={c.hue} url={c.photoUrl} />
              </Pressable>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={17} weight={700} color={colors.white} numberOfLines={1}>{c.name}</Txt>
                <Row style={{ gap: 5, marginTop: 2 }}>
                  <Icon name={AM[b.act].icon} size={14} color={SOFT} />
                  <Txt size={13} color={SOFT} numberOfLines={1} style={{ flexShrink: 1 }}>{AM[b.act].label}</Txt>
                </Row>
              </View>
              <Pill label={st.l} bg={colors.mint} fg={colors.ink} dot={st.dot} />
            </Row>
            <View>
              <H size={30} ls={-0.02} color={colors.sun}>{whenAt(b.startsAt)}</H>
              <Txt raw size={13} color={SOFT} style={{ marginTop: 2 }}>{`${t(inLabel(b.startsAt))} · ${b.time}–${b.end} · ${hours(b.dur)}`}</Txt>
            </View>
          </View>
          <View style={{ backgroundColor: colors.white, borderWidth: 2, borderTopWidth: 0, borderColor: colors.ink, borderBottomLeftRadius: 24, borderBottomRightRadius: 24, paddingHorizontal: 16, paddingTop: 18, paddingBottom: 12, gap: 12 }}>
            {/* The tear-off line of a ticket. */}
            <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 18, right: 18, borderTopWidth: 2, borderStyle: 'dashed', borderColor: colors.gray400 }} />
            <View pointerEvents="none" style={{ position: 'absolute', top: -13, left: -13, width: 24, height: 24, borderRadius: 999, backgroundColor: colors.sun, borderWidth: 2, borderColor: colors.ink }} />
            <View pointerEvents="none" style={{ position: 'absolute', top: -13, right: -13, width: 24, height: 24, borderRadius: 999, backgroundColor: colors.sun, borderWidth: 2, borderColor: colors.ink }} />
            {placeRow}
            <Row style={{ gap: 8, alignItems: 'flex-start' }}>
              <Icon name={pay.icon} size={15} color={colors.gray600} style={{ marginTop: 2 }} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={13} weight={700}>{pay.text}</Txt>
                <Txt size={12} color={colors.gray800}>{pay.sub}</Txt>
              </View>
            </Row>
            {b.note ? <Txt size={13} color={colors.gray600}>{b.note}</Txt> : null}
            {codeBoxes}
            {open && b.resched ? <ReschedBox bookingId={b.id} resched={b.resched} mine={b.resched.by === 'customer'} other={c.name} current={`${b.day} · ${b.time}–${b.end}`} /> : null}
            {buttons}
            {!video ? (
              <Row style={{ gap: 10, paddingVertical: 10, paddingLeft: 12, paddingRight: 10, borderRadius: 16, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.lilac }}>
                <View style={{ width: 36, height: 36, borderRadius: 12, borderWidth: 1.5, borderColor: colors.ink, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="shield-check" size={18} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt size={14} weight={700}>{mine ? 'Safety check-in · On' : 'Safety check-in · Off'}</Txt>
                  <Txt size={12} color={colors.gray800}>{mine ? (checkin!.nextDue ? `Next check-in at ${clockOf(checkin!.nextDue)}` : 'Running until the end') : 'Your trusted contact gets a live link'}</Txt>
                </View>
                <Pressable accessibilityRole="button" onPress={() => (mine ? openSheet('checkinShare') : openSheet('safety', { safety: { ...safety, bid: b.id, name: b.companionName } }))}
                  style={{ height: 36, paddingHorizontal: 12, borderRadius: 12, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
                  <Txt size={13} weight={700} color={colors.white}>{mine ? 'View' : 'Turn on'}</Txt>
                </Pressable>
              </Row>
            ) : null}
            {footer}
          </View>
        </Box>
      </Enter>
    );
  }

  return (
    <Enter>
      <Box shadow={4} style={{ backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, borderRadius: 24, padding: 16, gap: 14 }}>
        <Row style={{ gap: 12 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t(`View ${c.name}’s profile`)} onPress={() => openProfile(c.id)} style={{ width: 52, height: 52, borderRadius: 16, overflow: 'hidden' }}>
            <Photo hue={c.hue} url={c.photoUrl} />
          </Pressable>
          {/* The status shares the name's line, so the activity below gets the whole width. When both don't fit
              (small phones, long German labels, long names), the status moves under the name. */}
          <View style={{ flex: 1, minWidth: 0 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 8, rowGap: 4 }}>
              <Txt size={16} weight={700} style={{ flexShrink: 1 }}>{c.name}</Txt>
              <Pill label={b.reviewed ? 'Reviewed' : st.l} bg={st.bg} fg={st.fg} dot={st.dot} />
            </View>
            <Row style={{ gap: 5, marginTop: 2 }}>
              <Icon name={AM[b.act].icon} size={14} color={colors.gray600} />
              <Txt size={13} color={colors.gray600} numberOfLines={1} style={{ flexShrink: 1 }}>{AM[b.act].label}</Txt>
            </Row>
          </View>
        </Row>

        <View style={{ paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.cream, gap: 10 }}>
          <Row style={{ gap: 8, alignItems: 'flex-start' }}>
            <Icon name="calendar" size={15} color={colors.gray600} style={{ marginTop: 2 }} />
            <Txt size={14} numberOfLines={2} style={{ flex: 1 }}>{b.day} · {b.time}–{b.end} · {hours(b.dur)}</Txt>
          </Row>
          {placeRow}
          <Row style={{ gap: 8 }}>
            <Icon name="receipt" size={15} color={colors.gray600} />
            <Txt size={14} weight={600} numberOfLines={1}>{price} <Txt size={14} color={colors.gray600}>incl. service fee</Txt></Txt>
          </Row>
        </View>

        <Row style={{ gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 14, borderWidth: 2, borderColor: colors.ink, backgroundColor: pay.bg }}>
          <Icon name={pay.icon} size={18} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt size={13} weight={700}>{pay.text}</Txt>
            <Txt size={12} color={colors.gray800}>{pay.sub}</Txt>
          </View>
        </Row>

        {b.note ? <Txt size={13} color={colors.gray600} style={{ marginTop: -4 }}>{b.note}</Txt> : null}
        {codeBoxes}
        {open && b.resched ? <ReschedBox bookingId={b.id} resched={b.resched} mine={b.resched.by === 'customer'} other={c.name} current={`${b.day} · ${b.time}–${b.end}`} /> : null}
        {buttons}
        {footer}
      </Box>
    </Enter>
  );
}
