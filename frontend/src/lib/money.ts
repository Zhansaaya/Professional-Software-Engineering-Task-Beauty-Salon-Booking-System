/**
 * Convert between a decimal amount typed by a person ("12 000", "12000.5") and integer
 * minor units, using string arithmetic so no floating-point rounding is involved.
 */
export function parseMoneyToMinor(input: string): number | null {
  const cleaned = input.replace(/[\s ]/g, '').replace(',', '.');
  const match = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const major = Number(match[1]);
  const minor = Number((match[2] ?? '').padEnd(2, '0') || '0');
  return major * 100 + minor;
}

export function minorToInput(minor: number): string {
  const major = Math.floor(minor / 100);
  const rest = minor % 100;
  return rest ? `${major}.${String(rest).padStart(2, '0')}` : String(major);
}
