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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { AuthService } from '@core/auth/auth.service';
import { Permission } from '@core/auth/permissions.generated';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkTimelineComponent,
  num,
  ofTotal,
  shortSha,
  utcStamp,
  type RkCrumb,
  type RkKpi,
  type RkTimelineItem,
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
import { asOfIso } from '@features/strategy-intelligence/discovery/model/discovery-logic';

import { SdAdmissionViewComponent } from '../../components/sd-admission-view/sd-admission-view.component';
import { SdAsOfComponent } from '../../components/sd-asof/sd-asof.component';
import {
  SdRailComponent,
  type SdHint,
  type SdRelated,
} from '../../components/sd-rail/sd-rail.component';
import { MARKET_LINK_AREA, strategyMarketLinks } from '../../../market/model/market-links';
import { SdStateComponent } from '../../components/sd-state/sd-state.component';
import {
  DOSSIER_AREA,
  EXECUTION_AREA,
  INVESTIGATIONS_AREA,
  RI_STOP,
  TIMELINE_KIND_TEXT,
  admissionVersions,
  asOfParams,
  canProposeFrom,
  claimCounts,
  countText,
  discoveryLinks,
  eligibilityOf,
  envelopeOf,
  evidenceTradesOf,
  excerpt,
  idsOf,
  isAwaiting,
  mandatoryState,
  premiseText,
  readableTitle,
  rehabState,
  reopenOf,
  responseText,
  reviewState,
  situationState,
  strategyLabel,
  stringsOf,
  timelineRoute,
  triggerText,
  withHidden,
  words,
} from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import type {
  StrategyAdmission,
  StrategyDossier,
  StrategyRehabilitation,
  StrategyRetirement,
} from '../../types/dossier.types';

/**
 * One strategy's dossier (`GET dossier/{strategyId}?asOf`, smx.read), in the order of its life: the timeline first (every
 * entry linked to its record), the current admission version (older versions as a compact table), the retirement
 * reviews (compact; the full review — checks, claims, triggers — is its own page), the negative knowledge learned, and
 * the rehabilitations. "As of" an instant shows only what was known then; the instant lives in the URL and rides on every
 * link out. `-14` = hidden from you or does not exist (a hidden record is withheld whole).
 */
@Component({
  selector: 'app-sd-dossier',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkTimelineComponent,
    RefreshButtonComponent,
    SdAdmissionViewComponent,
    SdAsOfComponent,
    SdRailComponent,
    SdStateComponent,
  ],
  styleUrls: ['../../../../research-studio/styles/rs-ops.scss', '../../styles/sd.scss'],
  styles: [
    `
      .pad {
        padding: 10px 14px;
      }
      .picker {
        font-size: 12.5px;
      }
      .picker > summary {
        color: var(--accent);
        font-weight: 600;
      }
      .picker form {
        margin-top: 8px;
      }
      .older {
        margin-top: 14px;
      }
      .older > h4 {
        margin: 0 0 6px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .nk {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .nk li {
        margin: 0;
      }
      .nk .src {
        display: block;
        margin-top: 2px;
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .nk a {
        color: var(--accent);
        /* A link in the negative-knowledge text (WCAG 1.4.1): a quiet underline. */
        text-decoration: underline;
        text-decoration-color: color-mix(in srgb, currentColor 40%, transparent);
        text-underline-offset: 2px;
      }
      .acts {
        display: flex;
        flex-direction: column;
        gap: 4px;
        align-items: flex-start;
      }
      .acts a {
        color: var(--accent);
        text-decoration: none;
      }
    `,
  ],
  template: `
    @if (id() === null && state().status === 'idle') {
      <rk-page-shell
        eyebrow="Strategy dossier"
        title="Open a strategy’s dossier"
        lede="Why a strategy was admitted, what its retirement reviews found, what was learned and what would reopen it — optionally as known at an earlier instant."
      >
        <rk-section title="Which strategy">
          <form class="sd-toolbar" (ngSubmit)="open()" aria-label="Open a strategy's dossier">
            <label>
              Strategy id
              <input
                class="input narrow"
                name="sid"
                inputmode="numeric"
                [(ngModel)]="strategy"
                data-testid="sd-d-strategy"
              />
            </label>
            <label>
              As of (UTC, optional)
              <input
                class="input"
                type="datetime-local"
                name="asof"
                [(ngModel)]="asOfLocal"
                data-testid="sd-d-asof"
              />
            </label>
            <button type="submit" class="btn btn-sm btn-primary" data-testid="sd-d-open">
              Open
            </button>
            @if (problem()) {
              <span class="sd-problem" role="alert">{{ problem() }}</span>
            }
          </form>
          <p class="sd-note" data-testid="sd-d-hint">
            Give a strategy id to read its dossier. A strategy’s own page links here too.
          </p>
        </rk-section>
      </rk-page-shell>
    } @else if (state().data; as d) {
      <rk-page-shell
        [eyebrow]="'Strategy dossier · ' + d.symbol + ' ' + d.timeframe + ' · #' + d.strategyId"
        [title]="d.name || 'Strategy #' + d.strategyId"
        [lede]="lede()"
        [trail]="trail()"
        [kpis]="kpis()"
        kpiLabel="The dossier at a glance"
        [asOf]="d.asOf ?? readAt()"
        [source]="
          d.asOf
            ? 'dossier/' + d.strategyId + ' · only what was known then'
            : 'dossier/' + d.strategyId
        "
        [rail]="true"
        railLabel="Related records and what this means"
        testId="sd-d-summary"
      >
        <ng-container rkStatus>
          <rk-chip
            [tone]="d.lifecycleStage === 'Retired' ? 'neutral' : 'info'"
            [label]="d.lifecycleStage"
            hint="Lifecycle stage"
          />
          <rk-chip
            [tone]="d.status === 'Active' ? 'ok' : d.status === 'Paused' ? 'warn' : 'neutral'"
            [label]="d.status + (d.pauseReason ? ' — ' + d.pauseReason : '')"
            hint="Status (and why it is paused)"
          />
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
          <a class="btn btn-sm" [routerLink]="['/strategies', d.strategyId]">Open strategy</a>
          <a
            class="btn btn-sm"
            [routerLink]="[investigations, 'strategies', d.strategyId]"
            [queryParams]="asOfQuery()"
            data-testid="sd-d-stitched"
            >Stitched timeline</a
          >
          @if (d.retirements.length) {
            @if (canManage) {
              <a
                class="btn btn-sm btn-primary"
                [routerLink]="[investigations, 'ask']"
                [queryParams]="{ strategyId: d.strategyId }"
                data-testid="sd-d-ask"
                >Ask why it weakened…</a
              >
            } @else {
              <span class="sd-off" data-testid="sd-d-ask-off">
                <button type="button" class="btn btn-sm" disabled>Ask why it weakened…</button>
                <span class="why">needs <code>smx.manage</code></span>
              </span>
            }
          }
        </ng-container>

        <div rkNotice class="sd-stack">
          <app-sd-asof
            [value]="d.asOf ?? asOf()"
            [read]="readAt()"
            inputTestId="sd-d-asof"
            shownTestId="sd-d-asof-shown"
            nowTestId="sd-d-asof-now"
            (changed)="setAsOf($event)"
          />
          @if (stale(); as m) {
            <p class="notice notice--warn" role="status" data-testid="sd-stale">
              <span
                >Could not refresh: {{ m }} Showing the dossier read at {{ stamp(readAt()) }}.</span
              >
            </p>
          }
          @if (d.rehabilitationOf; as of) {
            <p class="notice notice--info" role="note" data-testid="sd-d-rehab-of">
              <span>
                <strong>A rehabilitation candidate.</strong> This strategy is the NEW paused draft
                of
                <a [routerLink]="[area, 'rehabilitations', of.id]">rehabilitation #{{ of.id }}</a>
                (<rk-chip [state]="rehab(of.state)" size="sm" />, eligibility {{ passed(of) }}) of
                retired
                <a
                  [routerLink]="[area, 'strategies', of.retiredStrategyId]"
                  [queryParams]="asOfQuery()"
                  >{{ retiredOf(of) }}</a>, answering
                <a
                  [routerLink]="[area, 'retirements', of.retirementRecordId]"
                  [queryParams]="asOfQuery()"
                  >review #{{ of.retirementRecordId }}</a
                >. Premise: {{ of.premise }}
              </span>
            </p>
          }
          <details class="picker">
            <summary>Open another strategy…</summary>
            <form
              class="sd-toolbar"
              (ngSubmit)="open()"
              aria-label="Open another strategy's dossier"
            >
              <label>
                Strategy id
                <input
                  class="input narrow"
                  name="sid"
                  inputmode="numeric"
                  [(ngModel)]="strategy"
                  data-testid="sd-d-strategy"
                />
              </label>
              <button type="submit" class="btn btn-sm" data-testid="sd-d-open">Open</button>
              @if (problem()) {
                <span class="sd-problem" role="alert">{{ problem() }}</span>
              }
            </form>
          </details>
        </div>

        <rk-section
          title="Life of the strategy"
          [count]="d.timeline.length"
          countNoun="entries"
          hint="The dossier's own records in the engine's order, each linked to its record."
        >
          <p class="sd-note" rkToolbar>
            Studio, memory, Designer, Critic, portfolio, risk, execution and market in one place:
            <a
              [routerLink]="[investigations, 'strategies', d.strategyId]"
              [queryParams]="asOfQuery()"
              data-testid="sd-d-timeline-stitched"
              >the stitched timeline</a
            >.
          </p>
          <div data-testid="sd-d-timeline">
            <rk-timeline [items]="timeline()" emptyText="Nothing recorded for this strategy yet." />
          </div>
        </rk-section>

        <rk-section
          title="Admission record"
          [count]="d.admissions.length"
          countNoun="versions"
          [hint]="
            d.admissions.length > 1
              ? 'The current version; earlier versions below.'
              : 'What the strategy was admitted on.'
          "
          testId="sd-d-admissions"
        >
          @if (versions()[0]; as latest) {
            <app-sd-admission-view [admission]="latest" />
            @if (older().length) {
              <div class="older">
                <h4>Earlier versions ({{ older().length }})</h4>
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Earlier admission versions table"
                >
                  <table class="rk-table">
                    <caption class="sr-only">
                      Earlier admission record versions, newest first · times in UTC
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Version</th>
                        <th scope="col">Known (UTC)</th>
                        <th scope="col">Source</th>
                        <th scope="col">Hypothesis</th>
                        <th scope="col">Envelope</th>
                        <th scope="col" class="num">Gaps</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (a of older(); track a.id) {
                        <tr [attr.data-testid]="'sd-admission-' + a.id">
                          <th scope="row">
                            <a
                              [routerLink]="[area, 'admissions', a.id]"
                              [attr.data-testid]="'sd-adm-link-' + a.id"
                              >v{{ a.version }}</a
                            >
                            @if (a.backfilled) {
                              <span data-testid="sd-adm-backfilled"
                                ><rk-chip tone="warn" label="Backfilled" size="sm"
                              /></span>
                            }
                          </th>
                          <td class="num">{{ stamp(a.knownAtUtc) }}</td>
                          <td>
                            {{ words(a.source) }} <span class="sd-sub">{{ a.stage }}</span>
                          </td>
                          <td [attr.data-testid]="'sd-adm-hypothesis-' + a.id">
                            @if (a.hypothesis) {
                              <span class="sd-clamp" [attr.title]="a.hypothesis"
                                >“{{ a.hypothesis }}”</span
                              >
                            } @else {
                              <span class="sd-empty">Not stated by an author</span>
                            }
                          </td>
                          <td>
                            {{ words(a.envelopeBasis) }}
                            <rk-chip
                              [tone]="usable(a) ? 'ok' : 'warn'"
                              [label]="usable(a) ? 'Usable' : 'Not usable'"
                              size="sm"
                            />
                            <span class="sd-sub" [attr.data-testid]="'sd-adm-evidence-' + a.id">{{
                              evidenceOf(a)
                            }}</span>
                          </td>
                          <td class="num">{{ gapsOf(a) }}</td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </div>
            }
          } @else {
            <p class="sd-empty">
              No admission record yet — the engine writes one when the strategy is admitted or
              backfilled.
            </p>
          }
        </rk-section>

        <rk-section
          title="Retirement reviews"
          [count]="d.retirements.length"
          countNoun="reviews"
          hint="The lifecycle's own protection (the mandatory response) acts first; SX-4 never pauses, resumes or retires. Open a review for its checks, claims and reopen triggers."
          [flush]="true"
          testId="sd-d-retirements"
        >
          @if (d.retirements.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Retirement reviews table"
            >
              <table class="rk-table">
                <caption class="sr-only">
                  Retirement reviews of this strategy · times in UTC
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Review</th>
                    <th scope="col">Trigger</th>
                    <th scope="col">Mandatory response</th>
                    <th scope="col">Diagnosis</th>
                    <th scope="col">Response the rules take</th>
                    <th scope="col" class="num">Claims failed / survived / untested</th>
                    <th scope="col">Reopen</th>
                    <th scope="col">Next</th>
                  </tr>
                </thead>
                <tbody>
                  @for (r of d.retirements; track r.id) {
                    <tr [attr.data-testid]="'sd-retirement-row-' + r.id">
                      <th scope="row">
                        <a
                          [routerLink]="[area, 'retirements', r.id]"
                          [queryParams]="asOfQuery()"
                          [attr.data-testid]="'sd-ret-link-' + r.id"
                          >#{{ r.id }}</a
                        >
                      </th>
                      <td>
                        {{ trig(r.trigger) }}
                        <span class="sd-sub">{{ stamp(r.triggeredAtUtc) }}</span>
                      </td>
                      <td><rk-chip [state]="mandatory(r.mandatoryResponse)" size="sm" /></td>
                      <td>
                        @if (awaiting(r)) {
                          <span [attr.data-testid]="'sd-ret-awaiting-' + r.id"
                            ><rk-chip [state]="reviewOf(r)" size="sm"
                          /></span>
                        } @else {
                          <span [attr.data-testid]="'sd-ret-situation-' + r.id"
                            ><rk-chip [state]="sit(r.situation)" size="sm"
                          /></span>
                        }
                      </td>
                      <td>{{ awaiting(r) ? '—' : response(r.response) }}</td>
                      <td class="num">{{ claims(r) }}</td>
                      <td>
                        @for (t of reopen(r); track $index) {
                          @if (t.stopRecordId) {
                            <a
                              class="sd-sub"
                              [routerLink]="[stop, t.stopRecordId]"
                              [attr.data-testid]="'sd-ret-stop-' + t.stopRecordId"
                              >RI-10 stop #{{ t.stopRecordId }}</a
                            >
                          }
                        }
                        <span class="sd-sub">{{ reopenCount(r) }}</span>
                      </td>
                      <td>
                        <div class="acts">
                          <a
                            [routerLink]="[area, 'rehabilitations']"
                            [queryParams]="{ retirementId: r.id }"
                            [attr.data-testid]="'sd-ret-rehabs-' + r.id"
                            >Rehabilitations answering it</a
                          >
                          @if (canManage && proposable(r)) {
                            <a
                              class="btn btn-sm btn-primary"
                              [routerLink]="[area, 'rehabilitations', 'propose']"
                              [queryParams]="{ retirementId: r.id }"
                              [attr.data-testid]="'sd-ret-propose-' + r.id"
                              >Propose a rehabilitation…</a
                            >
                          } @else {
                            <span class="sd-off" [attr.data-testid]="'sd-ret-propose-off-' + r.id">
                              <button type="button" class="btn btn-sm" disabled>Propose…</button>
                              <span class="why">{{ proposeWhyNot(r) }}</span>
                            </span>
                          }
                        </div>
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="sd-empty pad">
              No retirement review — the engine opens one when a lifecycle trigger fires.
            </p>
          }
        </rk-section>

        <rk-section
          title="Negative knowledge"
          [count]="negative().length"
          countNoun="lessons"
          hint="What the reviews learned does NOT hold — the dossier's purpose. Newest review first."
          [tone]="negative().length ? 'info' : null"
          testId="sd-d-negative"
        >
          @if (negative().length) {
            <ul class="nk">
              @for (r of negative(); track r.id) {
                <li class="notice notice--info" [attr.data-testid]="'sd-ret-negative-' + r.id">
                  <span>
                    {{ r.negativeKnowledge }}
                    <span class="src"
                      >from
                      <a [routerLink]="[area, 'retirements', r.id]" [queryParams]="asOfQuery()"
                        >review #{{ r.id }}</a
                      >
                      · {{ sitLabel(r.situation) }} · diagnosed {{ stamp(r.diagnosedAtUtc) }}</span
                    >
                  </span>
                </li>
              }
            </ul>
          } @else {
            <p class="sd-empty">
              Nothing learned yet — negative knowledge is written when a review is diagnosed.
            </p>
          }
        </rk-section>

        <rk-section
          title="Rehabilitations"
          [count]="d.rehabilitations.length"
          countNoun="rehabilitations"
          hint="Each is a NEW paused draft with this strategy as its lineage; the retired strategy is never reactivated."
          [flush]="true"
          testId="sd-d-rehabilitations"
        >
          <span class="sd-chips" rkToolbar>
            <a
              class="btn btn-sm"
              [routerLink]="[area, 'rehabilitations']"
              [queryParams]="{ retiredStrategyId: d.strategyId }"
              data-testid="sd-d-rehabs-of"
              >Rehabilitations of this strategy</a
            >
            <a
              class="btn btn-sm"
              [routerLink]="[area, 'rehabilitations']"
              [queryParams]="{ candidateStrategyId: d.strategyId }"
              data-testid="sd-d-rehabs-created"
              >{{
                d.rehabilitationOf
                  ? 'The rehabilitation that created it'
                  : 'Any rehabilitation that created it'
              }}</a
            >
          </span>
          @if (d.rehabilitations.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Rehabilitations table"
            >
              <table class="rk-table">
                <caption class="sr-only">
                  Rehabilitations of this strategy · times in UTC
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Rehabilitation</th>
                    <th scope="col">Answers review</th>
                    <th scope="col">State</th>
                    <th scope="col">Premise changes</th>
                    <th scope="col">New paused draft</th>
                    <th scope="col" class="num">Eligibility</th>
                    <th scope="col" class="num">Inherited trials</th>
                    <th scope="col">Created (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (x of d.rehabilitations; track x.id) {
                    <tr [attr.data-testid]="'sd-d-rehab-' + x.id">
                      <th scope="row">
                        <a
                          [routerLink]="[area, 'rehabilitations', x.id]"
                          [attr.data-testid]="'sd-d-rehab-link-' + x.id"
                          >#{{ x.id }}</a
                        >
                        <span class="sd-sub sd-clamp" [attr.title]="x.premise">{{
                          cut(x.premise, 90)
                        }}</span>
                      </th>
                      <td>
                        <a
                          [routerLink]="[area, 'retirements', x.retirementRecordId]"
                          [queryParams]="asOfQuery()"
                          >review #{{ x.retirementRecordId }}</a
                        >
                      </td>
                      <td>
                        <rk-chip [state]="rehab(x.state)" size="sm" />
                        @if (x.stateReason) {
                          <span class="sd-sub">{{ x.stateReason }}</span>
                        }
                      </td>
                      <td>
                        <span class="sd-chips">
                          @for (c of changes(x); track c) {
                            <rk-chip kind="fact" [label]="premise(c)" size="sm" />
                          } @empty {
                            <span class="sd-empty">none named</span>
                          }
                        </span>
                      </td>
                      <td>
                        @if (x.candidateStrategyId) {
                          <a [routerLink]="['/strategies', x.candidateStrategyId]"
                            >New paused draft: {{ candidateOf(x) }}</a
                          >
                          <a
                            class="sd-sub"
                            [routerLink]="[area, 'strategies', x.candidateStrategyId]"
                            [queryParams]="asOfQuery()"
                            >its dossier</a
                          >
                        } @else {
                          <span class="sd-empty">New paused draft: none created</span>
                        }
                      </td>
                      <td class="num">{{ passed(x) }}</td>
                      <td class="num">{{ trials(x) }}</td>
                      <td class="num">{{ stamp(x.createdAtUtc) }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <p class="sd-empty pad">No rehabilitation of this strategy.</p>
          }
        </rk-section>

        <app-sd-rail rkRail [related]="related()" [hints]="hints()" testId="sd-d-related">
          <rk-chip kind="fact" key="strategy" [label]="'#' + d.strategyId" [mono]="true" />
          @if (versions()[0]; as latest) {
            <rk-chip kind="fact" key="builder" [label]="latest.builderVersion" [mono]="true" />
            @if (latest.strategyConfigHash) {
              <rk-chip
                kind="fact"
                key="config"
                [label]="sha(latest.strategyConfigHash)"
                [mono]="true"
                [hint]="latest.strategyConfigHash"
              />
            }
          }
          @for (v of diagnosers(); track v) {
            <rk-chip kind="fact" key="diagnoser" [label]="v" [mono]="true" />
          }
          <rk-chip kind="fact" key="as of" [label]="d.asOf ? stamp(d.asOf) : 'now'" />
        </app-sd-rail>
      </rk-page-shell>
    } @else {
      <div class="panel__head">
        <h2>Strategy #{{ rawId }}</h2>
        @if (id()) {
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        }
      </div>
      <app-sd-state
        [state]="state()"
        skeleton="kpis"
        [skeletonCount]="6"
        loadingLabel="Loading the dossier…"
        emptyText="The engine returned nothing for this strategy."
        (retry)="load()"
      />
    }
  `,
})
export class SdDossierPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly canManage = this.auth.hasPermission(Permission.SmxManage);
  readonly area = DOSSIER_AREA;
  readonly investigations = INVESTIGATIONS_AREA;
  readonly stop = RI_STOP;
  readonly words = words;
  readonly trig = triggerText;
  readonly response = responseText;
  readonly mandatory = mandatoryState;
  readonly sit = situationState;
  readonly reviewOf = reviewState;
  readonly rehab = rehabState;
  readonly premise = premiseText;
  readonly awaiting = isAwaiting;
  readonly proposable = canProposeFrom;
  readonly reopen = (r: StrategyRetirement) => reopenOf(r.reopenConditions);
  readonly cut = excerpt;
  readonly sha = shortSha;
  strategy = '';
  asOfLocal = '';
  rawId = '';
  readonly id = signal<number | null>(null);
  /** The as-of instant in use (ISO), from `?asOf=` — null = now. */
  readonly asOf = signal<string | null>(null);
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly readAt = signal<string | null>(null);
  readonly stale = signal<string | null>(null);
  readonly state = signal<PanelState<StrategyDossier>>(IDLE);
  readonly versions = computed(() => admissionVersions(this.state().data?.admissions ?? []));
  readonly older = computed(() => this.versions().slice(1));
  readonly asOfQuery = computed(() => asOfParams(this.state().data?.asOf ?? this.asOf()));

  /** Negative knowledge of every review, newest review first. */
  readonly negative = computed(() =>
    [...(this.state().data?.retirements ?? [])]
      .filter((r) => !!r.negativeKnowledge)
      .sort(
        (a, b) =>
          (b.diagnosedAtUtc ?? b.triggeredAtUtc).localeCompare(
            a.diagnosedAtUtc ?? a.triggeredAtUtc,
          ) || b.id - a.id,
      ),
  );

  readonly diagnosers = computed(() => [
    ...new Set(
      (this.state().data?.retirements ?? [])
        .filter((r) => !isAwaiting(r) && r.diagnoserVersion)
        .map((r) => r.diagnoserVersion),
    ),
  ]);

  readonly lede = computed(() => {
    const d = this.state().data;
    if (!d) return null;
    const awaiting = d.retirements.filter(isAwaiting).length;
    const parts = [
      d.admissions.length
        ? `Admitted on ${d.admissions.length === 1 ? 'one record' : `${d.admissions.length} record versions`}`
        : 'No admission record yet',
      d.retirements.length
        ? `${d.retirements.length} retirement review${d.retirements.length === 1 ? '' : 's'}${awaiting ? ` (${awaiting} awaiting the mandatory response)` : ''}`
        : 'no retirement review',
      d.rehabilitations.length
        ? `${d.rehabilitations.length} rehabilitation${d.rehabilitations.length === 1 ? '' : 's'}`
        : 'no rehabilitation',
    ];
    return `${parts.join(' · ')}. Read only: nothing here changes the strategy’s lifecycle.`;
  });

  /** The candidate (new paused draft) of a rehabilitation, as the engine names it. */
  candidateOf(x: StrategyRehabilitation): string {
    return strategyLabel(
      x.candidateStrategyId,
      x.candidateStrategyName,
      x.candidateStrategySymbol,
      x.candidateStrategyNameState,
    );
  }
  /** The retired strategy of a rehabilitation, as the engine names it. */
  retiredOf(x: StrategyRehabilitation): string {
    return strategyLabel(
      x.retiredStrategyId,
      x.retiredStrategyName,
      x.retiredStrategySymbol,
      x.retiredStrategyNameState,
    );
  }

  readonly trail = computed<RkCrumb[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const out: RkCrumb[] = [
      { kind: 'Strategy', label: `#${d.strategyId}`, route: ['/strategies', d.strategyId] },
    ];
    if (d.rehabilitationOf)
      out.push(
        {
          kind: 'Rehabilitation of',
          label: this.retiredOf(d.rehabilitationOf),
          route: [DOSSIER_AREA, 'strategies', d.rehabilitationOf.retiredStrategyId],
        },
        {
          kind: 'Rehabilitation',
          label: `#${d.rehabilitationOf.id}`,
          route: [DOSSIER_AREA, 'rehabilitations', d.rehabilitationOf.id],
        },
      );
    out.push({ kind: 'Dossier', label: d.name || `#${d.strategyId}` });
    return out;
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const latest = this.versions()[0] ?? null;
    const env = latest ? envelopeOf(latest) : null;
    const awaiting = d.retirements.filter(isAwaiting).length;
    const diagnosed = d.retirements.filter((r) => !isAwaiting(r));
    const lastDiag = [...diagnosed].sort((a, b) =>
      (b.diagnosedAtUtc ?? '').localeCompare(a.diagnosedAtUtc ?? ''),
    )[0];
    const qualified = d.rehabilitations.filter((x) => x.state === 'Qualified').length;
    const gaps = latest ? stringsOf(latest.evidenceGaps).length : null;
    return [
      {
        label: 'Admission versions',
        value: num(d.admissions.length),
        unit: d.admissions.length === 1 ? 'version' : 'versions',
        caption: latest
          ? `latest v${latest.version}${latest.backfilled ? ' · backfilled' : ''}`
          : 'none recorded',
      },
      {
        label: 'Envelope',
        value: env ? (env.usable ? 'Usable' : 'Not usable') : 'None',
        caption: env?.usable
          ? 'reviews can judge against it'
          : 'a review can only say insufficient evidence',
        tone: env?.usable ? undefined : 'warn',
      },
      {
        label: 'Retirement reviews',
        value: num(d.retirements.length),
        unit: 'reviews',
        caption: awaiting ? `${awaiting} awaiting the mandatory response` : 'none awaiting',
        tone: awaiting ? 'warn' : undefined,
      },
      {
        label: 'Latest situation',
        value: lastDiag ? situationState(lastDiag.situation).label : 'Not diagnosed',
        caption: lastDiag
          ? `review #${lastDiag.id} · ${utcStamp(lastDiag.diagnosedAtUtc, false)}`
          : 'no diagnosed review',
        tone: lastDiag ? situationState(lastDiag.situation).tone : undefined,
      },
      {
        label: 'Rehabilitations',
        value: num(d.rehabilitations.length),
        unit: 'proposals',
        caption: d.rehabilitations.length
          ? `${ofTotal(qualified, d.rehabilitations.length)} qualified`
          : 'none proposed',
      },
      {
        label: 'Evidence gaps',
        value: gaps === null ? 'unknown' : num(gaps),
        unit: gaps === null ? undefined : 'gaps',
        caption: latest ? `in v${latest.version}` : 'no admission record',
        tone: gaps ? 'warn' : undefined,
      },
    ];
  });

  readonly timeline = computed<RkTimelineItem[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const review = new Map(d.retirements.map((r) => [r.id, r]));
    const rehab = new Map(
      [...d.rehabilitations, ...(d.rehabilitationOf ? [d.rehabilitationOf] : [])].map((x) => [
        x.id,
        x,
      ]),
    );
    return d.timeline.map((t, i) => {
      const route = timelineRoute(t);
      const r = review.get(t.id);
      const x = rehab.get(t.id);
      const state =
        t.kind === 'diagnosis' && r
          ? situationState(r.situation)
          : (t.kind === 'rehabilitation' || t.kind === 'rehabilitation-of') && x
            ? rehabState(x.state)
            : undefined;
      const tone = t.kind === 'admission' ? 'info' : t.kind === 'trigger' ? 'warn' : undefined;
      const kindText = TIMELINE_KIND_TEXT[t.kind] ?? words(t.kind);
      return {
        id: `${t.kind}-${t.id}-${i}`,
        at: t.atUtc,
        kind: kindText,
        title: readableTitle(t.title),
        tone: tone ?? state?.tone,
        state,
        route: route ?? undefined,
        routeText: route
          ? t.kind === 'admission'
            ? `Admission record #${t.id}`
            : t.kind === 'trigger' || t.kind === 'diagnosis'
              ? `Retirement review #${t.id}`
              : `Rehabilitation #${t.id}`
          : undefined,
        // UX gaps 2026-12-23: an entry about ANOTHER strategy (a rehabilitation's candidate, the retired strategy of
        // rehabilitation-of) names it as the engine does, with a link; the dossier's own strategy needs no repeat.
        links:
          t.strategyId && t.strategyId !== d.strategyId
            ? [
                {
                  text: strategyLabel(
                    t.strategyId,
                    t.strategyName,
                    t.strategySymbol,
                    t.strategyNameState,
                  ),
                  route: [DOSSIER_AREA, 'strategies', t.strategyId],
                  queryParams: this.asOfQuery(),
                  testId: `sd-d-tl-strategy-${t.kind}-${t.id}`,
                },
              ]
            : undefined,
        testId: `sd-d-tl-${t.kind}-${t.id}`,
      } satisfies RkTimelineItem;
    });
  });

  readonly related = computed<SdRelated[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const q = this.asOfQuery();
    const sid = { strategyId: d.strategyId };
    const stops = [...new Set(d.retirements.flatMap((r) => idsOf(r.researchStopIds)))];
    const out: SdRelated[] = [
      {
        kind: 'Strategy',
        label: `#${d.strategyId} ${d.name}`,
        route: ['/strategies', d.strategyId],
      },
      {
        kind: 'SX-5 decomposition',
        label: 'Execution cost by stage',
        route: [EXECUTION_AREA, 'strategy'],
        query: { ...sid, ...q },
        testId: 'sd-d-exec-strategy',
      },
      {
        kind: 'SX-5 divergences',
        label: 'Divergences of this strategy',
        route: [EXECUTION_AREA, 'divergences'],
        query: { ...sid, ...q },
        testId: 'sd-d-exec-divergences',
      },
      {
        kind: 'SX-5 chains',
        label: 'Execution chains of this strategy',
        route: [EXECUTION_AREA, 'chains'],
        query: { ...sid, ...q },
      },
      {
        kind: 'SX-6 investigations',
        label: 'Investigations of this strategy',
        route: [INVESTIGATIONS_AREA],
        query: { ...sid, ...q },
        testId: 'sd-d-investigations',
      },
      {
        kind: 'SX-6 timeline',
        label: 'Across every capability',
        route: [INVESTIGATIONS_AREA, 'strategies', d.strategyId],
        query: q,
      },
      {
        kind: 'Admission records',
        label: 'Every version, filtered',
        route: [DOSSIER_AREA, 'admissions'],
        query: { ...sid, ...q },
      },
      {
        kind: 'Retirement reviews',
        label: 'Every review, filtered',
        route: [DOSSIER_AREA, 'retirements'],
        query: { ...sid, ...q },
      },
      // Follow-ups 2026-12-23: SX-2 regime history / declines / comparisons of this strategy (smx.read), as of the dossier.
      ...(this.auth.canSeePath(MARKET_LINK_AREA)
        ? strategyMarketLinks(
            {
              strategyId: d.strategyId,
              symbol: d.symbol,
              timeframe: d.timeframe,
              asOf: d.asOf ?? this.asOf(),
            },
            'sd-d-market',
          ).map((l) => ({
            kind: `SX-2 ${l.kind.toLowerCase()}`,
            label: l.label,
            route: l.route,
            query: l.queryParams,
            testId: l.testId,
          }))
        : []),
    ];
    for (const s of stops) out.push({ kind: 'RI-10 stop', label: `#${s}`, route: [RI_STOP, s] });
    const discovery = discoveryLinks(d.discovery);
    for (const l of discovery)
      out.push({
        kind: l.kind,
        label: l.label,
        route: l.route,
        query: l.queryParams,
        testId: 'sd-d-discovery-' + l.kind.toLowerCase().replace(/\s+/g, '-'),
      });
    if (!discovery.length)
      out.push({
        kind: 'SX-1 discovery',
        label: 'none — the strategy did not come from the discovery queues',
        testId: 'sd-d-discovery-none',
      });
    return out;
  });

  readonly hints = computed<SdHint[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const out: SdHint[] = [];
    const latest = this.versions()[0];
    const env = latest ? envelopeOf(latest) : null;
    const awaiting = d.retirements.filter(isAwaiting).length;
    if (awaiting)
      out.push({
        tone: 'warn',
        text: `${awaiting} review${awaiting === 1 ? ' awaits' : 's await'} the mandatory response — nothing is diagnosed until the lifecycle's protection is in effect.`,
      });
    if (latest && !env?.usable)
      out.push({
        tone: 'warn',
        text: 'Envelope not usable → any review can only say insufficient evidence.',
      });
    if (d.rehabilitationOf)
      out.push({
        tone: 'info',
        text: 'This strategy is itself a rehabilitation candidate: a new paused draft the gate stack judges.',
      });
    if (this.negative().length)
      out.push({
        tone: 'info',
        text: `${this.negative().length} lesson(s) of negative knowledge recorded — read them before proposing a rehabilitation.`,
      });
    return out.slice(0, 3);
  });

  ngOnInit(): void {
    const snap = this.route.snapshot;
    const raw = snap.paramMap.get('strategyId');
    this.rawId = raw ?? '';
    this.strategy = raw ?? '';
    const a = asOfIso(snap.queryParamMap.get('asOf'));
    this.asOf.set(a);
    if (a) this.asOfLocal = a.slice(0, 16);
    if (raw !== null) {
      const id = positiveId(raw);
      if (id === null)
        this.state.set({ status: 'notFound', data: null, message: 'No such strategy id.' });
      this.id.set(id);
      if (id !== null) this.load();
    }
    if (this.activity) {
      const sub = this.activity
        .changes('dossier')
        .subscribe(() => this.id() && !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }
  sitLabel(s: string | null): string {
    return situationState(s).label;
  }
  usable(a: StrategyAdmission): boolean {
    return !!envelopeOf(a)?.usable;
  }
  /** The envelope's evidence-trade count; unknown reads unknown, never 0 (release fix). */
  evidenceOf(a: StrategyAdmission): string {
    const e = envelopeOf(a);
    if (!e) return 'no envelope recorded';
    const t = evidenceTradesOf(a);
    return countText(t.value, 'evidence trades', t.reason);
  }
  gapsOf(a: StrategyAdmission): string {
    return num(stringsOf(a.evidenceGaps).length);
  }
  claims(r: StrategyRetirement): string {
    const c = claimCounts(r.claims);
    return c.total ? `${c.failed} / ${c.survived} / ${c.untested}` : 'none recorded';
  }
  reopenCount(r: StrategyRetirement): string {
    const n = reopenOf(r.reopenConditions).length;
    return n ? `${n} trigger${n === 1 ? '' : 's'}` : 'no trigger';
  }
  changes(x: StrategyRehabilitation): string[] {
    return stringsOf(x.premiseChanges);
  }
  passed(x: StrategyRehabilitation): string {
    const c = eligibilityOf(x.eligibility);
    return c.length ? `${c.filter((e) => e.passed).length} of ${c.length} passed` : 'none recorded';
  }
  trials(x: StrategyRehabilitation): string {
    return x.inheritedTrialCount === null || x.inheritedTrialCount === undefined
      ? 'unknown'
      : num(x.inheritedTrialCount);
  }
  proposeWhyNot(r: StrategyRetirement): string {
    if (!this.canManage) return 'needs smx.manage';
    if (isAwaiting(r)) return 'not diagnosed yet';
    return `${situationState(r.situation).label}: not answered by a rehabilitation`;
  }

  /** As-of → URL (`?asOf=`) and a re-read. */
  setAsOf(iso: string | null): void {
    this.asOf.set(iso);
    this.asOfLocal = iso ? iso.slice(0, 16) : '';
    void this.router
      .navigate([], { queryParams: { asOf: iso }, queryParamsHandling: 'merge', replaceUrl: true })
      .catch(() => undefined);
    this.load();
  }

  open(): void {
    const id = positiveId(this.strategy.trim());
    if (id === null) {
      this.problem.set('The strategy id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    const asOf = this.id() === null ? asOfIso(this.asOfLocal) : this.asOf();
    void this.router.navigate([DOSSIER_AREA, 'strategies', id], {
      queryParams: asOf ? { asOf } : {},
    });
  }

  load(quiet = false): void {
    const id = this.id();
    if (id === null) return;
    const keep = quiet && this.state().status === 'ready';
    this.loading.set(true);
    if (!keep) this.state.set(LOADING);
    this.api.dossier(id, this.asOf()).subscribe({
      next: (r) => {
        this.loading.set(false);
        const next = withHidden(
          envelopeState(r, 'The dossier could not be read.', () => false),
          'strategy',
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
          failureState<StrategyDossier>(e, 'The dossier could not be read.'),
          'strategy',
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
