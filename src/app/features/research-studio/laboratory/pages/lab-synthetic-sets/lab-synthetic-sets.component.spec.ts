import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { ok, paged, refused } from '@features/portfolio-intelligence/testing/pi-fixtures';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { LAB_URL, labSyntheticSetSummaries, labSyntheticSets } from '../../testing/lab-fixtures';
import { setupLab, teardownLab, type LabSetup } from '../../testing/lab-testbed';
import { LabSyntheticSetsPageComponent } from './lab-synthetic-sets.component';

describe('LabSyntheticSetsPageComponent', () => {
  beforeAll(async () => resolveJitResources());
  let s: LabSetup<LabSyntheticSetsPageComponent> | null = null;
  afterEach(() => {
    teardownLab(s);
    s = null;
  });

  it('lists the public part; a row opens the set — specs and digests, never an answer field', async () => {
    s = setupLab(LabSyntheticSetsPageComponent);
    s.http
      .expectOne(`${LAB_URL}/synthetic-sets?currentPage=1&itemCountPerPage=20`)
      .flush(ok(paged(labSyntheticSetSummaries())));
    await s.render();
    expect(s.q('lab-set-row-3')!.textContent).toContain('Platform (House)');
    expect(s.q('lab-set-row-3')!.textContent).toContain('sealed');
    s.q('lab-set-row-3')!.click();
    await s.render();
    s.http.expectOne(`${LAB_URL}/synthetic-sets/3`).flush(ok(labSyntheticSets()[0]));
    await s.render();
    const doc = s.el.ownerDocument;
    expect(doc.querySelector('[data-testid="lab-set-answer-digest"]')!.textContent).toContain(
      'a11ce5ea1ed',
    );
    const spec = doc.querySelector('[data-testid="lab-set-spec-0"]')!.textContent ?? '';
    expect(spec).toContain('LC-0001');
    expect(spec).toContain('ZAAUSD');
    expect(spec).toContain('d1d1d1');
    expect(spec).not.toContain('strengthPips');
    // Known keys by label, the engine key kept in the tooltip.
    expect(spec).toContain('Symbol');
    expect(doc.querySelector('[data-testid="lab-set-spec-0"] dt')!.getAttribute('title')).toContain(
      'Engine key',
    );
    // While the detail is open the list narrows: generator and answer key step aside.
    expect(s.q('lab-set-row-3')!.textContent).not.toContain('sealed');
    expect(doc.querySelector('[data-testid="lab-set-sealed"]')!.textContent).toContain(
      'calibration scorer alone',
    );
  });

  it('?set= opens a set on arrival; a hidden one reads hidden-or-missing', async () => {
    s = setupLab(LabSyntheticSetsPageComponent, { query: { set: '9' } });
    s.http.expectOne(`${LAB_URL}/synthetic-sets?currentPage=1&itemCountPerPage=20`).flush(ok([]));
    s.http.expectOne(`${LAB_URL}/synthetic-sets/9`).flush(refused('Not found', '-14'));
    await s.render();
    expect(s.el.ownerDocument.body.textContent).toContain(
      'This synthetic set is hidden from you or does not exist.',
    );
  });

  it('the list is paged by the engine (20 a page): a pager reads the next page', async () => {
    s = setupLab(LabSyntheticSetsPageComponent);
    s.http
      .expectOne(`${LAB_URL}/synthetic-sets?currentPage=1&itemCountPerPage=20`)
      .flush(ok(paged(labSyntheticSetSummaries(), 41, 1, 20)));
    await s.render();
    expect(s.q('lab-set-pager')!.textContent).toContain('1–20 of 41 sets');
    s.q('lab-set-pager-next')!.click();
    await s.render();
    s.http
      .expectOne(`${LAB_URL}/synthetic-sets?currentPage=2&itemCountPerPage=20`)
      .flush(ok(paged(labSyntheticSetSummaries(), 41, 2, 20)));
  });

  it('?page= is read on arrival (Back, reload and a shared link keep the page)', async () => {
    s = setupLab(LabSyntheticSetsPageComponent, { query: { page: '3' } });
    s.http
      .expectOne(`${LAB_URL}/synthetic-sets?currentPage=3&itemCountPerPage=20`)
      .flush(ok(paged(labSyntheticSetSummaries(), 41, 3, 20)));
    await s.render();
    expect(s.q('lab-set-pager')!.textContent).toContain('41–41 of 41 sets');
  });
});
