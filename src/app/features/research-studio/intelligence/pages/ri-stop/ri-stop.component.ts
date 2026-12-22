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

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';

import {
  REOPEN_DECISION_TONE,
  STOP_STATUS_TONE,
  conclusionView,
  documentRows,
  linkOf,
  refRoute,
  words,
} from '../../model/ri-stopping';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiStoppingApiService } from '../../services/ri-stopping-api.service';
import type { ResearchStop } from '../../types/ri-stopping.types';

/**
 * One stop (`GET stops/{id}`, intel.read; a hidden stop reads `-14` like a missing one). The SCIENTIFIC conclusion and the
 * narrowest claim the evidence supports, apart from the OPERATIONAL reason the work stopped (operational → "not assessed");
 * what remains open; the machine-readable reopening condition (`ri-reopen/1`) and its progress; the evidence version and
 * the last event; the remaining authority; what it depends on; and the stop's event log and reopen history — every event
 * evaluated against it, with its decision (reopened, not matching, out of scope, waiting for authority, progress,
 * invalidated). A stop reopens at most once, ever.
 */
@Component({
  selector: 'app-ri-stop',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RefreshButtonComponent, PanelStateComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Stop #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small"><a routerLink="/research-studio/intelligence/stops">All stops</a></p>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this stop."
    />
    @if (state().data; as d) {
      @let s = d.summary;
      @let c = conclusion()!;
      <section class="panel" aria-labelledby="ri-stop-h" data-testid="ri-stop-summary">
        <h3 id="ri-stop-h">
          {{ words(s.situation) }}
          <span
            class="pill"
            [class]="'pill tone-' + (statusTone[s.status] ?? 'muted')"
            data-testid="ri-stop-status"
            >{{ s.status }}</span
          >
          <span class="pill">{{ words(s.action) }}</span>
        </h3>
        <div class="row">
          <div class="panel col" data-testid="ri-stop-scientific">
            <h4>Scientific conclusion</h4>
            <p>
              <strong>{{ c.scientific }}</strong>
            </p>
            @if (c.narrowest) {
              <p data-testid="ri-stop-narrowest">Narrowest conclusion: {{ c.narrowest }}</p>
            } @else {
              <p class="small muted">
                Not assessed: the work stopped before the evidence was judged. This is not a
                rejection.
              </p>
            }
          </div>
          <div class="panel col" data-testid="ri-stop-operational">
            <h4>Why the work stopped</h4>
            @if (c.operational) {
              <p>
                <strong>{{ c.operational }}</strong>
              </p>
              @if (d.operationalDetail) {
                <p class="small">{{ d.operationalDetail }}</p>
              }
            } @else {
              <p>The evidence decided it (no operational interruption).</p>
            }
          </div>
        </div>
        <dl class="kv">
          <dt>Reopen when</dt>
          <dd data-testid="ri-stop-trigger-text">
            {{ words(s.triggerKind) }}: {{ s.triggerText }}
          </dd>
          <dt>Evidence version</dt>
          <dd>
            <code data-testid="ri-stop-evidence">{{ s.evidenceVersion }}</code>
          </dd>
          <dt>Last event</dt>
          <dd data-testid="ri-stop-last-event">
            {{ s.lastEventKey ?? 'none yet'
            }}{{ s.lastEventAtUtc ? ' · ' + s.lastEventAtUtc + ' UTC' : '' }}
          </dd>
          @if (d.pendingEventKey) {
            <dt>Waiting for authority</dt>
            <dd>
              {{ d.pendingEventKey }} met the condition; it reopens once an enabled, unpaused policy
              allows it.
            </dd>
          }
          <dt>Reopen history</dt>
          <dd data-testid="ri-stop-reopen">
            @if (s.reopenedByEventKey) {
              Reopened by <code>{{ s.reopenedByEventKey }}</code>
              @switch (link(s.reopenedInvestigationId, s.reopenedInvestigationLink)) {
                @case ('linked') {
                  →
                  <a
                    [routerLink]="[
                      '/research-studio/intelligence/investigations',
                      s.reopenedInvestigationId,
                    ]"
                    >investigation #{{ s.reopenedInvestigationId }}</a
                  >
                }
                @case ('withheld') {
                  →
                  <span class="muted" data-testid="ri-stop-reopened-withheld"
                    >an investigation hidden from you</span
                  >
                }
              }
            } @else if (d.supersededByStopId) {
              Superseded by
              <a [routerLink]="['/research-studio/intelligence/stops', d.supersededByStopId]"
                >stop #{{ d.supersededByStopId }}</a
              >
            } @else {
              Not reopened.
            }
          </dd>
          <dt>Links</dt>
          <dd class="row">
            @if (s.investigationId) {
              <a [routerLink]="['/research-studio/intelligence/investigations', s.investigationId]"
                >Investigation #{{ s.investigationId }}</a
              >
            }
            @if (s.questionId) {
              <a [routerLink]="['/research-studio/intelligence/questions', s.questionId]"
                >Question #{{ s.questionId }}</a
              >
            }
            @if (s.findingId) {
              <a [routerLink]="['/research-studio/intelligence/findings', s.findingId]"
                >Finding #{{ s.findingId }}</a
              >
            }
            @if (s.designRecordId) {
              <a [routerLink]="['/research-studio/intelligence/designs', s.designRecordId]"
                >Design #{{ s.designRecordId }}</a
              >
            }
          </dd>
          <dt>Recorded</dt>
          <dd>
            {{ s.stoppedAtUtc }} UTC by {{ d.recordedBy }} · rules {{ d.ruleVersion
            }}{{
              d.costAvoidedComputeSeconds !== null
                ? ' · ' + d.costAvoidedComputeSeconds + ' s compute avoided'
                : ''
            }}
          </dd>
        </dl>
      </section>

      <section class="panel" aria-labelledby="ri-stop-doc-h">
        <h3 id="ri-stop-doc-h">The reopening condition (machine-readable)</h3>
        <dl class="kv" data-testid="ri-stop-trigger">
          @for (r of trigger(); track r.key) {
            <dt>{{ r.key }}</dt>
            <dd>
              <code class="clip">{{ r.value }}</code>
            </dd>
          } @empty {
            <dt>Trigger</dt>
            <dd>—</dd>
          }
        </dl>
        @if (progress().length) {
          <h4>Progress towards it</h4>
          <dl class="kv" data-testid="ri-stop-progress">
            @for (r of progress(); track r.key) {
              <dt>{{ r.key }}</dt>
              <dd>
                <code class="clip">{{ r.value }}</code>
              </dd>
            }
          </dl>
        }
        @if (scope().length || open().length) {
          <h4>Scope and what remains open</h4>
          <dl class="kv">
            @for (r of scope(); track r.key) {
              <dt>scope · {{ r.key }}</dt>
              <dd>{{ r.value }}</dd>
            }
            @for (r of open(); track r.key) {
              <dt>open · {{ r.key }}</dt>
              <dd>{{ r.value }}</dd>
            }
          </dl>
        }
        @if (authority().length) {
          <h4>Remaining authority</h4>
          <dl class="kv">
            @for (r of authority(); track r.key) {
              <dt>{{ r.key }}</dt>
              <dd>{{ r.value }}</dd>
            }
          </dl>
        }
        @if (d.dependsOn.length) {
          <h4>Depends on</h4>
          <ul class="plain row" data-testid="ri-stop-depends">
            @for (ref of d.dependsOn; track ref) {
              <li>
                @if (route(ref); as r) {
                  <a [routerLink]="r">{{ ref }}</a>
                } @else {
                  <code>{{ ref }}</code>
                }
              </li>
            }
          </ul>
        }
        @if (facts().length) {
          <details>
            <summary>Facts the stop rests on</summary>
            <dl class="kv">
              @for (r of facts(); track r.key) {
                <dt>{{ r.key }}</dt>
                <dd>
                  <code class="clip">{{ r.value }}</code>
                </dd>
              }
            </dl>
          </details>
        }
      </section>

      <section class="panel" aria-labelledby="ri-stop-ev-h">
        <h3 id="ri-stop-ev-h">Event log</h3>
        @if (d.events.length) {
          <div
            class="tbl-wrap"
            tabindex="0"
            role="region"
            aria-label="Events evaluated against this stop"
          >
            <table class="tbl" data-testid="ri-stop-events">
              <caption class="sr-only">
                Every event evaluated against this stop · times in UTC
              </caption>
              <thead>
                <tr>
                  <th scope="col">Event</th>
                  <th scope="col">Kind · subject</th>
                  <th scope="col">Decision</th>
                  <th scope="col">Reason</th>
                  <th scope="col">Processed</th>
                </tr>
              </thead>
              <tbody>
                @for (e of d.events; track e.id) {
                  <tr [attr.data-testid]="'ri-stop-event-' + e.id">
                    <td>
                      <code>{{ e.eventKey }}</code>
                    </td>
                    <td>
                      {{ words(e.eventKind) }} · <code>{{ e.subjectRef }}</code>
                    </td>
                    <td>
                      <span
                        class="pill"
                        [class]="'pill tone-' + (decisionTone[e.decision] ?? 'muted')"
                        >{{ words(e.decision) }}</span
                      >
                      @switch (link(e.wokenInvestigationId, e.wokenInvestigationLink)) {
                        @case ('linked') {
                          <div class="small">
                            woke
                            <a
                              [routerLink]="[
                                '/research-studio/intelligence/investigations',
                                e.wokenInvestigationId,
                              ]"
                              >#{{ e.wokenInvestigationId }}</a
                            >
                          </div>
                        }
                        @case ('withheld') {
                          <div
                            class="small muted"
                            [attr.data-testid]="'ri-stop-woke-withheld-' + e.id"
                          >
                            woke an investigation hidden from you
                          </div>
                        }
                      }
                    </td>
                    <td class="small">{{ e.reason }}</td>
                    <td class="small">{{ e.processedAtUtc }} UTC</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small">No event has been evaluated against this stop yet.</p>
        }
      </section>
    }
  `,
})
export class RiStopPageComponent implements OnInit {
  private readonly api = inject(RiStoppingApiService);
  private readonly route$ = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly words = words;
  readonly statusTone = STOP_STATUS_TONE;
  readonly decisionTone = REOPEN_DECISION_TONE;
  readonly route = refRoute;
  readonly link = linkOf;
  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchStop>>(IDLE);
  readonly loading = signal(false);
  readonly conclusion = computed(() => {
    const d = this.state().data;
    return d ? conclusionView(d.summary) : null;
  });
  readonly trigger = computed(() => documentRows(this.state().data?.trigger));
  readonly progress = computed(() => documentRows(this.state().data?.triggerProgress));
  readonly scope = computed(() => documentRows(this.state().data?.scope));
  readonly open = computed(() => documentRows(this.state().data?.remainsOpen));
  readonly authority = computed(() => documentRows(this.state().data?.remainingAuthority));
  readonly facts = computed(() => documentRows(this.state().data?.facts));

  ngOnInit(): void {
    const sub = this.route$.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity
        .changes('stopping')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such stop id.' });
      return;
    }
    if (!quiet) this.state.set(LOADING);
    this.loading.set(true);
    this.api.stop(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The stop could not be read.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'The stop could not be read.'));
      },
    });
  }
}
