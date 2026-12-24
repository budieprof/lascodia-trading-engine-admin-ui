import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import {
  RkChipComponent,
  RkConfirmActionComponent,
  RkFactGridComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkStateComponent,
  type RkFact,
} from '@shared/components/research-kit';
import {
  IDLE,
  LOADING,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  ASK_CONFIRM_WORD,
  INVESTIGATION_AREA,
  MAX_QUESTION,
  MIN_QUESTION,
  askBody,
  askOutcome,
  askOutcomeState,
  askProblems,
  causeState,
  causeText,
  criticState,
  emptyAsk,
  readFailure,
  readState,
  stateState,
  strategyWords,
  type AskDraft,
  type AskOutcome,
} from '../../model/investigation-logic';
import { SmxIdPickerComponent } from '../../../components/smx-id-picker/smx-id-picker.component';
import { InvestigationApiService } from '../../services/investigation-api.service';
import type { StrategyInvestigation } from '../../types/investigation.types';

const CONTEXT_DEBOUNCE_MS = 350;

/**
 * Ask a cross-capability question (`POST investigations`, smx.manage; FR-X21): "why has this strategy weakened, and which
 * investigation deserves the next budget?". Only the strategy and the free text are sent (exactly three keys: strategy,
 * question, idempotency key) — no trial id, no preferred cause: the engine decides from the frozen inputs, and the same
 * decision-relevant inputs return the stored decision (said before the write and in the answer). Before the write the page
 * shows what is already known about the typed strategy (the existing list read, filtered by strategy). Validated in place
 * (mirrors `AskStrategyInvestigationCommandValidator`; one grouped problems alert), confirmed with `rk-confirm-action`
 * (what changes / what does not / undo) and the typed word INVESTIGATE. Every answer has its own chip: New, Stored
 * decision (information), Sent for approval, Hidden or missing, Switched off (an operator's switch, not an error), Refused
 * — in the engine's words. The idempotency key is reused on a retry.
 */
@Component({
  selector: 'app-ci-ask',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RkChipComponent,
    RkConfirmActionComponent,
    RkFactGridComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkStateComponent,
    SmxIdPickerComponent,
  ],
  styleUrls: ['../../styles/ci.scss'],
  styles: [
    `
      .context {
        display: block;
        margin: 3px 0 0;
        font-size: 12.5px;
        color: var(--text-secondary);
        font-weight: 400;
        letter-spacing: normal;
        text-transform: none;
      }
      .context a {
        font-weight: 600;
      }
      .answer {
        display: flex;
        flex-wrap: wrap;
        align-items: baseline;
        gap: 4px 10px;
        margin: 0;
        padding: 7px 12px;
        border: 1px solid var(--rk-hairline, var(--border));
        border-radius: 8px;
        background: var(--rk-surface-sunken, var(--bg-secondary));
        font-size: 13px;
      }
      .engine {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .ci-field--wide > label {
        width: 100%;
      }
      .ci-counter {
        display: block;
        margin-top: 2px;
      }
      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .facts {
        margin-top: 10px;
      }
    `,
  ],
  template: `
    <rk-page-shell
      title="Ask a cross-capability question"
      eyebrow="Ask · smx.manage"
      [rail]="canManage && !!strategyId()"
      railLabel="Related records for the typed strategy"
    >
      <p rkLede class="lede" data-testid="ci-a-note">
        The engine diagnoses the cause from every capability's records and may queue research
        questions, wake RI-10 corrections or record proposals — within authority, each effect once;
        it never places an order, changes a size or a strategy's lifecycle, and your question is
        stored but never decides the cause.
      </p>

      @if (!canManage) {
        <div data-testid="ci-a-forbidden">
          <rk-state
            status="noPermission"
            title="Asking a question is not open to you"
            permission="smx.manage"
            why="asking starts a diagnosis that may queue research and record proposals for the organisation"
          />
        </div>
      } @else {
        <rk-section title="Question" testId="ci-a-question-section">
          <form
            class="ci-form"
            (ngSubmit)="review()"
            aria-label="Ask a cross-capability question"
            data-testid="ci-a-form"
          >
            <div class="ci-field--wide">
              <app-smx-id-picker
                class="ci-field"
                kind="strategy"
                label="Strategy"
                name="sid"
                inputClass="input"
                describedBy="ci-a-context"
                [(ngModel)]="draft.strategyId"
                (ngModelChange)="strategyChanged()"
                testId="ci-a-strategy"
              />
              <span class="context" id="ci-a-context" data-testid="ci-a-context" aria-live="polite">
                @if (!strategyId()) {
                  Give the strategy to investigate.
                } @else if (context().status === 'loading') {
                  Reading what is known about strategy #{{ strategyId() }}…
                } @else if (context().status === 'ready' || context().status === 'empty') {
                  <a
                    [routerLink]="['/strategies', strategyId()]"
                    data-testid="ci-a-context-strategy"
                    >{{ strategyCap() }}</a
                  >
                  ·
                  @if (contextTotal() > 0) {
                    <a
                      [routerLink]="area"
                      [queryParams]="{ strategyId: strategyId() }"
                      data-testid="ci-a-context-list"
                      >{{ contextTotal() }}
                      {{ contextTotal() === 1 ? 'investigation' : 'investigations' }}</a
                    >
                    @if (latest(); as l) {
                      · latest
                      <a [routerLink]="[area, l.id]" data-testid="ci-a-context-latest"
                        >#{{ l.id }}</a
                      >
                      ({{ causeLabel(l.cause) }}) — the same inputs return its stored decision.
                    }
                  } @else {
                    no investigation visible to you yet.
                  }
                } @else if (context().status !== 'idle') {
                  Could not read the existing investigations of strategy #{{ strategyId() }}:
                  {{ context().message }}
                }
              </span>
            </div>
            <div class="ci-field--wide">
              <label class="ci-field">
                Question ({{ minQ }}–{{ maxQ }} characters)
                <textarea
                  name="q"
                  rows="4"
                  [attr.maxlength]="maxQ"
                  [(ngModel)]="draft.question"
                  aria-describedby="ci-a-counter"
                  data-testid="ci-a-question"
                ></textarea>
              </label>
              <span class="ci-counter" id="ci-a-counter" data-testid="ci-a-counter"
                >{{ draft.question.trim().length }} of {{ maxQ }}</span
              >
            </div>
            @if (problems().length) {
              <div class="ci-problems ci-field--wide" role="alert" data-testid="ci-a-problems">
                <strong>Before asking:</strong>
                <ul>
                  @for (p of problems(); track p) {
                    <li>{{ p }}</li>
                  }
                </ul>
              </div>
            }
            <div class="actions">
              <rk-confirm-action
                #confirm
                label="Review the question…"
                title="Ask this question?"
                [summary]="summary()"
                [changes]="changes"
                [unchanged]="unchanged"
                undo="Cannot be undone: each effect is recorded once per organisation. Asking again on the same inputs returns the stored decision."
                [word]="confirmWord"
                confirmLabel="Ask"
                variant="primary"
                [busy]="busy()"
                busyLabel="Asking…"
                testId="ci-a-review"
                (click)="checkBeforeReview()"
                (confirmed)="ask()"
              />
            </div>
          </form>
        </rk-section>

        @if (outcome(); as o) {
          <rk-section title="The engine's answer" testId="ci-a-outcome">
            @if (o.kind === 'off') {
              <div data-testid="ci-a-notice">
                <rk-state
                  status="disabled"
                  [message]="o.text"
                  [compact]="true"
                  (retry)="reopen()"
                />
              </div>
            } @else {
              <div
                class="answer"
                [attr.role]="o.kind === 'refused' || o.kind === 'hidden' ? 'alert' : 'status'"
                data-testid="ci-a-notice"
              >
                <rk-chip [state]="outcomeChip(o)" />
                <span>{{ o.text }}</span>
              </div>
            }
            @if (o.engineMessage && o.engineMessage !== o.text) {
              <p class="engine" data-testid="ci-a-engine-message">
                Engine message: <code>{{ o.engineMessage }}</code>
              </p>
            }
            @if (o.investigation; as x) {
              <div class="facts">
                <rk-fact-grid [facts]="answerFacts(x)" [columns]="3" />
              </div>
              <p class="actions" style="margin: 10px 0 0">
                <a class="btn btn-sm" [routerLink]="[area, x.id]" data-testid="ci-a-open"
                  >Open investigation #{{ x.id }}</a
                >
              </p>
            }
          </rk-section>
        }
      }

      <ng-container rkRail>
        @if (canManage && strategyId(); as sid) {
          <rk-section title="Related records" testId="ci-a-related">
            <ul class="links">
              <li>
                <span class="k">Strategy</span>
                <a [routerLink]="['/strategies', sid]">{{ strategyCap() }}</a>
              </li>
              <li>
                <span class="k">SX-4 dossier</span>
                <a [routerLink]="['/strategy-intelligence/dossier/strategies', sid]">Dossier</a>
              </li>
              <li>
                <span class="k">SX-6 investigations</span>
                <a [routerLink]="area" [queryParams]="{ strategyId: sid }"
                  >Investigations of #{{ sid }}</a
                >
              </li>
              <li>
                <span class="k">Stitched timeline</span>
                <a [routerLink]="[area, 'strategies', sid]">Timeline of #{{ sid }}</a>
              </li>
            </ul>
          </rk-section>
        }
      </ng-container>
    </rk-page-shell>
  `,
})
export class CiAskPageComponent implements OnInit {
  private readonly api = inject(InvestigationApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  private readonly confirmRef = viewChild<RkConfirmActionComponent>('confirm');

  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = INVESTIGATION_AREA;
  readonly minQ = MIN_QUESTION;
  readonly maxQ = MAX_QUESTION;
  readonly confirmWord = ASK_CONFIRM_WORD;
  readonly changes = [
    'The engine diagnoses the strategy now, from every capability’s frozen records.',
    'Within authority it may queue research questions, wake RI-10 corrections and record proposals.',
  ];
  readonly unchanged = [
    'No order, no size and no lifecycle change — SMX proposes, never applies.',
    'Your question is stored but never decides the cause.',
  ];
  draft: AskDraft = emptyAsk();
  readonly problems = signal<string[]>([]);
  readonly busy = signal(false);
  readonly outcome = signal<AskOutcome | null>(null);
  /** The typed strategy (a valid id), and what the list read says about it. */
  readonly strategyId = signal<number | null>(null);
  readonly context = signal<PanelState<PagedData<StrategyInvestigation>>>(IDLE);
  readonly contextTotal = computed(
    () => this.context().data?.pager?.totalItemCount ?? this.context().data?.data?.length ?? 0,
  );
  readonly latest = computed(() => this.context().data?.data?.[0] ?? null);
  /** The strategy in the engine's words once one of its investigations is read (UX gaps 2026-12-23), else "Strategy #N". */
  readonly strategyCap = computed(() => {
    const id = this.strategyId();
    const l = this.latest();
    const w = id ? strategyWords(l && l.strategyId === id ? l : { strategyId: id }) : '';
    return w.charAt(0).toUpperCase() + w.slice(1);
  });
  readonly summary = computed(
    () =>
      `The engine diagnoses strategy #${this.strategyId() ?? '—'} from every capability's records now; it never touches an order, a size or the strategy's lifecycle.`,
  );
  private timer: ReturnType<typeof setTimeout> | null = null;

  ngOnInit(): void {
    const sid = this.route?.snapshot.queryParamMap.get('strategyId');
    if (sid && /^[1-9]\d*$/.test(sid)) this.draft = emptyAsk(sid);
    this.destroyRef.onDestroy(() => this.timer && clearTimeout(this.timer));
    if (this.canManage) this.readContext();
  }

  causeLabel(c: string): string {
    return causeState(c).label;
  }

  outcomeChip(o: AskOutcome) {
    return askOutcomeState(o);
  }

  answerFacts(x: StrategyInvestigation): RkFact[] {
    return [
      { label: 'Cause', value: causeText(x.cause), state: causeState(x.cause) },
      { label: 'State', value: x.state, state: stateState(x.state) },
      {
        label: 'Evidence',
        value: x.evidenceComplete ? 'complete' : 'incomplete',
        state: x.evidenceComplete
          ? { tone: 'ok', label: 'Complete' }
          : { tone: 'warn', label: 'Incomplete — no action' },
      },
      {
        label: 'Next budget',
        value: x.nextBudgetKey,
        mono: true,
        empty: 'nothing deserves the budget now',
      },
      {
        label: 'Critic',
        value: x.recommendationVerdict,
        state: criticState(x.recommendationVerdict),
      },
      { label: 'Summary', value: x.summary, wide: true },
    ];
  }

  strategyChanged(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.readContext(), CONTEXT_DEBOUNCE_MS);
  }

  /** What is already known about the typed strategy: the existing list read, filtered by strategy, latest first. */
  private readContext(): void {
    this.timer = null;
    const raw = this.draft.strategyId.trim();
    const id = /^[1-9]\d{0,17}$/.test(raw) ? Number(raw) : null;
    this.strategyId.set(id);
    if (id === null) {
      this.context.set(IDLE);
      return;
    }
    this.context.set(LOADING);
    this.api.investigations({ strategyId: id, currentPage: 1, itemCountPerPage: 5 }).subscribe({
      next: (r) => {
        if (this.strategyId() !== id) return;
        this.context.set(
          readState(r, 'The engine refused the read.', 'strategy', (d) => !d?.data?.length),
        );
      },
      error: (e) => {
        if (this.strategyId() !== id) return;
        this.context.set(
          readFailure<PagedData<StrategyInvestigation>>(e, 'The read failed.', 'strategy'),
        );
      },
    });
  }

  /**
   * The review button (inside `rk-confirm-action`) opens the dialog on click; this runs right after, in the same event, and
   * closes it again while there are problems — so nothing is confirmed on an invalid draft.
   */
  checkBeforeReview(): void {
    const p = askProblems(this.draft);
    this.problems.set(p);
    if (p.length) this.confirmRef()?.close();
  }

  /** Enter in the form: validate, then open the confirmation. */
  review(): void {
    const p = askProblems(this.draft);
    this.problems.set(p);
    if (p.length) return;
    this.confirmRef()?.open.set(true);
  }

  /** Retry after "switched off": the same confirmation again (nothing is sent without it). */
  reopen(): void {
    this.review();
  }

  ask(): void {
    if (askProblems(this.draft).length) return;
    this.busy.set(true);
    if (!this.draft.idempotencyKey)
      this.draft.idempotencyKey = `ask-${this.draft.strategyId.trim()}-${Date.now().toString(36)}`;
    this.api.ask(askBody(this.draft)).subscribe({
      next: (r) => {
        this.busy.set(false);
        const o = askOutcome(r);
        this.outcome.set(o);
        if (o.investigation) {
          this.draft = emptyAsk(this.draft.strategyId);
          this.readContext();
        }
      },
      error: (e) => {
        this.busy.set(false);
        const f = writeFailure(e, 'The engine refused the question.');
        this.outcome.set({
          kind: f.status === 'disabled' ? 'off' : f.status === 'notFound' ? 'hidden' : 'refused',
          tone: f.status === 'notFound' ? 'hidden' : f.status === 'disabled' ? 'neutral' : 'bad',
          text: f.message,
          engineMessage: null,
          investigation: null,
          reused: false,
        });
      },
    });
  }
}
