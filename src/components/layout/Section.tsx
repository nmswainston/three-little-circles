import React, { ReactNode } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Theme, useStyles } from '../../theme/ThemeProvider';
import { spacing, text } from '../../theme/tokens';

interface SectionProps {
  title: string;
  children: ReactNode;
}

/**
 * A titled block on a long page, such as "By park" on Profile or "Backup" in
 * Settings. The title is a heading, so a screen reader can jump between
 * sections instead of reading the whole page.
 */
export default function Section({ title, children }: SectionProps) {
  const styles = useStyles(createStyles);
  return (
    <View style={styles.section}>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

const createStyles = (t: Theme) =>
  StyleSheet.create({
    section: {
      gap: spacing.sm,
    },
    title: {
      ...text.sectionTitle,
      color: t.colors.text,
    },
  });
