import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiShellComponent } from './pi-shell.component';
import { PiActivityService } from '../../services/pi-activity.service';
import { PI_URL, ok, piPauseStatus } from '../../testing/pi-fixtures';
import { FakePiActivity, setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

const PAUSE = `${PI_URL}/pause-status`;

describe('PiShellComponent (area navigation and feed)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiShellComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  function setup(permissions: string[], mode: 'live' | 'polling' | 'offline' = 'live') {
    const fake = new FakePiActivity();
    fake.mode.set(mode);
    // An override recompiles from the decorator: its (resolved) styleUrls go too (specs never assert CSS).
    TestBed.overrideComponent(PiShellComponent, {
      set: {
        providers: [{ provide: PiActivityService, useValue: fake }],
        styleUrls: undefined,
        styles: [],
      } as Component,
    });
    return setupPi(PiShellComponent, { permissions });
  }

  it('says it is optional, shows the feed state and hides Admin without portfolio.admin', async () => {
    s = setup(['portfolio.read'], 'polling');
    s.http.expectOne(PAUSE).flush(ok(piPauseStatus()));
    await s.render();
    expect(s.q('pi-pause-banner')).toBeNull();
    expect(s.el.textContent).toContain('nothing waits for you');
    expect(s.q('pi-feed')!.textContent).toContain('Refreshing every 10 s');
    expect(s.q('pi-tab-accounts')).not.toBeNull();
    expect(s.q('pi-tab-admin')).toBeNull();
  });

  it('offers Admin with portfolio.admin; live feed', async () => {
    s = setup(['portfolio.read', 'portfolio.admin']);
    s.http.expectOne(PAUSE).flush(ok(piPauseStatus()));
    await s.render();
    expect(s.q('pi-tab-admin')).not.toBeNull();
    expect(s.q('pi-feed')!.textContent).toContain('Live updates');
  });

  it('leads every page with the pause banner while work is paused (portfolio.read is enough)', async () => {
    s = setup(['portfolio.read']);
    s.http.expectOne(PAUSE).flush(
      ok(
        piPauseStatus({
          paused: true,
          scope: 'global',
          globalPaused: true,
          globalPausedAtUtc: '2026-12-16T22:00:00Z',
        }),
      ),
    );
    await s.render();
    expect(s.q('pi-pause-banner')!.textContent).toContain(
      'Paused platform-wide since 16 Dec 2026, 22:00 UTC',
    );
    expect(s.q('pi-pause-admin-link')).toBeNull();
  });
});
