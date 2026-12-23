import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  RedirectCommand,
  Router,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
} from '@angular/router';
import { afterEach, describe, expect, it } from 'vitest';

import { ensureTestBed } from '@core/testing/zoneless-test-bed';
import { NAV_GROUPS } from '../../layout/sidebar/nav-items';
import { AuthService } from './auth.service';
import { NO_ACCESS_PATH, canAccess, canAccessPath } from './can-access.guard';
import { defaultRolesHolding } from './legacy-role-permissions';
import { noAccessView } from './no-access/no-access-page.component';
import { LscCanDirective } from './can.directive';
import { Permission, isPermissionKey } from './permissions.generated';
import { ROUTE_ACCESS, canSee, landingFor, rulesFor, type AccessSubject } from './route-access';

ensureTestBed();

function who(
  perms: string[],
  opts: Partial<Pick<AccessSubject, 'bff' | 'platformStaff'>> = {},
): AccessSubject {
  const set = new Set(perms);
  return {
    hasPermission: (k) => set.has(k),
    bff: opts.bff ?? false,
    platformStaff: opts.platformStaff ?? false,
  };
}

describe('route table', () => {
  it('lists only keys the catalog knows', () => {
    for (const [path, r] of Object.entries(ROUTE_ACCESS)) {
      for (const k of r.anyOf) expect(isPermissionKey(k), `${path}: ${k}`).toBe(true);
    }
  });

  it('covers every sidebar item (an item not in the table would never show)', () => {
    for (const g of NAV_GROUPS) {
      for (const item of g.items)
        expect(rulesFor(item.route).length, item.route).toBeGreaterThan(0);
    }
  });

  it('applies a page’s parents too', () => {
    const trader = who([Permission.OrdersRead]);
    expect(canSee('/positions', trader)).toBe(true);
    expect(canSee('/positions/42', trader)).toBe(true);
    expect(canSee('/positions/deltas', trader)).toBe(false);
    expect(
      canSee('/positions/deltas', who([Permission.OrdersRead, Permission.AccessOperator])),
    ).toBe(true);
    // The child's key alone is not enough: the parent's guard runs first.
    expect(canSee('/positions/deltas', who([Permission.AccessOperator]))).toBe(false);
  });

  it('opens the EA area on ea.read alone, and still on access.operator (gaps round 2)', () => {
    expect(ROUTE_ACCESS['ea-instances'].anyOf).toEqual([
      Permission.EaRead,
      Permission.AccessOperator,
    ]);
    const eaReader = who([Permission.EaRead]);
    expect(canSee('/ea-instances', eaReader)).toBe(true);
    expect(canSee('/ea-instances/49', eaReader)).toBe(true);
    expect(canSee('/ea-instances/ea-7/logs', eaReader)).toBe(true);
    expect(canSee('/ea-instances', who([Permission.AccessOperator]))).toBe(true);
    expect(canSee('/ea-instances', who([Permission.AccessViewer]))).toBe(false);
    // Terminals (host supervisors) is not an EA instance read: it stays on access.operator.
    expect(canSee('/terminals', eaReader)).toBe(false);
    // The sidebar reads the same table, so the EA Instances entry shows for an ea.read holder.
    const items = NAV_GROUPS.flatMap((g) => g.items).filter((i) => canSee(i.route, eaReader));
    expect(items.map((i) => i.route)).toContain('/ea-instances');
  });

  it('a standalone rule replaces its parents’ (Research Intelligence needs intel.read, not also studio.read)', () => {
    expect(rulesFor('/research-studio/intelligence/findings')).toEqual([
      ROUTE_ACCESS['research-studio/intelligence'],
    ]);
    expect(rulesFor('/research-studio/intelligence/admin')).toEqual([
      ROUTE_ACCESS['research-studio/intelligence'],
      ROUTE_ACCESS['research-studio/intelligence/admin'],
    ]);
    expect(canSee('/research-studio/intelligence/findings', who([Permission.IntelRead]))).toBe(
      true,
    );
    expect(canSee('/research-studio/bindings', who([Permission.IntelRead]))).toBe(false);
  });

  it('refuses unknown pages and people without permissions', () => {
    expect(canSee('/no-such-page', who(Object.values(Permission)))).toBe(false);
    expect(canSee('/orders', who([]))).toBe(false);
    expect(canSee('/account/profile', who([]))).toBe(true);
  });

  it('keeps W3 pages to BFF sessions and the platform console to staff', () => {
    const admin = who([
      Permission.IamMembersRead,
      Permission.PlatformTenantsManage,
      Permission.PlatformImpersonate,
    ]);
    expect(canSee('/iam/members', admin)).toBe(false);
    expect(canSee('/iam/members', { ...admin, bff: true })).toBe(true);
    expect(canSee('/platform/organisations', admin)).toBe(false);
    expect(canSee('/platform/organisations', { ...admin, platformStaff: true })).toBe(true);
    expect(canSee('/platform/impersonation', { ...admin, platformStaff: true })).toBe(false);
    expect(canSee('/platform/impersonation', { ...admin, platformStaff: true, bff: true })).toBe(
      true,
    );
  });

  it('lands people without the dashboard on their account', () => {
    expect(landingFor(who([Permission.AccessViewer]))).toBe('/dashboard');
    expect(landingFor(who([]))).toBe('/account/profile');
  });
});

describe('canAccess / canAccessPath guards', () => {
  afterEach(() => TestBed.resetTestingModule());

  function run(
    guard: ReturnType<typeof canAccess>,
    perms: string[],
    url = '/orders',
    opts: { authenticated?: boolean; staff?: boolean } = {},
  ) {
    const set = new Set(perms);
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: () => opts.authenticated ?? true,
            accessSubject: () => ({
              hasPermission: (k: string) => set.has(k),
              bff: false,
              platformStaff: opts.staff ?? false,
            }),
          },
        },
        {
          provide: Router,
          useValue: {
            createUrlTree: (c: string[], extras?: { queryParams?: Record<string, string> }) => ({
              redirectedTo: c[0],
              queryParams: extras?.queryParams,
            }),
          },
        },
      ],
    });
    const result = TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    );
    return result as unknown;
  }

  it('lets a holder through', () => {
    expect(run(canAccess(Permission.OrdersRead), [Permission.OrdersRead])).toBe(true);
    expect(run(canAccessPath('orders'), [Permission.OrdersRead])).toBe(true);
  });

  it('shows the no-access page naming the key, with the address bar kept on the page asked for', () => {
    const result = run(
      canAccessPath('kill-switches'),
      [Permission.AccessViewer],
      '/kill-switches?x=1',
    );
    expect(result).toBeInstanceOf(RedirectCommand);
    const cmd = result as RedirectCommand;
    expect(cmd.redirectTo).toEqual({
      redirectedTo: NO_ACCESS_PATH,
      queryParams: {
        from: '/kill-switches?x=1',
        need: ROUTE_ACCESS['kill-switches'].anyOf.join(','),
        reason: 'permission',
      },
    });
    expect(cmd.navigationBehaviorOptions?.browserUrl).toBe('/kill-switches?x=1');
  });

  it('says "staff only" for a staff page refused to a key holder who is not staff', () => {
    const rule = ROUTE_ACCESS['operations/platform'];
    const result = run(
      canAccessPath('operations/platform'),
      [...rule.anyOf],
      '/operations/platform',
    );
    expect(
      ((result as RedirectCommand).redirectTo as unknown as { queryParams: { reason: string } })
        .queryParams.reason,
    ).toBe('staff');
  });

  it('does not show it for the default dashboard redirect (landing, silently)', () => {
    expect(run(canAccessPath('dashboard'), [], '/dashboard')).toEqual({
      redirectedTo: '/account/profile',
      queryParams: undefined,
    });
  });

  it('leaves a signed-out person to the login redirect (unchanged landing answer)', () => {
    const result = run(canAccessPath('kill-switches'), [], '/kill-switches', {
      authenticated: false,
    });
    expect(result).not.toBeInstanceOf(RedirectCommand);
    expect(result).toEqual({ redirectedTo: '/account/profile', queryParams: undefined });
  });
});

describe('no-access page view', () => {
  it('names each key with its catalog description and the built-in roles that hold it', () => {
    const v = noAccessView({
      from: '/research-studio/ops',
      need: 'platform.research.manage',
      reason: 'permission',
    });
    expect(v.from).toBe('/research-studio/ops');
    expect(v.needs[0].key).toBe('platform.research.manage');
    expect(v.needs[0].description).toBeTruthy();
    expect(defaultRolesHolding('studio.read')).toEqual([
      'Viewer',
      'Trader',
      'Analyst',
      'Operator',
      'Admin',
    ]);
    expect(defaultRolesHolding('studio.manage').length).toBeGreaterThan(0);
    expect(defaultRolesHolding('no.such.key')).toEqual([]);
  });

  it('never shows or links an absolute URL from a crafted link, and defaults an unknown reason', () => {
    expect(noAccessView({ from: 'https://evil.example', need: 'a.b' }).from).toBe('');
    expect(noAccessView({ from: '//evil.example/x' }).from).toBe('');
    expect(noAccessView({ reason: 'weird' }).reason).toBe('permission');
    expect(noAccessView({}).needs).toEqual([]);
  });
});

@Component({
  standalone: true,
  imports: [LscCanDirective],
  template: `
    <button id="grant" *lscCan="'iam.grants.manage'">Grant</button>
    <p id="either" *lscCan="['iam.members.read', 'roles.manage']; else none">Either</p>
    <ng-template #none><p id="none">No access</p></ng-template>
  `,
})
class HostComponent {}

describe('*lscCan', () => {
  afterEach(() => TestBed.resetTestingModule());

  it('shows, hides and swaps as permissions change', async () => {
    const perms = signal<string[]>([]);
    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        {
          provide: AuthService,
          useValue: {
            hasAnyPermission: (keys: readonly string[]) => keys.some((k) => perms().includes(k)),
          },
        },
      ],
    });
    const fixture = TestBed.createComponent(HostComponent);
    const el = fixture.nativeElement as HTMLElement;
    await fixture.whenStable();
    expect(el.querySelector('#grant')).toBeNull();
    expect(el.querySelector('#either')).toBeNull();
    expect(el.querySelector('#none')?.textContent).toBe('No access');

    perms.set(['iam.grants.manage', 'roles.manage']);
    await fixture.whenStable();
    expect(el.querySelector('#grant')?.textContent).toBe('Grant');
    expect(el.querySelector('#either')).not.toBeNull();
    expect(el.querySelector('#none')).toBeNull();

    perms.set([]);
    await fixture.whenStable();
    expect(el.querySelector('#grant')).toBeNull();
    expect(el.querySelector('#none')).not.toBeNull();
  });
});
