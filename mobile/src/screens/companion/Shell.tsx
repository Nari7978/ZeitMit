import { useCallback, useState, type ReactNode } from 'react';
import { Image, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { router, useFocusEffect, useIsFocused } from 'expo-router';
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
export function CompShell({ title, children, pad = true, footer }: { title: string; children: ReactNode; pad?: boolean; footer?: ReactNode }) {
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
        <View style={{ paddingTop: insets.top + 8, paddingHorizontal: 20, paddingBottom: 26, backgroundColor: colors.ink, borderBottomLeftRadius: 28, borderBottomRightRadius: 28, gap: 14 }}>
          <Row style={{ justifyContent: 'space-between' }}>
            <Row style={{ gap: 8, height: 30, paddingHorizontal: 12, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.1)', flexShrink: 1, marginRight: 8 }}>
              <View style={{ width: 7, height: 7, borderRadius: 999, backgroundColor: colors.sun }} />
              <Txt size={12} weight={600} color={colors.white} numberOfLines={1} style={{ flexShrink: 1 }}>Companion mode</Txt>
            </Row>
            <Row style={{ gap: 10 }}>
              {/* Settings without switching to customer mode */}
              <Pressable accessibilityRole="button" accessibilityLabel={t('Settings')} hitSlop={8} onPress={() => router.push('/settings')}
                style={{ width: 34, height: 34, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.1)', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="settings" size={18} color={colors.white} />
              </Pressable>
              {/* Help & support without switching to customer mode */}
              <Pressable accessibilityRole="button" accessibilityLabel={t('Help & support')} hitSlop={8} onPress={() => router.push('/support')}
                style={{ width: 34, height: 34, borderRadius: 999, backgroundColor: 'rgba(255,255,255,.1)', alignItems: 'center', justifyContent: 'center' }}>
                <Icon name="life-buoy" size={18} color={colors.white} />
              </Pressable>
              <ModeSwitch on dark />
            </Row>
          </Row>
          <Row style={{ justifyContent: 'space-between', gap: 12 }}>
            <H size={30} ls={-0.035} color={colors.white} style={{ flexShrink: 1 }}>{title}</H>
            <BellButton dark />
          </Row>
        </View>
        <Enter style={pad ? { padding: 20, gap: 14 } : { paddingVertical: 12 }}>{children}</Enter>
      </ScrollView>
      {footer ? <View style={{ position: 'absolute', left: 14, right: 14, bottom: nav + 76 }}>{footer}</View> : null}
    </KeyboardAvoidingView>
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
