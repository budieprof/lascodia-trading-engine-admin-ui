import { expectTableFocus } from '../../testing/table-focus';
import { describe, expect, it } from 'vitest';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { buildConflict } from '../../model/draft-conflict';
import { ConflictPanelComponent, type ConflictChoice } from './conflict-panel.component';

const settle = () => new Promise((r) => setTimeout(r, 0));

const BASE = { studyJson: '{\n  "seed": 1,\n  "a": 1\n}', featureSource: '// base', name: 'S' };
const MINE = { ...BASE, studyJson: '{\n  "seed": 7,\n  "a": 1\n}' };
const THEIRS = { ...BASE, featureSource: '// saved in the other tab' };

describe('ConflictPanelComponent (every choice is confirmed first)', () => {
  let fixture: ComponentFixture<ConflictPanelComponent>;
  let el: HTMLElement;
  let chosen: ConflictChoice[] = [];

  async function setup(): Promise<void> {
    chosen = [];
    TestBed.configureTestingModule({ imports: [ConflictPanelComponent] });
    fixture = TestBed.createComponent(ConflictPanelComponent);
    fixture.componentRef.setInput('conflict', buildConflict(BASE, MINE, THEIRS, 5, 'saveRefused'));
    fixture.componentInstance.choose.subscribe((c) => chosen.push(c));
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    el = fixture.nativeElement as HTMLElement;
  }
  const button = (text: string, inDialog = false) =>
    Array.from(
      el.querySelectorAll<HTMLButtonElement>(inDialog ? '[role="dialog"] button' : 'button'),
    ).find((b) => b.textContent?.trim() === text);
  const render = async () => {
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
  };

  for (const [label, confirm, choice] of [
    ['Use the merge (both edits)', 'Save the merge', 'merged'],
    ['Keep this tab’s version', 'Save this tab’s version', 'mine'],
    ['Take the saved version', 'Take the saved version', 'theirs'],
  ] as const) {
    it(`"${label}" asks first and keeps both sides as copies; only the confirmation chooses`, async () => {
      await setup();
      button(label)!.click();
      await render();
      expect(chosen).toEqual([]);
      expect(el.querySelector('[data-testid="rs-conflict-confirm"]')!.textContent).toContain(
        'Both sides are kept as copies',
      );
      button(confirm, true)!.click();
      await render();
      expect(chosen).toEqual([choice]);
      expect(el.querySelector('[role="dialog"]')).toBeNull();
    });
  }

  it('lets the keyboard reach the changed settings', async () => {
    await setup();
    expectTableFocus(el.querySelector('table.tbl'), 'Settings that differ');
  });

  it('lets the keyboard reach each source comparison by name', async () => {
    await setup();
    const diffs = el.querySelectorAll('app-rs-diff-view table');
    expectTableFocus(diffs[0], 'Document differences');
    expectTableFocus(diffs[1], 'Feature program differences');
  });

  it('Cancel chooses nothing', async () => {
    await setup();
    button('Keep this tab’s version')!.click();
    await render();
    button('Cancel', true)!.click();
    await render();
    expect(chosen).toEqual([]);
  });
});
