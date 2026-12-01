/**
 * US Eastern time → UTC, honouring daylight saving (EST = UTC-5, EDT = UTC-4).
 * Safe to import from client components — no server dependencies.
 */

function easternOffsetHours(at: Date): number {
  const tz = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'shortOffset' })
    .formatToParts(at)
    .find((p) => p.type === 'timeZoneName')?.value ?? 'GMT-5';
  const m = tz.match(/GMT([+-]\d+)/);
  return m ? -parseInt(m[1], 10) : 5;
}

/** dateStr is YYYY-MM-DD; hour may exceed 23 (rolls into the next day). */
export function easternToUtcIso(dateStr: string, hourEt: number, minute = 0): string {
  const [y, mo, d] = dateStr.split('-').map(Number);
  // Guess with EST, then correct using the actual offset at that instant.
  const guess = new Date(Date.UTC(y, mo - 1, d, hourEt + 5, minute));
  const offset = easternOffsetHours(guess);
  return new Date(Date.UTC(y, mo - 1, d, hourEt + offset, minute)).toISOString();
}
