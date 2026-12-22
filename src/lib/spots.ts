import { labelOrFallback } from "../data/labels";
import { HiddenMickeyEntry } from "../data/types";

/**
 * Words for a map pin that holds several finds. Pure, so the copy can be
 * tested without a map.
 */

export type SpotDescription = {
  /** The place the finds share: their attraction, else their land, else a count. */
  title: string;
  /** How many finds are here and how many of them are found. */
  detail: string;
  /** True when the title is the one attraction every find here belongs to. */
  oneAttraction: boolean;
};

/** The value every entry gives for `pick`, or undefined when they differ. */
function shared(entries: HiddenMickeyEntry[], pick: (entry: HiddenMickeyEntry) => string): string | undefined {
  const first = entries.length > 0 ? pick(entries[0]) : undefined;
  return entries.every((entry) => pick(entry) === first) ? first : undefined;
}

/** A display name worth showing, or undefined when it is missing or blank. */
const named = (name: string | undefined) => labelOrFallback(name, "") || undefined;

/**
 * Names a spot by what its finds have in common. Ids decide whether they
 * share a place, since two resorts can each have a "Lobby"; the display name
 * is only what gets shown.
 */
export function describeSpot(entries: HiddenMickeyEntry[], found: number): SpotDescription {
  const total = entries.length;
  const attraction = shared(entries, (e) => `${e.parkId}/${e.landId}/${e.attractionId}`)
    ? named(entries[0].display?.attractionName)
    : undefined;
  const land = shared(entries, (e) => `${e.parkId}/${e.landId}`) ? named(entries[0].display?.landName) : undefined;
  const place = attraction ?? land;
  if (!place) {
    // The title is already the count, so the detail does not repeat it.
    return { title: `${total} finds here`, detail: `${found} of ${total} found`, oneAttraction: false };
  }
  const progress = found === 0 ? "none found yet" : found === total ? "all found" : `${found} found`;
  return { title: place, detail: `${total} finds here, ${progress}`, oneAttraction: attraction !== undefined };
}

/**
 * The start of the sentence under the map. Finds that share a building share
 * a pin, so the two are counted apart whenever they differ.
 */
export function pinnedLine(finds: number, pins: number): string {
  if (finds === pins) return `${finds} pinned`;
  return `${finds} finds on ${pins} ${pins === 1 ? "pin" : "pins"}`;
}
