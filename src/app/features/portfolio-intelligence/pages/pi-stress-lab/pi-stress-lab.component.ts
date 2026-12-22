import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '@features/research-studio/model/panel-state';

import {
  SCENARIOS,
  compactScenario,
  defaultScenarios,
  queuedScenarios,
  stressProblems,
  stressStatusTone,
  type ScenarioParam,
} from '../../model/pi-author';
import { positiveId, utc } from '../../model/pi-logic';
import { PiActivityService } from '../../services/pi-activity.service';
import { PiAuthorApiService, idempotencyKey } from '../../services/pi-author-api.service';
import type {
  PortfolioStressRunDto,
  PortfolioStressScenarioKind,
  StressScenario,
} from '../../types/pi-author.types';
import { STRESS_SCENARIO_KINDS } from '../../types/pi-author.types';

interface ScenarioRow {
  kind: PortfolioStressScenarioKind;
  on: boolean;
  values: Record<string, string | boolean>;
}

/**
 * The stress laboratory (FR-P16): start a run on a completed comparison — all seven scenarios, each with the engine's
 * defaults unless a parameter is set — and list the organisation's runs (by comparison or account). The engine
 * replays every scenario × alternative from the comparison's SAME frozen start; a run that cannot (the start digest no
 * longer reproduces, freshness refuses, the comparison is not complete) is REFUSED with the engine's reason, shown
 * verbatim. Starting needs `portfolio.manage`, is confirmed (it charges the exposure ledger) and is idempotent by key.
 */
@Component({
  selector: 'app-pi-stress-lab',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    PanelStateComponent,
    RefreshButtonComponent,
    ConfirmDialogComponent,
  ],
  styleUrls: ['../../../research-studio/styles/rs-ops.scss', '../../styles/pi.scss'],
  styles: [
    `
      .scen {
        border: 1px solid var(--border);
        border-radius: 8px;
        padding: 6px 10px;
        margin: 6px 0;
      }
      .scen legend {
        font-weight: 600;
        padding: 0 4px;
      }
      .params {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 12px;
        margin-top: 4px;
      }
      .params label {
        display: flex;
        flex-direction: column;
        font-size: 0.8rem;
        min-width: 0;
      }
      .params .input {
        width: 11rem;
        max-width: 100%;
      }
    `,
  ],
  template: `
    <div class="panel__head">
      <h2>Stress laboratory</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">
      Every scenario replays every alternative of a saved comparison from its frozen start on the
      stored-prediction replay. Stress runs are research: nothing here changes the account.
    </p>

    @if (canManage) {
      <section class="panel" aria-labelledby="pi-stress-start-h" data-testid="pi-stress-start">
        <h3 id="pi-stress-start-h">Start a stress run</h3>
        <form (ngSubmit)="review()" aria-describedby="pi-stress-start-help">
          <p id="pi-stress-start-help" class="small muted">
            A completed (or deferred) comparison only. Unset parameters take the engine's defaults
            (shown as placeholders).
          </p>
          <label class="small">
            Comparison id
            <input
              class="input"
              name="cmp"
              inputmode="numeric"
              [(ngModel)]="comparisonText"
              (ngModelChange)="touch()"
              data-testid="pi-stress-comparison"
            />
          </label>
          @for (row of rows; track row.kind) {
            <fieldset class="scen" [attr.data-testid]="'pi-stress-scen-' + row.kind">
              <legend>
                <label>
                  <input
                    type="checkbox"
                    [name]="'on-' + row.kind"
                    [(ngModel)]="row.on"
                    (ngModelChange)="touch()"
                    [attr.data-testid]="'pi-stress-on-' + row.kind"
                  />
                  {{ meta(row.kind).label }}
                </label>
              </legend>
              <p class="small muted">{{ meta(row.kind).description }}</p>
              @if (row.on) {
                <div class="params">
                  @for (p of meta(row.kind).params; track p.key) {
                    @if (p.kind === 'bool') {
                      <label>
                        {{ p.label }}
                        <select
                          class="input"
                          [name]="row.kind + p.key"
                          [(ngModel)]="row.values[p.key]"
                          (ngModelChange)="touch()"
                        >
                          <option value="">{{ p.placeholder }}</option>
                          <option value="true">yes</option>
                          <option value="false">no</option>
                        </select>
                      </label>
                    } @else {
                      <label>
                        {{ p.label }}
                        <input
                          class="input"
                          [name]="row.kind + p.key"
                          [type]="p.kind === 'int' || p.kind === 'num' ? 'number' : 'text'"
                          [attr.step]="p.kind === 'int' ? 1 : 'any'"
                          [placeholder]="p.placeholder"
                          [(ngModel)]="row.values[p.key]"
                          (ngModelChange)="touch()"
                          [attr.data-testid]="'pi-stress-p-' + row.kind + '-' + p.key"
                        />
                      </label>
                    }
                  }
                </div>
              }
            </fieldset>
          }
          @for (p of problems(); track p) {
            <p class="small bad" role="alert">{{ p }}</p>
          }
          <div class="row">
            <button
              type="submit"
              class="btn btn-primary btn-sm"
              [disabled]="problems().length > 0"
              data-testid="pi-stress-review"
            >
              Start stress run ({{ selected().length }} scenario(s))
            </button>
            <button type="button" class="btn btn-sm" (click)="reset()">All seven, defaults</button>
          </div>
        </form>
        @if (startNotice(); as n) {
          <div
            class="notice"
            [class]="'notice notice--' + n.tone"
            role="status"
            data-testid="pi-stress-notice"
          >
            <span>{{ n.text }}</span>
            @if (n.runId) {
              <a
                [routerLink]="['/portfolio-intelligence/stress-runs', n.runId]"
                data-testid="pi-stress-notice-link"
                >Open stress run #{{ n.runId }}</a
              >
            }
          </div>
        }
      </section>
    }

    <section class="panel" aria-labelledby="pi-stress-list-h">
      <h3 id="pi-stress-list-h">Stress runs</h3>
      <form class="filters" (ngSubmit)="applyFilter()" aria-label="Filter stress runs">
        <label>
          Comparison id
          <input
            class="input"
            name="fc"
            inputmode="numeric"
            [(ngModel)]="filterComparison"
            data-testid="pi-stress-f-comparison"
          />
        </label>
        <label>
          Account id
          <input
            class="input"
            name="fa"
            inputmode="numeric"
            [(ngModel)]="filterAccount"
            data-testid="pi-stress-f-account"
          />
        </label>
        <button type="submit" class="btn btn-sm">Apply</button>
      </form>
      <app-rs-panel-state [state]="state()" (retry)="load()" emptyText="No stress run yet." />
      @if (runs().length) {
        <div class="tbl-wrap" tabindex="0" role="region" aria-label="Stress runs">
          <table class="tbl" data-testid="pi-stress-table">
            <caption class="sr-only">
              Stress runs, newest first
            </caption>
            <thead>
              <tr>
                <th scope="col">Run</th>
                <th scope="col">Status</th>
                <th scope="col">Comparison</th>
                <th scope="col">Scenarios · simulation</th>
                <th scope="col">Instruments</th>
                <th scope="col">Trials charged · ledger keys</th>
                <th scope="col">Queued (UTC)</th>
                <th scope="col">Reason</th>
              </tr>
            </thead>
            <tbody>
              @for (r of runs(); track r.id) {
                <tr [attr.data-testid]="'pi-stress-row-' + r.id">
                  <td>
                    <a [routerLink]="['/portfolio-intelligence/stress-runs', r.id]">#{{ r.id }}</a>
                  </td>
                  <td>
                    <span class="pill" [class]="'pill tone-' + tone(r.status)">{{ r.status }}</span>
                  </td>
                  <td>
                    <a [routerLink]="['/portfolio-intelligence/comparisons', r.comparisonId]"
                      >#{{ r.comparisonId }}</a
                    >
                    @if (r.policyId) {
                      <span class="small">
                        ·
                        <a [routerLink]="['/portfolio-intelligence/policies', r.policyId]"
                          >policy #{{ r.policyId }} v{{ r.policyVersion }}</a
                        ></span
                      >
                    }
                  </td>
                  <td>
                    {{ scenarioCount(r) }}
                    <div
                      class="small"
                      [attr.data-testid]="'pi-stress-sim-' + r.id"
                      [attr.title]="r.simulationReason ?? null"
                    >
                      {{ r.simulationMode ?? 'mode not recorded'
                      }}{{ r.simulationReason ? ' — fallback: ' + r.simulationReason : '' }}
                    </div>
                  </td>
                  <td class="small" [attr.data-testid]="'pi-stress-instruments-' + r.id">
                    @if (r.instruments; as ins) {
                      {{ instrumentsText(r) || 'none' }}
                    } @else {
                      <span class="muted">not recorded for this run</span>
                    }
                  </td>
                  <td class="small">
                    {{ r.trialCount }}
                    @if (r.exposureKeys; as keys) {
                      @for (k of keys; track k) {
                        <div>
                          <code>{{ k }}</code>
                        </div>
                      } @empty {
                        <div class="muted">nothing charged</div>
                      }
                    }
                  </td>
                  <td>{{ utc(r.queuedAtUtc) }}</td>
                  <td class="small">{{ r.failureReason ?? '—' }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      }
    </section>

    <app-confirm-dialog
      [open]="confirming()"
      title="Start this stress run?"
      [message]="confirmText()"
      confirmLabel="Start stress run"
      [loading]="busy()"
      (confirm)="start()"
      (cancelled)="confirming.set(false)"
    />
  `,
})
export class PiStressLabPageComponent implements OnInit {
  private readonly api = inject(PiAuthorApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(PiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.PortfolioManage);
  readonly utc = utc;
  readonly tone = stressStatusTone;

  rows: ScenarioRow[] = this.freshRows();
  comparisonText = '';
  filterComparison = '';
  filterAccount = '';
  private readonly version = signal(0);

  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<PortfolioStressRunDto>>>(LOADING);
  readonly runs = computed(() => this.state().data?.data ?? []);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly startNotice = signal<{
    tone: 'ok' | 'warn' | 'bad';
    text: string;
    runId?: number;
  } | null>(null);
  private key: string | null = null;

  readonly selected = computed(() => {
    this.version();
    return this.rows.filter((r) => r.on).map((r) => this.toScenario(r));
  });
  readonly problems = computed(() => {
    this.version();
    const p: string[] = [];
    if (positiveId(this.comparisonText.trim()) === null)
      p.push('Name the comparison (a positive whole number).');
    for (const r of this.rows.filter((x) => x.on))
      for (const prm of SCENARIOS[r.kind].params) {
        const v = r.values[prm.key];
        if (
          (prm.kind === 'int' || prm.kind === 'num') &&
          v !== '' &&
          v !== undefined &&
          !Number.isFinite(Number(v))
        )
          p.push(`${SCENARIOS[r.kind].label}: ${prm.label} is a number.`);
        if (prm.kind === 'datetime' && v && Number.isNaN(Date.parse(String(v))))
          p.push(
            `${SCENARIOS[r.kind].label}: ${prm.label} is a UTC date-time like 2026-03-04T00:00:00Z.`,
          );
      }
    return [...p, ...stressProblems(this.selected())];
  });
  readonly confirmText = computed(
    () =>
      `Comparison #${this.comparisonText.trim()}: ${this.selected().length} scenario(s) × every alternative, replayed from the comparison's frozen start. ` +
      'The run is charged to the research exposure ledger (trials = scenarios × alternatives besides Keep). Nothing changes on the account.',
  );

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    const cmp = positiveId(q?.get('comparisonId'));
    const acct = positiveId(q?.get('accountId'));
    if (cmp) {
      this.comparisonText = String(cmp);
      this.filterComparison = String(cmp);
    }
    if (acct) this.filterAccount = String(acct);
    this.touch();
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('stress').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  meta(kind: PortfolioStressScenarioKind) {
    return SCENARIOS[kind];
  }

  touch(): void {
    this.version.update((v) => v + 1);
    this.key = null;
  }

  reset(): void {
    this.rows = this.freshRows();
    this.touch();
  }

  private freshRows(): ScenarioRow[] {
    const defaults = defaultScenarios();
    return STRESS_SCENARIO_KINDS.map((kind) => {
      const d = defaults.find((x) => x.kind === kind) ?? { kind };
      const values: Record<string, string | boolean> = {};
      for (const p of SCENARIOS[kind].params) {
        const v = (d as unknown as Record<string, unknown>)[p.key];
        values[p.key] = v === undefined || v === null ? '' : String(v);
      }
      return { kind, on: true, values };
    });
  }

  private toScenario(r: ScenarioRow): StressScenario {
    const s: Record<string, unknown> = { kind: r.kind };
    for (const p of SCENARIOS[r.kind].params as ScenarioParam[]) {
      const v = r.values[p.key];
      if (v === '' || v === undefined || v === null) continue;
      if (p.kind === 'int' || p.kind === 'num') s[p.key] = Number(v);
      else if (p.kind === 'bool') s[p.key] = v === true || v === 'true';
      else s[p.key] = String(v).trim();
    }
    return compactScenario(s as unknown as StressScenario);
  }

  instrumentsText(r: PortfolioStressRunDto): string {
    return (r.instruments ?? []).map((i) => `${i.symbol} ${i.timeframe}`).join(', ');
  }

  scenarioCount(r: PortfolioStressRunDto): number {
    return queuedScenarios(r).length;
  }

  review(): void {
    if (this.problems().length) return;
    this.startNotice.set(null);
    this.confirming.set(true);
  }

  start(): void {
    const id = positiveId(this.comparisonText.trim());
    if (id === null || this.problems().length) return;
    this.busy.set(true);
    // The same key until the run is accepted or refused: a retried request is the SAME run.
    this.key ??= idempotencyKey(`console:stress:c${id}`);
    this.api
      .queueStress({ comparisonId: id, scenarios: this.selected(), idempotencyKey: this.key })
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          this.confirming.set(false);
          if (r?.status && typeof r.data === 'number') {
            this.key = null;
            this.startNotice.set({
              tone: 'ok',
              text: r.message || 'Stress run queued.',
              runId: r.data,
            });
            this.load(true);
          } else if (r?.responseCode === '-202-approval') {
            this.startNotice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
          } else {
            this.key = null;
            // The engine's refusal, verbatim (e.g. "The comparison is Running: a stress run starts from a completed …").
            this.startNotice.set({
              tone: 'bad',
              text: r?.message || 'The engine refused the stress run.',
            });
          }
        },
        error: (e) => {
          this.busy.set(false);
          this.confirming.set(false);
          this.startNotice.set({
            tone: 'bad',
            text: writeFailure(e, 'The engine refused the stress run.').message,
          });
        },
      });
  }

  applyFilter(): void {
    this.load();
  }

  load(quiet = false): void {
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api
      .stressRuns({
        comparisonId: positiveId(this.filterComparison.trim()),
        accountId: positiveId(this.filterAccount.trim()),
        itemCountPerPage: 50,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the stress runs.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the stress runs.'));
        },
      });
  }
}
