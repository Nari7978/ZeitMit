// Free now for video dates, on the companion's Overview: a switch, for how long (1, 2 or 3 hours), and a notice when
// it switched itself off after missed requests.
import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { colors } from '../../theme';
import { useStore } from '../../store';
import { timeOf } from '../../lib/avail';
import { Icon } from '../../ui/Icon';
import { Box, Chip, H, Row, Toggle, Txt } from '../../ui/primitives';
import { TextButton } from '../../ui/common';
import { nativeCalls } from '../../../modules/zeitmit-calls';
import { ringMissing, useReach, type ReachKey } from '../../lib/callAccess';

const hoursLabel = (h: number) => (h === 1 ? '1 hour' : `${h} hours`);

export function FreeNowCard() {
  const freeNow = useStore((s) => s.comp.freeNow);
  const offersVideo = useStore((s) => s.comp.acts.includes('call'));
  const [hours, setHours] = useState(2);
  const [busy, setBusy] = useState(false);
  if (!freeNow || !offersVideo) return null;
  const on = !!freeNow.until && freeNow.until > Date.now() / 1000;
  const { setFreeNow, showToast } = useStore.getState();
  const turn = async (h: number | null) => {
    if (busy) return;
    // Switching on: every request has to ring full screen with Accept and Decline, also with ZeitMit closed. Until the
    // phone allows that, it opens the steps instead (the server also only allows phones that ring by themselves).
    if (h && !on && (await ringMissing()).length) {
      showToast('Allow these first, so requests ring full screen with Accept and Decline.');
      router.push('/allow-calls');
      return;
    }
    setBusy(true);
    const ok = await setFreeNow(h);
    setBusy(false);
    const until = useStore.getState().comp.freeNow?.until;
    if (ok && h && until) showToast(`Free now until ${timeOf(until)}`);
  };
  const pick = (h: number) => {
    setHours(h);
    if (on) void turn(h); // on already: from now for that long
  };
  return (
    <>
      {!on && freeNow.paused ? (
        <Row style={{ gap: 12, padding: 16, borderRadius: 24, backgroundColor: colors.amberSoft, alignItems: 'flex-start' }}>
          <Icon name="info" size={20} color={colors.amberDeep} style={{ marginTop: 1 }} />
          <View style={{ flex: 1, gap: 4 }}>
            <Txt size={17} weight={700} color="#5E3D08">Free now is off</Txt>
            <Txt size={13} lh={1.45} color="#7A5413">You missed 3 video date requests in a row, so customers can’t book you right now. Turn it on again when you’re ready.</Txt>
          </View>
        </Row>
      ) : null}
      {/* Mint while it's on (as on the canvas); a white card while it's off. */}
      <Box shadow={on ? 0 : 2} style={{ padding: 24, borderRadius: 24, backgroundColor: on ? colors.mintSoft : colors.white, gap: 16 }}>
        <Row style={{ gap: 16 }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <H size={22}>Free now for video dates</H>
            <Row style={{ gap: 8 }}>
              <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: on ? colors.greenDot : colors.gray400 }} />
              <Txt size={13} weight={700} color={on ? colors.green : colors.gray600}>{on ? `On until ${timeOf(freeNow.until!)}` : 'Off'}</Txt>
            </Row>
          </View>
          <Toggle on={on} label="Free now for video dates" onPress={() => void turn(on ? null : hours)} />
        </Row>
        <Txt size={13} color={on ? colors.gray800 : colors.gray600}>Customers can start a video date with you right away. Your phone rings, and you have 2 minutes to accept.</Txt>
        <View style={{ gap: 8 }}>
          <Txt size={13} weight={700}>Stay free for</Txt>
          <Row style={{ gap: 8, flexWrap: 'wrap' }}>
            {freeNow.hours.map((h) => (
              <Chip key={h} label={hoursLabel(h)} on={h === hours} size={13} onPress={() => pick(h)} />
            ))}
          </Row>
        </View>
        {on ? (
          <Row style={{ gap: 8, alignSelf: 'flex-start', height: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.white }}>
            <Icon name="video" size={16} color={colors.green} />
            <Txt size={13} weight={700} color={colors.green}>Your profile shows “Free now”</Txt>
          </Row>
        ) : null}
        {on && nativeCalls.available ? <ReachChecklist /> : null}
      </Box>
    </>
  );
}

/**
 * Android: what the phone needs to allow so requests ring even with the app closed (notifications, full screen on the
 * lock screen, over other apps, not stopped to save battery). Checked again whenever the app comes back from the
 * settings. The app also asks for these by itself as it opens (screens/AllowCalls.tsx).
 */
function ReachChecklist() {
  const { access, allowed, allow, brand } = useReach();
  if (!access) return null;
  const items: { key: ReachKey; label: string }[] = [
    { key: 'notifications', label: 'Turn on notifications' },
    { key: 'fullScreen', label: 'Ring full screen on the lock screen' },
    { key: 'overlay', label: 'Show requests over other apps' },
    { key: 'battery', label: 'Don’t limit ZeitMit to save battery' },
  ].filter((it) => !allowed[it.key as ReachKey]) as { key: ReachKey; label: string }[];
  return (
    <View testID="reach-checklist" style={{ gap: 8, padding: 16, borderRadius: 24, backgroundColor: colors.white }}>
      {items.length ? (
        <>
          <Txt size={13} weight={700}>Make sure requests reach you</Txt>
          <Txt size={13} lh={1.45} color={colors.gray600}>So your phone rings even when ZeitMit is closed, allow this:</Txt>
          {items.map((it) => (
            <Row key={it.key} style={{ gap: 10, alignItems: 'center' }}>
              <Icon name="circle-alert" size={16} color={colors.amberDeep} />
              <Txt size={13} style={{ flex: 1 }}>{it.label}</Txt>
              <TextButton label="Allow" size={13} weight={700} onPress={() => void allow(it.key)} style={{ paddingVertical: 6 }} />
            </Row>
          ))}
        </>
      ) : (
        <Row style={{ gap: 8 }}>
          <Icon name="circle-check" size={16} color={colors.greenDeep} />
          <Txt size={13} weight={600} color={colors.greenDeep} style={{ flex: 1 }}>Requests ring even when ZeitMit is closed</Txt>
        </Row>
      )}
      {brand ? (
        <Row style={{ gap: 10, alignItems: 'center' }}>
          <Icon name="info" size={16} color={colors.gray600} />
          <Txt size={13} lh={1.45} color={colors.gray600} style={{ flex: 1 }}>{`On ${brand} phones, also allow Autostart for ZeitMit.`}</Txt>
          <TextButton label="Open settings" size={13} weight={700} onPress={() => void allow('app')} style={{ paddingVertical: 6 }} />
        </Row>
      ) : null}
    </View>
  );
}
