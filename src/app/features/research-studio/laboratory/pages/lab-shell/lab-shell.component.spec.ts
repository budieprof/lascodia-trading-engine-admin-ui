import { TestBed } from '@angular/core/testing';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { LabActivityService, LabContextService } from '../../services/lab-context.service';
import { LAB_URL, labSettingsOff, labSettingsOn } from '../../testing/lab-fixtures';
import { FakeLabActivity, setupLab, teardownLab, type LabSetup } from '../../testing/lab-testbed';
import { LabShellComponent } from './lab-shell.component';

describe('LabShellComponent — the module state every page leads with', () => {
  beforeAll(async () => resolveJitResources());
  let s: LabSetup<LabShellComponent> | null = null;
  afterEach(() => {
    teardownLab(s);
    s = null;
  });

  // The shell provides its own context and activity feed: swap the feed for the fake (no hub in a spec).
  let feed: FakeLabActivity;
  const open = () => {
    feed = new FakeLabActivity();
    // overrideProvider also replaces a component-level provider, without recompiling the component's styles.
    TestBed.overrideProvider(LabActivityService, { useValue: feed });
    return setupLab(LabShellComponent);
  };

  it('off is the shipped state: switched off, records still readable; tabs shown', async () => {
    s = open();
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOff()));
    await s.render();
    expect(s.q('lab-shell-off')!.textContent).toContain('switched off');
    expect(s.q('lab-tab-investigations')).not.toBeNull();
    expect(s.q('lab-tab-sets')).not.toBeNull();
  });

  it('not available yet (plain 404) is distinct from off; paused and capabilities off are named', async () => {
    s = open();
    s.http.expectOne(`${LAB_URL}/settings`).flush(null, { status: 404, statusText: 'Not Found' });
    await s.render();
    expect(s.q('lab-shell-unavailable')!.textContent).toContain('Not available yet');
    expect(s.q('lab-shell-off')).toBeNull();
    // One cadence, one wording: the minute re-probe.
    expect(s.q('lab-feed')!.textContent).toContain('Checking every minute');
    teardownLab(s);
    s = open();
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOn({ organisationPaused: true })));
    await s.render();
    expect(s.q('lab-shell-paused')).not.toBeNull();
    teardownLab(s);
    s = open();
    s.http.expectOne(`${LAB_URL}/settings`).flush(
      ok(
        labSettingsOn({
          effective: { enabled: true, attributionEnabled: true, calibrationEnabled: false },
        }),
      ),
    );
    await s.render();
    expect(s.q('lab-shell-capabilities')!.textContent).toContain('Calibration runs');
  });

  it('switches that cannot be read are an UNKNOWN state with Retry — never silence', async () => {
    s = open();
    s.http
      .expectOne(`${LAB_URL}/settings`)
      .flush({ message: 'boom' }, { status: 500, statusText: 'Server Error' });
    await s.render();
    expect(s.q('lab-shell-unknown')!.textContent).toContain(
      'Could not read the laboratory switches',
    );
    expect(s.q('lab-shell-unknown')!.textContent).toContain('whether it is on is unknown');
    s.q('lab-shell-retry')!.click();
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOff()));
    await s.render();
    expect(s.q('lab-shell-unknown')).toBeNull();
    expect(s.q('lab-shell-off')).not.toBeNull();
  });

  it('one compact header band: a single h1, the feed and a one-line lede', async () => {
    s = open();
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOff()));
    await s.render();
    expect(s.el.querySelectorAll('h1')).toHaveLength(1);
    expect(s.el.querySelector('app-page-header')).toBeNull();
  });

  it('the context it provides is its own instance', () => {
    s = open();
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOff()));
    const own = s.fixture.debugElement.injector.get(LabContextService);
    expect(own.module().kind).toBe('off');
  });

  it('the feed says live, or that it refreshes every 15 s while the hub is down', async () => {
    s = open();
    s.http.expectOne(`${LAB_URL}/settings`).flush(ok(labSettingsOff()));
    await s.render();
    expect(s.q('lab-feed')!.textContent).toContain('Live updates');
    feed.mode.set('polling');
    await s.render();
    expect(s.q('lab-feed')!.textContent).toContain('every 15 s');
  });
});
