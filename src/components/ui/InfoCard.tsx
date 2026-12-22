import React, { ReactNode } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Theme, useStyles } from '../../theme/ThemeProvider';
import { spacing, radii, text } from '../../theme/tokens';

interface InfoCardProps {
  /** A sentence or two saying what the card is for, above whatever it holds. */
  body?: string;
  children?: ReactNode;
}

/** A quiet surface card: a short explanation, then the buttons that act on it. */
export default function InfoCard({ body, children }: InfoCardProps) {
  const styles = useStyles(createStyles);
  return (
    <View style={styles.card}>
      {body ? <Text style={styles.body}>{body}</Text> : null}
      {children}
    </View>
  );
}

const createStyles = (t: Theme) =>
  StyleSheet.create({
    card: {
      backgroundColor: t.colors.surface,
      borderRadius: radii.md,
      padding: spacing.md,
      gap: spacing.sm + 2,
    },
    body: {
      ...text.bodySmall,
      color: t.colors.textSecondary,
    },
  });
