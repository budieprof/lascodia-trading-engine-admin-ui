/**
 * The organisation's assistant allowance (engine `GET assistant/usage`): tokens and model calls
 * used today and this month (UTC) against the limits of its plan / AI add-on (or a platform
 * override), when each resets, and the warning (80%) or limit-reached message. House shows the
 * assistant's engine-wide daily ceilings (`scope: 'global'`, no month).
 */

export interface AssistantUsageWindow {
  window: 'day' | 'month' | string;
  tokensUsed: number;
  tokensLimit?: number | null;
  callsUsed: number;
  callsLimit?: number | null;
  usedFraction: number;
  startedAtUtc?: string | null;
  resetsAtUtc: string;
}

export interface AssistantUsage {
  tenantId: number;
  tier: 'free' | 'ai-add-on' | 'house' | string;
  planName?: string | null;
  scope: 'organisation' | 'global' | string;
  limited: boolean;
  overridden?: boolean | null;
  daily: AssistantUsageWindow;
  monthly?: AssistantUsageWindow | null;
  usedFraction: number;
  warnFraction: number;
  warning: boolean;
  reached: boolean;
  resetsAtUtc?: string | null;
  message?: string | null;
}

export type UsageTone = 'ok' | 'warn' | 'limit';

export function usageTone(
  u: Pick<AssistantUsage, 'reached' | 'warning'> | null | undefined,
): UsageTone {
  if (!u) return 'ok';
  if (u.reached) return 'limit';
  return u.warning ? 'warn' : 'ok';
}

/** 0..100, whole percent, never above 100 for the bar. */
export function percent(fraction: number | null | undefined): number {
  const f = typeof fraction === 'number' && Number.isFinite(fraction) ? fraction : 0;
  return Math.max(0, Math.min(100, Math.floor(f * 100)));
}

const TIER_LABEL: Record<string, string> = {
  free: 'Free allowance',
  'ai-add-on': 'AI add-on',
  house: 'Engine-wide ceilings',
};

export function tierLabel(tier: string | null | undefined): string {
  return TIER_LABEL[tier ?? ''] ?? (tier || 'Allowance');
}

/** "1.2M" / "850k" / "42". */
export function compactNumber(n: number | null | undefined): string {
  const v = typeof n === 'number' && Number.isFinite(n) ? n : 0;
  if (v >= 1_000_000)
    return `${(v / 1_000_000).toFixed(v >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}M`;
  if (v >= 1_000) return `${Math.round(v / 1_000)}k`;
  return String(Math.round(v));
}

/** "tokens 1.2M / 3M · calls 40 / 300" for one window; "no limit" axes say so. */
export function windowText(w: AssistantUsageWindow | null | undefined): string {
  if (!w) return '';
  const tokens = w.tokensLimit
    ? `${compactNumber(w.tokensUsed)} / ${compactNumber(w.tokensLimit)} tokens`
    : `${compactNumber(w.tokensUsed)} tokens (no limit)`;
  const calls = w.callsLimit
    ? `${w.callsUsed} / ${w.callsLimit} calls`
    : `${w.callsUsed} calls (no limit)`;
  return `${tokens} · ${calls}`;
}

/** "resets 00:00 UTC" (today's window) or "resets 1 Dec" (the month's). */
export function resetText(w: AssistantUsageWindow | null | undefined): string {
  if (!w?.resetsAtUtc) return '';
  const at = new Date(w.resetsAtUtc);
  if (Number.isNaN(at.getTime())) return '';
  if (w.window === 'month') {
    const month = at.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' });
    return `resets ${at.getUTCDate()} ${month}`;
  }
  return 'resets 00:00 UTC';
}

/** The window the compact meter shows: the one reached, else the fullest. */
export function headlineWindow(u: AssistantUsage): AssistantUsageWindow {
  const windows = [u.daily, u.monthly].filter((w): w is AssistantUsageWindow => !!w);
  const reached = windows.filter((w) => w.usedFraction >= 1);
  if (reached.length > 0)
    return reached.sort((a, b) => Date.parse(b.resetsAtUtc) - Date.parse(a.resetsAtUtc))[0];
  return windows.sort((a, b) => b.usedFraction - a.usedFraction)[0] ?? u.daily;
}
