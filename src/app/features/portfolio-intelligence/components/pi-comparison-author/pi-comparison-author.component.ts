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
 * re-runs the stored inputs and shows whether both digests match). Inline styles (also rendered for PI-2 comparisons).
 */
@Component({
  selector: 'app-pi-comparison-author',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, ConfirmDialogComponent],
  template: `
    @let c = comparison();
    @if (c.policyId) {
      <p style="margin: 6px 0" data-testid="pi-cmp-policy">
        Saved from
        <a
          [routerLink]="['/portfolio-intelligence/policies', c.policyId]"
          [queryParams]="{ version: c.policyVersion }"
          >policy #{{ c.policyId }} v{{ c.policyVersion }}</a
        >
        @if (c.policyHash) {
          <code style="font-size: 0.8rem"> {{ c.policyHash.slice(0, 12) }}</code>
        }
      </p>
    }
    @if (c.invalidatedAtUtc) {
      <p
        role="alert"
        style="border-left: 4px solid var(--warning, #b45309); padding: 4px 8px"
        data-testid="pi-cmp-stale"
      >
        <strong>Stale since {{ utc(c.invalidatedAtUtc) }}</strong> (policy v{{
          c.invalidatedByPolicyVersion
        }}):
        {{ c.invalidationReason }}
      </p>
    }

    @if (blocked().length || diagnosis()) {
      <section
        aria-labelledby="pi-cmp-diag-h"
        style="border: 1px solid var(--border); border-radius: 8px; padding: 8px 10px; margin: 8px 0"
        data-testid="pi-cmp-diagnosis"
      >
        <h4 id="pi-cmp-diag-h" style="margin: 0 0 4px">Diagnose before reallocating</h4>
        @for (a of blocked(); track a.ordinal) {
          <p style="margin: 4px 0" [attr.data-testid]="'pi-cmp-diagnose-first-' + a.ordinal">
            <span
              style="border: 1px solid var(--border); border-radius: 6px; padding: 0 6px; font-weight: 600"
              >DiagnoseFirst</span
            >
            <strong>{{ a.label }}</strong> —
            @for (r of a.reasons ?? []; track $index) {
              <span>{{ r }}</span>
            }
          </p>
        }
        @if (diagnosis(); as d) {
          <p style="font-size: 0.85rem; margin: 4px 0">
            {{ d.summary }}
            {{ d.ranBeforeProposals ? '(run after the replays, before judging proposals)' : '' }}
          </p>
          <ul style="font-size: 0.85rem; padding-left: 1.1rem; margin: 4px 0">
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
                  <div style="color: var(--danger, #b91c1c)">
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
        } @else if (c.diagnosisJson) {
          <p style="font-size: 0.85rem" role="status">
            The diagnosis report cannot be read by this console: unavailable (never guessed).
          </p>
        }
      </section>
    }

    <div style="display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 6px 0">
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
        <span style="font-size: 0.8rem"
          >result digest <code>{{ short(c.resultDigest) }}</code></span
        >
      }
    </div>

    @if (error()) {
      <p role="alert" style="color: var(--danger, #b91c1c)" data-testid="pi-cmp-reproduce-error">
        {{ error() }}
      </p>
    }
    @if (result(); as r) {
      <div
        role="status"
        [style.border-left]="
          '4px solid ' + (r.reproduced ? 'var(--success, #15803d)' : 'var(--danger, #b91c1c)')
        "
        style="padding: 4px 8px; margin: 6px 0"
        data-testid="pi-cmp-reproduction"
      >
        <strong>{{ r.reproduced ? 'Reproduced: digests match.' : 'Not reproduced.' }}</strong>
        {{ r.note }}
        <dl style="font-size: 0.85rem; margin: 4px 0">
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
              r.storedStartStateDigest && r.storedStartStateDigest === r.recomputedStartStateDigest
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
          <ul style="font-size: 0.85rem" data-testid="pi-cmp-repro-diffs">
            @for (d of r.differences; track d.ordinal) {
              <li>
                {{ d.label }}: stored {{ money(d.storedNet) }}, recomputed
                {{ money(d.recomputedNet) }}
              </li>
            }
          </ul>
        }
        <p style="font-size: 0.8rem; margin: 2px 0">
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
  `,
})
export class PiComparisonAuthorComponent {
  private readonly api = inject(PiAuthorApiService);
  private readonly auth = inject(AuthService);

  readonly comparison = input.required<PortfolioComparisonDto>();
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
