import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthResponseCode } from '@core/auth/bff.types';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import { writeFailure } from '@features/research-studio/model/panel-state';
import {
  PLAN_DEFAULT_SHARES,
  TOTAL_BOUNDS,
  pctText,
  sharesProblem,
  totalProblem,
} from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { isVersionConflict } from '../../model/ri-logic';
import { RiGovernanceApiService } from '../../services/ri-api.service';
import type { ResearchPolicy, UpdatePolicyRequest } from '../../types/ri.types';

type TotalKey = keyof typeof TOTAL_BOUNDS;
const TOTALS: { key: TotalKey; label: string }[] = [
  { key: 'discoveryMonthlyComputeSeconds', label: 'Monthly compute (seconds)' },
  { key: 'discoveryMonthlyLlmTokens', label: 'Monthly LLM tokens' },
  { key: 'discoveryMonthlyTrials', label: 'Monthly trials' },
  { key: 'discoveryMonthlyExposureBuckets', label: 'Monthly history buckets' },
];

/**
 * SMX SX-1 discovery-queue split on the standing research policy (`PUT research-intelligence/policy`, `intel.mandate`,
 * people only): the Explore / Challenge / Revisit shares — set together, each in [0, 1], summing to 1 (`sharesProblem`
 * MIRRORS the engine's `DiscoveryQueueRules.SharesRefusal`) — and the monthly totals they split (blank = unchanged,
 * 0 = back to the derived default). A change writes a new policy version: the queues get new budget rows for it, the old
 * allotment stays readable as of its time. Reviewed with a reason and the typed word; `-409` re-reads; approval pending.
 */
@Component({
  selector: 'app-ri-discovery-shares',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, ReasonDialogComponent, TypedConfirmComponent],
  template: `
    @let p = policy();
    <section
      style="border: 1px solid var(--border); border-radius: 8px; padding: 8px 12px; margin: 12px 0"
      aria-labelledby="ri-dq-h"
      data-testid="ri-dq-shares"
    >
      <h3 id="ri-dq-h" style="margin: 0 0 4px">Discovery queues split</h3>
      <p style="font-size: 0.85rem; margin: 2px 0" data-testid="ri-dq-current">
        Explore {{ pct(p.discoveryExploreShare) }} · Challenge
        {{ pct(p.discoveryChallengeShare) }} · Revisit {{ pct(p.discoveryRevisitShare) }}
        (plan default 20 / 50 / 30 %) · monthly totals:
        @for (t of totals; track t.key) {
          {{ t.label.replace('Monthly ', '') }} {{ current(t.key) ?? 'derived'
          }}{{ $last ? '' : ' · ' }}
        }
        · <a routerLink="/strategy-intelligence/discovery">discovery queues</a>
      </p>
      @if (!canEdit()) {
        <p style="font-size: 0.85rem; color: var(--text-secondary)" data-testid="ri-dq-readonly">
          Changing the split needs <code>intel.mandate</code>.
        </p>
      } @else if (!editing()) {
        <button type="button" class="btn btn-sm" (click)="edit()" data-testid="ri-dq-edit">
          Change the split…
        </button>
      } @else {
        <form
          (ngSubmit)="review()"
          aria-label="Discovery queue split"
          style="display: flex; flex-wrap: wrap; gap: 8px 16px; align-items: flex-end"
        >
          @for (q of ['explore', 'challenge', 'revisit']; track q) {
            <label style="display: flex; flex-direction: column; font-size: 0.85rem">
              {{ q }} share (0–1)
              <input
                class="input"
                type="number"
                step="0.01"
                min="0"
                max="1"
                [name]="q"
                [ngModel]="share(q)"
                (ngModelChange)="setShare(q, $event)"
                [attr.data-testid]="'ri-dq-' + q"
                style="width: 8rem"
              />
            </label>
          }
          @for (t of totals; track t.key) {
            <label style="display: flex; flex-direction: column; font-size: 0.85rem">
              {{ t.label }}
              <input
                class="input"
                type="number"
                step="1"
                min="0"
                [name]="t.key"
                [ngModel]="totalsDraft()[t.key]"
                (ngModelChange)="setTotal(t.key, $event)"
                [attr.data-testid]="'ri-dq-' + t.key"
                placeholder="unchanged"
                style="width: 11rem"
              />
            </label>
          }
          <button
            type="submit"
            class="btn btn-sm btn-primary"
            [disabled]="problems().length > 0 || !changed()"
            data-testid="ri-dq-review"
          >
            Review…
          </button>
          <button type="button" class="btn btn-sm" (click)="editing.set(false)">Cancel</button>
        </form>
        <p style="font-size: 0.85rem" data-testid="ri-dq-sum">Sum {{ sum().toFixed(4) }}</p>
        @for (x of problems(); track x) {
          <p
            role="alert"
            style="font-size: 0.85rem; color: var(--danger, #b91c1c)"
            data-testid="ri-dq-problem"
          >
            {{ x }}
          </p>
        }
      }
      @if (notice(); as n) {
        <p role="status" style="font-size: 0.85rem" data-testid="ri-dq-notice">{{ n }}</p>
      }
    </section>

    <app-rs-reason-dialog
      [open]="dialog()"
      title="Change the discovery-queue split"
      [message]="
        'Writes policy v' +
        (policy().policyVersion + 1) +
        ': the queues get new budget rows for this month; the old allotment stays readable as of its time. Nothing running is stopped.'
      "
      confirmLabel="Change split"
      [problems]="typedProblems()"
      [busy]="busy()"
      [error]="error()"
      (confirmed)="send($event)"
      (cancelled)="dialog.set(false)"
    >
      <p style="font-size: 0.85rem">
        Explore {{ pct(shares().explore) }} · Challenge {{ pct(shares().challenge) }} · Revisit
        {{ pct(shares().revisit) }}
      </p>
      <app-typed-confirm word="CHANGE POLICY" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class RiDiscoverySharesComponent {
  private readonly api = inject(RiGovernanceApiService);
  readonly policy = input.required<ResearchPolicy>();
  readonly canEdit = input(false);
  /** The policy after a change (the page adopts it). */
  readonly changedPolicy = output<ResearchPolicy>();
  /** A stale version: the page re-reads the policy. */
  readonly conflict = output<void>();

  readonly totals = TOTALS;
  readonly pct = pctText;
  readonly editing = signal(false);
  readonly dialog = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly typed = signal('');
  readonly shares = signal<{ explore: number; challenge: number; revisit: number }>({
    ...PLAN_DEFAULT_SHARES,
  });
  readonly totalsDraft = signal<Record<TotalKey, number | null>>({
    discoveryMonthlyComputeSeconds: null,
    discoveryMonthlyLlmTokens: null,
    discoveryMonthlyTrials: null,
    discoveryMonthlyExposureBuckets: null,
  });

  readonly sum = computed(
    () => this.shares().explore + this.shares().challenge + this.shares().revisit,
  );
  readonly problems = computed(() => {
    const s = this.shares();
    const p: string[] = [];
    const sp = sharesProblem(s.explore, s.challenge, s.revisit);
    if (sp) p.push(`The discovery shares are refused: ${sp}.`);
    for (const t of TOTALS) {
      const x = totalProblem(t.key, this.totalsDraft()[t.key]);
      if (x) p.push(x);
    }
    return p;
  });
  readonly sharesChanged = computed(() => {
    const p = this.policy();
    const s = this.shares();
    return (
      s.explore !== p.discoveryExploreShare ||
      s.challenge !== p.discoveryChallengeShare ||
      s.revisit !== p.discoveryRevisitShare
    );
  });
  readonly changed = computed(
    () => this.sharesChanged() || TOTALS.some((t) => this.totalsDraft()[t.key] !== null),
  );
  readonly typedProblems = computed(() =>
    this.typed().trim() === 'CHANGE POLICY' ? [] : ['Type CHANGE POLICY to confirm.'],
  );

  current(k: TotalKey): number | null {
    const v = this.policy()[k];
    return typeof v === 'number' ? v : null;
  }

  share(q: string): number {
    return this.shares()[q as 'explore'];
  }

  setShare(q: string, v: unknown): void {
    const n = typeof v === 'number' ? v : Number(v);
    this.shares.set({ ...this.shares(), [q]: Number.isFinite(n) ? n : NaN });
  }

  setTotal(k: TotalKey, v: unknown): void {
    const n = v === '' || v === null || v === undefined ? null : Number(v);
    this.totalsDraft.set({
      ...this.totalsDraft(),
      [k]: n === null || Number.isFinite(n) ? n : NaN,
    });
  }

  edit(): void {
    const p = this.policy();
    this.shares.set({
      explore: p.discoveryExploreShare ?? PLAN_DEFAULT_SHARES.explore,
      challenge: p.discoveryChallengeShare ?? PLAN_DEFAULT_SHARES.challenge,
      revisit: p.discoveryRevisitShare ?? PLAN_DEFAULT_SHARES.revisit,
    });
    this.totalsDraft.set({
      discoveryMonthlyComputeSeconds: null,
      discoveryMonthlyLlmTokens: null,
      discoveryMonthlyTrials: null,
      discoveryMonthlyExposureBuckets: null,
    });
    this.notice.set(null);
    this.editing.set(true);
  }

  review(): void {
    if (this.problems().length || !this.changed()) return;
    this.typed.set('');
    this.error.set(null);
    this.dialog.set(true);
  }

  /** The PUT body: the three shares together (only when they changed) and each total that was set. */
  body(reason: string): UpdatePolicyRequest {
    const b: UpdatePolicyRequest = { expectedVersion: this.policy().version, reason };
    if (this.sharesChanged()) {
      const s = this.shares();
      b.discoveryExploreShare = s.explore;
      b.discoveryChallengeShare = s.challenge;
      b.discoveryRevisitShare = s.revisit;
    }
    for (const t of TOTALS) {
      const v = this.totalsDraft()[t.key];
      if (v !== null) b[t.key] = v;
    }
    return b;
  }

  send(reason: string): void {
    if (this.typedProblems().length || this.problems().length) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.updatePolicy(this.body(reason)).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.responseCode === AuthResponseCode.ApprovalPending) {
          this.dialog.set(false);
          this.editing.set(false);
          this.notice.set(r.message ?? 'Sent for a second approver; nothing changed yet.');
          return;
        }
        if (!r.status) {
          const msg = r.message ?? 'The change was refused.';
          if (isVersionConflict(r.responseCode, msg)) {
            this.dialog.set(false);
            this.editing.set(false);
            this.notice.set(
              `The policy changed since this page loaded (${msg}). It was reloaded — check it and try again.`,
            );
            this.conflict.emit();
            return;
          }
          this.error.set(msg);
          return;
        }
        this.dialog.set(false);
        this.editing.set(false);
        this.notice.set(
          r.message && r.message !== 'Successful' ? r.message : 'Discovery split changed.',
        );
        if (r.data) this.changedPolicy.emit(r.data);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.error.set(writeFailure(e).message);
      },
    });
  }
}
