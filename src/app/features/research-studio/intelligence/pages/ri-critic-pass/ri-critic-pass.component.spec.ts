import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RiCriticPassPageComponent } from './ri-critic-pass.component';
import { RI_URL, ok, paged, refused, settle } from '../../testing/ri-fixtures';
import { riBlindPass, riChallengePass } from '../../testing/ri-fixtures-design';

describe('RiCriticPassPageComponent (blind reconstruction before the challenge)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiCriticPassPageComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(id: string): void {
    TestBed.configureTestingModule({
      imports: [RiCriticPassPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions('intel.read'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
        { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id })) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(RiCriticPassPageComponent);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const render = async () => {
    await settle();
    fixture.detectChanges();
  };
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => {
    http?.verify();
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('a challenge pass shows its iteration’s blind pass FIRST, with what each was shown and withheld', async () => {
    setup('52');
    http.expectOne(`${RI_URL}/critic-passes/52`).flush(ok(riChallengePass()));
    await render();
    const blind = http.expectOne((r) =>
      r.urlWithParams.startsWith(`${RI_URL}/critic-passes/list?`),
    );
    expect(blind.request.urlWithParams).toContain('pass=Blind');
    expect(blind.request.urlWithParams).toContain('investigationId=21');
    blind.flush(ok(paged([riBlindPass(), riBlindPass({ id: 70, iteration: 2 })])));
    await render();
    const passes = [...el.querySelectorAll('article[data-testid^="ri-pass-"]')].map((a) =>
      a.getAttribute('data-testid'),
    );
    expect(passes).toEqual(['ri-pass-51', 'ri-pass-52']);
    expect(q('ri-pass-blind-51')!.textContent).toContain('Volatility regime');
    expect(q('ri-pass-hidden-51')!.textContent).toContain('recommendation');
    expect(q('ri-pass-objections-52')!.textContent).toContain('Re-run with 3 more folds');
    expect(q('ri-pass-challenge-52')!.textContent).toContain('no');
    // The page leads with the record: title, status in words, a KPI strip of the objections, UTC times.
    expect(el.querySelector('h2')!.textContent).toContain('Pass 2 — challenge');
    expect(q('ri-cp-summary')!.textContent).toContain('Different model');
    expect(q('ri-cp-summary')!.textContent).toContain('UTC');
    expect(q('ri-pass-objections-52')!.textContent).toContain('blocking');
    const rail = [...q('ri-cp-links')!.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(rail).toContain('/research-studio/intelligence/critic-passes/51');
    expect(rail).toContain('/research-studio/intelligence/design?investigationId=21');
  });

  it('a failed blind lookup is its own state, never "none recorded"', async () => {
    setup('52');
    http.expectOne(`${RI_URL}/critic-passes/52`).flush(ok(riChallengePass()));
    await render();
    http
      .expectOne((r) => r.urlWithParams.startsWith(`${RI_URL}/critic-passes/list?`))
      .flush(refused('The engine is busy.', '-11'));
    await render();
    expect(q('ri-cp-no-blind')).toBeNull();
    expect(q('ri-cp-blind-error')!.textContent).toContain('The engine is busy.');
  });

  it('a challenge without a recorded blind pass says so', async () => {
    setup('52');
    http.expectOne(`${RI_URL}/critic-passes/52`).flush(ok(riChallengePass()));
    await render();
    http
      .expectOne((r) => r.urlWithParams.startsWith(`${RI_URL}/critic-passes/list?`))
      .flush(ok(paged([])));
    await render();
    expect(q('ri-cp-no-blind')).not.toBeNull();
  });

  it('links the resolution that used the pass; none says no resolution has used it yet', async () => {
    setup('51');
    http
      .expectOne(`${RI_URL}/critic-passes/51`)
      .flush(ok(riBlindPass({ resolutionId: 61, resolutionLink: 'linked' })));
    await render();
    expect(q('ri-cp-resolution')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/critic-resolutions/61',
    );
    fixture.destroy();
    TestBed.resetTestingModule();
    setup('51');
    http
      .expectOne(`${RI_URL}/critic-passes/51`)
      .flush(ok(riBlindPass({ resolutionId: null, resolutionLink: 'none' })));
    await render();
    expect(q('ri-cp-resolution')!.textContent).toContain('no resolution has used this pass yet');
  });

  it('a blind pass needs no second read; hidden (sealed / private) is not found like a missing id', async () => {
    setup('51');
    http.expectOne(`${RI_URL}/critic-passes/51`).flush(ok(riBlindPass()));
    await render();
    expect(q('ri-pass-blind-51')).not.toBeNull();
    fixture.destroy();
    TestBed.resetTestingModule();
    setup('99');
    http.expectOne(`${RI_URL}/critic-passes/99`).flush(refused('Critic pass not found', '-14'));
    await render();
    expect(q('rs-panel-notFound')!.textContent).toContain('Hidden from you or does not exist');
  });
});
