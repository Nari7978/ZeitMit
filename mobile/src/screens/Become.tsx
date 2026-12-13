import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View, type ScrollViewInstance } from 'react-native';
import { pickAndUpload } from '../lib/photos';
import { LinearGradient } from 'expo-linear-gradient';

import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, font } from '../theme';
import { A, AM, CSTEPS, eur, INTERESTS, LANGS, OKOPTS, VIDEO_OKOPTS, WEEK, WIN, type ActId } from '../data';
import { GALLERY_MAX, GALLERY_MIN, toggleIn, useStore } from '../store';
import { goBack, toCompanionMode } from '../nav';
import { Icon } from '../ui/Icon';
import { Box, Chip, Enter, H, Row, Stripes, Toggle, Txt, Photo } from '../ui/primitives';
import { CircleButton, IconTile, PrimaryButton, SecondaryButton, TextButton, useKeyboardShown, useTopPad } from '../ui/common';
import { PhotoGrid, type GalleryPhoto } from '../ui/PhotoGrid';
import { StepTitle } from './BookingFlow';
import { t } from '../i18n';

type Draft = {
  name: string; showAge: boolean; about: string; aboutErr: boolean; interests: string[]; acts: ActId[]; langs: string[];
  rate: number; days: string[]; wins: string[]; ok: string[]; okVideo: string[]; adult: boolean; idv: boolean; rules: boolean;
  photoId?: string; photoUrl?: string; idPhotoId?: string; tagline: string; gallery: GalleryPhoto[];
  age: string; gender?: Gender; pronouns: string;
};

type Gender = 'w' | 'm' | 'nb';
export const GENDERS: [Gender, string][] = [['w', 'Woman'], ['m', 'Man'], ['nb', 'Non-binary']];
const ageOk = (a: string) => /^\d{2}$/.test(a) && +a >= 18 && +a <= 99;

const HOW: [string, string, string][] = [
  ['user-round', 'Create your profile', 'Introduce yourself through what you enjoy, not how you look.'],
  ['list-checks', 'Choose activities', 'Friendship or date-style, within boundaries you set.'],
  ['euro', 'Set your hourly rate', 'You decide. Customers see every fee up front.'],
  ['calendar-range', 'Set availability', 'Open the hours that suit you, change them anytime.'],
  ['inbox', 'Accept requests', 'Read the plan first. Accept only what feels right.'],
  ['wallet', 'Get paid for completed bookings', 'Payouts follow each completed booking, once verified.'],
];

export default function Become() {
  const insets = useSafeAreaInsets();
  const top = useTopPad();
  const keyboard = useKeyboardShown();
  const first = useStore((s) => s.user?.first ?? '');
  const [busy, setBusy] = useState(false);
  const [step, setStep] = useState(0);
  const [done, setDone] = useState(false);
  const [b, setB] = useState<Draft>({ name: first, showAge: true, about: '', aboutErr: false, interests: [], acts: [], langs: [], rate: 25, days: [], wins: [], ok: [], okVideo: [], adult: false, idv: false, rules: false, tagline: '', age: '', pronouns: '', gallery: [] });
  const [uploading, setUploading] = useState<'photo' | 'gallery' | 'id' | null>(null);
  const scroller = useRef<ScrollViewInstance>(null);
  const upload = async (kind: 'companion' | 'gallery' | 'id', source: 'library' | 'camera') => {
    if (uploading) return;
    setUploading(kind === 'companion' ? 'photo' : kind);
    try {
      const r = await pickAndUpload(kind, source);
      if (!r) return;
      if (kind === 'id') upd({ idPhotoId: r.id, idv: true });
      else if (kind === 'gallery') setB((x) => ({ ...x, gallery: [...x.gallery, r].slice(0, GALLERY_MAX) }));
      else upd({ photoId: r.id, photoUrl: r.url });
    } catch (e) {
      useStore.getState().showToast((e as Error).message);
    } finally {
      setUploading(null);
    }
  };
  const upd = (o: Partial<Draft>) => setB((x) => ({ ...x, ...o }));
  const footPad = keyboard ? 12 : Math.max(30, insets.bottom + 8);

  const photosOk = !!b.photoId && b.gallery.length >= GALLERY_MIN;
  const valid = [true, photosOk && !!b.name.trim() && b.about.trim().length >= 40 && ageOk(b.age) && !!b.gender, b.acts.length > 0 && b.langs.length > 0, b.days.length > 0 && b.wins.length > 0, b.adult && b.idv && b.rules, true][step];
  const next = () => {
    if (!valid && step !== 1) return;
    if (step === 1 && !valid) {
      // The photos are at the top: bring them into view when they're what's missing.
      if (!photosOk) scroller.current?.scrollTo({ y: 0, animated: true });
      return upd({ aboutErr: true });
    }
    if (step < 5) {
      upd({ aboutErr: false });
      return setStep(step + 1);
    }
    if (busy) return;
    setBusy(true);
    void useStore.getState()
      .submitCompanion({ name: b.name, showAge: b.showAge, about: b.about, interests: b.interests, acts: b.acts, ok: b.ok, okVideo: b.acts.includes('call') ? b.okVideo : [], langs: b.langs, rate: b.rate, days: b.days, wins: b.wins, adult: b.adult, rules: b.rules, idPhotoId: b.idPhotoId, photoId: b.photoId, tagline: b.tagline, age: +b.age, gender: b.gender!, pronouns: b.pronouns.trim() || undefined, galleryIds: b.gallery.map((p) => p.id) })
      .then((ok) => { setBusy(false); if (ok) setDone(true); });
  };

  if (done) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.sun, alignItems: 'center', justifyContent: 'center', paddingTop: 60, paddingHorizontal: 28, paddingBottom: 40, gap: 12 }}>
        <Enter kind="pop" style={{ width: 96, height: 96, marginBottom: 16, borderRadius: 32, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="hourglass" size={40} color={colors.sun} />
        </Enter>
        <H size={28} ls={-0.03}>Profile submitted</H>
        <Txt size={15} lh={1.55} color={colors.gray800} align="center">We’ll review it and let you know, usually within 1–3 working days. Meanwhile you can explore companion mode; it isn’t public yet.</Txt>
        <View style={{ width: '100%', gap: 6, marginTop: 20 }}>
          <PrimaryButton label="Open companion mode" onPress={toCompanionMode} />
          <View style={{ alignItems: 'center' }}><TextButton label="Back to profile" size={15} onPress={() => goBack()} style={{ paddingVertical: 12 }} /></View>
        </View>
      </View>
    );
  }

  if (step === 0) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.sun }}>
        <StatusBar style="light" />
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}>
          <View style={{ height: 330, backgroundColor: colors.ink, overflow: 'hidden' }}>
            <Stripes hue={290} l={[0.42, 0.39]} c={[0.12, 0.12]} style={{ opacity: 0.55 }} />
            <Txt kind="mono" size={10} weight={500} color="rgba(255,255,255,.55)" style={{ position: 'absolute', top: 110, right: 20 }}>editorial · two friends, museum steps</Txt>
            <LinearGradient colors={['rgba(23,21,43,.2)', colors.ink]} locations={[0, 0.92]} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
            <CircleButton icon="x" label="Close" iconSize={19} border={0} bg="rgba(255,255,255,.14)" color={colors.white} onPress={() => goBack()} style={{ position: 'absolute', top, left: 16 }} />
            <View style={{ position: 'absolute', left: 20, right: 20, bottom: 24, gap: 10 }}>
              <Txt kind="mono" size={11} weight={600} ls={0.08} color={colors.sun}>BECOME A COMPANION</Txt>
              <H size={32} lh={1.08} ls={-0.035} color={colors.white}>Share your time, on your terms.</H>
              <Txt size={15} lh={1.5} color="rgba(255,255,255,.75)">Offer the activities you already enjoy to people who’d like good company.</Txt>
            </View>
          </View>
          <View style={{ paddingTop: 24, paddingHorizontal: 20 }}>
            <Txt size={17} weight={700} style={{ marginBottom: 6 }}>How it works</Txt>
            {HOW.map(([icon, t, d]) => (
              <Row key={t} style={{ gap: 14, paddingVertical: 14, borderBottomWidth: 2, borderBottomColor: colors.ink, alignItems: 'flex-start' }}>
                <IconTile icon={icon} />
                <View style={{ flex: 1 }}>
                  <Txt size={15} weight={600}>{t}</Txt>
                  <Txt size={13} lh={1.45} color={colors.gray600} style={{ marginTop: 2 }}>{d}</Txt>
                </View>
              </Row>
            ))}
            <Box shadow={3} style={{ marginTop: 18, padding: 16, borderRadius: 16, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, gap: 8 }}>
              {[['eye-off', 'Profiles are reviewed before they appear publicly.'], ['info', 'Earnings depend on bookings and are not guaranteed.'], ['shield-check', '18+ only. ID verification is required.']].map(([icon, t]) => (
                <Row key={t} style={{ gap: 8, alignItems: 'flex-start' }}>
                  <Icon name={icon} size={16} />
                  <Txt size={13} lh={1.5} color={colors.gray800} style={{ flex: 1 }}>{t}</Txt>
                </Row>
              ))}
            </Box>
          </View>
        </ScrollView>
        <View style={{ position: 'absolute', left: 0, right: 0, bottom: 0, paddingTop: 14, paddingHorizontal: 20, paddingBottom: footPad, backgroundColor: 'rgba(250,249,255,.96)', borderTopWidth: 2, borderTopColor: colors.ink }}>
          <PrimaryButton label="Create companion profile" onPress={() => setStep(1)} />
        </View>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.sun }}>
      <Row style={{ paddingTop: top, paddingHorizontal: 16, gap: 10 }}>
        <CircleButton icon="chevron-left" label="Back" onPress={() => setStep(step - 1)} />
        <View style={{ flex: 1 }}>
          <Txt size={16} weight={700}>Become a Companion</Txt>
          <Txt size={12} color={colors.gray600}>Step {step} of 5 · {CSTEPS[step - 1]}</Txt>
        </View>
        <CircleButton icon="x" label="Close" iconSize={19} onPress={() => goBack()} />
      </Row>
      <Row style={{ gap: 4, paddingTop: 16, paddingHorizontal: 20 }}>
        {CSTEPS.map((_, i) => <View key={i} style={{ flex: 1, height: 4, borderRadius: 2, backgroundColor: i < step ? colors.ink : colors.track }} />)}
      </Row>
      <ScrollView ref={scroller} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20, paddingTop: 24 }}>
        {step === 1 && (
          <>
            <StepTitle title="Introduce yourself" />
            <Row style={{ gap: 14 }}>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Add profile photo')} onPress={() => void upload('companion', 'library')} style={{ width: 96, height: 120, borderRadius: 20, borderWidth: 2, borderColor: b.aboutErr && !b.photoUrl ? colors.red : colors.ink, borderStyle: b.photoUrl ? 'solid' : 'dashed', backgroundColor: colors.white, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
                {b.photoUrl ? <Photo hue={0} url={b.photoUrl} /> : <Icon name={uploading === 'photo' ? 'hourglass' : 'image-plus'} size={26} />}
              </Pressable>
              <View style={{ flex: 1, gap: 4 }}>
                <Txt size={14} weight={700}>Profile photo</Txt>
                <Txt size={12} lh={1.45} color={colors.gray600}>A clear, friendly photo of your face. It’s the first thing customers see.</Txt>
                <TextButton label={b.photoUrl ? 'Change photo' : 'Choose a photo'} size={13} onPress={() => void upload('companion', 'library')} />
              </View>
            </Row>
            {b.aboutErr && !b.photoUrl ? <Txt size={12} color={colors.red} style={{ marginTop: 6 }}>Add a profile photo of yourself.</Txt> : null}
            <Row style={{ justifyContent: 'space-between', marginTop: 20, marginBottom: 4 }}>
              <Txt size={14} weight={700}>More photos</Txt>
              <Txt size={12} weight={600} color={b.gallery.length >= GALLERY_MIN ? colors.greenDeep : colors.gray600}>{`${b.gallery.length}/${GALLERY_MAX}`}</Txt>
            </Row>
            <Txt size={12} lh={1.45} color={colors.gray600} style={{ marginBottom: 10 }}>Add 3 to 6 more photos of you, ideally doing things you enjoy. Customers swipe through them on your profile.</Txt>
            <PhotoGrid
              photos={b.gallery} adding={uploading === 'gallery'} error={b.aboutErr && b.gallery.length < GALLERY_MIN}
              onAdd={() => void upload('gallery', 'library')} onRemove={(id) => setB((x) => ({ ...x, gallery: x.gallery.filter((p) => p.id !== id) }))}
            />
            {b.aboutErr && b.gallery.length < GALLERY_MIN ? <Txt size={12} color={colors.red} style={{ marginTop: 6 }}>Add at least 3 more photos besides your profile photo.</Txt> : null}
            <View style={{ height: 22 }} />
            <Label>Display name</Label>
            <Box shadow={3} style={{ borderRadius: 14 }}>
              <TextInput value={b.name} onChangeText={(t) => upd({ name: t })} accessibilityLabel={t('Display name')} style={[font('body'), input, { height: 52, borderWidth: 2 }]} />
            </Box>
            <Row style={{ gap: 12, marginTop: 16 }}>
              <View style={{ width: 96 }}>
                <Label>Age</Label>
                <Box shadow={3} style={{ borderRadius: 14 }}>
                  <TextInput value={b.age} onChangeText={(v) => upd({ age: v.replace(/\D/g, '').slice(0, 2) })} keyboardType="number-pad" accessibilityLabel={t('Age')} placeholder="25" placeholderTextColor={colors.gray400} style={[font('body'), input, { height: 52, borderWidth: 2, borderColor: b.aboutErr && !ageOk(b.age) ? colors.red : colors.ink }]} />
                </Box>
              </View>
              <View style={{ flex: 1 }}>
                <Label>Pronouns (optional)</Label>
                <Box shadow={3} style={{ borderRadius: 14 }}>
                  <TextInput value={b.pronouns} onChangeText={(v) => upd({ pronouns: v.slice(0, 20) })} accessibilityLabel={t('Pronouns')} placeholder={t('e.g. she/her')} placeholderTextColor={colors.gray400} autoCapitalize="none" style={[font('body'), input, { height: 52, borderWidth: 2 }]} />
                </Box>
              </View>
            </Row>
            {b.aboutErr && b.age && !ageOk(b.age) ? <Txt size={12} color={colors.red} style={{ marginTop: 6 }}>You must be 18 or older to become a companion.</Txt> : null}
            <Label style={{ marginTop: 16 }}>I am a</Label>
            <Row style={{ gap: 8 }}>
              {GENDERS.map(([k, l]) => <Chip key={k} label={l} height={44} radius={12} weight={600} size={12.5} padL={6} padR={6} style={{ flex: 1 }} on={b.gender === k} onPress={() => upd({ gender: k })} />)}
            </Row>
            {b.aboutErr && !b.gender ? <Txt size={12} color={colors.red} style={{ marginTop: 6 }}>Choose how you identify. Customers can filter by it.</Txt> : null}
            <Box shadow={3} style={{ marginTop: 16, paddingVertical: 14, paddingHorizontal: 16, borderRadius: 14, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <View style={{ flex: 1 }}>
                <Txt size={14} weight={600}>Show my age</Txt>
                <Txt size={12} color={colors.gray600}>You can hide it at any time.</Txt>
              </View>
              <Toggle on={b.showAge} label="Show my age" onPress={() => upd({ showAge: !b.showAge })} />
            </Box>
            <Row style={{ justifyContent: 'space-between', marginTop: 18, marginBottom: 6 }}>
              <Txt size={13} weight={600}>About you</Txt>
              <TextButton label="Use an example" size={12} onPress={() => upd({ about: 'Illustrator and long-time Neukölln local. I like slow museum visits, trying new cafés and helping people settle into the city.', aboutErr: false, interests: b.interests.length ? b.interests : ['Art', 'Coffee', 'Design'] })} />
            </Row>
            <TextInput
              value={b.about}
              onChangeText={(t) => upd({ about: t.slice(0, 400), aboutErr: false })}
              accessibilityLabel={t('About you')}
              placeholder={t("What you enjoy, what you’re like to spend time with, what you can show people…")}
              placeholderTextColor={colors.gray400}
              multiline
              textAlignVertical="top"
              style={[font('body'), input, { height: 130, paddingTop: 14, borderWidth: 1.5, borderColor: b.aboutErr && b.about.trim().length < 40 ? colors.red : colors.ink, fontSize: 15, lineHeight: 22 }]}
            />
            <Row style={{ justifyContent: 'space-between', marginTop: 6 }}>
              {b.aboutErr && b.about.trim().length < 40 ? <Txt size={12} color={colors.red}>Write at least 40 characters.</Txt> : <View />}
              <Txt size={12} color={colors.gray600}>{b.about.length}/400</Txt>
            </Row>
            <Label style={{ marginTop: 18, marginBottom: 8 }}>Interests</Label>
            <Wrap>{INTERESTS.map((i) => <Chip key={i} label={i} on={b.interests.includes(i)} onPress={() => upd({ interests: toggleIn(b.interests, i) })} />)}</Wrap>
          </>
        )}

        {step === 2 && (
          <>
            <StepTitle title="What will you offer?" sub="Everything stays non-sexual and in public. Pick at least one." />
            <Wrap>{A.map((a) => <Chip key={a.id} label={a.label} icon={a.icon} iconSize={16} height={40} size={14} padL={12} padR={15} on={b.acts.includes(a.id)} onPress={() => upd({ acts: toggleIn(b.acts, a.id) })} />)}</Wrap>
            <Txt size={15} weight={700} style={{ marginTop: 26, marginBottom: 4 }}>{b.acts.includes('call') ? 'What you’re OK with in person' : 'What you’re OK with'}</Txt>
            <Txt size={13} color={colors.gray600} style={{ marginBottom: 10 }}>Tick everything that’s fine. Kissing, intimacy and private locations are never allowed.</Txt>
            <Wrap>{OKOPTS.map((o) => <Chip key={o} label={o} icon={b.ok.includes(o) ? 'check' : undefined} height={38} size={14} padL={15} padR={15} on={b.ok.includes(o)} onPress={() => upd({ ok: toggleIn(b.ok, o) })} />)}</Wrap>
            {/* Video dates have their own boundaries: nothing physical happens on a call. */}
            {b.acts.includes('call') ? (
              <>
                <Txt size={15} weight={700} style={{ marginTop: 26, marginBottom: 4 }}>What you’re OK with on video dates</Txt>
                <Txt size={13} color={colors.gray600} style={{ marginBottom: 10 }}>Tick everything that’s fine. Nudity, sexual content and recording the call are never allowed.</Txt>
                <Wrap>{VIDEO_OKOPTS.map((o) => <Chip key={o} label={o} icon={b.okVideo.includes(o) ? 'check' : undefined} height={38} size={14} padL={15} padR={15} on={b.okVideo.includes(o)} onPress={() => upd({ okVideo: toggleIn(b.okVideo, o) })} />)}</Wrap>
              </>
            ) : null}
            <Txt size={15} weight={700} style={{ marginTop: 26, marginBottom: 10 }}>Languages you speak</Txt>
            <Wrap>{LANGS.map((l) => <Chip key={l} label={l} height={38} size={14} padL={15} padR={15} on={b.langs.includes(l)} onPress={() => upd({ langs: toggleIn(b.langs, l) })} />)}</Wrap>
          </>
        )}

        {step === 3 && (
          <>
            <StepTitle title="Rate and availability" />
            <RateStepper rate={b.rate} onChange={(rate) => upd({ rate })} />
            <Txt size={12} lh={1.5} color={colors.gray600} style={{ marginTop: 10 }}>Customers see your rate plus a separate 10% service fee. You can change it later.</Txt>
            <Txt size={15} weight={700} style={{ marginTop: 24, marginBottom: 10 }}>Days</Txt>
            <Row style={{ gap: 6 }}>{WEEK.map((d) => <Chip key={d} label={d} height={44} radius={12} weight={600} padL={0} padR={0} style={{ flex: 1 }} on={b.days.includes(d)} onPress={() => upd({ days: toggleIn(b.days, d) })} />)}</Row>
            <Txt size={15} weight={700} style={{ marginTop: 20, marginBottom: 10 }}>Times of day</Txt>
            <Row style={{ gap: 8 }}>{WIN.map(([k, l]) => <Chip key={k} label={l} height={44} radius={12} weight={600} style={{ flex: 1 }} on={b.wins.includes(k)} onPress={() => upd({ wins: toggleIn(b.wins, k) })} />)}</Row>
          </>
        )}

        {step === 4 && (
          <>
            <StepTitle title="Verification" sub="Required before your profile goes live." />
            <View style={{ gap: 10 }}>
              <Box shadow={4} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14, padding: 16, borderRadius: 18, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink }}>
                <IconTile icon="scan-face" iconSize={19} />
                {/* The button sits under the text, so a long German label can't squeeze it on small phones. */}
                <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-start' }}>
                  <Txt size={15} weight={600}>Verify your identity</Txt>
                  <Txt size={12} lh={1.4} color={colors.gray600} style={{ marginTop: 2, marginBottom: 10 }}>A selfie holding your ID card or passport next to your face. Only our review team sees it, and it’s deleted after the check.</Txt>
                {b.idv ? (
                  <View style={{ height: 26, paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.greenSoft, justifyContent: 'center' }}><Txt size={12} weight={600} color={colors.greenDeep}>Uploaded</Txt></View>
                ) : (
                  <Pressable accessibilityRole="button" disabled={uploading === 'id'} onPress={() => void upload('id', Platform.OS === 'web' ? 'library' : 'camera')} style={{ height: 36, paddingHorizontal: 14, borderRadius: 10, backgroundColor: colors.ink, justifyContent: 'center', opacity: uploading === 'id' ? 0.5 : 1 }}>
                    <Txt size={13} weight={600} color={colors.white}>{uploading === 'id' ? 'Uploading…' : 'Take photo'}</Txt>
                  </Pressable>
                )}
                </View>
              </Box>
              {([['adult', 'I’m 18 or older', 'ZeitMit is for adults only.'], ['rules', 'I’ll keep every booking non-sexual and in public', 'As set out in the Community Guidelines.']] as const).map(([k, t, d]) => (
                <Box key={k} shadow={4} style={{ borderRadius: 18 }}>
                  <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: b[k] }} onPress={() => upd({ [k]: !b[k] })} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, padding: 16, borderRadius: 18, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink }}>
                    <View style={{ width: 24, height: 24, borderRadius: 7, borderWidth: 1.5, borderColor: colors.ink, backgroundColor: b[k] ? colors.ink : colors.white, alignItems: 'center', justifyContent: 'center' }}>
                      {b[k] ? <Icon name="check" size={15} color={colors.white} /> : null}
                    </View>
                    <View style={{ flex: 1 }}>
                      <Txt size={15} weight={600}>{t}</Txt>
                      <Txt size={12} color={colors.gray600} style={{ marginTop: 2 }}>{d}</Txt>
                    </View>
                  </Pressable>
                </Box>
              ))}
            </View>
            <Txt size={12} lh={1.5} color={colors.gray600} style={{ marginTop: 16 }}>Documents are handled by the verification partner and are never shown on your profile.</Txt>
          </>
        )}

        {step === 5 && (
          <>
            <StepTitle title="Review and submit" />
            <Box shadow={4} style={{ backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, borderRadius: 20, paddingVertical: 4, paddingHorizontal: 16 }}>
              <View style={{ paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: colors.hairline, gap: 8 }}>
                <Txt size={12} color={colors.gray600}>Photos</Txt>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {[b.photoUrl, ...b.gallery.map((p) => p.url)].map((u) => (
                    <View key={u ?? ''} style={{ flex: 1, maxWidth: 72, aspectRatio: 0.8, borderRadius: 10, borderWidth: 1.5, borderColor: colors.ink, overflow: 'hidden' }}><Photo hue={0} url={u} /></View>
                  ))}
                </View>
              </View>
              {[
                ['Name · age', `${b.name}, ${b.age} · ${t(b.showAge ? 'Shown' : 'Hidden')}`],
                ['Gender', t(GENDERS.find(([k]) => k === b.gender)?.[1] ?? '—') + (b.pronouns.trim() ? ` · ${b.pronouns.trim()}` : '')],
                ['About', b.about],
                ['Interests', b.interests.join(', ') || '—'],
                ['Activities', b.acts.map((a) => AM[a].label).join(', ') || '—'],
                ['Languages', b.langs.join(', ') || '—'],
                ['Rate', `${eur(b.rate)} / hour`],
                ['Availability', (b.days.join(', ') || '—') + (b.wins.length ? ' · ' + WIN.filter((w) => b.wins.includes(w[0])).map((w) => w[1]).join(', ') : '')],
              ].map(([l, v], i, arr) => (
                <View key={l} style={{ paddingVertical: 12, borderBottomWidth: i < arr.length - 1 ? 1 : 0, borderBottomColor: colors.hairline }}>
                  <Txt size={12} color={colors.gray600}>{l}</Txt>
                  <Txt size={14} lh={1.5}>{v}</Txt>
                </View>
              ))}
            </Box>
            <Row style={{ marginTop: 14, gap: 10, padding: 16, borderRadius: 16, backgroundColor: colors.lilac, alignItems: 'flex-start' }}>
              <Icon name="eye-off" size={16} />
              <Txt size={13} lh={1.5} color={colors.gray800} style={{ flex: 1 }}>Your profile will be reviewed before it appears publicly. This usually takes 1–3 working days.</Txt>
            </Row>
          </>
        )}
      </ScrollView>
      <View style={{ paddingTop: 14, paddingHorizontal: 20, paddingBottom: footPad, backgroundColor: colors.white, borderTopWidth: 2, borderTopColor: colors.ink }}>
        <PrimaryButton label={step === 5 ? 'Submit for review' : 'Continue'} onPress={next} style={{ opacity: valid ? 1 : 0.4 }} />
      </View>
    </KeyboardAvoidingView>
  );
}

const input = { paddingHorizontal: 16, borderRadius: 14, borderColor: colors.ink, backgroundColor: colors.white, fontSize: 16, color: colors.ink, outlineStyle: 'none' } as object;
const Label = ({ children, style }: { children: string; style?: object }) => <Txt size={13} weight={600} style={[{ marginBottom: 6 }, style]}>{children}</Txt>;
const Wrap = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;

/** −  €28 / hour  + stepper used by onboarding and the companion listing. */
export function RateStepper({ rate, onChange, bare }: { rate: number; onChange: (r: number) => void; bare?: boolean }) {
  return (
    <Box shadow={bare ? 0 : 4} style={[{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, !bare && { padding: 18, borderRadius: 20, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink }]}>
      <SecondaryButton accessibilityLabel={t('Lower rate')} icon="minus" iconSize={18} height={48} style={{ width: 48, paddingHorizontal: 0 }} onPress={() => onChange(Math.max(15, rate - 1))} />
      <Txt size={15} color={colors.gray600}><H size={34} weight={700} ls={-0.03}>{eur(rate)}</H> / hour</Txt>
      <SecondaryButton accessibilityLabel={t('Raise rate')} icon="plus" iconSize={18} height={48} style={{ width: 48, paddingHorizontal: 0 }} onPress={() => onChange(Math.min(80, rate + 1))} />
    </Box>
  );
}
