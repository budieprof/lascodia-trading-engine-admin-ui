import { describe, expect, it } from 'vitest';

import type { SpotAnalysisFollowUpTurnDto } from '@core/api/api.types';
import { resolveApprovalBody } from '@shared/components/engineer-chat/approval-resolution';

import {
  WORD_REQUIRED_CODE,
  actionStatusLabel,
  approveBlockedByReason,
  confirmationReasonOf,
  approveBlockedByWord,
  batchWordCount,
  batchableCards,
  confirmationWordOf,
} from './card-safety';

const turn = (
  id: number,
  args: Record<string, unknown>,
  status = 'Pending',
): SpotAnalysisFollowUpTurnDto => ({
  id,
  llmInvocationId: 1,
  role: 'ActionProposal',
  content: '',
  toolName: 'call_endpoint',
  toolArgsJson: JSON.stringify(args),
  actionStatus: status,
  createdAtUtc: '2026-12-25T07:00:00Z',
});

const pause = {
  operationId: 'ResearchStudioOperations_SetAdmissions',
  body: { admissionsPaused: true, expectedVersion: 4, reason: 'The disk is filling up' },
  confirmation: {
    word: 'PAUSE',
    why: 'It pauses Research Studio run admissions for every organisation on the platform.',
  },
};

describe('confirmationWordOf (engine AssistantTypedConfirmation, -28)', () => {
  it('reads the word and why a card states', () => {
    expect(confirmationWordOf(JSON.stringify(pause))).toEqual({
      word: 'PAUSE',
      why: pause.confirmation.why,
    });
    expect(WORD_REQUIRED_CODE).toBe('-28');
  });

  it('is null for a card without one, an empty word or unreadable args', () => {
    expect(confirmationWordOf(JSON.stringify({ operationId: 'X' }))).toBeNull();
    expect(confirmationWordOf(JSON.stringify({ confirmation: { word: '  ' } }))).toBeNull();
    expect(confirmationWordOf('{not json')).toBeNull();
    expect(confirmationWordOf(null)).toBeNull();
  });
});

describe('approveBlockedByWord', () => {
  it('blocks until exactly the word is typed (case kept, spaces around ignored)', () => {
    const args = JSON.stringify(pause);
    expect(approveBlockedByWord(args, '')).toBe(true);
    expect(approveBlockedByWord(args, 'pause')).toBe(true);
    expect(approveBlockedByWord(args, ' PAUSE ')).toBe(false);
  });

  it('never blocks a card that states no word', () => {
    expect(approveBlockedByWord(JSON.stringify({ operationId: 'X' }), '')).toBe(false);
  });
});

describe('batch approve and the typed word', () => {
  it('leaves a card that needs a word out of the batch (a batch carries no word)', () => {
    const cards = [turn(1, { operationId: 'A' }), turn(2, pause), turn(3, { operationId: 'B' })];
    expect(batchableCards(cards).map((c) => c.id)).toEqual([1, 3]);
    expect(batchWordCount(cards)).toBe(1);
  });
});

describe('resolveApprovalBody', () => {
  it('sends the typed word only when one was typed', () => {
    expect(resolveApprovalBody({ typedConfirmation: ' PAUSE ' })['typedConfirmation']).toBe(
      'PAUSE',
    );
    expect('typedConfirmation' in resolveApprovalBody({ typedConfirmation: '  ' })).toBe(false);
    expect('typedConfirmation' in resolveApprovalBody({})).toBe(false);
  });
});

describe("D13 research cards (the operator's reason)", () => {
  const open = JSON.stringify({
    operationId: 'AlphaLab_Open',
    confirmation: {
      why: 'It opens a laboratory investigation.',
      reasonRequired: true,
      reasonMin: 5,
    },
  });

  it('reads the reason rule and blocks until it is long enough', () => {
    expect(confirmationReasonOf(open)).toEqual({ min: 5 });
    expect(approveBlockedByReason(open, 'why')).toBe(true);
    expect(approveBlockedByReason(open, '  campaign 12 returned nothing  ')).toBe(false);
    expect(approveBlockedByReason(JSON.stringify({ operationId: 'X' }), '')).toBe(false);
    expect(confirmationWordOf(open)).toBeNull();
  });

  it('keeps a reason card out of batch approve', () => {
    expect(
      batchableCards([turn(1, { operationId: 'A' }), turn(2, JSON.parse(open))]).map((c) => c.id),
    ).toEqual([1]);
  });
});

describe('actionStatusLabel (engine AccessOutcome)', () => {
  it('reads an access decision as what happened, never as Failed', () => {
    expect(actionStatusLabel('SentForApproval')).toBe('Sent for approval');
    expect(actionStatusLabel('NeedsStepUp')).toBe('Needs step-up — finish on the page');
    expect(actionStatusLabel('Failed')).toBe('Failed');
  });
});
