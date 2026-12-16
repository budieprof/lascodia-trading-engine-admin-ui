import { afterEach, describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { RUNTIME_CONFIG } from '@core/config/runtime-config';

import { OwnerPickerComponent, ownerCandidateName } from './owner-picker.component';
import type { StudyOwnerCandidate } from '../../types/governance.types';

const BASE = 'http://test/api/v1/lascodia-trading-engine/research-studio';
const ok = <T>(data: T) => ({ data, status: true, message: 'Successful', responseCode: '00' });
const settle = () => new Promise((r) => setTimeout(r, 0));

const CANDIDATES: StudyOwnerCandidate[] = [
  { adminUserId: 1, displayName: 'Ana Owner', username: 'ana', isCurrentOwner: true },
  { adminUserId: 5, displayName: 'Bea Smith', username: 'bea', isCurrentOwner: false },
  { adminUserId: 9, displayName: null, username: 'carl', isCurrentOwner: false },
];

describe('OwnerPickerComponent (review fix: name an owner from the members list)', () => {
  let fixture: ComponentFixture<OwnerPickerComponent>;
  let http: HttpTestingController;
  let el: HTMLElement;
  let picked: (StudyOwnerCandidate | null)[];

  function setup(): void {
    TestBed.configureTestingModule({
      imports: [OwnerPickerComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(OwnerPickerComponent);
    fixture.componentRef.setInput('studyId', 7);
    picked = [];
    fixture.componentInstance.picked.subscribe((c) => picked.push(c));
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const q = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }
  const key = (k: string) =>
    (q('rs-owner-search') as HTMLInputElement).dispatchEvent(
      new KeyboardEvent('keydown', { key: k, cancelable: true }),
    );

  afterEach(() => http.verify());

  it('lists the candidates, marks the current owner and picks with the keyboard', async () => {
    setup();
    http.expectOne(`${BASE}/studies/7/owner-candidates?take=20`).flush(ok(CANDIDATES));
    await render();
    const combo = q('rs-owner-search') as HTMLInputElement;
    combo.dispatchEvent(new Event('focus'));
    await render();
    expect(combo.getAttribute('aria-expanded')).toBe('true');
    expect(q('rs-owner-options')!.getAttribute('role')).toBe('listbox');
    expect(q('rs-owner-option-1')!.getAttribute('aria-disabled')).toBe('true');
    expect(q('rs-owner-option-1')!.textContent).toContain('current owner');
    expect(q('rs-owner-option-9')!.textContent).toContain('carl');
    // ArrowDown → first (the current owner): Enter refuses it, says why
    key('ArrowDown');
    await render();
    key('Enter');
    await render();
    expect(q('rs-owner-chosen')!.textContent).toContain('Ana Owner already owns this study.');
    expect(picked).toEqual([]);
    key('ArrowDown');
    await render();
    expect(combo.getAttribute('aria-activedescendant')).toContain('opt-1');
    key('Enter');
    await render();
    expect(picked[0]?.adminUserId).toBe(5);
    expect(q('rs-owner-chosen')!.textContent).toContain('Bea Smith');
    expect(combo.getAttribute('aria-expanded')).toBe('false');
    // End wraps to the last; Escape closes the list
    key('ArrowDown');
    key('End');
    await render();
    expect(combo.getAttribute('aria-activedescendant')).toContain('opt-2');
    key('Escape');
    await render();
    expect(q('rs-owner-options')).toBeNull();
  });

  it('searches the engine debounced, dropping the earlier request, and says when nothing matches', async () => {
    setup();
    http.expectOne(`${BASE}/studies/7/owner-candidates?take=20`).flush(ok(CANDIDATES));
    await render();
    const combo = q('rs-owner-search') as HTMLInputElement;
    combo.value = 'zz';
    combo.dispatchEvent(new Event('input'));
    combo.value = 'zzz';
    combo.dispatchEvent(new Event('input'));
    await new Promise((r) => setTimeout(r, 350));
    http.expectOne(`${BASE}/studies/7/owner-candidates?search=zzz&take=20`).flush(ok([]));
    await render();
    expect(el.textContent).toContain('No member holding studio.edit matches “zzz”.');
  });

  it('names a candidate by display name, else username, else id', () => {
    expect(ownerCandidateName(CANDIDATES[1])).toBe('Bea Smith');
    expect(ownerCandidateName(CANDIDATES[2])).toBe('carl');
    expect(
      ownerCandidateName({
        adminUserId: 4,
        displayName: ' ',
        username: null,
        isCurrentOwner: false,
      }),
    ).toBe('user #4');
  });
});
