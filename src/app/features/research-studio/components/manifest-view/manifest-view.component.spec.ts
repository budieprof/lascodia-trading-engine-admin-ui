import { expectTableFocus } from '../../testing/table-focus';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { resolveJitResources } from '@shared/testing/jit-resources';

import type { NotebookManifest } from '../../types/governance.types';
import { ManifestViewComponent } from './manifest-view.component';

const MANIFEST: NotebookManifest = {
  id: 3,
  sessionId: 11,
  studyId: 7,
  kind: 'final',
  sequence: 2,
  imageRef: 'ghcr.io/lascodia/kernel@sha256:aaa',
  imageDigest: 'sha256:aaa',
  pythonVersion: '3.12.4',
  packages: [{ name: 'numpy', version: '2.1.0' }],
  packagesSha256: 'p'.repeat(64),
  executedCells: [
    {
      seq: 1,
      notebook: 'a.ipynb',
      cellId: 'c1',
      executionCount: 1,
      codeSha256: 'c'.repeat(64),
      atUtc: null,
      ok: true,
    },
  ],
  inputs: [
    {
      method: 'GET',
      path: '/research-studio/studies/7',
      status: 200,
      bodySha256: null,
      atUtc: null,
    },
  ],
  scriptSha256: 's'.repeat(64),
  scriptKept: true,
  manifestSha256: 'm'.repeat(64),
  sizeBytes: 2048,
  capturedAtUtc: '2026-12-15T10:00:00Z',
  imageMatchesPin: true,
};

describe('ManifestViewComponent (W9 reproducibility manifest)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<ManifestViewComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function render(m: Partial<NotebookManifest>): void {
    TestBed.configureTestingModule({
      imports: [ManifestViewComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ManifestViewComponent);
    fixture.componentRef.setInput('manifest', { ...MANIFEST, ...m });
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

  afterEach(() => http?.verify());

  it('lets the keyboard reach the packages in a manifest', () => {
    render({ packages: [{ name: 'sample', version: '1' }] });
    expectTableFocus(el.querySelector('table'), 'Notebook packages');
  });

  it('a kernel that ran the pinned image is fine; one that did not is a WARNING alert', () => {
    render({});
    expect(q('rs-manifest-image')!.getAttribute('role')).toBeNull();
    TestBed.resetTestingModule();
    render({ imageMatchesPin: false, imageDigest: 'sha256:bbb' });
    const w = q('rs-manifest-image')!;
    expect(w.getAttribute('role')).toBe('alert');
    expect(w.textContent!.toLowerCase()).toContain('pin');
  });

  it('the script download is disabled with the reason when the bytes were dropped', () => {
    render({ scriptKept: false });
    const b = q('rs-manifest-script') as HTMLButtonElement;
    expect(b.disabled).toBe(true);
    expect(el.textContent!.toLowerCase()).toContain('quota');
  });

  it('the script download asks the engine for that manifest’s script', () => {
    render({});
    const b = q('rs-manifest-script') as HTMLButtonElement;
    expect(b.disabled).toBe(false);
    b.click();
    const req = http.expectOne(
      'http://test/api/v1/lascodia-trading-engine/research-studio/notebooks/11/manifests/2/script',
    );
    expect(req.request.responseType).toBe('blob');
    req.flush(
      new Blob(['{"status":false,"message":"gone","responseCode":"-14"}'], {
        type: 'application/json',
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      },
    );
  });

  it('lists the package lock and filters it', () => {
    render({
      packages: [
        { name: 'numpy', version: '2.1.0' },
        { name: 'pandas', version: '2.2.3' },
      ],
    });
    const search = q('rs-manifest-pkg-search') as HTMLInputElement;
    expect(el.textContent).toContain('pandas');
    search.value = 'num';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.textContent).toContain('numpy');
  });
});
