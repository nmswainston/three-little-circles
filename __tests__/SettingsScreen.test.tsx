import fs from 'fs';
import path from 'path';
import React from 'react';
import { Alert, AlertButton, Linking, ScrollView } from 'react-native';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react-native';
import SettingsScreen from '../src/screens/SettingsScreen';
import { PRIVACY_POLICY_URL } from '../src/lib/links';
import { getAllEntries } from '../src/data/query';
import { useAchievementsStore } from '../src/store/useAchievementsStore';
import { useConfirmationsStore } from '../src/store/useConfirmationsStore';
import { useFoundStore } from '../src/store/useFoundStore';
import { useSettingsStore } from '../src/store/useSettingsStore';
import { useUnlockStore } from '../src/store/useUnlockStore';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
}));

// Capture what Export would send instead of opening a share sheet.
const mockShareText = jest.fn(async (_text: string, _title?: string) => 'shared' as const);
jest.mock('../src/lib/share', () => ({
  ...jest.requireActual('../src/lib/share'),
  shareText: (text: string, title?: string) => mockShareText(text, title),
}));

// Jest has no app manifest, so the build line would be empty. Give it a build to name.
jest.mock('../src/lib/buildInfo', () => ({
  ...jest.requireActual('../src/lib/buildInfo'),
  readBuildInfo: () => ({ version: '1.0.0', build: '24', commit: '83e4a60' }),
}));

// Zero by default, like the shared mock. One test gives the phone a status bar.
let mockTop = 0;
jest.mock('react-native-safe-area-context', () => {
  const mock = jest.requireActual('react-native-safe-area-context/jest/mock').default;
  return { ...mock, useSafeAreaInsets: () => ({ top: mockTop, bottom: 0, left: 0, right: 0 }) };
});

const [firstEntry] = getAllEntries();

beforeAll(async () => {
  await Promise.all(
    [useFoundStore, useAchievementsStore, useSettingsStore, useConfirmationsStore].map((s) => s.persist.rehydrate())
  );
});

beforeEach(() => {
  mockNavigate.mockClear();
  mockGoBack.mockClear();
  mockShareText.mockClear();
  mockTop = 0;
  useFoundStore.setState({ found: {} });
  useAchievementsStore.setState({ unlocked: [], seen: [] });
  useSettingsStore.setState({ appearance: 'system', hintMode: true, onboarded: true });
  useUnlockStore.setState({ unlocked: false });
  delete process.env.EXPO_PUBLIC_FEEDBACK_EMAIL;
  delete process.env.EXPO_PUBLIC_UNLOCK_ENABLED;
});

const headings = () => screen.getAllByRole('header').map((h) => String(h.props.children));

describe('SettingsScreen layout', () => {
  it('lists every section in order, with Reset found progress last', () => {
    process.env.EXPO_PUBLIC_FEEDBACK_EMAIL = 'beta@example.com';
    process.env.EXPO_PUBLIC_UNLOCK_ENABLED = 'true';
    useFoundStore.setState({ found: { [firstEntry.id]: 1 } });
    render(<SettingsScreen />);

    // "Unlock every park" is the unlock card's own heading, inside Purchases.
    expect(headings()).toEqual([
      'Settings',
      'Appearance',
      'Hunting',
      'Purchases',
      'Unlock every park',
      'Sync',
      'Backup',
      'Feedback',
      'About',
    ]);
    const buttons = screen.getAllByRole('button');
    expect(within(buttons[buttons.length - 1]).getByText('Reset found progress')).toBeTruthy();
  });

  it('shows the sections every build has when nothing optional is set up', () => {
    render(<SettingsScreen />);
    expect(headings()).toEqual(['Settings', 'Appearance', 'Hunting', 'Sync', 'Backup', 'About']);
  });

  it('goes back', () => {
    render(<SettingsScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('covers the status bar once the page has scrolled', () => {
    mockTop = 24;
    render(<SettingsScreen />);
    // The strip is hidden from screen readers, so it is found by its style.
    const strip = () =>
      screen
        .UNSAFE_queryAllByProps({ pointerEvents: 'none' })
        .find((n) => n.props.style && JSON.stringify(n.props.style).includes('"zIndex":10'));
    expect(strip()).toBeUndefined();

    fireEvent.scroll(screen.UNSAFE_getByType(ScrollView), { nativeEvent: { contentOffset: { y: 120 } } });
    expect(strip()).toBeDefined();
    expect(JSON.stringify(strip()!.props.style)).toContain('"height":24');
  });
});

describe('SettingsScreen appearance and hunting', () => {
  it('changes the appearance from its chips', () => {
    render(<SettingsScreen />);
    expect(screen.getByRole('button', { name: 'System' }).props.accessibilityState).toEqual({ selected: true });

    fireEvent.press(screen.getByRole('button', { name: 'Night' }));
    expect(useSettingsStore.getState().appearance).toBe('night');
    expect(screen.getByRole('button', { name: 'Night' }).props.accessibilityState).toEqual({ selected: true });
  });

  it('turns hints one at a time off and on', () => {
    render(<SettingsScreen />);
    const hints = screen.getByRole('switch', { name: 'Hints one at a time' });
    expect(hints.props.value).toBe(true);

    fireEvent(hints, 'valueChange', false);
    expect(useSettingsStore.getState().hintMode).toBe(false);
  });
});

describe('SettingsScreen purchases', () => {
  it('holds the unlock card, with Restore purchases, when the unlock is on', () => {
    process.env.EXPO_PUBLIC_UNLOCK_ENABLED = 'true';
    render(<SettingsScreen />);
    expect(screen.getByText('Purchases')).toBeTruthy();
    expect(screen.getByText('Restore purchases')).toBeTruthy();
    // The section's old title, from when it sat on Profile.
    expect(screen.queryByText('Parks')).toBeNull();
  });

  it('has no Purchases section while the unlock is switched off', () => {
    render(<SettingsScreen />);
    expect(screen.queryByText('Purchases')).toBeNull();
    expect(screen.queryByText('Restore purchases')).toBeNull();
  });
});

describe('SettingsScreen backup', () => {
  it('exports a backup message through the share sheet', async () => {
    useFoundStore.setState({ found: { [firstEntry.id]: 1 } });
    render(<SettingsScreen />);

    fireEvent.press(screen.getByRole('button', { name: 'Export a backup' }));
    await waitFor(() => expect(mockShareText).toHaveBeenCalledTimes(1));
    const [text, title] = mockShareText.mock.calls[0];
    expect(text).toContain('Three Little Circles backup: 1 find');
    expect(text).toContain(firstEntry.id);
    expect(title).toBe('Three Little Circles backup');
  });

  it('opens Import progress', () => {
    render(<SettingsScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Import a backup' }));
    expect(mockNavigate).toHaveBeenCalledWith('ImportProgress');
  });
});

describe('SettingsScreen feedback', () => {
  it('has no feedback section when the build carries no address', () => {
    render(<SettingsScreen />);
    expect(screen.queryByRole('button', { name: 'Send feedback' })).toBeNull();
    expect(screen.queryByText('Feedback')).toBeNull();
  });

  it('opens a prefilled email to the configured address', () => {
    process.env.EXPO_PUBLIC_FEEDBACK_EMAIL = 'beta@example.com';
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    render(<SettingsScreen />);

    fireEvent.press(screen.getByRole('button', { name: 'Send feedback' }));
    expect(openURL).toHaveBeenCalledTimes(1);
    const url = openURL.mock.calls[0][0];
    expect(url.startsWith('mailto:beta@example.com?subject=')).toBe(true);
    expect(decodeURIComponent(url)).toContain('Three Little Circles feedback');
    openURL.mockRestore();
  });
});

describe('SettingsScreen privacy policy', () => {
  it('opens the hosted privacy policy from About', () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
    render(<SettingsScreen />);

    fireEvent.press(screen.getByRole('link', { name: 'Privacy policy' }));
    expect(openURL).toHaveBeenCalledTimes(1);
    expect(openURL).toHaveBeenCalledWith(PRIVACY_POLICY_URL);
    openURL.mockRestore();
  });

  it('shows the address when no browser will open it', async () => {
    const openURL = jest.spyOn(Linking, 'openURL').mockRejectedValue(new Error('no browser'));
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    render(<SettingsScreen />);

    fireEvent.press(screen.getByRole('link', { name: 'Privacy policy' }));
    await waitFor(() => expect(alert).toHaveBeenCalledTimes(1));
    expect(alert.mock.calls[0][1]).toContain(PRIVACY_POLICY_URL);
    openURL.mockRestore();
    alert.mockRestore();
  });

  // The stores ask for the same policy on the listing and inside the app, so
  // the link, the page it serves, and the store guides have to agree.
  it('points at the page in docs/ that the store guides list', () => {
    const root = path.join(__dirname, '..');
    expect(PRIVACY_POLICY_URL.endsWith('/privacy.html')).toBe(true);
    expect(fs.existsSync(path.join(root, 'docs', 'privacy.html'))).toBe(true);
    for (const guide of ['TESTFLIGHT.md', 'PLAY_STORE.md']) {
      expect(fs.readFileSync(path.join(root, guide), 'utf8')).toContain(PRIVACY_POLICY_URL);
    }
  });

  // The policy tells a guest where Reset and Restore purchases are, so it has
  // to follow them when they move.
  it('is sent to Settings for both by the policy page', () => {
    const page = fs.readFileSync(path.join(__dirname, '..', 'docs', 'privacy.html'), 'utf8');
    expect(page).toContain('Use Restore purchases in Settings');
    expect(page).toContain('Reset your found progress in Settings');
    // The gear is on the Profile tab; the controls themselves no longer are.
    expect(page).not.toContain('progress from the Profile tab');
    expect(page).not.toContain('Restore purchases on the Profile tab');
  });
});

describe('SettingsScreen about', () => {
  // The review notes in TESTFLIGHT.md tell Apple the disclaimer is here.
  it('says the app is an unofficial fan project', () => {
    render(<SettingsScreen />);
    expect(screen.getByText(/Independent fan project\. Not affiliated with or endorsed by/)).toBeTruthy();
  });

  // Testers are asked to copy this line into a report, so it has to be selectable.
  it('names the build in a line that can be copied', () => {
    render(<SettingsScreen />);
    const line = screen.getByText('Version 1.0.0 · build 24 · 83e4a60');
    expect(line.props.selectable).toBe(true);
    expect(line.props.accessibilityLabel).toBe('App Version 1.0.0 · build 24 · 83e4a60');
  });

  it('brings the intro back', () => {
    render(<SettingsScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Show the intro again' }));
    expect(useSettingsStore.getState().onboarded).toBe(false);
  });
});

describe('SettingsScreen reset', () => {
  it('offers no reset until something has been found', () => {
    render(<SettingsScreen />);
    expect(screen.queryByText('Reset found progress')).toBeNull();
  });

  it('clears found marks only after the guest confirms', () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
    useFoundStore.setState({ found: { [firstEntry.id]: 1 } });
    render(<SettingsScreen />);

    fireEvent.press(screen.getByRole('button', { name: 'Reset found progress' }));
    expect(alert).toHaveBeenCalledTimes(1);
    // A reset travels through Sync like any other unmark, so the dialog says so.
    expect(alert.mock.calls[0][1]).toBe(
      "Clear all your found marks? If you're signed in to Sync, this clears them on your other phones too. This cannot be undone."
    );
    expect(useFoundStore.getState().found).toEqual({ [firstEntry.id]: 1 });

    const buttons = alert.mock.calls[0][2] as AlertButton[];
    buttons.find((b) => b.style === 'destructive')!.onPress!();
    expect(useFoundStore.getState().found).toEqual({});
    alert.mockRestore();
  });
});
