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
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';
import { ResearchStudioApiService } from '../../../research-studio-api.service';
import type { ResearchStudySummary } from '../../../research-studio.types';
import { StudioGovernanceApiService } from '../../../services/studio-governance-api.service';
import type { ResearchProposal } from '../../../types/governance.types';
import { RiPendingComponent } from '../../components/ri-pending/ri-pending.component';
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import { formatSeconds, isAgentProposal, isRouteMissing } from '../../model/ri-logic';
import { field, filterBySource, type ProposalSource } from '../../model/ri-memory';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiPendingApiService } from '../../services/ri-api.service';

/**
 * Proposals an agent made (plan §8 "Proposals": reuse Studio W8 proposals, RI adds `GET proposals/list?source=agent`).
 * The console asks the RI route first; until the engine publishes it (a plain 404) it says so and falls back to one
 * study's W8 proposals with a Source filter (agent = `initiatedBy` `agent:ri-agent-{role}`). Accepting or rejecting
 * stays where it lives — the study's Sharing & experiments tab — so there is one approval card, not two.
 */
@Component({
  selector: 'app-ri-proposals',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    FormsModule,
    RouterLink,
    RefreshButtonComponent,
    PanelStateComponent,
    RiPendingComponent,
    RiTranscriptComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Agent proposals</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="reload()" />
    </div>
    <p class="muted small">
      Studio experiment proposals (W8) drafted by research agents. Agents only propose within their
      mandate; accepting one runs it through the same Studio admission, budgets and freshness checks
      as a person's.
    </p>

    @if (riPending()) {
      <app-ri-pending
        detail="the organisation-wide agent proposals list is not published yet; showing one study's proposals instead."
        waitsOn="a published proposals/list?source=agent route (plan §8)"
      />
    } @else {
      <app-rs-panel-state [state]="riState()" emptyText="No agent proposals." (retry)="reload()" />
    }

    @if (riState().data; as p) {
      <p class="muted small" data-testid="ri-proposals-untyped">
        The engine published this list; its row shape will be typed when its contract is published.
      </p>
      <div class="tbl-wrap">
        <table class="tbl" data-testid="ri-proposals-ri">
          <caption class="sr-only">
            Agent proposals
          </caption>
          <thead>
            <tr>
              <th scope="col">Proposal</th>
              <th scope="col">Study</th>
              <th scope="col">Status</th>
              <th scope="col">By</th>
              <th scope="col">Reason (agent text)</th>
            </tr>
          </thead>
          <tbody>
            @for (row of p.data; track $index) {
              <tr>
                <th scope="row">#{{ field(row, 'id') ?? '?' }}</th>
                <td>
                  @if (field(row, 'studyId'); as sid) {
                    <a [routerLink]="['/research-studio', sid]" [queryParams]="{ tab: 'sharing' }"
                      >study #{{ sid }}</a
                    >
                  } @else {
                    —
                  }
                </td>
                <td>{{ field(row, 'status') ?? '—' }}</td>
                <td>{{ field(row, 'initiatedBy') ?? '—' }}</td>
                <td><app-ri-transcript [text]="field(row, 'reason')" [allUntrusted]="true" /></td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }

    @if (riPending()) {
      <section
        class="panel"
        aria-labelledby="ri-proposals-fb-h"
        data-testid="ri-proposals-fallback"
      >
        <h3 id="ri-proposals-fb-h">Proposals of one study</h3>
        <div class="filters">
          <label>
            Study
            <select
              [ngModel]="studyId()"
              (ngModelChange)="pickStudy($event)"
              data-testid="ri-proposals-study"
            >
              <option [ngValue]="null">Choose a study…</option>
              @for (s of studies().data ?? []; track s.id) {
                <option [ngValue]="s.id">#{{ s.id }} {{ s.name }}</option>
              }
            </select>
          </label>
          <label>
            Source
            <select
              [ngModel]="source()"
              (ngModelChange)="source.set($event)"
              data-testid="ri-proposals-source"
            >
              <option value="all">All</option>
              <option value="agent">Agents</option>
              <option value="other">People, assistant and schedules</option>
            </select>
          </label>
        </div>
        <app-rs-panel-state
          [state]="studies()"
          emptyText="No studies to choose from."
          (retry)="loadStudies()"
        />
        @if (studyId() !== null) {
          <app-rs-panel-state
            [state]="proposals()"
            emptyText="This study has no proposals."
            (retry)="loadProposals()"
          />
          @if (proposals().status === 'ready') {
            @if (!shown().length) {
              <p class="muted" role="status" data-testid="ri-proposals-none">
                No proposals from this source.
              </p>
            } @else {
              <div class="tbl-wrap">
                <table class="tbl" data-testid="ri-proposals-table">
                  <caption class="sr-only">
                    Proposals of study
                    {{
                      studyId()
                    }}
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Proposal</th>
                      <th scope="col">Source</th>
                      <th scope="col">Status</th>
                      <th scope="col">Budget</th>
                      <th scope="col">Reason</th>
                      <th scope="col">Run</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (x of shown(); track x.id) {
                      <tr [attr.data-testid]="'ri-proposals-row-' + x.id">
                        <th scope="row">
                          #{{ x.id }}
                          <div class="small muted">
                            {{ x.generatorName }} {{ x.generatorVersion }}
                          </div>
                          <div class="small muted">
                            {{ x.createdAtUtc | date: 'd MMM y, HH:mm' }}
                          </div>
                        </th>
                        <td>
                          @if (isAgent(x)) {
                            <span class="pill tone-info">agent</span>
                          }
                          {{ x.initiatedBy }}
                          <div class="small muted">{{ x.origin }}</div>
                        </td>
                        <td>{{ x.status }}</td>
                        <td class="small">
                          {{ x.trialBudget }} trials · {{ seconds(x.computeBudgetSeconds) }} ·
                          {{ x.plannedTrials }} planned
                        </td>
                        <td class="clip">
                          @if (isAgent(x)) {
                            <app-ri-transcript [text]="x.reason" [allUntrusted]="true" />
                          } @else {
                            {{ x.reason }}
                          }
                        </td>
                        <td>
                          @if (x.runId) {
                            <a
                              [routerLink]="['/research-studio', x.studyId]"
                              [queryParams]="{ tab: 'results' }"
                              >run #{{ x.runId }}</a
                            >
                          } @else {
                            —
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
            <p class="small">
              <a
                [routerLink]="['/research-studio', studyId()]"
                [queryParams]="{ tab: 'sharing' }"
                data-testid="ri-proposals-open"
                >Accept or reject in the study's Sharing &amp; experiments tab →</a
              >
            </p>
          }
        }
      </section>
    }
  `,
})
export class RiProposalsPageComponent implements OnInit {
  private readonly pendingApi = inject(RiPendingApiService);
  private readonly studiesApi = inject(ResearchStudioApiService);
  private readonly governance = inject(StudioGovernanceApiService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly field = field;
  readonly isAgent = isAgentProposal;
  readonly seconds = formatSeconds;

  readonly riState = signal<PanelState<PagedData<unknown>>>(IDLE);
  readonly riPending = signal(false);
  readonly loading = signal(false);

  readonly studies = signal<PanelState<ResearchStudySummary[]>>(IDLE);
  readonly studyId = signal<number | null>(null);
  readonly source = signal<ProposalSource>('agent');
  readonly proposals = signal<PanelState<ResearchProposal[]>>(IDLE);
  readonly shown = computed(() => filterBySource(this.proposals().data ?? [], this.source()));

  ngOnInit(): void {
    this.reload();
    if (this.activity) {
      const sub = this.activity.changes('findings').subscribe(() => {
        if (!this.loading()) this.reload(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  reload(quiet = false): void {
    this.loading.set(true);
    if (!quiet) this.riState.set(LOADING);
    this.pendingApi.agentProposals({ itemCountPerPage: 50 }).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.riPending.set(false);
        this.riState.set(
          envelopeState(r, 'The agent proposals could not be read.', (d) => !d.data?.length),
        );
      },
      error: (e: unknown) => {
        this.loading.set(false);
        if (isRouteMissing(e)) {
          this.riState.set(IDLE);
          if (!this.riPending()) {
            this.riPending.set(true);
            this.loadStudies();
          } else if (this.studyId() !== null) this.loadProposals();
          return;
        }
        this.riState.set(failureState(e, 'The agent proposals could not be read.'));
      },
    });
  }

  loadStudies(): void {
    this.studies.set(LOADING);
    this.studiesApi
      .list({
        currentPage: 1,
        itemCountPerPage: 100,
        filter: { includeArchived: false },
        sortBy: 'UpdatedAtUtc',
        sortDirection: 'desc',
      })
      .subscribe({
        next: (r) => {
          const s = envelopeState(r, 'The studies could not be listed.', (d) => !d.data?.length);
          this.studies.set({ status: s.status, data: s.data?.data ?? null, message: s.message });
        },
        error: (e: unknown) =>
          this.studies.set(failureState(e, 'The studies could not be listed.')),
      });
  }

  pickStudy(id: number | null): void {
    this.studyId.set(id);
    if (id !== null) this.loadProposals();
    else this.proposals.set(IDLE);
  }

  loadProposals(): void {
    const id = this.studyId();
    if (id === null) return;
    this.proposals.set(LOADING);
    this.governance.proposals(id).subscribe({
      next: (r) => this.proposals.set(envelopeState(r, 'The proposals could not be read.')),
      error: (e: unknown) =>
        this.proposals.set(failureState(e, 'The proposals could not be read.')),
    });
  }
}
