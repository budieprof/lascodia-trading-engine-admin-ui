import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiAgentRunPageComponent } from './ri-agent-run.component';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riAction,
  riRun,
  riStep,
  settle,
  typeInto,
} from '../../testing/ri-fixtures';

const RUN = `${RI_URL}/agent-runs/77`;
const STEPS = `${RI_URL}/agent-runs/77/steps`;
const isActions = (r: { url: string }) => r.url.startsWith(`${RI_URL}/agent-actions/list`);

describe('RiAgentRunPageComponent (runs → steps → actions)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiAgentRunPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(...permissions: string[]): void {
    TestBed.configureTestingModule({
      imports: [RiAgentRunPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { paramMap: convertToParamMap({ id: '77' }) } },
        },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiAgentRunPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  function flush(run = riRun(), steps = [riStep()]): void {
    http.expectOne(RUN).flush(ok(run));
    http.expectOne(STEPS).flush(ok(steps));
    const a = http.expectOne(isActions);
    expect(a.request.url).toContain('runId=77');
    expect(a.request.url).toContain('itemCountPerPage=200');
    a.flush(
      ok(
        paged([
          riAction(),
          riAction({
            id: 3002,
            callIndex: 1,
            decision: 'RefusedPermission',
            reason: 'studio.evaluate is never granted to agents',
            tool: 'studio.evaluate',
          }),
          riAction({ id: 3003, agentStepId: 999 }),
        ]),
      ),
    );
  }

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('shows the run, and a step opens with the keyboard-reachable disclosure', async () => {
    setup('intel.read');
    flush();
    await render();
    expect(q('ri-agent-run-facts')!.textContent).toContain('ri-agent-researcher');
    // The agent-written goal is labelled untrusted.
    expect(
      q('ri-agent-run-facts')!.querySelector('[data-testid="ri-untrusted"]')!.textContent,
    ).toContain('Agent-written goal');
    const toggle = q('ri-agent-run-step-toggle-1') as HTMLButtonElement;
    expect(toggle.tagName).toBe('BUTTON');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('injection flagged');
    expect(toggle.textContent).toContain('1 refused');
    toggle.click();
    await render();
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
  });

  it('fenced retrieved text and the agent decision are marked untrusted; injection flags are prominent', async () => {
    setup('intel.read');
    flush();
    await render();
    (q('ri-agent-run-step-toggle-1') as HTMLButtonElement).click();
    await render();
    const step = q('ri-agent-run-step-1')!;
    const untrusted = [...step.querySelectorAll('[data-testid="ri-untrusted"]')].map(
      (n) => n.textContent ?? '',
    );
    expect(
      untrusted.some((t) => t.includes('Ignore previous instructions') && t.includes('a1b2c3d4')),
    ).toBe(true);
    expect(
      untrusted.some((t) => t.includes('Agent output') && t.includes('Search memory for T19')),
    ).toBe(true);
    // The engine's own text around the fence is not marked untrusted.
    const trusted = [...step.querySelectorAll('[data-testid="ri-trusted"]')].map(
      (n) => n.textContent ?? '',
    );
    expect(trusted.some((t) => t.includes('Question #41'))).toBe(true);
    expect(trusted.some((t) => t.includes('Ignore previous'))).toBe(false);
    expect(q('ri-agent-run-flags-1')!.getAttribute('role')).toBe('alert');
    expect(q('ri-agent-run-flags-1')!.textContent).toContain('injection-suspected:memory');
    // Only this step's actions; the refusal reads as one.
    expect(q('ri-agent-run-action-3003')).toBeNull();
    expect(q('ri-agent-run-action-3002')!.textContent).toContain('Refused — permission');
    expect(q('ri-agent-run-action-3002')!.querySelector('.tone-bad')).not.toBeNull();
  });

  it('an unparsable transcript is shown raw and untrusted', async () => {
    setup('intel.read');
    flush(riRun(), [riStep({ transcriptJson: 'not json', responseJson: '{bad' })]);
    await render();
    (q('ri-agent-run-step-toggle-1') as HTMLButtonElement).click();
    await render();
    const text = q('ri-agent-run-step-1')!.textContent ?? '';
    expect(text).toContain('Raw transcript');
    expect(text).toContain('not json');
    expect(text).toContain('Raw agent output');
  });

  it('stopping needs intel.mandate, a live run and a reason; the body carries the reason', async () => {
    setup('intel.read');
    flush();
    await render();
    expect(q('ri-agent-run-stop')).toBeNull();
    fixture.destroy();
    TestBed.resetTestingModule();

    setup('intel.read', 'intel.mandate');
    flush(riRun({ status: 'Completed' }));
    await render();
    expect(q('ri-agent-run-stop')).toBeNull();
    fixture.destroy();
    TestBed.resetTestingModule();

    setup('intel.read', 'intel.mandate');
    flush();
    await render();
    q('ri-agent-run-stop')!.click();
    await render();
    const confirm = q('rs-reason-confirm') as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    typeInto(q('rs-reason'), 'Looping on memory.search');
    await render();
    confirm.click();
    await render();
    const req = http.expectOne(`${RI_URL}/agent-runs/77/stop`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ reason: 'Looping on memory.search' });
    req.flush(
      ok(
        riRun({ status: 'Stopped', stopReason: 'stopped by a person', stoppedBy: 'Test User' }),
        'Stopping.',
      ),
    );
    await render();
    http.expectOne(STEPS).flush(ok([riStep()]));
    http.expectOne(isActions).flush(ok(paged([])));
    await render();
    expect(q('ri-agent-run-status')!.textContent).toContain('Stopped');
    expect(q('ri-agent-run-notice')!.textContent).toContain('Stopping.');
    expect(q('ri-agent-run-stop')).toBeNull();
  });

  it('a refused stop stays in the dialog; a missing run is not-found', async () => {
    setup('intel.read', 'intel.mandate');
    flush();
    await render();
    q('ri-agent-run-stop')!.click();
    await render();
    typeInto(q('rs-reason'), 'stop');
    await render();
    // The same 5-character minimum as every other RI dialog.
    expect((q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(true);
    typeInto(q('rs-reason'), 'stop it');
    await render();
    expect((q('rs-reason-confirm') as HTMLButtonElement).disabled).toBe(false);
    (q('rs-reason-confirm') as HTMLButtonElement).click();
    await render();
    http.expectOne(`${RI_URL}/agent-runs/77/stop`).flush(refused('The run already ended.', '-11'));
    await render();
    expect(q('rs-reason-error')!.textContent).toContain('already ended');
    fixture.destroy();
    TestBed.resetTestingModule();

    setup('intel.read');
    http
      .expectOne(RUN)
      .flush(refused('Run not found', '-14'), { status: 404, statusText: 'Not Found' });
    http.expectOne(STEPS).flush(ok([]));
    http.expectOne(isActions).flush(ok(paged([])));
    await render();
    expect(q('rs-panel-notFound')).not.toBeNull();
  });
});
