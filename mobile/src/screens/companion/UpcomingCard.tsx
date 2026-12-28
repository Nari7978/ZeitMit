// A confirmed booking still to come, with what a companion can do about it: message, check-in, cancel, the meet code (or
// joining a video date) and suggesting another time. Shown on Requests (Upcoming) and in the Calendar.
import { Pressable, View } from 'react-native';
import { colors } from '../../theme';
import { AM, CALL_OPENS_EARLY_S, hours, isVideo, placeFor, whenShort } from '../../data';
import { CODE_OPENS_HOURS, hueOf, useStore, type CompBooking } from '../../store';
import { Icon } from '../../ui/Icon';
import { Box, PressBox, Row, Txt } from '../../ui/primitives';
import { TextButton } from '../../ui/common';
import { ReschedBox } from '../../ui/ReschedBox';
import { joinVideoDate, openBookingChat, openCustomer, openReschedule } from '../../nav';
import { t } from '../../i18n';
import { Initial } from './Shell';

export function UpcomingCard({ u }: { u: CompBooking }) {
  const { openSheet } = useStore.getState();
  return (
    <Box shadow={4} style={{ padding: 14, borderRadius: 18, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, gap: 12 }}>
      <Pressable accessibilityRole="button" onPress={() => openCustomer(u.customerId)} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <Initial who={u.who} hue={hueOf(u.customerId)} url={u.verifiedPhotoUrl ?? u.avatarUrl} size={44} radius={14} fontSize={15} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt size={15} weight={600}>{u.who} · {AM[u.act].label}</Txt>
          <Txt size={13} color={colors.gray600}>{u.day} · {u.time}–{u.end} · {hours(u.dur)}</Txt>
          <Txt size={12} color={colors.gray600} numberOfLines={1}>{placeFor(u.act, u.place)}</Txt>
        </View>
        <Icon name="chevron-right" size={16} color={colors.gray400} />
      </Pressable>
      {u.resched ? <ReschedBox bookingId={u.id} resched={u.resched} mine={u.resched.by === 'companion'} other={u.who.split(' ')[0]} current={`${u.day} · ${u.time}–${u.end}`} /> : null}
      <Row style={{ gap: 8 }}>
        {([
          ['message-circle', 'Message', () => void openBookingChat(u.id)],
          // Check-ins are for meet-ups in person.
          ...(isVideo(u.act) ? [] : [['shield-check', 'Check-in', () => openSheet('safety', { safety: { ...useStore.getState().safety, bid: u.id, name: u.who } })] as const]),
          ['calendar-x', 'Cancel…', () => openSheet('cancel', { cancel: { bid: u.id, side: 'companion', reason: null, busy: false } })],
        ] as const).map(([, label, fn]) => (
          <Pressable key={label} accessibilityRole="button" accessibilityLabel={t(label)} onPress={fn} style={{ flex: 1, minWidth: 0, height: 40, paddingHorizontal: 4, borderRadius: 12, borderWidth: 1, borderColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
            <Txt size={13} weight={600} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{label}</Txt>
          </Pressable>
        ))}
      </Row>
      {isVideo(u.act) ? (
        Date.now() / 1000 >= u.startsAt - CALL_OPENS_EARLY_S ? (
          <PressBox shadow={3} shadowColor={colors.mint} fx="scale" onPress={() => joinVideoDate(u.id, u.startsAt)} accessibilityLabel={t('Join video date')}
            style={{ height: 44, borderRadius: 12, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }}>
            <Icon name="video" size={15} color={colors.white} />
            <Txt size={14} weight={700} color={colors.white}>Join video date</Txt>
          </PressBox>
        ) : (
          // The call opens 10 minutes before the start.
          <Row style={{ height: 44, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.gray400, justifyContent: 'center', gap: 7 }}>
            <Icon name="video" size={15} color={colors.gray600} />
            <Txt size={13} weight={600} color={colors.gray600}>Video call opens {whenShort(u.startsAt - CALL_OPENS_EARLY_S)}</Txt>
          </Row>
        )
      ) : Date.now() / 1000 >= u.startsAt - CODE_OPENS_HOURS * 3600 ? (
        <PressBox
          shadow={3}
          shadowColor={colors.mint}
          fx="scale"
          onPress={() => openSheet('otpin', { otpIn: { uid: u.id, val: '', err: false, done: false, busy: false } })}
          accessibilityLabel={t(`Enter ${u.who}’s code`)}
          style={{ height: 44, borderRadius: 12, backgroundColor: colors.ink, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 }}
        >
          <Icon name="key-round" size={15} color={colors.white} />
          <Txt size={14} weight={700} color={colors.white}>Enter meet code</Txt>
        </PressBox>
      ) : (
        // The code can only be entered at the meet-up, so it opens 2 hours before.
        <Row style={{ height: 44, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.gray400, justifyContent: 'center', gap: 7 }}>
          <Icon name="key-round" size={15} color={colors.gray600} />
          <Txt size={13} weight={600} color={colors.gray600}>Meet code opens {whenShort(u.startsAt - CODE_OPENS_HOURS * 3600)}</Txt>
        </Row>
      )}
      {u.resched?.by !== 'customer' && (u.reschedLeft ?? 1) > 0 ? (
        <TextButton label="Suggest another time" icon="calendar-clock" size={13} weight={700} onPress={() => openReschedule(u.id)} style={{ alignSelf: 'center', marginTop: -4 }} />
      ) : null}
    </Box>
  );
}
