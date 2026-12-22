import React, { useEffect, useState } from "react";
import { View, Text, Pressable, StyleSheet, ActivityIndicator } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { isToday } from "../lib/time";
import { announceOnIos, useStillThereReport } from "../lib/useStillThereReport";
import { useFoundStore } from "../store/useFoundStore";
import { Theme, useStyles, useTheme } from "../theme/ThemeProvider";
import { spacing, radii, text } from "../theme/tokens";

interface FoundHelperProps {
  entryId: string;
  found: boolean;
}

const TOLD_THANKS = "Thanks. That helps the next guest.";

/**
 * The line under the Found button. Once a find is marked, it offers to tell
 * other guests it is still there: the same "seen" report the "Still there?"
 * card sends, one tap away from the tap guests already make.
 *
 * It only ever offers. Marking a find found stays on the phone, and a report
 * leaves it only when the guest taps to send one.
 *
 * The offer is for the day the find was marked. The report says "saw it
 * today" and sets the "Last seen" line other guests read, so a find marked
 * on an earlier trip is not asked about here. The card further down still
 * takes a report from a guest who is standing in front of it again.
 */
export default function FoundHelper({ entryId, found }: FoundHelperProps) {
  const t = useTheme();
  const styles = useStyles(createStyles);
  const report = useStillThereReport(entryId);
  const foundAt = useFoundStore((s) => s.found[entryId]);
  // True once a report sent from this line has gone through, so the thanks
  // can stay up in place of the offer.
  const [told, setTold] = useState(false);

  // Unmarking starts the line over. The report itself stays sent.
  useEffect(() => {
    if (!found) setTold(false);
  }, [found]);

  // Nothing to offer where a report cannot be sent, on a find this device
  // has already answered for, or on one marked before today. Changing an
  // answer belongs to the card.
  const offer = found && isToday(foundAt) && report.available && !report.mine;
  const thanked = told && report.mine?.status === "seen";
  const busy = !!report.sending;

  const tellOthers = async () => {
    const outcome = await report.send("seen");
    if (!outcome?.ok) return;
    setTold(true);
    // The line below is a live region, which Android and web read on their
    // own. iOS has no live regions, so it gets an announcement instead.
    announceOnIos(TOLD_THANKS);
  };

  return (
    <View style={styles.wrap}>
      <Text style={styles.helper} accessibilityLiveRegion="polite">
        {!found
          ? "Spotted it? Mark it to add it to your progress."
          : thanked
            ? TOLD_THANKS
            : "Nice catch. This counts toward your progress."}
      </Text>
      {offer && (
        <Pressable
          onPress={tellOthers}
          disabled={busy}
          accessibilityRole="button"
          accessibilityLabel="Tell other guests it's still there"
          accessibilityHint="Sends a report that you saw it today."
          accessibilityState={{ busy }}
          style={({ pressed }) => [styles.tell, pressed && styles.pressed]}
        >
          {busy ? (
            <ActivityIndicator color={t.colors.text} />
          ) : (
            <Ionicons name="megaphone-outline" size={18} color={t.colors.text} />
          )}
          <Text style={styles.tellText}>Tell other guests it's still there</Text>
        </Pressable>
      )}
      {offer && report.error && (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {report.error}
        </Text>
      )}
    </View>
  );
}

const createStyles = (t: Theme) =>
  StyleSheet.create({
    // Tucked up under the Found button, which it belongs to.
    wrap: {
      alignItems: "center",
      gap: spacing.sm,
      marginTop: -spacing.sm,
    },
    helper: {
      ...text.bodySmall,
      color: t.colors.textSecondary,
      textAlign: "center",
    },
    // A quiet outline, the same shape as "Couldn't find it" on the card, so
    // it reads as a follow-up and the Found button stays the main action.
    // It sizes to its label and lets the label wrap at large text sizes.
    tell: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.sm - 2,
      minHeight: 44,
      maxWidth: "100%",
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radii.full,
      backgroundColor: t.colors.surface,
      borderWidth: 1,
      borderColor: t.colors.controlBorder,
    },
    tellText: {
      ...text.chip,
      fontSize: 15,
      lineHeight: 20,
      flexShrink: 1,
      color: t.colors.text,
    },
    pressed: {
      opacity: 0.85,
    },
    error: {
      ...text.bodySmall,
      color: t.colors.error,
      textAlign: "center",
    },
  });
