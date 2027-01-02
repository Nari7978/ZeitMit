import { Pressable, ScrollView, View } from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, shadows } from '../theme';
import { notifWhen, TONE } from '../data';
import { useStore, type Notif } from '../store';
import { followGo, goBack } from '../nav';
import { Icon } from '../ui/Icon';
import { fitSize, H, Row, Txt } from '../ui/primitives';
import { useAppWidth } from '../ui/layout';
import { CircleButton, StatusCover, TextButton, usePullRefresh } from '../ui/common';
import { Ambient } from '../ui/playful';

export default function Notifications() {
  const insets = useSafeAreaInsets();
  const width = useAppWidth();
  const notifs = useStore((s) => s.notifs).map((n) => ({ ...n, ...notifWhen(n.created_at) }));
  const hasUnread = notifs.some((n) => !n.read);
  const refresh = usePullRefresh();

  const fire = (n: Notif & { g: string; time: string }) => {
    useStore.getState().readNotif(n.id);
    followGo(n.go);
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Ambient kind="sun" />
      <StatusCover color={colors.bg} />
      <ScrollView showsVerticalScrollIndicator={false} refreshControl={refresh} contentContainerStyle={{ paddingTop: insets.top + 8, paddingBottom: 40 + insets.bottom }}>
        <Row style={{ justifyContent: 'space-between', paddingHorizontal: 24 }}>
          <CircleButton icon="chevron-left" label="Back" onPress={() => goBack()} />
          {hasUnread ? <TextButton label="Mark all read" onPress={() => useStore.getState().markAllRead()} style={{ padding: 8 }} /> : null}
        </Row>
        <H size={fitSize('Notifications', width - 48, 34)} ls={-0.03} style={{ marginTop: 16, marginHorizontal: 24, marginBottom: 8 }}>Notifications</H>
        {(['Today', 'Yesterday', 'Earlier'] as const).map((g) => {
          const items = notifs.filter((n) => n.g === g);
          if (!items.length) return null;
          return (
            <View key={g}>
              <Txt size={13} weight={700} color={colors.gray600} style={{ paddingTop: 24, paddingHorizontal: 24, paddingBottom: 8 }}>{g}</Txt>
              {/* New ones are white cards with a pink dot; read ones sit flat on the page. */}
              {items.map((n) => (
                <Pressable key={n.id} accessibilityRole="button" onPress={() => fire(n)}
                  style={({ pressed }) => [{ flexDirection: 'row', gap: 16, alignItems: 'flex-start', marginHorizontal: 16, marginBottom: 8, padding: 16, borderRadius: 24, backgroundColor: n.read ? 'transparent' : colors.white, transform: [{ scale: pressed ? 0.98 : 1 }] }, n.read ? null : shadows.soft]}>
                  <View style={{ width: 48, height: 48, borderRadius: 16, backgroundColor: TONE[n.tone][0], alignItems: 'center', justifyContent: 'center' }}>
                    <Icon name={n.icon} size={20} color={TONE[n.tone][1]} />
                  </View>
                  <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
                    <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                      <Txt size={17} weight={n.read ? 500 : 700} style={{ flex: 1 }}>{n.title}</Txt>
                      <Txt size={13} weight={n.read ? 400 : 700} color={n.read ? colors.gray600 : colors.ink}>{n.time}</Txt>
                    </Row>
                    <Txt size={13} color={colors.gray600}>{n.body}</Txt>
                  </View>
                  {!n.read ? <View style={{ width: 10, height: 10, borderRadius: 999, backgroundColor: colors.pink, marginTop: 8 }} /> : null}
                </Pressable>
              ))}
            </View>
          );
        })}
        <Txt size={13} color={colors.gray600} align="center" style={{ marginTop: 24, marginHorizontal: 32 }}>
          We only notify you about bookings, messages and account activity. Marketing messages are off unless you turn them on.
        </Txt>
      </ScrollView>
    </View>
  );
}
