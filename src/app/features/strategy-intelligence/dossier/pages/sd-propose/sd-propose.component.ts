import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { SdEligibilityComponent } from '../../components/sd-eligibility/sd-eligibility.component';
import {
  DOSSIER_AREA,
  MAX_PREMISE_LENGTH,
  MIN_PREMISE_LENGTH,
  PROPOSE_CONFIRM_WORD,
  canProposeFrom,
  emptyRehabilitation,
  proposalOutcome,
  rehabilitationBody,
  rehabilitationProblems,
  reopenOf,
  situationText,
  words,
  type ProposalOutcome,
  type RehabilitationDraft,
} from '../../model/dossier-logic';
import { DossierApiService } from '../../services/dossier-api.service';
import { PREMISE_CHANGES, type StrategyRetirement } from '../../types/dossier.types';

/**
 * Propose a rehabilitation (`POST rehabilitations`, smx.manage; FR-X17). An eligible proposal creates a NEW strategy — a
 * Draft + Paused candidate whose lineage is the retired one — that the full gate stack then judges. It NEVER reactivates
 * the retired strategy (no such route exists). Fresh eligibility decides: the premise must answer the situation's reopen
 * condition and change what trades (an identical configuration is a reactivation and is refused); a refusal records every
 * check and is shown with them. Validated in place (mirrors `ProposeStrategyRehabilitationCommandValidator`), confirmed with
 * the typed word PROPOSE.
 */
@Component({
  selector: 'app-sd-propose',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    ConfirmDialogComponent,
    TypedConfirmComponent,
    SdEligibilityComponent,
  ],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Propose a rehabilitation</h2>
    </div>
    <p class="notice notice--warn" role="note" data-testid="sd-p-new-draft">
      <span>
        This creates a <strong>new paused draft strategy</strong> with the retired one as its
        lineage. It never reactivates the retired strategy, never changes it, and never trades on
        its own: the full gate stack decides what happens to the draft.
      </span>
    </p>
    @if (!canManage) {
      <p class="small bad" role="alert" data-testid="sd-p-forbidden">
        Proposing a rehabilitation needs smx.manage.
      </p>
    } @else {
      @if (reviewState().status !== 'idle') {
        <app-rs-panel-state [state]="reviewState()" (retry)="loadReview()" />
      }
      @if (reviewState().data; as r) {
        <section class="panel" aria-labelledby="sd-p-r-h" data-testid="sd-p-review">
          <h3 id="sd-p-r-h">
            <a [routerLink]="[area, 'retirements', r.id]">Retirement review #{{ r.id }}</a> of
            strategy #{{ r.strategyId }}:
            {{ situationText(r.situation) }}
          </h3>
          @if (!eligible(r)) {
            <p class="small warn" role="note" data-testid="sd-p-not-proposable">
              This review's situation ({{ situationText(r.situation) }}) is not one a rehabilitation
              answers; the engine will refuse it.
            </p>
          }
          @if (reopen(r).length) {
            <p class="small">It reopens when:</p>
            <ul class="plain">
              @for (t of reopen(r); track $index) {
                <li class="small">{{ t.text }}</li>
              }
            </ul>
          }
        </section>
      }
      <form
        class="col"
        (ngSubmit)="review()"
        aria-label="Propose a rehabilitation"
        data-testid="sd-p-form"
      >
        <label>
          Retirement review id
          <input
            class="input"
            name="rid"
            inputmode="numeric"
            [(ngModel)]="draft.retirementRecordId"
            (change)="loadReview()"
            data-testid="sd-p-retirement"
          />
        </label>
        <label>
          The new premise ({{ minPremise }}–{{ maxPremise }} characters)
          <textarea
            class="input"
            name="premise"
            rows="4"
            [attr.maxlength]="maxPremise"
            [(ngModel)]="draft.premise"
            data-testid="sd-p-premise"
          ></textarea>
          <span class="small muted">{{ draft.premise.trim().length }} characters</span>
        </label>
        <fieldset>
          <legend>What the premise changes</legend>
          @for (c of changes; track c) {
            <label class="check">
              <input
                type="checkbox"
                [name]="'chg-' + c"
                [checked]="draft.changes.includes(c)"
                (change)="toggle(c)"
                [attr.data-testid]="'sd-p-change-' + c"
              />
              {{ words(c) }}
            </label>
          }
        </fieldset>
        <div class="row">
          <label class="col">
            Symbol (optional)
            <input class="input" name="sym" maxlength="10" [(ngModel)]="draft.symbol" />
          </label>
          <label class="col">
            Timeframe (optional)
            <select class="input" name="tf" [(ngModel)]="draft.timeframe">
              <option value="">Inherited</option>
              @for (t of timeframes; track t) {
                <option [value]="t">{{ t }}</option>
              }
            </select>
          </label>
          <label class="col">
            Parameters JSON (optional)
            <input
              class="input"
              name="params"
              [(ngModel)]="draft.parametersJson"
              data-testid="sd-p-params"
            />
          </label>
        </div>
        <div class="row">
          <label class="col">
            Reconstruction backtest run (corrected data)
            <input
              class="input"
              name="recon"
              inputmode="numeric"
              [(ngModel)]="draft.reconstructionBacktestRunId"
            />
          </label>
          <label class="col">
            Prospective backtest run (other cost model)
            <input
              class="input"
              name="prosp"
              inputmode="numeric"
              [(ngModel)]="draft.prospectiveBacktestRunId"
            />
          </label>
          <label class="col">
            Trading account (newer objective)
            <input
              class="input"
              name="acct"
              inputmode="numeric"
              [(ngModel)]="draft.tradingAccountId"
            />
          </label>
        </div>
        @for (p of problems(); track p) {
          <p class="small bad" role="alert">{{ p }}</p>
        }
        <div class="row">
          <button type="submit" class="btn btn-sm btn-primary" data-testid="sd-p-review-btn">
            Review the proposal…
          </button>
        </div>
      </form>
      @if (outcome(); as o) {
        <section class="panel" aria-labelledby="sd-p-o-h" data-testid="sd-p-outcome">
          <h3 id="sd-p-o-h">The engine's answer</h3>
          <p
            class="notice"
            [class]="'notice notice--' + o.tone"
            [attr.role]="o.tone === 'bad' ? 'alert' : 'status'"
            data-testid="sd-p-notice"
          >
            <span>{{ o.text }}</span>
          </p>
          @if (o.row; as x) {
            <p class="small">
              <a [routerLink]="[area, 'rehabilitations', x.id]">Rehabilitation #{{ x.id }}</a> ·
              {{ words(x.state) }}
              @if (x.candidateStrategyId) {
                · new paused draft
                <a [routerLink]="['/strategies', x.candidateStrategyId]"
                  >strategy #{{ x.candidateStrategyId }}</a
                >
              }
            </p>
            <app-sd-eligibility [eligibility]="x.eligibility" />
          }
        </section>
      }
    }

    <app-confirm-dialog
      [open]="confirming()"
      title="Create a new paused draft from this rehabilitation?"
      message="If it is eligible, the engine creates a NEW strategy (Draft, Paused) with the retired one as its lineage. The retired strategy is not changed and is never reactivated. Nothing trades: the full gate stack decides."
      confirmLabel="Propose"
      [loading]="busy()"
      [confirmDisabled]="typed().trim() !== confirmWord"
      (confirm)="propose()"
      (cancelled)="confirming.set(false)"
    >
      <app-typed-confirm [word]="confirmWord" [(typed)]="typed" />
    </app-confirm-dialog>
  `,
})
export class SdProposePageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = DOSSIER_AREA;
  readonly words = words;
  readonly situationText = situationText;
  readonly changes = PREMISE_CHANGES;
  readonly timeframes = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];
  readonly minPremise = MIN_PREMISE_LENGTH;
  readonly maxPremise = MAX_PREMISE_LENGTH;
  readonly confirmWord = PROPOSE_CONFIRM_WORD;
  draft: RehabilitationDraft = emptyRehabilitation();
  readonly problems = signal<string[]>([]);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly typed = signal('');
  readonly outcome = signal<ProposalOutcome | null>(null);
  readonly reviewState = signal<PanelState<StrategyRetirement>>(IDLE);

  ngOnInit(): void {
    const rid = this.route?.snapshot.queryParamMap.get('retirementId');
    if (rid) {
      this.draft = emptyRehabilitation(rid);
      this.loadReview();
    }
  }

  eligible(r: StrategyRetirement): boolean {
    return canProposeFrom(r);
  }

  reopen(r: StrategyRetirement) {
    return reopenOf(r.reopenConditions);
  }

  toggle(c: string): void {
    this.draft.changes = this.draft.changes.includes(c)
      ? this.draft.changes.filter((x) => x !== c)
      : [...this.draft.changes, c];
  }

  loadReview(): void {
    const id = positiveId(this.draft.retirementRecordId.trim());
    if (id === null) {
      this.reviewState.set(IDLE);
      return;
    }
    this.reviewState.set(LOADING);
    this.api.retirement(id).subscribe({
      next: (r) => this.reviewState.set(envelopeState(r, 'The review could not be read.')),
      error: (e) => this.reviewState.set(failureState(e, 'The review could not be read.')),
    });
  }

  review(): void {
    const p = rehabilitationProblems(this.draft);
    this.problems.set(p);
    if (p.length) return;
    this.typed.set('');
    this.confirming.set(true);
  }

  propose(): void {
    if (this.typed().trim() !== this.confirmWord) return;
    this.busy.set(true);
    if (!this.draft.idempotencyKey)
      this.draft.idempotencyKey = `rehab-${this.draft.retirementRecordId}-${Date.now().toString(36)}`;
    this.api.propose(rehabilitationBody(this.draft)).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.confirming.set(false);
        this.outcome.set(proposalOutcome(r));
        if (r?.status) this.draft = emptyRehabilitation(this.draft.retirementRecordId);
      },
      error: (e) => {
        this.busy.set(false);
        this.confirming.set(false);
        this.outcome.set({
          tone: 'bad',
          text: writeFailure(e, 'The engine refused the proposal.').message,
          row: null,
        });
      },
    });
  }
}
