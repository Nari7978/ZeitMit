import { Alert, Platform, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { colors, shadows } from '../theme';
import { useStore } from '../store';
import { toBookings, toCompanionMode } from '../nav';
import { Icon } from '../ui/Icon';
import { Box, Enter, H, Photo, Row, Txt } from '../ui/primitives';
import { eur } from '../data';
import { openSettings, type SettingsPage } from './Settings';
import { SecondaryButton, StatusCover, TextButton, useTopPad, usePullRefresh } from '../ui/common';
import { useNavBottom } from '../ui/chrome';
import { ModeSwitch } from './companion/Shell';
import { t } from '../i18n';
import { Ambient, Blob } from '../ui/playful';

export const initials = (name: string) => name.split(' ').map((w) => w[0]).join('').slice(0, 2);
/** A soft tile colour for each settings group's icons. */
const GROUP_TILE: Record<string, string> = { Account: colors.butter, Preferences: colors.sky, 'Privacy & safety': colors.lilac, Support: colors.mintSoft };

export default function Account() {
  const top = useTopPad();
  const refresh = usePullRefresh();
  const bottom = useNavBottom() + 90;
  const user = useStore((s) => s.user);
  const savedCount = useStore((s) => s.saved.length);
  const city = useStore((s) => s.city);
  const trusted = useStore((s) => s.trusted);
  const upcoming = useStore((s) => s.bookings.filter((b) => b.status === 'confirmed' || b.status === 'pending').length);
  const compStatus = useStore((s) => s.companionStatus);
  const available = useStore((s) => s.comp.earnings.available);
  // Replies from the team you haven't opened yet (their notifications point to the request).
  const supportNew = useStore((s) => s.notifs.filter((n) => !n.read && n.go.startsWith('support:')).length);
  const { logout } = useStore.getState();
  if (!user) return null;
  const editUser = { name: user.name, bio: user.bio, gender: user.gender, age: user.age ? String(user.age) : '', languages: user.languages, interests: user.interests };
  const { openSheet } = useStore.getState();

  type RowDef = [icon: string, label: string, value: string, fn: () => void];
  const page = (p: SettingsPage) => () => openSettings(p);
  const p = user.prefs;
  const notifValue = p.pushMessages && p.pushBookings ? 'Bookings & messages' : p.pushMessages ? 'Messages only' : p.pushBookings ? 'Bookings only' : 'Off';
  const groups: { title: string; rows: RowDef[] }[] = [
    { title: 'Account', rows: [
      ['user-round', 'Personal details', '', () => openSheet('edit', { edit: editUser })],
      ['heart', 'Saved companions', String(savedCount), () => openSheet('saved')],
      ['gift', 'Gift a date', '', () => openSheet('gift', { gift: { amt: 100, to: '', msg: '', done: false } })],
      ['ticket', 'Redeem a gift code', user.credit ? eur(user.credit / 100) + ' credit' : '', () => openSheet('redeem')],
      ['credit-card', 'Payments & credit', '', page('payments')],
      ['history', 'Booking history', '', () => toBookings('completed')],
      // Companions (and former companions with earnings) withdraw here.
      ...(compStatus !== 'none' ? [['wallet', 'Payouts', available > 0 ? eur(available / 100) + ' available' : '', () => router.push('/payouts')] as RowDef] : []),
    ] },
    { title: 'Preferences', rows: [
      ['bell', 'Notifications', notifValue, page('notifications')],
      ['compass', 'Discovery preferences', p.discoveryPref !== 'any' || p.discoveryMaxRate < 60 ? 'On' : 'Optional', page('discovery')],
      ['globe', 'Language', user.language === 'de' ? 'Deutsch' : user.language === 'en' ? 'English' : 'Phone setting', page('language')],
    ] },
    { title: 'Privacy & safety', rows: [
      ['lock', 'Privacy controls', '', page('privacy')],
      ['ban', 'Blocked accounts', '', page('blocked')],
      ['key-round', 'Account security', 'Email code', page('security')],
      ['shield-check', 'Verification', user.idStatus === 'approved' ? 'ID verified' : user.idStatus === 'pending' ? 'ID in review' : 'Verify ID', page('verification')],
    ] },
    { title: 'Support', rows: [
      ['message-square-text', 'Help & support', supportNew ? (supportNew === 1 ? '1 update' : `${supportNew} updates`) : '', () => router.push('/support')],
      ['life-buoy', 'Help centre', '', page('help')],
      ['users', 'Community guidelines', '', page('guidelines')],
      ['file-text', 'Terms & privacy', '', page('terms')],
    ] },
  ];
  const changePhoto = () => {
    if (Platform.OS === 'web') return void useStore.getState().uploadAvatar('library');
    Alert.alert(t('Profile photo'), undefined, [
      { text: t('Take photo'), onPress: () => void useStore.getState().uploadAvatar('camera') },
      { text: t('Choose from library'), onPress: () => void useStore.getState().uploadAvatar('library') },
      { text: t('Cancel'), style: 'cancel' },
    ]);
  };

  // The trusted contact gets the check-ins and SOS alerts of every meet-up: it belongs near the top, not deep in settings.
  const idChip = user.idStatus === 'approved'
    ? { label: 'ID verified', bg: colors.mint, fg: colors.ink, icon: 'check' }
    : user.idStatus === 'pending'
      ? { label: 'ID in review', bg: colors.amberSoft, fg: colors.amberDeep, icon: 'hourglass' }
      : { label: 'Verify ID', bg: colors.white, fg: colors.ink, icon: 'shield-check' };
  const companionCard = compStatus !== 'none' && compStatus !== 'rejected';

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Ambient kind="pink" />
      <StatusCover color={colors.bg} />
      <ScrollView showsVerticalScrollIndicator={false} refreshControl={refresh} contentContainerStyle={{ paddingTop: top, paddingBottom: bottom }}>
        <Enter>
          <Box shadow={4} style={{ marginTop: 16, marginHorizontal: 24, padding: 24, borderRadius: 32, backgroundColor: colors.sun }}>
            <Row style={{ gap: 16, alignItems: 'center' }}>
              <Pressable accessibilityRole="button" accessibilityLabel={user.avatarUrl ? t('Change profile photo') : `${t('Change profile photo')}, ${initials(user.name)}`} onPress={changePhoto} style={{ width: 80, height: 80, alignItems: 'center', justifyContent: 'center' }}>
                {user.avatarUrl ? (
                  <View style={{ width: 72, height: 72, borderRadius: 999, borderWidth: 3, borderColor: colors.white, overflow: 'hidden' }}>
                    <Photo hue={0} url={user.avatarUrl} />
                  </View>
                ) : (
                  <>
                    <Blob size={84} color={colors.pinkSoft} rotate={30} style={{ position: 'absolute', left: -2, top: -2 }} />
                    <H size={22}>{initials(user.name)}</H>
                  </>
                )}
                <View style={{ position: 'absolute', right: 0, bottom: 0, width: 32, height: 32, borderRadius: 999, borderWidth: 2, borderColor: colors.sun, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="camera" size={16} color={colors.white} />
                </View>
              </Pressable>
              <View style={{ flex: 1, minWidth: 0 }}>
                <H size={22} ls={-0.02} numberOfLines={2}>{user.name}</H>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 }}>
                  <Pressable accessibilityRole="button" onPress={page('verification')} style={[{ height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: idChip.bg, flexDirection: 'row', alignItems: 'center', gap: 4, transform: [{ rotate: '-2deg' }] }, shadows.sticker]}>
                    <Icon name={idChip.icon} size={16} color={idChip.fg} />
                    <Txt size={13} weight={700} color={idChip.fg}>{idChip.label}</Txt>
                  </Pressable>
                  <View style={{ height: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.white, justifyContent: 'center' }}>
                    <Txt size={13} weight={700}>Age 18+</Txt>
                  </View>
                </View>
                <Txt size={13} color={colors.gray600} style={{ marginTop: 4 }}>{`${city} · Member since ${new Date(user.createdAt * 1000).getFullYear()}`}</Txt>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Edit profile')} onPress={() => openSheet('edit', { edit: editUser })} style={{ width: 48, height: 48, borderRadius: 999, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' }}>
                <Icon name="pencil" size={20} />
              </Pressable>
            </Row>
          </Box>
          <Row style={{ marginTop: 16, marginHorizontal: 24, gap: 8 }}>
            <Stat value={String(upcoming)} label="Upcoming" bg={colors.white} onPress={() => toBookings('upcoming')} />
            <Stat value={eur((user.credit ?? 0) / 100)} label="Credit" bg={colors.mintSoft} onPress={page('payments')} />
            <Stat value={String(savedCount)} label="Saved" bg={colors.blush} onPress={() => openSheet('saved')} />
          </Row>

          <Box shadow={4} style={{ marginTop: 16, marginHorizontal: 24, backgroundColor: colors.white, borderRadius: 24, overflow: 'hidden' }}>
            <Pressable accessibilityRole="button" onPress={() => openSheet('trusted')} style={({ pressed }) => ({ flexDirection: 'row', alignItems: trusted ? 'center' : 'flex-start', gap: 16, minHeight: 72, paddingVertical: 16, paddingLeft: 16, paddingRight: 16, borderBottomWidth: 1, borderBottomColor: colors.hairline, backgroundColor: pressed ? colors.cream : colors.white })}>
              <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="users-round" size={20} color={colors.roseDeep} />
              </View>
              {/* The Add button sits under the text, so long words ("Vertrauensperson") keep a whole line. */}
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={17} weight={700}>Trusted contact</Txt>
                {trusted
                  ? <Txt raw size={13} color={colors.gray600} numberOfLines={1}>{[trusted.name, trusted.phone].filter(Boolean).join(' · ')}</Txt>
                  : (
                    <>
                      <Txt size={13} weight={700} color={colors.roseDeep}>Not added yet</Txt>
                      <View style={[{ alignSelf: 'flex-start', marginTop: 8, height: 40, paddingLeft: 12, paddingRight: 16, borderRadius: 999, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', gap: 4 }, shadows.button]}>
                        <Icon name="plus" size={16} color={colors.sun} />
                        <Txt size={13} weight={700} color={colors.white}>Add</Txt>
                      </View>
                    </>
                  )}
              </View>
              {trusted ? <Icon name="chevron-right" size={20} color={colors.gray400} /> : null}
            </Pressable>
            <Pressable accessibilityRole="button" onPress={page('help')} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 72, paddingVertical: 12, paddingLeft: 16, paddingRight: 16, backgroundColor: pressed ? colors.cream : colors.white })}>
              <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: colors.lilac, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="shield-check" size={20} color={colors.violet} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={17} weight={700}>Check-in & SOS</Txt>
                <Txt size={13} color={colors.gray600}>On every meet-up · how it works</Txt>
              </View>
              <Icon name="chevron-right" size={20} color={colors.gray400} />
            </Pressable>
          </Box>

          {companionCard ? (
            <Box shadow={4} style={{ marginTop: 16, marginHorizontal: 24, padding: 24, borderRadius: 24, backgroundColor: colors.white, gap: 16 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt size={17} weight={700}>Companion profile</Txt>
                <View style={{ height: 24, paddingHorizontal: 8, borderRadius: 999, backgroundColor: compStatus === 'approved' ? colors.mintSoft : colors.amberSoft, justifyContent: 'center' }}>
                  <Txt size={13} weight={700} color={compStatus === 'approved' ? colors.green : colors.amberDeep}>{compStatus === 'approved' ? 'Live' : 'Under review'}</Txt>
                </View>
              </Row>
              <Pressable accessibilityRole="button" onPress={toCompanionMode} style={{ flexDirection: 'row', alignItems: 'center', gap: 16, paddingTop: 16, borderTopWidth: 1, borderTopColor: colors.hairline }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt size={17} weight={700}>Companion mode</Txt>
                  <Txt size={13} color={colors.gray600}>Requests, calendar and earnings</Txt>
                </View>
                <ModeSwitch on={false} />
              </Pressable>
            </Box>
          ) : null}

          {groups.map((g) => (
            <View key={g.title} style={{ paddingHorizontal: 24, marginTop: 24 }}>
              {g.title === 'Account' && !companionCard ? (
                <Pressable accessibilityRole="button" onPress={() => router.push('/become')} style={({ pressed }) => ({ marginBottom: 24, flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 72, paddingVertical: 12, paddingHorizontal: 16, borderRadius: 24, backgroundColor: colors.lilac, transform: [{ scale: pressed ? 0.98 : 1 }] })}>
                  <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name="sparkles" size={20} color={colors.sun} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Txt size={17} weight={700}>Become a Companion</Txt>
                    <Txt size={13} color={colors.gray600}>Your activities, your rate, your hours</Txt>
                  </View>
                  <Icon name="arrow-right" size={20} />
                </Pressable>
              ) : null}
              <Txt size={13} weight={700} color={colors.gray600} style={{ marginHorizontal: 8, marginBottom: 8 }}>{g.title}</Txt>
              <Box shadow={4} style={{ backgroundColor: colors.white, borderRadius: 24, overflow: 'hidden' }}>
                {g.rows.map(([icon, label, value, fn], i) => (
                  <Pressable
                    key={label}
                    accessibilityRole="button"
                    onPress={fn}
                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 64, paddingHorizontal: 16, borderTopWidth: i ? 1 : 0, borderTopColor: colors.hairline, backgroundColor: pressed ? colors.cream : colors.white })}
                  >
                    <View style={{ width: 40, height: 40, borderRadius: 16, backgroundColor: GROUP_TILE[g.title] ?? colors.butter, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={icon} size={20} />
                    </View>
                    <Txt size={17} style={{ flex: 1 }}>{label}</Txt>
                    <Txt size={13} color={colors.gray600}>{value}</Txt>
                    <Icon name="chevron-right" size={20} color={colors.gray400} />
                  </Pressable>
                ))}
              </Box>
            </View>
          ))}

          <View style={{ paddingHorizontal: 24, marginTop: 32, gap: 8 }}>
            <SecondaryButton label="Log out" height={56} onPress={() => void logout()} />
            <View style={{ alignItems: 'center' }}>
              <TextButton label="Delete account" color={colors.roseDeep} onPress={() => openSheet('delete')} style={{ minHeight: 48 }} />
            </View>
          </View>
          <Txt size={13} color={colors.gray400} align="center" style={{ marginTop: 8 }}>ZeitMit 0.1 · Gute Zeit. Gute Gesellschaft.</Txt>
        </Enter>
      </ScrollView>
    </View>
  );
}

/** A number under the profile card that opens what it counts. */
function Stat({ value, label, bg, onPress }: { value: string; label: string; bg: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [{ flex: 1, minWidth: 0, paddingVertical: 16, paddingHorizontal: 16, borderRadius: 24, backgroundColor: bg, transform: [{ scale: pressed ? 0.97 : 1 }] }, bg === colors.white ? shadows.soft : null]}>
      <Txt kind="display" weight={800} size={22} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{value}</Txt>
      <Txt size={13} color={colors.gray600} numberOfLines={1}>{label}</Txt>
    </Pressable>
  );
}
