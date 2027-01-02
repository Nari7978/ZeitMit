// "I'm here" at an in-person meet-up: who to look out for, a quick selfie before the meet code shows (customer) or can
// be entered (companion), and "not the same person". The selfie is only for the ZeitMit safety team (deleted after 7
// days), and nothing here can hold up the code: without a camera or a connection it goes on without.
import { useState } from 'react';
import { View } from 'react-native';
import { colors } from '../theme';
import { clockOf, whenShort } from '../data';
import { useStore, type Arrived } from '../store';
import { Icon } from './Icon';
import { Box, Photo, Row, Txt } from './primitives';
import { PrimaryButton, SecondaryButton, TextButton } from './common';

type Side = 'customer' | 'companion';

/** Who you're meeting: a photo ZeitMit checked (the companion's profile photo, or the customer's verified photo). */
export function WhoToMeet({ name, url, hue, note }: { name: string; url?: string | null; hue: number; note: string }) {
  return (
    <Row style={{ gap: 12, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.white }}>
      <View style={{ width: 64, height: 64, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: colors.hairline }}>
        <Photo hue={hue} url={url} />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
        <Txt size={17} weight={700}>{`This is ${name}`}</Txt>
        <Row style={{ gap: 5, alignItems: 'flex-start' }}>
          <Icon name="badge-check" size={14} color={colors.greenDeep} style={{ marginTop: 1 }} />
          <Txt size={13} lh={1.4} color={colors.gray800} style={{ flex: 1 }}>{note}</Txt>
        </Row>
      </View>
    </Row>
  );
}

/** The "I'm here" button and what it does. `opensAt`: from when it can be said (2 hours before the start). */
export function ArrivalStep({ side, bid, opensAt }: { side: Side; bid: string; opensAt: number }) {
  const arrival = useStore((s) => s.arrival);
  const mine = arrival.bid === bid;
  const busy = mine && arrival.busy;
  const notYet = Date.now() / 1000 < opensAt;
  const { arrive } = useStore.getState();
  return (
    <View style={{ gap: 12 }}>
      <Txt size={13} lh={1.5} color={colors.gray800}>
        {notYet
          ? `You can say you’re here from ${whenShort(opensAt)}.`
          : side === 'customer'
            ? 'When you arrive, tap “I’m here” and take a quick selfie. Then your code appears.'
            : 'When you arrive, tap “I’m here” and take a quick selfie. Then you can enter the code.'}
      </Txt>
      {notYet ? null : (
        <>
          <PrimaryButton label={busy ? 'Saving…' : 'I’m here'} icon={busy ? undefined : 'camera'} dim={busy} weight={700} onPress={() => void arrive(side, bid)} />
          {mine && arrival.retry ? (
            <View style={{ alignItems: 'center', marginTop: -4 }}>
              <TextButton label="Continue without a photo" size={17} weight={700} onPress={() => void arrive(side, bid, arrival.why ?? 'declined')} style={{ paddingVertical: 8 }} />
            </View>
          ) : null}
        </>
      )}
      <Row style={{ gap: 8, alignItems: 'flex-start' }}>
        <Icon name="lock" size={14} color={colors.gray600} style={{ marginTop: 2 }} />
        <Txt size={13} lh={1.5} color={colors.gray600} style={{ flex: 1 }}>Only the ZeitMit safety team sees your selfie, if something goes wrong. It’s deleted after 7 days.</Txt>
      </Row>
    </View>
  );
}

/** Who has said "I'm here": you (with the time) and the other person. Nothing until one of you has. */
export function HereStatus({ b, other }: { b: { id: string; arrived?: Arrived }; other: string }) {
  const local = useStore((s) => s.arrivedHere[b.id]);
  const me = b.arrived?.me ?? local;
  if (!me && !b.arrived?.other) return null;
  return (
    <View style={{ gap: 4 }}>
      {me ? (
        <Row style={{ gap: 6 }}>
          <Icon name="circle-check" size={15} color={colors.greenDeep} />
          <Txt size={13} weight={600} color={colors.greenDeep}>{`You’re here · ${clockOf(me)}`}</Txt>
        </Row>
      ) : null}
      {b.arrived?.other ? (
        <Row style={{ gap: 6 }}>
          <Icon name="map-pin" size={15} color={colors.greenDeep} />
          <Txt size={13} weight={600} color={colors.greenDeep}>{`${other} is here`}</Txt>
        </Row>
      ) : null}
    </View>
  );
}

/** "Not the same person": a short check first (in place, no pop-up), then the ZeitMit team is told. */
export function NotSamePerson({ side, bid, name, reported }: { side: Side; bid: string; name: string; reported?: boolean }) {
  const [open, setOpen] = useState(false);
  const sending = useStore((s) => s.reporting === bid);
  if (reported) {
    return (
      <Row style={{ gap: 6 }}>
        <Icon name="shield-check" size={15} color={colors.gray600} />
        <Txt size={13} weight={600} color={colors.gray600}>Reported to ZeitMit</Txt>
      </Row>
    );
  }
  if (!open) {
    return (
      <TextButton
        label={side === 'customer' ? `Not the same person as in ${name}’s photos?` : `Not the same person as in ${name}’s photo?`}
        icon="shield-alert" size={13} weight={700} color={colors.roseDeep} onPress={() => setOpen(true)}
      />
    );
  }
  return (
    <Box style={{ gap: 10, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.redSoft }}>
      <Txt size={17} weight={700}>Not the same person?</Txt>
      <Txt size={13} lh={1.5} color={colors.gray800}>
        {side === 'customer'
          ? `Don’t share your code. You can leave: you get a full refund if our team finds it wasn’t ${name}. In an emergency, call 112.`
          : `Don’t enter a code. You can leave: if our team finds it wasn’t ${name}, you’re paid for the booking. In an emergency, call 112.`}
      </Txt>
      <Row style={{ gap: 8 }}>
        <SecondaryButton label="Cancel" height={48} radius={16} style={{ flex: 1 }} onPress={() => setOpen(false)} />
        <PrimaryButton
          label={sending ? 'Sending…' : 'Tell ZeitMit'} height={48} size={17} weight={700} dim={sending} shadowColor="transparent" bg={colors.roseDeep} style={{ flex: 1 }}
          onPress={() => void useStore.getState().reportNotSame(side, bid).then((ok) => { if (ok) setOpen(false); })}
        />
      </Row>
    </Box>
  );
}
