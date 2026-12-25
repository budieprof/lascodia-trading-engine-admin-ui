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
import { RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import { ConfirmDialogComponent } from '@shared/components/confirm-dialog/confirm-dialog.component';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  shortSha,
  signed,
  utcStamp,
  type RkKpi,
} from '@shared/components/research-kit';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';

import { RiPagerComponent, RiRefComponent } from '../../components/ri-kit';
import { RiScorecardComponent } from '../../components/ri-scorecard/ri-scorecard.component';
import { INTEL } from '../../model/ri-links';
import { typedMatches } from '../../model/ri-logic';
import {
  REGISTER_WORD,
  pct,
  registerBody,
  registerProblems,
  words,
  type RegisterDraft,
} from '../../model/ri-method';
import { riState } from '../../model/ri-states';
import { RiActivityService } from '../../services/ri-activity.service';
import { writeReasonProblem } from '../../model/ri-stopping';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import {
  COMPARISON_PHASES,
  type ComparisonProtocol,
  type DirectorPolicy,
  type PolicyComparisonSummary,
  type ScorecardDocument,
  type ScorecardSummary,
} from '../../types/ri-method.types';

const PUBLISHED_PAGE = 20;

/**
 * RI-11 method learning (FR-32, FR-33; roadmap L1–L4): leads with the answer — the active Director policy, the open
 * comparison's phase and the three forecasts' skill — then the scorecard computed now (forecast quality, by group), the
 * Director comparisons with their lifecycle times, the Director policy with every version (adoption, automatic reversion
 * and its signal, retry eligibility); the rail holds the predeclared protocol with its EXTERNAL exit status (it starts
 * with the first House run after release — never backdated) and the published daily scorecards. Everything `intel.read`;
 * registering a comparison from the committed template is an optional `intel.admin` override confirmed with the typed
 * word REGISTER and a reason (engine gaps/ri stores it on the comparison, its registered event and the history); `-11` while RI-11 is off or
 * another comparison is open stays in the dialog. Observer view: the loop never waits.
 */
@Component({
  selector: 'app-ri-method',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    ConfirmDialogComponent,
    RefreshButtonComponent,
    TypedConfirmComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RiPagerComponent,
    RiRefComponent,
    RiScorecardComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .filters {
        display: flex;
        flex-wrap: wrap;
        align-items: flex-end;
        gap: 6px 10px;
      }
      .filters label {
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 11px;
        color: var(--text-secondary);
        min-width: 0;
      }
      .filters .input {
        width: auto;
        max-width: 100%;
      }
      .cell-sub {
        display: block;
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .m0 {
        margin: 0;
      }
      .facts {
        display: grid;
        grid-template-columns: max-content minmax(0, 1fr);
        gap: 4px 10px;
        margin: 8px 0 0;
        font-size: 12.5px;
      }
      .facts dt {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
        padding-top: 2px;
      }
      .facts dd {
        margin: 0;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .pub {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .pub li {
        padding: 6px 0;
        border-top: 1px solid var(--rk-hairline);
        font-size: 12.5px;
      }
      .pub li:first-child {
        border-top: 0;
      }
      .needs {
        margin: 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
    `,
  ],
  template: `
    <rk-page-shell
      eyebrow="Research Intelligence · Method learning"
      title="Method learning"
      [kpis]="kpis()"
      kpiLabel="Forecast skill at a glance"
      [asOf]="readAt()"
      [source]="kpiSource()"
      [rail]="true"
      railLabel="Protocol and published scorecards"
      testId="ri-ml-page"
    >
      <ng-container rkStatus>
        @if (policy().data; as pol) {
          <rk-chip
            [tone]="pol.defaultIncumbent ? 'neutral' : 'info'"
            [label]="'Active policy: ' + pol.activePolicyKey"
            [hint]="
              pol.defaultIncumbent
                ? 'The engine’s own ranking — no challenger adopted'
                : 'An adopted challenger'
            "
          />
        }
        @if (openComparison(); as c) {
          <rk-chip
            [tone]="phaseState(c.phase).tone"
            [label]="'Comparison #' + c.id + ': ' + phaseState(c.phase).label"
          />
        } @else if (comparisons().data) {
          <rk-chip tone="neutral" label="No open comparison" />
        }
      </ng-container>
      <ng-container rkActions>
        <app-refresh-button [refreshing]="anyLoading()" (refresh)="load(true)" />
        <a class="btn btn-sm" [routerLink]="[intel, 'method', 'decisions']">Decision population</a>
      </ng-container>
      <p rkLede class="lede">
        Is the funding method learning? Every decision is recorded with three forecasts before the
        work runs and scored later against a base rate. The loop runs and compares on its own —
        nothing here waits for you.
      </p>

      <rk-section
        title="Scorecard (computed now)"
        hint="Forecast quality and the breakdown by group, over the window below (default: the engine's)."
        testId="ri-ml-scorecard"
      >
        <form rkToolbar class="filters" (ngSubmit)="loadScorecard()" aria-label="Scorecard window">
          <label>
            From (UTC)
            <input
              class="input"
              type="datetime-local"
              name="from"
              [(ngModel)]="from"
              data-testid="ri-ml-from"
            />
          </label>
          <label>
            To (UTC)
            <input
              class="input"
              type="datetime-local"
              name="to"
              [(ngModel)]="to"
              data-testid="ri-ml-to"
            />
          </label>
          <button type="submit" class="btn btn-sm">Compute</button>
          @if (windowProblem()) {
            <span class="small bad" role="alert">{{ windowProblem() }}</span>
          }
        </form>
        @if (scorecard().status === 'loading') {
          <rk-skeleton shape="kpis" [count]="3" label="Computing the scorecard…" />
        } @else {
          <rk-state [panel]="scorecard()" (retry)="loadScorecard()" />
        }
        @if (scorecard().data; as d) {
          <app-ri-scorecard [doc]="d" />
        }
      </rk-section>

      <rk-section
        title="Director comparisons"
        [count]="comparisons().data?.pager?.totalItemCount ?? null"
        countNoun="comparisons"
        hint="Incumbent policy against a challenger on the registered protocol."
        [flush]="!!comparisons().data?.data?.length"
        testId="ri-ml-comparisons"
      >
        <label rkToolbar class="small">
          Phase
          <select
            class="input"
            [(ngModel)]="phase"
            (ngModelChange)="loadComparisons()"
            data-testid="ri-ml-phase"
            aria-label="Comparison phase"
          >
            <option value="">Any</option>
            @for (p of phases; track p) {
              <option [value]="p">{{ phaseState(p).label }}</option>
            }
          </select>
        </label>
        @if (comparisons().status === 'loading') {
          <rk-skeleton shape="table" [count]="3" />
        } @else {
          <rk-state
            [panel]="comparisons()"
            (retry)="loadComparisons()"
            emptyText="No comparison registered yet. The worker registers the House comparison itself."
          />
        }
        @if (comparisons().data?.data?.length) {
          <div
            class="rk-table-wrap"
            tabindex="0"
            role="region"
            aria-label="Director comparisons table"
          >
            <table class="rk-table">
              <caption class="sr-only"> Director comparisons, newest first </caption>
              <thead>
                <tr>
                  <th scope="col">Comparison</th>
                  <th scope="col">Phase</th>
                  <th scope="col">Conclusion</th>
                  <th scope="col">Incumbent vs challenger</th>
                  <th scope="col">Registered (UTC)</th>
                  <th scope="col">Concluded (UTC)</th>
                </tr>
              </thead>
              <tbody>
                @for (c of comparisons().data!.data; track c.id) {
                  <tr [attr.data-testid]="'ri-ml-comparison-' + c.id">
                    <th scope="row">
                      <a [routerLink]="[intel, 'method', 'comparisons', c.id]"
                        >#{{ c.id }} {{ c.title || c.key }}</a
                      >
                      @if (c.retryOfComparisonId) {
                        <span class="cell-sub">retry of #{{ c.retryOfComparisonId }}</span>
                      }
                    </th>
                    <td><rk-chip [state]="phaseState(c.phase)" size="sm" /></td>
                    <td>
                      <rk-chip [state]="chip('comparisonConclusion', c.conclusion)" size="sm" />
                    </td>
                    <td>
                      <code>{{ c.incumbentPolicyKey }}</code> vs
                      <code>{{ c.challengerPolicyKey }}</code>
                    </td>
                    <td class="num">{{ stamp(c.registeredAtUtc) }}</td>
                    <td class="num">
                      @if (c.concludedAtUtc) {
                        {{ stamp(c.concludedAtUtc) }}
                      } @else {
                        <span class="muted">open</span>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </rk-section>

      <rk-section
        title="Director policy and its reversions"
        hint="Every version is kept; an adopted challenger reverts on its own when a signal fires."
        [flush]="!!policy().data?.versions?.length"
        testId="ri-ml-policy"
      >
        @if (policy().status === 'loading') {
          <rk-skeleton shape="table" [count]="3" />
        } @else {
          <rk-state [panel]="policy()" (retry)="loadPolicy()" />
        }
        @if (policy().data; as pol) {
          <p class="m0" style="padding: 10px 14px 6px">
            Active: <strong data-testid="ri-ml-active">{{ pol.activePolicyKey }}</strong>
            {{
              pol.defaultIncumbent
                ? '(the engine’s own ranking — no challenger adopted)'
                : '(an adopted challenger)'
            }}
          </p>
          @if (pol.versions.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Director policy versions table"
            >
              <table class="rk-table" data-testid="ri-ml-versions">
                <caption class="sr-only"> Every Director policy version, nothing deleted </caption>
                <thead>
                  <tr>
                    <th scope="col">Version</th>
                    <th scope="col">Status</th>
                    <th scope="col">Why</th>
                    <th scope="col">Reversion signal</th>
                    <th scope="col">Activated (UTC)</th>
                    <th scope="col">Ended (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (v of pol.versions; track v.id) {
                    <tr [attr.data-testid]="'ri-ml-version-' + v.id">
                      <th scope="row">
                        v{{ v.versionNumber }} <code>{{ v.policyKey }}</code>
                        <span class="cell-sub"
                          ><rk-chip
                            kind="fact"
                            key="digest"
                            [label]="sha(v.policyDigest)"
                            [mono]="true"
                            size="sm"
                        /></span>
                        @if (v.predecessorId) {
                          <span class="cell-sub">after version #{{ v.predecessorId }}</span>
                        }
                      </th>
                      <td><rk-chip [state]="chip('policyStatus', v.status)" size="sm" /></td>
                      <td>
                        {{ v.reason }}
                        @if (v.comparisonId) {
                          <span class="cell-sub"
                            >from <app-ri-ref kind="comparison" [id]="v.comparisonId"
                          /></span>
                        }
                      </td>
                      <td>
                        @if (v.revertSignal === 'None') {
                          <span class="muted">—</span>
                        } @else {
                          <rk-chip
                            [tone]="chip('deterioration', v.revertSignal).tone"
                            [label]="words(v.revertSignal)"
                            size="sm"
                          />
                        }
                        @if (v.retryEligibleAfterUtc) {
                          <span class="cell-sub"
                            >retry eligible after {{ stamp(v.retryEligibleAfterUtc) }}</span
                          >
                        }
                      </td>
                      <td class="num">{{ stamp(v.activatedAtUtc) }}</td>
                      <td class="num">{{ v.endedAtUtc ? stamp(v.endedAtUtc) : 'in force' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
      </rk-section>

      @if (canAdmin) {
        <rk-section
          title="Register a comparison"
          hint="Optional override: the worker registers the House comparison itself. Registers from the committed template now — never backdated; one open comparison at a time."
        >
          <form
            class="filters"
            (ngSubmit)="review()"
            data-testid="ri-ml-register-form"
            aria-label="Register a comparison"
          >
            <label>
              Key (optional)
              <input
                class="input"
                name="key"
                maxlength="64"
                [(ngModel)]="draft.key"
                data-testid="ri-ml-key"
              />
            </label>
            <label>
              Fresh evidence after (UTC, optional)
              <input
                class="input"
                type="datetime-local"
                name="fresh"
                [(ngModel)]="draft.freshEvidenceAfterUtc"
                data-testid="ri-ml-fresh"
              />
            </label>
            <button type="submit" class="btn btn-sm" data-testid="ri-ml-register">
              Register…
            </button>
          </form>
          @for (p of formProblems(); track p) {
            <p class="small bad" role="alert">{{ p }}</p>
          }
        </rk-section>
      } @else {
        <p class="needs" data-testid="ri-ml-register-needs">
          Registering a comparison is an optional override that needs <code>intel.admin</code>; the
          worker registers the House comparison on its own.
        </p>
      }
      @if (notice(); as n) {
        <p
          class="notice"
          [class]="'notice notice--' + n.tone"
          role="status"
          data-testid="ri-ml-notice"
        >
          <span>{{ n.text }}</span>
          @if (n.id) {
            <app-ri-ref kind="comparison" [id]="n.id" />
          }
        </p>
      }

      <ng-container rkRail>
        <rk-section title="Comparison protocol" testId="ri-ml-protocol">
          @if (protocol().status === 'loading') {
            <rk-skeleton shape="facts" [count]="4" />
          } @else {
            <rk-state [panel]="protocol()" (retry)="loadProtocol()" [compact]="true" />
          }
          @if (protocol().data; as p) {
            <p class="notice notice--info" role="note" data-testid="ri-ml-exit">
              <span>{{ p.exitStatus }}</span>
            </p>
            <dl class="facts">
              <dt>Protocol</dt>
              <dd>
                <code>{{ p.key }}</code> <span class="muted">({{ p.schema }})</span>
              </dd>
              <dt>Digest</dt>
              <dd>
                <code data-testid="ri-ml-digest" [attr.title]="p.templateDigest">{{
                  sha(p.templateDigest)
                }}</code>
              </dd>
              <dt>Sample</dt>
              <dd>
                {{ p.familiesPerArm }} families per arm × {{ p.arms }} arms; replication
                {{ p.replicationFamiliesPerArm }} per arm
              </dd>
              <dt>Switches</dt>
              <dd class="chips" data-testid="ri-ml-switches">
                <rk-chip
                  [tone]="p.enabled ? 'ok' : 'neutral'"
                  [label]="'method learning ' + onOff(p.enabled)"
                  size="sm"
                />
                <rk-chip
                  [tone]="p.shadowChallenger ? 'ok' : 'neutral'"
                  [label]="'shadow challenger ' + onOff(p.shadowChallenger)"
                  size="sm"
                />
                <rk-chip
                  [tone]="p.prospectiveAssignment ? 'ok' : 'neutral'"
                  [label]="'prospective assignment ' + onOff(p.prospectiveAssignment)"
                  size="sm"
                />
                <rk-chip
                  [tone]="p.automaticReversion ? 'ok' : 'neutral'"
                  [label]="'automatic reversion ' + onOff(p.automaticReversion)"
                  size="sm"
                />
              </dd>
            </dl>
            @for (v of p.validationProblems; track v) {
              <p class="small bad" role="alert">{{ v }}</p>
            }
          }
        </rk-section>

        <rk-section
          title="Published daily scorecards"
          [count]="published().data?.pager?.totalItemCount ?? null"
          countNoun="published"
          testId="ri-ml-published"
        >
          @if (published().status === 'loading') {
            <rk-skeleton shape="table" [count]="3" />
          } @else {
            <rk-state
              [panel]="published()"
              (retry)="loadPublished()"
              [compact]="true"
              emptyText="No scorecard published yet. The worker publishes one a day."
            />
          }
          @if (published().data?.data?.length) {
            <ul class="pub">
              @for (s of published().data!.data; track s.id) {
                <li>
                  <a [routerLink]="[intel, 'method', 'scorecards', s.id]">{{ s.period }}</a>
                  <span class="cell-sub"
                    >{{ s.decisions }} decisions · coverage {{ pct(s.coverage) }} ({{
                      s.scored
                    }}
                    scored, {{ s.missing }} missing, {{ s.pending }} pending)</span
                  >
                  <span class="cell-sub"
                    >{{ stamp(s.fromUtc) }} → {{ stamp(s.toUtc) }} ·
                    <code [attr.title]="s.contentDigest">{{ sha(s.contentDigest) }}</code></span
                  >
                </li>
              }
            </ul>
            <app-ri-pager
              [page]="publishedPage()"
              [size]="publishedSize"
              [shown]="published().data!.data.length"
              [total]="published().data!.pager.totalItemCount"
              label="Published scorecard pages"
              (go)="loadPublished(false, $event)"
            />
          }
        </rk-section>
      </ng-container>
    </rk-page-shell>

    <app-confirm-dialog
      [open]="confirming()"
      title="Register a Director comparison?"
      message="The comparison is registered from the committed template with its digest; its shadow phase starts on the next cycle. Your reason is recorded on the comparison and in the history."
      confirmLabel="Register"
      [confirmDisabled]="!canRegister()"
      [loading]="busy()"
      (confirm)="register()"
      (cancelled)="closeConfirm()"
    >
      <div data-testid="ri-ml-confirm">
        <p class="small">
          Key <code>{{ draft.key.trim() || '(the engine names it)' }}</code>
          @if (draft.freshEvidenceAfterUtc) {
            · fresh evidence after {{ draft.freshEvidenceAfterUtc }} UTC
          }
        </p>
        <p class="small muted">
          What changes: a new comparison opens (one at a time). What does not: the active policy —
          only a concluded comparison can adopt a challenger. Cannot be undone.
        </p>
        <label class="field">
          Reason (recorded with who registered it)
          <textarea
            class="input"
            rows="2"
            maxlength="1000"
            [ngModel]="reason()"
            (ngModelChange)="reason.set($event)"
            name="reason"
            data-testid="ri-ml-reason"
          ></textarea>
        </label>
        @if (reason().trim() && reasonProblem()) {
          <p class="small bad" data-testid="ri-ml-reason-problem">{{ reasonProblem() }}</p>
        }
        <app-typed-confirm [word]="word" [(typed)]="typed" />
        @if (typedWrong()) {
          <p class="small bad">Type {{ word }} to confirm.</p>
        }
        @if (error()) {
          <p class="small bad" role="alert" data-testid="ri-ml-error">{{ error() }}</p>
        }
      </div>
    </app-confirm-dialog>
  `,
})
export class RiMethodPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly auth = inject(AuthService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly intel = INTEL;
  readonly canAdmin = this.auth.hasPermission(Permission.IntelAdmin);
  readonly phases = COMPARISON_PHASES;
  readonly words = words;
  readonly pct = pct;
  readonly chip = riState;
  readonly word = REGISTER_WORD;
  readonly publishedSize = PUBLISHED_PAGE;
  from = '';
  to = '';
  phase = '';
  draft: RegisterDraft = { key: '', freshEvidenceAfterUtc: '' };

  readonly loading = signal(false);
  readonly readAt = signal<string | null | undefined>(undefined);
  readonly windowProblem = signal<string | null>(null);
  readonly protocol = signal<PanelState<ComparisonProtocol>>(LOADING);
  readonly scorecard = signal<PanelState<ScorecardDocument>>(LOADING);
  readonly comparisons = signal<PanelState<PagedData<PolicyComparisonSummary>>>(LOADING);
  readonly policy = signal<PanelState<DirectorPolicy>>(LOADING);
  readonly published = signal<PanelState<PagedData<ScorecardSummary>>>(LOADING);
  readonly publishedPage = signal(1);
  readonly pending = signal(0);
  readonly formProblems = signal<string[]>([]);
  readonly confirming = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  readonly typed = signal('');
  /** The person's reason (engine gaps/ri: stored on the comparison, its registered event and the history). */
  readonly reason = signal('');
  readonly reasonProblem = computed(() => writeReasonProblem(this.reason()));
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string; id?: number } | null>(null);

  readonly anyLoading = computed(() => this.pending() > 0);
  readonly typedOk = computed(() => typedMatches(this.typed(), REGISTER_WORD));
  readonly typedWrong = computed(() => this.typed().trim() !== '' && !this.typedOk());

  /** The newest comparison that has not concluded (the engine lists newest first). */
  readonly openComparison = computed(
    () => (this.comparisons().data?.data ?? []).find((c) => c.phase !== 'Concluded') ?? null,
  );

  readonly kpis = computed<RkKpi[]>(() => {
    const d = this.scorecard().data;
    if (!d) return [];
    const by = (k: string) => d.forecasts.find((f) => f.kind === k);
    const skill = (k: string, label: string): RkKpi => {
      const f = by(k);
      const v = f?.skill ?? null;
      return {
        label,
        value: v === null ? null : signed(v, '', 3),
        caption: f
          ? `Brier ${fmt(f.brier)} vs base ${fmt(f.baseRateBrier)}`
          : 'not in the scorecard',
        tone: v === null ? undefined : v < 0 ? 'bad' : v > 0 ? 'ok' : 'warn',
      };
    };
    const dc = by('DecisionChange');
    return [
      { label: 'Decisions', value: d.overall?.decisions ?? null, caption: 'in the window' },
      skill('DecisionChange', 'Skill · decision change'),
      skill('Resolution', 'Skill · resolution'),
      skill('Durability', 'Skill · durability'),
      {
        label: 'Coverage',
        value: pct(dc?.coverage ?? null),
        caption: dc
          ? `${dc.scored} of ${dc.scored + dc.missing} decision-change forecasts scored`
          : 'not sent',
        tone: dc && dc.missing > 0 ? 'warn' : undefined,
      },
      {
        label: 'False stops',
        value: pct(d.overall?.falseStopRate ?? null),
        caption: d.overall
          ? `${d.overall.falseStops} of ${d.overall.stopsAsserted} stops`
          : 'not sent',
      },
      {
        label: 'Exploration',
        value: pct(d.overall?.explorationShare ?? null),
        caption: d.overall ? `${d.overall.explorationFunded} funded` : 'not sent',
      },
    ];
  });

  readonly kpiSource = computed(() => {
    const d = this.scorecard().data;
    return d
      ? `scorecard computed ${utcStamp(d.computedAtUtc)} · window ${utcStamp(d.fromUtc)} → ${utcStamp(d.toUtc)}`
      : 'engine scorecard';
  });

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('method').subscribe(() => this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  phaseState(p: string) {
    return riState('phase', p);
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  sha(v: string | null | undefined): string {
    return shortSha(v);
  }

  onOff(v: boolean): string {
    return v ? 'on' : 'off';
  }

  canRegister(): boolean {
    return (
      this.typedOk() &&
      !this.busy() &&
      registerProblems(this.draft).length === 0 &&
      !this.reasonProblem()
    );
  }

  private track<T>(set: (s: PanelState<T>) => void, s: PanelState<T>): void {
    set(s);
    this.pending.update((n) => Math.max(0, n - 1));
    this.readAt.set(new Date().toISOString());
  }

  load(quiet = false): void {
    this.loadProtocol(quiet);
    this.loadScorecard(quiet);
    this.loadComparisons(quiet);
    this.loadPolicy(quiet);
    this.loadPublished(quiet, this.publishedPage());
  }

  loadProtocol(quiet = false): void {
    if (!quiet || !this.protocol().data) this.protocol.set(LOADING);
    this.pending.update((n) => n + 1);
    this.api.protocol().subscribe({
      next: (r) =>
        this.track(
          (s) => this.protocol.set(s),
          envelopeState(r, 'The engine refused the protocol.'),
        ),
      error: (e) =>
        this.track(
          (s) => this.protocol.set(s),
          failureState<ComparisonProtocol>(e, 'Could not load the protocol.'),
        ),
    });
  }

  loadScorecard(quiet = false): void {
    const iso = (s: string) => (s.trim() ? new Date(`${s.trim()}Z`).toISOString() : null);
    let f: string | null = null;
    let t: string | null = null;
    try {
      f = iso(this.from);
      t = iso(this.to);
    } catch {
      this.windowProblem.set('Give the window as dates and times.');
      return;
    }
    if (f && t && t <= f) {
      this.windowProblem.set('The end must be after the start.');
      return;
    }
    this.windowProblem.set(null);
    if (!quiet || !this.scorecard().data) this.scorecard.set(LOADING);
    this.loading.set(true);
    this.pending.update((n) => n + 1);
    this.api.scorecard(f, t).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.track(
          (s) => this.scorecard.set(s),
          envelopeState(r, 'The engine refused the scorecard.', () => false),
        );
      },
      error: (e) => {
        this.loading.set(false);
        this.track(
          (s) => this.scorecard.set(s),
          failureState<ScorecardDocument>(e, 'Could not compute the scorecard.'),
        );
      },
    });
  }

  loadComparisons(quiet = false): void {
    if (!quiet || !this.comparisons().data) this.comparisons.set(LOADING);
    this.pending.update((n) => n + 1);
    this.api.comparisons(this.phase || null).subscribe({
      next: (r) =>
        this.track(
          (s) => this.comparisons.set(s),
          envelopeState(r, 'The engine refused the comparisons.', (d) => !d?.data?.length),
        ),
      error: (e) =>
        this.track(
          (s) => this.comparisons.set(s),
          failureState<PagedData<PolicyComparisonSummary>>(e, 'Could not load the comparisons.'),
        ),
    });
  }

  loadPolicy(quiet = false): void {
    if (!quiet || !this.policy().data) this.policy.set(LOADING);
    this.pending.update((n) => n + 1);
    this.api.policy().subscribe({
      next: (r) =>
        this.track(
          (s) => this.policy.set(s),
          envelopeState(r, 'The engine refused the policy.', () => false),
        ),
      error: (e) =>
        this.track(
          (s) => this.policy.set(s),
          failureState<DirectorPolicy>(e, 'Could not load the policy.'),
        ),
    });
  }

  loadPublished(quiet = false, page = 1): void {
    this.publishedPage.set(page);
    if (!quiet || !this.published().data) this.published.set(LOADING);
    this.pending.update((n) => n + 1);
    this.api.scorecards(page, PUBLISHED_PAGE).subscribe({
      next: (r) =>
        this.track(
          (s) => this.published.set(s),
          envelopeState(r, 'The engine refused the scorecards.', (d) => !d?.data?.length),
        ),
      error: (e) =>
        this.track(
          (s) => this.published.set(s),
          failureState<PagedData<ScorecardSummary>>(e, 'Could not load the scorecards.'),
        ),
    });
  }

  review(): void {
    const p = registerProblems(this.draft);
    this.formProblems.set(p);
    if (p.length) return;
    this.typed.set('');
    this.reason.set('');
    this.error.set(null);
    this.confirming.set(true);
  }

  closeConfirm(): void {
    if (this.busy()) return;
    this.confirming.set(false);
    this.typed.set('');
  }

  register(): void {
    if (!this.canRegister()) return;
    this.busy.set(true);
    this.error.set(null);
    this.api.registerComparison(registerBody(this.draft, this.reason())).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r?.status) {
          this.confirming.set(false);
          this.typed.set('');
          this.reason.set('');
          this.draft = { key: '', freshEvidenceAfterUtc: '' };
          const id = typeof r.data === 'number' ? r.data : undefined;
          this.notice.set({
            tone: 'ok',
            text: r.message || `Comparison #${r.data} registered.`,
            id,
          });
          this.loadComparisons(true);
        } else if (r?.responseCode === '-202-approval') {
          this.confirming.set(false);
          this.notice.set({ tone: 'warn', text: r.message || 'Sent for approval.' });
        } else {
          this.error.set(r?.message || 'The engine refused the registration.');
        }
      },
      error: (e) => {
        this.busy.set(false);
        this.error.set(writeFailure(e, 'The engine refused the registration.').message);
      },
    });
  }
}

function fmt(v: number | null | undefined): string {
  return v === null || v === undefined ? '—' : v.toFixed(4);
}
