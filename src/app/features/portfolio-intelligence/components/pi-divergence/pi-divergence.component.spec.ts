import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { PiDivergenceComponent } from './pi-divergence.component';
import { PI_URL, ok, paged, piComparison, piDivergence, refused } from '../../testing/pi-fixtures';
import { setupPi, teardown, type PiSetup } from '../../testing/pi-testbed';
import { p2Divergence } from '../../testing/pi-p2-fixtures';

const DIV = `${PI_URL}/comparisons/91/divergences`;

describe('PiDivergenceComponent (first-divergence inspector, FR-P07)', () => {
  beforeAll(async () => resolveJitResources());
  let s: PiSetup<PiDivergenceComponent> | null = null;
  afterEach(() => {
    teardown(s);
    s = null;
  });

  const setup = () =>
    setupPi(PiDivergenceComponent, {
      inputs: { comparisonId: 91, alternatives: piComparison().alternatives },
    });

  it('timestamp, competing orders, capacity in both paths, binding constraint, paths and the displaced chain', async () => {
    s = setup();
    const firsts = s.http.expectOne(
      (r) => r.url.startsWith(DIV + '?') && r.url.includes('firstOnly=true'),
    );
    expect(firsts.request.url).toContain('alternativeId=402');
    firsts.flush(ok(paged([piDivergence({ alternativeId: 402 })])));
    s.http
      .expectOne((r) => r.url.startsWith(DIV + '?') && !r.url.includes('firstOnly='))
      .flush(ok(paged([piDivergence()], 120, 1, 50)));
    await s.render();
    const first = s.q('pi-div-first')!.textContent!;
    expect(first).toContain('2026-03-04 13:00 UTC');
    expect(first).toContain('Keep (current policy)');
    expect(s.q('pi-div-binding')!.textContent).toContain('slots: 5 of 5');
    expect(s.q('pi-div-competing')!.textContent).toContain('bt:m3:t4:L');
    expect(s.q('pi-div-capacity')!.textContent).toContain('This alternative');
    expect(s.q('pi-div-paths')!.textContent).toContain('-800.00');
    expect(s.q('pi-div-chain')!.textContent).toContain('the slot s1 held in Keep was free');
    expect(s.q('pi-div-page')!.textContent).toContain('Page 1 of 3');
  });

  it('picking another alternative and a kind re-reads; paging asks for the next page', async () => {
    s = setup();
    s.http
      .expectOne((r) => r.url.startsWith(DIV + '?') && r.url.includes('firstOnly='))
      .flush(ok(paged([])));
    s.http
      .expectOne((r) => r.url.startsWith(DIV + '?') && !r.url.includes('firstOnly='))
      .flush(ok(paged([piDivergence()], 120, 1, 50)));
    await s.render();
    expect(s.q('rs-panel-empty')!.textContent).toContain('No divergence');
    (s.q('pi-div-next') as HTMLButtonElement).click();
    const p2 = s.http.expectOne(
      (r) => r.url.startsWith(DIV + '?') && r.url.includes('currentPage=2'),
    );
    p2.flush(ok(paged([piDivergence({ id: 650, sequence: 51 })], 120, 2, 50)));
    await s.render();
    const kind = s.q('pi-div-kind') as HTMLSelectElement;
    kind.value = 'Residual';
    kind.dispatchEvent(new Event('change'));
    await s.render();
    const k = s.http.expectOne(
      (r) => r.url.startsWith(DIV + '?') && r.url.includes('kind=Residual'),
    );
    k.flush(refused('Unknown divergence kind.', '-11'));
    await s.render();
    expect(s.q('rs-panel-error')!.textContent).toContain('Unknown divergence kind.');
    const alt = s.q('pi-div-alt') as HTMLSelectElement;
    alt.selectedIndex = 1;
    alt.dispatchEvent(new Event('change'));
    await s.render();
    s.http
      .expectOne(
        (r) =>
          r.url.startsWith(DIV + '?') &&
          r.url.includes('alternativeId=403') &&
          r.url.includes('firstOnly='),
      )
      .flush(ok(paged([piDivergence()])));
    s.http
      .expectOne(
        (r) =>
          r.url.startsWith(DIV + '?') &&
          r.url.includes('alternativeId=403') &&
          !r.url.includes('firstOnly='),
      )
      .flush(ok(paged([piDivergence()])));
    await s.render();
    expect(s.q('pi-div-first')).not.toBeNull();
  });

  it('roadmap P2: every fill is labelled recorded / hypothetical with its basis, in the inspector, the table and the CSV export', async () => {
    s = setup();
    s.http
      .expectOne((r) => r.url.startsWith(DIV + '?') && r.url.includes('firstOnly=true'))
      .flush(ok(paged([p2Divergence({ alternativeId: 402 })])));
    s.http
      .expectOne((r) => r.url.startsWith(DIV + '?') && !r.url.includes('firstOnly='))
      .flush(
        ok(
          paged([
            p2Divergence(),
            p2Divergence({
              id: 602,
              sequence: 2,
              alternativeFill: null,
              alternativeFillBasis: null,
            }),
          ]),
        ),
      );
    await s.render();
    expect(s.q('pi-div-fills')!.textContent).toContain(
      'baseline: recorded · alternative: hypothetical',
    );
    expect(s.q('pi-div-fills')!.textContent).toContain('resized: recorded 10 lots, replayed 5');
    expect(s.q('pi-div-fill-1')!.textContent).toContain('recorded · hypothetical');
    expect(s.q('pi-div-fill-2')!.textContent).toContain('recorded · not filled');
    // the export is the ENGINE's (GET comparisons/91/export): every page in order, every fill with its origin, notes shown
    const created: Blob[] = [];
    const orig = URL.createObjectURL;
    URL.createObjectURL = ((b: Blob) => (created.push(b), 'blob:x')) as typeof URL.createObjectURL;
    try {
      (s.q('pi-div-export') as HTMLButtonElement).click();
      await s.render();
      const exp = (page: number) =>
        s!.http.expectOne(
          (r) =>
            r.url.startsWith(`${PI_URL}/comparisons/91/export?`) &&
            r.url.includes(`currentPage=${page}`),
        );
      const page1 = exp(1);
      expect(page1.request.url).toContain('itemCountPerPage=200');
      expect(page1.request.url).not.toContain('section=');
      const exportPage = (rows: unknown[], page: number) => ({
        comparisonId: 91,
        comparisonStatus: 'Completed',
        resultDigest: 'd',
        section: null,
        decisionCount: 1,
        divergenceCount: 200,
        fillCount: 1,
        fillRuleVersion: 'pi-fill-origin/1',
        fillRule: 'Recorded only at exactly this size',
        notes: ["'Reduce': its stored path lists the first 500 fills only"],
        pager: { totalItemCount: 201, currentPage: page, itemCountPerPage: 200 },
        data: rows,
      });
      page1.flush(
        ok(
          exportPage(
            Array.from({ length: 200 }, () => ({
              section: 'divergences',
              decision: null,
              divergence: p2Divergence(),
              fill: null,
            })),
            1,
          ),
        ),
      );
      await s.render();
      exp(2).flush(
        ok(
          exportPage(
            [
              {
                section: 'fills',
                decision: null,
                divergence: null,
                fill: {
                  alternativeId: 403,
                  alternativeOrdinal: 1,
                  alternativeLabel: 'Reduce',
                  alternativeRole: 'Proposal',
                  sequence: 0,
                  opportunityId: 'o',
                  memberKey: 'm',
                  lots: 5,
                  origin: 'Hypothetical',
                  basis: 'replayed',
                },
              },
            ],
            2,
          ),
        ),
      );
      await s.render();
    } finally {
      URL.createObjectURL = orig;
    }
    expect(created).toHaveLength(1);
    const text = await created[0].text();
    expect(text.trim().split('\r\n')).toHaveLength(202); // header + 201 rows
    expect(text).toContain('fillOrigin,fillBasis');
    expect(text).toContain('fills,403,1,Reduce,Proposal');
    expect(text).toContain('hypothetical,replayed');
    expect(s.q('pi-div-export-result')!.textContent).toContain('201 row(s) exported');
    expect(s.q('pi-div-export-note')!.textContent).toContain('first 500 fills only');
  });

  it('a hidden or missing comparison (-14) stops the export with that wording', async () => {
    s = setup();
    s.http.expectOne((r) => r.url.includes('firstOnly=true')).flush(ok(paged([])));
    s.http
      .expectOne((r) => r.url.startsWith(DIV + '?') && !r.url.includes('firstOnly='))
      .flush(ok(paged([])));
    await s.render();
    (s.q('pi-div-export') as HTMLButtonElement).click();
    await s.render();
    s.http
      .expectOne((r) => r.url.startsWith(`${PI_URL}/comparisons/91/export?`))
      .flush(refused('Comparison not found', '-14'));
    await s.render();
    expect(s.q('pi-div-export-error')!.textContent).toContain('hidden from you or does not exist');
  });

  it('"caused by #n" jumps to the row on this page; a strategy is a link; the fill basis is visible text', async () => {
    s = setup();
    s.http
      .expectOne((r) => r.url.startsWith(DIV + '?') && r.url.includes('firstOnly='))
      .flush(ok(paged([])));
    s.http
      .expectOne((r) => r.url.startsWith(DIV + '?') && !r.url.includes('firstOnly='))
      .flush(
        ok(
          paged([
            piDivergence(),
            piDivergence({
              id: 602,
              sequence: 2,
              isFirst: false,
              causeSequence: 1,
              strategyId: 7,
              alternativeFillBasis: 'resized by the cap',
            }),
            piDivergence({ id: 603, sequence: 3, isFirst: false, causeSequence: 9 }),
          ]),
        ),
      );
    await s.render();
    const jump = s.q('pi-div-cause-2')!.querySelector('button') as HTMLButtonElement;
    expect(jump.textContent).toContain('#1');
    jump.click();
    expect(document.activeElement?.id).toBe('pi-div-seq-1');
    expect(s.q('pi-div-cause-3')!.textContent).toContain('another page');
    expect(s.q('pi-div-table')!.querySelector('a[href="/strategies/7"]')).not.toBeNull();
    expect(s.q('pi-div-fill-2')!.textContent).toContain('resized by the cap');
  });
});
