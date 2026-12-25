import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { signal, type Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Subject } from 'rxjs';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';
import {
  setupPi,
  teardown,
  type PiSetup,
} from '@features/portfolio-intelligence/testing/pi-testbed';

import { FeatureShellComponent, provideFeatureStatus } from './feature-shell.component';
import {
  FeatureActivityService,
  type FeatureTickle,
} from '../../services/feature-activity.service';
import { FC_URL, fcStatus } from '../../testing/feature-fixtures';

/** A stand-in feed: the spec pushes tickles by hand. */
class FakeFeatureActivity {
  readonly mode = signal<'live' | 'polling' | 'offline'>('live');
  readonly tickles = new Subject<FeatureTickle>();
  changes() {
    return this.tickles.asObservable();
  }
}

describe('FeatureShellComponent (area header, feed chip, switch state, tabs)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<FeatureShellComponent> | null = null;
  let fake: FakeFeatureActivity;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  function setup(permissions: string[], mode: 'live' | 'polling' | 'offline' = 'live') {
    fake = new FakeFeatureActivity();
    fake.mode.set(mode);
    // An override recompiles from the decorator: its styles go too (specs never assert CSS).
    TestBed.overrideComponent(FeatureShellComponent, {
      set: {
        providers: [{ provide: FeatureActivityService, useValue: fake }, provideFeatureStatus()],
        styleUrls: undefined,
        styles: [],
      } as Component,
    });
    return setupPi(FeatureShellComponent, { permissions });
  }

  it('one h1, the polling feed as information (never red), the tabs; Declare only with smx.manage', async () => {
    s = setup(['smx.read'], 'polling');
    s.http.expectOne(`${FC_URL}/status`).flush(ok(fcStatus()));
    await s.render();
    expect(s.el.querySelectorAll('h1').length).toBe(1);
    expect(s.el.querySelector('h1')!.textContent).toContain('Feature catalogue');
    const feed = s.q('fc-feed')!;
    expect(feed.textContent).toContain('Refreshing every 10 s');
    expect(feed.querySelector('.t-info')).not.toBeNull();
    expect(feed.querySelector('.t-bad')).toBeNull();
    expect(s.q('fc-switch')!.textContent).toContain('On');
    for (const t of ['status', 'entries', 'equivalences', 'evaluations'])
      expect(s.q('fc-tab-' + t)).not.toBeNull();
    expect(s.q('fc-tab-declare')).toBeNull();
    expect(s.q('fc-shell-off')).toBeNull();
  });

  it('says so in the shell when the catalogue is off; re-reads the status on the area feed', async () => {
    s = setup(['smx.read', 'smx.manage']);
    s.http.expectOne(`${FC_URL}/status`).flush(ok(fcStatus({ enabled: false })));
    await s.render();
    expect(s.q('fc-tab-declare')).not.toBeNull();
    expect(s.q('fc-feed')!.textContent).toContain('Live updates');
    expect(s.q('fc-switch')!.textContent).toContain('Off for this organisation');
    expect(s.q('fc-shell-off')!.textContent).toContain('off for this organisation');
    fake.tickles.next({ cause: 'push', kind: 'features.changed' });
    s.http.expectOne(`${FC_URL}/status`).flush(ok(fcStatus()));
    await s.render();
    expect(s.q('fc-shell-off')).toBeNull();
  });
});
