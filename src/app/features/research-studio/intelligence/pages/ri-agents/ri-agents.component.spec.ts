import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
  type TestRequest,
} from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiAgentsPageComponent } from './ri-agents.component';
import {
  RI_URL,
  ok,
  paged,
  refused,
  riAction,
  riIdentity,
  riRun,
  settle,
  typeInto,
} from '../../testing/ri-fixtures';

const isRuns = (r: { url: string }) => r.url.startsWith(`${RI_URL}/agent-runs/list`);
const isActions = (r: { url: string }) => r.url.startsWith(`${RI_URL}/agent-actions/list`);
const IDS = `${RI_URL}/agent-identities`;
const ROLES = `${RI_URL}/agent-roles`;

describe('RiAgentsPageComponent (runs, action audit, identities)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiAgentsPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(): void {
    TestBed.configureTestingModule({
      imports: [RiAgentsPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('intel.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiAgentsPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const within = (section: string, id: string) =>
    q(section)!.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  function flushAll(opts: { roles?: 'ok' | 'missing' } = {}): void {
    http
      .expectOne(isRuns)
      .flush(
        ok({
          ...paged([riRun(), riRun({ id: 78, status: 'Stopped', stopReason: 'budget exhausted' })], 2),
          // Engine gaps/ri: totals over the WHOLE filtered set (here larger than the page, as the engine counts).
          totals: {
            total: 2,
            byStatus: { Running: 1, Stopped: 1 },
            live: 3,
            tokensIn: 12_000,
            tokensOut: 3_000,
            computeSeconds: 90,
            computedAtUtc: '2026-12-23T10:00:00Z',
          },
        }),
      );
    http.expectOne(isActions).flush(
      ok({
        ...paged([
          riAction(),
          riAction({
            id: 3002,
            decision: 'RefusedFreshness',
            reason: 'freshness.spent: 2024-02 is Spent',
            tool: 'studio.run.submit',
          }),
        ]),
        totals: {
          total: 40,
          byDecision: { Executed: 33, RefusedFreshness: 6, RefusedPermission: 1 },
          refused: 7,
          computedAtUtc: '2026-12-23T10:00:00Z',
        },
      }),
    );
    http.expectOne(IDS).flush(ok([riIdentity()]));
    const roles = http.expectOne(ROLES);
    if (opts.roles === 'missing') roles.flush(null, { status: 404, statusText: 'Not Found' });
    else
      roles.flush(
        ok([
          {
            role: 'Researcher',
            templateId: 'ri-researcher-v1',
            promptVersion: 'v1',
            llmPurpose: 'ResearchDesigner',
            deepTier: true,
            deliverableTools: [],
            allowedTools: ['memory.search'],
            identityLevel: 'L2',
          },
        ]),
      );
  }

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('shows runs, actions, identities and roles', async () => {
    setup();
    expect(within('ri-agents-runs', 'rs-panel-loading')).not.toBeNull();
    flushAll();
    await render();
    expect(q('ri-agents-run-77')!.textContent).toContain('Researcher');
    expect(q('ri-agents-run-78')!.textContent).toContain('budget exhausted');
    expect(q('ri-agents-runs-page')!.textContent).toContain('Showing 1–2 of 2');
    // Related records the run serves are links (mandate, programme, question).
    const runRow = q('ri-agents-run-77')!;
    expect(runRow.querySelector('a[href*="/mandates/12"]')).not.toBeNull();
    expect(runRow.querySelector('a[href*="/programmes/3"]')).not.toBeNull();
    expect(runRow.querySelector('a[href*="/questions/41"]')).not.toBeNull();
    // The agent-written goal is boxed as untrusted text, never plain.
    expect(runRow.querySelector('[data-testid="ri-untrusted"]')).not.toBeNull();
    // The level reads with its meaning, not the raw enum.
    expect(runRow.textContent).toContain('L2 — development runs');
    expect(q('ri-agents-identity-Researcher')!.textContent).toContain('ri-agent-researcher');
    expect(q('ri-agents-roles')!.textContent).toContain('ri-researcher-v1');
  });

  it('a refusal is visibly distinct from an execution, with its reason', async () => {
    setup();
    flushAll();
    await render();
    const ok_ = q('ri-agents-decision-3001')!;
    const refusedPill = q('ri-agents-decision-3002')!;
    expect(ok_.querySelector('.chip')!.className).toContain('t-ok');
    expect(refusedPill.querySelector('.chip')!.className).toContain('t-warn');
    expect(refusedPill.textContent).toContain('Refused — spent history');
    expect(q('ri-agents-action-3002')!.textContent).toContain('freshness.spent');
    expect(q('ri-agents-action-3002')!.className).toContain('refused');
    expect(q('ri-agents-action-3001')!.textContent).toContain('compute');
    // The result reference is a link chip; the step links to the run page with the step open.
    expect(q('ri-agents-action-3001')!.textContent).toContain('search');
    expect(q('ri-agents-action-3001')!.querySelector('a[href*="#step-901"]')).not.toBeNull();
    // Engine totals, never the page: 7 refused of 40 calls, one a security refusal.
    expect(q('ri-agents-kpi-refused')!.textContent).toContain('7');
    expect(q('ri-agents-kpi-refused')!.closest('li')!.textContent).toContain('of 40 calls');
    expect(q('ri-agents-kpi-refused')!.closest('li')!.textContent).toContain('1 security refusal');
    expect(q('ri-agents-kpi-live')!.textContent).toContain('3');
  });

  it('a quiet refresh that fails keeps the rows and says it could not refresh', async () => {
    setup();
    flushAll();
    await render();
    fixture.componentInstance.loadRuns(true);
    http.expectOne(isRuns).flush(refused('runs boom', '-500'));
    await render();
    expect(q('ri-agents-run-77')).not.toBeNull();
    expect(q('ri-stale')!.textContent).toContain('runs boom');
  });

  it('a plain 404 on the roles is the ordinary not-found state, never "not available yet"', async () => {
    setup();
    flushAll({ roles: 'missing' });
    await render();
    expect(within('ri-agents-roles', 'ri-pending')).toBeNull();
    expect(within('ri-agents-roles', 'rs-panel-notFound')).not.toBeNull();
  });

  it('errors and forbidden are their own states; empty is empty', async () => {
    setup();
    http.expectOne(isRuns).flush(refused('runs boom', '-500'));
    http
      .expectOne(isActions)
      .flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    http.expectOne(IDS).flush(ok([]));
    http.expectOne(ROLES).flush(ok([]));
    await render();
    expect(within('ri-agents-runs', 'rs-panel-error')!.textContent).toContain('runs boom');
    expect(within('ri-agents-actions', 'rs-panel-forbidden')).not.toBeNull();
    expect(within('ri-agents-identities', 'rs-panel-empty')).not.toBeNull();
  });

  it('filters are sent as query parameters and reset the page', async () => {
    setup();
    flushAll();
    await render();
    typeInto(q('ri-agents-status'), 'Running');
    await render();
    let req: TestRequest = http.expectOne(isRuns);
    expect(req.request.url).toContain('status=Running');
    expect(req.request.url).toContain('currentPage=1');
    req.flush(ok(paged([riRun()])));
    typeInto(q('ri-agents-decision'), 'RefusedFreshness');
    await render();
    req = http.expectOne(isActions);
    expect(req.request.url).toContain('decision=RefusedFreshness');
    expect(req.request.url).toContain('itemCountPerPage=50');
    req.flush(ok(paged([])));
    await render();
    expect(within('ri-agents-actions', 'rs-panel-empty')).not.toBeNull();
  });
});
