import React, { useState } from "react";
import { View, Text, Pressable, StyleSheet, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { ConfirmationSummary, describeFreshness } from "../data/confirmations";
import { ConfirmationStatus } from "../lib/confirm";
import { relativeTime } from "../lib/time";
import { announceOnIos, useStillThereReport } from "../lib/useStillThereReport";
import { MyReport } from "../store/useConfirmationsStore";
import { useFoundStore } from "../store/useFoundStore";
import { Theme, useStyles, useTheme } from "../theme/ThemeProvider";
import { spacing, radii, text } from "../theme/tokens";

interface StillThereCardProps {
  entryId: string;
  /** Bundled freshness for this entry, if any reports have been pulled. */
  summary?: ConfirmationSummary;
}

/** What the card says back once this device has reported. */
function thanksFor(report: MyReport, markedFound: boolean): string {
  const said = report.status === "seen" ? "you saw it" : "you couldn't find it";
  return `You said ${said} ${relativeTime(report.at)}${markedFound ? ", and it's marked as found" : ""}. Thanks.`;
}

/**
 * One tap that keeps the guide honest: "Saw it today" or "Couldn't find it".
 * Shows what other guests have said and, after you report, what you said.
 *
 * The report itself lives in useStillThereReport, shared with the line under
 * the Found button, so a report sent from there shows here at once.
 */
export default function StillThereCard({ entryId, summary }: StillThereCardProps) {
  const t = useTheme();
  const styles = useStyles(createStyles);
  const { mine, sending, error, send: sendReport } = useStillThereReport(entryId);
  const found = useFoundStore((s) => entryId in s.found);
  const [changing, setChanging] = useState(false);
  // True when the last "Saw it today" from this card also marked the find
  // found, so the thanks can say so. It stops saying so if the find is unmarked.
  const [markedFound, setMarkedFound] = useState(false);

  const freshness = describeFreshness(summary);

  const send = async (status: ConfirmationStatus) => {
    const outcome = await sendReport(status);
    // A failed send is shown, and announced on iOS, by the shared hook. The
    // error line below is a live region, which Android and web read on their own.
    if (!outcome?.ok) return;
    setMarkedFound(outcome.markedFound);
    setChanging(false);
    // When the tap also marked the find found, that happened further up the
    // screen. Android and web hear it from the live line under the Found
    // button; iOS has no live regions, so the thanks is announced instead.
    announceOnIos(thanksFor({ status, at: Date.now() }, outcome.markedFound));
  };

  const askAgain = !mine || changing;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          Still there?
        </Text>
        <Text style={[styles.fresh, freshness.warning && styles.freshWarning]}>{freshness.label}</Text>
      </View>
      {freshness.detail && <Text style={styles.detail}>{freshness.detail}</Text>}

      {askAgain ? (
        <>
          <Text style={styles.body}>Tell the next guest if it's still here. No account needed.</Text>
          <View style={styles.actions}>
            <Pressable
              onPress={() => send("seen")}
              disabled={!!sending}
              accessibilityRole="button"
              accessibilityLabel="Saw it today"
              accessibilityState={{ busy: sending === "seen" }}
              style={({ pressed }) => [styles.button, styles.buttonPrimary, pressed && styles.pressed]}
            >
              {sending === "seen" ? (
                <ActivityIndicator color={t.colors.onInk} />
              ) : (
                <Ionicons name="checkmark-circle-outline" size={18} color={t.colors.onInk} />
              )}
              <Text style={styles.buttonPrimaryText}>Saw it today</Text>
            </Pressable>
            <Pressable
              onPress={() => send("missing")}
              disabled={!!sending}
              accessibilityRole="button"
              accessibilityLabel="Couldn't find it"
              accessibilityState={{ busy: sending === "missing" }}
              style={({ pressed }) => [styles.button, styles.buttonSecondary, pressed && styles.pressed]}
            >
              {sending === "missing" ? (
                <ActivityIndicator color={t.colors.text} />
              ) : (
                <Ionicons name="help-circle-outline" size={18} color={t.colors.text} />
              )}
              <Text style={styles.buttonSecondaryText}>Couldn't find it</Text>
            </Pressable>
          </View>
          {error && (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {error}
            </Text>
          )}
        </>
      ) : (
        <View style={styles.thanks}>
          <Ionicons name="checkmark" size={18} color={t.colors.success} accessibilityElementsHidden importantForAccessibility="no" />
          <Text style={styles.thanksText}>
            {thanksFor(mine, markedFound && found)}
          </Text>
          <Pressable onPress={() => setChanging(true)} accessibilityRole="button" accessibilityLabel="Change your report" hitSlop={8}>
            <Text style={styles.link}>Change</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const createStyles = (t: Theme) =>
  StyleSheet.create({
    card: {
      gap: spacing.sm + 2,
      backgroundColor: t.colors.surface,
      borderRadius: radii.md,
      padding: spacing.md,
    },
    header: {
      flexDirection: "row",
      alignItems: "baseline",
      justifyContent: "space-between",
      gap: spacing.sm,
    },
    title: {
      ...text.sectionTitle,
      color: t.colors.text,
    },
    fresh: {
      ...text.meta,
      color: t.colors.textSecondary,
      flexShrink: 1,
      textAlign: "right",
    },
    freshWarning: {
      color: t.colors.warning,
    },
    detail: {
      ...text.bodySmall,
      color: t.colors.textMuted,
      marginTop: -spacing.xs,
    },
    body: {
      ...text.bodySmall,
      color: t.colors.textSecondary,
    },
    actions: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: spacing.sm + 2,
    },
    // Buttons size to their labels and share the row; when both labels will
    // not fit on a narrow phone, the second wraps below at full width.
    button: {
      flexGrow: 1,
      flexBasis: "auto",
      paddingHorizontal: spacing.md,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.sm - 2,
      minHeight: 44,
      borderRadius: radii.full,
    },
    buttonPrimary: {
      backgroundColor: t.colors.ink,
    },
    buttonPrimaryText: {
      ...text.chip,
      fontSize: 15,
      color: t.colors.onInk,
    },
    buttonSecondary: {
      backgroundColor: t.colors.surface,
      borderWidth: 1,
      borderColor: t.colors.controlBorder,
    },
    buttonSecondaryText: {
      ...text.chip,
      fontSize: 15,
      color: t.colors.text,
    },
    pressed: {
      opacity: 0.85,
    },
    error: {
      ...text.bodySmall,
      color: t.colors.error,
    },
    thanks: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
    },
    thanksText: {
      flex: 1,
      ...text.bodySmall,
      color: t.colors.text,
    },
    link: {
      ...text.meta,
      color: t.colors.textSecondary,
      textDecorationLine: "underline",
    },
  });
