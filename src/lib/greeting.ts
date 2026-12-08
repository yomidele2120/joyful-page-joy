// The Christmas greeting pop-up shows once a day per browser, during the festive dates only.
const LAGOS_OFFSET_MS = 60 * 60_000;
export const GREETING_KEY = 'ithub_season_greeting';

/** Today's date in Lagos as YYYY-MM-DD. */
export const lagosDay = (now: number = Date.now()) => new Date(now + LAGOS_OFFSET_MS).toISOString().slice(0, 10);

/** True when the greeting has not been shown yet today. `lastShown` is what was stored last time (or null). */
export const greetingDue = (lastShown: string | null, now: number = Date.now()) => lastShown !== lagosDay(now);
