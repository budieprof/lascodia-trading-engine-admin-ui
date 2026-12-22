/**
 * Research kit number and time words (docs/design/research-ui-kit.md §7 "Copy"). Pure: specs drive them. Every number
 * the kit prints goes through one of these so a page never shows a bare figure: a unit, a denominator or "unknown".
 * Nothing here rounds a value the engine sent for a decision — it formats for reading only.
 */

/** The em dash the kit shows for a value the engine did not send. Never 0. */
export const NOT_SENT = '—';

const GROUPED = new Intl.NumberFormat('en-GB', { maximumFractionDigits: 2 });

/** 12,480 · 0.42 · "—" for null / NaN. `digits` fixes the decimals (tabular columns). */
export function num(v: number | null | undefined, digits?: number): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return NOT_SENT;
  if (digits === undefined) return GROUPED.format(v);
  return new Intl.NumberFormat('en-GB', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(v);
}

/** A count with its noun, singular or plural: "1 trial", "3,562 trials", "no trials". */
export function count(n: number | null | undefined, noun: string, plural = `${noun}s`): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return `${NOT_SENT} ${plural}`;
  if (n === 0) return `no ${plural}`;
  return `${num(n)} ${n === 1 ? noun : plural}`;
}

/** "3 of 8" — a part with its denominator; "0 of 0" reads "none". */
export function ofTotal(part: number | null | undefined, total: number | null | undefined): string {
  if (part == null || total == null) return NOT_SENT;
  if (total === 0) return 'none';
  return `${num(part)} of ${num(total)}`;
}

/** A ratio as a percentage with its denominator kept elsewhere: 0/0 is "—" (no cases), never 0 %. */
export function ratioPct(
  part: number | null | undefined,
  total: number | null | undefined,
  digits = 0,
): string {
  if (part == null || total == null || total === 0) return NOT_SENT;
  return `${num((part / total) * 100, digits)} %`;
}

/** An amount in a currency the DTO named: "−1,204.50 USD". Signed with a true minus. */
export function money(
  v: number | null | undefined,
  currency: string | null | undefined,
  digits = 2,
): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return NOT_SENT;
  const text = num(Math.abs(v), digits);
  return `${v < 0 ? '−' : ''}${text}${currency ? ` ${currency}` : ''}`;
}

/** A signed delta with its unit: "+12.4 USD", "−3 %", "±0". */
export function signed(v: number | null | undefined, unit = '', digits?: number): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return NOT_SENT;
  const body = num(Math.abs(v), digits);
  const sign = v > 0 ? '+' : v < 0 ? '−' : '±';
  return `${sign}${body}${unit ? (unit === '%' ? ' %' : ` ${unit}`) : ''}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "22 Dec 2026, 14:05 UTC" — every instant the kit prints is UTC and says so. */
export function utcStamp(iso: string | null | undefined, withTime = true): string {
  if (!iso) return NOT_SENT;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return NOT_SENT;
  const day = `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
  if (!withTime) return day;
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${day}, ${hh}:${mm} UTC`;
}

/** "as of 22 Dec 2026, 14:05 UTC" — the as-of phrase every KPI strip and provenance line ends with. */
export function asOfText(iso: string | null | undefined): string {
  return iso ? `as of ${utcStamp(iso)}` : 'as of: not sent';
}

/** "4 min ago" / "3 h ago" / "2 d ago" relative to `now` (the caller passes the clock; specs pin it). */
export function age(iso: string | null | undefined, now: number = Date.now()): string {
  if (!iso) return NOT_SENT;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return NOT_SENT;
  const s = Math.round((now - t) / 1000);
  if (s < 0) return 'in the future';
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86_400)} d ago`;
}

/** "1 h 04 min", "38 s" — a duration in seconds. */
export function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return NOT_SENT;
  const s = Math.round(seconds);
  if (s < 60) return `${s} s`;
  if (s < 3600) return `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
  return `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min`;
}

/** A content hash shortened for a chip, the full value kept for the tooltip: "9f2c…a1b0". */
export function shortSha(sha: string | null | undefined, keep = 6): string {
  if (!sha) return NOT_SENT;
  const bare = sha.replace(/^sha256:/, '');
  return bare.length <= keep * 2 + 1 ? bare : `${bare.slice(0, keep)}…${bare.slice(-4)}`;
}
