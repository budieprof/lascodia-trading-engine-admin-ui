import { provideHttpClient } from '@angular/common/http';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { Router } from '@angular/router';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { ApiService } from '@core/api/api.service';
import { AuthService } from '@core/auth/auth.service';
import { canSee } from '@core/auth/route-access';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { NotificationService } from '@core/notifications/notification.service';
import { CurrencyPairsService } from '@core/services/currency-pairs.service';
import { ThemeService } from '@core/theme/theme.service';
import { PINE_EDITOR_LOADER } from '../pine-editor/pine-editor.component';
import { ScriptWorkbenchComponent } from '../script-workbench/script-workbench.component';
import { ImportScriptButtonComponent } from './import-script-dialog.component';

function render(...grants: string[]) {
  const who = { hasPermission: (p: string) => grants.includes(p), bff: true, platformStaff: false };
  const urls: string[] = [];
  const success = vi.fn();
  const navigate = vi.fn();
  const list = vi.fn(() => of({ data: { data: [] } }));
  let verified = 42;
  function call(url: string) {
    urls.push(url);
    const data = url.endsWith('/compile')
      ? { success: true, diagnostics: [], declaration: { kind: 'strategy', title: 'Example' } }
      : url.endsWith('/draft-verification')
        ? verified
        : 42;
    return of({ status: true, data });
  }
  TestBed.configureTestingModule({
    imports: [ImportScriptButtonComponent],
    providers: [
      provideHttpClient(),
      { provide: ApiService, useValue: { post: call, get: call } },
      { provide: AuthService, useValue: who },
      { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: '' } },
      { provide: NotificationService, useValue: { success } },
      { provide: CurrencyPairsService, useValue: { list } },
      { provide: Router, useValue: { navigate } },
      { provide: ThemeService, useValue: { theme: signal('light') } },
      {
        provide: PINE_EDITOR_LOADER,
        useValue: () => Promise.reject(new Error('Use fallback editor')),
      },
    ],
  });
  const fixture = TestBed.createComponent(ImportScriptButtonComponent);
  fixture.detectChanges();
  const trigger = fixture.nativeElement.querySelector('button.trigger') as HTMLButtonElement | null;
  return {
    who,
    fixture,
    trigger,
    success,
    navigate,
    list,
    urls,
    verifyAs: (id: number) => (verified = id),
  };
}

describe('Draft-only strategy import', () => {
  it('compiles and verifies the new id without reading strategy inventory or accounts', async () => {
    const { who, fixture, trigger, success, navigate, list, urls } = render('strategies.import');
    expect(canSee('/strategy-import', who)).toBe(true);
    expect(canSee('/strategies/42', who)).toBe(false);
    expect(trigger?.textContent).toContain('Import Pine');
    trigger!.click();
    fixture.detectChanges();
    const editor = fixture.debugElement.query(By.directive(ScriptWorkbenchComponent))
      .componentInstance as ScriptWorkbenchComponent;
    fixture.componentInstance.symbol.set('EURUSD');
    editor.source.set('//@version=6\nstrategy("Example")');
    fixture.detectChanges();
    await editor.compileNow(true);
    fixture.detectChanges();
    expect(fixture.componentInstance.canImport()).toBe(true);
    await fixture.componentInstance.submit();
    expect(urls).toEqual([
      '/strategy/import/compile',
      '/strategy/import',
      '/strategy/42/draft-verification',
    ]);
    expect(list).not.toHaveBeenCalled();
    expect(success).toHaveBeenCalledWith(expect.stringContaining('#42'));
    expect(navigate).not.toHaveBeenCalled();
  });

  it('does not report success or import twice when verification fails', async () => {
    const { fixture, verifyAs, success, navigate, urls } = render(
      'strategies.import',
      'strategies.read',
    );
    const dialog = fixture.componentInstance;
    dialog.openDialog();
    dialog.symbol.set('EURUSD');
    dialog.content.set('//@version=6\nstrategy("Example")');
    verifyAs(43);
    await dialog.submit();
    expect(success).not.toHaveBeenCalled();
    expect(navigate).not.toHaveBeenCalled();
    expect(dialog.error()).toContain('#42');
    verifyAs(42);
    await dialog.submit();
    expect(urls.filter((url) => url === '/strategy/import')).toHaveLength(1);
    expect(navigate).toHaveBeenCalledWith(['/strategies', 42]);
  });

  it('hides the trigger and refuses submission without the import grant', async () => {
    const { who, trigger, fixture, urls } = render('strategies.read', 'strategies.edit');
    expect(canSee('/strategy-import', who)).toBe(false);
    expect(trigger).toBeNull();
    const dialog = fixture.componentInstance;
    dialog.openDialog();
    dialog.symbol.set('EURUSD');
    dialog.content.set('//@version=6\nstrategy("Example")');
    await dialog.submit();
    expect(urls).toEqual([]);
  });
});

describe('Import dialog keyboard (UI5 / A09 K2–K5, K7)', () => {
  it('moves focus in, closes on Escape from a field and returns focus to the trigger', async () => {
    const { fixture, trigger } = render('strategies.import');
    document.body.appendChild(fixture.nativeElement);
    trigger!.focus();
    trigger!.click();
    fixture.detectChanges();
    await new Promise((r) => setTimeout(r, 0));
    const dialog = fixture.nativeElement.querySelector('[role="dialog"]') as HTMLElement;
    expect(dialog.contains(document.activeElement)).toBe(true);

    const field = dialog.querySelector('input') as HTMLInputElement;
    field.focus();
    field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    fixture.nativeElement.remove();
  });

  it('marks the symbol required and gives the blocked Import its reason as text', () => {
    const { fixture, trigger } = render('strategies.import');
    trigger!.click();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    const symbol = el.querySelector('input[list="import-pine-symbols"]') as HTMLInputElement;
    expect(symbol.getAttribute('aria-required')).toBe('true');
    const importBtn = [...el.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Import',
    )!;
    const describedBy = importBtn.getAttribute('aria-describedby');
    expect(describedBy).toBe('import-pine-blocked');
    expect(el.querySelector('#import-pine-blocked')?.textContent?.trim()).toBeTruthy();
  });
});
