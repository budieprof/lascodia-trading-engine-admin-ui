import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import { LOADING, envelopeState, failureState, type PanelState } from '../../../model/panel-state';

import { BOUNDARY_OUTCOME_TONE, boundaryVerdict } from '../../model/ri-method';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import { BOUNDARY_KINDS, BOUNDARY_OUTCOMES, type BoundaryCheck } from '../../types/ri-method.types';

/**
 * RI-12 decision-boundary checks (FR-35, `GET boundary-checks/list`, intel.read): what was re-read immediately before each
 * irreversible step of `holdout.confirm` (the holdout window is spent) and `candidate.handoff` (a Paused draft strategy is
 * created) — Crossed exactly once, Stopped with the premise that failed (nothing irreversible ran), or Replayed (a lost
 * acknowledgement answered from the record). Filter by boundary, outcome, question, investigation (its question), registration,
 * confirmation or agent run (feat/ri 16180fd31). Checks whose question, confirmation, handoff or strategy is hidden from the
 * viewer are removed by the engine before counting.
 */
@Component({
  selector: 'app-ri-boundary-checks',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Decision boundary</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small muted" role="note">
      Before an irreversible step the engine re-reads six premises in order — eligibility, evidence,
      objections, budget, permissions, risk — under a lock. The first failure stops the step; a
      revocation between proposal and application wins.
    </p>
    <form class="filters" (ngSubmit)="load()" aria-label="Filter boundary checks">
      <label>
        Boundary
        <select class="input" name="boundary" [(ngModel)]="boundary" data-testid="ri-bc-boundary">
          <option value="">Both</option>
          @for (b of boundaries; track b) {
            <option [value]="b">{{ b }}</option>
          }
        </select>
      </label>
      <label>
        Outcome
        <select class="input" name="outcome" [(ngModel)]="outcome" data-testid="ri-bc-outcome">
          <option value="">Any</option>
          @for (o of outcomes; track o) {
            <option [value]="o">{{ o }}</option>
          }
        </select>
      </label>
      <label>
        Question id
        <input
          class="input"
          name="question"
          inputmode="numeric"
          [(ngModel)]="question"
          data-testid="ri-bc-question"
        />
      </label>
      <label>
        Investigation id
        <input
          class="input"
          name="inv"
          inputmode="numeric"
          [(ngModel)]="investigation"
          data-testid="ri-bc-investigation"
        />
      </label>
      <label>
        Registration id
        <input class="input" name="reg" inputmode="numeric" [(ngModel)]="registration" />
      </label>
      <label>
        Confirmation id
        <input class="input" name="conf" inputmode="numeric" [(ngModel)]="confirmation" />
      </label>
      <label>
        Agent run id
        <input
          class="input"
          name="run"
          inputmode="numeric"
          [(ngModel)]="run"
          data-testid="ri-bc-run"
        />
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="No boundary check recorded."
    />
    @if (state().data?.data?.length) {
      <div class="tbl-wrap" tabindex="0" role="region" aria-label="Boundary checks">
        <table class="tbl" data-testid="ri-bc-table">
          <caption class="sr-only">
            Boundary checks, newest first · times in UTC
          </caption>
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col">Outcome</th>
              <th scope="col">Subject</th>
              <th scope="col">Changed premises</th>
              <th scope="col">Checked</th>
            </tr>
          </thead>
          <tbody>
            @for (b of state().data!.data; track b.id) {
              <tr [attr.data-testid]="'ri-bc-row-' + b.id">
                <td>
                  <a [routerLink]="['/research-studio/intelligence/boundary-checks', b.id]"
                    >#{{ b.id }} {{ b.boundary }}</a
                  >
                </td>
                <td>
                  <span class="pill" [class]="'pill tone-' + (tone[b.outcome] ?? 'muted')">{{
                    b.outcome
                  }}</span>
                  <div class="small">{{ verdict(b) }}</div>
                </td>
                <td class="small">
                  <code>{{ b.subjectRef }}</code> · run #{{ b.agentRunId }} ({{ b.agentRole }})
                </td>
                <td class="small">{{ b.changedPremises.join(', ') || '—' }}</td>
                <td class="small">{{ b.checkedAtUtc }}</td>
              </tr>
            }
          </tbody>
        </table>
      </div>
    }
  `,
})
export class RiBoundaryChecksPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly boundaries = BOUNDARY_KINDS;
  readonly outcomes = BOUNDARY_OUTCOMES;
  readonly tone = BOUNDARY_OUTCOME_TONE;
  readonly verdict = boundaryVerdict;
  boundary = '';
  outcome = '';
  question = '';
  investigation = '';
  registration = '';
  confirmation = '';
  run = '';
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<BoundaryCheck>>>(LOADING);

  ngOnInit(): void {
    const q = this.route?.snapshot.queryParamMap;
    for (const [k, set] of [
      ['registrationId', (v: string) => (this.registration = v)],
      ['confirmationId', (v: string) => (this.confirmation = v)],
      ['agentRunId', (v: string) => (this.run = v)],
      ['questionId', (v: string) => (this.question = v)],
      ['investigationId', (v: string) => (this.investigation = v)],
    ] as const) {
      const v = q?.get(k);
      if (v && /^\d+$/.test(v)) set(v);
    }
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('boundary')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const ids: (number | null)[] = [];
    for (const [v, label] of [
      [this.registration, 'registration'],
      [this.confirmation, 'confirmation'],
      [this.run, 'agent run'],
      [this.question, 'question'],
      [this.investigation, 'investigation'],
    ] as const) {
      const t = v.trim();
      if (t && !/^[1-9]\d*$/.test(t)) {
        this.problem.set(`The ${label} id is a positive whole number.`);
        return;
      }
      ids.push(t ? Number(t) : null);
    }
    this.problem.set(null);
    if (!quiet) this.state.set(LOADING);
    this.loading.set(true);
    this.api
      .boundaryChecks({
        boundary: this.boundary || null,
        outcome: this.outcome || null,
        registrationId: ids[0],
        confirmationId: ids[1],
        agentRunId: ids[2],
        questionId: ids[3],
        investigationId: ids[4],
        itemCountPerPage: 50,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the boundary checks.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the boundary checks.'));
        },
      });
  }
}
