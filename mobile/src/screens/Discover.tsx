import { Pressable, ScrollView, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useIsFocused } from 'expo-router';
import { colors } from '../theme';
import { AM, ageStr, freeOf, placeFor, rateWithFee, ratingStr, ROM, eur, isDateCompanion, type ActId, type Companion } from '../data';
import { useStore } from '../store';
import { openProfile, pushOnce, searchWith, toBookings } from '../nav';
import { Icon } from '../ui/Icon';
import { Box, Enter, fitSize, H, PressBox, Row, Shimmer, Stripes, Txt, Photo } from '../ui/primitives';
import { t } from '../i18n';
import { PrimaryButton, SaveButton, SectionHead, StatusCover, TextButton, usePullRefresh, useTopPad } from '../ui/common';
import { FaceMarquee, Sticker, type SwapWord } from '../ui/playful';
import { openSettings } from './Settings';
import { useNavBottom } from '../ui/chrome';
import { useAppWidth } from '../ui/layout';
import { oklch } from '../lib/oklch';
import { localAt, freeTag, whenAt } from '../lib/dates';
import { FreeNowPill } from '../ui/FreeNowPill';
import { feedbackDue, useFeedbackPopup } from '../lib/feedbackPrompt';

/** The words that keep changing on the welcome screen ("Rent …"). */
export const HERO_WORDS: SwapWord[] = [
  { text: 'a date.', bg: colors.pink, fg: colors.white },
  { text: 'a mate.', bg: colors.violet, fg: colors.white },
  { text: 'a plus-one.', bg: colors.mint, fg: colors.ink },
  { text: 'a gym buddy.', bg: colors.ink, fg: colors.sun },
  { text: 'a city guide.', bg: colors.white, fg: colors.ink },
  { text: 'a dinner date.', bg: colors.rose, fg: colors.white },
];

/** Big tilted activity stickers (dates have their own section further down). Short labels so they fit, in German too. */
export const STICKERS: { id: ActId; label: string; bg: string; fg: string; tilt: string }[] = [
  { id: 'coffee', label: 'Coffee', bg: colors.pink, fg: colors.white, tilt: '-3deg' },
  { id: 'walks', label: 'City walks', bg: colors.violet, fg: colors.white, tilt: '2deg' },
  { id: 'culture', label: 'Culture', bg: colors.mint, fg: colors.ink, tilt: '-1.5deg' },
  { id: 'dinner', label: 'Dinner out', bg: colors.white, fg: colors.ink, tilt: '2.5deg' },
  { id: 'movies', label: 'Movies', bg: colors.ink, fg: colors.sun, tilt: '-2deg' },
  { id: 'sports', label: 'Sports', bg: colors.amber, fg: colors.ink, tilt: '1.5deg' },
];

const STEPS: [string, string, string][] = [
  ['Pick a plan', 'Choose a companion, an activity and a time that suits you.', colors.pink],
  ['Pay safely', 'ZeitMit holds the money. Full refund if they decline.', colors.violet],
  ['Meet & share your code', 'Meet in public. Your 4-digit code releases the payment.', colors.mint],
];

const berlinHour = () => Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', hour12: false }).format(new Date()));
/** Good morning / afternoon / evening, by the time in Berlin. */
function greeting() {
  const h = berlinHour();
  return h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}
/** "Who's free … today?" or, from 5 pm, "… tonight?". */
const heroWord = () => (berlinHour() >= 17 ? 'tonight?' : 'today?');

const DATE_TILES = [
  { bg: colors.pink, fg: colors.white },
  { bg: colors.violet, fg: colors.white },
  { bg: colors.mint, fg: colors.ink },
  { bg: colors.white, fg: colors.ink },
];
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
    <View style={{ flex: 1, backgroundColor: colors.sun }}>
      <StatusCover color={colors.sun} />
      <ScrollView showsVerticalScrollIndicator={false} refreshControl={refresh} contentContainerStyle={{ paddingTop: top, paddingBottom: bottom }}>
        <Enter>
          {/* Header */}
          <Row style={{ justifyContent: 'space-between', paddingTop: 8, paddingHorizontal: 20 }}>
            <Logo size={24} />
            <Row style={{ gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(`City: ${city}`)}
                onPress={() => openSheet('city')}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 40, paddingLeft: 10, paddingRight: 12, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.white }}
              >
                <Icon name="map-pin" size={16} />
                <Txt size={14} weight={600}>{city}</Txt>
                <Icon name="chevron-down" size={14} color={colors.gray600} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('Notifications')}
                onPress={() => router.push('/notifications')}
                style={{ width: 40, height: 40, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name="bell" size={18} />
                {hasUnread ? <View style={{ position: 'absolute', top: 7, right: 8, width: 12, height: 12, borderRadius: 999, backgroundColor: colors.red, borderWidth: 2, borderColor: colors.white }} /> : null}
              </Pressable>
            </Row>
          </Row>

          {ask ? (
            <PressBox shadow={4} fx="push" onPress={() => openFeedback(ask.id)}
              style={{ marginTop: 16, marginHorizontal: 20, padding: 14, borderRadius: 20, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.lilac, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="shield-check" size={20} />
              </View>
              <View style={{ flex: 1 }}>
                <Txt size={15} weight={700}>{`How did it go with ${ask.companionName}?`}</Txt>
                <Txt size={13} lh={1.4} color={colors.gray800}>Tell us privately whether you felt safe. Only the safety team sees it.</Txt>
              </View>
              <Icon name="chevron-right" size={18} color={colors.gray600} />
            </PressBox>
          ) : null}

          {/* The next meet-up, a tap away from its ticket. */}
          {nextUp ? (
            <PressBox fx="push" onPress={() => toBookings('upcoming')} style={{ marginTop: 14, marginHorizontal: 20, minHeight: 56, paddingVertical: 8, paddingLeft: 16, paddingRight: 8, borderRadius: 18, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
              <View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: colors.mint }} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt raw size={14} weight={700} color={colors.white} numberOfLines={1}>{`${t(whenAt(nextUp.startsAt))} · ${nextUp.companionName}`}</Txt>
                <Txt raw size={12} color="rgba(255,255,255,.75)" numberOfLines={1}>{`${t(AM[nextUp.act].label)} · ${t(placeFor(nextUp.act, nextUp.place))}`}</Txt>
              </View>
              <View style={{ width: 36, height: 36, borderRadius: 999, backgroundColor: colors.sun, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="arrow-right" size={18} />
              </View>
            </PressBox>
          ) : null}

          {/* Hero: who's free today (tonight, in the evening), the last words on a tilted pink sticker. */}
          <View style={{ paddingTop: 20, paddingHorizontal: 20 }}>
            <Txt size={15} color={colors.gray600} style={{ marginBottom: 2 }}>{`${greeting()}, ${first}`}</Txt>
            <H size={44} lh={48} ls={-0.045}>Who’s free</H>
            <View style={{ alignSelf: 'flex-start', marginTop: 6, transform: [{ rotate: '-2.5deg' }] }}>
              <Sticker shadow={4} radius={16} style={{ paddingHorizontal: 14, paddingBottom: 2, backgroundColor: colors.pink }}>
                <H size={fitSize(t(heroWord()), width - 90, 44, 24)} lh={50} ls={-0.045} color={colors.white}>{heroWord()}</H>
              </Sticker>
            </View>
          </View>

          {/* Search entry */}
          <View style={{ paddingTop: 20, paddingHorizontal: 20 }}>
            <Pressable
              accessibilityRole="search"
              accessibilityLabel={t('Search companions')}
              onPress={() => router.navigate({ pathname: '/search', params: { focus: '1' } })}
              style={{
                flexDirection: 'row', alignItems: 'center', gap: 12, height: 56, paddingLeft: 18, paddingRight: 8, borderRadius: 18, borderWidth: 2, borderColor: colors.ink,
                backgroundColor: colors.white, shadowColor: colors.ink, shadowOpacity: 0.3, shadowRadius: 12, shadowOffset: { width: 0, height: 8 }, elevation: 4,
              }}
            >
              <Icon name="search" size={20} />
              <Txt size={15} color={colors.gray600} style={{ flex: 1 }}>Coffee, museum, dinner…</Txt>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="sliders-horizontal" size={17} color={colors.white} />
              </View>
            </Pressable>
          </View>

          {/* Activity stickers: one row to scroll (the same tilted stickers), ending with all activities. */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10, paddingTop: 22, paddingBottom: 12, paddingHorizontal: 20 }}>
            {STICKERS.map((st) => {
              const n = C.filter((c) => c.acts.includes(st.id)).length;
              // Small text needs more contrast than the big stickers: dark text on pink, and a lighter violet.
              const bg = st.id === 'walks' ? colors.lilac : st.bg;
              const fg = st.id === 'coffee' || st.id === 'walks' ? colors.ink : st.fg;
              return (
                <PressBox
                  key={st.id}
                  fx="push"
                  shadow={3}
                  onPress={() => searchWith({ acts: [st.id] })}
                  style={{ width: 92, height: 92, borderRadius: 20, borderWidth: 2, borderColor: colors.ink, backgroundColor: bg, padding: 10, justifyContent: 'space-between', transform: [{ rotate: st.tilt }] }}
                >
                  <Icon name={AM[st.id].icon} size={22} color={fg} />
                  <View>
                    <Txt kind="display" weight={800} size={fitSize(t(st.label), 70, 15, 11)} lh={1.06} ls={-0.02} color={fg} numberOfLines={2}>{st.label}</Txt>
                    {n ? <Txt size={11} weight={600} color={fg} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={{ marginTop: 2 }}>{n === 1 ? '1 person' : `${n} people`}</Txt> : null}
                  </View>
                </PressBox>
              );
            })}
            <PressBox fx="push" shadow={3} onPress={() => router.navigate('/search')}
              style={{ width: 92, height: 92, borderRadius: 20, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.cream, padding: 10, justifyContent: 'space-between', transform: [{ rotate: '-1deg' }] }}>
              <Icon name="layout-grid" size={22} />
              <Txt kind="display" weight={800} size={fitSize(t('All activities'), 70, 15, 11)} lh={1.06} ls={-0.02} numberOfLines={2}>All activities</Txt>
            </PressBox>
          </ScrollView>

          {/* Who's free soonest, as big cards; Swipe shows the same people one by one. */}
          {hasCompanions ? (
            <>
              <Row style={{ marginTop: 14, marginBottom: 12, paddingHorizontal: 20, justifyContent: 'space-between', gap: 10 }}>
                <Txt kind="display" weight={800} size={24} ls={-0.02} numberOfLines={1} style={{ flexShrink: 1 }}>Free soon</Txt>
                <Row style={{ padding: 3, borderRadius: 999, backgroundColor: 'rgba(17,17,17,.1)' }}>
                  <View style={{ height: 32, paddingHorizontal: 14, borderRadius: 999, backgroundColor: colors.ink, justifyContent: 'center' }}>
                    <Txt size={13} weight={700} color={colors.white}>List</Txt>
                  </View>
                  <Pressable accessibilityRole="button" onPress={() => pushOnce('/swipe')} style={{ height: 32, paddingHorizontal: 12, borderRadius: 999, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Icon name="layers" size={14} />
                    <Txt size={13} weight={700}>Swipe</Txt>
                  </Pressable>
                </Row>
              </Row>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} snapToInterval={272} decelerationRate="fast" contentContainerStyle={{ gap: 16, paddingHorizontal: 20, paddingBottom: 22 }}>
                {loading
                  ? [0, 1].map((i) => <Shimmer key={i} style={{ width: 252, height: 336, borderRadius: 24 }} />)
                  : featured.map((c, i) => <FeaturedCard key={c.id} c={c} i={i} wide={featured.length === 1 ? width - 46 : undefined} />)}
                {!loading && C.length > featured.length ? (
                  <PressBox fx="push" shadow={4} onPress={() => router.navigate('/search')}
                    style={{ width: 150, height: 336, borderRadius: 24, borderWidth: 2.5, borderColor: colors.ink, backgroundColor: colors.white, padding: 18, justifyContent: 'flex-end', gap: 8 }}>
                    <Icon name="arrow-right" size={26} />
                    <H size={22} lh={1.1}>See everyone</H>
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
            <View style={{ marginTop: 22, marginBottom: 26 }}>
              <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end', paddingHorizontal: 20, marginBottom: 12 }}>
                <Txt kind="display" weight={700} size={22} ls={-0.02} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} style={{ flex: 1, marginRight: 10 }}>Real people, right here</Txt>
                <Sticker shadow={3} radius={999} style={{ paddingHorizontal: 10, paddingVertical: 3, backgroundColor: colors.white }}>
                  <Txt size={12} weight={700}>{C.length === 1 ? `1 in ${city}` : `${C.length} in ${city}`}</Txt>
                </Sticker>
              </Row>
              <Faces people={C} />
            </View>
          ) : null}

          {/* How it works, for people who haven't booked yet */}
          {newHere ? (
            <Box shadow={5} style={{ marginHorizontal: 20, marginBottom: 26, padding: 18, borderRadius: 24, backgroundColor: colors.white, borderWidth: 2.5, borderColor: colors.ink, gap: 14 }}>
              <Txt kind="mono" size={11} weight={600} ls={0.08} color={colors.roseDeep}>HOW IT WORKS</Txt>
              {STEPS.map(([title, body, bg], i) => (
                <Row key={title} style={{ gap: 14, alignItems: 'flex-start' }}>
                  <View style={{ width: 44, height: 44, borderRadius: 14, backgroundColor: bg, borderWidth: 2.5, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: i % 2 ? '5deg' : '-5deg' }] }}>
                    <Txt kind="display" weight={800} size={22} color={i === 2 ? colors.ink : colors.white}>{String(i + 1)}</Txt>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Txt size={16} weight={700}>{title}</Txt>
                    <Txt size={13} lh={1.45} color={colors.gray800}>{body}</Txt>
                  </View>
                </Row>
              ))}
            </Box>
          ) : null}

          {/* Swipe mode + Gift */}
          <Row style={{ gap: 12, paddingHorizontal: 20, paddingBottom: 26, alignItems: 'stretch' }}>
            <PressBox fx="push" shadow={4} onPress={() => router.push('/swipe')} accessibilityLabel={t('Swipe mode')} style={[tile, { flex: 1.25, backgroundColor: colors.ink, transform: [{ rotate: '-1.5deg' }] }]}>
              <Row style={{ width: '100%', justifyContent: 'space-between' }}>
                <Icon name="layers" size={24} color={colors.sun} />
                <View style={{ height: 22, paddingHorizontal: 8, borderRadius: 999, backgroundColor: colors.pink, justifyContent: 'center' }}>
                  <Txt size={11} weight={700} color={colors.white}>NEW</Txt>
                </View>
              </Row>
              <H size={fitSize('Swipe mode', ((width - 52) * 1.25) / 2.25 - 33, 22)} lh={1.05} ls={-0.02} color={colors.sun}>Swipe mode</H>
            </PressBox>
            <PressBox fx="push" shadow={4} onPress={() => openSheet('gift', { gift: { amt: 100, to: '', msg: '', done: false } })} accessibilityLabel={t('Gift a date')} style={[tile, { flex: 1, backgroundColor: colors.violet, transform: [{ rotate: '2deg' }] }]}>
              <Icon name="gift" size={24} color={colors.white} />
              <H size={fitSize('Gift a date', (width - 52) / 2.25 - 33, 22)} lh={1.05} ls={-0.02} color={colors.white}>Gift a date</H>
            </PressBox>
          </Row>

          {/* Date experiences */}
          <View style={{ marginTop: 6, marginHorizontal: 20, marginBottom: 28, paddingTop: 20, paddingBottom: 18, borderRadius: 26, backgroundColor: colors.blush, overflow: 'hidden' }}>
            <View style={{ paddingHorizontal: 20, gap: 8 }}>
              <Row style={{ gap: 6 }}>
                <Icon name="heart" size={13} color={colors.roseDeep} />
                <Txt kind="mono" size={11} weight={600} ls={0.08} color={colors.roseDeep}>DATE EXPERIENCES</Txt>
              </Row>
              <Txt kind="display" weight={700} size={22} lh={1.12} ls={-0.025}>A date, a plus-one, or someone for the family lunch</Txt>
              <Txt size={13} lh={1.5} color={colors.gray800}>Romantic-style company in public, always within the companion’s own boundaries.</Txt>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, paddingTop: 16, paddingHorizontal: 20, paddingBottom: 4 }}>
              {ROM.map((id, i) => (
                <PressBox
                  key={id}
                  fx="push"
                  shadow={4}
                  onPress={() => searchWith({ acts: [id] })}
                  accessibilityLabel={t(AM[id].label)}
                  style={{ width: '47.5%', flexGrow: 1, height: 118, borderRadius: 22, borderWidth: 2.5, borderColor: colors.ink, backgroundColor: DATE_TILES[i].bg, padding: 14, justifyContent: 'space-between', alignItems: 'flex-start', transform: [{ rotate: TILTS[i] }] }}
                >
                  <Icon name={AM[id].icon} size={24} color={DATE_TILES[i].fg} />
                  <H size={fitSize(AM[id].label, (width - 90) / 2 - 33, 21)} lh={1.05} ls={-0.02} color={DATE_TILES[i].fg}>{AM[id].label}</H>
                </PressBox>
              ))}
            </View>
            {plenty && dateList.length ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingTop: 16, paddingHorizontal: 20 }}>
              {dateList.slice(0, 20).map((c) => (
                <Pressable key={c.id} accessibilityRole="button" onPress={() => openProfile(c.id)} style={{ width: 132, gap: 8 }}>
                  <View style={{ height: 160, borderRadius: 18, overflow: 'hidden' }}><Photo hue={c.hue} url={c.photoUrl} /></View>
                  <View style={{ paddingHorizontal: 2 }}>
                    <Txt size={14} weight={600} numberOfLines={1}>{c.name}{ageStr(c)}</Txt>
                    <Txt size={12} color={colors.gray800}>{eur(rateWithFee(c.rate))}/h · {c.area}</Txt>
                  </View>
                </Pressable>
              ))}
            </ScrollView> : null}
          </View>

          {/* Explore your city */}
          <View style={{ paddingTop: 10, paddingHorizontal: 20 }}>
            <Pressable accessibilityRole="button" onPress={() => searchWith({ acts: ['walks'] })} style={{ height: 216, borderRadius: 26, overflow: 'hidden' }}>
              <Stripes hue={250} l={[0.8, 0.77]} c={[0.05, 0.055]} />
              <LinearGradient colors={['rgba(18,14,38,.82)', 'rgba(18,14,38,.35)', 'rgba(18,14,38,.1)']} locations={[0, 0.7, 1]} start={{ x: 0, y: 0.4 }} end={{ x: 1, y: 0.6 }} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
              <View style={{ position: 'absolute', left: 20, right: 20, bottom: 20, gap: 8 }}>
                <Txt kind="mono" size={11} weight={600} ls={0.08} color={colors.sun}>EXPLORE YOUR CITY</Txt>
                <Txt kind="display" weight={700} size={24} lh={1.1} ls={-0.025} color={colors.white} style={{ maxWidth: 240 }}>Sunday along the Landwehrkanal</Txt>
                <Row style={{ gap: 10, marginTop: 4 }}>
                  <Row>
                    {walkers.slice(0, 3).map((w) => (
                      <View key={w.id} style={{ width: 28, height: 28, borderRadius: 999, borderWidth: 2, borderColor: '#2A2142', marginRight: -8, overflow: 'hidden' }}><Photo hue={w.hue} url={w.photoUrl} /></View>
                    ))}
                  </Row>
                  {walkers.length ? <Txt size={13} color="rgba(255,255,255,.85)" style={{ marginLeft: 8 }}>{walkers.length === 1 ? '1 companion who knows the quiet corners' : `${walkers.length} companions who know the quiet corners`}</Txt> : null}
                </Row>
              </View>
            </Pressable>
          </View>

          {hasCompanions ? (
            <>
          {/* Available today */}
          {today.length ? <>
          <SectionHead dot title="Available today" onSeeAll={() => searchWith({ when: 'today' })} style={{ marginTop: 32, marginBottom: 14 }} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingHorizontal: 20, paddingBottom: 4 }}>
            {today.slice(0, 20).map((c) => (
              <View key={c.id} style={{ width: 148 }}>
              <Pressable accessibilityRole="button" onPress={() => openProfile(c.id)} style={{ width: 148, gap: 10 }}>
                <View style={{ height: 184, borderRadius: 20, overflow: 'hidden' }}>
                  <Photo hue={c.hue} url={c.photoUrl} />
                  <Txt kind="mono" size={11} weight={500} lh={1.4} color="rgba(23,21,43,.5)" style={{ position: 'absolute', left: 10, right: 10, bottom: 10 }}>{c.photoUrl ? '' : c.photo}</Txt>
                </View>
                <View style={{ gap: 2, paddingHorizontal: 2 }}>
                  <Txt size={15} weight={600}>{c.name}{ageStr(c)}</Txt>
                  <Txt size={13} color={colors.gray600}>{eur(rateWithFee(c.rate))}/h · {c.area}</Txt>
                  <FreeLine c={c} />
                </View>
              </Pressable>
              {/* Next to the card, not inside it: a button inside a button can't be reached with a screen reader. */}
              <SaveButton id={c.id} variant="photo" size={32} iconSize={15} style={{ position: 'absolute', top: 8, right: 8 }} />
              </View>
            ))}
          </ScrollView>
          </> : null}

          {/* Coffee & conversation */}
          {coffee.length ? <>
          <SectionHead title="Coffee & conversation" onSeeAll={() => searchWith({ acts: ['coffee'] })} style={{ marginTop: 32, marginBottom: 14 }} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', columnGap: 12, rowGap: 18, paddingHorizontal: 20 }}>
            {coffee.map((c) => (
              <Pressable key={c.id} accessibilityRole="button" accessibilityLabel={c.name} onPress={() => openProfile(c.id)} style={{ width: (Math.min(width, 520) - 52) / 2, gap: 10, minWidth: 0 }}>
                <View style={{ aspectRatio: 4 / 5, borderRadius: 20, overflow: 'hidden' }}>
                  <Photo hue={c.hue} url={c.photoUrl} />
                  <Txt kind="mono" size={11} weight={500} lh={1.4} color="rgba(23,21,43,.5)" style={{ position: 'absolute', left: 10, top: 10, right: 10 }}>{c.photoUrl ? '' : c.photo}</Txt>
                  {c.verified ? (
                    <Row style={{ position: 'absolute', left: 10, bottom: 10, height: 24, paddingHorizontal: 8, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.92)', gap: 4 }}>
                      <Icon name="badge-check" size={13} />
                      <Txt size={11} weight={600}>Verified</Txt>
                    </Row>
                  ) : null}
                </View>
                <View style={{ gap: 3, paddingHorizontal: 2, minWidth: 0 }}>
                  <Row style={{ justifyContent: 'space-between', gap: 6 }}>
                    <Txt size={15} weight={600} numberOfLines={1} style={{ flexShrink: 1 }}>{c.name}{ageStr(c)}</Txt>
                    <Txt size={13}><Txt size={13} color={colors.amber}>★</Txt> {ratingStr(c)}</Txt>
                  </Row>
                  <Txt raw size={13} lh={1.35} color={colors.gray600} numberOfLines={1}>{c.tagline}</Txt>
                  <Txt size={13} weight={600} style={{ marginTop: 2 }}>{eur(rateWithFee(c.rate))} <Txt size={13} color={colors.gray600}>/ hour</Txt></Txt>
                </View>
              </Pressable>
            ))}
          </View>
          </> : null}

          {/* LGBTQ+-friendly */}
          {lgbtq.length ? <>
          <View style={{ marginTop: 36, marginHorizontal: 20, paddingTop: 22, paddingBottom: 6, borderTopWidth: 2, borderTopColor: colors.ink }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Txt kind="display" weight={700} size={22} ls={-0.02}>LGBTQ+-friendly</Txt>
              <TextButton label="See all" onPress={() => searchWith({ lgbtq: true })} />
            </Row>
            <Row style={{ gap: 8, marginTop: 6 }}>
              <LinearGradient colors={['#D9435F', '#E99A24', '#178A60', '#3B6FE0', '#111111']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }} style={{ width: 28, height: 4, borderRadius: 999 }} />
              <Txt size={13} lh={1.4} color={colors.gray600} style={{ flex: 1 }}>Companions who chose to show this on their profile.</Txt>
            </Row>
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 12, paddingTop: 14, paddingHorizontal: 20, paddingBottom: 8 }}>
            {lgbtq.map((c) => (
              <PressBox key={c.id} shadow={4} fx="push" onPress={() => openProfile(c.id)} accessibilityLabel={c.name} style={{ width: 220, flexDirection: 'row', gap: 12, alignItems: 'center', padding: 10, borderRadius: 20, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink }}>
                <View style={{ width: 64, height: 76, borderRadius: 14, overflow: 'hidden' }}><Photo hue={c.hue} url={c.photoUrl} /></View>
                <View style={{ gap: 3, flex: 1, minWidth: 0 }}>
                  <Txt size={15} weight={600}>{c.name}{ageStr(c)}</Txt>
                  <Txt size={12} color={colors.gray600} numberOfLines={1}>{c.area} · {c.dist}</Txt>
                  <Txt size={13} weight={600}>{eur(rateWithFee(c.rate))}<Txt size={13} color={colors.gray600}>/h</Txt></Txt>
                </View>
              </PressBox>
            ))}
          </ScrollView>
          </> : null}

          {/* Similar interests */}
          {similar.length ? <>
          <SectionHead title="People with similar interests" style={{ marginTop: 28, marginBottom: 6 }} />
          <View style={{ paddingHorizontal: 20 }}>
            {similar.map(({ c, shared }) => {
              const k = c.id;
              return (
                <Pressable key={k} accessibilityRole="button" accessibilityLabel={c.name} onPress={() => openProfile(k)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderBottomWidth: 2, borderBottomColor: colors.ink }}>
                  <View style={{ width: 52, height: 52, borderRadius: 999, overflow: 'hidden' }}><Photo hue={c.hue} url={c.photoUrl} /></View>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Txt size={15} weight={600}>{c.name}{ageStr(c)}</Txt>
                    <Txt raw size={13} color={colors.gray600}>{shared.length ? `${t('You both like')} ${shared.slice(0, 2).map(t).join(' & ')}` : c.tagline}</Txt>
                  </View>
                  <Txt size={14} weight={600}>{eur(rateWithFee(c.rate))}<Txt size={14} color={colors.gray600}>/h</Txt></Txt>
                  <Icon name="chevron-right" size={18} color={colors.gray400} />
                </Pressable>
              );
            })}
          </View>
          </> : null}

            </>
          ) : null}

          {/* Become a companion */}
          {compStatus === 'none' && C.length > 0 ? (
            <PressBox fx="push" shadow={5} shadowColor={colors.pink} onPress={() => router.push('/become')} accessibilityLabel={t('Become a companion')} style={{ marginTop: 32, marginHorizontal: 20, padding: 20, borderRadius: 24, backgroundColor: colors.ink, gap: 8, transform: [{ rotate: '-1deg' }] }}>
              <Txt kind="mono" size={11} weight={600} ls={0.08} color={colors.sun}>GOT FREE TIME?</Txt>
              <H size={26} lh={28} ls={-0.03} color={colors.white}>Get paid to hang out.</H>
              <Txt size={13} lh={1.5} color="rgba(255,255,255,.75)">Become a companion: you pick the activities, your rate and your hours.</Txt>
              <Row style={{ gap: 6, marginTop: 6 }}>
                <Txt size={14} weight={700} color={colors.sun}>Become a companion</Txt>
                <Icon name="arrow-right" size={16} color={colors.sun} />
              </Row>
            </PressBox>
          ) : null}

          {/* Respectful by design */}
          <Row style={{ marginTop: 28, marginHorizontal: 20, padding: 18, borderRadius: 20, backgroundColor: colors.lilac, gap: 14, alignItems: 'flex-start' }}>
            <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="shield-check" size={20} />
            </View>
            <View style={{ flex: 1, gap: 6 }}>
              <Txt size={15} weight={700}>Respectful by design</Txt>
              <Txt size={13} lh={1.5} color={colors.gray800}>Every meeting is in a public place, booked and paid through ZeitMit, and covered by our community guidelines.</Txt>
              <TextButton label="How we keep it safe →" size={13} onPress={() => openSettings('guidelines')} style={{ alignSelf: 'flex-start', paddingVertical: 2 }} />
            </View>
          </Row>
        </Enter>
      </ScrollView>
    </View>
  );
}

const tile = {
  height: 104, borderRadius: 22, borderWidth: 2.5, borderColor: colors.ink, padding: 14,
  justifyContent: 'space-between' as const, alignItems: 'flex-start' as const,
};

export function Logo({ size, bangColor = colors.pink, color = colors.ink }: { size: number; bangColor?: string; color?: string }) {
  return (
    <H size={size} ls={-0.035} color={color}>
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
  return <Txt size={12} weight={600} color={colors.green} numberOfLines={1}>{freeTag(at.date, at.time, f.video)}</Txt>;
}

function FeaturedCard({ c, i, wide }: { c: Companion; i: number; wide?: number }) {
  const w = wide ?? 252;
  // A sticker that says what's special: free today, the rating, or that they're new.
  const f = freeOf(c);
  const free = f.today && f.next ? localAt(f.next).time : null;
  const badge = c.freeNow ? { text: 'Free now · video', bg: colors.mint, fg: colors.ink }
    : free ? { text: f.video ? `Video from ${free}` : `Free from ${free}`, bg: colors.mint, fg: colors.ink }
    : c.rating ? { text: `★ ${ratingStr(c)}`, bg: colors.sun, fg: colors.ink }
      : { text: 'New', bg: colors.pink, fg: colors.white };
  return (
    <Enter>
      <View style={{ width: w + 5, height: 341 }}>
        <View pointerEvents="none" style={{ position: 'absolute', top: 5, left: 5, width: w, height: 336, borderRadius: 24, backgroundColor: colors.ink }} />
        <Pressable
          accessibilityRole="button"
          onPress={() => openProfile(c.id)}
          style={{ width: w, height: 336, borderRadius: 24, overflow: 'hidden', borderWidth: 2.5, borderColor: colors.ink, backgroundColor: oklch(0.885, 0.04, c.hue) }}
        >
          <Photo hue={c.hue} url={c.photoUrl} />
          <View style={{ position: 'absolute', top: 14, left: 14, transform: [{ rotate: i % 2 ? '4deg' : '-5deg' }] }}>
            <Sticker shadow={3} radius={12} style={{ paddingHorizontal: 10, paddingVertical: 3, backgroundColor: badge.bg }}>
              <Txt kind="display" weight={800} size={14} color={badge.fg}>{badge.text}</Txt>
            </Sticker>
          </View>
          <LinearGradient colors={['rgba(18,14,38,0)', 'rgba(18,14,38,.86)']} style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: '62%' }} />
          <View style={{ position: 'absolute', left: 16, right: 16, bottom: 16, gap: 6 }}>
            <Row style={{ gap: 6 }}>
              <Txt kind="display" weight={700} size={22} ls={-0.02} color={colors.white} numberOfLines={1}>{c.name}{ageStr(c)}</Txt>
              {c.verified ? <Icon name="badge-check" size={18} color={colors.sun} /> : null}
            </Row>
            <Txt raw size={13} color="rgba(255,255,255,.82)">{c.tagline}</Txt>
            <Row style={{ gap: 6, marginTop: 4 }}>
              {c.interests.slice(0, 2).map((t) => (
                <View key={t} style={{ height: 26, paddingHorizontal: 10, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.18)', justifyContent: 'center' }}>
                  <Txt size={12} weight={500} color={colors.white}>{t}</Txt>
                </View>
              ))}
            </Row>
            <Row style={{ justifyContent: 'space-between', marginTop: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,.18)' }}>
              <Txt size={13} color="rgba(255,255,255,.85)">{c.area}</Txt>
              <Txt size={13} color={colors.white}>
                <Txt size={16} weight={700} color={colors.white}>{eur(rateWithFee(c.rate))}</Txt>
                <Txt size={13} color="rgba(255,255,255,.7)">/h</Txt>
              </Txt>
            </Row>
          </View>
        </Pressable>
        <SaveButton id={c.id} variant="photo" size={38} iconSize={18} style={{ position: 'absolute', top: 12, right: 17 }} />
      </View>
    </Enter>
  );
}

/** Shown on Discover while no companion has been approved yet. */
function LaunchCard() {
  const status = useStore((s) => s.companionStatus);
  return (
    <Box shadow={4} style={{ marginTop: 24, marginHorizontal: 20, marginBottom: 26, padding: 20, borderRadius: 24, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, gap: 10 }}>
      <Txt kind="mono" size={11} weight={600} ls={0.08} color={colors.roseDeep}>JUST LAUNCHED IN BERLIN</Txt>
      <H size={24} lh={1.12} ls={-0.025}>The first companions are joining now</H>
      <Txt size={14} lh={1.5} color={colors.gray800}>We check every profile and ID before it goes live, so it takes a little while. We’ll show new companions here as soon as they’re approved.</Txt>
      {status === 'none' || status === 'rejected' ? (
        <PrimaryButton label="Become one of the first" onPress={() => router.push('/become')} style={{ marginTop: 6 }} />
      ) : status === 'pending' ? (
        <Txt size={13} weight={600} color={colors.gray600}>Your companion profile is in review.</Txt>
      ) : null}
    </Box>
  );
}
