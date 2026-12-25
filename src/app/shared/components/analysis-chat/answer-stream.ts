/**
 * The final answer as the model writes it (engine realtime event `assistantAnswerDelta`):
 *
 *   { llmInvocationId, questionTurnId, round, seq, text, reset, final }
 *
 * `text` is APPENDED to the draft; `reset` drops it (that round turned out to call tools, was held
 * by a gate, or the question escalated); `final` says the answer is saved — the thread's new turn
 * replaces the draft. Pure reducer, so the rules (filter by conversation, ignore stale or repeated
 * pushes, a new question starts a new draft) are unit-tested.
 */

export interface AnswerDeltaEvent {
  llmInvocationId: number;
  questionTurnId?: number | null;
  round?: number | null;
  seq: number;
  text?: string | null;
  reset?: boolean | null;
  final?: boolean | null;
}

export interface AnswerDraft {
  questionTurnId: number | null;
  /** The highest seq applied (pushes of one request arrive in order; a repeat or an older one is ignored). */
  seq: number;
  text: string;
  /** The answer is saved; the draft stays only until the thread shows it. */
  final: boolean;
}

/** Fold one push into the draft of the open conversation. Null = nothing to show. */
export function reduceAnswerDraft(
  draft: AnswerDraft | null,
  ev: AnswerDeltaEvent | null | undefined,
  openId: number | null | undefined,
): AnswerDraft | null {
  if (!ev || !openId || ev.llmInvocationId !== openId || typeof ev.seq !== 'number') return draft;
  const q = ev.questionTurnId ?? null;
  // Another question (or another request of it, whose seq restarts at 1): start over.
  const same = draft !== null && draft.questionTurnId === q && ev.seq > draft.seq;
  const sameQuestionNewRequest =
    draft !== null && draft.questionTurnId === q && ev.seq <= draft.seq;
  if (sameQuestionNewRequest && ev.seq !== 1) return draft; // a stale or repeated push
  const base: AnswerDraft = same ? draft : { questionTurnId: q, seq: 0, text: '', final: false };
  if (ev.reset) return null;
  return {
    questionTurnId: q,
    seq: ev.seq,
    text: base.text + (ev.text ?? ''),
    final: base.final || !!ev.final,
  };
}

/** Whether the draft has anything to show. */
export function draftVisible(draft: AnswerDraft | null): boolean {
  return !!draft && draft.text.trim().length > 0;
}
