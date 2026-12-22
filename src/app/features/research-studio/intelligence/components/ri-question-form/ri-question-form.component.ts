import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';

import { writeFailure } from '../../../model/panel-state';
import { lines, questionProblems, tokens } from '../../model/ri-forms';
import { RiMemoryApiService } from '../../services/ri-api.service';
import { DECISION_RULE_OPS, type CreateQuestionRequest } from '../../types/ri.types';

interface CriterionDraft {
  label: string;
  op: string;
  threshold: number | null;
}

/**
 * Record a research question directly (`POST questions`, intel.review; engine wave A2) — optional: the loop frames its own
 * questions, and "Ask" turns words into a trigger instead. A question recorded here carries the decision it serves, the
 * competing explanations, the stop rule and, optionally, a decision rule the engine marks as declared BEFORE results
 * (so findings of the question can be more than exploratory). Inline styles (embedded in the Findings page).
 */
@Component({
  selector: 'app-ri-question-form',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, ConfirmDialogComponent],
  styles: [
    `
      :host {
        display: block;
      }
      .col {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 0.78rem;
        min-width: 0;
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: flex-end;
      }
      input,
      select,
      textarea {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 4px 6px;
        background: transparent;
        color: inherit;
        font: inherit;
        max-width: 100%;
      }
      input:focus-visible,
      select:focus-visible,
      textarea:focus-visible,
      button:focus-visible,
      a:focus-visible {
        outline: 2px solid var(--accent, #2563eb);
        outline-offset: 2px;
      }
      .problem {
        color: var(--warning, #9a5b00);
        font-size: 0.78rem;
        margin: 2px 0;
      }
      .ok {
        color: var(--profit, #1a7f37);
      }
      .bad {
        color: var(--loss, #c62828);
      }
      .muted {
        color: var(--text-secondary);
        font-size: 0.78rem;
      }
      fieldset {
        border: 1px solid var(--border);
        border-radius: 6px;
        padding: 8px;
        min-width: 0;
      }
    `,
  ],
  template: `
    @if (canReview()) {
      <div class="col" data-testid="ri-qform">
        <label>
          Title ({{ title().trim().length }}/400)
          <input
            maxlength="400"
            [ngModel]="title()"
            (ngModelChange)="title.set($event)"
            data-testid="ri-qform-title"
          />
        </label>
        <label>
          Decision it serves
          <textarea
            rows="2"
            maxlength="4000"
            [ngModel]="decision()"
            (ngModelChange)="decision.set($event)"
            data-testid="ri-qform-decision"
          ></textarea>
        </label>
        <div class="row">
          <label>
            Decision owner (optional)
            <input
              maxlength="128"
              [ngModel]="owner()"
              (ngModelChange)="owner.set($event)"
              data-testid="ri-qform-owner"
            />
          </label>
          <label>
            Priority (−100…100)
            <input
              type="number"
              min="-100"
              max="100"
              step="1"
              [ngModel]="priority()"
              (ngModelChange)="priority.set($event)"
              data-testid="ri-qform-priority"
            />
          </label>
        </div>
        <label>
          Competing explanations (one per line)
          <textarea
            rows="2"
            [ngModel]="explanations()"
            (ngModelChange)="explanations.set($event)"
            data-testid="ri-qform-explanations"
          ></textarea>
        </label>
        <label>
          Stop rule (optional)
          <input
            maxlength="2000"
            [ngModel]="stopRule()"
            (ngModelChange)="stopRule.set($event)"
            data-testid="ri-qform-stop"
          />
        </label>
        <label>
          Identity keys (space-separated, optional)
          <input
            [ngModel]="keys()"
            (ngModelChange)="keys.set($event)"
            data-testid="ri-qform-keys"
          />
        </label>
        <fieldset>
          <legend>Decision rule (optional — declared before results)</legend>
          @for (c of criteria(); track $index; let i = $index) {
            <div class="row">
              <label>
                Label
                <input
                  [ngModel]="c.label"
                  (ngModelChange)="setCriterion(i, { label: $event })"
                  [attr.data-testid]="'ri-qform-c-label-' + i"
                />
              </label>
              <label>
                Operator
                <select
                  [ngModel]="c.op"
                  (ngModelChange)="setCriterion(i, { op: $event })"
                  [attr.data-testid]="'ri-qform-c-op-' + i"
                >
                  @for (o of ops; track o) {
                    <option [value]="o">{{ o }}</option>
                  }
                </select>
              </label>
              <label>
                Threshold
                <input
                  type="number"
                  step="any"
                  [ngModel]="c.threshold"
                  (ngModelChange)="setCriterion(i, { threshold: $event })"
                  [attr.data-testid]="'ri-qform-c-th-' + i"
                />
              </label>
              <button
                type="button"
                class="btn btn-sm"
                (click)="removeCriterion(i)"
                [attr.aria-label]="'Remove criterion ' + (i + 1)"
              >
                Remove
              </button>
            </div>
          }
          <div class="row">
            <button
              type="button"
              class="btn btn-sm"
              data-testid="ri-qform-add"
              (click)="addCriterion()"
            >
              Add a criterion
            </button>
            @if (criteria().length) {
              <label>
                Combine
                <select
                  [ngModel]="combine()"
                  (ngModelChange)="combine.set($event)"
                  data-testid="ri-qform-combine"
                >
                  <option value="all">all</option>
                  <option value="any">any</option>
                </select>
              </label>
            }
          </div>
        </fieldset>
        @for (p of shownProblems(); track p) {
          <p class="problem">{{ p }}</p>
        }
        <div class="row">
          <button
            type="button"
            class="btn"
            [disabled]="problems().length > 0"
            data-testid="ri-qform-open"
            (click)="open.set(true)"
          >
            Record the question…
          </button>
        </div>
        @if (result(); as r) {
          <p
            [class]="r.ok ? 'ok' : 'bad'"
            [attr.role]="r.ok ? 'status' : 'alert'"
            data-testid="ri-qform-result"
          >
            {{ r.text }}
            @if (r.id) {
              <a [routerLink]="['/research-studio/intelligence/questions', r.id]"
                >Open question #{{ r.id }}</a
              >
            }
          </p>
        }
      </div>
    } @else {
      <p class="muted">Recording a question needs <code>intel.review</code>.</p>
    }

    <app-confirm-dialog
      [open]="open()"
      title="Record this research question"
      [message]="confirmText()"
      confirmLabel="Record question"
      [loading]="busy()"
      (confirm)="send()"
      (cancelled)="open.set(false)"
    />
  `,
})
export class RiQuestionFormComponent {
  private readonly api = inject(RiMemoryApiService);
  private readonly auth = inject(AuthService);

  readonly created = output<number>();
  readonly ops = DECISION_RULE_OPS;
  readonly canReview = computed(() => this.auth.hasPermission(Permission.IntelReview));

  readonly title = signal('');
  readonly decision = signal('');
  readonly owner = signal('');
  readonly priority = signal<number | null>(0);
  readonly explanations = signal('');
  readonly stopRule = signal('');
  readonly keys = signal('');
  readonly criteria = signal<CriterionDraft[]>([]);
  readonly combine = signal<'all' | 'any'>('all');

  readonly open = signal(false);
  readonly busy = signal(false);
  readonly result = signal<{ ok: boolean; text: string; id?: number } | null>(null);

  readonly request = computed<CreateQuestionRequest>(() => {
    const c = this.criteria();
    return {
      title: this.title().trim(),
      decision: this.decision().trim(),
      decisionOwner: this.owner().trim() || null,
      competingExplanations: lines(this.explanations()),
      stopRule: this.stopRule().trim() || null,
      decisionRule: c.length
        ? {
            criteria: c.map((x) => ({
              label: x.label.trim(),
              op: x.op,
              threshold:
                x.threshold === null || (x.threshold as unknown) === '' ? NaN : Number(x.threshold),
            })),
            combine: this.combine(),
          }
        : null,
      priority: Number(this.priority() ?? 0),
      identityKeys: tokens(this.keys()),
    };
  });
  readonly problems = computed(() => questionProblems(this.request()));
  /** "Give a title" / "Say which decision" wait until the person has started typing. */
  readonly shownProblems = computed(() =>
    this.title() || this.decision() || this.criteria().length ? this.problems() : [],
  );
  readonly confirmText = computed(() => {
    const r = this.request();
    return `“${r.title}” — ${r.decisionRule ? `with a decision rule of ${r.decisionRule.criteria.length} criterion/criteria (${r.decisionRule.combine}), declared before results` : 'without a decision rule (its findings stay exploratory)'}. The loop may investigate it; nothing waits for you.`;
  });

  addCriterion(): void {
    this.criteria.set([...this.criteria(), { label: '', op: '>=', threshold: null }]);
  }

  removeCriterion(i: number): void {
    this.criteria.set(this.criteria().filter((_, j) => j !== i));
  }

  setCriterion(i: number, patch: Partial<CriterionDraft>): void {
    this.criteria.set(this.criteria().map((c, j) => (j === i ? { ...c, ...patch } : c)));
  }

  send(): void {
    if (this.problems().length) return;
    this.busy.set(true);
    this.api.createQuestion(this.request()).subscribe({
      next: (r) => {
        this.busy.set(false);
        this.open.set(false);
        if (r.responseCode === AuthResponseCode.ApprovalPending) {
          this.result.set({
            ok: true,
            text: r.message ?? 'Sent for a second approver; nothing recorded yet.',
          });
          return;
        }
        if (!r.status) {
          this.result.set({ ok: false, text: r.message ?? 'The question was refused.' });
          return;
        }
        this.result.set({
          ok: true,
          text: r.message ?? 'Question recorded.',
          id: r.data ?? undefined,
        });
        this.title.set('');
        this.decision.set('');
        this.explanations.set('');
        this.stopRule.set('');
        this.keys.set('');
        this.criteria.set([]);
        if (r.data != null) this.created.emit(r.data);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.open.set(false);
        this.result.set({ ok: false, text: writeFailure(e, 'The question was refused.').message });
      },
    });
  }
}
