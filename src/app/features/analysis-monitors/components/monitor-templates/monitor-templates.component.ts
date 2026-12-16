import { BackdropClickDirective } from '@shared/directives/click-boundary.directive';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { catchError, of } from 'rxjs';

import { AnalysisMonitorsService } from '@core/services/analysis-monitors.service';
import { NotificationService } from '@core/notifications/notification.service';
import { warnedSubjects } from '../../monitor-arm-warnings';
import { ModalA11yDirective } from '@shared/directives/modal-a11y.directive';
import type {
  MonitorInstantiationResult,
  MonitorTemplate,
  MonitorTemplateParameter,
} from '@features/analysis-monitors/analysis-monitors.types';

/**
 * The template library, and the fan-out that instantiates one across many subjects.
 *
 * <p>Templates are how a proven watch stops being re-derived — slightly differently —
 * in every conversation that needs it. Fan-out is what makes them usable rather than
 * merely tidy: "watch spread on the majors" is one operator intention and eight
 * monitors, and without a group they would be eight unrelated rows to pause one at
 * a time.</p>
 *
 * <p>Built-ins are read-only. They are re-seeded on startup, so an edit here would be
 * silently reverted; duplicating is the supported way to tune one, and the UI says so
 * rather than letting the operator discover it after a restart.</p>
 */
/** What the panel shows: a warned-subject retry arms its own group, so a merged result lists every group. */
type ShownInstantiation = MonitorInstantiationResult & { groupIds?: string[] };

@Component({
  selector: 'app-monitor-templates',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BackdropClickDirective, FormsModule, ModalA11yDirective],
  template: `
    <!-- appModalA11y: Escape closes it wherever focus is, focus moves in and Tab stays inside;
         closing is held while monitors are being armed. -->
    <div class="backdrop" (appBackdropClick)="close()">
      <div
        class="modal"
        role="dialog"
        aria-modal="true"
        aria-label="Monitor templates"
        appModalA11y
        (dismiss)="close()"
      >
        <header class="head">
          <strong>Monitor templates</strong>
          <span class="muted">· instantiate a proven watch across many subjects</span>
          <div class="spacer"></div>
          <button type="button" class="x" (click)="close()" aria-label="Close">×</button>
        </header>

        <div class="body">
          @if (loading()) {
            <p class="muted">Loading templates…</p>
          } @else if (templates().length === 0) {
            <p class="muted">No templates yet.</p>
          }

          <div class="list">
            @for (t of templates(); track t.id) {
              <button
                type="button"
                class="tpl"
                [class.selected]="selected()?.id === t.id"
                (click)="select(t)"
              >
                <div class="tpl-head">
                  <strong>{{ t.name }}</strong>
                  @if (t.isBuiltIn) {
                    <span class="chip">built-in</span>
                  }
                  <span class="chip subtle">{{ t.subjectKind }}</span>
                  @if (t.instantiationCount > 0) {
                    <span class="chip subtle">used {{ t.instantiationCount }}×</span>
                  }
                </div>
                <p class="desc">{{ t.description }}</p>
              </button>
            }
          </div>

          @if (selected(); as t) {
            <section class="detail">
              <h3>{{ t.name }}</h3>
              <p class="intent">{{ t.intentTemplate }}</p>

              @if (parameters().length > 0) {
                <div class="params">
                  @for (p of parameters(); track p.name) {
                    <label class="field">
                      <span>{{ p.label || p.name }}</span>
                      <input
                        type="text"
                        [ngModel]="paramValues()[p.name] ?? p.default ?? ''"
                        (ngModelChange)="setParam(p.name, $event)"
                        [placeholder]="p.example ?? ''"
                      />
                    </label>
                  }
                </div>
              }

              @if (needsSubjects()) {
                <label class="field wide">
                  <span>
                    {{ t.subjectKind === 'Symbol' ? 'Symbols' : t.subjectKind + ' ids' }}
                    — one monitor per entry
                  </span>
                  <input
                    type="text"
                    [(ngModel)]="subjectsText"
                    [placeholder]="
                      t.subjectKind === 'Symbol' ? 'EURUSD, GBPUSD, USDJPY' : '17, 22, 24'
                    "
                  />
                </label>
              } @else {
                <p class="muted">
                  This template watches the {{ t.subjectKind.toLowerCase() }} as a whole — one
                  monitor, no subjects to name.
                </p>
              }

              <div class="row">
                <label class="field">
                  <span>Expires in (hours)</span>
                  <input type="number" [(ngModel)]="expiresInHours" min="1" />
                </label>
                @if (t.subjectKind === 'Symbol') {
                  <label class="field">
                    <span>Timeframe</span>
                    <select [(ngModel)]="timeframe">
                      @for (tf of timeframes; track tf) {
                        <option [value]="tf">{{ tf }}</option>
                      }
                    </select>
                  </label>
                }
              </div>

              @if (result(); as r) {
                <div class="result" [class.partial]="r.failures.length > 0">
                  <p>
                    <strong>{{ r.created.length }}</strong> monitor(s) armed as
                    @if (r.groupIds && r.groupIds.length > 1) {
                      groups
                      @for (g of r.groupIds; track g; let last = $last) {
                        <code>{{ g }}</code
                        >{{ last ? '' : ', ' }}
                      }
                    } @else {
                      group <code>{{ r.monitorGroupId }}</code>
                    }
                    .
                  </p>
                  @for (f of r.failures; track f) {
                    <p class="err">{{ f }}</p>
                  }
                  @if (warned().length > 0) {
                    <p class="muted">
                      {{ warned().length }} subject(s) were refused over warnings you may accept ({{
                        warned().join(', ')
                      }}). Check them above before arming anyway.
                    </p>
                    <button
                      type="button"
                      class="btn btn-secondary"
                      data-testid="arm-warned-anyway"
                      (click)="armWarnedAnyway()"
                      [disabled]="working()"
                    >
                      Arm {{ warned().length }} anyway
                    </button>
                  }
                </div>
              }
            </section>
          }
        </div>

        <footer class="foot">
          <div class="spacer"></div>
          <button type="button" class="btn btn-secondary" (click)="close()">Close</button>
          <button
            type="button"
            class="btn btn-primary"
            (click)="instantiate()"
            [disabled]="!selected() || working()"
          >
            {{ working() ? 'Arming…' : 'Create monitors' }}
          </button>
        </footer>
      </div>
    </div>
  `,
  styles: [
    `
      /* Buttons: the global .btn / .btn-primary only add press feedback and a gradient, so on
         their own these rendered as bare text ("Close  Create monitors"). */
      .btn {
        font: inherit;
        font-size: 13px;
        font-weight: 500;
        padding: 7px 14px;
        border-radius: 6px;
        border: 1px solid var(--border);
        background-color: var(--bg-tertiary);
        color: var(--text-primary);
        cursor: pointer;
      }
      .btn-primary {
        background-color: var(--accent);
        border-color: var(--accent);
        color: #fff;
      }
      .btn:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .backdrop {
        position: fixed;
        inset: 0;
        background: rgb(0 0 0 / 45%);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 60;
        padding: 24px;
      }
      /* Theme tokens: --surface / --text are not defined app-wide, so these fell back to a white
         sheet with dark text in the dark theme. */
      .modal {
        background: var(--bg-secondary);
        color: var(--text-primary);
        border-radius: 10px;
        width: min(780px, 100%);
        max-height: 88vh;
        display: flex;
        flex-direction: column;
        box-shadow: 0 20px 60px rgb(0 0 0 / 30%);
      }
      .head,
      .foot {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 14px 18px;
        border-bottom: 1px solid var(--border);
      }
      .foot {
        border-bottom: none;
        border-top: 1px solid var(--border);
      }
      .spacer {
        flex: 1;
      }
      .x {
        background: none;
        border: none;
        font-size: 22px;
        line-height: 1;
        cursor: pointer;
        color: var(--text-secondary);
      }
      .body {
        overflow-y: auto;
        padding: 14px 18px;
      }
      .list {
        display: grid;
        gap: 8px;
      }
      .tpl {
        text-align: left;
        background: var(--bg-primary);
        border: 1px solid var(--border);
        border-radius: 7px;
        padding: 10px 12px;
        cursor: pointer;
        font: inherit;
        color: inherit;
      }
      .tpl.selected {
        border-color: var(--accent);
        background: color-mix(in srgb, var(--accent) 14%, transparent);
      }
      .tpl-head {
        display: flex;
        align-items: center;
        gap: 7px;
        flex-wrap: wrap;
      }
      .chip {
        font-size: 10.5px;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        padding: 2px 6px;
        border-radius: 3px;
        background: color-mix(in srgb, var(--accent) 14%, transparent);
        color: var(--accent);
        font-weight: 600;
      }
      .chip.subtle {
        background: var(--bg-tertiary);
        color: var(--text-secondary);
      }
      .desc {
        margin: 5px 0 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .detail {
        margin-top: 16px;
        padding-top: 14px;
        border-top: 1px solid var(--border);
      }
      .detail h3 {
        margin: 0 0 6px;
        font-size: 14px;
      }
      .intent {
        font-size: 13px;
        color: var(--text-secondary);
        margin: 0 0 12px;
      }
      .params,
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        margin-bottom: 12px;
      }
      .field {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12px;
        min-width: 150px;
      }
      .field.wide {
        width: 100%;
      }
      .field > span {
        color: var(--text-secondary);
      }
      input,
      select {
        font: inherit;
        padding: 6px 8px;
        border: 1px solid var(--border);
        border-radius: 5px;
        background: var(--bg-primary);
        color: inherit;
      }
      .result {
        margin-top: 12px;
        padding: 10px 12px;
        border-left: 3px solid var(--profit);
        background: var(--bg-primary);
        border-radius: 0 5px 5px 0;
        font-size: 12.5px;
      }
      .result.partial {
        border-left-color: var(--warning);
      }
      .result p {
        margin: 3px 0;
      }
      .err {
        color: var(--loss);
      }
      .muted {
        color: var(--text-secondary);
        font-size: 12.5px;
      }
      code {
        font-family: ui-monospace, Menlo, monospace;
        font-size: 11.5px;
      }
    `,
  ],
})
export class MonitorTemplatesComponent {
  private readonly monitors = inject(AnalysisMonitorsService);
  private readonly notify = inject(NotificationService);

  readonly closed = output<void>();
  readonly instantiated = output<MonitorInstantiationResult>();

  /** ×, Close, the backdrop or Escape — never while monitors are being armed (the result is shown here). */
  protected close(): void {
    if (!this.working()) this.closed.emit();
  }

  protected readonly timeframes = ['M1', 'M5', 'M15', 'H1', 'H4', 'D1'];

  protected readonly templates = signal<MonitorTemplate[]>([]);
  protected readonly loading = signal(true);
  protected readonly selected = signal<MonitorTemplate | null>(null);
  /** Typed values by parameter name; a parameter the operator has not touched has no entry. */
  protected readonly paramValues = signal<Partial<Record<string, string>>>({});
  protected readonly subjectsText = signal('');
  protected readonly timeframe = signal('H1');
  protected readonly expiresInHours = signal(24);
  protected readonly working = signal(false);
  protected readonly result = signal<ShownInstantiation | null>(null);

  constructor() {
    this.monitors
      .getTemplates()
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        this.loading.set(false);
        if (res?.status && res.data) this.templates.set(res.data);
      });
  }

  protected select(t: MonitorTemplate): void {
    this.selected.set(t);
    this.result.set(null);
    this.expiresInHours.set(t.defaultExpiryHours);

    // Pre-fill from the declared defaults so the common case is one click.
    const defaults: Record<string, string> = {};
    for (const p of this.parseParameters(t)) {
      if (p.default) defaults[p.name] = p.default;
    }
    this.paramValues.set(defaults);
  }

  protected readonly parameters = computed(() => {
    const t = this.selected();
    return t ? this.parseParameters(t) : [];
  });

  /**
   * Reads the template's declared parameters.
   *
   * Falls back to the placeholders actually found in the bodies when the JSON is
   * missing or malformed — an unfilled placeholder survives substitution verbatim
   * and would otherwise produce an unparseable spec with no clue which parameter
   * was to blame.
   */
  private parseParameters(t: MonitorTemplate): MonitorTemplateParameter[] {
    try {
      const parsed = JSON.parse(t.parametersJson || '[]');
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as MonitorTemplateParameter[];
    } catch {
      // fall through
    }

    return (t.placeholders ?? [])
      .filter((name) => name !== 'symbol' && name !== 'subject')
      .map((name) => ({ name, label: name, type: 'string' }));
  }

  protected setParam(name: string, value: string): void {
    this.paramValues.update((v) => ({ ...v, [name]: value }));
  }

  protected readonly needsSubjects = computed(() => {
    const kind = this.selected()?.subjectKind ?? 'Symbol';
    return !['Portfolio', 'Sweep', 'Fleet', 'Engine'].includes(kind);
  });

  /** Subjects the last fan-out refused over warnings the operator may accept. */
  protected readonly warned = computed(() => warnedSubjects(this.result()?.failures ?? []));

  protected instantiate(): void {
    const t = this.selected();
    if (!t) return;

    const subjectRefs = this.needsSubjects()
      ? this.subjectsText()
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [''];

    if (this.needsSubjects() && subjectRefs.length === 0) {
      this.notify.error('Name at least one subject to create this template for.');
      return;
    }
    // First attempt never accepts warnings: the engine refuses a subject whose trigger looks
    // wrong, the refusal is shown, and only the operator's "Arm anyway" resends with them accepted.
    this.run(t.id, subjectRefs, false, null);
  }

  /** Re-arm only the subjects refused over acceptable warnings, now accepting them. */
  protected armWarnedAnyway(): void {
    const t = this.selected();
    const prev = this.result();
    const warned = this.warned();
    if (!t || !prev || warned.length === 0) return;
    // A subject-less template's failure is labelled with its kind; its request subject is ''.
    const subjectRefs = this.needsSubjects() ? warned : [''];
    this.run(t.id, subjectRefs, true, prev);
  }

  private run(
    templateId: number,
    subjectRefs: string[],
    acceptWarnings: boolean,
    previous: ShownInstantiation | null,
  ): void {
    const t = this.selected();
    if (!t) return;
    this.working.set(true);
    this.monitors
      .instantiateTemplate(templateId, {
        subjectRefs,
        parameters: Object.fromEntries(
          Object.entries(this.paramValues()).filter(
            (e): e is [string, string] => e[1] !== undefined,
          ),
        ),
        timeframe: t.subjectKind === 'Symbol' ? this.timeframe() : null,
        expiresInHours: Number(this.expiresInHours()),
        acceptWarnings,
      })
      .pipe(catchError(() => of(null)))
      .subscribe((res) => {
        this.working.set(false);
        if (res?.data) {
          // A retry of the warned subjects keeps the first run's armed watches and its other
          // (non-overridable) failures on screen.
          // The engine arms a retry as a NEW group (it cannot join an existing one), so both
          // group ids are shown — never just the last (review 2026-11-17).
          const merged: ShownInstantiation = previous
            ? {
                monitorGroupId: res.data.monitorGroupId,
                groupIds: [
                  ...new Set([
                    ...(previous.groupIds ?? [previous.monitorGroupId]),
                    res.data.monitorGroupId,
                  ]),
                ],
                created: [...previous.created, ...res.data.created],
                failures: [
                  ...previous.failures.filter((f) => warnedSubjects([f]).length === 0),
                  ...res.data.failures,
                ],
              }
            : res.data;
          this.result.set(merged);
          this.instantiated.emit(res.data);
          if (res.data.created.length > 0) this.notify.success(res.message || 'Monitors armed.');
          else if (!acceptWarnings && warnedSubjects(res.data.failures).length > 0)
            this.notify.error('The engine has warnings about these watches — review them below.');
          else this.notify.error(res.message || 'No monitors could be armed.');
        } else {
          this.notify.error(res?.message ?? 'Could not instantiate this template.');
        }
      });
  }
}
