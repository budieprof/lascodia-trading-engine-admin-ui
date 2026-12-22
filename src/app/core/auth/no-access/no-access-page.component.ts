import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { Location } from '@angular/common';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { filter, map } from 'rxjs';

import { AuthService } from '../auth.service';
import { defaultRolesHolding } from '../legacy-role-permissions';
import { permissionDefinition } from '../permissions.generated';
import { landingFor } from '../route-access';
import type { NoAccessReason } from '../can-access.guard';

/** One key the refused page needs, with the catalog's description and the built-in roles that hold it. */
export interface NeededKey {
  key: string;
  description: string | null;
  roles: string[];
}

export interface NoAccessView {
  from: string;
  reason: NoAccessReason;
  needs: NeededKey[];
}

/** Reads the guard's query parameters (`from`, `need`, `reason`) into what the page shows. */
export function noAccessView(params: {
  from?: string | null;
  need?: string | null;
  reason?: string | null;
}): NoAccessView {
  const keys = (params.need ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter(Boolean);
  const reason: NoAccessReason =
    params.reason === 'bff' || params.reason === 'staff' ? params.reason : 'permission';
  // Only an in-console path is shown (and linked): never an absolute URL from a crafted link.
  const from =
    params.from && params.from.startsWith('/') && !params.from.startsWith('//') ? params.from : '';
  return {
    from,
    reason,
    needs: keys.map((key) => ({
      key,
      description: permissionDefinition(key)?.description ?? null,
      roles: defaultRolesHolding(key),
    })),
  };
}

/**
 * Shown when a route guard refuses a page (review 2026-12-16: refused pages used to bounce silently to My Profile).
 * The address bar shows the page that was asked for; this page names the permission it needs, which built-in role
 * normally holds it, and offers a way back.
 */
@Component({
  selector: 'app-no-access-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    <section class="page no-access" aria-labelledby="no-access-title" data-testid="no-access-page">
      <h1 id="no-access-title">You do not have access to this page</h1>
      @if (view(); as v) {
        @if (v.from) {
          <p class="lead">
            <code data-testid="no-access-from">{{ v.from }}</code>
            @switch (v.reason) {
              @case ('staff') {
                is open to platform staff only.
              }
              @case ('bff') {
                needs an organisation sign-in (it is not available with this kind of sign-in).
              }
              @default {
                needs a permission you do not hold in this organisation.
              }
            }
          </p>
        }
        @if (v.needs.length) {
          <p>
            You need {{ v.needs.length === 1 ? 'the permission' : 'one of these permissions' }}:
          </p>
          <ul class="keys">
            @for (n of v.needs; track n.key) {
              <li data-testid="no-access-key">
                <code class="key">{{ n.key }}</code>
                @if (n.description) {
                  <span class="desc"> — {{ n.description }}</span>
                }
                <span class="roles">
                  @if (n.roles.length) {
                    Normally held by the built-in
                    {{ n.roles.length === 1 ? 'role' : 'roles' }} {{ n.roles.join(', ') }}.
                  } @else {
                    No built-in role holds it by default: an organisation administrator grants it
                    through a custom role.
                  }
                </span>
              </li>
            }
          </ul>
          <p class="muted">
            Ask an administrator of your organisation to grant it (Organisation → Roles, or a grant
            to you). Once granted, reload this page.
          </p>
        }
      }
      <div class="actions">
        <button type="button" class="btn" (click)="back()" data-testid="no-access-back">
          Go back
        </button>
        <a class="btn btn-primary" [routerLink]="landing()" data-testid="no-access-home">
          {{ landing() === '/dashboard' ? 'Go to the dashboard' : 'Go to my account' }}
        </a>
      </div>
    </section>
  `,
  styles: `
    .no-access {
      max-width: 760px;
      padding: var(--space-6) var(--space-4);
    }
    h1 {
      font-size: 1.375rem;
      margin: 0 0 var(--space-3);
    }
    .lead {
      font-size: 1rem;
    }
    .keys {
      list-style: none;
      padding: 0;
      margin: 0 0 var(--space-3);
      display: grid;
      gap: var(--space-2);
    }
    .keys li {
      border: 1px solid var(--border);
      border-radius: var(--radius-sm);
      padding: var(--space-2) var(--space-3);
      background: var(--bg-secondary);
    }
    .key {
      font-weight: 600;
    }
    .roles {
      display: block;
      color: var(--text-secondary);
      font-size: 0.875rem;
      margin-top: 2px;
    }
    .muted {
      color: var(--text-secondary);
    }
    .actions {
      display: flex;
      gap: var(--space-2);
      flex-wrap: wrap;
      margin-top: var(--space-4);
    }
    code {
      overflow-wrap: anywhere;
    }
  `,
})
export class NoAccessPageComponent {
  private readonly route = inject(ActivatedRoute);
  private readonly location = inject(Location);
  private readonly auth = inject(AuthService);

  readonly view = toSignal(
    this.route.queryParamMap.pipe(
      map((q) =>
        noAccessView({ from: q.get('from'), need: q.get('need'), reason: q.get('reason') }),
      ),
    ),
    { initialValue: null },
  );
  readonly landing = computed(() => landingFor(this.auth.accessSubject()));

  constructor() {
    // After the router has written this entry (deferred URL update), and again on every return to it.
    const sub = inject(Router)
      .events.pipe(filter((e) => e instanceof NavigationEnd))
      .subscribe(() => setTimeout(() => forgetRestoredRefusal(), 0));
    inject(DestroyRef).onDestroy(() => sub.unsubscribe());
    setTimeout(() => forgetRestoredRefusal(), 0);
  }

  back(): void {
    // With no history in this tab (a pasted link) "back" would leave the console: go to the landing instead.
    if (typeof history !== 'undefined' && history.length > 1) this.location.back();
    else window.location.assign(this.landing());
  }
}

/**
 * The guard shows this page with `browserUrl` = the page asked for, so the address bar keeps that URL. The router stores
 * its own URL (`/no-access?…`) in the history entry as `ɵrouterUrl` and, on a reload or Back/Forward to that entry,
 * re-opens THAT URL instead of the one in the address bar — the guard never re-checks. A refusal then outlived a grant
 * (and a change of person): "reload this page" kept saying no (security review 2026-12-22). Dropping the field from this
 * entry makes a reload or a return re-run the guard for the page in the address bar, with the permissions held then.
 */
export function forgetRestoredRefusal(
  h: Pick<History, 'state' | 'replaceState'> | undefined = globalThis.history,
): void {
  const state = h?.state as Record<string, unknown> | null | undefined;
  if (!h || !state || typeof state !== 'object' || !('ɵrouterUrl' in state)) return;
  const rest = { ...state };
  delete rest['ɵrouterUrl'];
  h.replaceState(rest, '');
}
