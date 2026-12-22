import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import { writeFailure } from '@features/research-studio/model/panel-state';

import {
  ASK_CONFIRM_WORD,
  CAUSE_TONE,
  INVESTIGATION_AREA,
  MAX_QUESTION,
  MIN_QUESTION,
  askBody,
  askOutcome,
  askProblems,
  causeText,
  emptyAsk,
  stateText,
  type AskDraft,
  type AskOutcome,
} from '../../model/investigation-logic';
import { InvestigationApiService } from '../../services/investigation-api.service';

/**
 * Ask a cross-capability question (`POST investigations`, smx.manage; FR-X21): "why has this strategy weakened, and which
 * investigation deserves the next budget?". Only the strategy and the free text are sent — no trial id, no preferred cause:
 * the engine decides from the frozen inputs, and the same decision-relevant inputs return the stored decision (said so).
 * Validated in place (mirrors `AskStrategyInvestigationCommandValidator`), confirmed with the typed word INVESTIGATE; every
 * refusal is shown in the engine's words (`-11` off / invalid, `-14` unknown or hidden strategy, `-202-approval` pending,
 * a 400 with its field errors). The idempotency key is reused on a retry.
 */
@Component({
  selector: 'app-ci-ask',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, ConfirmDialogComponent, TypedConfirmComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Ask a cross-capability question</h2>
    </div>
    <p class="notice notice--info" role="note" data-testid="ci-a-note">
      <span>
        The engine diagnoses the cause from every capability's records and may queue research
        questions, wake RI-10 corrections or record proposals — within authority, each effect once.
        It never places an order, changes a size or changes a strategy's lifecycle. Your question is
        stored, but it never decides the cause.
      </span>
    </p>
    @if (!canManage) {
      <p class="small bad" role="alert" data-testid="ci-a-forbidden">
        Asking a question needs smx.manage.
      </p>
    } @else {
      <form
        class="col"
        (ngSubmit)="review()"
        aria-label="Ask a cross-capability question"
        data-testid="ci-a-form"
      >
        <label>
          Strategy id
          <input
            class="input"
            name="sid"
            inputmode="numeric"
            [(ngModel)]="draft.strategyId"
            data-testid="ci-a-strategy"
          />
        </label>
        <label>
          Question ({{ minQ }}–{{ maxQ }} characters)
          <textarea
            class="input"
            name="q"
            rows="4"
            [attr.maxlength]="maxQ"
            [(ngModel)]="draft.question"
            data-testid="ci-a-question"
          ></textarea>
          <span class="small muted">{{ draft.question.trim().length }} characters</span>
        </label>
        @for (p of problems(); track p) {
          <p class="small bad" role="alert">{{ p }}</p>
        }
        <div class="row">
          <button type="submit" class="btn btn-sm btn-primary" data-testid="ci-a-review">
            Review the question…
          </button>
        </div>
      </form>
      @if (outcome(); as o) {
        <section class="panel" aria-labelledby="ci-a-o-h" data-testid="ci-a-outcome">
          <h3 id="ci-a-o-h">The engine's answer</h3>
          <p
            class="notice"
            [class]="'notice notice--' + o.tone"
            [attr.role]="o.tone === 'bad' ? 'alert' : 'status'"
            data-testid="ci-a-notice"
          >
            <span>{{ o.text }}</span>
          </p>
          @if (o.investigation; as x) {
            <p>
              <a [routerLink]="[area, x.id]" data-testid="ci-a-open">Investigation #{{ x.id }}</a> ·
              <span class="pill" [class]="'pill tone-' + (causeTone[x.cause] ?? 'muted')">{{
                causeText(x.cause)
              }}</span>
              · {{ stateText(x.state) }}
            </p>
          }
        </section>
      }
    }

    <app-confirm-dialog
      [open]="confirming()"
      title="Ask this question?"
      message="The engine diagnoses the strategy from every capability's records now. Within authority it may queue research questions, wake RI-10 corrections or record proposals; it never touches an order, a size or the strategy's lifecycle."
      confirmLabel="Ask"
      [loading]="busy()"
      [confirmDisabled]="typed().trim() !== confirmWord"
      (confirm)="ask()"
      (cancelled)="confirming.set(false)"
    >
      <app-typed-confirm [word]="confirmWord" [(typed)]="typed" />
    </app-confirm-dialog>
  `,
})
export class CiAskPageComponent implements OnInit {
  private readonly api = inject(InvestigationApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = INVESTIGATION_AREA;
  readonly causeTone = CAUSE_TONE;
  readonly causeText = causeText;
  readonly stateText = stateText;
  readonly minQ = MIN_QUESTION;
  readonly maxQ = MAX_QUESTION;
  readonly confirmWord = ASK_CONFIRM_WORD;
  draft: AskDraft = emptyAsk();
  readonly problems = signal<string[]>([]);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly typed = signal('');
  readonly outcome = signal<AskOutcome | null>(null);

  ngOnInit(): void {
    const sid = this.route?.snapshot.queryParamMap.get('strategyId');
    if (sid && /^[1-9]\d*$/.test(sid)) this.draft = emptyAsk(sid);
  }

  review(): void {
    const p = askProblems(this.draft);
    this.problems.set(p);
    if (p.length) return;
    this.typed.set('');
    this.confirming.set(true);
  }

  ask(): void {
    if (this.typed().trim() !== this.confirmWord) return;
    this.busy.set(true);
    if (!this.draft.idempotencyKey)
      this.draft.idempotencyKey = `ask-${this.draft.strategyId.trim()}-${Date.now().toString(36)}`;
    this.api.ask(askBody(this.draft)).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.confirming.set(false);
        const o = askOutcome(r);
        this.outcome.set(o);
        if (o.investigation) this.draft = emptyAsk(this.draft.strategyId);
      },
      error: (e) => {
        this.busy.set(false);
        this.confirming.set(false);
        this.outcome.set({
          tone: 'bad',
          text: writeFailure(e, 'The engine refused the question.').message,
          investigation: null,
          reused: false,
        });
      },
    });
  }
}
