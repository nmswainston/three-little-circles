import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import AppNavigator from '../src/navigation/AppNavigator';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { useAchievementsStore } from '../src/store/useAchievementsStore';
import { useConfirmationsStore } from '../src/store/useConfirmationsStore';
import { useFoundStore } from '../src/store/useFoundStore';
import { useSettingsStore } from '../src/store/useSettingsStore';

// The screen tests press the gear and Import against a stand-in navigator, so
// they pass even if Settings is never registered. These run the real one.

beforeAll(async () => {
  await Promise.all(
    [useFoundStore, useAchievementsStore, useSettingsStore, useConfirmationsStore].map((s) => s.persist.rehydrate())
  );
});

beforeEach(() => {
  useFoundStore.setState({ found: {} });
  useAchievementsStore.setState({ unlocked: [], seen: [] });
  useSettingsStore.setState({ appearance: 'system', hintMode: true, onboarded: true });
  delete process.env.EXPO_PUBLIC_FEEDBACK_EMAIL;
  delete process.env.EXPO_PUBLIC_UNLOCK_ENABLED;
});

/** The real tabs and stacks, opened on the Profile tab so Parks and Map never mount. */
function renderOnProfile() {
  render(
    <ThemeProvider>
      <NavigationContainer initialState={{ routes: [{ name: 'ProfileTab' }] }}>
        <AppNavigator />
      </NavigationContainer>
    </ThemeProvider>
  );
}

const title = (name: string) => screen.queryByRole('header', { name });

describe('Settings in the Profile stack', () => {
  it('opens from the gear on Profile and goes back to Profile', () => {
    renderOnProfile();
    expect(title('Profile')).toBeTruthy();
    expect(title('Settings')).toBeNull();

    fireEvent.press(screen.getByRole('button', { name: 'Settings' }));
    expect(title('Settings')).toBeTruthy();
    expect(title('Appearance')).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(title('Settings')).toBeNull();
    expect(title('Profile')).toBeTruthy();
  });

  it('opens Import progress from Backup and comes back to Settings', () => {
    renderOnProfile();
    fireEvent.press(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.press(screen.getByRole('button', { name: 'Import a backup' }));
    expect(title('Import progress')).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(title('Import progress')).toBeNull();
    expect(title('Settings')).toBeTruthy();
  });

  // The stack pops on the next frame, so this one has to wait for it.
  it('returns to Profile when the Profile tab is tapped again', async () => {
    renderOnProfile();
    fireEvent.press(screen.getByRole('button', { name: 'Settings' }));
    expect(title('Settings')).toBeTruthy();

    fireEvent.press(screen.getByRole('tab', { name: 'Profile' }));
    await waitFor(() => expect(title('Settings')).toBeNull());
    expect(title('Profile')).toBeTruthy();
  });
});
