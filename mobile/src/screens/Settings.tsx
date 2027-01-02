import { useEffect, useState, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, View } from 'react-native';
import Slider from '@react-native-community/slider';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { eur, PREF } from '../data';
import { api, SITE_URL } from '../api';
import { useStore, type Lang } from '../store';
import { goBack, openVerify } from '../nav';
import { usePushAccess } from '../lib/push';
import { Icon } from '../ui/Icon';
import { Box, Chip, fitSize, H, Row, Toggle, Txt } from '../ui/primitives';
import { useAppWidth } from '../ui/layout';
import { CircleButton, NotLoaded, PrimaryButton, SecondaryButton, StatusCover } from '../ui/common';
import { t } from '../i18n';

export type SettingsPage =
  | 'payments' | 'notifications' | 'discovery' | 'language' | 'privacy' | 'blocked' | 'security' | 'verification'
  | 'help' | 'guidelines' | 'terms';

export const openSettings = (page: SettingsPage) => router.push({ pathname: '/settings/[page]', params: { page } });

/** A new request to the team under Help & support, optionally about something specific (`message` is prefilled). */
const writeToUs = (category?: 'account' | 'payment' | 'other', message?: string) =>
  router.push({ pathname: '/support/new', params: { ...(category ? { category } : {}), ...(message ? { message } : {}) } });

const TITLES: Record<SettingsPage, string> = {
  payments: 'Payments & credit', notifications: 'Notifications', discovery: 'Discovery preferences', language: 'Language',
  privacy: 'Privacy controls', blocked: 'Blocked accounts', security: 'Account security', verification: 'Verification',
  help: 'Help centre', guidelines: 'Community guidelines', terms: 'Terms & privacy',
};

export default function Settings() {
  const { page } = useLocalSearchParams<{ page: SettingsPage }>();
  const insets = useSafeAreaInsets();
  const width = useAppWidth();
  const Body = BODIES[page] ?? Help;
  // Help, guidelines and terms work without the profile; the rest needs it loaded.
  const ready = useStore((s) => !!s.user) || page === 'help' || page === 'guidelines' || page === 'terms' || !BODIES[page];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusCover color={colors.bg} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: insets.top + 4, paddingBottom: 40 + insets.bottom }}>
        <Row style={{ paddingTop: 4, paddingHorizontal: 12 }}>
          <CircleButton icon="chevron-left" label="Back" size={40} iconSize={24} border={0} bg="transparent" onPress={() => goBack()} />
        </Row>
        <H size={fitSize(TITLES[page] ?? 'Settings', width - 40, 30)} ls={-0.035} style={{ marginTop: 6, marginHorizontal: 20, marginBottom: 16 }}>{TITLES[page] ?? 'Settings'}</H>
        <View style={{ paddingHorizontal: 20, gap: 14 }}>
          {ready ? <Body /> : <NotLoaded />}
        </View>
      </ScrollView>
    </View>
  );
}

// ---------- building blocks ----------

const Card = ({ children }: { children: ReactNode }) => (
  <Box shadow={4} style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: colors.hairline, borderRadius: 24, overflow: 'hidden' }}>{children}</Box>
);

function ToggleRow({ title, sub, on, onPress, last }: { title: string; sub?: string; on: boolean; onPress: () => void; last?: boolean }) {
  return (
    <Row style={{ gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.hairline }}>
      <View style={{ flex: 1 }}>
        <Txt size={17} weight={600}>{title}</Txt>
        {sub ? <Txt size={13} lh={1.4} color={colors.gray600} style={{ marginTop: 2 }}>{sub}</Txt> : null}
      </View>
      <Toggle on={on} label={title} onPress={onPress} />
    </Row>
  );
}

function RadioRow({ title, sub, on, onPress, last }: { title: string; sub?: string; on: boolean; onPress: () => void; last?: boolean }) {
  return (
    <Pressable accessibilityRole="radio" aria-checked={on} onPress={onPress} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, paddingHorizontal: 16, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.hairline }}>
      <View style={{ flex: 1 }}>
        <Txt size={17} weight={600}>{title}</Txt>
        {sub ? <Txt size={13} color={colors.gray600} style={{ marginTop: 2 }}>{sub}</Txt> : null}
      </View>
      <Icon name={on ? 'circle-check' : 'circle'} size={22} color={on ? colors.ink : colors.gray400} />
    </Pressable>
  );
}

const Para = ({ children }: { children: ReactNode }) => <Txt size={13} lh={1.6} color={colors.gray800}>{children}</Txt>;
const Head = ({ children }: { children: string }) => <Txt size={17} weight={700} style={{ marginTop: 6 }}>{children}</Txt>;

function Note({ icon, children }: { icon: string; children: ReactNode }) {
  return (
    <Row style={{ gap: 10, padding: 14, borderRadius: 16, backgroundColor: colors.lilac, alignItems: 'flex-start' }}>
      <Icon name={icon} size={16} style={{ marginTop: 2 }} />
      <Txt size={13} lh={1.5} color={colors.gray800} style={{ flex: 1 }}>{children}</Txt>
    </Row>
  );
}

// ---------- pages ----------

function Payments() {
  const credit = useStore((s) => s.user?.credit ?? 0);
  const bookings = useStore((s) => s.bookings);
  // Everything you paid for: what's held, what went to the companion, and a fee kept for a booking cancelled once
  // accepted (`total` stays the price; `refunded` is what came back).
  const backOf = (b: (typeof bookings)[number]) => b.refunded ?? (b.pay === 'refunded' ? b.total : 0);
  const paid = bookings.filter((b) => b.total - backOf(b) > 0);
  return (
    <>
      <Card>
        <View style={{ padding: 18, gap: 6 }}>
          <Txt size={13} weight={600} color={colors.gray600}>Gift credit</Txt>
          <H size={34} ls={-0.03}>{eur(credit / 100)}</H>
          <Txt size={13} lh={1.5} color={colors.gray600}>Used automatically on your next booking before your card is charged.</Txt>
          <SecondaryButton label="Redeem a gift code" icon="ticket" height={48} style={{ marginTop: 8 }} onPress={() => useStore.getState().openSheet('redeem')} />
        </View>
      </Card>
      <Note icon="lock">Card payments are handled securely by our payment partner at checkout. ZeitMit never stores your card number. Money is held until you meet, and refunded in full if a request is declined or not answered in time. Once a companion accepts, the 10% service fee isn’t refundable.</Note>
      <Head>Recent payments</Head>
      <Card>
        {paid.length ? paid.slice(0, 20).map((b, i) => (
          <Row key={b.id} style={{ gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: i < Math.min(paid.length, 20) - 1 ? 1 : 0, borderBottomColor: colors.hairline }}>
            <View style={{ flex: 1 }}>
              <Txt size={17} weight={600}>{b.companionName}</Txt>
              <Txt size={13} color={colors.gray600}>{b.day} · {b.pay === 'held' ? 'Held by ZeitMit' : b.pay === 'refunded' ? 'Service fee' : 'Released'}</Txt>
            </View>
            <Txt size={17} weight={700}>{eur((b.total - backOf(b)) / 100)}</Txt>
          </Row>
        )) : <Txt size={13} color={colors.gray600} style={{ padding: 16 }}>No payments yet.</Txt>}
      </Card>
    </>
  );
}

function Notifications() {
  const p = useStore((s) => s.user!.prefs);
  const save = useStore((s) => s.savePrefs);
  const { access, turnOn } = usePushAccess();
  return (
    <>
      {/* The phone's own switch comes first: without it none of these reach the phone. */}
      {access && access !== 'on' ? (
        <Card>
          <View style={{ padding: 16, gap: 8 }}>
            <Row style={{ gap: 10 }}>
              <Icon name="smartphone" size={18} />
              <Txt size={17} weight={700} style={{ flex: 1 }}>Phone notifications are off</Txt>
            </Row>
            <Txt size={13} lh={1.45} color={colors.gray600}>
              {access === 'ask' ? 'Turn them on to hear about requests, video date calls and messages.' : 'Turn them on for ZeitMit in your phone’s settings to hear about requests, video date calls and messages.'}
            </Txt>
            <SecondaryButton label={access === 'ask' ? 'Turn on notifications' : 'Open phone settings'} icon="bell" height={48} style={{ marginTop: 4 }} onPress={() => void turnOn()} />
          </View>
        </Card>
      ) : null}
      <Card>
        <ToggleRow title="Messages" sub="New messages from companions or customers." on={p.pushMessages} onPress={() => save({ pushMessages: !p.pushMessages })} />
        <ToggleRow title="Bookings" sub="Requests, confirmations, payments and reminders." on={p.pushBookings} onPress={() => save({ pushBookings: !p.pushBookings })} />
        <ToggleRow title="Email updates" sub="Booking receipts and account emails." on={p.emailUpdates} onPress={() => save({ emailUpdates: !p.emailUpdates })} />
        <ToggleRow title="News and offers" sub="Occasional updates from ZeitMit. Off by default." on={p.marketing} onPress={() => save({ marketing: !p.marketing })} last />
      </Card>
      <Note icon="shield-check">Safety alerts, like missed check-ins, are always sent.</Note>
      <TrustedContact />
    </>
  );
}

/** The trusted contact for meet-ups (check-ins and SOS): saved once, used every time. */
function TrustedContact() {
  const k = useStore((s) => s.trusted);
  return (
    <Card>
      <Pressable accessibilityRole="button" onPress={() => useStore.getState().openSheet('trusted')} style={{ padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Icon name="users-round" size={20} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt size={17} weight={700}>Trusted contact</Txt>
          <Txt raw={!!k} size={13} color={colors.gray600} style={{ marginTop: 2 }}>
            {k ? [k.name, k.phone, k.email].filter(Boolean).join(' · ') : 'For check-ins and SOS at meet-ups. Add their email and an SOS reaches them by itself.'}
          </Txt>
        </View>
        <Txt size={17} weight={700}>{k ? 'Change' : 'Add'}</Txt>
      </Pressable>
    </Card>
  );
}

function Discovery() {
  const p = useStore((s) => s.user!.prefs);
  const save = useStore((s) => s.savePrefs);
  const [max, setMax] = useState(p.discoveryMaxRate);
  const apply = (patch: Partial<typeof p>) => {
    save(patch);
    // Also apply to the current search so the change is visible straight away.
    useStore.getState().setF({ ...(patch.discoveryPref ? { pref: patch.discoveryPref } : {}), ...(patch.discoveryMaxRate ? { max: patch.discoveryMaxRate } : {}) });
  };
  return (
    <>
      <Para>Only filters your results, never shown on your profile. Who you want to see is saved on this phone only, not by ZeitMit.</Para>
      <Card>
        <View style={{ padding: 16, gap: 12 }}>
          <Txt size={17} weight={700}>Show me</Txt>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {(Object.keys(PREF) as (keyof typeof PREF)[]).map((k) => (
              <Chip key={k} label={PREF[k]} on={p.discoveryPref === k} height={40} radius={16} weight={600} style={{ width: '47%', flexGrow: 1 }} onPress={() => apply({ discoveryPref: k })} />
            ))}
          </View>
          <Row style={{ justifyContent: 'space-between', marginTop: 8 }}>
            <Txt size={17} weight={700}>Hourly rate</Txt>
            <Txt size={13} weight={600}>{max >= 60 ? 'Any price' : 'Up to ' + eur(max) + ' / hour'}</Txt>
          </Row>
          <Slider minimumValue={15} maximumValue={60} step={1} value={max} onValueChange={(v) => setMax(Math.round(v))} onSlidingComplete={(v) => apply({ discoveryMaxRate: Math.round(v) })} minimumTrackTintColor={colors.ink} maximumTrackTintColor={colors.gray300} thumbTintColor={colors.ink} accessibilityLabel={t('Maximum hourly rate')} aria-valuemin={15} aria-valuemax={60} aria-valuenow={max} aria-valuetext={t(max >= 60 ? 'Any price' : 'Up to ' + eur(max) + ' / hour')} />
        </View>
      </Card>
    </>
  );
}

function Language() {
  const lang = useStore((s) => s.user!.language);
  const set = useStore((s) => s.setLanguage);
  const opts: [Lang, string, string][] = [['auto', 'Phone setting', 'Follows your phone’s language'], ['en', 'English', ''], ['de', 'Deutsch', '']];
  return (
    <Card>
      {opts.map(([k, t, sub], i) => <RadioRow key={k} title={t} sub={sub || undefined} on={lang === k} onPress={() => set(k)} last={i === opts.length - 1} />)}
    </Card>
  );
}

function Privacy() {
  return (
    <>
      <Head>Your data</Head>
      <Para>We only show companions your first name and photo. Your email, date of birth and booking history stay private. Exact meeting places are shared only with the person you booked.</Para>
      <SecondaryButton label="Request a copy of my data" icon="file-text" height={48} onPress={() => writeToUs('account', 'Please send me a copy of my data.')} />
      <SecondaryButton label="Delete my account" icon="trash-2" height={48} onPress={() => useStore.getState().openSheet('delete')} />
    </>
  );
}

function Blocked() {
  const [list, setList] = useState<{ id: string; name: string }[] | null>(null);
  useEffect(() => {
    api<{ id: string; name: string }[]>('GET', '/me/blocks').then(setList).catch((e) => { setList([]); useStore.getState().showToast(e.message); });
  }, []);
  const unblock = async (id: string, name: string) => {
    try {
      await api('DELETE', `/me/blocks/${id}`);
      setList((l) => (l ?? []).filter((x) => x.id !== id));
      useStore.getState().showToast(`${name} is unblocked.`);
    } catch (e) {
      useStore.getState().showToast((e as Error).message);
    }
  };
  if (!list) return <Txt size={13} color={colors.gray600}>Loading…</Txt>;
  return (
    <>
      <Para>Blocked people can’t message you, book you or see your profile.</Para>
      <Card>
        {list.length ? list.map((x, i) => (
          <Row key={x.id} style={{ gap: 12, paddingVertical: 12, paddingHorizontal: 16, borderBottomWidth: i < list.length - 1 ? 1 : 0, borderBottomColor: colors.hairline }}>
            <Txt size={17} weight={600} style={{ flex: 1 }}>{x.name}</Txt>
            <SecondaryButton label="Unblock" height={48} radius={16} size={13} shadow={0} style={{ paddingHorizontal: 14 }} onPress={() => void unblock(x.id, x.name)} />
          </Row>
        )) : <Txt size={13} color={colors.gray600} style={{ padding: 16 }}>You haven’t blocked anyone.</Txt>}
      </Card>
    </>
  );
}

function Security() {
  const email = useStore((s) => s.user!.email);
  return (
    <>
      <Card>
        <View style={{ padding: 16, gap: 4 }}>
          <Txt size={13} weight={600} color={colors.gray600}>Login email</Txt>
          <Txt size={17} weight={700}>{email}</Txt>
        </View>
      </Card>
      <Note icon="key-round">ZeitMit has no passwords. Each login needs a one-time 6-digit code sent to your email, so nobody can get in without access to your inbox. Codes expire after 10 minutes and lock after 5 wrong tries.</Note>
      <Para>To change your login email, send us a request under Help & support while you’re logged in with the email you use now.</Para>
      <SecondaryButton label="Change my login email" icon="mail" height={48} onPress={() => writeToUs('account', 'Please change my login email to: ')} />
      <PrimaryButton label="Log out" icon="log-out" height={48} onPress={() => void useStore.getState().logout()} />
    </>
  );
}

function Verification() {
  const user = useStore((s) => s.user!);
  const comp = useStore((s) => s.companionStatus);
  return (
    <Card>
      <Row style={{ gap: 12, padding: 16, borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
        <Icon name="shield-check" size={20} color={user.ageConfirmed ? colors.green : colors.gray400} />
        <View style={{ flex: 1 }}>
          <Txt size={17} weight={600}>Age 18+</Txt>
          <Txt size={13} color={colors.gray600}>{user.ageConfirmed ? 'Confirmed when you signed up.' : 'Not confirmed yet.'}</Txt>
        </View>
      </Row>
      <Row style={{ gap: 12, padding: 16, borderBottomWidth: 1, borderBottomColor: colors.hairline }}>
        <Icon name="scan-face" size={20} color={user.idStatus === 'approved' ? colors.green : colors.gray400} />
        <View style={{ flex: 1 }}>
          <Txt size={17} weight={600}>ID check for booking</Txt>
          <Txt size={13} color={colors.gray600}>
            {user.idStatus === 'approved' ? 'Verified. Your photos were deleted after the check.' : user.idStatus === 'pending' ? 'Under review, usually within 24 hours.' : user.idStatus === 'rejected' ? 'Not approved. Please try again with new photos.' : 'Needed once before your first booking.'}
          </Txt>
        </View>
        {user.idStatus === 'none' || user.idStatus === 'rejected' ? (
          <Pressable accessibilityRole="button" onPress={() => openVerify()} style={{ height: 34, paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.ink, justifyContent: 'center' }}>
            <Txt size={13} weight={600} color={colors.white}>Verify now</Txt>
          </Pressable>
        ) : null}
      </Row>
      <Row style={{ gap: 12, padding: 16 }}>
        <Icon name="id-card" size={20} color={comp === 'approved' ? colors.green : colors.gray400} />
        <View style={{ flex: 1 }}>
          <Txt size={17} weight={600}>Companion ID check</Txt>
          <Txt size={13} color={colors.gray600}>
            {comp === 'approved' ? 'Verified. Your ID photo was deleted after the check.' : comp === 'pending' ? 'Under review, usually 1–3 working days.' : comp === 'rejected' ? 'Not approved. Check your email for details.' : 'Only needed if you become a companion.'}
          </Txt>
        </View>
      </Row>
    </Card>
  );
}

function Help() {
  const faqs: [string, string][] = [
    ['How does payment work?', 'You pay when you send a request. ZeitMit holds the money and releases it to the companion only when you share your 4-digit meet code in person, or after a video date. If they decline or don’t reply in time, you get a full refund. Once they accept, the 10% service fee isn’t refundable: if you cancel 24+ hours before or within 10 minutes after they accept, or they cancel, you get the rest back.'],
    ['What if a video date is cut short?', 'If you leave early, the companion is still paid: they kept the time for you. If the companion isn’t in the call for all of it, you pay only for the time they were. Waiting for the other person? After 5 minutes you can leave without losing anything.'],
    ['Where can we meet?', 'Always in a public place: a café, park entrance, museum or venue. Home addresses, hotels and private locations are never allowed.'],
    ['What isn’t allowed?', 'Anything sexual, kissing or intimacy, overnight plans, and paying or meeting outside ZeitMit. Report anyone who asks.'],
    ['How do I stay safe?', 'During a meet-up, the bar above the menu has Check-in and SOS. A check-in sends your trusted contact a private live link on WhatsApp; if you miss one, it shows on their page and our safety team is alerted. SOS alerts our team at once with your location and emails your trusted contact if you added their email. In an emergency, call 112.'],
    ['How do gift codes work?', 'Redeem the code in Profile → Redeem a gift code. The credit is used automatically on your next booking.'],
    ['How do I become a companion?', 'Go to Profile → Become a Companion. We review every profile and check your ID before it goes live.'],
  ];
  return (
    <>
      {faqs.map(([q, a]) => (
        <Card key={q}>
          <View style={{ padding: 16, gap: 6 }}>
            <Txt size={17} weight={700}>{q}</Txt>
            <Txt size={13} lh={1.55} color={colors.gray800}>{a}</Txt>
          </View>
        </Card>
      ))}
      <SecondaryButton label="Help & support" icon="message-square-text" height={48} onPress={() => router.push('/support')} />
    </>
  );
}

function Guidelines() {
  const rules: [string, string][] = [
    ['Non-sexual, always', 'ZeitMit is for company: friendship, dates in public, plus-ones. Sexual services, kissing and intimacy are never part of a booking.'],
    ['Public places only', 'Meet at cafés, parks, museums and venues. Never at home, in hotels or private locations.'],
    ['Respect boundaries', 'Every companion lists what they’re comfortable with. Agree to them before booking and stick to them.'],
    ['Stay on ZeitMit', 'Chat, book and pay only in the app. Asking to move off the platform or pay in cash breaks the rules.'],
    ['Be kind and honest', 'No harassment, hate or fake profiles. Show up on time and cancel early if plans change.'],
    ['18+ only', 'Everyone on ZeitMit must be an adult. Companions are ID-checked.'],
  ];
  return (
    <>
      {rules.map(([t, d], i) => (
        <Row key={t} style={{ gap: 12, alignItems: 'flex-start' }}>
          <View style={{ width: 30, height: 30, borderRadius: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
            <Txt size={17} weight={700} color={colors.sun}>{String(i + 1)}</Txt>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt size={17} weight={700}>{t}</Txt>
            <Txt size={13} lh={1.5} color={colors.gray800}>{d}</Txt>
          </View>
        </Row>
      ))}
      <Note icon="flag">Breaking these rules can lead to suspension. Report problems from any profile or chat.</Note>
    </>
  );
}

function Terms() {
  const de = useStore((st) => st.user?.language === 'de');
  const open = (dePath: string, enPath: string) => void Linking.openURL(`${SITE_URL}${de ? dePath : enPath}`);
  return (
    <>
      <Note icon="info">The main points. The full terms (AGB) and the privacy policy are on our website; the German versions are the binding ones.</Note>
      <SecondaryButton label="Full terms (AGB)" icon="file-text" onPress={() => open('/agb/', '/en/terms/')} />
      <SecondaryButton label="Privacy policy" icon="lock" onPress={() => open('/datenschutz/', '/en/privacy/')} />
      <Head>Terms of use</Head>
      <Para>ZeitMit connects adults who want company with companions who offer their time for public, non-sexual activities. Companions are independent and set their own rates, activities and boundaries. Bookings are paid through ZeitMit, which holds payments until the meet code is shared or the video date ends. ZeitMit charges a 10% service fee on each booking, which isn’t refundable once the companion accepts.</Para>
      <Head>Cancelling</Head>
      <Para>Until the companion accepts, you can cancel and get everything back. After that you get everything except the service fee back if you cancel at least 24 hours before, or within 10 minutes of them accepting. Later, there is no refund. Bookings are for a set date, so there is no statutory right of withdrawal; gift cards can be withdrawn from within 14 days.</Para>
      <Head>Privacy</Head>
      <Para>We store your email, name, profile, bookings, messages and requests to our support team to run the service. ID photos are deleted as soon as the check is done: we keep only a note of the check (when, who on our team, which kind of document and what was confirmed), never the document number or the photo. The selfie from a customer’s check stays as their verified photo, which companions they book see. “I’m here” selfies and locations are only for our safety team and are deleted after 7 days (30 days while a problem is being sorted out). Chat messages are deleted after 12 months. We never sell your data. You can request a copy of your data or delete your account at any time in Privacy controls.</Para>
      <Head>Contact</Head>
      <Para>Write to us in the app under Profile → Help & support, or with the contact form on the ZeitMit website.</Para>
    </>
  );
}

const BODIES: Record<SettingsPage, () => ReactNode> = {
  payments: Payments, notifications: Notifications, discovery: Discovery, language: Language, privacy: Privacy,
  blocked: Blocked, security: Security, verification: Verification, help: Help, guidelines: Guidelines, terms: Terms,
};
