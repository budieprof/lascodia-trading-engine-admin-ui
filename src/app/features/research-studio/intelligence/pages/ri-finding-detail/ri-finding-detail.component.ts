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

import type { ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkSplitViewComponent,
  RkStateComponent,
  RkTimelineComponent,
  count,
  num,
  ofTotal,
  shortSha,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
  type RkTimelineItem,
} from '@shared/components/research-kit';

import { ReasonDialogComponent } from '../../../components/reason-dialog/reason-dialog.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { TypedConfirmComponent } from '@shared/components/typed-confirm/typed-confirm.component';
import {
  RiDocFactsComponent,
  RiRailComponent,
  RiRefComponent,
  RiStaleComponent,
  type RiHint,
  type RiProvenance,
} from '../../components/ri-kit';
import { RiIdentityKeysComponent } from '../../components/ri-identity-keys/ri-identity-keys.component';
import { evidenceLabel, evidenceTone, prettyJson, typedMatches } from '../../model/ri-logic';
import {
  INTEL,
  crumb,
  related,
  relatedRows,
  riRoute,
  riTrail,
  type RiRelated,
} from '../../model/ri-links';
import { linkGraph, relationGroups } from '../../model/ri-memory';
import { riState } from '../../model/ri-states';
import { enumWords } from '../../model/ri-view-memory';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMemoryApiService } from '../../services/ri-api.service';
import type {
  DisposeFindingRequest,
  ResearchFindingNumber,
  FindingNumberInput,
  NumberRole,
  ResearchComputation,
  ResearchFinding,
  ResearchLink,
  ResearchVerifierReport,
} from '../../types/ri.types';

type DisposeAction = DisposeFindingRequest['action'];
type Pending = { kind: 'dispose'; action: DisposeAction } | { kind: 'supersede' };
/** What the side drawer shows. */
type Drawer = 'computation' | 'verifier' | 'supersede' | null;

interface NumberRow {
  label: string;
  value: number | null;
  unit: string;
  reference: string;
  population: string;
  role: NumberRole;
}

interface SupersedeDraft {
  statement: string;
  interpretation: string;
  limits: string;
  reopenCondition: string;
  recommendation: string;
  confidence: string;
  numbers: NumberRow[];
}

const DISPOSE_TEXT: Record<DisposeAction, { title: string; message: string; confirm: string }> = {
  invalidate: {
    title: 'Invalidate this finding',
    message:
      'The finding becomes Invalidated and every finding that depends on it is flagged. It stays readable with your reason.',
    confirm: 'Invalidate',
  },
  dispute: {
    title: 'Dispute this finding',
    message:
      'Your objection is recorded beside the finding. The rules still assign its evidence state; a deciding test may follow.',
    confirm: 'Dispute',
  },
  reaffirm: {
    title: 'Reaffirm this finding',
    message:
      'Records that you checked the finding and agree with it. Its evidence state is unchanged.',
    confirm: 'Reaffirm',
  },
};

/** A rule criterion's outcome as a kit state (pass / fail / anything else = not decided). */
function outcomeState(o: string): RkState {
  return o === 'pass'
    ? { tone: 'ok', label: 'Pass' }
    : o === 'fail'
      ? { tone: 'bad', label: 'Fail' }
      : { tone: 'warn', label: o ? o.charAt(0).toUpperCase() + o.slice(1) : 'Not decided' };
}

/**
 * One finding (engine wave A2): the statement and its scope, the evidence state the RULES assigned with their verdict
 * trace (never the LLM's), every number split into verified (each bound to a deterministic computation the reader can
 * open in the side drawer) and suppressed (unverified, excluded from recommendations), dependency flags, versions, and
 * the links graph (contradictions highlighted). Optional human actions (intel.review — research never waits for them):
 * dispose (invalidate needs the typed word) and supersede with a corrected version.
 */
@Component({
  selector: 'app-ri-finding-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    ReasonDialogComponent,
    TypedConfirmComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkSplitViewComponent,
    RkStateComponent,
    RkTimelineComponent,
    RiDocFactsComponent,
    RiIdentityKeysComponent,
    RiRailComponent,
    RiRefComponent,
    RiStaleComponent,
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
      .graph {
        width: 100%;
        max-width: 22rem;
        height: auto;
      }
      .graph line {
        stroke: var(--rk-hairline-strong, var(--border));
        stroke-width: 1.5;
      }
      .graph line.contra {
        stroke: var(--rk-tone-bad, #c62828);
        stroke-width: 2.5;
        stroke-dasharray: 5 3;
      }
      .graph circle {
        fill: var(--rk-surface, #fff);
        stroke: var(--accent, #2563eb);
        stroke-width: 1.5;
      }
      .graph circle.center {
        fill: var(--accent, #2563eb);
      }
      .graph circle.contra {
        stroke: var(--rk-tone-bad, #c62828);
      }
      .graph text {
        font-size: 10.5px;
        fill: currentColor;
      }
      .links-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 320px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .figure {
        margin: 0;
      }
      .figure figcaption {
        font-size: 11.5px;
        color: var(--text-secondary);
      }
      .group h4 {
        margin: 8px 0 4px;
        font-size: 12.5px;
        font-weight: 650;
      }
      .group:first-child h4 {
        margin-top: 0;
      }
      .group.contra h4 {
        color: var(--rk-tone-bad);
      }
      tr.contra {
        background: color-mix(in srgb, var(--rk-tone-bad) var(--rk-tint, 11%), transparent);
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
        overflow-wrap: anywhere;
      }
      .sub-h {
        margin: 10px 0 4px;
        font-size: 12px;
        font-weight: 650;
        letter-spacing: 0.02em;
      }
      .sub-h:first-child {
        margin-top: 0;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      td.wrap {
        min-width: 180px;
        overflow-wrap: anywhere;
      }
      s.claimed {
        color: var(--text-secondary);
      }
      .num-row {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 8rem), 1fr));
        gap: 4px;
        align-items: end;
        margin: 0 0 6px;
        padding: 6px 8px;
        border: 1px solid var(--rk-hairline);
        border-radius: 6px;
      }
      .col {
        display: flex;
        flex-direction: column;
        gap: 3px;
        font-size: 12.5px;
        min-width: 0;
      }
      .col textarea,
      .col input,
      .col select {
        width: 100%;
        min-width: 0;
      }
      .grid2f {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
        gap: 8px;
      }
      .row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        margin-top: 8px;
      }
      .need {
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .keys {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        margin: 0 0 8px;
      }
      .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .explain {
        margin: 0 0 8px;
      }
    `,
  ],
  template: `
    @if (shownState().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="5" label="Loading the finding…" />
        <rk-skeleton shape="facts" [count]="8" />
      </div>
    } @else if (!finding()) {
      <rk-state
        [panel]="shownState()"
        [title]="shownState().status === 'notFound' ? 'Hidden from you or does not exist' : null"
        (retry)="load()"
      />
    }

    @if (finding(); as f) {
      <rk-page-shell
        [trail]="trail()"
        [eyebrow]="
          'Finding #' +
          f.id +
          ' · v' +
          f.version +
          ' · ' +
          (f.isCurrent ? 'current version' : 'earlier version')
        "
        [title]="f.statement"
        titleTestId="ri-finding-statement"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Finding at a glance"
        [asOf]="readAt()"
        [source]="'engine record v' + f.version + ' · recorded ' + stamp(f.createdAtUtc)"
        [rail]="true"
        railLabel="Related records and what this means"
        testId="ri-finding-main"
      >
        <ng-container rkStatus>
          <span data-testid="ri-finding-state"
            ><rk-chip [state]="riState('evidence', f.evidenceState)"
          /></span>
          <rk-chip [state]="riState('dependency', f.dependencyStatus)" />
          @if (f.recommendation) {
            <rk-chip
              [tone]="f.recommendationUsable ? 'ok' : 'warn'"
              [label]="
                f.recommendationUsable ? 'Recommendation usable' : 'Recommendation not usable'
              "
            />
          }
          @if (f.sealedForEvaluation) {
            <rk-chip tone="warn" label="Sealed" [hint]="sealedText" />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="refresh()" />
        </ng-container>
        <p rkLede class="lede">
          Assigned by rules from verified numbers, never by the LLM. Review is optional — research
          never waits for it.
        </p>

        <ng-container rkNotice>
          @if (notice(); as n) {
            <p
              [class]="'notice notice--' + n.tone"
              [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
              data-testid="ri-finding-notice"
            >
              <span>{{ n.tone === 'bad' ? '■' : n.tone === 'warn' ? '▲' : '●' }} {{ n.text }}</span>
              <button
                type="button"
                class="btn btn-sm"
                (click)="notice.set(null)"
                aria-label="Dismiss message"
              >
                ×
              </button>
            </p>
          }
          @if (f.sealedForEvaluation) {
            <p class="notice notice--warn" role="note" data-testid="ri-sealed-badge">
              <span>▲ {{ sealedText }}</span>
            </p>
          }
          @if (!f.isCurrent) {
            <p class="notice notice--warn" role="status" data-testid="ri-finding-earlier">
              <span>
                ▲ This is an earlier version.
                @if (f.supersededByFindingId) {
                  Superseded by
                  <a [routerLink]="findingRoute(f.supersededByFindingId)"
                    >finding #{{ f.supersededByFindingId }}</a
                  >.
                }
              </span>
            </p>
          }
          @if (f.invalidatedReason) {
            <p class="notice notice--bad" role="note">
              <span>■ Invalidated because: {{ f.invalidatedReason }}</span>
            </p>
          }
          <app-ri-stale [message]="refreshError()" [readAt]="readAt()" (retry)="refresh()" />
        </ng-container>

        <rk-split-view
          [open]="drawer() !== null"
          [title]="drawerTitle()"
          eyebrow="Finding #{{ f.id }}"
          (closed)="closeDrawer()"
        >
          <div class="pair">
            <rk-section
              title="Why this evidence state"
              hint="Assigned by rules from the verified numbers and the declared decision rule, never by the LLM."
              testId="ri-finding-rule"
            >
              @if (f.evidenceRule; as rule) {
                <p class="explain">
                  {{ rule.explanation }} <span class="muted small">({{ rule.rule }})</span>
                </p>
                @if (rule.criteria.length) {
                  <div
                    class="rk-table-wrap"
                    tabindex="0"
                    role="region"
                    aria-label="Decision rule criteria table"
                  >
                    <table class="rk-table">
                      <caption class="sr-only"> Decision rule criteria and outcomes </caption>
                      <thead>
                        <tr>
                          <th scope="col">Criterion</th>
                          <th scope="col">Rule</th>
                          <th scope="col">Outcome</th>
                          <th scope="col">Detail</th>
                        </tr>
                      </thead>
                      <tbody>
                        @for (c of rule.criteria; track c.label) {
                          <tr>
                            <th scope="row">{{ c.label }}</th>
                            <td>
                              <code>{{ c.op }} {{ c.threshold }}</code>
                            </td>
                            <td><rk-chip [state]="outcome(c.outcome)" size="sm" /></td>
                            <td class="wrap">{{ c.detail }}</td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                }
              } @else {
                <rk-state
                  status="empty"
                  [compact]="true"
                  title="No rule trace recorded for this version."
                />
              }
            </rk-section>

            <rk-section
              title="Scope and identity"
              hint="What the finding covers, as the engine recorded it."
            >
              <p class="keys">
                <span class="k">Identity keys</span>
                <app-ri-identity-keys [keys]="f.identityKeys" />
              </p>
              <app-ri-doc-facts
                [doc]="f.scope"
                [columns]="2"
                emptyText="No scope recorded."
                rawLabel="Scope as recorded"
                testId="ri-finding-scope"
              />
            </rk-section>
          </div>

          <rk-section
            title="Numbers"
            [count]="f.numbers.length"
            countNoun="numbers"
            hint="Every verified number is bound to a deterministic computation (open one for its inputs and result). Suppressed numbers are unverified and excluded from recommendations."
          >
            <h4 class="sub-h">Verified ({{ verified().length }})</h4>
            @if (verified().length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Verified numbers table"
              >
                <table class="rk-table" data-testid="ri-finding-verified">
                  <caption class="sr-only"> Verified numbers </caption>
                  <thead>
                    <tr>
                      <th scope="col">Label</th>
                      <th scope="col" class="num">Value</th>
                      <th scope="col">Role</th>
                      <th scope="col">Population</th>
                      <th scope="col">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (n of verified(); track n.id) {
                      <tr>
                        <th scope="row">
                          {{ n.label }}
                          <div
                            ><rk-chip [state]="riState('numberStatus', n.status)" size="sm"
                          /></div>
                        </th>
                        <td class="num">{{ value(n) }}</td>
                        <td>{{ n.role }}</td>
                        <td class="wrap">{{ n.population ?? '—' }}</td>
                        <td>
                          @if (n.computationId) {
                            <button
                              type="button"
                              class="link-btn"
                              [attr.data-testid]="'ri-finding-comp-' + n.computationId"
                              [attr.aria-label]="
                                'Open computation ' + n.computationId + ' for ' + n.label
                              "
                              (click)="openComputation(n.computationId)"
                            >
                              computation #{{ n.computationId }}
                            </button>
                          } @else if (n.reference) {
                            <code>{{ n.reference }}</code>
                          } @else {
                            <span class="muted">—</span>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="muted">No verified numbers.</p>
            }

            <h4 class="sub-h">
              Suppressed — unverified, excluded from recommendations ({{ suppressed().length }})
            </h4>
            @if (suppressed().length) {
              <div
                class="rk-table-wrap"
                tabindex="0"
                role="region"
                aria-label="Suppressed numbers table"
              >
                <table class="rk-table" data-testid="ri-finding-suppressed">
                  <caption class="sr-only"> Suppressed numbers </caption>
                  <thead>
                    <tr>
                      <th scope="col">Label</th>
                      <th scope="col" class="num">Claimed value</th>
                      <th scope="col">Why suppressed</th>
                      <th scope="col">Role</th>
                      <th scope="col">Population</th>
                      <th scope="col">Source</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (n of suppressed(); track n.id) {
                      <tr>
                        <th scope="row">
                          {{ n.label }}
                          <div
                            ><rk-chip [state]="riState('numberStatus', n.status)" size="sm"
                          /></div>
                        </th>
                        <td class="num"
                          ><s class="claimed">{{ value(n) }}</s> unverified</td
                        >
                        <td class="wrap">{{ n.suppressionReason ?? '—' }}</td>
                        <td>{{ n.role }}</td>
                        <td class="wrap">{{ n.population ?? '—' }}</td>
                        <td>
                          @if (n.computationId) {
                            <button
                              type="button"
                              class="link-btn"
                              [attr.aria-label]="
                                'Open computation ' + n.computationId + ' for ' + n.label
                              "
                              (click)="openComputation(n.computationId)"
                            >
                              computation #{{ n.computationId }}
                            </button>
                          } @else if (n.reference) {
                            <code>{{ n.reference }}</code>
                          } @else {
                            <span class="muted">—</span>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <p class="muted">None suppressed.</p>
            }
            @if (f.verifierReportId) {
              <p class="row">
                <button
                  type="button"
                  class="btn btn-sm"
                  data-testid="ri-finding-verifier"
                  (click)="openVerifier(f.verifierReportId)"
                >
                  Verifier report #{{ f.verifierReportId }}
                </button>
              </p>
            }
          </rk-section>

          <rk-section
            title="Links"
            [count]="links().data ? links().data!.length : null"
            countNoun="links"
            [tone]="contradicting() > 0 ? 'bad' : null"
            hint="Records this finding supports, contradicts, supersedes or depends on — contradictions first, never merged."
          >
            @if (links().status === 'loading') {
              <rk-skeleton shape="table" [count]="3" label="Reading the links…" />
            }
            <rk-state [panel]="links()" emptyText="No links recorded." (retry)="loadLinks()" />
            @if (groups().length) {
              <div class="links-grid">
                <div data-testid="ri-finding-relations">
                  @for (g of groups(); track g.relation) {
                    <div class="group" [class.contra]="g.contradicts">
                      <h4>
                        {{ relationLabel(g.relation)
                        }}{{ g.contradicts ? ' — contradicting evidence' : '' }} ({{
                          g.items.length
                        }})
                      </h4>
                      <div
                        class="rk-table-wrap"
                        tabindex="0"
                        role="region"
                        [attr.aria-label]="relationLabel(g.relation) + ' links table'"
                      >
                        <table class="rk-table">
                          <caption class="sr-only"> {{ relationLabel(g.relation) }} links </caption>
                          <thead>
                            <tr>
                              <th scope="col">Direction</th>
                              <th scope="col">Record</th>
                              <th scope="col">Note</th>
                              <th scope="col">By</th>
                              <th scope="col">Linked (UTC)</th>
                            </tr>
                          </thead>
                          <tbody>
                            @for (r of g.items; track r.linkId) {
                              <tr [class.contra]="g.contradicts">
                                <td>{{ r.direction === 'out' ? 'this →' : '← to this' }}</td>
                                <th scope="row">
                                  @if (r.target.route; as route) {
                                    <a [routerLink]="route">{{ r.target.text }}</a>
                                  } @else {
                                    {{ r.target.text }}
                                  }
                                </th>
                                <td class="wrap">{{ r.note ?? '—' }}</td>
                                <td>{{ r.createdByActor }}</td>
                                <td>{{ linkedAt(r.linkId) }}</td>
                              </tr>
                            }
                          </tbody>
                        </table>
                      </div>
                    </div>
                  }
                </div>
                <figure class="figure">
                  <svg
                    class="graph"
                    [attr.viewBox]="'0 0 ' + graph().width + ' ' + graph().height"
                    role="img"
                    [attr.aria-label]="graph().summary"
                    data-testid="ri-finding-graph"
                  >
                    @for (e of graph().edges; track e.key) {
                      <line
                        [attr.x1]="e.x1"
                        [attr.y1]="e.y1"
                        [attr.x2]="e.x2"
                        [attr.y2]="e.y2"
                        [class.contra]="e.contradicts"
                      />
                    }
                    @for (n of graph().nodes; track n.key) {
                      <circle
                        [attr.cx]="n.x"
                        [attr.cy]="n.y"
                        [attr.r]="n.center ? 10 : 7"
                        [class.center]="n.center"
                        [class.contra]="n.contradicts"
                      />
                      <text [attr.x]="n.x" [attr.y]="n.y + 20" text-anchor="middle">
                        {{ n.label }}
                      </text>
                    }
                  </svg>
                  <figcaption>
                    The same links as a figure — dashed red edges contradict. The tables are the
                    full record.
                  </figcaption>
                </figure>
              </div>
            }
          </rk-section>

          <div class="pair">
            <rk-section
              title="Dependency flags"
              [count]="f.flags.length"
              countNoun="flags"
              [tone]="openFlags() > 0 ? 'bad' : null"
              hint="Raised automatically when something this finding depends on is corrected, quarantined or invalidated."
              [flush]="f.flags.length > 0"
            >
              @if (f.flags.length) {
                <div
                  class="rk-table-wrap"
                  tabindex="0"
                  role="region"
                  aria-label="Dependency flags table"
                >
                  <table class="rk-table" data-testid="ri-finding-flags">
                    <caption class="sr-only"> Dependency flags </caption>
                    <thead>
                      <tr>
                        <th scope="col">State</th>
                        <th scope="col">Source</th>
                        <th scope="col">Reason</th>
                        <th scope="col">Path</th>
                        <th scope="col">Raised (UTC)</th>
                        <th scope="col">Cleared (UTC)</th>
                      </tr>
                    </thead>
                    <tbody>
                      @for (fl of f.flags; track fl.id) {
                        <tr>
                          <td>
                            <rk-chip
                              [tone]="fl.clearedAtUtc ? 'neutral' : 'bad'"
                              [label]="fl.clearedAtUtc ? 'Cleared' : 'Open'"
                              size="sm"
                            />
                            <div class="sub">flag #{{ fl.id }}</div>
                          </td>
                          <td>
                            {{ words(fl.sourceKind) }}
                            <div><app-ri-ref [ref]="fl.sourceKey" /></div>
                          </td>
                          <td class="wrap">{{ fl.reason }}</td>
                          <td class="wrap"
                            ><code>{{ fl.path }}</code></td
                          >
                          <td>{{ stamp(fl.raisedAtUtc) }}</td>
                          <td>
                            @if (fl.clearedAtUtc) {
                              {{ stamp(fl.clearedAtUtc) }}
                              @if (fl.clearedReason) {
                                <div class="sub">{{ fl.clearedReason }}</div>
                              }
                            } @else {
                              <span class="muted">open</span>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              } @else {
                <p class="muted">No dependency flags.</p>
              }
            </rk-section>

            <rk-section
              title="Versions"
              [count]="f.versions.length"
              countNoun="versions"
              hint="Every version of this finding, oldest first, with the evidence state the rules gave it."
            >
              <rk-timeline [items]="versionItems()" emptyText="No versions recorded." />
            </rk-section>
          </div>

          <rk-section
            title="Optional review"
            hint="Optional — research never waits for it. The rules still assign the evidence state."
            testId="ri-finding-review"
          >
            @if (canReview()) {
              <div class="row">
                <button
                  type="button"
                  class="btn btn-sm"
                  data-testid="ri-finding-dispute"
                  (click)="ask({ kind: 'dispose', action: 'dispute' })"
                >
                  Dispute…
                </button>
                <button
                  type="button"
                  class="btn btn-sm"
                  data-testid="ri-finding-reaffirm"
                  (click)="ask({ kind: 'dispose', action: 'reaffirm' })"
                >
                  Reaffirm…
                </button>
                @if (f.isCurrent) {
                  <button
                    type="button"
                    class="btn btn-sm"
                    data-testid="ri-finding-supersede"
                    (click)="startSupersede(f)"
                  >
                    Supersede with a corrected version…
                  </button>
                }
                <button
                  type="button"
                  class="btn btn-sm btn-danger"
                  data-testid="ri-finding-invalidate"
                  (click)="ask({ kind: 'dispose', action: 'invalidate' })"
                >
                  Invalidate…
                </button>
              </div>
              <p class="need">
                Invalidate flags every finding that depends on this one and needs the typed word
                INVALIDATE.
              </p>
            } @else {
              <p class="need">
                Reviewing findings needs <code>intel.review</code> (granted by an organisation
                administrator in Roles).
              </p>
            }
          </rk-section>

          <div rkDetail>
            @if (drawer() === 'computation' && computationId(); as cid) {
              <div
                role="region"
                [attr.aria-label]="'Computation ' + cid"
                data-testid="ri-finding-computation"
              >
                @if (computation().status === 'loading') {
                  <rk-skeleton shape="facts" [count]="4" label="Reading the computation…" />
                }
                <rk-state
                  [panel]="computation()"
                  [title]="
                    computation().status === 'notFound' ? 'Hidden from you or does not exist' : null
                  "
                  (retry)="openComputation(cid)"
                />
                @if (computation().data; as c) {
                  <dl class="kv">
                    <dt>Kind</dt>
                    <dd>{{ words(c.kind) }}</dd>
                    <dt>Inputs digest</dt>
                    <dd>
                      <code [attr.title]="c.inputsDigest">{{ sha(c.inputsDigest) }}</code>
                    </dd>
                    <dt>Service</dt>
                    <dd>{{ c.serviceVersion }} · {{ c.computedBy }}</dd>
                    <dt>Computed</dt>
                    <dd>{{ stamp(c.computedAtUtc) }}</dd>
                  </dl>
                  <h4 class="sub-h">Result</h4>
                  <app-ri-doc-facts [doc]="c.result" [columns]="2" rawLabel="Result as recorded" />
                  <h4 class="sub-h">Inputs</h4>
                  <app-ri-doc-facts [doc]="c.inputs" [columns]="2" rawLabel="Inputs as recorded" />
                }
              </div>
            } @else if (drawer() === 'verifier' && f.verifierReportId) {
              @if (verifier().status === 'loading') {
                <rk-skeleton shape="facts" [count]="4" label="Reading the verifier report…" />
              }
              <rk-state
                [panel]="verifier()"
                [title]="
                  verifier().status === 'notFound' ? 'Hidden from you or does not exist' : null
                "
                (retry)="openVerifier(f.verifierReportId)"
              />
              @if (verifier().data; as v) {
                <div data-testid="ri-finding-verifier-report">
                  <p>
                    {{ v.verified }} verified, {{ v.suppressed }} suppressed,
                    {{ v.identifiers }} identifiers, {{ v.executionClaims }} execution claims ·
                    {{ v.serviceVersion }}
                  </p>
                  <dl class="kv">
                    <dt>Report</dt>
                    <dd>#{{ v.id }}</dd>
                    <dt>Subject</dt>
                    <dd>
                      @if (v.subjectId) {
                        <app-ri-ref [kind]="v.subjectKind" [id]="v.subjectId" />
                      } @else {
                        {{ v.subjectKind }}
                      }
                    </dd>
                    <dt>Text digest</dt>
                    <dd
                      ><code [attr.title]="v.textDigest">{{ sha(v.textDigest) }}</code></dd
                    >
                    <dt>Checked</dt>
                    <dd>{{ stamp(v.createdAtUtc) }}</dd>
                  </dl>
                  <app-ri-doc-facts
                    [doc]="v.claims"
                    rawLabel="Claims as recorded"
                    emptyText="No claims recorded."
                  />
                </div>
              }
            } @else if (drawer() === 'supersede' && draft(); as d) {
              <form
                (submit)="$event.preventDefault(); reviewSupersede()"
                data-testid="ri-finding-supersede-form"
              >
                <p class="need">
                  Every number is re-verified: one not bound to a computation or field reference is
                  suppressed. This version stays readable as Superseded.
                </p>
                <label class="col">
                  Statement ({{ d.statement.trim().length }}/4000, required)
                  <textarea
                    class="input"
                    rows="3"
                    maxlength="4000"
                    [(ngModel)]="d.statement"
                    name="statement"
                    data-testid="ri-sup-statement"
                  ></textarea>
                </label>
                <label class="col">
                  Interpretation
                  <textarea
                    class="input"
                    rows="2"
                    [(ngModel)]="d.interpretation"
                    name="interpretation"
                  ></textarea>
                </label>
                <div class="grid2f">
                  <label class="col"
                    >Confidence <input class="input" [(ngModel)]="d.confidence" name="confidence"
                  /></label>
                  <label class="col"
                    >Limits <input class="input" [(ngModel)]="d.limits" name="limits"
                  /></label>
                  <label class="col"
                    >Reopen when <input class="input" [(ngModel)]="d.reopenCondition" name="reopen"
                  /></label>
                  <label class="col"
                    >Recommendation
                    <input class="input" [(ngModel)]="d.recommendation" name="recommendation"
                  /></label>
                </div>
                <h4 class="sub-h">Numbers</h4>
                @for (n of d.numbers; track $index; let i = $index) {
                  <fieldset class="num-row">
                    <legend class="sr-only">Number {{ i + 1 }}</legend>
                    <label class="col"
                      >Label <input class="input" [(ngModel)]="n.label" [name]="'nl' + i"
                    /></label>
                    <label class="col"
                      >Value
                      <input class="input" type="number" [(ngModel)]="n.value" [name]="'nv' + i"
                    /></label>
                    <label class="col"
                      >Unit <input class="input" [(ngModel)]="n.unit" [name]="'nu' + i"
                    /></label>
                    <label class="col">
                      Reference
                      <input
                        class="input"
                        [(ngModel)]="n.reference"
                        [name]="'nr' + i"
                        placeholder="computation:7001"
                      />
                    </label>
                    <label class="col"
                      >Population <input class="input" [(ngModel)]="n.population" [name]="'np' + i"
                    /></label>
                    <label class="col">
                      Role
                      <select class="input" [(ngModel)]="n.role" [name]="'nrole' + i">
                        <option value="Observed">Observed</option>
                        <option value="Calculated">Calculated</option>
                      </select>
                    </label>
                    <button
                      type="button"
                      class="btn btn-sm"
                      [attr.aria-label]="'Remove number ' + (i + 1)"
                      (click)="removeNumber(i)"
                    >
                      Remove
                    </button>
                  </fieldset>
                }
                <div class="row">
                  <button type="button" class="btn btn-sm" (click)="addNumber()"
                    >Add a number</button
                  >
                </div>
                @for (pr of supersedeProblems(); track pr) {
                  <p class="tone-bad small">{{ pr }}</p>
                }
                <div class="row">
                  <button type="button" class="btn btn-sm btn-secondary" (click)="closeDrawer()">
                    Cancel
                  </button>
                  <button
                    type="submit"
                    class="btn btn-sm btn-primary"
                    [disabled]="supersedeProblems().length > 0"
                    data-testid="ri-sup-review"
                  >
                    Review and send…
                  </button>
                </div>
              </form>
            }
          </div>
        </rk-split-view>

        <ng-container rkRail>
          <app-ri-rail
            [related]="relatedRows()"
            [hints]="hints()"
            [provenance]="provenance()"
            testIdPrefix="ri-finding-rail"
          />
        </ng-container>
      </rk-page-shell>
    }

    <app-rs-reason-dialog
      [open]="!!pending()"
      [title]="dialogTitle()"
      [message]="dialogMessage()"
      [confirmLabel]="dialogConfirm()"
      [tone]="needsTyped() ? 'danger' : 'primary'"
      [max]="2000"
      [problems]="dialogProblems()"
      [blocked]="typedBlocked()"
      [focusCancel]="needsTyped()"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="send($event)"
      (cancelled)="closeDialog()"
    >
      @if (needsTyped()) {
        <app-typed-confirm word="INVALIDATE" [(typed)]="typed" />
      }
    </app-rs-reason-dialog>
  `,
})
export class RiFindingDetailPageComponent implements OnInit {
  private readonly api = inject(RiMemoryApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly evidenceTone = evidenceTone;
  readonly evidenceLabel = evidenceLabel;
  readonly riState = riState;
  readonly outcome = outcomeState;
  readonly sealedText =
    'Sealed for evaluation — visible only to intel.admin. Agents and other people cannot see it, and it is counted nowhere else.';
  readonly readAt = signal<string | null | undefined>(undefined);
  /** A quiet refresh failed: the record stays on screen, the bar says so. */
  readonly refreshError = signal<string | null>(null);
  readonly drawer = signal<Drawer>(null);

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchFinding>>(IDLE);
  readonly isAdmin = computed(() => this.auth.hasPermission('intel.admin'));
  /** Defence in depth (FR-26): a sealed finding never renders for a viewer without intel.admin. */
  /** A sealed record reaching a viewer without intel.admin reads exactly like the engine's -14 (missing or invisible). */
  readonly shownState = computed<PanelState<unknown>>(() => {
    const s = this.state();
    return s.data?.sealedForEvaluation && !this.isAdmin()
      ? { status: 'notFound', data: null, message: 'Finding not found.' }
      : s;
  });
  readonly finding = computed(() => {
    const f = this.state().data;
    return f && (!f.sealedForEvaluation || this.isAdmin()) ? f : null;
  });
  readonly loading = signal(false);
  readonly canReview = computed(() => this.auth.hasPermission('intel.review'));
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly verified = computed(() =>
    (this.finding()?.numbers ?? []).filter((n) => n.status !== 'Suppressed'),
  );
  readonly suppressed = computed(() =>
    (this.finding()?.numbers ?? []).filter((n) => n.status === 'Suppressed'),
  );

  readonly openFlags = computed(
    () => (this.finding()?.flags ?? []).filter((x) => !x.clearedAtUtc).length,
  );
  readonly contradicting = computed(
    () => this.groups().find((g) => g.contradicts)?.items.length ?? 0,
  );

  readonly trail = computed<RkCrumb[]>(() => {
    const f = this.finding();
    if (!f) return [];
    return riTrail([crumb('question', f.questionId)], { kind: 'finding', label: `#${f.id}` });
  });

  readonly facts = computed<RkFact[]>(() => {
    const f = this.finding();
    if (!f) return [];
    return [
      {
        label: 'Question',
        value: `#${f.questionId}`,
        route: riRoute('question', f.questionId) ?? undefined,
      },
      { label: 'Interpretation', value: f.interpretation, empty: 'none recorded', wide: true },
      { label: 'Confidence', value: f.confidence, empty: 'not stated' },
      { label: 'Limits', value: f.limits, empty: 'not stated' },
      { label: 'Reopen when', value: f.reopenCondition, empty: 'not stated' },
      {
        label: 'Recommendation',
        value: f.recommendation,
        empty: 'none',
        aside: f.recommendation
          ? f.recommendationUsable
            ? 'usable'
            : 'not usable: it rests on unverified numbers or an unsettled evidence state'
          : undefined,
        testId: 'ri-finding-recommendation',
        wide: true,
      },
      { label: 'Recorded', value: utcStamp(f.createdAtUtc), aside: `by ${f.createdByActor}` },
      {
        label: 'Import candidate',
        value: f.importCandidateId ? `#${f.importCandidateId}` : null,
        route: f.importCandidateId
          ? (riRoute('importCandidate', f.importCandidateId) ?? undefined)
          : undefined,
        empty: 'not imported',
        hint: 'The ledger import this finding was accepted from.',
      },
      {
        label: 'Lineage',
        value: `#${f.lineageId}`,
        mono: true,
        hint: 'Every version of one finding shares a lineage.',
      },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const f = this.finding();
    if (!f) return [];
    const linkRows = this.links().data;
    return [
      {
        label: 'Verified numbers',
        value: this.verified().length,
        caption: `${ofTotal(this.verified().length, f.numbers.length)} bound to a computation`,
      },
      {
        label: 'Suppressed numbers',
        value: this.suppressed().length,
        caption: 'unverified — not used as evidence',
        tone: this.suppressed().length > 0 ? 'warn' : undefined,
      },
      {
        label: 'Open flags',
        value: this.openFlags(),
        caption: `of ${count(f.flags.length, 'flag')} raised`,
        tone: this.openFlags() > 0 ? 'bad' : undefined,
      },
      {
        label: 'Links',
        value: linkRows ? linkRows.length : null,
        caption: linkRows ? `${this.contradicting()} contradicting` : 'not read',
        tone: this.contradicting() > 0 ? 'bad' : undefined,
      },
      { label: 'Versions', value: f.versions.length, caption: `this is v${f.version}` },
    ];
  });

  readonly versionItems = computed<RkTimelineItem[]>(() => {
    const f = this.finding();
    if (!f) return [];
    return [...f.versions]
      .sort((a, b) => a.version - b.version)
      .map((v) => ({
        id: v.id,
        at: v.createdAtUtc,
        kind: `v${v.version}`,
        title: v.id === f.id ? 'This version' : `Finding #${v.id}`,
        state: riState('evidence', v.evidenceState),
        detail: v.isCurrent ? 'current' : 'earlier version',
        route: v.id === f.id ? undefined : (riRoute('finding', v.id) ?? undefined),
        routeText: v.id === f.id ? undefined : `Open v${v.version}`,
      }));
  });

  readonly relatedRows = computed<RiRelated[]>(() => {
    const f = this.finding();
    if (!f) return [];
    return relatedRows([
      related('question', f.questionId, 'the question it answers'),
      f.supersededByFindingId ? related('finding', f.supersededByFindingId, 'superseded by') : null,
      related('importCandidate', f.importCandidateId, 'imported from'),
      {
        kind: 'Dependencies',
        label: 'What depends on this',
        route: [INTEL, 'dependencies'],
        query: { kind: 'Finding', id: f.id },
      },
      {
        kind: 'Related work',
        label: 'Earlier work',
        route: [INTEL, 'related'],
        query: { subjectKind: 'finding', subjectId: f.id },
      },
      ...this.groups()
        .filter((g) => g.contradicts)
        .flatMap((g) =>
          g.items.map((r) => ({
            kind: 'Contradicted by',
            label: r.target.text,
            route: r.target.route,
          })),
        ),
    ]);
  });

  readonly hints = computed<RiHint[]>(() => {
    const f = this.finding();
    if (!f) return [];
    const out: RiHint[] = [];
    if (this.openFlags() > 0)
      out.push({
        tone: 'bad',
        text: `${count(this.openFlags(), 'open dependency flag')}: something it rests on changed. The flag clears on its own once re-checked.`,
      });
    if (this.contradicting() > 0)
      out.push({
        tone: 'bad',
        text: `${count(this.contradicting(), 'record')} contradict${this.contradicting() === 1 ? 's' : ''} this finding — kept beside it, never merged.`,
      });
    if (f.recommendation && !f.recommendationUsable)
      out.push({
        tone: 'warn',
        text: 'The recommendation is not usable: it rests on unverified numbers or an unsettled evidence state.',
      });
    if (this.suppressed().length > 0)
      out.push({
        tone: 'warn',
        text: `${count(this.suppressed().length, 'number')} could not be verified and ${this.suppressed().length === 1 ? 'is' : 'are'} excluded from the evidence.`,
      });
    if (!f.isCurrent)
      out.push({
        tone: 'neutral',
        text: 'An earlier version: read the current one for the standing answer.',
      });
    out.push({
      tone: 'info',
      text: `Evidence state ${evidenceLabel(f.evidenceState)}, assigned by the rules.`,
    });
    return out.slice(0, 3);
  });

  readonly provenance = computed<RiProvenance[]>(() => {
    const f = this.finding();
    if (!f) return [];
    const out: RiProvenance[] = [
      { key: 'record', label: `#${f.id}`, mono: true },
      { key: 'v', label: f.version, mono: true },
      { key: 'lineage', label: `#${f.lineageId}`, mono: true },
      { key: 'recorded', label: utcStamp(f.createdAtUtc) },
      { key: 'by', label: f.createdByActor },
    ];
    if (f.verifierReportId)
      out.push({ key: 'verifier', label: `#${f.verifierReportId}`, mono: true });
    return out;
  });

  readonly drawerTitle = computed(() => {
    switch (this.drawer()) {
      case 'computation':
        return `Computation #${this.computationId() ?? ''}`;
      case 'verifier':
        return `Verifier report #${this.finding()?.verifierReportId ?? ''}`;
      case 'supersede':
        return 'Supersede with a corrected version';
      default:
        return 'Details';
    }
  });

  readonly computationId = signal<number | null>(null);
  readonly computation = signal<PanelState<ResearchComputation>>(IDLE);
  readonly verifierOpen = signal(false);
  readonly verifier = signal<PanelState<ResearchVerifierReport>>(IDLE);

  readonly links = signal<PanelState<ResearchLink[]>>(IDLE);
  readonly groups = computed(() => relationGroups(this.links().data ?? [], 'Finding', this.id()));
  readonly graph = computed(() => linkGraph(this.groups(), `Finding #${this.id()}`));

  readonly pending = signal<Pending | null>(null);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);
  readonly typed = signal('');
  readonly draft = signal<SupersedeDraft | null>(null);
  /** Re-evaluated on every change detection pass: the draft object is edited in place by ngModel. */
  readonly supersedeProblems = () => {
    const d = this.draft();
    if (!d) return [];
    const p: string[] = [];
    const st = d.statement.trim();
    if (!st) p.push('Give the corrected statement.');
    if (st.length > 4000) p.push('The statement is longer than 4000 characters.');
    d.numbers.forEach((n, i) => {
      if (!n.label.trim()) p.push(`Number ${i + 1}: give a label.`);
      if (n.value === null || n.value === undefined || !Number.isFinite(Number(n.value)))
        p.push(`Number ${i + 1}: give a value.`);
    });
    return p;
  };

  readonly needsTyped = computed(() => {
    const p = this.pending();
    return p?.kind === 'dispose' && p.action === 'invalidate';
  });
  /** The confirm stays disabled until INVALIDATE is typed — with no error on opening. */
  readonly typedBlocked = computed(
    () => this.needsTyped() && !typedMatches(this.typed(), 'INVALIDATE'),
  );
  /** A problem only once something WRONG has been typed. */
  readonly dialogProblems = computed(() =>
    this.needsTyped() && this.typed().trim() !== '' && !typedMatches(this.typed(), 'INVALIDATE')
      ? ['Type INVALIDATE to confirm.']
      : [],
  );
  readonly dialogTitle = computed(() => {
    const p = this.pending();
    if (!p) return '';
    return p.kind === 'dispose'
      ? DISPOSE_TEXT[p.action].title
      : 'Supersede with the corrected version';
  });
  readonly dialogMessage = computed(() => {
    const p = this.pending();
    if (!p) return '';
    return p.kind === 'dispose'
      ? DISPOSE_TEXT[p.action].message
      : 'A new version is written and verified; this one stays readable as Superseded and its dependents are flagged.';
  });
  readonly dialogConfirm = computed(() => {
    const p = this.pending();
    return p?.kind === 'dispose' ? DISPOSE_TEXT[p.action].confirm : 'Supersede';
  });

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((m) => {
      const id = Number(m.get('id'));
      this.id.set(id);
      this.draft.set(null);
      this.computationId.set(null);
      this.verifierOpen.set(false);
      this.drawer.set(null);
      this.load();
      this.loadLinks();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const a = this.activity.changes('findings').subscribe(() => {
        if (!this.pending() && !this.draft()) this.load(true);
      });
      this.destroyRef.onDestroy(() => a.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  sha(v: string | null | undefined): string {
    return shortSha(v);
  }

  words(v: string | null | undefined): string {
    return enumWords(v);
  }

  relationLabel(r: string): string {
    return riState('linkRelation', r).label;
  }

  findingRoute(id: number) {
    return riRoute('finding', id);
  }

  /** A number's value with its unit, grouped (a raw JS number is never printed). */
  value(n: ResearchFindingNumber): string {
    return `${num(n.value)}${n.unit ? ` ${n.unit}` : ''}`;
  }

  /** When a link was recorded (the grouped view drops it; read it back from the link row). */
  linkedAt(linkId: number): string {
    return utcStamp(this.links().data?.find((l) => l.id === linkId)?.createdAtUtc);
  }

  refresh(): void {
    this.refreshError.set(null);
    this.load(true);
    this.loadLinks(true);
  }

  closeDrawer(): void {
    const was = this.drawer();
    this.drawer.set(null);
    if (was === 'computation') this.computationId.set(null);
    if (was === 'verifier') this.verifierOpen.set(false);
    if (was === 'supersede') this.draft.set(null);
  }

  keys(f: ResearchFinding): string[] {
    return (f.identityKeys ?? '').split(/\s+/).filter(Boolean);
  }

  pretty(v: unknown): string {
    return prettyJson(v) || '—';
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'Not a finding id.' });
      return;
    }
    this.loading.set(true);
    if (!quiet || !this.finding()) this.state.set(LOADING);
    this.api.finding(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The finding could not be read.');
        if (quiet && s.status !== 'ready' && this.finding()) {
          this.refreshError.set(s.message ?? 'The finding could not be read.');
          return;
        }
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (quiet && this.finding()) {
          this.refreshError.set(failureState(e, 'The finding could not be read.').message ?? null);
          return;
        }
        this.state.set(failureState(e, 'The finding could not be read.'));
      },
    });
  }

  loadLinks(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) return;
    if (!quiet || !this.links().data) this.links.set(LOADING);
    this.api.links('Finding', id).subscribe({
      next: (r) => {
        const s = envelopeState(r, 'The links could not be read.');
        if (quiet && s.status !== 'ready' && s.status !== 'empty' && this.links().data) {
          this.refreshError.set(s.message ?? 'The links could not be read.');
          return;
        }
        this.links.set(s);
      },
      error: (e: unknown) => {
        if (quiet && this.links().data) {
          this.refreshError.set(failureState(e, 'The links could not be read.').message ?? null);
          return;
        }
        this.links.set(failureState(e, 'The links could not be read.'));
      },
    });
  }

  openComputation(id: number): void {
    this.computationId.set(id);
    this.drawer.set('computation');
    this.computation.set(LOADING);
    this.api.computation(id).subscribe({
      next: (r) => this.computation.set(envelopeState(r, 'The computation could not be read.')),
      error: (e: unknown) =>
        this.computation.set(failureState(e, 'The computation could not be read.')),
    });
  }

  openVerifier(id: number): void {
    this.verifierOpen.set(true);
    this.drawer.set('verifier');
    this.verifier.set(LOADING);
    this.api.verifierReport(id).subscribe({
      next: (r) => this.verifier.set(envelopeState(r, 'The verifier report could not be read.')),
      error: (e: unknown) =>
        this.verifier.set(failureState(e, 'The verifier report could not be read.')),
    });
  }

  startSupersede(f: ResearchFinding): void {
    this.draft.set({
      statement: f.statement,
      interpretation: f.interpretation ?? '',
      limits: f.limits ?? '',
      reopenCondition: f.reopenCondition ?? '',
      recommendation: f.recommendation ?? '',
      confidence: f.confidence ?? '',
      numbers: f.numbers
        .filter((n) => n.status !== 'Suppressed')
        .map((n) => ({
          label: n.label,
          value: n.value,
          unit: n.unit ?? '',
          reference: n.reference ?? (n.computationId ? `computation:${n.computationId}` : ''),
          population: n.population ?? '',
          role: (n.role === 'Calculated' ? 'Calculated' : 'Observed') as NumberRole,
        })),
    });
    this.drawer.set('supersede');
  }

  addNumber(): void {
    const d = this.draft();
    if (!d) return;
    this.draft.set({
      ...d,
      numbers: [
        ...d.numbers,
        { label: '', value: null, unit: '', reference: '', population: '', role: 'Observed' },
      ],
    });
  }

  removeNumber(i: number): void {
    const d = this.draft();
    if (!d) return;
    this.draft.set({ ...d, numbers: d.numbers.filter((_, k) => k !== i) });
  }

  reviewSupersede(): void {
    if (this.supersedeProblems().length) return;
    this.ask({ kind: 'supersede' });
  }

  ask(p: Pending): void {
    this.dialogError.set(null);
    this.typed.set('');
    this.pending.set(p);
  }

  closeDialog(): void {
    if (this.busy()) return;
    this.pending.set(null);
  }

  send(reason: string): void {
    const p = this.pending();
    const id = this.id();
    if (!p) return;
    this.busy.set(true);
    this.dialogError.set(null);
    if (p.kind === 'dispose') {
      this.api.disposeFinding(id, { action: p.action, reason }).subscribe({
        next: (r) =>
          this.answered(
            r,
            (state) => `Finding ${p.action}d; evidence state now ${evidenceLabel(state)}.`,
          ),
        error: (e: unknown) => this.failed(e),
      });
      return;
    }
    const d = this.draft();
    if (!d) return;
    const numbers: FindingNumberInput[] = d.numbers.map((n) => ({
      label: n.label.trim(),
      value: Number(n.value),
      unit: n.unit.trim() || null,
      reference: n.reference.trim() || null,
      population: n.population.trim() || null,
      role: n.role,
    }));
    const opt = (s: string) => s.trim() || null;
    this.api
      .supersedeFinding(id, {
        statement: d.statement.trim(),
        interpretation: opt(d.interpretation),
        scope: this.finding()?.scope ?? null,
        limits: opt(d.limits),
        reopenCondition: opt(d.reopenCondition),
        recommendation: opt(d.recommendation),
        confidence: opt(d.confidence),
        numbers,
        reason,
      })
      .subscribe({
        next: (r) =>
          this.answered(r, (newId) => {
            this.draft.set(null);
            this.drawer.set(null);
            void this.router.navigate(['/research-studio/intelligence/findings', newId]);
            return `Superseded: finding #${newId} is the current version.`;
          }),
        error: (e: unknown) => this.failed(e),
      });
  }

  private answered<T>(r: ResponseData<T>, done: (data: T) => string): void {
    this.busy.set(false);
    if (r.responseCode === AuthResponseCode.ApprovalPending) {
      this.pending.set(null);
      this.notice.set({
        tone: 'warn',
        text: r.message ?? 'Sent for a second approver; nothing changed yet.',
      });
      return;
    }
    if (!r.status || r.data === null) {
      this.dialogError.set(r.message ?? 'The change was refused.');
      return;
    }
    this.pending.set(null);
    this.notice.set({ tone: 'ok', text: done(r.data) });
    this.load(true);
  }

  private failed(e: unknown): void {
    this.busy.set(false);
    this.dialogError.set(writeFailure(e, 'The change was refused.').message);
  }
}
