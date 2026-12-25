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
import { merge } from 'rxjs';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import {
  RK_TONES,
  RkChipComponent,
  RkPageShellComponent,
  RkSectionComponent,
  RkSkeletonComponent,
  RkStateComponent,
  RkTimelineComponent,
  count,
  healthState,
  ofTotal,
  progressState,
  utcStamp,
  type RkCrumb,
  type RkFact,
  type RkKpi,
  type RkState,
  type RkTimelineItem,
  type RkTone,
} from '@shared/components/research-kit';

import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { RiInvestigationInspectorComponent } from '../../components/ri-investigation-inspector/ri-investigation-inspector.component';
import { RiTimelineComponent } from '../../components/ri-timeline/ri-timeline.component';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import { forecastRow, humanize, jsonLines } from '../../model/ri-briefing';
import { severityText } from '../../model/ri-design';
import {
  evidenceLabel,
  evidenceTone,
  linkTarget,
  prettyJson,
  type LinkTarget,
} from '../../model/ri-logic';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService } from '../../services/ri-api.service';
import { INVESTIGATION_STAGES, type ResearchInvestigationDetail } from '../../types/ri.types';
import { CiBacklinkComponent } from '@features/strategy-intelligence/investigations/components/ci-backlink/ci-backlink.component';

/** A trigger's status as a kit state. */
function triggerState(status: string): RkState {
  return status === 'Pending'
    ? { tone: 'warn', label: 'Pending' }
    : status === 'Consumed'
      ? { tone: 'ok', label: 'Consumed' }
      : healthState(status);
}

/**
 * One investigation (engine wave B1 `GET investigations/{id}`): what the loop is deciding, its stop rule and smallest
 * test, the agents' deliverables (agent output, untrusted), the Critic's objections — a disagreement with the evidence
 * rules is shown, never hidden —, the Director's forecasts against what happened, the triggers that started it and any
 * confirmation request it raised; the RI-9 inspector (roadmap R1: alternatives, spend, unresolved objections, next
 * decision and the blind-then-challenge Critic passes). Read only: the loop never waits for an observer.
 */
@Component({
  selector: 'app-ri-investigation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    RefreshButtonComponent,
    RkChipComponent,
    RkPageShellComponent,
    RkSectionComponent,
    RkSkeletonComponent,
    RkStateComponent,
    RkTimelineComponent,
    RiTranscriptComponent,
    RiInvestigationInspectorComponent,
    RiTimelineComponent,
    CiBacklinkComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  styles: [
    `
      :host {
        display: block;
        font-size: 13px;
      }
      .pair {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 300px), 1fr));
        gap: 12px;
        align-items: start;
      }
      .push {
        margin-left: auto;
      }
      .deliv summary {
        cursor: pointer;
        list-style: none;
      }
      .deliv summary::-webkit-details-marker {
        display: none;
      }
      .deliv > details > summary::before {
        content: '▸';
        font-size: 11px;
        color: var(--text-secondary);
      }
      .deliv > details[open] > summary::before {
        content: '▾';
      }
      .stepper {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
        list-style: none;
        margin: 0;
        padding: 0;
        counter-reset: step;
      }
      .step {
        --c: var(--rk-hairline-strong);
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 3px 10px 3px 6px;
        border-radius: 999px;
        border: 1px solid var(--rk-hairline);
        font-size: 12px;
        color: var(--text-secondary);
        background: var(--rk-surface);
      }
      .step::before {
        counter-increment: step;
        content: counter(step);
        width: 16px;
        height: 16px;
        border-radius: 50%;
        display: inline-grid;
        place-items: center;
        font-size: 10px;
        font-weight: 700;
        color: var(--text-secondary);
        background: var(--rk-surface-sunken);
        border: 1px solid var(--rk-hairline);
      }
      .step.done {
        color: var(--text-primary);
      }
      .step.done::before {
        content: '✓';
        color: var(--rk-tone-ok);
        border-color: color-mix(in srgb, var(--rk-tone-ok) 40%, transparent);
      }
      .step.current {
        color: var(--rk-tone-info);
        font-weight: 650;
        border-color: var(--rk-tone-info);
        background: color-mix(in srgb, var(--rk-tone-info) var(--rk-tint), transparent);
      }
      .step.current::before {
        color: #fff;
        background: var(--rk-tone-info);
        border-color: var(--rk-tone-info);
      }
      .side {
        margin: 8px 0 0;
        font-size: 12.5px;
        color: var(--text-secondary);
      }
      .rules {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
        gap: 12px 20px;
      }
      .rule h4 {
        margin: 0 0 4px;
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .rule ul {
        margin: 0;
        padding: 0;
        list-style: none;
      }
      .rule li {
        margin: 2px 0;
        overflow-wrap: anywhere;
      }
      .deliv {
        padding: 6px 0;
        border-top: 1px solid var(--rk-hairline);
      }
      .deliv:first-child {
        border-top: 0;
        padding-top: 0;
      }
      .deliv__head {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px 8px;
        margin-bottom: 6px;
      }
      .deliv__head h4 {
        margin: 0;
        font-size: 13px;
        font-weight: 650;
      }
      .deliv__meta {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        margin: 6px 0 0;
        font-size: 12px;
        color: var(--text-secondary);
      }
      details {
        margin-top: 6px;
        font-size: 12.5px;
      }
      details > summary {
        color: var(--accent);
      }
      .links {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
      }
      .links li {
        display: flex;
        justify-content: space-between;
        gap: 8px;
        padding: 6px 0;
        border-top: 1px solid var(--rk-hairline);
        font-size: 13px;
      }
      .links li:first-child {
        border-top: 0;
      }
      .links .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .links a {
        color: var(--accent);
        text-decoration: none;
        font-weight: 600;
      }
      .links a:hover {
        text-decoration: underline;
      }
      .hints {
        list-style: none;
        margin: 0;
        padding: 0;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .hint {
        display: grid;
        grid-template-columns: 18px minmax(0, 1fr);
        gap: 6px;
        font-size: 12.5px;
        line-height: 1.45;
      }
      .hint__g {
        font-size: 9px;
        line-height: 18px;
        text-align: center;
      }
      .hint.t-ok .hint__g {
        color: var(--rk-tone-ok);
      }
      .hint.t-warn .hint__g {
        color: var(--rk-tone-warn);
      }
      .hint.t-bad .hint__g {
        color: var(--rk-tone-bad);
      }
      .hint.t-info .hint__g {
        color: var(--rk-tone-info);
      }
      .prov {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .cell-sub {
        margin-top: 2px;
        font-size: 12px;
        color: var(--text-secondary);
      }
      .chips {
        display: inline-flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .conf {
        list-style: none;
        margin: 0;
        padding: 0;
      }
      .conf li {
        display: flex;
        flex-wrap: wrap;
        gap: 6px 8px;
        align-items: baseline;
        padding: 6px 0;
        border-top: 1px solid var(--rk-hairline);
      }
      .conf li:first-child {
        border-top: 0;
      }
      .w-kind {
        width: 110px;
      }
      .w-obj {
        min-width: 220px;
      }
      .rk-table td:has(rk-chip) {
        white-space: nowrap;
      }
      td.clip {
        max-width: none;
      }
      .m0 {
        margin: 0;
      }
      .lede {
        margin: 4px 0 0;
        max-width: 92ch;
        color: var(--text-secondary);
      }
      .lede strong {
        color: var(--text-primary);
        font-weight: 600;
      }
      .follow .k {
        font-size: 10.5px;
        font-weight: 600;
        letter-spacing: 0.05em;
        text-transform: uppercase;
        color: var(--text-secondary);
      }
      .follow {
        margin: 10px 0 0;
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        align-items: center;
        font-size: 12.5px;
      }
    `,
  ],
  template: `
    @if (state().status === 'loading') {
      <div data-testid="rs-panel-loading">
        <rk-skeleton shape="kpis" [count]="6" label="Loading the investigation…" />
        <rk-skeleton shape="facts" [count]="8" />
      </div>
    } @else if (!state().data) {
      <div class="panel__head">
        <h2>Investigation #{{ id() }}</h2>
        <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
      </div>
      <rk-state
        [panel]="state()"
        emptyText="The engine returned nothing for this investigation."
        (retry)="load()"
      />
    }

    @if (state().data; as d) {
      @let i = d.investigation;
      <rk-page-shell
        [eyebrow]="'Investigation #' + i.id + ' · ' + i.track + ' track · iteration ' + i.iteration"
        [title]="i.title"
        [trail]="trail()"
        [facts]="facts()"
        [factColumns]="4"
        [kpis]="kpis()"
        kpiLabel="Investigation at a glance"
        [asOf]="readAt()"
        [source]="'engine record v' + i.version + ' · updated ' + stamp(i.updatedAtUtc)"
        [rail]="true"
        railLabel="Related records and what this means"
        testId="ri-investigation-summary"
      >
        <ng-container rkStatus>
          <span data-testid="ri-investigation-stage"
            ><rk-chip [state]="stageState()" [hint]="'Loop stage: ' + humanize(i.stage)"
          /></span>
          <rk-chip [state]="outcomeState()" />
          @if (i.lastFindingEvidenceState) {
            <rk-chip
              [tone]="rkTone(evidenceTone(i.lastFindingEvidenceState))"
              [label]="'Last finding: ' + evidenceLabel(i.lastFindingEvidenceState)"
            />
          }
          @if (i.exploration) {
            <rk-chip tone="info" label="Exploration" />
          }
        </ng-container>
        <ng-container rkActions>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </ng-container>
        <p rkLede class="lede">
          The loop decides <strong>{{ i.decision }}</strong> (owner {{ i.decisionOwner }}). Read
          only — research never waits for an observer; every action is the loop's own.
        </p>

        <div class="pair">
          <rk-section
            title="Where the loop is"
            [hint]="stageHint()"
            testId="ri-investigation-progress"
          >
            <ol class="stepper" aria-label="Loop stages">
              @for (st of path; track st; let k = $index) {
                <li
                  class="step"
                  [class.done]="k < stageIndex()"
                  [class.current]="k === stageIndex()"
                  [attr.aria-current]="k === stageIndex() ? 'step' : null"
                >
                  {{ humanize(st) }}
                </li>
              }
            </ol>
            @if (stageIndex() < 0) {
              <p class="side">
                Now <strong>{{ humanize(i.stage) }}</strong> — outside the main path (a wait, a
                confirmation or a stop).
              </p>
            }
          </rk-section>
          <rk-section title="What is being tested" hint="As the loop declared them before results.">
            <div class="rules">
              <div class="rule">
                <h4>Smallest test</h4>
                @if (i.smallestTest) {
                  <p class="m0">{{ i.smallestTest }}</p>
                } @else {
                  <p class="m0 muted">none declared</p>
                }
              </div>
              <div class="rule">
                <h4>Stop rule</h4>
                <ul>
                  @for (l of lines(i.stopRule); track $index) {
                    <li>{{ l }}</li>
                  } @empty {
                    <li class="muted">none declared</li>
                  }
                </ul>
              </div>
              <div class="rule">
                <h4>Competing explanations</h4>
                <ul>
                  @for (l of lines(i.competingExplanations); track $index) {
                    <li>{{ l }}</li>
                  } @empty {
                    <li class="muted">none recorded</li>
                  }
                </ul>
              </div>
            </div>
          </rk-section>
        </div>

        <app-ri-investigation-inspector [detail]="d" />

        <rk-section
          title="Critic"
          [count]="d.critiques.length"
          countNoun="objections"
          [tone]="blockingOpen() > 0 ? 'bad' : null"
          hint="Every objection is kept — a disagreement with the evidence rules is shown, never hidden."
          [flush]="d.critiques.length > 0"
        >
          @if (d.critiques.length) {
            <div
              class="rk-table-wrap"
              tabindex="0"
              role="region"
              aria-label="Critic objections table"
            >
              <table class="rk-table" data-testid="ri-investigation-critiques">
                <caption class="sr-only"> Critic objections </caption>
                <thead>
                  <tr>
                    <th scope="col" class="w-kind">Kind</th>
                    <th scope="col" class="w-obj">Objection</th>
                    <th scope="col" class="num">Severity</th>
                    <th scope="col">Status</th>
                    <th scope="col">Against the rules</th>
                    <th scope="col">Raised (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  @for (c of d.critiques; track c.id) {
                    <tr>
                      <th scope="row">
                        {{ c.kind }}
                        @if (c.blocking) {
                          <div><rk-chip tone="bad" label="blocking" size="sm" /></div>
                        }
                      </th>
                      <td class="clip">
                        {{ c.objection }}
                        @if (c.evidence) {
                          <div class="cell-sub">Evidence: {{ c.evidence }}</div>
                        }
                        @if (c.cheapestTest) {
                          <div class="cell-sub">Cheapest test: {{ c.cheapestTest }}</div>
                        }
                        @if (c.resolution) {
                          <div class="cell-sub">Resolution: {{ c.resolution }}</div>
                        }
                        @if (c.findingId) {
                          <div class="cell-sub">
                            On
                            <a
                              [routerLink]="['/research-studio/intelligence/findings', c.findingId]"
                              >finding #{{ c.findingId }}</a
                            >
                          </div>
                        }
                      </td>
                      <td [attr.data-testid]="'ri-investigation-severity-' + c.id">
                        {{ c.severity }} · {{ severityText(c.severity, c.severityLabel) }}
                      </td>
                      <td><rk-chip [state]="critiqueState(c.status)" size="sm" /></td>
                      <td [attr.data-testid]="'ri-investigation-agreement-' + c.id">
                        @if (c.agreesWithRule === false) {
                          <strong class="tone-warn">Disagrees</strong> with
                          {{ evidenceLabel(c.ruleEvidenceState) }}
                          @if (c.disagreesWith) {
                            <span class="small muted">({{ c.disagreesWith }})</span>
                          }
                        } @else if (c.agreesWithRule) {
                          <span class="tone-ok">Agrees</span>
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td class="muted">
                        {{ stamp(c.createdAtUtc) }}
                        @if (c.resolvedAtUtc) {
                          <div class="cell-sub">resolved {{ stamp(c.resolvedAtUtc) }}</div>
                        }
                      </td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <rk-state
              status="empty"
              [compact]="true"
              title="No objections recorded"
              message="The Critic records one when it challenges a step."
            />
          }
        </rk-section>

        <rk-section
          title="Deliverables"
          [count]="d.deliverables.length"
          countNoun="deliverables"
          hint="What each agent handed in. Open one for its output (untrusted text), payload and the engine's verification; claims the engine could not verify are suppressed."
        >
          @for (x of d.deliverables; track x.id) {
            <article class="deliv" [attr.data-testid]="'ri-investigation-deliverable-' + x.id">
              <details>
                <summary class="deliv__head">
                  <h4>{{ humanize(x.kind) }}</h4>
                  <rk-chip kind="fact" key="role" [label]="x.role" size="sm" />
                  <rk-chip
                    [tone]="x.suppressedClaims > 0 ? 'warn' : 'ok'"
                    [label]="x.claims - x.suppressedClaims + ' of ' + x.claims + ' claims verified'"
                    size="sm"
                  />
                  @if (x.suppressedClaims > 0) {
                    <span class="bad small">{{ x.suppressedClaims }} suppressed (unverified)</span>
                  }
                  <span class="muted small push">{{ stamp(x.atUtc) }}</span>
                </summary>
                <app-ri-transcript [text]="x.summary" [allUntrusted]="true" />
                <p class="deliv__meta">
                  <rk-chip
                    kind="fact"
                    key="prompt"
                    [label]="x.promptVersion"
                    [mono]="true"
                    size="sm"
                  />
                  @if (x.agentRunId) {
                    <a [routerLink]="['/research-studio/intelligence/agents', x.agentRunId]"
                      >run #{{ x.agentRunId }}</a
                    >
                  }
                </p>
                @if (x.payload) {
                  <details>
                    <summary>Payload (agent output — untrusted)</summary>
                    <pre class="pre untrusted">{{ pretty(x.payload) }}</pre>
                  </details>
                }
                @if (x.verification) {
                  <details>
                    <summary>Verification (engine)</summary>
                    <pre class="pre">{{ pretty(x.verification) }}</pre>
                  </details>
                }
              </details>
            </article>
          } @empty {
            <rk-state
              status="empty"
              [compact]="true"
              title="No deliverables yet"
              message="An agent hands one in when its step ends."
            />
          }
        </rk-section>

        <rk-section
          title="Director's forecasts vs actuals"
          [count]="d.forecasts.length"
          countNoun="forecasts"
          hint="Forecast → actual, per ranking. A forecast is scored once its investigation spends."
          [flush]="forecasts().length > 0"
        >
          @if (forecasts().length) {
            <div class="rk-table-wrap" tabindex="0" role="region" aria-label="Forecasts table">
              <table class="rk-table" data-testid="ri-investigation-forecasts">
                <caption class="sr-only"> Forecasts against actuals </caption>
                <thead>
                  <tr>
                    <th scope="col">Rank</th>
                    <th scope="col">Compute</th>
                    <th scope="col">Tokens</th>
                    <th scope="col">Exposure buckets</th>
                    <th scope="col">Decision change</th>
                    <th scope="col">Score</th>
                  </tr>
                </thead>
                <tbody>
                  @for (f of forecasts(); track f.id) {
                    <tr>
                      <th scope="row">{{ f.rank }}</th>
                      <td>{{ f.compute }}</td>
                      <td>{{ f.tokens }}</td>
                      <td>{{ f.buckets }}</td>
                      <td>{{ f.decisionChange }}</td>
                      <td>{{ f.error }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          } @else {
            <rk-state
              status="empty"
              [compact]="true"
              title="No forecasts"
              message="The Director forecasts when it ranks this investigation."
            />
          }
        </rk-section>

        <app-ri-timeline [investigationId]="d.investigation.id" [refresh]="reads()" />

        <div class="pair">
          <rk-section
            title="Triggers"
            [count]="d.triggers.length"
            countNoun="triggers"
            hint="What started or re-opened this investigation, in the engine's order."
          >
            <rk-timeline [items]="triggerItems()" emptyText="No triggers recorded." />
          </rk-section>
          <rk-section
            title="Confirmation requests"
            [count]="d.confirmationRequests.length"
            countNoun="requests"
            hint="A candidate the loop wants confirmed on fresh history."
          >
            <ul class="conf" data-testid="ri-investigation-confirmations">
              @for (c of d.confirmationRequests; track c.id) {
                <li>
                  <strong>#{{ c.id }}</strong>
                  <rk-chip [state]="confirmationState(c.status)" [label]="c.status" size="sm" />
                  <span>{{ c.rationale }}</span>
                  @if (c.statusReason) {
                    <span class="small muted">({{ c.statusReason }})</span>
                  }
                  <span class="small muted">{{ stamp(c.createdAtUtc) }}</span>
                </li>
              } @empty {
                <li class="muted">None.</li>
              }
            </ul>
            @if (d.childInvestigationIds.length) {
              <p class="follow">
                <span class="k">Follow-up investigations</span>
                @for (c of d.childInvestigationIds; track c) {
                  <rk-chip
                    kind="fact"
                    [label]="'#' + c"
                    [route]="['/research-studio/intelligence/investigations', c]"
                  />
                }
              </p>
            }
          </rk-section>
        </div>

        <ng-container rkRail>
          <!-- UX gaps 2026-12-23: the SX-6 investigations tied to this one (nothing when none / no smx.read). -->
          <ci-backlink [researchInvestigationId]="d.investigation.id" />
          <rk-section title="Related records" [count]="links().length" countNoun="links">
            <ul class="links" data-testid="ri-investigation-links">
              @for (l of links(); track l.text) {
                <li>
                  <span class="k">{{ linkKind(l.text) }}</span>
                  @if (l.route) {
                    <a [routerLink]="l.route" [attr.aria-label]="l.text">{{ linkId(l.text) }}</a>
                  } @else {
                    <span>{{ linkId(l.text) }}</span>
                  }
                </li>
              } @empty {
                <li class="muted">No related record.</li>
              }
            </ul>
          </rk-section>

          <rk-section
            title="What this means"
            hint="Read from this record only; the loop acts on its own."
            testId="ri-investigation-hints"
          >
            <ul class="hints">
              @for (h of hints(); track $index) {
                <li class="hint" [class]="'hint t-' + h.tone">
                  <span class="hint__g" aria-hidden="true">{{ glyph(h.tone) }}</span>
                  <span>{{ h.text }}</span>
                </li>
              }
            </ul>
          </rk-section>

          <rk-section title="Provenance">
            <div class="prov">
              <rk-chip kind="fact" key="record" [label]="'#' + i.id" [mono]="true" />
              <rk-chip kind="fact" key="v" [label]="i.version" [mono]="true" />
              <rk-chip kind="fact" key="created" [label]="stamp(i.createdAtUtc)" />
              <rk-chip kind="fact" key="updated" [label]="stamp(i.updatedAtUtc)" />
              @if (i.closedAtUtc) {
                <rk-chip kind="fact" key="closed" [label]="stamp(i.closedAtUtc)" />
              }
            </div>
          </rk-section>
        </ng-container>
      </rk-page-shell>
    }
  `,
})
export class RiInvestigationPageComponent implements OnInit {
  private readonly api = inject(RiAgentsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly humanize = humanize;
  readonly severityText = severityText;
  readonly evidenceLabel = evidenceLabel;
  readonly evidenceTone = evidenceTone;

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchInvestigationDetail>>(IDLE);
  readonly loading = signal(false);
  /** Counts the detail reads, so the embedded timeline re-reads with every push / poll / refresh. */
  readonly reads = signal(0);
  readonly forecasts = computed(() => (this.state().data?.forecasts ?? []).map(forecastRow));
  /** When this page last read the record (the browser's clock at the answer). */
  readonly readAt = signal<string | null | undefined>(undefined);

  /** The loop's main path (INVESTIGATION_STAGES without its side states) — for the "where is it" stepper. */
  readonly path: readonly string[] = INVESTIGATION_STAGES.filter(
    (s) =>
      !(['Waiting', 'AwaitingAutonomy', 'ConfirmationRequested', 'Stopped'] as string[]).includes(
        s,
      ),
  );
  readonly stageIndex = computed(() => {
    const st = this.state().data?.investigation.stage;
    return st ? (this.path as readonly string[]).indexOf(st) : -1;
  });
  readonly stageState = computed<RkState>(() =>
    progressState(this.state().data?.investigation.stage ?? null),
  );
  readonly outcomeState = computed<RkState>(() => {
    const i = this.state().data?.investigation;
    if (!i || i.outcome === 'None') return { tone: 'warn', label: 'Outcome: open' };
    return {
      tone: i.outcome === 'Failed' ? 'bad' : 'neutral',
      label: `Outcome: ${humanize(i.outcome)}`,
      hint: i.outcomeReason ?? undefined,
    };
  });
  readonly stageHint = computed(() => {
    const i = this.state().data?.investigation;
    if (!i) return null;
    const k = this.stageIndex();
    return k >= 0
      ? `Step ${k + 1} of ${this.path.length} on the loop's main path · updated ${utcStamp(i.updatedAtUtc)}`
      : `Off the main path · updated ${utcStamp(i.updatedAtUtc)}`;
  });

  readonly openCritiques = computed(
    () => (this.state().data?.critiques ?? []).filter((c) => c.status === 'Open').length,
  );
  readonly blockingOpen = computed(
    () =>
      (this.state().data?.critiques ?? []).filter((c) => c.blocking && c.status === 'Open').length,
  );

  /** Related records as a trail: programme › question › parent › this investigation (only ids the record names). */
  readonly trail = computed<RkCrumb[]>(() => {
    const i = this.state().data?.investigation;
    if (!i) return [];
    const out: RkCrumb[] = [
      { label: 'Research Intelligence', route: '/research-studio/intelligence' },
    ];
    if (i.programmeId)
      out.push({
        kind: 'Programme',
        label: `#${i.programmeId}`,
        route: ['/research-studio/intelligence/programmes', i.programmeId],
      });
    if (i.questionId)
      out.push({
        kind: 'Question',
        label: `#${i.questionId}`,
        route: ['/research-studio/intelligence/questions', i.questionId],
      });
    if (i.parentInvestigationId)
      out.push({
        kind: 'Parent investigation',
        label: `#${i.parentInvestigationId}`,
        route: ['/research-studio/intelligence/investigations', i.parentInvestigationId],
      });
    out.push({ kind: 'Investigation', label: `#${i.id}` });
    return out;
  });

  readonly facts = computed<RkFact[]>(() => {
    const i = this.state().data?.investigation;
    if (!i) return [];
    return [
      { label: 'Decision', value: i.decision, aside: `owner ${i.decisionOwner}`, wide: true },
      {
        label: 'Outcome',
        value: i.outcome === 'None' ? 'Open' : humanize(i.outcome),
        aside: i.outcomeReason ?? undefined,
      },
      { label: 'Track · iteration', value: `${i.track} · ${i.iteration}` },
      {
        label: 'Priority',
        value: i.priority.toFixed(2),
        hint: "The Director's ranking score (higher runs first).",
      },
      {
        label: 'Decision value',
        value: i.decisionValue.toFixed(2),
        aside: i.exploration ? 'exploration' : undefined,
        hint: 'How much the answer could change the decision.',
      },
      {
        label: 'Mandate',
        value: i.mandateId ? `#${i.mandateId}` : null,
        route: i.mandateId ? ['/research-studio/intelligence/mandates', i.mandateId] : undefined,
        empty: 'none',
      },
      {
        label: 'Active run',
        value: i.activeRunId ? `#${i.activeRunId}` : null,
        aside: i.activeRole ?? undefined,
        route: i.activeRunId ? ['/research-studio/intelligence/agents', i.activeRunId] : undefined,
        empty: 'none running',
      },
      { label: 'Updated', value: utcStamp(i.updatedAtUtc) },
      { label: 'Created', value: utcStamp(i.createdAtUtc) },
    ];
  });

  readonly kpis = computed<RkKpi[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const claims = d.deliverables.reduce((n, x) => n + x.claims, 0);
    const suppressed = d.deliverables.reduce((n, x) => n + x.suppressedClaims, 0);
    const scored = d.forecasts.filter((f) => f.scoredAtUtc !== null).length;
    const pendingTriggers = d.triggers.filter((t) => t.status === 'Pending').length;
    const openConfirm = d.confirmationRequests.filter((c) => c.status === 'Requested').length;
    const disagreements = d.critiques.filter((c) => c.agreesWithRule === false).length;
    return [
      {
        label: 'Deliverables',
        value: d.deliverables.length,
        caption: `${count(claims, 'claim')} checked`,
      },
      {
        label: 'Claims suppressed',
        value: suppressed,
        caption: `${ofTotal(suppressed, claims)} — unverified, not used`,
        tone: suppressed > 0 ? 'warn' : undefined,
      },
      {
        label: 'Open Critic objections',
        value: this.openCritiques(),
        caption: `${this.blockingOpen()} blocking of ${d.critiques.length} on this record — the register below may hold more`,
        tone: this.blockingOpen() > 0 ? 'bad' : undefined,
        testId: 'ri-investigation-kpi-objections',
      },
      {
        label: 'Rule disagreements',
        value: disagreements,
        caption: 'Critic vs the evidence rules',
        tone: disagreements > 0 ? 'warn' : undefined,
      },
      {
        label: 'Forecasts scored',
        value: d.forecasts.length ? `${scored}/${d.forecasts.length}` : 0,
        caption: d.forecasts.length ? 'scored / made' : 'none made yet',
      },
      {
        label: 'Triggers',
        value: d.triggers.length,
        caption: `${pendingTriggers} pending`,
      },
      {
        label: 'Confirmations',
        value: d.confirmationRequests.length,
        caption: `${openConfirm} awaiting an answer`,
        tone: openConfirm > 0 ? 'info' : undefined,
      },
      {
        label: 'Follow-ups',
        value: d.childInvestigationIds.length,
        unit: d.childInvestigationIds.length === 1 ? 'investigation' : 'investigations',
      },
    ];
  });

  readonly triggerItems = computed<RkTimelineItem[]>(() =>
    (this.state().data?.triggers ?? []).map((t) => ({
      id: t.id,
      at: t.detectedAtUtc,
      kind: humanize(t.kind),
      title: t.summary,
      state: triggerState(t.status),
      detail: `${t.subjectRef}${t.statusReason ? ` · ${t.statusReason}` : ''}${
        t.consumedAtUtc ? ` · consumed ${utcStamp(t.consumedAtUtc)}` : ''
      }`,
      route: t.programmeId
        ? ['/research-studio/intelligence/programmes', t.programmeId]
        : undefined,
      routeText: t.programmeId ? `Programme #${t.programmeId}` : undefined,
    })),
  );

  /** Plain-words reading of the record (only from what it says; never "unblocked" — the register is the authority). */
  readonly hints = computed<{ tone: RkTone; text: string }[]>(() => {
    const d = this.state().data;
    if (!d) return [];
    const i = d.investigation;
    const out: { tone: RkTone; text: string }[] = [];
    if (i.outcome === 'None')
      out.push({
        tone: 'info',
        text: `Open at ${humanize(i.stage).toLowerCase()}. The loop decides on its own; nothing here waits for you.`,
      });
    else
      out.push({
        tone: 'neutral',
        text: `Concluded: ${humanize(i.outcome)}${i.outcomeReason ? ` — ${i.outcomeReason}` : ''}.`,
      });
    const blocking = this.blockingOpen();
    if (blocking > 0)
      out.push({
        tone: 'bad',
        text: `${count(blocking, 'blocking Critic objection')} on this record ${blocking === 1 ? 'is' : 'are'} open. The objection register is the authority on what holds the action.`,
      });
    const suppressed = d.deliverables.reduce((n, x) => n + x.suppressedClaims, 0);
    if (suppressed > 0)
      out.push({
        tone: 'warn',
        text: `${count(suppressed, 'claim')} could not be verified and ${suppressed === 1 ? 'was' : 'were'} suppressed — not used as evidence.`,
      });
    const dis = d.critiques.filter((c) => c.agreesWithRule === false).length;
    if (dis > 0)
      out.push({
        tone: 'warn',
        text: `The Critic disagrees with the evidence rule on ${count(dis, 'objection')}; kept on record, not hidden.`,
      });
    const req = d.confirmationRequests.filter((c) => c.status === 'Requested');
    if (req.length)
      out.push({
        tone: 'info',
        text: `Confirmation on fresh history requested (${req.map((c) => `#${c.id}`).join(', ')}).`,
      });
    if (i.lastFindingId)
      out.push({
        tone: 'neutral',
        text: `Latest finding #${i.lastFindingId}: ${evidenceLabel(i.lastFindingEvidenceState)}.`,
      });
    // Owner 2026-12-22: at most three hints, the most consequential first (the order above).
    return out.slice(0, 3);
  });
  readonly links = computed(() => {
    const i = this.state().data?.investigation;
    if (!i) return [];
    const out: LinkTarget[] = [];
    if (i.questionId) out.push(linkTarget('question', i.questionId));
    if (i.programmeId) out.push(linkTarget('programme', i.programmeId));
    if (i.mandateId) out.push(linkTarget('mandate', i.mandateId));
    if (i.activeRunId)
      out.push({
        ...linkTarget('run', i.activeRunId),
        text: `Active run #${i.activeRunId}${i.activeRole ? ` (${i.activeRole})` : ''}`,
      });
    if (i.lastFindingId) out.push(linkTarget('finding', i.lastFindingId));
    if (i.retestOfFindingId)
      out.push({
        ...linkTarget('finding', i.retestOfFindingId),
        text: `Re-test of finding #${i.retestOfFindingId}`,
      });
    if (i.parentInvestigationId)
      out.push({
        ...linkTarget('investigation', i.parentInvestigationId),
        text: `Parent investigation #${i.parentInvestigationId}`,
      });
    return out;
  });

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      // Agent runs, and the loop's investigation / critique / design / Critic kinds (the RI-9 inspector re-reads with it).
      const t = merge(
        this.activity.changes('agents'),
        this.activity.changes('design'),
        this.activity.changes('stopping'),
      ).subscribe(() => {
        if (!this.loading()) this.load(true);
      });
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  stamp(iso: string | null | undefined): string {
    return utcStamp(iso);
  }

  glyph(t: RkTone): string {
    return RK_TONES[t].glyph;
  }

  /** The RI area's tone words in the kit's tones (`muted` reads neutral). */
  rkTone(t: string): RkTone {
    return t === 'muted' ? 'neutral' : (t as RkTone);
  }

  critiqueState(status: string): RkState {
    switch (status) {
      case 'Open':
        return { tone: 'warn', label: 'Open' };
      case 'Resolved':
        return { tone: 'ok', label: 'Resolved' };
      case 'Upheld':
        return { tone: 'bad', label: 'Upheld' };
      default:
        return { tone: 'neutral', label: status };
    }
  }

  confirmationState(status: string): RkState {
    return status === 'Requested'
      ? { tone: 'info', label: status }
      : status === 'Accepted'
        ? { tone: 'ok', label: status }
        : { tone: 'neutral', label: status };
  }

  /** "Active run #77 (Analyst)" → "#77 (Analyst)" (the kind is the row's label). */
  linkId(text: string): string {
    const k = text.indexOf('#');
    return k >= 0 ? text.slice(k) : text;
  }

  /** "Question #41" → "Question"; "Active run #77 (Analyst)" → "Active run". */
  linkKind(text: string): string {
    return text.replace(/\s*#.*$/, '').replace(/^Re-test of finding$/, 'Re-test of');
  }

  lines(v: unknown): string[] {
    return jsonLines(v);
  }

  pretty(v: unknown): string {
    return prettyJson(v);
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such investigation id.' });
      return;
    }
    this.loading.set(true);
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.api.investigation(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The investigation could not be read.');
        if (quiet && s.status !== 'ready' && this.state().data) return;
        this.state.set(s);
        this.readAt.set(new Date().toISOString());
        this.reads.update((n) => n + 1);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (quiet && this.state().data) return;
        this.state.set(failureState(e, 'The investigation could not be read.'));
      },
    });
  }
}
