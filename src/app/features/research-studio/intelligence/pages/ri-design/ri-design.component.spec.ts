import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiDesignPageComponent } from './ri-design.component';
import { RI_URL, ok, paged, refused, typeInto } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import {
  riBlindPass,
  riChallengePass,
  riDesignSuite,
  riDesignSummary,
  riResolution,
} from '../../testing/ri-fixtures-design';

const list = (what: string) => (r: { urlWithParams: string }) =>
  r.urlWithParams.startsWith(`${RI_URL}/${what}/list?`);
const SUITES = `${RI_URL}/design-benchmark/suites`;
const RUNS = `${RI_URL}/design-benchmark/runs`;

const dialogButton = (p: RoutedPage, text: string) =>
  [...p.el().ownerDocument.querySelectorAll('.dialog button')].find(
    (b) => b.textContent?.trim() === text,
  ) as HTMLButtonElement;

describe('RiDesignPageComponent (RI-9 designs, Critic passes, resolutions, suites)', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(perms = ['intel.read'], url = '/ri/design'): Promise<void> {
    p = await routedPage(RiDesignPageComponent, 'design', url, perms);
  }

  function flushAll(): void {
    p.http.expectOne(list('designs')).flush(
      ok({
        ...paged([
          riDesignSummary(),
          riDesignSummary({
            id: 4,
            status: 'Waiting',
            waitingFor: 'fresh data',
            precedentKey: null,
            precedentLink: 'withheld',
          }),
          riDesignSummary({ id: 5, precedentKey: null, precedentLink: 'none' }),
        ]),
        totals: {
          total: 31,
          byStatus: { Waiting: 7, Frozen: 11 },
          computedAtUtc: '2026-12-23T10:00:00Z',
        },
      }),
    );
    p.http.expectOne(list('critic-passes')).flush(
      ok({
        ...paged([riBlindPass(), riChallengePass()]),
        totals: {
          total: 20,
          byStatus: { Recorded: 18, Failed: 2 },
          byPass: { Blind: 10, Challenge: 10 },
          computedAtUtc: '2026-12-23T10:00:00Z',
        },
      }),
    );
    p.http.expectOne(list('critic-resolutions')).flush(
      ok({
        ...paged([riResolution()]),
        totals: {
          total: 9,
          byDisposition: { Withheld: 3 },
          blocking: 4,
          unresolvedReversing: 6,
          computedAtUtc: '2026-12-23T10:00:00Z',
        },
      }),
    );
    p.http.expectOne(SUITES).flush(ok([riDesignSuite()]));
  }

  it('lists every RI-9 record with links; a hidden precedent says so; no run form without intel.admin', async () => {
    await open();
    expect(p.el().querySelectorAll('[data-testid="rs-panel-loading"]').length).toBeGreaterThan(0);
    flushAll();
    await p.render();
    expect(p.q('ri-des-design-3')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/designs/3',
    );
    expect(p.q('ri-des-design-4')!.textContent).toContain('waiting for fresh data');
    // Engine gaps/ri: the list tells a hidden precedent from no precedent.
    expect(p.q('ri-des-precedent-4')!.textContent).toContain('hidden from you');
    expect(p.q('ri-des-precedent-5')!.textContent).toContain('no precedent');
    // KPIs are the engine's totals over every record, not the rows on the page.
    expect(p.q('ri-des-kpi-designs')!.textContent).toContain('31');
    expect(p.q('ri-des-kpi-designs')!.closest('li')!.textContent).toContain('7 waiting');
    expect(p.q('ri-des-kpi-frozen')!.textContent).toContain('11');
    expect(p.q('ri-des-kpi-passes')!.textContent).toContain('18');
    expect(p.q('ri-des-kpi-blocking')!.textContent).toContain('4');
    expect(p.q('ri-des-kpi-reversing')!.textContent).toContain('6');
    expect(p.q('ri-des-design-3')!.textContent).toContain('UTC');
    // A pass links its design, finding and run; a resolution links both passes.
    const pass = p.q('ri-des-pass-51')!;
    const hrefs = [...pass.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('/research-studio/intelligence/designs/3');
    expect(hrefs).toContain('/research-studio/intelligence/findings/101');
    expect(hrefs).toContain('/research-studio/intelligence/agents/78');
    const res = [...p.q('ri-des-resolution-61')!.querySelectorAll('a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(res).toContain('/research-studio/intelligence/critic-passes/51');
    expect(res).toContain('/research-studio/intelligence/critic-passes/52');
    // States read as words, not enum names.
    expect(p.q('ri-des-design-3')!.textContent).toContain('Frozen');
    expect(p.q('ri-des-run-needs')!.textContent).toContain('intel.admin');
    expect(p.q('ri-des-pass-51')!.textContent).toContain('Blind (pass 1)');
    expect(p.q('ri-des-pass-52')!.textContent).toContain('disagrees');
    expect(p.q('ri-des-resolution-61')!.textContent).toContain('recommendation withheld');
    expect(p.q('ri-des-suite-design')!.textContent).toContain('24 case(s)');
    expect(p.q('ri-des-run-form')).toBeNull();
  });

  it('filters by investigation (also from ?investigationId=) and refuses a malformed id without a call', async () => {
    await open(['intel.read'], '/ri/design?investigationId=21');
    for (const w of ['designs', 'critic-passes', 'critic-resolutions']) {
      const r = p.http.expectOne(list(w));
      expect(r.request.urlWithParams).toContain('investigationId=21');
      r.flush(ok(paged([])));
    }
    p.http.expectOne(SUITES).flush(ok([]));
    await p.render();
    typeInto(p.q('ri-des-investigation'), 'x1');
    await p.render();
    (p.el().querySelector('form.filters button[type="submit"]') as HTMLButtonElement).click();
    await p.render();
    expect(p.el().textContent).toContain('positive whole number');
  });

  it('a list filter applies to its own list only and re-reads it at once', async () => {
    await open();
    flushAll();
    await p.render();
    typeInto(p.q('ri-des-status'), 'Waiting');
    await p.render();
    const r = p.http.expectOne(list('designs'));
    expect(r.request.urlWithParams).toContain('status=Waiting');
    r.flush(ok(paged([])));
    p.http.expectNone(list('critic-passes'));
    await p.render();
  });

  it('a refused list is its own state, the others still render', async () => {
    await open();
    p.http
      .expectOne(list('designs'))
      .flush(refused('no', '-403'), { status: 403, statusText: 'Forbidden' });
    p.http.expectOne(list('critic-passes')).flush(ok(paged([])));
    p.http.expectOne(list('critic-resolutions')).flush(ok(paged([riResolution()])));
    p.http.expectOne(SUITES).flush(ok([]));
    await p.render();
    expect(p.q('rs-panel-forbidden')).not.toBeNull();
    expect(p.q('ri-des-resolution-61')).not.toBeNull();
  });

  it('intel.admin queues a run: a real-model run needs a mandate, then the typed word RUN', async () => {
    await open(['intel.read', 'intel.admin']);
    flushAll();
    await p.render();
    const form = p.q('ri-des-run-form')!;
    const mode = p.q('ri-des-run-mode') as HTMLSelectElement;
    mode.value = mode.options[1].value;
    mode.dispatchEvent(new Event('change'));
    await p.render();
    (p.q('ri-des-run-start') as HTMLButtonElement).click();
    await p.render();
    expect(form.ownerDocument.body.textContent).toContain('charged to a mandate');
    typeInto(p.q('ri-des-run-mandate'), '12');
    await p.render();
    (p.q('ri-des-run-start') as HTMLButtonElement).click();
    await p.render();
    const queue = dialogButton(p, 'Queue run');
    expect(queue.disabled).toBe(true);
    typeInto(p.el().ownerDocument.querySelector('[data-testid="typed-confirm"]'), 'RUN');
    await p.render();
    expect(queue.disabled).toBe(false);
    queue.click();
    await p.render();
    const post = p.http.expectOne((r) => r.method === 'POST' && r.url === RUNS);
    expect(post.request.body).toEqual({
      suite: 'design',
      mode: 'realModel',
      label: null,
      mandateId: 12,
    });
    post.flush(ok(901, 'Benchmark run queued.'));
    await p.render();
    expect(p.q('ri-des-run-notice')!.textContent).toContain('Run #901');
  });
});
