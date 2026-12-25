import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { resolveJitResources } from '@shared/testing/jit-resources';

import { RkChipComponent } from './rk-chip.component';
import { RkConfirmActionComponent } from './rk-confirm-action.component';
import { RkFactGridComponent } from './rk-fact-grid.component';
import { RkPageShellComponent } from './rk-page-shell.component';
import { RkSplitViewComponent } from './rk-split-view.component';
import { RkStateComponent } from './rk-state.component';
import { RkTabNavComponent } from './rk-tab-nav.component';
import { linkState } from './rk-states';

const settle = () => new Promise((r) => setTimeout(r, 0));

@Component({
  standalone: true,
  imports: [RkPageShellComponent, RkChipComponent],
  template: `
    <rk-page-shell
      [level]="level()"
      eyebrow="Investigation #21"
      title="Compression vs momentum"
      [trail]="[
        { label: 'Research Intelligence', route: '/ri' },
        { kind: 'Question', label: '#41', route: '/ri/questions/41' },
        { kind: 'Programme', label: '#3', withheld: true },
        { kind: 'Investigation', label: '#21' },
      ]"
      [facts]="[
        { label: 'Decision', value: 'Adopt or not' },
        { label: 'Mandate', value: null },
      ]"
      [kpis]="[{ label: 'Open objections', value: 2, caption: '1 blocking', testId: 'k-obj' }]"
      asOf="2026-12-22T14:05:00Z"
      source="engine record v3"
      [rail]="true"
    >
      <rk-chip rkStatus tone="info" label="Analysing" />
      <button rkActions type="button" class="btn btn-sm">Refresh</button>
      <p>body</p>
      <p rkRail>rail</p>
    </rk-page-shell>
  `,
})
class ShellHost {
  readonly level = signal<1 | 2>(2);
}

@Component({
  standalone: true,
  imports: [RkSplitViewComponent],
  template: `
    <rk-split-view [open]="open()" title="Trading day 2026-12-15" (closed)="open.set(false)">
      <button type="button" id="row">row</button>
      <div rkDetail><p id="detail">detail</p></div>
    </rk-split-view>
  `,
})
class SplitHost {
  readonly open = signal(true);
}

@Component({
  standalone: true,
  imports: [RkConfirmActionComponent],
  template: `
    <rk-confirm-action
      label="Revoke"
      summary="Revokes the mandate."
      [changes]="['The mandate stops admitting work']"
      [unchanged]="['Finished findings stay']"
      word="REVOKE"
      variant="destructive"
      (confirmed)="fired.set(fired() + 1)"
    />
  `,
})
class ConfirmHost {
  readonly fired = signal(0);
}

describe('Research kit components', () => {
  beforeAll(async () => resolveJitResources());
  afterEach(() => TestBed.resetTestingModule());

  it('page shell: related-records trail (withheld dashed), heading level, facts with "not sent", one as-of', async () => {
    TestBed.configureTestingModule({ imports: [ShellHost], providers: [provideRouter([])] });
    const f = TestBed.createComponent(ShellHost);
    f.detectChanges();
    await settle();
    const el = f.nativeElement as HTMLElement;
    const trail = el.querySelector('nav[aria-label="Related records"]')!;
    expect(trail.querySelectorAll('a')).toHaveLength(2);
    expect(trail.textContent).toContain('Programme — hidden from you or does not exist');
    expect(trail.querySelector('[aria-current="page"]')!.textContent).toContain('#21');
    expect(el.querySelector('h2')!.textContent).toContain('Compression vs momentum');
    expect(el.querySelector('h1')).toBeNull();
    expect(el.textContent).toContain('not sent');
    expect(el.querySelector('[data-testid="k-obj"]')!.textContent!.trim()).toBe('2');
    expect(el.textContent).toContain('1 blocking');
    expect(el.textContent).toContain('as of 22 Dec 2026, 14:05 UTC');
    expect(el.textContent).toContain('engine record v3');
    expect(el.querySelector('aside')!.textContent).toContain('rail');
    f.componentInstance.level.set(1);
    f.detectChanges();
    expect(el.querySelector('h1')!.textContent).toContain('Compression vs momentum');
  });

  it('chip: the visible text comes first in the accessible name, then the tone word', async () => {
    TestBed.configureTestingModule({ imports: [RkChipComponent], providers: [provideRouter([])] });
    const f = TestBed.createComponent(RkChipComponent);
    f.componentRef.setInput('state', linkState('withheld'));
    f.detectChanges();
    await settle();
    const text = (f.nativeElement as HTMLElement).textContent!.replace(/\s+/g, ' ').trim();
    // The glyph (aria-hidden) leads; the gap after it is CSS (Angular drops whitespace between elements).
    expect(text.startsWith('⊘')).toBe(true);
    expect(text.replace(/^⊘\s*/, '').startsWith('Hidden from you or does not exist')).toBe(true);
    expect(text).toContain('(hidden)');
  });

  it('state: no permission names the key and why; panel states keep the rs-panel-* test ids', async () => {
    TestBed.configureTestingModule({ imports: [RkStateComponent] });
    const f = TestBed.createComponent(RkStateComponent);
    f.componentRef.setInput('status', 'noPermission');
    f.componentRef.setInput('permission', 'portfolio.manage');
    f.componentRef.setInput('why', 'queueing a comparison charges a look at history');
    f.detectChanges();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('[role="alert"]')!.textContent).toContain('portfolio.manage');
    expect(el.textContent).toContain('queueing a comparison');
    expect(el.querySelector('[data-testid="rk-state-noPermission"]')).not.toBeNull();
    f.componentRef.setInput('status', null);
    f.componentRef.setInput('panel', { status: 'notFound', message: 'Investigation not found' });
    f.detectChanges();
    expect(el.querySelector('[data-testid="rs-panel-notFound"]')!.textContent).toContain(
      'Investigation not found',
    );
    // Kit v3: nothing was read, so there is nothing to retry; the title says hidden-or-missing.
    expect(el.querySelector('button')).toBeNull();
    expect(el.textContent).toContain('Hidden from you or does not exist');
    f.componentRef.setInput('showRetry', true);
    f.detectChanges();
    expect(el.querySelector('button')!.textContent).toContain('Retry');
    f.componentRef.setInput('showRetry', null);
    f.componentRef.setInput('panel', { status: 'unavailable', message: null });
    f.detectChanges();
    expect(el.querySelector('[data-testid="rk-state-unavailable"]')!.textContent).toContain(
      'Not available yet',
    );
    f.componentRef.setInput('panel', {
      status: 'refused',
      message: 'The window is at most 400 days.',
    });
    f.detectChanges();
    expect(el.querySelector('[data-testid="rk-state-refused"]')!.textContent).toContain('400 days');
    f.componentRef.setInput('panel', { status: 'ready', message: null });
    f.detectChanges();
    expect(el.textContent!.trim()).toBe('');
  });

  it('fact grid: units after numbers, links for records, an explicit empty word', async () => {
    TestBed.configureTestingModule({
      imports: [RkFactGridComponent],
      providers: [provideRouter([])],
    });
    const f = TestBed.createComponent(RkFactGridComponent);
    f.componentRef.setInput('facts', [
      { label: 'Net', value: 12, unit: 'USD' },
      { label: 'Mandate', value: '#12', route: ['/m', 12] },
      { label: 'Run', value: null, empty: 'none running' },
    ]);
    f.detectChanges();
    await settle();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('dt')).toHaveLength(3);
    expect(el.querySelector('.num')!.textContent).toContain('12');
    expect(el.querySelector('.unit')!.textContent).toBe('USD');
    expect(el.querySelector('a')!.getAttribute('href')).toBe('/m/12');
    expect(el.textContent).toContain('none running');
  });

  it('split view: a labelled dialog region; Close emits closed', async () => {
    TestBed.configureTestingModule({ imports: [SplitHost] });
    const f = TestBed.createComponent(SplitHost);
    f.detectChanges();
    await settle();
    const el = f.nativeElement as HTMLElement;
    const dialog = el.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute('aria-labelledby')).toBe(dialog.querySelector('h3')!.id);
    expect(dialog.querySelector('#detail')).not.toBeNull();
    (dialog.querySelector('button') as HTMLButtonElement).click();
    f.detectChanges();
    expect(f.componentInstance.open()).toBe(false);
    expect(el.querySelector('[role="dialog"]')).toBeNull();
    expect(el.querySelector('#row')).not.toBeNull();
  });

  it('confirm action: one click only opens; confirm waits for the typed word', async () => {
    TestBed.configureTestingModule({ imports: [ConfirmHost] });
    const f = TestBed.createComponent(ConfirmHost);
    f.detectChanges();
    await settle();
    const el = f.nativeElement as HTMLElement;
    (el.querySelector('button') as HTMLButtonElement).click();
    f.detectChanges();
    await settle();
    expect(f.componentInstance.fired()).toBe(0);
    const dialog = el.querySelector('[role="dialog"]')!;
    expect(dialog.textContent).toContain('What changes');
    expect(dialog.textContent).toContain('What does not change');
    expect(dialog.textContent).toContain('Cannot be undone.');
    const confirm = [...dialog.querySelectorAll('button')].find((b) =>
      b.textContent!.includes('Revoke'),
    ) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    const input = dialog.querySelector('[data-testid="typed-confirm"]') as HTMLInputElement;
    input.value = 'REVOKE';
    input.dispatchEvent(new Event('input'));
    f.detectChanges();
    await settle();
    expect(confirm.disabled).toBe(false);
    confirm.click();
    f.detectChanges();
    expect(f.componentInstance.fired()).toBe(1);
  });

  it('tab nav: every tab keeps its link and test id; without layout all sit in the row and More is absent', async () => {
    TestBed.configureTestingModule({
      imports: [RkTabNavComponent],
      providers: [provideRouter([])],
    });
    const f = TestBed.createComponent(RkTabNavComponent);
    f.componentRef.setInput('label', 'Research Intelligence');
    f.componentRef.setInput('testIdPrefix', 'ri-tab-');
    f.componentRef.setInput('tabs', [
      { path: '.', label: 'Briefing', exact: true, testId: 'ri-tab-briefing' },
      { path: 'findings', label: 'Findings', testId: 'ri-tab-findings' },
      { path: 'admin', label: 'Admin', testId: 'ri-tab-admin', marker: '●' },
    ]);
    f.detectChanges();
    await settle();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelector('nav')!.getAttribute('aria-label')).toBe('Research Intelligence');
    expect(el.querySelector('[data-testid="ri-tab-findings"]')!.getAttribute('href')).toBe(
      '/findings',
    );
    expect(el.querySelectorAll('.row a')).toHaveLength(3);
    expect(el.querySelector('[data-testid="ri-tab-more"]')).toBeNull();
    expect(el.querySelector('[data-testid="ri-tab-admin"]')!.textContent).toContain('Admin');
  });
});
