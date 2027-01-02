// Playful pieces of the design: ambient light behind screens, soft blobs and sparkles, tilted stickers, the headline
// word that keeps changing, and a slowly sliding row of companion faces. Loops pause while the screen isn't visible or
// motion is reduced.
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from 'react-native-svg';
import { colors, shadows } from '../theme';
import { type Companion } from '../data';
import { motionOff, Photo, Txt } from './primitives';
import { useAppWidth } from './layout';

// ---------- Ambient light ----------

type Glow = { color: string; x: number; y: number; r: number; opacity: number };

/** Where the soft light sits on each kind of screen: x as a share of the width, y and r in points. */
const GLOWS = {
  sun: [
    { color: colors.sun, x: 1, y: 40, r: 240, opacity: 0.7 },
    { color: colors.pinkSoft, x: 0, y: 640, r: 220, opacity: 0.35 },
  ],
  mint: [
    { color: colors.mint, x: 1, y: 40, r: 240, opacity: 0.35 },
    { color: colors.pinkSoft, x: 0, y: 640, r: 220, opacity: 0.3 },
  ],
  lilac: [
    { color: colors.lilacDeep, x: 1, y: 30, r: 240, opacity: 0.55 },
    { color: colors.mint, x: 0, y: 620, r: 220, opacity: 0.3 },
  ],
  pink: [
    { color: colors.pinkSoft, x: 1, y: 40, r: 230, opacity: 0.45 },
    { color: colors.sun, x: 0, y: 600, r: 240, opacity: 0.45 },
  ],
  light: [
    { color: colors.white, x: 0.55, y: 280, r: 280, opacity: 0.6 },
    { color: colors.pinkSoft, x: 0, y: 720, r: 240, opacity: 0.4 },
  ],
  sky: [
    { color: colors.skyDeep, x: 1, y: 40, r: 240, opacity: 0.45 },
    { color: colors.sun, x: 0, y: 620, r: 220, opacity: 0.4 },
  ],
} satisfies Record<string, Glow[]>;

export type AmbientKind = keyof typeof GLOWS;

/**
 * Soft coloured light behind a screen (the design's ambient glows). Put it first inside the screen's root view, before
 * the ScrollView, so it stays put while the content scrolls over it.
 */
export function Ambient({ kind = 'sun' }: { kind?: AmbientKind }) {
  const id = 'am' + useId().replace(/[^a-zA-Z0-9]/g, '');
  const width = useAppWidth();
  const glows: Glow[] = GLOWS[kind] ?? GLOWS.sun;
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%">
        <Defs>
          {glows.map((g, i) => (
            <RadialGradient key={i} id={`${id}${i}`} cx="50%" cy="50%" r="50%">
              <Stop offset="0" stopColor={g.color} stopOpacity={g.opacity} />
              <Stop offset="0.55" stopColor={g.color} stopOpacity={g.opacity * 0.45} />
              <Stop offset="1" stopColor={g.color} stopOpacity={0} />
            </RadialGradient>
          ))}
        </Defs>
        {glows.map((g, i) => <Circle key={i} cx={g.x * width} cy={g.y} r={g.r} fill={`url(#${id}${i})`} />)}
      </Svg>
    </View>
  );
}

// ---------- Shapes ----------

const BLOB = 'M47.3,-61.6C60.5,-52.2,69.6,-36.9,73.5,-20.4C77.4,-3.9,76.1,13.8,69.2,28.9C62.3,44,49.8,56.5,35,64.3C20.2,72.1,3.1,75.2,-14.8,73.4C-32.7,71.6,-51.4,64.9,-63.2,51.6C-75,38.3,-79.9,18.4,-78.2,-0.5C-76.5,-19.4,-68.2,-37.3,-55.2,-46.9C-42.2,-56.5,-24.5,-57.8,-7.6,-60.8C9.3,-63.8,34.1,-71,47.3,-61.6Z';

/** A soft organic blob, the backdrop for faces and icons. */
export function Blob({ size, color, rotate = 0, style }: { size: number; color: string; rotate?: number; style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" style={[{ width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox="0 0 200 200">
        <Path transform={`translate(100 100) rotate(${rotate})`} d={BLOB} fill={color} />
      </Svg>
    </View>
  );
}

/** A four-pointed sparkle. */
export function Sparkle({ size = 16, color = colors.sun, style }: { size?: number; color?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View pointerEvents="none" style={[{ width: size, height: size }, style]}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d="M12 0C13 7 17 11 24 12C17 13 13 17 12 24C11 17 7 13 0 12C7 11 11 7 12 0Z" fill={color} />
      </Svg>
    </View>
  );
}

/** A little wavy line for decoration. */
export function Squiggle({ color = colors.violet, width = 40, style }: { color?: string; width?: number; style?: StyleProp<ViewStyle> }) {
  const height = (width * 16) / 64;
  return (
    <View pointerEvents="none" style={[{ width, height }, style]}>
      <Svg width={width} height={height} viewBox="0 0 64 16">
        <Path d="M2 8 C10 0 18 16 26 8 S42 0 50 8 S62 14 62 8" stroke={color} strokeWidth={3} strokeLinecap="round" fill="none" />
      </Svg>
    </View>
  );
}

// ---------- Stickers ----------

/**
 * A small label that looks stuck on: rounded, soft shadow, usually tilted a few degrees (pass the tilt in `style`).
 * Content-sized: it never stretches, even where the parent leaves room.
 */
export function Sticker({ children, radius = 16, style }: {
  children: ReactNode; shadow?: number; shadowColor?: string; radius?: number; style?: StyleProp<ViewStyle>;
}) {
  return <View style={[{ alignSelf: 'flex-start', borderRadius: radius }, shadows.sticker, style]}>{children}</View>;
}

/** A ready-made sticker: text (and an optional dot or icon-free label) on a colour, tilted. */
export function StickerLabel({ label, bg = colors.mint, fg = colors.ink, tilt = -3, dot, style }: { label: string; bg?: string; fg?: string; tilt?: number; dot?: string; style?: StyleProp<ViewStyle> }) {
  return (
    <View style={[{ alignSelf: 'flex-start', height: 32, paddingHorizontal: 12, borderRadius: 16, backgroundColor: bg, flexDirection: 'row', alignItems: 'center', gap: 4, transform: [{ rotate: `${tilt}deg` }] }, shadows.sticker, style]}>
      {dot ? <View style={{ width: 8, height: 8, borderRadius: 999, backgroundColor: dot }} /> : null}
      <Txt size={13} weight={700} color={fg} numberOfLines={1} maxFontSizeMultiplier={1.3}>{label}</Txt>
    </View>
  );
}

export type SwapWord = { text: string; bg: string; fg: string };

/** The headline's last word: pops in on a coloured sticker, then makes room for the next one. */
export function WordSwap({ words, running, size = 34 }: { words: SwapWord[]; running: boolean; size?: number }) {
  const [i, setI] = useState(0);
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!running || motionOff() || words.length < 2) return;
    const timer = setInterval(() => {
      Animated.timing(v, { toValue: 0, duration: 170, easing: Easing.in(Easing.quad), useNativeDriver: true }).start(() => {
        setI((x) => (x + 1) % words.length);
        Animated.spring(v, { toValue: 1, friction: 5, tension: 140, useNativeDriver: true }).start();
      });
    }, 2300);
    return () => clearInterval(timer);
  }, [running, words.length, v]);
  const w = words[i % words.length];
  const tilt = i % 2 ? '1.5deg' : '-2deg';
  return (
    <Animated.View
      style={{
        alignSelf: 'flex-start', marginTop: 4, opacity: v,
        transform: [{ rotate: tilt }, { translateY: v.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] }) }],
      }}
    >
      <Sticker radius={16} style={{ paddingHorizontal: 12, paddingBottom: 2, backgroundColor: w.bg }}>
        <Txt kind="display" weight={800} size={size} ls={-0.03} color={w.fg} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{w.text}</Txt>
      </Sticker>
    </Animated.View>
  );
}

const FACE = 64;
const GAP = 16;

/**
 * Companion faces drifting by. With only a few companions they sit still (repeating three faces would look empty);
 * tap a face to open the profile.
 */
export function FaceMarquee({ people, running, onOpen }: { people: Companion[]; running: boolean; onOpen: (id: string) => void }) {
  const x = useRef(new Animated.Value(0)).current;
  const screen = useAppWidth();
  // The row stays the same while the tab is hidden; only the animation pauses (rebuilding it on every tab switch is slow).
  const canMove = people.length >= 4 && !motionOff();
  const moving = canMove && running;
  const width = people.length * (FACE + GAP);
  // Enough copies that the row never runs out on the right while it slides by one copy's width.
  const copies = Math.ceil((screen + width) / width);
  useEffect(() => {
    if (!moving) return;
    x.setValue(0);
    const loop = Animated.loop(Animated.timing(x, { toValue: -width, duration: people.length * 2600, easing: Easing.linear, useNativeDriver: true }));
    loop.start();
    return () => loop.stop();
  }, [moving, width, people.length, x]);
  // The extra copies only fill the moving row: screen readers and the keyboard get each face once.
  const faces = useMemo(() => (canMove ? Array.from({ length: copies }, () => people).flat() : people).map((c, k) => (
    <Pressable key={c.id + ':' + k} accessibilityRole="button" accessibilityLabel={c.name} aria-hidden={k >= people.length || undefined} focusable={k < people.length} onPress={() => onOpen(c.id)} style={{ width: FACE, alignItems: 'center', gap: 8 }}>
      <View style={[{ width: FACE, height: FACE, borderRadius: FACE / 2, borderWidth: 3, borderColor: colors.white, overflow: 'hidden', backgroundColor: colors.white, transform: [{ rotate: k % 2 ? '4deg' : '-4deg' }] }, shadows.soft]}>
        <Photo hue={c.hue} url={c.photoUrl} />
      </View>
      <Txt size={13} weight={700} numberOfLines={1}>{c.name}</Txt>
    </Pressable>
  )), [canMove, copies, people, onOpen]);
  return (
    <View style={{ overflow: 'hidden' }}>
      <Animated.View style={{ flexDirection: 'row', gap: GAP, paddingHorizontal: 24, paddingTop: 4, paddingBottom: 8, transform: [{ translateX: x }] }}>
        {faces}
        {!canMove ? (
          <View style={{ width: FACE, alignItems: 'center', gap: 8 }}>
            <View style={{ width: FACE, height: FACE, borderRadius: FACE / 2, borderWidth: 2, borderStyle: 'dashed', borderColor: colors.line, alignItems: 'center', justifyContent: 'center' }}>
              <Txt kind="display" weight={800} size={22}>+</Txt>
            </View>
            <Txt size={13} weight={700} color={colors.gray600} numberOfLines={1}>More soon</Txt>
          </View>
        ) : null}
      </Animated.View>
    </View>
  );
}
