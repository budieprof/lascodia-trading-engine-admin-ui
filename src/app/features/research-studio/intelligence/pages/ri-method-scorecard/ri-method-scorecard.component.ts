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

import { PanelStateComponent } from '../../../components/panel-state/panel-state.component';
import {
  IDLE,
  LOADING,
  envelopeState,
  failureState,
  type PanelState,
} from '../../../model/panel-state';

import { RiScorecardComponent } from '../../components/ri-scorecard/ri-scorecard.component';
import { pct } from '../../model/ri-method';
import { RiMethodApiService } from '../../services/ri-method-api.service';
import type { PublishedScorecard, ScorecardDocument } from '../../types/ri-method.types';

/** One published daily scorecard (`GET method-learning/scorecards/{id}`, intel.read): its document, as published, with its digest. */
@Component({
  selector: 'app-ri-method-scorecard',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, PanelStateComponent, RiScorecardComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Published scorecard #{{ id() }}</h2>
    </div>
    <p class="small"><a routerLink="/research-studio/intelligence/method">Method learning</a></p>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this scorecard."
    />
    @if (state().data; as s) {
      <p class="small" data-testid="ri-msc-summary">
        {{ s.summary.period }} · {{ s.summary.decisions }} decisions · coverage
        {{ pct(s.summary.coverage) }} · rule {{ s.summary.ruleVersion }} · digest
        <code>{{ s.summary.contentDigest }}</code>
      </p>
      @if (doc(); as d) {
        <app-ri-scorecard [doc]="d" />
      } @else {
        <p class="small bad" role="alert">The published document could not be read.</p>
      }
    }
  `,
})
export class RiMethodScorecardPageComponent implements OnInit {
  private readonly api = inject(RiMethodApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  readonly pct = pct;
  readonly id = signal(0);
  readonly state = signal<PanelState<PublishedScorecard>>(IDLE);
  readonly doc = computed<ScorecardDocument | null>(() => {
    const d = this.state().data?.document as Partial<ScorecardDocument> | undefined;
    return d && Array.isArray(d.forecasts) && d.overall ? (d as ScorecardDocument) : null;
  });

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
      this.state.set({ status: 'notFound', data: null, message: 'No such scorecard id.' });
      return;
    }
    this.state.set(LOADING);
    this.api.publishedScorecard(id).subscribe({
      next: (r) => this.state.set(envelopeState(r, 'The scorecard could not be read.')),
      error: (e) => this.state.set(failureState(e, 'The scorecard could not be read.')),
    });
  }
}
