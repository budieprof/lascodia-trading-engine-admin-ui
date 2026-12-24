import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { HubConnectionState } from '@microsoft/signalr';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { realtimeStub } from '../../../testing/realtime-stub';
import { RI_URL, ok, refused, riLimits, riPolicy, settle } from '../../testing/ri-fixtures';
import { RiShellComponent } from './ri-shell.component';

describe('RiShellComponent (area navigation, policy banner, feed)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiShellComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(permissions: string[], hub = HubConnectionState.Connected): void {
    TestBed.configureTestingModule({
      imports: [RiShellComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...permissions),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        realtimeStub(hub).provider,
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiShellComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  /** An engine without `run-state` (404): the policy banner stands alone (engine gaps/ri fallback). */
  const noRunState = () =>
    http.expectOne(`${RI_URL}/run-state`).flush(null, { status: 404, statusText: 'Not Found' });
  const runState = (over: Record<string, unknown> = {}) =>
    http.expectOne(`${RI_URL}/run-state`).flush(
      ok({
        platformAgentsEnabled: true,
        globalPaused: false,
        enabled: true,
        paused: false,
        pausedReason: null,
        deploymentHalted: false,
        deploymentHaltedReason: null,
        deploymentHaltedBy: null,
        deploymentHaltedAtUtc: null,
        activeRuns: 0,
        policyVersion: 3,
        computedAtUtc: '2026-12-23T10:00:00Z',
        ...over,
      }),
    );

  afterEach(() => {
    try {
      http?.verify();
    } finally {
      fixture?.destroy();
      TestBed.resetTestingModule();
    }
  });

  it('lists the area’s views; Admin only with intel.admin', async () => {
    setup(['intel.read']);
    http.expectOne(`${RI_URL}/policy`).flush(ok(riPolicy()));
    noRunState();
    await render();
    for (const t of [
      'briefing',
      'programmes',
      'agents',
      'findings',
      'freshness',
      'dependencies',
      'proposals',
      'performance',
      'deployment',
      'imports',
      'descriptors',
      'related',
      'benchmark',
    ])
      expect(q(`ri-tab-${t}`), t).not.toBeNull();
    expect(q('ri-tab-admin')).toBeNull();
    expect(q('ri-tab-sealing')).toBeNull();
    expect(el.querySelector('nav')!.getAttribute('aria-label')).toBe('Research Intelligence');
    fixture.destroy();
    TestBed.resetTestingModule();
    setup(['intel.read', 'intel.admin']);
    http.expectOne(`${RI_URL}/policy`).flush(ok(riPolicy()));
    noRunState();
    await render();
    expect(q('ri-tab-admin')).not.toBeNull();
    expect(q('ri-tab-sealing')).not.toBeNull();
  });

  it.each([
    [
      'platform off',
      riPolicy({ effective: riLimits({ platformEnabled: false }) }),
      'switched off platform-wide',
    ],
    ['organisation off', riPolicy({ enabled: false }), 'off for this organisation'],
    [
      'paused',
      riPolicy({ paused: true, pausedReason: 'incident 42' }),
      'paused for this organisation: “incident 42”',
    ],
  ])('banner: %s', async (_name, policy, text) => {
    setup(['intel.read']);
    http.expectOne(`${RI_URL}/policy`).flush(ok(policy));
    noRunState();
    await render();
    expect(q('ri-shell-banner')!.textContent).toContain(text);
  });

  it('no banner when running, and none when the policy cannot be read', async () => {
    setup(['intel.read']);
    http.expectOne(`${RI_URL}/policy`).flush(ok(riPolicy()));
    noRunState();
    await render();
    expect(q('ri-shell-banner')).toBeNull();
    fixture.destroy();
    TestBed.resetTestingModule();
    setup(['intel.read']);
    http
      .expectOne(`${RI_URL}/policy`)
      .flush(refused('boom', '-500'), { status: 500, statusText: 'x' });
    noRunState();
    await render();
    expect(q('ri-shell-banner')).toBeNull();
  });

  it('the run-state row: a deployment halt reads bad with who, when and a link; the run state wins over the policy', async () => {
    setup(['intel.read']);
    http.expectOne(`${RI_URL}/policy`).flush(ok(riPolicy()));
    runState({
      deploymentHalted: true,
      deploymentHaltedReason: 'drawdown review',
      deploymentHaltedBy: 'Ada (7)',
      deploymentHaltedAtUtc: '2026-12-23T09:00:00Z',
      globalPaused: true,
    });
    await render();
    const halt = q('ri-shell-halt')!;
    expect(halt.className).toContain('notice--bad');
    expect(halt.textContent).toContain('drawdown review');
    expect(halt.textContent).toContain('Ada (7)');
    expect(halt.textContent).toContain('UTC');
    expect(q('ri-shell-halt-link')!.getAttribute('href')).toContain('deployment');
    expect(q('ri-shell-banner')!.textContent).toContain('platform-wide');
  });

  it('no halt row while deployment runs', async () => {
    setup(['intel.read']);
    http.expectOne(`${RI_URL}/policy`).flush(ok(riPolicy()));
    runState();
    await render();
    expect(q('ri-shell-halt')).toBeNull();
    expect(q('ri-shell-banner')).toBeNull();
  });

  it('shows how the area keeps up', async () => {
    setup(['intel.read'], HubConnectionState.Disconnected);
    http.expectOne(`${RI_URL}/policy`).flush(ok(riPolicy()));
    noRunState();
    await render();
    expect(q('ri-feed-status')!.textContent).toContain('Offline');
  });
});
