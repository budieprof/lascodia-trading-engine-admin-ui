import { describe, expect, it } from 'vitest';
import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of, throwError, type Observable } from 'rxjs';

import { ApiError, type ResponseData } from '@core/api/api.types';
import { provideAuthWithPermissions } from '@core/testing/auth-test-double';

import { StudioDeployApiService } from '../../services/studio-deploy-api.service';
import type { BindingRevision, ResearchBinding } from '../../types/deploy.types';
import {
  StrategyBindingsLinkComponent,
  bindingPhrase,
  bindingsSummary,
} from './strategy-bindings-link.component';

const rev = (n: number): BindingRevision => ({ revisionNumber: n }) as BindingRevision;
const binding = (
  alias: string,
  live: number | null,
  paper: number | null,
  archived = false,
): ResearchBinding =>
  ({
    id: alias.length,
    alias,
    pineAlias: `binding:${alias}`,
    activeLive: live ? rev(live) : null,
    activePaper: paper ? rev(paper) : null,
    isArchived: archived,
  }) as ResearchBinding;

@Component({
  standalone: true,
  imports: [StrategyBindingsLinkComponent],
  template: `<app-rs-strategy-bindings-link [strategyId]="id()" />`,
})
class HostComponent {
  readonly id = signal(4242);
}

function render(answer: () => Observable<ResponseData<ResearchBinding[]>>, ...perms: string[]) {
  const calls: (number | null | undefined)[] = [];
  TestBed.configureTestingModule({
    imports: [HostComponent],
    providers: [
      provideRouter([]),
      provideAuthWithPermissions(...perms),
      {
        provide: StudioDeployApiService,
        useValue: {
          bindings: (o: { strategyId?: number | null }) => {
            calls.push(o.strategyId);
            return answer();
          },
        },
      },
    ],
  });
  const f = TestBed.createComponent(HostComponent);
  f.detectChanges();
  TestBed.tick();
  f.detectChanges();
  const el = f.nativeElement as HTMLElement;
  return {
    f,
    el,
    calls,
    text: () =>
      el.querySelector('[data-testid="rs-strategy-bindings-summary"]')?.textContent?.trim(),
  };
}

describe('bindingsSummary', () => {
  it('names each binding with what is effective, and the rest as a count', () => {
    expect(bindingPhrase(binding('eurusd-trend', 1, 2))).toBe(
      'binding:eurusd-trend (Live rev 1, Paper rev 2)',
    );
    expect(bindingPhrase(binding('x', null, null, true))).toBe(
      'binding:x (nothing effective, archived)',
    );
    expect(bindingsSummary([])).toBe('none for this strategy or its organisation');
    const four = ['a', 'b', 'c', 'd'].map((a) => binding(a, 1, null));
    expect(bindingsSummary(four)).toMatch(/and 1 more$/);
  });

  it('says which bindings apply (own or organisation) and how many organisation ones its own override', () => {
    const own = { ...binding('alpha', 1, null), readByStrategy: true, isOrganisationScope: false };
    const shadowed = {
      ...binding('alpha', 2, null),
      readByStrategy: false,
      isOrganisationScope: true,
    };
    const shared = {
      ...binding('shared', null, 3),
      readByStrategy: true,
      isOrganisationScope: true,
    };
    expect(bindingsSummary([own, shadowed, shared])).toBe(
      'binding:alpha (Live rev 1) — its own; binding:shared (Paper rev 3) — organisation · 1 organisation binding overridden by its own',
    );
    expect(bindingsSummary([shadowed])).toBe(
      'none applies · 1 organisation binding overridden by its own',
    );
  });
});

describe('StrategyBindingsLinkComponent', () => {
  it('reads the existing bindings list for the strategy and links the filtered page', () => {
    const { el, calls, text } = render(
      () =>
        of({ status: true, data: [binding('eurusd-trend', 1, null)] } as ResponseData<
          ResearchBinding[]
        >),
      'studio.read',
    );
    expect(calls).toEqual([4242]);
    expect(text()).toBe('binding:eurusd-trend (Live rev 1)');
    const a = el.querySelector('[data-testid="rs-strategy-bindings-link"]') as HTMLAnchorElement;
    expect(a.getAttribute('href')).toBe('/research-studio/bindings?strategy=4242');
    expect(a.textContent).toContain('Open in Model bindings');
  });

  it('a failure is a failure, a -14 is "hidden from you" — never "none"', () => {
    const refused = render(
      () =>
        of({ status: false, responseCode: '-14', message: 'nope' } as unknown as ResponseData<
          ResearchBinding[]
        >),
      'studio.read',
    );
    expect(refused.text()).toBe('hidden from you');
    TestBed.resetTestingModule();
    const failed = render(
      () =>
        throwError(
          () => new ApiError('-1', 'Engine down', { status: false } as ResponseData<unknown>),
        ),
      'studio.read',
    );
    expect(failed.text()).toContain('could not be read');
  });

  it('without studio.read: renders nothing and reads nothing', () => {
    const { el, calls } = render(() =>
      of({ status: true, data: [] } as unknown as ResponseData<ResearchBinding[]>),
    );
    expect(calls).toEqual([]);
    expect(el.querySelector('[data-testid="rs-strategy-bindings"]')).toBeNull();
  });
});
