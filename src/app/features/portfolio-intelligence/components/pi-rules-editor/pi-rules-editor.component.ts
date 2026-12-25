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

import { ReasonDialogComponent } from '@features/research-studio/components/reason-dialog/reason-dialog.component';
import { writeFailure } from '@features/research-studio/model/panel-state';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';

import { isVersionConflict, typedBlocked, typedWordProblems } from '../../model/pi-logic';
import {
  DAILY_LOSS_REFERENCES,
  DAYS,
  RULES_CONFIRM_WORD,
  TRAILING_BASES,
  TRAILING_MODES,
  draftOf,
  knownZones,
  linesOf,
  rulesBody,
  rulesDiff,
  rulesProblems,
  type RulesDraft,
} from '../../model/pi-rules';
import { PiApiService } from '../../services/pi-api.service';
import type { AccountRuleSetView, AccountRulesDocument, DayOfWeekName } from '../../types/pi.types';

let zoneListSeq = 0;

export interface RulesNotice {
  tone: 'ok' | 'warn' | 'bad';
  text: string;
}

/**
 * Writes the account's next rule-set version (`PUT accounts/{id}/rules`, `portfolio.manage` — the host renders this only
 * for that key). Optional: the derived rules apply until a person changes them. Validated in place by the engine's own
 * rules (mirrored in `model/pi-rules.ts`), shown as a diff, confirmed with a reason (≤ 500, the engine's limit) AND the
 * typed word. A stale version (`-409`) reloads, a `-202-approval` is pending, never a failure; a `-11` refusal shows
 * the engine's words; a 400 lists its field errors.
 */
@Component({
  selector: 'app-pi-rules-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, ReasonDialogComponent, TypedConfirmComponent],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss'],
  template: `
    @if (!draft()) {
      <button type="button" class="btn btn-sm" (click)="start()" data-testid="pi-rules-edit">
        Write a new rule-set version (optional)…
      </button>
    } @else {
      @let d = draft()!;
      <form
        class="panel"
        (submit)="$event.preventDefault(); review()"
        data-testid="pi-rules-form"
        aria-labelledby="pi-rules-form-h"
      >
        <h3 id="pi-rules-form-h">New rule-set version</h3>
        <p class="small muted">
          An empty field is <strong>not declared</strong> (never "no limit"): a compliance claim on
          it stays incomplete.
        </p>
        <datalist [id]="zoneListId">
          @for (z of zones; track z) {
            <option [value]="z"></option>
          }
        </datalist>
        <div class="row">
          <label class="col">
            Clock zone
            <input
              class="input"
              name="clock"
              maxlength="64"
              autocomplete="off"
              [attr.list]="zoneListId"
              [ngModel]="d.clockZoneId"
              (ngModelChange)="set({ clockZoneId: $event })"
              data-testid="pi-rules-f-clock"
            />
          </label>
          <label class="col">
            Day resets at (HH:mm, 24 h)
            <input
              class="input"
              name="resetAt"
              inputmode="numeric"
              placeholder="17:00"
              [ngModel]="d.rules.dailyReset.localTime"
              (ngModelChange)="
                rule({ dailyReset: { localTime: $event, zoneId: d.rules.dailyReset.zoneId } })
              "
              data-testid="pi-rules-f-reset-time"
            />
          </label>
          <label class="col">
            Reset zone
            <input
              class="input"
              name="resetZone"
              maxlength="64"
              autocomplete="off"
              [attr.list]="zoneListId"
              [ngModel]="d.rules.dailyReset.zoneId"
              (ngModelChange)="
                rule({ dailyReset: { localTime: d.rules.dailyReset.localTime, zoneId: $event } })
              "
              data-testid="pi-rules-f-reset-zone"
            />
          </label>
        </div>
        <div class="row">
          <label class="col">
            Max daily loss %
            <input
              class="input"
              type="number"
              name="mdl"
              min="0"
              max="100"
              step="0.01"
              [ngModel]="d.rules.maxDailyLossPct"
              (ngModelChange)="rule({ maxDailyLossPct: num($event) })"
              data-testid="pi-rules-f-daily-pct"
            />
          </label>
          <label class="col">
            Max daily loss amount{{
              current().currency ? ' (' + current().currency + ')' : ' (account currency)'
            }}
            <input
              class="input"
              type="number"
              name="mdla"
              step="0.01"
              [ngModel]="d.rules.maxDailyLossAmount"
              (ngModelChange)="rule({ maxDailyLossAmount: num($event) })"
              data-testid="pi-rules-f-daily-amount"
            />
          </label>
          <label class="col">
            Daily loss reference
            <select
              class="input"
              name="ref"
              [ngModel]="d.rules.dailyLossReference ?? ''"
              (ngModelChange)="rule({ dailyLossReference: $event || null })"
            >
              <option value="">Not declared</option>
              @for (x of referenceOptions(); track x) {
                <option [value]="x">{{ x }}</option>
              }
            </select>
          </label>
          <label class="col">
            Max total loss %
            <input
              class="input"
              type="number"
              name="mtl"
              min="0"
              max="100"
              step="0.01"
              [ngModel]="d.rules.maxTotalLossPct"
              (ngModelChange)="rule({ maxTotalLossPct: num($event) })"
              data-testid="pi-rules-f-total-pct"
            />
          </label>
        </div>
        <fieldset class="row">
          <legend>Trailing loss</legend>
          <label class="check">
            <input
              type="checkbox"
              name="trail"
              [ngModel]="!!d.rules.trailingLoss"
              (ngModelChange)="toggleTrailing($event)"
              data-testid="pi-rules-f-trailing"
            />
            Declared
          </label>
          @if (d.rules.trailingLoss; as t) {
            <label class="col">
              %
              <input
                class="input"
                type="number"
                name="tpct"
                min="0"
                max="100"
                step="0.01"
                [ngModel]="t.pct"
                (ngModelChange)="
                  rule({ trailingLoss: { pct: num($event)!, basis: t.basis, mode: t.mode } })
                "
                data-testid="pi-rules-f-trailing-pct"
              />
            </label>
            <label class="col">
              Basis
              <select
                class="input"
                name="tbasis"
                [ngModel]="t.basis"
                (ngModelChange)="
                  rule({ trailingLoss: { pct: t.pct, basis: $event, mode: t.mode } })
                "
              >
                @for (b of bases; track b) {
                  <option [value]="b">{{ b }}</option>
                }
              </select>
            </label>
            <label class="col">
              Mode
              <select
                class="input"
                name="tmode"
                [ngModel]="t.mode"
                (ngModelChange)="
                  rule({ trailingLoss: { pct: t.pct, basis: t.basis, mode: $event } })
                "
              >
                @for (m of modes; track m) {
                  <option [value]="m">{{ m }}</option>
                }
              </select>
            </label>
          }
        </fieldset>
        <fieldset>
          <legend>Trading windows (local to the clock zone)</legend>
          @for (w of d.rules.tradingWindows; track $index; let i = $index) {
            <div class="row" [attr.data-testid]="'pi-rules-window-' + i">
              <label class="col">
                Day
                <select
                  class="input"
                  [name]="'wd' + i"
                  [ngModel]="w.day ?? ''"
                  (ngModelChange)="windowAt(i, { day: $event || null })"
                >
                  <option value="">Every day</option>
                  @for (day of days; track day) {
                    <option [value]="day">{{ day }}</option>
                  }
                </select>
              </label>
              <label class="col">
                From (HH:mm)
                <input
                  class="input"
                  [name]="'wf' + i"
                  [ngModel]="w.fromLocal"
                  (ngModelChange)="windowAt(i, { fromLocal: $event })"
                />
              </label>
              <label class="col">
                To (HH:mm)
                <input
                  class="input"
                  [name]="'wt' + i"
                  [ngModel]="w.toLocal"
                  (ngModelChange)="windowAt(i, { toLocal: $event })"
                />
              </label>
              <button
                type="button"
                class="btn btn-sm"
                (click)="removeWindow(i)"
                [attr.aria-label]="'Remove trading window ' + (i + 1)"
              >
                Remove
              </button>
            </div>
          }
          <button
            type="button"
            class="btn btn-sm"
            (click)="addWindow()"
            data-testid="pi-rules-add-window"
          >
            Add a window
          </button>
        </fieldset>
        <div class="row">
          <label class="col">
            Weekend holding
            <select
              class="input"
              name="weekend"
              [ngModel]="weekend(d)"
              (ngModelChange)="
                rule({
                  weekendHoldingAllowed: $event === 'yes' ? true : $event === 'no' ? false : null,
                })
              "
            >
              <option value="">Not declared</option>
              <option value="yes">Allowed</option>
              <option value="no">Not allowed</option>
            </select>
          </label>
          <label class="col" style="flex: 1 1 40%">
            Undeclared rules (one per line)
            <textarea
              class="input"
              name="undeclared"
              rows="2"
              [ngModel]="d.rules.undeclaredRules.join('\\n')"
              (ngModelChange)="rule({ undeclaredRules: lines($event) })"
            ></textarea>
          </label>
          <label class="col" style="flex: 1 1 40%">
            Notes (one per line)
            <textarea
              class="input"
              name="notes"
              rows="2"
              [ngModel]="d.rules.notes.join('\\n')"
              (ngModelChange)="rule({ notes: lines($event) })"
            ></textarea>
          </label>
        </div>
        @for (p of problems(); track p) {
          <p class="small bad" role="alert">{{ p }}</p>
        }
        @if (!problems().length && !changes().length) {
          <p class="small muted" role="status">Nothing changed yet.</p>
        }
        <div class="row">
          <button
            type="submit"
            class="btn btn-sm btn-primary"
            [disabled]="!!problems().length || !changes().length"
            data-testid="pi-rules-review"
          >
            Review…
          </button>
          <button type="button" class="btn btn-sm" (click)="cancel()">Cancel</button>
        </div>
      </form>
    }

    <app-rs-reason-dialog
      [open]="reviewing()"
      title="Write a new rule-set version?"
      message="Every compliance check, simulation and comparison from now on carries the new version. The previous version is kept."
      confirmLabel="Write version"
      [max]="500"
      [problems]="confirmProblems()"
      [blocked]="confirmBlocked()"
      [focusCancel]="true"
      [busy]="saving()"
      [error]="saveError()"
      (confirmed)="save($event)"
      (cancelled)="reviewing.set(false)"
    >
      <ul class="diff-list" data-testid="pi-rules-diff">
        @for (c of changes(); track c.path) {
          <li>
            <code>{{ c.path }}</code>: {{ c.before }} → {{ c.after }}
          </li>
        }
      </ul>
      <app-typed-confirm [word]="confirmWord" [(typed)]="typed" />
    </app-rs-reason-dialog>
  `,
})
export class PiRulesEditorComponent {
  private readonly api = inject(PiApiService);
  /** The zone picker's options (the browser's IANA list) and its datalist id. */
  readonly zones = knownZones();
  readonly zoneListId = `pi-rules-zones-${zoneListSeq++}`;

  readonly accountId = input.required<number>();
  readonly current = input.required<AccountRuleSetView>();
  /** A version was written, sent for approval or found stale: the host re-reads and shows the notice. */
  readonly done = output<RulesNotice>();

  readonly confirmWord = RULES_CONFIRM_WORD;
  readonly references = DAILY_LOSS_REFERENCES;
  readonly bases = TRAILING_BASES;
  readonly modes = TRAILING_MODES;
  readonly days = DAYS;

  readonly draft = signal<RulesDraft | null>(null);
  private base: AccountRuleSetView | null = null;
  readonly reviewing = signal(false);
  readonly saving = signal(false);
  readonly saveError = signal<string | null>(null);
  readonly typed = signal('');

  readonly problems = computed(() => rulesProblems(this.draft()));
  /** The engine stores the reference as given: a stored value outside the known names stays selectable as written. */
  readonly referenceOptions = computed(() => {
    const cur = this.draft()?.rules.dailyLossReference;
    return cur && !(this.references as readonly string[]).includes(cur)
      ? [...this.references, cur]
      : [...this.references];
  });
  readonly changes = computed(() => {
    const d = this.draft();
    return d && this.base ? rulesDiff(this.base, d) : [];
  });
  readonly confirmProblems = computed(() => [
    ...this.problems(),
    ...typedWordProblems(this.typed(), this.confirmWord),
  ]);
  readonly confirmBlocked = computed(() => typedBlocked(this.typed(), this.confirmWord));

  start(): void {
    this.base = this.current();
    this.draft.set(draftOf(this.base));
  }

  cancel(): void {
    this.draft.set(null);
    this.base = null;
  }

  set(p: Partial<RulesDraft>): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, ...p });
  }

  rule(p: Partial<AccountRulesDocument>): void {
    const d = this.draft();
    if (d) this.draft.set({ ...d, rules: { ...d.rules, ...p } });
  }

  toggleTrailing(on: boolean): void {
    this.rule({ trailingLoss: on ? { pct: 10, basis: 'Equity', mode: 'Trailing' } : null });
  }

  windowAt(
    i: number,
    p: { day?: DayOfWeekName | null; fromLocal?: string; toLocal?: string },
  ): void {
    const d = this.draft();
    if (!d) return;
    this.rule({
      tradingWindows: d.rules.tradingWindows.map((w, j) => (j === i ? { ...w, ...p } : w)),
    });
  }

  addWindow(): void {
    const d = this.draft();
    if (d)
      this.rule({
        tradingWindows: [
          ...d.rules.tradingWindows,
          { day: null, fromLocal: '00:00', toLocal: '23:59' },
        ],
      });
  }

  removeWindow(i: number): void {
    const d = this.draft();
    if (d) this.rule({ tradingWindows: d.rules.tradingWindows.filter((_, j) => j !== i) });
  }

  weekend(d: RulesDraft): string {
    return d.rules.weekendHoldingAllowed === null
      ? ''
      : d.rules.weekendHoldingAllowed
        ? 'yes'
        : 'no';
  }

  lines(v: string): string[] {
    return linesOf(v ?? '');
  }

  /** An empty number input is null (not declared); anything else is kept as typed so a garbled value is reported. */
  num(v: unknown): number | null {
    if (v === null || v === undefined || v === '') return null;
    return typeof v === 'number' ? v : Number(v);
  }

  review(): void {
    if (this.problems().length || !this.changes().length) return;
    this.typed.set('');
    this.saveError.set(null);
    this.reviewing.set(true);
  }

  save(reason: string): void {
    const d = this.draft();
    const base = this.base;
    if (!d || !base || this.confirmProblems().length || this.confirmBlocked()) return;
    this.saving.set(true);
    this.saveError.set(null);
    this.api.updateRules(this.accountId(), rulesBody(base, d, reason)).subscribe({
      next: (r) => {
        this.saving.set(false);
        if (r?.status) {
          this.finish({
            tone: 'ok',
            text: `Rule-set version ${r.data?.version ?? ''} is in force.`,
          });
        } else if (r?.responseCode === '-202-approval') {
          this.finish({
            tone: 'warn',
            text: r.message || 'Sent for approval: a second person must approve it.',
          });
        } else if (isVersionConflict(r?.responseCode)) {
          this.finish({
            tone: 'warn',
            text: `${r?.message ?? 'The rule set changed since you read it.'} The current version was reloaded — your edit was not written.`,
          });
        } else {
          this.saveError.set(r?.message || 'The engine refused the rule set.');
        }
      },
      error: (e) => {
        this.saving.set(false);
        this.saveError.set(writeFailure(e, 'The engine refused the rule set.').message);
      },
    });
  }

  private finish(n: RulesNotice): void {
    this.reviewing.set(false);
    this.draft.set(null);
    this.base = null;
    this.done.emit(n);
  }
}
