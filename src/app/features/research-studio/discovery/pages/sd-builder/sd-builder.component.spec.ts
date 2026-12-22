import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';
import { ok } from '@features/portfolio-intelligence/testing/pi-fixtures';

import {
  SD_URL,
  sdCatalogue,
  sdDesignDto,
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
  s.http.expectOne(`${SD_URL}/designs/31`).flush(ok(sdDesignDto()));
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

  it('slots, the exact stored source, estimated combinations, why an incompatible block is unavailable', async () => {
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

  it('a development evaluation is confirmed (it counts as a trial)', async () => {
    s = await open(['sd.read', 'sd.build']);
    s.q('sd-builder-evaluate')!.click();
    await s.render();
    expect(s.el.ownerDocument.body.textContent).toContain('counted trial');
    dialogButton(s.el, 'Run a development evaluation').click();
    await s.render();
    s.http
      .expectOne((r) => r.method === 'POST' && r.url === `${SD_URL}/designs/31/evaluate`)
      .flush(ok(sdDesignDto().lastEvaluation));
    await s.render();
    expect(s.q('sd-builder-exec')!.textContent).toContain('2 fills');
  });
});
