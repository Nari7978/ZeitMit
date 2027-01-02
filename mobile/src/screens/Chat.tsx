import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Pressable, ScrollView, TextInput, View, type ScrollViewInstance } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, font, shadows } from '../theme';
import { notifWhen, ST, tabOf } from '../data';
import { useStore } from '../store';
import { api, ApiError, wsUrl } from '../api';
import { asksForCode, sharesCode } from '../lib/meetCode';
import { bookAgain, goBack, openCustomer, toBookings } from '../nav';
import { Icon } from '../ui/Icon';
import { Enter, Row, Txt, TypingDots, Photo } from '../ui/primitives';
import { CircleButton, PrimaryButton, TextButton, useKeyboardShown, usePullRefresh } from '../ui/common';
import { convoContext } from './Messages';
import { locale, t } from '../i18n';

type Msg = { id: string; me: boolean; t: string; at: number; pending?: boolean };

const timeOf = (unix: number) =>
  new Intl.DateTimeFormat(locale(), { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(unix * 1000));
const dayOf = (unix: number) => {
  const w = notifWhen(unix);
  return w.g === 'Earlier' ? w.time : w.g;
};

export default function Chat() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const insets = useSafeAreaInsets();
  const cust = useStore((s) => s.convos.find((c) => c.id === id));
  const compSide = useStore((s) => s.compConvos.find((c) => c.id === id));
  const x = cust ?? compSide;
  const isComp = !cust && !!compSide;
  // The server decides; until the inbox has loaded, assume open (sending is checked again there).
  const open = x?.canSend ?? true;
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState('');
  // The message would have shared a meet code: it stays in the box with a note saying why it can't be sent.
  const [codeNote, setCodeNote] = useState(false);
  const scroller = useRef<ScrollViewInstance>(null);
  const ws = useRef<WebSocket | null>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastTypingSent = useRef(0);
  const refresh = usePullRefresh(() => load());
  const keyboard = useKeyboardShown();
  const barBottom = keyboard ? 8 : Math.max(16, insets.bottom);

  // Opened from a notification before the inbox loaded: fetch it once, then give up gracefully.
  const [missing, setMissing] = useState(false);
  const hasConvo = !!x;
  useEffect(() => {
    if (hasConvo) return;
    let alive = true;
    void useStore.getState().refresh().then(() => {
      const st = useStore.getState();
      if (alive && ![...st.convos, ...st.compConvos].some((c) => c.id === id)) setMissing(true);
    });
    return () => { alive = false; };
  }, [id, hasConvo]);

  // The newest 100 messages come first; older ones on request ("Load earlier messages").
  const [earlier, setEarlier] = useState<'none' | 'more' | 'busy'>('none');
  const keepPlace = useRef(false);
  const load = useCallback(async () => {
    try {
      const list = await api<Msg[]>('GET', `/conversations/${id}/messages`);
      setMsgs(list);
      setEarlier(list.length >= 100 ? 'more' : 'none');
      useStore.getState().markConvoRead(id);
    } catch (e) {
      useStore.getState().showToast((e as Error).message);
      setMsgs((m) => m ?? []);
    }
  }, [id]);

  // History + live socket (messages and typing). Reconnects if the socket drops.
  useEffect(() => {
    void load();
    let closed = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    // The address carries a short-lived ticket, fetched first; nothing opens if the chat closed meanwhile.
    const connect = () => { void wsUrl(`/conversations/${id}/ws`).then((url) => { if (!closed) open(url); }); };
    const open = (url: string) => {
      const sock = new WebSocket(url);
      ws.current = sock;
      sock.onmessage = (e) => {
        let ev: { type: string; id?: string; from?: string; t?: string; at?: number };
        try { ev = JSON.parse(String(e.data)); } catch { return; }
        const me = useStore.getState().user?.id;
        if (ev.type === 'typing') {
          if (ev.from === me) return; // your own typing on another device
          setTyping(true);
          clearTimeout(typingTimer.current);
          typingTimer.current = setTimeout(() => setTyping(false), 3000);
        } else if (ev.type === 'closed') {
          // The booking was completed or cancelled: reload so both sides see the chat has ended.
          void useStore.getState().refresh();
        } else if (ev.type === 'message' && ev.from !== me) {
          setTyping(false);
          setMsgs((m) => (m && !m.some((x) => x.id === ev.id) ? [...m, { id: ev.id!, me: false, t: ev.t!, at: ev.at! }] : m));
          useStore.getState().markConvoRead(id);
          void api('GET', `/conversations/${id}/messages?before=0`).catch(() => {}); // clears server-side unread
        }
      };
      sock.onclose = () => { if (!closed) retry = setTimeout(connect, 3000); };
    };
    connect();
    return () => { closed = true; clearTimeout(retry); clearTimeout(typingTimer.current); ws.current?.close(); };
  }, [id, load]);

  const loadEarlier = async () => {
    const oldest = msgs?.find((m) => !m.pending)?.at;
    if (!oldest || earlier === 'busy') return;
    setEarlier('busy');
    try {
      const older = await api<Msg[]>('GET', `/conversations/${id}/messages?before=${oldest}`);
      keepPlace.current = true; // stay where you are instead of jumping to the newest message
      setMsgs((m) => [...older.filter((o) => !(m ?? []).some((y) => y.id === o.id)), ...(m ?? [])]);
      setEarlier(older.length >= 100 ? 'more' : 'none');
    } catch (e) {
      useStore.getState().showToast((e as Error).message);
      setEarlier('more');
    }
  };

  if (!x) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.cream, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 28 }}>
        {missing ? (
          <>
            <Txt size={17} weight={700} align="center">This chat isn’t available</Txt>
            <PrimaryButton label="Back" height={48} size={17} onPress={() => goBack()} style={{ alignSelf: 'stretch' }} />
          </>
        ) : (
          <ActivityIndicator color={colors.ink} />
        )}
      </View>
    );
  }
  const name = x.name;
  const st = x.status !== 'none' ? ST[x.status] : null;
  const canSend = draft.trim().length > 0;

  // Your meet codes with this companion (customers only: companions don't have one).
  const myCodes = () => (isComp ? [] : useStore.getState().bookings.filter((b) => b.cid === x.cid && b.otp).map((b) => b.otp!));
  const onDraft = (t: string) => {
    setDraft(t);
    if (codeNote && !myCodes().some((c) => sharesCode(t, c))) setCodeNote(false);
    if (t && Date.now() - lastTypingSent.current > 2000 && ws.current?.readyState === 1) {
      ws.current.send(JSON.stringify({ type: 'typing' }));
      lastTypingSent.current = Date.now();
    }
  };
  const send = async () => {
    const text = draft.trim();
    if (!text) return;
    // A meet code is for the meet-up itself (entering it releases the payment), so it never goes through chat: not in
    // one message, spelled out, or split over a few. The server checks the same.
    const since = Date.now() / 1000 - 15 * 60;
    const before = (msgs ?? []).filter((m) => m.me && !m.pending && m.at > since).slice(-3).reverse().map((m) => m.t);
    if (myCodes().some((c) => sharesCode(text, c, before))) {
      setCodeNote(true);
      return;
    }
    setCodeNote(false);
    setDraft('');
    const tmp: Msg = { id: 'tmp' + Date.now(), me: true, t: text, at: Math.floor(Date.now() / 1000), pending: true };
    setMsgs((m) => [...(m ?? []), tmp]);
    try {
      const saved = await api<Msg>('POST', `/conversations/${id}/messages`, { text });
      setMsgs((m) => (m ?? []).map((y) => (y.id === tmp.id ? saved : y)));
    } catch (e) {
      setMsgs((m) => (m ?? []).filter((y) => y.id !== tmp.id));
      setDraft(text);
      if (e instanceof ApiError && e.code === 'meet_code') setCodeNote(true);
      else useStore.getState().showToast((e as Error).message);
    }
  };
  // Above the message box: why a code can't be sent, or (companions) a heads-up while asking for one.
  const note = codeNote
    ? isComp
      ? 'Meet codes can’t be shared in chat. Ask for it in person when you meet.'
      : `Your meet code can’t be sent in chat. Show it to ${name} in person when you meet: that’s what confirms you met and releases the payment.`
    : isComp && asksForCode(draft)
      ? 'Customers can’t send their meet code in chat. Ask for it in person when you meet.'
      : null;
  const openCtx = () => {
    if (isComp) {
      router.dismissTo('/companion/calendar');
      return;
    }
    const bk = useStore.getState().bookings.find((y) => y.id === x.bookingId);
    const tab = bk ? tabOf(bk.status) : 'upcoming';
    toBookings(tab);
  };

  // Day separators between messages.
  const rows: ({ sep: string } | Msg)[] = [];
  let lastDay = '';
  for (const m of msgs ?? []) {
    const d = dayOf(m.at);
    if (d !== lastDay) rows.push({ sep: d });
    lastDay = d;
    rows.push(m);
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Row style={{ paddingTop: insets.top + 8, paddingHorizontal: 16, paddingBottom: 8, gap: 8 }}>
        <CircleButton icon="chevron-left" label="Back" onPress={() => goBack()} />
        <Pressable accessibilityRole="button" disabled={!isComp} onPress={() => openCustomer(x.customerId)} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ width: 48, height: 48, borderRadius: 999, overflow: 'hidden' }}><Photo hue={x.hue} url={x.photoUrl} /></View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt size={17} weight={700} numberOfLines={1}>{name}</Txt>
          {typing ? (
            <Txt size={13} weight={700} color={colors.green}>typing…</Txt>
          ) : (
            <Txt size={13} color={colors.gray600} numberOfLines={1}>{isComp ? 'Customer · tap to see their profile' : 'Usually replies within 2 hours'}</Txt>
          )}
        </View>
        </Pressable>
        <CircleButton icon="ellipsis" label="More options" onPress={() => useStore.getState().openSheet('chatmenu', { sheetChat: id })} />
      </Row>

      {st ? (
        <Pressable accessibilityRole="button" onPress={openCtx} style={({ pressed }) => [{ marginTop: 8, marginHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 56, paddingVertical: 8, paddingLeft: 16, paddingRight: 8, borderRadius: 24, backgroundColor: colors.sun, opacity: pressed ? 0.85 : 1 }, shadows.soft]}>
          <Icon name="ticket" size={20} />
          <Txt size={13} weight={700} style={{ flex: 1 }} numberOfLines={1}>{convoContext(x)}</Txt>
          <View style={{ height: 32, paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.white, justifyContent: 'center' }}>
            <Txt size={13} weight={700} color={st.fg === colors.white ? colors.ink : st.fg}>{st.l}</Txt>
          </View>
          <Icon name="chevron-right" size={20} color={colors.gray600} />
        </Pressable>
      ) : null}

      <ScrollView
        ref={scroller}
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingTop: 16, paddingHorizontal: 16, paddingBottom: 8, gap: 8 }}
        onContentSizeChange={() => {
          if (keepPlace.current) { keepPlace.current = false; return; }
          scroller.current?.scrollToEnd({ animated: true });
        }}
        keyboardShouldPersistTaps="handled"
        refreshControl={refresh}
      >
        {earlier !== 'none' ? (
          <TextButton label={earlier === 'busy' ? 'Loading…' : 'Load earlier messages'} size={13} onPress={() => void loadEarlier()} style={{ alignSelf: 'center', minHeight: 48 }} />
        ) : null}
        {msgs && !msgs.length && open ? (
          <Txt size={13} color={colors.gray600} align="center" style={{ marginVertical: 32, alignSelf: 'center', maxWidth: 264 }}>
            Say hello and suggest a plan. Keep it respectful, public and on ZeitMit.
          </Txt>
        ) : null}
        {rows.map((m, i) =>
          'sep' in m ? (
            <View key={'s' + i} style={{ alignSelf: 'center', marginTop: 8, marginBottom: 4, height: 24, paddingHorizontal: 12, borderRadius: 999, backgroundColor: 'rgba(17,17,17,.06)', justifyContent: 'center' }}>
              <Txt size={13} weight={700} color={colors.gray600}>{m.sep}</Txt>
            </View>
          ) : (
            <Enter key={m.id} style={{ alignItems: m.me ? 'flex-end' : 'flex-start', opacity: m.pending ? 0.6 : 1 }}>
              <View style={[{ maxWidth: '78%', paddingTop: 12, paddingHorizontal: 16, paddingBottom: 8, backgroundColor: m.me ? colors.ink : colors.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderBottomLeftRadius: m.me ? 24 : 8, borderBottomRightRadius: m.me ? 8 : 24 }, m.me ? null : shadows.soft]}>
                <Txt raw size={17} color={m.me ? colors.white : colors.ink}>{m.t}</Txt>
                <Txt size={13} color={m.me ? 'rgba(255,255,255,.7)' : colors.gray500} align="right">{timeOf(m.at)}</Txt>
              </View>
              {/* Someone asks for a code in chat: remind the customer it's only for in person. */}
              {!m.me && !isComp && open && asksForCode(m.t) ? (
                <Row style={{ maxWidth: '86%', gap: 8, alignItems: 'flex-start', marginTop: 8, paddingHorizontal: 4 }}>
                  <Icon name="shield-alert" size={16} color={colors.redDeep} />
                  <Txt size={13} color={colors.gray800} style={{ flexShrink: 1 }}>Never send your meet code in chat. Show it only in person, when you meet.</Txt>
                </Row>
              ) : null}
            </Enter>
          ),
        )}
        {typing ? (
          // Same shape as a received message, sized to the dots (a shadowed Box would stretch here on Android).
          <View accessibilityLabel={t(`${name} is typing`)} style={[{ alignSelf: 'flex-start', height: 40, justifyContent: 'center', paddingHorizontal: 16, backgroundColor: colors.white, borderTopLeftRadius: 24, borderTopRightRadius: 24, borderBottomRightRadius: 24, borderBottomLeftRadius: 8 }, shadows.soft]}>
            <TypingDots />
          </View>
        ) : null}
      </ScrollView>

      {!open ? (
        <View style={[{ marginHorizontal: 16, marginBottom: barBottom, padding: 16, borderRadius: 24, backgroundColor: colors.white, gap: 8 }, shadows.card]}>
          <Row style={{ gap: 8, alignItems: 'flex-start' }}>
            <Icon name="lock" size={20} color={colors.gray600} />
            <Txt size={13} color={colors.gray800} style={{ flex: 1 }}>
              {x.status === 'completed' ? 'You’ve met, so this booking’s chat has ended.' : x.status === 'cancelled' ? 'This booking was cancelled, so its chat has ended.' : 'Chat opens with a paid booking. Each booking has its own chat.'}
            </Txt>
          </Row>
          {!isComp && x ? <PrimaryButton label="Book again" height={48} size={17} onPress={() => bookAgain(x.cid)} /> : null}
        </View>
      ) : (
      <View style={{ paddingTop: 8, paddingHorizontal: 16, paddingBottom: barBottom, gap: 8 }}>
      {note ? (
        <View accessibilityLiveRegion="polite" style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-start', paddingVertical: 8, paddingHorizontal: 16, borderRadius: 16, backgroundColor: codeNote ? colors.redSoft : colors.butter }}>
          <Icon name={codeNote ? 'lock' : 'info'} size={16} color={codeNote ? colors.redDeep : colors.ink} />
          <Txt size={13} color={colors.ink} style={{ flex: 1 }}>{note}</Txt>
        </View>
      ) : null}
      <Row style={[{ gap: 8, height: 64, paddingLeft: 8, paddingRight: 8, borderRadius: 999, backgroundColor: colors.white }, shadows.float]}>
        <TextInput
          value={draft}
          onChangeText={onDraft}
          onSubmitEditing={() => void send()}
          returnKeyType="send"
          submitBehavior="submit"
          accessibilityLabel={t('Message')}
          placeholder={t(`Message ${name.split(' ')[0]}…`)}
          placeholderTextColor={colors.gray500}
          style={[font('body'), { flex: 1, minWidth: 0, height: 48, paddingHorizontal: 16, borderRadius: 999, backgroundColor: 'transparent', fontSize: 17, color: colors.ink, outlineStyle: 'none' } as object]}
        />
        <Pressable accessibilityRole="button" accessibilityLabel={t('Send')} aria-disabled={!canSend} onPress={() => void send()} style={{ width: 48, height: 48, borderRadius: 999, backgroundColor: canSend ? colors.ink : colors.track, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="arrow-up" size={20} color={canSend ? colors.sun : colors.gray500} />
        </Pressable>
      </Row>
      </View>
      )}
    </KeyboardAvoidingView>
  );
}
