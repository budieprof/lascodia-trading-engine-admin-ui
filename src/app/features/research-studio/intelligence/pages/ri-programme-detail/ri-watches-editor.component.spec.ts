import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { blankRow, type WatchRow } from '../../model/ri-programme-watch';
import { settle, typeInto } from '../../testing/ri-fixtures';
import { RiWatchesEditorComponent } from './ri-watches-editor.component';

@Component({
  standalone: true,
  imports: [RiWatchesEditorComponent],
  template: `<app-ri-watches-editor [(rows)]="rows" testId="w" />`,
})
class HostComponent {
  readonly rows = signal<WatchRow[]>([]);
}

describe('RiWatchesEditorComponent', () => {
  beforeAll(async () => resolveJitResources());
  let fixture: ComponentFixture<HostComponent>;
  let el: HTMLElement;
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  async function render(): Promise<void> {
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => {
    fixture?.destroy();
    TestBed.resetTestingModule();
  });

  function setup(rows: WatchRow[] = []): void {
    TestBed.configureTestingModule({ imports: [HostComponent] });
    fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.rows.set(rows);
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }

  it('adds, edits and removes labelled rows; the host sees every change', async () => {
    setup();
    q('w-add')!.click();
    await render();
    expect(fixture.componentInstance.rows()).toHaveLength(1);
    const labels = [...el.querySelectorAll('label')].map((l) => l.textContent?.trim() ?? '');
    expect(labels.some((t) => t.startsWith('Trigger'))).toBe(true);
    expect(labels.some((t) => t.startsWith('Every (hours)'))).toBe(true);
    typeInto(q('w-symbols-0'), 'GBPUSD');
    await render();
    expect(fixture.componentInstance.rows()[0].symbols).toBe('GBPUSD');
    q('w-remove-0')!.click();
    await render();
    expect(fixture.componentInstance.rows()).toEqual([]);
  });

  it('sources appear for New evidence only, and the problems are shown in place', async () => {
    setup([{ ...blankRow(), kind: 'NewEvidence' }]);
    await render();
    expect(q('w-hours-0')).toBeNull();
    expect(q('w-problems')!.textContent).toContain('choose at least one evidence source');
    (q('w-source-0-studyRun') as HTMLInputElement).click();
    await render();
    expect(fixture.componentInstance.rows()[0].sources).toEqual(['studyRun']);
    expect(q('w-problems')).toBeNull();
    (q('w-source-0-studyRun') as HTMLInputElement).click();
    await render();
    expect(fixture.componentInstance.rows()[0].sources).toEqual([]);
  });
});
