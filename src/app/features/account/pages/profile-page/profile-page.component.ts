import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { RUNTIME_CONFIG } from '@core/config/runtime-config';
import { PageHeaderComponent } from '@shared/components/page-header/page-header.component';
import { StatTilesComponent, type StatTile } from '@features/iam/shared/stat-tiles.component';
import { AuditTrailComponent } from '@features/iam/shared/audit-trail.component';
import { catchError, of } from 'rxjs';
import { IamApiService } from '@features/iam/iam-api.service';
import type { IamGrant, IamSession, PersonalAccessToken } from '@features/iam/iam.types';
import { iamResource } from '@features/iam/shared/iam-resource';
import { PERMISSION_CATALOG } from '@core/auth/permissions.generated';

type PermGroup = { category: string; keys: string[] };

@Component({
  selector: 'app-profile-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PageHeaderComponent, StatTilesComponent, AuditTrailComponent],
  template: `
    <div class="page">
      <app-page-header
        title="My Profile"
        subtitle="Your account details and what you may do in this console."
      >
        @if (bffMode) {
          @if (canSee('/account/sessions')) {
            <a class="btn btn-secondary" routerLink="/account/sessions">Sessions &amp; devices</a>
          }
          @if (canSee('/account/tokens')) {
            <a class="btn btn-secondary" routerLink="/account/tokens">Access tokens</a>
          }
          <a class="btn btn-primary" [href]="identityAccountUrl" target="_blank" rel="noopener">
            Password, second factor &amp; passkeys
          </a>
        } @else {
          <a class="btn btn-primary" routerLink="/account/change-password">Change password</a>
        }
      </app-page-header>

      <app-stat-tiles [tiles]="tiles()" label="Your access summary" />

      @if (user(); as u) {
        <section class="card">
          <header class="card-head"><h3>Account</h3></header>
          <dl class="detail-grid">
            <div class="detail">
              <dt>Name</dt>
              <dd>{{ u.firstName || '—' }}</dd>
            </div>
            <div class="detail">
              <dt>Email</dt>
              <dd>{{ u.email || '—' }}</dd>
            </div>
            @if (bffMode) {
              <div class="detail">
                <dt>Organisation</dt>
                <dd>{{ tenant()?.name ?? '—' }}</dd>
              </div>
              <div class="detail">
                <dt>Second factor at this sign-in</dt>
                <dd>{{ mfaUsed() ? 'Yes' : 'No' }}</dd>
              </div>
            } @else {
              <div class="detail">
                <dt>Super admin</dt>
                <dd>{{ isSuperAdmin() ? 'Yes' : 'No' }}</dd>
              </div>
            }
          </dl>
        </section>
      }

      @if (!bffMode) {
        <section class="card">
          <header class="card-head">
            <h3>Roles</h3>
            <span class="muted">{{ roles().length }}</span>
          </header>
          <div class="chips pad">
            @for (role of roles(); track role) {
              <span class="chip">{{ role }}</span>
            }
            @if (roles().length === 0) {
              <span class="muted small">No roles assigned.</span>
            }
          </div>
        </section>
      }

      <div class="ctx-cols">
        <section class="card">
          <header class="card-head">
            <h3>Where your access comes from</h3>
            <span class="spacer"></span>
            @if (canSee('/iam/grants')) {
              <a class="small" routerLink="/iam/grants">Access grants</a>
            }
          </header>
          @if (grants.value().length) {
            <table class="grid">
              <tbody>
                @for (g of grants.value(); track g.id) {
                  <tr>
                    <td>
                      <strong>{{ g.roleName ?? 'Role #' + g.roleId }}</strong>
                      <span class="sub"
                        >{{
                          g.scopeType === 'Tenant'
                            ? 'whole organisation'
                            : g.scopeType + ' ' + (g.scopeName ?? g.scopeId ?? '')
                        }}
                        ·
                        {{
                          g.expiresAtUtc ? 'until ' + g.expiresAtUtc.slice(0, 10) : 'no end date'
                        }}</span
                      >
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          } @else {
            <p class="pad small muted">
              {{
                isSuperAdmin()
                  ? 'As super admin you pass every permission check; grants below are what you hold besides.'
                  : 'No grant is listed for you here (or your role cannot read grants).'
              }}
            </p>
          }
          <p class="pad small muted">
            {{ stepUpHeld() }} of your permissions ask for a fresh second-factor sign-in before a
            change; {{ twoPersonHeld() }} send the change to a second person for approval.
          </p>
        </section>
        @if (actorId()) {
          <app-audit-trail
            heading="Your recent activity"
            [actions]="['auth.', 'iam.', 'config.']"
            [actor]="actorId()"
            [limit]="6"
            empty="Nothing you did is in the audit log yet: sign-ins, access changes and setting changes appear here."
          />
        }
      </div>

      <section class="card">
        <header class="card-head">
          <h3>Permissions</h3>
          <span class="muted">{{ permissions().length }}</span>
        </header>
        @if (permissions().length === 0) {
          <div class="chips pad">
            <span class="muted small">
              You hold no permissions here, so the console shows only your own account pages. Ask an
              administrator for a role.
            </span>
          </div>
        } @else {
          <div class="perm-groups pad">
            @for (g of permissionGroups(); track g.category) {
              <div class="perm-group">
                <span class="perm-cat">{{ g.category }}</span>
                <div class="chips">
                  @for (key of g.keys; track key) {
                    <span class="chip perm">{{ key }}</span>
                  }
                </div>
              </div>
            }
          </div>
        }
      </section>
    </div>
  `,
  styles: [
    `
      .ctx-cols {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(380px, 100%), 1fr));
        gap: var(--space-3);
        align-items: start;
      }
      table.grid {
        width: 100%;
        border-collapse: collapse;
        font-size: var(--text-sm);
      }
      table.grid td {
        padding: 8px var(--space-4);
        border-bottom: 1px solid var(--border);
      }
      .sub {
        display: block;
        font-size: var(--text-xs);
        color: var(--text-secondary);
      }
      .spacer {
        flex: 1;
      }
      .small {
        font-size: var(--text-xs);
      }

      .page {
        padding: var(--space-2) 0;
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      .card {
        background: var(--bg-secondary);
        border: 1px solid var(--border);
        border-radius: var(--radius-md);
        overflow: hidden;
      }
      .card-head {
        display: flex;
        align-items: baseline;
        gap: var(--space-3);
        padding: var(--space-3) var(--space-4);
        border-bottom: 1px solid var(--border);
      }
      .card-head h3 {
        margin: 0;
        font-size: var(--text-sm);
        font-weight: var(--font-semibold);
      }
      .muted {
        color: var(--text-secondary);
      }
      .small {
        font-size: var(--text-xs);
      }
      .pad {
        padding: var(--space-3) var(--space-4);
      }
      .detail-grid {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: var(--space-3);
        padding: var(--space-3) var(--space-4);
        margin: 0;
      }
      @media (max-width: 720px) {
        .detail-grid {
          grid-template-columns: 1fr;
        }
      }
      .detail dt {
        font-size: var(--text-xs);
        color: var(--text-secondary);
        font-weight: var(--font-medium);
        margin-bottom: 2px;
      }
      .detail dd {
        margin: 0;
        font-size: var(--text-sm);
        color: var(--text-primary);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: var(--space-2);
      }
      .chip {
        display: inline-flex;
        align-items: center;
        padding: 2px 10px;
        border-radius: var(--radius-full);
        font-size: 11px;
        font-weight: var(--font-semibold);
        background: rgba(10, 132, 255, 0.12);
        color: #0a84ff;
      }
      .chip.perm {
        background: var(--bg-tertiary);
        color: var(--text-secondary);
        font-family: 'SF Mono', 'Menlo', monospace;
        font-weight: var(--font-medium);
      }
      .perm-groups {
        display: flex;
        flex-direction: column;
        gap: var(--space-3);
      }
      .perm-group {
        display: flex;
        flex-direction: column;
        gap: var(--space-1);
      }
      .perm-cat {
        font-size: 10.5px;
        font-weight: var(--font-semibold);
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-secondary);
      }
      .btn {
        padding: 8px 16px;
        border-radius: var(--radius-full);
        font-size: var(--text-sm);
        font-weight: var(--font-medium);
        border: 1px solid transparent;
        cursor: pointer;
        text-decoration: none;
      }
      .btn-primary {
        background: var(--accent);
        color: #fff;
      }
      .btn-secondary {
        background: transparent;
        color: var(--text-primary);
        border-color: var(--border);
      }
    `,
  ],
})
export class ProfilePageComponent {
  private readonly auth = inject(AuthService);

  readonly user = this.auth.user;
  readonly roles = this.auth.roles;
  readonly permissions = this.auth.permissions;
  readonly isSuperAdmin = this.auth.isSuperAdmin;
  readonly bffMode = this.auth.mode === 'bff';
  readonly tenant = this.auth.activeTenant;
  readonly mfaUsed = computed(() => !!this.auth.session()?.mfa?.satisfied);
  readonly identityAccountUrl = (() => {
    const cfg = inject(RUNTIME_CONFIG);
    return (
      cfg.identityAccountUrl || `${cfg.apiBaseUrl.replace(/\/$/, '')}/idp/realms/lascodia/account/`
    );
  })();

  canSee(url: string): boolean {
    return this.auth.canSeePath(url);
  }

  private readonly iam = inject(IamApiService);
  readonly actorId = computed(() => {
    const id = this.user()?.passportId;
    return id ? `admin-user:${id}` : null;
  });
  private readonly myId = computed(() => {
    const n = Number(this.user()?.passportId);
    return Number.isInteger(n) && n > 0 ? n : null;
  });
  readonly grants = iamResource<IamGrant[]>(
    () =>
      this.myId() && this.auth.hasPermission('iam.members.read')
        ? this.iam
            .grants({ principalType: 'User', principalId: this.myId() })
            .pipe(catchError(() => of([] as IamGrant[])))
        : of([] as IamGrant[]),
    [],
  );
  readonly sessions = iamResource<IamSession[]>(
    () => this.iam.mySessions().pipe(catchError(() => of([] as IamSession[]))),
    [],
  );
  readonly tokens = iamResource<PersonalAccessToken[]>(
    () => this.iam.myTokens().pipe(catchError(() => of([] as PersonalAccessToken[]))),
    [],
  );
  private readonly held = computed(() => new Set(this.permissions()));
  readonly stepUpHeld = computed(
    () => PERMISSION_CATALOG.filter((p) => p.stepUp && this.held().has(p.key)).length,
  );
  readonly twoPersonHeld = computed(
    () => PERMISSION_CATALOG.filter((p) => p.twoPerson && this.held().has(p.key)).length,
  );
  readonly tiles = computed<StatTile[]>(() => [
    {
      label: 'Permissions',
      value: String(this.permissions().length),
      caption: `of ${PERMISSION_CATALOG.length} the platform knows`,
    },
    {
      label: 'Grants',
      value: this.grants.loaded() ? String(this.grants.value().length) : '…',
      caption: this.isSuperAdmin() ? 'plus the super-admin bypass' : 'roles given to you',
    },
    {
      label: 'Signed-in sessions',
      value: this.sessions.loaded() ? String(this.sessions.value().length) : '…',
      caption: 'console sessions as you',
      // A tile links only to a page the person may open (no dead link for a role without it).
      ...(this.canSee('/account/sessions') ? { route: '/account/sessions' } : {}),
    },
    {
      label: 'Access tokens',
      value: this.tokens.loaded()
        ? String(this.tokens.value().filter((t) => (t.status ?? 'Active') === 'Active').length)
        : '…',
      caption: 'active tokens for scripts',
      ...(this.canSee('/account/tokens') ? { route: '/account/tokens' } : {}),
    },
    {
      label: 'Second factor',
      value: this.bffMode ? (this.mfaUsed() ? 'Used' : 'Not used') : '—',
      caption: this.bffMode ? 'at this sign-in' : 'older password sign-in',
      tone: this.bffMode ? (this.mfaUsed() ? 'good' : 'warn') : null,
    },
  ]);

  constructor() {
    this.grants.reload();
    this.sessions.reload();
    this.tokens.reload();
  }

  readonly permissionGroups = computed<PermGroup[]>(() => {
    const byCat = new Map<string, string[]>();
    for (const key of this.permissions()) {
      // Permission keys are typically `category.action` — group by prefix.
      const dot = key.indexOf('.');
      const category = dot > 0 ? key.slice(0, dot) : 'general';
      const list = byCat.get(category) ?? [];
      list.push(key);
      byCat.set(category, list);
    }
    return Array.from(byCat.entries())
      .map(([category, keys]) => ({ category, keys: keys.sort((a, b) => a.localeCompare(b)) }))
      .sort((a, b) => a.category.localeCompare(b.category));
  });
}
