import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiDescriptorDetailPageComponent } from './ri-descriptor-detail.component';
import { RI_URL, ok, refused } from '../../testing/ri-fixtures';
import { routedPage, type RoutedPage } from '../../testing/ri-fixtures-f4';
import { riDescriptor } from '../../testing/ri-fixtures-judgment';

describe('RiDescriptorDetailPageComponent (GET descriptors/{id})', () => {
  beforeAll(async () => resolveJitResources());
  let p: RoutedPage;

  afterEach(() => {
    p?.http.verify();
    TestBed.resetTestingModule();
  });

  async function open(url = '/ri/descriptors/31', perms = ['intel.read']): Promise<void> {
    p = await routedPage(RiDescriptorDetailPageComponent, 'descriptors/:id', url, perms);
  }

  it('seven dimensions, every fact with its source and supporting words, or explicitly unknown', async () => {
    await open();
    p.http.expectOne(`${RI_URL}/descriptors/31`).flush(ok(riDescriptor()));
    await p.render();
    for (const d of [
      'decision',
      'mechanism',
      'information',
      'population',
      'intervention',
      'outcome',
      'provenance',
    ])
      expect(p.q(`ri-descriptor-dim-${d}`), d).not.toBeNull();
    const kind = p.q('ri-fact-decision.kind')!;
    expect(kind.textContent).toContain('entry-selection');
    expect(kind.textContent).toContain('deterministic');
    const stmt = p.q('ri-fact-decision.statement')!;
    expect(stmt.textContent).toContain('extracted');
    // provenance per fact: quote AND the second agreeing wording, both as untrusted text
    const boxes = stmt.querySelectorAll('[data-testid="ri-untrusted"]');
    expect(boxes).toHaveLength(2);
    expect(boxes[0].textContent).toContain('enter long when the squeeze resolves up');
    expect(boxes[1].textContent).toContain('long entries on an upward compression break');
    expect(p.q('ri-fact-information.featureLineage')!.textContent).toContain('derived');
    // unknown in the document and omitted from it: both shown as unknown
    expect(
      p.q('ri-fact-population.session')!.querySelector('[data-testid="ri-fact-unknown"]'),
    ).not.toBeNull();
    expect(
      p.q('ri-fact-outcome.minimumUsefulEffect')!.querySelector('[data-testid="ri-fact-unknown"]'),
    ).not.toBeNull();
    expect(p.q('ri-descriptor-unknowns')!.textContent).toContain('population.session');
    // proposed ≠ amended ≠ executed
    const plan = p.q('ri-descriptor-plan')!.textContent!;
    expect(plan).toContain('Proposed');
    expect(plan).toContain('Amended');
    expect(plan).toContain('Executed');
    expect(p.q('ri-descriptor-results')!.textContent).toContain('brierSkill');
    expect(p.q('ri-descriptor-versions')!.textContent).toContain('v2 (this)');
    expect(p.q('ri-descriptor-versions')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/descriptors/30',
    );
    expect(p.q('ri-descriptor-related')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/related?subjectKind=descriptor&subjectId=31',
    );
    expect(p.q('ri-descriptor-ambiguous')).toBeNull();
    // The concepts the vocabulary matched, the import candidate and the question are shown and linked.
    expect(p.q('ri-descriptor-concepts')!.textContent).toContain('entry-selection');
    const links = [...p.el().querySelectorAll('[data-testid="ri-descriptor-links"] a')].map((a) =>
      a.getAttribute('href'),
    );
    expect(links).toContain('/research-studio/intelligence/imports?candidate=5');
    expect(links).toContain('/research-studio/intelligence/questions/41');
    // Every recorded time is UTC; the unknowns toggle defaults off (unknown facts shown).
    expect(p.q('ri-descriptor-main')!.textContent).toContain('UTC');
    expect((p.q('ri-descriptor-hide-unknown') as HTMLInputElement).checked).toBe(false);
  });

  it('an Ambiguous descriptor is flagged: no extracted fact is used', async () => {
    await open();
    p.http
      .expectOne(`${RI_URL}/descriptors/31`)
      .flush(ok(riDescriptor({ status: 'Ambiguous', statusReason: 'decision.kind disagreed.' })));
    await p.render();
    expect(p.q('ri-descriptor-ambiguous')!.textContent).toContain('No extracted fact is used');
    expect(p.q('ri-descriptor-ambiguous')!.textContent).toContain('decision.kind disagreed.');
    expect(p.q('ri-descriptor-status')!.querySelector('.t-bad')).not.toBeNull();
  });

  it('a registration source links to its registration in Freshness', async () => {
    await open();
    p.http.expectOne(`${RI_URL}/descriptors/31`).flush(
      ok(
        riDescriptor({
          sourceKind: 'TrialRegistration',
          sourceId: 9,
          sourceRef: 'registration:9',
        }),
      ),
    );
    await p.render();
    const a = [...p.el().querySelectorAll('a')].find((x) =>
      x.textContent?.includes('registration:9'),
    )!;
    expect(a.getAttribute('href')).toBe('/research-studio/intelligence/freshness?registration=9');
  });

  it('-14 (missing, or sealed/private for this viewer) and a bad id read as not found; no engine call for a bad id', async () => {
    await open();
    p.http.expectOne(`${RI_URL}/descriptors/31`).flush(refused('Descriptor not found.', '-14'));
    await p.render();
    expect(p.q('rs-panel-notFound')).not.toBeNull();
    TestBed.resetTestingModule();
    await open('/ri/descriptors/abc');
    await p.render();
    expect(p.q('rs-panel-notFound')).not.toBeNull();
  });

  it('LEAK CHECK: a sealed descriptor is marked for intel.admin and reads as not found for anyone else', async () => {
    await open('/ri/descriptors/31', ['intel.read', 'intel.admin']);
    p.http
      .expectOne(`${RI_URL}/descriptors/31`)
      .flush(ok(riDescriptor({ sealedForEvaluation: true, title: 'SEALED-DESCRIPTOR-TITLE' })));
    await p.render();
    expect(p.q('ri-sealed-badge')).not.toBeNull();
    TestBed.resetTestingModule();
    await open();
    p.http
      .expectOne(`${RI_URL}/descriptors/31`)
      .flush(ok(riDescriptor({ sealedForEvaluation: true, title: 'SEALED-DESCRIPTOR-TITLE' })));
    await p.render();
    expect(p.q('rs-panel-notFound')).not.toBeNull();
    expect(p.el().textContent).not.toContain('SEALED-DESCRIPTOR-TITLE');
    expect(p.q('ri-descriptor-main')).toBeNull();
  });
});
