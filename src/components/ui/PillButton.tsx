import React from 'react';
import { Pressable, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Theme, useStyles, useTheme } from '../../theme/ThemeProvider';
import { spacing, radii, text } from '../../theme/tokens';

interface PillButtonProps {
  label: string;
  icon: keyof typeof Ionicons.glyphMap;
  onPress: () => void;
  /** What a screen reader says, when the short label needs more context. */
  accessibilityLabel?: string;
  /** Ink is the main action on a card. Outline is the quieter one beside it. */
  variant?: 'ink' | 'outline';
}

/** A pill with an icon and a short label, as tall as a comfortable tap. */
export default function PillButton({ label, icon, onPress, accessibilityLabel, variant = 'ink' }: PillButtonProps) {
  const t = useTheme();
  const styles = useStyles(createStyles);
  const outline = variant === 'outline';
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [styles.button, outline ? styles.outline : styles.ink, pressed && styles.pressed]}
    >
      <Ionicons
        name={icon}
        size={20}
        color={outline ? t.colors.text : t.colors.onInk}
        accessibilityElementsHidden
        importantForAccessibility="no"
      />
      <Text style={[styles.label, outline && styles.outlineLabel]}>{label}</Text>
    </Pressable>
  );
}

const createStyles = (t: Theme) =>
  StyleSheet.create({
    button: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm - 2,
      minHeight: 44,
      paddingHorizontal: spacing.md + 2,
      borderRadius: radii.full,
    },
    ink: {
      alignSelf: 'flex-start',
      backgroundColor: t.colors.ink,
    },
    outline: {
      backgroundColor: t.colors.surface,
      borderWidth: 1,
      borderColor: t.colors.controlBorder,
    },
    pressed: {
      opacity: 0.85,
    },
    label: {
      ...text.chip,
      fontSize: 15,
      color: t.colors.onInk,
    },
    outlineLabel: {
      color: t.colors.text,
    },
  });
