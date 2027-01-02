import { Pressable, ScrollView, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useIsFocused } from 'expo-router';
import { colors, shadows } from '../theme';
import { AM, ageStr, freeOf, placeFor, rateWithFee, ratingStr, ROM, eur, isDateCompanion, type ActId, type Companion } from '../data';
import { useStore } from '../store';
import { openProfile, pushOnce, searchWith, toBookings } from '../nav';
import { Icon } from '../ui/Icon';
import { Box, Enter, fitSize, H, PressBox, Row, Shimmer, Stripes, Txt, Photo } from '../ui/primitives';
import { t } from '../i18n';
import { PrimaryButton, SaveButton, SectionHead, StatusCover, TextButton, usePullRefresh, useTopPad } from '../ui/common';
import { Ambient, FaceMarquee, Sparkle, Sticker, StickerLabel, type SwapWord } from '../ui/playful';
import { openSettings } from './Settings';
import { useNavBottom } from '../ui/chrome';
import { useAppWidth } from '../ui/layout';
import { localAt, freeTag, whenAt } from '../lib/dates';
import { FreeNowPill } from '../ui/FreeNowPill';
import { feedbackDue, useFeedbackPopup } from '../lib/feedbackPrompt';

/** The words that keep changing on the welcome screen ("Rent …"). */
export const HERO_WORDS: SwapWord[] = [
  { text: 'a date.', bg: colors.pink, fg: colors.white },
  { text: 'a mate.', bg: colors.lilacDeep, fg: colors.ink },
  { text: 'a plus-one.', bg: colors.mint, fg: colors.ink },
  { text: 'a gym buddy.', bg: colors.ink, fg: colors.sun },
  { text: 'a city guide.', bg: colors.white, fg: colors.ink },
  { text: 'a dinner date.', bg: colors.peach, fg: colors.ink },
];

/** Activity tiles (dates have their own section further down): a soft pastel each. Short labels so they fit, in German too. */
export const STICKERS: { id: ActId; label: string; bg: string; fg: string; tilt: string }[] = [
  { id: 'coffee', label: 'Coffee', bg: colors.peach, fg: colors.ink, tilt: '-3deg' },
  { id: 'walks', label: 'City walks', bg: colors.mintSoft, fg: colors.ink, tilt: '2deg' },
  { id: 'culture', label: 'Culture', bg: colors.lilac, fg: colors.ink, tilt: '-1.5deg' },
  { id: 'dinner', label: 'Dinner out', bg: colors.blush, fg: colors.ink, tilt: '2.5deg' },
  { id: 'movies', label: 'Movies', bg: colors.sky, fg: colors.ink, tilt: '-2deg' },
  { id: 'sports', label: 'Sports', bg: colors.butter, fg: colors.ink, tilt: '1.5deg' },
];

const STEPS: [string, string, string][] = [
  ['Pick a plan', 'Choose a companion, an activity and a time that suits you.', colors.blush],
  ['Pay safely', 'ZeitMit holds the money. Full refund if they decline.', colors.lilac],
  ['Meet & share your code', 'Meet in public. Your 4-digit code releases the payment.', colors.mintSoft],
];

const berlinHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hour12: false }).format(new Date()));
/** Good morning / afternoon / evening, by the time in Berlin. */
function greeting() {
  const h = berlinHour();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}
/** "Who's free … today?" or, from 5 pm, "… tonight?". */
const heroWord = () => (berlinHour() >= 17 ? 'tonight?' : 'today?');

const DATE_TILES = [colors.pinkSoft, colors.lilacDeep, colors.mint, colors.white];
const TILTS = ['-2deg', '1.5deg', '1.5deg', '-2deg'];

export default function Discover() {
  const top = useTopPad();
  const bottom = useNavBottom() + 90;
  const city = useStore((s) => s.city);
  const first = useStore((s) => s.user?.first ?? '');
  const loading = useStore((s) => s.loading);
  const hasUnread = useStore((s) => s.notifs.some((n) => !n.read));
  const openSheet = useStore((s) => s.openSheet);
  const { openFeedback } = useStore.getState();

  const C = useStore((s) => s.companions);
  const refresh = usePullRefresh();
  const saved = useStore((s) => s.saved);
  const newHere = useStore((s) => s.bookings.length === 0);
  // The next confirmed meet-up: pinned at the top, a tap away from its ticket.
  const nextUp = useStore((s) => s.bookings.filter((b) => b.status === 'confirmed' && b.endsAt > Date.now() / 1000).sort((a, b) => a.startsAt - b.startsAt)[0]);
  const compStatus = useStore((s) => s.companionStatus);
  // The private "How did it go?" for the latest meet-up (pops up once by itself, then stays here as a card).
  const ask = useStore((s) => feedbackDue(s.bookings));
  useFeedbackPopup('customer');
  const width = useAppWidth();
  const soonest = (c: Companion) => (c.freeNow ? 0 : freeOf(c).next ?? Infinity);
  const featured = [...C].sort((a, b) => soonest(a) - soonest(b)).slice(0, 8);
  // Right after launch there may be no approved companions yet.
  const hasCompanions = loading || C.length > 0;
  const walkers = C.filter((c) => c.acts.includes('walks'));
  const dateList = C.filter(isDateCompanion);
  // With only a few companions the featured cards and faces already show everyone: the extra lists
  // would repeat the same people, so they wait until there are more.
  const plenty = C.length >= 4;
  const today = plenty ? C.filter((c) => c.today) : [];
  const coffee = plenty ? C.filter((c) => c.acts.includes('coffee')).slice(0, 4) : [];
  const lgbtq = plenty ? C.filter((c) => c.lgbtq) : [];
  // "Similar interests": interests of the companions you saved, matched against everyone else (only real matches).
  const liked = new Set(C.filter((c) => saved.includes(c.id)).flatMap((c) => c.interests));
  const similar = (plenty ? C : []).filter((c) => !saved.includes(c.id))
    .map((c) => ({ c, shared: c.interests.filter((i) => liked.has(i)) }))
    .filter((x) => x.shared.length > 0)
    .sort((a, b) => b.shared.length - a.shared.length)
    .slice(0, 3);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Ambient kind="sun" />
      <StatusCover color={colors.bg} />
      <ScrollView showsVerticalScrollIndicator={false} refreshControl={refresh} contentContainerStyle={{ paddingTop: top, paddingBottom: bottom }}>
        <Enter>
          {/* Header: the wordmark, the city and notifications */}
          <Row style={{ justifyContent: 'space-between', paddingTop: 8, paddingHorizontal: 24 }}>
            <Logo size={22} />
            <Row style={{ gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(`City: ${city}`)}
                onPress={() => openSheet('city')}
                style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, paddingLeft: 16, paddingRight: 16, borderRadius: 999, backgroundColor: colors.butter }]}
              >
                <Icon name="map-pin" size={16} />
                <Txt size={13} weight={700}>{city}</Txt>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Notifications')}
                onPress={() => router.push('/notifications')}
                style={[{ width: 48, height: 48, borderRadius: 999, backgroundColor: colors.butter, alignItems: 'center', justifyContent: 'center' }]}
              >
                <Icon name="bell" size={20} />
                {hasUnread ? <View style={{ position: 'absolute', top: 10, right: 12, width: 10, height: 10, borderRadius: 999, backgroundColor: colors.pink }} /> : null}
              </Pressable>
            </Row>
          </Row>

          {ask ? (
            <PressBox shadow={4} fx="scale" onPress={() => openFeedback(ask.id)}
              style={{ marginTop: 16, marginHorizontal: 24, padding: 16, borderRadius: 24, backgroundColor: colors.lilac, flexDirection: 'row', alignItems: 'center', gap: 16 }}>
              <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="shield-check" size={20} color={colors.violet} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt size={17} weight={700}>{`How did it go with ${ask.companionName}?`}</Txt>
                <Txt size={13} color={colors.gray600}>Tell us privately whether you felt safe. Only the safety team sees it.</Txt>
              </View>
              <Icon name="chevron-right" size={20} color={colors.gray600} />
            </PressBox>
          ) : null}

          {/* The next meet-up, a tap away from its ticket. */}
          {nextUp ? (
            <PressBox fx="scale" onPress={() => toBookings('upcoming')} style={[{ marginTop: 16, marginHorizontal: 24, minHeight: 64, paddingVertical: 8, paddingLeft: 16, paddingRight: 8, borderRadius: 24, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', gap: 16 }, shadows.button]}>
              <View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: colors.mint }} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt raw size={17} weight={700} color={colors.white} numberOfLines={1}>{`${t(whenAt(nextUp.startsAt))} · ${nextUp.companionName}`}</Txt>
                <Txt raw size={13} color="rgba(255,255,255,.75)" numberOfLines={1}>{`${t(AM[nextUp.act].label)} · ${t(placeFor(nextUp.act, nextUp.place))}`}</Txt>
              </View>
              <View style={{ width: 48, height: 48, borderRadius: 999, backgroundColor: colors.sun, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="arrow-right" size={20} />
              </View>
            </PressBox>
          ) : null}

          {/* Hero: who's free today (tonight, in the evening), the last words on a tilted pink sticker. */}
          <View style={{ paddingTop: 24, paddingHorizontal: 24 }}>
            <Txt size={17} color={colors.gray600}>{`${greeting()}, ${first}`}</Txt>
            <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <H size={34} ls={-0.03}>Who’s free</H>
              <Sparkle size={24} color={colors.pink} style={{ marginTop: 8, marginRight: 24 }} />
            </Row>
            <View style={{ alignSelf: 'flex-start', marginTop: 4, transform: [{ rotate: '-2.5deg' }] }}>
              <Sticker radius={16} style={{ paddingHorizontal: 12, paddingBottom: 2, backgroundColor: colors.pink }}>
                <H size={fitSize(t(heroWord()), width - 96, 34, 22)} ls={-0.03} color={colors.white}>{heroWord()}</H>
              </Sticker>
            </View>
          </View>

          {/* Search entry */}
          <View style={{ paddingTop: 24, paddingHorizontal: 24 }}>
            <Pressable
              accessibilityRole="search"
              accessibilityLabel={t('Search companions')}
              onPress={() => router.navigate({ pathname: '/search', params: { focus: '1' } })}
              style={[{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 64, paddingLeft: 24, paddingRight: 8, borderRadius: 999, backgroundColor: colors.white }, shadows.card]}
            >
              <Icon name="search" size={20} color={colors.gray600} />
              <Txt size={17} color={colors.gray600} numberOfLines={1} style={{ flex: 1 }}>Coffee, museum, dinner…</Txt>
              <View style={{ width: 48, height: 48, borderRadius: 999, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="sliders-horizontal" size={20} color={colors.sun} />
              </View>
            </Pressable>
          </View>

          {/* Activity tiles: one row to scroll, ending with all activities. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 24, paddingBottom: 8, paddingHorizontal: 24 }}>
            {STICKERS.map((st) => {
              const n = C.filter((c) => c.acts.includes(st.id)).length;
              return (
                <PressBox
                  key={st.id}
                  fx="scale"
                  onPress={() => searchWith({ acts: [st.id] })}
                  style={{ width: 96, height: 104, borderRadius: 24, backgroundColor: st.bg, padding: 12, justifyContent: 'space-between' }}
                >
                  <View style={{ width: 40, height: 40, borderRadius: 999, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={AM[st.id].icon} size={20} color={st.fg} />
                  </View>
                  <View>
                    <Txt size={13} weight={700} color={st.fg} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{st.label}</Txt>
                    {n ? <Txt size={13} color={colors.gray600} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{n === 1 ? '1 person' : `${n} people`}</Txt> : null}
                  </View>
                </PressBox>
              );
            })}
            <PressBox fx="scale" onPress={() => router.navigate('/search')}
              style={{ width: 96, height: 104, borderRadius: 24, backgroundColor: colors.white, padding: 12, justifyContent: 'space-between' }}>
              <View style={{ width: 40, height: 40, borderRadius: 999, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="layout-grid" size={20} />
              </View>
              <Txt size={13} weight={700} numberOfLines={2}>All activities</Txt>
            </PressBox>
          </ScrollView>

          {/* Who's free soonest, as big cards; Swipe shows the same people one by one. */}
          {hasCompanions ? (
            <>
              <Row style={{ marginTop: 24, marginBottom: 16, paddingHorizontal: 24, justifyContent: 'space-between', gap: 8 }}>
                <Row style={{ gap: 8, flexShrink: 1 }}>
                  <Txt kind="display" weight={700} size={22} ls={-0.02} numberOfLines={1} style={{ flexShrink: 1 }}>Free soon</Txt>
                  <Sparkle size={16} color={colors.pink} />
                </Row>
                <Row style={{ padding: 4, borderRadius: 999, backgroundColor: colors.track }}>
                  <View style={[{ height: 40, paddingHorizontal: 16, borderRadius: 999, backgroundColor: colors.white, justifyContent: 'center' }, shadows.soft]}>
                    <Txt size={13} weight={700}>List</Txt>
                  </View>
                  <Pressable accessibilityRole="button" onPress={() => pushOnce('/swipe')} style={{ height: 40, paddingHorizontal: 16, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Icon name="layers" size={16} color={colors.gray600} />
                    <Txt size={13} weight={700} color={colors.gray600}>Swipe</Txt>
                  </Pressable>
                </Row>
              </Row>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={272} decelerationRate="fast" contentContainerStyle={{ gap: 16, paddingHorizontal: 24, paddingBottom: 32, paddingTop: 4 }}>
                {loading
                  ? [0, 1].map((i) => <Shimmer key={i} style={{ width: 256, height: 304, borderRadius: 32 }} />)
                  : featured.map((c, i) => <FeaturedCard key={c.id} c={c} i={i} wide={featured.length === 1 ? width - 48 : undefined} />)}
                {!loading && C.length > featured.length ? (
                  <PressBox fx="scale" shadow={4} onPress={() => router.navigate('/search')}
                    style={{ width: 160, height: 304, borderRadius: 32, backgroundColor: colors.white, padding: 24, justifyContent: 'flex-end', gap: 8 }}>
                    <View style={{ width: 48, height: 48, borderRadius: 999, backgroundColor: colors.sun, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="arrow-right" size={20} />
                    </View>
                    <H size={22}>See everyone</H>
                    <Txt size={13} color={colors.gray600}>{`${C.length} in ${city}`}</Txt>
                  </PressBox>
                ) : null}
              </ScrollView>
            </>
          ) : (
            <LaunchCard />
          )}

          {/* Faces */}
          {C.length ? (
            <View style={{ marginBottom: 32 }}>
              <Row style={{ justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24, marginBottom: 16 }}>
                <Txt kind="display" weight={700} size={22} ls={-0.02} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ flex: 1, marginRight: 8 }}>Real people, right here</Txt>
                <StickerLabel label={C.length === 1 ? `1 in ${city}` : `${C.length} in ${city}`} bg={colors.white} tilt={2} />
              </Row>
              <Faces people={C} />
            </View>
          ) : null}

          {/* How it works, for people who haven't booked yet */}
          {newHere ? (
            <Box shadow={4} style={{ marginHorizontal: 24, marginBottom: 32, padding: 24, borderRadius: 32, backgroundColor: colors.white, gap: 16 }}>
              <Txt size={13} weight={700} ls={0.06} color={colors.roseDeep}>HOW IT WORKS</Txt>
              {STEPS.map(([title, body, bg], i) => (
                <Row key={title} style={{ gap: 16, alignItems: 'flex-start' }}>
                  <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: i % 2 ? '5deg' : '-5deg' }] }}>
                    <Txt kind="display" weight={800} size={22}>{String(i + 1)}</Txt>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Txt size={17} weight={700}>{title}</Txt>
                    <Txt size={13} color={colors.gray600}>{body}</Txt>
                  </View>
                </Row>
              ))}
            </Box>
          ) : null}

          {/* Swipe mode + Gift */}
          <Row style={{ gap: 16, paddingHorizontal: 24, paddingBottom: 32, alignItems: 'stretch' }}>
            <PressBox fx="scale" onPress={() => router.push('/swipe')} accessibilityLabel={t('Swipe mode')} style={[tile, { flex: 1.25, backgroundColor: colors.ink, transform: [{ rotate: '-1.5deg' }] }, shadows.button]}>
              <Row style={{ width: '100%', justifyContent: 'space-between' }}>
                <Icon name="layers" size={24} color={colors.sun} />
                <StickerLabel label="NEW" bg={colors.pink} fg={colors.white} tilt={4} style={{ height: 24, paddingHorizontal: 8 }} />
              </Row>
              <H size={fitSize('Swipe mode', ((width - 56) * 1.25) / 2.25 - 32, 22, 17)} ls={-0.02} color={colors.sun}>Swipe mode</H>
            </PressBox>
            <PressBox fx="scale" shadow={4} onPress={() => openSheet('gift', { gift: { amt: 100, to: '', msg: '', done: false } })} accessibilityLabel={t('Gift a date')} style={[tile, { flex: 1, backgroundColor: colors.lilacDeep, transform: [{ rotate: '2deg' }] }]}>
              <Icon name="gift" size={24} color={colors.ink} />
              <H size={fitSize('Gift a date', (width - 56) / 2.25 - 32, 22, 17)} ls={-0.02}>Gift a date</H>
            </PressBox>
          </Row>

          {/* Date experiences */}
          <View style={{ marginHorizontal: 24, marginBottom: 32, paddingTop: 24, paddingBottom: 24, borderRadius: 32, backgroundColor: colors.blush, overflow: 'hidden' }}>
            <View style={{ paddingHorizontal: 24, gap: 8 }}>
              <Row style={{ gap: 8 }}>
                <Icon name="heart" size={16} color={colors.roseDeep} />
                <Txt size={13} weight={700} ls={0.06} color={colors.roseDeep}>DATE EXPERIENCES</Txt>
              </Row>
              <Txt kind="display" weight={700} size={22} ls={-0.02}>A date, a plus-one, or someone for the family lunch</Txt>
              <Txt size={13} color={colors.gray600}>Romantic-style company in public, always within the companion’s own boundaries.</Txt>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 16, paddingHorizontal: 24 }}>
              {ROM.map((id, i) => (
                <PressBox
                  key={id}
                  fx="scale"
                  shadow={3}
                  onPress={() => searchWith({ acts: [id] })}
                  accessibilityLabel={t(AM[id].label)}
                  style={{ width: '47.5%', flexGrow: 1, height: 112, borderRadius: 24, backgroundColor: DATE_TILES[i], padding: 16, justifyContent: 'space-between', alignItems: 'flex-start', transform: [{ rotate: TILTS[i] }] }}
                >
                  <Icon name={AM[id].icon} size={24} />
                  <H size={fitSize(AM[id].label, (width - 96) / 2 - 32, 22, 17)} ls={-0.02}>{AM[id].label}</H>
                </PressBox>
              ))}
            </View>
            {plenty && dateList.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 16, paddingTop: 16, paddingHorizontal: 24 }}>
              {dateList.slice(0, 20).map((c) => (
                <Pressable key={c.id} accessibilityRole="button" onPress={() => openProfile(c.id)} style={{ width: 136, gap: 8 }}>
                  <View style={{ height: 160, borderRadius: 24, overflow: 'hidden' }}><Photo hue={c.hue} url={c.photoUrl} /></View>
                  <View>
                    <Txt size={17} weight={700} numberOfLines={1}>{c.name}{ageStr(c)}</Txt>
                    <Txt size={13} color={colors.gray600}>{eur(rateWithFee(c.rate))}/h · {c.area}</Txt>
                  </View>
                </Pressable>
              ))}
            </ScrollView> : null}
          </View>

          {/* Explore your city */}
          <View style={{ paddingHorizontal: 24 }}>
            <Pressable accessibilityRole="button" onPress={() => searchWith({ acts: ['walks'] })} style={[{ height: 216, borderRadius: 32, overflow: 'hidden' }]}>
              <Stripes hue={250} l={[0.8, 0.77]} c={[0.05, 0.055]} />
              <LinearGradient colors={['rgba(17,17,17,.78)', 'rgba(17,17,17,.32)', 'rgba(17,17,17,.08)']} locations={[0, 0.7, 1]} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
              <View style={{ position: 'absolute', left: 24, right: 24, bottom: 24, gap: 8 }}>
                <Txt size={13} weight={700} ls={0.06} color={colors.sun}>EXPLORE YOUR CITY</Txt>
                <Txt kind="display" weight={700} size={22} ls={-0.02} color={colors.white} style={{ maxWidth: 240 }}>Sunday along the Landwehrkanal</Txt>
                <Row style={{ gap: 8, marginTop: 4 }}>
                  <Row>
                    {walkers.slice(0, 3).map((w) => (
                      <View key={w.id} style={{ width: 32, height: 32, borderRadius: 999, borderWidth: 2, borderColor: colors.white, marginRight: -8, overflow: 'hidden' }}><Photo hue={w.hue} url={w.photoUrl} /></View>
                    ))}
                  </Row>
                  {walkers.length ? <Txt size={13} color="rgba(255,255,255,.85)" style={{ marginLeft: 8, flex: 1 }}>{walkers.length === 1 ? '1 companion who knows the quiet corners' : `${walkers.length} companions who know the quiet corners`}</Txt> : null}
                </Row>
              </View>
            </Pressable>
          </View>

          {hasCompanions ? (
            <>
          {/* Available today */}
          {today.length ? <>
          <SectionHead dot title="Available today" onSeeAll={() => searchWith({ when: 'today' })} style={{ marginTop: 32, marginBottom: 8 }} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 16, paddingHorizontal: 24, paddingBottom: 8 }}>
            {today.slice(0, 20).map((c) => (
              <View key={c.id} style={{ width: 152 }}>
              <Pressable accessibilityRole="button" onPress={() => openProfile(c.id)} style={{ width: 152, gap: 8 }}>
                <View style={{ height: 184, borderRadius: 24, overflow: 'hidden' }}>
                  <Photo hue={c.hue} url={c.photoUrl} />
                  <Txt kind="mono" size={13} weight={500} color="rgba(23,21,43,.5)" style={{ position: 'absolute', left: 8, right: 8, bottom: 8 }}>{c.photoUrl ? '' : c.photo}</Txt>
                </View>
                <View>
                  <Txt size={17} weight={700}>{c.name}{ageStr(c)}</Txt>
                  <Txt size={13} color={colors.gray600}>{eur(rateWithFee(c.rate))}/h · {c.area}</Txt>
                  <FreeLine c={c} />
                </View>
              </Pressable>
              {/* Next to the card, not inside it: a button inside a button can't be reached with a screen reader. */}
              <SaveButton id={c.id} variant="photo" size={40} iconSize={18} style={{ position: 'absolute', top: 8, right: 8 }} />
              </View>
            ))}
          </ScrollView>
          </> : null}

          {/* Coffee & conversation */}
          {coffee.length ? <>
          <SectionHead title="Coffee & conversation" onSeeAll={() => searchWith({ acts: ['coffee'] })} style={{ marginTop: 32, marginBottom: 8 }} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 16, rowGap: 24, paddingHorizontal: 24 }}>
            {coffee.map((c) => (
              <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={c.name} onPress={() => openProfile(c.id)} style={{ width: (Math.min(width, 520) - 64) / 2, gap: 8, minWidth: 0 }}>
                <View style={{ aspectRatio: 4 / 5, borderRadius: 24, overflow: 'hidden' }}>
                  <Photo hue={c.hue} url={c.photoUrl} />
                  <Txt kind="mono" size={13} weight={500} color="rgba(23,21,43,.5)" style={{ position: 'absolute', left: 8, top: 8, right: 8 }}>{c.photoUrl ? '' : c.photo}</Txt>
                  {c.verified ? (
                    <Row style={{ position: 'absolute', left: 8, bottom: 8, height: 24, paddingHorizontal: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.92)', gap: 4 }}>
                      <Icon name="badge-check" size={16} color={colors.green} />
                      <Txt size={13} weight={700}>Verified</Txt>
                    </Row>
                  ) : null}
                </View>
                <View style={{ minWidth: 0 }}>
                  <Row style={{ justifyContent: 'space-between', gap: 8 }}>
                    <Txt size={17} weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>{c.name}{ageStr(c)}</Txt>
                    <Txt size={13}><Txt size={13} color={colors.amber}>★</Txt> {ratingStr(c)}</Txt>
                  </Row>
                  <Txt raw size={13} color={colors.gray600} numberOfLines={1}>{c.tagline}</Txt>
                  <Txt size={13} weight={700}>{eur(rateWithFee(c.rate))} <Txt size={13} color={colors.gray600}>/ hour</Txt></Txt>
                </View>
              </Pressable>
            ))}
          </View>
          </> : null}

          {/* LGBTQ+-friendly */}
          {lgbtq.length ? <>
          <View style={{ marginTop: 32, marginHorizontal: 24, paddingTop: 24, borderTopWidth: 1, borderTopColor: colors.hairline }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt kind="display" weight={700} size={22} ls={-0.02}>LGBTQ+-friendly</Txt>
              <TextButton label="See all" size={13} color={colors.gray600} onPress={() => searchWith({ lgbtq: true })} style={{ minHeight: 48 }} />
            </Row>
            <Row style={{ gap: 8 }}>
              <LinearGradient colors={['#D9435F', '#E99A24', '#178A60', '#3B6FE0', '#111111']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: 32, height: 4, borderRadius: 999 }} />
              <Txt size={13} color={colors.gray600} style={{ flex: 1 }}>Companions who chose to show this on their profile.</Txt>
            </Row>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 16, paddingTop: 16, paddingHorizontal: 24, paddingBottom: 8 }}>
            {lgbtq.map((c) => (
              <PressBox key={c.id} shadow={4} fx="scale" onPress={() => openProfile(c.id)} accessibilityLabel={c.name} style={{ width: 224, flexDirection: 'row', gap: 16, alignItems: 'center', padding: 8, borderRadius: 24, backgroundColor: colors.white }}>
                <View style={{ width: 64, height: 80, borderRadius: 16, overflow: 'hidden' }}><Photo hue={c.hue} url={c.photoUrl} /></View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt size={17} weight={700}>{c.name}{ageStr(c)}</Txt>
                  <Txt size={13} color={colors.gray600} numberOfLines={1}>{c.area} · {c.dist}</Txt>
                  <Txt size={13} weight={700}>{eur(rateWithFee(c.rate))}<Txt size={13} color={colors.gray600}>/h</Txt></Txt>
                </View>
              </PressBox>
            ))}
          </ScrollView>
          </> : null}

          {/* Similar interests */}
          {similar.length ? <>
          <SectionHead title="People with similar interests" style={{ marginTop: 32, marginBottom: 8 }} />
          <View style={{ marginHorizontal: 24, borderRadius: 24, backgroundColor: colors.white, overflow: 'hidden', ...shadows.card }}>
            {similar.map(({ c, shared }, i) => {
              const k = c.id;
              return (
                <Pressable key={k} accessibilityRole="button" accessibilityLabel={c.name} onPress={() => openProfile(k)} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 72, paddingHorizontal: 16, paddingVertical: 8, borderTopWidth: i ? 1 : 0, borderTopColor: colors.hairline }}>
                  <View style={{ width: 48, height: 48, borderRadius: 999, overflow: 'hidden' }}><Photo hue={c.hue} url={c.photoUrl} /></View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt size={17} weight={700}>{c.name}{ageStr(c)}</Txt>
                    <Txt raw size={13} color={colors.gray600}>{shared.length ? `${t('You both like')} ${shared.slice(0, 2).map(t).join(' & ')}` : c.tagline}</Txt>
                  </View>
                  <Txt size={17} weight={700}>{eur(rateWithFee(c.rate))}<Txt size={13} color={colors.gray600}>/h</Txt></Txt>
                  <Icon name="chevron-right" size={20} color={colors.gray400} />
                </Pressable>
              );
            })}
          </View>
          </> : null}

            </>
          ) : null}

          {/* Become a companion */}
          {compStatus === 'none' && C.length > 0 ? (
            <PressBox fx="scale" onPress={() => router.push('/become')} accessibilityLabel={t('Become a companion')} style={[{ marginTop: 32, marginHorizontal: 24, padding: 24, borderRadius: 32, backgroundColor: colors.ink, gap: 8, transform: [{ rotate: '-1deg' }] }, shadows.button]}>
              <Txt size={13} weight={700} ls={0.06} color={colors.sun}>GOT FREE TIME?</Txt>
              <H size={22} ls={-0.02} color={colors.white}>Get paid to hang out.</H>
              <Txt size={13} color="rgba(255,255,255,.75)">Become a companion: you pick the activities, your rate and your hours.</Txt>
              <Row style={{ gap: 8, marginTop: 8 }}>
                <Txt size={17} weight={700} color={colors.sun}>Become a companion</Txt>
                <Icon name="arrow-right" size={20} color={colors.sun} />
              </Row>
            </PressBox>
          ) : null}

          {/* Respectful by design */}
          <Row style={{ marginTop: 32, marginHorizontal: 24, padding: 24, borderRadius: 32, backgroundColor: colors.lilac, gap: 16, alignItems: 'flex-start' }}>
            <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="shield-check" size={20} color={colors.violet} />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <Txt size={17} weight={700}>Respectful by design</Txt>
              <Txt size={13} color={colors.gray600}>Every meeting is in a public place, booked and paid through ZeitMit, and covered by our community guidelines.</Txt>
              <TextButton label="How we keep it safe →" size={13} onPress={() => openSettings('guidelines')} style={{ alignSelf: 'flex-start', minHeight: 40 }} />
            </View>
          </Row>
        </Enter>
      </ScrollView>
    </View>
  );
}

const tile = {
  height: 104, borderRadius: 24, padding: 16,
  justifyContent: 'space-between' as const, alignItems: 'flex-start' as const,
};

export function Logo({ size, bangColor = colors.pink, color = colors.ink }: { size: number; bangColor?: string; color?: string }) {
  return (
    <H size={size} ls={-0.03} color={color}>
      zeitmit<Txt kind="display" weight={800} size={size} color={bangColor}>!</Txt>
    </H>
  );
}

/** The row of faces; pauses while another tab is open (again without redrawing the page). */
function Faces({ people }: { people: Companion[] }) {
  return <FaceMarquee people={people} running={useIsFocused()} onOpen={openProfile} />;
}

/** When they're next free on a card: in person when they're free that day, otherwise a video date ("Video today · 21:00"). */
function FreeLine({ c }: { c: Companion }) {
  if (c.freeNow) return <FreeNowPill />;
  const f = freeOf(c);
  if (!f.next) return null;
  const at = localAt(f.next);
  return <Txt size={13} weight={700} color={colors.green} numberOfLines={1}>{freeTag(at.date, at.time, f.video)}</Txt>;
}

/** A person card: photo on top, name and price below, a tilted sticker for what's special and the save heart. */
function FeaturedCard({ c, i, wide }: { c: Companion; i: number; wide?: number }) {
  const w = wide ?? 256;
  // A sticker that says what's special: free today, the rating, or that they're new.
  const f = freeOf(c);
  const free = f.today && f.next ? localAt(f.next).time : null;
  const badge = c.freeNow ? { text: 'Free now · video', bg: colors.mint, fg: colors.ink }
    : free ? { text: f.video ? `Video from ${free}` : `Free from ${free}`, bg: colors.mint, fg: colors.ink }
    : c.rating ? { text: `★ ${ratingStr(c)}`, bg: colors.sun, fg: colors.ink }
      : { text: 'New', bg: colors.pink, fg: colors.white };
  return (
    <Enter>
      <View style={[{ width: w, height: 304, borderRadius: 32, backgroundColor: colors.white }, shadows.card]}>
        <Pressable
          accessibilityRole="button"
          onPress={() => openProfile(c.id)}
          style={{ flex: 1, borderRadius: 32, overflow: 'hidden' }}
        >
          <View style={{ height: 192, overflow: 'hidden' }}>
            <Photo hue={c.hue} url={c.photoUrl} />
            {c.photoUrl ? null : <Txt kind="mono" size={13} weight={500} color="rgba(23,21,43,.5)" style={{ position: 'absolute', left: 16, right: 16, bottom: 12 }}>{c.photo}</Txt>}
          </View>
          <View style={{ paddingTop: 16, paddingHorizontal: 20 }}>
            <Row style={{ gap: 4 }}>
              <Txt size={17} weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>{c.name}{ageStr(c)}</Txt>
              {c.verified ? <Icon name="badge-check" size={16} color={colors.green} /> : null}
            </Row>
            <Txt raw size={13} color={colors.gray600} numberOfLines={1}>{c.tagline}</Txt>
            <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
              <Txt size={13} color={colors.gray600} numberOfLines={1} style={{ flexShrink: 1 }}>{c.area}</Txt>
              <Txt size={13} color={colors.gray600}>
                <Txt size={17} weight={700}>{eur(rateWithFee(c.rate))}</Txt>/h
              </Txt>
            </Row>
          </View>
        </Pressable>
        <StickerLabel label={badge.text} bg={badge.bg} fg={badge.fg} tilt={i % 2 ? 4 : -4} style={{ position: 'absolute', top: 16, left: 16 }} />
        <SaveButton id={c.id} variant="photo" size={48} iconSize={20} style={{ position: 'absolute', top: 12, right: 12 }} />
      </View>
    </Enter>
  );
}

/** Shown on Discover while no companion has been approved yet. */
function LaunchCard() {
  const status = useStore((s) => s.companionStatus);
  return (
    <Box shadow={4} style={{ marginTop: 24, marginHorizontal: 24, marginBottom: 32, padding: 24, borderRadius: 32, backgroundColor: colors.white, gap: 8 }}>
      <Txt size={13} weight={700} ls={0.06} color={colors.roseDeep}>JUST LAUNCHED IN BERLIN</Txt>
      <H size={22} ls={-0.02}>The first companions are joining now</H>
      <Txt size={13} color={colors.gray600}>We check every profile and ID before it goes live, so it takes a little while. We’ll show new companions here as soon as they’re approved.</Txt>
      {status === 'none' || status === 'rejected' ? (
        <PrimaryButton label="Become one of the first" onPress={() => router.push('/become')} style={{ marginTop: 8 }} />
      ) : status === 'pending' ? (
        <Txt size={13} weight={700} color={colors.gray600}>Your companion profile is in review.</Txt>
      ) : null}
    </Box>
  );
}
