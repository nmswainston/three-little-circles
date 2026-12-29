import { SyncData, SyncDoc, Trail, foundFromTrails, isFoundTrail, mergeSyncData, syncDataEqual } from '../src/lib/sync';
import { SyncTransport, runSync } from '../src/lib/syncRun';

const empty = (): SyncData => ({ trails: {}, achievements: { unlocked: [], earnedAt: {}, seen: [] }, reports: {} });
const found = (at: number): Trail => ({ at, marked: at, unmarked: 0 });

/** An in-memory stand-in for the progress_sync table, with updated_at that changes on every write. */
class FakeServer {
  row: { data: unknown; version: number } | null = null;
  reads = 0;
  writes = 0;
  /** Runs once, just before the next write is checked, to simulate another device getting in first. */
  beforeWrite?: () => void;

  transport(): SyncTransport {
    return {
      read: async () => {
        this.reads += 1;
        return this.row ? { data: JSON.parse(JSON.stringify(this.row.data)), updatedAt: `v${this.row.version}` } : null;
      },
      create: async (doc: SyncDoc) => {
        this.fire();
        if (this.row) return 'conflict';
        this.writes += 1;
        this.row = { data: JSON.parse(JSON.stringify(doc)), version: 1 };
        return { updatedAt: 'v1' };
      },
      update: async (doc: SyncDoc, expected: string) => {
        this.fire();
        if (!this.row || `v${this.row.version}` !== expected) return 'conflict';
        this.writes += 1;
        this.row = { data: JSON.parse(JSON.stringify(doc)), version: this.row.version + 1 };
        return { updatedAt: `v${this.row.version}` };
      },
    };
  }

  private fire() {
    const hook = this.beforeWrite;
    this.beforeWrite = undefined;
    hook?.();
  }
}

/** A device: its own progress, and the two functions runSync needs. */
class Device {
  constructor(public data: SyncData = empty()) {}
  sync(server: FakeServer, extra: { maxAttempts?: number } = {}) {
    return runSync({
      transport: server.transport(),
      readLocal: () => this.data,
      writeLocal: (merged) => {
        this.data = mergeSyncData(this.data, merged);
      },
      now: () => 1000,
      ...extra,
    });
  }
  foundIds() {
    return Object.keys(foundFromTrails(this.data.trails)).sort();
  }
}

describe('runSync', () => {
  it('creates the row on a first sync', async () => {
    const server = new FakeServer();
    const phone = new Device({ ...empty(), trails: { a: found(10) } });
    const result = await phone.sync(server);
    expect(result).toMatchObject({ ok: true, wroteServer: true, changedThisDevice: false });
    expect(server.writes).toBe(1);
  });

  it('does not write when nothing changed', async () => {
    const server = new FakeServer();
    const phone = new Device({ ...empty(), trails: { a: found(10) } });
    await phone.sync(server);
    const again = await phone.sync(server);
    expect(again).toMatchObject({ ok: true, wroteServer: false, changedThisDevice: false });
    expect(server.writes).toBe(1);
  });

  it('brings a second device up to date and merges what it already had', async () => {
    const server = new FakeServer();
    const phone = new Device({ ...empty(), trails: { a: found(10) } });
    const tablet = new Device({ ...empty(), trails: { b: found(20) } });
    await phone.sync(server);
    const result = await tablet.sync(server);
    expect(result).toMatchObject({ ok: true, changedThisDevice: true, wroteServer: true });
    expect(tablet.foundIds()).toEqual(['a', 'b']);
    await phone.sync(server);
    expect(phone.foundIds()).toEqual(['a', 'b']);
  });

  it('carries an unmark to the other device instead of undoing it', async () => {
    const server = new FakeServer();
    const phone = new Device({ ...empty(), trails: { a: found(10) } });
    const tablet = new Device();
    await phone.sync(server);
    await tablet.sync(server);
    expect(tablet.foundIds()).toEqual(['a']);

    // The guest unmarks it on the tablet, then syncs both.
    tablet.data = { ...tablet.data, trails: { a: { at: 10, marked: 10, unmarked: 500 } } };
    await tablet.sync(server);
    await phone.sync(server);
    expect(phone.foundIds()).toEqual([]);
    await tablet.sync(server);
    expect(tablet.foundIds()).toEqual([]);
  });

  it('lets a find marked again after an unmark come back everywhere', async () => {
    const server = new FakeServer();
    const phone = new Device({ ...empty(), trails: { a: { at: 10, marked: 10, unmarked: 500 } } });
    const tablet = new Device({ ...empty(), trails: { a: { at: 10, marked: 900, unmarked: 500 } } });
    await phone.sync(server);
    await tablet.sync(server);
    await phone.sync(server);
    expect(phone.foundIds()).toEqual(['a']);
  });

  it('starts over after a conflict and keeps both devices changes', async () => {
    const server = new FakeServer();
    const phone = new Device({ ...empty(), trails: { a: found(10) } });
    const tablet = new Device({ ...empty(), trails: { b: found(20) } });
    await phone.sync(server);

    // Just before the tablet's write is checked, the phone's copy lands on the
    // server with a new find, so the tablet's guard no longer matches.
    server.beforeWrite = () => {
      const row = server.row!;
      const data = row.data as SyncDoc;
      server.row = { data: { ...data, trails: { ...data.trails, c: found(30) } }, version: row.version + 1 };
    };
    const result = await tablet.sync(server);
    expect(result).toMatchObject({ ok: true, wroteServer: true });
    await phone.sync(server);
    expect(tablet.foundIds()).toEqual(['a', 'b', 'c']);
    expect(phone.foundIds()).toEqual(['a', 'b', 'c']);
    expect(server.reads).toBe(4);
  });

  it('gives up with a friendly message if it keeps losing the race', async () => {
    const server = new FakeServer();
    const phone = new Device({ ...empty(), trails: { a: found(10) } });
    await phone.sync(server);
    const transport = server.transport();
    const racing: SyncTransport = { ...transport, update: async () => 'conflict' };
    const result = await runSync({
      transport: racing,
      readLocal: () => ({ ...empty(), trails: { z: found(99) } }),
      writeLocal: () => {},
      maxAttempts: 3,
    });
    expect(result).toMatchObject({ ok: false, reason: 'busy' });
  });

  it('treats a network error as a failure that leaves the device alone', async () => {
    const phone = new Device({ ...empty(), trails: { a: found(10) } });
    const before = phone.data;
    const result = await runSync({
      transport: {
        read: async () => {
          throw new Error('offline');
        },
        create: async () => 'conflict',
        update: async () => 'conflict',
      },
      readLocal: () => phone.data,
      writeLocal: () => {
        throw new Error('should not write');
      },
    });
    expect(result).toMatchObject({ ok: false, reason: 'network' });
    expect(phone.data).toBe(before);
  });

  it('never overwrites a copy from a newer app', async () => {
    const server = new FakeServer();
    server.row = { data: { app: 'three-little-circles', format: 99, trails: {}, achievements: {} }, version: 4 };
    const phone = new Device({ ...empty(), trails: { a: found(10) } });
    const result = await phone.sync(server);
    expect(result).toMatchObject({ ok: false, reason: 'newer' });
    expect(server.writes).toBe(0);
  });

  it('never overwrites a copy it cannot read', async () => {
    const server = new FakeServer();
    server.row = { data: { something: 'else' }, version: 2 };
    const phone = new Device({ ...empty(), trails: { a: found(10) } });
    expect(await phone.sync(server)).toMatchObject({ ok: false, reason: 'damaged' });
    expect(server.writes).toBe(0);
  });

  it('refuses to send a document the server would reject', async () => {
    const server = new FakeServer();
    const trails: Record<string, Trail> = {};
    for (let i = 0; i < 6000; i += 1) trails[`some-fairly-long-entry-id-number-${i}`] = { at: 1760000000000, marked: 1760000000000, unmarked: 1760000100000 };
    const phone = new Device({ ...empty(), trails });
    const outcome = await phone.sync(server);
    expect(outcome).toMatchObject({ ok: false, reason: 'too-big' });
    // The message has to offer something the guest can do in any build.
    expect(outcome).toMatchObject({ message: expect.stringContaining('Backup in Settings can move it to another phone') });
    expect(outcome).toMatchObject({ message: expect.not.stringContaining('support') });
    expect(server.writes).toBe(0);
  });

  it('ends with identical progress on every device, however the syncs interleave', async () => {
    const server = new FakeServer();
    const phone = new Device({ ...empty(), trails: { a: found(10), b: found(11) } });
    const tablet = new Device({ ...empty(), trails: { b: found(5), c: found(12) } });
    const old = new Device({ ...empty(), trails: { a: { at: 10, marked: 10, unmarked: 90 } } });
    for (const d of [phone, tablet, old, phone, old, tablet, phone]) await d.sync(server);
    expect(syncDataEqual(phone.data, tablet.data)).toBe(true);
    expect(syncDataEqual(phone.data, old.data)).toBe(true);
    expect(isFoundTrail(phone.data.trails.a)).toBe(false);
    expect(phone.data.trails.b.at).toBe(5);
  });
});
