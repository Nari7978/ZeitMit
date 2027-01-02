// All settings on one screen, for companion mode (customers have them under Profile): no need to switch modes.
import { Pressable, ScrollView, View } from 'react-native';
import { type Href } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { useStore } from '../store';
import { goBack, pushOnce, toCustomerMode } from '../nav';
import { Icon } from '../ui/Icon';
import { Box, H, Row, Txt } from '../ui/primitives';
import { CircleButton, StatusCover } from '../ui/common';
import { openSettings, type SettingsPage } from './Settings';

type Item = [icon: string, label: string, go: () => void];

export default function SettingsHub() {
  const insets = useSafeAreaInsets();
  const companion = useStore((s) => s.companionStatus !== 'none');
  const page = (p: SettingsPage) => () => openSettings(p);
  const to = (href: Href) => () => pushOnce(href);
  const groups: { title: string; rows: Item[] }[] = [
    { title: 'Preferences', rows: [
      ['bell', 'Notifications', page('notifications')],
      ['globe', 'Language', page('language')],
    ] },
    { title: 'Privacy & safety', rows: [
      ['lock', 'Privacy controls', page('privacy')],
      ['ban', 'Blocked accounts', page('blocked')],
      ['key-round', 'Account security', page('security')],
      ['shield-check', 'Verification', page('verification')],
    ] },
    ...(companion ? [{ title: 'Money', rows: [['wallet', 'Payouts', to('/payouts')]] as Item[] }] : []),
    { title: 'Support', rows: [
      ['message-square-text', 'Help & support', to('/support')],
      ['life-buoy', 'Help centre', page('help')],
      ['file-text', 'Terms & privacy', page('terms')],
    ] },
  ];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusCover color={colors.bg} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: insets.top + 4, paddingBottom: 40 + insets.bottom }}>
        <Row style={{ paddingTop: 4, paddingHorizontal: 12 }}>
          <CircleButton icon="chevron-left" label="Back" size={40} iconSize={24} border={0} bg="transparent" onPress={() => goBack()} />
        </Row>
        <H size={34} ls={-0.035} style={{ marginTop: 6, marginHorizontal: 20, marginBottom: 4 }}>Settings</H>
        {groups.map((g) => (
          <View key={g.title} style={{ paddingHorizontal: 20, marginTop: 20 }}>
            <Txt size={13} weight={600} color={colors.gray600} style={{ marginHorizontal: 4, marginBottom: 8 }}>{g.title}</Txt>
            <Box shadow={4} style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: colors.hairline, borderRadius: 24, overflow: 'hidden' }}>
              {g.rows.map(([icon, label, go], i) => (
                <Pressable
                  key={label}
                  accessibilityRole="button"
                  onPress={go}
                  style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 54, paddingHorizontal: 14, borderBottomWidth: i === g.rows.length - 1 ? 0 : 1, borderBottomColor: colors.hairline, backgroundColor: pressed ? colors.cream : colors.white })}
                >
                  <View style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: colors.butter, alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={icon} size={16} color={colors.gray800} />
                  </View>
                  <Txt size={17} style={{ flex: 1 }}>{label}</Txt>
                  <Icon name="chevron-right" size={16} color={colors.gray500} />
                </Pressable>
              ))}
            </Box>
          </View>
        ))}
        <Pressable accessibilityRole="button" onPress={() => toCustomerMode()} style={{ alignSelf: 'center', marginTop: 24, paddingVertical: 12, paddingHorizontal: 16 }}>
          <Txt size={17} weight={600} style={{ textDecorationLine: 'underline' }}>Your profile (customer mode)</Txt>
        </Pressable>
      </ScrollView>
    </View>
  );
}
