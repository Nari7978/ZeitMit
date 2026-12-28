// Round buttons for screen headers: the notifications bell (with a dot for unread ones) and other header actions.
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { colors } from '../theme';
import { useStore } from '../store';
import { pushOnce } from '../nav';
import { t } from '../i18n';
import { Icon } from './Icon';

type Props = { icon: string; label: string; onPress: () => void; dark?: boolean; dot?: boolean };

/** A 40 px round header button (44 px to tap). `dark`: on the ink header of companion mode. */
export function HeaderIcon({ icon, label, onPress, dark, dot }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(label)}
      hitSlop={4}
      onPress={onPress}
      style={dark
        ? { width: 40, height: 40, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.1)', alignItems: 'center', justifyContent: 'center' }
        : { width: 40, height: 40, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }}
    >
      <Icon name={icon} size={18} color={dark ? colors.white : colors.ink} />
      {dot ? <View style={{ position: 'absolute', top: 7, right: 8, width: 12, height: 12, borderRadius: 999, backgroundColor: colors.red, borderWidth: 2, borderColor: dark ? colors.ink : colors.white }} /> : null}
    </Pressable>
  );
}

/** Opens Notifications from any main screen, in either mode. */
export function BellButton({ dark }: { dark?: boolean }) {
  const unread = useStore((s) => s.notifs.some((n) => !n.read));
  return <HeaderIcon icon="bell" label={unread ? 'Notifications, new ones waiting' : 'Notifications'} dot={unread} dark={dark} onPress={() => pushOnce('/notifications')} />;
}

/** Help & support without leaving companion mode. */
export const HelpButton = ({ dark }: { dark?: boolean }) => (
  <HeaderIcon icon="life-buoy" label="Help & support" dark={dark} onPress={() => router.push('/support')} />
);

/** Settings without leaving companion mode. */
export const SettingsButton = ({ dark }: { dark?: boolean }) => (
  <HeaderIcon icon="settings" label="Settings" dark={dark} onPress={() => router.push('/settings')} />
);
