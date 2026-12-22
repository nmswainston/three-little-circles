import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { View, Text, Pressable, Animated, StyleSheet, Platform, AccessibilityInfo } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Achievement, useAchievementsStore, getAchievement } from '../store/useAchievementsStore';
import { Theme, useStyles, useTheme } from '../theme/ThemeProvider';
import { spacing, radii, text, shadows } from '../theme/tokens';
import Badge from './ui/Badge';
import Confetti from './ui/Confetti';
import { useReducedMotion } from '../lib/useReducedMotion';

const HIDDEN_Y = -180;
const SHOW_MS = 4200;

export interface ToastCopy {
  /** The small line above the title. A count needs no introduction, so several badges go without. */
  eyebrow?: string;
  title: string;
  body: string;
  /** What a screen reader hears when the toast comes up. */
  spoken: string;
}

/**
 * Pure: the words on the toast. One badge reads as it always has. Several
 * that landed together share a toast: a count, then the first two names and
 * how many more, so the card stays the same size however many there are.
 */
export function toastCopy(badges: Achievement[]): ToastCopy | undefined {
  if (badges.length === 0) return undefined;
  if (badges.length === 1) {
    const [badge] = badges;
    return {
      eyebrow: 'Badge unlocked',
      title: badge.title,
      body: badge.description,
      spoken: `Badge unlocked: ${badge.title}`,
    };
  }
  const [first, second] = badges;
  const title = `${badges.length} badges unlocked`;
  const body =
    badges.length === 2
      ? `${first.title} and ${second.title}`
      : `${first.title}, ${second.title} and ${badges.length - 2} more`;
  return { title, body, spoken: `${title}: ${body}` };
}

/**
 * Slides in from the top when an achievement is earned, with a haptic and a
 * burst of confetti. Badges that land together share one toast, so a lucky
 * find doesn't sit over the header three times running. Tap to dismiss, or it
 * goes on its own. Mounted once at the app root so it works on any screen.
 */
export default function AchievementToast() {
  const t = useTheme();
  const styles = useStyles(createStyles);
  const insets = useSafeAreaInsets();
  const showing = useAchievementsStore((s) => s.showing);
  const dismissPending = useAchievementsStore((s) => s.dismissPending);

  const badges = useMemo(() => showing.map(getAchievement).filter((a): a is Achievement => !!a), [showing]);
  const copy = useMemo(() => toastCopy(badges), [badges]);
  const translateY = useRef(new Animated.Value(HIDDEN_Y)).current;
  const reduceMotion = useReducedMotion();

  const hide = useCallback(() => {
    // With reduced motion the toast appears and goes without sliding.
    if (reduceMotion) {
      dismissPending();
      return;
    }
    Animated.timing(translateY, {
      toValue: HIDDEN_Y,
      duration: 220,
      useNativeDriver: Platform.OS !== 'web',
    }).start(({ finished }) => {
      // A second tap, or the next toast coming up, cuts this slide short.
      // Only a slide that ran to the end takes the toast down, so the toast
      // behind is never dismissed before the guest has seen it.
      if (finished) dismissPending();
    });
  }, [translateY, dismissPending, reduceMotion]);

  // Runs once per toast: the store hands over a new list each time one goes
  // up and leaves it alone while it is up, even as more badges are earned.
  useEffect(() => {
    if (showing.length === 0) return;
    if (Platform.OS !== 'web') {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    }
    if (copy) AccessibilityInfo.announceForAccessibility(copy.spoken);
    if (reduceMotion) {
      translateY.setValue(0);
    } else {
      translateY.setValue(HIDDEN_Y);
      Animated.spring(translateY, {
        toValue: 0,
        friction: 7,
        tension: 60,
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    }
    const timer = setTimeout(hide, SHOW_MS);
    return () => clearTimeout(timer);
  }, [showing, copy, translateY, hide, reduceMotion]);

  if (!copy) return null;

  const confettiColors = [
    t.colors.primary,
    t.parks.studios.accent,
    t.parks.kingdom.accent,
    t.parks.springs.accent,
    t.colors.success,
  ];

  return (
    <Animated.View
      style={[styles.wrap, { top: insets.top + spacing.sm, transform: [{ translateY }] }]}
      accessibilityLiveRegion="polite"
    >
      <Confetti key={showing[0]} colors={confettiColors} />
      <Pressable onPress={hide} style={styles.card} accessibilityRole="button" accessibilityLabel={`${copy.spoken}. Tap to dismiss.`}>
        <Badge achievement={badges[0]} earned size={44} />
        <View style={styles.textColumn}>
          {copy.eyebrow && <Text style={styles.eyebrow}>{copy.eyebrow}</Text>}
          <Text style={styles.title} numberOfLines={1}>
            {copy.title}
          </Text>
          <Text style={styles.description} numberOfLines={2}>
            {copy.body}
          </Text>
        </View>
      </Pressable>
    </Animated.View>
  );
}

const createStyles = (t: Theme) =>
  StyleSheet.create({
    wrap: {
      position: 'absolute',
      left: spacing.md,
      right: spacing.md,
      zIndex: 100,
      elevation: 100,
    },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md - 2,
      backgroundColor: t.colors.surface,
      borderRadius: radii.lg,
      borderWidth: 1,
      borderColor: t.colors.border,
      paddingVertical: spacing.md - 4,
      paddingHorizontal: spacing.md,
      ...shadows.lg,
    },
    textColumn: {
      flex: 1,
      gap: 1,
    },
    eyebrow: {
      ...text.labelCaps,
      color: t.colors.textMuted,
    },
    title: {
      ...text.cardTitle,
      color: t.colors.text,
    },
    description: {
      ...text.bodySmall,
      lineHeight: 18,
      color: t.colors.textSecondary,
    },
  });
