import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';

import type { PagedData } from '@core/api/api.types';
import { RefreshButtonComponent } from '@shared/components/refresh-button/refresh-button.component';
import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import { LOADING, envelopeState, failureState, type PanelState } from '../../../model/panel-state';

import { summaryHistories } from '../../model/ri-stopping';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiStoppingApiService } from '../../services/ri-stopping-api.service';
import type { ResearchDecisionSummary } from '../../types/ri-stopping.types';

/**
 * Versioned decision summaries (FR-30, `GET decision-summaries/list`, intel.read): one current version per subject
 * (`investigation:{id}` or a catalogued key), written at every stop, reopening and invalidation. A recompute writes v+1
 * and marks the old one not current — never edited — so every version is shown with what it said and why it changed.
 * `/decisions/:subject` opens one subject (the briefing's Decisions links land here). "Current only" is the engine's
 * default; switching it off shows the history.
 */
@Component({
  selector: 'app-ri-decisions',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, RouterLink, PanelStateComponent, RefreshButtonComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Decision summaries</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <form class="filters" (ngSubmit)="load()" aria-label="Filter decision summaries">
      <label>
        Subject
        <input
          class="input"
          name="subject"
          [(ngModel)]="subject"
          placeholder="investigation:21"
          data-testid="ri-dec-subject"
        />
      </label>
      <label>
        Investigation id
        <input
          class="input"
          name="inv"
          inputmode="numeric"
          [(ngModel)]="investigation"
          data-testid="ri-dec-investigation"
        />
      </label>
      <label class="check">
        <input
          type="checkbox"
          name="current"
          [(ngModel)]="currentOnly"
          data-testid="ri-dec-current"
        />
        Current versions only
      </label>
      <button type="submit" class="btn btn-sm">Apply</button>
      @if (problem()) {
        <span class="small bad" role="alert">{{ problem() }}</span>
      }
    </form>
    <app-rs-panel-state [state]="state()" (retry)="load()" emptyText="No decision summary." />
    @for (h of histories(); track h.subjectKey) {
      <section
        class="panel"
        [attr.aria-label]="'Decision on ' + h.subjectKey"
        [attr.data-testid]="'ri-dec-subject-' + h.subjectKey"
      >
        <h3>
          {{ h.subjectKey }}
          @if (h.current) {
            <span class="pill tone-info">current v{{ h.current.version }}</span>
          }
        </h3>
        @for (v of h.versions; track v.id) {
          <article
            class="panel"
            [attr.data-testid]="'ri-dec-version-' + v.id"
            [attr.aria-label]="h.subjectKey + ' version ' + v.version"
          >
            <h4>
              v{{ v.version }}
              @if (v.isCurrent) {
                <span class="pill tone-ok">current</span>
              } @else {
                <span class="pill tone-muted">superseded</span>
              }
              <span class="small muted">{{ v.computedAtUtc }} UTC · {{ v.reason }}</span>
            </h4>
            <dl class="kv">
              <dt>Decision</dt>
              <dd>{{ v.decision }}</dd>
              <dt>Why</dt>
              <dd>{{ v.why }}</dd>
              @if (v.competingExplanation) {
                <dt>Competing explanation</dt>
                <dd>{{ v.competingExplanation }}</dd>
              }
              @if (v.unknown) {
                <dt>Unknown</dt>
                <dd>{{ v.unknown }}</dd>
              }
              @if (v.nextAction) {
                <dt>Next action</dt>
                <dd>{{ v.nextAction }}</dd>
              }
              <dt>What would change this decision</dt>
              <dd data-testid="ri-dec-change">
                <strong>{{ v.whatWouldChange }}</strong>
              </dd>
              <dt>Links</dt>
              <dd class="row">
                @if (v.investigationId) {
                  <a
                    [routerLink]="[
                      '/research-studio/intelligence/investigations',
                      v.investigationId,
                    ]"
                    >Investigation #{{ v.investigationId }}</a
                  >
                }
                @if (v.questionId) {
                  <a [routerLink]="['/research-studio/intelligence/questions', v.questionId]"
                    >Question #{{ v.questionId }}</a
                  >
                }
                @if (v.stopRecordId) {
                  <a [routerLink]="['/research-studio/intelligence/stops', v.stopRecordId]"
                    >Stop #{{ v.stopRecordId }}</a
                  >
                }
              </dd>
            </dl>
          </article>
        }
      </section>
    }
  `,
})
export class RiDecisionsPageComponent implements OnInit {
  private readonly api = inject(RiStoppingApiService);
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  subject = '';
  investigation = '';
  currentOnly = true;
  readonly problem = signal<string | null>(null);
  readonly loading = signal(false);
  readonly state = signal<PanelState<PagedData<ResearchDecisionSummary>>>(LOADING);
  readonly histories = computed(() => summaryHistories(this.state().data?.data ?? []));

  ngOnInit(): void {
    const subject = this.route?.snapshot.paramMap.get('subject');
    if (subject) {
      this.subject = subject;
      this.currentOnly = false; // one subject: its whole history
    }
    const inv = this.route?.snapshot.queryParamMap.get('investigationId');
    if (inv && /^\d+$/.test(inv)) this.investigation = inv;
    this.load();
    if (this.activity) {
      const sub = this.activity
        .changes('stopping')
        .subscribe(() => !this.loading() && this.load(true));
      this.destroyRef.onDestroy(() => sub.unsubscribe());
    }
  }

  load(quiet = false): void {
    const t = this.investigation.trim();
    if (t && !/^[1-9]\d*$/.test(t)) {
      this.problem.set('The investigation id is a positive whole number.');
      return;
    }
    this.problem.set(null);
    if (!quiet) this.state.set(LOADING);
    this.loading.set(true);
    this.api
      .summaries({
        investigationId: t ? Number(t) : null,
        subject: this.subject.trim() || null,
        currentOnly: this.currentOnly,
        itemCountPerPage: 100,
      })
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.state.set(
            envelopeState(r, 'The engine refused the decision summaries.', (d) => !d?.data?.length),
          );
        },
        error: (e) => {
          this.loading.set(false);
          this.state.set(failureState(e, 'Could not load the decision summaries.'));
        },
      });
  }
}
