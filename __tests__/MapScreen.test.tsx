import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import MapScreen from '../src/screens/MapScreen';
import EntryCard from '../src/components/EntryCard';
import { getAllEntries, getParksSummary } from '../src/data/query';
import { groupBySpot, sortByDistance, Spot, spotKey, WALKING_RANGE_METERS } from '../src/lib/geo';
import { describeSpot, pinnedLine } from '../src/lib/spots';
import { useFoundStore } from '../src/store/useFoundStore';
import { challengeEntries, getChallenge, getChallenges, sharedParkId } from '../src/data/challenges';

const mockNavigate = jest.fn();
const mockSetParams = jest.fn();
let mockRouteParams: { focusEntryId?: string; challengeId?: string; locate?: boolean } = {};
// Jest stands every image in with the same value, so name the two pins apart.
jest.mock('../assets/pins/pin-found.png', () => 'pin-found');
jest.mock('../assets/pins/pin-unfound.png', () => 'pin-unfound');
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, setParams: mockSetParams }),
  useRoute: () => ({ params: mockRouteParams }),
}));

const mockPosition = { latitude: 0, longitude: 0 };
jest.mock('expo-location', () => ({
  Accuracy: { Balanced: 3 },
  requestForegroundPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { ...mockPosition } })),
}));

let mockNetwork = { isConnected: true, isInternetReachable: true };
const mockNetworkListeners: Array<(state: typeof mockNetwork) => void> = [];
jest.mock('expo-network', () => ({
  getNetworkStateAsync: jest.fn(async () => mockNetwork),
  addNetworkStateListener: jest.fn((listener: (state: typeof mockNetwork) => void) => {
    mockNetworkListeners.push(listener);
    return { remove: () => mockNetworkListeners.splice(mockNetworkListeners.indexOf(listener), 1) };
  }),
}));

// The park with the most pins, selected through the picker if it is not the default.
const parks = getParksSummary();
const park = [...parks]
  .map((p) => ({ ...p, pinned: getAllEntries().filter((e) => e.parkId === p.parkId && e.coordinates).length }))
  .sort((a, b) => b.pinned - a.pinned)[0];
const visible = getAllEntries().filter((e) => e.parkId === park.parkId);
const pinned = visible.filter((e) => e.coordinates);
const unpinned = visible.filter((e) => !e.coordinates);
// Stand on a pin that does not already lead in source order, so a list that
// merely kept source order would fail the ordering assertions below.
const standingOn =
  [...pinned].reverse().find((e) => sortByDistance(pinned, e.coordinates!)[0].item.id !== pinned[0].id) ?? pinned[0];
const origin = standingOn.coordinates!;
const sorted = sortByDistance(pinned, origin);
const withinWalk = sorted.filter((n) => n.meters <= WALKING_RANGE_METERS).length;
const title = (entry: (typeof pinned)[number]) => entry.display!.entryTitle!;
// Coordinates are per building, so finds share pins. The busiest pin in the
// park stands for a shared one, and any pin with a single find for the rest.
const spots = groupBySpot(pinned);
const shared = [...spots].sort((a, b) => b.items.length - a.items.length)[0];
const lone = spots.find((s) => s.items.length === 1)!;
const CLOSE_SPOT = "Close this pin's finds";
const { mockShowCallout } = jest.requireMock('react-native-maps') as { mockShowCallout: jest.Mock };

/** The pin drawn for a spot. */
function markerAt(spot: Spot<(typeof pinned)[number]>) {
  return screen.getAllByTestId('map-marker').find((m) => spotKey(m.props.coordinate) === spot.key)!;
}

const foundAll = (entries: typeof pinned) => Object.fromEntries(entries.map((e) => [e.id, 1]));

/** Ids of the entry cards under the map, in render order. */
function listedIds() {
  return screen.UNSAFE_getAllByType(EntryCard).map((card) => card.props.entry.id as string);
}

/** The park, land and attraction line a card shows when it is asked to say where it is. */
const placeLine = (entry: (typeof pinned)[number]) =>
  [entry.display?.parkName, entry.display?.landName, entry.display?.attractionName].filter(Boolean).join(' · ');

/** Accessibility labels of the entry cards under the map, in render order. */
function cardLabels() {
  return screen
    .getAllByRole('button')
    .map((b) => (b.props.accessibilityLabel ?? b.props['aria-label']) as unknown)
    .filter((l): l is string => typeof l === 'string' && /, (Right here|[^,]* walk|[^,]* away|No pin yet), /.test(l));
}

function renderPark() {
  render(<MapScreen />);
  if (park.parkId !== parks[0].parkId) fireEvent.press(screen.getByText(park.parkName));
}

beforeAll(async () => {
  await useFoundStore.persist.rehydrate();
});

beforeEach(() => {
  mockNavigate.mockClear();
  mockSetParams.mockClear();
  mockShowCallout.mockClear();
  mockRouteParams = {};
  mockNetwork = { isConnected: true, isInternetReachable: true };
  useFoundStore.setState({ found: {} });
  mockPosition.latitude = origin.latitude;
  mockPosition.longitude = origin.longitude;
});

describe('MapScreen', () => {
  it('draws one pin per spot, counts both truthfully, and lists the rest under the map', () => {
    expect(pinned.length).toBeGreaterThan(0);
    expect(spots.length).toBeLessThan(pinned.length);
    renderPark();
    expect(screen.getAllByTestId('map-marker')).toHaveLength(spots.length);
    expect(screen.getByText(new RegExp(`^${pinned.length} finds on ${spots.length} pins`))).toBeTruthy();
    if (unpinned.length > 0) {
      expect(screen.getAllByText(unpinned[0].display!.entryTitle!).length).toBeGreaterThan(0);
    }
  });

  it('shows a key for the two pins', () => {
    renderPark();
    expect(screen.getByLabelText('Map key: a pin with a check mark is found, a pin with a dot is not found')).toBeTruthy();
  });

  it('sorts the list closest first once it knows where you are', async () => {
    renderPark();
    expect(screen.queryByText('Closest to you')).toBeNull();

    fireEvent.press(screen.getByLabelText('Show my location'));
    expect(await screen.findByText('Closest to you')).toBeTruthy();
    expect(screen.getByText(withinWalk === 0 ? 'None within a walk' : `${withinWalk} within a walk`)).toBeTruthy();
    // Closest first: the pin we stand on leads with no distance to walk, and
    // the next-nearest pin follows it.
    const cards = cardLabels();
    expect(cards[0].startsWith(`${title(sorted[0].item)}, Right here, `)).toBe(true);
    if (sorted.length > 1) expect(cards[1].startsWith(title(sorted[1].item))).toBe(true);
  });
});

describe('MapScreen pins that hold several finds', () => {
  const copy = describeSpot(shared.items, 0);

  it('has a shared pin and a lone pin to test with', () => {
    expect(shared.items.length).toBeGreaterThan(1);
    expect(lone).toBeDefined();
  });

  it('leaves a pin with one find as it was: its label opens the find', () => {
    const only = lone.items[0];
    renderPark();
    const marker = markerAt(lone);
    expect(marker.props.title).toBe(title(only));
    expect(marker.props.description).toBe(only.display!.attractionName);
    fireEvent(marker, 'calloutPress');
    expect(mockNavigate).toHaveBeenCalledWith('EntryDetail', { entryId: only.id });
    expect(screen.queryByRole('button', { name: CLOSE_SPOT })).toBeNull();
  });

  it('labels a shared pin with the place and how much of it is found', () => {
    useFoundStore.setState({ found: { [shared.items[0].id]: 1 } });
    renderPark();
    const marker = markerAt(shared);
    const detail = `${shared.items.length} finds here, 1 found`;
    expect(marker.props.title).toBe(copy.title);
    expect(marker.props.description).toBe(detail);
    expect(marker.props.accessibilityLabel).toBe(`${copy.title}, ${detail}`);
  });

  it('turns a shared pin the found color only once every find on it is found', () => {
    const loneFound = { [lone.items[0].id]: 1 };
    useFoundStore.setState({ found: { ...foundAll(shared.items.slice(1)), ...loneFound } });
    renderPark();
    const foundImage = markerAt(lone).props.image;
    expect(markerAt(shared).props.image).not.toEqual(foundImage);

    // A block body: the persisted store's setState hands back a promise,
    // which act would otherwise take for async work.
    act(() => {
      useFoundStore.setState({ found: { ...foundAll(shared.items), ...loneFound } });
    });
    expect(markerAt(shared).props.image).toEqual(foundImage);
  });

  it("lists a shared pin's finds under the map when its label is pressed, until closed", () => {
    const announce = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    renderPark();
    fireEvent(markerAt(shared), 'calloutPress');
    // A shared label has no single find to open.
    expect(mockNavigate).not.toHaveBeenCalled();
    expect(screen.getByRole('header', { name: copy.title })).toBeTruthy();
    expect(screen.getByText(copy.detail)).toBeTruthy();
    expect(screen.queryByText(new RegExp(`^${pinned.length} finds on`))).toBeNull();
    expect(announce).toHaveBeenCalledWith(expect.stringContaining(copy.title));
    // The rows are this pin's finds and nothing else, in the order they came.
    // The list is virtualized, so only the first few are mounted.
    const listed = listedIds();
    expect(listed.length).toBeGreaterThan(1);
    expect(listed).toEqual(shared.items.slice(0, listed.length).map((e) => e.id));

    // Each row opens its find, as the other lists under the map do.
    fireEvent.press(screen.getAllByText(title(shared.items[0]))[0]);
    expect(mockNavigate).toHaveBeenCalledWith('EntryDetail', { entryId: shared.items[0].id });

    fireEvent.press(screen.getByRole('button', { name: CLOSE_SPOT }));
    expect(screen.queryByRole('header', { name: copy.title })).toBeNull();
    expect(screen.getByText(new RegExp(`^${pinned.length} finds on`))).toBeTruthy();
    announce.mockRestore();
  });

  it('says where each find is only when the header does not already name the attraction', () => {
    // The header of the busiest pin names its attraction, so its rows skip the place line.
    expect(copy.oneAttraction).toBe(true);
    renderPark();
    fireEvent(markerAt(shared), 'calloutPress');
    expect(screen.queryByText(placeLine(shared.items[0]))).toBeNull();
    screen.unmount();

    // A pin whose finds belong to different attractions is named for the land,
    // so each row says which attraction it is in.
    const byPark = parks.map((p) => groupBySpot(getAllEntries().filter((e) => e.parkId === p.parkId)));
    const mixed = byPark.flat().find((s) => s.items.length > 1 && !describeSpot(s.items, 0).oneAttraction)!;
    expect(mixed).toBeDefined();
    const mixedPark = parks.find((p) => p.parkId === mixed.items[0].parkId)!;
    render(<MapScreen />);
    if (mixedPark.parkId !== parks[0].parkId) fireEvent.press(screen.getByText(mixedPark.parkName));
    fireEvent(markerAt(mixed), 'calloutPress');
    expect(screen.getByRole('header', { name: describeSpot(mixed.items, 0).title })).toBeTruthy();
    expect(listedIds()).toEqual(mixed.items.slice(0, listedIds().length).map((e) => e.id));
    expect(screen.getAllByText(placeLine(mixed.items[0])).length).toBeGreaterThan(0);
  });

  it('puts the list away when another park is picked', () => {
    renderPark();
    fireEvent(markerAt(shared), 'calloutPress');
    expect(screen.getByRole('button', { name: CLOSE_SPOT })).toBeTruthy();
    fireEvent.press(screen.getByText(parks.find((p) => p.parkId !== park.parkId)!.parkName));
    expect(screen.queryByRole('button', { name: CLOSE_SPOT })).toBeNull();
  });

  it('gives way to the closest-first list on locating, and returns to it when closed', async () => {
    renderPark();
    fireEvent(markerAt(shared), 'calloutPress');
    fireEvent.press(screen.getByLabelText('Show my location'));
    expect(await screen.findByText('Closest to you')).toBeTruthy();
    expect(screen.queryByRole('button', { name: CLOSE_SPOT })).toBeNull();

    fireEvent(markerAt(shared), 'calloutPress');
    expect(screen.queryByText('Closest to you')).toBeNull();
    expect(screen.getByRole('header', { name: copy.title })).toBeTruthy();
    fireEvent.press(screen.getByRole('button', { name: CLOSE_SPOT }));
    expect(screen.getByText('Closest to you')).toBeTruthy();
  });
});

describe('MapScreen opened from a find', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
    // One test below gives setParams something to do; the rest expect it idle.
    mockSetParams.mockReset();
  });

  it("selects the pin that holds the find, opens its label, and lists what shares it", () => {
    const copy = describeSpot(shared.items, 0);
    // Not the first find on the pin, so a lookup by the pin's first find would miss it.
    const entry = shared.items[shared.items.length - 1];
    mockRouteParams = { focusEntryId: entry.id };
    render(<MapScreen />);
    expect(screen.getByRole('header', { name: copy.title })).toBeTruthy();
    expect(screen.getByText(copy.detail)).toBeTruthy();
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(mockShowCallout).toHaveBeenCalledTimes(1);
    expect(spotKey(mockShowCallout.mock.calls[0][0])).toBe(shared.key);

    // Closing drops the request too, so "See on map" for the same find works again.
    fireEvent.press(screen.getByRole('button', { name: CLOSE_SPOT }));
    expect(mockSetParams).toHaveBeenCalledWith({ focusEntryId: undefined });
    expect(screen.queryByRole('header', { name: copy.title })).toBeNull();
  });

  it('brings the pin of a find back when "See on map" is asked again after another pin was opened', () => {
    // The navigator keeps a param until something changes it. Stand in for
    // that here, so asking twice for one find looks the way it does in the app.
    mockSetParams.mockImplementation((next: typeof mockRouteParams) => {
      mockRouteParams = { ...mockRouteParams, ...next };
    });
    const entry = shared.items[0];
    const other = spots.find((s) => s.items.length > 1 && s.key !== shared.key)!;
    expect(other).toBeDefined();
    mockRouteParams = { focusEntryId: entry.id };
    render(<MapScreen />);
    expect(listedIds()[0]).toBe(entry.id);

    fireEvent(markerAt(other), 'calloutPress');
    expect(listedIds()[0]).toBe(other.items[0].id);

    // Back on the find, "See on map" again: the same request as before.
    mockRouteParams = { ...mockRouteParams, focusEntryId: entry.id };
    screen.rerender(<MapScreen />);
    expect(listedIds()[0]).toBe(entry.id);
  });

  it('brings the pin of a find back when "See on map" is asked again after locating', async () => {
    mockSetParams.mockImplementation((next: typeof mockRouteParams) => {
      mockRouteParams = { ...mockRouteParams, ...next };
    });
    const entry = shared.items[0];
    mockRouteParams = { focusEntryId: entry.id };
    render(<MapScreen />);
    expect(listedIds()[0]).toBe(entry.id);

    // Locating puts the pin's list away for the closest-first one. The park
    // does not change, so nothing else has cleared the request.
    fireEvent.press(screen.getByLabelText('Show my location'));
    expect(await screen.findByText('Closest to you')).toBeTruthy();
    expect(screen.queryByRole('button', { name: CLOSE_SPOT })).toBeNull();

    // Back on the find, "See on map" again: the same request as before.
    mockRouteParams = { ...mockRouteParams, focusEntryId: entry.id };
    screen.rerender(<MapScreen />);
    expect(screen.getByRole('button', { name: CLOSE_SPOT })).toBeTruthy();
    expect(listedIds()[0]).toBe(entry.id);
  });

  it('opens the label of a find with a pin to itself and lists nothing extra', () => {
    mockRouteParams = { focusEntryId: lone.items[0].id };
    render(<MapScreen />);
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(mockShowCallout).toHaveBeenCalledTimes(1);
    expect(spotKey(mockShowCallout.mock.calls[0][0])).toBe(lone.key);
    expect(screen.queryByRole('button', { name: CLOSE_SPOT })).toBeNull();
    expect(screen.getByText(new RegExp(`^${pinned.length} finds on ${spots.length} pins`))).toBeTruthy();
  });
});

describe('MapScreen opened to find you', () => {
  it('locates the guest without a tap and clears the flag', async () => {
    mockRouteParams = { locate: true };
    mockSetParams.mockClear();
    render(<MapScreen />);
    expect(await screen.findByText('Closest to you')).toBeTruthy();
    expect(mockSetParams).toHaveBeenCalledWith({ locate: undefined });
    mockRouteParams = {};
  });
});

describe('MapScreen for a challenge', () => {
  const walts = getChallenge('walts-originals')!;
  const theirs = challengeEntries(walts);

  it("shows only the challenge's finds, pinned and listed, under a banner", () => {
    mockRouteParams = { challengeId: walts.id };
    useFoundStore.setState({ found: { [theirs[0].id]: 1 } });
    render(<MapScreen />);
    // One pin per spot here too, holding only the challenge's finds.
    const theirSpots = groupBySpot(theirs);
    expect(screen.getAllByTestId('map-marker')).toHaveLength(theirSpots.length);
    for (const marker of screen.getAllByTestId('map-marker')) {
      const spot = theirSpots.find((s) => s.key === spotKey(marker.props.coordinate))!;
      if (spot.items.length > 1) expect(marker.props.description).toMatch(new RegExp(`^${spot.items.length} finds here, `));
    }
    expect(screen.getByText(walts.title)).toBeTruthy();
    expect(screen.getByLabelText(new RegExp(`^Showing the ${walts.title} challenge. 1 of ${theirs.length} found`))).toBeTruthy();
  });

  it("lists only the challenge's finds on a shared pin", () => {
    // A challenge with two of its finds on one pin, at a spot that also holds
    // finds the challenge does not ask for.
    const everySpot = groupBySpot(getAllEntries());
    const pick = getChallenges()
      .map((challenge) => {
        const spot = groupBySpot(challengeEntries(challenge)).find(
          (s) => s.items.length > 1 && everySpot.find((all) => all.key === s.key)!.items.length > s.items.length
        );
        return spot ? { challenge, spot } : undefined;
      })
      .find((found) => found !== undefined)!;
    expect(pick).toBeDefined();
    // The challenge opens in its own park when its finds share one, else on every park.
    const inView = challengeEntries(pick.challenge).filter(
      (e) => !sharedParkId(challengeEntries(pick.challenge)) || e.parkId === sharedParkId(challengeEntries(pick.challenge))
    );
    const spot = groupBySpot(inView).find((s) => s.key === pick.spot.key)!;

    mockRouteParams = { challengeId: pick.challenge.id };
    render(<MapScreen />);
    fireEvent(markerAt(spot), 'calloutPress');
    expect(screen.getByText(describeSpot(spot.items, 0).detail)).toBeTruthy();
    expect(listedIds()).toEqual(spot.items.map((e) => e.id).slice(0, listedIds().length));
    expect(listedIds().length).toBeGreaterThan(1);
  });

  it('clears the filter from the banner or by picking a park', () => {
    mockRouteParams = { challengeId: walts.id };
    render(<MapScreen />);
    fireEvent.press(screen.getByRole('button', { name: 'Show all finds' }));
    expect(mockSetParams).toHaveBeenCalledWith({ challengeId: undefined });

    mockSetParams.mockClear();
    fireEvent.press(screen.getByText(parks[parks.length - 1].parkName));
    expect(mockSetParams).toHaveBeenCalledWith({ focusEntryId: undefined, challengeId: undefined });
  });
});

describe('MapScreen without a connection', () => {
  it('says nothing while online', async () => {
    renderPark();
    await screen.findByText(new RegExp(`^${pinnedLine(pinned.length, spots.length)}`));
    expect(screen.queryByText(/You're offline/)).toBeNull();
  });

  it('explains what still works when the phone starts offline', async () => {
    mockNetwork = { isConnected: false, isInternetReachable: false };
    renderPark();
    expect(await screen.findByText(/You're offline/)).toBeTruthy();
    // The pins and the list are still there.
    expect(screen.getAllByTestId('map-marker')).toHaveLength(spots.length);
  });

  it('follows the connection going away and coming back', async () => {
    renderPark();
    await screen.findByText(new RegExp(`^${pinnedLine(pinned.length, spots.length)}`));
    act(() => mockNetworkListeners.forEach((l) => l({ isConnected: false, isInternetReachable: false })));
    expect(await screen.findByText(/You're offline/)).toBeTruthy();
    act(() => mockNetworkListeners.forEach((l) => l({ isConnected: true, isInternetReachable: true })));
    await waitFor(() => expect(screen.queryByText(/You're offline/)).toBeNull());
  });

  it('treats an unknown reachability as online', async () => {
    mockNetwork = { isConnected: true, isInternetReachable: undefined as unknown as boolean };
    renderPark();
    await screen.findByText(new RegExp(`^${pinnedLine(pinned.length, spots.length)}`));
    expect(screen.queryByText(/You're offline/)).toBeNull();
  });
});
