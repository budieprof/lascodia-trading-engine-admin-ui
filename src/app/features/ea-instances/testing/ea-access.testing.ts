import type { EnvironmentProviders, Provider, Type } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { of, type Observable } from 'rxjs';

import { Permission } from '@core/auth/permissions.generated';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';
import { resolveJitResources } from '@shared/testing/jit-resources';

/**
 * Gaps round 2 (engine de9288c8e): the EA pages open on `ea.read`; every write keeps `access.operator`.
 * These two sessions are what each EA component spec renders with.
 */
export const EA_READ_ONLY: readonly string[] = [Permission.EaRead];
export const EA_OPERATOR: readonly string[] = [Permission.EaRead, Permission.AccessOperator];

/** The engine's success envelope. */
export function ok<T>(data: T): Observable<{
  status: true;
  data: T;
  message: string;
  responseCode: string;
}> {
  return of({ status: true as const, data, message: 'ok', responseCode: '00' });
}

export interface EaRender<T> {
  readonly fixture: ComponentFixture<T>;
  readonly host: HTMLElement;
  /** Re-render after a state change (signals, clicks). */
  readonly render: () => Promise<void>;
}

/**
 * Renders an EA component for a session holding `permissions`, with `providers` for its services and `inputs` set
 * through `setInput`. Resolves `styleUrl`s first (the JIT runner cannot load SCSS).
 */
export async function renderEa<T>(
  component: Type<T>,
  opts: {
    permissions: readonly string[];
    providers?: (Provider | EnvironmentProviders)[];
    inputs?: Readonly<Record<string, unknown>>;
    /** Runs after the testing module is configured, before the component is created (overrides). */
    before?: () => void;
  },
): Promise<EaRender<T>> {
  await resolveJitResources();
  TestBed.configureTestingModule({
    imports: [component],
    providers: [
      provideAuthWithPermissions(...opts.permissions),
      // RealtimeService (the selfheal cards and the detail page subscribe to EA pushes) reads the runtime config.
      { provide: RUNTIME_CONFIG, useValue: { apiBaseUrl: 'http://test' } },
      ...(opts.providers ?? []),
    ],
  });
  opts.before?.();
  const fixture = TestBed.createComponent(component);
  for (const [k, v] of Object.entries(opts.inputs ?? {})) fixture.componentRef.setInput(k, v);
  const render = async () => {
    fixture.detectChanges();
    TestBed.flushEffects();
    // Every service here is a synchronous stub: no whenStable (the panels' clocks are intervals).
    await Promise.resolve();
    fixture.detectChanges();
  };
  await render();
  return { fixture, host: fixture.nativeElement as HTMLElement, render };
}

/** Every enabled-or-not button whose text matches. */
export function buttons(host: HTMLElement, text: RegExp): HTMLButtonElement[] {
  return Array.from(host.querySelectorAll('button')).filter((b) =>
    text.test((b.textContent ?? '').trim()),
  );
}

/** The panel's read-only line (`app-ea-read-only-note testId=…`). */
export function readOnlyNote(host: HTMLElement, testId: string): HTMLElement | null {
  return host.querySelector(`[data-testid="ea-readonly-${testId}"]`);
}

/** Every form control a person could change (search boxes excluded by the caller where they are reads). */
export function formControls(host: HTMLElement, root: ParentNode = host): Element[] {
  return Array.from(root.querySelectorAll('input, select, textarea'));
}

/** The values a read-only facts list shows, label → value. */
export function facts(host: HTMLElement, testId: string): Record<string, string> {
  const out: Record<string, string> = {};
  const list = host.querySelector(`[data-testid="ea-ro-facts-${testId}"]`);
  for (const row of Array.from(list?.querySelectorAll('[data-testid="ea-ro-fact"]') ?? [])) {
    out[(row.querySelector('dt')?.textContent ?? '').trim()] = (
      row.querySelector('dd')?.textContent ?? ''
    ).trim();
  }
  return out;
}
