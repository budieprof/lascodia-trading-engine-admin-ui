/**
 * P2-A · recording a chart selection as an RI research question (`POST research-intelligence/questions`, intel.review).
 * Pure: the form's text, the exact body, and every answer worded. Bounds mirror `CreateResearchQuestionCommandValidator`.
 */
import { HttpErrorResponse } from '@angular/common/http';

import type { ResponseData } from '@core/api/api.types';
import { loadErrorMessage } from '@core/api/load-error';
import { routeNotServed } from '@features/research-studio/laboratory/model/lab.logic';
import type { CreateQuestionRequest } from '@features/research-studio/intelligence/types/ri.types';

import type { ChartSelection } from '../chart-lab.contracts';
import { selectionLine, utcText } from './selection';
import {
  SELECTION_DOC_MAX,
  questionBody,
  selectionDocBytes,
  type WritePath,
} from './selection-wire';

export const TITLE_MAX = 400;
export const DECISION_MAX = 4000;
export const STOP_RULE_MAX = 2000;
export const EXPLANATIONS_MAX = 20;
export const EXPLANATION_MAX = 1000;

/** The engine's own sentence about what recording a question with a selection does (shown near Record). */
export const DEVELOPMENT_HISTORY_SENTENCE =
  'Creating a question with a selection records the window as development history you have seen; a later one-time confirmation for that question is refused if its window overlaps the selection on that symbol.';

/** Said when the engine answered the new path but its stored question has no matching selection. */
export const NOT_STORED_TEXT = 'The engine did not store the selection.';

export interface QuestionForm {
  title: string;
  decision: string;
  /** One competing explanation per line. */
  explanations: string;
  stopRule: string;
}

/** The form as it opens: the title from the selection, the rest the operator's to write. */
export function initialForm(s: ChartSelection): QuestionForm {
  return {
    title: `${s.symbol} ${s.timeframe}: what happened ${utcText(s.fromMs)} → ${utcText(s.toMs)}?`,
    decision: '',
    explanations: '',
    stopRule: '',
  };
}

/**
 * The decision text that will be saved. Structured path: the operator's words only. Text path (older or unknown
 * engine): the operator's words, a blank line, then the machine-readable line.
 */
export function decisionText(f: QuestionForm, s: ChartSelection, path: WritePath): string {
  const own = f.decision.trim();
  if (path === 'structured') return own;
  return own ? `${own}\n\n${selectionLine(s)}` : selectionLine(s);
}

export function explanationsOf(f: QuestionForm): string[] {
  return f.explanations
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
}

/** Never a `chart-selection:` key from the client: the new engine adds it itself (and refuses one with `-11`). */
export function identityKeysOf(s: ChartSelection): string[] {
  return [`symbol:${s.symbol}`];
}

/** What stops the form from being sent, worded; empty when it can be. */
export function formProblems(f: QuestionForm, s: ChartSelection, path: WritePath): string[] {
  const out: string[] = [];
  const title = f.title.trim();
  if (!title) out.push('Give the question a title.');
  if (title.length > TITLE_MAX)
    out.push(`The title is ${title.length} characters; at most ${TITLE_MAX}.`);
  if (!f.decision.trim()) out.push('Say what decision this question informs.');
  const d = decisionText(f, s, path).length;
  if (d > DECISION_MAX)
    out.push(
      path === 'text'
        ? `The decision with its selection line is ${d} characters; at most ${DECISION_MAX}.`
        : `The decision is ${d} characters; at most ${DECISION_MAX}.`,
    );
  if (path === 'structured' && selectionDocBytes(s) > SELECTION_DOC_MAX)
    out.push(
      `The selection is larger than the engine's ${SELECTION_DOC_MAX / 1024} KB: shorten its note.`,
    );
  const ex = explanationsOf(f);
  if (ex.length > EXPLANATIONS_MAX)
    out.push(`${ex.length} competing explanations; at most ${EXPLANATIONS_MAX}.`);
  if (ex.some((e) => e.length > EXPLANATION_MAX))
    out.push(`Each competing explanation is at most ${EXPLANATION_MAX} characters.`);
  if (f.stopRule.trim().length > STOP_RULE_MAX)
    out.push(`The stop rule is at most ${STOP_RULE_MAX} characters.`);
  return out;
}

/** The exact `CreateResearchQuestionCommand` body. */
export function createBody(
  f: QuestionForm,
  s: ChartSelection,
  path: WritePath,
): CreateQuestionRequest {
  const ex = explanationsOf(f);
  return questionBody(
    {
      title: f.title.trim(),
      decision: decisionText(f, s, path),
      competingExplanations: ex.length ? ex : null,
      stopRule: f.stopRule.trim() || null,
      priority: 0,
      identityKeys: identityKeysOf(s),
    },
    s,
    path,
  );
}

export type RecordOutcome =
  | { kind: 'recorded'; id: number; text: string }
  | { kind: 'pending'; text: string }
  | { kind: 'invalid'; text: string; fields: string[] }
  | { kind: 'refused'; text: string }
  | { kind: 'off'; text: string }
  | { kind: 'not-on-engine'; text: string }
  | { kind: 'unknown'; text: string };

/** Field errors a `-11` may carry in `data` (a map of field → messages, or a list). */
function fieldErrors(data: unknown): string[] {
  if (Array.isArray(data)) return data.filter((x): x is string => typeof x === 'string');
  if (data && typeof data === 'object')
    return Object.entries(data as Record<string, unknown>).flatMap(([k, v]) =>
      (Array.isArray(v) ? v : [v])
        .filter((m): m is string => typeof m === 'string')
        .map((m) => `${k}: ${m}`),
    );
  return [];
}

/** An answered POST (HTTP 200), the envelope decides. */
export function recordOutcome(r: ResponseData<number> | null | undefined): RecordOutcome {
  const msg = (r?.message ?? '').trim();
  if (r && r.status !== false && typeof r.data === 'number' && r.data > 0)
    return { kind: 'recorded', id: r.data, text: `Recorded as research question #${r.data}.` };
  const code = r?.responseCode ?? null;
  if (code === '-202-approval')
    return {
      kind: 'pending',
      text: 'Sent for approval: the question is recorded once a second person approves it.',
    };
  if (code === '-11' && msg.startsWith('selection.digest-mismatch'))
    return {
      kind: 'invalid',
      text: `The engine computed a different digest for this selection, so nothing was recorded. Capture the selection again before recording. (${msg})`,
      fields: fieldErrors(r?.data),
    };
  if (code === '-11')
    return {
      kind: 'invalid',
      text: `The engine refused the question as invalid; nothing was recorded: ${msg || 'no reason given'}`,
      fields: fieldErrors(r?.data),
    };
  if (code === '-14')
    return {
      kind: 'refused',
      text: `A strategy in this selection is hidden from you or does not exist; nothing was recorded. (${msg || 'not found'})`,
    };
  if (code === '-403' || code === '403')
    return { kind: 'refused', text: `Refused: ${msg || 'you may not record this question.'}` };
  if (code === '-503')
    return {
      kind: 'off',
      text: `Research Intelligence is switched off: ${msg || 'no reason given'}`,
    };
  return { kind: 'refused', text: msg || 'The engine refused the question.' };
}

/** A failed transport. A timeout may have recorded it: never retried, say so. */
export function recordFailure(err: unknown): RecordOutcome {
  if (routeNotServed(err))
    return {
      kind: 'not-on-engine',
      text: 'This engine does not serve Research Intelligence questions.',
    };
  if (err instanceof HttpErrorResponse || (err && typeof err === 'object' && 'status' in err)) {
    const e = err as {
      status?: number;
      error?: { responseCode?: unknown; message?: unknown; data?: unknown };
    };
    const body = e.error && typeof e.error === 'object' ? e.error : null;
    const code = typeof body?.responseCode === 'string' ? body.responseCode : null;
    if (e.status === 503 || code === '-503')
      return {
        kind: 'off',
        text: `Research Intelligence is switched off: ${typeof body?.message === 'string' && body.message ? body.message : 'no reason given'}`,
      };
    if (code === '-202-approval' || code === '-11' || code === '-403' || code === '-14')
      return recordOutcome(body as ResponseData<number>);
    if (e.status === 403)
      return {
        kind: 'refused',
        text: `Refused: ${loadErrorMessage(err, 'you may not record this question.')}`,
      };
    if (e.status === 400)
      return {
        kind: 'invalid',
        text: loadErrorMessage(err, 'The question was refused as invalid.'),
        fields: [],
      };
  }
  return {
    kind: 'unknown',
    text: `Outcome unknown until re-read: the question may already be recorded. Look for it under "Use an existing question" before recording again. (${loadErrorMessage(err, 'no answer')})`,
  };
}
