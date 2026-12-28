import { useCallback, useState, type ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../theme';
import { AM, hours, type ActId } from '../../data';
import { toCompanionMode, toCustomerMode } from '../../nav';
import { Enter, H, Row, tint, Toggle, Txt } from '../../ui/primitives';
import { StatusCover, usePullRefresh } from '../../ui/common';
import { Icon } from '../../ui/Icon';
import { t } from '../../i18n';
import { photoUri } from '../../lib/photos';
import { BellButton } from '../../ui/HeaderButtons';
import { useNavBottom } from '../../ui/chrome';

/** Black header + scroll body shared by every companion-mode tab. */
/** `footer`: a bar that stays on screen just above the tab bar while it's given (e.g. unsaved changes). */
/** `tools`: extra round buttons next to the bell (Profile: settings and help). */
export function CompShell({ title, children, pad = true, footer, tools }: { title: string; children: ReactNode; pad?: boolean; footer?: ReactNode; tools?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const nav = useNavBottom();
  const bottom = nav + 90 + (footer ? 76 : 0);
  const focused = useIsFocused();
  const refresh = usePullRefresh(undefined, colors.white);
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.sun }}>
      {focused ? <StatusBar style="light" /> : null}
      <StatusCover color={colors.ink} />
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" refreshControl={refresh} contentContainerStyle={{ paddingBottom: bottom }}>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 22, backgroundColor: colors.ink, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, gap: 10 }}>
          <Row style={{ justifyContent: 'space-between', gap: 10 }}>
            <ModePill />
            <Row style={{ gap: 8 }}>
              {tools}
              <BellButton dark />
            </Row>
          </Row>
          <H size={30} ls={-0.035} color={colors.white}>{title}</H>
        </View>
        <Enter style={pad ? { padding: 20, gap: 14 } : { paddingVertical: 12 }}>{children}</Enter>
      </ScrollView>
      {footer ? <View style={{ position: 'absolute', left: 14, right: 14, bottom: nav + 76 }}>{footer}</View> : null}
    </KeyboardAvoidingView>
  );
}

/** Which mode you're in, as a button that says so: tapping it switches to customer mode. */
function ModePill() {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('Companion mode. Switch to customer mode')}
      hitSlop={4}
      onPress={toCustomerMode}
      style={({ pressed }) => ({ height: 36, paddingHorizontal: 12, borderRadius: 999, backgroundColor: pressed ? 'rgba(255,255,255,.2)' : 'rgba(255,255,255,.1)', flexDirection: 'row', alignItems: 'center', gap: 7, flexShrink: 1 })}
    >
      <View style={{ width: 7, height: 7, borderRadius: 999, backgroundColor: colors.sun }} />
      <Txt size={13} weight={600} color={colors.white} numberOfLines={1} style={{ flexShrink: 1 }}>Companion mode</Txt>
      <Icon name="repeat" size={14} color={colors.white} />
    </Pressable>
  );
}

/**
 * Switch between customer and companion mode: it flips, then the app changes side (and it shows the right
 * position again when you come back).
 */
export function ModeSwitch({ on, dark }: { on: boolean; dark?: boolean }) {
  const [shown, setShown] = useState(on);
  useFocusEffect(useCallback(() => setShown(on), [on]));
  const flip = () => {
    setShown(!on);
    setTimeout(() => (on ? toCustomerMode() : toCompanionMode()), 220);
  };
  return <Toggle on={shown} onPress={flip} label="Companion mode" dark={dark} />;
}

/** Customer initial in a tinted rounded square. */
export function Initial({ who, hue, size = 48, radius = 16, fontSize = 18, url }: { who: string; hue: number; size?: number; radius?: number; fontSize?: number; url?: string | null }) {
  const t = tint(hue);
  const uri = photoUri(url);
  return (
    <View style={{ width: size, height: size, borderRadius: radius, backgroundColor: t.bg, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}>
      <Txt size={fontSize} weight={700} color={t.fg}>{who[0]}</Txt>
      {uri ? <Image source={{ uri }} resizeMode="cover" style={StyleSheet.absoluteFill} accessibilityIgnoresInvertColors /> : null}
    </View>
  );
}

export const actLine = (act: ActId, dur: number) => AM[act].label + ' · ' + hours(dur);
