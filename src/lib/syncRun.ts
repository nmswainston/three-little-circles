import { SyncData, SyncDoc, buildSyncDoc, mergeSyncData, parseSyncDoc, syncDataEqual, syncDocFits } from "./sync";

/**
 * One sync pass: read the server copy, merge it with this device, keep the
 * result on both sides. The server and the stores are passed in, so the logic
 * can be tested with no network.
 *
 * Writes are guarded by the row's updated_at. If another device wrote between
 * our read and our write, the write is refused as a conflict, and the pass
 * starts again from a fresh read. Merging is idempotent, so repeating it is
 * always safe.
 */
export type RemoteRow = { data: unknown; updatedAt: string };

export interface SyncTransport {
  /** The signed-in account's row, or null if it has none yet. Throws on a network or server error. */
  read(): Promise<RemoteRow | null>;
  /** Creates the row. Returns "conflict" if one appeared since read(). */
  create(doc: SyncDoc): Promise<{ updatedAt: string } | "conflict">;
  /** Replaces the row only if its updated_at still equals `expected`. Returns "conflict" otherwise. */
  update(doc: SyncDoc, expected: string): Promise<{ updatedAt: string } | "conflict">;
}

export type SyncFailure = "damaged" | "newer" | "too-big" | "busy" | "network";

export type SyncOutcome =
  | { ok: true; updatedAt: string; changedThisDevice: boolean; wroteServer: boolean }
  | { ok: false; reason: SyncFailure; message: string };

export type SyncDeps = {
  transport: SyncTransport;
  /** This device's progress right now. */
  readLocal: () => SyncData;
  /**
   * Applies merged progress to the device. It must merge with whatever the
   * device holds at that moment, not overwrite it, so a find marked while the
   * sync was in flight survives.
   */
  writeLocal: (merged: SyncData) => void;
  now?: () => number;
  /** How many times to start over after a conflict. */
  maxAttempts?: number;
};

export async function runSync(deps: SyncDeps): Promise<SyncOutcome> {
  const { transport, readLocal, writeLocal, now = Date.now, maxAttempts = 4 } = deps;
  let changedThisDevice = false;

  try {
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      const row = await transport.read();
      const local = readLocal();

      let merged = local;
      if (row) {
        const parsed = parseSyncDoc(row.data);
        // Never overwrite a copy we cannot read: it may belong to a newer app.
        if (!parsed.ok) return { ok: false, reason: parsed.reason, message: parsed.message };
        merged = mergeSyncData(local, parsed.data);
        if (!syncDataEqual(merged, local)) {
          writeLocal(merged);
          changedThisDevice = true;
        }
        if (syncDataEqual(merged, parsed.data)) {
          return { ok: true, updatedAt: row.updatedAt, changedThisDevice, wroteServer: false };
        }
      }

      const doc = buildSyncDoc(merged, now());
      if (!syncDocFits(doc)) {
        // Shown on the Sync screen. It names something the guest can do, not a contact the build may not have.
        return {
          ok: false,
          reason: "too-big",
          message: "Your progress is too large to sync. It is still saved on this phone, and Backup in Settings can move it to another phone.",
        };
      }
      const result = row ? await transport.update(doc, row.updatedAt) : await transport.create(doc);
      if (result !== "conflict") {
        return { ok: true, updatedAt: result.updatedAt, changedThisDevice, wroteServer: true };
      }
    }
  } catch {
    return { ok: false, reason: "network", message: "Couldn't reach the server. Your progress is safe on this phone; try again when you're online." };
  }
  return { ok: false, reason: "busy", message: "Another device was syncing at the same time. Try again in a moment." };
}
