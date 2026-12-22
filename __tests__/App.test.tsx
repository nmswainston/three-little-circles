import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import App from '../App';
import { useSettingsStore } from '../src/store/useSettingsStore';

// Fonts and the splash screen are native. Answer as a phone with fonts ready.
jest.mock('@expo-google-fonts/lilita-one', () => ({ useFonts: () => [true, null], LilitaOne_400Regular: 1 }));
jest.mock('@expo-google-fonts/nunito', () => ({
  Nunito_400Regular: 1,
  Nunito_600SemiBold: 1,
  Nunito_700Bold: 1,
  Nunito_800ExtraBold: 1,
}));
jest.mock('expo-splash-screen', () => ({
  preventAutoHideAsync: () => Promise.resolve(),
  hideAsync: () => Promise.resolve(),
}));

// Purchases stay out of it: this is about what the app shell does with a crash.
jest.mock('../src/lib/revenuecat', () => ({ setupRevenueCat: jest.fn() }));
jest.mock('../src/lib/useUnlock', () => ({ refreshUnlock: jest.fn() }));

// One stand-in screen in place of the whole navigator, which can be told to throw.
let mockBroken = false;
jest.mock('../src/navigation/AppNavigator', () => {
  const { Text } = require('react-native');
  return {
    __esModule: true,
    default: () => {
      if (mockBroken) throw new Error('A screen fell over');
      return <Text>Parks</Text>;
    },
  };
});

beforeAll(async () => {
  await useSettingsStore.persist.rehydrate();
});

beforeEach(() => {
  mockBroken = false;
  // An install that has seen the intro, so only the navigator is on screen.
  useSettingsStore.setState({ onboarded: true });
  // React reports a caught render error on console.error too. Keep the run quiet.
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('App', () => {
  it('shows the screens when nothing is wrong', () => {
    render(<App />);
    expect(screen.getByText('Parks')).toBeTruthy();
    expect(screen.queryByText('Something went wrong')).toBeNull();
  });

  it('offers a way back when a screen throws, and Try again returns to the app', () => {
    mockBroken = true;
    render(<App />);
    expect(screen.queryByText('Parks')).toBeNull();
    expect(screen.getByRole('header', { name: 'Something went wrong' })).toBeTruthy();

    mockBroken = false;
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Parks')).toBeTruthy();
    expect(screen.queryByText('Something went wrong')).toBeNull();
  });
});
