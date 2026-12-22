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
    await render();
    expect(q('ri-shell-banner')!.textContent).toContain(text);
  });

  it('no banner when running, and none when the policy cannot be read', async () => {
    setup(['intel.read']);
    http.expectOne(`${RI_URL}/policy`).flush(ok(riPolicy()));
    await render();
    expect(q('ri-shell-banner')).toBeNull();
    fixture.destroy();
    TestBed.resetTestingModule();
    setup(['intel.read']);
    http
      .expectOne(`${RI_URL}/policy`)
      .flush(refused('boom', '-500'), { status: 500, statusText: 'x' });
    await render();
    expect(q('ri-shell-banner')).toBeNull();
  });

  it('shows how the area keeps up', async () => {
    setup(['intel.read'], HubConnectionState.Disconnected);
    http.expectOne(`${RI_URL}/policy`).flush(ok(riPolicy()));
    await render();
    expect(q('ri-feed-status')!.textContent).toContain('Offline');
  });
});
