import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';

import { PanelStateComponent } from '@features/research-studio/components/panel-state/panel-state.component';
import {
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '@features/research-studio/model/panel-state';
import { positiveId, utc } from '@features/portfolio-intelligence/model/pi-logic';

import { BASIS_LABEL, basesOf, monthKey, resourceText } from '../../model/discovery-logic';
import { DiscoveryApiService } from '../../services/discovery-api.service';
import type { DiscoveryAdmission } from '../../types/discovery.types';

/** One admission: classification, the Revisit bases (each verified or failed with its evidence), refusal, reservation. */
@Component({
  selector: 'app-discovery-admission',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent],
  styleUrls: [
    '../../../../research-studio/styles/rs-ops.scss',
    '../../../../portfolio-intelligence/styles/pi.scss',
  ],
  template: `
    @if (id === null) {
      <div class="notice notice--bad" role="alert" data-testid="dq-ad-invalid">
        <strong>Not found, or not visible to you</strong> — “{{ raw }}” is not an admission id.
        <a routerLink="/strategy-intelligence/discovery/admissions">All admissions</a>
      </div>
    } @else {
      <div class="panel__head">
        <h2>Admission #{{ id }}</h2>
        <a class="small" routerLink="/strategy-intelligence/discovery/admissions">All admissions</a>
      </div>
      <app-rs-panel-state [state]="panel()" (retry)="load()" />
      @if (a(); as a) {
        <section class="panel" aria-labelledby="dq-ad-h">
          <h3 id="dq-ad-h">{{ a.title }}</h3>
          <p>
            <span
              class="pill"
              [class]="'pill tone-' + (a.decision === 'Admitted' ? 'ok' : 'bad')"
              data-testid="dq-ad-decision"
              >{{ a.decision }}</span
            >
            {{ a.queue }} queue{{ a.declaredQueue ? ' (declared ' + a.declaredQueue + ')' : '' }} ·
            {{ a.source }} · {{ a.mode }} mode
            @if (a.wouldRefuse) {
              <span class="pill tone-warn">would refuse under Enforce</span>
            }
          </p>
          <p class="small" data-testid="dq-ad-classification">
            <strong>Classification:</strong> {{ a.classificationReason }}
          </p>
          @if (a.refusalReason) {
            <p class="notice notice--bad small" role="status" data-testid="dq-ad-refusal">
              <span>{{ a.refusalReason }}</span>
            </p>
          }
          @if (a.decision === 'Refused' && !a.questionId) {
            <p class="small muted">Refused before the question was created: nothing was spent.</p>
          }
          <dl class="kv small">
            <dt>Research</dt>
            <dd>
              @if (a.questionId) {
                <a [routerLink]="['/research-studio/intelligence/questions', a.questionId]"
                  >question #{{ a.questionId }}</a
                >
              }
              @if (a.investigationId) {
                ·
                <a
                  [routerLink]="['/research-studio/intelligence/investigations', a.investigationId]"
                  >investigation #{{ a.investigationId }}</a
                >
              }
              @if (a.priorInvestigationId) {
                · revisits
                <a
                  [routerLink]="[
                    '/research-studio/intelligence/investigations',
                    a.priorInvestigationId,
                  ]"
                  >investigation #{{ a.priorInvestigationId }}</a
                >
              }
              @if (!a.questionId && !a.investigationId && !a.priorInvestigationId) {
                —
              }
            </dd>
            <dt>Month / policy</dt>
            <dd>{{ month(a.periodStartUtc) }} · v{{ a.policyVersion }}</dd>
            <dt>Reservation</dt>
            <dd data-testid="dq-ad-reservation">
              {{ a.reservationState }} · {{ res(a.reserved) }}
              @if (a.mandateId) {
                ·
                <a [routerLink]="['/research-studio/intelligence/mandates', a.mandateId]"
                  >mandate #{{ a.mandateId }}</a
                >
              }
              {{ a.reservedAtUtc ? ' · reserved ' + utc(a.reservedAtUtc) : ''
              }}{{ a.settledAtUtc ? ' · settled ' + utc(a.settledAtUtc) : '' }}
            </dd>
            @if (a.wouldRefuseDispatch) {
              <dt>Dispatch (Report mode)</dt>
              <dd>{{ a.wouldRefuseDispatch }}</dd>
            }
            <dt>Actor · known</dt>
            <dd>
              <code>{{ a.actor }}</code> · {{ utc(a.knownAtUtc) }}
            </dd>
          </dl>
          @if (bases().length) {
            <h4>Revisit bases</h4>
            <ul class="small" data-testid="dq-ad-bases">
              @for (b of bases(); track b.basis) {
                <li [attr.data-testid]="'dq-ad-basis-' + b.basis">
                  <span class="pill" [class]="'pill tone-' + (b.verified ? 'ok' : 'bad')">{{
                    b.verified ? 'verified' : 'failed'
                  }}</span>
                  <strong>{{ label(b.basis) }}</strong> — {{ b.evidence }}
                </li>
              }
            </ul>
          }
        </section>
      }
    }
  `,
})
export class DiscoveryAdmissionPageComponent implements OnInit {
  private readonly api = inject(DiscoveryApiService);
  private readonly route = inject(ActivatedRoute);
  readonly utc = utc;
  readonly month = monthKey;
  readonly res = resourceText;
  raw = '';
  id: number | null = null;
  readonly state = signal<PanelState<DiscoveryAdmission>>(LOADING);
  readonly panel = computed(() =>
    this.state().status === 'ready'
      ? { status: 'idle' as const, data: null, message: null }
      : this.state(),
  );
  readonly a = computed(() => (this.state().status === 'ready' ? this.state().data : null));
  readonly bases = computed(() => basesOf(this.a()?.bases));

  ngOnInit(): void {
    this.raw = this.route.snapshot.paramMap.get('id') ?? '';
    this.id = positiveId(this.raw);
    if (this.id !== null) this.load();
  }

  label(b: string): string {
    return BASIS_LABEL[b] ?? b;
  }

  load(): void {
    if (this.id === null) return;
    this.state.set(LOADING);
    this.api.admission(this.id).subscribe({
      next: (r) => this.state.set(envelopeState(r, 'The engine refused the admission.')),
      error: (e) => this.state.set(failureState(e, 'Could not load the admission.')),
    });
  }
}
