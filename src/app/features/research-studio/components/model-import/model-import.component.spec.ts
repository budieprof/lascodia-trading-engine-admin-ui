import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { resolveJitResources } from '@shared/testing/jit-resources';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { ModelImportComponent } from './model-import.component';

const RS = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const settle = (ms = 0) => new Promise((r) => setTimeout(r, ms));

async function sha256(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

describe('ModelImportComponent (W9 supported inference adapter)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<ModelImportComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;

  function setup(readOnly = false): void {
    TestBed.configureTestingModule({
      imports: [ModelImportComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideAuthWithPermissions('studio.import'),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ModelImportComponent);
    fixture.componentRef.setInput('studyId', 7);
    fixture.componentRef.setInput('readOnly', readOnly);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  async function render(): Promise<void> {
    await settle(5);
    fixture.detectChanges();
    await settle(5);
    fixture.detectChanges();
  }
  async function type(id: string, value: string): Promise<void> {
    const i = q(id) as HTMLInputElement | HTMLTextAreaElement;
    i.value = value;
    i.dispatchEvent(new Event('input'));
    await render();
  }
  async function pickFile(bytes: Uint8Array, name: string): Promise<void> {
    const input = q('rs-mi-file') as HTMLInputElement;
    const file = {
      name,
      size: bytes.length,
      arrayBuffer: async () => bytes.buffer.slice(0),
    } as unknown as File;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
    await render();
  }

  afterEach(() => http?.verify());

  it.each([
    ['a Python pickle', [0x80, 0x04, 0x95, 0x00]],
    ['a zip archive', [0x50, 0x4b, 0x03, 0x04]],
    ['an ELF executable', [0x7f, 0x45, 0x4c, 0x46]],
    ['ONNX / protobuf', [0x08, 0x07, 0x00, 0x12]],
  ])('refuses %s in the browser; nothing is sent', async (_label, head) => {
    setup();
    await pickFile(new Uint8Array([...head, 1, 2, 3]), 'model.bin');
    expect(q('rs-mi-refused')).not.toBeNull();
    expect((q('rs-mi-json') as HTMLTextAreaElement).value).toBe('');
    http.expectNone(`${RS}/studies/7/model-imports`);
  });

  it('a JSON model is imported with the SHA-256 of the exact bytes, and the checks are shown', async () => {
    setup();
    const model = '{"weights":[0.5,-0.25],"intercept":0.1}';
    await type('rs-mi-json', model);
    await type('rs-mi-features', 'momentum, compression');
    const vectors = Array.from({ length: 8 }, (_, i) => `${i}, ${i / 10} => 0.5`).join('\n');
    await type('rs-mi-vectors', vectors);
    await type('rs-mi-trainer', 'sklearn-logistic');
    await type('rs-mi-trainer-version', '1.5.0');
    const expected = await sha256(model);
    expect(q('rs-mi-sha')!.textContent).toContain(expected);
    expect(q('rs-mi-problems')).toBeNull();
    (q('rs-mi-submit') as HTMLButtonElement).click();
    await render();
    const req = http.expectOne(`${RS}/studies/7/model-imports`);
    expect(req.request.body).toMatchObject({
      format: 'studio-logistic/1',
      modelJson: model,
      sha256: expected,
      featureNames: ['momentum', 'compression'],
      trainerName: 'sklearn-logistic',
      trainerVersion: '1.5.0',
    });
    expect(req.request.body.knownVectors).toHaveLength(8);
    req.flush({
      status: true,
      message: 'Verified',
      responseCode: '00',
      data: {
        id: 4,
        status: 'Verified',
        format: 'studio-logistic/1',
        contentHash: expected,
        checks: ['known vectors 8/8 within 1e-6'],
        errors: [],
        artifactId: 90,
      },
    });
    await render();
    expect(q('rs-mi-checks')!.textContent).toContain('known vectors 8/8');
  });

  it('a rejected import shows the engine errors (not a generic failure)', async () => {
    setup();
    await type('rs-mi-json', '{"weights":[1]}');
    await type('rs-mi-features', 'x');
    await type('rs-mi-vectors', Array.from({ length: 8 }, (_, i) => `${i} => 0.1`).join('\n'));
    await type('rs-mi-trainer', 't');
    await type('rs-mi-trainer-version', '1');
    (q('rs-mi-submit') as HTMLButtonElement).click();
    await render();
    http.expectOne(`${RS}/studies/7/model-imports`).flush({
      status: false,
      message: 'Rejected',
      responseCode: '-11',
      data: {
        id: 5,
        status: 'Rejected',
        format: 'studio-logistic/1',
        contentHash: 'x',
        checks: [],
        errors: ['known vector 3: engine 0.73 vs 0.1'],
        artifactId: null,
      },
    });
    await render();
    expect(q('rs-mi-errors')!.textContent).toContain('known vector 3');
  });

  it('read-only: the import cannot be sent', async () => {
    setup(true);
    const submit = q('rs-mi-submit') as HTMLButtonElement | null;
    expect(submit === null || submit.disabled).toBe(true);
  });
});
