/**
 * P2-D · how one overlay's read reads (pure). Hidden is never empty: each state has its own words, and "none in view"
 * is said only after a successful read that returned nothing.
 */
import { HttpErrorResponse } from '@angular/common/http';

import type { ResponseData } from '@core/api/api.types';

import type { ChartLabOverlayId } from '../chart-lab.contracts';

export type OverlayPhase =
  | 'off'
  | 'needs-permission'
  | 'no-window'
  | 'loading'
  | 'ready'
  | 'empty'
  | 'not-on-engine'
  | 'switched-off'
  | 'hidden'
  | 'refused'
  | 'invalid'
  | 'failed';

/** A failure, classified. `final` ones replace what was shown; the rest keep the last rows and say so. */
export interface OverlayFailure {
  phase: Exclude<
    OverlayPhase,
    'off' | 'needs-permission' | 'no-window' | 'loading' | 'ready' | 'empty'
  >;
  message: string;
  final: boolean;
}

function bodyMessage(body: unknown): string {
  if (body && typeof body === 'object') {
    const m = (body as { message?: unknown }).message;
    if (typeof m === 'string' && m.trim()) return m.trim();
  }
  return '';
}

function hasEnvelope(body: unknown): boolean {
  return !!body && typeof body === 'object' && 'responseCode' in (body as object);
}

/** An answered envelope that is not a success. */
export function envelopeFailure(r: ResponseData<unknown> | null | undefined): OverlayFailure {
  const code = r?.responseCode ?? '';
  const msg = (r?.message ?? '').trim();
  if (code === '-503')
    return { phase: 'switched-off', message: msg || 'switched off by the engine', final: true };
  if (code === '-14') return { phase: 'hidden', message: msg, final: true };
  if (code === '-403') return { phase: 'refused', message: msg || 'refused', final: true };
  if (code === '-11') return { phase: 'invalid', message: msg || 'invalid request', final: false };
  return {
    phase: 'failed',
    message: msg || `the engine answered ${code || 'without a code'}`,
    final: false,
  };
}

/** A transport failure (HTTP error or no answer). */
export function transportFailure(err: unknown): OverlayFailure {
  if (err instanceof HttpErrorResponse || (err && typeof err === 'object' && 'status' in err)) {
    const e = err as { status: number; error?: unknown; message?: string };
    if (e.status === 404 && !hasEnvelope(e.error))
      return { phase: 'not-on-engine', message: '', final: true };
    if (e.status === 503)
      return {
        phase: 'switched-off',
        message: bodyMessage(e.error) || 'switched off by the engine',
        final: true,
      };
    if (e.status === 403)
      return { phase: 'refused', message: bodyMessage(e.error) || 'refused', final: true };
    if (hasEnvelope(e.error)) return envelopeFailure(e.error as ResponseData<unknown>);
    return {
      phase: 'failed',
      message: e.status ? `HTTP ${e.status}` : 'the engine did not answer',
      final: false,
    };
  }
  return { phase: 'failed', message: 'the read failed', final: false };
}

export const OVERLAY_TITLES: Record<ChartLabOverlayId, string> = {
  freshness: 'Freshness',
  exposure: 'Exposure ledger',
  'lab-trials': 'Laboratory trials',
};

/** What each overlay is, in ledger words: windows already looked at, never a result. */
export const OVERLAY_HINTS: Record<ChartLabOverlayId, string> = {
  freshness:
    'Research ledger: how much each month of this market has already been looked at (per timeframe and outcome family). Not a result.',
  exposure:
    'Research ledger: windows already looked at on this market, by what looked and how many trials it counted. Not a result.',
  'lab-trials':
    'Research ledger: windows the laboratory has already evaluated here (producer LaboratoryTrial). Not a result.',
};

const NONE_IN_VIEW: Record<ChartLabOverlayId, string> = {
  freshness: 'None in view: the engine sent no freshness bucket for this window.',
  exposure: 'None in view: no exposure recorded for this window.',
  'lab-trials': 'None in view: no laboratory trial recorded for this window.',
};

const ROUTE: Record<ChartLabOverlayId, string> = {
  freshness: 'research-intelligence/freshness',
  exposure: 'research-intelligence/exposure/list',
  'lab-trials': 'research-intelligence/exposure/list',
};

/** The words for an overlay's phase (the status line under its toggle). */
export function phaseText(id: ChartLabOverlayId, phase: OverlayPhase, message = ''): string {
  switch (phase) {
    case 'off':
      return 'Off.';
    case 'needs-permission':
      return 'Needs intel.read: no read made.';
    case 'no-window':
      return message || 'No window in view yet.';
    case 'loading':
      return 'Reading…';
    case 'ready':
      return '';
    case 'empty':
      return NONE_IN_VIEW[id];
    case 'not-on-engine':
      return `Not on this engine: it does not serve ${ROUTE[id]}.`;
    case 'switched-off':
      return `Switched off: ${message}`;
    case 'hidden':
      return `Hidden from you or does not exist${message ? `: ${message}` : '.'}`;
    case 'refused':
      return `Refused: ${message}`;
    case 'invalid':
      return `Invalid request: ${message}`;
    case 'failed':
      return `The read failed: ${message}`;
  }
}

/** A failed refresh that kept the rows already drawn. */
export function staleText(f: OverlayFailure, atUtc: string): string {
  return `Refresh failed (${phaseText('freshness', f.phase, f.message).replace(/\.$/, '')}): still showing the rows read at ${atUtc}.`;
}

/** Times in UTC with the zone written. */
export function fmtUtc(ms: number | null | undefined, withTime = true): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms)) return 'not sent';
  const iso = new Date(ms).toISOString();
  return withTime ? `${iso.slice(0, 10)} ${iso.slice(11, 16)} UTC` : `${iso.slice(0, 10)} UTC`;
}
