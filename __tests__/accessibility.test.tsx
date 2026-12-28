import React from 'react';
import { AccessibilityInfo, StyleSheet } from 'react-native';
import { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import AchievementToast from '../src/components/AchievementToast';
import TabBar from '../src/components/layout/TabBar';
import Chip from '../src/components/ui/Chip';
import EntryRow from '../src/components/EntryRow';
import StillThereCard from '../src/components/StillThereCard';
import ProfileScreen from '../src/screens/ProfileScreen';
import SettingsScreen from '../src/screens/SettingsScreen';
import { getAllEntries } from '../src/data/query';
import { isConfirmed } from '../src/data/confirmations';
import { getAchievement, useAchievementsStore } from '../src/store/useAchievementsStore';
import { useConfirmationsStore } from '../src/store/useConfirmationsStore';
import { useFoundStore } from '../src/store/useFoundStore';
import { useSettingsStore } from '../src/store/useSettingsStore';

const mockSend = jest.fn();
jest.mock('../src/lib/confirm', () => ({
  sendConfirmation: (...args: unknown[]) => mockSend(...args),
}));

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn() }),
}));

/** A tab bar with the three real routes and the first one focused. */
function renderTabBar(index = 0) {
  const routes = [
    { key: 'parks', name: 'ParksTab' },
    { key: 'map', name: 'MapTab' },
    { key: 'profile', name: 'ProfileTab' },
  ];
  const props = {
    state: { index, routes },
    descriptors: Object.fromEntries(routes.map((r) => [r.key, { options: { title: r.name.replace('Tab', '') } }])),
    navigation: { emit: jest.fn(() => ({ defaultPrevented: false })), navigate: jest.fn() },
    insets: { top: 0, bottom: 0, left: 0, right: 0 },
  } as unknown as BottomTabBarProps;
  render(<TabBar {...props} />);
  return props;
}

beforeAll(async () => {
  await useAchievementsStore.persist.rehydrate();
  await useConfirmationsStore.persist.rehydrate();
  await useFoundStore.persist.rehydrate();
  await useSettingsStore.persist.rehydrate();
});

beforeEach(() => {
  mockSend.mockReset();
  useAchievementsStore.setState({ unlocked: [], seen: [], showing: [], pending: [] });
  useConfirmationsStore.setState({ reported: {} });
  useFoundStore.setState({ found: {} });
  delete process.env.EXPO_PUBLIC_FEEDBACK_EMAIL;
  delete process.env.EXPO_PUBLIC_UNLOCK_ENABLED;
});

describe('tab bar', () => {
  it('exposes the tabs as tabs, with the focused one selected', () => {
    renderTabBar(1);
    const tabs = screen.getAllByRole('tab');
    expect(tabs.map((tab) => tab.props.accessibilityLabel)).toEqual(['Parks', 'Map', 'Profile']);
    expect(tabs.map((tab) => tab.props.accessibilityState.selected)).toEqual([false, true, false]);
  });

  it('says so when the red dot means a new badge', () => {
    useAchievementsStore.setState({ unlocked: ['first-find'], seen: [] });
    renderTabBar();
    expect(screen.getByRole('tab', { name: 'Profile, new badge' })).toBeTruthy();
  });

  it('navigates on tap', () => {
    const props = renderTabBar();
    fireEvent.press(screen.getByRole('tab', { name: 'Map' }));
    expect(props.navigation.navigate).toHaveBeenCalledWith('MapTab', undefined);
  });

  // The icon mock in jest.setup.js prints each icon's name as text, ahead of
  // the tab's label, so the first text inside a tab is its icon.
  function iconNames(focused: number): string[] {
    renderTabBar(focused);
    const names = screen.getAllByRole('tab').map((tab) => within(tab).getAllByText(/./)[0].props.children);
    screen.unmount();
    return names;
  }

  it('gives every tab an icon of its own, filled when focused and outlined when not', () => {
    const shown = [iconNames(0), iconNames(1), iconNames(2)];
    expect(shown).toEqual([
      ['ticket', 'map-outline', 'person-circle-outline'],
      ['ticket-outline', 'map', 'person-circle-outline'],
      ['ticket-outline', 'map-outline', 'person-circle'],
    ]);

    // Parks and Map sit side by side. If two tabs share a glyph, a guest has
    // to read the labels to tell them apart. Three tabs with a filled and an
    // outlined icon each should come to six different glyphs.
    const used = [...new Set(shown.flat())];
    expect(used).toHaveLength(6);

    // The mock prints any name it is given, so check these against the real
    // font too: a name the font lacks shows as a question mark on a phone.
    const glyphs = require('@expo/vector-icons/build/vendor/react-native-vector-icons/glyphmaps/Ionicons.json');
    for (const name of used) expect(glyphs).toHaveProperty(name);
  });
});

describe('chip', () => {
  it('reads its label and selected state even with an icon', () => {
    render(<Chip label="Hide found" icon="eye-off" selected />);
    const chip = screen.getByRole('button', { name: 'Hide found' });
    expect(chip.props.accessibilityState).toEqual({ selected: true });
  });
});

describe('entry row', () => {
  const finds = getAllEntries().filter((e) => e.display?.entryTitle && e.entryType === 'FIND');
  const entry = finds.find((e) => !isConfirmed(e))!;
  const title = entry.display!.entryTitle!;

  it('reads the type and difficulty, and the found state once marked', () => {
    render(<EntryRow entry={entry} onPress={jest.fn()} />);
    expect(screen.getByLabelText(`${title}, ${entry.locationType}, ${entry.difficulty}`)).toBeTruthy();

    // Block body on purpose: the persisted store's setState returns the storage
    // write's promise, and act would treat that as an async callback.
    act(() => {
      useFoundStore.setState({ found: { [entry.id]: Date.now() } });
    });
    expect(screen.getByLabelText(`${title}, found, ${entry.locationType}, ${entry.difficulty}`)).toBeTruthy();
  });

  it('says when a find is confirmed', () => {
    const confirmed = finds.find((e) => isConfirmed(e))!;
    render(<EntryRow entry={confirmed} onPress={jest.fn()} />);
    const name = confirmed.display!.entryTitle!;
    expect(screen.getByLabelText(`${name}, confirmed, ${confirmed.locationType}, ${confirmed.difficulty}`)).toBeTruthy();
  });
});

describe('still there card', () => {
  // jest-expo runs as iOS, the platform with no live regions, so the
  // announcement is the only way this error is heard.
  it('announces a failed report instead of only printing it under the buttons', async () => {
    mockSend.mockResolvedValue({ ok: false, message: 'No connection.' });
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    render(<StillThereCard entryId={getAllEntries()[0].id} />);

    fireEvent.press(screen.getByRole('button', { name: 'Saw it today' }));
    expect(await screen.findByText('No connection.')).toBeTruthy();
    expect(announce).toHaveBeenCalledWith('No connection.');
    announce.mockRestore();
  });

  it('marks the tapped button busy while the report is in flight', async () => {
    let finish: (value: { ok: true }) => void = () => {};
    mockSend.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<StillThereCard entryId={getAllEntries()[0].id} />);

    fireEvent.press(screen.getByRole('button', { name: "Couldn't find it" }));
    expect(screen.getByRole('button', { name: "Couldn't find it" }).props.accessibilityState).toEqual({ busy: true, disabled: true });
    expect(screen.getByRole('button', { name: 'Saw it today' }).props.accessibilityState).toEqual({ busy: false, disabled: true });

    finish({ ok: true });
    expect(await screen.findByText(/you couldn't find it/)).toBeTruthy();
  });

  it('asks for one tap, not two', () => {
    render(<StillThereCard entryId={getAllEntries()[0].id} />);
    expect(screen.getByText("Tell the next guest if it's still here. No account needed.")).toBeTruthy();
    expect(screen.queryByText(/Two taps/)).toBeNull();
  });

  it('marks the find found on "Saw it today" and announces that it did', async () => {
    const id = getAllEntries()[0].id;
    mockSend.mockResolvedValue({ ok: true });
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    render(<StillThereCard entryId={id} />);

    fireEvent.press(screen.getByRole('button', { name: 'Saw it today' }));
    const thanks = "You said you saw it today, and it's marked as found. Thanks.";
    expect(await screen.findByText(thanks)).toBeTruthy();
    expect(announce).toHaveBeenCalledWith(thanks);
    expect(id in useFoundStore.getState().found).toBe(true);
    announce.mockRestore();
  });

  it('does not claim to have marked a find that was already found', async () => {
    const id = getAllEntries()[0].id;
    const foundAt = Date.now() - 60_000;
    useFoundStore.setState({ found: { [id]: foundAt } });
    mockSend.mockResolvedValue({ ok: true });
    render(<StillThereCard entryId={id} />);

    fireEvent.press(screen.getByRole('button', { name: 'Saw it today' }));
    expect(await screen.findByText('You said you saw it today. Thanks.')).toBeTruthy();
    // Still found, and with the time it was first marked.
    expect(useFoundStore.getState().found[id]).toBe(foundAt);
  });

  it('leaves the found state alone on "Couldn\'t find it"', async () => {
    const id = getAllEntries()[0].id;
    mockSend.mockResolvedValue({ ok: true });
    render(<StillThereCard entryId={id} />);

    fireEvent.press(screen.getByRole('button', { name: "Couldn't find it" }));
    expect(await screen.findByText("You said you couldn't find it today. Thanks.")).toBeTruthy();
    expect(id in useFoundStore.getState().found).toBe(false);
  });

  it('shows a report sent from elsewhere on the screen without being asked again', () => {
    const id = getAllEntries()[0].id;
    render(<StillThereCard entryId={id} />);
    expect(screen.getByRole('button', { name: 'Saw it today' })).toBeTruthy();

    act(() => {
      useConfirmationsStore.getState().record(id, 'seen');
    });
    expect(screen.queryByRole('button', { name: 'Saw it today' })).toBeNull();
    expect(screen.getByText('You said you saw it today. Thanks.')).toBeTruthy();
  });
});

describe('achievement toast', () => {
  const first = getAchievement('FIRST_FIND')!;
  const land = getAchievement('LAND_COMPLETE')!;

  // The toast runs a timer and a slide; fake timers keep both inside the test.
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  async function earn(showing: string[]) {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    // The test setup already stubs this call, so the spy arrives holding every
    // announcement made earlier in the file. Count from here.
    announce.mockClear();
    render(<AchievementToast />);
    await act(async () => {});
    act(() => {
      useAchievementsStore.setState({ showing });
    });
    return announce;
  }

  it('announces a badge by name', async () => {
    const announce = await earn(['FIRST_FIND']);
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(`Badge unlocked: ${first.title}`);
    announce.mockRestore();
  });

  // One announcement with the words on the toast, rather than three read
  // out one after another over whatever the guest was doing.
  it('announces badges that landed together once, as the toast reads', async () => {
    const announce = await earn(['FIRST_FIND', 'LAND_COMPLETE', 'ATTRACTION_COMPLETE']);
    const words = `3 badges unlocked: ${first.title}, ${land.title} and 1 more`;
    expect(announce).toHaveBeenCalledTimes(1);
    expect(announce).toHaveBeenCalledWith(words);
    expect(screen.getByRole('button', { name: `${words}. Tap to dismiss.` })).toBeTruthy();
    announce.mockRestore();
  });
});

describe('settings', () => {
  /** The height a finger gets: a fixed height, or the least the control can be. */
  const tapHeight = (node: { props: { style?: unknown } }) => {
    const style = StyleSheet.flatten(node.props.style as never) as { height?: number; minHeight?: number };
    return style.height ?? style.minHeight ?? 0;
  };

  it('opens from a labelled gear on Profile with a full-size touch target', () => {
    render(<ProfileScreen />);
    const gear = screen.getByRole('button', { name: 'Settings' });
    const style = StyleSheet.flatten(gear.props.style);
    expect(style.width).toBeGreaterThanOrEqual(44);
    expect(style.height).toBeGreaterThanOrEqual(44);

    fireEvent.press(gear);
    expect(mockNavigate).toHaveBeenCalledWith('Settings');
  });

  it('reads the page title before the gear, so the screen is named first', () => {
    render(<ProfileScreen />);
    const title = screen.getByRole('header', { name: 'Profile' });
    const gear = screen.getByRole('button', { name: 'Settings' });
    const inReadingOrder = screen.getAllByRole(/^(header|button)$/);
    expect(inReadingOrder.indexOf(title)).toBe(0);
    expect(inReadingOrder.indexOf(gear)).toBe(1);
  });

  describe('screen', () => {
    beforeEach(() => {
      // Everything optional switched on, so every control is on the page.
      process.env.EXPO_PUBLIC_FEEDBACK_EMAIL = 'beta@example.com';
      process.env.EXPO_PUBLIC_UNLOCK_ENABLED = 'true';
      useFoundStore.setState({ found: { [getAllEntries()[0].id]: 1 } });
    });

    it('has a labelled Back button and a heading for the page and each section', () => {
      render(<SettingsScreen />);
      expect(tapHeight(screen.getByRole('button', { name: 'Back' }))).toBeGreaterThanOrEqual(44);
      for (const name of ['Settings', 'Appearance', 'Hunting', 'Purchases', 'Backup', 'Feedback', 'About']) {
        expect(screen.getByRole('header', { name })).toBeTruthy();
      }
    });

    it('gives every control a name a screen reader can say', () => {
      render(<SettingsScreen />);
      const names = [
        'Back',
        'System',
        'Day',
        'Night',
        'Unlock every park',
        'Restore purchases',
        'Sync across devices',
        'Export a backup',
        'Import a backup',
        'Send feedback',
        'Show the intro again',
        'Reset found progress',
      ];
      for (const name of names) expect(screen.getByRole('button', { name })).toBeTruthy();
      // Nothing tappable on the page is left out of the list above.
      expect(screen.getAllByRole('button')).toHaveLength(names.length);

      expect(screen.getByRole('switch', { name: 'Hints one at a time' })).toBeTruthy();
      const policy = screen.getByRole('link', { name: 'Privacy policy' });
      expect(policy.props.accessibilityHint).toBe('Opens in your browser');
    });

    it('says which appearance is chosen', () => {
      render(<SettingsScreen />);
      const chosen = ['System', 'Day', 'Night'].map(
        (name) => screen.getByRole('button', { name }).props.accessibilityState.selected
      );
      expect(chosen).toEqual([true, false, false]);
    });

    // The appearance chips are the shared Chip, which sets its own height.
    it('gives the buttons and links that belong to this screen a 44pt touch target', () => {
      render(<SettingsScreen />);
      const own = [
        'Back',
        'Export a backup',
        'Import a backup',
        'Send feedback',
        'Show the intro again',
        'Reset found progress',
      ].map((name) => screen.getByRole('button', { name }));
      for (const control of [...own, screen.getByRole('link', { name: 'Privacy policy' })]) {
        expect(tapHeight(control)).toBeGreaterThanOrEqual(44);
      }
    });
  });
});
