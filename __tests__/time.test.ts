import { isToday, relativeTime } from '../src/lib/time';

const NOW = Date.parse('2026-09-22T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

describe('relativeTime', () => {
  it('never says more than a day of precision', () => {
    expect(relativeTime(NOW, NOW)).toBe('today');
    expect(relativeTime(NOW - 5 * 60 * 1000, NOW)).toBe('today');
    expect(relativeTime(NOW - 23 * 60 * 60 * 1000, NOW)).toBe('today');
  });

  it('counts days, then weeks, then months', () => {
    expect(relativeTime(NOW - DAY, NOW)).toBe('yesterday');
    expect(relativeTime(NOW - 3 * DAY, NOW)).toBe('3 days ago');
    expect(relativeTime(NOW - 7 * DAY, NOW)).toBe('a week ago');
    expect(relativeTime(NOW - 20 * DAY, NOW)).toBe('2 weeks ago');
    expect(relativeTime(NOW - 35 * DAY, NOW)).toBe('a month ago');
    expect(relativeTime(NOW - 100 * DAY, NOW)).toBe('3 months ago');
    expect(relativeTime(NOW - 400 * DAY, NOW)).toBe('over a year ago');
  });

  it('accepts ISO strings and Dates, and treats the future as now', () => {
    expect(relativeTime(new Date(NOW - 2 * DAY).toISOString(), NOW)).toBe('2 days ago');
    expect(relativeTime(new Date(NOW - 2 * DAY), NOW)).toBe('2 days ago');
    expect(relativeTime(NOW + DAY, NOW)).toBe('today');
    expect(relativeTime('not a date', NOW)).toBe('at some point');
  });
});

describe('isToday', () => {
  // Local times on purpose: "today" is the guest's calendar day, not a UTC window.
  const lateEvening = new Date(2026, 8, 22, 23, 50).getTime();

  it('is true for any moment on the same calendar day', () => {
    expect(isToday(lateEvening, lateEvening)).toBe(true);
    expect(isToday(new Date(2026, 8, 22, 0, 5).getTime(), lateEvening)).toBe(true);
  });

  it('is false across midnight, even when less than a day has passed', () => {
    const justAfterMidnight = new Date(2026, 8, 23, 0, 10).getTime();
    expect(relativeTime(lateEvening, justAfterMidnight)).toBe('today');
    expect(isToday(lateEvening, justAfterMidnight)).toBe(false);
    expect(isToday(new Date(2025, 8, 22, 23, 50).getTime(), lateEvening)).toBe(false);
  });

  it('is false for a time that is not a time', () => {
    expect(isToday(Number.NaN, lateEvening)).toBe(false);
  });
});
