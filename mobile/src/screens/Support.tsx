// Help & support: your requests to the ZeitMit team with their status, and a new one. Reports, "not the same person",
// SOS and safety feedback show up here too, so you can follow what the team did. lib/support.ts has the API.
import { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { clockOf, msgTime, notifWhen, whenShort } from '../data';
import { useStore } from '../store';
import { goBack } from '../nav';
import { CATEGORY_LABEL, keepNumbers, listRequests, onSupportChange, ownWords, STATUS_LABEL, type SupportItem, type SupportStatus } from '../lib/support';
import { Icon } from '../ui/Icon';
import { Box, fitSize, H, Row, Txt } from '../ui/primitives';
import { useAppWidth } from '../ui/layout';
import { CircleButton, PrimaryButton, StatusCover, TextButton, usePullRefresh } from '../ui/common';
import { openSettings } from './Settings';
import { t } from '../i18n';

export const STATUS_STYLE: Record<SupportStatus, { bg: string; fg: string }> = {
  received: { bg: colors.butter, fg: colors.ink },
  'in-review': { bg: colors.lilac, fg: colors.ink },
  answered: { bg: colors.blush, fg: colors.ink },
  resolved: { bg: colors.mintSoft, fg: colors.greenDeep },
};

/** "Our safety team replies by 15:02 today" / "… by Tue 22 Dec, 15:02". */
export function replyByText(category: string, at: number) {
  const who = category === 'safety' || category === 'report' || category === 'feedback' ? 'Our safety team' : 'Our team';
  return notifWhen(at).g === 'Today' ? `${who} replies by ${clockOf(at)} today` : `${who} replies by ${whenShort(at)}`;
}

function subline(r: SupportItem) {
  if (r.status === 'answered') return r.unread ? 'New reply from ZeitMit' : 'ZeitMit replied. Write back if you need more help.';
  if (r.status === 'resolved') return `Resolved · ${msgTime(r.updatedAt)}`;
  if (r.replyBy && r.replyBy > Date.now() / 1000) return replyByText(r.category, r.replyBy);
  return 'Our team is on it';
}

export default function Support() {
  const insets = useSafeAreaInsets();
  const width = useAppWidth();
  const [list, setList] = useState<SupportItem[] | null>(null);
  const load = useCallback(async () => {
    try { setList(await listRequests()); } catch (e) { useStore.getState().showToast((e as Error).message); setList((l) => l ?? []); }
  }, []);
  const refresh = usePullRefresh(load);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => onSupportChange(() => void load()), [load]);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusCover color={colors.bg} />
      <ScrollView showsVerticalScrollIndicator={false} refreshControl={refresh} contentContainerStyle={{ paddingTop: insets.top + 4, paddingBottom: 40 + insets.bottom }}>
        <Row style={{ paddingTop: 4, paddingHorizontal: 12 }}>
          <CircleButton icon="chevron-left" label="Back" size={40} iconSize={24} border={0} bg="transparent" onPress={() => goBack()} />
        </Row>
        <H size={fitSize('Help & support', width - 40, 30)} ls={-0.035} style={{ marginTop: 6, marginHorizontal: 20, marginBottom: 14 }}>Help & support</H>
        <View style={{ paddingHorizontal: 20, gap: 14 }}>
          <Row style={{ gap: 10, alignItems: 'flex-start', backgroundColor: colors.redSoft, borderWidth: 1, borderColor: colors.hairline, borderRadius: 16, paddingVertical: 12, paddingHorizontal: 14 }}>
            <Icon name="shield-alert" size={18} color={colors.redDeep} style={{ marginTop: 1 }} />
            <Txt size={13} lh={1.45} style={{ flex: 1 }}>Feeling unsafe right now? Call 112 (or 110 for the police), then press SOS.</Txt>
          </Row>
          <PrimaryButton label="New request" icon="plus" height={56} onPress={() => router.push('/support/new')} />
          <H size={22} style={{ marginTop: 6 }}>Your requests</H>
          {!list ? (
            <Txt size={13} color={colors.gray600}>Loading…</Txt>
          ) : !list.length ? (
            <Box shadow={4} style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: colors.hairline, borderRadius: 16, padding: 16, gap: 6 }}>
              <Txt size={17} weight={700}>No requests yet</Txt>
              <Txt size={13} lh={1.5} color={colors.gray800}>A question about a booking, a payment or your account? Write to us and follow the answer here.</Txt>
            </Box>
          ) : list.map((r) => (
            <Pressable key={r.id} accessibilityRole="button" onPress={() => router.push({ pathname: '/support/[id]', params: { id: r.id } })}>
              <Box shadow={4} style={{ backgroundColor: colors.white, borderWidth: 1, borderColor: colors.hairline, borderRadius: 16, paddingVertical: 14, paddingHorizontal: 16 }}>
                <Row style={{ justifyContent: 'space-between', gap: 8 }}>
                  <Row style={{ gap: 6, flexShrink: 1 }}>
                    {r.unread ? <View accessibilityLabel={t('New reply')} style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: colors.pink }} /> : null}
                    <Txt size={13} weight={700} color={colors.gray600} raw style={{ flexShrink: 1 }}>{`${keepNumbers(r.number)} · ${t(CATEGORY_LABEL[r.category] ?? 'Question')}`}</Txt>
                  </Row>
                  <View style={{ backgroundColor: STATUS_STYLE[r.status].bg, borderRadius: 999, paddingVertical: 3, paddingHorizontal: 10 }}>
                    <Txt size={13} weight={700} color={STATUS_STYLE[r.status].fg}>{STATUS_LABEL[r.status]}</Txt>
                  </View>
                </Row>
                <Txt size={17} weight={700} raw={ownWords(r.source)} numberOfLines={2} style={{ marginTop: 6 }}>{r.subject}</Txt>
                <Txt size={13} weight={r.unread ? 700 : 400} color={r.unread ? colors.ink : colors.gray600} style={{ marginTop: 4 }}>{subline(r)}</Txt>
              </Box>
            </Pressable>
          ))}
          <Txt size={13} lh={1.45} color={colors.gray600} style={{ marginTop: 6 }}>Safety reports: a reply within 4 hours. Everything else: within a day.</Txt>
          <TextButton label="Common questions: Help centre" icon="life-buoy" underline onPress={() => openSettings('help')} style={{ alignSelf: 'flex-start', paddingVertical: 6 }} />
        </View>
      </ScrollView>
    </View>
  );
}
