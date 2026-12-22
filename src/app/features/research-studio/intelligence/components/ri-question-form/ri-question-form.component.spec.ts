import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

import { RI_URL, ok, refused, settle, typeInto } from '../../testing/ri-fixtures';
import { RiQuestionFormComponent } from './ri-question-form.component';

describe('RiQuestionFormComponent (POST questions — intel.review)', () => {
  beforeAll(async () => resolveJitResources());
  let f: ComponentFixture<RiQuestionFormComponent>;
  let http: HttpTestingController;
  const q = (id: string) => document.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const button = (text: string) =>
    [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!;
  const render = async () => {
    await settle();
    f.detectChanges();
  };

  function setup(...perms: string[]): void {
    TestBed.configureTestingModule({
      imports: [RiQuestionFormComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideAuthWithPermissions(...perms),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    f = TestBed.createComponent(RiQuestionFormComponent);
    document.body.appendChild(f.nativeElement);
    f.detectChanges();
  }

  afterEach(() => {
    http?.verify();
    f?.destroy();
    TestBed.resetTestingModule();
  });

  it('not offered without intel.review', () => {
    setup('intel.read');
    expect(q('ri-qform')).toBeNull();
  });

  it('records a question with its decision rule (declared before results) after a confirmation', async () => {
    setup('intel.read', 'intel.review');
    const created: number[] = [];
    f.componentInstance.created.subscribe((id) => created.push(id));
    expect((q('ri-qform-open') as HTMLButtonElement).disabled).toBe(true);
    typeInto(q('ri-qform-title'), 'Does compression add skill beyond momentum?');
    typeInto(q('ri-qform-decision'), 'Whether to keep compression features in the EURUSD H1 study');
    typeInto(q('ri-qform-explanations'), 'momentum already explains it\nregime artefact');
    typeInto(q('ri-qform-keys'), 'study:7 EURUSD/H1');
    typeInto(q('ri-qform-priority'), '5');
    await render();
    q('ri-qform-add')!.click();
    await render();
    typeInto(q('ri-qform-c-label-0'), 'brierSkill');
    await render();
    // threshold missing → the engine's rule refuses it, so does the form
    expect((q('ri-qform-open') as HTMLButtonElement).disabled).toBe(true);
    typeInto(q('ri-qform-c-th-0'), '0.01');
    typeInto(q('ri-qform-combine'), 'any');
    await render();
    q('ri-qform-open')!.click();
    await render();
    http.expectNone(`${RI_URL}/questions`);
    button('Record question').click();
    const req = http.expectOne(`${RI_URL}/questions`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      title: 'Does compression add skill beyond momentum?',
      decision: 'Whether to keep compression features in the EURUSD H1 study',
      decisionOwner: null,
      competingExplanations: ['momentum already explains it', 'regime artefact'],
      stopRule: null,
      decisionRule: {
        criteria: [{ label: 'brierSkill', op: '>=', threshold: 0.01 }],
        combine: 'any',
      },
      priority: 5,
      identityKeys: ['study:7', 'EURUSD/H1'],
    });
    req.flush(ok(52, 'Question recorded.'));
    await render();
    expect(q('ri-qform-result')!.textContent).toContain('Question recorded.');
    expect(q('ri-qform-result')!.querySelector('a')!.getAttribute('href')).toBe(
      '/research-studio/intelligence/questions/52',
    );
    expect(created).toEqual([52]);
  });

  it('a refusal is shown in place with the engine’s words', async () => {
    setup('intel.read', 'intel.review');
    typeInto(q('ri-qform-title'), 'T');
    typeInto(q('ri-qform-decision'), 'D');
    await render();
    q('ri-qform-open')!.click();
    await render();
    button('Record question').click();
    http
      .expectOne(`${RI_URL}/questions`)
      .flush(refused('At most 50 identity keys of 100 characters.', '-11'));
    await render();
    expect(q('ri-qform-result')!.textContent).toContain('At most 50 identity keys');
    expect(q('ri-qform-result')!.getAttribute('role')).toBe('alert');
  });
});
