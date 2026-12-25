import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  num,
  shortSha,
  spaced,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkState,
} from '@shared/components/research-kit';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId } from '@features/portfolio-intelligence/model/pi-logic';

import { SdEligibilityComponent } from '../../components/sd-eligibility/sd-eligibility.component';
import {
  SdRailComponent,
  type SdHint,
  type SdRelated,
} from '../../components/sd-rail/sd-rail.component';
import { SdStateComponent } from '../../components/sd-state/sd-state.component';
import {
  DOSSIER_AREA,
  INVESTIGATIONS_AREA,
  PREMISE_EVIDENCE,
  configDiff,
  eligibilityOf,
  excerpt,
  machineJson,
  premiseText,
  rehabState,
  strategyLabel,
  stringsOf,
  withHidden,
} from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import type { StrategyRehabilitation } from '../../types/dossier.types';

interface Step {
  key: string;
  label: string;
  state: RkState;
}

/**
 * One rehabilitation (`GET rehabilitations/{id}`, smx.read): what new premise was proposed and what it changes, whether
 * it passed eligibility (every check), and what became of the NEW paused draft (never the retired strategy, which is
 * unchanged) — its progress through the gate stack, its lineage (inherited trials count against the deflated-Sharpe /
 * PBO gates) and what the candidate changes against what it inherits. The engine serves no as-of for a single record.
 */
@Component({
  selector: 'app-sd-rehabilitation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RefreshButtonComponent,
    SdEligibilityComponent,
    SdRailComponent,
    SdStateComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../../styles/sd.scss'],
  styles: [
    `
      .pad {
        padding: 10px 14px;
      }
      .pad-x {
        padding: 0 14px 10px;
      }
      .premise {
        margin: 0 0 8px;
        font-size: 13.5px;
        line-height: 1.5;
        overflow-wrap: anywhere;
      }
      .changes {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12.5px;
      }
      .changes .why {
        color: var(--text-secondary);
      }
      .steps {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-wrap: wrap;
        gap: 6px 4px;
        align-items: center;
        font-size: 12.5px;
      }
      .steps .sep {
        color: var(--text-tertiary);
      }
      .mono {
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
        overflow-wrap: anywhere;
      }
    `,
  ],
  template: `
    @if (state().data; as x) {
      <rk-page-shell
        [eyebrow]="eyebrow()"
        [title]="cut(x.premise, 160)"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [asOf]="readAt()"
        [source]="'rehabilitations/' + x.id + ' · known ' + stamp(x.knownAtUtc)"
        [rail]="true"
        railLabel="Related records and what this means"
        testId="sd-rh-summary"
      >
        <ng-container rkStatus>
          <span data-testid="sd-rh-state"><rk-chip [state]="rehab(x.state)" /></span>
          @if (x.stateReason) {
            <span class="muted">{{ x.stateReason }}</span>
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          <a class="btn btn-sm" [routerLink]="[area, 'retirements', x.retirementRecordId]"
            >Review #{{ x.retirementRecordId }}</a
          >
          @if (x.candidateStrategyId) {
            <a class="btn btn-sm" [routerLink]="[area, 'strategies', x.candidateStrategyId]"
              >Draft’s dossier</a
            >
          }
        </ng-container>

        <div rkNotice class="sd-stack">
          <p class="notice notice--info" role="note" data-testid="sd-rh-new-draft">
            <span>
              @if (x.candidateStrategyId) {
                A NEW paused draft —
                <a [routerLink]="['/strategies', x.candidateStrategyId]">{{ candidateOf(x) }}</a>
                — was created; the full gate stack decides. The retired strategy {{ retiredOf(x) }}
                was not changed and is never reactivated.
              } @else {
                No candidate was created. The retired strategy {{ retiredOf(x) }} was not changed
                and is never reactivated.
              }
            </span>
          </p>
          @if (stale(); as m) {
            <p class="notice notice--warn" role="status" data-testid="sd-stale">
              <span
                >Could not refresh: {{ m }} Showing the record read at {{ stamp(readAt()) }}.</span
              >
            </p>
          }
        </div>

        <rk-section
          title="Progress through the gate stack"
          hint="Where the new paused draft is; the engine moves it, never this page."
        >
          <ol class="steps" aria-label="Rehabilitation progress">
            @for (s of steps(); track s.key; let last = $last) {
              <li><rk-chip [state]="s.state" size="sm" /></li>
              @if (!last) {
                <li class="sep" aria-hidden="true">→</li>
              }
            }
          </ol>
        </rk-section>

        <rk-section
          title="The premise"
          hint="As the proposer stated it, and what it says it changes."
        >
          <p class="premise">{{ x.premise }}</p>
          <ul class="changes" data-testid="sd-rh-changes" aria-label="What the premise changes">
            @for (c of changes(); track c) {
              <li>
                <rk-chip kind="fact" [label]="premise(c)" size="sm" />
                <span class="why">{{ evidence[c] || '' }}</span>
              </li>
            } @empty {
              <li class="muted">No premise change named.</li>
            }
          </ul>
        </rk-section>

        <rk-section
          title="Eligibility"
          [count]="eligibilityText()"
          countNoun="checks passed"
          hint="Every check the engine decided the proposal on — a refusal records them too."
          [flush]="true"
        >
          <app-sd-eligibility [eligibility]="x.eligibility" />
        </rk-section>

        <rk-section
          title="What the candidate changes"
          [count]="diff().length"
          countNoun="fields"
          hint="Field by field: the candidate's value against what it inherits from the retired strategy."
          [flush]="true"
        >
          @if (diff().length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Candidate changes table"
            >
              <table class="rk-table">
                <caption class="sr-only">What the candidate changes and what it inherits</caption>
                <thead>
                  <tr>
                    <th scope="col">Field</th>
                    <th scope="col">Candidate</th>
                    <th scope="col">Inherited</th>
                  </tr>
                </thead>
                <tbody>
                  @for (d of diff(); track d.field) {
                    <tr>
                      <th scope="row">{{ d.field }}</th>
                      <td
                        ><span class="mono">{{ d.candidate }}</span></td
                      >
                      <td
                        ><span class="mono">{{ d.inherited }}</span></td
                      >
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="sd-empty pad">Nothing recorded: the candidate inherits everything.</p>
          }
          <details class="sd-machine pad-x">
            <summary>Machine-readable</summary>
            <pre>{{
              json({ candidateConfig: x.candidateConfig, inheritedHistory: x.inheritedHistory })
            }}</pre>
          </details>
        </rk-section>

        <app-sd-rail rkRail [related]="related()" [hints]="hints()" testId="sd-rh-related">
          <rk-chip kind="fact" key="rehabilitation" [label]="'#' + x.id" [mono]="true" />
          <rk-chip
            kind="fact"
            key="config"
            [label]="sha(x.candidateConfigurationHash)"
            [mono]="true"
            [hint]="x.candidateConfigurationHash"
          />
          <rk-chip
            kind="fact"
            key="proposed by"
            [label]="x.proposedBy + ' (' + kind(x.proposedByKind) + ')'"
          />
          <rk-chip kind="fact" key="updated" [label]="stamp(x.updatedAtUtc)" />
          <rk-chip kind="fact" key="known" [label]="stamp(x.knownAtUtc)" />
        </app-sd-rail>
      </rk-page-shell>
    } @else {
      <div class="panel__head">
        <h2>Rehabilitation #{{ id() }}</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <app-sd-state
        [state]="state()"
        skeleton="facts"
        [skeletonCount]="8"
        loadingLabel="Loading the rehabilitation…"
        emptyText="The engine returned nothing for this rehabilitation."
        (retry)="load()"
      />
    }
  `,
})
export class SdRehabilitationPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = DOSSIER_AREA;
  readonly rehab = rehabState;
  readonly premise = premiseText;
  readonly evidence = PREMISE_EVIDENCE;
  readonly cut = excerpt;
  readonly sha = shortSha;
  readonly json = machineJson;
  readonly id = signal('');
  readonly loading = signal(false);
  readonly readAt = signal<string | null>(null);
  readonly stale = signal<string | null>(null);
  readonly state = signal<PanelState<StrategyRehabilitation>>(IDLE);
  readonly changes = computed(() => stringsOf(this.state().data?.premiseChanges));
  readonly diff = computed(() =>
    configDiff(this.state().data?.candidateConfig, this.state().data?.inheritedHistory),
  );
  readonly eligibilityText = computed(() => {
    const c = eligibilityOf(this.state().data?.eligibility);
    return c.length ? `${c.filter((e) => e.passed).length} of ${c.length}` : null;
  });

  /** The engine's names (UX gaps 2026-12-23); "#id (not found)" only when the engine says so. */
  retiredOf(x: StrategyRehabilitation): string {
    return strategyLabel(
      x.retiredStrategyId,
      x.retiredStrategyName,
      x.retiredStrategySymbol,
      x.retiredStrategyNameState,
    );
  }
  candidateOf(x: StrategyRehabilitation): string {
    return strategyLabel(
      x.candidateStrategyId,
      x.candidateStrategyName,
      x.candidateStrategySymbol,
      x.candidateStrategyNameState,
    );
  }

  readonly eyebrow = computed(() => {
    const x = this.state().data;
    if (!x) return null;
    const ch = this.changes().map(premiseText).join(', ');
    return `Rehabilitation #${x.id}${ch ? ' · ' + ch : ''} · of ${this.retiredOf(x)}`;
  });

  readonly trail = computed<RkCrumb[]>(() => {
    const x = this.state().data;
    if (!x) return [];
    const out: RkCrumb[] = [
      {
        kind: 'Retired strategy',
        label: this.retiredOf(x),
        route: [DOSSIER_AREA, 'strategies', x.retiredStrategyId],
      },
      {
        kind: 'Review',
        label: `#${x.retirementRecordId}`,
        route: [DOSSIER_AREA, 'retirements', x.retirementRecordId],
      },
      { kind: 'Rehabilitation', label: `#${x.id}` },
    ];
    if (x.candidateStrategyId)
      out.push({
        kind: 'New draft',
        label: this.candidateOf(x),
        route: ['/strategies', x.candidateStrategyId],
      });
    return out;
  });

  readonly facts = computed<RkFact[]>(() => {
    const x = this.state().data;
    if (!x) return [];
    return [
      {
        label: 'Retirement review',
        value: `#${x.retirementRecordId}`,
        route: [DOSSIER_AREA, 'retirements', x.retirementRecordId],
      },
      {
        label: 'Retired strategy',
        value: this.retiredOf(x),
        route: [DOSSIER_AREA, 'strategies', x.retiredStrategyId],
        aside: 'unchanged',
      },
      {
        label: 'New paused draft',
        value: x.candidateStrategyId ? this.candidateOf(x) : null,
        route: x.candidateStrategyId ? ['/strategies', x.candidateStrategyId] : undefined,
        empty: 'none created',
      },
      {
        label: 'Candidate admission',
        value: x.candidateAdmissionRecordId ? `Record #${x.candidateAdmissionRecordId}` : null,
        route: x.candidateAdmissionRecordId
          ? [DOSSIER_AREA, 'admissions', x.candidateAdmissionRecordId]
          : undefined,
        empty: 'none',
      },
      {
        label: 'Lineage root',
        value:
          x.lineageRootStrategyId === x.retiredStrategyId
            ? this.retiredOf(x)
            : `#${x.lineageRootStrategyId}`,
        route: [DOSSIER_AREA, 'strategies', x.lineageRootStrategyId],
      },
      {
        label: 'Inherited trials',
        value:
          x.inheritedTrialCount === null || x.inheritedTrialCount === undefined
            ? null
            : num(x.inheritedTrialCount),
        unit: 'trials',
        empty: 'unknown',
        aside: 'count against the deflated-Sharpe / PBO gates',
      },
      {
        label: 'Evidence backtest',
        value: x.evidenceBacktestRunId ? `Run #${x.evidenceBacktestRunId}` : null,
        route: x.evidenceBacktestRunId ? ['/backtests', x.evidenceBacktestRunId] : undefined,
        empty: 'none yet',
      },
      {
        label: 'Proposed',
        value: utcStamp(x.createdAtUtc),
        aside: `by ${x.proposedBy} (${spaced(x.proposedByKind)}) · updated ${utcStamp(x.updatedAtUtc)}`,
      },
    ];
  });

  readonly steps = computed<Step[]>(() => {
    const x = this.state().data;
    if (!x) return [];
    const s = x.state;
    const done = { tone: 'ok' as const };
    const pending = { tone: 'neutral' as const };
    if (s === 'Refused')
      return [
        { key: 'p', label: 'Proposed', state: { ...done, label: 'Proposed' } },
        { key: 'r', label: 'Refused', state: rehabState('Refused') },
      ];
    const order = ['CandidateCreated', 'EvidenceQueued'];
    const at = order.indexOf(s);
    const terminal = ['Qualified', 'GatesFailed', 'Abandoned'].includes(s);
    return [
      { key: 'p', label: 'Proposed', state: { ...done, label: 'Proposed' } },
      ...order.map((o, i) => ({
        key: o,
        label: spaced(o),
        state:
          terminal || i < at
            ? { ...done, label: spaced(o) }
            : i === at
              ? { tone: 'info' as const, label: `${spaced(o)} (now)` }
              : { ...pending, label: spaced(o) },
      })),
      {
        key: 'outcome',
        label: 'Outcome',
        state: terminal
          ? rehabState(s)
          : { ...pending, label: 'Qualified or gates failed — not yet' },
      },
    ];
  });

  readonly related = computed<SdRelated[]>(() => {
    const x = this.state().data;
    if (!x) return [];
    const out: SdRelated[] = [
      {
        kind: 'Retirement review',
        label: `#${x.retirementRecordId}`,
        route: [DOSSIER_AREA, 'retirements', x.retirementRecordId],
      },
      {
        kind: 'Retired strategy',
        label: `${this.retiredOf(x)} dossier`,
        route: [DOSSIER_AREA, 'strategies', x.retiredStrategyId],
      },
    ];
    if (x.candidateStrategyId)
      out.push(
        {
          kind: 'New paused draft',
          label: this.candidateOf(x),
          route: ['/strategies', x.candidateStrategyId],
        },
        {
          kind: 'Draft dossier',
          label: x.candidateStrategyName ?? `#${x.candidateStrategyId}`,
          route: [DOSSIER_AREA, 'strategies', x.candidateStrategyId],
        },
        {
          kind: 'SX-6 investigations',
          label: 'Of the new draft',
          route: [INVESTIGATIONS_AREA],
          query: { strategyId: x.candidateStrategyId },
        },
      );
    if (x.candidateAdmissionRecordId)
      out.push({
        kind: 'Candidate admission',
        label: `#${x.candidateAdmissionRecordId}`,
        route: [DOSSIER_AREA, 'admissions', x.candidateAdmissionRecordId],
      });
    if (x.evidenceBacktestRunId)
      out.push({
        kind: 'Evidence backtest',
        label: `Run #${x.evidenceBacktestRunId}`,
        route: ['/backtests', x.evidenceBacktestRunId],
      });
    out.push(
      {
        kind: 'Lineage root',
        label:
          x.lineageRootStrategyId === x.retiredStrategyId
            ? this.retiredOf(x)
            : `#${x.lineageRootStrategyId}`,
        route: ['/strategies', x.lineageRootStrategyId],
      },
      {
        kind: 'Other rehabilitations',
        label: 'Answering the same review',
        route: [DOSSIER_AREA, 'rehabilitations'],
        query: { retirementId: x.retirementRecordId },
      },
    );
    return out;
  });

  readonly hints = computed<SdHint[]>(() => {
    const x = this.state().data;
    if (!x) return [];
    const c = eligibilityOf(x.eligibility);
    const failed = c.filter((e) => !e.passed);
    const out: SdHint[] = [];
    if (x.state === 'Refused')
      out.push({
        tone: 'info',
        text: `Refused on ${failed.map((e) => e.id).join(', ') || 'its checks'}: nothing was created.`,
      });
    else if (x.candidateStrategyId)
      out.push({
        tone: 'info',
        text: 'The new draft is Paused: it trades nothing until the gate stack qualifies it.',
      });
    if (x.inheritedTrialCount)
      out.push({
        tone: 'warn',
        text: `${num(x.inheritedTrialCount)} inherited trials raise the bar of the deflated-Sharpe / PBO gates.`,
      });
    return out.slice(0, 3);
  });

  ngOnInit(): void {
    this.id.set(this.route.snapshot.paramMap.get('id') ?? '');
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('rehabilitations')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  kind(k: string): string {
    return spaced(k);
  }

  load(quiet = false): void {
    const id = positiveId(this.id());
    if (id === null) {
      this.state.set({ status: 'notFound', data: null, message: 'No such rehabilitation id.' });
      return;
    }
    const keep = quiet && this.state().status === 'ready';
    this.loading.set(true);
    if (!keep) this.state.set(LOADING);
    this.api.rehabilitation(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = withHidden(
          envelopeState(r, 'The rehabilitation could not be read.'),
          'rehabilitation',
        );
        if (keep && next.status !== 'ready') {
          this.stale.set(next.message ?? 'no answer.');
          return;
        }
        this.stale.set(null);
        this.readAt.set(new Date().toISOString());
        this.state.set(next);
      },
      error: (e) => {
        this.loading.set(false);
        const next = withHidden(
          failureState<StrategyRehabilitation>(e, 'The rehabilitation could not be read.'),
          'rehabilitation',
        );
        if (keep) {
          this.stale.set(next.message ?? 'no answer.');
          return;
        }
        this.state.set(next);
      },
    });
  }
}
