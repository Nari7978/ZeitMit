import { useCallback, useState, type ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, shadows } from '../../theme';
import { AM, hours, type ActId } from '../../data';
import { toCompanionMode, toCustomerMode } from '../../nav';
import { Enter, H, Row, tint, Toggle, Txt } from '../../ui/primitives';
import { StatusCover, usePullRefresh } from '../../ui/common';
import { Icon } from '../../ui/Icon';
import { t } from '../../i18n';
import { photoUri } from '../../lib/photos';
import { BellButton } from '../../ui/HeaderButtons';
import { useNavBottom } from '../../ui/chrome';
import { Ambient, type AmbientKind } from '../../ui/playful';

/**
 * The page shared by every companion-mode tab: a cream page with soft light, the mode pill and the bell on top, the
 * title in big letters, then the content. `footer`: a bar that stays on screen just above the tab bar while it's given
 * (e.g. unsaved changes). `tools`: extra round buttons next to the bell (Profile: settings and help). `action`: a button
 * beside the title (Calendar: add free time).
 */
export function CompShell({ title, children, pad = true, footer, tools, action, ambient = 'mint' }: { title: string; children: ReactNode; pad?: boolean; footer?: ReactNode; tools?: ReactNode; action?: ReactNode; ambient?: AmbientKind }) {
  const insets = useSafeAreaInsets();
  const nav = useNavBottom();
  const bottom = nav + 90 + (footer ? 76 : 0);
  const focused = useIsFocused();
  const refresh = usePullRefresh();
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.bg }}>
      <Ambient kind={ambient} />
      {focused ? <StatusBar style="dark" /> : null}
      <StatusCover color={colors.bg} />
      <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" refreshControl={refresh} contentContainerStyle={{ paddingBottom: bottom }}>
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 24, gap: 16 }}>
          <Row style={{ justifyContent: 'space-between', gap: 8 }}>
            <ModePill compact={!!tools} />
            <Row style={{ gap: 8 }}>
              {tools}
              <BellButton />
            </Row>
          </Row>
          {action ? (
            // On a narrow phone (or a longer language) the button moves under the title.
            <Row style={{ justifyContent: 'space-between', flexWrap: 'wrap', columnGap: 8, rowGap: 8 }}>
              <H size={34} ls={-0.03}>{title}</H>
              {action}
            </Row>
          ) : <H size={34} ls={-0.03}>{title}</H>}
        </View>
        <Enter style={pad ? { padding: 24, paddingTop: 16, gap: 16 } : { paddingTop: 16, paddingBottom: 8 }}>{children}</Enter>
      </ScrollView>
      {footer ? <View style={{ position: 'absolute', left: 16, right: 16, bottom: nav + 76 }}>{footer}</View> : null}
    </KeyboardAvoidingView>
  );
}

/** Which mode you're in, as a button that says so: tapping it switches to customer mode. `compact`: less room (more buttons beside it). */
function ModePill({ compact }: { compact?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('Companion mode. Switch to customer mode')}
      hitSlop={4}
      onPress={toCustomerMode}
      style={({ pressed }) => [{ height: 48, paddingHorizontal: compact ? 12 : 16, borderRadius: 999, backgroundColor: colors.white, flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1, opacity: pressed ? 0.8 : 1 }, shadows.soft]}
    >
      <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: colors.greenDot }} />
      <Txt size={13} weight={700} numberOfLines={1} style={{ flexShrink: 1 }}>Companion mode</Txt>
      {compact ? null : <Icon name="repeat" size={16} />}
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
export function Initial({ who, hue, size = 48, radius = 999, fontSize = 17, url }: { who: string; hue: number; size?: number; radius?: number; fontSize?: number; url?: string | null }) {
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
