import { describeSpot, pinnedLine } from '../src/lib/spots';
import { HiddenMickeyEntry } from '../src/data/types';

/** Just the fields a spot is named from. */
function find(
  id: string,
  place: { parkId?: string; landId?: string; attractionId?: string; landName?: string; attractionName?: string }
): HiddenMickeyEntry {
  const { parkId = 'park', landId = 'land', attractionId = 'ride', landName = 'Toon Square', attractionName = 'Runaway Train' } = place;
  return { id, parkId, landId, attractionId, display: { landName, attractionName } } as HiddenMickeyEntry;
}

describe('describeSpot', () => {
  it('names the attraction when every find there shares it', () => {
    const spot = describeSpot([find('a', {}), find('b', {}), find('c', {})], 1);
    expect(spot).toEqual({ title: 'Runaway Train', detail: '3 finds here, 1 found', oneAttraction: true });
  });

  it('names the land when the finds belong to different attractions in it', () => {
    const spot = describeSpot(
      [find('a', {}), find('b', { attractionId: 'shop', attractionName: 'Gift Shop' })],
      0
    );
    expect(spot).toEqual({ title: 'Toon Square', detail: '2 finds here, none found yet', oneAttraction: false });
  });

  it('falls back to a count when the finds share neither', () => {
    const spot = describeSpot(
      [find('a', {}), find('b', { landId: 'other', landName: 'Old Town' }), find('c', { landId: 'other', landName: 'Old Town' })],
      2
    );
    expect(spot).toEqual({ title: '3 finds here', detail: '2 of 3 found', oneAttraction: false });
  });

  it('goes by ids, so two lobbies in different lands are not one attraction', () => {
    const spot = describeSpot(
      [
        find('a', { landId: 'lodge', landName: 'The Lodge', attractionId: 'lobby', attractionName: 'Lobby' }),
        find('b', { landId: 'villas', landName: 'The Villas', attractionId: 'lobby', attractionName: 'Lobby' }),
      ],
      0
    );
    expect(spot.title).toBe('2 finds here');
    const parks = describeSpot([find('a', { parkId: 'one' }), find('b', { parkId: 'two' })], 0);
    expect(parks.title).toBe('2 finds here');
  });

  it('skips a name that is missing rather than showing a blank label', () => {
    expect(describeSpot([find('a', { attractionName: ' ' }), find('b', { attractionName: ' ' })], 0).title).toBe('Toon Square');
    expect(
      describeSpot([find('a', { attractionName: '', landName: '' }), find('b', { attractionName: '', landName: '' })], 0).title
    ).toBe('2 finds here');
  });

  it('says when every find at the spot is found', () => {
    expect(describeSpot([find('a', {}), find('b', {})], 2).detail).toBe('2 finds here, all found');
  });
});

describe('pinnedLine', () => {
  it('counts finds and pins apart when finds share a pin', () => {
    expect(pinnedLine(746, 274)).toBe('746 finds on 274 pins');
    expect(pinnedLine(64, 1)).toBe('64 finds on 1 pin');
  });

  it('keeps it short when every find has a pin of its own', () => {
    expect(pinnedLine(5, 5)).toBe('5 pinned');
    expect(pinnedLine(0, 0)).toBe('0 pinned');
  });
});
