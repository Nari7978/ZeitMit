// ID check before the first booking: a photo of the ID document and a selfie of just the face. The team compares them;
// the ID photo is deleted after the check and the selfie stays as the verified photo that companions they book see.
import { useState } from 'react';
import { Alert, Platform, Pressable, ScrollView, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../theme';
import { useStore, type User } from '../store';
import { pickAndUpload } from '../lib/photos';
import { goBack, openBooking } from '../nav';
import { t } from '../i18n';
import { Icon } from '../ui/Icon';
import { Box, Enter, H, Photo, Row, Txt } from '../ui/primitives';
import { CircleButton, IconTile, NotLoaded, PrimaryButton, StatusCover, TextButton } from '../ui/common';

type Slot = 'doc' | 'selfie';

export default function VerifyId() {
  const user = useStore((s) => s.user);
  const insets = useSafeAreaInsets();
  // The profile couldn't be loaded (e.g. no internet when the app started): say so instead of a blank screen.
  if (!user) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top + 8, paddingHorizontal: 12 }}>
        <StatusCover color={colors.bg} />
        <CircleButton icon="chevron-left" label="Back" size={40} iconSize={24} border={0} bg="transparent" onPress={() => goBack()} />
        <NotLoaded />
      </View>
    );
  }
  return <VerifyIdBody user={user} />;
}

function VerifyIdBody({ user }: { user: User }) {
  const { next } = useLocalSearchParams<{ next?: string }>();
  const insets = useSafeAreaInsets();
  const [photos, setPhotos] = useState<Partial<Record<Slot, string>>>({});
  const [uploading, setUploading] = useState<Slot | null>(null);
  const [busy, setBusy] = useState(false);
  const status = user.idStatus;

  const upload = async (slot: Slot, source: 'library' | 'camera') => {
    setUploading(slot);
    try {
      // The selfie is its own kind: it's kept as the verified photo once approved (the ID photo isn't).
      const r = await pickAndUpload(slot === 'doc' ? 'id' : 'face', source);
      if (r) setPhotos((p) => ({ ...p, [slot]: r.id }));
    } catch (e) {
      useStore.getState().showToast((e as Error).message);
    } finally {
      setUploading(null);
    }
  };
  const choose = (slot: Slot) => {
    if (Platform.OS === 'web') return void upload(slot, 'library');
    Alert.alert(t(slot === 'doc' ? 'Photo of your ID' : 'Selfie'), undefined, [
      { text: t('Take photo'), onPress: () => void upload(slot, 'camera') },
      { text: t('Choose from library'), onPress: () => void upload(slot, 'library') },
      { text: t('Cancel'), style: 'cancel' },
    ]);
  };
  const submit = async () => {
    if (!photos.doc || !photos.selfie || busy) return;
    setBusy(true);
    await useStore.getState().submitVerification(photos.doc, photos.selfie);
    setBusy(false);
  };

  if (status === 'pending' || status === 'approved') {
    const ok = status === 'approved';
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', paddingTop: 60, paddingHorizontal: 28, paddingBottom: 40, gap: 12 }}>
        <Enter kind="pop" style={{ width: 96, height: 96, marginBottom: 16, borderRadius: 32, backgroundColor: colors.ink, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={ok ? 'badge-check' : 'hourglass'} size={40} color={colors.sun} />
        </Enter>
        <H size={34} ls={-0.03} align="center">{ok ? 'You’re verified' : 'We’re checking your ID'}</H>
        <Txt size={17} lh={1.55} color={colors.gray800} align="center">
          {ok ? 'Your ID check is done. You can book companions now.' : 'This usually takes less than 24 hours. We’ll send you a notification when you can book.'}
        </Txt>
        {ok && user.verifiedPhotoUrl ? (
          <Row style={{ gap: 12, marginTop: 8, padding: 12, borderRadius: 16, borderWidth: 1, borderColor: colors.hairline, backgroundColor: colors.white, alignSelf: 'stretch' }}>
            <View style={{ width: 56, height: 56, borderRadius: 16, overflow: 'hidden' }}><Photo hue={60} url={user.verifiedPhotoUrl} /></View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Txt size={17} weight={700}>Your verified photo</Txt>
              <Txt size={13} lh={1.4} color={colors.gray800}>Companions you book see it, so they know who’s coming.</Txt>
            </View>
          </Row>
        ) : null}
        <View style={{ width: '100%', gap: 6, marginTop: 20 }}>
          {ok && next ? (
            <PrimaryButton label="Continue booking" onPress={() => { goBack(); openBooking(next); }} />
          ) : (
            <PrimaryButton label="Done" onPress={() => goBack()} />
          )}
        </View>
      </View>
    );
  }

  const slots: [Slot, string, string, string][] = [
    ['doc', 'id-card', 'Photo of your ID', 'National ID card, passport or residence permit. All four corners visible, no glare.'],
    ['selfie', 'scan-face', 'Selfie', 'Just your face, clear and well lit. We compare it with your ID. Companions you book see this photo, never your ID.'],
  ];
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <StatusCover color={colors.bg} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingTop: insets.top + 4, paddingBottom: 40 + insets.bottom }}>
        <Row style={{ paddingTop: 4, paddingHorizontal: 12 }}>
          <CircleButton icon="x" label="Close" size={40} iconSize={22} border={0} bg="transparent" onPress={() => goBack()} />
        </Row>
        <View style={{ paddingHorizontal: 20, gap: 14 }}>
          <H size={34} ls={-0.035} style={{ marginTop: 6 }}>Verify your ID</H>
          <Txt size={17} lh={1.55} color={colors.gray800}>
            To keep everyone safe, every customer verifies their ID once before their first booking. Companions you book see your selfie, never your documents.
          </Txt>
          {status === 'rejected' ? (
            <Box style={{ flexDirection: 'row', gap: 10, padding: 14, borderRadius: 16, backgroundColor: '#FCEBEE', borderWidth: 1, borderColor: colors.hairline }}>
              <Icon name="circle-alert" size={20} color="#D9435F" />
              <View style={{ flex: 1 }}>
                <Txt size={17} weight={700}>Your last check wasn’t approved</Txt>
                <Txt size={13} lh={1.45} color={colors.gray800} style={{ marginTop: 2 }}>{user.idNote ?? 'The photos weren’t clear enough to verify you.'}</Txt>
                <Txt size={13} lh={1.45} color={colors.gray800} style={{ marginTop: 4 }}>Please try again with new photos.</Txt>
              </View>
            </Box>
          ) : null}
          {slots.map(([slot, icon, title, sub]) => {
            const done = !!photos[slot];
            return (
              <Box key={slot} shadow={4} style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 14, padding: 16, borderRadius: 16, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.hairline }}>
                <IconTile icon={icon} iconSize={19} />
                {/* The button sits under the text: beside it, a long German label left the text a sliver on small phones. */}
                <View style={{ flex: 1, minWidth: 0, alignItems: 'flex-start' }}>
                  <Txt size={17} weight={600}>{title}</Txt>
                  <Txt size={13} lh={1.4} color={colors.gray600} style={{ marginTop: 2, marginBottom: 10 }}>{sub}</Txt>
                {done ? (
                  <Pressable accessibilityRole="button" accessibilityLabel={t('Replace photo')} onPress={() => choose(slot)} style={{ height: 26, paddingHorizontal: 10, borderRadius: 999, backgroundColor: colors.greenSoft, justifyContent: 'center' }}>
                    <Txt size={13} weight={600} color={colors.greenDeep}>Uploaded</Txt>
                  </Pressable>
                ) : (
                  <Pressable accessibilityRole="button" disabled={!!uploading} onPress={() => choose(slot)} style={{ height: 36, paddingHorizontal: 14, borderRadius: 16, backgroundColor: colors.ink, justifyContent: 'center', opacity: uploading === slot ? 0.5 : 1 }}>
                    <Txt size={13} weight={600} color={colors.white}>{uploading === slot ? 'Uploading…' : 'Add photo'}</Txt>
                  </Pressable>
                )}
                </View>
              </Box>
            );
          })}
          <Row style={{ gap: 10, alignItems: 'flex-start', marginTop: 2 }}>
            <Icon name="lock" size={16} color={colors.gray600} />
            <Txt size={13} lh={1.5} color={colors.gray600} style={{ flex: 1 }}>
              Only our review team sees your ID, and it’s deleted as soon as the check is done. Your selfie stays as your verified photo.
            </Txt>
          </Row>
          <PrimaryButton label={busy ? 'Sending…' : 'Submit for review'} dim={!photos.doc || !photos.selfie || busy} onPress={() => void submit()} style={{ marginTop: 8 }} />
          <View style={{ alignItems: 'center' }}><TextButton label="Not now" size={17} onPress={() => goBack()} style={{ paddingVertical: 12 }} /></View>
        </View>
      </ScrollView>
    </View>
  );
}
