import { Pressable, ScrollView, View } from 'react-native';
import { colors } from '../theme';
import { AM, msgTime, ST, whenShort } from '../data';
import { useStore, type Convo } from '../store';
import { openChat } from '../nav';
import { Icon } from '../ui/Icon';
import { Enter, H, Row, Txt, Photo, tint } from '../ui/primitives';
import { t } from '../i18n';
import { StatusCover, usePullRefresh, useTopPad } from '../ui/common';
import { BellButton } from '../ui/HeaderButtons';
import { useNavBottom } from '../ui/chrome';

/** "City Walks · Tue 27 Oct, 14:00", or "No booking yet". */
export const convoContext = (x: Pick<Convo, 'act' | 'startsAt' | 'status'>) =>
  x.act && x.startsAt ? `${AM[x.act].label}${x.status === 'pending' ? ' request' : ''} · ${whenShort(x.startsAt)}` : 'No booking yet';

/** One conversation row, shared by the customer and companion inboxes. */
export function ConvoRow({ x, inCard, first }: { x: Convo; inCard?: boolean; first?: boolean }) {
  const st = x.status !== 'none' ? ST[x.status] : null;
  const unread = x.unread;
  const size = inCard ? 48 : 56;
  // No photo (customers often have none): their initial on a tint, never an empty picture.
  const tn = tint(x.hue);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => openChat(x.id)}
      style={({ pressed }) => (inCard
        ? { flexDirection: 'row', gap: 12, alignItems: 'center', paddingVertical: 12, paddingHorizontal: 14, borderTopWidth: first ? 0 : 1, borderTopColor: colors.hairline, backgroundColor: pressed ? colors.butter : 'transparent' }
        : { flexDirection: 'row', gap: 14, alignItems: 'center', paddingVertical: 12, paddingHorizontal: 20, backgroundColor: pressed ? colors.butter : 'transparent' })}
    >
      <View style={{ width: size, height: size, borderRadius: inCard ? 16 : 18, overflow: 'hidden', backgroundColor: x.photoUrl ? undefined : tn.bg, alignItems: 'center', justifyContent: 'center' }}>
        {x.photoUrl ? <Photo hue={x.hue} url={x.photoUrl} /> : <Txt raw size={20} weight={700} color={tn.fg}>{(x.name.trim()[0] ?? '?').toUpperCase()}</Txt>}
      </View>
      <View style={[{ flex: 1, minWidth: 0, gap: 3 }, inCard ? null : { paddingBottom: 12, borderBottomWidth: 2, borderBottomColor: colors.ink }]}>
        <Row style={{ justifyContent: 'space-between', alignItems: 'flex-end', gap: 8 }}>
          <Txt size={16} weight={unread ? 700 : 600} numberOfLines={1} style={{ flexShrink: 1 }}>{x.name}</Txt>
          <Txt size={12} weight={unread ? 700 : 400} color={unread ? colors.ink : colors.gray600}>{x.last ? msgTime(x.lastAt) : ''}</Txt>
        </Row>
        <Row style={{ gap: 6 }}>
          <View style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: st ? st.dot : colors.gray400 }} />
          <Txt size={12} color={colors.gray800} numberOfLines={1} style={{ flexShrink: 1 }}>{convoContext(x)}</Txt>
          {!x.canSend ? (
            <View style={{ height: 18, paddingHorizontal: 7, borderRadius: 999, backgroundColor: colors.track, justifyContent: 'center' }}>
              <Txt size={11} weight={600} color={colors.gray600} maxFontSizeMultiplier={1.3}>Chat ended</Txt>
            </View>
          ) : null}
        </Row>
        <Row style={{ gap: 8 }}>
          {/* The last message as written (never translated); only "You:" and the placeholders are. */}
          <Txt raw size={14} weight={unread ? 700 : 400} color={unread ? colors.ink : colors.gray600} numberOfLines={1} style={{ flex: 1, minWidth: 0 }}>
            {x.last ? (x.last.me ? t('You:') + ' ' : '') + x.last.t : t(x.canSend ? 'Say hello and suggest a plan' : 'No messages')}
          </Txt>
          {unread ? (
            <View accessibilityLabel={t(unread === 1 ? '1 unread' : `${unread} unread`)} style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 999, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
              <Txt raw size={11} weight={700} color={colors.white}>{String(unread)}</Txt>
            </View>
          ) : null}
        </Row>
      </View>
    </Pressable>
  );
}

export default function Messages() {
  const top = useTopPad();
  const bottom = useNavBottom() + 90;
  const convos = useStore((s) => s.convos);
  const refresh = usePullRefresh();
  return (
    <View style={{ flex: 1, backgroundColor: colors.sun }}>
      <StatusCover color={colors.sun} />
      <ScrollView showsVerticalScrollIndicator={false} refreshControl={refresh} contentContainerStyle={{ paddingTop: top, paddingBottom: bottom }}>
        <Enter>
          <Row style={{ paddingTop: 8, paddingHorizontal: 20, justifyContent: 'space-between' }}><H size={30} ls={-0.035}>Messages</H><BellButton /></Row>
          <Row style={{ marginTop: 14, marginHorizontal: 20, marginBottom: 8, gap: 10, paddingVertical: 12, paddingHorizontal: 14, borderRadius: 14, backgroundColor: colors.lilac }}>
            <Icon name="lock" size={16} />
            <Txt size={13} lh={1.4} color={colors.gray800} style={{ flex: 1 }}>Keep chats and payments on ZeitMit. We’ll never ask you to move elsewhere.</Txt>
          </Row>
          {convos.map((x) => <ConvoRow key={x.id} x={x} />)}
          {!convos.length ? (
            <Txt size={14} lh={1.5} color={colors.gray600} align="center" style={{ marginTop: 32, marginHorizontal: 36 }}>
              No chats yet. A chat opens when you book a companion, one for each booking.
            </Txt>
          ) : null}
        </Enter>
      </ScrollView>
    </View>
  );
}
