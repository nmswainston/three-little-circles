import React from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as Haptics from 'expo-haptics';
import AchievementToast, { toastCopy } from '../src/components/AchievementToast';
import { AchievementId, getAchievement, useAchievementsStore } from '../src/store/useAchievementsStore';

jest.mock('expo-haptics', () => ({ notificationAsync: jest.fn(async () => {}), NotificationFeedbackType: { Success: 'success' } }));

const first = getAchievement('FIRST_FIND')!;
const land = getAchievement('LAND_COMPLETE')!;
const attraction = getAchievement('ATTRACTION_COMPLETE')!;
const surprise = getAchievement('EASTER_EGG')!;

// The toast stays up this long, then takes a moment to slide away.
const SHOW_MS = 4200;
const SLIDE_MS = 400;

function reduceMotion(enabled: boolean) {
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(enabled);
}

/** Mounts the toast as the app root does and lets the motion setting settle. */
async function renderToast() {
  render(<AchievementToast />);
  await act(async () => {});
}

/** Puts a toast up the way the store does when badges are earned. */
function earn(showing: AchievementId[], pending: AchievementId[] = []) {
  // Block body on purpose: the persisted store's setState returns the storage
  // write's promise, and act would treat that as an async callback.
  act(() => {
    useAchievementsStore.setState({ showing, pending });
  });
}

function wait(ms: number) {
  act(() => {
    jest.advanceTimersByTime(ms);
  });
}

beforeAll(async () => {
  await useAchievementsStore.persist.rehydrate();
});

beforeEach(() => {
  jest.useFakeTimers();
  reduceMotion(false);
  (Haptics.notificationAsync as jest.Mock).mockClear();
  useAchievementsStore.setState({ unlocked: [], earnedAt: {}, seen: [], showing: [], pending: [] });
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('toastCopy', () => {
  it('says nothing when there is no badge', () => {
    expect(toastCopy([])).toBeUndefined();
  });

  it('reads one badge the way the toast always has', () => {
    expect(toastCopy([first])).toEqual({
      eyebrow: 'Badge unlocked',
      title: first.title,
      body: first.description,
      spoken: `Badge unlocked: ${first.title}`,
    });
  });

  it('counts two badges and names both', () => {
    expect(toastCopy([first, land])).toEqual({
      title: '2 badges unlocked',
      body: `${first.title} and ${land.title}`,
      spoken: `2 badges unlocked: ${first.title} and ${land.title}`,
    });
  });

  it('names the first two of three and counts the other', () => {
    expect(toastCopy([first, land, attraction])).toMatchObject({
      title: '3 badges unlocked',
      body: `${first.title}, ${land.title} and 1 more`,
    });
  });

  it('keeps to two names however many land together', () => {
    expect(toastCopy([first, land, attraction, surprise])).toMatchObject({
      title: '4 badges unlocked',
      body: `${first.title}, ${land.title} and 2 more`,
    });
  });
});

describe('AchievementToast', () => {
  it('shows nothing until a badge is earned', async () => {
    await renderToast();
    expect(screen.toJSON()).toBeNull();
  });

  it('shows one badge the way it always has', async () => {
    await renderToast();
    earn(['FIRST_FIND']);

    expect(screen.getByText('Badge unlocked')).toBeTruthy();
    expect(screen.getByText(first.title)).toBeTruthy();
    expect(screen.getByText(first.description)).toBeTruthy();
    expect(screen.getByRole('button', { name: `Badge unlocked: ${first.title}. Tap to dismiss.` })).toBeTruthy();
  });

  it('shows badges that landed together as one toast', async () => {
    await renderToast();
    earn(['FIRST_FIND', 'LAND_COMPLETE', 'ATTRACTION_COMPLETE']);

    expect(screen.getByText('3 badges unlocked')).toBeTruthy();
    expect(screen.getByText(`${first.title}, ${land.title} and 1 more`)).toBeTruthy();
    expect(screen.queryByText('Badge unlocked')).toBeNull();
    expect(screen.queryByText(first.description)).toBeNull();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: `3 badges unlocked: ${first.title}, ${land.title} and 1 more. Tap to dismiss.` })
    ).toBeTruthy();
    // One buzz for the toast, not one per badge.
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(1);
  });

  it('goes away on its own once, however many badges it carried', async () => {
    await renderToast();
    earn(['FIRST_FIND', 'LAND_COMPLETE', 'ATTRACTION_COMPLETE']);

    wait(SHOW_MS - 100);
    expect(screen.getByText('3 badges unlocked')).toBeTruthy();

    wait(100 + SLIDE_MS);
    expect(screen.toJSON()).toBeNull();
    expect(useAchievementsStore.getState().showing).toEqual([]);

    // Nothing else comes up behind it.
    wait(SHOW_MS + SLIDE_MS);
    expect(screen.toJSON()).toBeNull();
  });

  it('dismisses the whole toast on a tap', async () => {
    await renderToast();
    earn(['FIRST_FIND', 'LAND_COMPLETE']);

    fireEvent.press(screen.getByRole('button'));
    wait(SLIDE_MS);
    expect(screen.toJSON()).toBeNull();
    expect(useAchievementsStore.getState().showing).toEqual([]);
  });

  it('gives a badge earned while a toast is up its own toast afterwards', async () => {
    await renderToast();
    earn(['FIRST_FIND', 'LAND_COMPLETE'], ['EASTER_EGG']);

    // The toast that is up does not change when another badge lands.
    expect(screen.getByText('2 badges unlocked')).toBeTruthy();
    expect(screen.queryByText(surprise.title)).toBeNull();

    wait(SHOW_MS + SLIDE_MS);
    expect(screen.getByText('Badge unlocked')).toBeTruthy();
    expect(screen.getByText(surprise.title)).toBeTruthy();
    expect(screen.getByText(surprise.description)).toBeTruthy();
    expect(Haptics.notificationAsync).toHaveBeenCalledTimes(2);

    wait(SHOW_MS + SLIDE_MS);
    expect(screen.toJSON()).toBeNull();
  });

  // On a phone the slide away takes a moment, and a second tap cuts the first
  // slide short. React Native ends a slide like that as unfinished. Only one
  // that ran to the end may take the toast down, or the toast behind is
  // dismissed before the guest has seen it.
  it('keeps the toast behind when the one in front is tapped twice on its way out', async () => {
    const ends: Animated.EndCallback[] = [];
    const timing = Animated.timing;
    jest.spyOn(Animated, 'timing').mockImplementation((value, config) => {
      // The confetti runs on timings too. The slide away is the one that ends
      // above the screen, and here it is held until the test ends it.
      if (typeof config.toValue !== 'number' || config.toValue >= 0) return timing(value, config);
      return {
        start: (end?: Animated.EndCallback) => {
          if (end) ends.push(end);
        },
        stop: () => {},
        reset: () => {},
      } as Animated.CompositeAnimation;
    });
    await renderToast();
    earn(['FIRST_FIND', 'LAND_COMPLETE'], ['EASTER_EGG']);

    fireEvent.press(screen.getByRole('button'));
    fireEvent.press(screen.getByRole('button'));
    expect(ends).toHaveLength(2);

    // The first slide is cut short by the second: nothing changes yet.
    act(() => {
      ends[0]({ finished: false });
    });
    expect(screen.getByText('2 badges unlocked')).toBeTruthy();
    expect(useAchievementsStore.getState().showing).toEqual(['FIRST_FIND', 'LAND_COMPLETE']);

    // The second runs to the end and the badge that was waiting comes up.
    act(() => {
      ends[1]({ finished: true });
    });
    expect(screen.getByText(surprise.title)).toBeTruthy();
    expect(useAchievementsStore.getState().showing).toEqual(['EASTER_EGG']);
    expect(useAchievementsStore.getState().pending).toEqual([]);
  });

  it('comes and goes without sliding when reduced motion is on', async () => {
    reduceMotion(true);
    await renderToast();
    earn(['FIRST_FIND', 'LAND_COMPLETE', 'ATTRACTION_COMPLETE']);
    expect(screen.getByText('3 badges unlocked')).toBeTruthy();

    // No slide to wait for: the tap takes it down at once.
    fireEvent.press(screen.getByRole('button'));
    expect(screen.toJSON()).toBeNull();
    expect(useAchievementsStore.getState().showing).toEqual([]);
  });
});
