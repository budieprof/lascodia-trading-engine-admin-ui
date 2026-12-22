import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiShellComponent } from './pi-shell.component';
import { PiActivityService } from '../../services/pi-activity.service';
import { FakePiActivity, setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';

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
    await s.render();
    expect(s.el.textContent).toContain('nothing waits for you');
    expect(s.q('pi-feed')!.textContent).toContain('Refreshing every 10 s');
    expect(s.q('pi-tab-accounts')).not.toBeNull();
    expect(s.q('pi-tab-admin')).toBeNull();
  });

  it('offers Admin with portfolio.admin; live feed', async () => {
    s = setup(['portfolio.read', 'portfolio.admin']);
    await s.render();
    expect(s.q('pi-tab-admin')).not.toBeNull();
    expect(s.q('pi-feed')!.textContent).toContain('Live updates');
  });
});
