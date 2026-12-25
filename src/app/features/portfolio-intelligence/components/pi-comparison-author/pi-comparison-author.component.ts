import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { writeFailure } from '@features/research-studio/model/panel-state';

import { diagnoseFirst, digestShort, parseDiagnosis } from '../../model/pi-author';
import { decisionOf } from '../../model/pi-compare';
import { money, utc } from '../../model/pi-logic';
import { PiAuthorApiService } from '../../services/pi-author-api.service';
import type { PortfolioComparisonDto } from '../../types/pi-compare.types';
import type { ComparisonReproductionResult } from '../../types/pi-author.types';

/**
 * The PI-3 facts of one comparison: the policy revision it was saved from (and whether a later revision made it stale,
 * with the engine's reason), the diagnose-before-reallocating playbook (FR-P13 — the five observations with their rival
 * explanations, first check and what the engine found; a would-be shadow candidate the playbook stopped is DiagnoseFirst
 * with the finding as its reason), and reproduction (`POST comparisons/{id}/reproduce`, `portfolio.manage`, read-only:
 * re-runs the stored inputs and shows whether both digests match). Inline styles on the kit tokens (no hard-coded colours).
 */
@Component({
  selector: 'app-pi-comparison-author',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ConfirmDialogComponent],
  styles: `
    :host {
      display: block;
      font-size: 12.5px;
      line-height: 1.45;
    }
    p {
      margin: 6px 0;
    }
    /* Inline styles (rendered outside pi.scss): links in text look like links (WCAG 1.4.1). */
    p a:not(.btn),
    dd a:not(.btn),
    td a:not(.btn) {
      color: var(--accent);
      text-decoration: underline;
      text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
      text-underline-offset: 2px;
    }
    .note {
      border-left: 3px solid var(--rk-tone-warn, var(--warning));
      background: color-mix(in srgb, var(--rk-tone-warn, var(--warning)) 9%, transparent);
      border-radius: 6px;
      padding: 6px 10px;
    }
    .note--bad {
      border-left-color: var(--rk-tone-bad, var(--loss));
      background: color-mix(in srgb, var(--rk-tone-bad, var(--loss)) 9%, transparent);
    }
    .note--ok {
      border-left-color: var(--rk-tone-ok, var(--profit));
      background: color-mix(in srgb, var(--rk-tone-ok, var(--profit)) 9%, transparent);
    }
    .tag {
      display: inline-block;
      margin-right: 6px;
      padding: 0 7px;
      border-radius: 999px;
      font-size: 11px;
      font-weight: 600;
      color: var(--rk-tone-warn, var(--warning));
      border: 1px solid color-mix(in srgb, currentColor 35%, transparent);
      background: color-mix(in srgb, currentColor 10%, transparent);
    }
    .bad {
      color: var(--rk-tone-bad, var(--loss));
    }
    h4 {
      margin: 0 0 4px;
      font-size: 12.5px;
      font-weight: 650;
    }
    ul {
      padding-left: 1.1rem;
      margin: 4px 0;
    }
    code {
      font-family: var(--font-mono);
      font-size: 11.5px;
      overflow-wrap: anywhere;
    }
    a {
      color: var(--accent);
    }
    .row {
      display: flex;
      flex-wrap: wrap;
      gap: 6px 10px;
      align-items: center;
      margin: 6px 0;
    }
    .muted {
      color: var(--text-secondary);
      font-size: 11.5px;
    }
    dl {
      margin: 4px 0;
    }
    dt {
      font-size: 10.5px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-secondary);
      margin-top: 4px;
    }
    dd {
      margin: 0;
    }
  `,
  template: `
    @let c = comparison();
    @if (part() !== 'notices' && c.policyId) {
      <p data-testid="pi-cmp-policy">
        Saved from
        <a
          [routerLink]="['/portfolio-intelligence/policies', c.policyId]"
          [queryParams]="{ version: c.policyVersion }"
          >policy #{{ c.policyId }} v{{ c.policyVersion }}</a
        >
        @if (c.policyHash) {
          <code [attr.title]="c.policyHash"> {{ c.policyHash.slice(0, 12) }}</code>
        }
      </p>
    }
    @if (part() !== 'detail' && c.invalidatedAtUtc) {
      <p role="alert" class="note" data-testid="pi-cmp-stale">
        <strong>Stale since {{ utc(c.invalidatedAtUtc) }}</strong> (policy v{{
          c.invalidatedByPolicyVersion
        }}):
        {{ c.invalidationReason }}
      </p>
    }

    @if (part() !== 'detail' && blocked().length) {
      @for (a of blocked(); track a.ordinal) {
        <p class="note" [attr.data-testid]="'pi-cmp-diagnose-first-' + a.ordinal">
          <span class="tag">DiagnoseFirst</span>
          <strong>{{ a.label }}</strong> —
          @for (r of a.reasons ?? []; track $index) {
            <span>{{ r }} </span>
          }
        </p>
      }
    }

    @if (part() !== 'notices' && diagnosis()) {
      <section aria-labelledby="pi-cmp-diag-h" data-testid="pi-cmp-diagnosis">
        <h4 id="pi-cmp-diag-h">Diagnose before reallocating</h4>
        @if (diagnosis(); as d) {
          <p>
            {{ d.summary }}
            {{ d.ranBeforeProposals ? '(run after the replays, before judging proposals)' : '' }}
          </p>
          <ul>
            @for (f of d.findings ?? []; track f.id) {
              <li [attr.data-testid]="'pi-cmp-finding-' + f.id">
                <strong>{{ f.observation }}</strong>
                — {{ f.observed ? 'observed' : 'not observed'
                }}{{ f.subject ? ' (' + f.subject + ')' : '' }}. Rival explanations:
                {{ (f.rivalExplanations ?? []).join('; ') }}. First check: {{ f.firstCheck }}
                @if (f.supported) {
                  <div>
                    Supported: <strong>{{ f.supported }}</strong>
                  </div>
                }
                @if (f.evidence) {
                  <div>{{ f.evidence }}</div>
                }
                @if (f.blocksReallocation) {
                  <div class="bad">
                    Blocks reallocation{{
                      (f.concerns ?? []).length
                        ? ' for ' + f.concerns!.join(', ')
                        : ' for every proposal'
                    }}: a reallocation is not the remedy.
                  </div>
                }
              </li>
            }
          </ul>
        }
      </section>
    } @else if (part() !== 'notices' && c.diagnosisJson) {
      <p role="status" class="muted">
        The diagnosis report cannot be read by this console: unavailable (never guessed).
      </p>
    }

    @if (part() !== 'notices') {
      <div class="row">
        @if (canManage && c.resultDigest) {
          <button
            type="button"
            class="btn btn-sm"
            (click)="confirming.set(true)"
            [disabled]="busy()"
            data-testid="pi-cmp-reproduce"
          >
            Reproduce from the stored inputs
          </button>
        }
        @if (c.status === 'Completed' || c.status === 'Deferred') {
          <a
            [routerLink]="['/portfolio-intelligence/stress-runs']"
            [queryParams]="{ comparisonId: c.id }"
            data-testid="pi-cmp-stress-link"
            >Stress this comparison</a
          >
        }
        @if (c.resultDigest) {
          <span class="muted"
            >result digest
            <code [attr.title]="c.resultDigest">{{ short(c.resultDigest) }}</code></span
          >
        }
      </div>

      @if (error()) {
        <p role="alert" class="note note--bad" data-testid="pi-cmp-reproduce-error">
          {{ error() }}
        </p>
      }
      @if (result(); as r) {
        <div
          role="status"
          class="note"
          [class.note--ok]="r.reproduced"
          [class.note--bad]="!r.reproduced"
          data-testid="pi-cmp-reproduction"
        >
          <strong>{{ r.reproduced ? 'Reproduced: digests match.' : 'Not reproduced.' }}</strong>
          {{ r.note }}
          <dl>
            <dt>Result digest (stored → recomputed)</dt>
            <dd data-testid="pi-cmp-repro-result">
              <code>{{ r.storedResultDigest ?? '—' }}</code> →
              <code>{{ r.recomputedResultDigest ?? '—' }}</code>
              {{
                r.storedResultDigest && r.storedResultDigest === r.recomputedResultDigest
                  ? '(match)'
                  : '(differ)'
              }}
            </dd>
            <dt>Frozen start (stored → recomputed)</dt>
            <dd>
              <code>{{ r.storedStartStateDigest ?? '—' }}</code> →
              <code>{{ r.recomputedStartStateDigest ?? '—' }}</code>
              {{
                r.storedStartStateDigest &&
                r.storedStartStateDigest === r.recomputedStartStateDigest
                  ? '(match)'
                  : '(differ)'
              }}
            </dd>
            @if (r.policyHash) {
              <dt>Policy hash</dt>
              <dd>
                <code>{{ r.policyHash }}</code>
              </dd>
            }
            @if (r.stale) {
              <dt>Stale</dt>
              <dd>{{ r.staleReason }}</dd>
            }
          </dl>
          @if (r.differences.length) {
            <ul data-testid="pi-cmp-repro-diffs">
              @for (d of r.differences; track d.ordinal) {
                <li>
                  {{ d.label }}: stored {{ money(d.storedNet, currency()) }}, recomputed
                  {{ money(d.recomputedNet, currency()) }}
                </li>
              }
            </ul>
          }
          <p class="muted">
            Read-only: no freshness look and no exposure (the look was already charged); nothing
            written.
          </p>
        </div>
      }

      <app-confirm-dialog
        [open]="confirming()"
        title="Reproduce this comparison?"
        message="Re-resolves the stored inputs in a fresh scope and re-runs the deterministic engine, then compares the result digest with the stored one. Read-only: nothing is written and nothing is charged."
        confirmLabel="Reproduce"
        [loading]="busy()"
        (confirm)="reproduce()"
        (cancelled)="confirming.set(false)"
      />
    }
  `,
})
export class PiComparisonAuthorComponent {
  private readonly api = inject(PiAuthorApiService);
  private readonly auth = inject(AuthService);

  readonly comparison = input.required<PortfolioComparisonDto>();
  /**
   * Which part to render: `notices` (stale + DiagnoseFirst — beside the verdict), `detail` (policy provenance, the
   * playbook findings, reproduce and the stress link — in the rail) or `all` (both, the default).
   */
  readonly part = input<'all' | 'notices' | 'detail'>('all');
  /** The account currency from the frozen start (amounts in the reproduction differences). */
  readonly currency = input<string | null>(null);
  readonly canManage = this.auth.hasPermission(Permission.PortfolioManage);
  readonly utc = utc;
  readonly money = money;
  readonly short = digestShort;

  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly result = signal<ComparisonReproductionResult | null>(null);

  readonly diagnosis = computed(() => parseDiagnosis(this.comparison().diagnosisJson));
  readonly blocked = computed(() => diagnoseFirst(decisionOf(this.comparison())));

  reproduce(): void {
    this.busy.set(true);
    this.error.set(null);
    this.api.reproduce(this.comparison().id).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.confirming.set(false);
        if (r?.status && r.data) this.result.set(r.data);
        else this.error.set(r?.message || 'The engine refused the reproduction.');
      },
      error: (e) => {
        this.busy.set(false);
        this.confirming.set(false);
        this.error.set(writeFailure(e, 'The engine refused the reproduction.').message);
      },
    });
  }
}
