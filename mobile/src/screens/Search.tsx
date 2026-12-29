import { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, TextInput, View, type NativeScrollEvent, type NativeSyntheticEvent, type TextInputInstance } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useShallow } from 'zustand/react/shallow';
import { colors, font } from '../theme';
import { A, ageStr, eur, freeOf, isDateCompanion, PREF, rateWithFee, ratingStr, reviewsStr, SORT, WHEN } from '../data';
import { filterCount, filtered, toggleIn, useStore, type Filters } from '../store';
import { openProfile } from '../nav';
import { Icon } from '../ui/Icon';
import { Chip, Enter, H, PressBox, Row, Txt, Photo } from '../ui/primitives';
import { EmptyState, SaveButton, SecondaryButton, StatusCover, TextButton, useTopPad, usePullRefresh } from '../ui/common';
import { BellButton } from '../ui/HeaderButtons';
import { useNavBottom } from '../ui/chrome';
import { useAppWidth } from '../ui/layout';
import { t } from '../i18n';
import { localAt, freeTag } from '../lib/dates';
import { FreeNowPill } from '../ui/FreeNowPill';

export function activeChips(f: Filters): [string, Partial<Filters>][] {
  const chips: [string, Partial<Filters>][] = [];
  if (f.type === 'date') chips.push(['Date-style', { type: 'all' }]);
  if (f.now) chips.push(['Free now', { now: false }]);
  if (f.when !== 'any') chips.push([WHEN[f.when], { when: 'any' }]);
  if (f.max < 60) chips.push(['Up to ' + eur(f.max) + '/h', { max: 60 }]);
  f.langs.forEach((l) => chips.push([l, { langs: f.langs.filter((x) => x !== l) }]));
  if (f.rating) chips.push([f.rating + '+ rating', { rating: 0 }]);
  if (f.pref !== 'any') chips.push([PREF[f.pref], { pref: 'any' }]);
  if (f.lgbtq) chips.push(['LGBTQ+-friendly', { lgbtq: false }]);
  return chips;
}

export default function Search() {
  const top = useTopPad();
  const bottom = useNavBottom() + 90;
  // Only what this screen shows: reading the whole store would redraw it on every change anywhere in the app.
  const { city, query, f, sort } = useStore(useShallow((s) => ({ city: s.city, query: s.query, f: s.f, sort: s.sort })));
  const { set, setF, clearAll, openSheet } = useStore.getState();
  const inputRef = useRef<TextInputInstance>(null);
  const params = useLocalSearchParams<{ focus?: string }>();
  // Small phones: a narrower photo, so the name and age keep their room; a shorter hint in the search field.
  const appWidth = useAppWidth();
  const narrow = appWidth < 360;
  const compact = appWidth < 390;

  useEffect(() => {
    if (params.focus) {
      const t = setTimeout(() => inputRef.current?.focus(), 80);
      router.setParams({ focus: undefined });
      return () => clearTimeout(t);
    }
  }, [params.focus]);

  const list = useStore((s) => s.companions);
  const refresh = usePullRefresh();
  const loading = useStore((s) => s.loading);
  const results = useMemo(() => filtered(list, query, f, sort), [list, query, f, sort]);
  // Long result lists are drawn 20 at a time as you scroll, so a big city doesn't draw hundreds of cards at once.
  const [shown, setShown] = useState(20);
  useEffect(() => setShown(20), [results]);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
    if (shown < results.length && layoutMeasurement.height + contentOffset.y > contentSize.height - 900) setShown((n) => n + 20);
  };
  const count = filterCount(f);
  const chips = activeChips(f);

  return (
    <View style={{ flex: 1, backgroundColor: colors.sun }}>
      <StatusCover color={colors.sun} />
      <ScrollView showsVerticalScrollIndicator={false} refreshControl={refresh} keyboardShouldPersistTaps="handled" onScroll={onScroll} scrollEventThrottle={200} contentContainerStyle={{ paddingTop: top, paddingBottom: bottom }}>
        <Enter>
          <View style={{ paddingTop: 8, paddingHorizontal: 20, gap: 14 }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <H size={30} ls={-0.035}>Search</H>
              <Row style={{ gap: 8 }}>
                <Pressable accessibilityRole="button" accessibilityLabel={t(`City: ${city}`)} onPress={() => openSheet('city')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 36, paddingHorizontal: 12, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.white }}>
                  <Icon name="map-pin" size={15} />
                  <Txt size={13} weight={600}>{city}</Txt>
                </Pressable>
                <BellButton />
              </Row>
            </Row>
            <Row style={{ gap: 10 }}>
              <View style={{ flex: 1 }}>
                <View style={{ position: 'absolute', top: 3, left: 3, right: -3, bottom: -3, borderRadius: 16, backgroundColor: colors.ink }} />
                <Row style={{ height: 52, gap: 10, paddingLeft: 16, paddingRight: 8, borderRadius: 16, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink }}>
                  <Icon name="search" size={19} color={colors.gray600} />
                  <TextInput
                    ref={inputRef}
                    value={query}
                    onChangeText={(t) => set({ query: t })}
                    accessibilityLabel={t('Search companions')}
                    placeholder={t(compact ? "Activity, interest…" : "Activity, interest, language…")}
                    placeholderTextColor={colors.gray500}
                    returnKeyType="search"
                    style={[font('body', 400), { flex: 1, minWidth: 0, fontSize: 16, color: colors.ink, paddingVertical: 0, outlineStyle: 'none' } as object]}
                  />
                  {query ? (
                    <Pressable accessibilityRole="button" accessibilityLabel={t('Clear search')} onPress={() => set({ query: '' })} style={{ width: 32, height: 32, borderRadius: 999, backgroundColor: colors.butter, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="x" size={15} color={colors.gray600} />
                    </Pressable>
                  ) : null}
                </Row>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(count ? `Filters, ${count} active` : 'Filters')}
                onPress={() => openSheet('filter')}
                style={{ width: 52, height: 52, borderRadius: 16, borderWidth: 2, borderColor: colors.ink, backgroundColor: count ? colors.ink : colors.white, alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name="sliders-horizontal" size={20} color={count ? colors.white : colors.ink} />
                {count ? (
                  <View style={{ position: 'absolute', top: -5, right: -5, minWidth: 20, height: 20, paddingHorizontal: 5, borderRadius: 999, backgroundColor: colors.ink, borderWidth: 2, borderColor: colors.sun, alignItems: 'center', justifyContent: 'center' }}>
                    <Txt size={11} weight={700} color={colors.white}>{count}</Txt>
                  </View>
                ) : null}
              </Pressable>
            </Row>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8, paddingTop: 14, paddingHorizontal: 20, paddingBottom: 2 }}>
            {/* Free now: companions who can start a video date right away. */}
            <Chip label="Free now" icon="zap" on={!!f.now} padL={12} padR={14} onPress={() => setF({ now: !useStore.getState().f.now })} />
            {A.map((a) => (
              <Chip key={a.id} label={a.label} icon={a.icon} on={f.acts.includes(a.id)} padL={12} padR={14} onPress={() => setF({ acts: toggleIn(useStore.getState().f.acts, a.id) })} />
            ))}
          </ScrollView>

          {chips.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingTop: 12, paddingHorizontal: 20, alignItems: 'center' }}>
              {chips.map(([label, p]) => (
                <Pressable key={label} accessibilityRole="button" accessibilityLabel={t(`Remove ${label}`)} onPress={() => setF(p)} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 30, paddingLeft: 12, paddingRight: 8, borderRadius: 999, backgroundColor: colors.ink }}>
                  <Txt size={12} weight={500} color={colors.white}>{label}</Txt>
                  <Icon name="x" size={13} color="rgba(255,255,255,.7)" />
                </Pressable>
              ))}
              <TextButton label="Clear all" size={13} onPress={clearAll} style={{ paddingHorizontal: 6 }} />
            </View>
          ) : null}

          <Row style={{ justifyContent: 'space-between', paddingTop: 20, paddingHorizontal: 20, paddingBottom: 12 }}>
            <Txt size={14} color={colors.gray600}>{results.length}{results.length === 1 ? ' companion' : ' companions'} in {city}</Txt>
            <Pressable accessibilityRole="button" accessibilityLabel={t(`Sort: ${SORT[sort]}`)} onPress={() => openSheet('sort')} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 }}>
              <Icon name="arrow-up-down" size={15} color={colors.gray600} />
              <Txt size={14} weight={600}>{SORT[sort]}</Txt>
            </Pressable>
          </Row>

          {results.length ? (
            <View style={{ gap: 12, paddingHorizontal: 20 }}>
              {results.slice(0, shown).map((c) => (
                <Enter key={c.id}>
                  <PressBox shadow={4} fx="scale" onPress={() => openProfile(c.id)} style={{ flexDirection: 'row', gap: 14, padding: 10, borderRadius: 22, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink }}>
                    <View style={{ width: narrow ? 88 : 104, height: narrow ? 116 : 132, borderRadius: 16, overflow: 'hidden' }}>
                      <Photo hue={c.hue} url={c.photoUrl} />
                      <Txt kind="mono" size={11} weight={500} lh={1.35} color="rgba(23,21,43,.5)" style={{ position: 'absolute', left: 8, right: 8, bottom: 8 }}>{c.photoUrl ? '' : c.photo}</Txt>
                    </View>
                    <View style={{ flex: 1, minWidth: 0, gap: 5, paddingTop: 4, paddingRight: 2, paddingBottom: 2 }}>
                      <Row style={{ alignItems: 'flex-start', justifyContent: 'space-between', gap: 6 }}>
                        <Row style={{ gap: 5, flexShrink: 1, minWidth: 0 }}>
                          <Txt size={17} weight={700} ls={-0.01} numberOfLines={2} style={{ flexShrink: 1 }}>{c.name}{ageStr(c)}</Txt>
                          {c.verified ? <Icon name="badge-check" size={16} /> : null}
                        </Row>
                        {/* Room for the heart, which sits on top of the card (a button inside a button can't be reached with a screen reader). */}
                        <View style={{ width: 32, height: 32, marginTop: -4, marginRight: -2 }} />
                      </Row>
                      <Txt size={13} color={colors.gray600}>
                        {c.area} · {c.dist} · <Txt size={13}><Txt size={13} color={colors.amber}>★</Txt> {ratingStr(c)}</Txt> {reviewsStr(c)}
                      </Txt>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5 }}>
                        {isDateCompanion(c) ? (
                          <Row style={{ height: 24, paddingHorizontal: 9, borderRadius: 999, backgroundColor: colors.blush, gap: 4 }}>
                            <Icon name="heart" size={11} color={colors.roseDeep} />
                            <Txt size={12} weight={600} color={colors.roseDeep}>Dates</Txt>
                          </Row>
                        ) : null}
                        {c.interests.slice(0, 2).map((t) => (
                          <View key={t} style={{ height: 24, paddingHorizontal: 9, borderRadius: 999, backgroundColor: colors.butter, justifyContent: 'center' }}>
                            <Txt size={12} color={colors.gray800}>{t}</Txt>
                          </View>
                        ))}
                      </View>
                      {/* When they're next free (bookings counted), on its own line so the price never gets cut. */}
                      {/* Follows the kind of date picked in the filters: video dates only, in person only, or either. */}
                      {(() => {
                        if (c.freeNow) return <FreeNowPill style={{ marginTop: 'auto' }} />;
                        const fr = freeOf(c, f.acts);
                        const at = fr.next ? localAt(fr.next) : null;
                        return at ? <Txt size={12} weight={600} color={colors.green} numberOfLines={1} style={{ marginTop: 'auto', paddingTop: 6 }}>{freeTag(at.date, at.time, fr.video)}</Txt> : null;
                      })()}
                      <Row style={{ marginTop: c.freeNow ? 6 : freeOf(c, f.acts).next ? 2 : 'auto', justifyContent: 'space-between', alignItems: 'flex-end' }}>
                        <Txt size={13} color={colors.gray600} numberOfLines={1}>
                          <Txt size={17} weight={700}>{eur(rateWithFee(c.rate))}</Txt> / hour
                        </Txt>
                      </Row>
                    </View>
                  </PressBox>
                  <SaveButton id={c.id} variant="light" size={32} iconSize={15} style={{ position: 'absolute', top: 12, right: 12 }} />
                </Enter>
              ))}
            </View>
          ) : (
            list.length || loading ? (
              <EmptyState icon="search-x" tilt={-8} title="No one matches all of that" body="Try a wider price range, another day, or fewer languages." action={<SecondaryButton label="Clear filters" onPress={clearAll} style={{ marginTop: 8 }} />} />
            ) : (
              <EmptyState icon="users-round" tilt={-8} title="No companions in Berlin yet" body="We’re reviewing the first profiles now. Check back soon, or become one of the first companions." action={<SecondaryButton label="Become a companion" onPress={() => router.push('/become')} style={{ marginTop: 8 }} />} />
            )
          )}
        </Enter>
      </ScrollView>
    </View>
  );
}
