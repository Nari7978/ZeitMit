// A new request to the ZeitMit team: what it's about, which booking (if any) and what happened. Opened from Help &
// support, or with ?category=&message=&bookingId= from elsewhere (Privacy controls, Account security, a booking).
import { useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, font } from '../theme';
import { AM, whenShort } from '../data';
import { useStore } from '../store';
import { goBack } from '../nav';
import { sendRequest, type SupportCategory } from '../lib/support';
import { Icon } from '../ui/Icon';
import { Box, fitSize, H, Row, Txt } from '../ui/primitives';
import { useAppWidth } from '../ui/layout';
import { CircleButton, PrimaryButton, StatusCover } from '../ui/common';
import { t } from '../i18n';

const TOPICS: { k: SupportCategory; label: string; sub: string; icon: string }[] = [
  { k: 'safety', label: 'Safety', sub: 'Something felt wrong or unsafe. We reply within 4 hours.', icon: 'shield-alert' },
  { k: 'payment', label: 'A payment or refund', sub: 'Charges, refunds, payouts and gift credit.', icon: 'receipt' },
  { k: 'account', label: 'My account', sub: 'Login email, ID check, your profile or your data.', icon: 'user-round' },
  { k: 'other', label: 'Something else', sub: 'Questions and ideas. We reply within a day.', icon: 'message-circle' },
];

type Pick = { id: string; label: string; startsAt: number };

export default function SupportNew() {
  const params = useLocalSearchParams<{ category?: string; message?: string; bookingId?: string }>();
  const insets = useSafeAreaInsets();
  const width = useAppWidth();
  const [topic, setTopic] = useState<SupportCategory | null>(TOPICS.some((x) => x.k === params.category) ? (params.category as SupportCategory) : null);
  const [booking, setBooking] = useState<string | null>(params.bookingId ?? null);
  const [text, setText] = useState(params.message ? t(params.message) : '');
  const [busy, setBusy] = useState(false);
  const bookings = useStore((s) => s.bookings);
  const comp = useStore((s) => s.comp);
  // Your most recent bookings on either side, to say which one it's about.
  const picks = useMemo<Pick[]>(() => {
    const mine = bookings.map((b) => ({ id: b.id, label: `${t(AM[b.act]?.label ?? 'Booking')} · ${b.companionName}`, startsAt: b.startsAt }));
    const theirs = [...comp.requests, ...comp.upcoming, ...comp.done, ...comp.history].map((b) => ({ id: b.id, label: `${t(AM[b.act]?.label ?? 'Booking')} · ${b.who}`, startsAt: b.startsAt }));
    const seen = new Set<string>();
    return [...mine, ...theirs].filter((b) => (seen.has(b.id) ? false : (seen.add(b.id), true))).sort((a, b) => Math.abs(a.startsAt - Date.now() / 1000) - Math.abs(b.startsAt - Date.now() / 1000)).slice(0, 6);
  }, [bookings, comp]);
  const shown = booking && !picks.some((p) => p.id === booking) ? [...picks, { id: booking, label: t('The booking you came from'), startsAt: 0 }] : picks;
  const ready = !!topic && text.trim().length >= 10 && !busy;

  const send = async () => {
    if (!topic) return useStore.getState().showToast('Choose what it’s about.');
    if (text.trim().length < 10) return useStore.getState().showToast('Tell us a bit more (at least 10 characters).');
    setBusy(true);
    try {
      const r = await sendRequest({ category: topic, message: text.trim(), bookingId: booking });
      useStore.getState().showToast(`Request ${r.number} sent. We’ll answer here.`);
      router.replace({ pathname: '/support/[id]', params: { id: r.id } });
    } catch (e) {
      useStore.getState().showToast((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.sun }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusCover color={colors.sun} />
      <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: insets.top + 4, paddingBottom: 40 + insets.bottom }}>
        <Row style={{ paddingTop: 4, paddingHorizontal: 12 }}>
          <CircleButton icon="chevron-left" label="Back" size={40} iconSize={24} border={0} bg="transparent" onPress={() => goBack()} />
        </Row>
        <H size={fitSize('New request', width - 40, 30)} ls={-0.035} style={{ marginTop: 6, marginHorizontal: 20, marginBottom: 14 }}>New request</H>
        <View style={{ paddingHorizontal: 20, gap: 12 }}>
          <Txt size={15} weight={700}>What’s it about?</Txt>
          <Box shadow={4} style={{ backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, borderRadius: 18, overflow: 'hidden' }}>
            {TOPICS.map((x, i) => (
              <Pressable key={x.k} accessibilityRole="radio" accessibilityState={{ checked: topic === x.k }} onPress={() => setTopic(x.k)}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13, paddingHorizontal: 14, borderBottomWidth: i < TOPICS.length - 1 ? 1 : 0, borderBottomColor: colors.hairline, backgroundColor: topic === x.k ? colors.butter : colors.white }}>
                <Icon name={x.icon} size={19} color={x.k === 'safety' ? colors.redDeep : colors.ink} />
                <View style={{ flex: 1, gap: 2 }}>
                  <Txt size={15} weight={600}>{x.label}</Txt>
                  <Txt size={12.5} lh={1.4} color={colors.gray600}>{x.sub}</Txt>
                </View>
                <Icon name={topic === x.k ? 'circle-check' : 'circle'} size={20} color={topic === x.k ? colors.ink : colors.gray400} />
              </Pressable>
            ))}
          </Box>
          {topic === 'safety' ? (
            <Row style={{ gap: 8, alignItems: 'flex-start' }}>
              <Icon name="phone" size={15} color={colors.redDeep} style={{ marginTop: 2 }} />
              <Txt size={13} lh={1.45} color={colors.gray800} style={{ flex: 1 }}>In danger right now? Call 110 first.</Txt>
            </Row>
          ) : null}

          {shown.length ? (
            <>
              <Txt size={15} weight={700} style={{ marginTop: 6 }}>Which booking? <Txt size={13} color={colors.gray600}>(optional)</Txt></Txt>
              <Box shadow={4} style={{ backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, borderRadius: 18, overflow: 'hidden' }}>
                {[{ id: '', label: t('Not about a booking'), startsAt: 0 }, ...shown].map((b, i, all) => {
                  const on = (booking ?? '') === b.id;
                  return (
                    <Pressable key={b.id || 'none'} accessibilityRole="radio" accessibilityState={{ checked: on }} onPress={() => setBooking(b.id || null)}
                      style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 50, paddingVertical: 8, paddingHorizontal: 14, borderBottomWidth: i < all.length - 1 ? 1 : 0, borderBottomColor: colors.hairline }}>
                      <View style={{ flex: 1, gap: 1 }}>
                        <Txt size={14.5} weight={on ? 600 : 400} numberOfLines={1} raw>{b.label}</Txt>
                        {b.startsAt ? <Txt size={12} color={colors.gray600}>{whenShort(b.startsAt)}</Txt> : null}
                      </View>
                      <Icon name={on ? 'circle-check' : 'circle'} size={20} color={on ? colors.ink : colors.gray400} />
                    </Pressable>
                  );
                })}
              </Box>
            </>
          ) : null}

          <Txt size={15} weight={700} style={{ marginTop: 6 }}>Tell us what happened</Txt>
          <TextInput
            value={text}
            onChangeText={setText}
            multiline
            maxLength={2000}
            textAlignVertical="top"
            accessibilityLabel={t('Tell us what happened')}
            placeholder={t('What happened, and when? The more we know, the faster we can help.')}
            placeholderTextColor={colors.gray400}
            style={[font('body'), { minHeight: 140, borderRadius: 16, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.white, padding: 14, fontSize: 16, lineHeight: 22, color: colors.ink, outlineStyle: 'none' } as object]}
          />
          <Txt size={12} color={colors.gray600} align="right">{`${text.length} / 2000`}</Txt>
          <PrimaryButton label={busy ? 'Sending…' : 'Send request'} icon="send" height={52} dim={!ready} onPress={() => void send()} />
          <Txt size={12.5} lh={1.45} color={colors.gray600}>We answer here and send you a notification. Only the ZeitMit team reads your request.</Txt>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
