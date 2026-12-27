import { inject } from '@angular/core';
import { CanActivateChildFn, CanActivateFn, RedirectCommand, Router } from '@angular/router';

import { AuthService } from './auth.service';
import type { PermissionKey } from './permissions.generated';
import {
  ROUTE_ACCESS,
  landingFor,
  rulesFor,
  satisfies,
  type AccessPath,
  type AccessSubject,
  type RouteRule,
} from './route-access';

/** The page that explains a refusal (rendered in the console layout, so the sidebar stays). */
export const NO_ACCESS_PATH = '/no-access';

/** Why a page was refused, in the order the checks apply. */
export type NoAccessReason = 'bff' | 'staff' | 'permission';

export function refusalReason(r: RouteRule, who: AccessSubject): NoAccessReason {
  if (r.bffOnly && !who.bff) return 'bff';
  if (r.staffOnly && !who.platformStaff) return 'staff';
  return 'permission';
}

/**
 * Query parameters of {@link NO_ACCESS_PATH}: the page asked for, the keys it needs (any one) and why. For a page that
 * needs several keys together, the first one the person does not hold.
 */
export function noAccessParams(
  r: RouteRule,
  who: AccessSubject,
  url: string,
): Record<string, string> {
  const missing = r.allOf?.find((k) => !who.hasPermission(k));
  return { from: url, need: missing ?? r.anyOf.join(','), reason: refusalReason(r, who) };
}

function guard(
  r: RouteRule | ((url: string, who: AccessSubject) => RouteRule | null),
): CanActivateFn {
  return (_route, state) => {
    const auth = inject(AuthService);
    const router = inject(Router);
    const who = auth.accessSubject();
    const refused = typeof r === 'function' ? r(state.url, who) : satisfies(r, who) ? null : r;
    if (!refused) return true;

    // Not signed in: the layout's authGuard sends the person to the login page (with the return URL) and its
    // redirect takes priority over this child guard's; answer the landing as before so nothing changes there.
    // The default redirect ('' → dashboard, or '**') is not a page the person asked for: their landing, silently.
    if (!auth.isAuthenticated() || state.url.startsWith('/dashboard'))
      return router.createUrlTree([landingFor(who)]);

    // Review 2026-12-16: a role-restricted page used to bounce silently (one toast) to My Profile. Now the person
    // sees which permission the page needs and who normally holds it. The address bar shows the page they asked for
    // (`browserUrl`), so a reload after a grant simply opens it, and Back leaves as from any page.
    return new RedirectCommand(
      router.createUrlTree([NO_ACCESS_PATH], {
        queryParams: noAccessParams(refused, who, state.url),
      }),
      { browserUrl: state.url },
    );
  };
}

/**
 * Route guard: the person holds at least one of the keys in the active organisation. The engine
 * remains the enforcer — this keeps people off pages whose every request would be refused.
 *
 * ```ts
 * { path: 'admin/users', canActivate: [canAccess(Permission.UsersManage)], … }
 * ```
 */
export function canAccess(...anyOf: PermissionKey[]): CanActivateFn {
  return guard({ anyOf });
}

/**
 * Route guard from the route table ({@link ROUTE_ACCESS}) — the same rule the sidebar uses to show
 * the page. Prefer this for any page that has a sidebar entry.
 */
export function canAccessPath(path: AccessPath): CanActivateFn {
  return guard(ROUTE_ACCESS[path]);
}

/** The first rule of the route table the person fails for `url` (null = they may open it); fails closed for no rule. */
export function refusedRuleFor(url: string, who: AccessSubject): RouteRule | null {
  const rules = rulesFor(url);
  if (!rules.length) return { anyOf: [] };
  return rules.find((x) => !satisfies(x, who)) ?? null;
}

/**
 * Route guard from the route table for the URL being opened — every rule on its path, a `standalone` rule replacing its
 * parents' (`rulesFor`). For an area whose children do not all need the parent's key: `/research-studio/*` needs
 * `studio.read` except `/research-studio/intelligence/*`, which needs only `intel.read` (the engine's key). Use it as
 * BOTH `canActivate` and `canActivateChild` so moving between children re-checks (a parent's `canActivate` runs once).
 */
export const canAccessUrl: CanActivateFn = guard(refusedRuleFor);
export const canAccessUrlChild: CanActivateChildFn = (route, state) => canAccessUrl(route, state);
