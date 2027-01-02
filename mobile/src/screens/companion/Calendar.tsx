import { Fragment, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Defs, Pattern, Rect } from 'react-native-svg';
import { router } from 'expo-router';
import { colors, shadows } from '../../theme';
import { AM, kindsOf, noticeLabel, placeFor, videoEnded, WEEK } from '../../data';
import { hueOf, useStore, type CompBooking } from '../../store';
import { addDays, dateLabel, localAt, localToday, localUnix, rangesText, weekdayOf } from '../../lib/dates';
import type { Range } from '../../lib/dates';
import { cityOf, offsetMin, TZ } from '../../lib/tz';
import { Icon } from '../../ui/Icon';
import { Box, Chip, H, Row, Txt } from '../../ui/primitives';
import { SecondaryButton, TextButton } from '../../ui/common';
import { CompShell, Initial } from './Shell';
import { StickerLabel } from '../../ui/playful';
import { UpcomingCard } from './UpcomingCard';
import { t } from '../../i18n';
import { openBookingChat } from '../../nav';

type Open = 'week' | 'notice' | 'dates' | 'rules' | null;
const card = { padding: 24, borderRadius: 32, backgroundColor: colors.white, gap: 16 };
const mins = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);

/**
 * The companion's calendar: the next 7 days at a glance (customers can book up to 7 days ahead), the chosen day's free
 * hours and bookings, what's coming up, and their hours (weekly hours, notice, dates with own hours, blocked time),
 * which open to edit.
 */
export default function Calendar() {
  // One calendar for in-person and video dates: each range of hours is open for both, or one of them.
  const offered = kindsOf(useStore((s) => s.comp.acts));
  const both = offered.length > 1;
  const cal = useStore((s) => s.comp.hours);
  const requests = useStore((s) => s.comp.requests);
  // An ended video date is settled right then, so it isn't listed as still to come.
  const up = useStore((s) => s.comp.upcoming).filter((u) => !videoEnded(u));
  const { openSheet, setCompanionTz, setNotice } = useStore.getState();
  const tz = cal?.tz ?? TZ;
  const today = localToday(tz);
  const [day, setDay] = useState(today);
  const [open, setOpen] = useState<Open>(null);
  const toggle = (k: Open) => setOpen((o) => (o === k ? null : k));
  const dates = (cal?.days ?? []).filter((d) => d.date >= today); // a date that just passed, with the app left open
  const blocks = (cal?.blocks ?? []).filter((x) => x.endsAt > Date.now() / 1000);
  // This phone is in another zone than the hours (travelling, or set up elsewhere): offer to use the phone's.
  const otherTz = tz !== TZ && offsetMin(Date.now() / 1000, tz) !== offsetMin(Date.now() / 1000, TZ);
  const week = Array.from({ length: 7 }, (_, i) => addDays(today, i));
  const shown = week.includes(day) ? day : today;

  const editDay = (d: number) => openSheet('hours', { hoursEdit: { day: d, date: null, off: false, busy: false, ranges: (cal?.week ?? []).filter((r) => r.day === d).map(({ from, to, kind }) => ({ from, to, kind })) } });
  // On a date that has hours, those; a new one starts tomorrow with that weekday's weekly hours.
  const editDate = (date?: string) => {
    const d = date ?? addDays(today, 1);
    const ex = dates.find((x) => x.date === d);
    const weekly = (cal?.week ?? []).filter((r) => r.day === weekdayOf(d)).map(({ from, to, kind }) => ({ from, to, kind }));
    openSheet('hours', { hoursEdit: { day: null, date: d, busy: false, off: ex ? !ex.ranges.length : false, ranges: ex?.ranges.length ? ex.ranges : weekly.length ? weekly : [{ from: '18:00', to: '22:00', kind: 'both' }] } });
  };
  // A new block starts at the next full hour, for an hour.
  const editBlock = (id?: string) => {
    const x = blocks.find((b) => b.id === id);
    if (x) {
      const s0 = localAt(x.startsAt, tz), e0 = localAt(x.endsAt, tz);
      return openSheet('block', { blockEdit: { id: x.id, date: s0.date, from: s0.time, until: e0.date, to: e0.time, note: x.note, busy: false } });
    }
    const start = Math.ceil(Date.now() / 3600000) * 3600;
    const s0 = localAt(start, tz), e0 = localAt(start + 3600, tz);
    openSheet('block', { blockEdit: { id: null, date: s0.date, from: s0.time, until: e0.date, to: e0.time, note: '', busy: false } });
  };
  const blockText = (x: { startsAt: number; endsAt: number }) => {
    const s0 = localAt(x.startsAt, tz), e0 = localAt(x.endsAt, tz);
    return s0.date === e0.date ? `${dateLabel(s0.date)} · ${s0.time}–${e0.time}` : `${dateLabel(s0.date)} ${s0.time} – ${dateLabel(e0.date)} ${e0.time}`;
  };

  // A date's hours: its own (none: a day off), else that weekday's.
  const own = (date: string) => dates.find((x) => x.date === date);
  const rangesOn = (date: string) => own(date)?.ranges ?? (cal?.week ?? []).filter((r) => r.day === weekdayOf(date));
  // Requests waiting for an answer and confirmed bookings on a date, by time.
  const bookingsOn = (date: string) => [
    ...requests.filter((r) => !r.instant && localAt(r.startsAt, tz).date === date).map((b) => ({ b, pending: true })),
    ...up.filter((u) => localAt(u.startsAt, tz).date === date).map((b) => ({ b, pending: false })),
  ].sort((x, y) => x.b.startsAt - y.b.startsAt);

  // Weekly hours in a line: days with the same hours together ("Tue, Thu, Sat 09:00–24:00 · Mon 09:00–12:00").
  const weekLine = (() => {
    const groups: { text: string; days: string[] }[] = [];
    WEEK.forEach((d, i) => {
      const r = (cal?.week ?? []).filter((x) => x.day === i);
      const text = r.length ? rangesText(r, both) : t('Not available');
      const g = groups.find((x) => x.text === text);
      if (g) g.days.push(t(d));
      else groups.push({ text, days: [t(d)] });
    });
    return groups.length === 1 ? `${t('Every day')} ${groups[0].text}` : groups.map((g) => `${g.days.join(', ')} ${g.text}`).join(' · ');
  })();
  const noticeLine = cal ? offered.map((k) => (both ? `${t(k === 'video' ? 'Video dates' : 'In person')}: ` : '') + t(noticeLabel(cal.notice[k] * 60))).join(' · ') : '';
  const offLine = dates.length || blocks.length
    ? [dates.length ? t(dates.length === 1 ? '1 date with its own hours' : `${dates.length} dates with their own hours`) : '', blocks.length ? t(blocks.length === 1 ? '1 blocked time' : `${blocks.length} blocked times`) : ''].filter(Boolean).join(' · ')
    : t('None planned');

  return (
    <CompShell title="Calendar" ambient="lilac" action={<AddFree onPress={() => editDate(shown)} />}>
      <View style={{ gap: 8 }}>
        <Txt size={13} weight={700} color={colors.gray600}>Next 7 days</Txt>
        <Row style={{ gap: 4 }}>
          {week.map((date) => {
            const sel = date === shown;
            const free = rangesOn(date).length > 0;
            const bk = bookingsOn(date);
            const wd = WEEK[weekdayOf(date)];
            // Read out after the day: free or not, and how many bookings (hidden on screen, the bar and dot show it).
            const extra = [t(free ? 'free' : 'not available'), bk.length ? t(bk.length === 1 ? '1 booking' : `${bk.length} bookings`) : ''].filter(Boolean).join(', ');
            return (
              <Pressable key={date} accessibilityRole="button" accessibilityState={{ selected: sel }} onPress={() => setDay(date)}
                style={({ pressed }) => [{ flex: 1, minWidth: 0, height: 72, borderRadius: 24, backgroundColor: sel ? colors.ink : pressed ? colors.hairline : 'transparent', alignItems: 'center', justifyContent: 'center', gap: 4 }, sel ? shadows.button : null]}>
                <Txt size={13} weight={sel ? 700 : 500} color={sel ? colors.white : colors.gray600} numberOfLines={1}>{wd}</Txt>
                <Txt raw size={17} weight={700} color={sel ? colors.white : colors.ink}>{String(+date.slice(8))}</Txt>
                {/* A pink dot: bookings or requests that day; green: free, nothing booked yet. */}
                <View style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: bk.length ? colors.pink : free ? colors.greenDot : 'transparent' }} />
                <Txt raw size={13} style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 }}>{`, ${extra}`}</Txt>
              </Pressable>
            );
          })}
        </Row>
      </View>

      <DayCard date={shown} today={today} tz={tz} ranges={rangesOn(shown)} off={own(shown)?.ranges.length === 0} both={both} bookings={bookingsOn(shown)} blocks={blocks} />

      <H size={22} style={{ marginTop: 8 }}>Upcoming</H>
      {up.map((u) => <UpcomingCard key={u.id} u={u} />)}
      {!up.length ? <Txt size={13} color={colors.gray600}>No upcoming bookings yet. Requests you accept show here.</Txt> : null}

      <Box shadow={4} style={[card, { paddingBottom: 16, marginTop: 8, gap: 8 }]}>
        <Row style={{ justifyContent: 'space-between', gap: 8 }}>
          <H size={22}>Your hours</H>
          <TextButton label="How requests work" icon="info" size={13} weight={700} onPress={() => toggle('rules')} />
        </Row>
        <Txt size={13} lh={1.45} color={colors.gray600}>{`In ${cityOf(tz)} time. Customers see your hours in their own time.`}</Txt>
        {otherTz ? <TextButton label={`Use this phone’s time zone (${cityOf(TZ)})`} size={13} weight={700} onPress={() => void setCompanionTz(TZ)} style={{ alignSelf: 'flex-start' }} /> : null}
        {open === 'rules' ? (
          <View style={{ marginTop: 8, padding: 16, borderRadius: 24, backgroundColor: colors.cream }}>
            <Txt size={13} lh={1.5} color={colors.gray800}>
              Requests less than 3 hours away need your answer within 10 minutes (video) or 30 minutes (in person), and your phone rings for them. Requests further ahead: within 24 hours, at least 3 hours before the start.
            </Txt>
          </View>
        ) : null}

        <HoursRow title="Weekly hours" value={weekLine} action="Edit" open={open === 'week'} onPress={() => toggle('week')}>
          <Txt size={13} lh={1.45} color={colors.gray600} style={{ marginBottom: 4 }}>
            {both ? 'Tap a day to change it. Any times, in 15-minute steps, past midnight too. Each range is for in-person and video dates, or just one of them.' : 'Tap a day to change it. Any times, in 15-minute steps, past midnight too.'}
          </Txt>
          {WEEK.map((d, i) => {
            const ranges = (cal?.week ?? []).filter((r) => r.day === i);
            return (
              <Pressable key={d} accessibilityRole="button" onPress={() => editDay(i)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 48, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.hairline }}>
                <Txt size={17} weight={700} style={{ width: 40 }}>{d}</Txt>
                <Txt size={13} color={ranges.length ? colors.ink : colors.gray500} style={{ flex: 1 }}>{ranges.length ? rangesText(ranges, both) : 'Not available'}</Txt>
                <Icon name="pencil" size={15} color={colors.gray600} />
              </Pressable>
            );
          })}
        </HoursRow>

        {cal && offered.length ? (
          <HoursRow title="Book me at least" value={noticeLine ? `${noticeLine} ${t('ahead')}` : ''} action="Edit" open={open === 'notice'} onPress={() => toggle('notice')}>
            <Txt size={13} lh={1.45} color={colors.gray600}>How long before the start customers can book you, at the latest.</Txt>
            {offered.map((k) => (
              <View key={k} style={{ gap: 6 }}>
                <Row style={{ gap: 6 }}>
                  <Icon name={k === 'video' ? 'video' : 'map-pin'} size={14} color={colors.gray600} />
                  <Txt size={13} weight={600}>{k === 'video' ? 'Video dates' : 'In person'}</Txt>
                </Row>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {cal.noticeOptions[k].map((m) => (
                    <Chip key={m} label={noticeLabel(m * 60)} on={cal.notice[k] === m} size={13} onPress={() => { if (cal.notice[k] !== m) void setNotice(k, m); }} />
                  ))}
                </View>
              </View>
            ))}
          </HoursRow>
        ) : null}

        <HoursRow title="Days off and blocked time" value={offLine} action={dates.length || blocks.length ? 'Edit' : 'Add'} open={open === 'dates'} onPress={() => toggle('dates')}>
          {/* Own hours for specific dates, or days off */}
          <Txt size={17} weight={700}>Specific dates</Txt>
          <Txt size={13} lh={1.45} color={colors.gray600}>Set your own hours for a date, or take a day off. They replace your weekly hours that day. Customers can book up to 7 days ahead.</Txt>
          {dates.map((d) => (
            <Pressable key={d.date} accessibilityRole="button" onPress={() => editDate(d.date)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.hairline }}>
              <View style={{ width: 40, height: 40, borderRadius: 16, backgroundColor: d.ranges.length ? colors.mintSoft : colors.redSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={d.ranges.length ? 'clock' : 'calendar-x'} size={17} color={d.ranges.length ? colors.greenDeep : colors.redDeep} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={17} weight={600}>{dateLabel(d.date)}</Txt>
                <Txt size={13} color={colors.gray600} numberOfLines={2}>{rangesText(d.ranges, both)}</Txt>
              </View>
              <Icon name="pencil" size={15} color={colors.gray600} />
            </Pressable>
          ))}
          <SecondaryButton label="Add a date" icon="calendar-plus" height={48} onPress={() => editDate()} />
          {/* Blocked time: closed whatever the hours say, until removed (never reopens by itself) */}
          <Txt size={17} weight={700} style={{ marginTop: 8 }}>Blocked time</Txt>
          <Txt size={13} lh={1.45} color={colors.gray600}>A break, a night off or days away. Customers can’t book it until you remove it, and it never opens again by itself.</Txt>
          {blocks.map((x) => (
            <Pressable key={x.id} accessibilityRole="button" accessibilityLabel={`${blockText(x)}${x.note ? `, ${x.note}` : ''}`} onPress={() => editBlock(x.id)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.hairline }}>
              <View style={{ width: 40, height: 40, borderRadius: 16, backgroundColor: colors.butter, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="ban" size={17} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={17} weight={600} numberOfLines={2}>{blockText(x)}</Txt>
                {x.note ? <Txt raw size={13} color={colors.gray600} numberOfLines={1}>{x.note}</Txt> : null}
              </View>
              <Icon name="pencil" size={15} color={colors.gray600} />
            </Pressable>
          ))}
          <SecondaryButton label="Block time" icon="calendar-x" height={48} onPress={() => editBlock()} />
        </HoursRow>
      </Box>
    </CompShell>
  );
}

/** The ink pill beside the title: free time for the chosen day (its own hours, starting from that weekday's). */
function AddFree({ onPress }: { onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={t('Add free time')} onPress={onPress} hitSlop={4}
      style={({ pressed }) => [{ height: 48, paddingLeft: 12, paddingRight: 16, borderRadius: 999, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0, transform: [{ scale: pressed ? 0.97 : 1 }] }, shadows.button]}>
      <Icon name="plus" size={20} color={colors.sun} />
      <Txt size={17} weight={700} color={colors.white} numberOfLines={1}>Add free time</Txt>
    </Pressable>
  );
}

/** One line of "Your hours": what's set, and a button that opens it to edit (the editor shows underneath). */
function HoursRow({ title, value, action, open, onPress, children }: { title: string; value: string; action: 'Edit' | 'Add'; open: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.hairline, marginTop: 8, paddingTop: 16, paddingBottom: open ? 8 : 0, gap: 8 }}>
      <Row style={{ gap: 8 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt size={17} weight={700}>{title}</Txt>
          {value ? <Txt raw size={13} color={colors.gray600}>{value}</Txt> : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t(`${open ? 'Close' : action}: ${title}`)} accessibilityState={{ expanded: open }} onPress={onPress}
          style={{ height: 40, paddingHorizontal: 16, borderRadius: 999, borderWidth: open ? 0 : 2, borderColor: colors.line, backgroundColor: open ? colors.ink : colors.white, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
          <Icon name={open ? 'chevron-down' : action === 'Add' ? 'plus' : 'pencil'} size={16} color={open ? colors.white : colors.ink} />
          <Txt size={13} weight={700} color={open ? colors.white : colors.ink}>{open ? 'Close' : action}</Txt>
        </Pressable>
      </Row>
      {open ? children : null}
    </View>
  );
}

/** Stripes for blocked time on the day's timeline. */
function Hatch() {
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <Pattern id="hatch" width={12} height={12} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
          <Rect width={6} height={12} fill="rgba(17,17,17,0.07)" />
        </Pattern>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#hatch)" />
    </Svg>
  );
}

type Span = readonly [number, number];
/** The parts of `segs` that `cut` doesn't cover. */
const minus = (segs: Span[], cut: Span): Span[] =>
  segs.flatMap(([a, b]): Span[] => (cut[1] <= a || cut[0] >= b ? [[a, b]] : [...(cut[0] > a ? [[a, cut[0]] as const] : []), ...(cut[1] < b ? [[cut[1], b] as const] : [])]));
// The end of the day reads 24:00, as in the hours everywhere else.
const hhmm = (m: number) => {
  const r = Math.round(m);
  return r >= 1440 ? '24:00' : `${String(Math.floor(r / 60)).padStart(2, '0')}:${String(r % 60).padStart(2, '0')}`;
};

/**
 * The chosen day as a timeline: free hours still bookable (green), bookings (yellow) and requests waiting for an answer
 * (dashed pink) that open their chat or Requests, blocked time (striped), and a pink line at the time now.
 */
function DayCard({ date, today, tz, ranges, off, both, bookings, blocks }: {
  date: string; today: string; tz: string; ranges: Range[]; off: boolean; both: boolean;
  bookings: { b: CompBooking; pending: boolean }[]; blocks: { startsAt: number; endsAt: number; note?: string }[];
}) {
  const tag = date === today ? 'Today' : date === addDays(today, 1) ? 'Tomorrow' : null;
  const dayStart = localUnix(date, '00:00', tz);
  const dayEnd = localUnix(addDays(date, 1), '00:00', tz);
  // Free hours (a range past midnight is shown to the end of this day), blocked time, then bookings over them.
  const free = ranges.map((r) => { const a = mins(r.from); let b = r.to === '24:00' ? 1440 : mins(r.to); if (b <= a) b = 1440; return { a, b, kind: r.kind }; });
  const blocked = blocks.filter((x) => x.startsAt < dayEnd && x.endsAt > dayStart)
    .map((x) => ({ a: Math.max(0, (x.startsAt - dayStart) / 60), b: Math.min(1440, (x.endsAt - dayStart) / 60), note: x.note ?? '' }));
  const booked = bookings.map(({ b, pending }) => { const a = mins(localAt(b.startsAt, tz).time); return { a, b: Math.min(1440, a + Math.max(15, Math.round(b.dur * 60))), pending, x: b }; });
  // What's still bookable: free hours without the bookings, requests and blocked time in them.
  const cuts: Span[] = [...booked.map((x) => [x.a, x.b] as const), ...blocked.map((x) => [x.a, x.b] as const)];
  const open = free.flatMap((f) => cuts.reduce<Span[]>((segs, c) => minus(segs, c), [[f.a, f.b]]).filter(([a, b]) => b - a >= 15).map(([a, b]) => ({ a, b, kind: f.kind })));
  const all = [...free, ...blocked, ...booked];
  const nowM = date === today ? (Date.now() / 1000 - dayStart) / 60 : null;
  const status = ranges.length ? `Free ${rangesText(ranges, both)}` : off ? 'Day off' : 'Not available';

  // The hours shown: from the first to the last thing that day, at least 3 hours.
  let h0 = all.length ? Math.floor(Math.min(...all.map((x) => x.a)) / 60) : 0;
  let h1 = all.length ? Math.ceil(Math.max(...all.map((x) => x.b)) / 60) : 0;
  if (h1 - h0 < 3) { h1 = Math.min(24, h0 + 3); h0 = Math.max(0, h1 - 3); }
  const span = h1 - h0;
  const ph = span <= 8 ? 40 : span <= 12 ? 32 : 24; // points per hour
  const step = span > 12 ? 2 : 1;
  const y = (m: number) => (m / 60 - h0) * ph;
  const showNow = nowM !== null && nowM >= h0 * 60 && nowM <= h1 * 60;

  return (
    <Box shadow={4} style={card}>
      <Row style={{ justifyContent: 'space-between', gap: 8, minHeight: 32 }}>
        <Txt raw size={17} weight={700} style={{ flexShrink: 1 }} numberOfLines={1}>{dateLabel(date)}</Txt>
        {tag ? <StickerLabel label={tag} bg={tag === 'Today' ? colors.sun : colors.lilac} tilt={3} /> : null}
      </Row>
      {all.length ? (
        <View accessible={false} style={{ height: span * ph, marginTop: 8, marginBottom: 8 }}>
          {Array.from({ length: span + 1 }, (_, i) => (
            <View key={i} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none"
              style={{ position: 'absolute', left: 0, right: 0, top: i * ph - 8, height: 16, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Txt raw size={13} color={colors.gray600} style={{ width: 48 }}>{i % step === 0 ? hhmm((h0 + i) * 60) : ''}</Txt>
              <View style={{ flex: 1, height: 1, backgroundColor: colors.hairline }} />
            </View>
          ))}
          {open.map((f, i) => {
            const h = y(f.b) - y(f.a) - 2;
            const range = `${hhmm(f.a)}–${hhmm(f.b)}${both && f.kind !== 'both' ? ` · ${t(f.kind === 'video' ? 'Video only' : 'In person only')}` : ''}`;
            return (
              <View key={`f${i}`} accessible accessibilityLabel={`${t('Free · bookable')}, ${range}`}
                style={{ position: 'absolute', left: 56, right: 0, top: y(f.a) + 1, height: h, borderRadius: 16, paddingHorizontal: 16, paddingTop: h >= 56 ? 12 : 0, justifyContent: h >= 56 ? 'flex-start' : 'center', backgroundColor: colors.mintSoft, overflow: 'hidden' }}>
                {h >= 56 ? (
                  <>
                    <Txt size={17} weight={700} color={colors.green} numberOfLines={1}>Free · bookable</Txt>
                    <Txt raw size={13} color={colors.green} numberOfLines={1}>{range}</Txt>
                  </>
                ) : h >= 18 ? <Txt raw size={13} weight={700} color={colors.green} numberOfLines={1}>{`${t('Free')} · ${range}`}</Txt> : null}
              </View>
            );
          })}
          {blocked.map((x, i) => {
            const h = Math.max(y(x.b) - y(x.a) - 2, 8);
            return (
              <View key={`x${i}`} accessible accessibilityLabel={`${t('Blocked')}, ${hhmm(x.a)}–${hhmm(x.b)}${x.note ? `, ${x.note}` : ''}`}
                style={{ position: 'absolute', left: 56, right: 0, top: y(x.a) + 1, height: h, borderRadius: 16, borderWidth: 1, borderStyle: 'dashed', borderColor: 'rgba(17,17,17,0.2)', paddingHorizontal: 16, justifyContent: 'center', overflow: 'hidden' }}>
                <Hatch />
                {h >= 18 ? <Txt size={13} weight={700} color={colors.gray600} numberOfLines={1}>{x.note ? x.note : 'Blocked'}</Txt> : null}
              </View>
            );
          })}
          {booked.map(({ a, b, pending, x }) => {
            const h = Math.max(y(b) - y(a) - 2, 24);
            const first = x.who.split(' ')[0];
            const tall = h >= 56;
            // What the block shows, and the same words (plus its status) read out.
            const title = tall ? `${first} · ${t(AM[x.act].label)}` : `${x.time}–${x.end} · ${first}`;
            const sub = tall ? `${x.time}–${x.end} · ${pending ? t('Waiting for your answer') : placeFor(x.act, x.place)}` : '';
            const label = [title, sub, pending && tall ? '' : t(pending ? 'Waiting for your answer' : 'Confirmed')].filter(Boolean).join(', ');
            const face = h >= 40;
            return (
              <Fragment key={x.id}>
              <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => (pending ? router.navigate('/companion/requests') : void openBookingChat(x.id))}
                style={({ pressed }) => [{ position: 'absolute', left: 56, right: 0, top: y(a) + 1, height: h, borderRadius: 16, paddingLeft: 16, paddingRight: face ? 56 : 16, flexDirection: 'row', alignItems: 'center', gap: 8, overflow: 'hidden',
                  backgroundColor: pending ? colors.white : colors.sun, borderWidth: pending ? 2 : 0, borderStyle: 'dashed', borderColor: colors.pink, transform: [{ scale: pressed ? 0.98 : 1 }] }, pending ? null : { boxShadow: '0 8px 20px rgba(120,80,0,0.18)' }]}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  {tall ? (
                    <>
                      <Txt raw size={17} weight={700} numberOfLines={1}>{title}</Txt>
                      <Txt raw size={13} color={pending ? colors.roseDeep : colors.gray600} numberOfLines={1}>{sub}</Txt>
                    </>
                  ) : <Txt raw size={13} weight={700} color={pending ? colors.roseDeep : colors.ink} numberOfLines={1}>{title}</Txt>}
                </View>
              </Pressable>
              {/* The customer's face sits on the block but outside its button, so the button reads (and shows) just its words. */}
              {face ? (
                <View pointerEvents="none" aria-hidden accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ position: 'absolute', right: 16, top: y(a) + 1 + (h - 32) / 2 }}>
                  <Initial who={x.who} hue={hueOf(x.customerId)} url={x.verifiedPhotoUrl ?? x.avatarUrl} size={32} fontSize={13} />
                </View>
              ) : null}
              </Fragment>
            );
          })}
          {showNow ? (
            <View accessible accessibilityLabel={`${t('Now')}, ${hhmm(nowM!)}`} pointerEvents="none" style={{ position: 'absolute', left: 48, right: 0, top: y(nowM!) - 1, height: 2, backgroundColor: colors.pink }}>
              <View style={{ position: 'absolute', left: -5, top: -4, width: 10, height: 10, borderRadius: 999, backgroundColor: colors.pink }} />
            </View>
          ) : null}
        </View>
      ) : (
        // Nothing that day: not available, or a day off.
        <Row style={{ gap: 16, padding: 16, borderRadius: 24, backgroundColor: colors.cream }}>
          <View style={{ width: 48, height: 48, borderRadius: 999, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="calendar-x" size={20} color={colors.gray600} />
          </View>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Txt size={17} weight={700}>{status}</Txt>
            <Txt size={13} color={colors.gray600}>Nothing booked this day.</Txt>
          </View>
        </Row>
      )}
      {all.length ? (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 8 }}>
          <Key label="Free"><View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: colors.mintSoft, borderWidth: 1, borderColor: colors.greenDot }} /></Key>
          <Key label="Booked"><View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: colors.sun }} /></Key>
          {booked.some((x) => x.pending) ? <Key label="Request"><View style={{ width: 16, height: 16, borderRadius: 4, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.pink }} /></Key> : null}
          <Key label="Blocked"><View style={{ width: 16, height: 16, borderRadius: 4, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.outline, overflow: 'hidden' }}><Hatch /></View></Key>
          {showNow ? <Key label="Now"><View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: colors.pink }} /></Key> : null}
        </View>
      ) : null}
    </Box>
  );
}

/** One key of the timeline's legend. */
function Key({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Row style={{ gap: 8 }}>
      {children}
      <Txt size={13} color={colors.gray800}>{label}</Txt>
    </Row>
  );
}
