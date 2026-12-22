import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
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

import { RiPassViewComponent } from '../../components/ri-pass-view/ri-pass-view.component';
import { RiActivityService } from '../../services/ri-activity.service';
import { RiDesignApiService } from '../../services/ri-design-api.service';
import type { ResearchCriticPass } from '../../types/ri-design.types';

/**
 * One Critic pass (`GET critic-passes/{id}`, intel.read). A challenge pass also shows its iteration's BLIND pass first —
 * read from `critic-passes/list?investigationId=&pass=Blind` — so the reconstruction made without the recommendation is
 * always read before the challenge that saw it.
 */
@Component({
  selector: 'app-ri-critic-pass',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, RefreshButtonComponent, PanelStateComponent, RiPassViewComponent],
  styleUrls: ['../../../styles/rs-ops.scss', '../../styles/ri.scss'],
  template: `
    <div class="panel__head">
      <h2>Critic pass #{{ id() }}</h2>
      <app-refresh-button [refreshing]="loading()" (refresh)="load()" />
    </div>
    <app-rs-panel-state
      [state]="state()"
      (retry)="load()"
      emptyText="The engine returned nothing for this pass."
    />
    @if (state().data; as p) {
      <p class="small row">
        <a [routerLink]="['/research-studio/intelligence/investigations', p.investigationId]"
          >Investigation #{{ p.investigationId }}</a
        >
        @if (p.designRecordId) {
          <a [routerLink]="['/research-studio/intelligence/designs', p.designRecordId]"
            >Design #{{ p.designRecordId }}</a
          >
        }
        @if (p.findingId) {
          <a [routerLink]="['/research-studio/intelligence/findings', p.findingId]"
            >Finding #{{ p.findingId }}</a
          >
        }
        @if (p.agentRunId) {
          <a [routerLink]="['/research-studio/intelligence/agents', p.agentRunId]"
            >Run #{{ p.agentRunId }}</a
          >
        }
      </p>
      @if (p.pass !== 'Blind') {
        @if (blind(); as b) {
          <app-ri-pass-view [pass]="b" />
        } @else {
          <p class="small warn" role="note" data-testid="ri-cp-no-blind">
            No blind pass is recorded for iteration {{ p.iteration }}.
          </p>
        }
      }
      <app-ri-pass-view [pass]="p" [link]="false" />
    }
  `,
})
export class RiCriticPassPageComponent implements OnInit {
  private readonly api = inject(RiDesignApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly activity = inject(RiActivityService, { optional: true });
  private readonly destroyRef = inject(DestroyRef);

  readonly id = signal(0);
  readonly state = signal<PanelState<ResearchCriticPass>>(IDLE);
  readonly blind = signal<ResearchCriticPass | null>(null);
  readonly loading = signal(false);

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
      this.state.set({ status: 'notFound', data: null, message: 'No such pass id.' });
      return;
    }
    if (!quiet) this.state.set(LOADING);
    this.loading.set(true);
    this.api.criticPass(id).subscribe({
      next: (r) => {
        this.loading.set(false);
        const s = envelopeState(r, 'The pass could not be read.');
        this.state.set(s);
        if (s.data && s.data.pass !== 'Blind') this.loadBlind(s.data);
        else this.blind.set(null);
      },
      error: (e) => {
        this.loading.set(false);
        this.state.set(failureState(e, 'The pass could not be read.'));
      },
    });
  }

  private loadBlind(p: ResearchCriticPass): void {
    this.api
      .criticPasses({ investigationId: p.investigationId, pass: 'Blind', itemCountPerPage: 50 })
      .subscribe({
        next: (r) => {
          const same = (r?.status ? (r.data?.data ?? []) : []).filter(
            (x) => x.iteration === p.iteration,
          );
          this.blind.set(same.sort((a, b) => b.id - a.id)[0] ?? null);
        },
        error: () => this.blind.set(null),
      });
  }
}
