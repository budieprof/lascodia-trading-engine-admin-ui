import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { Subject, of, throwError, type Observable } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ApiService } from '@core/api/api.service';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { ChartLabDesignRecordComponent } from './chart-lab-design-record.component';
import { NOT_AVAILABLE_YET, type RecordedDesign } from './design-record.logic';
import { SELECTION, filledDraft } from './testing/design-fixtures';

const DESIGN = (status: string, statusReason: string | null = null) => ({
  summary: { id: 31, status, statusReason, designHash: 'abc123', questionId: 7 },
  checks: [
    { key: 'feasibility', passed: true, detail: 'all available' },
    { key: 'authorship', passed: true, detail: 'authored by a person: Test User' },
    { key: 'agent-review', passed: false, detail: 'not performed: no Designer agent …' },
  ],
});

/** P2-E: every engine call is a stub; nothing leaves the test. */
describe('chart-lab ChartLabDesignRecordComponent', () => {
  let fixture: ComponentFixture<ChartLabDesignRecordComponent>;
  let post: ReturnType<typeof vi.fn>;
  const write = vi.fn(() => {
    throw new Error('the form only posts research-intelligence/designs');
  });
  let emitted: RecordedDesign[];

  function setup(
    grants: string[],
    reply: unknown = { status: true, responseCode: '00', message: 'ok', data: DESIGN('Frozen') },
    questionId: number | null = 7,
  ) {
    post = vi.fn((path: string): Observable<unknown> => {
      if (path !== '/research-intelligence/designs') throw new Error('unexpected POST ' + path);
      return (reply as { subscribe?: unknown })?.subscribe
        ? (reply as Observable<unknown>)
        : of(reply);
    });
    TestBed.configureTestingModule({
      imports: [ChartLabDesignRecordComponent],
      providers: [
        provideAuthWithPermissions(...grants),
        {
          provide: ApiService,
          useValue: { get: write, post, put: write, patch: write, delete: write },
        },
      ],
    });
    fixture = TestBed.createComponent(ChartLabDesignRecordComponent);
    fixture.componentRef.setInput('questionId', questionId);
    fixture.componentRef.setInput('selection', SELECTION);
    emitted = [];
    fixture.componentInstance.recorded.subscribe((r) => emitted.push(r));
    fixture.detectChanges();
  }
  const q = (id: string) =>
    (fixture.nativeElement as HTMLElement).querySelector(
      `[data-testid="${id}"]`,
    ) as HTMLElement | null;
  const click = (id: string) => {
    (q(id) as HTMLButtonElement).click();
    fixture.detectChanges();
  };
  const openFilled = () => {
    click('chart-lab-design-record-open');
    fixture.componentInstance.d = filledDraft();
    fixture.detectChanges();
  };

  afterEach(() => fixture?.destroy());

  it('says "Needs intel.register" without the key, and offers no form', () => {
    setup(['intel.read']);
    expect(q('chart-lab-design-record-needs')!.textContent).toBe('Needs intel.register');
    expect(q('chart-lab-design-record-open')).toBeNull();
  });

  it('asks for a question first when there is none', () => {
    setup(['intel.register'], undefined, null);
    expect(q('chart-lab-design-record-no-question')!.textContent!.trim()).toBe(
      'Record or pick a question first',
    );
    expect(q('chart-lab-design-record-open')).toBeNull();
  });

  it('shows the scope read-only as development data and leaves the hypothesis empty', () => {
    setup(['intel.register']);
    click('chart-lab-design-record-open');
    const fieldset = q('chart-lab-design-scope')!.closest('fieldset')!;
    expect(fieldset.querySelector('legend')!.textContent).toBe(
      'Scope: development data, already seen',
    );
    expect(q('chart-lab-design-scope')!.textContent).toContain(
      'EURUSD · H1 · 2026-11-02 00:00 UTC',
    );
    expect(fieldset.querySelector('input, textarea')).toBeNull();
    expect(fixture.componentInstance.d.mechanism).toBe('');
  });

  it('shows field errors inline before sending and sends nothing', () => {
    setup(['intel.register']);
    click('chart-lab-design-record-open');
    click('chart-lab-design-record-submit');
    expect(q('chart-lab-design-record-problems')).not.toBeNull();
    expect(fixture.nativeElement.textContent).toContain(
      'the hypothesis: why would the effect exist?',
    );
    expect(q('chart-lab-design-record-confirm')).toBeNull();
    expect(post).not.toHaveBeenCalled();
  });

  it('records only after the confirmation, once, and words a Frozen record with its checks', () => {
    setup(['intel.register']);
    openFilled();
    click('chart-lab-design-record-submit');
    expect(post).not.toHaveBeenCalled();
    const body = q('confirm-dialog-body')!.textContent!;
    expect(body).toContain('A Frozen record is final: there is no edit and no delete.');
    expect(body).toContain('runs nothing');
    expect(body).toContain('development data, already seen');
    // The safe button carries the autofocus.
    const safe = (fixture.nativeElement as HTMLElement).querySelector('[data-autofocus]')!;
    expect(safe.textContent!.trim()).toBe('Keep editing');
    click('chart-lab-design-record-confirm');
    expect(post).toHaveBeenCalledTimes(1);
    const [, sent] = post.mock.calls[0];
    expect(sent.questionId).toBe(7);
    expect(sent.design.scope).toEqual({
      symbol: 'EURUSD',
      timeframe: 'H1',
      fromUtc: '2026-11-02T00:00:00.000Z',
      toUtc: '2026-11-09T00:00:00.000Z',
    });
    expect(Object.keys(sent)).toEqual(['questionId', 'design']);
    expect(q('chart-lab-design-record-status')!.textContent).toContain(
      'Frozen: usable for an investigation',
    );
    const checks = q('chart-lab-design-record-checks')!;
    expect(checks.querySelector('[data-key="agent-review"]')!.textContent).toContain(
      'Not passed: no Designer, related-work search or Critic took part.',
    );
    expect(emitted).toEqual([
      { id: 31, status: 'Frozen', statusReason: null, designHash: 'abc123' },
    ]);
    expect(write).not.toHaveBeenCalled();
  });

  it('never assumes Frozen: a Waiting record shows its reason and cannot open an investigation', () => {
    setup(['intel.register'], {
      status: true,
      responseCode: '00',
      message: 'Design #31 was recorded as Waiting: waits for opportunity-stream',
      data: DESIGN('Waiting', 'waits for opportunity-stream — data: missing'),
    });
    openFilled();
    click('chart-lab-design-record-submit');
    click('chart-lab-design-record-confirm');
    expect(q('chart-lab-design-record-status')!.textContent).toContain(
      'This record cannot open an investigation.',
    );
    expect(q('chart-lab-design-record-reason')!.textContent).toBe(
      'waits for opportunity-stream — data: missing',
    );
    expect(emitted[0].status).toBe('Waiting');
  });

  it('disables the button while in flight and never retries on its own', () => {
    const pending = new Subject<unknown>();
    setup(['intel.register'], pending);
    openFilled();
    click('chart-lab-design-record-submit');
    click('chart-lab-design-record-confirm');
    expect((q('chart-lab-design-record-submit') as HTMLButtonElement).disabled).toBe(true);
    fixture.componentInstance.review();
    fixture.componentInstance.send();
    expect(post).toHaveBeenCalledTimes(1);
    pending.error({ status: 0, error: new ProgressEvent('error') });
    fixture.detectChanges();
    expect(q('chart-lab-design-record-refusal')!.getAttribute('data-kind')).toBe('unknown');
    expect(post).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      { status: false, responseCode: '-11', message: 'design: rivals[0].explanation too short' },
      'invalid',
      'design: rivals[0].explanation too short',
    ],
    [
      { status: false, responseCode: '-14', message: 'x' },
      'hidden',
      'This question is hidden from you or does not exist.',
    ],
    [
      { status: false, responseCode: '-403', message: 'Only a person records a design here' },
      'forbidden',
      'Needs intel.register, and only a person records a design: Only a person records a design here',
    ],
    [
      {
        status: false,
        responseCode: '-503',
        message: 'switched off (ResearchDesignOptions:Enabled)',
      },
      'switched-off',
      'Design records are switched off: switched off (ResearchDesignOptions:Enabled)',
    ],
  ])('words the refusal %#', (reply, kind, text) => {
    setup(['intel.register'], reply);
    openFilled();
    click('chart-lab-design-record-submit');
    click('chart-lab-design-record-confirm');
    const r = q('chart-lab-design-record-refusal')!;
    expect(r.getAttribute('data-kind')).toBe(kind);
    expect(r.textContent).toBe(text);
    expect(q('chart-lab-design-record-result')).toBeNull();
    expect(emitted).toEqual([]);
  });

  it('reads a plain 404 as "not available yet" (round 6 route)', () => {
    setup(
      ['intel.register'],
      throwError(() => ({ status: 404, error: '' })),
    );
    openFilled();
    click('chart-lab-design-record-submit');
    click('chart-lab-design-record-confirm');
    expect(q('chart-lab-design-record-refusal')!.textContent).toBe(NOT_AVAILABLE_YET);
  });
});
