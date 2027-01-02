// An incoming video date call, full screen over whatever is open, like a phone call: the other person is waiting in
// the call (or pinging you from it). Join now / Not now; it rings with sound and vibration until you answer or it
// stops (30 seconds, like a ring). With the app closed on Android, the phone's own incoming-call screen does this and
// opens the app here.
import { useEffect } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, shadows } from '../theme';
import { endRing, useRing } from '../lib/ring';
import { startRinging, stopRinging } from '../lib/freeNow';
import { followGo } from '../nav';
import { nativeCalls } from '../../modules/zeitmit-calls';
import { Icon } from './Icon';
import { fitSize, H, PressBox, Row, Txt } from './primitives';
import { Ambient, Sparkle } from './playful';
import { useAppWidth } from './layout';
import { t } from '../i18n';


export function IncomingRing() {
  const ring = useRing((s) => s.ring);
  const insets = useSafeAreaInsets();
  const width = useAppWidth();
  const id = ring?.bookingId;
  useEffect(() => {
    if (!ring) return;
    // Shown here now: the phone's own ringing (Android, the app opened for it) stops, this one takes over.
    nativeCalls.endIncoming(ring.bookingId);
    startRinging();
    const stop = setTimeout(() => {
      endRing(ring.bookingId);
      nativeCalls.lockScreen(false);
    }, Math.max(0, ring.until * 1000 - Date.now()));
    return () => {
      clearTimeout(stop);
      stopRinging();
    };
  }, [ring]);
  if (!ring || !id) return null;

  const notNow = () => {
    endRing(id);
    nativeCalls.lockScreen(false);
  };
  const join = () => {
    endRing(id);
    void followGo(`call:${id}`);
  };
  return (
    <View testID="ring-banner" accessibilityViewIsModal accessibilityRole="alert" accessibilityLiveRegion="assertive"
      style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 120, backgroundColor: colors.sun, paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16, paddingHorizontal: 24 }}>
      <Ambient kind="light" />
      <View style={{ alignItems: 'center' }}>
        <Row style={[{ gap: 8, backgroundColor: colors.white, borderRadius: 999, height: 40, paddingHorizontal: 16 }, shadows.soft]}>
          <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: colors.pink }} />
          <Txt size={13} weight={700}>Video date</Txt>
        </Row>
      </View>

      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 }}>
        {/* Soft rings around the face, like an incoming call. */}
        <View style={{ width: 288, height: 288, alignItems: 'center', justifyContent: 'center' }}>
          <View pointerEvents="none" style={{ position: 'absolute', width: 288, height: 288, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.28)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', width: 216, height: 216, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.42)' }} />
          <View pointerEvents="none" style={{ position: 'absolute', width: 152, height: 152, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.62)' }} />
          <Sparkle size={24} color={colors.ink} style={{ position: 'absolute', top: 24, right: 40 }} />
          <Sparkle size={16} color={colors.pink} style={{ position: 'absolute', bottom: 48, left: 24 }} />
          <View style={[{ width: 112, height: 112, borderRadius: 999, borderWidth: 4, borderColor: colors.white, backgroundColor: colors.pinkSoft, alignItems: 'center', justifyContent: 'center' }, shadows.card]}>
            <Txt raw kind="display" size={34} weight={800}>{ring.who.slice(0, 1).toUpperCase()}</Txt>
          </View>
        </View>
        <View style={{ alignSelf: 'stretch', alignItems: 'center', gap: 8, paddingHorizontal: 8 }}>
          {/* A long name takes two lines, its longest word sized to fit */}
          <H size={fitSize(ring.who, width - 64, 34, 22)} numberOfLines={2} align="center">{ring.who}</H>
          <Txt size={17} color={colors.gray600} align="center">
            {ring.why === 'ping' ? 'is pinging you from your video date' : 'is waiting in your video date'}
          </Txt>
        </View>
      </View>

      {/* Big round answers, like a phone call. */}
      <Row style={{ justifyContent: 'center', gap: 96 }}>
        <PressBox fx="scale" onPress={notNow} accessibilityRole="button" accessibilityLabel={t('Not now')} style={{ alignItems: 'center', gap: 8 }}>
          <View style={[{ width: 80, height: 80, borderRadius: 999, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }, shadows.card]}>
            <Icon name="x" size={32} />
          </View>
          <Txt size={13} weight={700} numberOfLines={1}>Not now</Txt>
        </PressBox>
        <PressBox fx="scale" onPress={join} accessibilityRole="button" accessibilityLabel={t('Join now')} style={{ alignItems: 'center', gap: 8 }}>
          <View style={[{ width: 80, height: 80, borderRadius: 999, backgroundColor: colors.mint, borderWidth: 4, borderColor: colors.white, alignItems: 'center', justifyContent: 'center' }, shadows.card]}>
            <Icon name="video" size={32} />
          </View>
          <Txt size={13} weight={700} numberOfLines={1}>Join now</Txt>
        </PressBox>
      </Row>
      <Txt size={13} color={colors.gray600} align="center" style={{ marginTop: 16 }}>Rings with sound and vibration until you answer</Txt>
    </View>
  );
}
