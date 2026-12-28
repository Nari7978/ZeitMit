import { useEffect, useState, type ReactNode } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { colors, font } from '../../theme';
import { A, eur, INTERESTS, LANGS, OKOPTS, VIDEO_OKOPTS, type Companion } from '../../data';
import { api } from '../../api';
import { pickAndUpload } from '../../lib/photos';
import { GALLERY_MAX, GALLERY_MIN, toggleIn, useStore } from '../../store';
import { openProfile, toCustomerMode } from '../../nav';
import { Icon } from '../../ui/Icon';
import { Box, Chip, H, Photo, Row, Toggle, Txt } from '../../ui/primitives';
import { HelpButton, SettingsButton } from '../../ui/HeaderButtons';
import { PrimaryButton, SecondaryButton, TextButton } from '../../ui/common';
import { InReview, PhotoGrid, type GalleryPhoto } from '../../ui/PhotoGrid';
import { GENDERS, RateStepper } from '../Become';
import { CompShell } from './Shell';
import { t } from '../../i18n';

const LEVELS = ['Native', 'Fluent', 'Conversational', 'Basic'];

type Draft = {
  photoUrl: string | null; tagline: string; about: string; interests: string[]; langs: Record<string, string>; ok: string[]; okVideo: string[];
  area: string; showAge: boolean; lgbtq: boolean; age: string; gender: 'w' | 'm' | 'nb'; pronouns: string;
};
type Part = 'about' | 'tagline' | 'photo' | 'gallery';
type Open = 'about' | 'rate' | 'interests' | 'ok' | null;
/**
 * An approved listing's new texts and photos wait for ZeitMit to approve them; customers see the live ones until then.
 * What waits (the companion keeps editing their newest version) and the note on anything not approved.
 */
type Review = {
  about?: string; tagline?: string; photoUrl?: string; gallery?: { ids: string[]; urls: string[]; added: string[] };
  rejected?: { field: Part; note: string; at: number }[];
};

/** A short note under a part of the listing: waiting for review, or not approved (with ZeitMit's note). */
function ReviewNote({ no, text }: { no?: boolean; text: string }) {
  return (
    <Row style={{ gap: 10, padding: 12, borderRadius: 14, backgroundColor: no ? colors.redSoft : colors.butter, alignItems: 'flex-start' }}>
      <Icon name={no ? 'circle-alert' : 'hourglass'} size={17} color={no ? colors.redDeep : colors.ink} />
      <Txt size={13} lh={1.45} color={no ? colors.redDeep : colors.ink} style={{ flex: 1 }}>{text}</Txt>
    </Row>
  );
}

export default function Listing() {
  const cRate = useStore((s) => s.comp.rate);
  const cActs = useStore((s) => s.comp.acts);
  const status = useStore((s) => s.companionStatus);
  const me = useStore((s) => s.user?.id);
  const { setListing, showToast } = useStore.getState();
  const [d, setD] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<'photo' | 'gallery' | 'save' | null>(null);
  const [gallery, setGallery] = useState<GalleryPhoto[] | null>(null);
  // What customers see now (to tell whether a saved text waits for review), what waits, and notes on what didn't pass.
  const [live, setLive] = useState<{ about: string; tagline: string } | null>(null);
  const [waiting, setWaiting] = useState<{ about: boolean; tagline: boolean; photo: boolean; gallery: string[] }>({ about: false, tagline: false, photo: false, gallery: [] });
  const [rejected, setRejected] = useState<Partial<Record<Part, string>>>({});
  // One part of the listing open at a time; the activities show all choices while editing.
  const [open, setOpen] = useState<Open>(null);
  const [editActs, setEditActs] = useState(false);
  const upd = (o: Partial<Draft>) => { setD((x) => (x ? { ...x, ...o } : x)); setDirty(true); };
  const clearNote = (...parts: Part[]) => setRejected((x) => { const n = { ...x }; for (const p of parts) delete n[p]; return n; });

  useEffect(() => {
    api<Companion & { bio: string; showAge: boolean; ageValue: number | null; galleryIds: string[]; gallery: string[]; review?: Review }>('GET', '/companion')
      .then((c) => {
        const r = c.review;
        setD({
          photoUrl: r?.photoUrl ?? c.photoUrl ?? null, tagline: r?.tagline ?? c.tagline, about: r?.about ?? c.bio, interests: c.interests, ok: c.ok, okVideo: c.okVideo ?? [], area: c.area,
          langs: Object.fromEntries(c.langs), showAge: c.showAge, lgbtq: c.lgbtq,
          age: c.ageValue ? String(c.ageValue) : '', gender: c.g, pronouns: c.pron ?? '',
        });
        setGallery(r?.gallery ? r.gallery.ids.map((id, i) => ({ id, url: r.gallery!.urls[i] })) : c.galleryIds.map((id, i) => ({ id, url: c.gallery[i] })));
        setLive({ about: c.bio, tagline: c.tagline });
        setWaiting({ about: r?.about !== undefined, tagline: r?.tagline !== undefined, photo: !!r?.photoUrl, gallery: r?.gallery?.added ?? [] });
        setRejected(Object.fromEntries((r?.rejected ?? []).map((x) => [x.field, x.note])));
      })
      .catch((e) => showToast(e.message));
  }, [showToast]);

  const changePhoto = async () => {
    setBusy('photo');
    try {
      const r = await pickAndUpload('companion');
      if (r) {
        setD((x) => (x ? { ...x, photoUrl: r.url } : x));
        if (r.review) { setWaiting((w) => ({ ...w, photo: true })); clearNote('photo'); }
        showToast(r.review ? 'Sent for review. Customers see your current photo until it’s approved.' : 'Listing photo updated');
      }
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  // The extra photos are saved straight away (the server keeps at least 3 once there are 3).
  const saveGallery = async (next: GalleryPhoto[], done: string) => {
    const r = await api<{ ids: string[]; gallery: string[]; review?: string[] }>('PUT', '/companion/gallery', { ids: next.map((p) => p.id) });
    setGallery(r.ids.map((id, i) => ({ id, url: r.gallery[i] })));
    // New photos of an approved listing wait for review (`review`); removing and reordering apply at once.
    setWaiting((w) => ({ ...w, gallery: r.review ?? [] }));
    if (r.review?.length) clearNote('gallery');
    useStore.setState((s) => ({ comp: { ...s.comp, gallery: r.ids.length } }));
    showToast(r.review?.length && done === 'Photo added' ? 'Photo sent for review' : done);
  };
  const addPhoto = async () => {
    if (!gallery || busy) return;
    setBusy('gallery');
    try {
      const r = await pickAndUpload('gallery');
      if (r) await saveGallery([...gallery, r], 'Photo added');
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const removePhoto = async (id: string) => {
    if (!gallery || busy) return;
    if (gallery.length <= GALLERY_MIN) return showToast('Keep at least 3 photos. Add a new one before removing this one.');
    setBusy('gallery');
    try {
      await saveGallery(gallery.filter((p) => p.id !== id), 'Photo removed');
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!d) return;
    if (d.about.trim().length < 40) return showToast('Write at least 40 characters about yourself.');
    if (!Object.keys(d.langs).length) return showToast('Pick at least one language.');
    if (!/^\d{2}$/.test(d.age) || +d.age < 18) return showToast('Enter your age. You must be 18 or older.');
    setBusy('save');
    try {
      const r = await api<{ ok: boolean; review?: string[] }>('PATCH', '/companion', {
        tagline: d.tagline, about: d.about, interests: d.interests, ok: d.ok, okVideo: d.okVideo, area: d.area, showAge: d.showAge, lgbtq: d.lgbtq,
        age: +d.age, gender: d.gender, pronouns: d.pronouns,
        langs: Object.keys(d.langs), levels: d.langs,
      });
      setDirty(false);
      // An approved listing: a text that differs from what customers see waits for review (back to it: withdrawn).
      if (status === 'approved' && live) {
        const about = d.about.trim() !== live.about, tagline = d.tagline.trim() !== live.tagline;
        setWaiting((w) => ({ ...w, about, tagline }));
        if (r.review?.length) clearNote(...(r.review as Part[]));
      }
      showToast(r.review?.length ? 'Saved. Your new text shows once it’s approved.' : 'Listing saved');
      void useStore.getState().refresh();
    } catch (e) {
      showToast((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const card = { padding: 18, borderRadius: 22, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, gap: 12 };
  const input = [font('body'), { borderRadius: 14, borderWidth: 2, borderColor: colors.ink, paddingHorizontal: 14, fontSize: 15, color: colors.ink, backgroundColor: colors.white, outlineStyle: 'none' } as object];
  const toggle = (k: Open) => setOpen((o) => (o === k ? null : k));

  // How complete the listing is: what customers look for, each counted the same.
  const more = Math.max(0, GALLERY_MIN - (gallery?.length ?? 0));
  const checks = d && gallery ? [
    { k: 'photo', done: !!d.photoUrl, label: 'Main photo', go: () => void changePhoto() },
    { k: 'gallery', done: more === 0, label: more === 1 ? '1 more photo' : `${more} more photos`, go: () => void addPhoto() },
    { k: 'about', done: d.about.trim().length >= 40 && !!d.tagline.trim(), label: 'About you', go: () => setOpen('about') },
    { k: 'area', done: !!d.area.trim(), label: 'Area', go: () => setOpen('about') },
    { k: 'acts', done: cActs.length > 0, label: 'Activities', go: () => setEditActs(true) },
    { k: 'interests', done: d.interests.length > 0, label: 'Interests', go: () => setOpen('interests') },
    { k: 'langs', done: Object.keys(d.langs).length > 0, label: 'Languages', go: () => setOpen('interests') },
  ] : [];
  const doneCount = checks.filter((c) => c.done).length;
  const ready = checks.length ? Math.round((doneCount / checks.length) * 100) : 0;
  const aboutNote = (!waiting.about && rejected.about) || (!waiting.tagline && rejected.tagline);
  const langLine = d ? Object.keys(d.langs).map((l) => t(l)).join(', ') : '';

  return (
    <CompShell
      title="Profile"
      tools={<><SettingsButton dark /><HelpButton dark /></>}
      // A long page with the save button at its end: unsaved changes keep a bar in view, so they aren't lost by leaving.
      footer={dirty ? (
        <Box shadow={4} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8, paddingLeft: 18, paddingRight: 8, borderRadius: 18, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.white }}>
          <Txt size={14} weight={700} style={{ flex: 1 }}>Unsaved changes</Txt>
          <PrimaryButton label={busy === 'save' ? 'Saving…' : 'Save'} height={42} radius={12} size={14} shadowColor="transparent" dim={busy === 'save'} onPress={() => void save()} style={{ paddingHorizontal: 20 }} />
        </Box>
      ) : undefined}
    >
      {checks.length ? (
        <Box shadow={4} style={card}>
          <Row style={{ justifyContent: 'space-between', gap: 10 }}>
            <H size={20} ls={-0.02} style={{ flexShrink: 1 }}>{ready === 100 ? 'Your listing is complete' : `Your listing is ${ready}% ready`}</H>
            {status === 'approved' && me ? <TextButton label="Preview" icon="eye" size={13} weight={700} onPress={() => openProfile(me)} /> : null}
          </Row>
          <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ height: 12, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.white, overflow: 'hidden' }}>
            <View style={{ width: `${ready}%`, height: '100%', backgroundColor: colors.mint }} />
          </View>
          {ready < 100 ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {checks.filter((c) => !c.done).map((c) => (
                <Pressable key={c.k} accessibilityRole="button" accessibilityLabel={t(`Add: ${c.label}`)} onPress={c.go}
                  style={({ pressed }) => ({ height: 34, paddingHorizontal: 12, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.blush, flexDirection: 'row', alignItems: 'center', gap: 5, opacity: pressed ? 0.7 : 1 })}>
                  <Icon name="plus" size={14} />
                  <Txt size={13} weight={600}>{c.label}</Txt>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Row style={{ gap: 6 }}>
            <Icon name="circle-check" size={15} color={colors.green} />
            <Txt size={12} weight={600} color={colors.green}>{`${doneCount} of ${checks.length} done`}</Txt>
          </Row>
        </Box>
      ) : null}

      <Box shadow={4} style={card}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt size={15} weight={700}>Photos</Txt>
          {gallery ? <Txt size={12} weight={600} color={colors.gray600}>{`${(d?.photoUrl ? 1 : 0) + gallery.length} of ${1 + GALLERY_MAX}`}</Txt> : null}
        </Row>
        <Txt size={12} lh={1.45} color={colors.gray600}>First a clear photo of your face, then at least 3 of you doing things you enjoy. Customers swipe through them on your profile.</Txt>
        <Row style={{ gap: 14 }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('Change listing photo')} onPress={() => void changePhoto()} style={{ width: 84, height: 104, borderRadius: 16, overflow: 'hidden', borderWidth: 2, borderColor: colors.ink, backgroundColor: d?.photoUrl ? colors.white : colors.cream, alignItems: 'center', justifyContent: 'center' }}>
            {d?.photoUrl ? <Photo hue={0} url={d.photoUrl} /> : <Icon name={busy === 'photo' ? 'hourglass' : 'image-plus'} size={26} />}
            {waiting.photo ? <InReview /> : null}
          </Pressable>
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Txt size={14} weight={700}>Main photo</Txt>
            <Txt size={12} lh={1.4} color={colors.gray600}>
              {waiting.photo ? 'Your new photo waits for review. Customers see your current one until it’s approved.' : 'Shown on Discover, Search and your profile.'}
            </Txt>
            {/* Wraps onto two lines when both don't fit (small phones, German) */}
            <Row style={{ columnGap: 14, rowGap: 2, flexWrap: 'wrap' }}>
              <TextButton label={d?.photoUrl ? 'Change' : 'Add photo'} size={13} onPress={() => void changePhoto()} />
              {status === 'approved' && me ? <TextButton label="View as customer" size={13} onPress={() => openProfile(me)} /> : null}
            </Row>
          </View>
        </Row>
        {rejected.photo ? <ReviewNote no text={`Your new photo wasn’t approved: ${rejected.photo}`} /> : null}
        {gallery ? (
          <>
            <PhotoGrid photos={gallery} adding={busy === 'gallery'} review={waiting.gallery} onAdd={() => void addPhoto()} onRemove={(id) => void removePhoto(id)} />
            {waiting.gallery.length ? <ReviewNote text="New photos wait for review. Customers see them once they’re approved." /> : null}
            {rejected.gallery && !waiting.gallery.length ? <ReviewNote no text={`Your new photos weren’t approved: ${rejected.gallery}`} /> : null}
          </>
        ) : null}
      </Box>

      {/* Activities are saved at once. Picked ones carry a tick; Edit shows the rest to add. */}
      <Box shadow={4} style={card}>
        <Row style={{ justifyContent: 'space-between', gap: 10 }}>
          <Txt size={15} weight={700} style={{ flexShrink: 1 }}>Activities you offer</Txt>
          <TextButton label={editActs ? 'Done' : `Edit · ${cActs.length} of ${A.length}`} size={13} weight={700} onPress={() => setEditActs((x) => !x)} />
        </Row>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {A.filter((a) => editActs || cActs.includes(a.id)).map((a) => {
            const on = cActs.includes(a.id);
            return <Chip key={a.id} label={a.label} icon={on ? 'check' : a.icon} padL={11} padR={13} on={on} onPress={() => setListing({ acts: toggleIn(useStore.getState().comp.acts, a.id) })} />;
          })}
          {!editActs && !cActs.length ? <Txt size={13} color={colors.gray600}>None yet. Tap Edit to pick what you offer.</Txt> : null}
        </View>
      </Box>

      {d ? (
        <>
          {/* The rest opens one part at a time. */}
          <Box shadow={4} style={[card, { gap: 0, paddingVertical: 4 }]}>
            <Section first title="About you" open={open === 'about'} onPress={() => toggle('about')}
              sub={t(aboutNote ? 'Not approved: open to see why' : waiting.about || waiting.tagline ? 'Your new text waits for review' : 'Tagline, about, age, area')}>
              <Txt size={12} weight={600} color={colors.gray600}>Tagline</Txt>
              <TextInput value={d.tagline} onChangeText={(v) => upd({ tagline: v.slice(0, 60) })} placeholder={t("e.g. Second coffees and gallery Sundays")} placeholderTextColor={colors.gray500} accessibilityLabel={t('Tagline')} style={[...input, { height: 46 }]} />
              <Txt size={12} weight={600} color={colors.gray600}>About</Txt>
              <TextInput value={d.about} onChangeText={(v) => upd({ about: v.slice(0, 400) })} multiline textAlignVertical="top" accessibilityLabel={t('About')} style={[...input, { height: 120, paddingTop: 12, lineHeight: 21 }]} />
              <Txt size={12} color={colors.gray600} align="right">{d.about.length}/400</Txt>
              {waiting.about || waiting.tagline
                ? <ReviewNote text="Your new text waits for review. Customers see the previous one until it’s approved." />
                : null}
              {/* A note on a text that was turned down (and hasn't been changed again since). */}
              {aboutNote ? <ReviewNote no text={`Your new text wasn’t approved: ${aboutNote}`} /> : null}
              <Row style={{ gap: 10 }}>
                <View style={{ width: 80, gap: 6 }}>
                  <Txt size={12} weight={600} color={colors.gray600}>Age</Txt>
                  <TextInput value={d.age} onChangeText={(v) => upd({ age: v.replace(/\D/g, '').slice(0, 2) })} keyboardType="number-pad" accessibilityLabel={t('Age')} style={[...input, { height: 46 }]} />
                </View>
                <View style={{ flex: 1, gap: 6 }}>
                  <Txt size={12} weight={600} color={colors.gray600}>Pronouns (optional)</Txt>
                  <TextInput value={d.pronouns} onChangeText={(v) => upd({ pronouns: v.slice(0, 20) })} placeholder={t('e.g. she/her')} placeholderTextColor={colors.gray500} autoCapitalize="none" accessibilityLabel={t('Pronouns')} style={[...input, { height: 46 }]} />
                </View>
              </Row>
              <Txt size={12} weight={600} color={colors.gray600}>I am a</Txt>
              <Row style={{ gap: 8 }}>
                {GENDERS.map(([k, l]) => <Chip key={k} label={l} height={40} radius={12} weight={600} size={13} padL={6} padR={6} style={{ flex: 1 }} on={d.gender === k} onPress={() => upd({ gender: k })} />)}
              </Row>
              <Txt size={12} weight={600} color={colors.gray600}>Area</Txt>
              <TextInput value={d.area} onChangeText={(v) => upd({ area: v.slice(0, 40) })} placeholder={t("e.g. Kreuzberg")} placeholderTextColor={colors.gray500} accessibilityLabel={t('Area')} style={[...input, { height: 46 }]} />
              <View style={{ borderRadius: 14, borderWidth: 1.5, borderColor: colors.hairline, paddingHorizontal: 12 }}>
                <Row style={{ gap: 12, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
                  <View style={{ flex: 1 }}><Txt size={14} weight={600}>Show my age</Txt></View>
                  <Toggle on={d.showAge} label="Show my age" onPress={() => upd({ showAge: !d.showAge })} />
                </Row>
                <Row style={{ gap: 12, paddingVertical: 10 }}>
                  <View style={{ flex: 1 }}>
                    <Txt size={14} weight={600}>LGBTQ+-friendly</Txt>
                    <Txt size={12} color={colors.gray600}>Show this label on your profile.</Txt>
                  </View>
                  <Toggle on={d.lgbtq} label="LGBTQ+-friendly" onPress={() => upd({ lgbtq: !d.lgbtq })} />
                </Row>
              </View>
            </Section>

            <Section title="Hourly rate" open={open === 'rate'} onPress={() => toggle('rate')} sub={t(`You get ${eur(cRate)}/h · customers pay ${eur(Math.round(cRate * 110) / 100)}/h`)}>
              <RateStepper bare rate={cRate} onChange={(r) => setListing({ rate: r })} />
              <Txt size={12} color={colors.gray600} align="center">Customers see your rate plus a separate 10% service fee.</Txt>
            </Section>

            <Section title="Interests and languages" open={open === 'interests'} onPress={() => toggle('interests')}
              sub={[t(d.interests.length === 1 ? '1 interest' : `${d.interests.length} interests`), langLine].filter(Boolean).join(' · ')}>
              <Txt size={12} weight={600} color={colors.gray600}>Interests</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {[...new Set([...INTERESTS, ...d.interests])].map((i) => <Chip key={i} label={i} icon={d.interests.includes(i) ? 'check' : undefined} on={d.interests.includes(i)} onPress={() => upd({ interests: toggleIn(d.interests, i) })} />)}
              </View>
              <Txt size={12} weight={600} color={colors.gray600} style={{ marginTop: 4 }}>Languages</Txt>
              <Txt size={12} color={colors.gray600}>Tap a language to add it, tap its level to change it.</Txt>
              {LANGS.map((l) => {
                const lv = d.langs[l];
                return (
                  <Row key={l} style={{ gap: 10 }}>
                    <Chip label={l} icon={lv ? 'check' : undefined} on={!!lv} onPress={() => { const n = { ...d.langs }; if (lv) delete n[l]; else n[l] = 'Fluent'; upd({ langs: n }); }} style={{ minWidth: 104 }} />
                    {lv ? (
                      <Pressable accessibilityRole="button" accessibilityLabel={t(`${l} level: ${lv}`)} onPress={() => upd({ langs: { ...d.langs, [l]: LEVELS[(LEVELS.indexOf(lv) + 1) % LEVELS.length] } })} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 6 }}>
                        <Txt size={13} weight={600}>{lv}</Txt>
                        <Icon name="repeat" size={13} color={colors.gray600} />
                      </Pressable>
                    ) : null}
                  </Row>
                );
              })}
            </Section>

            <Section title="What you’re OK with" open={open === 'ok'} onPress={() => toggle('ok')} sub={t('Your boundaries, shown on your profile')}>
              <Txt size={14} weight={700}>{cActs.includes('call') ? 'In person' : 'At meet-ups'}</Txt>
              <Txt size={12} lh={1.45} color={colors.gray600}>Tick everything that’s fine. Kissing, intimacy and private locations are never allowed.</Txt>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {OKOPTS.map((o) => <Chip key={o} label={o} icon={d.ok.includes(o) ? 'check' : undefined} on={d.ok.includes(o)} onPress={() => upd({ ok: toggleIn(d.ok, o) })} />)}
              </View>
              {/* Video dates have their own boundaries (nothing physical happens on a call), shown once video dates are offered. */}
              {cActs.includes('call') ? (
                <>
                  <Row style={{ gap: 6, marginTop: 6 }}>
                    <Icon name="video" size={16} />
                    <Txt size={14} weight={700} style={{ flex: 1 }}>On video dates</Txt>
                  </Row>
                  <Txt size={12} lh={1.45} color={colors.gray600}>Tick everything that’s fine. Nudity, sexual content and recording the call are never allowed.</Txt>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {VIDEO_OKOPTS.map((o) => <Chip key={o} label={o} icon={d.okVideo.includes(o) ? 'check' : undefined} on={d.okVideo.includes(o)} onPress={() => upd({ okVideo: toggleIn(d.okVideo, o) })} />)}
                  </View>
                </>
              ) : null}
            </Section>
          </Box>

          <PrimaryButton label={busy === 'save' ? 'Saving…' : dirty ? 'Save listing' : 'Saved'} dim={!dirty || busy === 'save'} onPress={() => void save()} />
        </>
      ) : (
        <Txt size={14} color={colors.gray600}>Loading your listing…</Txt>
      )}
      <SecondaryButton label="Switch to customer mode" icon="repeat" iconSize={16} height={50} radius={16} size={15} onPress={toCustomerMode} />
    </CompShell>
  );
}

/** A part of the listing that opens to edit (one at a time), with what's in it underneath its name. */
function Section({ title, sub, open, onPress, first, children }: { title: string; sub: string; open: boolean; onPress: () => void; first?: boolean; children: ReactNode }) {
  return (
    <View style={{ borderTopWidth: first ? 0 : 1, borderTopColor: colors.hairline }}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={onPress} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 13, opacity: pressed ? 0.7 : 1 })}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt size={15} weight={700}>{title}</Txt>
          {sub ? <Txt raw size={12} lh={1.4} color={colors.gray600} numberOfLines={2}>{sub}</Txt> : null}
        </View>
        <Icon name={open ? 'chevron-down' : 'chevron-right'} size={18} color={colors.gray600} />
      </Pressable>
      {open ? <View style={{ gap: 10, paddingBottom: 16 }}>{children}</View> : null}
    </View>
  );
}
