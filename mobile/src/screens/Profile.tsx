import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, shadows } from '../theme';
import { AM, ageStr, boundariesOf, eur, kindsOf, LEVEL, ratingStr, rateWithFee, slotDay, type Companion, type Kind } from '../data';
import { api, ApiError } from '../api';
import { useStore } from '../store';
import { canMessage, goBack, messageCompanion, openBooking, openInstant, openQuickBook } from '../nav';
import { daysOf, firstStart, timeOf, useAvailability, type Availability } from '../lib/avail';
import { whenAt } from '../lib/dates';
import { Icon } from '../ui/Icon';
import { Chip, fitSize, H, PressBox, Row, Txt, Photo } from '../ui/primitives';
import { CircleButton, SaveButton, SecondaryButton, TextButton, Unavailable, usePullRefresh, useTopPad } from '../ui/common';
import { getLang, locale, t } from '../i18n';
import { useAppWidth } from '../ui/layout';
import { StickerLabel } from '../ui/playful';

const PASTELS = [colors.peach, colors.lilac, colors.blush, colors.mintSoft, colors.sky, colors.butter];

/** Nearly square (the 4:5 photos lose a little at the top and bottom), at most ~48% of the screen's height, so the name
 * and the next free time show without scrolling. */
function usePhotoHeight() {
  const width = useAppWidth();
  const { height } = useWindowDimensions();
  return Math.round(Math.min(width * 1.05, height * 0.48));
}

/** "DE · EN": the languages as short codes for the facts row. */
const LANG_CODE: Record<string, string> = { German: 'DE', English: 'EN', French: 'FR', Spanish: 'ES', Italian: 'IT', Turkish: 'TR', Japanese: 'JA', Arabic: 'AR', Russian: 'RU', Polish: 'PL', Portuguese: 'PT', Dutch: 'NL', Ukrainian: 'UK', Greek: 'EL', Chinese: 'ZH', Korean: 'KO', Hindi: 'HI' };
const langCodes = (langs: [string, string][]) => langs.slice(0, 3).map(([l]) => LANG_CODE[l] ?? l.slice(0, 2).toUpperCase()).join(' · ');

/** Profile photo first, then the companion's other photos: swipe through them, the dots show where you are. */
function PhotoSlides({ c, height }: { c: Companion; height: number }) {
  const width = useAppWidth();
  const [at, setAt] = useState(0);
  const slides = [c.photoUrl, ...(c.gallery ?? [])].filter((u): u is string => !!u);
  const shade = (
    <LinearGradient pointerEvents="none" colors={['rgba(18,14,38,.45)', 'rgba(18,14,38,0)']} locations={[0, 0.28]} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
  );
  if (slides.length < 2) {
    return (
      <>
        <Photo hue={c.hue} url={c.photoUrl} />
        {shade}
        <Txt kind="mono" size={13} weight={500} color="rgba(23,21,43,.55)" style={{ position: 'absolute', left: 20, bottom: 60 }}>{c.photoUrl ? '' : c.photo}</Txt>
      </>
    );
  }
  return (
    <>
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={(e) => {
          const i = Math.round(e.nativeEvent.contentOffset.x / width);
          if (i !== at) setAt(i);
        }}
        accessibilityLabel={t(`${slides.length} photos`)}
      >
        {slides.map((u) => (
          <View key={u} style={{ width, height }}>
            <Photo hue={c.hue} url={u} />
          </View>
        ))}
      </ScrollView>
      {shade}
      <View testID="photo-dots" pointerEvents="none" style={{ position: 'absolute', bottom: 42, left: 0, right: 0, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
        {slides.map((u, i) => (
          <View key={u} style={{ width: i === at ? 18 : 6, height: 6, borderRadius: 999, backgroundColor: i === at ? colors.white : 'rgba(255,255,255,.55)' }} />
        ))}
      </View>
    </>
  );
}

type Detail = Companion & {
  reviewList: { n: string; a: string; stars: number; t: string; created_at: number }[];
  /** When they can be booked (free intervals per kind they offer); kept current with useAvailability. */
  availability?: Availability | null;
  no: string[];
};

export default function Profile() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const listed = useStore((s) => s.byId[id]);
  const [detail, setDetail] = useState<Detail | null>(null);
  // Paused, removed or never existed (an old link): the API says 404.
  const [missing, setMissing] = useState(false);
  const loadDetail = useCallback(
    () => api<Detail>('GET', `/companions/${id}`).then((d) => { setDetail(d); setMissing(false); }).catch((e) => {
      if (e instanceof ApiError && e.status === 404) setMissing(true);
      else useStore.getState().showToast(e.message);
    }),
    [id],
  );
  useEffect(() => { void loadDetail(); }, [loadDetail]);
  const { a: liveFree, reload: reloadSlots } = useAvailability(missing ? undefined : id);
  // Which kind the day strip shows when they offer both (in person first).
  const [stripPick, setStripPick] = useState<Kind | null>(null);
  const refresh = usePullRefresh(() => Promise.all([loadDetail(), reloadSlots()]));
  const c: Companion | undefined = missing ? undefined : detail ?? listed;
  const insets = useSafeAreaInsets();
  const top = useTopPad();
  const [scrolled, setScrolled] = useState(false);
  const [allReviews, setAllReviews] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const chatOpen = useStore((s) => canMessage(id, s));
  const photoH = usePhotoHeight();
  // Small phones (and German, whose labels are longer, below 400 px): beside the Message button, "Book now" is just "Book".
  const appWidth = useAppWidth();
  const narrow = appWidth < 360 || (getLang() === 'de' && appWidth < 400);
  const { showToast, openSheet } = useStore.getState();
  if (missing) return <Unavailable title="This companion isn’t available" body="They may have paused or removed their profile." />;
  if (!c) return <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={colors.ink} /></View>;

  const reviews = detail?.reviewList ?? [];
  // In-person and video dates share one calendar, but each range of hours can be for one kind: each its next free time.
  const kinds = kindsOf(c.acts);
  const avail = liveFree ?? detail?.availability ?? null;
  const free: Record<Kind, number | null> = { meet: avail ? firstStart(avail, 'meet') : null, video: avail ? firstStart(avail, 'video') : null };
  const stripKind: Kind = stripPick && kinds.includes(stripPick) ? stripPick : kinds[0] ?? 'meet';
  const strip = avail ? daysOf(avail, stripKind) : [];
  const freeLabel = (k: Kind) => (k === 'video' ? 'Next free video date' : kinds.length > 1 ? 'Next free in person' : 'Next free');
  const btnBg = scrolled ? colors.white : 'rgba(255,255,255,.92)';

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusBar style={scrolled ? 'dark' : 'light'} />
      <ScrollView
        showsVerticalScrollIndicator={false}
        refreshControl={refresh}
        scrollEventThrottle={32}
        onScroll={(e) => {
          const v = e.nativeEvent.contentOffset.y > photoH - 90;
          if (v !== scrolled) setScrolled(v);
        }}
        contentContainerStyle={{ paddingBottom: 128 + insets.bottom }}
      >
        <View style={{ height: photoH }}>
          <PhotoSlides c={c} height={photoH} />
        </View>

        <View style={{ marginTop: -32, borderTopLeftRadius: 32, borderTopRightRadius: 32, backgroundColor: colors.bg, paddingTop: 24, paddingHorizontal: 24 }}>
          <Row style={{ alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 }}>
            <View style={{ flex: 1 }}>
              {/* Smaller for a long name, so no word of it breaks in the middle (beside the ID badge) */}
              <H size={fitSize(`${c.name}${ageStr(c)}`, appWidth - 176, 34, 22)} ls={-0.03}>{c.name}{ageStr(c)}</H>
              {c.pron ? <Txt size={13} color={colors.gray600}>{c.pron}</Txt> : null}
            </View>
            {c.verified ? (
              <StickerLabel label="ID verified" bg={colors.mint} tilt={-3} style={{ marginTop: 4 }} />
            ) : (
              <Row style={{ height: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.white, gap: 4, marginTop: 4 }}>
                <Icon name="clock" size={16} color={colors.gray600} />
                <Txt size={13} weight={700} color={colors.gray600}>Verification pending</Txt>
              </Row>
            )}
          </Row>
          <Txt raw size={17} color={colors.gray600} style={{ marginTop: 8 }}>{c.tagline}</Txt>
          {/* The facts at a glance: rating, where, languages. */}
          <Row style={{ gap: 8, marginTop: 16, alignItems: 'stretch' }}>
            <Fact value={c.rating ? `★ ${ratingStr(c)}` : ratingStr(c)} label={c.rating ? `${c.reviews} reviews` : 'No reviews yet'} />
            <Fact value={c.dist ? c.dist : c.area} label={c.dist ? c.area : 'Area'} />
            <Fact value={langCodes(c.langs)} label="Speaks" />
          </Row>

          <Row style={{ justifyContent: 'space-between', alignItems: 'center', marginTop: 32, marginBottom: 16 }}>
            <Txt kind="display" weight={700} size={22} ls={-0.02}>Availability</Txt>
            {/* Takes the room beside the title and wraps there (German is longer). */}
            <Txt size={13} color={colors.gray600} align="right" style={{ flex: 1, marginLeft: 12 }}>Or tap a day to pick a time</Txt>
          </Row>
          {/* Free now: a video date that starts as soon as they accept (live: it goes when they're booked or switch it off). */}
          {avail?.freeNow && kinds.includes('video') ? (
            <View testID="free-now-card" style={[{ marginBottom: 16, padding: 24, borderRadius: 32, backgroundColor: colors.ink, gap: 8 }, shadows.button]}>
              <Row style={{ gap: 8 }}>
                <View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: colors.mint }} />
                <Txt size={13} weight={700} color={colors.mint} ls={0.06}>FREE NOW</Txt>
              </Row>
              <H size={22} color={colors.white}>{`Video date with ${c.name}, right now`}</H>
              <Txt size={13} color={colors.gray300}>{`Starts as soon as ${c.name} accepts. You pay by the minute.`}</Txt>
              <PressBox fx="scale" onPress={() => openInstant(c.id, avail.freeNow!.max)} accessibilityLabel={t('Video date now')}
                style={{ marginTop: 8, height: 56, borderRadius: 999, backgroundColor: colors.mint, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                <Icon name="video" size={20} />
                <Txt size={17} weight={700}>Video date now</Txt>
              </PressBox>
            </View>
          ) : null}
          {/* When they're next free, live, for each kind they offer: once someone books it, it moves on to the next free time. */}
          {kinds.map((k) => {
            const f = free[k];
            if (!avail?.kinds[k]) return null; // still loading
            return f !== null ? (
              <PressBox key={k} fx="scale" onPress={() => openQuickBook(c.id, k)}
                style={{ marginBottom: 16, padding: 16, paddingRight: 8, borderRadius: 24, backgroundColor: colors.mintSoft, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
                {k === 'video' ? <Icon name="video" size={20} color={colors.green} /> : <View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: colors.greenDot }} />}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt size={13} weight={700} color={colors.green} numberOfLines={1}>{freeLabel(k)}</Txt>
                  <Txt size={17} weight={700} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{whenAt(f)}</Txt>
                </View>
                <View style={[{ height: 48, paddingHorizontal: 24, borderRadius: 999, backgroundColor: colors.ink, justifyContent: 'center' }, shadows.button]}>
                  <Txt size={17} weight={700} color={colors.white}>Book it</Txt>
                </View>
              </PressBox>
            ) : (
              <View key={k} style={{ marginBottom: 16, padding: 16, borderRadius: 24, backgroundColor: colors.white }}>
                <Txt size={13} color={colors.gray600}>{k === 'video' ? 'No video date free in the next 7 days.' : kinds.length > 1 ? 'No in-person time free in the next 7 days.' : `${c.name} isn’t free in the next 7 days.`}</Txt>
              </View>
            );
          })}
          {/* Both kinds: the day strip shows one at a time. */}
          {kinds.length > 1 ? (
            <Row style={{ gap: 8, marginBottom: 16 }}>
              {kinds.map((k) => (
                <Chip key={k} label={k === 'video' ? 'Video date' : 'In person'} icon={k === 'video' ? 'video' : 'map-pin'} on={stripKind === k} onPress={() => setStripPick(k)} style={{ flex: 1 }} />
              ))}
            </Row>
          ) : null}
          <Row style={{ gap: 4 }}>
            {(strip.length ? strip : Array.from({ length: 7 }, () => null)).map((day, i) => {
              const d = day ? slotDay(day.date, i) : null;
              const n = day ? day.starts.length : 0;
              const first = n ? timeOf(day!.starts[0]) : '';
              return (
                <Pressable
                  key={day?.date ?? i}
                  accessibilityRole="button"
                  aria-disabled={!n}
                  onPress={() => n && openBooking(c.id, day!.date, kinds.length > 1 ? stripKind : undefined)}
                  style={[{ flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 16, backgroundColor: n ? colors.white : 'rgba(17,17,17,.04)' }, n ? shadows.soft : null]}
                >
                  <Txt size={13} weight={500} color={n ? colors.gray600 : colors.gray400}>{d?.d ?? ' '}</Txt>
                  <Txt size={17} weight={700} color={n ? colors.ink : colors.gray400}>{d?.n ?? ' '}</Txt>
                  <Txt size={13} weight={n ? 400 : 700} color={colors.gray600} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.86} maxFontSizeMultiplier={1.3}>{!d ? ' ' : n ? first : 'Full'}</Txt>
                </Pressable>
              );
            })}
          </Row>


          <Section title="About" />
          <Txt raw size={17} color={colors.gray900} numberOfLines={aboutOpen ? undefined : 4}>{c.bio}</Txt>
          {!aboutOpen && c.bio.length > 200 ? <TextButton label="Read more" underline onPress={() => setAboutOpen(true)} style={{ alignSelf: 'flex-start', minHeight: 40 }} /> : null}

          <Section title="Interests" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {c.interests.map((t, i) => (
              <View key={t} style={{ height: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: PASTELS[i % PASTELS.length], justifyContent: 'center' }}>
                <Txt size={13} weight={700}>{t}</Txt>
              </View>
            ))}
          </View>

          <Section title="Activities offered" />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {c.acts.map((a, i) => (
              <View key={a} style={{ width: '47%', flexGrow: 1, gap: 8, padding: 16, borderRadius: 24, backgroundColor: PASTELS[i % PASTELS.length] }}>
                <View style={{ width: 40, height: 40, borderRadius: 999, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name={AM[a].icon} size={20} />
                </View>
                <View>
                  <Txt size={17} weight={700}>{AM[a].label}</Txt>
                  <Txt size={13} color={colors.gray600}>{AM[a].desc}</Txt>
                </View>
              </View>
            ))}
          </View>

          {/* Dates in person and video dates each have their own boundaries: the ones for each kind they offer. */}
          <Txt kind="display" weight={700} size={22} ls={-0.02} style={{ marginTop: 32 }}>Boundaries</Txt>
          <Txt size={13} color={colors.gray600} style={{ marginBottom: 16 }}>
            {kinds.length > 1 ? `Set by ${c.name}. Dates in person and video dates each have their own.` : kinds[0] === 'video' ? `Set by ${c.name}. They apply to every video date.` : `Set by ${c.name}. They apply to every booking.`}
          </Txt>
          {(kinds.length ? kinds : (['meet'] as Kind[])).map((k, i) => {
            const bd = boundariesOf(c, k);
            return (
              <View key={k} style={{ gap: 8, marginTop: i ? 14 : 0 }}>
                {kinds.length > 1 ? (
                  <Row style={{ gap: 6 }}>
                    <Icon name={k === 'video' ? 'video' : 'users-round'} size={15} />
                    <Txt size={17} weight={700}>{k === 'video' ? 'On video dates' : 'In person'}</Txt>
                  </Row>
                ) : null}
                <Row style={{ gap: 10, alignItems: 'stretch' }}>
                  <BoundaryList title="Comfortable with" titleColor={colors.greenDeep} bg={colors.greenSoft} items={bd.ok.length ? bd.ok : [bd.none]} icon="check" iconColor={colors.green} />
                  <BoundaryList title="Never offered" titleColor={colors.gray800} bg={colors.butter} items={bd.no} icon="x" iconColor={colors.red} />
                </Row>
              </View>
            );
          })}

          <Txt kind="display" weight={700} size={22} ls={-0.02} style={{ marginTop: 32, marginBottom: 8 }}>Languages</Txt>
          {c.langs.map(([l, lv]) => (
            <Row key={l} style={{ justifyContent: 'space-between', minHeight: 48, borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
              <Txt size={17}>{l}</Txt>
              <Row style={{ gap: 10 }}>
                <Txt size={13} color={colors.gray600}>{lv}</Txt>
                <Row style={{ gap: 3 }}>
                  {[1, 2, 3, 4].map((i) => <View key={i} style={{ width: 14, height: 4, borderRadius: 999, backgroundColor: i <= LEVEL[lv] ? colors.ink : colors.track }} />)}
                </Row>
              </Row>
            </Row>
          ))}

          <Section title="Reviews" />
          <Row style={{ gap: 16, padding: 16, borderRadius: 24, backgroundColor: colors.sun }}>
            <H size={34} ls={-0.03}>{ratingStr(c)}</H>
            <View style={{ gap: 3, flex: 1 }}>
              <Txt size={17} ls={0.13} color={colors.ink}>★★★★★</Txt>
              <Txt size={13} color={colors.gray600}>{c.rating ? 'From ' + c.reviews + ' completed bookings' : 'A rating appears after 3 completed bookings'}</Txt>
            </View>
          </Row>
          {reviews.slice(0, allReviews ? 20 : 2).map((r, i) => (
            <View key={i} style={{ paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: colors.hairline, gap: 8 }}>
              <Row style={{ gap: 8 }}>
                <View style={{ width: 40, height: 40, borderRadius: 999, backgroundColor: PASTELS[i % PASTELS.length], alignItems: 'center', justifyContent: 'center' }}>
                  <Txt size={13} weight={700} color={colors.gray800}>{r.n[0]}</Txt>
                </View>
                <View style={{ flex: 1 }}>
                  <Txt size={17} weight={600}>{r.n}</Txt>
                  <Txt size={13} color={colors.gray600}>{new Intl.DateTimeFormat(locale(), { month: 'short', year: 'numeric' }).format(new Date(r.created_at * 1000))} · {r.a} · Verified booking</Txt>
                </View>
              </Row>
              <Txt raw size={17} color={colors.gray900}>{r.t}</Txt>
            </View>
          ))}
          {reviews.length > 2 && !allReviews ? (
            <SecondaryButton label={'See all ' + reviews.length + ' reviews'} onPress={() => setAllReviews(true)} style={{ marginTop: 16 }} />
          ) : null}

          <Row style={[{ marginTop: 24, marginBottom: 8, paddingVertical: 8, paddingLeft: 16, paddingRight: 8, borderRadius: 24, backgroundColor: colors.white, gap: 8 }, shadows.soft]}>
            <Icon name="shield-check" size={20} color={colors.green} />
            <Txt size={13} color={colors.gray600} style={{ flex: 1 }}>Meet in public and pay only through ZeitMit.</Txt>
            <Pressable accessibilityRole="button" onPress={() => openSheet('report', { reportReason: null, reportTarget: c.id })} style={{ minHeight: 48, paddingHorizontal: 8, justifyContent: 'center' }}>
              <Txt size={13} weight={700} color={colors.roseDeep}>Report</Txt>
            </Pressable>
          </Row>
        </View>
      </ScrollView>

      {/* Once scrolled past the photo: a bar behind the status bar and the top buttons, so text never runs under them */}
      <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: scrolled ? top + 56 : insets.top, backgroundColor: scrolled ? 'rgba(255,250,235,.96)' : 'transparent', borderBottomWidth: scrolled ? 1 : 0, borderBottomColor: colors.hairline }} />

      {/* Floating top buttons */}
      <Row style={{ position: 'absolute', top, left: 16, right: 16, justifyContent: 'space-between' }}>
        <CircleButton icon="chevron-left" label="Back" bg={btnBg} onPress={() => goBack()} />
        <Row style={{ gap: 8 }}>
          <CircleButton icon="share" label="Share" iconSize={20} bg={btnBg} onPress={() => showToast('Profile link copied')} />
          <SaveButton id={c.id} variant="profile" scrolled={scrolled} size={48} iconSize={20} />
        </Row>
      </Row>

      {/* Sticky booking bar */}
      <Row style={[{ position: 'absolute', left: 16, right: 16, bottom: Math.max(16, insets.bottom), minHeight: 72, paddingVertical: 8, paddingLeft: 24, paddingRight: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.94)', gap: 8 }, shadows.float]}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Row style={{ alignItems: 'baseline', gap: 2 }}>
            <H size={22} ls={-0.02}>{eur(rateWithFee(c.rate))}</H>
            <Txt size={13} color={colors.gray600}>/h</Txt>
          </Row>
          <Txt size={13} color={colors.gray600} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>incl. 10% service fee</Txt>
        </View>
        {/* The chat opens once there's a booking; before that there's nothing to tap here (the request takes a note). */}
        {/* Just the icon, so the price and its fee line keep their room. */}
        {chatOpen ? <SecondaryButton label="" accessibilityLabel={t('Message')} icon="message-circle" height={56} style={{ width: 56, paddingHorizontal: 0 }} onPress={() => messageCompanion(c.id, c.name)} /> : null}
        {/* First in person or video date (when they offer both), then the booking step by step: the day and start time are
            yours to pick (only the "Next free" cards book a time in one step). */}
        <PressBox fx="scale" accessibilityLabel={t(chatOpen && narrow ? 'Book' : 'Book now')}
          onPress={() => (kinds.length > 1 ? useStore.getState().openSheet('bookKind', { bookAsk: { cid: c.id, free } }) : openBooking(c.id, undefined, kinds[0]))} style={[{ height: 56, paddingHorizontal: 24, borderRadius: 999, backgroundColor: colors.ink, justifyContent: 'center' }, shadows.button]}>
          <Txt size={17} weight={700} color={colors.white}>{chatOpen && narrow ? 'Book' : 'Book now'}</Txt>
        </PressBox>
      </Row>
    </View>
  );
}

/** One fact in the row under the name: a big value and what it is. */
function Fact({ value, label }: { value: string; label: string }) {
  return (
    <View style={[{ flex: 1, minWidth: 0, paddingVertical: 8, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.white }, shadows.soft]}>
      <Txt kind="display" weight={800} size={17} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{value}</Txt>
      <Txt size={13} color={colors.gray600} numberOfLines={1}>{label}</Txt>
    </View>
  );
}

function Section({ title, first }: { title: string; first?: boolean }) {
  return <Txt kind="display" weight={700} size={22} ls={-0.02} style={{ marginTop: first ? 0 : 32, marginBottom: first ? 8 : 16 }}>{title}</Txt>;
}

function BoundaryList({ title, titleColor, bg, items, icon, iconColor }: { title: string; titleColor: string; bg: string; items: string[]; icon: string; iconColor: string }) {
  return (
    <View style={{ flex: 1, padding: 16, borderRadius: 24, backgroundColor: bg, gap: 8 }}>
      <Txt size={13} weight={700} color={titleColor}>{title}</Txt>
      {items.map((o) => (
        <Row key={o} style={{ gap: 6, alignItems: 'flex-start' }}>
          <Icon name={icon} size={16} color={iconColor} />
          <Txt size={13} style={{ flex: 1 }}>{o}</Txt>
        </Row>
      ))}
    </View>
  );
}
