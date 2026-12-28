const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

/**
 * Coarse "how long ago" for freshness labels: today, yesterday, N days ago,
 * N weeks ago, N months ago, over a year ago. Never more precise than a day,
 * because nobody needs to know a sighting was 37 minutes old.
 */
export function relativeTime(when: string | number | Date, now: number = Date.now()): string {
  const then = typeof when === "number" ? when : new Date(when).getTime();
  if (Number.isNaN(then)) return "at some point";
  const elapsed = Math.max(0, now - then);
  if (elapsed < DAY) return "today";
  const days = Math.floor(elapsed / DAY);
  if (days === 1) return "yesterday";
  if (days < 7) return `${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return weeks === 1 ? "a week ago" : `${weeks} weeks ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return months <= 1 ? "a month ago" : `${months} months ago`;
  return "over a year ago";
}

/**
 * True when a moment falls on the guest's own calendar day. Stricter than the
 * "today" above, which covers the last 24 hours: a find marked yesterday
 * afternoon was not seen today.
 */
export function isToday(when: number, now: number = Date.now()): boolean {
  const then = new Date(when);
  const today = new Date(now);
  return (
    then.getFullYear() === today.getFullYear() &&
    then.getMonth() === today.getMonth() &&
    then.getDate() === today.getDate()
  );
}

/** Finer than relativeTime, for "last synced": just now, N minutes ago, N hours ago, then the coarse wording. */
export function syncedAgo(when: number, now: number = Date.now()): string {
  const minutes = Math.floor(Math.max(0, now - when) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return relativeTime(when, now);
}
