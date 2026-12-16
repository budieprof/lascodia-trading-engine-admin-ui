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
        ok(
          paged([riRun(), riRun({ id: 78, status: 'Stopped', stopReason: 'budget exhausted' })], 2),
        ),
      );
    http
      .expectOne(isActions)
      .flush(
        ok(
          paged([
            riAction(),
            riAction({
              id: 3002,
              decision: 'RefusedFreshness',
              reason: 'freshness.spent: 2024-02 is Spent',
              tool: 'studio.run.submit',
            }),
          ]),
        ),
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
    expect(q('ri-agents-runs-page')!.textContent).toContain('2 runs');
    expect(q('ri-agents-identity-Researcher')!.textContent).toContain('ri-agent-researcher');
    expect(q('ri-agents-roles')!.textContent).toContain('ri-researcher-v1');
  });

  it('a refusal is visibly distinct from an execution, with its reason', async () => {
    setup();
    flushAll();
    await render();
    const ok_ = q('ri-agents-decision-3001')!;
    const refusedPill = q('ri-agents-decision-3002')!;
    expect(ok_.className).toContain('tone-ok');
    expect(refusedPill.className).toContain('tone-warn');
    expect(refusedPill.textContent).toContain('Refused — spent history');
    expect(q('ri-agents-action-3002')!.textContent).toContain('freshness.spent');
    expect(q('ri-agents-action-3002')!.className).toContain('refused');
    expect(q('ri-agents-action-3001')!.textContent).toContain('compute');
  });

  it('roles on an engine without the route show "not available yet", not an error', async () => {
    setup();
    flushAll({ roles: 'missing' });
    await render();
    expect(within('ri-agents-roles', 'ri-pending')!.textContent).toContain('feat/ri-b1');
    expect(within('ri-agents-roles', 'rs-panel-error')).toBeNull();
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
