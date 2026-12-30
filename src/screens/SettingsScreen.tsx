import React, { useMemo } from "react";
import StatusBarScrim, { useScrolledPast } from "../components/layout/StatusBarScrim";
import { ScrollView, StyleSheet, View, Text, Pressable, Switch, Linking } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { RootStackParamList } from "../navigation/types";
import { getAllEntries } from "../data/query";
import { shareText } from "../lib/share";
import { backupToText } from "../lib/backup";
import { currentFeedbackContext, feedbackEmail, feedbackMailto } from "../lib/feedback";
import { PRIVACY_POLICY_URL } from "../lib/links";
import { exportBackup } from "../store/backup";
import { confirm, notify } from "../lib/notify";
import { useFoundStore } from "../store/useFoundStore";
import { useSettingsStore, Appearance } from "../store/useSettingsStore";
import { Theme, useStyles, useTheme } from "../theme/ThemeProvider";
import { spacing, radii, text } from "../theme/tokens";
import Sunburst from "../components/ui/Sunburst";
import Section from "../components/layout/Section";
import Chip from "../components/ui/Chip";
import InfoCard from "../components/ui/InfoCard";
import PillButton from "../components/ui/PillButton";
import Disclaimer from "../components/Disclaimer";
import UnlockCard from "../components/UnlockCard";
import { isUnlockEnabled } from "../lib/unlock";
import { formatBuildInfo, readBuildInfo } from "../lib/buildInfo";

const APPEARANCE_OPTIONS: { value: Appearance; label: string }[] = [
  { value: "system", label: "System" },
  { value: "day", label: "Day" },
  { value: "night", label: "Night" },
];

type NavigationProp = NativeStackNavigationProp<RootStackParamList>;

/**
 * Everything a guest sets once and then leaves alone: how the app looks, how
 * hints behave, the unlock, backup, and the small print. It opens from the
 * gear on Profile, so Profile itself can stay about progress. The one thing
 * that can't be undone, Reset found progress, sits last.
 */
export default function SettingsScreen() {
  const t = useTheme();
  const styles = useStyles(createStyles);
  const { scrolled, onScroll } = useScrolledPast();
  const navigation = useNavigation<NavigationProp>();
  const insets = useSafeAreaInsets();

  const found = useFoundStore((s) => s.found);
  const clearAll = useFoundStore((s) => s.clearAll);
  const appearance = useSettingsStore((s) => s.appearance);
  const setAppearance = useSettingsStore((s) => s.setAppearance);
  const hintMode = useSettingsStore((s) => s.hintMode);
  const setHintMode = useSettingsStore((s) => s.setHintMode);
  const setOnboarded = useSettingsStore((s) => s.setOnboarded);

  const buildLine = useMemo(() => formatBuildInfo(readBuildInfo()), []);
  // Counted the way Profile counts it, so Reset shows up exactly when the
  // ring there has something in it.
  const entries = useMemo(() => getAllEntries(), []);
  const foundCount = entries.filter((e) => e.id in found).length;

  const handleExport = async () => {
    let text: string;
    try {
      text = backupToText(exportBackup());
    } catch (error) {
      notify("Still loading", error instanceof Error ? error.message : "Try again in a moment.");
      return;
    }
    const outcome = await shareText(text, "Three Little Circles backup");
    if (outcome === "copied") notify("Copied", "Your backup is on the clipboard. Paste it somewhere you can reach from your other phone.");
    else if (outcome === "unavailable") notify("Couldn't share", "Sharing isn't available here.");
  };

  // A reset is an unmark of every find, and unmarks sync: a few seconds later
  // the account has them, and each other signed-in phone picks them up.
  const handleReset = () => {
    confirm(
      "Reset progress",
      "Clear all your found marks? If you're signed in to Sync, this clears them on your other phones too. This cannot be undone.",
      clearAll,
      "Clear"
    );
  };

  // Only builds with an address get the section. If the mail app will not
  // open (no account set up, or a platform without one), show the address
  // so the notes can still be sent by hand.
  const email = feedbackEmail();
  const handleFeedback = () => {
    if (!email) return;
    Linking.openURL(feedbackMailto(email, currentFeedbackContext())).catch(() =>
      notify("Couldn't open your mail app", `Send your notes to ${email}.`)
    );
  };

  // The policy opens in the phone's browser. If nothing will open it, show
  // the address so it can still be typed in by hand.
  const handlePrivacy = () => {
    Linking.openURL(PRIVACY_POLICY_URL).catch(() =>
      notify("Couldn't open your browser", `The privacy policy is at ${PRIVACY_POLICY_URL}`)
    );
  };

  return (
    <View style={styles.screen}>
      <StatusBarScrim visible={scrolled} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
          <Sunburst center={{ x: 195, y: -200 + insets.top }} />
          <Pressable
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel="Back"
            hitSlop={8}
            style={styles.backButton}
          >
            <Ionicons name="arrow-back" size={24} color={t.colors.text} />
          </Pressable>
          <Text style={styles.title} accessibilityRole="header">
            Settings
          </Text>
        </View>

        <View style={styles.body}>
          <Section title="Appearance">
            <View style={styles.chipRow}>
              {APPEARANCE_OPTIONS.map((option) => (
                <Chip
                  key={option.value}
                  label={option.label}
                  selected={appearance === option.value}
                  onPress={() => setAppearance(option.value)}
                />
              ))}
            </View>
            <Text style={styles.caption}>System follows your device setting.</Text>
          </Section>

          <Section title="Hunting">
            <View style={styles.settingRow}>
              <View style={styles.settingText}>
                <Text style={styles.settingTitle}>Hints one at a time</Text>
                <Text style={styles.caption}>
                  Where-to-look shows the scene, then the tip and the exact spot one tap at a time, and the full note
                  waits for the last hint. Off shows everything at once.
                </Text>
              </View>
              <Switch
                value={hintMode}
                onValueChange={setHintMode}
                trackColor={{ false: t.colors.track, true: t.colors.primary }}
                thumbColor={t.colors.surface}
                accessibilityLabel="Hints one at a time"
              />
            </View>
          </Section>

          {isUnlockEnabled() && (
            <Section title="Purchases">
              <UnlockCard />
            </Section>
          )}

          <Section title="Sync">
            <InfoCard body="Optional. Sign in with an email code to keep your finds and badges on every phone you use.">
              <PillButton
                label="Sync across devices"
                icon="sync-outline"
                onPress={() => navigation.navigate("SyncAccount")}
              />
            </InfoCard>
          </Section>

          <Section title="Backup">
            <InfoCard body="Moving to a new phone? Export makes a message to send yourself. Import reads it back, and shows what's in it before anything changes.">
              <View style={styles.backupRow}>
                <PillButton
                  label="Export"
                  icon="arrow-up-circle-outline"
                  accessibilityLabel="Export a backup"
                  onPress={() => handleExport().catch(() => {})}
                />
                <PillButton
                  label="Import"
                  icon="arrow-down-circle-outline"
                  accessibilityLabel="Import a backup"
                  variant="outline"
                  onPress={() => navigation.navigate("ImportProgress")}
                />
              </View>
            </InfoCard>
          </Section>

          {email && (
            <Section title="Feedback">
              <InfoCard body="Something confusing, wrong, or broken? Tell us. Confusing counts as much as broken.">
                <PillButton label="Send feedback" icon="mail-outline" onPress={handleFeedback} />
              </InfoCard>
            </Section>
          )}

          <Section title="About">
            <InfoCard>
              <Disclaimer />
            </InfoCard>
            <Pressable
              onPress={handlePrivacy}
              accessibilityRole="link"
              accessibilityLabel="Privacy policy"
              accessibilityHint="Opens in your browser"
              hitSlop={8}
              style={styles.textLink}
            >
              <Text style={styles.textLinkText}>Privacy policy</Text>
            </Pressable>
            <Pressable onPress={() => setOnboarded(false)} accessibilityRole="button" hitSlop={8} style={styles.textLink}>
              <Text style={styles.textLinkText}>Show the intro again</Text>
            </Pressable>
            {buildLine ? (
              <Text style={styles.buildLine} selectable accessibilityLabel={`App ${buildLine}`}>
                {buildLine}
              </Text>
            ) : null}
          </Section>

          {foundCount > 0 && (
            <Pressable onPress={handleReset} accessibilityRole="button" style={styles.resetButton}>
              <Text style={styles.resetText}>Reset found progress</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const createStyles = (t: Theme) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: t.colors.background,
    },
    scroll: {
      paddingBottom: spacing.xl,
    },
    header: {
      position: "relative",
      overflow: "hidden",
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.sm,
    },
    backButton: {
      width: 44,
      height: 44,
      marginLeft: -12,
      alignItems: "center",
      justifyContent: "center",
    },
    title: {
      ...text.display,
      color: t.colors.text,
      marginTop: spacing.xs,
    },
    body: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.xs,
      gap: spacing.md,
    },
    chipRow: {
      flexDirection: "row",
      gap: spacing.sm,
    },
    caption: {
      ...text.bodySmall,
      color: t.colors.textMuted,
    },
    settingRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      backgroundColor: t.colors.surface,
      borderRadius: radii.md,
      padding: spacing.md,
    },
    settingText: {
      flex: 1,
      gap: 2,
    },
    settingTitle: {
      ...text.itemTitle,
      color: t.colors.text,
    },
    backupRow: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm + 2,
    },
    textLink: {
      alignSelf: "flex-start",
      minHeight: 44,
      justifyContent: "center",
    },
    textLinkText: {
      ...text.meta,
      color: t.colors.textSecondary,
      textDecorationLine: "underline",
    },
    buildLine: {
      ...text.bodySmall,
      color: t.colors.textMuted,
      textAlign: "center",
      marginTop: spacing.sm,
    },
    resetButton: {
      alignSelf: "flex-start",
      minHeight: 44,
      paddingHorizontal: spacing.md + 4,
      borderRadius: radii.full,
      borderWidth: 2,
      borderColor: t.colors.error,
      alignItems: "center",
      justifyContent: "center",
    },
    resetText: {
      ...text.chip,
      color: t.colors.error,
    },
  });
