/** Shared wording for the full trade inspector. A missing value always gets words, never "", "—" alone or 0. */

export const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export const msOf = (iso: string | null | undefined): number | null => {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
};

/** `2026-10-08 10:00:03 UTC`; "time not recorded" when there is none. */
export function utc(ms: number | null | undefined): string {
  if (!isNum(ms)) return 'time not recorded';
  return (
    new Date(ms)
      .toISOString()
      .replace('T', ' ')
      .replace(/\.\d{3}Z$/, '') + ' UTC'
  );
}

export function price(v: number | null | undefined, decimals = 5): string {
  return isNum(v) ? v.toFixed(decimals) : 'not recorded';
}

export function signed(v: number, decimals: number): string {
  const s = Math.abs(v).toFixed(decimals);
  return (v > 0 ? '+' : v < 0 ? '−' : '±') + s;
}

export function money(v: number, currency: string | null): string {
  return signed(v, 2) + ' ' + (currency || 'in an unknown currency');
}

/** `1h 4m 3s`, `850 ms`. */
export function elapsed(ms: number | null | undefined): string {
  if (!isNum(ms)) return 'not recorded';
  if (ms < 0) return `${ms} ms (clock skew)`;
  if (ms < 1000) return `${Math.round(ms)} ms`;
  let s = Math.round(ms / 1000);
  const d = Math.floor(s / 86400);
  s -= d * 86400;
  const h = Math.floor(s / 3600);
  s -= h * 3600;
  const m = Math.floor(s / 60);
  s -= m * 60;
  return [
    d ? `${d}d` : '',
    h ? `${h}h` : '',
    m ? `${m}m` : '',
    s || (!d && !h && !m) ? `${s}s` : '',
  ]
    .filter(Boolean)
    .join(' ');
}

export function tone(v: number | null | undefined): 'pos' | 'neg' | undefined {
  return isNum(v) && v !== 0 ? (v > 0 ? 'pos' : 'neg') : undefined;
}
