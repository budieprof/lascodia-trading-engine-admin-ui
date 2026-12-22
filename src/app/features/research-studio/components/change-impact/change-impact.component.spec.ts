import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ɵresolveComponentResources as resolveComponentResources } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { ChangeImpactComponent } from './change-impact.component';
import { s1Impact } from '../../testing/s1-fixtures';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = () => new Promise((r) => setTimeout(r, 0));
const REVS = [
  {
    id: 103,
    revisionNumber: 3,
    parentRevisionId: null,
    contentHash: 'h3',
    note: 'baseline',
    createdBy: 'o',
    createdAtUtc: '2026-12-20T00:00:00Z',
  },
  {
    id: 104,
    revisionNumber: 4,
    parentRevisionId: 103,
    contentHash: 'h4',
    note: null,
    createdBy: 'o',
    createdAtUtc: '2026-12-21T00:00:00Z',
  },
];

describe('ChangeImpactComponent (roadmap S1: what this change affects)', () => {
  let fixture: ComponentFixture<ChangeImpactComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const render = async () => {
    await settle();
    fixture.detectChanges();
  };

  beforeEach(() => resolveComponentResources(() => Promise.resolve('')));
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });

  function setup(): void {
    TestBed.configureTestingModule({
      imports: [ChangeImpactComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('studio.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ChangeImpactComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('revisions', REVS);
    fixture.componentRef.setInput('draftVersion', 9);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  it('the latest revision against the current draft by default: paths, invalidation, trials, releases, bindings untouched', async () => {
    setup();
    http.expectOne(`${BASE}/studies/7/impact`).flush(ok(s1Impact()));
    await render();
    expect(q('rs-impact-summary')!.textContent).toContain(
      'revision 3 → the current draft (version 9)',
    );
    expect(q('rs-impact-invalidation')!.textContent).toContain('target');
    expect(q('rs-impact-invalidation')!.textContent).toContain('fits needed');
    expect(q('rs-impact-paths')!.textContent).toContain('target.profitAtr');
    expect(q('rs-impact-source')!.textContent).toContain('unchanged');
    expect(q('rs-impact-count-refit')!.textContent).toContain('2 refit');
    expect(q('rs-impact-trial-501')!.textContent).toContain('the target changed');
    expect(q('rs-impact-release-21')!.textContent).toContain('never changes in place');
    expect(q('rs-impact-binding-4')!.textContent).toContain('untouched');
    expect(q('rs-impact-binding-4')!.textContent).toContain('eurusd-h1-compression');
  });

  it('revision against revision; the same revision twice is refused without a call', async () => {
    setup();
    http.expectOne(`${BASE}/studies/7/impact`).flush(ok(s1Impact()));
    await render();
    const c = fixture.componentInstance;
    c.from = 103;
    c.to = 104;
    c.load();
    http
      .expectOne(`${BASE}/studies/7/impact?fromRevisionId=103&toRevisionId=104`)
      .flush(
        ok(
          s1Impact({
            to: {
              kind: 'revision',
              revisionId: 104,
              revisionNumber: 4,
              draftVersion: null,
              contentHash: 'h4',
              valid: true,
              problems: [],
            },
          }),
        ),
      );
    await render();
    expect(q('rs-impact-summary')!.textContent).toContain('revision 3 → revision 4');
    c.to = 103;
    c.load();
    await render();
    expect(el.textContent).toContain('Pick two different revisions');
  });

  it('not comparable: only the problems are reported; no binding is ever shown as touched', async () => {
    setup();
    http.expectOne(`${BASE}/studies/7/impact`).flush(
      ok(
        s1Impact({
          comparable: false,
          notComparableReason: 'the draft does not parse',
          to: {
            kind: 'draft',
            revisionId: null,
            revisionNumber: null,
            draftVersion: 9,
            contentHash: null,
            valid: false,
            problems: ['line 3: unexpected token'],
          },
        }),
      ),
    );
    await render();
    expect(q('rs-impact-not-comparable')!.textContent).toContain('the draft does not parse');
    expect(el.textContent).toContain('line 3: unexpected token');
    expect(q('rs-impact-bindings')).toBeNull();
  });
});
