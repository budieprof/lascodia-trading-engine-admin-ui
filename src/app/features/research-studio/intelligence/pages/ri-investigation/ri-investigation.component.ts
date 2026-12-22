import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { merge } from 'rxjs';

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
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
import {
  evidenceLabel,
  evidenceTone,
  linkTarget,
  prettyJson,
  type LinkTarget,
} from '../../model/ri-logic';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService } from '../../services/ri-api.service';
import type { ResearchInvestigationDetail } from '../../types/ri.types';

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
    DatePipe,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    RiTranscriptComponent,
    RiInvestigationInspectorComponent,
    RiTimelineComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Investigation #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>

    <app-rs-panel-state
      [state]="state()"
      emptyText="The engine returned nothing for this investigation."
      (retry)="load()"
    />

    @if (state().data; as d) {
      @let i = d.investigation;
      <section class="panel" aria-labelledby="ri-inv-h" data-testid="ri-investigation-summary">
        <div class="panel__head">
          <h3 id="ri-inv-h">{{ i.title }}</h3>
          <span class="pill" data-testid="ri-investigation-stage">{{ humanize(i.stage) }}</span>
        </div>
        <dl class="kv">
          <dt>Decision</dt>
          <dd>
            {{ i.decision }} <span class="muted small">(owner {{ i.decisionOwner }})</span>
          </dd>
          <dt>Outcome</dt>
          <dd>
            {{ i.outcome === 'None' ? 'Open' : humanize(i.outcome) }}
            @if (i.outcomeReason) {
              — {{ i.outcomeReason }}
            }
          </dd>
          <dt>Track · iteration</dt>
          <dd>{{ i.track }} · {{ i.iteration }}</dd>
          <dt>Priority · decision value</dt>
          <dd>
            {{ i.priority.toFixed(2) }} · {{ i.decisionValue.toFixed(2) }}
            @if (i.exploration) {
              <span class="pill tone-info">exploration</span>
            }
          </dd>
          @if (i.smallestTest) {
            <dt>Smallest test</dt>
            <dd>{{ i.smallestTest }}</dd>
          }
          <dt>Stop rule</dt>
          <dd>
            @for (l of lines(i.stopRule); track $index) {
              <div>{{ l }}</div>
            } @empty {
              <span class="muted">none declared</span>
            }
          </dd>
          <dt>Competing explanations</dt>
          <dd>
            @for (l of lines(i.competingExplanations); track $index) {
              <div>{{ l }}</div>
            } @empty {
              <span class="muted">none recorded</span>
            }
          </dd>
          <dt>Links</dt>
          <dd class="row" data-testid="ri-investigation-links">
            @for (l of links(); track l.text) {
              @if (l.route) {
                <a [routerLink]="l.route">{{ l.text }}</a>
              } @else {
                <span>{{ l.text }}</span>
              }
            }
          </dd>
          @if (i.lastFindingEvidenceState) {
            <dt>Last finding</dt>
            <dd [class]="'tone-' + evidenceTone(i.lastFindingEvidenceState)">
              {{ evidenceLabel(i.lastFindingEvidenceState) }}
            </dd>
          }
          <dt>Updated</dt>
          <dd>{{ i.updatedAtUtc | date: 'd MMM y, HH:mm' }}</dd>
        </dl>
      </section>

      <app-ri-investigation-inspector [detail]="d" />

      <app-ri-timeline [investigationId]="d.investigation.id" [refresh]="reads()" />

      <section class="panel" aria-labelledby="ri-inv-del">
        <h3 id="ri-inv-del">Deliverables</h3>
        @for (x of d.deliverables; track x.id) {
          <article class="panel" [attr.data-testid]="'ri-investigation-deliverable-' + x.id">
            <div class="panel__head">
              <h4>{{ humanize(x.kind) }} · {{ x.role }}</h4>
              <span class="small muted"
                >{{ x.atUtc | date: 'd MMM, HH:mm' }} · {{ x.promptVersion }}</span
              >
            </div>
            <app-ri-transcript [text]="x.summary" [allUntrusted]="true" />
            <p class="small">
              {{ x.claims }} claim(s) checked,
              <span [class.bad]="x.suppressedClaims > 0"
                >{{ x.suppressedClaims }} suppressed (unverified)</span
              >
              @if (x.agentRunId) {
                ·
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
          </article>
        } @empty {
          <p class="muted" role="status">No deliverables yet.</p>
        }
      </section>

      <section class="panel" aria-labelledby="ri-inv-crit">
        <h3 id="ri-inv-crit">Critic</h3>
        @if (d.critiques.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-investigation-critiques">
              <caption class="sr-only">
                Critic objections
              </caption>
              <thead>
                <tr>
                  <th scope="col">Kind</th>
                  <th scope="col">Objection</th>
                  <th scope="col">Status</th>
                  <th scope="col">Against the rules</th>
                </tr>
              </thead>
              <tbody>
                @for (c of d.critiques; track c.id) {
                  <tr>
                    <th scope="row">
                      {{ c.kind }}
                      @if (c.blocking) {
                        <span class="pill tone-bad">blocking</span>
                      }
                    </th>
                    <td class="clip">
                      {{ c.objection }}
                      @if (c.cheapestTest) {
                        <div class="small muted">Cheapest test: {{ c.cheapestTest }}</div>
                      }
                      @if (c.resolution) {
                        <div class="small">Resolution: {{ c.resolution }}</div>
                      }
                    </td>
                    <td>{{ c.status }}</td>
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
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="muted" role="status">No objections recorded.</p>
        }
      </section>

      <section class="panel" aria-labelledby="ri-inv-fc">
        <h3 id="ri-inv-fc">Director's forecasts vs actuals</h3>
        @if (forecasts().length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-investigation-forecasts">
              <caption class="sr-only">
                Forecasts against actuals
              </caption>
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
          <p class="muted" role="status">No forecasts.</p>
        }
      </section>

      <section class="panel" aria-labelledby="ri-inv-tr">
        <h3 id="ri-inv-tr">Triggers</h3>
        <ul class="plain">
          @for (t of d.triggers; track t.id) {
            <li>
              <strong>{{ humanize(t.kind) }}</strong> · {{ t.status }} — {{ t.summary }}
              <span class="small muted"
                >({{ t.subjectRef }}, {{ t.detectedAtUtc | date: 'd MMM, HH:mm' }})</span
              >
            </li>
          } @empty {
            <li class="muted">No triggers recorded.</li>
          }
        </ul>
      </section>

      <section class="panel" aria-labelledby="ri-inv-cr">
        <h3 id="ri-inv-cr">Confirmation requests</h3>
        <ul class="plain" data-testid="ri-investigation-confirmations">
          @for (c of d.confirmationRequests; track c.id) {
            <li>
              #{{ c.id }} · <strong>{{ c.status }}</strong> — {{ c.rationale }}
              @if (c.statusReason) {
                <span class="small muted">({{ c.statusReason }})</span>
              }
            </li>
          } @empty {
            <li class="muted">None.</li>
          }
        </ul>
        @if (d.childInvestigationIds.length) {
          <h4>Follow-up investigations</h4>
          <ul class="plain row">
            @for (c of d.childInvestigationIds; track c) {
              <li>
                <a [routerLink]="['/research-studio/intelligence/investigations', c]">#{{ c }}</a>
              </li>
            }
          </ul>
        }
      </section>
    }
  `,
})
export class RiInvestigationPageComponent implements OnInit {
  private readonly api = inject(RiAgentsApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly humanize = humanize;
  readonly evidenceLabel = evidenceLabel;
  readonly evidenceTone = evidenceTone;

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchInvestigationDetail>>(IDLE);
  readonly loading = signal(false);
  /** Counts the detail reads, so the embedded timeline re-reads with every push / poll / refresh. */
  readonly reads = signal(0);
  readonly forecasts = computed(() => (this.state().data?.forecasts ?? []).map(forecastRow));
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
