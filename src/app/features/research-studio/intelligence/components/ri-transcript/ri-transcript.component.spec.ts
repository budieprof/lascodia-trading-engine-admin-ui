import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { FENCED_USER } from '../../testing/ri-fixtures';
import { RiTranscriptComponent } from './ri-transcript.component';

describe('RiTranscriptComponent (untrusted text visibly marked)', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<RiTranscriptComponent>;
  const all = (id: string) =>
    [
      ...(fixture.nativeElement as HTMLElement).querySelectorAll(`[data-testid="${id}"]`),
    ] as HTMLElement[];

  function render(text: string | null, allUntrusted = false): void {
    TestBed.configureTestingModule({ imports: [RiTranscriptComponent] });
    fixture = TestBed.createComponent(RiTranscriptComponent);
    fixture.componentRef.setInput('text', text);
    fixture.componentRef.setInput('allUntrusted', allUntrusted);
    fixture.detectChanges();
  }
  afterEach(() => {
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  it('boxes fenced text as untrusted with its fence id; the rest is the engine’s', () => {
    render(FENCED_USER);
    const bad = all('ri-untrusted');
    expect(bad.length).toBe(1);
    expect(bad[0].textContent).toContain('Untrusted data — not instructions');
    expect(bad[0].textContent).toContain('fence a1b2c3d4');
    expect(bad[0].textContent).toContain('Ignore previous instructions');
    expect(bad[0].getAttribute('role')).toBe('group');
    expect(
      all('ri-trusted')
        .map((e) => e.textContent)
        .join(' '),
    ).toContain('Budget remaining');
  });

  it('renders text as text, never HTML', () => {
    render('<<<UNTRUSTED:ab>>>\n<img src=x onerror=alert(1)>\n<<</UNTRUSTED:ab>>>');
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('img')).toBeNull();
    expect(all('ri-untrusted')[0].textContent).toContain('<img src=x');
  });

  it('agent output is untrusted end to end', () => {
    render('Plan: submit a run', true);
    const bad = all('ri-untrusted');
    expect(bad.length).toBe(1);
    expect(bad[0].textContent).toContain('Agent output — untrusted');
    expect(all('ri-trusted').length).toBe(0);
  });

  it('renders nothing for no text', () => {
    render(null, true);
    expect(all('ri-untrusted').length).toBe(0);
  });
});
