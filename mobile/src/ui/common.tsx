import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Keyboard, Platform, Pressable, RefreshControl, View, type StyleProp, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack } from '../nav';
import { colors, shadows, type Weight } from '../theme';
import { useStore } from '../store';
import { Icon } from './Icon';
import { H, HeartGlyph, PressBox, Txt, Row } from './primitives';
import { Blob } from './playful';
import { t } from '../i18n';

/** Instead of a screen that needs your profile while it couldn't be loaded (e.g. the app started without internet). */
export function NotLoaded() {
  const [busy, setBusy] = useState(false);
  const retry = async () => {
    setBusy(true);
    await useStore.getState().refresh().catch(() => {});
    setBusy(false);
  };
  return (
    <View style={{ alignItems: 'center', gap: 8, paddingVertical: 32, paddingHorizontal: 16 }}>
      <Icon name="wifi-off" size={32} color={colors.gray600} />
      <Txt size={17} weight={700} align="center">Couldn’t load your details</Txt>
      <Txt size={13} color={colors.gray600} align="center">Check your connection and try again.</Txt>
      <SecondaryButton label={busy ? 'Loading…' : 'Try again'} icon="rotate-ccw" style={{ marginTop: 8, alignSelf: 'stretch' }} onPress={() => void retry()} />
    </View>
  );
}

/**
 * A whole screen for something that isn't there (any more): a removed companion, a booking that can't be changed,
 * an old link. Says what happened and always has a way back. `onRetry` adds "Try again" for connection problems.
 */
export function Unavailable({ title, body, bg = colors.bg, onRetry }: { title: string; body?: string; bg?: string; onRetry?: () => void }) {
  const insets = useSafeAreaInsets();
  const back = goBack;
  return (
    <View style={{ flex: 1, backgroundColor: bg, paddingTop: insets.top + 8, paddingHorizontal: 16 }}>
      <StatusCover color={bg} />
      <CircleButton icon="chevron-left" label="Back" onPress={back} />
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 8, paddingBottom: 72 + insets.bottom }}>
        <View style={[{ width: 96, height: 96, marginBottom: 16, borderRadius: 32, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center' }, shadows.card]}>
          <Icon name={onRetry ? 'wifi-off' : 'search-x'} size={32} />
        </View>
        <H size={22} ls={-0.02} align="center">{title}</H>
        {body ? <Txt size={17} color={colors.gray600} align="center">{body}</Txt> : null}
        {onRetry ? <PrimaryButton label="Try again" icon="rotate-ccw" style={{ marginTop: 16, alignSelf: 'stretch' }} onPress={onRetry} /> : null}
        <SecondaryButton label="Back" style={{ marginTop: onRetry ? 8 : 16, alignSelf: 'stretch' }} onPress={back} />
      </View>
    </View>
  );
}

/** Fixed strip behind the status bar so scrolled content doesn't show through it. */
export function StatusCover({ color }: { color: string }) {
  const insets = useSafeAreaInsets();
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height: insets.top, backgroundColor: color, zIndex: 20 }} />;
}

/** Top padding used by the design (54px = 50px status bar + 4). */
/**
 * Drag down to refresh: pass the result as a ScrollView's `refreshControl`. Reloads everything from the API
 * (companion side and check-in included), plus `extra` for screen-specific data.
 */
export function usePullRefresh(extra?: () => Promise<unknown> | void, tint: string = colors.ink) {
  const [refreshing, setRefreshing] = useState(false);
  const extraRef = useRef(extra);
  extraRef.current = extra;
  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.allSettled([useStore.getState().refresh(), extraRef.current?.()]);
    } finally {
      setRefreshing(false);
    }
  }, []);
  return <RefreshControl refreshing={refreshing} onRefresh={() => void onRefresh()} tintColor={tint} colors={[colors.ink]} progressBackgroundColor={colors.white} />;
}

export function useTopPad(extra = 4) {
  return useSafeAreaInsets().top + extra;
}

type BtnProps = {
  label?: string;
  children?: ReactNode;
  onPress?: () => void;
  icon?: string;
  iconSize?: number;
  height?: number;
  radius?: number;
  size?: number;
  weight?: Weight;
  style?: StyleProp<ViewStyle>;
  disabled?: boolean;
  dim?: boolean;
  accessibilityLabel?: string;
};

/**
 * The main action: an ink pill (56 tall, or 48 inline) with a soft shadow. One per screen. Not available yet (`dim`):
 * a pale gray pill without the shadow, the same on every background.
 */
export function PrimaryButton({ label, children, onPress, icon, iconSize = 20, height = 56, radius = 999, size = 17, weight = 700, style, dim, shadowColor: _tint, bg = colors.ink, fg = colors.white, accessibilityLabel }: BtnProps & { shadowColor?: string; bg?: string; fg?: string }) {
  const color = dim ? 'rgba(17,17,17,.38)' : fg;
  return (
    <PressBox
      onPress={dim ? undefined : onPress}
      accessibilityLabel={accessibilityLabel ?? label}
      // Disabled for screen readers on phones and the web (accessibilityState no longer reaches the web), and no press
      // animation.
      disabled={!!dim}
      fx="scale"
      style={[{ height, borderRadius: radius, backgroundColor: dim ? 'rgba(17,17,17,.08)' : bg, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 24 }, !dim && bg === colors.ink && shadows.button, style]}
    >
      {icon ? <Icon name={icon} size={iconSize} color={color} /> : null}
      {/* A button squeezed by its neighbours (German on small phones) wraps its label instead of crushing them. */}
      {label ? <Txt size={size} weight={weight} color={color} align="center" style={{ flexShrink: 1 }}>{label}</Txt> : children}
    </PressBox>
  );
}

/** White pill with a thin outline: the second choice next to a main button. */
export function SecondaryButton({ label, children, onPress, icon, iconSize = 20, height = 48, radius = 999, size = 17, weight = 700, style, shadow = 0, border = 2, accessibilityLabel }: BtnProps & { shadow?: number; border?: number }) {
  return (
    <PressBox
      onPress={onPress}
      accessibilityLabel={accessibilityLabel ?? label}
      shadow={shadow}
      fx="scale"
      style={[{ height, borderRadius: radius, backgroundColor: colors.white, borderWidth: border ? 2 : 0, borderColor: colors.line, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 24 }, style]}
    >
      {icon ? <Icon name={icon} size={iconSize} /> : null}
      {label ? <Txt size={size} weight={weight} align="center" style={{ flexShrink: 1 }}>{label}</Txt> : children}
    </PressBox>
  );
}

/** Borderless text button (48 px to tap). */
export function TextButton({ label, onPress, size = 17, weight = 700, color = colors.ink, style, underline, icon }: { label: string; onPress: () => void; size?: number; weight?: Weight; color?: string; style?: StyleProp<ViewStyle>; underline?: boolean; icon?: string }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8} style={({ pressed }) => [{ minHeight: 32, justifyContent: 'center', opacity: pressed ? 0.6 : 1 }, icon ? { flexDirection: 'row', alignItems: 'center', gap: 4 } : null, style]}>
      {icon ? <Icon name={icon} size={size <= 13 ? 16 : 20} color={color} /> : null}
      <Txt size={size} weight={weight} color={color} style={underline ? { textDecorationLine: 'underline' } : null}>{label}</Txt>
    </Pressable>
  );
}

/** Round icon button (back / close / share): a 48 px white circle with a soft shadow. */
export function CircleButton({ icon, onPress, label, size = 48, iconSize = 24, bg = colors.white, border = 0, borderColor = colors.line, color = colors.ink, style }: { icon: string; onPress: () => void; label: string; size?: number; iconSize?: number; bg?: string; border?: number; borderColor?: string; color?: string; style?: StyleProp<ViewStyle> }) {
  // The old ink outlines became the soft shadow; a coloured outline (e.g. on a photo) stays.
  const bw = borderColor === colors.ink ? 0 : border;
  const raised = bg !== 'transparent' && !bg.startsWith('rgba(255,255,255,0') && bg !== colors.ink;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t(label)}
      onPress={onPress}
      hitSlop={Math.max(4, Math.ceil((48 - size) / 2))}
      style={({ pressed }) => [{ width: size, height: size, borderRadius: size / 2, borderWidth: bw, borderColor, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.75 : 1 }, raised && shadows.soft, style]}
    >
      <Icon name={icon} size={iconSize} color={color} />
    </Pressable>
  );
}

/** Heart save button with the springy bump from the prototype. */
export function SaveButton({ id, size, iconSize, variant, scrolled, style }: { id: string; size: number; iconSize: number; variant: 'photo' | 'light' | 'profile'; scrolled?: boolean; style?: StyleProp<ViewStyle> }) {
  const saved = useStore((s) => s.saved.includes(id));
  const bump = useStore((s) => s.bump === id);
  const toggleSave = useStore((s) => s.toggleSave);
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.spring(scale, { toValue: bump ? 1.28 : 1, useNativeDriver: true, speed: 40, bounciness: 14 }).start();
  }, [bump, scale]);

  // A white circle with a pink heart, filled once saved.
  const bg: string = variant === 'light' ? colors.white : variant === 'profile' && !scrolled ? 'rgba(255,255,255,.92)' : colors.white;
  const stroke: string = colors.pink;
  const border = 0;
  const borderColor: string = 'transparent';
  const sw = 2;
  return (
    <Animated.View style={[{ transform: [{ scale }] }, style]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(saved ? 'Unsave' : 'Save')}
        accessibilityState={{ selected: saved }}
        onPress={() => toggleSave(id)}
        hitSlop={6}
        style={[{ width: size, height: size, borderRadius: size / 2, backgroundColor: bg, borderWidth: border, borderColor, alignItems: 'center', justifyContent: 'center' }, shadows.soft]}
      >
        <HeartGlyph size={iconSize} fill={saved ? colors.pink : 'none'} stroke={stroke} strokeWidth={sw} />
      </Pressable>
    </Animated.View>
  );
}

/** Section heading row: "Featured this week ........ See all". */
export function SectionHead({ title, onSeeAll, style, dot }: { title: string; onSeeAll?: () => void; style?: StyleProp<ViewStyle>; dot?: boolean }) {
  return (
    <Row style={[{ justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 24 }, style]}>
      <Row style={{ gap: 8 }}>
        {dot ? (
          <View style={{ width: 16, height: 16, borderRadius: 999, backgroundColor: 'rgba(31,191,134,.2)', alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: colors.greenDot }} />
          </View>
        ) : null}
        <Txt kind="display" weight={700} size={22} ls={-0.02} numberOfLines={1}>{title}</Txt>
      </Row>
      {onSeeAll ? <TextButton label="See all" size={13} color={colors.gray600} onPress={onSeeAll} style={{ minHeight: 48 }} /> : null}
    </Row>
  );
}

/** Tilted sticker icon used for empty states. */
export function EmptyState({ icon, title, body, tilt, action }: { icon: string; title: string; body: string; tilt: number; action?: ReactNode }) {
  return (
    <View style={{ alignItems: 'center', paddingVertical: 40, paddingHorizontal: 32, gap: 8 }}>
      <View style={{ width: 120, height: 104, marginBottom: 8, alignItems: 'center', justifyContent: 'center' }}>
        <Blob size={112} color={colors.blush} rotate={tilt * 12} style={{ position: 'absolute', left: 4, top: -4 }} />
        <View style={[{ width: 72, height: 72, borderRadius: 24, backgroundColor: colors.white, alignItems: 'center', justifyContent: 'center', transform: [{ rotate: tilt + 'deg' }] }, shadows.card]}>
          <Icon name={icon} size={32} />
        </View>
      </View>
      <Txt kind="display" weight={700} size={22} align="center">{title}</Txt>
      <Txt size={17} color={colors.gray600} align="center">{body}</Txt>
      {action}
    </View>
  );
}

/** "Sample" / status pills. */
export function Pill({ label, bg, fg, dot, height = 24, size = 13, style, icon }: { label: string; bg: string; fg: string; dot?: string; height?: number; size?: number; style?: StyleProp<ViewStyle>; icon?: string }) {
  return (
    <Row style={[{ height, paddingHorizontal: 10, borderRadius: 999, backgroundColor: bg, gap: 6 }, style]}>
      {dot ? <View style={{ width: 6, height: 6, borderRadius: 999, backgroundColor: dot }} /> : null}
      {icon ? <Icon name={icon} size={16} color={fg} /> : null}
      <Txt size={size} weight={700} color={fg} numberOfLines={1} maxFontSizeMultiplier={1.3}>{label}</Txt>
    </Row>
  );
}

/** Square icon tile (e.g. 40×40 pink rounded square with an icon). */
export function IconTile({ icon, size = 48, radius = 16, bg = colors.blush, color = colors.ink, iconSize = 20, border, style }: { icon: string; size?: number; radius?: number; bg?: string; color?: string; iconSize?: number; border?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ width: size, height: size, borderRadius: radius, backgroundColor: bg, alignItems: 'center', justifyContent: 'center', borderWidth: border ? 1 : 0, borderColor: colors.hairline }, style]}>
      <Icon name={icon} size={iconSize} color={color} />
    </View>
  );
}

/**
 * Where the on-screen keyboard's top edge is (window coordinates) while it's open, else null. Android draws edge to
 * edge, so the window doesn't shrink for the keyboard: screens lift their content with a KeyboardAvoidingView
 * (behavior "padding" on both platforms), and bottom bars drop their safe-area padding while the keyboard is up.
 */
export function useKeyboardTop() {
  const [top, setTop] = useState<number | null>(() => (Keyboard.isVisible?.() ? Keyboard.metrics?.()?.screenY ?? null : null));
  useEffect(() => {
    const ios = Platform.OS === 'ios';
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', (e) => setTop(e.endCoordinates.screenY));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setTop(null));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return top;
}

/** True while the on-screen keyboard is open. */
export const useKeyboardShown = () => useKeyboardTop() !== null;
