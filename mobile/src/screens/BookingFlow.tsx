import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Pressable, ScrollView, TextInput, View, type ScrollViewInstance } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, font, shadows } from '../theme';
import { AM, boundariesOf, BSTEPS, eur, isVideo, kindOf, kindsOf, lengthLabel, MAX_MINUTES, MIN_MINUTES, noticeLabel, placeFor, placeOr, rateWithFee, ROM, slotDay, type ActId, type Kind } from '../data';
import { daysOf, deadlineFor, earliestNow, firstStart, freeFrom, otherZone, timeOf, useAvailability } from '../lib/avail';
import { cityOf } from '../lib/tz';
import { localAt, untilLabel, whenAt } from '../lib/dates';
import { useStore } from '../store';
import { goBack, toBookings } from '../nav';
import { Icon } from '../ui/Icon';
import { Box, Confetti, Enter, H, Ring, Row, Txt, Photo } from '../ui/primitives';
import { DayBar, DayStrip, LengthPicker, spanText, StartPicker } from '../ui/TimePicker';
import { CircleButton, PrimaryButton, TextButton, Unavailable, useKeyboardShown, useTopPad } from '../ui/common';
import { t } from '../i18n';
import { Ambient, Sparkle } from '../ui/playful';

const TILES = [colors.peach, colors.lilac, colors.blush, colors.mintSoft, colors.sky, colors.butter];

/** `start`: unix; `minutes`: the length. */
type Draft = { act: ActId | null; date: string | null; start: number | null; minutes: number | null; place: string; note: string; agree: boolean };

/** Booking details not sent yet, per companion, while the app runs. */
const drafts = new Map<string, Draft>();

export default function BookingFlow() {
  const params = useLocalSearchParams<{ cid: string; date?: string; quick?: string; kind?: string }>();
  const c = useStore((s) => s.byId[params.cid]);
  const listLoaded = useStore((s) => !s.loading);
  // Free time updates live while you book: a booking confirmed or cancelled meanwhile shows up at once.
  const { a, reload } = useAvailability(c ? params.cid : undefined);
  // The link may ask for one kind (a profile's "Next free" or day strip); otherwise the activity picked decides.
  const asked: Kind | null = params.kind === 'video' || params.kind === 'meet' ? params.kind : null;
  const offered = c ? kindsOf(c.acts) : [];
  const acts = c ? (asked && offered.includes(asked) ? c.acts.filter((x) => kindOf(x) === asked) : c.acts) : [];
  const [busy, setBusy] = useState(false);
  const top = useTopPad();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardShown();
  // One activity to choose from (a video date, or a companion with one activity): it's picked, so the steps start at the day.
  const oneAct = acts.length === 1;
  const [step, setStep] = useState(oneAct && params.quick !== '1' ? 2 : 1);
  // Quick booking: the companion's next free time, booked on one page (activity, length, pay). "Pick another time"
  // switches to the step-by-step flow.
  const [quick, setQuick] = useState(params.quick === '1');
  const [done, setDone] = useState(false);
  // Unsent details come back if you went back to check the profile (kept while the app runs; you agree again).
  const [b, setB] = useState<Draft>(() => {
    const saved = drafts.get(params.cid);
    if (saved) return { ...saved, ...(params.date ? { date: params.date, start: null } : {}), agree: false };
    return { act: null, date: params.date ?? null, start: null, minutes: null, place: '', note: '', agree: false };
  });
  const upd = (o: Partial<Draft>) => setB((x) => ({ ...x, ...o }));
  const kind: Kind = b.act ? kindOf(b.act) : (asked && offered.includes(asked) ? asked : offered[0] ?? 'meet');
  const free = a?.kinds[kind] ?? null;
  const minLen = free?.min ?? MIN_MINUTES[kind];
  const maxLen = free?.max ?? MAX_MINUTES;
  // Another kind of activity can have other free time: the picked start goes (quietly), the day stays. It also has
  // other boundaries, so agreeing to them starts over.
  const pickAct = (x: ActId) => upd(kindOf(x) === kind ? { act: x } : { act: x, start: null, minutes: null, agree: false });
  const [booked, setBooked] = useState<{ expiresAt?: number } | null>(null);
  useEffect(() => {
    if (booked) drafts.delete(params.cid);
    else drafts.set(params.cid, b);
  }, [b, booked, params.cid]);
  const days = a ? daysOf(a, kind, minLen) : [];
  const day = days.find((d) => d.date === b.date);
  // How long a booking from the picked start can be: up to the next booking, closed or blocked time, at most 8 hours.
  const room = a && free && b.start !== null && b.start >= earliestNow(a, kind) && b.start < a.latest ? Math.min(maxLen, freeFrom(free.open, b.start)) : 0;
  const fits = room >= minLen;

  // A checkout left unpaid earlier: close it before trying again.
  useEffect(() => {
    if (useStore.getState().pendingCheckout?.cid === params.cid) void useStore.getState().releaseCheckout().then(() => reload());
  }, [params.cid, reload]);

  // Someone else was just confirmed for the picked time, or the companion changed their hours: say so and step back.
  // Quiet while your own payment runs and just after it.
  const quiet = useRef(0);
  const lost = !!a && b.start !== null && !busy && !done && (!fits || (!!b.minutes && b.minutes > room));
  useEffect(() => {
    if (quick || !lost || !c || Date.now() < quiet.current) return;
    const { showToast } = useStore.getState();
    const at = timeOf(b.start!);
    if (!fits) {
      showToast(`${at} isn’t available any more. Pick another time.`);
      upd({ start: null });
      if (step > 2) setStep(2);
    } else {
      showToast(`From ${at}, ${c.name} is now only free for ${lengthLabel(room)}. Pick a shorter time.`);
      upd({ minutes: null });
      if (step > 2) setStep(2);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lost]);

  // Quick booking always takes the next free start. When someone else is confirmed for it (or the companion changes
  // their hours), it moves to the next one at once, and says so.
  const next = a ? firstStart(a, kind, minLen) : null;
  const shown = useRef<number | null | undefined>(undefined);
  useEffect(() => {
    if (!quick || !a || !c || busy || done) return;
    const was = shown.current;
    if (was !== undefined && was === next) return;
    shown.current = next;
    const room0 = next !== null && free ? Math.min(maxLen, freeFrom(free.open, next)) : 0;
    setB((x) => ({ ...x, date: next !== null ? localAt(next).date : null, start: next, minutes: next !== null ? Math.min(x.minutes ?? minLen, room0) : x.minutes }));
    if (was && Date.now() >= quiet.current) {
      useStore.getState().showToast(next !== null ? `${timeOf(was)} isn’t free any more. Next free: ${whenAt(next)}.` : `${timeOf(was)} isn’t free any more, and ${c.name} has nothing else free this week.`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quick, a, next, busy, done, c?.id]);
  // One activity on offer (or one of the kind asked for, like video dates): it's the one.
  useEffect(() => {
    if (acts.length === 1 && !b.act) {
      upd({ act: acts[0] });
      if (!quick && step === 1) setStep(2);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c?.id, acts.length]);
  // The day picked (from a profile's day strip) has nothing free for this length: no day picked.
  useEffect(() => {
    if (a && b.date && !quick && step === 2 && day && !day.starts.length) upd({ date: null, start: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a, b.date, step]);
  // No day picked yet: the When step opens on the first day with free time, so its start times show at once.
  useEffect(() => {
    if (quick || step !== 2 || !a || b.date) return;
    const first = days.find((d) => d.starts.length);
    if (first) upd({ date: first.date, start: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a, b.date, step, quick]);
  // Each step opens at its top, with its title in view (all steps share one scroll view).
  const scroller = useRef<ScrollViewInstance>(null);
  useEffect(() => {
    scroller.current?.scrollTo({ y: 0, animated: false });
  }, [step]);
  if (!c && listLoaded) return <Unavailable title="This companion isn’t available" body="They may have paused or removed their profile." />;
  if (!c) return <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={colors.ink} /></View>;

  // Priced by the minute, in cents, as the server does: rate × minutes ÷ 60, plus the 10% fee.
  const sub = b.minutes ? Math.round((c.rate * 100 * b.minutes) / 60) : 0;
  const fee = Math.round(sub * 0.1);
  const credit = useStore.getState().user?.credit ?? 0;
  const creditUse = b.minutes ? Math.min(credit, sub + fee) : 0;
  const total = b.minutes ? eur((sub + fee - creditUse) / 100) : '—';
  const isDateAct = !!b.act && ROM.includes(b.act);
  const okLength = !!b.minutes && b.minutes >= minLen && b.minutes <= room;
  // A date in person needs a meeting place (the companion sees it before accepting); a video date happens in the app.
  const placeOk = kind === 'video' || b.place.trim().length >= 3;
  const valid = quick
    ? !!b.act && fits && okLength && placeOk && (!isDateAct || b.agree)
    : [!!b.act, fits && okLength, true, placeOk, true, !isDateAct || b.agree][step - 1];
  // Four steps: the activity, the day with start and length, the place (a video date happens in the app, so it's just
  // the note there) and the review. Steps 3 and 5 were once pages of their own.
  const video = !!b.act && isVideo(b.act);
  const order = [1, 2, 4, 6].filter((n) => n !== 1 || !oneAct);
  const stepLabel = step === 4 ? (video ? BSTEPS[4] : 'Place & note') : BSTEPS[step - 1];
  const at = order.indexOf(step);
  const payNow = quick || step === 6;
  const pillOf = (n: number) => (n === 1 ? 'Activity' : n === 2 ? 'When' : n === 4 ? (video ? 'Note' : 'Place') : 'Pay');
  const deadline = b.start !== null ? deadlineFor(b.start, kind) : null;
  const zone = otherZone(a);

  const go = () => {
    if (!valid) return;
    if (!quick && step < 6) return setStep(order[at + 1] ?? step + 1);
    if (busy) return;
    setBusy(true);
    void useStore.getState()
      .addBooking({ cid: c.id, act: b.act!, startsAt: b.start!, minutes: b.minutes!, place: b.place.trim(), note: b.note, boundariesAgreed: b.agree })
      .then((bk) => {
        if (bk) {
          setBooked({ expiresAt: bk.expiresAt });
          setDone(true);
        } else {
          quiet.current = Date.now() + 4000;
          void reload();
        }
        setBusy(false);
      });
  };
  const back = () => (!quick && at > 0 ? setStep(order[at - 1]) : goBack());
  const close = () => goBack();
  const dayLabel = b.start !== null ? slotDay(localAt(b.start).date, 9).full : '—';
  const when = b.start !== null ? (b.minutes ? spanText(b.start, b.minutes, day?.dst) : timeOf(b.start, day?.dst)) : '—';
  const durLabel = b.minutes ? lengthLabel(b.minutes) : '—';
  const actLabel = b.act ? AM[b.act].label : '—';
  const until = untilLabel(booked?.expiresAt ?? deadline ?? 0);
  // The bar at the bottom sums up the plan so far: the activity on the first step, then the day and time.
  const summary = !quick && step === 1
    ? (b.act ? t(actLabel) : t('Pick an activity'))
    : !quick && step === 4 && !placeOk
      ? t('Add a meeting place to continue')
      : b.start !== null ? `${dayLabel} · ${when}` : b.date ? slotDay(b.date, 9).full : t('Pick a day and time');

  if (done) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.sun, alignItems: 'center', justifyContent: 'center', paddingTop: 56, paddingHorizontal: 24, paddingBottom: 40, gap: 8 }}>
        <Ambient kind="light" />
        <Sparkle size={24} color={colors.pink} style={{ position: 'absolute', top: 120, left: 48 }} />
        <Sparkle size={16} color={colors.ink} style={{ position: 'absolute', top: 96, right: 64 }} />
        <View style={{ width: 104, height: 104, marginBottom: 16, alignItems: 'center', justifyContent: 'center' }}>
          <Ring size={100} color={colors.pink} />
          <Confetti />
          <Enter kind="pop" style={[{ width: 104, height: 104, borderRadius: 999, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }, shadows.button]}>
            <Enter kind="pop" delay={260}>
              <Icon name="check" size={48} color={colors.sun} />
            </Enter>
          </Enter>
        </View>
        {/* Every booking is a request: it's confirmed once the companion accepts. */}
        <Enter kind="rise" delay={320}><H size={34} ls={-0.03} align="center">Paid & request sent</H></Enter>
        <Enter kind="rise" delay={420}>
          <Txt size={17} color={colors.gray600} align="center">
            {video
              ? `You paid ${total}. ${c.name} has until ${until} to accept. Once they do, join from Bookings from 10 minutes before the start. ZeitMit holds the money until the video date ends. If they decline or don’t accept in time, you get a full refund.`
              : `You paid ${total}. ZeitMit holds it safely until you meet. ${c.name} has until ${until} to accept. If they decline or don’t accept in time, you get a full refund.`}
          </Txt>
        </Enter>
        <Enter kind="rise" delay={540} style={{ width: '100%' }}>
        <Box shadow={4} fit style={{ width: '100%', marginTop: 16, padding: 16, borderRadius: 24, backgroundColor: colors.white, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
          <View style={{ width: 48, height: 48, borderRadius: 999, overflow: 'hidden' }}><Photo hue={c.hue} url={c.photoUrl} /></View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt size={17} weight={700}>{actLabel} · {durLabel}</Txt>
            <Txt size={13} color={colors.gray600}>{dayLabel} · {when}</Txt>
          </View>
          <Txt size={17} weight={700}>{total}</Txt>
        </Box>
        </Enter>
        <Enter kind="fade" delay={700}><Txt size={13} color={colors.gray600} align="center">Free cancellation until it’s accepted. After that, the service fee isn’t refundable.</Txt></Enter>
        <View style={{ width: '100%', gap: 8, marginTop: 16 }}>
          <PrimaryButton label="View in Bookings" onPress={() => toBookings('pending')} />
          <View style={{ alignItems: 'center' }}>
            <TextButton label="Back to Discover" onPress={() => router.dismissTo('/')} style={{ minHeight: 48 }} />
          </View>
        </View>
      </View>
    );
  }

  const zoneNote = zone ? (
    <Row style={{ gap: 8, marginTop: 8, alignItems: 'flex-start' }}>
      <Icon name="globe" size={16} color={colors.gray600} />
      <Txt size={13} color={colors.gray600} style={{ flex: 1 }}>{`Times are in your time zone. ${c.name}’s hours are set in ${cityOf(zone)} time.`}</Txt>
    </Row>
  ) : null;
  // How long, in one place for both ways of booking: the common lengths with their price (fee included), any other length,
  // and how long they're free from the start picked.
  const lengthPart = b.start !== null && fits ? (
    <View>
      <Row style={{ justifyContent: 'space-between', gap: 8 }}>
        <Txt kind="display" weight={700} size={22} ls={-0.02}>How long?</Txt>
        {b.minutes ? <EndsChip start={b.start} minutes={b.minutes} dst={day?.dst} /> : null}
      </Row>
      <Txt size={13} color={colors.gray600} style={{ marginBottom: 16 }}>{`${eur(rateWithFee(c.rate))} per hour incl. fee, charged by the minute.`}</Txt>
      <LengthPicker video={kind === 'video'} minutes={b.minutes} min={minLen} max={room} rate={c.rate} onChange={(m) => upd({ minutes: m })}
        note={`Up to ${lengthLabel(room)} from ${timeOf(b.start, day?.dst)}.`} />
    </View>
  ) : null;

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Ambient kind="sun" />
      <Row style={{ paddingTop: top, paddingHorizontal: 24, gap: 8 }}>
        <CircleButton icon="chevron-left" label="Back" onPress={back} />
        <View style={{ flex: 1, minWidth: 0, alignItems: 'center' }}>
          <Row style={{ gap: 8, maxWidth: '100%' }}>
            <View style={{ width: 32, height: 32, borderRadius: 999, overflow: 'hidden' }}><Photo hue={c.hue} url={c.photoUrl} /></View>
            <Txt size={17} weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>Book {c.name}</Txt>
          </Row>
          {quick ? <Txt size={13} color={colors.gray600} numberOfLines={1} style={{ marginTop: 2 }}>{kind === 'video' ? 'Video date' : 'Next free time'}</Txt> : null}
        </View>
        <CircleButton icon="x" label="Close" onPress={close} />
      </Row>
      {/* The steps by name, the ones done ticked off. Read out as one line ("Step 2 of 4 · Date & time"). */}
      {!quick ? (
        <View accessible accessibilityRole="progressbar" accessibilityLabel={t(`Step ${at + 1} of ${order.length} · ${stepLabel}`)} accessibilityValue={{ min: 1, max: order.length, now: at + 1 }}
          style={{ flexDirection: 'row', gap: 8, paddingTop: 16, paddingHorizontal: 24 }}>
          {order.map((n, i) => {
            const past = i < at, cur = i === at;
            return (
              <View key={n} style={{ flex: 1, minWidth: 0, gap: 8 }}>
                <View style={{ height: 8, borderRadius: 4, backgroundColor: past ? colors.ink : cur ? colors.pink : 'rgba(17,17,17,.1)' }} />
                <Txt raw size={13} weight={cur ? 700 : 500} numberOfLines={1} color={past || cur ? colors.ink : colors.gray600}>{t(pillOf(n))}</Txt>
              </View>
            );
          })}
        </View>
      ) : null}

      <ScrollView ref={scroller} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 24, paddingBottom: 24 }}>
        {quick && (
          <>
            <Box style={{ padding: 24, borderRadius: 32, backgroundColor: colors.mintSoft, gap: 4 }}>
              <Row style={{ gap: 8 }}>
                <View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: b.start !== null ? colors.greenDot : colors.gray400 }} />
                <Txt size={13} weight={700} color={colors.green}>{b.start !== null ? (kind === 'video' ? 'Next free video date' : 'Next free') : !a ? 'Checking…' : 'Nothing free this week'}</Txt>
              </Row>
              {b.start !== null ? <H size={22} ls={-0.02}>{whenAt(b.start)}</H> : null}
              <Txt size={13} color={colors.gray600}>
                {b.start !== null ? `${c.name} is free for up to ${lengthLabel(room)} from then.` : !a ? ' ' : 'Try again later: times free up when bookings are cancelled.'}
              </Txt>
              {b.start !== null && deadline ? (
                <Row style={{ gap: 8, marginTop: 4, alignItems: 'flex-start' }}>
                  <Icon name="hourglass" size={16} color={colors.green} />
                  <Txt size={13} weight={700} color={colors.green} style={{ flex: 1 }}>{`${c.name} has until ${untilLabel(deadline)} to accept, or you get a full refund.`}</Txt>
                </Row>
              ) : null}
            </Box>
            {zoneNote}
            <Txt kind="display" weight={700} size={22} ls={-0.02} style={{ marginTop: 32, marginBottom: 16 }}>What would you like to do?</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {acts.map((x) => {
                const on = b.act === x;
                return (
                  <Pressable key={x} accessibilityRole="radio" aria-checked={on} onPress={() => pickAct(x)}
                    style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, paddingHorizontal: 16, borderRadius: 999, backgroundColor: on ? colors.ink : colors.white }, on ? shadows.button : shadows.soft]}>
                    <Icon name={AM[x].icon} size={20} color={on ? colors.white : colors.ink} />
                    <Txt size={17} weight={700} color={on ? colors.white : colors.ink}>{AM[x].label}</Txt>
                  </Pressable>
                );
              })}
            </View>
            {lengthPart ? <View style={{ marginTop: 32 }}>{lengthPart}</View> : null}
            {kind === 'video' ? (
              <Row style={{ marginTop: 16, gap: 8 }}>
                <Icon name="video" size={16} color={colors.gray600} />
                <Txt size={13} color={colors.gray600}>Video call in the app</Txt>
              </Row>
            ) : (
              <View style={{ marginTop: 32 }}>
                <PlaceField value={b.place} onChange={(v) => upd({ place: v })} area={c.area} name={c.name} />
              </View>
            )}
            {/* What's refundable, before paying with one tap (the step-by-step flow says it on its last step). */}
            {fits && b.minutes ? (
              <Row style={{ marginTop: 16, gap: 8, alignItems: 'flex-start' }}>
                <Icon name="rotate-ccw" size={16} color={colors.gray600} />
                <Txt size={13} color={colors.gray600} style={{ flex: 1 }}>
                  {video
                    ? `Once ${c.name} accepts, the ${eur(fee / 100)} service fee isn’t refundable. If they’re not in the call for all of it, you pay only for the time they were.`
                    : `Once ${c.name} accepts, the ${eur(fee / 100)} service fee isn’t refundable.`}
                </Txt>
              </Row>
            ) : null}
            {fits && b.minutes ? <NoWithdrawal /> : null}
            {isDateAct ? <Boundaries c={c} kind={kind} agree={b.agree} onToggle={() => upd({ agree: !b.agree })} /> : null}
            <TextButton label="Pick another time" icon="calendar" onPress={() => { setQuick(false); setStep(b.act || oneAct ? 2 : 1); }} style={{ alignSelf: 'center', marginTop: 16, minHeight: 48 }} />
          </>
        )}
        {!quick && step === 1 && (
          <>
            <StepTitle title="What would you like to do?" sub={`${c.name} offers these activities.`} />
            <View style={{ gap: 8 }}>
              {acts.map((x, i) => {
                const on = b.act === x;
                return (
                  <Pressable key={x} accessibilityRole="radio" aria-checked={on} onPress={() => pickAct(x)} style={[{ flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 80, paddingVertical: 12, paddingLeft: 16, paddingRight: 16, borderRadius: 24, borderWidth: 2, borderColor: on ? colors.ink : 'transparent', backgroundColor: on ? colors.cream : colors.white }, shadows.soft]}>
                    <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: TILES[i % TILES.length], alignItems: 'center', justifyContent: 'center' }}><Icon name={AM[x].icon} size={20} /></View>
                    <View style={{ flex: 1 }}>
                      <Txt size={17} weight={700}>{AM[x].label}</Txt>
                      <Txt size={13} color={colors.gray600}>{AM[x].desc}</Txt>
                    </View>
                    <View style={{ width: 24, height: 24, borderRadius: 999, borderWidth: on ? 0 : 2, borderColor: colors.outline, backgroundColor: on ? colors.ink : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                      {on ? <Icon name="check" size={16} color={colors.sun} strokeWidth={3} /> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          </>
        )}

        {!quick && step === 2 && (
          <>
            <StepTitle title="When?" sub={free?.lead ? `${actLabel} · at least ${noticeLabel(free.lead)} ahead` : actLabel} />
            {!a ? (
              <Txt size={13} color={colors.gray600}>Loading availability…</Txt>
            ) : (
              <>
                <DayStrip days={days} selected={b.date} onPick={(d) => upd({ date: d, start: null })} />
                {zoneNote}
                {day && day.starts.length ? (
                  <>
                    <Box shadow={4} style={{ marginTop: 16, padding: 16, gap: 16, borderRadius: 24, backgroundColor: colors.white }}>
                      <Txt raw size={17} weight={700}>{slotDay(day.date, 9).full}</Txt>
                      <DayBar day={day} pick={b.start !== null && b.minutes && b.minutes <= room ? [b.start, b.start + b.minutes * 60] : null} />
                      <StartPicker day={day} value={b.start !== null && day.starts.includes(b.start) ? b.start : null} onPick={(u) => {
                        const r = Math.min(maxLen, freeFrom(free!.open, u));
                        upd({ start: u, minutes: b.minutes && b.minutes <= r ? b.minutes : r >= minLen ? minLen : null });
                      }} />
                    </Box>
                    {lengthPart ? <View style={{ marginTop: 32 }}>{lengthPart}</View> : null}
                  </>
                ) : (
                  <View style={{ marginTop: 24, padding: 24, borderRadius: 24, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.line }}>
                    <Txt size={13} color={colors.gray600} align="center">{days.some((d) => d.starts.length) ? 'Pick a day to see its free times.' : `${c.name} has nothing free in the next 7 days.`}</Txt>
                  </View>
                )}
              </>
            )}
          </>
        )}

        {!quick && step === 4 && (
          <>
            {!video ? (
              <>
                <StepTitle title="Where will you meet?" sub={`A public place. ${c.name} sees it with your request.`} />
                <PlaceField value={b.place} onChange={(v) => upd({ place: v })} area={c.area} name={c.name} />
                <Row style={{ marginTop: 16, gap: 16, padding: 16, borderRadius: 24, backgroundColor: colors.lilac, alignItems: 'center' }}>
                  <Icon name="shield-check" size={24} color={colors.violet} />
                  <Txt size={13} color={colors.gray800} style={{ flex: 1 }}>Always meet in a public place. ZeitMit never asks for your home address.</Txt>
                </Row>
              </>
            ) : null}
            {video
              ? <StepTitle title="Add a note" sub="Optional. Share what you have in mind." />
              : (
                <Row style={{ marginTop: 24, marginBottom: 8, justifyContent: 'space-between', alignItems: 'baseline', gap: 8 }}>
                  <Txt size={13} weight={700}>Add a note</Txt>
                  <Txt size={13} color={colors.gray600}>Optional</Txt>
                </Row>
              )}
            <Box shadow={3} style={{ borderRadius: 24 }}>
              <TextInput
                value={b.note}
                onChangeText={(v) => upd({ note: v.slice(0, 240) })}
                accessibilityLabel={t('Note')}
                placeholder={t(`Hi ${c.name}, I’d love to…`)}
                placeholderTextColor={colors.gray500}
                multiline
                textAlignVertical="top"
                style={[font('body'), inputReset, { height: 128, padding: 16, borderRadius: 24, backgroundColor: colors.white, fontSize: 17, lineHeight: 24 }]}
              />
            </Box>
            <Txt size={13} color={colors.gray600} align="right" style={{ marginTop: 8 }}>{b.note.length}/240</Txt>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {['First time doing this', 'Practising my German', 'Happy to follow your lead'].map((x, i) => (
                <Pressable key={x} accessibilityRole="button" onPress={() => upd({ note: ((b.note ? b.note + ' ' : '') + x + '.').slice(0, 240) })} style={[pill, { backgroundColor: TILES[i % TILES.length] }]}>
                  <Icon name="plus" size={16} />
                  <Txt size={13} weight={700}>{x}</Txt>
                </Pressable>
              ))}
            </View>
          </>
        )}

        {!quick && step === 6 && (
          <>
            <H size={34} ls={-0.03} style={{ marginBottom: 24 }}>Review your request</H>
            <Box shadow={4} style={{ backgroundColor: colors.white, borderRadius: 24, paddingVertical: 4, paddingHorizontal: 16 }}>
              <ReviewRow icon="sparkles" bg={colors.peach} label="Activity" value={actLabel} onEdit={() => setStep(1)} />
              <ReviewRow icon="calendar" bg={colors.sun} label="When" value={`${dayLabel} · ${when}`} onEdit={() => setStep(2)} />
              <ReviewRow icon="clock" bg={colors.sky} label="Duration" value={durLabel} onEdit={() => setStep(2)} />
              {video
                ? <ReviewRow icon="video" bg={colors.lilac} label="Where" value={placeFor(b.act!, '')} />
                : <ReviewRow icon="map-pin" bg={colors.lilac} label="Meeting place" value={placeOr(b.place.trim())} onEdit={() => setStep(4)} />}
              <ReviewRow icon="message-square-text" bg={colors.mintSoft} label="Note" value={b.note || 'No note added'} onEdit={() => setStep(4)} last />
            </Box>
            <Box shadow={4} style={{ marginTop: 16, backgroundColor: colors.white, borderRadius: 24, padding: 24, gap: 8 }}>
              <PriceRow l="Hourly rate" r={eur(c.rate)} />
              <PriceRow l={`${eur(c.rate)} × ${durLabel}`} r={eur(sub / 100)} />
              <PriceRow l="Service fee (10%)" r={eur(fee / 100)} />
              {creditUse ? <PriceRow l="Gift credit" r={'−' + eur(creditUse / 100)} /> : null}
              <View style={{ height: 0, marginVertical: 8, borderTopWidth: 2, borderStyle: 'dashed', borderColor: colors.line }} />
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt kind="display" weight={700} size={22}>Total payable</Txt>
                <Txt kind="display" weight={800} size={22}>{total}</Txt>
              </Row>
            </Box>
            {isDateAct ? <Boundaries c={c} kind={kind} agree={b.agree} onToggle={() => upd({ agree: !b.agree })} /> : null}
            <View style={{ marginTop: 16, gap: 8, padding: 24, borderRadius: 24, backgroundColor: colors.lilac }}>
              <Txt size={17} weight={700}>How payment works</Txt>
              <Row style={{ gap: 4, alignItems: 'flex-start' }}>
                <FlowStep icon="user" bg={colors.white} label={'You pay\nnow'} />
                <Icon name="arrow-right" size={16} style={{ marginTop: 14 }} />
                <FlowStep icon="lock" bg={colors.sun} label={'ZeitMit\nholds it'} />
                <Icon name="arrow-right" size={16} style={{ marginTop: 14 }} />
                {video
                  ? <FlowStep icon="video" bg={colors.mint} label={`${c.name} gets it\nafter the call`} />
                  : <FlowStep icon="key-round" bg={colors.mint} label={`${c.name} gets it\nwith your code`} />}
              </Row>
              {deadline ? (
                <Row style={{ gap: 8, alignItems: 'flex-start' }}>
                  <Icon name="hourglass" size={16} />
                  <Txt size={13} color={colors.gray800} style={{ flex: 1 }}>{`${c.name} has until ${untilLabel(deadline)} to accept.`}</Txt>
                </Row>
              ) : null}
              <Row style={{ gap: 8, alignItems: 'flex-start' }}>
                <Icon name="rotate-ccw" size={16} />
                <Txt size={13} color={colors.gray800} style={{ flex: 1 }}>
                  {video
                    ? `Full refund if ${c.name} declines or doesn’t accept in time. Once they accept, the ${eur(fee / 100)} service fee isn’t refundable: you get the rest back if you cancel 24+ hours before or within 10 minutes after they accept, or if ${c.name} cancels or doesn’t join.`
                    : `Full refund if ${c.name} declines or doesn’t accept in time. Once they accept, the ${eur(fee / 100)} service fee isn’t refundable: you get the rest back if you cancel 24+ hours before or within 10 minutes after they accept, or if ${c.name} cancels.`}
                </Txt>
              </Row>
              <NoWithdrawal />
              {video ? (
                <Row style={{ gap: 8, alignItems: 'flex-start' }}>
                  <Icon name="video" size={16} />
                  <Txt size={13} color={colors.gray800} style={{ flex: 1 }}>{`If ${c.name} isn’t in the call for all of it, you pay only for the time they were.`}</Txt>
                </Row>
              ) : null}
            </View>
          </>
        )}
      </ScrollView>

      {/* A floating glass bar, in the flow so the keyboard lifts it. */}
      <View style={[{ marginTop: 8, marginHorizontal: 16, marginBottom: keyboard ? 8 : Math.max(16, insets.bottom), padding: 8, paddingLeft: 24, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.94)', gap: 8 }, shadows.float]}>
        <Row style={{ gap: 16, minHeight: 56 }}>
          {/* The plan so far and the total (or the hourly price, fee included, before a length is picked). The total keeps
              room for itself; on small phones a long button label (German) wraps instead. */}
          <View style={{ flex: 1, minWidth: 84 }}>
            <Txt raw size={13} color={colors.gray600} numberOfLines={1}>{summary}</Txt>
            <Row style={{ gap: 4, alignItems: 'baseline' }}>
              <H size={22} ls={-0.02}>{b.minutes ? total : `${eur(rateWithFee(c.rate))}/h`}</H>
              <Txt size={13} color={colors.gray600} numberOfLines={1} style={{ flexShrink: 1 }}>incl. fee</Txt>
            </Row>
          </View>
          {!payNow ? <PrimaryButton label={step === 4 && video && !b.note.trim() ? 'Skip for now' : 'Continue'} icon={valid && !busy ? 'arrow-right' : undefined} dim={!valid || busy} onPress={go} style={{ paddingHorizontal: 24, flexShrink: 1, flexDirection: 'row-reverse' }} /> : null}
        </Row>
        {/* Paying: the button gets the whole width (its label is long, more so in German). */}
        {payNow ? <PrimaryButton label={busy ? 'Sending…' : 'Pay & send request'} dim={!valid || busy} onPress={go} style={{ marginLeft: -16 }} /> : null}
      </View>
    </KeyboardAvoidingView>
  );
}

/** "Ends 11:00": when the booking ends, worked out from the start and length ("(next day)" after midnight). */
function EndsChip({ start, minutes, dst }: { start: number; minutes: number; dst?: boolean }) {
  const end = start + minutes * 60;
  const nextDay = localAt(end).date !== localAt(start).date && localAt(end).time !== '00:00';
  return (
    <Row style={[{ gap: 4, height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.sun, transform: [{ rotate: '3deg' }] }, shadows.sticker]}>
      <Icon name="clock" size={16} />
      <Txt raw size={13} weight={700}>{`${t(`Ends ${timeOf(end, dst)}`)}${nextDay ? ` ${t('(next day)')}` : ''}`}</Txt>
    </Row>
  );
}

const mapsUrl = (q: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

/**
 * Where they meet: a public place, required for a date in person (the companion sees it before accepting, and so does
 * the safety team). Ideas to start from, and a look at the map.
 */
function PlaceField({ value, onChange, area, name }: { value: string; onChange: (v: string) => void; area: string; name: string }) {
  const ideas = ['A café in ' + area, area + ' U-Bahn station exit', 'Museum or gallery lobby'];
  return (
    <View>
      <Row style={{ justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
        <Txt size={13} weight={700}>Meeting place</Txt>
        <View style={{ height: 24, paddingHorizontal: 8, borderRadius: 999, backgroundColor: colors.blush, justifyContent: 'center' }}>
          <Txt size={13} weight={700} color={colors.roseDeep}>Required</Txt>
        </View>
      </Row>
      <Box shadow={3} style={{ borderRadius: 16 }}>
        <Row style={{ height: 56, gap: 8, paddingLeft: 16, paddingRight: 4, borderRadius: 16, backgroundColor: colors.white, borderWidth: 2, borderColor: value.trim() ? colors.ink : 'transparent' }}>
          <Icon name="map-pin" size={20} />
          <TextInput value={value} onChangeText={(v) => onChange(v.slice(0, 160))} accessibilityLabel={t('Meeting place, required')} placeholder={t('e.g. Café at Paul-Lincke-Ufer')} placeholderTextColor={colors.gray500} style={[font('body'), inputReset, { flex: 1, fontSize: 17 }]} />
          {value ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('Clear meeting place')} onPress={() => onChange('')} style={{ width: 48, height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="x" size={20} color={colors.gray600} />
            </Pressable>
          ) : null}
        </Row>
      </Box>
      {value.trim().length >= 3 ? <TextButton label="Check on the map" icon="map" size={13} underline onPress={() => void Linking.openURL(mapsUrl(value.trim()))} style={{ alignSelf: 'flex-start', minHeight: 40 }} /> : null}
      <Txt size={13} color={colors.gray600} style={{ marginTop: 16 }}>{`Ideas near ${name}`}</Txt>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
        {ideas.map((x, i) => (
          <Pressable key={x} accessibilityRole="button" onPress={() => onChange(x)} style={[pill, { backgroundColor: [colors.peach, colors.lilac, colors.mintSoft][i % 3] }]}>
            <Icon name="plus" size={16} />
            <Txt size={13} weight={700}>{x}</Txt>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const inputReset = { paddingVertical: 0, color: colors.ink, outlineStyle: 'none' } as object;
const pill = { height: 40, paddingHorizontal: 16, borderRadius: 999, flexDirection: 'row' as const, alignItems: 'center' as const, gap: 4 };

/**
 * The companion's boundaries for a date, and "I'll respect these boundaries" (needed to book one). A video date has
 * its own (nothing physical happens on a call).
 */
function Boundaries({ c, kind, agree, onToggle }: { c: { name: string; ok: string[]; okVideo?: string[] }; kind: Kind; agree: boolean; onToggle: () => void }) {
  const bd = boundariesOf(c, kind);
  return (
    <View style={{ marginTop: 16, padding: 24, borderRadius: 24, backgroundColor: colors.blush, gap: 8 }}>
      <Row style={{ gap: 8 }}>
        <Icon name={kind === 'video' ? 'video' : 'heart'} size={16} />
        <Txt size={17} weight={700} style={{ flex: 1 }}>{kind === 'video' ? `${c.name}’s video date boundaries` : `${c.name}’s boundaries`}</Txt>
      </Row>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
        {(bd.ok.length ? bd.ok : [bd.none]).map((o) => <BoundaryChip key={o} label={o} icon="check" color={colors.greenDeep} />)}
        {bd.no.map((o) => <BoundaryChip key={o} label={o} icon="x" color={colors.redDeep} />)}
      </View>
      <Pressable accessibilityRole="checkbox" aria-checked={agree} onPress={onToggle} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48 }}>
        <View style={{ width: 24, height: 24, borderRadius: 8, borderWidth: 2, borderColor: agree ? colors.roseDeep : colors.outline, backgroundColor: agree ? colors.roseDeep : colors.white, alignItems: 'center', justifyContent: 'center' }}>
          {agree ? <Icon name="check" size={16} color={colors.white} strokeWidth={3} /> : null}
        </View>
        <Txt size={17} weight={700}>I’ll respect these boundaries</Txt>
      </Pressable>
    </View>
  );
}

export function StepTitle({ title, sub }: { title: string; sub?: string }) {
  return (
    <>
      <H size={34} ls={-0.03} style={{ marginBottom: sub ? 4 : 24 }}>{title}</H>
      {sub ? <Txt size={13} color={colors.gray600} style={{ marginBottom: 24 }}>{sub}</Txt> : null}
    </>
  );
}

/** `onEdit` left out: the value can't be changed (a video date's "Video call in the app"). */
function ReviewRow({ icon, bg, label, value, onEdit, last }: { icon: string; bg: string; label: string; value: string; onEdit?: () => void; last?: boolean }) {
  return (
    <Row style={{ gap: 16, minHeight: 72, paddingVertical: 8, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.hairline }}>
      <View style={{ width: 40, height: 40, borderRadius: 16, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={20} />
      </View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Txt size={13} color={colors.gray600}>{label}</Txt>
        <Txt size={17} weight={700} numberOfLines={2}>{value}</Txt>
      </View>
      {onEdit ? <TextButton label="Edit" size={13} onPress={onEdit} style={{ minHeight: 48, paddingHorizontal: 4 }} /> : null}
    </Row>
  );
}

const PriceRow = ({ l, r }: { l: string; r: string }) => (
  <Row style={{ justifyContent: 'space-between', gap: 8 }}>
    <Txt size={17} color={colors.gray600} style={{ flexShrink: 1 }}>{l}</Txt>
    <Txt size={17}>{r}</Txt>
  </Row>
);

// Long labels (German, small phones) wrap inside the chip instead of running past the card.
const BoundaryChip = ({ label, icon, color }: { label: string; icon: string; color: string }) => (
  <Row style={{ minHeight: 32, maxWidth: '100%', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 999, backgroundColor: colors.white, gap: 4 }}>
    <Icon name={icon} size={16} color={color} />
    <Txt size={13} color={color} style={{ flexShrink: 1 }}>{label}</Txt>
  </Row>
);

function FlowStep({ icon, bg, label }: { icon: string; bg: string; label: ReactNode }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', gap: 8 }}>
      <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name={icon} size={20} />
      </View>
      <Txt size={13} weight={700} align="center">{label}</Txt>
    </View>
  );
}

/**
 * Before paying: the law asks to say so when there is no right of withdrawal (a booking is a leisure activity on a set
 * date, § 312g (2) no. 9 BGB). The cancellation rules apply instead.
 */
function NoWithdrawal() {
  return (
    <Row style={{ marginTop: 8, gap: 8, alignItems: 'flex-start' }}>
      <Icon name="info" size={16} color={colors.gray600} />
      <Txt size={13} color={colors.gray600} style={{ flex: 1 }}>
        A booking is for a set date, so there’s no statutory right of withdrawal. The cancellation rules above apply.
      </Txt>
    </Row>
  );
}
