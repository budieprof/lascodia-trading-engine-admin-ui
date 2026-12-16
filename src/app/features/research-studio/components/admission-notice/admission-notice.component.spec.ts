import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import type { RunAdmission } from '../../types/ops.types';
import { AdmissionNoticeComponent } from './admission-notice.component';

const T0 = Date.parse('2026-12-16T10:00:00Z');

function deferred(retryAfterSeconds: number | null, requestId: number | null = 5512): RunAdmission {
  return {
    kind: 'deferred',
    requestId,
    retryAfterSeconds,
    retryAtMs: retryAfterSeconds == null ? null : T0 + retryAfterSeconds * 1000,
    message: 'Studio admissions are paused by an operator.',
    idempotencyKey: 'key-123',
  };
}

describe('AdmissionNoticeComponent — the W10 deferral is not a failure', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<AdmissionNoticeComponent>;
  let el: HTMLElement;
  let retries = 0;

  function setup(a: RunAdmission, busy = false): void {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(T0);
    retries = 0;
    TestBed.configureTestingModule({ imports: [AdmissionNoticeComponent] });
    fixture = TestBed.createComponent(AdmissionNoticeComponent);
    fixture.componentRef.setInput('admission', a);
    fixture.componentRef.setInput('busy', busy);
    fixture.componentInstance.retry.subscribe(() => retries++);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const tick = (ms: number) => {
    vi.advanceTimersByTime(ms);
    fixture.detectChanges();
  };

  afterEach(() => {
    fixture?.destroy();
    vi.useRealTimers();
    TestBed.resetTestingModule();
  });

  it('shows the durable request id, the engine message, the idempotency key and a countdown', () => {
    setup(deferred(75));
    expect(q('rs-admission-deferred')).not.toBeNull();
    expect(q('rs-admission-request-id')!.textContent).toContain('#5512');
    expect(q('rs-admission-deferred')!.textContent).toContain('Studio admissions are paused');
    expect(q('rs-admission-deferred')!.textContent).toContain('key-123');
    expect(q('rs-admission-countdown')!.textContent).toContain('Retry in 75 s');
    expect(q('rs-admission-disabled')).toBeNull();
  });

  it('announces in coarse steps (never every second) while the visible countdown ticks', () => {
    setup(deferred(75));
    const live = () => q('rs-admission-live')!.textContent!.trim();
    expect(live()).toBe('Run request deferred. Retry in under 90 seconds.');
    tick(1000);
    expect(q('rs-admission-countdown')!.textContent).toContain('Retry in 74 s');
    expect(live()).toBe('Run request deferred. Retry in under 90 seconds.');
    tick(15_000); // 59 s left
    expect(live()).toBe('Run request deferred. Retry in under 60 seconds.');
    tick(30_000); // 29 s left
    expect(live()).toBe('Run request deferred. Retry in under 30 seconds.');
    tick(20_000); // 9 s left
    expect(live()).toBe('Run request deferred. Retry in under 10 seconds.');
  });

  it('keeps Retry disabled until Retry-After has passed, then emits one retry per click', () => {
    setup(deferred(3));
    const btn = () => q('rs-admission-retry') as HTMLButtonElement;
    expect(btn().disabled).toBe(true);
    expect(btn().textContent).toContain('wait');
    btn().click();
    expect(retries).toBe(0);
    tick(3000);
    expect(btn().disabled).toBe(false);
    expect(q('rs-admission-countdown')!.textContent).toContain('You can retry now');
    expect(q('rs-admission-live')!.textContent).toContain('You can retry the run request now');
    btn().click();
    expect(retries).toBe(1);
  });

  it('offers Retry at once when the engine sent no Retry-After, and says it gave no time', () => {
    setup(deferred(null, null));
    expect(q('rs-admission-request-id')!.textContent).toContain('not given by the engine');
    expect(q('rs-admission-countdown')!.textContent).toContain('did not say when to retry');
    expect((q('rs-admission-retry') as HTMLButtonElement).disabled).toBe(false);
  });

  it('disables Retry while a retry is in flight', () => {
    setup(deferred(null), true);
    const btn = q('rs-admission-retry') as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.textContent).toContain('Retrying');
  });

  it('shows an operator-disabled answer as its own alert, with no retry', () => {
    setup({
      kind: 'disabled',
      message: "Research Studio 'runs' is disabled by a platform operator (migration).",
    });
    expect(q('rs-admission-disabled')!.getAttribute('role')).toBe('alert');
    expect(q('rs-admission-disabled')!.textContent).toContain('migration');
    expect(q('rs-admission-retry')).toBeNull();
    expect(q('rs-admission-deferred')).toBeNull();
  });

  it('renders nothing for a queued or refused answer (the panel says those)', () => {
    setup({ kind: 'queued', runId: 42, message: 'Run queued' });
    expect(el.textContent!.trim()).toBe('');
    fixture.componentRef.setInput('admission', {
      kind: 'refused',
      code: '-11',
      message: 'Oversized plan',
    });
    fixture.detectChanges();
    expect(el.textContent!.trim()).toBe('');
  });
});
