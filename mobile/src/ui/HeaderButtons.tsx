// Round buttons for screen headers: the notifications bell (with a dot for unread ones) and other header actions.
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { colors } from '../theme';
import { useStore } from '../store';
import { pushOnce } from '../nav';
import { t } from '../i18n';
import { Icon } from './Icon';

type Props = { icon: string; label: string; onPress: () => void; dark?: boolean; dot?: boolean };

/** A 48 px round header button. `dark`: on a dark header (companion mode's old ink header). */
export function HeaderIcon({ icon, label, onPress, dark, dot }: Props) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(label)}
      onPress={onPress}
      style={({ pressed }) => [
        { width: 48, height: 48, borderRadius: 999, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.75 : 1 },
        { backgroundColor: dark ? 'rgba(255,255,255,.12)' : colors.butter },
      ]}
    >
      <Icon name={icon} size={20} color={dark ? colors.white : colors.ink} />
      {dot ? <View style={{ position: 'absolute', top: 10, right: 12, width: 10, height: 10, borderRadius: 999, backgroundColor: colors.pink }} /> : null}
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
