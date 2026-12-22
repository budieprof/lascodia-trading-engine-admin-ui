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
  BOUNDARY_OUTCOME_TONE,
  boundaryRows,
  boundaryStrategyNote,
  boundaryVerdict,
  rowsOf,
} from '../../model/ri-method';
import { hiddenOrMissing, hiddenText } from '../../model/ri-logic';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import type { BoundaryCheck } from '../../types/ri-method.types';

/**
 * One boundary check (`GET boundary-checks/{id}`, intel.read; `-14` = hidden from the viewer or missing, feat/ri 16180fd31): the six rechecks in the engine's order with each
 * verdict — the failed premise flagged, the checks after it "not reached" —, the premises read (digest, and at the handoff the
 * names that changed since the confirmation crossing), the authority it ran under, and what the step touched.
 */
@Component({
  selector: 'app-ri-boundary-check',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RefreshButtonComponent, PanelStateComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Boundary check #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small">
      <a routerLink="/research-studio/intelligence/boundary-checks">All boundary checks</a>
    </p>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this check."
    />
    @if (state().data; as b) {
      <section class="panel" aria-labelledby="ri-bcd-h" data-testid="ri-bcd-summary">
        <h3 id="ri-bcd-h">
          {{ b.boundary }}
          <span
            class="pill"
            [class]="'pill tone-' + (tone[b.outcome] ?? 'muted')"
            data-testid="ri-bcd-outcome"
            >{{ b.outcome }}</span
          >
        </h3>
        <p data-testid="ri-bcd-verdict">{{ verdict(b) }}</p>
        <dl class="kv">
          <dt>Subject</dt>
          <dd>
            <code>{{ b.subjectRef }}</code>
          </dd>
          <dt>Authority</dt>
          <dd>
            run #{{ b.agentRunId }} step #{{ b.agentStepId }} ({{ b.agentRole }}) · mandate #{{
              b.mandateId
            }}
            v{{ b.mandateVersion }} · policy v{{ b.policyVersion }} · effective level
            {{ b.effectiveLevel }}
          </dd>
          <dt>Premise digest</dt>
          <dd>
            <code>{{ b.premiseDigest }}</code>
            @if (b.baselineDigest) {
              <div class="small">
                baseline (the confirmation crossing) <code>{{ b.baselineDigest }}</code>
              </div>
            }
          </dd>
          <dt>Changed premises</dt>
          <dd data-testid="ri-bcd-changed">
            {{ b.changedPremises.length ? b.changedPremises.join(', ') : 'none' }}
          </dd>
          <dt>Links</dt>
          <dd class="row">
            @if (b.questionId) {
              <a [routerLink]="['/research-studio/intelligence/questions', b.questionId]"
                >Question #{{ b.questionId }}</a
              >
            }
            <a [routerLink]="['/research-studio/intelligence/agents', b.agentRunId]"
              >Run #{{ b.agentRunId }}</a
            >
            <a [routerLink]="['/research-studio/intelligence/mandates', b.mandateId]"
              >Mandate #{{ b.mandateId }}</a
            >
            <span class="small">registration #{{ b.registrationId }}</span>
            @if (b.confirmationId) {
              <span class="small">confirmation #{{ b.confirmationId }}</span>
            }
            @if (b.handoffId) {
              <span class="small">handoff #{{ b.handoffId }}</span>
            }
            @if (b.strategyId) {
              <a [routerLink]="['/strategies', b.strategyId]" data-testid="ri-bcd-strategy"
                >Strategy #{{ b.strategyId }}</a
              >
              @if (strategyNote(b); as note) {
                <span class="small muted" data-testid="ri-bcd-strategy-note">({{ note }})</span>
              }
            }
          </dd>
          <dt>Checked</dt>
          <dd>{{ b.checkedAtUtc }} UTC · {{ b.ruleVersion }}</dd>
        </dl>
      </section>

      <section class="panel" aria-labelledby="ri-bcd-c-h">
        <h3 id="ri-bcd-c-h">The six rechecks</h3>
        <ol class="plain" data-testid="ri-bcd-checks">
          @for (c of rows(); track c.name) {
            <li [attr.data-testid]="'ri-bcd-check-' + c.name" [class.stopped]="c.stopped">
              <span
                class="pill"
                [class.tone-ok]="c.state === 'passed'"
                [class.tone-bad]="c.state === 'failed'"
                [class.tone-muted]="c.state === 'not reached'"
                >{{ c.state }}</span
              >
              <strong>{{ c.name }}</strong>
              @if (c.stopped) {
                <span class="pill tone-bad">this premise stopped the step</span>
              }
              @if (c.detail) {
                <span class="small"> — {{ c.detail }}</span>
              }
            </li>
          }
        </ol>
      </section>

      @if (premises().length) {
        <section class="panel" aria-labelledby="ri-bcd-p-h">
          <h3 id="ri-bcd-p-h">The premises read</h3>
          <dl class="kv" data-testid="ri-bcd-premises">
            @for (p of premises(); track p.key) {
              <dt>{{ p.key }}</dt>
              <dd>
                <code class="clip">{{ p.value }}</code>
              </dd>
            }
          </dl>
        </section>
      }
    }
  `,
  styles: [
    `
      li.stopped {
        font-weight: 600;
      }
    `,
  ],
})
export class RiBoundaryCheckPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly tone = BOUNDARY_OUTCOME_TONE;
  readonly verdict = boundaryVerdict;
  readonly strategyNote = boundaryStrategyNote;
  readonly id = signal(0);
  readonly state = signal<PanelState<BoundaryCheck>>(IDLE);
  readonly loading = signal(false);
  readonly rows = computed(() => (this.state().data ? boundaryRows(this.state().data!) : []));
  readonly premises = computed(() => rowsOf(this.state().data?.premises));

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
  }

  load(): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: hiddenText('boundary check') });
      return;
    }
    this.state.set(LOADING);
    this.loading.set(true);
    this.api.boundaryCheck(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(
          hiddenOrMissing(
            envelopeState(r, 'The boundary check could not be read.'),
            'boundary check',
          ),
        );
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(
          hiddenOrMissing(
            failureState(e, 'The boundary check could not be read.'),
            'boundary check',
          ),
        );
      },
    });
  }
}
