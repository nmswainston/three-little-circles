import React, { useEffect } from 'react';
import { AccessibilityInfo, StyleSheet, Text } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import ErrorBoundary from '../src/components/ErrorBoundary';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { day, night } from '../src/theme/themes';
import { useSettingsStore } from '../src/store/useSettingsStore';

const mockReadBuildInfo = jest.fn();
jest.mock('../src/lib/buildInfo', () => ({
  ...jest.requireActual('../src/lib/buildInfo'),
  readBuildInfo: () => mockReadBuildInfo(),
}));

// A phone with a notch and a home bar, so the screen has edges to stay clear of.
jest.mock('react-native-safe-area-context', () => {
  const mock = jest.requireActual('react-native-safe-area-context/jest/mock').default;
  return { ...mock, useSafeAreaInsets: () => ({ top: 47, bottom: 34, left: 0, right: 0 }) };
});

const TITLE = 'Something went wrong';
const CONTENT = 'Parks list';

// What the screen under the boundary does on its next render.
let broken = false;
let mounts = 0;
const failure = new Error('The park list fell over');

function Screen() {
  if (broken) throw failure;
  useEffect(() => {
    mounts += 1;
  }, []);
  return <Text>{CONTENT}</Text>;
}

const renderApp = () =>
  render(
    <ThemeProvider>
      <ErrorBoundary>
        <Screen />
      </ErrorBoundary>
    </ThemeProvider>
  );

let logged: jest.SpyInstance;
let announce: jest.SpyInstance;

beforeAll(async () => {
  await useSettingsStore.persist.rehydrate();
});

beforeEach(() => {
  broken = false;
  mounts = 0;
  mockReadBuildInfo.mockReset();
  mockReadBuildInfo.mockReturnValue({});
  useSettingsStore.setState({ appearance: 'day' });
  // React reports a caught render error on console.error too. Keep the run quiet.
  logged = jest.spyOn(console, 'error').mockImplementation(() => {});
  // The test preset already stubs this one, so restoring mocks does not empty
  // its call list. Clear it by hand.
  announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
  announce.mockClear();
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('ErrorBoundary', () => {
  it('leaves a healthy screen alone', () => {
    renderApp();
    expect(screen.getByText(CONTENT)).toBeTruthy();
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(logged).not.toHaveBeenCalled();
    expect(announce).not.toHaveBeenCalled();
  });

  it('shows a way back when a screen throws', () => {
    broken = true;
    renderApp();
    expect(screen.queryByText(CONTENT)).toBeNull();
    expect(screen.getByRole('header', { name: TITLE })).toBeTruthy();
    expect(screen.getByText(/Tap Try again/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('logs what went wrong', () => {
    broken = true;
    renderApp();
    // React reports the same error on its own, so look for this screen's own line.
    expect(logged).toHaveBeenCalledWith('A screen failed to draw.', failure, expect.any(String));
  });

  it('reads the problem out to a screen reader', () => {
    broken = true;
    renderApp();
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce.mock.calls[0][0]).toContain(TITLE);
    // Android and web read the message as a live region instead.
    expect(screen.getByTestId('error-message').props.accessibilityLiveRegion).toBe('polite');
  });

  it('starts the screen over on Try again once the trouble has passed', () => {
    broken = true;
    renderApp();
    expect(mounts).toBe(0);

    broken = false;
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText(CONTENT)).toBeTruthy();
    expect(screen.queryByText(TITLE)).toBeNull();
    expect(mounts).toBe(1);
  });

  it('comes back if the screen throws again', () => {
    broken = true;
    renderApp();
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.queryByText(CONTENT)).toBeNull();
    expect(screen.getByText(TITLE)).toBeTruthy();
    expect(announce).toHaveBeenCalledTimes(2);

    // And the way back still works after a second failure.
    broken = false;
    fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText(CONTENT)).toBeTruthy();
  });

  it('catches a screen that fails later, after it has been working', () => {
    const view = renderApp();
    expect(screen.getByText(CONTENT)).toBeTruthy();

    broken = true;
    view.rerender(
      <ThemeProvider>
        <ErrorBoundary>
          <Screen />
        </ErrorBoundary>
      </ThemeProvider>
    );
    expect(screen.getByText(TITLE)).toBeTruthy();
  });

  it('shows the build line so a guest can quote it', () => {
    mockReadBuildInfo.mockReturnValue({ version: '1.0.0', build: '24', commit: '83e4a60' });
    broken = true;
    renderApp();
    const line = screen.getByLabelText('App Version 1.0.0 · build 24 · 83e4a60');
    expect(line.props.selectable).toBe(true);
  });

  it('leaves the build line out when the build knows nothing about itself', () => {
    broken = true;
    renderApp();
    expect(screen.queryByLabelText(/^App /)).toBeNull();
    expect(screen.getByText(TITLE)).toBeTruthy();
  });

  it('still shows the way back when the build line cannot be read', () => {
    mockReadBuildInfo.mockImplementation(() => {
      throw new Error('No manifest');
    });
    broken = true;
    renderApp();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('gives the button a full-size touch target', () => {
    broken = true;
    renderApp();
    const button = screen.getByRole('button', { name: 'Try again' });
    expect(StyleSheet.flatten(button.props.style).minHeight).toBeGreaterThanOrEqual(44);
  });

  it('stays clear of the notch and the home bar', () => {
    broken = true;
    renderApp();
    const padded = screen.getByTestId('error-screen');
    const style = StyleSheet.flatten(padded.props.style);
    expect(style.paddingTop).toBeGreaterThanOrEqual(47);
    expect(style.paddingBottom).toBeGreaterThanOrEqual(34);
  });

  it.each([
    ['day', day],
    ['night', night],
  ] as const)('uses the %s theme', (appearance, theme) => {
    useSettingsStore.setState({ appearance });
    broken = true;
    renderApp();
    expect(StyleSheet.flatten(screen.getByText(TITLE).props.style).color).toBe(theme.colors.text);
    expect(StyleSheet.flatten(screen.getByTestId('error-screen').props.style).backgroundColor).toBe(theme.colors.background);
    expect(StyleSheet.flatten(screen.getByRole('button', { name: 'Try again' }).props.style).backgroundColor).toBe(
      theme.colors.primary
    );
  });
});
