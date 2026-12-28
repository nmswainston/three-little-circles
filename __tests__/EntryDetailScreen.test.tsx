import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { fireEvent, render, screen, within } from '@testing-library/react-native';
import EntryDetailScreen from '../src/screens/EntryDetailScreen';
import { getAllEntries } from '../src/data/query';
import { getFactsForAttraction } from '../src/data/facts';
import * as query from '../src/data/query';
import type { HiddenMickeyEntry } from '../src/data/types';
import { labelOrFallback } from '../src/data/labels';
import { useFoundStore } from '../src/store/useFoundStore';
import { useSettingsStore } from '../src/store/useSettingsStore';
import { useConfirmationsStore } from '../src/store/useConfirmationsStore';
import { useRecentStore } from '../src/store/useRecentStore';
import * as confirmations from '../src/data/confirmations';

// A find with a scene, a tip, an exact spot, and no orientation, so the
// ladder is the free scene plus two hints: the tip, then the exact spot.
const entry = getAllEntries().find(
  (e) => e.whereToLook.scene && e.whereToLook.exactSpot && e.bestTip && !e.whereToLook.orientation
)!;
// A find with no tip, whose ladder is the scene plus the exact spot alone.
const tipless = getAllEntries().find((e) => !e.bestTip && !e.whereToLook.orientation);

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: jest.fn(), push: jest.fn() }),
  useRoute: () => ({ params: { entryId: mockEntryId } }),
}));
let mockEntryId = '';

// Tests run without the reporting backend configured. The screen reads the
// flag at render time, so a test can flip it on the mocked module.
jest.mock('../src/lib/supabase', () => ({ ...jest.requireActual('../src/lib/supabase'), isSupabaseConfigured: true }));
const reports = jest.requireMock('../src/lib/supabase') as { isSupabaseConfigured: boolean };

// No test here talks to the reporting backend. Each one says what a send
// answers, and can then check that nothing was sent unless a guest asked.
const mockSend = jest.fn();
jest.mock('../src/lib/confirm', () => ({
  sendConfirmation: (...args: unknown[]) => mockSend(...args),
}));

beforeAll(async () => {
  await useFoundStore.persist.rehydrate();
  await useSettingsStore.persist.rehydrate();
  await useConfirmationsStore.persist.rehydrate();
});

beforeEach(() => {
  mockEntryId = entry.id;
  mockNavigate.mockClear();
  mockSend.mockReset();
  reports.isSupabaseConfigured = true;
  useFoundStore.setState({ found: {} });
  useConfirmationsStore.setState({ reported: {} });
  useSettingsStore.getState().setHintMode(true);
});

describe('EntryDetailScreen hints', () => {
  it('shows the scene up front and keeps the tip and exact spot for later', () => {
    render(<EntryDetailScreen />);
    expect(screen.getByText(entry.whereToLook.scene)).toBeTruthy();
    expect(screen.queryByText(entry.bestTip!)).toBeNull();
    expect(screen.queryByText(entry.whereToLook.exactSpot)).toBeNull();
    expect(screen.getByText('0 of 2 hints')).toBeTruthy();
  });

  it('says where hints can be turned off', () => {
    render(<EntryDetailScreen />);
    expect(screen.getByText('One hint at a time. You can turn hints off in Settings, on the Profile tab.')).toBeTruthy();
  });

  it('opens the tip first, then the exact spot', () => {
    render(<EntryDetailScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Show the first hint' }));
    expect(screen.getByText(entry.bestTip!)).toBeTruthy();
    expect(screen.queryByText(entry.whereToLook.exactSpot)).toBeNull();
    expect(screen.getByText('1 of 2 hints')).toBeTruthy();

    fireEvent.press(screen.getByRole('button', { name: 'Show the next hint' }));
    expect(screen.getByText(entry.whereToLook.exactSpot)).toBeTruthy();
    expect(screen.queryByText(/of 2 hints/)).toBeNull();
  });

  it('shows the tip only once, inside where to look', () => {
    useSettingsStore.getState().setHintMode(false);
    render(<EntryDetailScreen />);
    expect(screen.getAllByText(entry.bestTip!)).toHaveLength(1);
    expect(screen.getByText('Tip')).toBeTruthy();
  });

  it('shows everything at once with hints off', () => {
    useSettingsStore.getState().setHintMode(false);
    render(<EntryDetailScreen />);
    expect(screen.getByText(entry.whereToLook.scene)).toBeTruthy();
    expect(screen.getByText(entry.bestTip!)).toBeTruthy();
    expect(screen.getByText(entry.whereToLook.exactSpot)).toBeTruthy();
  });

  it('goes straight from the scene to the exact spot when a find has no tip', () => {
    if (!tipless) return;
    mockEntryId = tipless.id;
    render(<EntryDetailScreen />);
    expect(screen.getByText('0 of 1 hint')).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: 'Show the first hint' }));
    expect(screen.getByText(tipless.whereToLook.exactSpot)).toBeTruthy();
  });
});

const VIEWING_KEYS = ['motion', 'lighting', 'angle', 'crowding', 'distance'] as const;

describe('EntryDetailScreen last viewed', () => {
  it('remembers the find it shows, for the Parks home to pick up from', () => {
    useRecentStore.setState({ lastEntryId: undefined });
    render(<EntryDetailScreen />);
    expect(useRecentStore.getState().lastEntryId).toBe(entry.id);
  });
});

describe('EntryDetailScreen attraction facts', () => {
  const withFacts = getAllEntries().find((e) => getFactsForAttraction(e.parkId, e.landId, e.attractionId).length > 0)!;
  const withoutFacts = getAllEntries().find((e) => getFactsForAttraction(e.parkId, e.landId, e.attractionId).length === 0)!;

  it('shows the history of the attraction under its own header, even with hints on', () => {
    mockEntryId = withFacts.id;
    render(<EntryDetailScreen />);
    const name = labelOrFallback(withFacts.display?.attractionName, 'this attraction');
    expect(screen.getByRole('header', { name: `About ${name}` })).toBeTruthy();
    for (const fact of getFactsForAttraction(withFacts.parkId, withFacts.landId, withFacts.attractionId)) {
      expect(screen.getByText(fact.title)).toBeTruthy();
      expect(screen.getByText(fact.body)).toBeTruthy();
    }
  });

  it('shows no About card at an attraction with no facts', () => {
    mockEntryId = withoutFacts.id;
    render(<EntryDetailScreen />);
    expect(screen.queryByRole('header', { name: /^About / })).toBeNull();
  });
});

describe('EntryDetailScreen accessibility', () => {
  it('marks the title as a header', () => {
    render(<EntryDetailScreen />);
    expect(screen.getByRole('header', { name: labelOrFallback(entry.display?.entryTitle, 'Hidden Find') })).toBeTruthy();
  });

  it('labels the map buttons when the find has a pin', () => {
    const pinned = getAllEntries().find((e) => e.coordinates)!;
    mockEntryId = pinned.id;
    render(<EntryDetailScreen />);
    expect(screen.getByRole('button', { name: 'See on map' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Get directions' })).toBeTruthy();
  });

  it('reads each viewing condition as one labelled tile under a header', () => {
    const detailed = getAllEntries().find((e) => e.viewing && VIEWING_KEYS.some((k) => e.viewing?.[k]))!;
    const key = VIEWING_KEYS.find((k) => detailed.viewing?.[k])!;
    mockEntryId = detailed.id;
    render(<EntryDetailScreen />);
    expect(screen.getByRole('header', { name: 'Viewing conditions' })).toBeTruthy();
    expect(screen.getByLabelText(`${key[0].toUpperCase()}${key.slice(1)}: ${detailed.viewing![key]}`)).toBeTruthy();
  });

  it('says what the key icon means on an access note', () => {
    const gated = getAllEntries().find((e) => e.accessNotes);
    if (!gated) return;
    mockEntryId = gated.id;
    render(<EntryDetailScreen />);
    expect(screen.getByLabelText(`Access note: ${gated.accessNotes}`)).toBeTruthy();
  });
});

const COMMUNITY_NOTE = 'From community reports. Not yet checked in person.';
const DOCUMENTED_NOTE = 'From official park material. Not yet checked in person.';
const CARD_INVITE = "Tell the next guest if it's still here. No account needed.";

// The icon mock renders the glyph name as text. Icons are hidden from
// assistive tech on purpose, since the words beside them already say the same.
const iconIn = (testID: string, name: string) =>
  within(screen.getByTestId(testID)).queryByText(name, { includeHiddenElements: true });

describe('EntryDetailScreen unconfirmed finds', () => {
  const unconfirmed = getAllEntries().find(
    (e) => e.status === 'Unverified' && e.verification === 'Community' && e.confidence && !confirmations.isConfirmed(e)
  )!;
  const documented = getAllEntries().find(
    (e) => e.status === 'Unverified' && e.verification === 'Documented' && e.confidence && !confirmations.isConfirmed(e)
  )!;
  const current = getAllEntries().find((e) => e.status === 'Current')!;

  it('says where an unconfirmed find comes from once, in plain words', () => {
    mockEntryId = unconfirmed.id;
    render(<EntryDetailScreen />);
    expect(screen.getAllByText(COMMUNITY_NOTE)).toHaveLength(1);
    expect(screen.queryByText('Not confirmed yet')).toBeNull();
    expect(screen.queryByText(/No one has confirmed/)).toBeNull();
    expect(screen.queryByText(/Community reported/)).toBeNull();
  });

  it('puts that line near the top, ahead of where to look', () => {
    mockEntryId = unconfirmed.id;
    render(<EntryDetailScreen />);
    const tree = JSON.stringify(screen.toJSON());
    const note = tree.indexOf(COMMUNITY_NOTE);
    expect(note).toBeGreaterThan(-1);
    expect(note).toBeLessThan(tree.indexOf('Where to look'));
    expect(note).toBeLessThan(tree.indexOf('Still there?'));
  });

  it('keeps the warning chip off an unconfirmed find', () => {
    mockEntryId = unconfirmed.id;
    render(<EntryDetailScreen />);
    expect(screen.queryByText('alert-circle-outline', { includeHiddenElements: true })).toBeNull();
    expect(iconIn('unchecked-note', 'people-outline')).toBeTruthy();
  });

  it('leaves the row lower down with the confidence alone', () => {
    mockEntryId = unconfirmed.id;
    render(<EntryDetailScreen />);
    expect(within(screen.getByTestId('provenance')).getByText(`${unconfirmed.confidence} sighting`)).toBeTruthy();
    expect(iconIn('provenance', 'eye-outline')).toBeTruthy();
    expect(iconIn('provenance', 'people-outline')).toBeNull();
  });

  it('names official material as the source when that is where the report came from', () => {
    if (!documented) return;
    mockEntryId = documented.id;
    render(<EntryDetailScreen />);
    expect(screen.getAllByText(DOCUMENTED_NOTE)).toHaveLength(1);
    expect(iconIn('unchecked-note', 'document-text-outline')).toBeTruthy();
    expect(screen.queryByText(/Officially documented/)).toBeNull();
  });

  it('says only that nobody has checked when the source is not known', () => {
    const spy = jest.spyOn(query, 'getEntryById').mockReturnValue({ ...unconfirmed, verification: undefined });
    try {
      render(<EntryDetailScreen />);
      expect(screen.getByText('Not yet checked in person.')).toBeTruthy();
      expect(iconIn('unchecked-note', 'help-circle-outline')).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });

  it('never credits an in-person check while saying nobody has checked', () => {
    // A find sent back for another look keeps the record of its old check.
    // The status wins, so the screen does not say both things at once.
    const spy = jest
      .spyOn(query, 'getEntryById')
      .mockReturnValue({ ...unconfirmed, verification: 'In-person', verifiedAtISO: '2026-03-01T12:00:00.000Z' });
    try {
      render(<EntryDetailScreen />);
      expect(screen.getAllByText('Not yet checked in person.')).toHaveLength(1);
      expect(screen.queryByText(/Confirmed in person/)).toBeNull();
      expect(screen.queryByText('checkmark-circle', { includeHiddenElements: true })).toBeNull();
      expect(within(screen.getByTestId('provenance')).getByText(`${unconfirmed.confidence} sighting`)).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });

  it('leaves the invitation to confirm to the Still there? card', () => {
    mockEntryId = unconfirmed.id;
    render(<EntryDetailScreen />);
    expect(screen.getAllByText(CARD_INVITE)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Saw it today' })).toBeTruthy();
  });

  it('shows no such line on a confirmed find', () => {
    mockEntryId = current.id;
    render(<EntryDetailScreen />);
    expect(screen.queryByTestId('unchecked-note')).toBeNull();
    expect(screen.queryByText(/Not yet checked in person/)).toBeNull();
  });

  it('keeps the line after this device has reported, since only the reports the app ships with count', () => {
    mockEntryId = unconfirmed.id;
    useConfirmationsStore.setState({ reported: { [unconfirmed.id]: { status: 'seen', at: Date.now() } } });
    render(<EntryDetailScreen />);
    expect(screen.getByText(COMMUNITY_NOTE)).toBeTruthy();
  });

  it('keeps the line in a build where reports cannot be sent', () => {
    reports.isSupabaseConfigured = false;
    mockEntryId = unconfirmed.id;
    render(<EntryDetailScreen />);
    expect(screen.getByText(COMMUNITY_NOTE)).toBeTruthy();
  });

  it('drops the line once guest reports confirm the find, and credits the source lower down instead', () => {
    const spy = jest.spyOn(confirmations, 'isConfirmed').mockReturnValue(true);
    try {
      mockEntryId = unconfirmed.id;
      render(<EntryDetailScreen />);
      expect(screen.queryByTestId('unchecked-note')).toBeNull();
      expect(screen.queryByText(/Not yet checked in person/)).toBeNull();
      expect(screen.getAllByText(/Community reported/)).toHaveLength(1);
      expect(iconIn('provenance', 'people-outline')).toBeTruthy();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('EntryDetailScreen status chip', () => {
  const CHIPS = [
    ['Seasonal', 'Seasonal'],
    ['Variable', 'Props move'],
    ['Removed', 'Removed'],
  ] as const;

  it.each(CHIPS)('warns about a %s find, which changes what a guest should do', (status, label) => {
    const spy = jest.spyOn(query, 'getEntryById').mockReturnValue({ ...entry, status });
    try {
      render(<EntryDetailScreen />);
      const chip = screen.getByTestId('status-chip');
      expect(within(chip).getByText(label)).toBeTruthy();
      expect(within(chip).getByText('alert-circle-outline', { includeHiddenElements: true })).toBeTruthy();
      expect(screen.queryByTestId('unchecked-note')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });

  it('shows no chip on a current find', () => {
    const spy = jest.spyOn(query, 'getEntryById').mockReturnValue({ ...entry, status: 'Current' });
    try {
      render(<EntryDetailScreen />);
      expect(screen.queryByTestId('status-chip')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('EntryDetailScreen provenance row', () => {
  const byVerification = (verification: HiddenMickeyEntry['verification']) =>
    getAllEntries().find((e) => e.verification === verification && e.status === 'Current')!;
  const icon = (name: string) => iconIn('provenance', name);

  it('gives an in-person confirmation the checkmark', () => {
    mockEntryId = byVerification('In-person').id;
    render(<EntryDetailScreen />);
    expect(screen.getByText(/Confirmed in person/)).toBeTruthy();
    expect(icon('checkmark-circle')).toBeTruthy();
  });

  it('gives a photo confirmation the checkmark', () => {
    mockEntryId = byVerification('Photo').id;
    render(<EntryDetailScreen />);
    expect(screen.getByText(/Confirmed by photo/)).toBeTruthy();
    expect(icon('checkmark-circle')).toBeTruthy();
  });

  it('marks a community report with people, never a checkmark', () => {
    // No shipped find is both current and community sourced, so borrow one
    // whose status is about the find itself and not about who checked it.
    const seasonal = getAllEntries().find((e) => e.verification === 'Community' && e.status === 'Seasonal')!;
    mockEntryId = seasonal.id;
    render(<EntryDetailScreen />);
    expect(screen.getAllByText(/Community reported/)).toHaveLength(1);
    expect(icon('people-outline')).toBeTruthy();
    expect(icon('checkmark-circle')).toBeNull();
    expect(icon('checkmark')).toBeNull();
  });

  it('marks official documentation with a page, not a checkmark', () => {
    mockEntryId = byVerification('Documented').id;
    render(<EntryDetailScreen />);
    expect(screen.getByText(/Officially documented/)).toBeTruthy();
    expect(icon('document-text-outline')).toBeTruthy();
    expect(icon('checkmark-circle')).toBeNull();
  });

  it('shows a question mark when the verification is unknown', () => {
    const spy = jest.spyOn(query, 'getEntryById').mockReturnValue({ ...entry, status: 'Current', verification: 'Unknown' });
    try {
      render(<EntryDetailScreen />);
      expect(screen.getByText(`${entry.confidence} sighting`)).toBeTruthy();
      expect(icon('help-circle-outline')).toBeTruthy();
      expect(icon('checkmark-circle')).toBeNull();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('EntryDetailScreen photo ask', () => {
  it('offers to send a photo and opens the form for this find', () => {
    render(<EntryDetailScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Send a photo of this find' }));
    expect(mockNavigate).toHaveBeenCalledWith('SubmitSighting', { forEntryId: entry.id });
  });

  it('hides the ask in a build where nothing can be sent', () => {
    reports.isSupabaseConfigured = false;
    render(<EntryDetailScreen />);
    expect(screen.queryByRole('button', { name: 'Send a photo of this find' })).toBeNull();
  });
});

const TELL_OTHERS = "Tell other guests it's still there";
const TOLD_THANKS = 'Thanks. That helps the next guest.';

describe('EntryDetailScreen found and seen', () => {
  const markFound = () => fireEvent.press(screen.getByRole('button', { name: 'Mark as found' }));
  const isFound = () => entry.id in useFoundStore.getState().found;
  const myReport = () => useConfirmationsStore.getState().reported[entry.id];

  it('offers to tell other guests once a find is marked, and sends nothing on its own', () => {
    render(<EntryDetailScreen />);
    expect(screen.queryByRole('button', { name: TELL_OTHERS })).toBeNull();

    markFound();
    expect(screen.getByRole('button', { name: TELL_OTHERS })).toBeTruthy();
    expect(screen.getByText('Nice catch. This counts toward your progress.')).toBeTruthy();
    // Marking found stays on the phone. A report only goes when it is asked for.
    expect(mockSend).not.toHaveBeenCalled();
    expect(myReport()).toBeUndefined();
  });

  it('sends a "seen" report on one tap, says thanks, and the Still there? card shows it at once', async () => {
    mockSend.mockResolvedValue({ ok: true });
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    render(<EntryDetailScreen />);
    markFound();

    fireEvent.press(screen.getByRole('button', { name: TELL_OTHERS }));
    expect(await screen.findByText(TOLD_THANKS)).toBeTruthy();
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend).toHaveBeenCalledWith(entry.id, 'seen');
    expect(myReport()?.status).toBe('seen');
    // jest-expo runs as iOS, which has no live regions, so the thanks is announced.
    expect(announce).toHaveBeenCalledWith(TOLD_THANKS);

    // One report, one record: the offer is gone and the card stops asking.
    expect(screen.queryByRole('button', { name: TELL_OTHERS })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Saw it today' })).toBeNull();
    expect(screen.getByText('You said you saw it today. Thanks.')).toBeTruthy();
    announce.mockRestore();
  });

  it('marks the offer busy and holds the card buttons while the report is in flight', async () => {
    let finish: (value: { ok: true }) => void = () => {};
    mockSend.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<EntryDetailScreen />);
    markFound();

    fireEvent.press(screen.getByRole('button', { name: TELL_OTHERS }));
    expect(screen.getByRole('button', { name: TELL_OTHERS }).props.accessibilityState).toEqual({ busy: true, disabled: true });
    expect(screen.getByRole('button', { name: 'Saw it today' }).props.accessibilityState).toEqual({ busy: true, disabled: true });
    expect(screen.getByRole('button', { name: "Couldn't find it" }).props.accessibilityState).toEqual({ busy: false, disabled: true });

    // A second tap while the first is on its way sends nothing more.
    fireEvent.press(screen.getByRole('button', { name: TELL_OTHERS }));
    expect(mockSend).toHaveBeenCalledTimes(1);

    finish({ ok: true });
    expect(await screen.findByText(TOLD_THANKS)).toBeTruthy();
  });

  it('says so when the report could not be sent, and leaves the offer up to try again', async () => {
    mockSend.mockResolvedValue({ ok: false, message: 'No connection.' });
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => {});
    render(<EntryDetailScreen />);
    markFound();

    fireEvent.press(screen.getByRole('button', { name: TELL_OTHERS }));
    expect(await screen.findByText('No connection.')).toBeTruthy();
    expect(announce).toHaveBeenCalledWith('No connection.');
    expect(screen.queryByText(TOLD_THANKS)).toBeNull();
    expect(myReport()).toBeUndefined();
    // The find stays found, and both ways to report are still there.
    expect(isFound()).toBe(true);
    expect(screen.getByRole('button', { name: TELL_OTHERS }).props.accessibilityState).toEqual({ busy: false, disabled: false });
    expect(screen.getByRole('button', { name: 'Saw it today' })).toBeTruthy();
    announce.mockRestore();
  });

  it('does not offer again on a find this device has already reported on', () => {
    useConfirmationsStore.setState({ reported: { [entry.id]: { status: 'missing', at: Date.now() } } });
    render(<EntryDetailScreen />);
    markFound();
    expect(screen.getByText('Nice catch. This counts toward your progress.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: TELL_OTHERS })).toBeNull();
  });

  it('does not offer on a find marked on an earlier day, when "saw it today" would not be true', () => {
    useFoundStore.setState({ found: { [entry.id]: Date.now() - 2 * 24 * 60 * 60 * 1000 } });
    render(<EntryDetailScreen />);
    expect(screen.getByRole('button', { name: 'Found. Tap to unmark.' })).toBeTruthy();
    expect(screen.getByText('Nice catch. This counts toward your progress.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: TELL_OTHERS })).toBeNull();
    // A guest standing in front of it again can still say so on the card.
    expect(screen.getByRole('button', { name: 'Saw it today' })).toBeTruthy();
  });

  it('does not offer in a build where reports cannot be sent', () => {
    reports.isSupabaseConfigured = false;
    render(<EntryDetailScreen />);
    markFound();
    expect(screen.getByText('Nice catch. This counts toward your progress.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: TELL_OTHERS })).toBeNull();
  });

  it('marks the find found when "Saw it today" is tapped first, and says so', async () => {
    mockSend.mockResolvedValue({ ok: true });
    render(<EntryDetailScreen />);
    expect(isFound()).toBe(false);

    fireEvent.press(screen.getByRole('button', { name: 'Saw it today' }));
    expect(await screen.findByText("You said you saw it today, and it's marked as found. Thanks.")).toBeTruthy();
    expect(isFound()).toBe(true);
    expect(screen.getByRole('button', { name: 'Found. Tap to unmark.' })).toBeTruthy();
    // Already reported, so the line under the button has nothing left to ask.
    expect(screen.queryByRole('button', { name: TELL_OTHERS })).toBeNull();
  });

  it('leaves the find unmarked when "Saw it today" could not be sent', async () => {
    mockSend.mockResolvedValue({ ok: false, message: 'No connection.' });
    render(<EntryDetailScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Saw it today' }));
    expect(await screen.findByText('No connection.')).toBeTruthy();
    expect(isFound()).toBe(false);
    expect(screen.getByRole('button', { name: 'Mark as found' })).toBeTruthy();
  });

  it('never changes the found state from "Couldn\'t find it"', async () => {
    mockSend.mockResolvedValue({ ok: true });
    render(<EntryDetailScreen />);
    fireEvent.press(screen.getByRole('button', { name: "Couldn't find it" }));
    expect(await screen.findByText("You said you couldn't find it today. Thanks.")).toBeTruthy();
    expect(isFound()).toBe(false);

    // And a find marked earlier stays marked when it has since gone missing.
    markFound();
    fireEvent.press(screen.getByRole('button', { name: 'Change your report' }));
    fireEvent.press(screen.getByRole('button', { name: "Couldn't find it" }));
    await screen.findByText("You said you couldn't find it today. Thanks.");
    expect(mockSend).toHaveBeenCalledTimes(2);
    expect(isFound()).toBe(true);
  });

  it('leaves the find unmarked when it is unmarked while the report is on its way', async () => {
    let finish: (value: { ok: true }) => void = () => {};
    mockSend.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<EntryDetailScreen />);
    markFound();
    fireEvent.press(screen.getByRole('button', { name: TELL_OTHERS }));
    fireEvent.press(screen.getByRole('button', { name: 'Found. Tap to unmark.' }));
    expect(isFound()).toBe(false);

    finish({ ok: true });
    // The report still counts, and the guest's last word on found stands.
    expect(await screen.findByText('You said you saw it today. Thanks.')).toBeTruthy();
    expect(myReport()?.status).toBe('seen');
    expect(isFound()).toBe(false);
    expect(screen.getByRole('button', { name: 'Mark as found' })).toBeTruthy();
  });

  it('leaves the find unmarked when it is marked and unmarked while "Saw it today" is on its way', async () => {
    let finish: (value: { ok: true }) => void = () => {};
    mockSend.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    render(<EntryDetailScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Saw it today' }));
    // It starts and ends unmarked, but the guest chose that along the way.
    fireEvent.press(screen.getByRole('button', { name: 'Mark as found' }));
    fireEvent.press(screen.getByRole('button', { name: 'Found. Tap to unmark.' }));
    expect(isFound()).toBe(false);

    finish({ ok: true });
    expect(await screen.findByText('You said you saw it today. Thanks.')).toBeTruthy();
    expect(myReport()?.status).toBe('seen');
    expect(isFound()).toBe(false);
    expect(screen.getByRole('button', { name: 'Mark as found' })).toBeTruthy();
  });

  it('keeps the report when the find is unmarked afterwards', async () => {
    mockSend.mockResolvedValue({ ok: true });
    render(<EntryDetailScreen />);
    markFound();
    fireEvent.press(screen.getByRole('button', { name: TELL_OTHERS }));
    await screen.findByText(TOLD_THANKS);

    fireEvent.press(screen.getByRole('button', { name: 'Found. Tap to unmark.' }));
    expect(isFound()).toBe(false);
    expect(myReport()?.status).toBe('seen');
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(screen.getByText('You said you saw it today. Thanks.')).toBeTruthy();
    expect(screen.getByText('Spotted it? Mark it to add it to your progress.')).toBeTruthy();
  });
});
