// The Christmas look: on automatically from 1 December to 3 January (Lagos time), off the rest of the year.
// Set VITE_FESTIVE=off to switch it off completely (rebuild and redeploy), or VITE_FESTIVE=on to force it on for a preview.

const LAGOS_OFFSET_MS = 60 * 60_000;

const readFlag = (): string | undefined => (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_FESTIVE;

export function festiveActive(now: number = Date.now(), flag: string | undefined = readFlag()): boolean {
  if (flag === 'off') return false;
  if (flag === 'on') return true;
  const d = new Date(now + LAGOS_OFFSET_MS);
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  return month === 12 || (month === 1 && day <= 3);
}
