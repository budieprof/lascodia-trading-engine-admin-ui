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
import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId, utc } from '@features/portfolio-intelligence/model/pi-logic';

import { SdEligibilityComponent } from '../../components/sd-eligibility/sd-eligibility.component';
import {
  DOSSIER_AREA,
  REHAB_STATE_TONE,
  entriesOf,
  stringsOf,
  words,
  withHidden,
} from '../../model/dossier-logic';
import { DossierActivityService } from '../../services/dossier-activity.service';
import { DossierApiService } from '../../services/dossier-api.service';
import type { StrategyRehabilitation } from '../../types/dossier.types';

/**
 * One rehabilitation (`GET rehabilitations/{id}`, smx.read): the premise and what it changes, every eligibility check, the
 * NEW paused draft it created (never the retired strategy, which is unchanged), its lineage (the inherited trials count
 * against the deflated-Sharpe / PBO gates) and its progress through the gate stack.
 */
@Component({
  selector: 'app-sd-rehabilitation',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent, RefreshButtonComponent, SdEligibilityComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    <div class="panel__head">
      <h2>Rehabilitation #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this rehabilitation."
    />
    @if (state().data; as x) {
      <section class="panel" aria-labelledby="sd-rh-h" data-testid="sd-rh-summary">
        <h3 id="sd-rh-h">
          <span
            class="pill"
            [class]="'pill tone-' + (tone[x.state] ?? 'muted')"
            data-testid="sd-rh-state"
            >{{ words(x.state) }}</span
          >
          {{ x.stateReason ?? '' }}
        </h3>
        <p class="notice notice--info" role="note" data-testid="sd-rh-new-draft">
          <span>
            @if (x.candidateStrategyId) {
              A NEW paused draft —
              <a [routerLink]="['/strategies', x.candidateStrategyId]"
                >strategy #{{ x.candidateStrategyId }}</a
              >
              — was created; the full gate stack decides. The retired strategy #{{
                x.retiredStrategyId
              }}
              was not changed and is never reactivated.
            } @else {
              No candidate was created. The retired strategy #{{ x.retiredStrategyId }} was not
              changed.
            }
          </span>
        </p>
        <dl class="kv">
          <dt>Premise</dt>
          <dd>{{ x.premise }}</dd>
          <dt>What it changes</dt>
          <dd data-testid="sd-rh-changes">{{ changes().join(', ') || '—' }}</dd>
          <dt>Retirement review</dt>
          <dd>
            <a [routerLink]="[area, 'retirements', x.retirementRecordId]"
              >#{{ x.retirementRecordId }}</a
            >
            of
            <a [routerLink]="[area, 'strategies', x.retiredStrategyId]"
              >strategy #{{ x.retiredStrategyId }}</a
            >
          </dd>
          <dt>Lineage</dt>
          <dd>
            root strategy #{{ x.lineageRootStrategyId }} · {{ x.inheritedTrialCount }} inherited
            trial(s) count against the gates
          </dd>
          @if (x.candidateAdmissionRecordId) {
            <dt>Candidate admission record</dt>
            <dd>
              <a [routerLink]="[area, 'admissions', x.candidateAdmissionRecordId]"
                >#{{ x.candidateAdmissionRecordId }}</a
              >
            </dd>
          }
          @if (x.evidenceBacktestRunId) {
            <dt>Evidence backtest</dt>
            <dd>run #{{ x.evidenceBacktestRunId }}</dd>
          }
          <dt>Proposed</dt>
          <dd>
            {{ utc(x.createdAtUtc) }} by {{ x.proposedBy }} ({{ x.proposedByKind }}) · updated
            {{ utc(x.updatedAtUtc) }}
          </dd>
          <dt>Configuration</dt>
          <dd>
            <code>{{ x.candidateConfigurationHash }}</code>
          </dd>
        </dl>
      </section>
      <section class="panel" aria-labelledby="sd-rh-e-h">
        <h3 id="sd-rh-e-h">Eligibility checks</h3>
        <app-sd-eligibility [eligibility]="x.eligibility" />
      </section>
      @if (config().length || history().length) {
        <section class="panel" aria-labelledby="sd-rh-c-h">
          <h3 id="sd-rh-c-h">What the candidate changes and inherits</h3>
          <dl class="kv">
            @for (c of config(); track c.key) {
              <dt>candidate · {{ c.key }}</dt>
              <dd>
                <code class="clip">{{ c.value }}</code>
              </dd>
            }
            @for (h of history(); track h.key) {
              <dt>inherited · {{ h.key }}</dt>
              <dd>
                <code class="clip">{{ h.value }}</code>
              </dd>
            }
          </dl>
        </section>
      }
    }
  `,
})
export class SdRehabilitationPageComponent implements OnInit {
  private readonly api = inject(DossierApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(DossierActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);
  readonly area = DOSSIER_AREA;
  readonly utc = utc;
  readonly words = words;
  readonly tone = REHAB_STATE_TONE;
  readonly id = signal('');
  readonly loading = signal(false);
  readonly state = signal<PanelState<StrategyRehabilitation>>(IDLE);
  readonly changes = computed(() => stringsOf(this.state().data?.premiseChanges));
  readonly config = computed(() => entriesOf(this.state().data?.candidateConfig));
  readonly history = computed(() => entriesOf(this.state().data?.inheritedHistory));

  ngOnInit(): void {
    this.id.set(this.route.snapshot.paramMap.get('id') ?? '');
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('rehabilitations')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = positiveId(this.id());
    if (id === null) {
      this.state.set({ status: 'notFound', data: null, message: 'No such rehabilitation id.' });
      return;
    }
    this.loading.set(true);
    if (!quiet || this.state().status !== 'ready') this.state.set(LOADING);
    this.api.rehabilitation(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(
          withHidden(envelopeState(r, 'The rehabilitation could not be read.'), 'rehabilitation'),
        );
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(
          withHidden(failureState(e, 'The rehabilitation could not be read.'), 'rehabilitation'),
        );
      },
    });
  }
}
