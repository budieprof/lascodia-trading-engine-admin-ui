import { describe, expect, it } from 'vitest';

import { draftVisible, reduceAnswerDraft, type AnswerDeltaEvent } from './answer-stream';

const ev = (seq: number, text = '', extra: Partial<AnswerDeltaEvent> = {}): AnswerDeltaEvent => ({
  llmInvocationId: 7,
  questionTurnId: 70,
  round: 1,
  seq,
  text,
  ...extra,
});

describe('reduceAnswerDraft', () => {
  it('appends pieces of the open conversation in order', () => {
    let d = reduceAnswerDraft(null, ev(1, 'Hel'), 7);
    d = reduceAnswerDraft(d, ev(2, 'lo'), 7);
    expect(d?.text).toBe('Hello');
    expect(draftVisible(d)).toBe(true);
  });

  it('ignores other conversations, repeats and stale pushes', () => {
    let d = reduceAnswerDraft(null, ev(1, 'A'), 7);
    expect(reduceAnswerDraft(d, { ...ev(2, 'X'), llmInvocationId: 8 }, 7)).toBe(d);
    expect(reduceAnswerDraft(null, ev(1, 'A'), null)).toBeNull();
    d = reduceAnswerDraft(d, ev(2, 'B'), 7);
    expect(reduceAnswerDraft(d, ev(2, 'B'), 7)?.text).toBe('AB');
  });

  it('a reset drops the draft and a final marks it saved', () => {
    let d = reduceAnswerDraft(null, ev(1, 'Checking…'), 7);
    expect(reduceAnswerDraft(d, ev(2, '', { reset: true }), 7)).toBeNull();
    d = reduceAnswerDraft(d, ev(2, ' done'), 7);
    d = reduceAnswerDraft(d, ev(3, '', { final: true }), 7);
    expect(d?.final).toBe(true);
    expect(d?.text).toBe('Checking… done');
  });

  it('a new question or a new request of the same question starts over', () => {
    let d = reduceAnswerDraft(null, ev(1, 'old'), 7);
    d = reduceAnswerDraft(d, ev(2, ' more'), 7);
    expect(reduceAnswerDraft(d, { ...ev(1, 'new'), questionTurnId: 71 }, 7)?.text).toBe('new');
    expect(reduceAnswerDraft(d, ev(1, 'resumed'), 7)?.text).toBe('resumed');
  });

  it('whitespace alone is not shown', () => {
    expect(draftVisible(reduceAnswerDraft(null, ev(1, '  \n'), 7))).toBe(false);
    expect(draftVisible(null)).toBe(false);
  });
});
