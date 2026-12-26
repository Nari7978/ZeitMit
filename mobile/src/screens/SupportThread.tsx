// One request to the ZeitMit team: its status (received, in review, resolved), the conversation, "Did this solve it?"
// once it's resolved, and a reply box. Writing again opens a resolved request again (for 30 days).
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View, type ScrollViewInstance } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, font } from '../theme';
import { AM, msgTime, whenShort } from '../data';
import { useStore } from '../store';
import { goBack } from '../nav';
import { CATEGORY_LABEL, getRequest, keepNumbers, onSupportChange, ownWords, rateRequest, writeRequest, type SupportThread as Thread } from '../lib/support';
import { Icon } from '../ui/Icon';
import { H, Row, Txt } from '../ui/primitives';
import { PrimaryButton, StatusCover, TextButton, useKeyboardShown } from '../ui/common';
import { replyByText } from './Support';
import { t } from '../i18n';

const SAFETY = new Set(['safety', 'report', 'feedback']);

export default function SupportThread() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardShown();
  const [r, setR] = useState<Thread | null>(null);
  const [missing, setMissing] = useState(false);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const scroller = useRef<ScrollViewInstance>(null);
  const load = useCallback(async () => {
    try {
      setR(await getRequest(id));
    } catch (e) {
      if ((e as { status?: number }).status === 404) setMissing(true);
      else useStore.getState().showToast((e as Error).message);
    }
  }, [id]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  useEffect(() => onSupportChange((changed) => { if (changed === id) void load(); }), [id, load]);

  if (!r) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.sun, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28 }}>
        {missing ? (
          <>
            <Txt size={16} weight={700} align="center">This request isn’t available</Txt>
            <PrimaryButton label="Help & support" height={46} radius={14} size={14} onPress={() => router.replace('/support')} style={{ alignSelf: 'stretch' }} />
          </>
        ) : <ActivityIndicator color={colors.ink} />}
      </View>
    );
  }

  const safety = SAFETY.has(r.category);
  const team = safety ? 'ZeitMit safety team' : 'ZeitMit support';
  const step = r.status === 'received' ? 0 : r.status === 'resolved' ? 2 : 1;
  const steps = ['Received', r.status === 'answered' ? 'Answered' : 'In review', 'Resolved'];
  const canSend = draft.trim().length > 0 && !busy;
  const send = async () => {
    if (!canSend) return;
    setBusy(true);
    try {
      await writeRequest(r.id, draft.trim());
      setDraft('');
      await load();
      setTimeout(() => scroller.current?.scrollToEnd({ animated: true }), 50);
    } catch (e) {
      useStore.getState().showToast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const rate = async (solved: boolean) => {
    try {
      await rateRequest(r.id, solved);
      useStore.getState().showToast(solved ? 'Thanks for letting us know.' : 'Sorry about that. We’ve opened it again.');
      await load();
    } catch (e) {
      useStore.getState().showToast((e as Error).message);
    }
  };

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.sun }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <StatusCover color={colors.sun} />
      <ScrollView ref={scroller} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}
        onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}
        contentContainerStyle={{ paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 20, gap: 10 }}>
        <TextButton label="Help & support" icon="chevron-left" onPress={() => (router.canGoBack() ? goBack() : router.replace('/support'))} style={{ alignSelf: 'flex-start', paddingVertical: 6 }} />
        <View>
          <Txt size={12} weight={700} color={colors.gray600} raw>{`${keepNumbers(r.number)} · ${t(CATEGORY_LABEL[r.category] ?? 'Question')}`}</Txt>
          <H size={24} ls={-0.03} raw={ownWords(r.source)} style={{ marginTop: 2 }}>{r.subject}</H>
          {r.booking ? <Txt size={13} color={colors.gray600} style={{ marginTop: 4 }}>{`${t(AM[r.booking.act as keyof typeof AM]?.label ?? 'Booking')} · ${whenShort(r.booking.startsAt)}`}</Txt> : null}
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {steps.map((s, i) => (
            <View key={s} accessibilityState={{ selected: i === step }} style={{ flex: 1, alignItems: 'center', paddingVertical: 5, paddingHorizontal: 4, borderRadius: 999, borderWidth: 2, borderColor: colors.ink, backgroundColor: i === step ? colors.ink : i < step ? colors.mintSoft : colors.white }}>
              <Txt size={12} weight={700} color={i === step ? colors.white : colors.ink} numberOfLines={1}>{s}</Txt>
            </View>
          ))}
        </View>
        {r.replyBy && r.replyBy > Date.now() / 1000 && r.status !== 'resolved' ? (
          <Txt size={13} color={colors.gray600}>{replyByText(r.category, r.replyBy)}</Txt>
        ) : null}

        {r.events.map((e) => (
          <View key={e.id} style={{
            alignSelf: e.mine ? 'flex-end' : 'flex-start', maxWidth: e.mine ? '82%' : '86%', borderWidth: 2, borderColor: colors.ink, paddingVertical: 10, paddingHorizontal: 12,
            backgroundColor: e.mine ? colors.lilac : colors.white, borderRadius: 16, borderBottomRightRadius: e.mine ? 4 : 16, borderBottomLeftRadius: e.mine ? 16 : 4,
          }}>
            {/* The automatic replies are ours (translated); what people and the team wrote is shown as written. */}
            <Txt size={14} lh={1.45} raw selectable>{keepNumbers(e.kind === 'auto' ? t(e.body) : e.body)}</Txt>
            <Txt size={11} color={colors.gray600} align={e.mine ? 'right' : 'left'} style={{ marginTop: 4 }}>
              {e.mine ? `You · ${msgTime(e.at)}` : e.kind === 'auto' ? `ZeitMit · automatic · ${msgTime(e.at)}` : `${team} · ${msgTime(e.at)}`}
            </Txt>
          </View>
        ))}

        {r.status === 'resolved' && r.rating === null ? (
          <Row style={{ backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, borderRadius: 16, paddingVertical: 10, paddingHorizontal: 14, gap: 10, justifyContent: 'space-between', marginTop: 4 }}>
            <Txt size={15} weight={700} style={{ flexShrink: 1 }}>Did this solve it?</Txt>
            <Row style={{ gap: 8 }}>
              <Pressable accessibilityRole="button" onPress={() => void rate(true)} style={{ height: 44, borderWidth: 2, borderColor: colors.ink, borderRadius: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.mintSoft }}>
                <Icon name="check" size={16} /><Txt size={14} weight={700}>Yes</Txt>
              </Pressable>
              <Pressable accessibilityRole="button" onPress={() => void rate(false)} style={{ height: 44, borderWidth: 2, borderColor: colors.ink, borderRadius: 12, paddingHorizontal: 12, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.white }}>
                <Icon name="x" size={16} /><Txt size={14} weight={700}>No</Txt>
              </Pressable>
            </Row>
          </Row>
        ) : r.status === 'resolved' && r.rating === 1 ? (
          <Txt size={13} color={colors.greenDeep} weight={600} style={{ marginTop: 4 }}>You said this solved it. Thank you!</Txt>
        ) : null}
      </ScrollView>

      {r.canReply ? (
        <Row style={{ gap: 8, paddingTop: 10, paddingHorizontal: 16, paddingBottom: keyboard ? 10 : Math.max(18, insets.bottom + 8), borderTopWidth: 2, borderTopColor: colors.ink, backgroundColor: colors.white }}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            multiline
            maxLength={2000}
            accessibilityLabel={t('Write a reply')}
            placeholder={t(r.status === 'resolved' ? 'Still need help? Write here' : 'Write a reply')}
            placeholderTextColor={colors.gray500}
            style={[font('body'), { flex: 1, minWidth: 0, minHeight: 48, maxHeight: 120, borderWidth: 2, borderColor: colors.ink, borderRadius: 14, paddingHorizontal: 14, paddingTop: 12, paddingBottom: 12, fontSize: 16, color: colors.ink, backgroundColor: colors.white, outlineStyle: 'none' } as object]}
          />
          <Pressable accessibilityRole="button" accessibilityLabel={t('Send')} accessibilityState={{ disabled: !canSend }} onPress={() => void send()}
            style={{ width: 48, height: 48, borderRadius: 14, borderWidth: 2, borderColor: colors.ink, backgroundColor: canSend ? colors.ink : colors.track, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="send" size={19} color={canSend ? colors.white : colors.gray500} />
          </Pressable>
        </Row>
      ) : (
        <View style={{ paddingTop: 12, paddingHorizontal: 20, paddingBottom: Math.max(18, insets.bottom + 8), borderTopWidth: 2, borderTopColor: colors.ink, backgroundColor: colors.white, gap: 10 }}>
          <Txt size={13} lh={1.45} color={colors.gray800}>This request is closed. Need more help? Start a new one.</Txt>
          <PrimaryButton label="New request" height={46} radius={14} size={14} onPress={() => router.replace('/support/new')} />
        </View>
      )}
    </KeyboardAvoidingView>
  );
}
