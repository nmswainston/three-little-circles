import React, { useCallback, useEffect, useState } from "react";
import { Linking, ScrollView, StyleSheet, View, Text, TextInput, Pressable, KeyboardAvoidingView, ActivityIndicator } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import StatusBarScrim, { useScrolledPast } from "../components/layout/StatusBarScrim";
import Sunburst from "../components/ui/Sunburst";
import { isSupabaseConfigured } from "../lib/supabase";
import {
  Account,
  CODE_LENGTH,
  CodeMode,
  cleanCode,
  confirmCode,
  deleteAccount,
  getAccount,
  looksLikeEmail,
  sendCode,
  signOut,
  syncNow,
} from "../lib/syncAccount";
import { useFoundStore } from "../store/useFoundStore";
import { useAchievementsStore } from "../store/useAchievementsStore";
import { useSyncStatusStore } from "../store/useSyncStatusStore";
import { confirm, notify } from "../lib/notify";
import { syncedAgo } from "../lib/time";
import { PRIVACY_POLICY_URL } from "../lib/links";
import { Theme, useStyles, useTheme } from "../theme/ThemeProvider";
import { spacing, radii, text } from "../theme/tokens";

type Step = { name: "loading" } | { name: "email" } | { name: "code"; email: string; mode: CodeMode } | { name: "in"; account: Account };

/**
 * Optional sync across devices. Sign in with an email code and finds,
 * badges, and the record of "Still there?" reports follow the guest to every
 * phone signed in the same way. The app works the same without it, and the
 * paste backup stays in Settings.
 *
 * The wording here is a promise about what is kept in the account. Keep it in
 * step with SyncData in src/lib/sync.ts and with the delete-account function.
 */
export default function SyncScreen() {
  const navigation = useNavigation();
  const t = useTheme();
  const styles = useStyles(createStyles);
  const { scrolled, onScroll } = useScrolledPast();
  const insets = useSafeAreaInsets();

  const [step, setStep] = useState<Step>({ name: "loading" });
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [syncMessage, setSyncMessage] = useState<string | undefined>();

  const finds = useFoundStore((s) => Object.keys(s.found).length);
  const badges = useAchievementsStore((s) => s.unlocked.length);
  const lastSyncedAt = useSyncStatusStore((s) => s.lastSyncedAt);

  useEffect(() => {
    let cancelled = false;
    getAccount().then((account) => {
      if (!cancelled) setStep(account ? { name: "in", account } : { name: "email" });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const runSync = useCallback(async () => {
    setBusy(true);
    setSyncMessage(undefined);
    const outcome = await syncNow();
    setBusy(false);
    if (!outcome.ok) setSyncMessage(outcome.message);
  }, []);

  const submitEmail = async () => {
    if (busy) return;
    setError(undefined);
    if (!looksLikeEmail(email)) {
      setError("That email address doesn't look right.");
      return;
    }
    setBusy(true);
    const result = await sendCode(email);
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setCode("");
    setStep({ name: "code", email: email.trim(), mode: result.mode });
  };

  const submitCode = async () => {
    if (busy || step.name !== "code") return;
    setError(undefined);
    setBusy(true);
    const result = await confirmCode(step.email, code, step.mode);
    if (!result.ok) {
      setBusy(false);
      setError(result.message);
      return;
    }
    setStep({ name: "in", account: result.account });
    setBusy(false);
    runSync().catch(() => {});
  };

  const resend = async () => {
    if (busy || step.name !== "code") return;
    setError(undefined);
    setBusy(true);
    const result = await sendCode(step.email);
    setBusy(false);
    if (!result.ok) setError(result.message);
    else notify("New code sent", `Check ${step.email}. The newest code is the one that works.`);
  };

  const leave = async () => {
    setBusy(true);
    const result = await signOut();
    setBusy(false);
    if (!result.ok) {
      notify("Couldn't sign out", result.message);
      return;
    }
    setEmail("");
    setStep({ name: "email" });
  };

  const askSignOut = () =>
    confirm(
      "Sign out?",
      "This phone keeps its finds and badges. They stay saved to your account, and signing back in picks them up again.",
      () => void leave(),
      "Sign out"
    );

  const askDelete = () =>
    confirm(
      "Delete your account?",
      'This removes your account, your email address, the synced copy of your finds and badges, and the "Still there?" reports sent under your account. Finds and photos you suggested are not removed; the privacy policy says how to ask for that. This phone and your other phones keep the finds and badges already on them. This can\'t be undone.',
      async () => {
        setBusy(true);
        const result = await deleteAccount();
        setBusy(false);
        if (!result.ok) {
          notify("Couldn't delete", result.message);
          return;
        }
        setEmail("");
        setStep({ name: "email" });
        notify("Account deleted", "Your account and its synced copy are gone. This phone still has its finds and badges.");
      },
      "Delete"
    );

  const header = (title: string, subtitle: string) => (
    <View style={[styles.header, { paddingTop: insets.top + spacing.sm }]}>
      <Sunburst center={{ x: 195, y: -200 + insets.top }} />
      <Pressable onPress={() => navigation.goBack()} accessibilityRole="button" accessibilityLabel="Back" hitSlop={8} style={styles.backButton}>
        <Ionicons name="arrow-back" size={24} color={t.colors.text} />
      </Pressable>
      <Text style={styles.eyebrow}>Sync</Text>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.subtitle}>{subtitle}</Text>
    </View>
  );

  // Shown on the email step and the signed-in step. The delete dialog points
  // the guest to the policy, so it has to be reachable from where that opens.
  const privacyLink = (
    <Text style={styles.link} onPress={() => Linking.openURL(PRIVACY_POLICY_URL).catch(() => {})} accessibilityRole="link">
      Privacy policy
    </Text>
  );

  const errorLine = error ? (
    <Text style={styles.error} accessibilityLiveRegion="polite">
      {error}
    </Text>
  ) : null;

  let content: React.ReactNode;
  if (!isSupabaseConfigured) {
    content = (
      <View style={styles.body}>
        <Text style={styles.note}>Sync isn't set up in this build yet. Your progress is still saved on this phone, and Backup in Settings moves it between phones.</Text>
      </View>
    );
  } else if (step.name === "loading") {
    content = (
      <View style={styles.body}>
        <ActivityIndicator color={t.colors.textSecondary} />
      </View>
    );
  } else if (step.name === "email") {
    content = (
      <View style={styles.body}>
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Email</Text>
          <TextInput
            value={email}
            onChangeText={setEmail}
            placeholder="you@example.com"
            placeholderTextColor={t.colors.textMuted}
            style={styles.input}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="email"
            textContentType="emailAddress"
            returnKeyType="send"
            onSubmitEditing={submitEmail}
            accessibilityLabel="Email address"
          />
          {errorLine}
        </View>
        <Pressable
          onPress={submitEmail}
          disabled={busy}
          accessibilityRole="button"
          style={({ pressed }) => [styles.primaryButton, (pressed || busy) && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>{busy ? "Sending…" : "Send code"}</Text>
        </Pressable>
        <Text style={styles.help}>We email you a {CODE_LENGTH} digit code. No password. The same step signs you in again later or on a new phone.</Text>
        <Text style={styles.help}>
          Sync saves your email address and a copy of your finds, badges, and "Still there?" reports to your account online, including reports this phone has already
          sent. The first sync combines what is on this phone with what is in your account. Signing out later does not undo that. {privacyLink}
        </Text>
      </View>
    );
  } else if (step.name === "code") {
    content = (
      <View style={styles.body}>
        <View style={styles.field}>
          <Text style={styles.fieldLabel}>Code from your email</Text>
          <TextInput
            value={code}
            onChangeText={(v) => {
              setCode(cleanCode(v));
              setError(undefined);
            }}
            placeholder={"0".repeat(CODE_LENGTH)}
            placeholderTextColor={t.colors.textMuted}
            style={[styles.input, styles.codeInput]}
            keyboardType="number-pad"
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={CODE_LENGTH}
            returnKeyType="done"
            onSubmitEditing={submitCode}
            accessibilityLabel={`${CODE_LENGTH} digit code`}
          />
          {errorLine}
        </View>
        <Pressable
          onPress={submitCode}
          disabled={busy || code.length !== CODE_LENGTH}
          accessibilityRole="button"
          style={({ pressed }) => [styles.primaryButton, (pressed || busy || code.length !== CODE_LENGTH) && styles.pressed]}
        >
          <Text style={styles.primaryButtonText}>{busy ? "Checking…" : "Confirm"}</Text>
        </Pressable>
        <View style={styles.linkRow}>
          <Pressable onPress={resend} accessibilityRole="button" hitSlop={8}>
            <Text style={styles.link}>Send a new code</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setError(undefined);
              setStep({ name: "email" });
            }}
            accessibilityRole="button"
            hitSlop={8}
          >
            <Text style={styles.link}>Use a different email</Text>
          </Pressable>
        </View>
      </View>
    );
  } else {
    content = (
      <View style={styles.body}>
        <View style={styles.card}>
          <View style={styles.statusRow}>
            <Ionicons name="checkmark-circle" size={20} color={t.colors.success} accessibilityElementsHidden importantForAccessibility="no" />
            <Text style={styles.statusText}>{busy ? "Syncing…" : syncMessage ? "Not synced" : "In sync"}</Text>
          </View>
          <Text style={styles.email}>{step.account.email}</Text>
          <Text style={styles.meta}>{lastSyncedAt ? `Last synced ${syncedAgo(lastSyncedAt)}` : "Not synced yet"}</Text>
          <Text style={styles.meta}>
            {finds} find{finds === 1 ? "" : "s"} · {badges} badge{badges === 1 ? "" : "s"} on this phone
          </Text>
          {syncMessage && (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {syncMessage}
            </Text>
          )}
        </View>
        <Pressable
          onPress={() => void runSync()}
          disabled={busy}
          accessibilityRole="button"
          style={({ pressed }) => [styles.primaryButton, (pressed || busy) && styles.pressed]}
        >
          <Ionicons name="sync-outline" size={18} color={t.colors.onInk} accessibilityElementsHidden importantForAccessibility="no" />
          <Text style={styles.primaryButtonText}>Sync now</Text>
        </Pressable>
        <Text style={styles.help}>
          Syncing happens by itself when you open the app or come back to it, and a few seconds after you mark a find or send a "Still there?" report. Finds you mark,
          and marks you take off, show up on your other phones. Badges you earn are kept, and so is a record of your reports. {privacyLink}
        </Text>
        <Pressable onPress={askSignOut} disabled={busy} accessibilityRole="button" style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}>
          <Text style={styles.secondaryButtonText}>Sign out</Text>
        </Pressable>
        <Pressable onPress={askDelete} disabled={busy} accessibilityRole="button" style={({ pressed }) => [styles.dangerButton, pressed && styles.pressed]}>
          <Text style={styles.dangerText}>Delete my account and synced data</Text>
        </Pressable>
      </View>
    );
  }

  const signedIn = step.name === "in";
  return (
    <KeyboardAvoidingView style={styles.screen} behavior="padding">
      <StatusBarScrim visible={scrolled} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        scrollEventThrottle={16}
      >
        {header(
          signedIn ? "Sync across devices" : step.name === "code" ? "Check your email" : "Sync across devices",
          signedIn
            ? "Your finds and badges follow you to every phone signed in to this account."
            : step.name === "code"
              ? `We sent a ${CODE_LENGTH} digit code to ${step.email}. It works for ten minutes.`
              : "Keep your finds and badges on every phone you use. Optional: the app works the same without it."
        )}
        {content}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const createStyles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.colors.background },
    scroll: { paddingBottom: spacing.huge },
    header: { position: "relative", overflow: "hidden", paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
    backButton: { width: 44, height: 44, marginLeft: -12, alignItems: "center", justifyContent: "center" },
    eyebrow: { ...text.eyebrow, color: t.colors.textSecondary, marginTop: spacing.sm },
    title: { ...text.display, color: t.colors.text, marginTop: spacing.xs },
    subtitle: { ...text.body, lineHeight: 22, color: t.colors.textSecondary, marginTop: spacing.xs },
    body: { paddingHorizontal: spacing.lg, paddingTop: spacing.md - 4, gap: spacing.md + 2 },
    field: { gap: spacing.sm },
    fieldLabel: { ...text.labelCaps, fontSize: 13, lineHeight: 18, color: t.colors.textSecondary },
    input: {
      ...text.body,
      lineHeight: 20,
      minHeight: 48,
      paddingHorizontal: spacing.md - 2,
      paddingVertical: spacing.sm + 2,
      color: t.colors.text,
      backgroundColor: t.colors.surface,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: t.colors.border,
    },
    codeInput: { fontSize: 24, lineHeight: 30, letterSpacing: 8, textAlign: "center" },
    error: { ...text.bodySmall, color: t.colors.error },
    note: { ...text.body, lineHeight: 22, color: t.colors.textSecondary },
    help: { ...text.bodySmall, color: t.colors.textMuted },
    link: { ...text.meta, color: t.colors.textSecondary, textDecorationLine: "underline" },
    linkRow: { flexDirection: "row", justifyContent: "space-between" },
    card: { gap: spacing.xs, backgroundColor: t.colors.surface, borderRadius: radii.md, padding: spacing.md },
    statusRow: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    statusText: { ...text.itemTitle, color: t.colors.text },
    email: { ...text.body, color: t.colors.text },
    meta: { ...text.meta, color: t.colors.textSecondary },
    primaryButton: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.sm - 2,
      minHeight: 48,
      borderRadius: radii.full,
      backgroundColor: t.colors.ink,
      paddingHorizontal: spacing.lg,
    },
    primaryButtonText: { ...text.chip, fontSize: 15, color: t.colors.onInk },
    secondaryButton: {
      alignItems: "center",
      justifyContent: "center",
      minHeight: 48,
      borderRadius: radii.full,
      backgroundColor: t.colors.surface,
      borderWidth: 1,
      borderColor: t.colors.controlBorder,
      paddingHorizontal: spacing.lg,
    },
    secondaryButtonText: { ...text.chip, fontSize: 15, color: t.colors.text },
    dangerButton: { alignItems: "center", justifyContent: "center", minHeight: 48 },
    dangerText: { ...text.chip, fontSize: 14, color: t.colors.error },
    pressed: { opacity: 0.85 },
  });
