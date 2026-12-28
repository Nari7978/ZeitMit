import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { Pressable, View } from 'react-native';
import { colors } from '../../theme';
import { AM, eur, hours, isVideo, placeFor, videoEnded } from '../../data';
import { joinVideoDate } from '../../nav';
import { CODE_OPENS_HOURS, GALLERY_MIN, hueOf, useStore } from '../../store';
import { Icon } from '../../ui/Icon';
import { Box, H, PressBox, Row, Txt } from '../../ui/primitives';
import { PrimaryButton, SecondaryButton, TextButton } from '../../ui/common';
import { addDays, dateLabel, localAt, localToday } from '../../lib/dates';
import { actLine, CompShell, Initial } from './Shell';
import { AnswerBy } from './Requests';
import { locale } from '../../i18n';
import { feedbackDue, useFeedbackPopup } from '../../lib/feedbackPrompt';
import { usePushAccess } from '../../lib/push';
import { FreeNowCard } from './FreeNowCard';

/** The smallest payout (cents), as the server has it. */
const PAYOUT_MIN = 2000;

export default function Overview() {
  // Only what this screen shows (the whole store would redraw it on every change anywhere in the app).
  const comp = useStore((s) => s.comp);
  const status = useStore((s) => s.companionStatus);
  const first = useStore((s) => s.user?.first ?? '');
  const { openSheet, openFeedback, acceptRequest, declineRequest } = useStore.getState();
  const { requests, earnings, gallery, rating, reviews } = comp;
  const waiting = requests.filter((r) => !r.instant);
  const [how, setHow] = useState(false);
  // Redrawn every 30 seconds, so a video date leaves "now" when its booked time is over.
  const [, tick] = useState(0);
  useEffect(() => {
    const iv = setInterval(() => tick((n) => n + 1), 30000);
    return () => clearInterval(iv);
  }, []);
  const nowS = Date.now() / 1000;
  // An ended video date is settled right then: it isn't still to come, even before the server says it's done.
  const upcoming = comp.upcoming.filter((b) => !videoEnded(b, nowS));
  const next = upcoming[0];
  const held = earnings.held / 100;
  const live = status === 'approved';
  // Meet-ups happening now (the code can be entered from 2 hours before): enter the customer's code right here.
  const { done } = comp;
  // A video date stays here while its booked time runs, even once the call confirmed it, so you can get back in.
  const meeting = [
    ...upcoming.filter((b) => b.startsAt - nowS <= CODE_OPENS_HOURS * 3600),
    ...done.filter((b) => isVideo(b.act) && b.startsAt <= nowS && nowS < b.endsAt),
  ];
  // The latest meet-up that ended in the past week without the private “How did it go?” answered; it also pops up
  // once by itself.
  const ask = feedbackDue(comp.done);
  useFeedbackPopup('companion');
  // Requests and video date calls reach a companion's phone only with notifications on.
  const push = usePushAccess();

  // This week, from Monday: money earned (late cancellations paid to you count too) and meet-ups.
  const monday = (() => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime() / 1000; })();
  const week = comp.history.filter((b) => b.startsAt >= monday);
  const earned = week.filter((b) => b.pay === 'released').reduce((n, b) => n + b.payout, 0);
  const met = week.filter((b) => b.status === 'completed').length;
  const avail = Math.max(0, earnings.available);
  const canWithdraw = avail >= PAYOUT_MIN;
  const dayOf = (unix: number) => { const d = localAt(unix).date, today = localToday(); return d === today ? 'today' : d === addDays(today, 1) ? 'tomorrow' : dateLabel(d); };

  // What's left to do, in one list: the private "How did it go?" and photos customers swipe through.
  const todos: { key: string; icon: string; bg: string; title: string; sub: string; go: () => void }[] = [];
  if (ask) todos.push({ key: 'ask', icon: 'shield-check', bg: colors.lilac, title: `How did it go with ${ask.who.split(' ')[0]}?`, sub: 'Private: only the safety team sees it', go: () => openFeedback(ask.id) });
  if (status !== 'rejected' && gallery !== null && gallery < GALLERY_MIN) {
    const n = GALLERY_MIN - gallery;
    todos.push({ key: 'photos', icon: 'images', bg: colors.blush, title: n === 1 ? 'Add 1 more photo' : `Add ${n} more photos`, sub: 'Customers swipe through them on your profile', go: () => router.navigate('/companion/listing') });
  }

  return (
    <CompShell title={'Hi, ' + first}>
      {!live ? (
        <Row style={{ gap: 12, padding: 16, borderRadius: 20, backgroundColor: colors.amberSoft, alignItems: 'flex-start' }}>
          <Icon name="hourglass" size={20} color="#B37112" style={{ marginTop: 1 }} />
          <View style={{ flex: 1, gap: 4 }}>
            <Txt size={14} weight={700} color="#5E3D08">{status === 'rejected' ? 'Profile not approved' : 'Profile under review'}</Txt>
            <Txt size={13} lh={1.45} color="#7A5413">{status === 'rejected' ? 'You can update your answers and apply again.' : 'Usually 1–3 working days. Your profile isn’t public yet, so requests start once it’s approved.'}</Txt>
          </View>
        </Row>
      ) : null}
      {meeting.map((b) => {
        const first = b.who.split(' ')[0];
        // A video date is joined in the app; the call itself confirms it (no meet code).
        const video = isVideo(b.act);
        return (
          <Box key={b.id} shadow={4} shadowColor={colors.greenDeep} style={[card, { backgroundColor: colors.mintSoft }]}>
            <Row style={{ gap: 12 }}>
              <Initial who={b.who} hue={hueOf(b.customerId)} url={b.verifiedPhotoUrl ?? b.avatarUrl} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={16} weight={700}>
                  {video ? (b.startsAt <= nowS ? `Video date with ${first} now` : `Video date with ${first} at ${b.time}`) : b.startsAt <= nowS ? `Meeting ${first} now` : `Meeting ${first} at ${b.time}`}
                </Txt>
                <Txt size={13} lh={1.45} color={colors.gray800}>
                  {video ? 'Join from 10 minutes before the start, and stay for the whole booked time to be paid in full.' : 'Ask for their 4-digit meet code and enter it to get paid.'}
                </Txt>
              </View>
            </Row>
            {video ? (
              <PrimaryButton label="Join video date" icon="video" height={46} radius={12} size={14} shadowColor="transparent" onPress={() => joinVideoDate(b.id, b.startsAt)} />
            ) : (
              <PrimaryButton
                label="Enter meet code" icon="key-round" height={46} radius={12} size={14} shadowColor="transparent"
                onPress={() => openSheet('otpin', { otpIn: { uid: b.id, val: '', err: false, done: false, busy: false } })}
              />
            )}
          </Box>
        );
      })}
      {/* Requests waiting for an answer: they run out (then they're refunded), so they come first, answerable here. A
          video date "now" isn't among them: it rings full screen with its own 2-minute countdown and buttons. */}
      {waiting.slice(0, 3).map((r) => (
        <Box key={r.id} shadow={4} style={card}>
          <Row style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
            <View style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: 10, backgroundColor: colors.blush }}>
              <Txt size={12} weight={700} color={colors.roseDeep}>New request</Txt>
            </View>
            {r.expiresAt ? <AnswerBy until={r.expiresAt} /> : null}
          </Row>
          <Pressable accessibilityRole="button" onPress={() => router.navigate('/companion/requests')} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <Initial who={r.who} hue={hueOf(r.customerId)} url={r.verifiedPhotoUrl ?? r.avatarUrl} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Row style={{ gap: 6 }}>
                <Txt size={16} weight={700} numberOfLines={2} style={{ flexShrink: 1 }}>{r.who}</Txt>
                {r.customer?.verified ? <Icon name="badge-check" size={15} color={colors.green} /> : null}
              </Row>
              <Txt size={13} color={colors.gray600}>{actLine(r.act, r.dur)}</Txt>
              <Txt size={13} color={colors.gray600}>{r.day}{' · '}{r.time}–{r.end}</Txt>
            </View>
            <Icon name="chevron-right" size={18} color={colors.gray400} />
          </Pressable>
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end', gap: 10, paddingTop: 10, borderTopWidth: 1.5, borderTopColor: colors.hairline }}>
            <Txt size={13} color={colors.gray600} numberOfLines={1} style={{ flex: 1 }}>{placeFor(r.act, r.place)}</Txt>
            <Txt size={15} weight={700}>{`You earn ${eur(r.payout / 100)}`}</Txt>
          </Row>
          {r.resched ? (
            <TextButton label="A new time was suggested: open the request" size={13} weight={700} onPress={() => router.navigate('/companion/requests')} style={{ alignSelf: 'flex-start', paddingVertical: 4 }} />
          ) : (
            <Row style={{ gap: 8 }}>
              <SecondaryButton label="Decline" height={44} radius={12} style={{ flex: 1 }} onPress={() => void declineRequest(r.id)} />
              <PrimaryButton label="Accept" height={44} radius={12} size={14} shadowColor="transparent" style={{ flex: 1 }} onPress={() => void acceptRequest(r.id)} />
            </Row>
          )}
        </Box>
      ))}
      {waiting.length > 3 ? <TextButton label={`See all ${requests.length} requests`} icon="inbox" size={14} weight={700} onPress={() => router.navigate('/companion/requests')} style={{ alignSelf: 'center', paddingVertical: 6 }} /> : null}
      {push.access && push.access !== 'on' ? (
        <PressBox shadow={4} fx="push" onPress={() => void push.turnOn()} style={[card, { flexDirection: 'row', alignItems: 'center', gap: 14, backgroundColor: colors.butter }]}>
          <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="bell-ring" size={22} />
          </View>
          <View style={{ flex: 1 }}>
            <Txt size={15} weight={700}>Turn on notifications</Txt>
            <Txt size={13} lh={1.4} color={colors.gray800}>Without them you won’t hear about new requests or video date calls.</Txt>
          </View>
          <Icon name="chevron-right" size={18} color={colors.gray600} />
        </PressBox>
      ) : null}
      {next ? (
        <PressBox shadow={4} fx="push" onPress={() => router.navigate('/companion/calendar')} style={card}>
          <Txt size={13} weight={600} color={colors.gray600}>Next up</Txt>
          <Row style={{ gap: 12 }}>
            <Initial who={next.who} hue={hueOf(next.customerId)} url={next.verifiedPhotoUrl ?? next.avatarUrl} />
            <View style={{ flex: 1 }}>
              <Txt size={16} weight={700}>{next.who} · {AM[next.act].label}</Txt>
              <Txt size={13} color={colors.gray600}>{next.day} · {next.time}–{next.end} · {hours(next.dur)}</Txt>
            </View>
            <Icon name="chevron-right" size={18} color={colors.gray400} />
          </Row>
        </PressBox>
      ) : null}
      {live ? <FreeNowCard /> : null}

      <Box shadow={4} style={card}>
        <Row style={{ justifyContent: 'space-between', gap: 8 }}>
          <Txt size={15} weight={700}>This week</Txt>
          <TextButton label="Booking history" icon="history" size={13} weight={700} onPress={() => router.push('/history')} />
        </Row>
        <Row style={{ gap: 8, alignItems: 'stretch' }}>
          <WeekStat value={eur(earned / 100)} label="earned" bg={colors.mintSoft} />
          <WeekStat value={String(met)} label={met === 1 ? 'meet-up' : 'meet-ups'} bg={colors.butter} />
          <WeekStat
            value={rating ? new Intl.NumberFormat(locale(), { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(rating) : '–'}
            star={!!rating}
            label={rating ? (reviews === 1 ? '1 review' : `${reviews} reviews`) : 'No reviews yet'}
            bg={colors.lilac}
          />
        </Row>
      </Box>

      <Box shadow={4} style={card}>
        <Row style={{ justifyContent: 'space-between', gap: 8 }}>
          <Row style={{ gap: 8 }}>
            <Icon name="wallet" size={18} />
            <Txt size={15} weight={700}>Payouts</Txt>
          </Row>
          <TextButton label="How it works" icon="info" size={13} weight={700} onPress={() => setHow((x) => !x)} />
        </Row>
        <Row style={{ alignItems: 'flex-end', gap: 8, flexWrap: 'wrap' }}>
          <H size={30} ls={-0.03}>{eur(avail / 100)}</H>
          <Txt size={13} color={colors.gray600} style={{ marginBottom: 4 }}>ready to withdraw</Txt>
        </Row>
        {earnings.pending > 0 ? (
          <Txt size={13} color={colors.gray800}>{earnings.nextAvailableAt ? `${eur(earnings.pending / 100)} on the way · ready from ${dayOf(earnings.nextAvailableAt)}` : `${eur(earnings.pending / 100)} on the way`}</Txt>
        ) : null}
        {held > 0 ? <Txt size={13} color={colors.gray800}>{`${eur(held)} paid for bookings to come · yours when you meet`}</Txt> : null}
        {how ? (
          <View style={{ padding: 12, borderRadius: 14, backgroundColor: colors.cream }}>
            <Txt size={12} lh={1.5} color={colors.gray800}>You earn a booking’s money when you enter the customer’s 4-digit code at the meet-up, or when a video date ends. It can be withdrawn 2 days later, from €20.</Txt>
          </View>
        ) : null}
        {canWithdraw ? (
          <PrimaryButton label={`Withdraw ${eur(avail / 100)}`} icon="wallet" height={46} radius={12} size={14} weight={700} onPress={() => router.push('/payouts')} />
        ) : (
          <>
            <SecondaryButton label="Payouts and bank details" height={44} radius={12} size={14} onPress={() => router.push('/payouts')} />
            <Txt size={12} color={colors.gray600} align="center">You can withdraw from €20.</Txt>
          </>
        )}
      </Box>

      {todos.length ? (
        <Box shadow={4} style={[card, { gap: 0, paddingVertical: 10 }]}>
          <Txt size={15} weight={700} style={{ paddingBottom: 4 }}>{`To do · ${todos.length}`}</Txt>
          {todos.map((x, i) => (
            <Pressable key={x.key} accessibilityRole="button" onPress={x.go}
              style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: i ? 1 : 0, borderTopColor: colors.hairline, opacity: pressed ? 0.7 : 1 })}>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: x.bg, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={x.icon} size={19} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={14} weight={700}>{x.title}</Txt>
                <Txt size={12} lh={1.4} color={colors.gray600}>{x.sub}</Txt>
              </View>
              <Icon name="chevron-right" size={18} color={colors.gray600} />
            </Pressable>
          ))}
        </Box>
      ) : null}
    </CompShell>
  );
}

const card = { padding: 16, borderRadius: 20, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, gap: 12 };

/** A number for this week in a tinted tile: what you earned, meet-ups, your rating. */
function WeekStat({ value, label, bg, star }: { value: string; label: string; bg: string; star?: boolean }) {
  return (
    <View style={{ flex: 1, minWidth: 0, paddingVertical: 10, paddingHorizontal: 10, borderRadius: 14, backgroundColor: bg }}>
      <Row style={{ gap: 4 }}>
        <H size={20} ls={-0.02} numberOfLines={1} style={{ flexShrink: 1 }}>{value}</H>
        {star ? <Icon name="star" size={15} /> : null}
      </Row>
      <Txt size={12} color={colors.gray800} numberOfLines={2}>{label}</Txt>
    </View>
  );
}
