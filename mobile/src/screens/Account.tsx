import { Alert, Platform, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { colors } from '../theme';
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

export const initials = (name: string) => name.split(' ').map((w) => w[0]).join('').slice(0, 2);
const SOFT = 'rgba(255,255,255,.75)';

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
    <View style={{ flex: 1, backgroundColor: colors.sun }}>
      <StatusCover color={colors.sun} />
      <ScrollView showsVerticalScrollIndicator={false} refreshControl={refresh} contentContainerStyle={{ paddingTop: top, paddingBottom: bottom }}>
        <Enter>
          <Box shadow={4} shadowColor={colors.pink} style={{ marginTop: 12, marginHorizontal: 16, padding: 18, borderRadius: 28, backgroundColor: colors.ink }}>
            <Row style={{ gap: 14, alignItems: 'flex-start' }}>
              <Pressable accessibilityRole="button" accessibilityLabel={user.avatarUrl ? t('Change profile photo') : `${t('Change profile photo')}, ${initials(user.name)}`} onPress={changePhoto} style={{ width: 64, height: 64 }}>
                <View style={{ width: 64, height: 64, borderRadius: 20, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
                  {user.avatarUrl ? <Photo hue={0} url={user.avatarUrl} /> : <H size={24}>{initials(user.name)}</H>}
                </View>
                <View style={{ position: 'absolute', right: -6, bottom: -6, width: 28, height: 28, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.sun, alignItems: 'center', justifyContent: 'center' }}>
                  <Icon name="camera" size={13} />
                </View>
              </Pressable>
              <View style={{ flex: 1, minWidth: 0 }}>
                <H size={26} ls={-0.025} color={colors.white} numberOfLines={2}>{user.name}</H>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                  <Pressable accessibilityRole="button" onPress={page('verification')} style={{ height: 26, paddingHorizontal: 10, borderRadius: 999, backgroundColor: idChip.bg, flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                    <Icon name={idChip.icon} size={13} color={idChip.fg} />
                    <Txt size={12} weight={700} color={idChip.fg}>{idChip.label}</Txt>
                  </Pressable>
                  <View style={{ height: 26, paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.gray800, justifyContent: 'center' }}>
                    <Txt size={12} weight={700} color={colors.white}>Age 18+</Txt>
                  </View>
                </View>
                <Txt size={12} color={SOFT} style={{ marginTop: 6 }}>{`${city} · Member since ${new Date(user.createdAt * 1000).getFullYear()}`}</Txt>
              </View>
              <Pressable accessibilityRole="button" accessibilityLabel={t('Edit profile')} onPress={() => openSheet('edit', { edit: editUser })} style={{ width: 40, height: 40, borderRadius: 999, backgroundColor: colors.gray800, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="pencil" size={17} color={colors.white} />
              </Pressable>
            </Row>
            <Row style={{ marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,.18)' }}>
              <Stat value={String(upcoming)} label="Upcoming" onPress={() => toBookings('upcoming')} first />
              <Stat value={eur((user.credit ?? 0) / 100)} label="Credit" onPress={page('payments')} />
              <Stat value={String(savedCount)} label="Saved" onPress={() => openSheet('saved')} />
            </Row>
          </Box>

          <Box shadow={4} style={{ marginTop: 16, marginHorizontal: 16, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, borderRadius: 22, overflow: 'hidden' }}>
            <Pressable accessibilityRole="button" onPress={() => openSheet('trusted')} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 14, paddingRight: 12, borderBottomWidth: 1, borderBottomColor: colors.hairline, backgroundColor: pressed ? colors.cream : colors.white })}>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.blush, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="users-round" size={19} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={15} weight={700}>Trusted contact</Txt>
                {trusted
                  ? <Txt raw size={13} color={colors.gray600} numberOfLines={1}>{[trusted.name, trusted.phone].filter(Boolean).join(' · ')}</Txt>
                  : <Txt size={13} weight={600} color={colors.red}>Not added yet</Txt>}
              </View>
              <View style={{ height: 36, paddingHorizontal: 14, borderRadius: 12, backgroundColor: colors.ink, justifyContent: 'center' }}>
                <Txt size={13} weight={700} color={colors.white}>{trusted ? 'Change' : 'Add'}</Txt>
              </View>
            </Pressable>
            <Pressable accessibilityRole="button" onPress={page('help')} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingLeft: 14, paddingRight: 12, backgroundColor: pressed ? colors.cream : colors.white })}>
              <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.lilac, alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="shield-check" size={19} />
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Txt size={15} weight={700}>Check-in & SOS</Txt>
                <Txt size={13} color={colors.gray600}>On every meet-up · how it works</Txt>
              </View>
              <Icon name="chevron-right" size={16} color={colors.gray400} />
            </Pressable>
          </Box>

          {companionCard ? (
            <Box shadow={4} style={{ marginTop: 16, marginHorizontal: 16, padding: 18, borderRadius: 22, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, gap: 14 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt size={15} weight={700}>Companion profile</Txt>
                <View style={{ height: 24, paddingHorizontal: 10, borderRadius: 999, backgroundColor: compStatus === 'approved' ? colors.greenSoft : colors.amberSoft, justifyContent: 'center' }}>
                  <Txt size={12} weight={600} color={compStatus === 'approved' ? colors.greenDeep : colors.amberDeep}>{compStatus === 'approved' ? 'Live' : 'Under review'}</Txt>
                </View>
              </Row>
              <Pressable accessibilityRole="button" onPress={toCompanionMode} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colors.hairline }}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Txt size={15} weight={600}>Companion mode</Txt>
                  <Txt size={12} color={colors.gray600}>Requests, calendar and earnings</Txt>
                </View>
                <ModeSwitch on={false} />
              </Pressable>
            </Box>
          ) : null}

          {groups.map((g) => (
            <View key={g.title} style={{ paddingHorizontal: 16, marginTop: 24 }}>
              <Txt size={13} weight={600} color={colors.gray600} style={{ marginHorizontal: 4, marginBottom: 8 }}>{g.title}</Txt>
              <Box shadow={4} style={{ backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, borderRadius: 20, overflow: 'hidden' }}>
                {g.rows.map(([icon, label, value, fn]) => (
                  <Pressable
                    key={label}
                    accessibilityRole="button"
                    onPress={fn}
                    style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 14, borderBottomWidth: 1, borderBottomColor: colors.hairline, backgroundColor: pressed ? colors.sun : colors.white })}
                  >
                    <View style={{ width: 32, height: 32, borderRadius: 10, backgroundColor: colors.butter, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name={icon} size={16} color={colors.gray800} />
                    </View>
                    <Txt size={15} style={{ flex: 1 }}>{label}</Txt>
                    <Txt size={13} color={colors.gray600}>{value}</Txt>
                    <Icon name="chevron-right" size={16} color={colors.gray400} />
                  </Pressable>
                ))}
              </Box>
              {g.title === 'Account' && !companionCard ? (
                <Box shadow={4} style={{ marginTop: 14, borderRadius: 20 }}>
                  <Pressable accessibilityRole="button" onPress={() => router.push('/become')} style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 20, borderWidth: 2, borderColor: colors.ink, backgroundColor: pressed ? colors.cream : colors.white })}>
                    <View style={{ width: 36, height: 36, borderRadius: 12, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
                      <Icon name="sparkles" size={17} color={colors.sun} />
                    </View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Txt size={15} weight={700}>Become a Companion</Txt>
                      <Txt size={12} color={colors.gray600}>Your activities, your rate, your hours</Txt>
                    </View>
                    <Icon name="chevron-right" size={16} color={colors.gray600} />
                  </Pressable>
                </Box>
              ) : null}
            </View>
          ))}

          <View style={{ paddingHorizontal: 16, marginTop: 24, gap: 8 }}>
            <SecondaryButton label="Log out" height={50} radius={16} size={15} onPress={() => void logout()} />
            <View style={{ alignItems: 'center' }}>
              <TextButton label="Delete account" color={colors.red} onPress={() => openSheet('delete')} style={{ paddingVertical: 12 }} />
            </View>
          </View>
          <Txt size={12} color={colors.gray400} align="center" style={{ marginTop: 8 }}>ZeitMit 0.1 · Gute Zeit. Gute Gesellschaft.</Txt>
        </Enter>
      </ScrollView>
    </View>
  );
}

/** A number on the profile card that opens what it counts. */
function Stat({ value, label, onPress, first }: { value: string; label: string; onPress: () => void; first?: boolean }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={{ flex: 1, minWidth: 0, paddingLeft: first ? 0 : 14, borderLeftWidth: first ? 0 : 1, borderLeftColor: 'rgba(255,255,255,.18)' }}>
      <Txt kind="display" weight={800} size={22} color={colors.sun} numberOfLines={1}>{value}</Txt>
      <Txt size={12} color={SOFT} numberOfLines={1}>{label}</Txt>
    </Pressable>
  );
}
