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

import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';

import { DISPOSITION_TONE, checkResultsOf, entriesOf, objectionsOf } from '../../model/ri-design';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiDesignApiService } from '../../services/ri-design-api.service';
import type { ResearchCriticResolution } from '../../types/ri-design.types';

/**
 * One critique resolution (`GET critic-resolutions/{id}`, intel.read): the deterministic checks — run FIRST, before any
 * objection is weighed — then each objection's disposition, what was invalidated, the recommendation before and after,
 * and why. A Withheld, Invalidated or MissingReview disposition blocks the recommendation.
 */
@Component({
  selector: 'app-ri-critic-resolution',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, RefreshButtonComponent, PanelStateComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Critique resolution #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this resolution."
    />
    @if (state().data; as r) {
      <section class="panel" aria-labelledby="ri-cr-h" data-testid="ri-cr-summary">
        <h3 id="ri-cr-h">
          <span
            class="pill"
            [class]="'pill tone-' + (tone[r.disposition] ?? 'muted')"
            data-testid="ri-cr-disposition"
            >{{ r.disposition }}</span
          >
          @if (r.recommendationWithheld) {
            <span class="pill tone-bad">recommendation withheld</span>
          }
        </h3>
        <p>{{ r.reason }}</p>
        <dl class="kv">
          <dt>Original recommendation</dt>
          <dd>{{ r.originalRecommendation ?? '—' }}</dd>
          <dt>Final recommendation</dt>
          <dd>{{ r.finalRecommendation ?? '—' }}</dd>
          @if (r.narrowedClaim) {
            <dt>Narrowed claim</dt>
            <dd>{{ r.narrowedClaim }}</dd>
          }
          <dt>Unresolved reversing objections</dt>
          <dd>{{ r.unresolvedReversing }}</dd>
          <dt>Independence</dt>
          <dd>{{ r.independence }}</dd>
          <dt>Passes</dt>
          <dd class="row">
            @if (r.blindPassId) {
              <a [routerLink]="['/research-studio/intelligence/critic-passes', r.blindPassId]"
                >Blind #{{ r.blindPassId }}</a
              >
            }
            @if (r.challengePassId) {
              <a [routerLink]="['/research-studio/intelligence/critic-passes', r.challengePassId]"
                >Challenge #{{ r.challengePassId }}</a
              >
            }
          </dd>
          <dt>Investigation</dt>
          <dd>
            <a [routerLink]="['/research-studio/intelligence/investigations', r.investigationId]"
              >#{{ r.investigationId }}</a
            >
            · iteration {{ r.iteration }}
            @if (r.findingId) {
              ·
              <a [routerLink]="['/research-studio/intelligence/findings', r.findingId]"
                >finding #{{ r.findingId }}</a
              >
            }
          </dd>
          <dt>Recorded</dt>
          <dd>{{ r.recordedAtUtc | date: 'd MMM y, HH:mm' }} by {{ r.recordedBy }}</dd>
        </dl>
      </section>

      <section class="panel" aria-labelledby="ri-cr-checks">
        <h3 id="ri-cr-checks">1. Deterministic checks</h3>
        @if (checks().length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Deterministic checks">
            <table class="tbl" data-testid="ri-cr-checks">
              <caption class="sr-only">
                Deterministic checks, run before the objections
              </caption>
              <thead>
                <tr>
                  <th scope="col">Check</th>
                  <th scope="col">Kind</th>
                  <th scope="col">Result</th>
                  <th scope="col">Detail</th>
                </tr>
              </thead>
              <tbody>
                @for (c of checks(); track c.key) {
                  <tr>
                    <td>{{ c.key }}{{ c.critical ? ' (critical)' : '' }}</td>
                    <td>{{ c.kind }}</td>
                    <td>
                      {{
                        !c.ran
                          ? 'not run'
                          : c.invalidates
                            ? 'invalidates'
                            : c.demonstrated
                              ? 'demonstrated'
                              : 'not demonstrated'
                      }}
                    </td>
                    <td class="small">
                      {{ c.detail
                      }}{{ c.narrowerClaim ? ' — narrower claim: ' + c.narrowerClaim : '' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small">No deterministic check recorded.</p>
        }
      </section>

      <section class="panel" aria-labelledby="ri-cr-obj">
        <h3 id="ri-cr-obj">2. Objections</h3>
        @if (objections().length) {
          <div class="tbl-wrap" tabindex="0" role="region" aria-label="Resolved objections">
            <table class="tbl" data-testid="ri-cr-objections">
              <caption class="sr-only">
                Each objection and how it was resolved
              </caption>
              <thead>
                <tr>
                  <th scope="col">Kind</th>
                  <th scope="col">Objection</th>
                  <th scope="col">Status</th>
                  <th scope="col">Weight</th>
                  <th scope="col">Detail</th>
                </tr>
              </thead>
              <tbody>
                @for (o of objections(); track $index) {
                  <tr>
                    <td>{{ o.kind }}</td>
                    <td>
                      {{ o.objection
                      }}{{ o.disputedClaim ? ' (disputes: ' + o.disputedClaim + ')' : '' }}
                    </td>
                    <td>{{ o.status ?? '—' }}</td>
                    <td class="small">
                      {{ o.reversing ? 'reversing' : o.material ? 'material' : 'minor' }}
                    </td>
                    <td class="small">
                      {{ o.detail ?? '' }}{{ o.checkKey ? ' [' + o.checkKey + ']' : '' }}
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        } @else {
          <p class="small">No objection.</p>
        }
        @if (invalidated().length) {
          <h4>Invalidated</h4>
          <ul class="plain" data-testid="ri-cr-invalidated">
            @for (x of invalidated(); track x.key) {
              <li class="small">{{ x.value }}</li>
            }
          </ul>
        }
      </section>
    }
  `,
})
export class RiCriticResolutionPageComponent implements OnInit {
  private readonly api = inject(RiDesignApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly tone = DISPOSITION_TONE;
  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchCriticResolution>>(IDLE);
  readonly loading = signal(false);
  readonly checks = computed(() => (this.state().data ? checkResultsOf(this.state().data!) : []));
  readonly objections = computed(() => objectionsOf(this.state().data?.objections));
  readonly invalidated = computed(() => entriesOf(this.state().data?.invalidated));

  ngOnInit(): void {
    const sub = this.route.paramMap.subscribe((p) => {
      this.id.set(Number(p.get('id')));
      this.load();
    });
    this.destroyRef.onDestroy(() => sub.unsubscribe());
    if (this.activity) {
      const t = this.activity.changes('design').subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => t.unsubscribe());
    }
  }

  load(quiet = false): void {
    const id = this.id();
    if (!Number.isInteger(id) || id <= 0) {
      this.state.set({ status: 'notFound', data: null, message: 'No such resolution id.' });
      return;
    }
    if (!quiet) this.state.set(LOADING);
    this.loading.set(true);
    this.api.criticResolution(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The resolution could not be read.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'The resolution could not be read.'));
      },
    });
  }
}
