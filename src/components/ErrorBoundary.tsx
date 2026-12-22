import React, { Component, ErrorInfo, Fragment, ReactNode } from "react";
import { View, Text, Pressable, ScrollView, StyleSheet, Platform, AccessibilityInfo } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { formatBuildInfo, readBuildInfo } from "../lib/buildInfo";
import { Theme, useStyles } from "../theme/ThemeProvider";
import { spacing, radii, text } from "../theme/tokens";
import ThreeCircles from "./ui/ThreeCircles";

const TITLE = "Something went wrong";
const BODY = "Sorry about that. Tap Try again, and if this screen comes back, close the app and open it again.";

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  /** A flag rather than the error itself, so a thrown null or undefined still counts. */
  failed: boolean;
  /** Goes up with every Try again, so the screens underneath start from scratch. */
  attempt: number;
}

/**
 * Catches an error thrown while a screen is drawing and shows a way back
 * instead of letting the app close with nothing on screen. Try again starts
 * everything underneath over; if it throws again, this screen comes back.
 *
 * Has to be a class: React only hands render errors to class components.
 * Mount it inside ThemeProvider and SafeAreaProvider, which its screen reads.
 */
export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { failed: false, attempt: 0 };

  static getDerivedStateFromError(): Partial<ErrorBoundaryState> {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("A screen failed to draw.", error, info.componentStack);
    // The message is a live region, which Android and web read on their own.
    // iOS has no live regions, so it gets an announcement instead.
    if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(`${TITLE}. ${BODY}`);
  }

  retry = () => {
    this.setState((state) => ({ failed: false, attempt: state.attempt + 1 }));
  };

  render() {
    if (this.state.failed) return <ErrorScreen onRetry={this.retry} />;
    // A new key throws away whatever state the broken screens were holding.
    return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
  }
}

/** One line naming this build, or an empty string. Never throws: this screen is the last stop. */
function safeBuildLine(): string {
  try {
    return formatBuildInfo(readBuildInfo());
  } catch {
    return "";
  }
}

function ErrorScreen({ onRetry }: { onRetry: () => void }) {
  const styles = useStyles(createStyles);
  const insets = useSafeAreaInsets();
  const buildLine = safeBuildLine();

  return (
    <View
      testID="error-screen"
      style={[
        styles.screen,
        {
          paddingTop: insets.top + spacing.lg,
          paddingBottom: insets.bottom + spacing.lg,
          paddingLeft: insets.left + spacing.lg,
          paddingRight: insets.right + spacing.lg,
        },
      ]}
    >
      {/* Scrolls so nothing is cut off on a small phone with large text. */}
      <ScrollView contentContainerStyle={styles.content} alwaysBounceVertical={false}>
        <ThreeCircles size="large" />
        <View testID="error-message" style={styles.message} accessibilityLiveRegion="polite">
          <Text style={styles.title} accessibilityRole="header">
            {TITLE}
          </Text>
          <Text style={styles.body}>{BODY}</Text>
        </View>
        <Pressable
          onPress={onRetry}
          accessibilityRole="button"
          accessibilityLabel="Try again"
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        >
          <Text style={styles.buttonText}>Try again</Text>
        </Pressable>
      </ScrollView>
      {buildLine ? (
        <Text style={styles.buildLine} selectable accessibilityLabel={`App ${buildLine}`}>
          {buildLine}
        </Text>
      ) : null}
    </View>
  );
}

const createStyles = (t: Theme) =>
  StyleSheet.create({
    screen: {
      flex: 1,
      backgroundColor: t.colors.background,
    },
    content: {
      flexGrow: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.lg,
    },
    message: {
      alignItems: "center",
      gap: spacing.sm,
      maxWidth: 320,
    },
    title: {
      ...text.title,
      color: t.colors.text,
      textAlign: "center",
    },
    body: {
      ...text.body,
      color: t.colors.textSecondary,
      textAlign: "center",
    },
    button: {
      alignSelf: "stretch",
      alignItems: "center",
      justifyContent: "center",
      minHeight: 56,
      paddingHorizontal: spacing.lg,
      borderRadius: radii.full,
      backgroundColor: t.colors.primary,
    },
    buttonText: {
      ...text.button,
      color: t.colors.onPrimary,
    },
    pressed: {
      opacity: 0.9,
    },
    buildLine: {
      ...text.bodySmall,
      color: t.colors.textMuted,
      textAlign: "center",
      marginTop: spacing.md,
    },
  });
