import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { colors } from '../../theme';
import { AM, kindsOf, noticeLabel, videoEnded, WEEK } from '../../data';
import { useStore, type CompBooking } from '../../store';
import { addDays, dateLabel, localAt, localToday, localUnix, rangesText, weekdayOf } from '../../lib/dates';
import type { Range } from '../../lib/dates';
import { cityOf, offsetMin, TZ } from '../../lib/tz';
import { Icon } from '../../ui/Icon';
import { Box, Chip, Row, Txt } from '../../ui/primitives';
import { SecondaryButton, TextButton } from '../../ui/common';
import { CompShell } from './Shell';
import { UpcomingCard } from './UpcomingCard';
import { t } from '../../i18n';
import { openBookingChat } from '../../nav';

type Open = 'week' | 'notice' | 'dates' | 'rules' | null;
const card = { padding: 16, borderRadius: 22, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink };
const mins = (hhmm: string) => +hhmm.slice(0, 2) * 60 + +hhmm.slice(3, 5);
const pct = (m: number) => `${(m / 14.4).toFixed(2)}%` as const;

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
    <CompShell title="Calendar">
      <Box shadow={4} style={[card, { padding: 12 }]}>
        <Txt size={15} weight={700} style={{ marginBottom: 10, marginLeft: 2 }}>Next 7 days</Txt>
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
                style={{ flex: 1, minWidth: 0, height: 66, borderRadius: 12, borderWidth: 2, borderColor: colors.ink, backgroundColor: sel ? colors.ink : colors.white, alignItems: 'center', justifyContent: 'center', gap: 1 }}>
                <Txt size={11} weight={600} color={sel ? colors.white : colors.gray600} numberOfLines={1}>{wd}</Txt>
                <Txt raw size={17} weight={800} color={sel ? colors.white : colors.ink}>{String(+date.slice(8))}</Txt>
                <View style={{ width: 20, height: 4, borderRadius: 4, marginTop: 2, backgroundColor: free ? (sel ? colors.sun : colors.mint) : (sel ? colors.gray600 : colors.gray300) }} />
                {bk.length ? <View style={{ position: 'absolute', top: 5, right: 5, width: 7, height: 7, borderRadius: 999, backgroundColor: bk.some((x) => x.pending) ? colors.pink : colors.roseDeep }} /> : null}
                <Txt raw size={11} style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden', opacity: 0 }}>{`, ${extra}`}</Txt>
              </Pressable>
            );
          })}
        </Row>
      </Box>

      <DayCard date={shown} today={today} tz={tz} ranges={rangesOn(shown)} off={own(shown)?.ranges.length === 0} both={both} bookings={bookingsOn(shown)} blocks={blocks} />

      <Txt size={15} weight={700} style={{ marginTop: 6 }}>Upcoming</Txt>
      {up.map((u) => <UpcomingCard key={u.id} u={u} />)}
      {!up.length ? <Txt size={14} color={colors.gray600}>No upcoming bookings yet. Requests you accept show here.</Txt> : null}

      <Box shadow={4} style={[card, { paddingTop: 14, paddingBottom: 6, marginTop: 6 }]}>
        <Row style={{ justifyContent: 'space-between', gap: 10 }}>
          <Txt size={15} weight={700}>Your hours</Txt>
          <TextButton label="How requests work" icon="info" size={13} weight={700} onPress={() => toggle('rules')} />
        </Row>
        <Txt size={12} lh={1.45} color={colors.gray600}>{`In ${cityOf(tz)} time. Customers see your hours in their own time.`}</Txt>
        {otherTz ? <TextButton label={`Use this phone’s time zone (${cityOf(TZ)})`} size={13} weight={700} onPress={() => void setCompanionTz(TZ)} style={{ alignSelf: 'flex-start' }} /> : null}
        {open === 'rules' ? (
          <View style={{ marginTop: 8, padding: 12, borderRadius: 14, backgroundColor: colors.cream }}>
            <Txt size={12} lh={1.5} color={colors.gray800}>
              Requests less than 3 hours away need your answer within 10 minutes (video) or 30 minutes (in person), and your phone rings for them. Requests further ahead: within 24 hours, at least 3 hours before the start.
            </Txt>
          </View>
        ) : null}

        <HoursRow title="Weekly hours" value={weekLine} action="Edit" open={open === 'week'} onPress={() => toggle('week')}>
          <Txt size={12} lh={1.45} color={colors.gray600} style={{ marginBottom: 4 }}>
            {both ? 'Tap a day to change it. Any times, in 15-minute steps, past midnight too. Each range is for in-person and video dates, or just one of them.' : 'Tap a day to change it. Any times, in 15-minute steps, past midnight too.'}
          </Txt>
          {WEEK.map((d, i) => {
            const ranges = (cal?.week ?? []).filter((r) => r.day === i);
            return (
              <Pressable key={d} accessibilityRole="button" onPress={() => editDay(i)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.hairline }}>
                <Txt size={14} weight={700} style={{ width: 40 }}>{d}</Txt>
                <Txt size={14} color={ranges.length ? colors.ink : colors.gray500} style={{ flex: 1 }}>{ranges.length ? rangesText(ranges, both) : 'Not available'}</Txt>
                <Icon name="pencil" size={15} color={colors.gray600} />
              </Pressable>
            );
          })}
        </HoursRow>

        {cal && offered.length ? (
          <HoursRow title="Book me at least" value={noticeLine ? `${noticeLine} ${t('ahead')}` : ''} action="Edit" open={open === 'notice'} onPress={() => toggle('notice')}>
            <Txt size={12} lh={1.45} color={colors.gray600}>How long before the start customers can book you, at the latest.</Txt>
            {offered.map((k) => (
              <View key={k} style={{ gap: 6 }}>
                <Row style={{ gap: 6 }}>
                  <Icon name={k === 'video' ? 'video' : 'map-pin'} size={14} color={colors.gray600} />
                  <Txt size={13} weight={600}>{k === 'video' ? 'Video dates' : 'In person'}</Txt>
                </Row>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {cal.noticeOptions[k].map((m) => (
                    <Chip key={m} label={noticeLabel(m * 60)} on={cal.notice[k] === m} height={36} size={13} onPress={() => { if (cal.notice[k] !== m) void setNotice(k, m); }} />
                  ))}
                </View>
              </View>
            ))}
          </HoursRow>
        ) : null}

        <HoursRow title="Days off and blocked time" value={offLine} action={dates.length || blocks.length ? 'Edit' : 'Add'} open={open === 'dates'} onPress={() => toggle('dates')}>
          {/* Own hours for specific dates, or days off */}
          <Txt size={14} weight={700}>Specific dates</Txt>
          <Txt size={12} lh={1.45} color={colors.gray600}>Set your own hours for a date, or take a day off. They replace your weekly hours that day. Customers can book up to 7 days ahead.</Txt>
          {dates.map((d) => (
            <Pressable key={d.date} accessibilityRole="button" onPress={() => editDate(d.date)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.hairline }}>
              <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: d.ranges.length ? colors.mintSoft : colors.redSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name={d.ranges.length ? 'clock' : 'calendar-x'} size={17} color={d.ranges.length ? colors.greenDeep : colors.redDeep} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={14} weight={600}>{dateLabel(d.date)}</Txt>
                <Txt size={13} color={colors.gray600} numberOfLines={2}>{rangesText(d.ranges, both)}</Txt>
              </View>
              <Icon name="pencil" size={15} color={colors.gray600} />
            </Pressable>
          ))}
          <SecondaryButton label="Add a date" icon="calendar-plus" height={44} radius={12} onPress={() => editDate()} />
          {/* Blocked time: closed whatever the hours say, until removed (never reopens by itself) */}
          <Txt size={14} weight={700} style={{ marginTop: 10 }}>Blocked time</Txt>
          <Txt size={12} lh={1.45} color={colors.gray600}>A break, a night off or days away. Customers can’t book it until you remove it, and it never opens again by itself.</Txt>
          {blocks.map((x) => (
            <Pressable key={x.id} accessibilityRole="button" accessibilityLabel={`${blockText(x)}${x.note ? `, ${x.note}` : ''}`} onPress={() => editBlock(x.id)}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.hairline }}>
              <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: colors.butter, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="ban" size={17} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={14} weight={600} numberOfLines={2}>{blockText(x)}</Txt>
                {x.note ? <Txt raw size={13} color={colors.gray600} numberOfLines={1}>{x.note}</Txt> : null}
              </View>
              <Icon name="pencil" size={15} color={colors.gray600} />
            </Pressable>
          ))}
          <SecondaryButton label="Block time" icon="calendar-x" height={44} radius={12} onPress={() => editBlock()} />
        </HoursRow>
      </Box>
    </CompShell>
  );
}

/** One line of "Your hours": what's set, and a button that opens it to edit (the editor shows underneath). */
function HoursRow({ title, value, action, open, onPress, children }: { title: string; value: string; action: 'Edit' | 'Add'; open: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <View style={{ borderTopWidth: 1.5, borderTopColor: colors.hairline, marginTop: 8, paddingTop: 10, paddingBottom: open ? 10 : 6, gap: 10 }}>
      <Row style={{ gap: 10 }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt size={14} weight={700}>{title}</Txt>
          {value ? <Txt raw size={12} lh={1.45} color={colors.gray600}>{value}</Txt> : null}
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel={t(`${open ? 'Close' : action}: ${title}`)} accessibilityState={{ expanded: open }} onPress={onPress}
          style={{ height: 36, paddingHorizontal: 12, borderRadius: 12, borderWidth: 2, borderColor: colors.ink, backgroundColor: open ? colors.ink : colors.white, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
          <Icon name={open ? 'chevron-down' : action === 'Add' ? 'plus' : 'pencil'} size={14} color={open ? colors.white : colors.ink} />
          <Txt size={13} weight={700} color={open ? colors.white : colors.ink}>{open ? 'Close' : action}</Txt>
        </Pressable>
      </Row>
      {open ? children : null}
    </View>
  );
}

/** The chosen day: its free hours as a bar over the day, and its requests and bookings. */
function DayCard({ date, today, tz, ranges, off, both, bookings, blocks }: {
  date: string; today: string; tz: string; ranges: Range[]; off: boolean; both: boolean;
  bookings: { b: CompBooking; pending: boolean }[]; blocks: { startsAt: number; endsAt: number }[];
}) {
  const title = date === today ? t('Today') : date === addDays(today, 1) ? t('Tomorrow') : dateLabel(date);
  const dayStart = localUnix(date, '00:00', tz);
  const dayEnd = localUnix(addDays(date, 1), '00:00', tz);
  // Free hours (a range past midnight is shown to the end of this day), blocked time, then bookings over them.
  const free = ranges.map((r) => { const a = mins(r.from); let b = r.to === '24:00' ? 1440 : mins(r.to); if (b <= a) b = 1440; return [a, b] as const; });
  const blocked = blocks.filter((x) => x.startsAt < dayEnd && x.endsAt > dayStart).map((x) => [Math.max(0, (x.startsAt - dayStart) / 60), Math.min(1440, (x.endsAt - dayStart) / 60)] as const);
  const booked = bookings.map(({ b, pending }) => { const a = mins(localAt(b.startsAt, tz).time); return [a, Math.min(1440, a + Math.round(b.dur * 60)), pending] as const; });
  const chip = ranges.length ? `Free ${rangesText(ranges, both)}` : off ? 'Day off' : 'Not available';
  return (
    <Box shadow={4} style={[card, { gap: 10 }]}>
      <Row style={{ justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
        <Txt raw size={15} weight={700}>{title}</Txt>
        <View style={{ paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10, backgroundColor: ranges.length ? colors.greenSoft : colors.track, flexShrink: 1 }}>
          <Txt size={12} weight={700} color={ranges.length ? colors.green : colors.gray600} numberOfLines={2}>{chip}</Txt>
        </View>
      </Row>
      <View accessible accessibilityRole="image" accessibilityLabel={t(chip)} style={{ height: 26, borderRadius: 8, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.track, overflow: 'hidden' }}>
        {free.map(([a, b], i) => <View key={`f${i}`} style={{ position: 'absolute', top: 0, bottom: 0, left: pct(a), width: pct(b - a), backgroundColor: colors.mint }} />)}
        {blocked.map(([a, b], i) => <View key={`x${i}`} style={{ position: 'absolute', top: 0, bottom: 0, left: pct(a), width: pct(b - a), backgroundColor: colors.gray300 }} />)}
        {booked.map(([a, b, pending], i) => (
          <View key={`b${i}`} style={{ position: 'absolute', top: 0, bottom: 0, left: pct(a), width: pct(Math.max(b - a, 15)), backgroundColor: pending ? colors.blush : colors.pink, borderLeftWidth: 2, borderRightWidth: 2, borderColor: colors.ink }} />
        ))}
      </View>
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: -6 }}>
        {['00', '06', '12', '18', '24'].map((h) => <Txt key={h} raw size={11} color={colors.gray600}>{h}</Txt>)}
      </View>
      {bookings.map(({ b, pending }) => (
        <Pressable key={b.id} accessibilityRole="button" onPress={() => (pending ? router.navigate('/companion/requests') : void openBookingChat(b.id))}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 10, borderRadius: 14, backgroundColor: colors.cream }}>
          <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
            <Txt raw size={14} weight={700} numberOfLines={2}>{`${b.time}–${b.end} · ${t(AM[b.act].label)} · ${b.who.split(' ')[0]}`}</Txt>
            <View style={{ alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, backgroundColor: pending ? colors.amberSoft : colors.greenSoft }}>
              <Txt size={12} weight={700} color={pending ? colors.amberDeep : colors.green}>{pending ? 'Waiting for your answer' : 'Confirmed'}</Txt>
            </View>
          </View>
          <Icon name="chevron-right" size={16} color={colors.gray600} />
        </Pressable>
      ))}
      {!bookings.length ? <Txt size={13} color={colors.gray600}>Nothing booked this day.</Txt> : null}
    </Box>
  );
}
