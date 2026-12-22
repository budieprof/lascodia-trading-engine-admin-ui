import { ChangeDetectionStrategy, Component, computed, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';

import {
  WATCH_SOURCES,
  WATCH_SOURCE_TEXT,
  blankRow,
  watchProblems,
  type WatchRow,
} from '../../model/ri-programme-watch';
import { OUTCOME_FAMILIES_V1, TRIGGER_KINDS } from '../../types/ri.types';

let nextId = 0;

/**
 * A programme's event watches (engine B1 `ResearchProgrammeWatch`), as editable rows: trigger kind, symbols, timeframe,
 * outcome family, study and strategy ids, evidence sources (New evidence), every N hours (Periodic) and a note. Every
 * field is labelled; rows are added and removed with buttons (no drag), so it is keyboard-only friendly. Problems are
 * shown in place; the host reads them through `watchProblems` before sending.
 */
@Component({
  selector: 'app-ri-watches-editor',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      fieldset {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 8px 10px;
        margin: 6px 0;
        min-width: 0;
      }
      legend {
        font-weight: 600;
        padding: 0 4px;
      }
    `,
  ],
  template: `
    <div [attr.data-testid]="testId()">
      <p class="small muted">
        Watches wake the programme when something it cares about changes (a data correction, a
        strategy failure, new evidence, a freshness change, a rights withdrawal) or on a schedule.
        None = it runs only when its mandate's work is scheduled.
      </p>
      @for (r of rows(); track $index; let i = $index) {
        <fieldset [attr.data-testid]="testId() + '-row-' + i">
          <legend>Watch {{ i + 1 }}</legend>
          <div class="grid2">
            <label class="col" [for]="uid + '-kind-' + i">
              Trigger
              <select
                [id]="uid + '-kind-' + i"
                [ngModel]="r.kind"
                (ngModelChange)="patch(i, { kind: $event })"
                [attr.data-testid]="testId() + '-kind-' + i"
              >
                @for (k of kinds; track k) {
                  <option [value]="k">{{ k }}</option>
                }
              </select>
            </label>
            @if (r.kind === 'Periodic') {
              <label class="col" [for]="uid + '-hours-' + i">
                Every (hours)
                <input
                  class="input"
                  type="number"
                  min="1"
                  max="8760"
                  step="1"
                  [id]="uid + '-hours-' + i"
                  [ngModel]="r.everyHours"
                  (ngModelChange)="patch(i, { everyHours: $event })"
                  [attr.data-testid]="testId() + '-hours-' + i"
                />
              </label>
            }
            <label class="col" [for]="uid + '-sym-' + i">
              Symbols (comma-separated; empty = all in scope)
              <input
                class="input"
                [id]="uid + '-sym-' + i"
                [ngModel]="r.symbols"
                (ngModelChange)="patch(i, { symbols: $event })"
                [attr.data-testid]="testId() + '-symbols-' + i"
              />
            </label>
            <label class="col" [for]="uid + '-tf-' + i">
              Timeframe (optional)
              <input
                class="input"
                [id]="uid + '-tf-' + i"
                [ngModel]="r.timeframe"
                (ngModelChange)="patch(i, { timeframe: $event })"
              />
            </label>
            <label class="col" [for]="uid + '-fam-' + i">
              Outcome family (optional)
              <select
                [id]="uid + '-fam-' + i"
                [ngModel]="r.family"
                (ngModelChange)="patch(i, { family: $event })"
              >
                <option value="">Any</option>
                @for (f of families; track f) {
                  <option [value]="f">{{ f }}</option>
                }
              </select>
            </label>
            <label class="col" [for]="uid + '-st-' + i">
              Study ids (optional)
              <input
                class="input"
                [id]="uid + '-st-' + i"
                [ngModel]="r.studyIds"
                (ngModelChange)="patch(i, { studyIds: $event })"
              />
            </label>
            <label class="col" [for]="uid + '-sg-' + i">
              Strategy ids (optional)
              <input
                class="input"
                [id]="uid + '-sg-' + i"
                [ngModel]="r.strategyIds"
                (ngModelChange)="patch(i, { strategyIds: $event })"
              />
            </label>
          </div>
          @if (r.kind === 'NewEvidence') {
            <fieldset>
              <legend class="small">Evidence sources</legend>
              @for (s of sources; track s) {
                <label class="row small">
                  <input
                    type="checkbox"
                    [checked]="r.sources.includes(s)"
                    (change)="toggleSource(i, s)"
                    [attr.data-testid]="testId() + '-source-' + i + '-' + s"
                  />
                  {{ sourceText[s] }}
                </label>
              }
            </fieldset>
          }
          <label class="col" [for]="uid + '-note-' + i">
            Note (optional)
            <input
              class="input"
              maxlength="500"
              [id]="uid + '-note-' + i"
              [ngModel]="r.note"
              (ngModelChange)="patch(i, { note: $event })"
            />
          </label>
          <button
            type="button"
            class="btn btn-sm"
            (click)="remove(i)"
            [attr.aria-label]="'Remove watch ' + (i + 1)"
            [attr.data-testid]="testId() + '-remove-' + i"
          >
            Remove watch {{ i + 1 }}
          </button>
        </fieldset>
      }
      <button
        type="button"
        class="btn btn-sm"
        (click)="add()"
        [attr.data-testid]="testId() + '-add'"
      >
        Add a watch
      </button>
      @if (problems().length) {
        <ul class="small tone-bad" role="alert" [attr.data-testid]="testId() + '-problems'">
          @for (p of problems(); track p) {
            <li>{{ p }}</li>
          }
        </ul>
      }
    </div>
  `,
})
export class RiWatchesEditorComponent {
  readonly rows = model<WatchRow[]>([]);
  readonly testId = input('ri-watches');
  readonly uid = `ri-watch-${++nextId}`;
  readonly kinds = TRIGGER_KINDS;
  readonly families = OUTCOME_FAMILIES_V1;
  readonly sources = WATCH_SOURCES;
  readonly sourceText = WATCH_SOURCE_TEXT;
  readonly problems = computed(() => watchProblems(this.rows()));

  patch(i: number, p: Partial<WatchRow>): void {
    this.rows.set(this.rows().map((r, j) => (j === i ? { ...r, ...p } : r)));
  }

  toggleSource(i: number, s: string): void {
    const r = this.rows()[i];
    this.patch(i, {
      sources: r.sources.includes(s) ? r.sources.filter((x) => x !== s) : [...r.sources, s],
    });
  }

  add(): void {
    this.rows.set([...this.rows(), blankRow()]);
  }

  remove(i: number): void {
    this.rows.set(this.rows().filter((_, j) => j !== i));
  }
}
