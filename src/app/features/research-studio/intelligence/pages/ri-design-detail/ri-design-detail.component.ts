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

import { DESIGN_STATUS_TONE, designChecks, designDocument, entriesOf } from '../../model/ri-design';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiDesignApiService } from '../../services/ri-design-api.service';
import type { ResearchDesign } from '../../types/ri-design.types';

/**
 * One RI-9 design record (`GET designs/{id}`, intel.read): the seven answers frozen before any Execute tool spends — the
 * mechanism, the decision and its current default, the precedent (or why there is none; hidden when the viewer may not see
 * it), the rivals and what each predicts, the discriminating observation, feasibility and cost, and the decision rule with
 * its outcome → action table — then the engine's design checks. The document is agent output (untrusted): text only.
 */
@Component({
  selector: 'app-ri-design-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, RouterLink, RefreshButtonComponent, PanelStateComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Design record #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <p class="small">
      <a routerLink="/research-studio/intelligence/design">All design and critique records</a>
    </p>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this design."
    />
    @if (state().data; as d) {
      @let s = d.summary;
      <section class="panel" aria-labelledby="ri-dd-h" data-testid="ri-dd-summary">
        <h3 id="ri-dd-h">
          {{ s.title }}
          <span
            class="pill"
            [class]="'pill tone-' + (tone[s.status] ?? 'muted')"
            data-testid="ri-dd-status"
            >{{ s.status }}</span
          >
        </h3>
        @if (s.statusReason) {
          <p class="small">{{ s.statusReason }}</p>
        }
        @if (s.waitingFor) {
          <p class="small warn">Waiting for {{ s.waitingFor }}.</p>
        }
        <dl class="kv">
          <dt>Decision</dt>
          <dd>{{ d.decision }}</dd>
          <dt>Current default</dt>
          <dd>{{ d.currentDefault }}</dd>
          <dt>Smallest material difference</dt>
          <dd>{{ d.smallestMaterialDifference ?? '—' }}</dd>
          <dt>Precedent</dt>
          <dd data-testid="ri-dd-precedent">
            @if (d.precedentHidden) {
              Hidden: the precedent is sealed or private to you.
            } @else if (s.precedentKey) {
              {{ s.precedentKey }}
              @if (d.precedentDescriptorId) {
                (<a
                  [routerLink]="[
                    '/research-studio/intelligence/descriptors',
                    d.precedentDescriptorId,
                  ]"
                  >descriptor #{{ d.precedentDescriptorId }}</a
                >)
              }
            } @else {
              {{ doc()?.precedent?.noPrecedentReason ?? 'none' }}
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
            @if (s.programmeId) {
              <a [routerLink]="['/research-studio/intelligence/programmes', s.programmeId]"
                >Programme #{{ s.programmeId }}</a
              >
            }
            @if (d.mandateId) {
              <a [routerLink]="['/research-studio/intelligence/mandates', d.mandateId]"
                >Mandate #{{ d.mandateId }}</a
              >
            }
            @if (d.agentRunId) {
              <a [routerLink]="['/research-studio/intelligence/agents', d.agentRunId]"
                >Run #{{ d.agentRunId }}</a
              >
            }
            @if (d.amendsDesignRecordId) {
              <a [routerLink]="['/research-studio/intelligence/designs', d.amendsDesignRecordId]"
                >Amends design #{{ d.amendsDesignRecordId }}</a
              >
            }
          </dd>
          <dt>Scope</dt>
          <dd>
            {{ d.symbol ?? 'any symbol' }} {{ d.timeframe ?? '' }}
            @if (d.windowFromUtc) {
              · {{ d.windowFromUtc | date: 'd MMM y' }} – {{ d.windowToUtc | date: 'd MMM y' }}
            }
            @if (d.studyId) {
              · study #{{ d.studyId }}
            }
          </dd>
          <dt>Estimate</dt>
          <dd>
            {{ d.computeSecondsEstimate }} s compute · {{ d.tokensEstimate }} tokens ·
            {{ d.exposureBucketsEstimate }} exposure bucket(s)
          </dd>
          <dt>Executed actions</dt>
          <dd>{{ s.executedActions }}</dd>
          <dt>Frozen</dt>
          <dd>
            {{ s.createdAtUtc | date: 'd MMM y, HH:mm' }} by {{ s.createdBy }} · hash
            <code>{{ s.designHash.slice(0, 12) }}</code>
          </dd>
        </dl>
      </section>

      @if (doc(); as doc) {
        <section class="panel" aria-labelledby="ri-dd-doc" data-testid="ri-dd-document">
          <h3 id="ri-dd-doc">The design</h3>
          <dl class="kv">
            <dt>Mechanism</dt>
            <dd>{{ doc.mechanism ?? '—' }}</dd>
            <dt>Discriminating observation</dt>
            <dd>
              {{ doc.discriminating?.observation ?? '—' }}
              @if (doc.discriminating?.mechanismPrediction) {
                <div class="small">
                  Mechanism predicts: {{ doc.discriminating!.mechanismPrediction }}
                </div>
              }
              @if (doc.discriminating?.falsifier) {
                <div class="small">Falsified by: {{ doc.discriminating!.falsifier }}</div>
              }
            </dd>
            <dt>Cheaper first</dt>
            <dd>{{ doc.cost?.cheaperFirst ?? '—' }}</dd>
          </dl>
          <h4>Rivals</h4>
          @if (doc.rivals?.length) {
            <ul class="plain" data-testid="ri-dd-rivals">
              @for (r of doc.rivals!; track $index) {
                <li>
                  {{ r.explanation
                  }}{{
                    r.predictionIfMechanismAbsent
                      ? ' — predicts: ' + r.predictionIfMechanismAbsent
                      : ''
                  }}
                </li>
              }
            </ul>
          } @else {
            <p class="small">No rival recorded.</p>
          }
          @if (feasibility().length) {
            <h4>Feasibility</h4>
            <dl class="kv">
              @for (f of feasibility(); track f.key) {
                <dt>{{ f.key }}</dt>
                <dd>{{ f.value }}</dd>
              }
            </dl>
          }
          @if (doc.rule; as rule) {
            <h4>Decision rule</h4>
            <dl class="kv">
              <dt>Primary comparison</dt>
              <dd>{{ rule.primaryComparison ?? '—' }}</dd>
              <dt>Useful effect</dt>
              <dd>{{ rule.usefulEffect ?? '—' }}</dd>
              <dt>Uncertainty</dt>
              <dd>{{ rule.uncertaintyMethod ?? '—' }}</dd>
              <dt>Search allowance</dt>
              <dd>{{ rule.searchAllowance ?? '—' }}</dd>
              <dt>Stopping rule</dt>
              <dd>{{ rule.stoppingRule ?? '—' }}</dd>
            </dl>
            @if (rule.outcomes?.length) {
              <div class="tbl-wrap" tabindex="0" role="region" aria-label="Outcome to action">
                <table class="tbl" data-testid="ri-dd-outcomes">
                  <caption class="sr-only">
                    What each outcome does
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">If</th>
                      <th scope="col">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    @for (o of rule.outcomes!; track $index) {
                      <tr>
                        <td>{{ o.if }}</td>
                        <td>{{ o.action }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          }
        </section>
      }

      <section class="panel" aria-labelledby="ri-dd-checks">
        <h3 id="ri-dd-checks">Design checks</h3>
        @if (checks().length) {
          <ul class="plain" data-testid="ri-dd-checks">
            @for (c of checks(); track c.key) {
              <li>
                <span class="pill" [class.tone-ok]="c.passed" [class.tone-bad]="!c.passed">{{
                  c.passed ? 'passed' : 'failed'
                }}</span>
                <strong>{{ c.key }}</strong> {{ c.detail }}
              </li>
            }
          </ul>
        } @else {
          <p class="small">No check recorded.</p>
        }
      </section>
    }
  `,
})
export class RiDesignDetailPageComponent implements OnInit {
  private readonly api = inject(RiDesignApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly tone = DESIGN_STATUS_TONE;
  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchDesign>>(IDLE);
  readonly loading = signal(false);
  readonly doc = computed(() => designDocument(this.state().data));
  readonly checks = computed(() => designChecks(this.state().data));
  readonly feasibility = computed(() => entriesOf(this.doc()?.feasibility));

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
      this.state.set({ status: 'notFound', data: null, message: 'No such design id.' });
      return;
    }
    if (!quiet) this.state.set(LOADING);
    this.loading.set(true);
    this.api.design(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        this.state.set(envelopeState(r, 'The design could not be read.'));
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'The design could not be read.'));
      },
    });
  }
}
