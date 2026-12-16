import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
  type WritableSignal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import type { Observable } from 'rxjs';

import type { PagedData, ResponseData } from '@core/api/api.types';
import { AuthService } from '@core/auth/auth.service';
import { AuthResponseCode } from '@core/auth/bff.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import { ReasonDialogComponent } from '../../../components/reason-dialog/reason-dialog.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  writeFailure,
  type PanelState,
} from '../../../model/panel-state';
import { RiPendingComponent } from '../../components/ri-pending/ri-pending.component';
import { evidenceLabel, evidenceTone, isRouteMissing } from '../../model/ri-logic';
import { relationGroups } from '../../model/ri-memory';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService, RiMemoryApiService } from '../../services/ri-api.service';
import type {
  ResearchFindingSummary,
  ResearchInvestigation,
  ResearchLink,
  ResearchQuestion,
} from '../../types/ri.types';

/**
 * One research question (engine wave A2): the decision it serves, competing explanations, the stop rule, the decision
 * rule declared before results, decision records (with dissent), where each planned thing went (plan lifecycle), its
 * findings, investigations (B1) and links. Closing is an optional human action (intel.review).
 */
@Component({
  selector: 'app-ri-question-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    ReasonDialogComponent,
    RiPendingComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <p class="small">
      <a routerLink="/research-studio/intelligence/findings">← Findings and questions</a>
    </p>

    @if (notice(); as n) {
      <p
        class="notice"
        [class]="'notice notice--' + n.tone"
        [attr.role]="n.tone === 'bad' ? 'alert' : 'status'"
        data-testid="ri-question-notice"
      >
        <span>{{ n.text }}</span>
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

    @if (pendingRoute()) {
      <app-ri-pending detail="questions are not published yet." waitsOn="feat/ri-a2" />
    } @else {
      <app-rs-panel-state [state]="state()" (retry)="load()" />
    }

    @if (question(); as x) {
      <section class="panel" aria-labelledby="ri-question-h" data-testid="ri-question-main">
        <div class="panel__head">
          <h2 id="ri-question-h">Question #{{ x.id }}: {{ x.title }}</h2>
          <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
        </div>
        <dl class="kv">
          <dt>Decision it serves</dt>
          <dd>{{ x.decision }}</dd>
          <dt>Decision owner</dt>
          <dd>{{ x.decisionOwner }}</dd>
          <dt>Status</dt>
          <dd data-testid="ri-question-status">
            {{ x.status }}
            @if (x.closedReason) {
              — {{ x.closedReason }} ({{ x.closedAtUtc | date: 'd MMM y' }})
            }
          </dd>
          <dt>Priority</dt>
          <dd>{{ x.priority }}</dd>
          <dt>Programme</dt>
          <dd>
            @if (x.programmeId) {
              <a [routerLink]="['/research-studio/intelligence/programmes', x.programmeId]"
                >programme #{{ x.programmeId }}</a
              >
            } @else {
              —
            }
          </dd>
          <dt>Stop rule</dt>
          <dd>{{ x.stopRule ?? '—' }}</dd>
          <dt>Created</dt>
          <dd>{{ x.createdAtUtc | date: 'd MMM y, HH:mm' }} by {{ x.createdByActor }}</dd>
          <dt>Identity keys</dt>
          <dd data-testid="ri-question-keys">
            @for (k of keys(x); track k) {
              <a
                class="pill"
                routerLink="/research-studio/intelligence/findings"
                [queryParams]="{ q: k }"
                >{{ k }}</a
              >
              {{ ' ' }}
            } @empty {
              —
            }
          </dd>
        </dl>
        <h3>Competing explanations</h3>
        <ul>
          @for (c of x.competingExplanations; track c) {
            <li>{{ c }}</li>
          } @empty {
            <li class="muted">None recorded.</li>
          }
        </ul>
      </section>

      <section class="panel" aria-labelledby="ri-question-rule-h" data-testid="ri-question-rule">
        <h3 id="ri-question-rule-h">Decision rule</h3>
        @if (x.decisionRule; as r) {
          <p>
            Combine: <strong>{{ r.combine }}</strong> ·
            @if (r.declaredBeforeResults) {
              <span class="tone-ok">declared before results</span>
              @if (x.decisionRuleDeclaredAtUtc) {
                ({{ x.decisionRuleDeclaredAtUtc | date: 'd MMM y, HH:mm' }})
              }
            } @else {
              <span class="tone-warn">NOT declared before results — findings stay exploratory</span>
            }
            @if (r.source) {
              · source <code>{{ r.source }}</code>
            }
          </p>
          <ul>
            @for (c of r.criteria; track c.label) {
              <li>
                <code>{{ c.label }} {{ c.op }} {{ c.threshold }}</code>
                @if (c.description) {
                  — {{ c.description }}
                }
              </li>
            }
          </ul>
        } @else {
          <p class="muted">
            No decision rule declared: findings of this question can only be exploratory.
          </p>
        }
      </section>

      <section class="panel" aria-labelledby="ri-question-dec-h">
        <h3 id="ri-question-dec-h">Decisions</h3>
        @if (x.decisions.length) {
          <div class="tbl-wrap">
            <table class="tbl" data-testid="ri-question-decisions">
              <caption class="sr-only">
                Decision records
              </caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Decision</th>
                  <th scope="col">Stage</th>
                  <th scope="col">By</th>
                  <th scope="col">Reason and dissent</th>
                </tr>
              </thead>
              <tbody>
                @for (d of x.decisions; track d.id) {
                  <tr>
                    <th scope="row">{{ d.sequence }}</th>
                    <td>
                      {{ d.decision }}
                      @if (d.subject) {
                        <span class="muted small">({{ d.subject }})</span>
                      }
                    </td>
                    <td>{{ d.stage }}</td>
                    <td>
                      {{ d.decidedBy }}
                      <div class="small muted">{{ d.atUtc | date: 'd MMM y' }}</div>
                    </td>
                    <td class="small">
                      {{ d.reason ?? '—' }}
                      @if (d.dissent?.length) {
                        <div class="tone-warn">Dissent: {{ d.dissent!.join('; ') }}</div>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="muted">No decisions recorded yet.</p>
        }
        <h3>Plan lifecycle</h3>
        @if (x.planLifecycle.length) {
          <ul class="plain" data-testid="ri-question-plan">
            @for (pl of x.planLifecycle; track pl.subject) {
              <li>
                <strong>{{ pl.subject }}</strong>: {{ pl.stages.join(' → ') }} →
                <strong>{{ pl.final }}</strong>
              </li>
            }
          </ul>
        } @else {
          <p class="muted">Nothing planned yet.</p>
        }
      </section>

      <section class="panel" aria-labelledby="ri-question-f-h">
        <h3 id="ri-question-f-h">Findings ({{ x.findingCount }})</h3>
        @if (findingsPending()) {
          <app-ri-pending detail="findings are not published yet." waitsOn="feat/ri-a2" />
        } @else {
          <app-rs-panel-state
            [state]="findings()"
            emptyText="No findings yet."
            (retry)="loadFindings()"
          />
        }
        @if (findings().data?.data?.length) {
          <ul class="plain" data-testid="ri-question-findings">
            @for (f of findings().data!.data; track f.id) {
              <li>
                <a [routerLink]="['/research-studio/intelligence/findings', f.id]">#{{ f.id }}</a>
                <span [class]="'tone-' + evidenceTone(f.evidenceState)"
                  >({{ evidenceLabel(f.evidenceState) }})</span
                >
                {{ f.statement }}
              </li>
            }
          </ul>
        }
      </section>

      <section class="panel" aria-labelledby="ri-question-i-h">
        <h3 id="ri-question-i-h">Investigations</h3>
        @if (investigationsPending()) {
          <app-ri-pending detail="investigations are not published yet." waitsOn="feat/ri-b1" />
        } @else {
          <app-rs-panel-state
            [state]="investigations()"
            emptyText="No investigation yet."
            (retry)="loadInvestigations()"
          />
        }
        @if (investigations().data?.data?.length) {
          <ul class="plain" data-testid="ri-question-investigations">
            @for (i of investigations().data!.data; track i.id) {
              <li>
                <a [routerLink]="['/research-studio/intelligence/investigations', i.id]"
                  >#{{ i.id }} {{ i.title }}</a
                >
                — {{ i.stage }}{{ i.outcome && i.outcome !== 'None' ? ', ' + i.outcome : '' }}
              </li>
            }
          </ul>
        }
      </section>

      <section class="panel" aria-labelledby="ri-question-l-h">
        <h3 id="ri-question-l-h">Links</h3>
        @if (linksPending()) {
          <app-ri-pending detail="links are not published yet." waitsOn="feat/ri-a2" />
        } @else {
          <app-rs-panel-state
            [state]="links()"
            emptyText="No links recorded."
            (retry)="loadLinks()"
          />
        }
        @for (g of groups(); track g.relation) {
          <h4 [class.tone-bad]="g.contradicts">{{ g.relation }} ({{ g.items.length }})</h4>
          <ul class="plain">
            @for (r of g.items; track r.linkId) {
              <li [class.untrusted]="g.contradicts">
                {{ r.direction === 'out' ? 'this →' : '←' }}
                @if (r.target.route; as route) {
                  <a [routerLink]="route">{{ r.target.text }}</a>
                } @else {
                  {{ r.target.text }}
                }
              </li>
            }
          </ul>
        }
      </section>

      <section class="panel" aria-labelledby="ri-question-act-h">
        <h3 id="ri-question-act-h">Optional review</h3>
        @if (x.status === 'Closed') {
          <p class="muted">The question is closed.</p>
        } @else if (canReview()) {
          <p class="muted small">
            Optional — the loop closes questions by their stop rule. A decision record is written.
          </p>
          <button type="button" class="btn" data-testid="ri-question-close" (click)="openClose()">
            Close the question…
          </button>
        } @else {
          <p class="muted small">Closing a question needs <code>intel.review</code>.</p>
        }
      </section>
    }

    <app-rs-reason-dialog
      [open]="closing()"
      title="Close this question"
      message="The question is closed with your reason; a decision record is written and open investigations stop at their next step."
      confirmLabel="Close question"
      [max]="1000"
      [busy]="busy()"
      [error]="dialogError()"
      (confirmed)="close($event)"
      (cancelled)="closing.set(busy())"
    />
  `,
})
export class RiQuestionDetailPageComponent implements OnInit {
  private readonly memory = inject(RiMemoryApiService);
  private readonly agents = inject(RiAgentsApiService);
  private readonly auth = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly evidenceTone = evidenceTone;
  readonly evidenceLabel = evidenceLabel;

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchQuestion>>(IDLE);
  readonly question = computed(() => this.state().data);
  readonly loading = signal(false);
  readonly pendingRoute = signal(false);
  readonly canReview = computed(() => this.auth.hasPermission('intel.review'));
  readonly notice = signal<{ tone: 'ok' | 'warn' | 'bad'; text: string } | null>(null);

  readonly findings = signal<PanelState<PagedData<ResearchFindingSummary>>>(IDLE);
  readonly findingsPending = signal(false);
  readonly investigations = signal<PanelState<PagedData<ResearchInvestigation>>>(IDLE);
  readonly investigationsPending = signal(false);
  readonly links = signal<PanelState<ResearchLink[]>>(IDLE);
  readonly linksPending = signal(false);
  readonly groups = computed(() => relationGroups(this.links().data ?? [], 'Question', this.id()));

  readonly closing = signal(false);
  readonly busy = signal(false);
  readonly dialogError = signal<string | null>(null);

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((m) => {
      this.id.set(Number(m.get('id')));
      this.load();
      this.loadFindings();
      this.loadInvestigations();
      this.loadLinks();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const a = this.activity.changes('findings').subscribe(() => {
        if (!this.closing()) {
          this.load(true);
          this.loadFindings();
        }
      });
      this.destroyRef.onDestroy(() => a.unsubscribe());
    }
  }

  keys(x: ResearchQuestion): string[] {
    return (x.identityKeys ?? '').split(/\s+/).filter(Boolean);
  }

  private valid(): boolean {
    return Number.isInteger(this.id()) && this.id() > 0;
  }

  load(quiet = false): void {
    if (!this.valid()) {
      this.state.set({ status: 'notFound', data: null, message: 'Not a question id.' });
      return;
    }
    this.loading.set(true);
    if (!quiet || !this.question()) this.state.set(LOADING);
    this.memory.question(this.id()).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The question could not be read.');
        if (quiet && s.status !== 'ready' && this.question()) return;
        this.state.set(s);
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (isRouteMissing(e)) {
          this.pendingRoute.set(true);
          this.state.set(IDLE);
          return;
        }
        if (quiet && this.question()) return;
        this.state.set(failureState(e, 'The question could not be read.'));
      },
    });
  }

  loadFindings(): void {
    if (!this.valid()) return;
    this.read(
      this.memory.findings({ questionId: this.id(), currentOnly: true, itemCountPerPage: 50 }),
      this.findings,
      this.findingsPending,
      'The findings could not be read.',
    );
  }

  loadInvestigations(): void {
    if (!this.valid()) return;
    this.read(
      this.agents.investigations({ questionId: this.id(), itemCountPerPage: 50 }),
      this.investigations,
      this.investigationsPending,
      'The investigations could not be read.',
    );
  }

  loadLinks(): void {
    if (!this.valid()) return;
    this.read(
      this.memory.links('Question', this.id()),
      this.links,
      this.linksPending,
      'The links could not be read.',
    );
  }

  private read<T>(
    call: Observable<ResponseData<T>>,
    target: WritableSignal<PanelState<T>>,
    pending: WritableSignal<boolean>,
    fallback: string,
  ): void {
    target.set(LOADING);
    call.subscribe({
      next: (r) =>
        target.set(
          envelopeState(r, fallback, (d) =>
            Array.isArray(d) ? d.length === 0 : !((d as PagedData<unknown>)?.data?.length ?? 0),
          ),
        ),
      error: (e: unknown) => {
        if (isRouteMissing(e)) {
          pending.set(true);
          target.set(IDLE);
          return;
        }
        target.set(failureState(e, fallback));
      },
    });
  }

  openClose(): void {
    this.dialogError.set(null);
    this.closing.set(true);
  }

  close(reason: string): void {
    const id = this.id();
    this.busy.set(true);
    this.dialogError.set(null);
    this.memory.closeQuestion(id, reason).subscribe({
      next: (r) => {
        this.busy.set(false);
        if (r.responseCode === AuthResponseCode.ApprovalPending) {
          this.closing.set(false);
          this.notice.set({
            tone: 'warn',
            text: r.message ?? 'Sent for a second approver; nothing changed yet.',
          });
          return;
        }
        if (!r.status) {
          this.dialogError.set(r.message ?? 'Closing was refused.');
          return;
        }
        this.closing.set(false);
        this.notice.set({ tone: 'ok', text: r.message ?? 'Question closed.' });
        this.load(true);
      },
      error: (e: unknown) => {
        this.busy.set(false);
        this.dialogError.set(writeFailure(e, 'Closing was refused.').message);
      },
    });
  }
}
