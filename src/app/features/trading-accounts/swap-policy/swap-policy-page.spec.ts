import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '@core/api/api.types';
import { NotificationService } from '@core/notifications/notification.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { SwapPolicyPageComponent } from './pages/swap-policy-page.component';
import { SwapPolicyApiService } from './swap-policy-api.service';
import type { AccountSwapPolicy, AccountSwapPolicySuggestion } from './swap-policy.types';

ensureTestBed();

const suggestion: AccountSwapPolicySuggestion = {
  id: 3,
  tradingAccountId: 7,
  suggestedPolicy: 'SwapFree',
  suggestedOverrides: [],
  policyAtDetection: 'Standard',
  summary: 'Every position held across a rollover posted 0 swap',
  positionsCompared: 12,
  status: 'Pending',
  detectedAtUtc: '2026-12-16T08:00:00',
  decidedAtUtc: null,
  decidedBy: null,
  decisionNote: null,
  evidence: [],
};

const row = (over: Partial<AccountSwapPolicy> = {}): AccountSwapPolicy => ({
  tradingAccountId: 7,
  accountName: 'Exness Real9',
  accountLogin: '123',
  brokerServer: 'Exness-MT5Real9',
  brokerName: 'Exness',
  accountType: 'Real',
  isActive: true,
  policy: 'Standard',
  isDefault: true,
  overrides: [],
  note: null,
  sourceSuggestionId: null,
  updatedAtUtc: null,
  updatedBy: null,
  pendingSuggestion: suggestion,
  policyOptions: ['Standard', 'SwapFree', 'Custom'],
  ...over,
});

function apiStub() {
  return {
    list: vi.fn(() => of({ pager: { totalItemCount: 1 }, data: [row()] })),
    get: vi.fn(() => of(row())),
    suggestions: vi.fn(() => of([suggestion])),
    set: vi.fn(() =>
      of({ data: row({ policy: 'SwapFree', isDefault: false }), message: 'Swap policy saved.' }),
    ),
    detect: vi.fn(() =>
      of({
        data: {
          tradingAccountId: 7,
          currentPolicy: 'Standard',
          suggestedPolicy: 'SwapFree',
          suggestedOverrides: [],
          conclusive: true,
          positionsCompared: 12,
          summary: 's',
          fromUtc: '2026-06-01T00:00:00',
          toUtc: '2026-12-16T00:00:00',
          evidence: [],
          outcome: 'Stored',
          suggestionId: 3,
        },
        message: 'A suggestion was stored for an operator to confirm (nothing was applied).',
      }),
    ),
    confirm: vi.fn(() =>
      of({ data: row({ policy: 'SwapFree', pendingSuggestion: null }), message: 'ok' }),
    ),
    dismiss: vi.fn(() => of({ data: true, message: 'dismissed' })),
  };
}

describe('SwapPolicyPageComponent', () => {
  let api: ReturnType<typeof apiStub>;
  let notify: { error: ReturnType<typeof vi.fn>; success: ReturnType<typeof vi.fn> };

  function configure(query: Record<string, string>, ...permissions: string[]): void {
    TestBed.configureTestingModule({
      providers: [
        { provide: SwapPolicyApiService, useValue: api },
        { provide: NotificationService, useValue: notify },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap(query) } },
        },
        provideAuthWithPermissions(...permissions),
      ],
    });
  }

  beforeEach(() => {
    api = apiStub();
    notify = { error: vi.fn(), success: vi.fn() };
  });
  afterEach(() => TestBed.resetTestingModule());

  const page = () => TestBed.runInInjectionContext(() => new SwapPolicyPageComponent());

  it('lists the accounts on open with a nested pending filter when asked', () => {
    configure({}, 'accounts.read');
    const p = page();
    expect(api.list).toHaveBeenCalledWith(1, 50, { pendingOnly: false });
    expect(p.rows()).toHaveLength(1);
    p.setPendingOnly(true);
    expect(api.list).toHaveBeenLastCalledWith(1, 50, { pendingOnly: true });
  });

  it('opens the account named in ?account= with its suggestions', () => {
    configure({ account: '7' }, 'accounts.read');
    const p = page();
    expect(api.get).toHaveBeenCalledWith(7);
    expect(api.suggestions).toHaveBeenCalledWith(7);
    expect(p.selected()?.tradingAccountId).toBe(7);
    expect(p.suggestions()).toEqual([suggestion]);
  });

  it('offers no change without accounts.manage', () => {
    configure({}, 'accounts.read');
    const p = page();
    expect(p.canManage()).toBe(false);
    p.edit(row());
    expect(p.editing()).toBeNull();
    p.select(row());
    p.askDetect();
    expect(p.detectOpen()).toBe(false);
    p.askDecide(suggestion, 'confirm');
    expect(p.deciding()).toBeNull();
  });

  it('saves a valid policy and refuses an invalid Custom one before sending', () => {
    configure({}, 'accounts.read', 'accounts.manage');
    const p = page();
    p.edit(row());
    p.patch({ policy: 'Custom' });
    // Switching to Custom offers one empty row; an empty symbol is refused locally.
    expect(p.draft().overrides).toHaveLength(1);
    expect(p.draftProblem()).toMatch(/symbol/);
    p.save();
    expect(api.set).not.toHaveBeenCalled();

    p.patchOverride(0, { symbol: 'eurusd', swapLong: '-2.5', swapShort: '0' });
    expect(p.draftProblem()).toBeNull();
    p.save();
    expect(api.set).toHaveBeenCalledWith(7, {
      policy: 'Custom',
      overrides: [{ symbol: 'EURUSD', swapLong: -2.5, swapShort: 0 }],
      note: null,
    });
    expect(p.editing()).toBeNull();
    expect(notify.success).toHaveBeenCalledWith('Swap policy saved.');
  });

  it("keeps the editor open with the engine's refusal", () => {
    configure({}, 'accounts.read', 'accounts.manage');
    api.set.mockReturnValueOnce(
      throwError(
        () => new ApiError('-11', 'Overrides apply only to the Custom policy.', {} as never),
      ),
    );
    const p = page();
    p.edit(row());
    p.patch({ policy: 'SwapFree' });
    p.save();
    expect(p.editing()).not.toBeNull();
    expect(p.saveError()).toMatch(/Custom policy/);
  });

  it('runs detection with the bounds and shows the outcome', () => {
    configure({}, 'accounts.read', 'accounts.manage');
    const p = page();
    p.select(row());
    p.askDetect();
    p.lookbackDays.set(0);
    p.detect();
    expect(api.detect).not.toHaveBeenCalled();
    p.lookbackDays.set(90);
    p.detect();
    expect(api.detect).toHaveBeenCalledWith(7, { lookbackDays: 90, minPositions: null });
    expect(p.detectOpen()).toBe(false);
    expect(p.detection()?.data.outcome).toBe('Stored');
  });

  it('confirms and dismisses a suggestion with the note', () => {
    configure({}, 'accounts.read', 'accounts.manage');
    const p = page();
    p.select(row());
    p.askDecide(suggestion, 'confirm');
    p.decisionNote.set(' checked statements ');
    p.decide();
    expect(api.confirm).toHaveBeenCalledWith(7, 3, 'checked statements');
    expect(p.deciding()).toBeNull();

    p.askDecide(suggestion, 'dismiss');
    p.decide();
    expect(api.dismiss).toHaveBeenCalledWith(7, 3, null);
  });

  it('shows a parked approval as pending, not failed', () => {
    configure({}, 'accounts.read', 'accounts.manage');
    api.confirm.mockReturnValueOnce(
      throwError(() => new ApiError('-202-approval', 'Sent for approval', {} as never)),
    );
    const p = page();
    p.select(row());
    p.askDecide(suggestion, 'confirm');
    p.decide();
    expect(notify.error).not.toHaveBeenCalled();
    expect(p.deciding()).toBeNull();
  });
});
