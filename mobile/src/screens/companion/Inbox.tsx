// The companion's chats, grouped: new requests, upcoming meet-ups, recent ones, then past chats folded away (ended
// chats with no messages aren't shown at all). A search by name once there are a few.
import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { colors, font } from '../../theme';
import { useStore, type Convo } from '../../store';
import { Icon } from '../../ui/Icon';
import { Box, PressBox, Row, Txt } from '../../ui/primitives';
import { TextButton } from '../../ui/common';
import { t } from '../../i18n';
import { ConvoRow } from '../Messages';
import { CompShell } from './Shell';

export default function Inbox() {
  const convos = useStore((s) => s.compConvos);
  const [q, setQ] = useState('');
  const [past, setPast] = useState(false);
  const term = q.trim().toLowerCase();
  const list = convos.filter((x) => (x.canSend || x.last) && (!term || x.name.toLowerCase().includes(term)));
  const requests = list.filter((x) => x.canSend && x.status === 'pending');
  const upcoming = list.filter((x) => x.canSend && x.status === 'confirmed');
  const recent = list.filter((x) => x.canSend && x.status !== 'pending' && x.status !== 'confirmed');
  const ended = list.filter((x) => !x.canSend);
  const showPast = past || !!term;
  return (
    <CompShell title="Messages">
      {convos.length > 4 ? (
        <Row style={{ gap: 8, height: 46, paddingHorizontal: 14, borderRadius: 14, borderWidth: 2, borderColor: colors.ink, backgroundColor: colors.white }}>
          <Icon name="search" size={18} color={colors.gray600} />
          <TextInput
            value={q} onChangeText={setQ} placeholder={t('Search by name')} placeholderTextColor={colors.gray500} accessibilityLabel={t('Search chats')}
            autoCorrect={false} style={[font('body'), { flex: 1, height: 42, fontSize: 15, color: colors.ink, outlineStyle: 'none' } as object]}
          />
          {q ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('Clear search')} hitSlop={10} onPress={() => setQ('')}>
              <Icon name="x" size={17} />
            </Pressable>
          ) : null}
        </Row>
      ) : null}
      <Group title="New requests" items={requests} />
      <Group title="Upcoming" items={upcoming} />
      <Group title="Recent" items={recent} />
      {ended.length ? (
        showPast ? (
          <>
            <Group title="Past chats" items={ended} />
            {!term ? <TextButton label="Hide past chats" size={13} weight={700} onPress={() => setPast(false)} style={{ alignSelf: 'center' }} /> : null}
          </>
        ) : (
          <PressBox shadow={4} fx="push" onPress={() => setPast(true)}
            style={{ flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 18, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink }}>
            <View style={{ width: 40, height: 40, borderRadius: 12, backgroundColor: colors.cream, alignItems: 'center', justifyContent: 'center' }}>
              <Icon name="archive" size={19} />
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt size={14} weight={700}>Past chats</Txt>
              <Txt size={12} color={colors.gray600}>{ended.length === 1 ? '1 chat, read only' : `${ended.length} chats, read only`}</Txt>
            </View>
            <Icon name="chevron-right" size={18} color={colors.gray600} />
          </PressBox>
        )
      ) : null}
      {!list.length ? (
        <Txt size={14} color={colors.gray600} align="center" style={{ marginTop: 24, marginHorizontal: 16 }}>
          {term ? 'No chats with that name.' : 'Messages from customers will appear here.'}
        </Txt>
      ) : null}
    </CompShell>
  );
}

function Group({ title, items }: { title: string; items: Convo[] }) {
  if (!items.length) return null;
  return (
    <View style={{ gap: 8 }}>
      <Txt size={13} weight={700} color={colors.gray800}>{title}</Txt>
      <Box shadow={4} style={{ borderRadius: 18, backgroundColor: colors.white, borderWidth: 2, borderColor: colors.ink, overflow: 'hidden' }}>
        {items.map((x, i) => <ConvoRow key={x.id} x={x} inCard first={i === 0} />)}
      </Box>
    </View>
  );
}
