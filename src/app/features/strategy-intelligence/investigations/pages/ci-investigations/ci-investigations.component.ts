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
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId, utc } from '@features/portfolio-intelligence/model/pi-logic';
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import {
  CAUSE_TONE,
  INVESTIGATION_AREA,
  STATE_TONE,
  VERDICT_TONE,
  causeText,
  stateText,
  words,
} from '../../model/investigation-logic';
import { InvestigationActivityService } from '../../services/investigation-activity.service';
import { InvestigationApiService } from '../../services/investigation-api.service';
import {
  CROSS_CAUSES,
  CROSS_STATES,
  type StrategyInvestigation,
} from '../../types/investigation.types';

/**
 * Cross-capability investigations (`GET investigations/list`, smx.read): newest first, filterable by strategy, cause, state
 * and "as of" an instant. The engine removes the investigations of strategies created by hidden research and those asked
 * from a hidden investigation from the list AND the total — the console never infers them.
 */
@Component({
  selector: 'app-ci-investigations',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Investigations</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="apply()" aria-label="Filter investigations">
      <label>
        Strategy id
        <input
          class="input"
          name="sid"
          inputmode="numeric"
          [(ngModel)]="strategy"
          data-testid="ci-l-strategy"
        />
      </label>
      <label>
        Cause
        <select class="input" name="cause" [(ngModel)]="cause" data-testid="ci-l-cause">
          <option value="">Any</option>
          @for (c of causes; track c) {
            <option [value]="c">{{ causeText(c) }}</option>
          }
        </select>
      </label>
      <label>
        State
        <select class="input" name="state" [(ngModel)]="state" data-testid="ci-l-state">
          <option value="">Any</option>
          @for (s of states; track s) {
            <option [value]="s">{{ words(s) }}</option>
          }
        </select>
      </label>
      <label>
        As of (UTC)
        <input
          class="input"
          type="datetime-local"
          name="asof"
          [(ngModel)]="asOf"
          data-testid="ci-l-asof"
        />
      </label>
      <button type="submit" class="btn btn-sm" data-testid="ci-l-apply">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state
      [state]="state$()"
      (retry)="load()"
      emptyText="No investigation visible to you."
    />
    @if (rows().length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Investigations">
        <table class="tbl" data-testid="ci-l-table">
          <caption class="sr-only">
            Cross-capability investigations, newest first · times in UTC
          </caption>
          <thead>
            <tr>
              <th scope="col">Investigation</th>
              <th scope="col">Cause</th>
              <th scope="col">State</th>
              <th scope="col">Evidence</th>
              <th scope="col">Next budget</th>
              <th scope="col">Critic</th>
              <th scope="col">Known</th>
            </tr>
          </thead>
          <tbody>
            @for (x of rows(); track x.id) {
              <tr [attr.data-testid]="'ci-l-row-' + x.id">
                <td>
                  <a [routerLink]="[area, x.id]" [queryParams]="asOfParams()">#{{ x.id }}</a>
                  ·
                  <a
                    [routerLink]="['/strategy-intelligence/dossier/strategies', x.strategyId]"
                    [queryParams]="asOfParams()"
                    >strategy #{{ x.strategyId }}</a
                  >
                  @if (x.priorInvestigationId) {
                    <div class="small muted">
                      follows #{{ x.priorInvestigationId
                      }}{{ x.changedFromPrior ? ' — conclusion changed' : '' }}
                    </div>
                  }
                </td>
                <td>
                  <span class="pill" [class]="'pill tone-' + (causeTone[x.cause] ?? 'muted')">{{
                    causeText(x.cause)
                  }}</span>
                </td>
                <td>
                  <span class="pill" [class]="'pill tone-' + (stateTone[x.state] ?? 'muted')">{{
                    stateText(x.state)
                  }}</span>
                </td>
                <td [class.warn]="!x.evidenceComplete">
                  {{ x.evidenceComplete ? 'complete' : 'incomplete' }}
                </td>
                <td class="small">{{ x.nextBudgetKey ?? 'nothing deserves the budget now' }}</td>
                <td>
                  <span
                    class="pill"
                    [class]="'pill tone-' + (verdictTone[x.recommendationVerdict] ?? 'muted')"
                    >{{ words(x.recommendationVerdict) }}</span
                  >
                </td>
                <td class="small">{{ utc(x.knownAtUtc) }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
      <div class="pager">
        <button type="button" class="btn btn-sm" [disabled]="page() <= 1" (click)="go(page() - 1)">
          Previous
        </button>
        <span class="small"
          >Page {{ page() }} of {{ pages() }} · {{ total() }} investigation(s) visible to you</span
        >
        <button
          type="button"
          class="btn btn-sm"
          [disabled]="page() >= pages()"
          (click)="go(page() + 1)"
        >
          Next
        </button>
      </div>
    }
  `,
})
export class CiInvestigationsPageComponent implements OnInit {
  private readonly api = inject(InvestigationApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(InvestigationActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly area = INVESTIGATION_AREA;
  readonly causes = CROSS_CAUSES;
  readonly states = CROSS_STATES;
  readonly causeTone = CAUSE_TONE;
  readonly stateTone = STATE_TONE;
  readonly verdictTone = VERDICT_TONE;
  readonly causeText = causeText;
  readonly stateText = stateText;
  readonly words = words;
  readonly utc = utc;
  readonly size = 50;
  strategy = '';
  cause = '';
  state = '';
  asOf = '';
  readonly page = signal(1);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state$ = signal<PanelState<PagedData<StrategyInvestigation>>>(LOADING);
  readonly rows = computed(() => this.state$().data?.data ?? []);
  readonly total = computed(() => this.state$().data?.pager?.totalItemCount ?? this.rows().length);
  readonly pages = computed(() => Math.max(1, Math.ceil(this.total() / this.size)));
  /** The as-of the rows were read at: their links keep it (set when a load is sent). */
  readonly readAt = signal<string | null>(null);
  readonly asOfParams = computed(() => {
    const a = this.readAt();
    return a ? { asOf: a } : {};
  });

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    const sid = q?.get('strategyId');
    if (sid && positiveId(sid)) this.strategy = sid;
    const c = q?.get('cause');
    if (c && (CROSS_CAUSES as readonly string[]).includes(c)) this.cause = c;
    const at = asOfIso(q?.get('asOf'));
    if (at) this.asOf = at.slice(0, 16);
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('investigations')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  apply(): void {
    this.page.set(1);
    this.load();
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(quiet = false): void {
    const sid = this.strategy.trim();
    if (sid && positiveId(sid) === null) {
      this.problem.set('The strategy id is a positive whole number.');
      return;
    }
    if (this.asOf && !asOfIso(this.asOf)) {
      this.problem.set('"As of" is not a valid date and time.');
      return;
    }
    this.problem.set(null);
    if (!quiet) this.state$.set(LOADING);
    this.loading.set(true);
    const at = asOfIso(this.asOf);
    this.readAt.set(at);
    this.api
      .investigations({
        strategyId: sid ? positiveId(sid) : null,
        cause: this.cause || null,
        state: this.state || null,
        asOf: at,
        currentPage: this.page(),
        itemCountPerPage: this.size,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state$.set(
            envelopeState(r, 'The engine refused the investigations.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state$.set(failureState(e, 'Could not load the investigations.'));
        },
      });
  }
}
