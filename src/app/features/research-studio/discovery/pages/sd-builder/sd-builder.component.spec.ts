import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';

import {
  SD_URL,
  sdCatalogue,
  sdDesignWire,
  sdExecution,
  sdSettingsOff,
  sdSettingsOn,
} from '../../testing/sd-fixtures';
import { setupSd, teardownSd, type SdSetup } from '../../testing/sd-testbed';
import { SdBuilderPageComponent } from './sd-builder.component';

const dialogButton = (el: HTMLElement, text: string) =>
  [...el.ownerDocument.querySelectorAll('.dialog button')].find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement;

async function open(perms: string[], settings = sdSettingsOn()) {
  const s = setupSd(SdBuilderPageComponent, {
    params: { designId: '31' },
    permissions: perms,
    stubCharts: true,
  });
  s.http.expectOne(`${SD_URL}/settings`).flush(ok(settings));
  s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignWire()));
  s.http.expectOne(`${SD_URL}/catalogue`).flush(ok(sdCatalogue()));
  await s.render();
  return s;
}

describe('SdBuilderPageComponent', () => {
  beforeAll(async () => {
    await resolveJitResources();
  });
  let s: SdSetup<SdBuilderPageComponent> | null = null;
  afterEach(() => {
    teardownSd(s);
    s = null;
  });

  it('slots, the exact stored source, combinations derived from the catalogue ranges, why an incompatible block is unavailable', async () => {
    s = await open(['sd.read']);
    for (const id of [
      'context.session',
      'setup.range',
      'entry.trigger',
      'entry.order',
      'risk.stop',
      'exit.target',
      'time.max',
    ])
      expect(s.q('sd-slot-' + id)).not.toBeNull();
    expect(s.q('sd-source')!.textContent).toContain('//@version=6');
    expect(s.q('sd-combinations')!.textContent).toContain('1,260');
    expect(s.q('sd-why-exit.target-exit.trailing@1')!.textContent).toContain(
      'bar-count time limit',
    );
    // Read only without sd.build: the lock toggles are disabled and the reason is shown.
    expect(s.q('sd-builder-readonly')!.textContent).toContain('sd.build');
    expect((s.q('sd-lock-exit.target-Dependency') as HTMLButtonElement).disabled).toBe(true);
  });

  it('a lock change is a pending new revision, saved through the confirmation; the parent is never modified', async () => {
    s = await open(['sd.read', 'sd.build']);
    s.q('sd-lock-exit.target-Dependency')!.click();
    await s.render();
    expect(s.q('sd-builder-dirty')!.textContent).toContain('1 unsaved change');
    expect(s.q('sd-combinations')!.textContent).toContain('252'); // 7 × 6 × 6 once exit.target is locked
    s.q('sd-builder-save')!.click();
    await s.render();
    dialogButton(s.el, 'Save as new revision').click();
    await s.render();
    const post = s.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${SD_URL}/designs/31/revisions`,
    );
    expect(post.request.body.design.locks.locks).toContainEqual({
      blockId: 'exit.target',
      kind: 'Dependency',
    });
    post.flush(
      ok({
        designId: 32,
        sourceHash: 'ffeeddccbbaa99887766',
        configurationHash: 'x',
        problems: [],
        locks: [
          { blockId: 'entry.trigger', verdict: 'Held', changedSymbols: [], splitProposal: null },
        ],
      }),
    );
    await s.render();
    expect(s.q('sd-builder-built')!.textContent).toContain('design #32');
    expect(s.q('sd-builder-dirty')).toBeNull();
  });

  it('builder switched off: read only, with the switch named', async () => {
    s = await open(['sd.read', 'sd.build'], sdSettingsOff());
    expect(s.q('sd-builder-readonly')!.textContent).toContain('BuilderEnabled');
  });

  it('a development evaluation needs a window, is confirmed (it counts as a trial) and sends the window', async () => {
    s = await open(['sd.read', 'sd.build']);
    expect(s.q('sd-eval-problem')).toBeNull(); // nothing typed yet: no error shown
    s.fixture.componentInstance.evalFrom.set('2024-01-01');
    s.fixture.componentInstance.evalTo.set('2025-12-31');
    await s.render();
    s.q('sd-builder-evaluate')!.click();
    await s.render();
    expect(s.el.ownerDocument.body.textContent).toContain('counted trial');
    dialogButton(s.el, 'Run a development evaluation').click();
    await s.render();
    const post = s.http.expectOne(
      (r) => r.method === 'POST' && r.url === `${SD_URL}/designs/31/evaluate`,
    );
    expect(post.request.body).toEqual({
      fromUtc: '2024-01-01T00:00:00.000Z',
      toUtc: '2025-12-31T00:00:00.000Z',
    });
    post.flush(ok(sdExecution()));
    await s.render();
    expect(s.q('sd-builder-exec')!.textContent).toContain('2 fills');
  });

  it('an inverted window is named and blocks the evaluation', async () => {
    s = await open(['sd.read', 'sd.build']);
    s.fixture.componentInstance.evalFrom.set('2025-01-01');
    s.fixture.componentInstance.evalTo.set('2024-01-01');
    await s.render();
    expect(s.q('sd-eval-problem')!.textContent).toContain('end after it starts');
  });

  it("the selected block is highlighted from the source's own @sd-block markers", async () => {
    s = await open(['sd.read']);
    s.fixture.componentInstance.activeBlock.set('entry.trigger');
    await s.render();
    const hl = [...s.q('sd-source')!.querySelectorAll('.hl')].map((x) => x.textContent ?? '');
    expect(hl.some((t) => t.includes('strategy.entry'))).toBe(true);
    expect(hl.some((t) => t.includes('ta.highest'))).toBe(false);
  });

  it('lock verdicts come from the save response (a compiled revision keeps none)', async () => {
    s = await open(['sd.read']);
    expect(s.q('sd-builder-verdicts')!.textContent).toContain('keeps no verdicts');
  });
});
