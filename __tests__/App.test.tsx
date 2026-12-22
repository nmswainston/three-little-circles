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

// Which part of the app throws on its next render, if any.
let mockBroken: 'screen' | 'toast' | 'intro' | undefined;

// One stand-in screen in place of the whole navigator, which can be told to throw.
jest.mock('../src/navigation/AppNavigator', () => {
  const { Text } = require('react-native');
  return {
    __esModule: true,
    default: () => {
      if (mockBroken === 'screen') throw new Error('A screen fell over');
      return <Text>Parks</Text>;
    },
  };
});

// The badge toast and the intro are the real ones, until a test tells one to throw.
jest.mock('../src/components/AchievementToast', () => {
  const Actual = jest.requireActual('../src/components/AchievementToast').default;
  return {
    __esModule: true,
    default: () => {
      if (mockBroken === 'toast') throw new Error('The badge toast fell over');
      return <Actual />;
    },
  };
});
jest.mock('../src/components/Onboarding', () => {
  const Actual = jest.requireActual('../src/components/Onboarding').default;
  return {
    __esModule: true,
    default: () => {
      if (mockBroken === 'intro') throw new Error('The intro fell over');
      return <Actual />;
    },
  };
});

beforeAll(async () => {
  await useSettingsStore.persist.rehydrate();
});

beforeEach(() => {
  mockBroken = undefined;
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

  it.each([
    ['a screen', 'screen'],
    ['the badge toast', 'toast'],
    ['the intro', 'intro'],
  ] as const)('offers a way back when %s throws, and Try again returns to the app', (_name, part) => {
    mockBroken = part;
    render(<App />);
    expect(screen.queryByText('Parks')).toBeNull();
    expect(screen.getByRole('header', { name: 'Something went wrong' })).toBeTruthy();

    mockBroken = undefined;
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Parks')).toBeTruthy();
    expect(screen.queryByText('Something went wrong')).toBeNull();
  });
});
