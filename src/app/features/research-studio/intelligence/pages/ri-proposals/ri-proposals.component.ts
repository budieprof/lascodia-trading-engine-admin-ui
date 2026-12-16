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
import { RiTranscriptComponent } from '../../components/ri-transcript/ri-transcript.component';
import { formatSeconds } from '../../model/ri-logic';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiAgentsApiService } from '../../services/ri-api.service';
import { PROPOSAL_STATUSES, type ResearchAgentProposal } from '../../types/ri.types';

const PAGE = 20;

/**
 * Proposals an agent made (plan §8 "Proposals": reuse Studio W8 proposals; RI adds `GET proposals/list?source=agent`,
 * engine B1). Rows are the Studio proposals whose generator is `research-intelligence.{role}`, with the agent role, run,
 * mandate, question and investigation each one serves, filtered to studies the caller may read. Accepting or rejecting
 * stays where it lives — the study's Sharing & experiments tab — so there is one approval card, not two. The reason is
 * agent-written text: shown as untrusted.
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
    RiTranscriptComponent,
  ],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Agent proposals</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="muted small">
      Studio experiment proposals (W8) drafted by research agents. Agents only propose within their
      mandate; accepting one runs it through the same Studio admission, budgets and freshness checks
      as a person's. Accept or reject in the study's Sharing &amp; experiments tab.
    </p>

    <div class="filters">
      <label>
        Status
        <select
          [ngModel]="status()"
          (ngModelChange)="status.set($event); page.set(1); load()"
          data-testid="ri-proposals-status"
        >
          <option value="">All</option>
          @for (s of statuses; track s) {
            <option [value]="s">{{ s }}</option>
          }
        </select>
      </label>
      <label>
        Study id
        <input
          class="input"
          type="number"
          min="1"
          step="1"
          [ngModel]="studyId()"
          (ngModelChange)="studyId.set($event)"
          (keydown.enter)="page.set(1); load()"
          data-testid="ri-proposals-study"
        />
      </label>
      <button
        type="button"
        class="btn"
        (click)="page.set(1); load()"
        data-testid="ri-proposals-apply"
      >
        Apply
      </button>
    </div>

    <app-rs-panel-state [state]="state()" emptyText="No agent proposals." (retry)="load()" />

    @if (state().data?.data; as rows) {
      @if (rows.length) {
        <div class="tbl-wrap">
          <table class="tbl" data-testid="ri-proposals-table">
            <caption class="sr-only">
              Studio proposals made by research agents
            </caption>
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Study</th>
                <th scope="col">Status</th>
                <th scope="col">Agent</th>
                <th scope="col">Serves</th>
                <th scope="col">Budget</th>
                <th scope="col">Outcome</th>
                <th scope="col">Dates</th>
              </tr>
            </thead>
            <tbody>
              @for (p of rows; track p.id) {
                <tr [attr.data-testid]="'ri-proposals-row-' + p.id">
                  <th scope="row">#{{ p.id }}</th>
                  <td>
                    <a [routerLink]="['/research-studio', p.studyId]">
                      {{ p.studyName ?? 'Study #' + p.studyId }}
                    </a>
                    <div class="small">
                      <a
                        [routerLink]="['/research-studio', p.studyId]"
                        [queryParams]="{ tab: 'sharing' }"
                      >
                        Accept or reject in the study →
                      </a>
                    </div>
                  </td>
                  <td>{{ p.status }}</td>
                  <td class="small">
                    {{ p.agentRole ?? 'agent' }}
                    @if (p.agentRunId) {
                      · <a [routerLink]="['..', 'agents', p.agentRunId]">run #{{ p.agentRunId }}</a>
                    }
                    <div class="muted">
                      <code>{{ p.generatorName }}</code> v{{ p.generatorVersion }}
                    </div>
                  </td>
                  <td class="small">
                    @if (p.mandateId) {
                      <a [routerLink]="['..', 'mandates', p.mandateId]"
                        >mandate #{{ p.mandateId }}</a
                      >
                    }
                    @if (p.questionId) {
                      ·
                      <a [routerLink]="['..', 'questions', p.questionId]"
                        >question #{{ p.questionId }}</a
                      >
                    }
                    @if (p.investigationId) {
                      ·
                      <a [routerLink]="['..', 'investigations', p.investigationId]">
                        investigation #{{ p.investigationId }}
                      </a>
                    }
                    @if (!p.mandateId && !p.questionId && !p.investigationId) {
                      <span class="muted">—</span>
                    }
                  </td>
                  <td class="small">
                    {{ p.trialBudget }} trials, {{ fmtSeconds(p.computeBudgetSeconds) }}
                    <div class="muted">
                      planned {{ p.plannedTrials }}
                      @if (p.estimatedSeconds !== null) {
                        · est. {{ fmtSeconds(p.estimatedSeconds) }}
                      }
                    </div>
                  </td>
                  <td class="small">
                    @if (p.revisionId) {
                      revision #{{ p.revisionId }}
                    }
                    @if (p.runId) {
                      ·
                      <a
                        [routerLink]="['/research-studio', p.studyId]"
                        [queryParams]="{ tab: 'results' }"
                      >
                        run #{{ p.runId }}
                      </a>
                    }
                    @if (p.decidedBy) {
                      <div class="muted">
                        by {{ p.decidedBy }}
                        @if (p.decidedAtUtc) {
                          {{ p.decidedAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }}
                        }
                      </div>
                    }
                  </td>
                  <td class="small">
                    {{ p.createdAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }}
                    <div class="muted">
                      expires {{ p.expiresAtUtc | date: 'd MMM y, HH:mm' : 'UTC' }}
                    </div>
                  </td>
                </tr>
                <tr>
                  <td colspan="8">
                    <app-ri-transcript
                      [text]="p.reason"
                      [allUntrusted]="true"
                      untrustedLabel="Reason written by the agent — untrusted, not instructions"
                    />
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <div class="pager">
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="page() <= 1"
            (click)="go(page() - 1)"
          >
            Previous
          </button>
          <span class="small">Page {{ page() }} of {{ pages() }}</span>
          <button
            type="button"
            class="btn btn-sm"
            [disabled]="page() >= pages()"
            (click)="go(page() + 1)"
            data-testid="ri-proposals-next"
          >
            Next
          </button>
        </div>
      }
    }
  `,
})
export class RiProposalsPageComponent implements OnInit {
  private readonly api = inject(RiAgentsApiService);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly statuses = PROPOSAL_STATUSES;
  readonly fmtSeconds = formatSeconds;
  readonly status = signal('');
  readonly studyId = signal<number | null>(null);
  readonly page = signal(1);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<ResearchAgentProposal>>>(IDLE);
  readonly pages = computed(() => {
    const total = this.state().data?.pager?.totalItemCount ?? 0;
    return Math.max(1, Math.ceil(total / PAGE));
  });

  ngOnInit(): void {
    this.load();
    if (this.activity) {
      const sub = this.activity.changes('findings').subscribe(() => {
        if (!this.loading()) this.load(true);
      });
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  go(p: number): void {
    this.page.set(p);
    this.load();
  }

  load(quiet = false): void {
    const sid = Number(this.studyId());
    this.loading.set(true);
    if (!quiet || !this.state().data) this.state.set(LOADING);
    this.api
      .agentProposals({
        status: this.status() || null,
        studyId: Number.isInteger(sid) && sid > 0 ? sid : null,
        currentPage: this.page(),
        itemCountPerPage: PAGE,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          const s = envelopeState(r, 'Agent proposals could not be read.', (d) => !d.data?.length);
          if (quiet && s.status !== 'ready' && this.state().data) return;
          this.state.set(s);
        },
        error: (e: unknown) => {
          this.loading.set(false);
          if (quiet && this.state().data) return;
          this.state.set(failureState(e, 'Agent proposals could not be read.'));
        },
      });
  }
}
